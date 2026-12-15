import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalendarRange, Layers } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getScheduleOverview } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { Card, PageHeader } from "@/components/ui";
import { Link } from "@/i18n/navigation";

export default async function SchedulesPage({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const rows = await getScheduleOverview(profile.id, locale, schoolToday());
  const missing = rows.reduce((n, r) => n + r.courses.filter((c) => c.blocks === 0).length, 0);

  return (
    <>
      <PageHeader
        title={t("schedule.title")}
        subtitle={t("schedule.subtitle")}
        action={profile.role === "admin" && (
          <div className="flex flex-wrap gap-2">
          <Link href="/admin/schedules/timetables" data-testid="open-timetables" className="inline-flex items-center gap-2 rounded-lg border border-line bg-card px-4 py-2 text-sm font-semibold shadow-sm hover:bg-surface">
            <CalendarRange className="h-4 w-4" /> {t("timetable.open")}
          </Link>
          <Link href="/admin/schedules/bulk" className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800">
            <Layers className="h-4 w-4" /> {t("schedule.bulk")}
          </Link>
          </div>
        )}
      />
      {missing > 0 && (
        <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-800 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300">
          {t("schedule.overview.missing", { count: missing })}
        </p>
      )}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr className="border-b border-line">
                <th className="px-5 py-3 font-medium">{t("schedule.overview.student")}</th>
                <th className="px-3 py-3 font-medium">{t("schedule.overview.courses")}</th>
                <th className="px-5 py-3 text-right font-medium">{t("schedule.overview.total")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-line last:border-0 hover:bg-surface/60">
                  <td className="whitespace-nowrap px-5 py-3">
                    <Link href={`/admin/students/${r.id}`} className="font-semibold hover:text-brand-600 hover:underline dark:hover:text-brand-300">{r.name}</Link>
                    <p className="text-xs text-muted">{r.grade} {r.group_name} · {r.student_code}</p>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {r.courses.map((c) => (
                        <span key={c.name} className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs ring-1 ring-inset ${c.blocks === 0 ? "bg-amber-50 text-amber-800 ring-amber-600/30 dark:bg-amber-500/10 dark:text-amber-300" : "ring-line"}`}>
                          <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                          {c.name} <b className="tabular-nums">×{c.blocks}</b>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-right font-semibold tabular-nums">{r.blocks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
