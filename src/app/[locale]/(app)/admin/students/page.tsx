import { getTranslations, setRequestLocale } from "next-intl/server";
import { Search } from "lucide-react";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guard";
import { getStudentList } from "@/lib/queries/admin";
import { STATUSES, worstStatus } from "@/lib/status";
import { Card, CourseChip, PageHeader, ProgressCompare, StatusBadge } from "@/components/ui";
import { Link } from "@/i18n/navigation";

export const metadata = { title: "Students" };

const filtersSchema = z.object({
  q: z.string().max(80).optional(),
  grade: z.string().uuid().optional().catch(undefined),
  group: z.string().uuid().optional().catch(undefined),
  provider: z.string().uuid().optional().catch(undefined),
  status: z.enum(STATUSES).optional().catch(undefined),
});

export default async function StudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: "es" | "en" }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin");
  const t = await getTranslations();
  const raw = await searchParams;
  const filters = filtersSchema.parse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v)));
  const { rows, grades, groups, providers } = await getStudentList(profile.id, locale, filters);

  const select = "rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

  return (
    <>
      <PageHeader title={t("students.title")} subtitle={t("students.subtitle", { count: rows.length })} />

      <Card className="mb-4 p-3">
        <form className="flex flex-wrap items-center gap-2" role="search">
          <label className="relative min-w-[220px] flex-1">
            <span className="sr-only">{t("common.search")}</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={filters.q} placeholder={t("students.searchPlaceholder")} className={`${select} w-full pl-9`} />
          </label>
          <select name="grade" defaultValue={filters.grade ?? ""} className={select} aria-label={t("students.grade")}>
            <option value="">{t("students.grade")}: {t("common.all")}</option>
            {grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select name="group" defaultValue={filters.group ?? ""} className={select} aria-label={t("students.group")}>
            <option value="">{t("students.group")}: {t("common.all")}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
          <select name="provider" defaultValue={filters.provider ?? ""} className={select} aria-label={t("students.provider")}>
            <option value="">{t("students.provider")}: {t("common.all")}</option>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select name="status" defaultValue={filters.status ?? ""} className={select} aria-label={t("students.status")}>
            <option value="">{t("students.status")}: {t("common.all")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
          <button className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800">{t("common.search")}</button>
          {Object.keys(filters).length > 0 && (
            <Link href="/admin/students" className="px-2 text-xs font-semibold text-muted hover:text-ink">{t("common.clear")}</Link>
          )}
        </form>
      </Card>

      <Card>
        {rows.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-muted">{t("common.noResults")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-5 py-3 font-medium">{t("admin.attention.student")}</th>
                  <th className="px-3 py-3 font-medium">{t("students.grade")}</th>
                  <th className="px-3 py-3 font-medium">{t("students.courses")}</th>
                  <th className="w-[200px] px-3 py-3 font-medium">{t("students.overall")}</th>
                  <th className="px-5 py-3 font-medium">{t("students.worstStatus")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const worst = worstStatus(r.statuses);
                  return (
                    <tr key={r.id} className="border-b border-line align-top last:border-0 hover:bg-surface/60">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold">{r.name}</p>
                        <p className="text-xs text-muted">{r.student_code}</p>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-sm">{r.grade} <span className="text-muted">{r.group_name}</span></td>
                      <td className="px-3 py-3.5">
                        <div className="flex max-w-md flex-wrap gap-1.5">
                          {r.courses.map((c) => <CourseChip key={c.name} name={c.name} color={c.color} provider={c.provider} />)}
                        </div>
                      </td>
                      <td className="px-3 py-3.5"><ProgressCompare actual={r.overall} expected={r.overall_expected} status={worst === "review" ? "attention" : worst} /></td>
                      <td className="px-5 py-3.5"><StatusBadge status={worst} label={t(`status.${worst}`)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
