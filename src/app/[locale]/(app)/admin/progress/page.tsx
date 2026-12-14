import { getTranslations, setRequestLocale } from "next-intl/server";
import { BellRing, CalendarClock, CircleAlert, FileWarning, GraduationCap, Hourglass, ListTodo, Search, SearchCheck } from "lucide-react";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guard";
import { ALERT_TYPES, getAlerts, getProgressBoard, type AlertType, type BoardRow } from "@/lib/queries/progress";
import { STATUSES } from "@/lib/status";
import { Card, CourseChip, PageHeader, ProgressCompare, StatusBadge } from "@/components/ui";
import { Link } from "@/i18n/navigation";

const GROUP_BY = ["none", "grade", "group", "course", "provider"] as const;
const filtersSchema = z.object({
  q: z.string().max(80).optional(),
  grade: z.string().uuid().optional().catch(undefined),
  group: z.string().uuid().optional().catch(undefined),
  provider: z.string().uuid().optional().catch(undefined),
  course: z.string().uuid().optional().catch(undefined),
  status: z.enum(STATUSES).optional().catch(undefined),
  alert: z.enum(ALERT_TYPES).optional().catch(undefined),
  by: z.enum(GROUP_BY).optional().catch(undefined),
});

const ALERT_ICON: Record<AlertType, typeof CircleAlert> = {
  at_risk: CircleAlert, review: SearchCheck, inactive: Hourglass, low_grade: GraduationCap, overdue: ListTodo,
  stale: FileWarning, requests: BellRing, follow_up: CalendarClock,
};
const ALERT_HREF: Partial<Record<AlertType, string>> = { stale: "/admin/imports", requests: "/admin/requests", follow_up: "/admin/follow-up", overdue: "/admin/assignments?when=overdue" };

