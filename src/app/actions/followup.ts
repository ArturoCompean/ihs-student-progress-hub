"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser, type Tx } from "@/lib/db";

export type FollowResult = { ok: true } | { ok: false; error: string };
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

async function asAdmin(fn: (tx: Tx, me: string) => Promise<FollowResult>): Promise<FollowResult> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") return { ok: false, error: "forbidden" };
  try {
    return await withUser(profile.id, (tx) => fn(tx, profile.id));
  } catch (e) {
    console.error("[followup]", e);
    return { ok: false, error: "unknown" };
  }
}
const done = (r: FollowResult) => { revalidatePath("/[locale]", "layout"); return r; };

// ── Update requests ──
export async function setRequestStatusAction(id: string, status: "in_progress" | "resolved" | "cancelled", note: string): Promise<FollowResult> {
  if (!uuid.safeParse(id).success || !["in_progress", "resolved", "cancelled"].includes(status)) return { ok: false, error: "invalid" };
  return done(await asAdmin(async (tx, me) => {
    const final = status !== "in_progress";
    const res = await tx`update progress_update_requests set status = ${status}, resolution_note = ${note.trim().slice(0, 500) || null},
                           resolved_by = ${final ? me : null}, resolved_at = ${final ? tx`now()` : null}
                         where id = ${id} and status in ('pending','in_progress') returning id`;
    return res.length ? { ok: true } : { ok: false, error: "locked" };
  }));
}

// ── Assignments ──
const assignmentSchema = z.object({ enrollmentId: uuid, title: z.string().trim().min(2).max(200), dueDate: date.optional().or(z.literal("")) });

/** Manual assignment set by the school (never mixed up with provider data: source = admin_manual). */
export async function addAssignmentAction(_: unknown, form: FormData): Promise<FollowResult> {
  const p = assignmentSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, error: "invalid" };
  return done(await asAdmin(async (tx, me) => {
    await tx`insert into assignments (enrollment_id, title, status, due_date, source, created_by)
             values (${p.data.enrollmentId}, ${p.data.title}, 'pending', ${p.data.dueDate || null}, 'admin_manual', ${me})`;
    return { ok: true };
  }));
}

const bulkSchema = z.object({
  groupId: uuid.nullable(), providerId: uuid.nullable(), courseId: uuid.nullable(),
  title: z.string().trim().min(2).max(200), dueDate: date.optional().or(z.literal("")),
});

/**
 * The same school task for several students at once: every active enrollment of this school year that matches the
 * chosen grade/group, provider and course (any of them may be "all", but at least one must be chosen).
 */
export async function addAssignmentBulkAction(input: { groupId: string | null; providerId: string | null; courseId: string | null; title: string; dueDate?: string }): Promise<FollowResult & { count?: number }> {
  const p = bulkSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "invalid" };
  const { groupId, providerId, courseId, title, dueDate } = p.data;
  if (!groupId && !providerId && !courseId) return { ok: false, error: "pickTarget" };
  let count = 0;
  const r = done(await asAdmin(async (tx, me) => {
    const rows = await tx`
      insert into assignments (enrollment_id, title, status, due_date, source, created_by)
      select e.id, ${title}, 'pending', ${dueDate || null}, 'admin_manual', ${me}
      from enrollments e join students s on s.id = e.student_id join courses c on c.id = e.course_id
      join school_years y on y.id = e.school_year_id and y.is_current
      where e.status = 'active'
        and (${groupId}::uuid is null or s.group_id = ${groupId}::uuid)
        and (${providerId}::uuid is null or c.provider_id = ${providerId}::uuid)
        and (${courseId}::uuid is null or c.id = ${courseId}::uuid)
      returning id`;
    count = rows.length;
    return rows.length ? { ok: true } : { ok: false, error: "noTargets" };
  }));
  return { ...r, count };
}

export async function setAssignmentStatusAction(id: string, status: "done" | "submitted" | "pending"): Promise<FollowResult> {
  if (!uuid.safeParse(id).success || !["done", "submitted", "pending"].includes(status)) return { ok: false, error: "invalid" };
  return done(await asAdmin(async (tx) => {
    const res = await tx`update assignments set status = ${status} where id = ${id} returning id`;
    return res.length ? { ok: true } : { ok: false, error: "locked" };
  }));
}

// ── Follow-up (interventions) ──
const interventionSchema = z.object({
  studentId: uuid, occurredOn: date, reason: z.string().trim().min(3).max(300),
  agreements: z.string().max(2000).optional(), followUpOn: date.optional().or(z.literal("")), notes: z.string().max(4000).optional(),
});

export async function addInterventionAction(_: unknown, form: FormData): Promise<FollowResult> {
  const p = interventionSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, error: "invalid" };
  const flag = (k: string) => form.get(k) === "on";
  return done(await asAdmin(async (tx, me) => {
    const [i] = await tx`insert into interventions (student_id, occurred_on, reason, contacted_student, contacted_parents, contacted_provider, agreements, follow_up_on, created_by)
                         values (${p.data.studentId}, ${p.data.occurredOn}, ${p.data.reason}, ${flag("contactedStudent")}, ${flag("contactedParents")},
                                 ${flag("contactedProvider")}, ${p.data.agreements?.trim() || null}, ${p.data.followUpOn || null}, ${me}) returning id`;
    if (p.data.notes?.trim()) {
      await tx`insert into intervention_notes (intervention_id, notes, updated_by) values (${i.id}, ${p.data.notes.trim()}, ${me})`;
    }
    return { ok: true };
  }));
}

export async function closeInterventionAction(id: string, outcome: string): Promise<FollowResult> {
  if (!uuid.safeParse(id).success || outcome.trim().length < 2) return { ok: false, error: "invalid" };
  return done(await asAdmin(async (tx) => {
    const res = await tx`update interventions set outcome = ${outcome.trim().slice(0, 1000)} where id = ${id} and outcome is null returning id`;
    return res.length ? { ok: true } : { ok: false, error: "locked" };
  }));
}
