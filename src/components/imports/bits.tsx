"use client";

import { useTranslations } from "next-intl";
import type { ImportResult } from "@/app/actions/imports";

export function ImportMessage({ result }: { result: ImportResult | null }) {
  const t = useTranslations("imports");
  if (!result) return null;
  if (result.ok) return <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300">{t("saved")}</p>;
  return (
    <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300">
      {t.has(`errors.${result.error}`) ? t(`errors.${result.error}` as "errors.unknown") : t("errors.unknown")}
    </p>
  );
}

const STATUS_CLS: Record<string, string> = {
  uploaded: "bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-white/5 dark:text-slate-300",
  mapped: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300",
  validated: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300",
  committed: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300",
  discarded: "bg-slate-50 text-slate-500 ring-slate-400/20 line-through dark:bg-white/5",
};

export function ReportStatus({ status }: { status: string }) {
  const t = useTranslations("imports.status");
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_CLS[status]}`}>{t(status as "uploaded")}</span>;
}

/** Wizard progress: Upload → Map → Validate → Confirm. */
export function Stepper({ step }: { step: 1 | 2 | 3 | 4 | 5 }) {
  const t = useTranslations("imports.steps");
  const items = [t("upload"), t("map"), t("validate"), t("commit")];
  return (
    <ol className="mb-6 grid grid-cols-4 gap-2" aria-label="steps">
      {items.map((label, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "current" : "todo";
        return (
          <li key={label} aria-current={state === "current" ? "step" : undefined} className="min-w-0">
            <div className={`h-1.5 rounded-full ${state === "todo" ? "bg-slate-200 dark:bg-white/10" : state === "done" ? "bg-brand-600" : "bg-gold-500"}`} />
            <p className={`mt-1.5 truncate text-xs font-semibold ${state === "todo" ? "text-muted" : "text-ink"}`}>
              <span className="tabular-nums">{n}.</span> {label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
