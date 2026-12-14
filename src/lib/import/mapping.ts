/** Column mapping: which report column feeds which app field. Pure and unit-tested. */
import { INVALID, looksFractional, normText, parseAssignmentStatus, parseDate, parsePercent, splitName, splitNameAndId } from "./normalize";

export const TARGET_FIELDS = [
  "student_external_id",
  "student_email",
  "student_name",
  "student_first_name",
  "student_last_name",
  "course_code",
  "course_name",
  "progress_pct",
  "provider_expected_pct",
  "grade_pct",
  "grade_letter",
  "last_activity",
  "activities_total",
  "activities_completed",
  "activities_missing",
  "activities_pending",
  "course_start_date",
  "course_end_date",
  "assignment_title",
  "assignment_due",
  "assignment_status",
] as const;
export type TargetField = (typeof TARGET_FIELDS)[number];
export type Mapping = Partial<Record<TargetField, string>> & { date_order?: "mdy" | "dmy" };

/** Header synonyms seen in Keystone, Nelson DLX and USPA exports (English and Spanish). Normalised with normText. */
const SYNONYMS: Record<TargetField, string[]> = {
  student_external_id: ["student id", "studentid", "student identity id", "student number", "sis id", "external id", "learner id", "id alumno", "matricula", "student code", "user id", "username"],
  student_email: ["email", "e mail", "student email", "email address", "login", "correo"],
  student_name: ["student name", "student", "name", "full name", "learner", "learner name", "alumno", "nombre completo", "student last first", "student details"],
  student_first_name: ["first", "first name", "firstname", "given name", "nombre"],
  student_last_name: ["last", "last name", "lastname", "surname", "family name", "apellido", "apellidos"],
  course_code: ["course code", "course id", "main course id", "section code", "codigo", "clave", "course number"],
  course_name: ["course", "course title", "course name", "class", "subject", "section", "curso", "materia"],
  progress_pct: ["% complete", "percent complete", "pct of crs complete", "course completion", "course completion pct", "completion", "progress", "progress %", "course progress", "avance", "progreso", "% avance", "pct complete"],
  provider_expected_pct: ["pct of course duration consumed", "% course complete", "expected progress", "expected", "target progress", "avance esperado"],
  grade_pct: ["current grade", "course grade", "curr. grd.", "grade %", "grade", "score", "overall grade", "calificacion", "grade percent", "avg score"],
  grade_letter: ["letter grade", "course letter grade", "letter", "grade letter", "letra"],
  last_activity: ["last activity", "most recent assignment in course", "last login", "last accessed", "last access", "ultima actividad", "last active", "last assignment date", "lastassignmentdate"],
  activities_total: ["total activities", "total assignments", "totalassignments", "actividades totales"],
  activities_completed: ["completed activities", "completed assignments", "complete assign", "submitted", "actividades completadas"],
  activities_missing: ["missing activities", "missing assignments", "assignments past due", "assignmentspastdue", "past due assignments", "not submitted", "actividades faltantes", "faltantes"],
  activities_pending: ["pending assign", "pending activities", "pending assignments", "actividades pendientes", "pendientes"],
  course_start_date: ["course start date", "start date", "student course start date", "fecha de inicio"],
  course_end_date: ["course end date", "end date", "fecha de fin", "fecha fin"],
  assignment_title: ["assignment", "missing assignment", "assignment title", "tarea", "actividad"],
  assignment_due: ["due", "due date", "fecha limite", "fecha de entrega", "deadline"],
  assignment_status: ["assignment status", "estado de la tarea"],
};

/**
 * USPA's "% Assign Complete" is never used as progress (Arturo, 2026-12-14): progress is
 * Complete Assign ÷ (Complete Assign + Pending Assign), calculated below.
 */
/** Fields only guessed from an exact header (a loose match would pick the wrong column). */
const EXACT_ONLY = new Set<TargetField>(["assignment_title", "assignment_due", "assignment_status", "provider_expected_pct", "student_first_name", "student_last_name"]);

