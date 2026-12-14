/**
 * Writes FICTIONAL weekly provider reports that copy the structure of the real exports (Dec 2026) and match
 * the demo seed, so the import wizard can be tried end to end. Run after loading the seed:
 *   node scripts/generate-sample-reports.mts
 *  · Keystone (Stride): .xlsx with six sheets; progress lives in "Active Courses & Progress".
 *  · Nelson Academy DLX: legacy .xls "Course Completion Grade Report"; names carry the username in parentheses.
 *  · USPA: .xlsx "ExportForUpdate", one row per enrollment: current grade, "% Course Complete" (= share of the course
 *    time already elapsed, NOT the student's progress), "% Assign Complete", Pending/Complete Assign; orientation rows
 *    (USPA_101) without grade.
 * Each file also has the cases the wizard must catch: an unknown student, a course spelled differently,
 * a student in a course they are not enrolled in, and a progress drop.
 */
import ExcelJS from "exceljs";
import XLSX from "xlsx";
import postgres from "postgres";
import { writeFileSync } from "node:fs";

const REPORT_DATE = process.env.REPORT_DATE ?? "2026-12-14";
const sql = postgres(process.env.DATABASE_URL ?? "postgres://root:devpass@localhost:5432/ihs_dev", { types: { numeric: { to: 1700, from: [1700], serialize: String, parse: Number } } });

type Row = { code: string; first: string; last: string; email: string; grade: number; provider: string; course_code: string; course: string;
  pct: number; gpct: number | null; start: string; end: string };
const rows = await sql<Row[]>`
  select s.student_code as code, s.first_name as first, s.last_name as last, s.email, (regexp_match(g.name_en, '\\d+'))[1]::int as grade,
         p.code as provider, c.provider_course_code as course_code, c.name_en as course, lp.progress_pct as pct, lp.grade_pct as gpct,
         e.start_date::text as start, e.target_end_date::text as end
  from enrollments e join students s on s.id = e.student_id join grades g on g.id = s.grade_id
  join courses c on c.id = e.course_id join providers p on p.id = c.provider_id
  join lateral (select progress_pct, grade_pct from progress_records q where q.enrollment_id = e.id and q.review_status in ('none','accepted')
                and q.progress_pct is not null order by report_date desc, created_at desc limit 1) lp on true
  where e.status = 'active'
  order by p.code, s.last_name, s.first_name, c.name_en`;
await sql.end();

let seed = 7;
const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
const r2 = (n: number) => Math.round(n * 100) / 100;
const next = (r: Row) => Math.min(100, r2(r.pct + rnd() * 6));
const by = (p: string) => rows.filter((r) => r.provider === p);
const letter = (g: number) => (g >= 90 ? "A" : g >= 80 ? "B" : g >= 70 ? "C" : g >= 60 ? "D" : "F");
const expected = (r: Row) => r2(Math.min(100, Math.max(0, (100 * (Date.parse(REPORT_DATE) - Date.parse(r.start))) / (Date.parse(r.end) - Date.parse(r.start)))));
const us = (iso: string, time = "12:00:00 AM") => { const [y, m, d] = iso.split("-").map(Number); return `${m}/${d}/${y} ${time}`; };
const fakeId = (code: string) => String(8700000 + Number(code.replace(/\D/g, "")) * 37);
const out = "samples/reports";

