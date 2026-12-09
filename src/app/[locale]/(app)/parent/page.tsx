import { getTranslations, setRequestLocale } from "next-intl/server";
import { Users } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { Card, PageHeader } from "@/components/ui";

export default async function ParentHome({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "parent");
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t("admin.greeting", { name: profile.full_name.split(" ")[0] })} subtitle={t("roles.parent")} />
      <Card className="flex items-start gap-4 p-6">
        <Users className="h-6 w-6 shrink-0 text-brand-500" />
        <div>
          <p className="text-sm">{t("placeholder.parent")}</p>
          <p className="mt-2 text-xs font-semibold text-muted">{t("common.comingPhase", { phase: 6 })}</p>
        </div>
      </Card>
    </>
  );
}
