import { getFormatter, getTranslations } from "next-intl/server";
import { CalendarPlus, ChevronLeft, ChevronRight, MapPin, Printer } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { addDays, isoDow } from "@/lib/schedule";
import type { DayBlock, GroupClass } from "@/lib/queries/schedule";
import { WeekGrid } from "./week-grid";

/** Week or day view of one student's Learning Hub schedule (base + exceptions). Read-only. */
export async function StudentWeek({
  studentId, basePath, extraQuery = "", view, date, today, monday, days, blocks, classes = [], bell, locale,
}: {
  studentId: string; basePath: string; extraQuery?: string; view: "week" | "day"; date: string; today: string; monday: string;
  days: string[]; blocks: DayBlock[]; classes?: GroupClass[]; bell: { starts_at: string; ends_at: string }[]; locale: string;
}) {
  const t = await getTranslations("schedule");
  const td = await getTranslations("days");
  const format = await getFormatter();
  const fmt = (d: string, o: Record<string, string>) => format.dateTime(new Date(d + "T12:00:00"), o as never);
  const href = (v: string, d: string) => `${basePath}?view=${v}&date=${d}${extraQuery}`;
  const step = view === "week" ? 7 : 1;
  const dayBlocks = blocks.filter((b) => b.date === date);
  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold shadow-sm hover:bg-surface";

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-line bg-card p-1 text-xs font-semibold shadow-sm">
          {(["day", "week"] as const).map((v) => (
            <Link key={v} href={href(v, date)} className={`rounded-md px-3 py-1 ${view === v ? "bg-brand-700 text-white" : "text-muted hover:text-ink"}`}>{t(v)}</Link>
          ))}
        </div>
        <Link href={href(view, addDays(date, -step))} className={btn} aria-label={view === "week" ? t("prevWeek") : t("prevDay")}><ChevronLeft className="h-3.5 w-3.5" /></Link>
        <Link href={href(view, today)} className={btn}>{view === "week" ? t("thisWeek") : t("daily")}</Link>
        <Link href={href(view, addDays(date, step))} className={btn} aria-label={view === "week" ? t("nextWeek") : t("nextDay")}><ChevronRight className="h-3.5 w-3.5" /></Link>
        <span className="ml-1 text-sm font-semibold">
          {view === "week" ? t("weekOf", { date: fmt(monday, { day: "numeric", month: "long" }) }) : fmt(date, { weekday: "long", day: "numeric", month: "long" })}
        </span>
        <span className="flex-1" />
        <Link href={`/print/schedule/${studentId}?date=${date}`} target="_blank" className={btn}><Printer className="h-3.5 w-3.5" /> {t("print")}</Link>
        <a href={`/api/schedule/${studentId}/ics?locale=${locale}`} className={btn}><CalendarPlus className="h-3.5 w-3.5" /> {t("exportIcs")}</a>
      </div>

      {view === "week" ? (
        <WeekGrid
          blocks={[
            ...classes.map((c, i) => ({ key: `c${i}`, day: isoDow(c.date), starts_at: c.starts_at, ends_at: c.ends_at, course: c.subject, color: "#94a3b8", provider: t("groupClass"), location: c.room ?? "", muted: true })),
            ...blocks.map((b, i) => ({ key: String(i), day: isoDow(b.date), starts_at: b.starts_at, ends_at: b.ends_at, course: b.course, color: b.color, provider: b.replaces ? `${b.provider} · ${t("insteadOf", { subject: b.replaces })}` : b.provider, provider_color: b.provider_color, location: b.location, badge: b.is_exception ? "!" : undefined })),
          ]}
          periods={bell}
          dayLabels={Object.fromEntries(days.map((d) => [isoDow(d), fmt(d, { day: "numeric", month: "short" })]))}
          highlightDay={days.includes(today) ? isoDow(today) : undefined}
        />
      ) : dayBlocks.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-5 py-10 text-center text-sm text-muted">{td(String(isoDow(date)) as "1")}: —</p>
      ) : (
        <ol className="space-y-3">
          {dayBlocks.map((b, i) => (
            <li key={i} className="flex overflow-hidden rounded-xl border border-line" style={{ background: `color-mix(in srgb, ${b.color} 8%, var(--card))` }}>
              <span className="w-1.5 shrink-0" style={{ background: b.color }} />
              <div className="flex flex-1 items-center gap-5 px-5 py-4">
                <div className="w-24 shrink-0 font-display text-lg font-bold tabular-nums">
                  {b.starts_at}
                  <span className="block text-xs font-normal text-muted">{b.ends_at}</span>
                </div>
                <div className="min-w-0">
                  <p className="font-display text-base font-extrabold uppercase tracking-wide">{b.course}</p>
                  <p className="text-xs font-bold uppercase tracking-wider" style={{ color: b.provider_color }}>{b.provider}</p>
                  {b.replaces && <p className="text-xs text-muted" data-testid="instead-of">{t("insteadOf", { subject: b.replaces })}</p>}
                  <p className="mt-1 flex items-center gap-1 text-xs text-muted"><MapPin className="h-3 w-3" />{b.location}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
