import { getTranslations, setRequestLocale } from "next-intl/server";
import { Search } from "lucide-react";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guard";
import { getAssignments } from "@/lib/queries/followup";
import { schoolToday } from "@/lib/queries/student";
import { Card, CourseChip, PageHeader } from "@/components/ui";
import { AssignmentDone, AssignmentForm } from "@/components/followup/controls";
import { Link } from "@/i18n/navigation";

const schema = z.object({
  q: z.string().max(80).optional(),
  provider: z.string().uuid().optional().catch(undefined),
  when: z.enum(["overdue", "week", "all"]).optional().catch(undefined),
  source: z.enum(["provider_report", "admin_manual"]).optional().catch(undefined),
});

export default async function AssignmentsPage({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const f = schema.parse(Object.fromEntries(Object.entries(await searchParams).filter(([, v]) => v)));
  const { rows, providers, enrollments, groups, courses } = await getAssignments(profile.id, locale, f);
  const today = schoolToday();
  const admin = profile.role === "admin";
  const select = "rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm";
  return (
    <>
      <PageHeader title={t("followup.assignments.title")} subtitle={t("followup.assignments.subtitle", { count: rows.length })} />
      {!admin && <p className="mb-4 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-white/5 dark:text-slate-300">{t("nav.readOnly")}</p>}
      <Card className="mb-4 p-3">
        <form className="flex flex-wrap items-center gap-2" role="search">
          <label className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder={t("followup.assignments.search")} className={`${select} w-full pl-9`} />
          </label>
          <select name="when" defaultValue={f.when ?? "all"} className={select} aria-label={t("followup.assignments.when")}>
            {(["all", "overdue", "week"] as const).map((w) => <option key={w} value={w}>{t(`followup.assignments.whens.${w}`)}</option>)}
          </select>
          <select name="provider" defaultValue={f.provider ?? ""} className={select} aria-label={t("students.provider")}>
            <option value="">{t("students.provider")}: {t("common.all")}</option>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select name="source" defaultValue={f.source ?? ""} className={select} aria-label={t("followup.assignments.source")}>
            <option value="">{t("followup.assignments.source")}: {t("common.all")}</option>
            <option value="provider_report">{t("followup.assignments.sources.provider_report")}</option>
            <option value="admin_manual">{t("followup.assignments.sources.admin_manual")}</option>
          </select>
          <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white">{t("common.search")}</button>
          {Object.values(f).some(Boolean) && <Link href="/admin/assignments" className="px-2 text-xs font-semibold text-muted">{t("common.clear")}</Link>}
        </form>
      </Card>
      {admin && <Card className="mb-4"><div className="p-3"><AssignmentForm enrollments={enrollments} groups={groups} providers={providers.map((p) => ({ id: p.id, label: p.name }))} courses={courses} /></div></Card>}
      <Card>
        <p className="border-b border-line px-5 py-2.5 text-[11px] text-muted">{t("followup.assignments.snapshotHint")}</p>
        {rows.length === 0 ? <p className="px-5 py-10 text-center text-sm text-muted">{t("followup.assignments.empty")}</p> : (
          <ul className="divide-y divide-line" data-testid="assignments">
            {rows.map((a) => {
              const overdue = a.due_date !== null && a.due_date < today;
              return (
                <li key={a.id} className="grid gap-2 px-5 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_120px_auto] md:items-center">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{a.title}</p>
                    <p className="text-xs text-muted">{t(`followup.assignments.sources.${a.source}`)}{a.report_date ? ` · ${a.report_date}` : ""}</p>
                  </div>
                  <div className="min-w-0">
                    <Link href={`/admin/students/${a.student_id}#progress`} className="text-sm font-medium hover:underline">{a.student}</Link>
                    <div className="mt-0.5"><CourseChip name={a.course} color={a.course_color} provider={a.provider} /></div>
                  </div>
                  <span className={`text-sm tabular-nums ${overdue ? "font-semibold text-rose-700 dark:text-rose-300" : "text-muted"}`}>
                    {a.due_date ?? t("followup.assignments.noDue")}{overdue && <span className="block text-[11px]">{t("followup.assignments.overdue")}</span>}
                  </span>
                  <div className="flex justify-end">{admin && <AssignmentDone id={a.id} />}</div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
