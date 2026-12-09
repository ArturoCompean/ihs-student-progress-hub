import "server-only";
import { withUser } from "@/lib/db";
import type { AcademicStatus } from "@/lib/status";

export type Kpis = {
  students: number; enrollments: number; at_risk: number; attention: number; review: number;
  requests: number; avg_progress: number | null; avg_expected: number | null;
};
export type ProviderSummary = {
  id: string; code: string; name: string; short_name: string; color: string; cadence: number;
  last_report_date: string | null; last_uploaded_at: string | null; enrollments: number; avg_progress: number | null; stale_days: number;
};
export type AttentionRow = {
  enrollment_id: string; student_id: string; student_name: string; student_code: string; grade: string; group_name: string | null;
  course: string; course_color: string; provider: string; provider_color: string;
  progress_pct: number | null; expected_pct: number; gap_pct: number | null; academic_status: AcademicStatus; last_report_date: string | null;
};
export type RequestRow = { id: string; student_name: string; course: string | null; course_color: string | null; requester: string; note: string | null; created_at: string };
export type FollowUpRow = { id: string; student_name: string; reason: string; follow_up_on: string };

export async function getAdminDashboard(userId: string, locale: "es" | "en") {
  const nameCol = locale === "es" ? "name_es" : "name_en";
  return withUser(userId, async (tx) => {
    const [kpis] = await tx<Kpis[]>`
      select
        (select count(*)::int from students where is_ihs_active) as students,
        count(*)::int as enrollments,
        count(*) filter (where academic_status = 'at_risk')::int as at_risk,
        count(*) filter (where academic_status = 'attention')::int as attention,
        count(*) filter (where academic_status = 'review')::int as review,
        (select count(*)::int from progress_update_requests where status in ('pending', 'in_progress')) as requests,
        round(avg(progress_pct), 1) as avg_progress,
        round(avg(expected_pct), 1) as avg_expected
      from v_enrollment_progress where enrollment_status = 'active'`;

    const providers = await tx<ProviderSummary[]>`
      select p.id, p.code, p.name, p.short_name, p.color, p.report_cadence_days as cadence,
             r.report_date::text as last_report_date, r.uploaded_at::text as last_uploaded_at,
             coalesce(v.n, 0)::int as enrollments, v.avg_progress,
             coalesce(current_date - r.report_date, 9999)::int as stale_days
      from providers p
      left join lateral (
        select report_date, uploaded_at from provider_reports
        where provider_id = p.id and status = 'committed' order by report_date desc limit 1
      ) r on true
      left join lateral (
        select count(*) as n, round(avg(progress_pct), 1) as avg_progress
        from v_enrollment_progress where provider_id = p.id and enrollment_status = 'active'
      ) v on true
      order by p.code`;

    const distribution = await tx<{ academic_status: AcademicStatus; n: number }[]>`
      select academic_status, count(*)::int as n from v_enrollment_progress
      where enrollment_status = 'active' group by academic_status`;

    const attention = await tx<AttentionRow[]>`
      select v.enrollment_id, s.id as student_id, s.first_name || ' ' || s.last_name as student_name, s.student_code,
             g.${tx(nameCol)} as grade, gr.name as group_name,
             c.${tx(nameCol)} as course, c.color as course_color, p.short_name as provider, p.color as provider_color,
             v.progress_pct, v.expected_pct, v.gap_pct, v.academic_status, v.last_report_date::text
      from v_enrollment_progress v
      join students s on s.id = v.student_id
      join grades g on g.id = s.grade_id
      left join groups gr on gr.id = s.group_id
      join courses c on c.id = v.course_id
      join providers p on p.id = v.provider_id
      where v.enrollment_status = 'active' and v.academic_status in ('at_risk', 'attention', 'review')
      order by (v.academic_status = 'review') desc, v.gap_pct asc nulls last
      limit 10`;

    const requests = await tx<RequestRow[]>`
      select r.id, s.first_name || ' ' || s.last_name as student_name, c.${tx(nameCol)} as course, c.color as course_color,
             pr.full_name as requester, r.note, r.created_at::text
      from progress_update_requests r
      join students s on s.id = r.student_id
      left join enrollments e on e.id = r.enrollment_id
      left join courses c on c.id = e.course_id
      join profiles pr on pr.id = r.requested_by
      where r.status in ('pending', 'in_progress')
      order by r.created_at desc limit 5`;

    const followUps = await tx<FollowUpRow[]>`
      select i.id, s.first_name || ' ' || s.last_name as student_name, i.reason, i.follow_up_on::text
      from interventions i join students s on s.id = i.student_id
      where i.follow_up_on >= current_date and i.outcome is null
      order by i.follow_up_on limit 5`;

    return { kpis, providers, distribution, attention, requests, followUps };
  });
}

export type StudentListRow = {
  id: string; name: string; student_code: string; grade: string; group_name: string | null;
  overall: number | null; overall_expected: number | null; statuses: AcademicStatus[];
  courses: { name: string; color: string; provider: string; status: AcademicStatus; progress: number | null }[];
};
export type StudentFilters = { q?: string; grade?: string; group?: string; provider?: string; course?: string; status?: string };

