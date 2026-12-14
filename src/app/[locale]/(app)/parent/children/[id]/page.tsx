import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { CalendarRange } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getStudentProgress } from "@/lib/queries/progress";
import { getFamilyStudent, getRequestStates } from "@/lib/queries/family";
import { schoolToday } from "@/lib/queries/student";
import { PageHeader } from "@/components/ui";
import { FamilyProgress } from "@/components/family/family-progress";
import { PendingList } from "@/components/family/pending-list";
import { Link } from "@/i18n/navigation";

export default async function ChildDetail({ params }: { params: Promise<{ locale: "es" | "en"; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "parent");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  // Row-level security returns nothing for a student who is not this parent's child.
  const child = await getFamilyStudent(profile.id, id, locale);
  if (!child) notFound();
  const t = await getTranslations("family");
  const today = schoolToday();
  const [history, requests] = await Promise.all([getStudentProgress(profile.id, id, locale), getRequestStates(profile.id, id)]);
  const active = history.filter((e) => e.status === "active");
  return (
    <>
      <PageHeader title={child.name} subtitle={`${child.grade} ${child.group_name ?? ""}`}
        action={<Link href={`/parent/schedule?child=${child.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-surface"><CalendarRange className="h-3.5 w-3.5" /> {t("seeSchedule")}</Link>} />
      <div className="grid gap-6">
        <FamilyProgress studentId={child.id} history={history} requests={requests} today={today} />
        <PendingList history={active} today={today} />
      </div>
    </>
  );
}
