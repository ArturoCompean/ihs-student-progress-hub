"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser, type Tx } from "@/lib/db";
import { addDays, findConflicts, type DatedSlot } from "@/lib/schedule";
import { schoolToday } from "@/lib/queries/student";

export type ActionResult = { ok: true; message?: string; count?: number } | { ok: false; error: string; conflicts?: string[] };

const time = z.string().regex(/^\d{2}:\d{2}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();

async function asAdmin<T>(fn: (tx: Tx, profileId: string) => Promise<T>): Promise<T | ActionResult> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") return { ok: false, error: "forbidden" };
  return withUser(profile.id, (tx) => fn(tx, profile.id));
}

const pgCode = (e: unknown) => (e as { code?: string })?.code;

/** Existing blocks for a student, with course names, to explain conflicts. */
async function studentSlots(tx: Tx, studentId: string, locale: "es" | "en" = "es") {
  const col = locale === "en" ? "name_en" : "name_es";
  return tx<(DatedSlot & { id: string; course: string })[]>`
    select s.id, s.day_of_week, to_char(s.starts_at, 'HH24:MI') as starts_at, to_char(s.ends_at, 'HH24:MI') as ends_at,
           s.effective_from::text, s.effective_to::text, c.${tx(col)} as course
    from schedule_slots s join enrollments e on e.id = s.enrollment_id join courses c on c.id = e.course_id
    where s.student_id = ${studentId} and e.status = 'active'`;
}
const describe = (s: { course: string; starts_at: string; ends_at: string }) => `${s.course} ${s.starts_at}–${s.ends_at}`;

// ── Enrollments ──
const enrollSchema = z.object({ studentId: uuid, courseId: uuid, startDate: date, targetEndDate: date });

export async function addEnrollmentAction(_: unknown, form: FormData): Promise<ActionResult> {
  const p = enrollSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, error: "invalid" };
  if (p.data.targetEndDate <= p.data.startDate) return { ok: false, error: "endBeforeStart" };
  const r = await asAdmin(async (tx) => {
    const [year] = await tx`select id from school_years where is_current`;
    try {
      await tx`insert into enrollments (student_id, course_id, school_year_id, start_date, target_end_date)
               values (${p.data.studentId}, ${p.data.courseId}, ${year.id}, ${p.data.startDate}, ${p.data.targetEndDate})
               on conflict (student_id, course_id, school_year_id) do update set status = 'active', start_date = excluded.start_date, target_end_date = excluded.target_end_date`;
    } catch (e) {
      return { ok: false as const, error: pgCode(e) === "23505" ? "duplicate" : "unknown" };
    }
    return { ok: true as const };
  });
  revalidatePath("/[locale]/admin/students/[id]", "page");
  return r as ActionResult;
}

export async function setEnrollmentStatusAction(enrollmentId: string, status: "active" | "paused" | "withdrawn" | "completed"): Promise<ActionResult> {
  if (!uuid.safeParse(enrollmentId).success || !["active", "paused", "withdrawn", "completed"].includes(status)) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    await tx`update enrollments set status = ${status} where id = ${enrollmentId}`;
    // Ending an enrollment closes its open blocks from today, keeping the history.
    if (status !== "active") {
      const yesterday = addDays(schoolToday(), -1);
      await tx`delete from schedule_slots where enrollment_id = ${enrollmentId} and effective_from > ${yesterday}::date`;
      await tx`update schedule_slots set effective_to = ${yesterday}::date
               where enrollment_id = ${enrollmentId} and coalesce(effective_to, 'infinity') > ${yesterday}::date`;
    }
    return { ok: true as const };
  });
  revalidatePath("/[locale]/admin/students/[id]", "page");
  return r as ActionResult;
}

const datesSchema = z.object({ enrollmentId: uuid, startDate: date, targetEndDate: date, scope: z.enum(["one", "course", "provider"]) });

/**
 * Changes an enrollment's start and target end dates (they drive the expected progress when the provider does not
 * send it). `course` applies them to every active enrollment in the same course this school year; `provider` to every
 * active enrollment of the same provider.
 */
