/**
 * The IHS "concentrado": one row per student and IHS course, with the school class that course replaces
 * ("Algebra 1" replaces "Matemáticas"). Each row becomes Learning Hub blocks at every hour the student's group
 * has that class. Pure: everything it needs is passed in.
 */
import { nameKey, normText, similarity } from "@/lib/import/normalize";
import { courseCore } from "@/lib/import/match";
import { codeKey } from "./codes";

export type SubField = "first_name" | "last_name" | "full_name" | "grade" | "course" | "replaces";
export type SubRow = { row: number; first: string; last: string; grade: number | null; group: string | null; course: string; replaces: string };

const SYNONYMS: Record<SubField, string[]> = {
  first_name: ["first name", "nombre", "nombres", "first"],
  last_name: ["last name", "apellido", "apellidos", "last"],
  full_name: ["student", "alumno", "nombre completo", "student name", "name"],
  grade: ["grade", "grado", "grado y grupo", "group", "grupo"],
  course: ["course", "curso", "ihs course", "curso ihs", "materia ihs"],
  replaces: ["substituted class", "clase sustituida", "sustituye", "replaces", "substitutes", "clase que sustituye", "materia sustituida"],
};

export function guessSubColumns(headers: string[]): Partial<Record<SubField, string>> {
  const out: Partial<Record<SubField, string>> = {};
  for (const f of Object.keys(SYNONYMS) as SubField[]) {
    const h = headers.find((x) => SYNONYMS[f].includes(normText(x))) ?? headers.find((x) => SYNONYMS[f].some((s) => s.length > 5 && normText(x).includes(s)));
    if (h && !Object.values(out).includes(h)) out[f] = h;
  }
  return out;
}

/** "9th A", "9° B", "3° A Secundaria", "10A" → grade 9 / group A (secundaria 1°–3° = 7°–9°, preparatoria 1°–3° = 10°–12°). */
export function parseGradeGroup(raw: string): { grade: number | null; group: string | null } {
  const t = normText(raw).toUpperCase();
  const m = t.match(/(\d{1,2})\s*(?:ST|ND|RD|TH|O|ER|DO|RO|TO)?\s*([A-F])?\b/);
  if (!m) return { grade: null, group: null };
  let n = Number(m[1]);
  if (/SEC/.test(t) && n <= 3) n += 6;
  else if (/PREP|BACH/.test(t) && n <= 3) n += 9;
  return { grade: n >= 1 && n <= 12 ? n : null, group: m[2] ?? null };
}

export function readSubRows(rows: Record<string, unknown>[], cols: Partial<Record<SubField, string>>): SubRow[] {
  const v = (r: Record<string, unknown>, f: SubField) => (cols[f] ? String(r[cols[f]!] ?? "").trim() : "");
  return rows.map((r, i) => {
    let first = v(r, "first_name"), last = v(r, "last_name");
    if (!first && !last && v(r, "full_name")) {
      const full = v(r, "full_name");
      if (full.includes(",")) [last, first] = full.split(",").map((s) => s.trim());
      else { const w = full.split(/\s+/); first = w[0]; last = w.slice(1).join(" "); }
    }
    return { row: i + 2, first, last, ...parseGradeGroup(v(r, "grade")), course: v(r, "course"), replaces: v(r, "replaces") };
  }).filter((r) => (r.first || r.last) && (r.course || r.replaces));
}

export const levelOf = (grade: number | null): "secundaria" | "preparatoria" | null => (grade === null ? null : grade >= 10 ? "preparatoria" : "secundaria");

export type Subject = { level: string; code: string; code_key: string; name: string };
export type GroupSession = { group_key: string; day: number; starts_at: string; ends_at: string; code_key: string };
export type SubStudent = { id: string; first_name: string; last_name: string; grade: number | null; group: string | null };
export type SubEnrollment = { id: string; student_id: string; course_en: string; course_es: string };

export type SubIssue =
  | "student_not_found" | "student_ambiguous" | "no_group" | "no_enrollment" | "class_not_found" | "no_hours"
  | "no_substitution" | "other_semester" | "shared_class";
export type PlannedSub = SubRow & {
  student_id: string | null; student_name: string | null; enrollment_id: string | null; enrollment_course: string | null;
  codes: string[]; subject_names: string[]; unknown_parts: string[];
  slots: { day: number; starts_at: string; ends_at: string }[];
  status: "ready" | "error" | "skipped"; issues: SubIssue[];
};

const ROMAN = /\s+(I{1,3}|IV|V|VI{0,3})$/i;
const noSub = (s: string) => /^(no|ninguna|none|n\/a|-)\b/i.test(s.trim()) || /no quiere/i.test(s);

/** "Pensamiento Matemático I + II" → ["Pensamiento Matemático I", "Pensamiento Matemático II"]. */
export function splitReplaces(raw: string): string[] {
  const parts = raw.split(/\s*\+\s*/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    if (/^(I{1,3}|IV|V|VI{0,3})$/i.test(p) && out.length) out.push(out[out.length - 1].replace(ROMAN, "") + " " + p);
    else out.push(p);
  }
  return out;
}

