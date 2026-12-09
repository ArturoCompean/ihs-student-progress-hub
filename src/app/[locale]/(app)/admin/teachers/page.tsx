import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { getTeachersAdmin } from "@/lib/queries/admin";
import { Card, PageHeader } from "@/components/ui";
import { TeacherGroupsEditor } from "@/components/teacher-groups-editor";

export default async function TeachersPage({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin", "coordinator");
  const t = await getTranslations();
  const { teachers, groups } = await getTeachersAdmin(profile.id, locale);
  return (
    <>
      <PageHeader title={t("adminTeachers.title")} subtitle={t("adminTeachers.subtitle")} />
      {profile.role !== "admin" && <p className="mb-4 inline-flex rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-white/5 dark:text-slate-300">{t("nav.readOnly")}</p>}
      <Card>
        <ul className="divide-y divide-line">
          {teachers.map((tc) => (
            <li key={tc.id} className="grid gap-3 px-5 py-4 md:grid-cols-[220px_minmax(0,1fr)_140px]">
              <div>
                <p className="font-semibold">{tc.name}</p>
                <p className="truncate text-xs text-muted">{tc.email}{tc.employee_code && ` · ${tc.employee_code}`}</p>
              </div>
              <TeacherGroupsEditor teacherId={tc.id} groups={tc.groups} allGroups={groups} readOnly={profile.role !== "admin"} />
              <dl className="flex gap-6 text-sm md:block md:space-y-1 md:text-right">
                <div><dt className="text-[11px] text-muted">{t("adminTeachers.ihsStudents")}</dt><dd className="font-semibold tabular-nums">{tc.ihs_students}</dd></div>
                <div><dt className="text-[11px] text-muted">{t("adminTeachers.classes")}</dt><dd className="font-semibold tabular-nums">{tc.classes}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
