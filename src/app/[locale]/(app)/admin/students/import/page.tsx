import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { RosterImport } from "@/components/accounts/roster-import";

export const metadata = { title: "Import students" };

export default async function RosterImportPage({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireRole(locale, "admin");
  const t = await getTranslations("roster");
  return (
    <>
      <div className="no-print"><PageHeader title={t("title")} subtitle={t("subtitle")} /></div>
      <Card className="print:border-0 print:shadow-none">
        <div className="no-print"><CardHeader title={t("cardTitle")} subtitle={t("cardSubtitle")} /></div>
        <RosterImport />
      </Card>
    </>
  );
}