/** Best guess for each target field, never using one column twice. Exact synonym beats "contains". */
export function guessMapping(headers: string[]): Mapping {
  const norm = headers.map((h) => normText(h.replace("%", " pct ")).replace(/\s+/g, " "));
  const normPlain = headers.map((h) => normText(h));
  const used = new Set<number>();
  const out: Mapping = {};
  const pick = (field: TargetField, idx: number) => { out[field] = headers[idx]; used.add(idx); };
  // Pass 1: exact matches (in field order, so ids win over names).
  for (const f of TARGET_FIELDS) {
    const syn = SYNONYMS[f].map((s) => normText(s));
    const i = normPlain.findIndex((h, k) => !used.has(k) && syn.includes(h));
    if (i >= 0) pick(f, i);
  }
  // Headers containing "%" are progress unless taken.
  if (!out.progress_pct) {
    const i = headers.findIndex((h, k) => !used.has(k) && h.includes("%") && /complet|progress|avance/i.test(h) && !/assign/i.test(h));
    if (i >= 0) pick("progress_pct", i);
  }
  // Pass 2: header starts or ends with a synonym ("Course Title (v2)", "Overall Current Grade").
  for (const f of TARGET_FIELDS) {
    if (out[f] || EXACT_ONLY.has(f)) continue;
    const syn = SYNONYMS[f].map((s) => normText(s)).filter((s) => s.length >= 5);
    const i = norm.findIndex((h, k) => !used.has(k) && !/\blevel\b|\bgrado escolar\b/.test(h) && !(f === "progress_pct" && /\bassign\b/.test(h)) && syn.some((s) => h.startsWith(s + " ") || h.endsWith(" " + s)));
    if (i >= 0) pick(f, i);
  }
  // A name column plus first/last columns: keep the split ones.
  if (out.student_first_name && out.student_last_name && out.student_name) delete out.student_name;
  return out;
}

export type MappingProblem = "needStudent" | "needCourse" | "needValue" | "unknownColumn";

/** Value columns: at least one is needed (USPA only sends grades, DLX sends missing activities). */
export const VALUE_FIELDS: TargetField[] = ["progress_pct", "grade_pct", "grade_letter", "activities_missing", "assignment_title"];

/** A mapping is usable when it identifies the student, the course, and carries at least one value. */
export function checkMapping(m: Mapping, headers: string[]): MappingProblem[] {
  const p: MappingProblem[] = [];
  for (const f of TARGET_FIELDS) if (m[f] && !headers.includes(m[f]!)) p.push("unknownColumn");
  if (!m.student_external_id && !m.student_email && !m.student_name && !(m.student_first_name && m.student_last_name)) p.push("needStudent");
  if (!m.course_code && !m.course_name) p.push("needCourse");
  if (!VALUE_FIELDS.some((f) => m[f]) && !(m.activities_completed && (m.activities_total || m.activities_pending))) p.push("needValue");
  return [...new Set(p)];
}

/** Normalised content of one report row. Only fields present in the report are set: nothing is invented. */
export type RowData = {
  student_external_id?: string;
  student_email?: string;
  student_name?: string;
  course_code?: string;
  course_name?: string;
  progress_pct?: number;
  /** True when progress was calculated from activity counts instead of read from a % column. */
  progress_computed?: boolean;
  provider_expected_pct?: number;
  grade_pct?: number;
  grade_letter?: string;
  last_activity?: string;
  activities_total?: number;
  activities_completed?: number;
  activities_missing?: number;
  course_start_date?: string;
  course_end_date?: string;
  assignment_title?: string;
  assignment_due?: string;
  assignment_status?: string;
};

export type RowIssue =
  | "progress_invalid" | "progress_out_of_range" | "grade_invalid" | "grade_out_of_range"
  | "date_invalid" | "count_invalid" | "empty_row" | "no_student_key" | "no_course_key";

