/**
 * Writes fictional weekly provider reports (one format per provider) that match the demo seed, so the
 * import wizard can be tried end to end. Run after loading the seed:  node scripts/generate-sample-reports.mts
 * Each file includes the cases the wizard must catch: an unknown student, a misspelled course,
 * a student in a course they are not enrolled in, and a progress drop.
 */
import ExcelJS from "exceljs";
import postgres from "postgres";
import { writeFileSync } from "node:fs";

const REPORT_DATE = process.env.REPORT_DATE ?? "2026-12-09";
const sql = postgres(process.env.DATABASE_URL ?? "postgres://root:devpass@localhost:5432/ihs_dev", { types: { numeric: { to: 1700, from: [1700], serialize: String, parse: Number } } });

type Row = { code: string; first: string; last: string; email: string; provider: string; course_code: string; course: string; pct: number; grade: number | null; enrollment_id: string };
const rows = await sql<Row[]>`
  select s.student_code as code, s.first_name as first, s.last_name as last, s.email, p.code as provider,
         c.provider_course_code as course_code, c.name_en as course, lp.progress_pct as pct, lp.grade_pct as grade, e.id as enrollment_id
  from enrollments e join students s on s.id = e.student_id join courses c on c.id = e.course_id join providers p on p.id = c.provider_id
  join lateral (select progress_pct, grade_pct from progress_records q where q.enrollment_id = e.id and q.review_status in ('none','accepted')
                order by report_date desc, created_at desc limit 1) lp on true
  where e.status = 'active'
  order by p.code, s.last_name, s.first_name, c.name_en`;
await sql.end();

// Deterministic "random" weekly gain 0–6 points.
let seed = 7;
const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
const next = (r: Row) => Math.min(100, Math.round((r.pct + rnd() * 6) * 10) / 10);
const by = (p: string) => rows.filter((r) => r.provider === p);
const out = "samples/reports";

// ── Keystone: .xlsx with a title row, Student ID, "% Complete" 0–100, real dates ──
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Progress Report");
  ws.addRow([`Keystone School · Student Progress Report · ${REPORT_DATE}`]);
  ws.addRow([]);
  ws.addRow(["Student ID", "Student Name", "Course Title", "% Complete", "Current Grade", "Last Activity"]).font = { bold: true };
  const list = by("KEYSTONE");
  list.forEach((r, i) => {
    const pct = i === 2 ? Math.max(0, Math.round((r.pct - 8) * 10) / 10) : next(r); // a drop to review
    const d = new Date(Date.UTC(2026, 11, 9 - (i % 5)));
    ws.addRow([r.code, `${r.first} ${r.last}`, r.course, pct, r.grade ?? null, d]);
  });
  ws.addRow(["IHS-9999", "Valeria Quintero", "Biology", 41, 90, new Date(Date.UTC(2026, 11, 8))]); // unknown student
  ws.getColumn(6).numFmt = "mm/dd/yyyy";
  ws.columns.forEach((c) => (c.width = 22));
  const summary = wb.addWorksheet("Summary");
  summary.addRow(["Students", list.length]);
  writeFileSync(`${out}/keystone_progress_${REPORT_DATE}.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
}

// ── Nelson Academy DLX: .csv, email + first/last, course code, progress as 0–1 fraction ──
{
  const list = by("DLX");
  const lines = [["Email", "First", "Last", "Course Code", "Progress", "Grade %"].join(",")];
  list.forEach((r, i) => {
    const email = i === 0 ? r.email.toUpperCase() : r.email;
    lines.push([email, r.first, r.last, r.course_code, (next(r) / 100).toFixed(3), r.grade === null ? "" : r.grade.toFixed(1)].join(","));
  });
  // A real student in a DLX course they are not enrolled in.
  const other = rows.find((r) => r.provider === "KEYSTONE" && !list.some((x) => x.email === r.email))!;
  lines.push([other.email, other.first, other.last, "DLX-106", "0.120", "85.0"].join(","));
  writeFileSync(`${out}/dlx_weekly_${REPORT_DATE}.csv`, "﻿" + lines.join("\r\n") + "\r\n");
}

// ── USPA: .xlsx, "Last, First", course name, progress as text "62%", one row per missing assignment ──
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Missing Work");
  ws.addRow(["Student (Last, First)", "Course", "Course Progress", "Missing Assignment", "Due Date"]).font = { bold: true };
  const tasks = ["Unit 4 Quiz", "Lab Report: Ecosystems", "Chapter 6 Practice", "Mid-Unit Project", "Discussion Post 5"];
  const typo = by("USPA").find((r) => r.course === "Environmental Science")!;
  by("USPA").forEach((r, i) => {
    const pct = `${Math.round(next(r))}%`;
    const course = r === typo ? "Enviromental Sci." : r.course; // misspelled course
    const missing = i % 3 === 0 ? 2 : i % 3 === 1 ? 1 : 0;
    if (missing === 0) ws.addRow([`${r.last}, ${r.first}`, course, pct, "", ""]);
    for (let k = 0; k < missing; k++) {
      ws.addRow([`${r.last}, ${r.first}`, course, pct, tasks[(i + k) % tasks.length], `12/${String(4 + k * 7).padStart(2, "0")}/2026`]);
    }
  });
  ws.columns.forEach((c) => (c.width = 26));
  writeFileSync(`${out}/uspa_missing_work_${REPORT_DATE}.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
}
console.log("sample reports written to", out);
