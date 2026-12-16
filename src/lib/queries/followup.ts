import "server-only";
import { withUser } from "@/lib/db";

type L = "es" | "en";
const col = (l: L) => (l === "en" ? "name_en" : "name_es");

export type RequestItem = {
  id: string; student_id: string; student: string; grade: string; course: string | null; course_color: string | null; provider: string | null;
  requester: string; requester_role: string; note: string | null; status: "pending" | "in_progress" | "resolved" | "cancelled";
  created_at: string; resolved_at: string | null; resolver: string | null; resolution_note: string | null;
  progress_pct: number | null; last_report_date: string | null;
};

export async function getRequests(userId: string, locale: L, status: "open" | "closed") {
  return withUser(userId, (tx) => tx<RequestItem[]>`
    select r.id, s.id as student_id, s.first_name || ' ' || s.last_name as student, g.${tx(col(locale))} as grade,
           c.${tx(col(locale))} as course, c.color as course_color, p.short_name as provider,
           pr.full_name as requester, pr.role::text as requester_role, r.note, r.status::text as status,
           r.created_at::text, r.resolved_at::text, rv.full_name as resolver, r.resolution_note,
           v.progress_pct, v.last_report_date::text
    from progress_update_requests r
    join students s on s.id = r.student_id join grades g on g.id = s.grade_id
    left join enrollments e on e.id = r.enrollment_id left join courses c on c.id = e.course_id left join providers p on p.id = c.provider_id
    left join v_enrollment_progress v on v.enrollment_id = r.enrollment_id
    join profiles pr on pr.id = r.requested_by left join profiles rv on rv.id = r.resolved_by
    where (${status} = 'open' and r.status in ('pending','in_progress')) or (${status} = 'closed' and r.status in ('resolved','cancelled'))
    order by case when ${status} = 'open' then r.created_at end asc, r.resolved_at desc nulls last
    limit 300`);
}

/** An active enrollment a school task can be given to, with what the "several students" filters need. */
export type AssignTarget = { id: string; label: string; student_id: string; group_id: string | null; course_id: string; provider_id: string };

export type AssignmentItem = {
  id: string; title: string; status: string; due_date: string | null; source: "provider_report" | "admin_manual"; report_date: string | null;
  student_id: string; student: string; course: string; course_color: string; provider: string; enrollment_id: string;
};
export type AssignmentFilters = { q?: string; provider?: string; when?: "overdue" | "week" | "all"; source?: "provider_report" | "admin_manual" };

/** Current pending assignments: the latest provider list per course plus manual ones. Nothing older. */
export async function getAssignments(userId: string, locale: L, f: AssignmentFilters) {
  const q = f.q?.trim() ? `%${f.q.trim()}%` : null;
  return withUser(userId, async (tx) => {
    const rows = await tx<AssignmentItem[]>`
      select a.id, a.title, a.status::text, a.due_date::text, a.source::text as source, a.report_date::text,
             s.id as student_id, s.first_name || ' ' || s.last_name as student, c.${tx(col(locale))} as course, c.color as course_color,
             p.short_name as provider, e.id as enrollment_id
      from v_current_assignments a join enrollments e on e.id = a.enrollment_id and e.status = 'active'
      join students s on s.id = e.student_id join courses c on c.id = e.course_id join providers p on p.id = c.provider_id
      where a.status in ('pending','in_progress','overdue')
        and (${q}::text is null or s.first_name || ' ' || s.last_name ilike ${q} or a.title ilike ${q})
        and (${f.provider ?? null}::uuid is null or p.id = ${f.provider ?? null}::uuid)
        and (${f.source ?? null}::text is null or a.source::text = ${f.source ?? null})
        and (${f.when ?? "all"} = 'all' or (${f.when ?? "all"} = 'overdue' and a.due_date < current_date)
             or (${f.when ?? "all"} = 'week' and a.due_date between current_date and current_date + 7))
      order by a.due_date asc nulls last, s.last_name
      limit 500`;
    const providers = await tx<{ id: string; name: string }[]>`select id, short_name as name from providers order by code`;
    const enrollments = await tx<AssignTarget[]>`
      select e.id, s.last_name || ', ' || s.first_name || ' · ' || c.${tx(col(locale))} as label,
             s.id as student_id, s.group_id, c.id as course_id, c.provider_id
      from enrollments e join students s on s.id = e.student_id join courses c on c.id = e.course_id
      join school_years y on y.id = e.school_year_id and y.is_current
      where e.status = 'active' order by s.last_name, s.first_name, 2`;
    const groups = await tx<{ id: string; label: string }[]>`
      select gr.id, g.${tx(col(locale))} || ' ' || gr.name as label from groups gr join grades g on g.id = gr.grade_id
      join school_years y on y.id = gr.school_year_id and y.is_current order by g.sort_order, gr.name`;
    const courses = await tx<{ id: string; label: string; provider_id: string }[]>`
      select c.id, c.${tx(col(locale))} as label, c.provider_id from courses c
      where exists (select 1 from enrollments e where e.course_id = c.id and e.status = 'active') order by 2`;
    return { rows, providers, enrollments, groups, courses };
  });
}

export type InterventionItem = {
  id: string; student_id: string; student: string; grade: string; occurred_on: string; reason: string;
  contacted_student: boolean; contacted_parents: boolean; contacted_provider: boolean; agreements: string | null;
  follow_up_on: string | null; outcome: string | null; author: string | null; notes: string | null;
};

/** Follow-up records. `notes` (confidential) only comes back for admins: RLS hides the table from everyone else. */
export async function getInterventions(userId: string, locale: L, f: { q?: string; open?: boolean; student?: string }) {
  const q = f.q?.trim() ? `%${f.q.trim()}%` : null;
  return withUser(userId, async (tx) => {
    const rows = await tx<InterventionItem[]>`
      select i.id, s.id as student_id, s.first_name || ' ' || s.last_name as student, g.${tx(col(locale))} as grade,
             i.occurred_on::text, i.reason, i.contacted_student, i.contacted_parents, i.contacted_provider, i.agreements,
             i.follow_up_on::text, i.outcome, a.full_name as author, n.notes
      from interventions i join students s on s.id = i.student_id join grades g on g.id = s.grade_id
      left join profiles a on a.id = i.created_by left join intervention_notes n on n.intervention_id = i.id
      where (${q}::text is null or s.first_name || ' ' || s.last_name ilike ${q} or i.reason ilike ${q})
        and (${f.open ?? false} = false or i.outcome is null)
        and (${f.student ?? null}::uuid is null or i.student_id = ${f.student ?? null}::uuid)
      order by (i.outcome is null) desc, coalesce(i.follow_up_on, i.occurred_on) asc
      limit 300`;
    const students = await tx<{ id: string; label: string }[]>`
      select id, last_name || ', ' || first_name || ' · ' || student_code as label from students where is_ihs_active order by last_name, first_name`;
    return { rows, students };
  });
}
