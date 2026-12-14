/** Pure value normalisers for provider reports. No I/O, fully unit-tested. */

/** Lower-case, strip accents and punctuation, collapse spaces. "  Pérez-López, JOSÉ " → "perez lopez jose". */
export function normText(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9@.]+/g, " ")
    .trim();
}

/** Name key that ignores word order: "Smith, John" and "John Smith" → "john smith". */
export function nameKey(v: unknown): string {
  return normText(String(v ?? "").replace(/[,.]/g, " "))
    .split(" ")
    .filter(Boolean)
    .sort()
    .join(" ");
}

/** "Last, First" → { first, last }; "First Last" → best effort. */
export function splitName(v: string): { first: string; last: string } {
  const s = v.trim();
  if (s.includes(",")) {
    const [last, ...rest] = s.split(",");
    return { first: rest.join(",").trim(), last: last.trim() };
  }
  const parts = s.split(/\s+/);
  return { first: parts.slice(0, -1).join(" ") || s, last: parts.length > 1 ? parts[parts.length - 1] : "" };
}

/**
 * Percent in any common provider format → 0–100 number, or null.
 * "85%", "85", "85.5", "0.85" (fraction when ≤ 1 and the column is fractional), "85,5", "-" → null.
 * `fractional` = the column holds 0–1 values (detected per column with `looksFractional`).
 */
export function parsePercent(v: unknown, fractional = false): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? round2(fractional ? v * 100 : v) : null;
  let s = String(v).trim();
  if (!s || /^(-+|—|n\/?a|null|none|ng|-%)$/i.test(s)) return null;
  const hadPct = s.endsWith("%");
  s = s.replace("%", "").replace(/\s/g, "");
  if (/^\d+,\d+$/.test(s)) s = s.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return round2(fractional && !hadPct ? n * 100 : n);
}

/** True when every numeric value of a column is between 0 and 1 and at least one is a fraction. */
export function looksFractional(values: unknown[]): boolean {
  const nums = values
    .filter((v) => String(v ?? "").trim() !== "")
    .map((v) => (typeof v === "number" ? v : String(v ?? "").includes("%") ? NaN : Number(String(v ?? "").replace(",", "."))))
    .filter((n) => Number.isFinite(n));
  if (nums.length === 0) return false;
  return nums.every((n) => n >= 0 && n <= 1) && nums.some((n) => n > 0 && n < 1);
}

const MONTHS: Record<string, number> = {
  jan: 1, ene: 1, feb: 2, mar: 3, apr: 4, abr: 4, may: 5, jun: 6, jul: 7, aug: 8, ago: 8,
  sep: 9, sept: 9, oct: 10, nov: 11, dec: 12, dic: 12,
};

/**
 * Date in ISO, US (MM/DD/YYYY), MX (DD/MM/YYYY), "Dec 7, 2026", Excel serial or Date → "YYYY-MM-DD" or null.
 * Ambiguous slash dates use `order` (default "mdy" because the three providers are US-based);
 * a day > 12 in the first position flips to dmy automatically.
 */
export const INVALID = "invalid" as const;
const month = (name: string) => MONTHS[name.slice(0, 4).toLowerCase()] ?? MONTHS[name.slice(0, 3).toLowerCase()];

export function parseDate(v: unknown, order: "mdy" | "dmy" = "mdy"): string | null | typeof INVALID {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? INVALID : v.toISOString().slice(0, 10);
  if (typeof v === "number") {
    if (v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
    return INVALID;
  }
  const s = String(v).trim();
  if (!s || /^(-+|—|n\/?a|never|nunca)$/i.test(s)) return null;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);  // ISO, also "2026-12-07 03:59:31.740 -0500"
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[AP]M)?)?$/i); // "9/18/2026 12:00:00 AM"
  if (m) {
    let a = +m[1], b = +m[2];
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    if (order === "dmy" || a > 12) [a, b] = [b, a];
    return ymd(y, a, b);
  }
  m = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})$/); // Dec 7, 2026
  if (m && month(m[1])) return ymd(+m[3], month(m[1])!, +m[2]);
  m = s.match(/^(\d{1,2})\s+(?:de\s+)?([A-Za-z]{3,})\.?\s+(?:de\s+)?(\d{4})$/i); // 7 dic 2026
  if (m && month(m[2])) return ymd(+m[3], month(m[2])!, +m[1]);
  return INVALID;
}

function ymd(y: number, mo: number, d: number): string | typeof INVALID {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return INVALID;
  return dt.toISOString().slice(0, 10);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Similarity 0–1 (Dice coefficient on bigrams) used to suggest a match for unknown names. */
export function similarity(a: string, b: string): number {
  const x = normText(a).replace(/\s/g, ""), y = normText(b).replace(/\s/g, "");
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const gx = grams(x), gy = grams(y);
  let hit = 0;
  for (const [g, n] of gx) hit += Math.min(n, gy.get(g) ?? 0);
  return (2 * hit) / (x.length - 1 + y.length - 1);
}

/** Free-text assignment status → app enum (only when the report actually has the column). */
export function parseAssignmentStatus(v: unknown): "pending" | "in_progress" | "submitted" | "graded" | "overdue" | "done" | null {
  const s = normText(v);
  if (!s) return null;
  if (/(overdue|late|past due|vencid|atrasad)/.test(s)) return "overdue";
  if (/(missing|not started|pending|pendiente|incomplete|faltante|no entregad)/.test(s)) return "pending";
  if (/(in progress|started|en progreso|en curso)/.test(s)) return "in_progress";
  if (/(submitted|turned in|entregad)/.test(s)) return "submitted";
  if (/(graded|scored|calificad)/.test(s)) return "graded";
  if (/(complete|done|terminad|finalizad)/.test(s)) return "done";
  return null;
}

/**
 * Provider name cells often carry an ID and extras: "Camhi, Paolo (pcamhi0517)", "Doe, Jane (8719336), Grade 10".
 * Returns the clean name and the ID in parentheses, if any.
 */
export function splitNameAndId(v: string): { name: string; id?: string } {
  const m = v.trim().match(/^(.*?)\s*\(([^()]{2,40})\)\s*(?:,\s*(?:grade|grado)\s*\d+)?\s*$/i);
  if (!m) return { name: v.trim().replace(/,\s*(?:grade|grado)\s*\d+\s*$/i, "") };
  return { name: m[1].trim(), id: m[2].trim() };
}
