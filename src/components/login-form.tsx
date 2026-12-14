"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { LogIn, LoaderCircle } from "lucide-react";
import { signInAction, type SignInState } from "@/app/actions/auth";

export function LoginForm({ locale }: { locale: string }) {
  const t = useTranslations("auth");
  const [state, action, pending] = useActionState<SignInState, FormData>(signInAction, {});
  return (
    <form action={action} className="mt-8 space-y-5">
      <input type="hidden" name="locale" value={locale} />
      <label className="block">
        <span className="text-sm font-medium">{t("email")}</span>
        <input name="email" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} className="mt-1.5 block w-full rounded-lg border border-line bg-card px-3.5 py-2.5 text-sm shadow-sm outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
      </label>
      <label className="block">
        <span className="text-sm font-medium">{t("password")}</span>
        <input name="password" type="password" required autoComplete="current-password" className="mt-1.5 block w-full rounded-lg border border-line bg-card px-3.5 py-2.5 text-sm shadow-sm outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15" />
      </label>
      {state.error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300">
          {t(state.error)}
        </p>
      )}
      <button type="submit" disabled={pending} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/30 disabled:opacity-60">
        {pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
        {pending ? t("submitting") : t("submit")}
      </button>
    </form>
  );
}
