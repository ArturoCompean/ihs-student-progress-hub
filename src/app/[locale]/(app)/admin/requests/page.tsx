import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { getRequests } from "@/lib/queries/followup";
import { Card, CourseChip, PageHeader } from "@/components/ui";
import { RequestActions } from "@/components/followup/controls";
import { Link } from "@/i18n/navigation";

export default async function RequestsPage({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<{ view?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const view = (await searchParams).view === "closed" ? "closed" : "open";
  const rows = await getRequests(profile.id, locale, view);
  const admin = profile.role === "admin";
  const fmt = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }).format(new Date(iso));
  const tab = (v: string) => `rounded-lg px-3 py-1.5 text-xs font-semibold ${view === v ? "bg-brand-700 text-white" : "text-muted hover:bg-surface"}`;
  return (
    <>
      <PageHeader title={t("followup.requests.title")} subtitle={t("followup.requests.subtitle")} />
      {!admin && <p className="mb-4 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-white/5 dark:text-slate-300">{t("nav.readOnly")}</p>}
      <Card>
        <div className="flex gap-1 border-b border-line px-3 py-2">
          <Link href="/admin/requests" className={tab("open")}>{t("followup.requests.open")}</Link>
          <Link href="/admin/requests?view=closed" className={tab("closed")}>{t("followup.requests.closed")}</Link>
        </div>
        {rows.length === 0 ? <p className="px-5 py-10 text-center text-sm text-muted">{t("followup.requests.empty")}</p> : (
          <ul className="divide-y divide-line" data-testid="requests">
            {rows.map((r) => (
              <li key={r.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start">
                <div className="min-w-0">
                  <Link href={`/admin/students/${r.student_id}#progress`} className="font-semibold hover:underline">{r.student}</Link>
                  <span className="text-xs text-muted"> · {r.grade}</span>
                  <div className="mt-1">{r.course ? <CourseChip name={r.course} color={r.course_color ?? "#64748b"} provider={r.provider ?? undefined} /> : <span className="text-xs text-muted">{t("followup.requests.allCourses")}</span>}</div>
                  {r.note && <p className="mt-1 text-sm">“{r.note}”</p>}
                </div>
                <div className="text-xs text-muted">
                  <p>{t("followup.requests.by", { name: r.requester, role: t(`roles.${r.requester_role}` as "roles.parent") })}</p>
                  <p>{fmt(r.created_at)}</p>
                  {r.last_report_date && <p>{t("followup.requests.lastReport", { date: r.last_report_date, pct: r.progress_pct ?? "—" })}</p>}
                  {r.status === "in_progress" && <p className="mt-1 font-semibold text-amber-700 dark:text-amber-300">{t("followup.requests.inProgress")}</p>}
                </div>
                <div>
                  {view === "open" ? (admin ? <RequestActions id={r.id} status={r.status} /> : null) : (
                    <div className="text-xs">
                      <p className="font-semibold">{t(`followup.requests.status.${r.status}` as "followup.requests.status.resolved")}{r.resolved_at && ` · ${fmt(r.resolved_at)}`}</p>
                      {r.resolver && <p className="text-muted">{r.resolver}</p>}
                      {r.resolution_note && <p className="text-muted">{r.resolution_note.startsWith("report:") ? t("followup.requests.byReport", { date: r.resolution_note.slice(7) }) : r.resolution_note}</p>}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
