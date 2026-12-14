import "server-only";
import { withUser, type Tx } from "@/lib/db";
import type { AcademicStatus } from "@/lib/status";

type L = "es" | "en";
const col = (l: L) => (l === "en" ? "name_en" : "name_es");

export const ALERT_TYPES = ["at_risk", "review", "inactive", "low_grade", "overdue", "stale", "requests", "follow_up"] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export type BoardRow = {
  enrollment_id: string; student_id: string; student: string; student_code: string; grade: string; grade_order: number; group_name: string | null;
  course: string; course_id: string; course_color: string; provider: string; provider_id: string; provider_color: string;
  progress_pct: number | null; expected_pct: number | null; gap_pct: number | null; grade_pct: number | null; grade_letter: string | null;
  activities_missing: number | null; activities_total: number | null; pending_assignments: number;
  last_report_date: string | null; last_activity_at: string | null; days_inactive: number | null; target_end_date: string;
  academic_status: AcademicStatus; low_grade: boolean;
};
export type BoardFilters = { q?: string; grade?: string; group?: string; provider?: string; course?: string; status?: string; alert?: AlertType };

async function settings(tx: Tx) {
  const [s] = await tx<{ inactivity_days: number; stale_report_days: number; passing_grade: number; attention_threshold: number; risk_threshold: number }[]>`
    select inactivity_days, stale_report_days, passing_grade, attention_threshold, risk_threshold from app_settings`;
  return s;
}

/** Every active enrollment with its latest trusted numbers, filtered. RLS limits what each role sees. */
export async function getProgressBoard(userId: string, locale: L, f: BoardFilters) {
  const q = f.q?.trim() ? `%${f.q.trim()}%` : null;
  return withUser(userId, async (tx) => {
    const s = await settings(tx);
    const rows = await tx<BoardRow[]>`
      select v.enrollment_id, s.id as student_id, s.first_name || ' ' || s.last_name as student, s.student_code,
             g.${tx(col(locale))} as grade, g.sort_order as grade_order, gr.name as group_name,
             c.${tx(col(locale))} as course, c.id as course_id, c.color as course_color, p.short_name as provider, p.id as provider_id, p.color as provider_color,
             v.progress_pct, v.expected_pct, v.gap_pct, v.grade_pct, v.grade_letter, v.activities_missing, v.activities_total, v.pending_assignments,
             v.last_report_date::text, v.last_activity_at::text, (current_date - v.last_activity_at)::int as days_inactive,
             v.target_end_date::text, v.academic_status, v.low_grade
      from v_enrollment_progress v
      join students s on s.id = v.student_id join grades g on g.id = s.grade_id left join groups gr on gr.id = s.group_id
      join courses c on c.id = v.course_id join providers p on p.id = v.provider_id
      where v.enrollment_status = 'active' and s.is_ihs_active
        and (${q}::text is null or s.first_name || ' ' || s.last_name ilike ${q} or s.student_code ilike ${q} or c.name_es ilike ${q} or c.name_en ilike ${q})
        and (${f.grade ?? null}::uuid is null or s.grade_id = ${f.grade ?? null}::uuid)
        and (${f.group ?? null}::uuid is null or s.group_id = ${f.group ?? null}::uuid)
        and (${f.provider ?? null}::uuid is null or v.provider_id = ${f.provider ?? null}::uuid)
        and (${f.course ?? null}::uuid is null or v.course_id = ${f.course ?? null}::uuid)
        and (${f.status ?? null}::text is null or v.academic_status = ${f.status ?? null}::text)
        and (${f.alert ?? null}::text is null
             or (${f.alert ?? null} = 'at_risk' and v.academic_status = 'at_risk')
             or (${f.alert ?? null} = 'review' and v.pending_reviews > 0)
             or (${f.alert ?? null} = 'low_grade' and v.low_grade)
             or (${f.alert ?? null} = 'inactive' and v.last_activity_at < current_date - ${s.inactivity_days}::int)
             or (${f.alert ?? null} = 'overdue' and exists (select 1 from v_current_assignments a where a.enrollment_id = v.enrollment_id
                   and a.status in ('pending','in_progress','overdue') and a.due_date < current_date)))
      order by v.gap_pct asc nulls last, s.last_name, s.first_name`;
    const grades = await tx<{ id: string; name: string }[]>`select id, ${tx(col(locale))} as name from grades order by sort_order`;
    const groups = await tx<{ id: string; name: string }[]>`
      select gr.id, g.${tx(col(locale))} || ' ' || gr.name as name from groups gr join grades g on g.id = gr.grade_id
      join school_years y on y.id = gr.school_year_id and y.is_current order by g.sort_order, gr.name`;
    const providers = await tx<{ id: string; name: string }[]>`select id, short_name as name from providers order by code`;
    const courses = await tx<{ id: string; name: string; provider: string }[]>`
      select c.id, c.${tx(col(locale))} as name, p.short_name as provider from courses c join providers p on p.id = c.provider_id
      where c.is_active order by p.code, 2`;
    return { rows, grades, groups, providers, courses, settings: s };
  });
}

export type AlertItem = {
  key: string; student_id: string | null; student: string | null; course: string | null; course_color: string | null; detail: string; date: string | null; href: string;
  progress?: number | null; expected?: number | null; grade?: number | null; days?: number | null;
};

