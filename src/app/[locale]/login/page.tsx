import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getCurrentProfile, roleHome } from "@/lib/auth/session";
import { LoginForm } from "@/components/login-form";
import { LanguageSwitcher } from "@/components/language-switcher";
import { BrandMark } from "@/components/brand";

const DEMO = [
  { role: "admin", email: "admin@demo.ihs.school" },
  { role: "teacher", email: "mariana.torres@demo.ihs.school" },
  { role: "student", email: "john.smith@demo.ihs.school" },
  { role: "parent", email: "emily.smith.familia@demo.ihs.school" },
] as const;

export default async function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await getCurrentProfile();
  if (profile) redirect({ href: roleHome[profile.role], locale });
  const t = await getTranslations();
  const showDemo = process.env.SHOW_DEMO_ACCOUNTS === "true" || process.env.NODE_ENV !== "production";

  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-brand-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <BrandMark className="h-11 w-11" />
          <div>
            <p className="font-display text-lg font-bold leading-tight">{t("app.school")}</p>
            <p className="text-sm text-brand-200">{t("app.network")}</p>
          </div>
        </div>
        <div className="max-w-md">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-gold-400 ring-1 ring-white/15">International High School</p>
          <h1 className="font-display text-4xl font-extrabold leading-tight tracking-tight">{t("app.name")}</h1>
          <p className="mt-4 text-lg text-brand-100">{t("app.tagline")}</p>
          <div className="mt-10 flex flex-wrap gap-2">
            {[
              ["Keystone", "#2563EB"],
              ["Nelson Academy DLX", "#7C3AED"],
              ["USPA", "#0D9488"],
            ].map(([name, color]) => (
              <span key={name} className="inline-flex items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm ring-1 ring-white/10">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                {name}
              </span>
            ))}
          </div>
        </div>
        <p className="text-xs text-brand-300">{t("auth.privacy")}</p>
      </section>

      <section className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 lg:invisible">
            <BrandMark className="h-9 w-9" />
            <span className="font-display font-bold">IHS Hub</span>
          </div>
          <LanguageSwitcher current={locale as "es" | "en"} />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h2 className="font-display text-3xl font-bold tracking-tight">{t("auth.title")}</h2>
          <p className="mt-2 text-sm text-muted">{t("auth.subtitle")}</p>
          <LoginForm locale={locale} />
          {showDemo && (
            <div className="mt-10 rounded-xl border border-dashed border-line p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t("auth.demoAccounts")}</p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {DEMO.map((d) => (
                  <li key={d.email} className="flex items-center justify-between gap-3">
                    <span className="text-muted">{t(`roles.${d.role}`)}</span>
                    <code className="truncate rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-800 dark:bg-white/5 dark:text-brand-200">{d.email}</code>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">{t("auth.demoPassword", { password: "Demo1234!" })}</p>
            </div>
          )}
          <p className="mt-8 text-xs text-muted lg:hidden">{t("auth.privacy")}</p>
        </div>
      </section>
    </main>
  );
}

export const dynamic = "force-dynamic";
