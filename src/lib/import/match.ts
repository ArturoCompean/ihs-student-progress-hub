/** Matches normalised report rows to students, courses and enrollments. Pure: the catalog is passed in. */
import { nameKey, normText, similarity } from "./normalize";
import type { RowData, RowIssue } from "./mapping";

export type CatalogStudent = { id: string; student_code: string; email: string | null; first_name: string; last_name: string };
export type CatalogCourse = { id: string; provider_course_code: string | null; name_en: string; name_es: string };
export type CatalogEnrollment = {
  id: string; student_id: string; course_id: string; status: string; start_date: string; target_end_date: string;
  last_pct: number | null; last_date: string | null;
};
export type Catalog = {
  students: CatalogStudent[];
  courses: CatalogCourse[];                 // this provider only
  enrollments: CatalogEnrollment[];         // current school year, this provider
  studentIdentities: Map<string, string>;   // external_key → student_id
  courseIdentities: Map<string, string>;    // external_key → course_id
};

export type MatchIssue =
  | RowIssue
  | "student_unmatched" | "student_ambiguous" | "course_unmatched" | "no_enrollment" | "enrollment_inactive"
  | "duplicate" | "progress_drop" | "no_values";

/** Issues that keep a row out of the commit until fixed or ignored. */
export const BLOCKING: ReadonlySet<MatchIssue> = new Set<MatchIssue>([
  "student_unmatched", "student_ambiguous", "course_unmatched", "no_enrollment", "duplicate",
  "progress_invalid", "progress_out_of_range", "no_student_key", "no_course_key",
]);

export type MatchedRow = {
  student_id: string | null;
  course_id: string | null;
  enrollment_id: string | null;
  issues: MatchIssue[];
  /** Best guesses shown to the admin for unmatched rows. */
  suggestion?: { student_id?: string; course_id?: string };
};

/** Identity keys stored in external_identities, so a manual decision is remembered for next week. */
export function studentKey(d: RowData): string | null {
  if (d.student_external_id) return `id:${normText(d.student_external_id)}`;
  if (d.student_email) return `email:${d.student_email.toLowerCase()}`;
  if (d.student_name) return `name:${nameKey(d.student_name)}`;
  return null;
}
export function courseKey(d: RowData): string | null {
  if (d.course_code) return `code:${normText(d.course_code)}`;
  if (d.course_name) return `name:${normText(d.course_name)}`;
  return null;
}

/**
 * Course name without provider decorations: leading code ("SCI403BD Physics"), version ("(v2)") and
 * semester letter ("Algebra I A", "English 9A" stays as is when the letter is glued to a number).
 */
export function courseCore(v: string): string {
  return normText(
    v.replace(/\(v\d+\)/gi, " ")
      .replace(/^[A-Z]{2,5}\d{2,4}[A-Z0-9]*\s+/, "")
      .replace(/\s+[AB]\s*$/i, " "),
  );
}

/**
 * Semester part of a course ("A" or "B"), e.g. Keystone's MTH307ADE2 / MA307BYNA01 or a name ending in "A",
 * "Part B" or "Semester A". Parts A and B are two different courses and must never be merged.
 */
export function coursePart(...values: (string | null | undefined)[]): "A" | "B" | "" {
  for (const raw of values) {
    const v = String(raw ?? "").trim();
    if (!v) continue;
    const code = v.match(/^[A-Z]{2,5}\d{2,4}([AB])(?=[A-Z0-9]|\s|$)/i);
    if (code) return code[1].toUpperCase() as "A" | "B";
    const word = v.match(/(?:^|\s|\()(?:part|parte|sem(?:ester|estre)?\.?)\s*([AB])\b/i) ?? v.match(/\s([AB])\)?\s*$/i);
    if (word) return word[1].toUpperCase() as "A" | "B";
  }
  return "";
}
const partKey = (core: string, part: string) => `${core}|${part}`;

