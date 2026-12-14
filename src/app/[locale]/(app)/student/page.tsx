import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { MapPin } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getStudentHome, schoolToday } from "@/lib/queries/student";
import { Link } from "@/i18n/navigation";
import { Card, CardHeader, PageHeader, ProgressCompare, StatusBadge } from "@/components/ui";

export default async function StudentHome({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<{ date?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "student");
  const t = await getTranslations();
  const format = await getFormatter();
  const sp = await searchParams;
  // ?date=YYYY-MM-DD lets the demo show any school day.
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : schoolToday();
  const data = await getStudentHome(profile.id, locale, date);
  if (!data) return null;
  const dayLabel = format.dateTime(new Date(date + "T12:00:00"), { weekday: "long", day: "numeric", month: "long" });

  return (
    <>
      <PageHeader title={t("student.greeting", { name: data.student.first_name })} subtitle={dayLabel} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card>
          <CardHeader title={t("student.todayTitle")} subtitle={t("student.todaySubtitle")} />
          {data.blocks.length === 0 ? (
            <div className="px-5 py-8 text-sm text-muted">
              <p>{t("student.noBlocksToday")}</p>
              {data.nextDay && <p className="mt-1">{t("student.nextDay", { day: t(`days.${data.nextDay}`) })}</p>}
            </div>
          ) : (
            <ol className="space-y-3 p-5">
              {data.blocks.map((b, i) => (
                <li key={i} className="flex overflow-hidden rounded-xl border border-line" style={{ background: `${b.color}0d` }}>
                  <span className="w-1.5 shrink-0" style={{ background: b.color }} />
                  <div className="flex flex-1 items-center gap-4 px-4 py-3.5">
                    <div className="w-20 shrink-0 text-sm font-semibold tabular-nums">
                      {b.starts_at}
                      <span className="block text-xs font-normal text-muted">{b.ends_at}</span>
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-sm font-bold uppercase tracking-wide">{b.course}</p>
                      <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: b.provider_color }}>{b.provider}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted"><MapPin className="h-3 w-3" />{b.location}</p>
                      {b.is_exception && <p className="mt-1 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300">{t("student.temporaryChange")}</p>}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card>
          <CardHeader title={t("student.courses")} action={<Link href="/student/courses" className="text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300">{t("family.seeDetail")}</Link>} />
          <ul className="divide-y divide-line">
            {data.courses.map((c) => (
              <li key={c.enrollment_id} className="px-5 py-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
                    {c.course} <span className="font-normal text-muted">· {c.provider}</span>
                  </p>
                  <StatusBadge status={c.academic_status} label={t(`status.${c.academic_status}`)} />
                </div>
                <ProgressCompare actual={c.progress_pct} expected={c.expected_pct} status={c.academic_status} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
