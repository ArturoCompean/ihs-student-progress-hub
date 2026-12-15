import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { bellGuide, getWeekForStudent, myStudents } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { Card, PageHeader } from "@/components/ui";
import { StudentWeek } from "@/components/schedule/student-week";

export default async function MySchedule({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<{ view?: string; date?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "student");
  const t = await getTranslations();
  const sp = await searchParams;
  const today = schoolToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const view = sp.view === "day" ? "day" : "week";
  const [me] = await myStudents(profile.id);
  if (!me) return null;
  const week = await getWeekForStudent(profile.id, me.id, locale, date);
  const bell = await bellGuide(profile.id);
  return (
    <>
      <PageHeader title={t("nav.mySchedule")} subtitle={t("schedule.subtitle")} />
      <Card className="p-4">
        <StudentWeek studentId={me.id} basePath="/student/schedule" view={view} date={date} today={today} monday={week!.monday} days={week!.days} blocks={week!.blocks} classes={week!.classes} bell={bell} locale={locale} />
      </Card>
    </>
  );
}
