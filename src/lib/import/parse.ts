/** Reads .xlsx and .csv provider reports into headers + rows. Server-only (uses exceljs). */
import ExcelJS from "exceljs";
import Papa from "papaparse";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_ROWS = 5000;

export type ParsedSheet = { headers: string[]; rows: Record<string, unknown>[]; sheetName: string | null };
export class ParseError extends Error {
  constructor(public code: "format" | "empty" | "tooBig" | "tooManyRows" | "noHeader") { super(code); }
}

export function detectKind(name: string, buf: Uint8Array): "xlsx" | "csv" {
  const isZip = buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "xlsx" && isZip) return "xlsx";
  if ((ext === "csv" || ext === "txt") && !isZip && !buf.subarray(0, 512).includes(0)) return "csv";
  throw new ParseError("format");
}

export async function parseReport(name: string, buf: Uint8Array): Promise<ParsedSheet> {
  if (buf.byteLength === 0) throw new ParseError("empty");
  if (buf.byteLength > MAX_FILE_BYTES) throw new ParseError("tooBig");
  const kind = detectKind(name, buf);
  const grid = kind === "xlsx" ? await readXlsx(buf) : { sheetName: null, cells: readCsv(buf) };
  return gridToRows(grid.cells, grid.sheetName);
}

function decode(buf: Uint8Array): string {
  const utf8 = new TextDecoder("utf-8").decode(buf);
  // Files saved by Excel on Windows are often Windows-1252; replacement chars betray it.
  const text = utf8.includes("�") ? new TextDecoder("windows-1252").decode(buf) : utf8;
  return text.replace(/^﻿/, "");
}

function readCsv(buf: Uint8Array): unknown[][] {
  const res = Papa.parse<string[]>(decode(buf), { skipEmptyLines: "greedy", delimiter: "" });
  return res.data;
}

async function readXlsx(buf: Uint8Array): Promise<{ sheetName: string; cells: unknown[][] }> {
  const wb = new ExcelJS.Workbook();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(Buffer.from(buf) as any);
  } catch {
    throw new ParseError("format");
  }
  // The sheet with the most rows is the report; summary/cover sheets are smaller.
  const sheet = [...wb.worksheets].sort((a, b) => b.actualRowCount - a.actualRowCount)[0];
  if (!sheet) throw new ParseError("empty");
  const cells: unknown[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, n) => {
    if (n > MAX_ROWS + 20) return;
    const vals: unknown[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = cellValue(cell.value); });
    cells[n - 1] = vals;
  });
  return { sheetName: sheet.name, cells: Array.from(cells, (r) => r ?? []) };
}

function cellValue(v: ExcelJS.CellValue): unknown {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((t) => t.text).join("");
    if ("result" in v) return v.result instanceof Date || typeof v.result !== "object" ? v.result ?? null : null;
    if ("text" in v) return v.text;
    if ("error" in v) return null;
    return null;
  }
  return v;
}

function gridToRows(cells: unknown[][], sheetName: string | null): ParsedSheet {
  const filled = (r: unknown[]) => r.filter((c) => c !== null && c !== undefined && String(c).trim() !== "").length;
  // Header = first row (within the first 15) with at least two text cells; title rows above it are skipped.
  const h = cells.slice(0, 15).findIndex((r) => r && r.filter((c) => typeof c === "string" && c.trim()).length >= 2);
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
  if (body.length > MAX_ROWS) throw new ParseError("tooManyRows");
  // Drop trailing header-only columns that are completely empty.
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
