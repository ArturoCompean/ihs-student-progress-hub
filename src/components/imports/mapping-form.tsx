"use client";

import { useMemo, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Sparkles, BookmarkCheck } from "lucide-react";
import { changeSheetAction, saveMappingAction, type ImportResult } from "@/app/actions/imports";
import type { Mapping, TargetField } from "@/lib/import/mapping";
import { useRouter } from "@/i18n/navigation";
import { inputCls } from "@/components/schedule/form-bits";
import { ImportMessage } from "./bits";

const GROUPS: { key: "student" | "course" | "values" | "activities" | "assignments"; fields: TargetField[] }[] = [
  { key: "student", fields: ["student_external_id", "student_email", "student_name", "student_first_name", "student_last_name"] },
  { key: "values", fields: ["progress_pct", "provider_expected_pct", "grade_pct", "grade_letter", "last_activity"] },
  { key: "course", fields: ["course_code", "course_name", "course_start_date", "course_end_date"] },
  { key: "activities", fields: ["activities_total", "activities_completed", "activities_pending", "activities_missing"] },
  { key: "assignments", fields: ["assignment_title", "assignment_due", "assignment_status"] },
];

export function MappingForm({ reportId, headers, preview, total, initial, fromTemplate, provider, sheet, sheets }: {
  reportId: string; headers: string[]; preview: Record<string, unknown>[]; total: number; initial: Mapping; fromTemplate: boolean; provider: string;
  sheet: string | null; sheets: string[];
}) {
  const t = useTranslations("imports.map");
  const router = useRouter();
  const [map, setMap] = useState<Mapping>(initial);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const byColumn = useMemo(() => {
    const m = new Map<string, TargetField>();
    for (const g of GROUPS) for (const f of g.fields) if (map[f]) m.set(map[f]!, f);
    return m;
  }, [map]);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    start(async () => {
      const r = await saveMappingAction(null, data);
      setResult(r);
      if (r.ok) router.refresh();
    });
  };

  return (
    <form onSubmit={submit}>
      <input type="hidden" name="reportId" value={reportId} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface/60 px-5 py-2.5 text-xs text-muted">
        <span className="flex items-center gap-2">
          {fromTemplate ? <BookmarkCheck className="h-4 w-4 text-brand-600" /> : <Sparkles className="h-4 w-4 text-gold-500" />}
          {fromTemplate ? t("fromTemplate", { provider }) : t("guessed")}
        </span>
        {sheets.length > 1 && (
          <label className="ml-auto flex items-center gap-2">
            {t("sheet")}
            <select value={sheet ?? ""} disabled={pending} data-testid="sheet"
              onChange={(e) => { const v = e.target.value; start(async () => { const r = await changeSheetAction(reportId, v); setResult(r.ok ? null : r); if (r.ok) router.refresh(); }); }}
              className={`${inputCls} !mt-0 !w-auto !py-1 text-xs font-semibold`}>
              {sheets.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="grid gap-6 p-5 lg:grid-cols-2">
        {GROUPS.map((g) => (
          <fieldset key={g.key} className="space-y-2">
            <legend className="mb-1 font-display text-sm font-bold">{t(`groups.${g.key}`)}</legend>
            {g.fields.map((f) => (
              <label key={f} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-3 text-sm">
                <span className="text-muted">{t(`fields.${f}`)}</span>
                <select name={`map_${f}`} value={map[f] ?? ""} onChange={(e) => setMap({ ...map, [f]: e.target.value || undefined })}
                  className={`${inputCls} !mt-0 ${map[f] ? "font-semibold" : "text-muted"}`} data-field={f}>
                  <option value="">{t("none")}</option>
                  {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </fieldset>
        ))}
        <label className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-3 text-sm lg:col-span-2 lg:max-w-[calc(50%-12px)]">
          <span className="text-muted">{t("dateOrder")}</span>
          <select name="date_order" defaultValue={initial.date_order ?? "mdy"} className={`${inputCls} !mt-0`}>
            <option value="mdy">{t("mdy")}</option>
            <option value="dmy">{t("dmy")}</option>
          </select>
        </label>
      </div>

      <div className="border-t border-line">
        <p className="px-5 pt-4 text-xs font-semibold text-muted">{t("preview", { count: preview.length, total })}</p>
        <div className="overflow-x-auto px-5 pb-4 pt-2">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h} className={`whitespace-nowrap border-b border-line px-2 py-2 align-bottom font-semibold ${byColumn.has(h) ? "text-ink" : "text-muted"}`}>
                    {byColumn.has(h) && <span className="mb-1 block w-fit rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{t(`fields.${byColumn.get(h)!}`)}</span>}
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.map((r, i) => (
                <tr key={i} className="border-b border-line/60 last:border-0">
                  {headers.map((h) => <td key={h} className={`whitespace-nowrap px-2 py-1.5 tabular-nums ${byColumn.has(h) ? "" : "text-muted"}`}>{String(r[h] ?? "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" name="saveTemplate" defaultChecked className="h-4 w-4 rounded border-line" />
          {t("saveTemplate", { provider })}
        </label>
        <div className="flex items-center gap-3">
          <ImportMessage result={result && !result.ok ? result : null} />
          <button type="submit" disabled={pending} className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-60">
            {pending ? t("pending") : t("submit")}
          </button>
        </div>
      </div>
      <p className="px-5 pb-4 text-[11px] text-muted">{t("needs")}</p>
    </form>
  );
}
