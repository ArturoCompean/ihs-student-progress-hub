import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getImportDetail } from "@/lib/queries/imports";
import { checkMapping, guessMapping } from "@/lib/import/mapping";
import type { ReportSummary } from "@/lib/import/validate";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { MappingForm } from "@/components/imports/mapping-form";
import { ImportReview } from "@/components/imports/review";
import { ReportStatus, Stepper } from "@/components/imports/bits";
import { Link } from "@/i18n/navigation";

export default async function ImportDetail({ params }: { params: Promise<{ locale: "es" | "en"; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = await getTranslations("imports");
  const data = await getImportDetail(profile.id, id, locale);
  if (!data) notFound();
  const { report, rows } = data;
  const summary = report.summary as ReportSummary;
  const step = report.status === "uploaded" || report.status === "mapped" ? 2 : report.status === "validated" ? 3 : 5;

  // Step 2 starts from: this report's mapping → provider template → guess from headers.
  const candidates = [report.column_mapping, data.template].filter((m) => m && checkMapping(m, report.headers).length === 0);
  const initial = candidates[0] ?? guessMapping(report.headers);
  const fromTemplate = !report.column_mapping && !!candidates[0];
  const fmt = (iso: string | null) => iso ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" }).format(new Date(iso)) : "";

  return (
    <>
      <Link href="/admin/imports" className="mb-3 inline-flex items-center gap-1 text-xs font-semibold text-muted hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" />{t("done.back")}</Link>
      <PageHeader
        title={`${report.provider} · ${report.report_date}`}
        subtitle={`${report.original_filename}${report.sheet_name ? ` · ${report.sheet_name}` : ""} · ${report.row_count} ${t("history.rows").toLowerCase()}`}
        action={<div className="flex items-center gap-2"><ReportStatus status={report.status} />
          <a href={`/api/imports/${report.id}/file`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-surface"><Download className="h-3.5 w-3.5" />{t("done.download")}</a></div>}
      />
      {report.status !== "discarded" && <Stepper step={step as 2 | 3 | 5} />}

      {step === 2 && (
        <Card>
          <CardHeader title={t("map.title")} subtitle={t("map.subtitle")} />
          <MappingForm reportId={report.id} headers={report.headers} preview={rows.slice(0, 6).map((r) => r.raw)} total={rows.length}
            initial={initial} fromTemplate={fromTemplate} provider={report.provider} sheet={report.sheet_name} sheets={report.sheet_names} />
        </Card>
      )}

      {step === 3 && (
        <ImportReview reportId={report.id} reportDate={report.report_date} summary={summary} rows={rows} students={data.students} courses={data.courses} />
      )}

      {report.status === "committed" && (
        <Card>
          <CardHeader title={t("done.title")} subtitle={t("done.text", { date: fmt(report.committed_at), name: report.committed_by ?? "—" })} />
          <dl className="grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
            {([["progress", summary.committed_progress], ["assignments", summary.committed_assignments], ["drops", summary.pending_drops], ["requests", summary.resolved_requests]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-muted">{t(`done.${k}`)}</dt><dd className="font-display text-2xl font-extrabold tabular-nums">{v ?? 0}</dd></div>
            ))}
          </dl>
          {(summary.pending_drops ?? 0) > 0 && <p className="px-5 pb-5"><Link href="/admin/imports#review" className="text-sm font-semibold text-brand-700 underline dark:text-brand-300">{t("review.title")}</Link></p>}
        </Card>
      )}
      {report.status === "discarded" && <Card><p className="px-5 py-6 text-sm text-muted">{t("done.discarded")}</p></Card>}
    </>
  );
}
