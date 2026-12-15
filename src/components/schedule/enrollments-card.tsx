"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CalendarDays, Plus } from "lucide-react";
import { addEnrollmentAction, setEnrollmentStatusAction, setReplacementAction, updateEnrollmentDatesAction, type ActionResult } from "@/app/actions/schedule";
import type { Enrollment, GroupSubject } from "@/lib/queries/schedule";
import { Field, ResultMessage, SubmitButton, inputCls, useFormSubmit } from "./form-bits";

export function EnrollmentsCard({
  studentId, enrollments, courses, year, today, readOnly, groupSubjects = [],
}: {
  studentId: string; enrollments: Enrollment[]; courses: { id: string; name: string; provider: string; color: string }[];
  year: { starts_on: string; ends_on: string }; today: string; readOnly: boolean; groupSubjects?: GroupSubject[];
}) {
  const t = useTranslations("schedule");
  const [open, setOpen] = useState(false);
  const { result, pending, onSubmit } = useFormSubmit(addEnrollmentAction);
  const [statusPending, start] = useTransition();
  const [statusResult, setStatusResult] = useState<ActionResult | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  return (
    <div>
      {enrollments.length === 0 ? (
        <p className="px-5 py-6 text-sm text-muted">{t("enrollments.empty")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {enrollments.map((e) => (
            <li key={e.id} className={`flex flex-wrap items-center gap-3 px-5 py-3 ${e.status !== "active" ? "opacity-60" : ""}`}>
              <span className="h-8 w-1.5 rounded-full" style={{ background: e.color }} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{e.course} <span className="font-normal text-muted">· {e.provider}</span></p>
                <p className={`text-xs ${e.status === "active" && e.weekly_blocks === 0 ? "font-semibold text-amber-700 dark:text-amber-300" : "text-muted"}`}>
                  {e.status === "active" && e.weekly_blocks === 0 ? t("noSchedule") : t("blocksPerWeek", { count: e.weekly_blocks })}
                  {" · "}{e.start_date} → {e.target_end_date}
                  {!readOnly && editing !== e.id && (
                    <button type="button" data-testid="edit-dates" onClick={() => setEditing(e.id)} className="ml-2 inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline dark:text-brand-300">
                      <CalendarDays className="h-3 w-3" /> {t("enrollments.editDates")}
                    </button>
                  )}
                </p>
                {e.status === "active" && (groupSubjects.length > 0 || e.replaces) && (
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted">{t("enrollments.replaces")}</span>
                    {readOnly ? <b>{e.replaces ?? t("enrollments.replacesNone")}</b> : (
                      <select data-testid="replaces" aria-label={t("enrollments.replaces")} disabled={statusPending}
                        value={groupSubjects.find((g) => g.subject === e.replaces)?.key ?? ""}
                        onChange={(ev) => { const key = ev.target.value || null; start(async () => setStatusResult({ ...(await setReplacementAction({ enrollmentId: e.id, key })), kind: "replace" } as unknown as ActionResult)); }}
                        className="max-w-full rounded-lg border border-line bg-card px-2 py-1 text-xs">
                        <option value="">{t("enrollments.replacesNone")}</option>
                        {groupSubjects.map((g) => (
                          <option key={g.key} value={g.key}>{t("enrollments.replacesOption", { subject: g.subject, code: g.code.toUpperCase(), hours: g.hours, from: g.from ?? "—" })}</option>
                        ))}
                      </select>
                    )}
                  </p>
                )}
                {editing === e.id && <DatesForm e={e} onDone={(r) => { setStatusResult(r); if (r.ok) setEditing(null); }} onCancel={() => setEditing(null)} />}
              </div>
              {readOnly ? (
                <span className="text-xs text-muted">{t(`enrollments.statuses.${e.status}`)}</span>
              ) : (
                <select
                  aria-label={t("enrollments.status")}
                  value={e.status}
                  disabled={statusPending}
                  onChange={(ev) => start(async () => setStatusResult(await setEnrollmentStatusAction(e.id, ev.target.value as Enrollment["status"])))}
                  className="rounded-lg border border-line bg-card px-2 py-1 text-xs"
                >
                  {(["active", "paused", "withdrawn", "completed"] as const).map((s) => <option key={s} value={s}>{t(`enrollments.statuses.${s}`)}</option>)}
                </select>
              )}
            </li>
          ))}
        </ul>
      )}
      {statusResult && !statusResult.ok && <div className="px-5 pb-3"><ResultMessage result={statusResult} /></div>}
      {statusResult?.ok && (statusResult as { kind?: string }).kind === "replace" && (
        <p role="status" data-testid="replace-applied" className={`mx-5 mb-3 rounded-lg px-3 py-2 text-sm ring-1 ${statusResult.message ? "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300" : "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300"}`}>
          {t("enrollments.replaceApplied", { count: statusResult.count ?? 0 })}{statusResult.message ? ` ${t("enrollments.replaceConflicts", { hours: statusResult.message })}` : ""}
        </p>
      )}
      {statusResult?.ok && (statusResult as { kind?: string }).kind !== "replace" && statusResult.count !== undefined && <p role="status" data-testid="dates-applied" className="mx-5 mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300">{t("enrollments.datesApplied", { count: statusResult.count })}</p>}
      {!readOnly && (
        <div className="border-t border-line px-5 py-3">
          {!open ? (
            <button type="button" onClick={() => setOpen(true)} disabled={!courses.length} className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline disabled:opacity-50 dark:text-brand-300">
              <Plus className="h-3.5 w-3.5" /> {t("enrollments.add")}
            </button>
          ) : (
            <form onSubmit={onSubmit} className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
              <input type="hidden" name="studentId" value={studentId} />
              <Field label={t("course")}>
                <select name="courseId" className={inputCls} required>
                  {courses.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.provider}</option>)}
                </select>
              </Field>
              <Field label={t("enrollments.start")}><input type="date" name="startDate" defaultValue={today < year.starts_on ? year.starts_on : today} className={inputCls} required /></Field>
              <Field label={t("enrollments.target")}><input type="date" name="targetEndDate" defaultValue={year.ends_on} className={inputCls} required /></Field>
              <SubmitButton pending={pending} label={t("save")} pendingLabel={t("saving")} />
              <div className="sm:col-span-4"><ResultMessage result={result} /></div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function DatesForm({ e, onDone, onCancel }: { e: Enrollment; onDone: (r: ActionResult) => void; onCancel: () => void }) {
  const t = useTranslations("schedule.enrollments");
  const [start, setStart] = useState(e.start_date);
  const [end, setEnd] = useState(e.target_end_date);
  const [scope, setScope] = useState<"one" | "course" | "provider">("one");
  const [pending, run] = useTransition();
  return (
    <form className="mt-2 space-y-2 rounded-lg bg-surface p-3" data-testid="dates-form" onSubmit={(ev) => {
      ev.preventDefault();
      if (scope !== "one" && !confirm(t("datesConfirm", { scope: t(`scopes.${scope}`, { course: e.course, provider: e.provider }) }))) return;
      run(async () => onDone(await updateEnrollmentDatesAction({ enrollmentId: e.id, startDate: start, targetEndDate: end, scope })));
    }}>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t("start")}><input type="date" value={start} onChange={(x) => setStart(x.target.value)} name="startDate" className={inputCls} required /></Field>
        <Field label={t("end")}><input type="date" value={end} onChange={(x) => setEnd(x.target.value)} name="targetEndDate" className={inputCls} required /></Field>
      </div>
      <fieldset className="space-y-1 text-xs">
        <legend className="mb-1 font-medium text-muted">{t("applyTo")}</legend>
        {(["one", "course", "provider"] as const).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input type="radio" name="scope" value={k} checked={scope === k} onChange={() => setScope(k)} />
            {t(`scopes.${k}`, { course: e.course, provider: e.provider })}
          </label>
        ))}
      </fieldset>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} data-testid="save-dates" className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t("saveDates")}</button>
        <button type="button" onClick={onCancel} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-muted hover:bg-card">{t("cancel")}</button>
      </div>
      <p className="text-[11px] text-muted">{t("datesHint")}</p>
    </form>
  );
}