// ── Keystone (Stride) ──
{
  const wb = new ExcelJS.Workbook();
  const summary = wb.addWorksheet("Student Assignment Summary");
  summary.addRow([null, "COURSE_STATUS", "Course started, not yet ended"]);
  summary.addRow(["NG = No Grade", "Centro Escolar Demo", "Data as of ", new Date(`${REPORT_DATE}T00:00:00Z`), " (EST)"]);
  summary.addRow([]);
  summary.addRow([null, "Student", "Submitted", "Not Submitted", "Grand Total"]);
  wb.addWorksheet("Final Course Grades").addRow(["STUDENT_IDENTITY_ID", "STUDENT_NAME", "CURRENT_GRADE_LEVEL", "COURSE_NAME", "MAIN_COURSE_ID", "%_IN_COURSE", "COURSE_LETTER_GRADE"]);
  const ws = wb.addWorksheet("Active Courses & Progress");
  ws.addRow(["STUDENT_IDENTITY_ID", "STUDENT_NAME", "GRADE_LEVEL", "MAIN_COURSE_ID", "COURSE_NAME", "CLASSROOM_NAME", "COURSE_GRADE", "COURSE_LETTER_GRADE",
    "PCT_OF_CRS_COMPLETE", "PCT_OF_COURSE_DURATION_CONSUMED", "GRADE_AS_OF_DATETIME_EST", "MOST_RECENT_ASSIGNMENT_IN_COURSE", "COURSE_START_DATE", "TEACHER_NAME"]);
  const asOf = `${REPORT_DATE} 03:59:31.740 -0500`;
  by("KEYSTONE").forEach((r, i) => {
    const pct = i === 2 ? r2(Math.max(0, r.pct - 8)) : next(r); // a drop to review
    const g = r.gpct ?? 85;
    const last = `2026-12-${String(14 - (i % 6)).padStart(2, "0")} 1${i % 9}:2${i % 7}:00.000 -0500`;
    ws.addRow([fakeId(r.code), `${r.last}, ${r.first}`, r.grade, r.course_code, `${r.course_code} ${r.course}`, `SY26271 ${r.course}`, g, letter(g),
      pct, expected(r), asOf, last, new Date(`${r.start}T00:00:00Z`), "Teacher, Demo"]);
    // Keystone also lists an "extension" classroom for some courses, without grade (NG).
    if (i % 7 === 0) ws.addRow([fakeId(r.code), `${r.last}, ${r.first}`, r.grade, r.course_code, `${r.course_code} ${r.course}`, `EXT2526 ${r.course}`,
      null, "NG", null, null, null, null, new Date(`${r.start}T00:00:00Z`), "Teacher, Demo"]);
  });
  ws.addRow(["8799999", "Quintero, Valeria", 10, "KEY-103", "KEY-103 Biology", "SY26271 Biology", 90, "A", 41, 35.07, asOf,
    `${REPORT_DATE} 10:00:00.000 -0500`, new Date("2026-10-09T00:00:00Z"), "Teacher, Demo"]); // unknown student
  ws.getColumn(13).numFmt = "yyyy-mm-dd";
  wb.addWorksheet("Student Assignments").addRow(["STUDENT_DETAILS", "COURSE_DETAILS", "COURSE_STATUS", "COURSE_NAME", "IS_SUBMITTED_FLAG", "STUDENT_IDENTITY_ID", "ASSIGNMENT_TITLE"]);
  wb.addWorksheet("Sheet1").addRow(["Demo"]);
  const defs = wb.addWorksheet("Column Definitions");
  defs.addRow([null, "Field Name", "Definition"]);
  defs.addRow([null, "PCT_OF_CRS_COMPLETE", "Percent of the course completed"]);
  writeFileSync(`${out}/Progress_Centro Escolar Demo_${REPORT_DATE}.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
}

// ── Nelson Academy DLX: legacy .xls ──
{
  const list = by("DLX");
  const aoa: unknown[][] = [["S.No", "Student Name", "Course", "Total Activities", "Completed Activities", "Missing Activities", "Current Grade", "Final Grade", "Course completion %"]];
  const user = (r: Row) => `${r.first[0]}${r.last.split(" ")[0]}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "") + r.code.slice(-4);
  list.forEach((r, i) => {
    const total = 90 + ((i * 7) % 50);
    const pct = next(r);
    const done = Math.round((total * pct) / 100);
    const g = r.gpct === null ? "--" : `${Math.round(r.gpct)}%`;
    aoa.push([i + 1, `${r.last}, ${r.first} (${user(r)})`, r.course, total, done, total - done, g, `${Math.round(((r.gpct ?? 0) * pct) / 100)}%`, (100 * done) / total]);
  });
  const other = rows.find((r) => r.provider === "KEYSTONE" && !list.some((x) => x.email === r.email))!; // not enrolled in a DLX course
  aoa.push([aoa.length, `${other.last}, ${other.first} (${user(other)})`, "Economics", 80, 10, 70, "85%", "11%", 12.5]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Course Completion Grade Report");
  writeFileSync(`${out}/CCG.xls`, XLSX.write(wb, { type: "buffer", bookType: "biff8" }));
}

// ── USPA: ExportForUpdate ──
{
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("ExportForUpdate");
  ws.addRow(["Id", "Grade Level", "Student", "Contact", "Section", "Pacing", "Curr. Grd.", "Faculty", "Enrollment Date", "Start Date", "End Date", "Exit Date",
    "Attempted Credit", "Status", "Program", "Comments", "Organization", "Country", "Course Grd.", "Final Grade", "Earned Credit", "WGPA", "Grade Points", "Term", "School Year",
    "% Course Complete", "Days Start", "Days End", "% Assign Complete", "Pending Assign", "Complete Assign", "TotalAssignments", "AssignmentsPastDue"]);
  let id = 13169;
  const list = by("USPA");
  const typo = list.find((r) => r.course === "Environmental Science")!;
  const students = [...new Map(list.map((r) => [r.code, r])).values()];
  const days = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
  // Assignments: total, completed and past due follow the student's progress; the rest are pending.
  const assign = (pct: number | null, total: number) => {
    if (pct === null) return { pctA: "0.00", pending: total, done: 0, past: 0 };
    const done = Math.round((total * pct) / 100);
    const past = Math.min(total - done, Math.round(rnd() * 3));
    return { pctA: ((100 * done) / total * 0.95).toFixed(2), pending: total - done, done, past };
  };
  const base = (r: { grade: number; last: string; first: string }, section: string, grade: string, start: string, end: string, pct: number | null = null) => {
    const a = assign(pct, section === "USPA_101" ? 10 : 30 + Math.round(rnd() * 16));
    const ds = days(start, REPORT_DATE), de = days(REPORT_DATE, end);
    return [id++, `${r.grade}th`, `${r.last}, ${r.first}`, "", section, "", grade, "Faculty, Demo", us(start, "1:30:19 PM"), us(start), us(end), "",
     "0.5", "ACTIVE", "High School", `Created on ${us(start, "1:30:11 PM")}`, "Picacho McGregor", "", "", "", "", "", "", "Rolling Enrollment", "",
     ds + de ? ((100 * ds) / (ds + de)).toFixed(2) : "0.00", String(ds), String(de), a.pctA, String(a.pending), String(a.done), String(a.pending + a.done), String(a.past)];
  };
  for (const s of students) ws.addRow(base(s, "USPA_101", "", "2026-09-18", "2027-02-02")); // orientation, no grade
  for (const r of list) {
    const g = Math.max(55, Math.min(100, (r.gpct ?? 80) + (rnd() * 4 - 2)));
    ws.addRow(base(r, r === typo ? "Enviromental Science A (v2)" : `${r.course} A`, g.toFixed(6), r.start, r.end, next(r)));
  }
  ws.addRow(base({ grade: 11, last: "Prueba", first: "Alumno" }, "Geometry A", "88.000000", "2026-10-16", "2027-02-02", 40)); // unknown student
  writeFileSync(`${out}/Export.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
}
console.log("fictional sample reports written to", out);