export async function updateEnrollmentDatesAction(input: { enrollmentId: string; startDate: string; targetEndDate: string; scope: "one" | "course" | "provider" }): Promise<ActionResult> {
  const p = datesSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  if (p.data.targetEndDate <= p.data.startDate) return { ok: false, error: "endBeforeStart" };
  const r = await asAdmin(async (tx) => {
    const { enrollmentId, startDate, targetEndDate, scope } = p.data;
    const rows = scope === "one"
      ? await tx`update enrollments set start_date = ${startDate}, target_end_date = ${targetEndDate} where id = ${enrollmentId} returning id`
      : scope === "course"
        ? await tx`update enrollments e set start_date = ${startDate}, target_end_date = ${targetEndDate}
                   from enrollments src where src.id = ${enrollmentId} and e.course_id = src.course_id
                     and e.school_year_id = src.school_year_id and (e.status = 'active' or e.id = src.id) returning e.id`
        : await tx`update enrollments e set start_date = ${startDate}, target_end_date = ${targetEndDate}
                   from enrollments src join courses sc on sc.id = src.course_id, courses c
                   where src.id = ${enrollmentId} and c.id = e.course_id and c.provider_id = sc.provider_id
                     and e.school_year_id = src.school_year_id and (e.status = 'active' or e.id = src.id) returning e.id`;
    return { ok: true as const, count: rows.length };
  });
  revalidatePath("/[locale]/admin", "layout");
  return r as ActionResult;
}

// ── IHS course replacing a class of the group timetable ──
const replaceSchema = z.object({ enrollmentId: uuid, key: z.string().max(80).nullable() });

/**
 * The IHS course takes every hour of one class of the student's group timetable (for that timetable's dates).
 * Blocks it got from an earlier choice are replaced; null removes them. When two courses of the student replace the
 * same class, they take turns hour by hour. Blocks entered by hand are kept; colliding hours are reported.
 */
export async function setReplacementAction(input: { enrollmentId: string; key: string | null }): Promise<ActionResult> {
  const p = replaceSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const today = schoolToday();
  const r = await asAdmin(async (tx, profileId) => {
    const [e] = await tx<{ student_id: string; group_id: string | null }[]>`
      select e.student_id, s.group_id from enrollments e join students s on s.id = e.student_id where e.id = ${p.data.enrollmentId}`;
    if (!e) return { ok: false as const, error: "invalid" };
    // This course's earlier replacement: the part still to come is removed.
    await tx`delete from schedule_slots where enrollment_id = ${p.data.enrollmentId} and replaces_subject is not null and effective_from >= ${today}::date`;
    await tx`update schedule_slots set effective_to = ${today}::date - 1 where enrollment_id = ${p.data.enrollmentId} and replaces_subject is not null
             and effective_from < ${today}::date and coalesce(effective_to, 'infinity') >= ${today}::date`;
    if (!p.data.key) return { ok: true as const, count: 0 };
    const [code, from, to] = p.data.key.split("|");
    const sessions = await tx<{ day_of_week: number; starts_at: string; ends_at: string; subject: string; effective_from: string | null; effective_to: string | null }[]>`
      select day_of_week, to_char(starts_at, 'HH24:MI') as starts_at, to_char(ends_at, 'HH24:MI') as ends_at, subject,
             effective_from::text, effective_to::text
      from class_sessions where group_id = ${e.group_id} and subject_code = ${code}
        and coalesce(effective_from::text, '') = ${from ?? ""} and coalesce(effective_to::text, '') = ${to ?? ""}
      order by day_of_week, starts_at`;
    if (!sessions.length) return { ok: false as const, error: "noClass" };
    const subject = sessions[0].subject;
    const start = sessions[0].effective_from && sessions[0].effective_from > today ? sessions[0].effective_from : today;
    const end = sessions[0].effective_to;
    // Other courses of this student already replacing the same class share the hours.
    const others = await tx<{ enrollment_id: string }[]>`
      select distinct enrollment_id from schedule_slots where student_id = ${e.student_id} and replaces_subject = ${subject}
        and enrollment_id <> ${p.data.enrollmentId} and coalesce(effective_to, 'infinity') >= ${start}::date`;
    const sharers = [...others.map((o) => o.enrollment_id), p.data.enrollmentId];
    if (others.length) await tx`delete from schedule_slots where enrollment_id = any(${others.map((o) => o.enrollment_id)}) and replaces_subject = ${subject}
                                 and effective_from >= ${start}::date`;
    const [loc] = await tx<{ id: string }[]>`select id from locations order by (name ilike '%hub%') desc, name limit 1`;
    let count = 0;
    const conflicts: string[] = [];
    for (const [i, s] of sessions.entries()) {
      const enrollmentId = sharers[i % sharers.length];
      try {
        await tx.savepoint(async (sp) => {
          await sp`insert into schedule_slots (enrollment_id, student_id, day_of_week, starts_at, ends_at, location_id, effective_from, effective_to, replaces_subject, created_by)
                   values (${enrollmentId}, ${e.student_id}, ${s.day_of_week}, ${s.starts_at}, ${s.ends_at}, ${loc.id}, ${start}, ${end}, ${subject}, ${profileId})`;
        });
        if (enrollmentId === p.data.enrollmentId) count++;
      } catch (err) {
        if (pgCode(err) !== "23P01") throw err;
        conflicts.push(`${s.starts_at}–${s.ends_at}`);
      }
    }
    // Hours that collide with blocks entered by hand are left out and named in the message.
    return { ok: true as const, count, message: conflicts.length ? conflicts.join(", ") : undefined };
  });
  revalidatePath("/[locale]/admin", "layout");
  revalidatePath("/[locale]/student", "layout");
  revalidatePath("/[locale]/parent", "layout");
  return r as ActionResult;
}

