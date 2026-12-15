/**
 * Student + parent roster import (Excel/CSV): header guessing, row reading and the create/update plan.
 * Pure functions, unit-tested; the server action supplies the database snapshot and applies the plan.
 */
import { normText, splitName } from "@/lib/import/normalize";

export type RosterField = "student_code" | "first_name" | "last_name" | "last_name_2" | "full_name" | "email" | "grade" | "group";
export type Relationship = "mother" | "father" | "guardian";
export type ParentColumns = { slot: string; relationship: Relationship; name?: string; first?: string; last?: string; email?: string; phone?: string };
export type RosterColumns = { fields: Partial<Record<RosterField, string>>; parents: ParentColumns[] };

const SYN: Record<RosterField, string[]> = {
  student_code: ["matricula", "id alumno", "id del alumno", "student id", "student code", "codigo", "codigo alumno", "clave", "clave alumno", "numero de control", "no control", "id"],
  first_name: ["nombre", "nombres", "nombre s", "first name", "first", "given name", "nombre del alumno s"],
  last_name: ["apellidos", "apellido", "apellido paterno", "last name", "last", "surname", "family name", "apellidos del alumno"],
  last_name_2: ["apellido materno", "segundo apellido"],
  full_name: ["nombre completo", "alumno", "nombre del alumno", "student", "student name", "full name", "estudiante"],
  email: ["correo", "correo alumno", "correo del alumno", "email", "email alumno", "student email", "correo electronico", "e mail", "correo institucional"],
  grade: ["grado", "grade", "grade level", "nivel", "grado escolar"],
  group: ["grupo", "group", "seccion", "section", "salon"],
};

const PARENT_WORD = /\b(padre|papa|madre|mama|tutor|tutora|parent|guardian|father|mother|familia|responsable)\b/;

function who(h: string): { slot: string; relationship: Relationship } {
  // "Nombre de madre, padre o tutor": one column for whoever is the contact.
  const roles = [/\b(madre|mama|mother)\b/, /\b(padre|papa|father)\b/, /\b(tutor|tutora|guardian)\b/].filter((r) => r.test(h)).length;
  if (roles > 1) return { slot: "tutor1", relationship: "guardian" };
  if (/\b(madre|mama|mother)\b/.test(h)) return { slot: "madre", relationship: "mother" };
  if (/\b(padre|papa|father)\b/.test(h) && !/\bpadre o tutor|padre tutor\b/.test(h)) return { slot: "padre", relationship: "father" };
  const n = h.match(/\b([12])\b/);
  return { slot: `tutor${n ? n[1] : "1"}`, relationship: "guardian" };
}

/** Guesses which column is which. Parent columns are grouped by who they describe (madre, padre, tutor 1/2). */
export function guessRosterColumns(headers: string[]): RosterColumns {
  const norm = headers.map((h) => normText(h).replace(/\s+/g, " "));
  const fields: RosterColumns["fields"] = {};
  const slots = new Map<string, ParentColumns>();
  const used = new Set<number>();
  // Parent columns first, so "Nombre de la madre" is not taken as the student's name.
  norm.forEach((h, i) => {
    if (!PARENT_WORD.test(h)) return;
    const w = who(h);
    const s = slots.get(w.slot) ?? { ...w };
    const kind = /correo|email|e mail|mail/.test(h) ? "email" : /tel|cel|phone|movil|whatsapp/.test(h) ? "phone"
      : /apellido|last/.test(h) ? "last" : /nombre|name/.test(h) || h === w.slot ? "name" : null;
    if (!kind) return;
    if (kind === "name" && s.name) return;
    if (kind !== "name" && s[kind]) return;
    s[kind] = headers[i];
    slots.set(w.slot, s);
    used.add(i);
  });
  // Exact synonyms, then "starts with" (e.g. "Grado 2026-2027").
  for (const pass of ["exact", "prefix"] as const) {
    for (const f of Object.keys(SYN) as RosterField[]) {
      if (fields[f]) continue;
      const syn = SYN[f].map((s) => normText(s));
      const i = norm.findIndex((h, k) => !used.has(k) && (pass === "exact" ? syn.includes(h) : syn.some((s) => s.length >= 5 && h.startsWith(s + " "))));
      if (i >= 0) { fields[f] = headers[i]; used.add(i); }
    }
  }
  if (fields.first_name && fields.last_name) delete fields.full_name;
  const parents = [...slots.values()].filter((p) => p.email || p.name || p.first);
  // Separate first-name / last-name columns for a parent.
  for (const p of parents) if (p.name && p.last) { p.first = p.name; delete p.name; }
  return { fields, parents };
}