export async function getStudentList(userId: string, locale: "es" | "en", f: StudentFilters) {
  const nameCol = locale === "es" ? "name_es" : "name_en";
  const q = f.q?.trim() ? `%${f.q.trim()}%` : null;
  return withUser(userId, async (tx) => {
    const rows = await tx<StudentListRow[]>`
      select s.id, s.first_name || ' ' || s.last_name as name, s.student_code,
             g.${tx(nameCol)} as grade, gr.name as group_name,
             round(avg(v.progress_pct), 1) as overall, round(avg(v.expected_pct), 1) as overall_expected,
             coalesce(array_agg(v.academic_status) filter (where v.enrollment_id is not null), '{}') as statuses,
             coalesce(json_agg(json_build_object(
               'name', c.${tx(nameCol)}, 'color', c.color, 'provider', p.short_name,
               'status', v.academic_status, 'progress', v.progress_pct
             ) order by c.${tx(nameCol)}) filter (where v.enrollment_id is not null), '[]') as courses
      from students s
      join grades g on g.id = s.grade_id
      left join groups gr on gr.id = s.group_id
      left join v_enrollment_progress v on v.student_id = s.id and v.enrollment_status = 'active'
      left join courses c on c.id = v.course_id
      left join providers p on p.id = v.provider_id
      where s.is_ihs_active
        and (${q}::text is null or s.first_name || ' ' || s.last_name ilike ${q} or s.student_code ilike ${q})
        and (${f.grade ?? null}::uuid is null or s.grade_id = ${f.grade ?? null}::uuid)
        and (${f.group ?? null}::uuid is null or s.group_id = ${f.group ?? null}::uuid)
        and (${f.provider ?? null}::uuid is null or exists (
          select 1 from enrollments e join courses c2 on c2.id = e.course_id
          where e.student_id = s.id and c2.provider_id = ${f.provider ?? null}::uuid))
        and (${f.course ?? null}::uuid is null or exists (
          select 1 from enrollments e3 where e3.student_id = s.id and e3.status = 'active' and e3.course_id = ${f.course ?? null}::uuid))
        and (${f.status ?? null}::text is null or exists (
          select 1 from v_enrollment_progress v2 where v2.student_id = s.id and v2.academic_status = ${f.status ?? null}::text))
      group by s.id, g.${tx(nameCol)}, g.sort_order, gr.name
      order by g.sort_order, gr.name, s.last_name, s.first_name`;

    const grades = await tx<{ id: string; name: string }[]>`select id, ${tx(nameCol)} as name from grades order by sort_order`;
    const groups = await tx<{ id: string; name: string }[]>`
      select gr.id, g.${tx(nameCol)} || ' ' || gr.name as name
      from groups gr join grades g on g.id = gr.grade_id
      join school_years y on y.id = gr.school_year_id and y.is_current
      order by g.sort_order, gr.name`;
    const providers = await tx<{ id: string; name: string }[]>`select id, short_name as name from providers order by code`;
    const courses = await tx<{ id: string; name: string; provider: string }[]>`
      select c.id, c.${tx(nameCol)} as name, p.short_name as provider from courses c join providers p on p.id = c.provider_id
      where c.is_active order by c.${tx(nameCol)}`;
    return { rows, grades, groups, providers, courses };
  });
}

export type TeacherRow = {
  id: string; name: string; email: string; employee_code: string | null; classes: number; ihs_students: number;
  groups: { id: string; label: string; subject: string | null }[];
};

export async function getTeachersAdmin(userId: string, locale: "es" | "en") {
  const nameCol = locale === "es" ? "name_es" : "name_en";
  return withUser(userId, async (tx) => {
    const teachers = await tx<TeacherRow[]>`
      select t.id, t.first_name || ' ' || t.last_name as name, t.email, t.employee_code,
             (select count(*)::int from class_sessions cs where cs.teacher_id = t.id) as classes,
             (select count(distinct s.id)::int from teacher_groups tg2 join students s on s.group_id = tg2.group_id and s.is_ihs_active where tg2.teacher_id = t.id) as ihs_students,
             coalesce(json_agg(json_build_object('id', gr.id, 'label', g.${tx(nameCol)} || ' ' || gr.name, 'subject', tg.regular_subject)
               order by g.sort_order, gr.name) filter (where gr.id is not null), '[]') as groups
      from teachers t
      left join teacher_groups tg on tg.teacher_id = t.id
      left join groups gr on gr.id = tg.group_id
      left join grades g on g.id = gr.grade_id
      group by t.id order by t.last_name, t.first_name`;
    const groups = await tx<{ id: string; label: string }[]>`
      select gr.id, g.${tx(nameCol)} || ' ' || gr.name as label from groups gr join grades g on g.id = gr.grade_id
      join school_years y on y.id = gr.school_year_id and y.is_current order by g.sort_order, gr.name`;
    return { teachers, groups };
  });
}
