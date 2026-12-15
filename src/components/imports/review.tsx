"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ArrowDownRight, ArrowRight, ArrowUpRight, BookPlus, CircleCheck, EyeOff, Link2, RotateCcw, TriangleAlert, Undo2, UserPlus, UserX } from "lucide-react";
import {
  commitReportAction, createCoursesFromReportAction, discardReportAction, editMappingAction, enrollFromReportAction, ignoreCourseRowsAction, ignoreRowAction,
  resolveRowAction, revalidateReportAction, type ImportResult,
} from "@/app/actions/imports";
import type { ReportRow } from "@/lib/queries/imports";
import type { ReportSummary } from "@/lib/import/validate";
import { useRouter } from "@/i18n/navigation";
import { CourseChip } from "@/components/ui";
import { inputCls } from "@/components/schedule/form-bits";
import { ImportMessage } from "./bits";

const BLOCKING = new Set(["student_unmatched", "student_ambiguous", "course_unmatched", "no_enrollment", "duplicate", "progress_invalid", "progress_out_of_range", "no_student_key", "no_course_key"]);
type Filter = "all" | "attention" | "warnings" | "ready" | "ignored";
type Option = { id: string; label: string };

export function ImportReview({ reportId, reportDate, summary, rows, students, courses }: {
  reportId: string; reportDate: string; summary: ReportSummary; rows: ReportRow[]; students: Option[]; courses: Option[];
}) {
  const t = useTranslations("imports.validate");
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>(summary.blocked > 0 ? "attention" : "all");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ImportResult>, after?: (r: ImportResult) => void) =>
    start(async () => { const r = await fn(); setResult(r.ok ? null : r); if (r.ok) { after?.(r); router.refresh(); } });

  const counts: Record<Filter, number> = {
    all: rows.length,
    attention: rows.filter((r) => r.match_status !== "matched" && r.match_status !== "ignored").length,
    warnings: rows.filter((r) => r.match_status === "matched" && r.issues.length > 0).length,
    ready: rows.filter((r) => r.match_status === "matched").length,
    ignored: rows.filter((r) => r.match_status === "ignored").length,
  };
  const live = rows.filter((r) => r.match_status !== "ignored");
  const noEnroll = live.filter((r) => r.issues.includes("no_enrollment")).length;
  const newCourses = new Set(live.filter((r) => r.issues.includes("course_unmatched")).map((r) => `${r.data.course_code ?? ""}|${r.data.course_name ?? ""}`)).size;
  const visible = rows.filter((r) =>
    filter === "all" ? true
    : filter === "attention" ? r.match_status !== "matched" && r.match_status !== "ignored"
    : filter === "warnings" ? r.match_status === "matched" && r.issues.length > 0
    : filter === "ready" ? r.match_status === "matched" : r.match_status === "ignored");

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Kpi label={t("total")} value={summary.total} />
        <Kpi label={t("ready")} value={summary.ready} tone="good" />
        <Kpi label={t("blocked")} value={summary.blocked} tone={summary.blocked ? "bad" : undefined} />
        <Kpi label={t("drops")} value={summary.drops} tone={summary.drops ? "warn" : undefined} />
        <Kpi label={t("ignored")} value={summary.ignored} />
      </div>

      {summary.duplicateOf && (
        <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-200">
          <TriangleAlert className="h-4 w-4 shrink-0" /> {t("duplicateFile")}
        </p>
      )}

      {(noEnroll > 0 || newCourses > 0) && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-card px-5 py-4">
          <p className="min-w-0 flex-1 text-sm text-muted">{t("bulkHint")}</p>
          {newCourses > 0 && (
            <button type="button" disabled={pending} data-testid="create-courses" onClick={() => { if (confirm(t("createCoursesConfirm", { count: newCourses }))) run(() => createCoursesFromReportAction(reportId, null)); }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-surface">
              <BookPlus className="h-4 w-4" /> {t("createCourses", { count: newCourses })}
            </button>
          )}
          {noEnroll > 0 && (
            <button type="button" disabled={pending} data-testid="enroll-all" onClick={() => { if (confirm(t("enrollAllConfirm", { count: noEnroll }))) run(() => enrollFromReportAction(reportId, null)); }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-surface">
              <UserPlus className="h-4 w-4" /> {t("enrollAll", { count: noEnroll })}
            </button>
          )}
        </div>
      )}

      <section className="rounded-2xl border border-line bg-card">
        <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2" role="tablist">
          {(Object.keys(counts) as Filter[]).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${filter === f ? "bg-brand-700 text-white" : "text-muted hover:bg-surface"}`}>
              {t(`filters.${f}`)} <span className="tabular-nums opacity-80">{counts[f]}</span>
            </button>
          ))}
          <div className="ml-auto flex gap-1">
            <button type="button" disabled={pending} onClick={() => run(() => revalidateReportAction(reportId))} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-muted hover:bg-surface">
              <RotateCcw className="h-3.5 w-3.5" /> {t("revalidate")}
            </button>
          </div>
        </div>
        {visible.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted">{t("noRows")}</p>
        ) : (
          <ul className="divide-y divide-line" data-testid="import-rows">
            {visible.slice(0, 400).map((r) => (
              <RowItem key={r.id} row={r} reportId={reportId} students={students} courses={courses} pending={pending} run={run} />
            ))}
          </ul>
        )}
      </section>

      {summary.missing.length > 0 && (
        <details className="rounded-2xl border border-line bg-card">
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold">
            <UserX className="mr-2 inline h-4 w-4 text-amber-600" />{t("missingTitle", { count: summary.missing.length })}
          </summary>
          <p className="px-5 text-xs text-muted">{t("missingHint")}</p>
          <ul className="grid gap-x-6 gap-y-1 px-5 py-3 text-sm sm:grid-cols-2">
            {summary.missing.map((m, i) => <li key={i} className="truncate"><b className="font-medium">{m.student}</b> <span className="text-muted">· {m.course}</span></li>)}
          </ul>
        </details>
      )}

      <section className="rounded-2xl border border-brand-200 bg-brand-50/60 p-5 dark:border-brand-500/30 dark:bg-brand-500/10">
        <h2 className="font-display text-base font-bold">{t("commitTitle")}</h2>
        <p className="mt-1 text-sm">{t("commitText", { ready: summary.ready, date: reportDate })}</p>
        {summary.blocked > 0 && <p className="mt-1 text-sm text-rose-700 dark:text-rose-300">{t("commitSkipped", { count: summary.blocked })}</p>}
        {summary.drops > 0 && <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">{t("commitDrops", { count: summary.drops })}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" disabled={pending || summary.ready === 0} data-testid="commit"
            onClick={() => run(() => commitReportAction(reportId))}
            className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50">
            {pending ? t("committing") : t("commit")}
          </button>
          <button type="button" disabled={pending} onClick={() => run(() => editMappingAction(reportId))} className="rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold hover:bg-surface">
            {t("editMapping")}
          </button>
          <button type="button" disabled={pending} onClick={() => { if (confirm(t("discardConfirm"))) run(() => discardReportAction(reportId)); }}
            className="rounded-lg px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10">
            {t("discard")}
          </button>
          <ImportMessage result={result} />
        </div>
      </section>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: number; tone?: "good" | "bad" | "warn" }) {
  const cls = tone === "good" ? "text-emerald-700 dark:text-emerald-300" : tone === "bad" ? "text-rose-700 dark:text-rose-300" : tone === "warn" ? "text-amber-700 dark:text-amber-300" : "";
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`font-display text-2xl font-extrabold tabular-nums ${cls}`}>{value}</p>
    </div>
  );
}

function RowItem({ row: r, reportId, students, courses, pending, run }: {
  row: ReportRow; reportId: string; students: Option[]; courses: Option[]; pending: boolean;
  run: (fn: () => Promise<ImportResult>) => void;
}) {
  const t = useTranslations("imports");
  const [changing, setChanging] = useState<"student" | "course" | null>(null);
  const d = r.data;
  const ignored = r.match_status === "ignored";
  const ok = r.match_status === "matched";
  const needStudent = !r.student_id && (r.issues.includes("student_unmatched") || r.issues.includes("student_ambiguous"));
  const needCourse = !r.course_id && r.issues.includes("course_unmatched");
  const progress = typeof d.progress_pct === "number" ? d.progress_pct : null;
  const delta = progress !== null && r.last_pct !== null ? progress - r.last_pct : null;
  const studentLabel = [d.student_name, d.student_email, d.student_external_id].filter(Boolean).join(" · ") as string;
  const courseLabel = [d.course_name, d.course_code].filter(Boolean).join(" · ") as string;

  return (
    <li className={`grid gap-3 px-5 py-3 md:grid-cols-[48px_minmax(0,1.2fr)_minmax(0,1fr)_150px_auto] md:items-center ${ignored ? "opacity-55" : ""}`} data-row={r.row_number} data-status={r.match_status}>
      <span className="text-xs tabular-nums text-muted">{t("validate.row")} {r.row_number}</span>
      <div className="min-w-0 text-sm">
        <p className="truncate font-medium" title={studentLabel}>{studentLabel || "—"}</p>
        <p className="truncate text-xs text-muted" title={courseLabel}>{courseLabel || "—"}{d.assignment_title ? ` · ${String(d.assignment_title)}` : ""}</p>
      </div>
      <div className="min-w-0 space-y-1.5 text-sm">
        {r.student_id && changing !== "student" ? (
          <p className="flex items-center gap-1.5 truncate"><CircleCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" /><span className="truncate">{r.student}</span>
            {!ignored && <button type="button" data-testid="change-student" onClick={() => setChanging("student")} className="ml-1 shrink-0 text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300">{t("validate.change")}</button>}
          </p>
        ) : (needStudent || changing === "student") && !ignored ? <Resolver kind="student" options={students} suggested={changing ? undefined : d._suggest?.student_id} disabled={pending}
              onCancel={changing === "student" ? () => setChanging(null) : undefined}
              onPick={(id) => { setChanging(null); run(() => resolveRowAction(reportId, r.id, "student", id)); }} /> : null}
        {r.course_id && changing !== "course" ? <span className="flex items-center gap-1.5"><CourseChip name={r.course ?? ""} color={r.course_color ?? "#64748b"} />
            {!ignored && <button type="button" data-testid="change-course" onClick={() => setChanging("course")} className="shrink-0 text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300">{t("validate.change")}</button>}</span>
          : changing === "course" && !ignored ? <Resolver kind="course" options={courses} disabled={pending} onCancel={() => setChanging(null)}
              onPick={(id) => { setChanging(null); run(() => resolveRowAction(reportId, r.id, "course", id)); }} />
          : needCourse && !ignored ? (
            <div className="space-y-1">
              <Resolver kind="course" options={courses} suggested={d._suggest?.course_id} disabled={pending}
                onPick={(id) => run(() => resolveRowAction(reportId, r.id, "course", id))} />
              <button type="button" disabled={pending} onClick={() => run(() => createCoursesFromReportAction(reportId, r.id))} className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-700 hover:underline dark:text-brand-300">
                <BookPlus className="h-3.5 w-3.5" /> {t("validate.createCourse")}
              </button>
              <button type="button" disabled={pending} data-testid="ignore-course" onClick={() => run(() => ignoreCourseRowsAction(reportId, r.id))} className="ml-3 inline-flex items-center gap-1 text-[11px] font-semibold text-muted hover:underline">
                <EyeOff className="h-3.5 w-3.5" /> {t("validate.ignoreCourse")}
              </button>
            </div>
          ) : null}
        {r.issues.includes("no_enrollment") && !ignored && (
          <button type="button" disabled={pending} onClick={() => run(() => enrollFromReportAction(reportId, r.id))} className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50">
            <UserPlus className="h-3.5 w-3.5" /> {t("validate.enroll")}
          </button>
        )}
        {r.issues.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {r.issues.map((i) => (
              <span key={i} className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${BLOCKING.has(i) ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300"}`}>
                {t(`issues.${i}` as "issues.duplicate")}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-sm tabular-nums">
        {r.last_pct !== null && progress !== null && <><span className="text-muted">{Math.round(r.last_pct)}%</span><ArrowRight className="h-3 w-3 text-muted" /></>}
        <b className="font-semibold">{progress === null ? "—" : `${progress}%`}</b>
        {d.progress_computed === true && <span className="text-[10px] text-muted" title={t("validate.computedHint")}>({t("validate.computed")})</span>}
        {delta !== null && delta < 0 && <ArrowDownRight className="h-4 w-4 text-rose-600" aria-label="drop" />}
        {delta !== null && delta > 0 && <ArrowUpRight className="h-4 w-4 text-emerald-600" />}
        {(typeof d.grade_pct === "number" || d.grade_letter || typeof d.activities_missing === "number") && (
          <span className="block w-full text-[11px] font-normal text-muted">
            {typeof d.grade_pct === "number" && `${t("validate.grade")} ${d.grade_pct}%`}
            {d.grade_letter ? ` ${String(d.grade_letter)}` : ""}
            {typeof d.activities_missing === "number" && ` · ${t("validate.missingActs", { count: d.activities_missing })}`}
          </span>
        )}
      </div>
      <div className="flex justify-end">
        {ignored && r.ignored_reason !== "manual" ? null : ignored ? (
          <button type="button" disabled={pending} onClick={() => run(() => ignoreRowAction(reportId, r.id, false))} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-surface">
            <Undo2 className="h-3.5 w-3.5" /> {t("validate.restore")}
          </button>
        ) : !ok || r.issues.length > 0 ? (
          <button type="button" disabled={pending} onClick={() => run(() => ignoreRowAction(reportId, r.id, true))} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-surface">
            <EyeOff className="h-3.5 w-3.5" /> {t("validate.ignore")}
          </button>
        ) : null}
      </div>
    </li>
  );
}

