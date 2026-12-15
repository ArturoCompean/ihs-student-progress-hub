"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { CalendarRange, CircleCheck, FileText, UploadCloud } from "lucide-react";
import {
  commitSubstitutionsAction, commitTimetableAction, importSubjectNamesAction, previewSubstitutionsAction, previewTimetableAction,
  saveSubjectNameAction, type SubResult, type TimetableResult,
} from "@/app/actions/timetable";

const DAYS = [1, 2, 3, 4, 5];
const btn = "rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50";
const ghost = "rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold hover:bg-surface disabled:opacity-50";
const inputCls = "rounded-lg border border-line bg-card px-3 py-2 text-sm";

function FilePick({ multiple, accept, files, onChange, label, testid }: { multiple?: boolean; accept: string; files: File[]; onChange: (f: File[]) => void; label: string; testid: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" onClick={() => ref.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onChange([...e.dataTransfer.files]); }}
        className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-line px-4 py-4 text-left text-sm hover:bg-surface">
        {files.length ? <FileText className="h-6 w-6 shrink-0 text-emerald-600" /> : <UploadCloud className="h-6 w-6 shrink-0 text-muted" />}
        <span className="min-w-0">
          <span className="block truncate font-semibold">{files.length ? files.map((f) => f.name).join(", ") : label}</span>
          <span className="block text-xs text-muted">{accept.replaceAll(",", " · ")}</span>
        </span>
      </button>
      <input ref={ref} type="file" multiple={multiple} accept={accept} className="sr-only" data-testid={testid} onChange={(e) => onChange([...(e.target.files ?? [])])} />
    </>
  );
}

export type SubjectRow = { id: string; level: string; code: string; name: string; groups: string };

