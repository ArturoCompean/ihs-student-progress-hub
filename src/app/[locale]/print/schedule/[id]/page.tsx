import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { redirect } from "@/i18n/navigation";
import { getCurrentProfile } from "@/lib/auth/session";
import { bellGuide, getWeekForStudent } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { isoDow } from "@/lib/schedule";
import { WeekGrid } from "@/components/schedule/week-grid";
import { BrandMark } from "@/components/brand";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

/** Printable weekly schedule. Access is decided by RLS: unauthorised users simply get "not found". */
export default async function PrintSchedule({ params, searchParams }: { params: Promise<{ locale: "es" | "en"; id: string }>; searchParams: Promise<{ date?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const profile = await getCurrentProfile();
  if (!profile) return redirect({ href: "/login", locale });
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : schoolToday();
  const week = await getWeekForStudent(profile.id, id, locale, date);
  if (!week) notFound();
  const bell = await bellGuide(profile.id);
  const t = await getTranslations();
  const format = await getFormatter();
  const fmt = (d: string, o: Record<string, string>) => format.dateTime(new Date(d + "T12:00:00"), o as never);

  return (
    <main className="mx-auto max-w-5xl bg-white p-8 text-slate-900 print:p-0">
      <header className="mb-6 flex items-center justify-between border-b border-slate-200 pb-4">
        <div className="flex items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <div>
            <p className="font-display text-lg font-bold">{week.student.name}</p>
            <p className="text-xs text-slate-500">{week.student.grade} {week.student.group_name} · {week.student.student_code} · {t("app.school")}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold">{t("schedule.title")}</p>
          <p className="text-xs text-slate-500">{t("schedule.weekOf", { date: fmt(week.monday, { day: "numeric", month: "long", year: "numeric" }) })}</p>
        </div>
      </header>
      <WeekGrid
        blocks={week.blocks.map((b, i) => ({ key: String(i), day: isoDow(b.date), starts_at: b.starts_at, ends_at: b.ends_at, course: b.course, color: b.color, provider: b.provider, provider_color: b.provider_color, location: b.location, badge: b.is_exception ? "!" : undefined }))}
        periods={bell}
        dayLabels={Object.fromEntries(week.days.map((d) => [isoDow(d), fmt(d, { day: "numeric", month: "short" })]))}
        pxPerMinute={1.3}
      />
      <PrintButton label={t("schedule.print")} />
    </main>
  );
}
