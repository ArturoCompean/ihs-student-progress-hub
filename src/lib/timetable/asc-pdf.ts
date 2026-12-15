/**
 * Reads group timetables exported as PDF by aSc Timetables: one page per group, days as rows, periods as columns,
 * each cell with a subject abbreviation (large text) and room / teacher initials (small text). A class that lasts
 * two periods is one merged cell, so cells are found from the grid lines that are drawn on each day's row.
 */
import "server-only";
export { codeKey } from "./codes";

export type TimetableCell = {
  day: number;              // ISO day: 1 = Monday
  starts_at: string;        // "HH:MM" (24 h)
  ends_at: string;
  code: string;             // subject abbreviation as printed, e.g. "MAT", "HISTORY", "Ly C"
  room: string | null;
  teacher: string | null;   // initials, e.g. "JS" or "AP / CR"
};
export type TimetablePage = {
  page: number;
  title: string;            // e.g. "2° A SECUNDARIA"
  level: "secundaria" | "preparatoria" | null;
  grade: number | null;     // 8–12 (2° secundaria = 8°, 1° preparatoria = 10°)
  group: string | null;     // "A", "B"
  periods: { label: string; starts_at: string; ends_at: string }[];
  cells: TimetableCell[];
  warnings: string[];
};

const MAX_PAGES = 40;
const DAYS: Record<string, number> = { mo: 1, tu: 2, we: 3, th: 4, fr: 5, sa: 6, lu: 1, ma: 2, mi: 3, ju: 4, vi: 5, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5 };

type Item = { s: string; x0: number; x1: number; y: number; size: number };
type Seg = { x0: number; y0: number; x1: number; y1: number };

