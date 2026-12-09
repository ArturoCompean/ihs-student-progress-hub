"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { addEnrollmentAction, setEnrollmentStatusAction, type ActionResult } from "@/app/actions/schedule";
import type { Enrollment } from "@/lib/queries/schedule";
import { Field, ResultMessage, SubmitButton, inputCls, useFormSubmit } from "./form-bits";

export function EnrollmentsCard({
  studentId, enrollments, courses, year, today, readOnly,
}: {
  studentId: string; enrollments: Enrollment[]; courses: { id: string; name: string; provider: string; color: string }[];
  year: { starts_on: string; ends_on: string }; today: string; readOnly: boolean;
}) {
  const t = useTranslations("schedule");
  const [open, setOpen] = useState(false);
  const { result, pending, onSubmit } = useFormSubmit(addEnrollmentAction);
  const [statusPending, start] = useTransition();
  const [statusResult, setStatusResult] = useState<ActionResult | null>(null);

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
                </p>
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
