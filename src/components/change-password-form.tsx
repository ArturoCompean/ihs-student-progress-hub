"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { KeyRound, LoaderCircle } from "lucide-react";
import { changePasswordAction, type ChangePasswordState } from "@/app/actions/account";

const input = "mt-1.5 block w-full rounded-lg border border-line bg-card px-3.5 py-2.5 text-sm shadow-sm outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

export function ChangePasswordForm({ locale, temporary }: { locale: string; temporary: boolean }) {
  const t = useTranslations("account");
  const [state, action, pending] = useActionState<ChangePasswordState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="mt-8 space-y-5">
      <input type="hidden" name="locale" value={locale} />
      <label className="block">
        <span className="text-sm font-medium">{temporary ? t("current.temporary") : t("current.label")}</span>
        <input name="current" type="password" required autoComplete="current-password" className={input} />
      </label>
      <label className="block">
        <span className="text-sm font-medium">{t("next")}</span>
        <input name="next" type="password" required minLength={8} autoComplete="new-password" className={input} />
        <span className="mt-1 block text-xs text-muted">{t("rule")}</span>
      </label>
      <label className="block">
        <span className="text-sm font-medium">{t("confirm")}</span>
        <input name="confirm" type="password" required minLength={8} autoComplete="new-password" className={input} />
      </label>
      {state.error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300">
          {t(`errors.${state.error}`)}
        </p>
      )}
      <button type="submit" disabled={pending} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-800 disabled:opacity-60">
        {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
        {t("submit")}
      </button>
    </form>
  );
}
