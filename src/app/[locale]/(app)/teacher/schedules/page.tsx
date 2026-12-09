import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireRole } from "@/lib/auth/guard";
import { getGroupWeek, getTeacherFilters } from "@/lib/queries/teacher";
import { schoolToday } from "@/lib/queries/student";
import { timesOverlap, WEEK_DAYS } from "@/lib/schedule";
import { Card, PageHeader } from "@/components/ui";
import { Link } from "@/i18n/navigation";

export default async function GroupWeek({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<{ group?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "teacher");
  const t = await getTranslations();
  const { groups } = await getTeacherFilters(profile.id, locale);
  const sp = await searchParams;
  const groupId = groups.find((g) => g.id === sp.group)?.id ?? groups[0]?.id;
  const data = groupId ? await getGroupWeek(profile.id, locale, groupId, schoolToday()) : null;
  const students = data ? [...new Map(data.blocks.map((b) => [b.student_id, b.name])).entries()] : [];

  return (
    <>
      <PageHeader title={t("teacher.weekTitle")} subtitle={t("teacher.weekSubtitle")} />
      <div className="mb-4 flex flex-wrap gap-2">
        {groups.map((g) => (
          <Link key={g.id} href={`/teacher/schedules?group=${g.id}`} className={`rounded-full px-3 py-1.5 text-sm font-semibold ring-1 ${g.id === groupId ? "bg-brand-700 text-white ring-brand-700" : "bg-card ring-line hover:bg-surface"}`}>{g.label}</Link>
        ))}
      </div>
      {data && (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] table-fixed text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <th className="w-48 px-4 py-3 text-xs font-medium text-muted">{t("schedule.overview.student")}</th>
                  {WEEK_DAYS.map((d) => (
                    <th key={d} className="px-2 py-3 align-top">
                      <p className="text-xs font-bold uppercase tracking-wider">{t(`days.${d}`)}</p>
                      {data.classes.filter((c) => c.day_of_week === d).map((c) => (
                        <p key={c.starts_at} className="mt-1 inline-block rounded bg-brand-700 px-1.5 py-0.5 text-[10px] font-semibold text-white">{t("teacher.yourClass")} {c.starts_at}</p>
                      ))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {students.map(([id, name]) => (
                  <tr key={id} className="border-b border-line align-top last:border-0">
                    <td className="px-4 py-3"><Link href={`/teacher/students/${id}`} className="font-semibold hover:underline">{name}</Link></td>
                    {WEEK_DAYS.map((d) => (
                      <td key={d} className="space-y-1 px-2 py-2">
                        {data.blocks.filter((b) => b.student_id === id && b.day_of_week === d && b.course).map((b, i) => {
                          const clash = data.classes.some((c) => c.day_of_week === d && timesOverlap({ start: c.starts_at, end: c.ends_at }, { start: b.starts_at!, end: b.ends_at! }));
                          return (
                            <div key={i} className={`rounded-md border-l-4 px-2 py-1 text-[11px] leading-tight ${clash ? "ring-2 ring-brand-500" : ""}`} style={{ borderColor: b.color!, background: `color-mix(in srgb, ${b.color} 12%, var(--card))` }}>
                              <p className="font-semibold tabular-nums">{b.starts_at}–{b.ends_at}</p>
                              <p className="truncate font-bold uppercase">{b.course}</p>
                              <p className="text-muted">{b.provider}</p>
                            </div>
                          );
                        })}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
