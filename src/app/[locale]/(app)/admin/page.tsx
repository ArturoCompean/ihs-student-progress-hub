import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { AlertTriangle, BellRing, BookOpen, CalendarClock, GraduationCap, SearchCheck, TrendingUp, Upload } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getAdminDashboard } from "@/lib/queries/admin";
import { STATUSES, statusStyle } from "@/lib/status";
import { Card, CardHeader, CourseChip, PageHeader, ProgressCompare, StatusBadge } from "@/components/ui";
import { Link } from "@/i18n/navigation";

export const metadata = { title: "Admin" };

export default async function AdminDashboard({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const format = await getFormatter();
  const { kpis, providers, distribution, attention, requests, followUps } = await getAdminDashboard(profile.id, locale);
  const today = new Date();
  const total = distribution.reduce((s, d) => s + d.n, 0);
  const gap = kpis.avg_progress !== null && kpis.avg_expected !== null ? Math.round((kpis.avg_progress - kpis.avg_expected) * 10) / 10 : null;
  const fmtDate = (d: string) => format.dateTime(new Date(d + "T12:00:00"), { day: "numeric", month: "short" });

  const kpiCards = [
    { label: t("admin.kpi.students"), value: kpis.students, icon: GraduationCap, tone: "text-brand-600 bg-brand-50 dark:bg-brand-500/10 dark:text-brand-300" },
    { label: t("admin.kpi.enrollments"), value: kpis.enrollments, icon: BookOpen, tone: "text-brand-600 bg-brand-50 dark:bg-brand-500/10 dark:text-brand-300" },
    { label: t("admin.kpi.avgProgress"), value: kpis.avg_progress === null ? "—" : `${Math.round(kpis.avg_progress)}%`, icon: TrendingUp, tone: "text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-300", hint: gap === null ? undefined : t("admin.kpi.vsExpected", { gap: gap > 0 ? `+${gap}` : gap }) },
    { label: t("admin.kpi.atRisk"), value: kpis.at_risk, icon: AlertTriangle, tone: "text-rose-600 bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300", hint: `${kpis.attention} · ${t("admin.kpi.attention")}` },
    { label: t("admin.kpi.review"), value: kpis.review, icon: SearchCheck, tone: "text-violet-600 bg-violet-50 dark:bg-violet-500/10 dark:text-violet-300" },
    { label: t("admin.kpi.requests"), value: kpis.requests, icon: BellRing, tone: "text-amber-600 bg-amber-50 dark:bg-amber-500/10 dark:text-amber-300" },
  ];

  return (
    <>
      <PageHeader
        title={t("admin.greeting", { name: profile.full_name.split(" ")[0] })}
        subtitle={t("admin.subtitle", { date: format.dateTime(today, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) })}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpiCards.map((k) => (
          <Card key={k.label} className="p-4">
            <span className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${k.tone}`}>
              <k.icon className="h-4 w-4" />
            </span>
            <p className="mt-3 font-display text-2xl font-extrabold tabular-nums tracking-tight">{k.value}</p>
            <p className="mt-0.5 text-xs font-medium text-muted">{k.label}</p>
            {k.hint && <p className="mt-1 text-[11px] text-muted">{k.hint}</p>}
          </Card>
        ))}
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        {providers.map((p) => {
          const stale = p.stale_days > p.cadence;
          return (
            <Card key={p.id} className="relative overflow-hidden p-5">
              <span className="absolute inset-x-0 top-0 h-1" style={{ background: p.color }} />
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: p.color }}>{p.short_name}</p>
                  <p className="mt-0.5 font-display text-sm font-bold">{p.name}</p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${stale ? "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300" : "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300"}`}>
                  {stale ? t("admin.providers.stale") : t("admin.providers.fresh")}
                </span>
              </div>
              <dl className="mt-4 grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-[11px] text-muted">{t("admin.providers.lastReport")}</dt>
                  <dd className="font-semibold tabular-nums">{p.last_report_date ? fmtDate(p.last_report_date) : t("common.never")}</dd>
                  {p.last_report_date && <dd className="text-[11px] text-muted">{t("common.days", { count: p.stale_days })}</dd>}
                </div>
                <div>
                  <dt className="text-[11px] text-muted">{t("admin.providers.avg")}</dt>
                  <dd className="font-semibold tabular-nums">{p.avg_progress === null ? "—" : `${Math.round(p.avg_progress)}%`}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted">&nbsp;</dt>
                  <dd className="text-xs text-muted">{t("admin.providers.enrollments", { count: p.enrollments })}</dd>
                </div>
              </dl>
              <span className="mt-4 inline-flex cursor-not-allowed items-center gap-1.5 text-xs font-semibold text-muted" title={t("common.comingPhase", { phase: 4 })}>
                <Upload className="h-3.5 w-3.5" /> {t("admin.providers.upload")} · {t("common.comingPhase", { phase: 4 })}
              </span>
            </Card>
          );
        })}
      </div>

      <Card className="mt-6">
        <CardHeader title={t("admin.distribution.title")} subtitle={t("admin.distribution.subtitle", { count: total })} />
        <div className="px-5 py-4">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10" role="img" aria-label={t("admin.distribution.title")}>
            {STATUSES.map((s) => {
              const n = distribution.find((d) => d.academic_status === s)?.n ?? 0;
              return n ? <span key={s} className={statusStyle[s].bar} style={{ width: `${(100 * n) / total}%` }} title={`${t(`status.${s}`)}: ${n}`} /> : null;
            })}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
            {STATUSES.map((s) => {
              const n = distribution.find((d) => d.academic_status === s)?.n ?? 0;
              return (
                <li key={s} className="flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-sm ${statusStyle[s].bar}`} />
                  <span className="text-muted">{t(`status.${s}`)}</span>
                  <b className="tabular-nums">{n}</b>
                </li>
              );
            })}
          </ul>
        </div>
      </Card>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader
            title={t("admin.attention.title")}
            subtitle={t("admin.attention.subtitle")}
            action={<Link href="/admin/students" className="text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">{t("common.viewAll")}</Link>}
          />
          {attention.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted">{t("admin.attention.empty")}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr className="border-b border-line">
                    <th className="px-5 py-2.5 font-medium">{t("admin.attention.student")}</th>
                    <th className="px-3 py-2.5 font-medium">{t("admin.attention.course")}</th>
                    <th className="w-[220px] px-3 py-2.5 font-medium">{t("admin.attention.progress")}</th>
                    <th className="px-3 py-2.5 text-right font-medium">{t("admin.attention.gap")}</th>
                    <th className="px-5 py-2.5 font-medium">{t("admin.attention.status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {attention.map((r) => (
                    <tr key={r.enrollment_id} className="border-b border-line last:border-0 hover:bg-surface/60">
                      <td className="px-5 py-3">
                        <p className="whitespace-nowrap font-semibold">{r.student_name}</p>
                        <p className="whitespace-nowrap text-xs text-muted">{r.grade} {r.group_name} · {r.student_code}</p>
                      </td>
                      <td className="px-3 py-3"><CourseChip name={r.course} color={r.course_color} provider={r.provider} /></td>
                      <td className="px-3 py-3"><ProgressCompare actual={r.progress_pct} expected={r.expected_pct} status={r.academic_status} /></td>
                      <td className={`px-3 py-3 text-right font-semibold tabular-nums ${r.gap_pct !== null && r.gap_pct < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
                        {r.gap_pct === null ? "—" : `${r.gap_pct > 0 ? "+" : ""}${Math.round(r.gap_pct)}`}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={r.academic_status} label={t(`status.${r.academic_status}`)} />
                        {r.last_report_date && <p className="mt-1 text-[11px] text-muted">{t("admin.attention.updated")} {fmtDate(r.last_report_date)}</p>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title={t("admin.requests.title")} subtitle={t("admin.requests.subtitle")} />
            {requests.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">{t("admin.requests.empty")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {requests.map((r) => (
                  <li key={r.id} className="px-5 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold">{r.student_name}</p>
                      <span className="text-[11px] text-muted">{format.relativeTime(new Date(r.created_at), today)}</span>
                    </div>
                    <div className="mt-1.5">{r.course ? <CourseChip name={r.course} color={r.course_color!} /> : <span className="text-xs text-muted">{t("admin.requests.allCourses")}</span>}</div>
                    {r.note && <p className="mt-1.5 line-clamp-2 text-xs text-muted">“{r.note}”</p>}
                    <p className="mt-1 text-[11px] text-muted">{t("admin.requests.by", { name: r.requester })}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title={t("admin.followUps.title")} />
            {followUps.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">{t("admin.followUps.empty")}</p>
            ) : (
              <ul className="divide-y divide-line">
                {followUps.map((f) => (
                  <li key={f.id} className="flex gap-3 px-5 py-3.5">
                    <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{f.student_name}</p>
                      <p className="truncate text-xs text-muted">{f.reason}</p>
                      <p className="mt-0.5 text-[11px] font-medium text-brand-600 dark:text-brand-300">{t("admin.followUps.due", { date: fmtDate(f.follow_up_on) })}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