export type RosterProblem = "needCode" | "needName" | "needGrade";
export function checkRosterColumns(c: RosterColumns): RosterProblem[] {
  const out: RosterProblem[] = [];
  if (!c.fields.student_code) out.push("needCode");
  if (!c.fields.full_name && !(c.fields.first_name && c.fields.last_name)) out.push("needName");
  if (!c.fields.grade) out.push("needGrade");
  return out;
}

/** Prefer the sheet that looks most like a student list. */
export function rosterSheetScore(s: { headers: string[]; rows: unknown[] }) {
  const c = guessRosterColumns(s.headers);
  return (Object.keys(c.fields).length + c.parents.length * 2 - checkRosterColumns(c).length * 3) * 1000 + Math.min(999, s.rows.length);
}

export type RowError =
  | "missing_code" | "bad_code" | "missing_name" | "missing_grade" | "unknown_grade" | "bad_email" | "bad_parent_email"
  | "duplicate_code" | "email_in_use" | "parent_email_in_use" | "parent_same_as_student";
export type RowWarning = "parent_without_email" | "new_group" | "no_parents" | "new_grade";

export type RosterParent = { first: string; last: string; email: string | null; phone: string | null; relationship: Relationship };
export type RosterRow = {
  row: number; code: string; first: string; last: string; email: string | null; gradeRaw: string; groupRaw: string | null;
  parents: RosterParent[]; errors: RowError[]; warnings: RowWarning[];
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).replace(/\s+/g, " ").trim());

/** Spanish naming: "Apellido, Nombre" or "Nombre Apellido(s)" (first word = first name). */
export function splitPersonName(full: string): { first: string; last: string } {
  if (full.includes(",")) return splitName(full);
  const parts = full.split(" ").filter(Boolean);
  return { first: parts[0] ?? "", last: parts.slice(1).join(" ") };
}

export function readRosterRows(rows: Record<string, unknown>[], c: RosterColumns): RosterRow[] {
  const f = c.fields;
  return rows.map((r, i) => {
    const errors: RowError[] = [];
    const warnings: RowWarning[] = [];
    const code = str(f.student_code && r[f.student_code]).replace(/\.0+$/, "");
    let first = str(f.first_name && r[f.first_name]);
    let last = [str(f.last_name && r[f.last_name]), str(f.last_name_2 && r[f.last_name_2])].filter(Boolean).join(" ");
    if ((!first || !last) && f.full_name) ({ first, last } = splitPersonName(str(r[f.full_name])));
    const emailRaw = str(f.email && r[f.email]).toLowerCase();
    const gradeRaw = str(f.grade && r[f.grade]);
    const groupRaw = str(f.group && r[f.group]).toUpperCase() || null;
    if (!code) errors.push("missing_code");
    else if (!/^[A-Za-z0-9._-]{1,40}$/.test(code)) errors.push("bad_code");
    if (!first || !last) errors.push("missing_name");
    if (!gradeRaw) errors.push("missing_grade");
    if (emailRaw && !EMAIL.test(emailRaw)) errors.push("bad_email");
    const parents: RosterParent[] = [];
    for (const p of c.parents) {
      const email = str(p.email && r[p.email]).toLowerCase() || null;
      let pf = str(p.first && r[p.first]);
      let pl = str(p.last && r[p.last]);
      if (!pf && p.name) ({ first: pf, last: pl } = splitPersonName(str(r[p.name])));
      const phone = str(p.phone && r[p.phone]).replace(/\.0+$/, "") || null;
      if (!email && !pf) continue;
      if (!email) { warnings.push("parent_without_email"); continue; }
      if (!EMAIL.test(email)) { errors.push("bad_parent_email"); continue; }
      if (emailRaw && email === emailRaw) { errors.push("parent_same_as_student"); continue; }
      if (parents.some((x) => x.email === email)) continue;
      parents.push({ first: pf || email.split("@")[0], last: pl, email, phone: phone?.slice(0, 40) ?? null, relationship: p.relationship });
    }
    return {
      row: i + 2, code, first: first.slice(0, 80), last: last.slice(0, 120), email: emailRaw || null, gradeRaw, groupRaw: groupRaw?.slice(0, 10) ?? null,
      parents, errors, warnings,
    };
  }).filter((r) => r.code || r.first || r.last || r.parents.length);
}