function sections(rows: BoardRow[], by: (typeof GROUP_BY)[number]) {
  if (by === "none") return [{ key: "all", label: "", color: undefined as string | undefined, order: 0, rows }];
  const map = new Map<string, { key: string; label: string; color?: string; order: number; rows: BoardRow[] }>();
  for (const r of rows) {
    const [key, label, color, order] =
      by === "grade" ? [r.grade, r.grade, undefined, r.grade_order]
      : by === "group" ? [`${r.grade} ${r.group_name ?? ""}`, `${r.grade} ${r.group_name ?? ""}`, undefined, r.grade_order]
      : by === "course" ? [r.course_id, `${r.course} · ${r.provider}`, r.course_color, 0]
      : [r.provider_id, r.provider, r.provider_color, 0];
    if (!map.has(key)) map.set(key, { key, label, color, order, rows: [] });
    map.get(key)!.rows.push(r);
  }
  return [...map.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };

export default async function ProgressPage({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const raw = await searchParams;
  const f = filtersSchema.parse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v)));
  const by = f.by ?? "none";
  const [{ rows, grades, groups, providers, courses, settings }, { alerts }] = await Promise.all([
    getProgressBoard(profile.id, locale, f),
    getAlerts(profile.id, locale),
  ]);
  const groupsList = sections(rows, by);
  const active = Object.entries(f).filter(([k, v]) => v && k !== "by").length;
  const select = "rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";
  const qs = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...f, ...extra }).filter(([, v]) => v) as [string, string][]);
    const s = p.toString();
    return `/admin/progress${s ? `?${s}` : ""}`;
  };

  const table = (list: BoardRow[]) => (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] text-sm">
        <thead className="text-left text-xs text-muted">
          <tr className="border-b border-line">
            <th className="px-5 py-3 font-medium">{t("progress.cols.student")}</th>
            <th className="px-3 py-3 font-medium">{t("progress.cols.course")}</th>
            <th className="w-[210px] px-3 py-3 font-medium">{t("progress.cols.progress")}</th>
            <th className="px-3 py-3 text-right font-medium">{t("progress.cols.gap")}</th>
            <th className="px-3 py-3 text-right font-medium">{t("progress.cols.grade")}</th>
            <th className="px-3 py-3 text-right font-medium">{t("progress.cols.missing")}</th>
            <th className="px-3 py-3 font-medium">{t("progress.cols.lastActivity")}</th>
            <th className="px-5 py-3 font-medium">{t("progress.cols.status")}</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.enrollment_id} className="border-b border-line align-middle last:border-0 hover:bg-surface/60">
              <td className="whitespace-nowrap px-5 py-3">
                <Link href={`/admin/students/${r.student_id}#progress`} className="font-semibold hover:text-brand-600 hover:underline dark:hover:text-brand-300">{r.student}</Link>
                <p className="text-xs text-muted">{r.grade} {r.group_name}</p>
              </td>
              <td className="px-3 py-3"><CourseChip name={r.course} color={r.course_color} provider={r.provider} /></td>
              <td className="px-3 py-3">
                {r.progress_pct === null ? <span className="text-xs text-muted">{t("progress.noProgress")}</span>
                  : <ProgressCompare actual={r.progress_pct} expected={r.expected_pct} status={r.academic_status === "review" ? "attention" : r.academic_status} />}
              </td>
              <td className={`px-3 py-3 text-right tabular-nums ${r.gap_pct !== null && r.gap_pct < -settings.risk_threshold ? "font-semibold text-rose-700 dark:text-rose-300" : r.gap_pct !== null && r.gap_pct < -settings.attention_threshold ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}>
                {r.gap_pct === null ? "—" : `${r.gap_pct > 0 ? "+" : ""}${Math.round(r.gap_pct)}`}
              </td>
              <td className={`px-3 py-3 text-right tabular-nums ${r.low_grade ? "font-semibold text-rose-700 dark:text-rose-300" : ""}`}>
                {r.grade_pct === null ? (r.grade_letter ?? "—") : `${Math.round(r.grade_pct)}%`}{r.grade_letter && r.grade_pct !== null ? <span className="text-xs text-muted"> {r.grade_letter}</span> : null}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">{r.activities_missing ?? <span className="text-muted">—</span>}</td>
              <td className={`whitespace-nowrap px-3 py-3 text-xs ${r.days_inactive !== null && r.days_inactive > settings.inactivity_days ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted"}`}>
                {r.days_inactive === null ? "—" : r.days_inactive <= 0 ? t("progress.today") : t("progress.daysAgo", { count: r.days_inactive })}
              </td>
              <td className="px-5 py-3"><StatusBadge status={r.academic_status} label={t(`status.${r.academic_status}`)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <PageHeader title={t("progress.title")} subtitle={t("progress.subtitle", { count: rows.length })} />
      {profile.role !== "admin" && <p className="mb-4 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-white/5 dark:text-slate-300">{t("nav.readOnly")}</p>}

      <section aria-label={t("progress.alerts.title")} className="mb-5">
        <h2 className="mb-2 font-display text-sm font-bold">{t("progress.alerts.title")}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8" data-testid="alerts">
          {ALERT_TYPES.map((a) => {
            const Icon = ALERT_ICON[a];
            const n = alerts[a].length;
            const on = f.alert === a;
            const href = ALERT_HREF[a] ?? (on ? qs({ alert: undefined }) : qs({ alert: a }));
            return (
              <Link key={a} href={href} data-alert={a}
                className={`rounded-xl border px-3 py-2.5 transition ${on ? "border-brand-600 bg-brand-50 ring-2 ring-brand-600/20 dark:bg-brand-500/10" : "border-line bg-card hover:bg-surface"} ${n === 0 ? "opacity-60" : ""}`}>
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted"><Icon className={`h-3.5 w-3.5 ${n ? (a === "at_risk" || a === "low_grade" ? "text-rose-600" : "text-amber-600") : ""}`} />{t(`progress.alerts.${a}`)}</span>
                <span className="font-display text-xl font-extrabold tabular-nums">{n}</span>
              </Link>
            );
          })}
        </div>
        <p className="mt-1.5 text-[11px] text-muted">{t("progress.alerts.hint", { days: settings.inactivity_days, stale: settings.stale_report_days, passing: settings.passing_grade })}</p>
      </section>

      <Card className="mb-4 p-3">
        <form className="flex flex-wrap items-center gap-2" role="search">
          <label className="relative min-w-[200px] flex-1">
            <span className="sr-only">{t("common.search")}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder={t("progress.searchPlaceholder")} className={`${select} w-full pl-9`} />
          </label>
          <select name="grade" defaultValue={f.grade ?? ""} className={select} aria-label={t("students.grade")}>
            <option value="">{t("students.grade")}: {t("common.all")}</option>
            {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select name="group" defaultValue={f.group ?? ""} className={select} aria-label={t("students.group")}>
            <option value="">{t("students.group")}: {t("common.all")}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select name="course" defaultValue={f.course ?? ""} className={select} aria-label={t("students.course")}>
            <option value="">{t("students.course")}: {t("common.all")}</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.provider}</option>)}
          </select>
          <select name="provider" defaultValue={f.provider ?? ""} className={select} aria-label={t("students.provider")}>
            <option value="">{t("students.provider")}: {t("common.all")}</option>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select name="status" defaultValue={f.status ?? ""} className={select} aria-label={t("students.status")}>
            <option value="">{t("students.status")}: {t("common.all")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
          <select name="by" defaultValue={by} className={`${select} font-semibold`} aria-label={t("students.groupBy")}>
            {GROUP_BY.map((g) => <option key={g} value={g}>{t("students.groupBy")}: {g === "none" ? t("students.none") : t(`students.${g}`)}</option>)}
          </select>
          {f.alert && <input type="hidden" name="alert" value={f.alert} />}
          <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800">{t("common.search")}</button>
          {(active > 0 || by !== "none") && <Link href="/admin/progress" className="px-2 text-xs font-semibold text-muted hover:text-ink">{t("common.clear")}</Link>}
        </form>
      </Card>

      {rows.length === 0 ? (
        <Card><p className="px-5 py-12 text-center text-sm text-muted">{t("common.noResults")}</p></Card>
      ) : (
        <div className="space-y-5" data-testid="board">
          {groupsList.map((s) => {
            const risk = s.rows.filter((r) => r.academic_status === "at_risk").length;
            return (
              <Card key={s.key}>
                {by !== "none" && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-5 py-3">
                    <span className="flex items-center gap-2">
                      {s.color && <span className="h-3 w-3 rounded-full" style={{ background: s.color }} />}
                      <h2 className="font-display text-sm font-bold">{s.label}</h2>
                      <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted ring-1 ring-line">{s.rows.length}</span>
                    </span>
                    <span className="text-xs text-muted">{t("progress.groupAvg", { actual: avg(s.rows.map((r) => r.progress_pct)) ?? "—", expected: avg(s.rows.map((r) => r.expected_pct)) ?? "—" })}</span>
                    {risk > 0 && <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">{t("progress.groupRisk", { count: risk })}</span>}
                  </div>
                )}
                {table(s.rows)}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
