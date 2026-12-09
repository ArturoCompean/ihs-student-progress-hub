"use client";

import { useState, useTransition } from "react";
import { useTranslations, useLocale } from "next-intl";
import type { ActionResult } from "@/app/actions/schedule";

export const inputCls =
  "mt-1 block w-full rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

export function LocaleField() {
  return <input type="hidden" name="locale" value={useLocale()} />;
}

export function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block text-xs font-medium text-muted ${className}`}>
      {label}
      {children}
    </label>
  );
}

export function ResultMessage({ result }: { result: ActionResult | null }) {
  const t = useTranslations("schedule");
  if (!result) return null;
  if (result.ok)
    return <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300">{result.count !== undefined ? t("bulkPage.applied", { count: result.count }) : t("saved")}</p>;
  return (
    <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300">
      <p>{t(`errors.${result.error}` as "errors.unknown")}</p>
      {result.conflicts && (
        <ul className="mt-1 list-disc pl-5 text-xs">
          {result.conflicts.slice(0, 12).map((c) => <li key={c}>{c}</li>)}
        </ul>
      )}
    </div>
  );
}

export function SubmitButton({ pending, label, pendingLabel }: { pending: boolean; label: string; pendingLabel: string }) {
  return (
    <button type="submit" disabled={pending} className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800 disabled:opacity-60">
      {pending ? pendingLabel : label}
    </button>
  );
}

/**
 * Submits a form to a server action WITHOUT React's automatic form reset, so controlled
 * selects keep showing what is really being edited after an error.
 */
export function useFormSubmit(fn: (prev: unknown, form: FormData) => Promise<ActionResult>) {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    start(async () => setResult(await fn(null, data)));
  };
  return { result, setResult, pending, onSubmit };
}
