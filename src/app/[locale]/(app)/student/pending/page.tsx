import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { getStudentProgress } from "@/lib/queries/progress";
import { myStudentId } from "@/lib/queries/family";
import { schoolToday } from "@/lib/queries/student";
import { PageHeader } from "@/components/ui";
import { PendingList } from "@/components/family/pending-list";

export default async function MyPending({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "student");
  const t = await getTranslations("family");
  const id = await myStudentId(profile.id);
  if (!id) return <p className="text-sm text-muted">{t("noStudent")}</p>;
  const history = await getStudentProgress(profile.id, id, locale);
  return (
    <>
      <PageHeader title={t("pending.pageTitle")} subtitle={t("pending.pageSubtitle")} />
      <PendingList history={history.filter((e) => e.status === "active")} today={schoolToday()} />
    </>
  );
}