const ORDINALS: Record<string, number> = {
  primero: 1, segundo: 2, tercero: 3, cuarto: 4, quinto: 5, sexto: 6, septimo: 7, octavo: 8, noveno: 9, decimo: 10, undecimo: 11, onceavo: 11, duodecimo: 12, doceavo: 12,
  ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, freshman: 9, sophomore: 10, junior: 11, senior: 12,
};
export type GradeRef = { id: string; name_es: string; name_en: string; sort_order: number };

/** The grade number written in a cell: "10", "10°", "10th Grade", "Décimo" → 10. */
export function gradeNumber(raw: string): number | null {
  const n = normText(raw);
  const num = n.match(/\d{1,2}/)?.[0];
  const value = num ? Number(num) : Object.entries(ORDINALS).find(([w]) => n.split(" ").includes(w))?.[1];
  return value && value >= 1 && value <= 12 ? value : null;
}

/** "10", "10°", "10th", "10th Grade", "Décimo", "10° grado" → the grade with that number. */
export function resolveGrade(raw: string, grades: GradeRef[]): string | null {
  const n = normText(raw);
  const exact = grades.find((g) => normText(g.name_es) === n || normText(g.name_en) === n);
  if (exact) return exact.id;
  const value = gradeNumber(raw);
  return value ? grades.find((g) => g.sort_order === value)?.id ?? null : null;
}

/** Catalog names for a grade the school does not have yet (e.g. 8th grade students in the Learning Hub). */
export const newGradeNames = (n: number) => ({ name_es: `${n}° grado`, name_en: `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"} Grade` });

// ───────────── Plan ─────────────
export type Snapshot = {
  grades: GradeRef[];
  groups: { id: string; grade_id: string; name: string }[];
  students: { id: string; profile_id: string | null; student_code: string; first_name: string; last_name: string; email: string | null; grade_id: string; group_id: string | null }[];
  parents: { id: string; profile_id: string | null; email: string }[];
  profiles: { id: string; email: string; role: string }[];
  links: string[]; // "parentId:studentId"
};

export type PlannedParent = RosterParent & { email: string; parent_id: string | null; profile_id: string | null; newAccount: boolean; newLink: boolean };
export type PlannedRow = Omit<RosterRow, "parents"> & {
  action: "create" | "update" | "unchanged" | "error";
  /** Grade number to add to the catalog when the school has none with that number yet. */
  newGrade: number | null;
  student_id: string | null; grade_id: string | null; group_id: string | null; newGroup: string | null;
  changes: ("name" | "email" | "grade" | "group")[]; newAccount: boolean; parents: PlannedParent[];
};
export type RosterSummary = {
  rows: number; create: number; update: number; unchanged: number; errors: number;
  newParents: number; newLinks: number; newAccounts: number; newGroups: string[]; newGrades: string[];
};

