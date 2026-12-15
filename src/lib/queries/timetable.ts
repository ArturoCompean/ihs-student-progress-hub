import "server-only";
import { withUser } from "@/lib/db";

/** Subject abbreviations with the groups where each one appears in the current timetables. */
export async function getSubjects(userId: string) {
  return withUser(userId, (tx) => tx<{ id: string; level: string; code: string; name: string; groups: string }[]>`
    select s.id, s.level, s.code, s.name,
           coalesce(string_agg(distinct gr.sort_order || '° ' || g.name, ', ' order by gr.sort_order || '° ' || g.name), '') as groups
    from school_subjects s
    left join class_sessions cs on cs.subject_code = s.code_key
    left join groups g on g.id = cs.group_id
    left join grades gr on gr.id = g.grade_id
      and s.level = case when gr.sort_order >= 10 then 'preparatoria' else 'secundaria' end
    group by s.id
    order by s.level desc, s.code`);
}

/** Groups that already have a timetable, per semester. */
export async function getTimetableStatus(userId: string) {
  return withUser(userId, (tx) => tx<{ from: string; to: string | null; groups: number; classes: number }[]>`
    select to_char(effective_from, 'YYYY-MM-DD') as from, to_char(effective_to, 'YYYY-MM-DD') as to,
           count(distinct group_id)::int as groups, count(*)::int as classes
    from class_sessions where timetable_import_id is not null
    group by effective_from, effective_to order by effective_from desc`);
}
