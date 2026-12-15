"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CircleCheck, Download, FileSpreadsheet, KeyRound, UploadCloud, UserPlus, UsersRound } from "lucide-react";
import { commitRosterAction, previewRosterAction, type RosterResult } from "@/app/actions/roster";
import { CredentialSheet } from "./credential-sheet";

type Preview = Extract<RosterResult, { stage: "preview" }>;
type Done = Extract<RosterResult, { stage: "done" }>;
const TEMPLATE_URL = "/api/roster/template"; // file download from an API route
const FILTERS = ["all", "create", "update", "unchanged", "error"] as const;

export function RosterImport() {
  const t = useTranslations("roster");
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<Extract<RosterResult, { ok: false }> | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const send = (fn: typeof previewRosterAction) => {
    if (!file) return;
    const data = new FormData();
    data.set("file", file);
    start(async () => {
      const r = await fn(data);
      if (!r.ok) { setError(r); return; }
      setError(null);
      if (r.stage === "preview") { setPreview(r); setDone(null); } else { setDone(r); setPreview(null); }
    });
  };
  const rows = useMemo(() => (preview?.rows ?? []).filter((r) => filter === "all" || r.action === filter), [preview, filter]);

  if (done) {
    const s = done.summary;
    return (
      <div className="space-y-5">
        <div className="no-print rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-200" role="status" data-testid="roster-done">
          <p className="flex items-center gap-2 font-semibold"><CircleCheck className="h-4 w-4" />{t("done.title")}</p>
          <p className="mt-1">{t("done.summary", { created: s.create, updated: s.update, accounts: done.credentials.length, links: s.newLinks })}</p>
          {done.skipped.length > 0 && <p className="mt-1 text-amber-800 dark:text-amber-200">{t("done.skipped", { list: done.skipped.join(", ") })}</p>}
        </div>
        {done.credentials.length ? <CredentialSheet credentials={done.credentials} /> : <p className="text-sm text-muted">{t("done.noAccounts")}</p>}
        <button type="button" onClick={() => { setDone(null); setFile(null); }} className="no-print rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold hover:bg-surface">{t("done.another")}</button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 p-5 md:grid-cols-[minmax(0,1fr)_260px]">
        <div>
          <button type="button" onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) { setFile(f); setPreview(null); } }}
            className={`flex w-full items-center gap-3 rounded-xl border-2 border-dashed px-4 py-5 text-left text-sm transition ${drag ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-line hover:bg-surface"}`}>
            {file ? <FileSpreadsheet className="h-6 w-6 shrink-0 text-emerald-600" /> : <UploadCloud className="h-6 w-6 shrink-0 text-muted" />}
            <span className="min-w-0">
              <span className="block truncate font-semibold">{file ? file.name : t("drop")}</span>
              <span className="block text-xs text-muted">.xlsx · .xls · .csv · 10 MB</span>
            </span>
          </button>
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="sr-only" data-testid="roster-file"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={!file || pending} onClick={() => send(previewRosterAction)} data-testid="roster-preview"
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50">
              {pending && !preview ? t("reading") : t("previewBtn")}
            </button>
          </div>
        </div>
        <aside className="rounded-xl bg-surface p-4 text-xs leading-relaxed text-muted">
          <p className="font-semibold text-ink">{t("help.title")}</p>
          <p className="mt-1">{t("help.body")}</p>
          <a href={TEMPLATE_URL} download className="mt-3 inline-flex items-center gap-1.5 font-semibold text-brand-700 hover:underline dark:text-brand-300">
            <Download className="h-3.5 w-3.5" /> {t("help.template")}
          </a>
        </aside>
      </div>

      {error && (
        <div role="alert" className="mx-5 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300">
          <p>{t(`errors.${error.error}` as "errors.failed")}</p>
          {error.problems?.map((p) => <p key={p} className="mt-1 text-xs">· {t(`problems.${p}`)}</p>)}
          {error.headers && <p className="mt-1 text-xs">{t("foundColumns", { list: error.headers.slice(0, 20).join(", ") })}</p>}
        </div>
      )}

      {preview && (
        <div className="space-y-4 border-t border-line p-5" data-testid="roster-plan">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {([
              ["create", preview.summary.create, UserPlus], ["update", preview.summary.update, UsersRound], ["unchanged", preview.summary.unchanged, CircleCheck],
              ["error", preview.summary.errors, null], ["accounts", preview.summary.newAccounts, KeyRound], ["links", preview.summary.newLinks, UsersRound],
            ] as const).map(([k, v]) => (
              <div key={k} className={`rounded-xl px-3 py-2 ring-1 ring-inset ${k === "error" && v ? "bg-rose-50 ring-rose-600/20 dark:bg-rose-500/10" : "bg-surface ring-line"}`}>
                <dt className="text-[11px] text-muted">{t(`stats.${k}`)}</dt>
                <dd className="font-display text-xl font-extrabold tabular-nums" data-stat={k}>{v}</dd>
              </div>
            ))}
          </dl>
          {preview.summary.newGrades.length > 0 && <p className="text-xs text-muted" data-testid="new-grades">{t("newGrades", { list: preview.summary.newGrades.join(", ") })}</p>}
          {preview.summary.newGroups.length > 0 && <p className="text-xs text-muted">{t("newGroups", { list: preview.summary.newGroups.join(", ") })}</p>}
          <div className="flex flex-wrap gap-1" role="tablist">
            {FILTERS.map((f) => (
              <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${filter === f ? "bg-brand-700 text-white ring-brand-700" : "bg-card ring-line hover:bg-surface"}`}>
                {t(`filters.${f}`)}
              </button>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-surface text-left text-xs text-muted">
                <tr><th className="px-3 py-2">{t("cols.row")}</th><th className="px-3 py-2">{t("cols.student")}</th><th className="px-3 py-2">{t("cols.grade")}</th>
                  <th className="px-3 py-2">{t("cols.parents")}</th><th className="px-3 py-2">{t("cols.result")}</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.row} data-action={r.action} data-code={r.code}>
                    <td className="px-3 py-2 tabular-nums text-muted">{r.row}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{r.first} {r.last}</p>
                      <p className="text-xs text-muted">{r.code}{r.email ? ` · ${r.email}` : ""}</p>
                    </td>
                    <td className="px-3 py-2 text-xs">{r.grade ?? "—"} {r.groupRaw ?? ""}{r.newGroup && <span className="ml-1 rounded bg-sky-50 px-1 text-[10px] font-semibold text-sky-800 dark:bg-sky-500/10 dark:text-sky-200">{t("newGroup")}</span>}</td>
                    <td className="px-3 py-2 text-xs">
                      {r.parents.length ? r.parents.map((p) => (
                        <p key={p.email}>{p.name} <span className="text-muted">· {p.email}</span>{p.newAccount && <span className="ml-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">{t("newAccount")}</span>}</p>
                      )) : <span className="text-muted">—</span>}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      <span className={`inline-flex rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset ${
                        r.action === "create" ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-200"
                        : r.action === "update" ? "bg-sky-50 text-sky-800 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-200"
                        : r.action === "error" ? "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300" : "bg-surface text-muted ring-line"}`}>
                        {t(`actions.${r.action}`)}
                      </span>
                      {r.changes.length > 0 && <p className="mt-1 text-muted">{r.changes.map((c) => t(`changes.${c}`)).join(", ")}</p>}
                      {r.newAccount && r.action !== "error" && <p className="mt-1 text-emerald-700 dark:text-emerald-300">{t("newAccount")}</p>}
                      {r.errors.map((e) => <p key={e} className="mt-1 text-rose-700 dark:text-rose-300">{t(`rowErrors.${e}`)}</p>)}
                      {r.warnings.filter((w) => w !== "new_group" && w !== "new_grade").map((w) => <p key={w} className="mt-1 text-amber-700 dark:text-amber-300">{t(`rowWarnings.${w}`)}</p>)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" data-testid="roster-commit" disabled={pending || preview.summary.create + preview.summary.update === 0}
              onClick={() => { if (confirm(t("confirm", { accounts: preview.summary.newAccounts }))) send(commitRosterAction); }}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50">
              {pending ? t("saving") : t("commit", { count: preview.summary.create + preview.summary.update })}
            </button>
            {preview.summary.errors > 0 && <p className="text-xs text-muted">{t("errorsSkipped", { count: preview.summary.errors })}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
