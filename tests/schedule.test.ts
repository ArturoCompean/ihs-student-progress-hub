import { describe, expect, it } from "vitest";
import { buildIcs, datesOverlap, findConflicts, timesOverlap, weekStart } from "@/lib/schedule";

const slot = (day: number, s: string, e: string, from = "2026-08-17", to: string | null = null, id?: string) =>
  ({ id, day_of_week: day, starts_at: s, ends_at: e, effective_from: from, effective_to: to });

describe("overlaps", () => {
  it("treats touching blocks as free", () => {
    expect(timesOverlap({ start: "09:00", end: "10:00" }, { start: "10:00", end: "11:00" })).toBe(false);
    expect(timesOverlap({ start: "09:00", end: "10:00" }, { start: "09:30", end: "10:30" })).toBe(true);
  });
  it("handles open-ended date ranges", () => {
    expect(datesOverlap("2026-08-17", null, "2027-01-11", null)).toBe(true);
    expect(datesOverlap("2026-08-17", "2027-01-08", "2027-01-11", null)).toBe(false);
  });
});

describe("findConflicts", () => {
  const existing = [slot(1, "09:00", "10:00", undefined, null, "a"), slot(1, "13:00", "14:00", undefined, null, "b")];
  it("finds a clash on the same day", () => {
    expect(findConflicts(existing, slot(1, "09:30", "10:30")).map((s) => s.id)).toEqual(["a"]);
  });
  it("ignores other days, adjacent times and the slot being edited", () => {
    expect(findConflicts(existing, slot(2, "09:00", "10:00"))).toEqual([]);
    expect(findConflicts(existing, slot(1, "10:00", "11:00"))).toEqual([]);
    expect(findConflicts(existing, slot(1, "09:00", "10:00", undefined, null, "a"))).toEqual([]);
  });
});

describe("weekStart", () => {
  it("returns the Monday", () => {
    expect(weekStart("2026-12-09")).toBe("2026-12-07");
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
  });
});

describe("buildIcs", () => {
  it("creates a weekly event starting on the first matching weekday", () => {
    const ics = buildIcs(
      [{ ...slot(3, "09:00", "10:00", "2026-08-17", null, "x"), id: "x", title: "Algebra II · USPA", location: "Learning Hub" }],
      { calendarName: "John", tz: "America/Mexico_City", yearEnd: "2027-06-30", stamp: "20261209T000000Z" },
    );
    expect(ics).toContain("DTSTART;TZID=America/Mexico_City:20260819T090000");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20270630T235959Z");
    expect(ics).toContain("SUMMARY:Algebra II · USPA");
    expect(ics.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
  });
});
