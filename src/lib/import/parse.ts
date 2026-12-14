/** Reads .xlsx, .xls and .csv provider reports into headers + rows. Server-only. */
import path from "node:path";
import { Worker } from "node:worker_threads";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { guessMapping } from "./mapping";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ROWS = 5000;

export type FileKind = "xlsx" | "xls" | "csv";
export type ParsedSheet = { headers: string[]; rows: Record<string, unknown>[]; sheetName: string | null; sheetNames: string[] };
export class ParseError extends Error {
  constructor(public code: "format" | "empty" | "tooBig" | "tooManyRows" | "noHeader" | "timeout") { super(code); }
}
type Grid = { name: string | null; cells: unknown[][] };

export function detectKind(name: string, buf: Uint8Array): FileKind {
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  const isOle = buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0; // legacy Excel 97–2004
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "xlsx" && isZip) return "xlsx";
  if (ext === "xls" && isOle) return "xls";
  if (ext === "xls" && isZip) return "xlsx"; // renamed file
  if ((ext === "csv" || ext === "txt") && !isZip && !isOle && !buf.subarray(0, 512).includes(0)) return "csv";
  throw new ParseError("format");
}

/**
 * Parses the file. Workbooks with several sheets (Keystone sends six) use `preferredSheet` when given,
 * otherwise the sheet whose headers look most like a progress report.
 */
export async function parseReport(name: string, buf: Uint8Array, preferredSheet?: string | null, score: (s: { headers: string[]; rows: unknown[] }) => number = sheetScore): Promise<ParsedSheet> {
  if (buf.byteLength === 0) throw new ParseError("empty");
  if (buf.byteLength > MAX_FILE_BYTES) throw new ParseError("tooBig");
  const kind = detectKind(name, buf);
  // Some systems (USPA) write minimal .xlsx files that exceljs rejects; SheetJS reads those too.
  const grids = kind === "xlsx" ? await readXlsx(buf).catch(() => readWithSheetJs(buf))
    : kind === "xls" ? await readWithSheetJs(buf) : [{ name: null, cells: readCsv(buf) }];
  const candidates: { grid: Grid; parsed?: Omit<ParsedSheet, "sheetNames">; error?: ParseError }[] = grids.map((grid) => {
    try { return { grid, parsed: gridToRows(grid.cells, grid.name) }; }
    catch (e) { return { grid, error: e instanceof ParseError ? e : new ParseError("format") }; }
  });
  const sheetNames = grids.map((g) => g.name).filter((n): n is string => !!n);
  const usable = candidates.filter((c) => c.parsed);
  if (!usable.length) throw candidates[0]?.error ?? new ParseError("empty");
  const chosen = (preferredSheet && usable.find((c) => c.grid.name === preferredSheet)) || usable.sort((a, b) => score(b.parsed!) - score(a.parsed!))[0];
  if (chosen.parsed!.rows.length > MAX_ROWS) throw new ParseError("tooManyRows");
  return { ...chosen.parsed!, sheetNames };
}

/** How much a sheet looks like a progress report: recognised columns, progress weighs most. */
export function sheetScore(s: { headers: string[]; rows: unknown[] }): number {
  const m = guessMapping(s.headers);
  let score = Object.keys(m).length;
  if (m.progress_pct) score += 4;
  if (m.grade_pct) score += 2;
  if (m.activities_missing) score += 2;
  return score * 1000 + Math.min(999, s.rows.length / 10);
}

function decode(buf: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8").decode(buf);
  // Files saved by Excel on Windows are often Windows-1252; replacement chars betray it.
  const text = utf8.includes("�") ? new TextDecoder("windows-1252").decode(buf) : utf8;
  return text.replace(/^﻿/, "");
}

function readCsv(buf: Uint8Array): unknown[][] {
  return Papa.parse<string[]>(decode(buf), { skipEmptyLines: "greedy", delimiter: "" }).data;
}

