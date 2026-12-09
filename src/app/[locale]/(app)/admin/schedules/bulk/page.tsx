import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { getBulkData } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { Card, PageHeader } from "@/components/ui";
import { BulkForm } from "@/components/schedule/bulk-form";

export default async function BulkPage({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin");
  const t = await getTranslations();
  const data = await getBulkData(profile.id, locale);
  return (
    <>
      <PageHeader title={t("schedule.bulkPage.title")} subtitle={t("schedule.bulkPage.subtitle")} />
      <Card className="p-5">
        <BulkForm {...data} today={schoolToday()} />
      </Card>
    </>
  );
}