export function TimetableImport({ defaultFrom, defaultTo, subjects }: { defaultFrom: string; defaultTo: string; subjects: SubjectRow[] }) {
  const t = useTranslations("timetable");
  const router = useRouter();
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [pending, start] = useTransition();

  // 1. Group timetables
  const [pdfs, setPdfs] = useState<File[]>([]);
  const [tt, setTt] = useState<TimetableResult | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const sendTt = (fn: typeof previewTimetableAction) => {
    const d = new FormData(); pdfs.forEach((f) => d.append("file", f)); d.set("from", from); d.set("to", to);
    start(async () => { const r = await fn(d); setTt(r); if (r.ok && r.stage === "done") router.refresh(); });
  };

  // 2. Subject names
  const [names, setNames] = useState<File[]>([]);
  const [namesMsg, setNamesMsg] = useState<string | null>(null);
  const [level, setLevel] = useState<"all" | "missing">("missing");
  const shown = subjects.filter((s) => level === "all" || !s.name);

  // 3. Concentrado
  const [conc, setConc] = useState<File[]>([]);
  const [sub, setSub] = useState<SubResult | null>(null);
  const [filter, setFilter] = useState<"all" | "ready" | "error" | "skipped">("all");
  const sendSub = (fn: typeof previewSubstitutionsAction) => {
    const d = new FormData(); d.set("file", conc[0]); d.set("from", from); d.set("to", to);
    start(async () => { const r = await fn(d); setSub(r); if (r.ok && r.stage === "done") router.refresh(); });
  };
  const subRows = useMemo(() => (sub?.ok && sub.stage === "preview" ? sub.rows.filter((r) => filter === "all" || r.status === filter) : []), [sub, filter]);

  const err = (r: { ok: false; error: string } | null) => r && (
    <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300">{t(`errors.${r.error}` as never)}</p>
  );

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-line bg-card p-5">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarRange className="h-4 w-4" />{t("dates.title")}</h2>
        <p className="mt-1 text-sm text-muted">{t("dates.hint")}</p>
        <div className="mt-3 flex flex-wrap gap-3 text-sm">
          <label className="grid gap-1">{t("dates.from")}<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} data-testid="tt-from" /></label>
          <label className="grid gap-1">{t("dates.to")}<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} data-testid="tt-to" /></label>
        </div>
      </section>

      {/* Step 1 */}
      <section className="rounded-xl border border-line bg-card p-5 space-y-3" data-testid="step-timetable">
        <div>
          <h2 className="font-semibold">1 · {t("groups.title")}</h2>
          <p className="text-sm text-muted">{t("groups.hint")}</p>
        </div>
        <FilePick multiple accept=".pdf" files={pdfs} onChange={(f) => { setPdfs(f); setTt(null); }} label={t("groups.drop")} testid="tt-file" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} disabled={!pdfs.length || pending} onClick={() => sendTt(previewTimetableAction)} data-testid="tt-preview">{t("preview")}</button>
          {tt?.ok && tt.stage === "preview" && <button type="button" className={btn} disabled={pending} onClick={() => sendTt(commitTimetableAction)} data-testid="tt-save">{t("groups.save", { count: tt.groups.filter((g) => g.grade && g.group && g.cells.length).length })}</button>}
        </div>
        {tt && !tt.ok && err(tt)}
        {tt?.ok && tt.stage === "done" && (
          <p role="status" data-testid="tt-done" className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-200">
            <CircleCheck className="h-4 w-4" />{t("groups.done", { groups: tt.groups, classes: tt.classes, codes: tt.newCodes })}
          </p>
        )}
        {tt?.ok && tt.stage === "preview" && (
          <div className="space-y-2">
            <ul className="divide-y divide-line rounded-lg border border-line" data-testid="tt-groups">
              {tt.groups.map((g) => {
                const key = `${g.file}#${g.page}`;
                const ok = g.grade && g.group && g.cells.length;
                return (
                  <li key={key} className="px-3 py-2 text-sm">
                    <button type="button" onClick={() => setOpen(open === key ? null : key)} className="flex w-full items-center justify-between gap-3 text-left">
                      <span>
                        <b>{ok ? t("groups.group", { grade: g.grade!, group: g.group! }) : g.title || `#${g.page}`}</b>
                        <span className="ml-2 text-xs text-muted">{g.title} · {t("groups.classes", { count: g.cells.length })}{g.existing ? "" : ` · ${t("groups.newGroup")}`}</span>
                      </span>
                      <span className={`text-xs font-semibold ${ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"}`}>{ok ? t("groups.ok") : t("groups.unreadable")}</span>
                    </button>
                    {open === key && <MiniGrid g={g} />}
                  </li>
                );
              })}
            </ul>
            {tt.codes.some((c) => !c.named) && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300">
                {t("groups.unnamed", { count: tt.codes.filter((c) => !c.named).length })}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Step 2 */}
      <section className="rounded-xl border border-line bg-card p-5 space-y-3" data-testid="step-subjects">
        <div>
          <h2 className="font-semibold">2 · {t("subjects.title")}</h2>
          <p className="text-sm text-muted">{t("subjects.hint")}</p>
        </div>
        {subjects.length === 0 ? <p className="text-sm text-muted">{t("subjects.empty")}</p> : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <a href="/api/timetable/subjects" download className={ghost}>{t("subjects.download")}</a>
              <span className="text-muted">·</span>
              <div className="min-w-[240px] flex-1"><FilePick accept=".xlsx,.xls,.csv" files={names} onChange={(f) => { setNames(f); setNamesMsg(null); }} label={t("subjects.drop")} testid="subjects-file" /></div>
              <button type="button" className={btn} disabled={!names.length || pending} data-testid="subjects-upload" onClick={() => {
                const d = new FormData(); d.set("file", names[0]);
                start(async () => { const r = await importSubjectNamesAction(d); setNamesMsg(r.ok ? t("subjects.imported", { count: r.updated ?? 0 }) : t(`errors.${r.error}` as never)); if (r.ok) router.refresh(); });
              }}>{t("subjects.upload")}</button>
            </div>
            {namesMsg && <p role="status" className="text-sm font-medium text-emerald-700 dark:text-emerald-300" data-testid="subjects-msg">{namesMsg}</p>}
            <div className="flex gap-1 text-xs" role="tablist">
              {(["missing", "all"] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={level === k} onClick={() => setLevel(k)} className={`rounded-md px-2.5 py-1 font-semibold ${level === k ? "bg-brand-700 text-white" : "hover:bg-surface"}`}>
                  {t(`subjects.${k}`, { count: k === "missing" ? subjects.filter((s) => !s.name).length : subjects.length })}
                </button>
              ))}
            </div>
            <div className="max-h-96 overflow-auto rounded-lg border border-line">
              <table className="w-full text-sm" data-testid="subjects">
                <thead className="sticky top-0 bg-surface text-left text-xs text-muted">
                  <tr><th className="px-3 py-2">{t("subjects.level")}</th><th className="px-3 py-2">{t("subjects.code")}</th><th className="px-3 py-2">{t("subjects.groups")}</th><th className="px-3 py-2">{t("subjects.name")}</th></tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <tr key={s.id} className="border-t border-line">
                      <td className="px-3 py-1.5 text-xs text-muted">{t(`levels.${s.level}` as never)}</td>
                      <td className="px-3 py-1.5 font-mono font-semibold">{s.code}</td>
                      <td className="px-3 py-1.5 text-xs text-muted">{s.groups}</td>
                      <td className="px-3 py-1.5">
                        <input defaultValue={s.name} placeholder={t("subjects.placeholder")} data-code={s.code} className={`${inputCls} w-full py-1`}
                          onBlur={(e) => { if (e.target.value !== s.name) start(async () => { await saveSubjectNameAction(s.id, e.target.value); router.refresh(); }); }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Step 3 */}
      <section className="rounded-xl border border-line bg-card p-5 space-y-3" data-testid="step-concentrado">
        <div>
          <h2 className="font-semibold">3 · {t("conc.title")}</h2>
          <p className="text-sm text-muted">{t("conc.hint")}</p>
        </div>
        <FilePick accept=".pdf,.xlsx,.xls,.csv" files={conc} onChange={(f) => { setConc(f.slice(0, 1)); setSub(null); }} label={t("conc.drop")} testid="conc-file" />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} disabled={!conc.length || pending} onClick={() => sendSub(previewSubstitutionsAction)} data-testid="conc-preview">{t("preview")}</button>
          {sub?.ok && sub.stage === "preview" && sub.summary.ready > 0 && (
            <button type="button" className={btn} disabled={pending} data-testid="conc-save"
              onClick={() => { if (confirm(t("conc.confirm", { count: sub.summary.ready, hours: sub.summary.hours }))) sendSub(commitSubstitutionsAction); }}>
              {t("conc.save", { count: sub.summary.ready })}
            </button>
          )}
        </div>
        {sub && !sub.ok && err(sub)}
        {sub?.ok && sub.stage === "done" && (
          <div role="status" data-testid="conc-done" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-200">
            <p className="flex items-center gap-2 font-semibold"><CircleCheck className="h-4 w-4" />{t("conc.done", { students: sub.students, blocks: sub.blocks })}</p>
            {sub.conflicts.length > 0 && <p className="mt-1 text-amber-800 dark:text-amber-200">{t("conc.conflicts", { list: sub.conflicts.join(", ") })}</p>}
          </div>
        )}
        {sub?.ok && sub.stage === "preview" && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([["ready", sub.summary.ready], ["error", sub.summary.error], ["skipped", sub.summary.skipped], ["hours", sub.summary.hours]] as const).map(([k, n]) => (
                <div key={k} className="rounded-lg border border-line px-3 py-2"><p className="text-xs text-muted">{t(`conc.stats.${k}`)}</p><p className="text-xl font-bold tabular-nums" data-stat={k}>{n}</p></div>
              ))}
            </div>
            <div className="flex gap-1 text-xs" role="tablist">
              {(["all", "error", "ready", "skipped"] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`rounded-md px-2.5 py-1 font-semibold ${filter === k ? "bg-brand-700 text-white" : "hover:bg-surface"}`}>{t(`conc.filters.${k}`)}</button>
              ))}
            </div>
            <div className="max-h-[32rem] overflow-auto rounded-lg border border-line">
              <table className="w-full min-w-[760px] text-sm" data-testid="conc-rows">
                <thead className="sticky top-0 bg-surface text-left text-xs text-muted">
                  <tr><th className="px-3 py-2">{t("conc.student")}</th><th className="px-3 py-2">{t("conc.course")}</th><th className="px-3 py-2">{t("conc.replaces")}</th><th className="px-3 py-2 text-right">{t("conc.hours")}</th></tr>
                </thead>
                <tbody>
                  {subRows.map((r) => (
                    <tr key={r.row} className="border-t border-line align-top" data-status={r.status}>
                      <td className="px-3 py-2">
                        <p className="font-semibold">{r.student_name ?? `${r.first} ${r.last}`}</p>
                        <p className="text-xs text-muted">{r.grade ? `${r.grade}° ${r.group ?? ""}` : ""}</p>
                      </td>
                      <td className="px-3 py-2">
                        <p>{r.course}</p>
                        {r.enrollment_course && <p className="text-xs text-muted">→ {r.enrollment_course}</p>}
                      </td>
                      <td className="px-3 py-2">
                        <p>{r.replaces}</p>
                        {r.codes.length > 0 && <p className="text-xs text-muted">{t("conc.codes", { codes: r.codes.join(", ").toUpperCase() })}</p>}
                        <div className="mt-1 flex flex-wrap gap-1">
                          {r.issues.map((i) => (
                            <span key={i} className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${r.status === "error" ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"}`}>
                              {(t as (k: string, v?: Record<string, string>) => string)(`conc.issues.${i}`, { parts: r.unknown_parts.join(", ") })}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.status === "ready" ? r.hours : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function MiniGrid({ g }: { g: Extract<TimetableResult, { stage: "preview" }>["groups"][number] }) {
  const t = useTranslations("timetable");
  const periods = g.periods.filter((p) => g.cells.some((c) => c.starts_at <= p.starts_at && c.ends_at >= p.ends_at));
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="min-w-full border-collapse text-[11px]">
        <thead><tr><th />{periods.map((p) => <th key={p.starts_at} className="px-1 py-0.5 font-normal text-muted">{p.starts_at}</th>)}</tr></thead>
        <tbody>
          {DAYS.map((d) => (
            <tr key={d}>
              <th className="pr-2 text-left font-semibold text-muted">{t(`days.${d}` as never)}</th>
              {periods.map((p) => {
                const c = g.cells.find((x) => x.day === d && x.starts_at <= p.starts_at && x.ends_at >= p.ends_at);
                return <td key={p.starts_at} className="border border-line px-1 py-0.5 text-center font-mono">{c?.code ?? ""}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
