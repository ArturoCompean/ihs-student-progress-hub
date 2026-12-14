import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { getCurrentProfile } from "@/lib/auth/session";
import { BrandMark } from "@/components/brand";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ChangePasswordForm } from "@/components/change-password-form";
import { signOutAction } from "@/app/actions/auth";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await getCurrentProfile();
  if (!profile) return redirect({ href: "/login", locale });
  const t = await getTranslations("account");
  return (
    <main className="flex min-h-dvh flex-col px-6 py-8 sm:px-12">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BrandMark className="h-9 w-9" />
          <span className="font-display font-bold">IHS Hub</span>
        </div>
        <LanguageSwitcher current={locale} />
      </div>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
        <h1 className="font-display text-3xl font-bold tracking-tight">{profile.must_change_password ? t("firstTitle") : t("title")}</h1>
        <p className="mt-2 text-sm text-muted">{profile.must_change_password ? t("firstSubtitle", { name: profile.full_name.split(" ")[0] }) : t("subtitle")}</p>
        <ChangePasswordForm locale={locale} temporary={profile.must_change_password} />
        <form action={signOutAction} className="mt-6 text-center">
          <input type="hidden" name="locale" value={locale} />
          <button className="text-xs font-semibold text-muted hover:underline">{t("signOut")}</button>
        </form>
      </div>
    </main>
  );
}
