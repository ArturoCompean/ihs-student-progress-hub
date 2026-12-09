/** Column mapping: which report column feeds which app field. Pure and unit-tested. */
import { INVALID, looksFractional, normText, parseAssignmentStatus, parseDate, parsePercent, splitName } from "./normalize";

export const TARGET_FIELDS = [
  "student_external_id",
  "student_email",
  "student_name",
  "student_first_name",
  "student_last_name",
  "course_code",
  "course_name",
  "progress_pct",
  "grade_pct",
  "grade_letter",
  "last_activity",
  "assignment_title",
  "assignment_due",
  "assignment_status",
] as const;
export type TargetField = (typeof TARGET_FIELDS)[number];
export type Mapping = Partial<Record<TargetField, string>> & { date_order?: "mdy" | "dmy" };

/** Header synonyms seen in Keystone, Nelson DLX and USPA exports (English and Spanish). Normalised with normText. */
const SYNONYMS: Record<TargetField, string[]> = {
  student_external_id: ["student id", "studentid", "student number", "sis id", "external id", "learner id", "id alumno", "matricula", "student code", "user id"],
  student_email: ["email", "e mail", "student email", "email address", "username", "login", "correo"],
  student_name: ["student name", "student", "name", "full name", "learner", "learner name", "alumno", "nombre completo", "student last first"],
  student_first_name: ["first", "first name", "firstname", "given name", "nombre"],
  student_last_name: ["last", "last name", "lastname", "surname", "family name", "apellido", "apellidos"],
  course_code: ["course code", "course id", "code", "section code", "codigo", "clave", "course number"],
  course_name: ["course", "course title", "course name", "class", "subject", "curso", "materia", "enrollment"],
  progress_pct: ["% complete", "percent complete", "complete", "progress", "progress %", "completion", "course progress", "avance", "progreso", "% avance", "pct complete"],
  grade_pct: ["current grade", "grade %", "grade", "score", "overall grade", "calificacion", "grade percent", "avg score"],
  grade_letter: ["letter grade", "letter", "grade letter", "letra"],
  last_activity: ["last activity", "last login", "last accessed", "last access", "ultima actividad", "last active"],
  assignment_title: ["assignment", "missing assignment", "assignment title", "activity", "task", "tarea", "actividad", "lesson"],
  assignment_due: ["due", "due date", "fecha limite", "fecha de entrega", "deadline"],
  assignment_status: ["assignment status", "status", "estado", "estatus"],
};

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
    const i = headers.findIndex((h, k) => !used.has(k) && h.includes("%") && /complet|progress|avance/i.test(h));
    if (i >= 0) pick("progress_pct", i);
  }
  // Pass 2: header contains a synonym.
  for (const f of TARGET_FIELDS) {
    if (out[f]) continue;
    const syn = SYNONYMS[f].map((s) => normText(s)).filter((s) => s.length >= 4);
    const i = norm.findIndex((h, k) => !used.has(k) && syn.some((s) => h.includes(s)));
    if (i >= 0) pick(f, i);
  }
  // A name column plus first/last columns: keep the split ones.
  if (out.student_first_name && out.student_last_name && out.student_name) delete out.student_name;
  return out;
}

export type MappingProblem = "needStudent" | "needCourse" | "needValue" | "unknownColumn";

/** A mapping is usable when it identifies the student, the course, and carries progress or assignments. */
export function checkMapping(m: Mapping, headers: string[]): MappingProblem[] {
  const p: MappingProblem[] = [];
  for (const f of TARGET_FIELDS) if (m[f] && !headers.includes(m[f]!)) p.push("unknownColumn");
  if (!m.student_external_id && !m.student_email && !m.student_name && !(m.student_first_name && m.student_last_name)) p.push("needStudent");
  if (!m.course_code && !m.course_name) p.push("needCourse");
  if (!m.progress_pct && !m.assignment_title) p.push("needValue");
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
  grade_pct?: number;
  grade_letter?: string;
  last_activity?: string;
  assignment_title?: string;
  assignment_due?: string;
  assignment_status?: string;
};

export type RowIssue =
  | "progress_invalid" | "progress_out_of_range" | "grade_invalid" | "grade_out_of_range"
  | "date_invalid" | "empty_row" | "no_student_key" | "no_course_key";

export function applyMapping(rows: Record<string, unknown>[], m: Mapping): { data: RowData; issues: RowIssue[] }[] {
  const order = m.date_order ?? "mdy";
  const fracProgress = m.progress_pct ? looksFractional(rows.map((r) => r[m.progress_pct!])) : false;
  const fracGrade = m.grade_pct ? looksFractional(rows.map((r) => r[m.grade_pct!])) : false;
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
      const sp = splitName(full);
      d.student_name = `${sp.first} ${sp.last}`.trim();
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
      else if (p < 0 || p > 100) issues.push("progress_out_of_range");
      else d.progress_pct = p;
    }
    if (m.grade_pct && String(r[m.grade_pct] ?? "").trim() !== "") {
      const raw = r[m.grade_pct];
      const g = parsePercent(raw, fracGrade);
      if (g === null) { /* nothing */ }
      else if (Number.isNaN(g)) {
        // Some providers put the letter in the grade column.
        if (/^[A-F][+-]?$/i.test(String(raw).trim()) && !m.grade_letter) d.grade_letter = String(raw).trim().toUpperCase();
        else issues.push("grade_invalid");
      } else if (g < 0 || g > 100) issues.push("grade_out_of_range");
      else d.grade_pct = g;
    }
    const letter = str(r, "grade_letter");
    if (letter) d.grade_letter = letter.slice(0, 4);
    for (const [f, key] of [["last_activity", "last_activity"], ["assignment_due", "assignment_due"]] as const) {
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
