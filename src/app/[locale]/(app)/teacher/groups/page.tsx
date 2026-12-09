import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalendarRange, Info } from "lucide-react";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guard";
import { getTeacherFilters, getTeacherStudents } from "@/lib/queries/teacher";
import { schoolToday } from "@/lib/queries/student";
import { Card, CourseChip, PageHeader, ProgressCompare, StatusBadge } from "@/components/ui";
import { Link } from "@/i18n/navigation";

const schema = z.object({
  group: z.string().uuid().optional().catch(undefined),
  grade: z.string().uuid().optional().catch(undefined),
  course: z.string().uuid().optional().catch(undefined),
});

export default async function TeacherGroups({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "teacher");
  const t = await getTranslations();
  const f = schema.parse(Object.fromEntries(Object.entries(await searchParams).filter(([, v]) => v)));
  const [{ students, courses, showProgress }, filters] = await Promise.all([
    getTeacherStudents(profile.id, locale, schoolToday(), f),
    getTeacherFilters(profile.id, locale),
  ]);
  const byGroup = filters.groups.map((g) => ({ ...g, students: students.filter((s) => s.group_id === g.id) })).filter((g) => g.students.length || !f.group);
  const select = "rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

  return (
    <>
      <PageHeader title={t("teacher.groupsTitle")} subtitle={t("teacher.groupsSubtitle")} />
      <Card className="mb-5 p-3">
        <form className="flex flex-wrap items-center gap-2">
          <select name="grade" defaultValue={f.grade ?? ""} className={select} aria-label={t("students.grade")}>
            <option value="">{t("students.grade")}: {t("common.all")}</option>
            {filters.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select name="group" defaultValue={f.group ?? ""} className={select} aria-label={t("students.group")}>
            <option value="">{t("students.group")}: {t("common.all")}</option>
            {filters.groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
          </select>
          <select name="course" defaultValue={f.course ?? ""} className={select} aria-label={t("students.course")}>
            <option value="">{t("students.course")}: {t("common.all")}</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.provider}</option>)}
          </select>
          <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800">{t("common.search")}</button>
          {Object.keys(f).length > 0 && <Link href="/teacher/groups" className="px-2 text-xs font-semibold text-muted hover:text-ink">{t("common.clear")}</Link>}
        </form>
      </Card>
      {!showProgress && (
        <p className="mb-4 flex items-center gap-2 text-xs text-muted"><Info className="h-3.5 w-3.5" />{t("teacher.progressHidden")}</p>
      )}
      <div className="space-y-5">
        {byGroup.map((g) => (
          <Card key={g.id}>
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-bold">{g.label}</h2>
                <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted ring-1 ring-line">{g.students.length}</span>
              </div>
              <Link href={`/teacher/schedules?group=${g.id}`} className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">
                <CalendarRange className="h-3.5 w-3.5" /> {t("teacher.weekTitle")}
              </Link>
            </div>
            {g.students.length === 0 ? (
              <p className="px-5 py-5 text-sm text-muted">{t("teacher.noIhsStudents")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {g.students.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-start gap-4 px-5 py-3.5">
                    <div className="w-44 shrink-0">
                      <Link href={`/teacher/students/${s.id}`} className="text-sm font-semibold hover:underline">{s.name}</Link>
                      <p className="text-xs text-muted">{s.student_code}</p>
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      {s.courses.map((c) => (
                        <div key={c.name} className="flex flex-wrap items-center gap-3">
                          <CourseChip name={c.name} color={c.color} provider={c.provider} />
                          <span className="text-xs text-muted">{t("schedule.blocksPerWeek", { count: c.blocks })}</span>
                          {showProgress && c.status && (
                            <>
                              <div className="w-40"><ProgressCompare actual={c.progress} expected={c.expected} status={c.status} compact /></div>
                              <StatusBadge status={c.status} label={t(`status.${c.status}`)} />
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