/** Things that need someone to act, by type. Counts are exact; items are the first 8. */
export async function getAlerts(userId: string, locale: L) {
  return withUser(userId, async (tx) => {
    const s = await settings(tx);
    const enr = (extra: ReturnType<Tx>) => tx<AlertItem[]>`
      select v.enrollment_id as key, s.id as student_id, s.first_name || ' ' || s.last_name as student,
             c.${tx(col(locale))} as course, c.color as course_color,
             '' as detail, v.progress_pct as progress, v.expected_pct as expected, v.grade_pct as grade,
             (current_date - v.last_activity_at)::int as days,
             v.last_report_date::text as date, '/admin/students/' || s.id as href
      from v_enrollment_progress v join students s on s.id = v.student_id join courses c on c.id = v.course_id
      where v.enrollment_status = 'active' and s.is_ihs_active and ${extra}
      order by v.gap_pct asc nulls last limit 200`;
    const atRisk = await enr(tx`v.academic_status = 'at_risk'`);
    const review = await enr(tx`v.pending_reviews > 0`);
    const inactive = await enr(tx`v.last_activity_at < current_date - ${s.inactivity_days}::int and coalesce(v.progress_pct, 0) < 100`);
    const lowGrade = await enr(tx`v.low_grade`);
    const overdue = await tx<AlertItem[]>`
      select a.id as key, s.id as student_id, s.first_name || ' ' || s.last_name as student, c.${tx(col(locale))} as course, c.color as course_color,
             a.title as detail, a.due_date::text as date, '/admin/assignments?when=overdue' as href
      from v_current_assignments a join enrollments e on e.id = a.enrollment_id and e.status = 'active'
      join students s on s.id = e.student_id join courses c on c.id = e.course_id
      where a.status in ('pending','in_progress','overdue') and a.due_date < current_date
      order by a.due_date limit 200`;
    const stale = await tx<AlertItem[]>`
      select p.id as key, null as student_id, null as student, p.name as course, p.color as course_color,
             coalesce((current_date - r.report_date)::text, '') as detail, r.report_date::text as date, '/admin/imports' as href
      from providers p left join lateral (select max(report_date) as report_date from provider_reports where provider_id = p.id and status = 'committed') r on true
      where exists (select 1 from enrollments e join courses c on c.id = e.course_id where c.provider_id = p.id and e.status = 'active')
        and (r.report_date is null or r.report_date < current_date - ${s.stale_report_days}::int)
      order by p.code`;
    const requests = await tx<AlertItem[]>`
      select r.id as key, s.id as student_id, s.first_name || ' ' || s.last_name as student, c.${tx(col(locale))} as course, c.color as course_color,
             coalesce(r.note, '') as detail, r.created_at::date::text as date, '/admin/requests' as href
      from progress_update_requests r join students s on s.id = r.student_id
      left join enrollments e on e.id = r.enrollment_id left join courses c on c.id = e.course_id
      where r.status in ('pending','in_progress') order by r.created_at limit 200`;
    const followUp = await tx<AlertItem[]>`
      select i.id as key, s.id as student_id, s.first_name || ' ' || s.last_name as student, null as course, null as course_color,
             i.reason as detail, i.follow_up_on::text as date, '/admin/follow-up' as href
      from interventions i join students s on s.id = i.student_id
      where i.follow_up_on <= current_date + 2 and i.outcome is null order by i.follow_up_on limit 200`;
    const all: Record<AlertType, AlertItem[]> = { at_risk: atRisk, review, inactive, low_grade: lowGrade, overdue, stale, requests, follow_up: followUp };
    return { alerts: all, settings: s };
  });
}

export type HistoryPoint = { date: string; progress: number | null; expected: number | null; grade: number | null; missing: number | null; review: string; report_id: string | null };
export type EnrollmentHistory = {
  enrollment_id: string; course: string; course_color: string; provider: string; status: string; academic_status: AcademicStatus;
  progress_pct: number | null; expected_pct: number | null; grade_pct: number | null; grade_letter: string | null; activities_missing: number | null;
  activities_total: number | null; last_activity_at: string | null; start_date: string; target_end_date: string; points: HistoryPoint[];
  assignments: { id: string; title: string; status: string; due_date: string | null; source: string }[];
};

/** Full progress history for one student (every record, including rejected drops, marked as such). */
export async function getStudentProgress(userId: string, studentId: string, locale: L): Promise<EnrollmentHistory[]> {
  return withUser(userId, async (tx) => {
    const enrollments = await tx<Omit<EnrollmentHistory, "points" | "assignments">[]>`
      select v.enrollment_id, c.${tx(col(locale))} as course, c.color as course_color, p.short_name as provider, v.enrollment_status as status,
             v.academic_status, v.progress_pct, v.expected_pct, v.grade_pct, v.grade_letter, v.activities_missing, v.activities_total,
             v.last_activity_at::text, v.start_date::text, v.target_end_date::text
      from v_enrollment_progress v join courses c on c.id = v.course_id join providers p on p.id = v.provider_id
      where v.student_id = ${studentId}
      order by (v.enrollment_status = 'active') desc, c.${tx(col(locale))}`;
    if (!enrollments.length) return [];
    const ids = enrollments.map((e) => e.enrollment_id);
    const pts = await tx<(HistoryPoint & { enrollment_id: string })[]>`
      select enrollment_id, report_date::text as date, progress_pct as progress, coalesce(provider_expected_pct, expected_pct) as expected,
             grade_pct as grade, activities_missing as missing, review_status::text as review, report_id
      from progress_records where enrollment_id = any(${ids}::uuid[]) order by report_date, created_at`;
    const asg = await tx<{ enrollment_id: string; id: string; title: string; status: string; due_date: string | null; source: string }[]>`
      select enrollment_id, id, title, status::text, due_date::text, source::text from v_current_assignments
      where enrollment_id = any(${ids}::uuid[]) and status in ('pending','in_progress','overdue') order by due_date nulls last`;
    return enrollments.map((e) => ({
      ...e,
      points: pts.filter((p) => p.enrollment_id === e.enrollment_id),
      assignments: asg.filter((a) => a.enrollment_id === e.enrollment_id),
    }));
  });
}