/** "2:10" in a school day means 14:10: classes never start before 7. */
export function to24h(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const hh = h < 7 ? h + 12 : h;
  return `${String(hh).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "2° A SECUNDARIA" → grade 8, group A. Secundaria 1°–3° = 7°–9°, preparatoria 1°–3° = 10°–12°. */
export function parseGroupTitle(title: string): Pick<TimetablePage, "level" | "grade" | "group"> {
  const t = title.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const level = /SECUNDARIA|\bSEC\b/.test(t) ? "secundaria" : /PREPA|BACHILLER|HIGH/.test(t) ? "preparatoria" : null;
  const n = t.match(/(\d{1,2})\s*(?:°|º|O\b|ER|DO|RO|TO|TH|ST|ND|RD)?/);
  const g = t.match(/\d{1,2}\s*(?:°|º)?\s*([A-F])\b/);
  const num = n ? Number(n[1]) : null;
  let grade: number | null = null;
  if (num !== null) grade = level === "secundaria" && num <= 3 ? num + 6 : level === "preparatoria" && num <= 3 ? num + 9 : num >= 7 && num <= 12 ? num : null;
  return { level, grade, group: g ? g[1] : null };
}

const mul = (a: number[], b: number[]) => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];

export async function parseAscTimetablePdf(buf: Uint8Array): Promise<TimetablePage[]> {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: buf, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const pages: TimetablePage[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
      const page = await doc.getPage(p);
      const H = page.view[3];
      const tc = await page.getTextContent();
      const items: Item[] = [];
      for (const it of tc.items as { str: string; transform: number[]; width: number }[]) {
        const s = it.str?.trim();
        if (!s) continue;
        const size = Math.hypot(it.transform[2], it.transform[3]);
        items.push({ s, x0: it.transform[4], x1: it.transform[4] + it.width, y: H - it.transform[5] - size * 0.35, size });
      }
      // Grid lines: stroked paths and thin filled rectangles (both appear depending on the PDF writer).
      const ol = await page.getOperatorList();
      const segs: Seg[] = [];
      let ctm = [1, 0, 0, 1, 0, 0];
      const stack: number[][] = [];
      const pt = (x: number, y: number) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
      ol.fnArray.forEach((fn, i) => {
        const a = ol.argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.transform) ctm = mul(ctm, a as number[]);
        else if (fn === OPS.constructPath) {
          const data = (a as unknown[])[1] as ArrayLike<number>[] | undefined;
          const path = data?.[0];
          if (!path || typeof path[0] !== "number") return;
          let cur: number[] | null = null; let start: number[] | null = null;
          for (let k = 0; k < path.length; ) {
            const op = path[k++];
            if (op === 0) { cur = pt(path[k], path[k + 1]); start = cur; k += 2; }
            else if (op === 1) { const nxt = pt(path[k], path[k + 1]); k += 2; if (cur) segs.push({ x0: cur[0], y0: H - cur[1], x1: nxt[0], y1: H - nxt[1] }); cur = nxt; }
            else if (op === 2) { k += 6; }
            else if (op === 3) { k += 4; }
            else if (op === 4) { if (cur && start) segs.push({ x0: cur[0], y0: H - cur[1], x1: start[0], y1: H - start[1] }); cur = start; }
            else break;
          }
        }
      });
      // A thin rectangle (closed path ~1pt wide) counts as one line along its long side.
      const vert = segs.filter((s) => Math.abs(s.x0 - s.x1) < 1.5 && Math.abs(s.y0 - s.y1) > 4).map((s) => ({ x: (s.x0 + s.x1) / 2, top: Math.min(s.y0, s.y1), bottom: Math.max(s.y0, s.y1) }));
      const horiz = segs.filter((s) => Math.abs(s.y0 - s.y1) < 1.5 && Math.abs(s.x0 - s.x1) > 4).map((s) => (s.y0 + s.y1) / 2);
      pages.push(readPage(p, items, vert, horiz));
    }
    return pages;
  } finally {
    await doc.destroy();
  }
}

export function readPage(p: number, items: Item[], vert: { x: number; top: number; bottom: number }[], horiz: number[]): TimetablePage {
  const warnings: string[] = [];
  const maxSize = Math.max(0, ...items.map((i) => i.size));
  const titleItems = items.filter((i) => i.size >= maxSize * 0.6 && i.y < 60).sort((a, b) => a.x0 - b.x0);
  const title = titleItems.map((i) => i.s).join(" ").replace(/\s+/g, " ").trim();
  const dayItems = items.filter((i) => DAYS[i.s.toLowerCase().replace(/\.$/, "")] !== undefined && i.y > 60);
  const gridTop = Math.min(...dayItems.map((d) => d.y), Infinity);

  // Header: "8:10 - 9:00" (one item) or "8:10", "-", "9:00".
  const timeItems = items.filter((i) => i.y < gridTop && /\d{1,2}:\d{2}/.test(i.s)).sort((a, b) => a.x0 - b.x0);
  const periods: (TimetablePage["periods"][number] & { cx: number })[] = [];
  const pending: Item[] = [];
  for (const it of timeItems) {
    const both = it.s.match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
    if (both) { periods.push({ label: "", starts_at: to24h(both[1]), ends_at: to24h(both[2]), cx: (it.x0 + it.x1) / 2 }); continue; }
    pending.push(it);
    if (pending.length === 2) {
      const [a, b] = pending.splice(0);
      periods.push({ label: "", starts_at: to24h(a.s.match(/\d{1,2}:\d{2}/)![0]), ends_at: to24h(b.s.match(/\d{1,2}:\d{2}/)![0]), cx: (a.x0 + b.x1) / 2 });
    }
  }
  // Column labels above the times: "1", "Recess 1", "Monday Ceremony".
  for (const per of periods) {
    const above = items.filter((i) => i.y < gridTop && !/\d{1,2}:\d{2}/.test(i.s) && i.x0 <= per.cx + 30 && i.x1 >= per.cx - 30 && i.size < maxSize * 0.6);
    per.label = above.sort((a, b) => a.y - b.y || a.x0 - b.x0).map((i) => i.s).join(" ").trim();
  }

  const ys = [...new Set(horiz.map((y) => Math.round(y)))].sort((a, b) => a - b);
  const cells: TimetableCell[] = [];
  const bigCut = maxSize * 0.3;
  for (const d of dayItems) {
    const top = Math.max(...ys.filter((y) => y < d.y - 2));
    const bottom = Math.min(...ys.filter((y) => y > d.y + 2));
    if (!Number.isFinite(top) || !Number.isFinite(bottom)) { warnings.push(`no_grid_row:${d.s}`); continue; }
    const xs = [...new Set(vert.filter((v) => v.top <= top + 3 && v.bottom >= bottom - 3).map((v) => Math.round(v.x)))].sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k++) {
      const [a, b] = [xs[k], xs[k + 1]];
      if (a < d.x1) continue; // the day label column
      const inside = items.filter((i) => (i.x0 + i.x1) / 2 > a && (i.x0 + i.x1) / 2 < b && i.y > top && i.y < bottom);
      const big = inside.filter((i) => i.size > bigCut && i.size >= 12).sort((x, y) => x.y - y.y || x.x0 - y.x0);
      if (!big.length) continue;
      // Words on the same line keep their space ("Ly C"); a word broken across lines is joined ("HIST" + "ORY").
      let code = "";
      big.forEach((w, n) => { code += n === 0 ? w.s : Math.abs(w.y - big[n - 1].y) < w.size * 0.5 ? ` ${w.s}` : w.s; });
      const small = inside.filter((i) => !big.includes(i)).sort((x, y) => x.x0 - y.x0);
      const mid = (a + b) / 2;
      const room = small.filter((i) => (i.x0 + i.x1) / 2 < mid).map((i) => i.s).join(" ") || null;
      const teacher = small.filter((i) => (i.x0 + i.x1) / 2 >= mid).map((i) => i.s).join(" ") || null;
      const span = periods.filter((x) => x.cx > a && x.cx < b);
      if (!span.length) { warnings.push(`no_period:${d.s}:${code}`); continue; }
      cells.push({ day: DAYS[d.s.toLowerCase().replace(/\.$/, "")], starts_at: span[0].starts_at, ends_at: span[span.length - 1].ends_at, code, room, teacher });
    }
  }
  const info = parseGroupTitle(title);
  if (!info.grade || !info.group) warnings.push("unknown_group");
  if (!cells.length) warnings.push("no_cells");
  return { page: p, title, ...info, periods: periods.map(({ label, starts_at, ends_at }) => ({ label, starts_at, ends_at })), cells, warnings };
}

/**
 * A plain table printed to PDF (e.g. the IHS concentrado from Google Sheets): finds the header row by the words
 * in `isHeader`, then reads every following line into the column whose header starts closest to its left.
 */
export async function parsePdfTable(buf: Uint8Array, isHeader: (cells: string[]) => boolean): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await getDocument({ data: buf, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
  try {
    let cols: { name: string; x: number }[] | null = null;
    const rows: Record<string, string>[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, MAX_PAGES); p++) {
      const page = await doc.getPage(p);
      const tc = await page.getTextContent();
      const items = (tc.items as { str: string; transform: number[]; width: number }[])
        .filter((i) => i.str?.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], x1: i.transform[4] + i.width, y: Math.round(i.transform[5]) }));
      const lines = new Map<number, typeof items>();
      for (const it of items) {
        const key = [...lines.keys()].find((y) => Math.abs(y - it.y) <= 2) ?? it.y;
        lines.set(key, [...(lines.get(key) ?? []), it]);
      }
      for (const y of [...lines.keys()].sort((a, b) => b - a)) {
        const line = lines.get(y)!.sort((a, b) => a.x - b.x);
        // Words of one cell are separate items: join items closer than a few points.
        const cells: { s: string; x: number; x1: number }[] = [];
        for (const it of line) {
          const last = cells[cells.length - 1];
          if (last && it.x - last.x1 < 4) { last.s += ` ${it.s}`; last.x1 = it.x1; } else cells.push({ ...it });
        }
        if (isHeader(cells.map((c) => c.s))) { cols = cells.map((c) => ({ name: c.s, x: c.x })); continue; }
        if (!cols) continue;
        const row: Record<string, string> = {};
        for (const c of cells) {
          const col = [...cols].reverse().find((h) => c.x >= h.x - 6) ?? cols[0];
          row[col.name] = row[col.name] ? `${row[col.name]} ${c.s}` : c.s;
        }
        rows.push(row);
      }
    }
    return { headers: cols?.map((c) => c.name) ?? [], rows };
  } finally {
    await doc.destroy();
  }
}
