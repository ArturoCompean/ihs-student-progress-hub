"use client";

import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { BellRing, CircleCheck, Clock3 } from "lucide-react";
import { requestUpdateAction } from "@/app/actions/family";
import type { RequestState } from "@/lib/queries/family";
import { useRouter } from "@/i18n/navigation";

/** "Solicitar actualización de avance" for one course, with the state of the last request. */
export function RequestUpdateButton({ studentId, enrollmentId, state, today }: { studentId: string; enrollmentId: string; state?: RequestState; today: string }) {
  const t = useTranslations("family.request");
  const format = useFormatter();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const date = (d: string) => format.dateTime(new Date(d.length === 10 ? d + "T12:00:00" : d), { day: "numeric", month: "short" });

  if (state && (state.status === "pending" || state.status === "in_progress"))
    return <p className="flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300" data-testid="request-state"><Clock3 className="h-3.5 w-3.5" />{t(state.status === "pending" ? "sent" : "inProgress", { date: date(state.created_at) })}</p>;
  const locked = state?.locked_until && state.locked_until > today;
  if (locked)
    return <p className="flex items-center gap-1.5 text-xs text-muted" data-testid="request-state"><CircleCheck className="h-3.5 w-3.5 text-emerald-600" />{t(state!.status === "resolved" ? "resolved" : "closed", { date: date(state!.resolved_at ?? state!.created_at) })} · {t("again", { date: date(state!.locked_until!) })}</p>;

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid="request-update"
        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold shadow-sm hover:bg-surface">
        <BellRing className="h-3.5 w-3.5 text-brand-600" /> {t("button")}
      </button>
    );
  return (
    <form className="space-y-2 rounded-lg bg-surface p-3" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await requestUpdateAction({ studentId, enrollmentId, note });
        if (r.ok) { setOpen(false); router.refresh(); } else setError(r.error);
      });
    }}>
      <p className="text-xs text-muted">{t("explain")}</p>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} rows={2} placeholder={t("notePlaceholder")} name="note"
        className="block w-full rounded-lg border border-line bg-card px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
      {error && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{t(`errors.${error}` as "errors.failed")}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} data-testid="request-send" className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t("send")}</button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-muted hover:bg-card">{t("cancel")}</button>
      </div>
    </form>
  );
}
