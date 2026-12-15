import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { withUser } from "@/lib/db";
import { Card, PageHeader } from "@/components/ui";
import { DeleteLinkButton } from "@/components/imports/delete-link";
import { Link } from "@/i18n/navigation";

type LinkRow = { id: string; provider: string; color: string; kind: string; external_key: string; target: string };

/** Saved links between provider IDs/names and our students and courses, with a way to remove a wrong one. */
export default async function LinksPage({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<{ q?: string; kind?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin");
  const t = await getTranslations("imports.links");
  const sp = await searchParams;
  const kind = sp.kind === "course" ? "course" : "student";
  const q = (sp.q ?? "").slice(0, 60);
  const col = locale === "es" ? "name_es" : "name_en";
  const rows = await withUser(profile.id, (tx) => tx<LinkRow[]>`
    select i.id, p.short_name as provider, p.color, i.kind::text, i.external_key,
           coalesce(s.first_name || ' ' || s.last_name, c.${tx(col)}) as target
    from external_identities i join providers p on p.id = i.provider_id
    left join students s on s.id = i.student_id left join courses c on c.id = i.course_id
    where i.kind = ${kind}::identity_kind
      and (${q} = '' or i.external_key ilike ${"%" + q + "%"} or coalesce(s.first_name || ' ' || s.last_name, c.${tx(col)}) ilike ${"%" + q + "%"})
    order by p.short_name, target limit 500`);
  const label = (k: string) => k.replace(/^(id|email|name|code):/, "");
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <form className="mb-4 flex flex-wrap items-center gap-2">
        {(["student", "course"] as const).map((k) => (
          <Link key={k} href={`/admin/imports/links?kind=${k}`} className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${kind === k ? "bg-brand-700 text-white ring-brand-700" : "bg-card ring-line hover:bg-surface"}`}>{t(`kinds.${k}`)}</Link>
        ))}
        <input type="hidden" name="kind" value={kind} />
        <input name="q" defaultValue={q} placeholder={t("search")} className="ml-auto w-64 rounded-lg border border-line bg-card px-3 py-1.5 text-sm" />
      </form>
      <Card>
        {rows.length === 0 ? <p className="px-5 py-6 text-sm text-muted">{t("empty")}</p> : (
          <table className="w-full text-sm" data-testid="links">
            <thead className="bg-surface text-left text-xs text-muted">
              <tr><th className="px-5 py-2">{t("provider")}</th><th className="px-3 py-2">{t("inReport")}</th><th className="px-3 py-2">{t("linkedTo")}</th><th className="px-5 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} data-key={r.external_key}>
                  <td className="px-5 py-2.5"><span className="inline-flex items-center gap-1.5 text-xs font-semibold"><span className="h-2 w-2 rounded-full" style={{ background: r.color }} />{r.provider}</span></td>
                  <td className="px-3 py-2.5 font-mono text-xs">{label(r.external_key)}</td>
                  <td className="px-3 py-2.5">{r.target}</td>
                  <td className="px-5 py-2.5 text-right"><DeleteLinkButton id={r.id} label={`${label(r.external_key)} → ${r.target}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
