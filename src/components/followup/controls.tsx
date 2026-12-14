"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Check, CheckCheck, Plus, X } from "lucide-react";
import {
  addAssignmentAction, addInterventionAction, closeInterventionAction, setAssignmentStatusAction, setRequestStatusAction, type FollowResult,
} from "@/app/actions/followup";
import { useRouter } from "@/i18n/navigation";
import { Field, inputCls } from "@/components/schedule/form-bits";

function Msg({ r }: { r: FollowResult | null }) {
  const t = useTranslations("followup.errors");
  if (!r || r.ok) return null;
  return <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{t(r.error as "unknown")}</p>;
}

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<FollowResult | null>(null);
  const run = (fn: () => Promise<FollowResult>, after?: () => void) => start(async () => {
    const r = await fn(); setResult(r); if (r.ok) { after?.(); router.refresh(); }
  });
  return { pending, result, run };
}

const btn = "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50";

export function RequestActions({ id, status }: { id: string; status: string }) {
  const t = useTranslations("followup.requests");
  const [note, setNote] = useState("");
  const { pending, result, run } = useRun();
  return (
    <div className="space-y-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t("notePlaceholder")} className={`${inputCls} !mt-0 !py-1.5 text-xs`} />
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={pending} onClick={() => run(() => setRequestStatusAction(id, "resolved", note))} className={`${btn} bg-brand-700 text-white`}><CheckCheck className="h-3.5 w-3.5" />{t("resolve")}</button>
        {status === "pending" && <button type="button" disabled={pending} onClick={() => run(() => setRequestStatusAction(id, "in_progress", note))} className={`${btn} border border-line bg-card`}>{t("start")}</button>}
        <button type="button" disabled={pending} onClick={() => run(() => setRequestStatusAction(id, "cancelled", note))} className={`${btn} text-muted hover:bg-surface`}><X className="h-3.5 w-3.5" />{t("cancel")}</button>
      </div>
      <Msg r={result} />
    </div>
  );
}

export function AssignmentDone({ id }: { id: string }) {
  const t = useTranslations("followup.assignments");
  const { pending, result, run } = useRun();
  return (
    <>
      <button type="button" disabled={pending} onClick={() => run(() => setAssignmentStatusAction(id, "done"))} className={`${btn} border border-line bg-card hover:bg-surface`}>
        <Check className="h-3.5 w-3.5" />{t("markDone")}
      </button>
      <Msg r={result} />
    </>
  );
}

export function AssignmentForm({ enrollments }: { enrollments: { id: string; label: string }[] }) {
  const t = useTranslations("followup.assignments");
  const [open, setOpen] = useState(false);
  const { pending, result, run } = useRun();
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={`${btn} bg-brand-700 !px-3 !py-2 text-white`}><Plus className="h-4 w-4" />{t("add")}</button>;
  return (
    <form className="grid gap-3 p-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_160px_auto] md:items-end"
      onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); const form = e.currentTarget; run(() => addAssignmentAction(null, d), () => { form.reset(); setOpen(false); }); }}>
      <Field label={t("enrollment")}>
        <select name="enrollmentId" required className={inputCls}><option value="">—</option>{enrollments.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      </Field>
      <Field label={t("titleField")}><input name="title" required minLength={2} maxLength={200} className={inputCls} /></Field>
      <Field label={t("due")}><input type="date" name="dueDate" className={inputCls} /></Field>
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={`${btn} bg-brand-700 !px-3 !py-2 text-white`}>{t("save")}</button>
        <button type="button" onClick={() => setOpen(false)} className={`${btn} !py-2 text-muted`}>{t("close")}</button>
      </div>
      <p className="text-[11px] text-muted md:col-span-4">{t("manualHint")}</p>
      <Msg r={result} />
    </form>
  );
}

export function InterventionForm({ students, today, presetStudent }: { students: { id: string; label: string }[]; today: string; presetStudent?: string }) {
  const t = useTranslations("followup.interventions");
  const [open, setOpen] = useState(!!presetStudent);
  const { pending, result, run } = useRun();
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={`${btn} bg-brand-700 !px-3 !py-2 text-white`}><Plus className="h-4 w-4" />{t("add")}</button>;
  return (
    <form className="grid gap-3 p-5 md:grid-cols-2"
      onSubmit={(e) => { e.preventDefault(); const d = new FormData(e.currentTarget); const form = e.currentTarget; run(() => addInterventionAction(null, d), () => { form.reset(); setOpen(false); }); }}>
      <Field label={t("student")}>
        <select name="studentId" required defaultValue={presetStudent ?? ""} className={inputCls}><option value="">—</option>{students.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("date")}><input type="date" name="occurredOn" defaultValue={today} required className={inputCls} /></Field>
        <Field label={t("followUpOn")}><input type="date" name="followUpOn" className={inputCls} /></Field>
      </div>
      <Field label={t("reason")} className="md:col-span-2"><input name="reason" required minLength={3} maxLength={300} placeholder={t("reasonPlaceholder")} className={inputCls} /></Field>
      <fieldset className="flex flex-wrap gap-4 text-sm md:col-span-2">
        <legend className="mb-1 text-xs font-medium text-muted">{t("contacted")}</legend>
        {(["contactedStudent", "contactedParents", "contactedProvider"] as const).map((k) => (
          <label key={k} className="inline-flex items-center gap-2"><input type="checkbox" name={k} className="h-4 w-4" />{t(k)}</label>
        ))}
      </fieldset>
      <Field label={t("agreements")} className="md:col-span-2"><textarea name="agreements" rows={2} maxLength={2000} className={inputCls} /></Field>
      <Field label={t("notes")} className="md:col-span-2">
        <textarea name="notes" rows={2} maxLength={4000} className={inputCls} />
        <span className="mt-1 block text-[11px] font-normal text-muted">{t("notesHint")}</span>
      </Field>
      <div className="flex items-center gap-2 md:col-span-2">
        <button type="submit" disabled={pending} className={`${btn} bg-brand-700 !px-3 !py-2 text-white`}>{t("save")}</button>
        <button type="button" onClick={() => setOpen(false)} className={`${btn} !py-2 text-muted`}>{t("close")}</button>
        <Msg r={result} />
      </div>
    </form>
  );
}

export function CloseIntervention({ id }: { id: string }) {
  const t = useTranslations("followup.interventions");
  const [outcome, setOutcome] = useState("");
  const { pending, result, run } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder={t("outcomePlaceholder")} maxLength={1000} className={`${inputCls} !mt-0 !w-64 !py-1.5 text-xs`} />
      <button type="button" disabled={pending || outcome.trim().length < 2} onClick={() => run(() => closeInterventionAction(id, outcome))} className={`${btn} bg-brand-700 text-white`}><CheckCheck className="h-3.5 w-3.5" />{t("close_")}</button>
      <Msg r={result} />
    </div>
  );
}
