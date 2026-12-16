import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { withUser } from "@/lib/db";
import { getSubjects, getTimetableStatus } from "@/lib/queries/timetable";
import { hasTimetables } from "@/lib/queries/features";
import { schoolToday } from "@/lib/queries/student";
import { PageHeader } from "@/components/ui";
import { TimetableImport } from "@/components/schedule/timetable-import";

export const metadata = { title: "Group timetables" };

/** Next semester by default: from the first Monday after Jan 6 (or today, once the year has turned) to the end of the school year. */
function defaults(today: string, yearEnds: string | null) {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  let from = today;
  if (m >= 8) {
    const d = new Date(Date.UTC(y + 1, 0, 7));
    while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
    from = d.toISOString().slice(0, 10);
  }
  return { from, to: yearEnds && yearEnds > from ? yearEnds : `${Number(from.slice(0, 4))}-06-30` };
}

export default async function TimetablesPage({ params }: { params: Promise<{ locale: "es" | "en" }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "admin");
  const t = await getTranslations("timetable");
  if (!(await withUser(profile.id, hasTimetables))) {
    return (
      <>
        <PageHeader title={t("title")} subtitle={t("subtitle")} />
        <p role="alert" data-testid="tt-not-installed" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300">{t("notInstalled")}</p>
      </>
    );
  }
  const [subjects, status, [year]] = await Promise.all([
    getSubjects(profile.id),
    getTimetableStatus(profile.id),
    withUser(profile.id, (tx) => tx<{ ends_on: string }[]>`select to_char(ends_on, 'YYYY-MM-DD') as ends_on from school_years where is_current`),
  ]);
  const d = defaults(schoolToday(), year?.ends_on ?? null);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {status.length > 0 && (
        <ul className="mb-4 space-y-1 text-sm" data-testid="tt-status">
          {status.map((s) => (
            <li key={s.from} className="rounded-lg bg-surface px-3 py-2">{t("status", { from: s.from, to: s.to ?? "—", groups: s.groups, classes: s.classes })}</li>
          ))}
        </ul>
      )}
      <TimetableImport defaultFrom={d.from} defaultTo={d.to} subjects={subjects} />
    </>
  );
}
