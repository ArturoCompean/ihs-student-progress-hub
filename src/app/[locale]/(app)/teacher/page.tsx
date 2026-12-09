import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { DoorOpen, MapPin, School } from "lucide-react";
import { z } from "zod";
import { requireRole } from "@/lib/auth/guard";
import { getTeacherDay, getTeacherFilters } from "@/lib/queries/teacher";
import { schoolNow, schoolToday } from "@/lib/queries/student";
import { addDays, isoDow } from "@/lib/schedule";
import { Card, PageHeader } from "@/components/ui";
import { Link } from "@/i18n/navigation";

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional().catch(undefined),
  group: z.string().uuid().optional().catch(undefined),
  grade: z.string().uuid().optional().catch(undefined),
});

export default async function TeacherToday({ params, searchParams }: { params: Promise<{ locale: "es" | "en" }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const profile = await requireRole(locale, "teacher");
  const t = await getTranslations();
  const format = await getFormatter();
  const f = schema.parse(Object.fromEntries(Object.entries(await searchParams).filter(([, v]) => v)));
  const today = schoolToday();
  // On weekends, default to the next Monday so the page is useful.
  const fallback = isoDow(today) > 5 ? addDays(today, 8 - isoDow(today)) : today;
  const date = f.date ?? fallback;
  const now = date === today ? schoolNow() : null;
  const [classesAll, filters] = await Promise.all([getTeacherDay(profile.id, locale, date, f), getTeacherFilters(profile.id, locale)]);
  const classes = f.time ? classesAll.filter((c) => c.starts_at <= f.time! && f.time! < c.ends_at) : classesAll;
  const select = "rounded-lg border border-line bg-card px-3 py-2 text-sm shadow-sm outline-none focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

  return (
    <>
      <PageHeader
        title={t("teacher.todayTitle")}
        subtitle={`${format.dateTime(new Date(date + "T12:00:00"), { weekday: "long", day: "numeric", month: "long" })} · ${t("teacher.todaySubtitle")}`}
      />
      <Card className="mb-5 p-3">
        <form className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-muted">{t("teacher.date")}<input type="date" name="date" defaultValue={date} className={`${select} mt-1 block`} /></label>
          <label className="text-xs font-medium text-muted">{t("teacher.time")}<input type="time" name="time" defaultValue={f.time} className={`${select} mt-1 block`} /></label>
          <label className="text-xs font-medium text-muted">{t("students.grade")}
            <select name="grade" defaultValue={f.grade ?? ""} className={`${select} mt-1 block`}>
              <option value="">{t("common.all")}</option>
              {filters.grades.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-muted">{t("students.group")}
            <select name="group" defaultValue={f.group ?? ""} className={`${select} mt-1 block`}>
              <option value="">{t("common.all")}</option>
              {filters.groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
          </label>
          <button type="submit" className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-800">{t("common.search")}</button>
          {now && <Link href={`/teacher?time=${now}`} className="rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold shadow-sm hover:bg-surface">{t("teacher.now")}</Link>}
          {Object.keys(f).length > 0 && <Link href="/teacher" className="px-2 py-2 text-xs font-semibold text-muted hover:text-ink">{t("common.clear")}</Link>}
        </form>
      </Card>

      {classes.length === 0 ? (
        <Card><p className="px-5 py-12 text-center text-sm text-muted">{t("teacher.noClasses")}</p></Card>
      ) : (
        <div className="space-y-5">
          {classes.map((c) => {
            const leaving = c.students.filter((s) => s.blocks.length > 0);
            const staying = c.students.filter((s) => s.blocks.length === 0);
            const live = now !== null && c.starts_at <= now && now < c.ends_at;
            return (
              <Card key={c.session_id} className={live ? "ring-2 ring-brand-500" : ""}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-5 py-4">
                  <p className="font-display text-xl font-extrabold tabular-nums">{c.starts_at}<span className="text-sm font-medium text-muted">–{c.ends_at}</span></p>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-base font-bold">{c.group_label} · {c.subject}</p>
                    <p className="text-xs text-muted">{t("teacher.goesToHub", { count: leaving.length })} · {t("teacher.staysInClass", { count: staying.length })}</p>
                  </div>
                  {live && <span className="rounded-full bg-brand-700 px-2.5 py-1 text-xs font-semibold text-white">{t("teacher.inProgress")}</span>}
                </div>
                {c.students.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-muted">{t("teacher.noIhsStudents")}</p>
                ) : (
                  <div className="grid gap-0 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                    <div className="border-line p-4 md:border-r">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-brand-300"><DoorOpen className="h-3.5 w-3.5" />{t("teacher.leaves")}</p>
                      {leaving.length === 0 ? <p className="text-sm text-muted">—</p> : (
                        <ul className="space-y-2">
                          {leaving.map((s) => (
                            <li key={s.id} className="flex flex-wrap items-center gap-2">
                              <Link href={`/teacher/students/${s.id}`} className="min-w-[150px] text-sm font-semibold hover:underline">{s.name}</Link>
                              {s.blocks.map((b, i) => (
                                <span key={i} className="inline-flex items-center gap-2 rounded-lg border-l-4 px-2.5 py-1 text-xs" style={{ borderColor: b.color, background: `color-mix(in srgb, ${b.color} 12%, var(--card))` }}>
                                  <b className="uppercase tracking-wide">{b.course}</b>
                                  <span className="font-semibold" style={{ color: b.provider_color }}>{b.provider}</span>
                                  <span className="tabular-nums text-muted">{b.starts_at}–{b.ends_at}</span>
                                  <span className="flex items-center gap-0.5 text-muted"><MapPin className="h-3 w-3" />{b.location}</span>
                                  {b.is_exception && <span className="rounded bg-amber-100 px-1 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{t("teacher.temporary")}</span>}
                                </span>
                              ))}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="p-4">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted"><School className="h-3.5 w-3.5" />{t("teacher.stays")}</p>
                      {staying.length === 0 ? <p className="text-sm text-muted">—</p> : (
                        <ul className="flex flex-wrap gap-1.5">
                          {staying.map((s) => <li key={s.id}><Link href={`/teacher/students/${s.id}`} className="inline-block rounded-full bg-surface px-2.5 py-1 text-xs font-medium ring-1 ring-line hover:bg-card">{s.name}</Link></li>)}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
