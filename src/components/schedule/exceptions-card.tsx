"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CalendarX, Plus, Trash2 } from "lucide-react";
import { addExceptionAction, removeExceptionAction } from "@/app/actions/schedule";
import type { Enrollment, Location, ScheduleException, Slot } from "@/lib/queries/schedule";
import { Field, LocaleField, ResultMessage, SubmitButton, inputCls, useFormSubmit } from "./form-bits";

export function ExceptionsCard({
  studentId, exceptions, slots, enrollments, locations, today, readOnly,
}: { studentId: string; exceptions: ScheduleException[]; slots: Slot[]; enrollments: Enrollment[]; locations: Location[]; today: string; readOnly: boolean }) {
  const t = useTranslations("schedule");
  const td = useTranslations("days");
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"cancel" | "move" | "add">("cancel");
  const { result, pending, onSubmit } = useFormSubmit(addExceptionAction);
  const [, start] = useTransition();
  const current = slots.filter((s) => s.effective_from <= today);

  return (
    <div>
      {exceptions.length === 0 ? (
        <p className="px-5 py-5 text-sm text-muted">{t("exceptions.empty")}</p>
      ) : (
        <ul className="divide-y divide-line">
          {exceptions.map((x) => (
            <li key={x.id} className="flex items-start gap-3 px-5 py-3">
              <CalendarX className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{x.on_date} · {t(`exceptions.kinds.${x.kind}`)}</p>
                <p className="text-xs text-muted">
                  {x.course}
                  {x.original_start && ` (${x.original_start})`}
                  {x.starts_at && ` → ${x.starts_at}–${x.ends_at}`}
                  {x.location && ` · ${x.location}`}
                </p>
                {x.reason && <p className="text-xs text-muted">“{x.reason}”</p>}
              </div>
              {!readOnly && (
                <button type="button" onClick={() => start(async () => { await removeExceptionAction(x.id); })} aria-label={t("exceptions.remove")} className="text-muted hover:text-rose-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="border-t border-line px-5 py-3">
          {!open ? (
            <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-300">
              <Plus className="h-3.5 w-3.5" /> {t("exceptions.add")}
            </button>
          ) : (
            <form onSubmit={onSubmit} className="grid gap-2 sm:grid-cols-2">
              <LocaleField />
              <input type="hidden" name="studentId" value={studentId} />
              <Field label={t("exceptions.date")}><input type="date" name="onDate" min={today} defaultValue={today} className={inputCls} required /></Field>
              <Field label={t("exceptions.kind")}>
                <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={inputCls}>
                  {(["cancel", "move", "add"] as const).map((k) => <option key={k} value={k}>{t(`exceptions.kinds.${k}`)}</option>)}
                </select>
              </Field>
              {kind === "add" ? (
                <Field label={t("course")} className="sm:col-span-2">
                  <select name="enrollmentId" className={inputCls}>
                    {enrollments.filter((e) => e.status === "active").map((e) => <option key={e.id} value={e.id}>{e.course} · {e.provider}</option>)}
                  </select>
                </Field>
              ) : (
                <Field label={t("exceptions.block")} className="sm:col-span-2">
                  <select name="slotId" className={inputCls}>
                    {current.map((s) => <option key={s.id} value={s.id}>{td(String(s.day_of_week) as "1")} {s.starts_at} · {s.course}</option>)}
                  </select>
                </Field>
              )}
              {kind !== "cancel" && (
                <>
                  <Field label={t("start")}><input type="time" name="startsAt" className={inputCls} required /></Field>
                  <Field label={t("end")}><input type="time" name="endsAt" className={inputCls} required /></Field>
                  <Field label={t("location")} className="sm:col-span-2">
                    <select name="locationId" className={inputCls}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                  </Field>
                </>
              )}
              <Field label={t("exceptions.reason")} className="sm:col-span-2"><input name="reason" maxLength={300} className={inputCls} /></Field>
              <div className="sm:col-span-2"><ResultMessage result={result} /></div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <button type="button" onClick={() => setOpen(false)} className="px-3 text-sm text-muted">{t("cancel")}</button>
                <SubmitButton pending={pending} label={t("save")} pendingLabel={t("saving")} />
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
