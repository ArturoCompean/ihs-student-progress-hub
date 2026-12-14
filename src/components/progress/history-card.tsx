import { getTranslations } from "next-intl/server";
import type { EnrollmentHistory } from "@/lib/queries/progress";
import { Card, CardHeader, CourseChip, StatusBadge } from "@/components/ui";
import { ProgressChart } from "./progress-chart";

/** Per-course progress history for one student (admin, coordinator; later parents and students). */
export async function ProgressHistoryCard({ history, today, title, subtitle, actions }: {
  history: EnrollmentHistory[]; today: string; title?: string; subtitle?: string;
  /** Extra controls per course (e.g. the families' "request update" button), keyed by enrollment id. */
  actions?: Record<string, React.ReactNode>;
}) {
  const t = await getTranslations("progress");
  const ts = await getTranslations("status");
  return (
    <Card className="scroll-mt-6">
      <div id="progress" />
      <CardHeader title={title ?? t("history.title")} subtitle={subtitle ?? t("history.subtitle")} />
      {history.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t("history.empty")}</p>
      ) : (
        <div className="grid gap-px bg-line lg:grid-cols-2" data-testid="history-cards">
          {history.map((e) => (
            <section key={e.enrollment_id} className="space-y-3 bg-card p-5" data-enrollment={e.enrollment_id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <CourseChip name={e.course} color={e.course_color} provider={e.provider} />
                <StatusBadge status={e.academic_status} label={ts(e.academic_status)} />
              </div>
              <dl className="grid grid-cols-4 gap-2 text-center">
                <Stat label={t("history.progress")} value={e.progress_pct === null ? "—" : `${Math.round(e.progress_pct)}%`} />
                <Stat label={t("history.expected")} value={e.expected_pct === null ? "—" : `${Math.round(e.expected_pct)}%`} />
                <Stat label={t("history.grade")} value={e.grade_pct === null ? (e.grade_letter ?? "—") : `${Math.round(e.grade_pct)}%`} />
                <Stat label={t("history.missing")} value={e.activities_missing === null ? "—" : String(e.activities_missing)} />
              </dl>
              {actions?.[e.enrollment_id]}
              <ProgressChart points={e.points} start={e.start_date} end={e.target_end_date} today={today} />
              <p className="text-[11px] text-muted">{t("history.dates", { start: e.start_date, end: e.target_end_date })}{e.last_activity_at ? ` · ${t("history.lastActivity", { date: e.last_activity_at })}` : ""}</p>
              {e.assignments.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold">{t("history.assignments", { count: e.assignments.length })}</p>
                  <ul className="space-y-1 text-xs">
                    {e.assignments.slice(0, 6).map((a) => (
                      <li key={a.id} className="flex justify-between gap-2">
                        <span className="truncate">{a.title}</span>
                        <span className={`shrink-0 tabular-nums ${a.due_date && a.due_date < today ? "font-semibold text-rose-700 dark:text-rose-300" : "text-muted"}`}>{a.due_date ?? "—"}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-surface px-2 py-1.5">
      <dt className="text-[10px] text-muted">{label}</dt>
      <dd className="font-display text-base font-extrabold tabular-nums">{value}</dd>
    </div>
  );
}
