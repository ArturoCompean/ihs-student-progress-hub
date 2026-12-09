"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { ArrowDownRight, Check, X } from "lucide-react";
import { reviewDropAction, type ImportResult } from "@/app/actions/imports";
import { useRouter } from "@/i18n/navigation";
import { CourseChip } from "@/components/ui";
import { inputCls } from "@/components/schedule/form-bits";
import { ImportMessage } from "./bits";

type Drop = { id: string; student: string; course: string; color: string; provider: string; report_date: string; progress_pct: number; previous_pct: number | null; previous_date: string | null };

export function DropReview({ drops }: { drops: Drop[] }) {
  const t = useTranslations("imports.review");
  if (drops.length === 0) return <p className="px-5 py-6 text-sm text-muted">{t("empty")}</p>;
  return <ul className="divide-y divide-line">{drops.map((d) => <DropItem key={d.id} d={d} />)}</ul>;
}

function DropItem({ d }: { d: Drop }) {
  const t = useTranslations("imports.review");
  const router = useRouter();
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const decide = (decision: "accepted" | "rejected") => start(async () => {
    const r = await reviewDropAction(d.id, decision, note);
    setResult(r.ok ? null : r);
    if (r.ok) router.refresh();
  });
  return (
    <li className="grid gap-3 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_260px_minmax(0,1fr)] lg:items-center">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{d.student}</p>
        <div className="mt-1"><CourseChip name={d.course} color={d.color} provider={d.provider} /></div>
      </div>
      <div className="text-sm">
        <p className="text-xs text-muted">{t("from", { prev: d.previous_pct === null ? "—" : `${d.previous_pct}%`, date: d.previous_date ?? "—" })}</p>
        <p className="flex flex-wrap items-center gap-1 whitespace-nowrap font-semibold text-rose-700 dark:text-rose-300"><ArrowDownRight className="h-4 w-4" />{t("to", { now: `${d.progress_pct}%` })} <span className="font-normal text-muted">· {d.report_date}</span></p>
      </div>
      <div className="space-y-2">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("note")} maxLength={500} className={`${inputCls} !mt-0 !py-1.5 text-xs`} />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => decide("accepted")} className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"><Check className="h-3.5 w-3.5" />{t("accept")}</button>
          <button type="button" disabled={pending} onClick={() => decide("rejected")} className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold disabled:opacity-50"><X className="h-3.5 w-3.5" />{t("reject")}</button>
        </div>
        <ImportMessage result={result} />
      </div>
    </li>
  );
}
