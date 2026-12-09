import { getTranslations, setRequestLocale } from "next-intl/server";
import { Presentation } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { Card, PageHeader } from "@/components/ui";

export default async function TeacherHome({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "teacher");
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t("admin.greeting", { name: profile.full_name.split(" ")[0] })} subtitle={t("roles.teacher")} />
      <Card className="flex items-start gap-4 p-6">
        <Presentation className="h-6 w-6 shrink-0 text-brand-500" />
        <div>
          <p className="text-sm">{t("placeholder.teacher")}</p>
          <p className="mt-2 text-xs font-semibold text-muted">{t("common.comingPhase", { phase: 3 })}</p>
        </div>
      </Card>
    </>
  );
}