// ── Weekly blocks ──
const localeOf = (form: FormData): "es" | "en" => (form.get("locale") === "en" ? "en" : "es");

const slotSchema = z.object({
  slotId: uuid.optional(),
  studentId: uuid,
  enrollmentId: uuid,
  dayOfWeek: z.coerce.number().int().min(1).max(7),
  startsAt: time,
  endsAt: time,
  locationId: uuid,
  bellPeriodId: uuid.optional(),
  effectiveFrom: date,
  effectiveTo: date.optional(),
});

export async function saveSlotAction(_: unknown, form: FormData): Promise<ActionResult> {
  const raw = Object.fromEntries([...form.entries()].filter(([k, v]) => v !== "" && k !== "locale"));
  const p = slotSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid" };
  const d = p.data;
  if (d.endsAt <= d.startsAt) return { ok: false, error: "endBeforeStart" };
  if (d.effectiveTo && d.effectiveTo < d.effectiveFrom) return { ok: false, error: "endBeforeStart" };

  const r = await asAdmin(async (tx, profileId) => {
    const [enr] = await tx`select student_id from enrollments where id = ${d.enrollmentId} and status = 'active'`;
    if (!enr || enr.student_id !== d.studentId) return { ok: false as const, error: "invalid" };
    const conflicts = findConflicts(await studentSlots(tx, d.studentId, localeOf(form)), {
      id: d.slotId, day_of_week: d.dayOfWeek, starts_at: d.startsAt, ends_at: d.endsAt, effective_from: d.effectiveFrom, effective_to: d.effectiveTo ?? null,
    });
    if (conflicts.length) return { ok: false as const, error: "conflict", conflicts: conflicts.map(describe) };
    try {
      if (d.slotId) {
        await tx`update schedule_slots set enrollment_id = ${d.enrollmentId}, day_of_week = ${d.dayOfWeek}, starts_at = ${d.startsAt},
                   ends_at = ${d.endsAt}, location_id = ${d.locationId}, bell_period_id = ${d.bellPeriodId ?? null},
                   effective_from = ${d.effectiveFrom}, effective_to = ${d.effectiveTo ?? null}
                 where id = ${d.slotId} and student_id = ${d.studentId}`;
      } else {
        await tx`insert into schedule_slots (enrollment_id, student_id, day_of_week, starts_at, ends_at, location_id, bell_period_id, effective_from, effective_to, created_by)
                 values (${d.enrollmentId}, ${d.studentId}, ${d.dayOfWeek}, ${d.startsAt}, ${d.endsAt}, ${d.locationId}, ${d.bellPeriodId ?? null},
                         ${d.effectiveFrom}, ${d.effectiveTo ?? null}, ${profileId})`;
      }
    } catch (e) {
      return { ok: false as const, error: pgCode(e) === "23P01" ? "conflict" : "unknown" };
    }
    return { ok: true as const };
  });
  revalidatePath("/[locale]/admin/students/[id]", "page");
  return r as ActionResult;
}

