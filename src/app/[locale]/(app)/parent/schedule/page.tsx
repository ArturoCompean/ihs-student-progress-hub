import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { bellGuide, getWeekForStudent, myStudents } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { Card, PageHeader } from "@/components/ui";
import { StudentWeek } from "@/components/schedule/student-week";
import { Link } from "@/i18n/navigation";

export default async function ChildSchedule({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<{ view?: string; date?: string; child?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "parent");
  const t = await getTranslations();
  const sp = await searchParams;
  const today = schoolToday();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : today;
  const view = sp.view === "day" ? "day" : "week";
  const children = await myStudents(profile.id);
  if (!children.length) return <p className="text-sm text-muted">{t("parent.noChildren")}</p>;
  // Only a child returned by RLS can be selected.
  const child = children.find((c) => c.id === sp.child) ?? children[0];
  const week = await getWeekForStudent(profile.id, child.id, locale, date);
  const bell = await bellGuide(profile.id);
  return (
    <>
      <PageHeader title={t("parent.childSchedule", { name: child.first_name })} subtitle={t("schedule.subtitle")} />
      {children.length > 1 && (
        <div className="mb-4 flex gap-2">
          {children.map((c) => (
            <Link key={c.id} href={`/parent/schedule?child=${c.id}&view=${view}&date=${date}`} className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${c.id === child.id ? "bg-brand-700 text-white ring-brand-700" : "bg-card ring-line hover:bg-surface"}`}>{c.name}</Link>
          ))}
        </div>
      )}
      <Card className="p-4">
        <StudentWeek studentId={child.id} basePath="/parent/schedule" extraQuery={`&child=${child.id}`} view={view} date={date} today={today} monday={week!.monday} days={week!.days} blocks={week!.blocks} classes={week!.classes} bell={bell} locale={locale} />
      </Card>
    </>
  );
}