/** Codes (subject abbreviations of that level) whose full name is the class the course replaces. */
export function matchSubjects(raw: string, subjects: Subject[]): { codes: string[]; names: string[]; unknown: string[] } {
  const named = subjects.filter((s) => s.name.trim());
  const find = (text: string) => {
    const k = normText(text);
    const exact = named.filter((s) => normText(s.name) === k || codeKey(s.code) === codeKey(text));
    if (exact.length) return exact;
    const loose = named.filter((s) => similarity(s.name, text) >= 0.85);
    if (loose.length) return loose;
    const base = text.replace(ROMAN, "");
    return base !== text ? named.filter((s) => normText(s.name) === normText(base) || normText(s.name.replace(ROMAN, "")) === normText(base)) : [];
  };
  const whole = find(raw);
  if (whole.length) return { codes: [...new Set(whole.map((s) => s.code_key))], names: [...new Set(whole.map((s) => s.name))], unknown: [] };
  const codes = new Set<string>(); const names = new Set<string>(); const unknown: string[] = [];
  for (const part of splitReplaces(raw)) {
    const hits = find(part);
    if (!hits.length) unknown.push(part);
    hits.forEach((h) => { codes.add(h.code_key); names.add(h.name); });
  }
  return { codes: [...codes], names: [...names], unknown };
}

function semesterOf(course: string): 1 | 2 | null {
  const m = course.match(/semest(?:er|re)\s*(1|2|I{1,2})\b/i) ?? course.match(/\bsem\.?\s*(1|2)\b/i);
  if (!m) return null;
  return m[1] === "1" || m[1].toUpperCase() === "I" ? 1 : 2;
}

export function planSubstitutions(
  rows: SubRow[],
  ctx: { students: SubStudent[]; enrollments: SubEnrollment[]; subjects: Subject[]; sessions: GroupSession[]; semester: 1 | 2 },
): PlannedSub[] {
  const byName = new Map<string, SubStudent[]>();
  for (const s of ctx.students) {
    const k = nameKey(`${s.first_name} ${s.last_name}`);
    byName.set(k, [...(byName.get(k) ?? []), s]);
  }
  const planned: PlannedSub[] = rows.map((r) => {
    const p: PlannedSub = {
      ...r, student_id: null, student_name: null, enrollment_id: null, enrollment_course: null,
      codes: [], subject_names: [], unknown_parts: [], slots: [], status: "error", issues: [],
    };
    // Student: exact name, else the only student of that grade/group whose names contain every word.
    let hits = byName.get(nameKey(`${r.first} ${r.last}`)) ?? [];
    if (hits.length > 1 && r.grade) hits = hits.filter((s) => s.grade === r.grade && (!r.group || s.group === r.group));
    if (!hits.length) {
      const words = normText(`${r.first} ${r.last}`).split(" ").filter((w) => w.length > 1);
      const pool = ctx.students.filter((s) => !r.grade || s.grade === r.grade);
      hits = pool.filter((s) => { const n = ` ${normText(`${s.first_name} ${s.last_name}`)} `; return words.every((w) => n.includes(` ${w} `)); });
    }
    if (hits.length > 1) { p.issues.push("student_ambiguous"); return p; }
    if (!hits.length) { p.issues.push("student_not_found"); return p; }
    const st = hits[0];
    p.student_id = st.id; p.student_name = `${st.first_name} ${st.last_name}`;

    if (noSub(r.replaces)) { p.status = "skipped"; p.issues.push("no_substitution"); return p; }
    const sem = semesterOf(r.course);
    if (sem && sem !== ctx.semester) { p.status = "skipped"; p.issues.push("other_semester"); return p; }

    // Enrollment: the student's course whose name is closest to the concentrado's course.
    const mine = ctx.enrollments.filter((e) => e.student_id === st.id);
    const target = courseCore(r.course.replace(/semest(?:er|re)\s*\S+/i, ""));
    const scored = mine.map((e) => ({ e, s: Math.max(similarity(target, courseCore(e.course_en)), similarity(target, courseCore(e.course_es))) })).sort((a, b) => b.s - a.s);
    if (scored[0] && scored[0].s >= 0.6 && (!scored[1] || scored[0].s - scored[1].s > 0.05 || scored[0].s === 1)) {
      p.enrollment_id = scored[0].e.id; p.enrollment_course = scored[0].e.course_es || scored[0].e.course_en;
    } else p.issues.push("no_enrollment");

    const level = levelOf(st.grade ?? r.grade);
    const m = matchSubjects(r.replaces, ctx.subjects.filter((s) => s.level === level));
    p.codes = m.codes; p.subject_names = m.names; p.unknown_parts = m.unknown;
    if (!m.codes.length || m.unknown.length) p.issues.push("class_not_found");

    const gk = st.grade && st.group ? `${st.grade}|${st.group}` : null;
    if (!gk) p.issues.push("no_group");
    else if (m.codes.length) {
      p.slots = ctx.sessions.filter((x) => x.group_key === gk && m.codes.includes(x.code_key))
        .map(({ day, starts_at, ends_at }) => ({ day, starts_at, ends_at }))
        .sort((a, b) => a.day - b.day || a.starts_at.localeCompare(b.starts_at));
      if (!p.slots.length) p.issues.push("no_hours");
    }
    if (!p.issues.length) p.status = "ready";
    return p;
  });

  // Two IHS courses replacing the same class: they take turns, hour by hour.
  const shared = new Map<string, PlannedSub[]>();
  for (const p of planned) if (p.status === "ready") {
    const k = `${p.student_id}|${[...p.codes].sort().join(",")}`;
    shared.set(k, [...(shared.get(k) ?? []), p]);
  }
  for (const list of shared.values()) {
    if (list.length < 2) continue;
    const all = list[0].slots;
    list.forEach((p, i) => { p.slots = all.filter((_, n) => n % list.length === i); p.issues.push("shared_class"); });
  }
  return planned;
}
