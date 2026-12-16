import "server-only";
import { hasTimetables } from "./features";
import { withUser, type Tx } from "@/lib/db";
import { addDays, weekStart } from "@/lib/schedule";

export type Enrollment = {
  id: string; course_id: string; course: string; color: string; provider: string; provider_color: string;
  status: "active" | "completed" | "withdrawn" | "paused"; start_date: string; target_end_date: string; weekly_blocks: number;
  replaces?: string | null; // school class this IHS course takes the place of (current or upcoming semester)
};
/** A class of the student's group timetable that an IHS course can replace. */
export type GroupSubject = { key: string; code: string; subject: string; from: string | null; to: string | null; hours: number };
export type Slot = {
  id: string; enrollment_id: string; day_of_week: number; starts_at: string; ends_at: string; location_id: string; location: string;
  effective_from: string; effective_to: string | null; course: string; color: string; provider: string; provider_color: string;
  bell_period_id: string | null;
};
export type BellPeriod = { id: string; day_of_week: number; period_number: number; starts_at: string; ends_at: string; label: string | null };
export type Location = { id: string; name: string };
export type ScheduleException = {
  id: string; on_date: string; kind: "cancel" | "move" | "add"; reason: string | null; starts_at: string | null; ends_at: string | null;
  location: string | null; course: string | null; color: string | null; original_day: number | null; original_start: string | null;
};
export type DayBlock = {
  date: string; starts_at: string; ends_at: string; course: string; color: string; provider: string; provider_color: string;
  location: string; is_exception: boolean; exception_kind: string | null; replaces?: string | null;
};
/** A regular class of the student's group (from the school timetable). */
export type GroupClass = { date: string; starts_at: string; ends_at: string; subject: string; room: string | null };

const name = (locale: "es" | "en") => (locale === "es" ? "name_es" : "name_en");

export async function studentHeader(tx: Tx, studentId: string, locale: "es" | "en") {
  const [s] = await tx<{ id: string; name: string; first_name: string; student_code: string; grade: string; group_name: string | null }[]>`
    select s.id, s.first_name || ' ' || s.last_name as name, s.first_name, s.student_code, g.${tx(name(locale))} as grade, gr.name as group_name
    from students s join grades g on g.id = s.grade_id left join groups gr on gr.id = s.group_id
    where s.id = ${studentId}`;
  return s ?? null;
}

/** Active blocks (as of `onDate`) with course/provider info. RLS limits which students are visible. */
export async function activeSlots(tx: Tx, studentId: string, locale: "es" | "en", onDate: string) {
  return tx<Slot[]>`
    select s.id, s.enrollment_id, s.day_of_week, to_char(s.starts_at, 'HH24:MI') as starts_at, to_char(s.ends_at, 'HH24:MI') as ends_at,
           s.location_id, l.name as location, s.effective_from::text, s.effective_to::text, s.bell_period_id,
           c.${tx(name(locale))} as course, c.color, p.short_name as provider, p.color as provider_color
    from schedule_slots s
    join enrollments e on e.id = s.enrollment_id
    join courses c on c.id = e.course_id
    join providers p on p.id = c.provider_id
    join locations l on l.id = s.location_id
    where s.student_id = ${studentId} and e.status = 'active'
      and coalesce(s.effective_to, 'infinity') >= ${onDate}::date
    order by s.day_of_week, s.starts_at, s.effective_from`;
}