async function readXlsx(buf: Uint8Array): Promise<Grid[]> {
  const wb = new ExcelJS.Workbook();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(Buffer.from(buf) as any);
  } catch {
    throw new ParseError("format");
  }
  if (!wb.worksheets.length) throw new ParseError("empty");
  return wb.worksheets.map((sheet) => {
    const cells: unknown[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row, n) => {
      if (n > MAX_ROWS + 20) return;
      const vals: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellValue(cell.value); });
      cells[n - 1] = vals;
    });
    return { name: sheet.name, cells: Array.from(cells, (r) => r ?? []) };
  });
}

/**
 * Legacy .xls (Nelson DLX exports this) and .xlsx files exceljs cannot open. Parsed with SheetJS inside a worker thread with a time limit:
 * the worker has its own memory and globals, so a malformed file cannot affect the server process.
 */
async function readWithSheetJs(buf: Uint8Array): Promise<Grid[]> {
  // Resolved from the project folder at runtime (the bundler must not inline SheetJS into the server bundle).
  const xlsxPath = path.join(process.cwd(), "node_modules", "xlsx", "xlsx.js");
  const code = `
    const { parentPort, workerData } = require("node:worker_threads");
    const X = require(workerData.xlsxPath);
    try {
      const wb = X.read(workerData.buf, { type: "buffer", cellDates: true, sheetRows: ${MAX_ROWS + 20} });
      const sheets = wb.SheetNames.map((n) => ({ name: n, cells: X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) }));
      parentPort.postMessage({ ok: true, sheets });
    } catch (e) { parentPort.postMessage({ ok: false }); }`;
  return new Promise((resolve, reject) => {
    const w = new Worker(code, { eval: true, workerData: { buf, xlsxPath }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
    const timer = setTimeout(() => { void w.terminate(); reject(new ParseError("timeout")); }, 15000);
    w.once("message", (m: { ok: boolean; sheets?: Grid[] }) => {
      clearTimeout(timer); void w.terminate();
      if (m.ok && m.sheets) resolve(m.sheets); else reject(new ParseError("format"));
    });
    w.once("error", () => { clearTimeout(timer); reject(new ParseError("format")); });
  });
}

function cellValue(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return v.result instanceof Date || typeof v.result !== "object" ? v.result ?? null : null;
    if ("text" in v) return v.text;
    return null;
  }
  return v;
}

function gridToRows(cells: unknown[][], sheetName: string | null): Omit<ParsedSheet, "sheetNames"> {
  const filled = (r: unknown[]) => r.filter((c) => c !== null && c !== undefined && String(c).trim() !== "").length;
  // Header = first row (within the first 15) with at least three text cells and no more numbers than text;
  // title rows above it ("Data as of …") are skipped.
  const isHeader = (r: unknown[]) => {
    if (!r) return false;
    const text = r.filter((c) => typeof c === "string" && c.trim()).length;
    const nums = r.filter((c) => typeof c === "number" || c instanceof Date).length;
    return text >= 2 && text >= nums && text >= Math.min(3, filled(r));
  };
  const h = cells.slice(0, 15).findIndex(isHeader);
  if (h < 0) throw new ParseError(cells.some((r) => r && filled(r)) ? "noHeader" : "empty");
  const seen = new Map<string, number>();
  const headers = cells[h].map((c, i) => {
    let name = c === null || c === undefined || String(c).trim() === "" ? `Column ${i + 1}` : String(c).replace(/\s+/g, " ").trim();
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    if (n > 1) name = `${name} (${n})`;
    return name;
  });
  const body = cells.slice(h + 1).filter((r) => r && filled(r) > 0);
  const used = headers.map((_, i) => body.some((r) => r[i] !== null && r[i] !== undefined && String(r[i]).trim() !== ""));
  const keep = headers.map((name, i) => ({ name, i })).filter(({ name, i }) => used[i] || !name.startsWith("Column "));
  const rows = body.map((r) => {
    const o: Record<string, unknown> = {};
    for (const { name, i } of keep) {
      const v = r[i];
      o[name] = v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "string" ? v.trim() : v ?? null;
    }
    return o;
  });
  if (rows.length === 0) throw new ParseError("empty");
  return { headers: keep.map((k) => k.name), rows, sheetName };
}
