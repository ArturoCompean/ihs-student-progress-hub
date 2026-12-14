import { getTranslations, setRequestLocale } from "next-intl/server";
import { Lock, Search } from "lucide-react";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guard";
import { getInterventions } from "@/lib/queries/followup";
import { schoolToday } from "@/lib/queries/student";
import { Card, PageHeader } from "@/components/ui";
import { CloseIntervention, InterventionForm } from "@/components/followup/controls";
import { Link } from "@/i18n/navigation";

const schema = z.object({ q: z.string().max(80).optional(), open: z.enum(["1"]).optional().catch(undefined), student: z.string().uuid().optional().catch(undefined) });

export default async function FollowUpPage({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const f = schema.parse(Object.fromEntries(Object.entries(await searchParams).filter(([, v]) => v)));
  const { rows, students } = await getInterventions(profile.id, locale, { q: f.q, open: f.open === "1", student: f.student });
  const today = schoolToday();
  const admin = profile.role === "admin";
  const select = "rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm";
  return (
    <>
      <PageHeader title={t("followup.interventions.title")} subtitle={t("followup.interventions.subtitle")} />
      {!admin && <p className="mb-4 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-white/5 dark:text-slate-300">{t("nav.readOnly")}</p>}
      <Card className="mb-4 p-3">
        <form className="flex flex-wrap items-center gap-2" role="search">
          <label className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={f.q} placeholder={t("followup.interventions.search")} className={`${select} w-full pl-9`} />
          </label>
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="open" value="1" defaultChecked={f.open === "1"} className="h-4 w-4" />{t("followup.interventions.onlyOpen")}</label>
          {f.student && <input type="hidden" name="student" value={f.student} />}
          <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white">{t("common.search")}</button>
          {Object.values(f).some(Boolean) && <Link href="/admin/follow-up" className="px-2 text-xs font-semibold text-muted">{t("common.clear")}</Link>}
        </form>
      </Card>
      {admin && <Card className="mb-4"><div className="p-3"><InterventionForm students={students} today={today} presetStudent={f.student} /></div></Card>}
      <Card>
        {rows.length === 0 ? <p className="px-5 py-10 text-center text-sm text-muted">{t("followup.interventions.empty")}</p> : (
          <ul className="divide-y divide-line" data-testid="interventions">
            {rows.map((i) => {
              const due = i.follow_up_on && !i.outcome && i.follow_up_on <= today;
              return (
                <li key={i.id} className="space-y-2 px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm"><Link href={`/admin/students/${i.student_id}`} className="font-semibold hover:underline">{i.student}</Link> <span className="text-xs text-muted">· {i.grade} · {i.occurred_on}{i.author ? ` · ${i.author}` : ""}</span></p>
                    {i.outcome ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300">{t("followup.interventions.closed")}</span>
                      : i.follow_up_on && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${due ? "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300" : "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300"}`}>{t("followup.interventions.followUpOnLabel", { date: i.follow_up_on })}</span>}
                  </div>
                  <p className="text-sm font-medium">{i.reason}</p>
                  <p className="flex flex-wrap gap-1.5 text-[11px]">
                    {(["contacted_student", "contacted_parents", "contacted_provider"] as const).map((k) => i[k] && <span key={k} className="rounded bg-surface px-1.5 py-0.5 text-muted ring-1 ring-line">{t(`followup.interventions.flags.${k}`)}</span>)}
                  </p>
                  {i.agreements && <p className="text-sm text-muted"><b className="font-semibold text-ink">{t("followup.interventions.agreements")}:</b> {i.agreements}</p>}
                  {i.outcome && <p className="text-sm text-muted"><b className="font-semibold text-ink">{t("followup.interventions.outcome")}:</b> {i.outcome}</p>}
                  {admin && i.notes && <p className="flex gap-1.5 rounded-lg bg-surface px-3 py-2 text-xs"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />{i.notes}</p>}
                  {admin && !i.outcome && <CloseIntervention id={i.id} />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
