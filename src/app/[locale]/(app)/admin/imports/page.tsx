import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getImportsHome } from "@/lib/queries/imports";
import { schoolToday } from "@/lib/queries/student";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { UploadForm } from "@/components/imports/upload-form";
import { DropReview } from "@/components/imports/drop-review";
import { ReportStatus } from "@/components/imports/bits";
import { Link } from "@/i18n/navigation";

export default async function ImportsPage({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin");
  const t = await getTranslations("imports");
  const { providers, reports, drops } = await getImportsHome(profile.id, locale);
  const fmt = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }).format(new Date(iso));

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")}
        action={<Link href="/admin/imports/links" data-testid="saved-links" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-surface">{t("links.open")}</Link>} />
      <div className="grid gap-6">
        <Card>
          <CardHeader title={t("new.title")} subtitle={t("new.subtitle")} />
          <UploadForm providers={providers} today={schoolToday()} />
        </Card>

        <Card className="scroll-mt-6" >
          <div id="review" className="scroll-mt-6" />
          <CardHeader title={`${t("review.title")}${drops.length ? ` (${drops.length})` : ""}`} subtitle={t("review.subtitle")} />
          <DropReview drops={drops} />
        </Card>

        <Card>
          <CardHeader title={t("history.title")} subtitle={t("history.subtitle")} />
          {reports.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted">{t("history.empty")}</p>
          ) : (
            <ul className="divide-y divide-line" data-testid="history">
              {reports.map((r) => (
                <li key={r.id}>
                  <Link href={`/admin/imports/${r.id}`} className="grid gap-2 px-5 py-3 hover:bg-surface/70 md:grid-cols-[110px_minmax(0,1.4fr)_120px_minmax(0,1fr)_20px] md:items-center">
                    <span className="text-sm font-semibold tabular-nums">{r.report_date}</span>
                    <span className="min-w-0">
                      <span className="flex items-center gap-2 text-sm font-medium"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.color }} />{r.provider}</span>
                      <span className="block truncate text-xs text-muted">{r.original_filename} · {t("history.uploadedAt", { date: fmt(r.uploaded_at) })}{r.uploaded_by ? ` · ${r.uploaded_by}` : ""}</span>
                    </span>
                    <span><ReportStatus status={r.status} /></span>
                    <span className="text-xs text-muted tabular-nums">
                      {r.status === "committed"
                        ? t("history.updated", { count: r.progress_count ?? 0 })
                        : `${r.row_count} ${t("history.rows").toLowerCase()}`}
                      {(r.pending_drops ?? 0) > 0 && <span className="ml-2 text-amber-700 dark:text-amber-300">↓ {r.pending_drops}</span>}
                    </span>
                    <ChevronRight className="hidden h-4 w-4 text-muted md:block" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
