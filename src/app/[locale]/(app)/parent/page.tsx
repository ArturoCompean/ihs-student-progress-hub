import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, ListTodo } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getChildrenOverview } from "@/lib/queries/family";
import { worstStatus } from "@/lib/status";
import { Card, PageHeader, ProgressCompare, StatusBadge } from "@/components/ui";
import { Link } from "@/i18n/navigation";

export default async function ParentHome({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "parent");
  const t = await getTranslations();
  const children = await getChildrenOverview(profile.id, locale);
  return (
    <>
      <PageHeader title={t("admin.greeting", { name: profile.full_name.split(" ")[0] })} subtitle={t("family.parentSubtitle")} />
      {children.length === 0 ? <Card className="p-6 text-sm text-muted">{t("parent.noChildren")}</Card> : (
        <div className="grid gap-6 lg:grid-cols-2" data-testid="children">
          {children.map((c) => {
            const worst = worstStatus(c.courses.map((x) => x.academic_status));
            return (
              <Card key={c.id} className="flex flex-col" >
                <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4" data-child={c.id}>
                  <div>
                    <h2 className="font-display text-lg font-bold">{c.name}</h2>
                    <p className="text-xs text-muted">{c.grade} {c.group_name ?? ""}</p>
                  </div>
                  {c.courses.length > 0 && <StatusBadge status={worst === "review" ? "attention" : worst} label={t(`status.${worst === "review" ? "attention" : worst}`)} />}
                </div>
                <ul className="flex-1 divide-y divide-line">
                  {c.courses.map((x) => (
                    <li key={x.enrollment_id} className="px-5 py-3">
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2 font-semibold"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: x.color }} /><span className="truncate">{x.course}</span> <span className="font-normal text-muted">· {x.provider}</span></span>
                        {x.grade_pct !== null && <span className="shrink-0 text-xs text-muted">{t("family.grade", { grade: Math.round(x.grade_pct) })}</span>}
                      </div>
                      <ProgressCompare actual={x.progress_pct} expected={x.expected_pct} status={x.academic_status} compact />
                    </li>
                  ))}
                  {c.courses.length === 0 && <li className="px-5 py-4 text-sm text-muted">{t("family.noCourses")}</li>}
                </ul>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-sm">
                  <span className="flex items-center gap-1.5 text-xs text-muted"><ListTodo className="h-3.5 w-3.5" />{t("family.pendingCount", { count: c.pending })}</span>
                  <Link href={`/parent/children/${c.id}`} className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:underline dark:text-brand-300" data-testid="child-detail">
                    {t("family.seeDetail")} <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
