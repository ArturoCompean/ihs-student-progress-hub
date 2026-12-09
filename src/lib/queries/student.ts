import "server-only";
import { withUser } from "@/lib/db";
import type { AcademicStatus } from "@/lib/status";

export type ScheduleBlock = {
  starts_at: string; ends_at: string; course: string; color: string; provider: string; provider_color: string;
  location: string; is_exception: boolean;
};
export type CourseProgress = {
  enrollment_id: string; course: string; color: string; provider: string; progress_pct: number | null; expected_pct: number;
  grade_pct: number | null; academic_status: AcademicStatus;
};

/** School-local date (America/Mexico_City) as YYYY-MM-DD. */
export function schoolToday(tz = "America/Mexico_City") {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export async function getStudentHome(userId: string, locale: "es" | "en", date: string) {
  const nameCol = locale === "es" ? "name_es" : "name_en";
  return withUser(userId, async (tx) => {
    const [student] = await tx<{ id: string; first_name: string }[]>`select id, first_name from students where id = current_student_id()`;
    if (!student) return null;
    const blocks = await tx<ScheduleBlock[]>`
      select to_char(b.starts_at, 'HH24:MI') as starts_at, to_char(b.ends_at, 'HH24:MI') as ends_at,
             c.${tx(nameCol)} as course, c.color, p.short_name as provider, p.color as provider_color,
             l.name as location, b.is_exception
      from student_schedule_on(${student.id}, ${date}::date) b
      join courses c on c.id = b.course_id
      join providers p on p.id = c.provider_id
      join locations l on l.id = b.location_id
      order by b.starts_at`;
    const [next] = await tx<{ day: number }[]>`
      select day_of_week as day from schedule_slots
      where student_id = ${student.id} and day_of_week > extract(isodow from ${date}::date)
        and ${date}::date between effective_from and coalesce(effective_to, 'infinity')
      order by day_of_week limit 1`;
    const courses = await tx<CourseProgress[]>`
      select v.enrollment_id, c.${tx(nameCol)} as course, c.color, p.short_name as provider,
             v.progress_pct, v.expected_pct, v.grade_pct, v.academic_status
      from v_enrollment_progress v join courses c on c.id = v.course_id join providers p on p.id = v.provider_id
      where v.student_id = ${student.id} and v.enrollment_status = 'active'
      order by c.${tx(nameCol)}`;
    return { student, blocks, nextDay: next?.day ?? null, courses };
  });
}

/** School-local time (HH:MM). */
export function schoolNow(tz = "America/Mexico_City") {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}
