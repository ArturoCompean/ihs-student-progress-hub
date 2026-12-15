"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { Unlink } from "lucide-react";
import { deleteIdentityAction } from "@/app/actions/imports";
import { useRouter } from "@/i18n/navigation";

export function DeleteLinkButton({ id, label }: { id: string; label: string }) {
  const t = useTranslations("imports.links");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} data-testid="delete-link"
      onClick={() => { if (confirm(t("confirm", { label }))) start(async () => { await deleteIdentityAction(id); router.refresh(); }); }}
      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:text-rose-300 dark:hover:bg-rose-500/10">
      <Unlink className="h-3.5 w-3.5" /> {t("delete")}
    </button>
  );
}