/** Removes a block from today on. Past weeks keep their history (the block is closed, not deleted). */
export async function removeSlotAction(slotId: string): Promise<ActionResult> {
  if (!uuid.safeParse(slotId).success) return { ok: false, error: "invalid" };
  const today = schoolToday();
  const r = await asAdmin(async (tx) => {
    const [s] = await tx`select effective_from::text from schedule_slots where id = ${slotId}`;
    if (!s) return { ok: false as const, error: "invalid" };
    if (s.effective_from >= today) await tx`delete from schedule_slots where id = ${slotId}`;
    else await tx`update schedule_slots set effective_to = ${addDays(today, -1)}::date where id = ${slotId}`;
    return { ok: true as const };
  });
  revalidatePath("/[locale]/admin/students/[id]", "page");
  return r as ActionResult;
}

// ── Bulk: same pattern for many students of one course (all or nothing) ──
const bulkSchema = z.object({
  courseId: uuid,
  studentIds: z.array(uuid).min(1),
  patterns: z.array(z.object({ dayOfWeek: z.number().int().min(1).max(7), startsAt: time, endsAt: time, bellPeriodId: uuid.optional() })).min(1),
  locationId: uuid,
  effectiveFrom: date,
  effectiveTo: date.optional(),
  replaceExisting: z.boolean(),
  locale: z.enum(["es", "en"]).default("es"),
});
export type BulkInput = z.input<typeof bulkSchema>;

export async function bulkApplyAction(input: BulkInput): Promise<ActionResult> {
  const p = bulkSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const d = p.data;
  const r = await asAdmin(async (tx, profileId) => {
    const enrollments = await tx<{ id: string; student_id: string; name: string }[]>`
      select e.id, e.student_id, s.first_name || ' ' || s.last_name as name
      from enrollments e join students s on s.id = e.student_id
      where e.course_id = ${d.courseId} and e.status = 'active' and e.student_id = any(${d.studentIds}::uuid[])`;
    if (enrollments.length !== d.studentIds.length) return { ok: false as const, error: "invalid" };

    const conflicts: string[] = [];
    const yesterday = addDays(d.effectiveFrom, -1);
    for (const e of enrollments) {
      let existing: (DatedSlot & { id: string; course: string })[] = [...(await studentSlots(tx, e.student_id, d.locale))];
      if (d.replaceExisting) {
        // The course's own blocks will be closed before the new pattern starts, so they don't count.
        const own = new Set((await tx`select id from schedule_slots where enrollment_id = ${e.id}`).map((x) => x.id as string));
        existing = existing.filter((s) => !own.has(s.id));
      }
      for (const pat of d.patterns) {
        const c = findConflicts(existing, { day_of_week: pat.dayOfWeek, starts_at: pat.startsAt, ends_at: pat.endsAt, effective_from: d.effectiveFrom, effective_to: d.effectiveTo ?? null });
        c.forEach((x) => conflicts.push(`${e.name}: ${describe(x)}`));
      }
    }
    if (conflicts.length) return { ok: false as const, error: "conflict", conflicts };

    try {
      for (const e of enrollments) {
        if (d.replaceExisting) {
          await tx`delete from schedule_slots where enrollment_id = ${e.id} and effective_from > ${yesterday}::date`;
          await tx`update schedule_slots set effective_to = ${yesterday}::date
                   where enrollment_id = ${e.id} and coalesce(effective_to, 'infinity') > ${yesterday}::date`;
        }
        for (const pat of d.patterns) {
          await tx`insert into schedule_slots (enrollment_id, student_id, day_of_week, starts_at, ends_at, location_id, bell_period_id, effective_from, effective_to, created_by)
                   values (${e.id}, ${e.student_id}, ${pat.dayOfWeek}, ${pat.startsAt}, ${pat.endsAt}, ${d.locationId}, ${pat.bellPeriodId ?? null},
                           ${d.effectiveFrom}, ${d.effectiveTo ?? null}, ${profileId})`;
        }
      }
    } catch (e) {
      // The transaction rolls back: nothing is applied half-way.
      throw Object.assign(new Error("bulk failed"), { code: pgCode(e) });
    }
    return { ok: true as const, count: enrollments.length * d.patterns.length };
  }).catch((e) => ({ ok: false as const, error: pgCode(e) === "23P01" ? "conflict" : "unknown" }));
  revalidatePath("/[locale]/admin/schedules", "layout");
  return r as ActionResult;
}