function Resolver({ kind, options, suggested, disabled, onPick, onCancel }: { kind: "student" | "course"; options: Option[]; suggested?: string; disabled: boolean; onPick: (id: string) => void; onCancel?: () => void }) {
  const t = useTranslations("imports.validate");
  const [value, setValue] = useState(suggested ?? "");
  return (
    <div className="space-y-1">
      <div className="flex gap-1.5">
        <select value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} !mt-0 !py-1.5 text-xs`} aria-label={kind === "student" ? t("pickStudent") : t("pickCourse")} data-resolve={kind}>
          <option value="">{kind === "student" ? t("pickStudent") : t("pickCourse")}</option>
          {options.map((o) => <option key={o.id} value={o.id}>{o.id === suggested ? `★ ${o.label}` : o.label}</option>)}
        </select>
        <button type="button" disabled={disabled || !value} onClick={() => onPick(value)} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand-700 px-2.5 text-xs font-semibold text-white disabled:opacity-50">
          <Link2 className="h-3.5 w-3.5" /> {t("link")}
        </button>
        {onCancel && <button type="button" onClick={onCancel} className="shrink-0 rounded-lg px-2 text-xs font-semibold text-muted hover:bg-surface">{t("cancel")}</button>}
      </div>
      {suggested && <p className="text-[11px] text-muted">★ {t("suggested")} · {t("remember")}</p>}
    </div>
  );
}