export async function weekBlocks(tx: Tx, studentId: string, locale: "es" | "en", anyDate: string) {
  const monday = weekStart(anyDate);
  const days = [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
  const tt = await hasTimetables(tx);
  const rows = await tx<DayBlock[]>`
    select d::date::text as date, to_char(b.starts_at, 'HH24:MI') as starts_at, to_char(b.ends_at, 'HH24:MI') as ends_at,
           c.${tx(name(locale))} as course, c.color, p.short_name as provider, p.color as provider_color,
           l.name as location, b.is_exception, b.exception_kind::text, ${tt ? tx`ss.replaces_subject` : tx`null::text`} as replaces
    from unnest(${days}::date[]) d
    cross join lateral student_schedule_on(${studentId}, d::date) b
    join courses c on c.id = b.course_id
    join providers p on p.id = c.provider_id
    join locations l on l.id = b.location_id
    left join schedule_slots ss on ss.id = b.slot_id
    order by d, b.starts_at`;
  // The group's own classes, except where an IHS block takes their place.
  if (!tt) return { monday, days, blocks: rows, classes: [] as GroupClass[] };
  const classes = await tx<GroupClass[]>`
    select d::date::text as date, to_char(cs.starts_at, 'HH24:MI') as starts_at, to_char(cs.ends_at, 'HH24:MI') as ends_at, cs.subject, cs.room
    from unnest(${days}::date[]) d
    join students s on s.id = ${studentId}
    join class_sessions cs on cs.group_id = s.group_id and cs.day_of_week = extract(isodow from d::date)
      and d::date between coalesce(cs.effective_from, '-infinity'::date) and coalesce(cs.effective_to, 'infinity'::date)
    order by d, cs.starts_at`;
  const free = classes.filter((c) => !rows.some((b) => b.date === c.date && b.starts_at < c.ends_at && c.starts_at < b.ends_at));
  return { monday, days, blocks: rows, classes: free };
}

export async function getStudentScheduleAdmin(userId: string, studentId: string, locale: "es" | "en", today: string) {
  return withUser(userId, async (tx) => {
    const student = await studentHeader(tx, studentId, locale);
    if (!student) return null;
    const tt = await hasTimetables(tx);
    const enrollments = await tx<Enrollment[]>`
      select e.id, e.course_id, c.${tx(name(locale))} as course, c.color, p.short_name as provider, p.color as provider_color,
             e.status, e.start_date::text, e.target_end_date::text,
             (select count(*)::int from schedule_slots s where s.enrollment_id = e.id
                and coalesce(s.effective_to, 'infinity') >= ${today}::date) as weekly_blocks,
             ${tt ? tx`(select string_agg(distinct s.replaces_subject, ', ') from schedule_slots s where s.enrollment_id = e.id
                and s.replaces_subject is not null and coalesce(s.effective_to, 'infinity') >= ${today}::date)` : tx`null::text`} as replaces
      from enrollments e join courses c on c.id = e.course_id join providers p on p.id = c.provider_id
      where e.student_id = ${studentId}
      order by (e.status = 'active') desc, c.${tx(name(locale))}`;
    const groupSubjects = !tt ? [] : await tx<GroupSubject[]>`
      select cs.subject_code || '|' || coalesce(cs.effective_from::text, '') || '|' || coalesce(cs.effective_to::text, '') as key,
             cs.subject_code as code, max(cs.subject) as subject, cs.effective_from::text as from, cs.effective_to::text as to, count(*)::int as hours
      from class_sessions cs join students st on st.group_id = cs.group_id
      where st.id = ${studentId} and cs.subject_code is not null and coalesce(cs.effective_to, 'infinity') >= ${today}::date
      group by cs.subject_code, cs.effective_from, cs.effective_to
      order by cs.effective_from nulls first, max(cs.subject)`;
    const slots = await activeSlots(tx, studentId, locale, today);
    const exceptions = await tx<ScheduleException[]>`
      select x.id, x.on_date::text, x.kind, x.reason, to_char(x.starts_at, 'HH24:MI') as starts_at, to_char(x.ends_at, 'HH24:MI') as ends_at,
             l.name as location, c.${tx(name(locale))} as course, c.color,
             s.day_of_week as original_day, to_char(s.starts_at, 'HH24:MI') as original_start
      from schedule_exceptions x
      left join schedule_slots s on s.id = x.schedule_slot_id
      left join enrollments e on e.id = coalesce(x.enrollment_id, s.enrollment_id)
      left join courses c on c.id = e.course_id
      left join locations l on l.id = x.location_id
      where x.student_id = ${studentId} and x.on_date >= ${today}::date
      order by x.on_date`;
    const bell = await tx<BellPeriod[]>`
      select id, day_of_week, period_number, to_char(starts_at, 'HH24:MI') as starts_at, to_char(ends_at, 'HH24:MI') as ends_at, label
      from bell_periods order by day_of_week, period_number`;
    const locations = await tx<Location[]>`select id, name from locations order by name`;
    const courses = await tx<{ id: string; name: string; provider: string; color: string }[]>`
      select c.id, c.${tx(name(locale))} as name, p.short_name as provider, c.color
      from courses c join providers p on p.id = c.provider_id
      where c.is_active and not exists (
        select 1 from enrollments e where e.student_id = ${studentId} and e.course_id = c.id and e.status in ('active', 'paused'))
      order by p.code, name`;
    const [year] = await tx<{ starts_on: string; ends_on: string }[]>`select starts_on::text, ends_on::text from school_years where is_current`;
    return { student, enrollments, slots, exceptions, bell, locations, courses, year, groupSubjects };
  });
}

/** Overview for the schedules page: one row per student with blocks per course. */
export async function getScheduleOverview(userId: string, locale: "es" | "en", today: string) {
  return withUser(userId, (tx) => tx<{
    id: string; name: string; student_code: string; grade: string; group_name: string | null; blocks: number;
    courses: { name: string; color: string; provider: string; blocks: number }[];
  }[]>`
    select s.id, s.first_name || ' ' || s.last_name as name, s.student_code, g.${tx(name(locale))} as grade, gr.name as group_name,
           coalesce(sum(x.n), 0)::int as blocks,
           coalesce(json_agg(json_build_object('name', c.${tx(name(locale))}, 'color', c.color, 'provider', p.short_name, 'blocks', coalesce(x.n, 0))
             order by c.${tx(name(locale))}) filter (where e.id is not null), '[]') as courses
    from students s
    join grades g on g.id = s.grade_id
    left join groups gr on gr.id = s.group_id
    left join enrollments e on e.student_id = s.id and e.status = 'active'
    left join courses c on c.id = e.course_id
    left join providers p on p.id = c.provider_id
    left join lateral (
      select count(*)::int as n from schedule_slots sl
      where sl.enrollment_id = e.id and coalesce(sl.effective_to, 'infinity') >= ${today}::date
    ) x on true
    where s.is_ihs_active
    group by s.id, g.${tx(name(locale))}, g.sort_order, gr.name
    order by g.sort_order, gr.name, s.last_name`);
}

export async function getWeekForStudent(userId: string, studentId: string, locale: "es" | "en", date: string) {
  return withUser(userId, async (tx) => {
    const student = await studentHeader(tx, studentId, locale);
    if (!student) return null;
    const week = await weekBlocks(tx, studentId, locale, date);
    return { student, ...week };
  });
}

export async function getBulkData(userId: string, locale: "es" | "en") {
  return withUser(userId, async (tx) => {
    const courses = await tx<{ id: string; name: string; provider: string; color: string; provider_color: string }[]>`
      select c.id, c.${tx(name(locale))} as name, p.short_name as provider, c.color, p.color as provider_color
      from courses c join providers p on p.id = c.provider_id where c.is_active order by p.code, name`;
    const enrolled = await tx<{ course_id: string; student_id: string; name: string; grade: string; group_name: string | null }[]>`
      select e.course_id, s.id as student_id, s.first_name || ' ' || s.last_name as name, g.${tx(name(locale))} as grade, gr.name as group_name
      from enrollments e join students s on s.id = e.student_id join grades g on g.id = s.grade_id left join groups gr on gr.id = s.group_id
      where e.status = 'active' order by g.sort_order, s.last_name`;
    const bell = await tx<BellPeriod[]>`
      select id, day_of_week, period_number, to_char(starts_at, 'HH24:MI') as starts_at, to_char(ends_at, 'HH24:MI') as ends_at, label
      from bell_periods order by day_of_week, period_number`;
    const locations = await tx<Location[]>`select id, name from locations order by name`;
    return { courses, enrolled, bell, locations };
  });
}

export async function bellGuide(userId: string) {
  return withUser(userId, (tx) => tx<{ starts_at: string; ends_at: string }[]>`
    select to_char(starts_at, 'HH24:MI') as starts_at, to_char(ends_at, 'HH24:MI') as ends_at
    from bell_periods where day_of_week = 1 order by period_number`);
}

/** The student linked to the signed-in student account, or the parent's children. */
export async function myStudents(userId: string) {
  return withUser(userId, (tx) => tx<{ id: string; first_name: string; name: string }[]>`
    select s.id, s.first_name, s.first_name || ' ' || s.last_name as name from students s
    where s.id = current_student_id() or parent_can_see_student(s.id)
    order by s.first_name`);
}