// ── Temporary exceptions ──
const exceptionSchema = z.object({
  studentId: uuid,
  onDate: date,
  kind: z.enum(["cancel", "move", "add"]),
  slotId: uuid.optional(),
  enrollmentId: uuid.optional(),
  startsAt: time.optional(),
  endsAt: time.optional(),
  locationId: uuid.optional(),
  reason: z.string().max(300).optional(),
});

export async function addExceptionAction(_: unknown, form: FormData): Promise<ActionResult> {
  const raw = Object.fromEntries([...form.entries()].filter(([k, v]) => v !== "" && k !== "locale"));
  const p = exceptionSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid" };
  const d = p.data;
  if (d.kind !== "add" && !d.slotId) return { ok: false, error: "invalid" };
  if (d.kind === "add" && !d.enrollmentId) return { ok: false, error: "invalid" };
  if (d.kind !== "cancel" && (!d.startsAt || !d.endsAt || d.endsAt <= d.startsAt || !d.locationId)) return { ok: false, error: "endBeforeStart" };

  const r = await asAdmin(async (tx, profileId) => {
    if (d.kind !== "cancel") {
      // The changed block must not clash with the other blocks that day.
      const day = await tx<{ slot_id: string | null; starts_at: string; ends_at: string; course: string }[]>`
        select b.slot_id, to_char(b.starts_at, 'HH24:MI') as starts_at, to_char(b.ends_at, 'HH24:MI') as ends_at, c.${tx(localeOf(form) === "en" ? "name_en" : "name_es")} as course
        from student_schedule_on(${d.studentId}, ${d.onDate}::date) b join courses c on c.id = b.course_id`;
      const clash = day.filter((b) => b.slot_id !== (d.slotId ?? null) && b.starts_at < d.endsAt! && d.startsAt! < b.ends_at);
      if (clash.length) return { ok: false as const, error: "conflict", conflicts: clash.map(describe) };
    }
    await tx`insert into schedule_exceptions (student_id, on_date, kind, schedule_slot_id, enrollment_id, starts_at, ends_at, location_id, reason, created_by)
             values (${d.studentId}, ${d.onDate}, ${d.kind}, ${d.slotId ?? null}, ${d.enrollmentId ?? null}, ${d.startsAt ?? null},
                     ${d.endsAt ?? null}, ${d.locationId ?? null}, ${d.reason ?? null}, ${profileId})`;
    return { ok: true as const };
  });
  revalidatePath("/[locale]/admin/students/[id]", "page");
  return r as ActionResult;
}

export async function removeExceptionAction(exceptionId: string): Promise<ActionResult> {
  if (!uuid.safeParse(exceptionId).success) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    await tx`delete from schedule_exceptions where id = ${exceptionId}`;
    return { ok: true as const };
  });
  revalidatePath("/[locale]/admin/students/[id]", "page");
  return r as ActionResult;
}
