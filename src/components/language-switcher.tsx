"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { Languages } from "lucide-react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { saveLocaleAction } from "@/app/actions/auth";

export function LanguageSwitcher({ current, persist = false }: { current: "es" | "en"; persist?: boolean }) {
  const t = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const change = (locale: "es" | "en") =>
    start(async () => {
      if (persist) await saveLocaleAction(locale);
      router.replace(pathname, { locale });
    });
  return (
    <div role="group" aria-label={t("language")} className="inline-flex items-center gap-1 rounded-lg border border-line bg-card p-1 text-xs font-semibold shadow-sm">
      <Languages className="mx-1 h-3.5 w-3.5 text-muted" aria-hidden />
      {(["es", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          disabled={pending}
          onClick={() => change(l)}
          aria-pressed={current === l}
          title={l === "es" ? t("spanish") : t("english")}
          className={`rounded-md px-2 py-1 uppercase transition ${current === l ? "bg-brand-700 text-white" : "text-muted hover:text-ink"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
