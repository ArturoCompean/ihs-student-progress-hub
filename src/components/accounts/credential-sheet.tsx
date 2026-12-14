"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Printer, ShieldAlert } from "lucide-react";
import type { Credential } from "@/app/actions/roster";
import { BrandMark } from "@/components/brand";

/**
 * Printable access cards (one per person, cut along the dashed lines). The text on each card is in Spanish and
 * English, because some parents do not read English and some staff do not read Spanish.
 */
export function CredentialSheet({ credentials }: { credentials: Credential[] }) {
  const t = useTranslations("roster.cards");
  const [origin, setOrigin] = useState(process.env.NEXT_PUBLIC_APP_URL ?? "");
  useEffect(() => { if (!origin) setOrigin(window.location.origin); }, [origin]);
  if (!credentials.length) return null;
  const students = credentials.filter((c) => c.kind === "student");
  const parents = credentials.filter((c) => c.kind === "parent");
  return (
    <section className="space-y-4" data-testid="credentials">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-200">
        <p className="flex items-start gap-2"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />{t("warning")}</p>
        <button type="button" onClick={() => window.print()} data-testid="print-credentials"
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-brand-800">
          <Printer className="h-3.5 w-3.5" /> {t("print", { count: credentials.length })}
        </button>
      </div>
      <div className="print-area grid gap-4 sm:grid-cols-2 print:grid-cols-2 print:gap-0">
        {[...students, ...parents].map((c) => (
          <article key={`${c.kind}:${c.login}`} data-login={c.login} className="credential-card break-inside-avoid rounded-xl border-2 border-dashed border-line bg-card p-5 print:rounded-none print:border-slate-400">
            <header className="flex items-center gap-2.5">
              <BrandMark className="h-8 w-8" />
              <div className="leading-tight">
                <p className="font-display text-sm font-bold">IHS Student Progress Hub</p>
                <p className="text-[11px] text-muted">Colegio Picacho McGregor</p>
              </div>
              <span className="ml-auto rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-800 dark:bg-white/10 dark:text-brand-200">
                {c.kind === "student" ? "Alumno · Student" : "Padre/Madre · Parent"}
              </span>
            </header>
            <p className="mt-4 font-display text-lg font-bold">{c.name}</p>
            {c.detail && <p className="text-xs text-muted">{c.kind === "parent" ? `Hijos · Children: ${c.detail}` : c.detail}</p>}
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              <dt className="text-muted">Página · Site</dt><dd className="break-all font-semibold">{origin || "—"}</dd>
              <dt className="text-muted">{c.kind === "student" ? "Matrícula · ID" : "Usuario · Login"}</dt><dd className="break-all font-mono font-semibold">{c.login}</dd>
              <dt className="text-muted">Contraseña · Password</dt><dd className="font-mono text-base font-bold tracking-wide" data-testid="temp-password">{c.password}</dd>
            </dl>
            <p className="mt-3 border-t border-line pt-2 text-[11px] leading-snug text-muted">
              Es temporal: al entrar por primera vez te pedirá crear tu propia contraseña. No la compartas.<br />
              Temporary: you will be asked to create your own password the first time you sign in. Do not share it.
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
