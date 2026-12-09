"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Trash2, X } from "lucide-react";
import { removeSlotAction, saveSlotAction, type ActionResult } from "@/app/actions/schedule";
import type { BellPeriod, Enrollment, Location, Slot } from "@/lib/queries/schedule";
import { WeekGrid, type GridPeriod } from "./week-grid";
import { Field, LocaleField, ResultMessage, SubmitButton, inputCls, useFormSubmit } from "./form-bits";

type Draft = { slotId?: string; enrollmentId: string; day: number; startsAt: string; endsAt: string; locationId: string; bellPeriodId?: string; effectiveFrom: string; effectiveTo?: string | null };

export function ScheduleEditor({
  studentId, slots, enrollments, bell, locations, today, readOnly,
}: { studentId: string; slots: Slot[]; enrollments: Enrollment[]; bell: BellPeriod[]; locations: Location[]; today: string; readOnly: boolean }) {
  const t = useTranslations("schedule");
  const td = useTranslations("days");
  const active = enrollments.filter((e) => e.status === "active");
  const [draft, setDraft] = useState<Draft | null>(null);
  const { result, setResult, pending, onSubmit } = useFormSubmit(saveSlotAction);
  const [removing, startRemove] = useTransition();
  const [removeResult, setRemoveResult] = useState<ActionResult | null>(null);

  useEffect(() => {
    if (result?.ok) setDraft(null);
  }, [result]);

  // Show blocks in effect today (future-dated blocks appear muted).
  const blocks = useMemo(
    () =>
      slots.map((s) => ({
        key: s.id, day: s.day_of_week, starts_at: s.starts_at, ends_at: s.ends_at, course: s.course, color: s.color,
        provider: s.provider, provider_color: s.provider_color, location: s.location, muted: s.effective_from > today,
        badge: s.effective_from > today ? s.effective_from.slice(5) : undefined,
      })),
    [slots, today],
  );
  const periodsForDay = (day: number) => bell.filter((b) => b.day_of_week === day);
  const gridPeriods: GridPeriod[] = bell.filter((b) => b.day_of_week === 1);

  const openSlot = (key: string) => {
    const s = slots.find((x) => x.id === key);
    if (!s) return;
    setRemoveResult(null);
    setResult(null);
    setDraft({ slotId: s.id, enrollmentId: s.enrollment_id, day: s.day_of_week, startsAt: s.starts_at, endsAt: s.ends_at, locationId: s.location_id, bellPeriodId: s.bell_period_id ?? undefined, effectiveFrom: s.effective_from, effectiveTo: s.effective_to });
  };
  const openEmpty = (day: number, p: GridPeriod) => {
    const bp = bell.find((b) => b.day_of_week === day && b.starts_at === p.starts_at);
    setRemoveResult(null);
    setResult(null);
    setDraft({ enrollmentId: active[0]?.id ?? "", day, startsAt: p.starts_at, endsAt: p.ends_at, locationId: locations[0]?.id ?? "", bellPeriodId: bp?.id, effectiveFrom: today });
  };
  const choosePeriod = (id: string) => {
    const bp = bell.find((b) => b.id === id);
    if (draft) setDraft(bp ? { ...draft, bellPeriodId: bp.id, startsAt: bp.starts_at, endsAt: bp.ends_at } : { ...draft, bellPeriodId: undefined });
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div>
        {!readOnly && <p className="mb-2 px-1 text-xs text-muted">{t("clickHint")}</p>}
        <WeekGrid
          blocks={blocks}
          periods={gridPeriods}
          onSelectBlock={readOnly ? undefined : openSlot}
          onSelectEmpty={readOnly || !active.length ? undefined : openEmpty}
          selectedKey={draft?.slotId}
        />
      </div>

      {!readOnly && (
        <aside className="rounded-xl border border-line bg-surface/60 p-4">
          {!draft ? (
            <div className="space-y-3 text-sm text-muted">
              <p>{t("clickHint")}</p>
              <ResultMessage result={result ?? removeResult} />
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-3">
              <LocaleField />
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold">{draft.slotId ? t("editBlock") : t("addBlock")}</h3>
                <button type="button" onClick={() => setDraft(null)} aria-label={t("cancel")} className="text-muted hover:text-ink"><X className="h-4 w-4" /></button>
              </div>
              <input type="hidden" name="studentId" value={studentId} />
              {draft.slotId && <input type="hidden" name="slotId" value={draft.slotId} />}
              <Field label={t("course")}>
                <select name="enrollmentId" value={draft.enrollmentId} onChange={(e) => setDraft({ ...draft, enrollmentId: e.target.value })} className={inputCls} required>
                  {active.map((e) => <option key={e.id} value={e.id}>{e.course} · {e.provider}</option>)}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label={t("dayOfWeek")}>
                  <select name="dayOfWeek" value={draft.day} onChange={(e) => {
                    const day = Number(e.target.value);
                    const bp = bell.find((b) => b.day_of_week === day && b.starts_at === draft.startsAt);
                    setDraft({ ...draft, day, bellPeriodId: bp?.id });
                  }} className={inputCls}>
                    {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{td(String(d) as "1")}</option>)}
                  </select>
                </Field>
                <Field label={t("period")}>
                  <select value={draft.bellPeriodId ?? ""} onChange={(e) => choosePeriod(e.target.value)} className={inputCls}>
                    <option value="">{t("customTime")}</option>
                    {periodsForDay(draft.day).map((b) => <option key={b.id} value={b.id}>{b.label} · {b.starts_at}</option>)}
                  </select>
                </Field>
              </div>
              {draft.bellPeriodId && <input type="hidden" name="bellPeriodId" value={draft.bellPeriodId} />}
              <div className="grid grid-cols-2 gap-2">
                <Field label={t("start")}>
                  <input type="time" name="startsAt" value={draft.startsAt} onChange={(e) => setDraft({ ...draft, startsAt: e.target.value, bellPeriodId: undefined })} className={inputCls} required />
                </Field>
                <Field label={t("end")}>
                  <input type="time" name="endsAt" value={draft.endsAt} onChange={(e) => setDraft({ ...draft, endsAt: e.target.value, bellPeriodId: undefined })} className={inputCls} required />
                </Field>
              </div>
              <Field label={t("location")}>
                <select name="locationId" value={draft.locationId} onChange={(e) => setDraft({ ...draft, locationId: e.target.value })} className={inputCls}>
                  {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label={t("effectiveFrom")}>
                  <input type="date" name="effectiveFrom" value={draft.effectiveFrom} onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })} className={inputCls} required />
                </Field>
                <Field label={t("effectiveTo")}>
                  <input type="date" name="effectiveTo" value={draft.effectiveTo ?? ""} onChange={(e) => setDraft({ ...draft, effectiveTo: e.target.value || null })} className={inputCls} />
                </Field>
              </div>
              <ResultMessage result={result?.ok ? null : result} />
              <ResultMessage result={removeResult} />
              <div className="flex items-center justify-between gap-2 pt-1">
                {draft.slotId ? (
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => {
                      if (!confirm(t("removeConfirm"))) return;
                      startRemove(async () => {
                        const r = await removeSlotAction(draft.slotId!);
                        setRemoveResult(r);
                        if (r.ok) setDraft(null);
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> {t("remove")}
                  </button>
                ) : <span />}
                <SubmitButton pending={pending} label={t("save")} pendingLabel={t("saving")} />
              </div>
            </form>
          )}
        </aside>
      )}
    </div>
  );
}
