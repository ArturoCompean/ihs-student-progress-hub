import "server-only";
import { hasTimetables } from "./features";
import { withUser } from "@/lib/db";
import type { AcademicStatus } from "@/lib/status";

const name = (locale: "es" | "en") => (locale === "es" ? "name_es" : "name_en");

export type TeacherClass = {
  session_id: string; subject: string; starts_at: string; ends_at: string;
  group_id: string; group_label: string; grade_id: string;
  students: {
    id: string; name: string;
    blocks: { starts_at: string; ends_at: string; course: string; color: string; provider: string; provider_color: string; location: string; is_exception: boolean }[];
  }[];
};

/**
 * The teacher's regular classes on `date`, each with its group's IHS students and the Learning Hub blocks
 * that overlap that class (base schedule + that day's exceptions). RLS limits everything to the teacher's groups.
 */
export async function getTeacherDay(userId: string, locale: "es" | "en", date: string, f: { group?: string; grade?: string }) {
  return withUser(userId, async (tx) => {
    const tt = await hasTimetables(tx);
    const rows = await tx<{
      session_id: string; subject: string; starts_at: string; ends_at: string; group_id: string; group_label: string; grade_id: string;
      student_id: string; student_name: string; b_start: string | null; b_end: string | null; course: string | null; color: string | null;
      provider: string | null; provider_color: string | null; location: string | null; is_exception: boolean | null;
    }[]>`
      select cs.id as session_id, cs.subject, to_char(cs.starts_at, 'HH24:MI') as starts_at, to_char(cs.ends_at, 'HH24:MI') as ends_at,
             gr.id as group_id, g.${tx(name(locale))} || ' ' || gr.name as group_label, g.id as grade_id,
             s.id as student_id, s.first_name || ' ' || s.last_name as student_name,
             to_char(b.starts_at, 'HH24:MI') as b_start, to_char(b.ends_at, 'HH24:MI') as b_end,
             c.${tx(name(locale))} as course, c.color, p.short_name as provider, p.color as provider_color, l.name as location, b.is_exception
      from class_sessions cs
      join groups gr on gr.id = cs.group_id
      join grades g on g.id = gr.grade_id
      join students s on s.group_id = cs.group_id and s.is_ihs_active
      left join lateral student_schedule_on(s.id, ${date}::date) b on b.starts_at < cs.ends_at and cs.starts_at < b.ends_at
      left join courses c on c.id = b.course_id
      left join providers p on p.id = c.provider_id
      left join locations l on l.id = b.location_id
      where cs.teacher_id = current_teacher_id()
        and cs.day_of_week = extract(isodow from ${date}::date)
        ${tt ? tx`and ${date}::date between coalesce(cs.effective_from, '-infinity'::date) and coalesce(cs.effective_to, 'infinity'::date)` : tx``}
        and (${f.group ?? null}::uuid is null or gr.id = ${f.group ?? null}::uuid)
        and (${f.grade ?? null}::uuid is null or g.id = ${f.grade ?? null}::uuid)
      order by cs.starts_at, s.last_name, s.first_name, b.starts_at`;

    const classes = new Map<string, TeacherClass>();
    for (const r of rows) {
      if (!classes.has(r.session_id))
        classes.set(r.session_id, { session_id: r.session_id, subject: r.subject, starts_at: r.starts_at, ends_at: r.ends_at, group_id: r.group_id, group_label: r.group_label, grade_id: r.grade_id, students: [] });
      const cls = classes.get(r.session_id)!;
      let st = cls.students.find((x) => x.id === r.student_id);
      if (!st) cls.students.push((st = { id: r.student_id, name: r.student_name, blocks: [] }));
      if (r.b_start) st.blocks.push({ starts_at: r.b_start, ends_at: r.b_end!, course: r.course!, color: r.color!, provider: r.provider!, provider_color: r.provider_color!, location: r.location!, is_exception: !!r.is_exception });
    }
    return [...classes.values()];
  });
}

export async function getTeacherFilters(userId: string, locale: "es" | "en") {
  return withUser(userId, async (tx) => {
    const groups = await tx<{ id: string; label: string; grade_id: string; grade: string }[]>`
      select gr.id, g.${tx(name(locale))} || ' ' || gr.name as label, g.id as grade_id, g.${tx(name(locale))} as grade
      from teacher_groups tg join groups gr on gr.id = tg.group_id join grades g on g.id = gr.grade_id
      join school_years y on y.id = gr.school_year_id and y.is_current
      where tg.teacher_id = current_teacher_id() order by g.sort_order, gr.name`;
    return { groups, grades: [...new Map(groups.map((g) => [g.grade_id, { id: g.grade_id, name: g.grade }])).values()] };
  });
}

export type TeacherStudent = {
  id: string; name: string; student_code: string; group_id: string; group_label: string;
  courses: { name: string; color: string; provider: string; blocks: number; status: AcademicStatus | null; progress: number | null; expected: number | null }[];
};

