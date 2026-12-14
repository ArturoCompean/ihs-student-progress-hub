"use client";

import { useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { FileSpreadsheet, UploadCloud } from "lucide-react";
import { uploadReportAction, type ImportResult } from "@/app/actions/imports";
import { Link, useRouter } from "@/i18n/navigation";
import { Field, inputCls } from "@/components/schedule/form-bits";
import { ImportMessage } from "./bits";

type Provider = { id: string; name: string; code: string; color: string; last_date: string | null; template: boolean };

export function UploadForm({ providers, today }: { providers: Provider[]; today: string }) {
  const t = useTranslations("imports.new");
  const locale = useLocale();
  const router = useRouter();
  const [provider, setProvider] = useState(providers[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (file) data.set("file", file);
    start(async () => {
      const r = await uploadReportAction(null, data);
      setResult(r);
      if (r.ok && r.id) router.push(`/admin/imports/${r.id}`);
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5 p-5">
      <fieldset>
        <legend className="text-xs font-medium text-muted">{t("provider")}</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-3">
          {providers.map((p) => (
            <label key={p.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${provider === p.id ? "border-transparent ring-2" : "border-line hover:bg-surface"}`}
              style={provider === p.id ? { boxShadow: `inset 0 0 0 2px ${p.color}`, background: `${p.color}0d` } : undefined}>
              <input type="radio" name="providerId" value={p.id} checked={provider === p.id} onChange={() => setProvider(p.id)} className="sr-only" />
              <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{p.name}</span>
                <span className="block text-xs text-muted">{p.last_date ? t("lastReport", { date: p.last_date }) : t("noReport")}</span>
                {p.template && <span className="mt-1 inline-block rounded bg-slate-100 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-white/10 dark:text-slate-300">{t("template")}</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[220px_minmax(0,1fr)]">
        <Field label={t("reportDate")}>
          <input type="date" name="reportDate" defaultValue={today} max={today} required className={inputCls} />
          <span className="mt-1 block text-[11px] font-normal text-muted">{t("dateHint")}</span>
        </Field>
        <div>
          <span className="text-xs font-medium text-muted">{t("file")}</span>
          <button type="button" onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}
            className={`mt-1 flex w-full items-center gap-3 rounded-xl border-2 border-dashed px-4 py-4 text-left text-sm transition ${drag ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-line hover:bg-surface"}`}>
            {file ? <FileSpreadsheet className="h-6 w-6 shrink-0 text-emerald-600" /> : <UploadCloud className="h-6 w-6 shrink-0 text-muted" />}
            <span className="min-w-0">
              <span className="block truncate font-semibold">{file ? file.name : t("drop")}</span>
              <span className="block text-xs text-muted">{file ? `${(file.size / 1024).toFixed(0)} KB` : ".xlsx · .xls · .csv · 10 MB"}</span>
            </span>
          </button>
          <input ref={input} type="file" name="file" accept=".xlsx,.xls,.csv" className="sr-only" data-testid="report-file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
      </div>

      {result && !result.ok && result.error === "duplicateFile" ? (
        <div role="alert" className="space-y-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-200">
          <ImportMessage result={result} />
          <div className="flex flex-wrap items-center gap-4">
            {result.detail && <Link href={`/admin/imports/${result.detail}`} className="font-semibold underline">{t("viewExisting")}</Link>}
            <label className="inline-flex items-center gap-2"><input type="checkbox" name="force" value="1" /> {t("force")}</label>
          </div>
        </div>
      ) : (
        <ImportMessage result={result && !result.ok ? result : null} />
      )}
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" disabled={pending || !file || !provider} className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50">
        {pending ? t("pending") : t("submit")}
      </button>
    </form>
  );
}
