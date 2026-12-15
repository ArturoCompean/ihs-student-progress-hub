import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/guard";
import { bellGuide, getWeekForStudent } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { Card, PageHeader } from "@/components/ui";
import { StudentWeek } from "@/components/schedule/student-week";

/** A student's Learning Hub week, for teachers of that student's group (RLS returns nothing otherwise). */
export default async function TeacherStudent({ params, searchParams }: { params: Promise<{ locale: "es" | "en"; id: string }>; searchParams: Promise<{ view?: string; date?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "teacher");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = await getTranslations();
  const sp = await searchParams;
  const today = schoolToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const view = sp.view === "day" ? "day" : "week";
  const week = await getWeekForStudent(profile.id, id, locale, date);
  if (!week) notFound();
  const bell = await bellGuide(profile.id);
  return (
    <>
      <PageHeader title={t("teacher.studentSchedule", { name: week.student.name })} subtitle={`${week.student.grade} ${week.student.group_name ?? ""} · ${week.student.student_code}`} />
      <Card className="p-4">
        <StudentWeek studentId={id} basePath={`/teacher/students/${id}`} view={view} date={date} today={today} monday={week.monday} days={week.days} blocks={week.blocks} classes={week.classes} bell={bell} locale={locale} />
      </Card>
    </>
  );
}