/** IHS students in the teacher's groups. Progress fields are null unless the admin lets teachers see grades. */
export async function getTeacherStudents(userId: string, locale: "es" | "en", today: string, f: { group?: string; grade?: string; course?: string }) {
  return withUser(userId, async (tx) => {
    const [settings] = await tx<{ teachers_see_grades: boolean }[]>`select teachers_see_grades from app_settings`;
    const showProgress = !!settings?.teachers_see_grades;
    const students = await tx<TeacherStudent[]>`
      select s.id, s.first_name || ' ' || s.last_name as name, s.student_code, gr.id as group_id, g.${tx(name(locale))} || ' ' || gr.name as group_label,
             coalesce(json_agg(json_build_object(
               'name', c.${tx(name(locale))}, 'color', c.color, 'provider', p.short_name,
               'blocks', (select count(*) from schedule_slots sl where sl.enrollment_id = e.id and coalesce(sl.effective_to, 'infinity') >= ${today}::date),
               'status', case when ${showProgress} then v.academic_status end,
               'progress', case when ${showProgress} then v.progress_pct end,
               'expected', case when ${showProgress} then v.expected_pct end
             ) order by c.${tx(name(locale))}) filter (where e.id is not null), '[]') as courses
      from students s
      join groups gr on gr.id = s.group_id
      join grades g on g.id = gr.grade_id
      join teacher_groups tg on tg.group_id = gr.id and tg.teacher_id = current_teacher_id()
      left join enrollments e on e.student_id = s.id and e.status = 'active'
      left join courses c on c.id = e.course_id
      left join providers p on p.id = c.provider_id
      left join v_enrollment_progress v on v.enrollment_id = e.id
      where s.is_ihs_active
        and (${f.group ?? null}::uuid is null or gr.id = ${f.group ?? null}::uuid)
        and (${f.grade ?? null}::uuid is null or g.id = ${f.grade ?? null}::uuid)
        and (${f.course ?? null}::uuid is null or exists (select 1 from enrollments e2 where e2.student_id = s.id and e2.status = 'active' and e2.course_id = ${f.course ?? null}::uuid))
      group by s.id, gr.id, g.sort_order, g.${tx(name(locale))}
      order by g.sort_order, gr.name, s.last_name, s.first_name`;
    const courses = await tx<{ id: string; name: string; provider: string }[]>`
      select distinct c.id, c.${tx(name(locale))} as name, p.short_name as provider
      from enrollments e join courses c on c.id = e.course_id join providers p on p.id = c.provider_id
      where e.status = 'active' order by name`;
    return { students, courses, showProgress };
  });
}

/** Group week matrix: every IHS student of a group × weekday, with the teacher's own classes for that group. */
export async function getGroupWeek(userId: string, locale: "es" | "en", groupId: string, today: string) {
  return withUser(userId, async (tx) => {
    const [group] = await tx<{ id: string; label: string }[]>`
      select gr.id, g.${tx(name(locale))} || ' ' || gr.name as label from groups gr join grades g on g.id = gr.grade_id
      join teacher_groups tg on tg.group_id = gr.id and tg.teacher_id = current_teacher_id() where gr.id = ${groupId}`;
    if (!group) return null;
    const classes = await tx<{ day_of_week: number; starts_at: string; ends_at: string; subject: string }[]>`
      select day_of_week, to_char(starts_at, 'HH24:MI') as starts_at, to_char(ends_at, 'HH24:MI') as ends_at, subject
      from class_sessions where teacher_id = current_teacher_id() and group_id = ${groupId}
        ${(await hasTimetables(tx)) ? tx`and ${today}::date between coalesce(effective_from, '-infinity'::date) and coalesce(effective_to, 'infinity'::date)` : tx``}
      order by day_of_week, starts_at`;
    const blocks = await tx<{ student_id: string; name: string; day_of_week: number | null; starts_at: string | null; ends_at: string | null; course: string | null; color: string | null; provider: string | null }[]>`
      select s.id as student_id, s.first_name || ' ' || s.last_name as name, sl.day_of_week,
             to_char(sl.starts_at, 'HH24:MI') as starts_at, to_char(sl.ends_at, 'HH24:MI') as ends_at,
             c.${tx(name(locale))} as course, c.color, p.short_name as provider
      from students s
      left join schedule_slots sl on sl.student_id = s.id and ${today}::date between sl.effective_from and coalesce(sl.effective_to, 'infinity')
      left join enrollments e on e.id = sl.enrollment_id and e.status = 'active'
      left join courses c on c.id = e.course_id
      left join providers p on p.id = c.provider_id
      where s.group_id = ${groupId} and s.is_ihs_active
      order by s.last_name, s.first_name, sl.day_of_week, sl.starts_at`;
    return { group, classes, blocks };
  });
}
