import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { CalendarPlus, Printer } from "lucide-react";
import { requireRole } from "@/lib/auth/guard";
import { getStudentScheduleAdmin } from "@/lib/queries/schedule";
import { schoolToday } from "@/lib/queries/student";
import { Card, CardHeader, PageHeader } from "@/components/ui";
import { ScheduleEditor } from "@/components/schedule/schedule-editor";
import { EnrollmentsCard } from "@/components/schedule/enrollments-card";
import { ExceptionsCard } from "@/components/schedule/exceptions-card";
import { Link } from "@/i18n/navigation";
import { getStudentProgress } from "@/lib/queries/progress";
import { ProgressHistoryCard } from "@/components/progress/history-card";
import { getStudentAccess } from "@/lib/queries/accounts";
import { AccessCard } from "@/components/accounts/access-card";

export default async function StudentProfile({ params }: { params: Promise<{ locale: "es" | "en"; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = await getTranslations();
  const today = schoolToday();
  const [data, history, access] = await Promise.all([getStudentScheduleAdmin(profile.id, id, locale, today), getStudentProgress(profile.id, id, locale), getStudentAccess(profile.id, id)]);
  if (!data) notFound();
  const readOnly = profile.role !== "admin";
  const { student } = data;

  return (
    <>
      <div className="no-print">
      <PageHeader
        title={student.name}
        subtitle={`${student.grade} ${student.group_name ?? ""} · ${student.student_code}`}
        action={
          <div className="flex flex-wrap gap-2">
            <Link href={`/print/schedule/${student.id}`} target="_blank" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-surface">
              <Printer className="h-3.5 w-3.5" /> {t("schedule.print")}
            </Link>
            <a href={`/api/schedule/${student.id}/ics?locale=${locale}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-surface">
              <CalendarPlus className="h-3.5 w-3.5" /> {t("schedule.exportIcs")}
            </a>
          </div>
        }
      />
      </div>
      {readOnly && <p className="mb-4 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-white/5 dark:text-slate-300">{t("nav.readOnly")}</p>}
      <div className="grid grid-cols-1 gap-6">
        <div className="no-print"><ProgressHistoryCard history={history} today={today} /></div>
        {access && (
          <Card className="print:border-0 print:shadow-none">
            <div className="no-print"><CardHeader title={t("roster.access.title")} subtitle={t("roster.access.subtitle")} /></div>
            <AccessCard access={access} canReset={!readOnly} />
          </Card>
        )}
        <Card className="no-print">
          <CardHeader title={t("schedule.weekly")} subtitle={t("schedule.subtitle")} />
          <div className="p-4">
            <ScheduleEditor studentId={student.id} slots={data.slots} enrollments={data.enrollments} bell={data.bell} locations={data.locations} today={today} readOnly={readOnly} />
          </div>
        </Card>
        <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title={t("schedule.enrollments.title")} />
            <EnrollmentsCard studentId={student.id} enrollments={data.enrollments} courses={data.courses} year={data.year} today={today} readOnly={readOnly} groupSubjects={data.groupSubjects} />
          </Card>
          <Card>
            <CardHeader title={t("schedule.exceptions.title")} subtitle={t("schedule.exceptions.subtitle")} />
            <ExceptionsCard studentId={student.id} exceptions={data.exceptions} slots={data.slots} enrollments={data.enrollments} locations={data.locations} today={today} readOnly={readOnly} />
          </Card>
        </div>
      </div>
    </>
  );
}
