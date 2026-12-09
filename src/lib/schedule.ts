/** Pure scheduling helpers shared by server actions, pages and tests. */

export const WEEK_DAYS = [1, 2, 3, 4, 5] as const; // ISO weekday, Monday = 1

export const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
export const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

export type Range = { start: string; end: string };
export type DatedSlot = {
  id?: string;
  day_of_week: number;
  starts_at: string;
  ends_at: string;
  effective_from: string;
  effective_to: string | null;
};

/** Half-open time overlap: 9:00–10:00 and 10:00–11:00 do not overlap. */
export const timesOverlap = (a: Range, b: Range) => toMinutes(a.start) < toMinutes(b.end) && toMinutes(b.start) < toMinutes(a.end);

/** Inclusive date-range overlap; null end = open-ended. */
export const datesOverlap = (aFrom: string, aTo: string | null, bFrom: string, bTo: string | null) =>
  aFrom <= (bTo ?? "9999-12-31") && bFrom <= (aTo ?? "9999-12-31");

/** Same rule as the database exclusion constraint schedule_slots_no_overlap. */
export function findConflicts<T extends DatedSlot>(existing: T[], candidate: DatedSlot): T[] {
  return existing.filter(
    (s) =>
      s.id !== candidate.id &&
      s.day_of_week === candidate.day_of_week &&
      timesOverlap({ start: s.starts_at, end: s.ends_at }, { start: candidate.starts_at, end: candidate.ends_at }) &&
      datesOverlap(s.effective_from, s.effective_to, candidate.effective_from, candidate.effective_to),
  );
}

/** Monday (YYYY-MM-DD) of the ISO week containing `date`. */
export function weekStart(date: string) {
  const d = new Date(date + "T12:00:00Z");
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - (dow - 1));
  return d.toISOString().slice(0, 10);
}
export function addDays(date: string, n: number) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const isoDow = (date: string) => new Date(date + "T12:00:00Z").getUTCDay() || 7;

// ── iCalendar export ──
const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const icsDay = ["", "MO", "TU", "WE", "TH", "FR", "SA", "SU"];

export type IcsBlock = DatedSlot & { id: string; title: string; location: string; description?: string };

/**
 * Weekly recurring events in the school's time zone. The first occurrence is the first matching
 * weekday on/after effective_from; UNTIL closes the series at effective_to (or the school-year end).
 */
export function buildIcs(blocks: IcsBlock[], opts: { calendarName: string; tz: string; yearEnd: string; stamp?: string }) {
  const stamp = opts.stamp ?? new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//IHS Student Progress Hub//ES",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${icsEscape(opts.calendarName)}`,
    `X-WR-TIMEZONE:${opts.tz}`,
  ];
  for (const b of blocks) {
    let first = b.effective_from;
    while (isoDow(first) !== b.day_of_week) first = addDays(first, 1);
    const until = (b.effective_to ?? opts.yearEnd).replace(/-/g, "");
    const d = first.replace(/-/g, "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${b.id}@ihs-hub`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${opts.tz}:${d}T${b.starts_at.replace(":", "").slice(0, 4)}00`,
      `DTEND;TZID=${opts.tz}:${d}T${b.ends_at.replace(":", "").slice(0, 4)}00`,
      `RRULE:FREQ=WEEKLY;BYDAY=${icsDay[b.day_of_week]};UNTIL=${until}T235959Z`,
      `SUMMARY:${icsEscape(b.title)}`,
      `LOCATION:${icsEscape(b.location)}`,
      ...(b.description ? [`DESCRIPTION:${icsEscape(b.description)}`] : []),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
