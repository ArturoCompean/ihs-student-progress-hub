import { getTranslations } from "next-intl/server";
import type { EnrollmentHistory } from "@/lib/queries/progress";
import { Card, CardHeader, CourseChip } from "@/components/ui";

/** Open assignments by course, exactly as the providers reported them (nothing is invented). */
export async function PendingList({ history, today }: { history: EnrollmentHistory[]; today: string }) {
  const t = await getTranslations("family.pending");
  const withWork = history.filter((e) => e.assignments.length || (e.activities_missing ?? 0) > 0);
  return (
    <Card>
      <CardHeader title={t("title")} subtitle={t("subtitle")} />
      {withWork.length === 0 ? <p className="px-5 py-6 text-sm text-muted" data-testid="no-pending">{t("none")}</p> : (
        <ul className="divide-y divide-line" data-testid="pending-list">
          {withWork.map((e) => (
            <li key={e.enrollment_id} className="space-y-2 px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CourseChip name={e.course} color={e.course_color} provider={e.provider} />
                {e.activities_missing ? <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">{t("missing", { count: e.activities_missing })}</span> : null}
              </div>
              {e.assignments.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {e.assignments.map((a) => {
                    const overdue = a.status === "overdue" || (a.due_date !== null && a.due_date < today);
                    return (
                      <li key={a.id} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate">{a.title}</span>
                        <span className={`shrink-0 text-xs tabular-nums ${overdue ? "font-semibold text-rose-700 dark:text-rose-300" : "text-muted"}`}>
                          {a.due_date ? (overdue ? t("overdue", { date: a.due_date }) : t("due", { date: a.due_date })) : t("noDate")}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-line px-5 py-3 text-[11px] text-muted">{t("source")}</p>
    </Card>
  );
}
