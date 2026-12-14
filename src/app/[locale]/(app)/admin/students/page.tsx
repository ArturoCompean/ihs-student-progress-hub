import { getTranslations, setRequestLocale } from "next-intl/server";
import { Search, UserPlus } from "lucide-react";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guard";
import { getStudentList, type StudentListRow } from "@/lib/queries/admin";
import { STATUSES, worstStatus } from "@/lib/status";
import { Card, CourseChip, PageHeader, ProgressCompare, StatusBadge } from "@/components/ui";
import { Link } from "@/i18n/navigation";

export const metadata = { title: "Students" };

const GROUP_BY = ["none", "grade", "group", "course", "provider"] as const;
const filtersSchema = z.object({
  q: z.string().max(80).optional(),
  grade: z.string().uuid().optional().catch(undefined),
  group: z.string().uuid().optional().catch(undefined),
  provider: z.string().uuid().optional().catch(undefined),
  course: z.string().uuid().optional().catch(undefined),
  status: z.enum(STATUSES).optional().catch(undefined),
  by: z.enum(GROUP_BY).optional().catch(undefined),
});

/** Splits rows into labelled sections. With course/provider a student appears under each of theirs. */
function groupRows(rows: StudentListRow[], by: (typeof GROUP_BY)[number], noCourse: string) {
  if (by === "none") return [{ key: "all", label: "", color: undefined as string | undefined, rows }];
  const map = new Map<string, { key: string; label: string; color?: string; rows: StudentListRow[] }>();
  const put = (key: string, label: string, r: StudentListRow, color?: string) => {
    if (!map.has(key)) map.set(key, { key, label, color, rows: [] });
    const g = map.get(key)!;
    if (!g.rows.includes(r)) g.rows.push(r);
  };
  for (const r of rows) {
    if (by === "grade") put(r.grade, r.grade, r);
    else if (by === "group") put(`${r.grade} ${r.group_name ?? ""}`, `${r.grade} ${r.group_name ?? ""}`, r);
    else if (!r.courses.length) put("~none", noCourse, r);
    else
      for (const c of r.courses) {
        if (by === "course") put(c.name, `${c.name} · ${c.provider}`, r, c.color);
        else put(c.provider, c.provider, r);
      }
  }
  const groups = [...map.values()];
  return by === "course" || by === "provider" ? groups.sort((a, b) => a.label.localeCompare(b.label)) : groups;
}

export default async function StudentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: "es" | "en" }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const raw = await searchParams;
  const filters = filtersSchema.parse(Object.fromEntries(Object.entries(raw).filter(([, v]) => v)));
  const by = filters.by ?? "none";
  const { rows, grades, groups, providers, courses } = await getStudentList(profile.id, locale, filters);
  const sections = groupRows(rows, by, t("students.noCourse"));
  const activeFilters = Object.entries(filters).filter(([k, v]) => v && k !== "by").length;

  const select = "rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

  const table = (list: StudentListRow[]) => (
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
          {list.map((r) => {
            const worst = worstStatus(r.statuses);
            return (
              <tr key={r.id} className="border-b border-line align-top last:border-0 hover:bg-surface/60">
                <td className="whitespace-nowrap px-5 py-3.5">
                  <Link href={`/admin/students/${r.id}`} className="font-semibold hover:text-brand-600 hover:underline dark:hover:text-brand-300">{r.name}</Link>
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
  );

  return (
    <>
      <PageHeader title={t("students.title")} subtitle={t("students.subtitle", { count: rows.length })}
        action={profile.role === "admin" ? (
          <Link href="/admin/students/import" data-testid="import-students" className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-800">
            <UserPlus className="h-3.5 w-3.5" /> {t("roster.open")}
          </Link>
        ) : undefined} />

      <Card className="mb-4 p-3">
        <form className="flex flex-wrap items-center gap-2" role="search">
          <label className="relative min-w-[200px] flex-1">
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
          <select name="course" defaultValue={filters.course ?? ""} className={select} aria-label={t("students.course")}>
            <option value="">{t("students.course")}: {t("common.all")}</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.provider}</option>)}
          </select>
          <select name="provider" defaultValue={filters.provider ?? ""} className={select} aria-label={t("students.provider")}>
            <option value="">{t("students.provider")}: {t("common.all")}</option>
            {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select name="status" defaultValue={filters.status ?? ""} className={select} aria-label={t("students.status")}>
            <option value="">{t("students.status")}: {t("common.all")}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
          <select name="by" defaultValue={by} className={`${select} font-semibold`} aria-label={t("students.groupBy")}>
            {GROUP_BY.map((g) => (
              <option key={g} value={g}>{t("students.groupBy")}: {g === "none" ? t("students.none") : t(`students.${g}`)}</option>
            ))}
          </select>
          <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800">{t("common.search")}</button>
          {(activeFilters > 0 || by !== "none") && (
            <Link href="/admin/students" className="px-2 text-xs font-semibold text-muted hover:text-ink">{t("common.clear")}</Link>
          )}
        </form>
      </Card>

      {rows.length === 0 ? (
        <Card><p className="px-5 py-12 text-center text-sm text-muted">{t("common.noResults")}</p></Card>
      ) : (
        <div className="space-y-5">
          {sections.map((s) => (
            <Card key={s.key}>
              {by !== "none" && (
                <div className="flex items-center gap-2 border-b border-line px-5 py-3">
                  {s.color && <span className="h-3 w-3 rounded-full" style={{ background: s.color }} />}
                  <h2 className="font-display text-sm font-bold">{s.label}</h2>
                  <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-semibold text-muted ring-1 ring-line">{s.rows.length}</span>
                </div>
              )}
              {table(s.rows)}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
