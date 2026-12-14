import "server-only";
import { withUser } from "@/lib/db";
import type { AcademicStatus } from "@/lib/status";

export type RequestState = { status: string; created_at: string; resolved_at: string | null; locked_until: string | null };

/** The latest update request per course (key "all" = whole student) and until when a new one is blocked. */
export async function getRequestStates(userId: string, studentId: string): Promise<Record<string, RequestState>> {
  const rows = await withUser(userId, (tx) => tx<(RequestState & { k: string })[]>`
    select distinct on (coalesce(r.enrollment_id::text, 'all')) coalesce(r.enrollment_id::text, 'all') as k, r.status::text, r.created_at::text,
           r.resolved_at::text,
           case when r.status in ('pending','in_progress') then null
                else (r.created_at + make_interval(days => s.update_request_cooldown_days))::date::text end as locked_until
    from progress_update_requests r cross join app_settings s
    where r.student_id = ${studentId}
    order by coalesce(r.enrollment_id::text, 'all'), r.created_at desc`);
  const out: Record<string, RequestState> = {};
  for (const { k, ...r } of rows) out[k] = r;
  return out;
}

export type ChildCourse = { enrollment_id: string; course: string; color: string; provider: string; progress_pct: number | null; expected_pct: number | null; grade_pct: number | null; academic_status: AcademicStatus };
export type ChildOverview = { id: string; first_name: string; name: string; grade: string; group_name: string | null; courses: ChildCourse[]; pending: number };

/** A parent's children (only those RLS lets them see), with each active course's status. */
export async function getChildrenOverview(userId: string, locale: "es" | "en"): Promise<ChildOverview[]> {
  const col = locale === "es" ? "name_es" : "name_en";
  return withUser(userId, async (tx) => {
    const kids = await tx<Omit<ChildOverview, "courses" | "pending">[]>`
      select s.id, s.first_name, s.first_name || ' ' || s.last_name as name, g.${tx(col)} as grade, gr.name as group_name
      from students s join grades g on g.id = s.grade_id left join groups gr on gr.id = s.group_id
      where public.parent_can_see_student(s.id) order by s.first_name`;
    if (!kids.length) return [];
    const ids = kids.map((k) => k.id);
    const courses = await tx<(ChildCourse & { student_id: string })[]>`
      select v.student_id, v.enrollment_id, c.${tx(col)} as course, c.color, p.short_name as provider, v.progress_pct, v.expected_pct, v.grade_pct, v.academic_status
      from v_enrollment_progress v join courses c on c.id = v.course_id join providers p on p.id = v.provider_id
      where v.student_id = any(${ids}::uuid[]) and v.enrollment_status = 'active' order by c.${tx(col)}`;
    const pend = await tx<{ student_id: string; n: number }[]>`
      select e.student_id, count(*)::int as n from v_current_assignments a join enrollments e on e.id = a.enrollment_id
      where e.student_id = any(${ids}::uuid[]) and a.status in ('pending','in_progress','overdue') group by e.student_id`;
    return kids.map((k) => ({ ...k, courses: courses.filter((c) => c.student_id === k.id), pending: pend.find((p) => p.student_id === k.id)?.n ?? 0 }));
  });
}

/** Header for one student the caller may see (own account or own child), or null. */
export async function getFamilyStudent(userId: string, studentId: string, locale: "es" | "en") {
  const col = locale === "es" ? "name_es" : "name_en";
  const [s] = await withUser(userId, (tx) => tx<{ id: string; first_name: string; name: string; grade: string; group_name: string | null; student_code: string }[]>`
    select s.id, s.first_name, s.first_name || ' ' || s.last_name as name, g.${tx(col)} as grade, gr.name as group_name, s.student_code
    from students s join grades g on g.id = s.grade_id left join groups gr on gr.id = s.group_id
    where s.id = ${studentId} and public.family_can_see_student(s.id)`);
  return s ?? null;
}

export async function myStudentId(userId: string): Promise<string | null> {
  const [s] = await withUser(userId, (tx) => tx<{ id: string }[]>`select current_student_id() as id`);
  return s?.id ?? null;
}
