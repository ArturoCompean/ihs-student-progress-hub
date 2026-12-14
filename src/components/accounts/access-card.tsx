"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { KeyRound } from "lucide-react";
import { resetPasswordAction, type Credential } from "@/app/actions/roster";
import type { AccessPerson, StudentAccess } from "@/lib/queries/accounts";
import { CredentialSheet } from "./credential-sheet";

/** Who can sign in for this student, and a button to issue a new temporary password (admin only). */
export function AccessCard({ access, canReset }: { access: StudentAccess; canReset: boolean }) {
  const t = useTranslations("roster.access");
  const [cred, setCred] = useState<Credential | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const reset = (p: AccessPerson) => {
    if (!p.profile_id || !confirm(t("confirm", { name: p.name }))) return;
    start(async () => {
      const r = await resetPasswordAction(p.profile_id!);
      if (r.ok) { setCred(r.credential); setError(false); } else setError(true);
    });
  };
  const row = (p: AccessPerson, role: string) => (
    <li key={`${role}:${p.name}:${p.login}`} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm" data-person={p.login ?? ""}>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{p.name} <span className="text-xs font-normal text-muted">· {role}</span></p>
        <p className="text-xs text-muted">{p.login ? `${t("login")}: ${p.login}` : t("noAccount")}</p>
      </div>
      {p.login && (
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${p.must_change_password
          ? "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-200"
          : "bg-emerald-50 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-200"}`}>
          {p.must_change_password ? t("pendingFirst") : t("active")}
        </span>
      )}
      {canReset && p.profile_id && (
        <button type="button" disabled={pending} onClick={() => reset(p)} data-testid="reset-password"
          className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-semibold hover:bg-surface disabled:opacity-50">
          <KeyRound className="h-3.5 w-3.5" /> {t("reset")}
        </button>
      )}
    </li>
  );
  return (
    <div>
      <ul className="no-print divide-y divide-line">
        {row(access.student, t("student"))}
        {access.parents.map((p) => row(p, t(`rel.${p.relationship === "mother" || p.relationship === "father" ? p.relationship : "guardian"}`)))}
        {access.parents.length === 0 && <li className="px-5 py-3 text-xs text-muted">{t("noParents")}</li>}
      </ul>
      {error && <p role="alert" className="no-print px-5 pb-3 text-sm text-rose-700">{t("error")}</p>}
      {cred && <div className="border-t border-line p-5"><CredentialSheet credentials={[cred]} /></div>}
    </div>
  );
}