export function planRoster(rows: RosterRow[], snap: Snapshot): { rows: PlannedRow[]; summary: RosterSummary } {
  const byCode = new Map(snap.students.map((s) => [s.student_code.toLowerCase(), s]));
  const parentByEmail = new Map(snap.parents.map((p) => [p.email.toLowerCase(), p]));
  const profileByEmail = new Map(snap.profiles.map((p) => [p.email.toLowerCase(), p]));
  const links = new Set(snap.links);
  const groupKey = (gradeId: string, name: string) => `${gradeId}:${name}`;
  const groups = new Map(snap.groups.map((g) => [groupKey(g.grade_id, g.name.toUpperCase()), g.id]));
  const counts = new Map<string, number>();
  for (const r of rows) if (r.code) counts.set(r.code.toLowerCase(), (counts.get(r.code.toLowerCase()) ?? 0) + 1);
  const newGroups = new Set<string>();
  const newGrades = new Set<string>();
  const newParentEmails = new Set<string>();
  let newLinks = 0;
  let newAccounts = 0;

  const planned = rows.map((r): PlannedRow => {
    const errors = [...r.errors];
    const warnings = [...r.warnings];
    if (r.code && (counts.get(r.code.toLowerCase()) ?? 0) > 1) errors.push("duplicate_code");
    const grade_id = r.gradeRaw ? resolveGrade(r.gradeRaw, snap.grades) : null;
    const newGrade = r.gradeRaw && !grade_id ? gradeNumber(r.gradeRaw) : null;
    if (r.gradeRaw && !grade_id && !newGrade) errors.push("unknown_grade");
    if (newGrade) warnings.push("new_grade");
    const existing = r.code ? byCode.get(r.code.toLowerCase()) : undefined;
    // The student's e-mail must not belong to someone else's account.
    if (r.email) {
      const owner = profileByEmail.get(r.email);
      if (owner && owner.id !== existing?.profile_id) errors.push("email_in_use");
    }
    let group_id: string | null = null;
    let newGroup: string | null = null;
    if ((grade_id || newGrade) && r.groupRaw) {
      group_id = grade_id ? groups.get(groupKey(grade_id, r.groupRaw)) ?? null : null;
      if (!group_id) {
        newGroup = `${grade_id ? snap.grades.find((x) => x.id === grade_id)!.name_es : newGradeNames(newGrade!).name_es} ${r.groupRaw}`;
        warnings.push("new_group");
      }
    }
    const parents: PlannedParent[] = [];
    for (const p of r.parents) {
      const email = p.email!;
      const prof = profileByEmail.get(email);
      const par = parentByEmail.get(email);
      if (prof && prof.role !== "parent") { errors.push("parent_email_in_use"); continue; }
      const newLink = !(par && existing && links.has(`${par.id}:${existing.id}`));
      parents.push({ ...p, email, parent_id: par?.id ?? null, profile_id: par?.profile_id ?? prof?.id ?? null, newAccount: !(par?.profile_id ?? prof?.id), newLink });
    }
    if (!r.parents.length && !warnings.includes("parent_without_email")) warnings.push("no_parents");
    const base = { ...r, errors, warnings, student_id: existing?.id ?? null, grade_id, newGrade, group_id, newGroup, parents };
    if (errors.length) return { ...base, action: "error", changes: [], newAccount: false };

    const changes: PlannedRow["changes"] = [];
    if (existing) {
      if (existing.first_name !== r.first || existing.last_name !== r.last) changes.push("name");
      if (r.email && (existing.email ?? "") !== r.email) changes.push("email");
      if (newGrade || existing.grade_id !== grade_id) changes.push("grade");
      if (r.groupRaw && (newGroup || existing.group_id !== group_id)) changes.push("group");
    }
    const newAccount = !existing?.profile_id;
    if (newGroup) newGroups.add(newGroup);
    if (newGrade) newGrades.add(newGradeNames(newGrade).name_es);
    for (const p of parents) {
      if (p.newAccount && !newParentEmails.has(p.email)) { newParentEmails.add(p.email); newAccounts++; }
      if (p.newLink) newLinks++;
    }
    if (newAccount) newAccounts++;
    const linksChange = parents.some((p) => p.newLink);
    const action = !existing ? "create" : changes.length || newAccount || linksChange ? "update" : "unchanged";
    return { ...base, action, changes, newAccount };
  });

  return {
    rows: planned,
    summary: {
      rows: planned.length,
      create: planned.filter((r) => r.action === "create").length,
      update: planned.filter((r) => r.action === "update").length,
      unchanged: planned.filter((r) => r.action === "unchanged").length,
      errors: planned.filter((r) => r.action === "error").length,
      newParents: newParentEmails.size - [...newParentEmails].filter((e) => parentByEmail.has(e)).length,
      newLinks, newAccounts, newGroups: [...newGroups], newGrades: [...newGrades],
    },
  };
}
