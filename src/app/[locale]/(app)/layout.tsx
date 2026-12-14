import { getTranslations, setRequestLocale } from "next-intl/server";
import { LogOut } from "lucide-react";
import { redirect } from "@/i18n/navigation";
import { getCurrentProfile } from "@/lib/auth/session";
import { NAV } from "@/lib/nav";
import { BrandMark } from "@/components/brand";
import { SidebarNav, MobileNav } from "@/components/sidebar-nav";
import { LanguageSwitcher } from "@/components/language-switcher";
import { ThemeToggle } from "@/components/theme-toggle";
import { signOutAction } from "@/app/actions/auth";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await getCurrentProfile();
  if (!profile) return redirect({ href: "/login", locale });
  if (profile.must_change_password) return redirect({ href: "/change-password", locale });
  const t = await getTranslations();
  const items = NAV[profile.role];
  const initials = profile.full_name.split(" ").map((p) => p[0]).slice(0, 2).join("");

  const brand = (
    <div className="flex items-center gap-2.5">
      <BrandMark className="h-9 w-9" />
      <div className="leading-tight">
        <p className="font-display text-sm font-bold text-white">IHS Hub</p>
        <p className="text-[11px] text-brand-300">Picacho McGregor</p>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh">
      <div className="no-print hidden w-64 shrink-0 bg-brand-900 lg:block">
      <aside className="sticky top-0 flex h-dvh flex-col px-4 py-5">
        <div className="mb-8 px-1">{brand}</div>
        <nav className="flex-1 overflow-y-auto pr-1">
          <SidebarNav items={items} />
        </nav>
        <p className="mt-4 rounded-lg bg-white/5 px-3 py-2 text-[11px] leading-snug text-brand-300">{t("common.demoData")}</p>
      </aside>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur sm:px-6 lg:px-8">
          <MobileNav items={items} header={brand} />
          <div className="flex-1" />
          <LanguageSwitcher current={locale as "es" | "en"} persist />
          <ThemeToggle />
          <div className="ml-1 flex items-center gap-3 border-l border-line pl-4">
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-sm font-semibold">{profile.full_name}</p>
              <p className="text-xs text-muted">{t(`roles.${profile.role}`)}</p>
            </div>
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800 dark:bg-brand-800 dark:text-brand-100">{initials}</span>
            <form action={signOutAction}>
              <input type="hidden" name="locale" value={locale} />
              <button title={t("common.signOut")} aria-label={t("common.signOut")} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted transition hover:bg-card hover:text-ink">
                <LogOut className="h-4 w-4" />
              </button>
            </form>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