export function matchRows(rows: { data: RowData; issues: RowIssue[] }[], cat: Catalog, ignored: Set<number> = new Set()): MatchedRow[] {
  const byCode = new Map(cat.students.map((s) => [normText(s.student_code), s.id]));
  const byEmail = new Map(cat.students.filter((s) => s.email).map((s) => [s.email!.toLowerCase(), s.id]));
  const byName = new Map<string, string[]>();
  for (const s of cat.students) {
    const k = nameKey(`${s.first_name} ${s.last_name}`);
    byName.set(k, [...(byName.get(k) ?? []), s.id]);
  }
  const courseByCode = new Map(cat.courses.filter((c) => c.provider_course_code).map((c) => [normText(c.provider_course_code!), c.id]));
  const courseByName = new Map<string, string>();
  const courseByCore = new Map<string, string>();
  for (const c of cat.courses) {
    courseByName.set(normText(c.name_en), c.id); courseByName.set(normText(c.name_es), c.id);
    const part = coursePart(c.provider_course_code, c.name_en, c.name_es);
    courseByCore.set(partKey(courseCore(c.name_en), part), c.id); courseByCore.set(partKey(courseCore(c.name_es), part), c.id);
  }
  const enr = new Map(cat.enrollments.map((e) => [`${e.student_id}|${e.course_id}`, e]));
  // Students who already have their own ID with this provider are never suggested for a different ID.
  const linked = new Set([...cat.studentIdentities].filter(([k]) => k.startsWith("id:")).map(([, v]) => v));

  const out: MatchedRow[] = rows.map(({ data: d, issues }) => {
    const r: MatchedRow = { student_id: null, course_id: null, enrollment_id: null, issues: [...issues] };
    if (issues.includes("empty_row")) return r;

    // Student: remembered identity → school code → email → exact name.
    const sk = studentKey(d);
    let sid = sk ? cat.studentIdentities.get(sk) : undefined;
    if (!sid && d.student_external_id) sid = byCode.get(normText(d.student_external_id));
    if (!sid && d.student_email) sid = byEmail.get(d.student_email);
    if (!sid && d.student_name) {
      const hits = byName.get(nameKey(d.student_name)) ?? [];
      if (hits.length === 1) sid = hits[0];
      else if (hits.length > 1) r.issues.push("student_ambiguous");
    }
    if (sid) r.student_id = sid;
    else if (sk && !r.issues.includes("student_ambiguous")) {
      r.issues.push("student_unmatched");
      const label = d.student_name ?? d.student_email?.split("@")[0].replace(/[._]/g, " ") ?? d.student_external_id ?? "";
      const pool = d.student_external_id ? cat.students.filter((s) => !linked.has(s.id)) : cat.students;
      const best = suggestStudent(label, pool);
      if (best) r.suggestion = { ...r.suggestion, student_id: best.id };
    }

    // Course (within this provider): remembered identity → provider code → name (EN or ES).
    const ck = courseKey(d);
    let cid = ck ? cat.courseIdentities.get(ck) : undefined;
    if (!cid && d.course_code) cid = courseByCode.get(normText(d.course_code));
    const part = coursePart(d.course_code, d.course_name);
    if (!cid && d.course_name) cid = courseByName.get(normText(d.course_name)) ?? courseByCore.get(partKey(courseCore(d.course_name), part))
      // A course created without a part (e.g. "Algebra II") still takes "Algebra II A"; never the other part's course.
      ?? courseByCore.get(partKey(courseCore(d.course_name), ""));
    if (cid) r.course_id = cid;
    else if (ck) {
      r.issues.push("course_unmatched");
      const label = courseCore(d.course_name ?? d.course_code ?? "");
      const pool = cat.courses.filter((c) => { const p = coursePart(c.provider_course_code, c.name_en, c.name_es); return !part || !p || p === part; });
      const best = bestOf(pool, (c) => Math.max(similarity(label, courseCore(c.name_en)), similarity(label, courseCore(c.name_es))), 0.75);
      if (best) r.suggestion = { ...r.suggestion, course_id: best.id };
    }

    if (r.student_id && r.course_id) {
      const e = enr.get(`${r.student_id}|${r.course_id}`);
      if (!e) r.issues.push("no_enrollment");
      else {
        r.enrollment_id = e.id;
        if (e.status !== "active") r.issues.push("enrollment_inactive");
        if (d.progress_pct !== undefined && e.last_pct !== null && d.progress_pct < e.last_pct) r.issues.push("progress_drop");
      }
    }
    // A row with nothing to save (e.g. an orientation course without grade) is skipped, whatever else is wrong.
    if (!hasValues(d)) return { student_id: r.student_id, course_id: r.course_id, enrollment_id: r.enrollment_id, issues: ["no_values"] };
    return r;
  });

  // Duplicates: the same enrollment with two different progress values. Identical repeats are harmless
  // (e.g. one row per missing assignment repeating the course progress).
  const seen = new Map<string, number[]>();
  out.forEach((r, i) => {
    if (r.enrollment_id && rows[i].data.progress_pct !== undefined && !ignored.has(i)) {
      seen.set(r.enrollment_id, [...(seen.get(r.enrollment_id) ?? []), i]);
    }
  });
  for (const idx of seen.values()) {
    const values = new Set(idx.map((i) => rows[i].data.progress_pct));
    if (values.size > 1) for (const i of idx) out[i].issues.push("duplicate");
  }
  for (const r of out) r.issues = [...new Set(r.issues)];
  return out;
}

/**
 * A suggestion only when one student clearly fits: every word of one name is (the start of) a word of the
 * other ("Kers, Me" → "Mercedes Kerschner"; "Rainer Anthony Vallone" → "Rainer Vallone"). Otherwise none,
 * so a wrong person is never pre-selected.
 */
export function suggestStudent<T extends { id: string; first_name: string; last_name: string }>(label: string, students: T[]): T | null {
  const words = (v: string) => normText(v.replace(/[,.]/g, " ")).split(" ").filter((w) => w.length > 0);
  const a = words(label);
  if (!a.length) return null;
  const covers = (x: string[], y: string[]) => x.every((w) => y.some((v) => v === w || (w.length >= 2 && v.startsWith(w))));
  const hits = students.filter((s) => {
    const b = words(`${s.first_name} ${s.last_name}`);
    return covers(a, b) || covers(b, a);
  });
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return null;
  return bestOf(students, (s) => Math.max(similarity(label, `${s.first_name} ${s.last_name}`), similarity(label, `${s.last_name} ${s.first_name}`)), 0.85);
}

function bestOf<T extends { id: string }>(items: T[], score: (t: T) => number, min = 0.55): T | null {
  let best: T | null = null, top = min;
  for (const it of items) {
    const s = score(it);
    if (s > top) { top = s; best = it; }
  }
  return best;
}

/** Active enrollments of the provider that the report does not mention at all. */
export function missingEnrollments(matched: MatchedRow[], cat: Catalog, ignored: Set<number> = new Set()): CatalogEnrollment[] {
  const present = new Set(matched.filter((_, i) => !ignored.has(i)).map((r) => r.enrollment_id).filter(Boolean));
  return cat.enrollments.filter((e) => e.status === "active" && !present.has(e.id));
}

export const isBlocked = (issues: string[]) => issues.some((i) => BLOCKING.has(i as MatchIssue));

/** True when the row carries something worth saving. Rows without values are skipped, never invented. */
export const hasValues = (d: RowData) =>
  d.progress_pct !== undefined || d.grade_pct !== undefined || d.grade_letter !== undefined ||
  d.activities_missing !== undefined || d.assignment_title !== undefined;