export function applyMapping(rows: Record<string, unknown>[], m: Mapping): { data: RowData; issues: RowIssue[] }[] {
  const order = m.date_order ?? "mdy";
  const fracProgress = m.progress_pct ? looksFractional(rows.map((r) => r[m.progress_pct!])) : false;
  const fracGrade = m.grade_pct ? looksFractional(rows.map((r) => r[m.grade_pct!])) : false;
  const fracExpected = m.provider_expected_pct ? looksFractional(rows.map((r) => r[m.provider_expected_pct!])) : false;
  const str = (r: Record<string, unknown>, f: TargetField) => {
    const col = m[f];
    if (!col) return undefined;
    const v = r[col];
    const s = v === null || v === undefined ? "" : String(v).trim();
    return s || undefined;
  };

  return rows.map((r) => {
    const issues: RowIssue[] = [];
    const d: RowData = {};
    if (Object.values(r).every((v) => v === null || v === undefined || String(v).trim() === "")) {
      return { data: d, issues: ["empty_row"] };
    }
    d.student_external_id = str(r, "student_external_id");
    d.student_email = str(r, "student_email")?.toLowerCase();
    const full = str(r, "student_name");
    const first = str(r, "student_first_name"), last = str(r, "student_last_name");
    if (full) {
      const { name, id } = splitNameAndId(full);
      const sp = splitName(name);
      d.student_name = `${sp.first} ${sp.last}`.trim();
      if (id && !d.student_external_id && !/@/.test(id)) d.student_external_id = id;
    } else if (first || last) {
      d.student_name = `${first ?? ""} ${last ?? ""}`.trim();
    }
    d.course_code = str(r, "course_code");
    d.course_name = str(r, "course_name");
    if (!d.student_external_id && !d.student_email && !d.student_name) issues.push("no_student_key");
    if (!d.course_code && !d.course_name) issues.push("no_course_key");

    if (m.progress_pct && r[m.progress_pct] !== undefined && String(r[m.progress_pct] ?? "").trim() !== "") {
      const p = parsePercent(r[m.progress_pct], fracProgress);
      if (p === null) { /* blank-like value: no progress in this row */ }
      else if (Number.isNaN(p)) issues.push("progress_invalid");
      else if (p < 0 || p > 100.5) issues.push("progress_out_of_range");
      else d.progress_pct = Math.min(100, p); // 100.01 is a provider rounding artefact
    }
    if (m.grade_pct && String(r[m.grade_pct] ?? "").trim() !== "") {
      const raw = r[m.grade_pct];
      const g = parsePercent(raw, fracGrade);
      if (g === null) { /* nothing */ }
      else if (Number.isNaN(g)) {
        // Some providers put the letter in the grade column.
        if (/^[A-F][+-]?$/i.test(String(raw).trim()) && !m.grade_letter) d.grade_letter = String(raw).trim().toUpperCase();
        else issues.push("grade_invalid");
      } else if (g < 0 || g > 150) issues.push("grade_out_of_range"); // extra credit can exceed 100
      else d.grade_pct = g;
    }
    if (m.provider_expected_pct) {
      const x = parsePercent(r[m.provider_expected_pct], fracExpected);
      if (x !== null && !Number.isNaN(x) && x >= 0 && x <= 100) d.provider_expected_pct = x;
    }
    const counts: { activities_pending?: number } = {};
    for (const f of ["activities_total", "activities_completed", "activities_missing", "activities_pending"] as const) {
      const v = str(r, f);
      if (v === undefined) continue;
      const n = Number(v.replace(",", "."));
      if (!(Number.isInteger(n) && n >= 0)) issues.push("count_invalid");
      else if (f === "activities_pending") counts.activities_pending = n;
      else d[f] = n;
    }
    if (d.activities_total === undefined && d.activities_completed !== undefined && counts.activities_pending !== undefined)
      d.activities_total = d.activities_completed + counts.activities_pending;
    // No % column but activity counts (Arturo's rule): progress = completed ÷ (completed + pending);
    // DLX has no "pending", so its missing activities stand in; otherwise ÷ total.
    if (d.progress_pct === undefined && d.activities_completed !== undefined) {
      const total = counts.activities_pending !== undefined ? d.activities_completed + counts.activities_pending
        : d.activities_missing !== undefined ? d.activities_completed + d.activities_missing : d.activities_total;
      if (total && total > 0 && d.activities_completed <= total) {
        d.progress_pct = Math.round((10000 * d.activities_completed) / total) / 100;
        d.progress_computed = true;
      }
    }
    const letter = str(r, "grade_letter");
    if (letter && !/^(ng|n\/?a|-+)$/i.test(letter)) d.grade_letter = letter.slice(0, 4);
    for (const [f, key] of [["last_activity", "last_activity"], ["assignment_due", "assignment_due"], ["course_start_date", "course_start_date"], ["course_end_date", "course_end_date"]] as const) {
      const col = m[f];
      if (!col) continue;
      const v = parseDate(r[col], order);
      if (v === INVALID) issues.push("date_invalid");
      else if (v) d[key] = v;
    }
    d.assignment_title = str(r, "assignment_title");
    const st = str(r, "assignment_status");
    if (st && d.assignment_title) d.assignment_status = parseAssignmentStatus(st) ?? undefined;
    for (const k of Object.keys(d) as (keyof RowData)[]) if (d[k] === undefined) delete d[k];
    return { data: d, issues };
  });
}
