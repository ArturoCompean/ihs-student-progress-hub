import { describe, expect, it } from "vitest";
import { computeStatus, expectedProgress, worstStatus } from "@/lib/status";

describe("expectedProgress", () => {
  it("is linear between start and end", () => {
    expect(expectedProgress("2026-08-17", "2027-06-30", "2026-08-17")).toBe(0);
    expect(expectedProgress("2026-08-17", "2027-06-30", "2027-06-30")).toBe(100);
    expect(expectedProgress("2026-01-01", "2026-01-11", "2026-01-06")).toBe(50);
  });
  it("clamps outside the range", () => {
    expect(expectedProgress("2026-01-01", "2026-01-11", "2025-12-01")).toBe(0);
    expect(expectedProgress("2026-01-01", "2026-01-11", "2026-03-01")).toBe(100);
  });
});

describe("computeStatus", () => {
  it("flags data review before anything else", () => {
    expect(computeStatus({ progress: 90, expected: 10, pendingReviews: 1 })).toBe("review");
  });
  it("uses the 5 and 15 point thresholds", () => {
    expect(computeStatus({ progress: 40, expected: 44 })).toBe("on_track");
    expect(computeStatus({ progress: 40, expected: 46 })).toBe("attention");
    expect(computeStatus({ progress: 40, expected: 56 })).toBe("at_risk");
  });
  it("handles completion and missing data", () => {
    expect(computeStatus({ progress: 100, expected: 40 })).toBe("completed");
    expect(computeStatus({ progress: null, expected: 40 })).toBe("no_data");
  });
});

describe("worstStatus", () => {
  it("picks the most critical status", () => {
    expect(worstStatus(["on_track", "at_risk", "attention"])).toBe("at_risk");
    expect(worstStatus(["completed", "on_track"])).toBe("on_track");
    expect(worstStatus([])).toBe("no_data");
  });
});
