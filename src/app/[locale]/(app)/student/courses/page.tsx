import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { getStudentProgress } from "@/lib/queries/progress";
import { getRequestStates, myStudentId } from "@/lib/queries/family";
import { schoolToday } from "@/lib/queries/student";
import { PageHeader } from "@/components/ui";
import { FamilyProgress } from "@/components/family/family-progress";

export default async function MyCourses({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "student");
  const t = await getTranslations("family");
  const id = await myStudentId(profile.id);
  if (!id) return <p className="text-sm text-muted">{t("noStudent")}</p>;
  const today = schoolToday();
  const [history, requests] = await Promise.all([getStudentProgress(profile.id, id, locale), getRequestStates(profile.id, id)]);
  return (
    <>
      <PageHeader title={t("myCoursesTitle")} subtitle={t("myCoursesSubtitle")} />
      <FamilyProgress studentId={id} history={history} requests={requests} today={today} />
    </>
  );
}
