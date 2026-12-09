/** Academic status rules. Mirrors public.v_enrollment_progress so the UI and the database agree. */
export const STATUSES = ["at_risk", "review", "attention", "on_track", "completed", "no_data"] as const;
export type AcademicStatus = (typeof STATUSES)[number];

/** Severity order used to pick a student's "most critical" status across courses. */
const SEVERITY: Record<AcademicStatus, number> = { review: 5, at_risk: 4, attention: 3, no_data: 2, on_track: 1, completed: 0 };

export function worstStatus(list: AcademicStatus[]): AcademicStatus {
  if (!list.length) return "no_data";
  return list.reduce((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a));
}

export function expectedProgress(start: string, end: string, on: string): number {
  const s = Date.parse(start), e = Date.parse(end), o = Date.parse(on);
  if (!(e > s)) return 0;
  return Math.round(Math.min(100, Math.max(0, (100 * (o - s)) / (e - s))) * 100) / 100;
}

export function computeStatus(input: {
  progress: number | null;
  expected: number;
  pendingReviews?: number;
  completed?: boolean;
  attentionThreshold?: number;
  riskThreshold?: number;
}): AcademicStatus {
  const { progress, expected, pendingReviews = 0, completed = false, attentionThreshold = 5, riskThreshold = 15 } = input;
  if (pendingReviews > 0) return "review";
  if (progress === null) return "no_data";
  if (progress >= 100 || completed) return "completed";
  const gap = progress - expected;
  if (gap < -riskThreshold) return "at_risk";
  if (gap < -attentionThreshold) return "attention";
  return "on_track";
}

/** Visual tokens per status (colour + icon + text: never colour alone). */
export const statusStyle: Record<AcademicStatus, { badge: string; bar: string; icon: string }> = {
  on_track: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300", bar: "bg-emerald-500", icon: "CircleCheck" },
  attention: { badge: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300", bar: "bg-amber-500", icon: "CircleAlert" },
  at_risk: { badge: "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300", bar: "bg-rose-500", icon: "TriangleAlert" },
  completed: { badge: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-300", bar: "bg-sky-500", icon: "Trophy" },
  review: { badge: "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300", bar: "bg-violet-500", icon: "SearchCheck" },
  no_data: { badge: "bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-500/10 dark:text-slate-300", bar: "bg-slate-400", icon: "CircleDashed" },
};
