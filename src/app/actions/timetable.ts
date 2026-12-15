"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser, type Tx } from "@/lib/db";
import { MAX_FILE_BYTES, ParseError, parseReport } from "@/lib/import/parse";
import { normText } from "@/lib/import/normalize";
import { parseAscTimetablePdf, parsePdfTable, type TimetablePage } from "@/lib/timetable/asc-pdf";
import { codeKey } from "@/lib/timetable/codes";
import { guessSubColumns, planSubstitutions, readSubRows, type PlannedSub, type SubField } from "@/lib/timetable/substitutions";
import { newGradeNames } from "@/lib/roster/roster";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const MAX_PDFS = 6;

async function admin() {
  const p = await getCurrentProfile();
  return p?.role === "admin" ? p : null;
}
function refresh() {
  revalidatePath("/[locale]/admin/schedules", "layout");
  revalidatePath("/[locale]/student", "layout");
  revalidatePath("/[locale]/parent", "layout");
  revalidatePath("/[locale]/teacher", "layout");
}
function dates(form: FormData) {
  const from = day.safeParse(form.get("from")), to = day.safeParse(form.get("to"));
  if (!from.success || !to.success || to.data < from.data) return null;
  return { from: from.data, to: to.data };
}
/** January–July is the second semester of the school year. */
const semesterOf = (from: string) => (Number(from.slice(5, 7)) <= 7 ? 2 : 1) as 1 | 2;
const isPdf = (b: Uint8Array) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46; // %PDF

// ───────────────────────── Group timetables (aSc PDF) ─────────────────────────

export type TimetablePreviewGroup = {
  file: string; page: number; title: string; grade: number | null; group: string | null; level: string | null;
  cells: TimetablePage["cells"]; periods: TimetablePage["periods"]; warnings: string[]; existing: boolean;
};
export type TimetableResult =
  | { ok: false; error: string }
  | { ok: true; stage: "preview"; groups: TimetablePreviewGroup[]; codes: { level: string; code: string; named: boolean; groups: string[] }[] }
  | { ok: true; stage: "done"; groups: number; classes: number; newCodes: number };

async function readTimetables(form: FormData) {
  const files = form.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return { error: "empty" };
  if (files.length > MAX_PDFS) return { error: "tooMany" };
  const out: { file: File; sha: string; pages: TimetablePage[] }[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) return { error: "tooBig" };
    const buf = new Uint8Array(await file.arrayBuffer());
    if (!isPdf(buf)) return { error: "notPdf" };
    try {
      const pages = await parseAscTimetablePdf(buf);
      out.push({ file, sha: createHash("sha256").update(buf).digest("hex"), pages });
    } catch (e) {
      console.error("[timetable]", e);
      return { error: "format" };
    }
  }
  if (!out.some((f) => f.pages.some((p) => p.cells.length))) return { error: "noTimetable" };
  return { files: out };
}

async function groupIndex(tx: Tx) {
  const rows = await tx<{ id: string; grade: number; name: string }[]>`
    select g.id, gr.sort_order as grade, g.name from groups g join grades gr on gr.id = g.grade_id
    join school_years y on y.id = g.school_year_id where y.is_current`;
  return new Map(rows.map((r) => [`${r.grade}|${r.name.toUpperCase()}`, r.id]));
}

export async function previewTimetableAction(form: FormData): Promise<TimetableResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  if (!dates(form)) return { ok: false, error: "dates" };
  const r = await readTimetables(form);
  if ("error" in r) return { ok: false, error: r.error! };
  return withUser(me.id, async (tx) => {
    const groups = await groupIndex(tx);
    const subjects = await tx<{ level: string; code_key: string; name: string }[]>`select level, code_key, name from school_subjects`;
    const named = new Set(subjects.filter((s) => s.name.trim()).map((s) => `${s.level}|${s.code_key}`));
    const codes = new Map<string, { level: string; code: string; named: boolean; groups: Set<string> }>();
    const list: TimetablePreviewGroup[] = [];
    for (const f of r.files) for (const p of f.pages) {
      list.push({ file: f.file.name, page: p.page, title: p.title, grade: p.grade, group: p.group, level: p.level, cells: p.cells, periods: p.periods, warnings: p.warnings,
        existing: !!(p.grade && p.group && groups.has(`${p.grade}|${p.group}`)) });
      for (const c of p.cells) {
        if (!p.level) continue;
        const k = `${p.level}|${codeKey(c.code)}`;
        const e = codes.get(k) ?? { level: p.level, code: c.code, named: named.has(k), groups: new Set<string>() };
        e.groups.add(`${p.grade}° ${p.group}`);
        codes.set(k, e);
      }
    }
    return {
      ok: true as const, stage: "preview" as const, groups: list,
      codes: [...codes.values()].map((c) => ({ ...c, groups: [...c.groups] })).sort((a, b) => Number(a.named) - Number(b.named) || a.code.localeCompare(b.code)),
    };
  });
}

/**
 * Saves the timetable of every group in the PDFs for the semester's dates. A group's earlier timetable ends the day
 * before; one that starts inside these dates is replaced.
 */
export async function commitTimetableAction(form: FormData): Promise<TimetableResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  const d = dates(form);
  if (!d) return { ok: false, error: "dates" };
  const r = await readTimetables(form);
  if ("error" in r) return { ok: false, error: r.error! };
  try {
    return await withUser(me.id, async (tx) => {
      const groups = await groupIndex(tx);
      const [year] = await tx<{ id: string }[]>`select id from school_years where is_current`;
      const grades = new Map((await tx<{ id: string; sort_order: number }[]>`select id, sort_order from grades`).map((g) => [g.sort_order, g.id]));
      const teachers = await tx<{ id: string; initials: string }[]>`select id, upper(initials) as initials from teachers where initials is not null`;
      const teacherBy = new Map(teachers.map((t) => [t.initials, t.id]));
      const known = new Set((await tx<{ k: string }[]>`select level || '|' || code_key as k from school_subjects`).map((x) => x.k));
      let nGroups = 0, nClasses = 0, newCodes = 0;
      for (const f of r.files) {
        const [imp] = await tx<{ id: string }[]>`
          insert into timetable_imports (kind, file_name, file_sha256, effective_from, effective_to, uploaded_by, summary)
          values ('group_timetable', ${f.file.name.slice(0, 200)}, ${f.sha}, ${d.from}, ${d.to}, ${me.id}, ${tx.json({ pages: f.pages.length })}) returning id`;
        for (const p of f.pages) {
          if (!p.grade || !p.group || !p.level || !p.cells.length) continue;
          let gid = groups.get(`${p.grade}|${p.group}`);
          if (!gid) {
            let gradeId = grades.get(p.grade);
            if (!gradeId) {
              const n = newGradeNames(p.grade);
              [{ id: gradeId }] = await tx<{ id: string }[]>`insert into grades (name_es, name_en, sort_order) values (${n.name_es}, ${n.name_en}, ${p.grade}) returning id`;
              grades.set(p.grade, gradeId);
            }
            [{ id: gid }] = await tx<{ id: string }[]>`insert into groups (school_year_id, grade_id, name) values (${year.id}, ${gradeId}, ${p.group}) returning id`;
            groups.set(`${p.grade}|${p.group}`, gid);
          }
          // Earlier timetable of this group: ends the day before, or is replaced if it starts within these dates.
          await tx`delete from class_sessions where group_id = ${gid} and timetable_import_id is not null and effective_from >= ${d.from}`;
          await tx`update class_sessions set effective_to = ${d.from}::date - 1
                   where group_id = ${gid} and coalesce(effective_from, '-infinity'::date) < ${d.from} and coalesce(effective_to, 'infinity'::date) >= ${d.from}`;
          for (const c of p.cells) {
            const k = codeKey(c.code);
            if (!known.has(`${p.level}|${k}`)) {
              await tx`insert into school_subjects (level, code, code_key) values (${p.level}, ${c.code}, ${k}) on conflict do nothing`;
              known.add(`${p.level}|${k}`); newCodes++;
            }
            const ini = c.teacher?.toUpperCase().trim() ?? "";
            await tx`insert into class_sessions (teacher_id, group_id, subject, subject_code, room, teacher_initials, day_of_week, starts_at, ends_at, effective_from, effective_to, timetable_import_id)
                     values (${teacherBy.get(ini) ?? null}, ${gid}, ${c.code}, ${k}, ${c.room}, ${c.teacher}, ${c.day}, ${c.starts_at}, ${c.ends_at}, ${d.from}, ${d.to}, ${imp.id})`;
            nClasses++;
          }
          nGroups++;
        }
      }
      // Subject names already known fill in the class name shown to teachers and families.
      await tx`update class_sessions cs set subject = s.name from groups g, grades gr, school_subjects s
               where cs.group_id = g.id and gr.id = g.grade_id and cs.subject_code = s.code_key and s.name <> ''
                 and s.level = case when gr.sort_order >= 10 then 'preparatoria' else 'secundaria' end and cs.effective_from = ${d.from}`;
      refresh();
      return { ok: true as const, stage: "done" as const, groups: nGroups, classes: nClasses, newCodes };
    });
  } catch (e) {
    console.error("[timetable]", e);
    return { ok: false, error: (e as { code?: string }).code === "23P01" ? "overlap" : "unknown" };
  }
}

// ───────────────────────── Subject names ─────────────────────────

export async function saveSubjectNameAction(id: string, name: string): Promise<{ ok: boolean; error?: string }> {
  const me = await admin();
  if (!me || !z.string().uuid().safeParse(id).success) return { ok: false, error: "forbidden" };
  const clean = name.trim().slice(0, 160);
  await withUser(me.id, async (tx) => {
    const [s] = await tx<{ level: string; code_key: string }[]>`update school_subjects set name = ${clean} where id = ${id} returning level, code_key`;
    if (s && clean) await syncSessionNames(tx, s.level, s.code_key, clean);
  });
  refresh();
  return { ok: true };
}

async function syncSessionNames(tx: Tx, level: string, key: string, name: string) {
  await tx`update class_sessions cs set subject = ${name} from groups g, grades gr
           where cs.group_id = g.id and gr.id = g.grade_id and cs.subject_code = ${key}
             and ${level} = case when gr.sort_order >= 10 then 'preparatoria' else 'secundaria' end`;
}

/** The filled-in "Materias_abreviaturas" Excel: Nivel · Abreviatura · Nombre completo. */
export async function importSubjectNamesAction(form: FormData): Promise<{ ok: boolean; error?: string; updated?: number; unknown?: string[] }> {
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "empty" };
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: "tooBig" };
  let sheet;
  try {
    sheet = await parseReport(file.name, new Uint8Array(await file.arrayBuffer()), null, (s) => s.headers.filter((h) => /abrev|code|c[oó]digo|nombre|name|nivel|level/i.test(h)).length);
  } catch (e) {
    return { ok: false, error: e instanceof ParseError ? e.code : "format" };
  }
  const h = (re: RegExp) => sheet.headers.find((x) => re.test(normText(x)));
  const cLevel = h(/^nivel|level/), cCode = h(/abreviatura|code|codigo|clave/), cName = h(/nombre completo|full name|nombre de la materia|^nombre$|^name$|materia/);
  if (!cCode || !cName) return { ok: false, error: "columns" };
  let updated = 0;
  const unknown: string[] = [];
  await withUser(me.id, async (tx) => {
    for (const row of sheet.rows) {
      const code = String(row[cCode] ?? "").trim(), name = String(row[cName] ?? "").trim().slice(0, 160);
      if (!code || !name) continue;
      const lv = normText(row[cLevel ?? ""] ?? "");
      const levels = lv.startsWith("sec") ? ["secundaria"] : lv.startsWith("prep") ? ["preparatoria"] : ["secundaria", "preparatoria"];
      const res = await tx<{ level: string; code_key: string }[]>`
        update school_subjects set name = ${name} where code_key = ${codeKey(code)} and level = any(${levels}) returning level, code_key`;
      if (!res.length) {
        for (const level of levels.length === 1 ? levels : []) {
          await tx`insert into school_subjects (level, code, code_key, name) values (${level}, ${code}, ${codeKey(code)}, ${name}) on conflict (level, code_key) do update set name = excluded.name`;
          updated++;
        }
        if (levels.length !== 1) unknown.push(code);
      }
      for (const s of res) { await syncSessionNames(tx, s.level, s.code_key, name); updated++; }
    }
  });
  refresh();
  return { ok: true, updated, unknown };
}

// ───────────────────────── IHS concentrado (substitutions) ─────────────────────────

export type SubPreviewRow = Omit<PlannedSub, "slots"> & { hours: number; slots: PlannedSub["slots"] };
export type SubResult =
  | { ok: false; error: string; headers?: string[] }
  | { ok: true; stage: "preview"; fileName: string; semester: 1 | 2; rows: SubPreviewRow[]; summary: { ready: number; error: number; skipped: number; hours: number } }
  | { ok: true; stage: "done"; students: number; blocks: number; conflicts: string[] };

async function planFromForm(form: FormData, profileId: string) {
  const d = dates(form);
  if (!d) return { error: "dates" } as const;
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { error: "empty" } as const;
  if (file.size > MAX_FILE_BYTES) return { error: "tooBig" } as const;
  const buf = new Uint8Array(await file.arrayBuffer());
  const isHeader = (cells: string[]) => { const g = guessSubColumns(cells); return !!g.course && !!g.replaces; };
  let headers: string[]; let rows: Record<string, unknown>[];
  try {
    if (isPdf(buf)) ({ headers, rows } = await parsePdfTable(buf, isHeader));
    else ({ headers, rows } = await parseReport(file.name, buf, null, (s) => (isHeader(s.headers) ? 10 : 0) + Math.min(s.rows.length, 5)));
  } catch (e) {
    console.error("[substitutions]", e);
    return { error: e instanceof ParseError ? e.code : "format" } as const;
  }
  const cols = guessSubColumns(headers);
  const need: SubField[] = ["course", "replaces", "grade"];
  if (need.some((f) => !cols[f]) || (!cols.full_name && !(cols.first_name && cols.last_name))) return { error: "columns", headers } as const;
  const subRows = readSubRows(rows, cols);
  if (!subRows.length) return { error: "empty" } as const;
  const semester = semesterOf(d.from);
  const ctx = await withUser(profileId, async (tx) => {
    const [students, enrollments, subjects, sessions] = await Promise.all([
      tx<{ id: string; first_name: string; last_name: string; grade: number | null; group: string | null }[]>`
        select s.id, s.first_name, s.last_name, gr.sort_order as grade, upper(g.name) as group
        from students s left join grades gr on gr.id = s.grade_id left join groups g on g.id = s.group_id where s.is_ihs_active`,
      tx<{ id: string; student_id: string; course_en: string; course_es: string }[]>`
        select e.id, e.student_id, c.name_en as course_en, c.name_es as course_es
        from enrollments e join courses c on c.id = e.course_id join school_years y on y.id = e.school_year_id
        where y.is_current and e.status = 'active'`,
      tx<{ level: string; code: string; code_key: string; name: string }[]>`select level, code, code_key, name from school_subjects`,
      tx<{ group_key: string; day: number; starts_at: string; ends_at: string; code_key: string }[]>`
        select gr.sort_order || '|' || upper(g.name) as group_key, cs.day_of_week as day,
               to_char(cs.starts_at, 'HH24:MI') as starts_at, to_char(cs.ends_at, 'HH24:MI') as ends_at, cs.subject_code as code_key
        from class_sessions cs join groups g on g.id = cs.group_id join grades gr on gr.id = g.grade_id
        where cs.subject_code is not null
          and coalesce(cs.effective_from, '-infinity'::date) <= ${d.to} and coalesce(cs.effective_to, 'infinity'::date) >= ${d.from}`,
    ]);
    return { students, enrollments, subjects, sessions };
  });
  return { d, file, sha: createHash("sha256").update(buf).digest("hex"), semester, planned: planSubstitutions(subRows, { ...ctx, semester }), noTimetable: !ctx.sessions.length };
}

export async function previewSubstitutionsAction(form: FormData): Promise<SubResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  const p = await planFromForm(form, me.id);
  if ("error" in p) return { ok: false, error: p.error!, headers: "headers" in p ? p.headers : undefined };
  if (p.noTimetable) return { ok: false, error: "noTimetable" };
  const rows = p.planned.map((r) => ({ ...r, hours: r.slots.length }));
  return {
    ok: true, stage: "preview", fileName: p.file.name, semester: p.semester, rows,
    summary: {
      ready: rows.filter((r) => r.status === "ready").length, error: rows.filter((r) => r.status === "error").length,
      skipped: rows.filter((r) => r.status === "skipped").length, hours: rows.filter((r) => r.status === "ready").reduce((n, r) => n + r.hours, 0),
    },
  };
}

/**
 * Creates the Learning Hub blocks of every ready row for the semester's dates. Blocks made by an earlier concentrado
 * for the same students and dates are replaced; blocks entered by hand are kept, and an hour that collides with
 * one of them is skipped and reported.
 */
export async function commitSubstitutionsAction(form: FormData): Promise<SubResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  const p = await planFromForm(form, me.id);
  if ("error" in p) return { ok: false, error: p.error! };
  const ready = p.planned.filter((r) => r.status === "ready" && r.enrollment_id && r.slots.length);
  if (!ready.length) return { ok: false, error: "nothingToDo" };
  try {
    return await withUser(me.id, async (tx) => {
      const [loc] = await tx<{ id: string }[]>`select id from locations order by (name ilike '%hub%') desc, name limit 1`;
      if (!loc) return { ok: false as const, error: "noLocation" };
      const [imp] = await tx<{ id: string }[]>`
        insert into timetable_imports (kind, file_name, file_sha256, effective_from, effective_to, uploaded_by, summary)
        values ('substitutions', ${p.file.name.slice(0, 200)}, ${p.sha}, ${p.d.from}, ${p.d.to}, ${me.id}, ${tx.json({ rows: p.planned.length, ready: ready.length })}) returning id`;
      const students = [...new Set(ready.map((r) => r.student_id!))];
      await tx`delete from schedule_slots where student_id = any(${students}) and timetable_import_id is not null and effective_from >= ${p.d.from}`;
      await tx`update schedule_slots set effective_to = ${p.d.from}::date - 1
               where student_id = any(${students}) and timetable_import_id is not null and effective_from < ${p.d.from}
                 and coalesce(effective_to, 'infinity'::date) >= ${p.d.from}`;
      let blocks = 0;
      const conflicts: string[] = [];
      for (const r of ready) {
        for (const s of r.slots) {
          try {
            await tx.savepoint(async (sp) => {
              await sp`insert into schedule_slots (enrollment_id, student_id, day_of_week, starts_at, ends_at, location_id, effective_from, effective_to, replaces_subject, timetable_import_id, created_by, notes)
                       values (${r.enrollment_id}, ${r.student_id}, ${s.day}, ${s.starts_at}, ${s.ends_at}, ${loc.id}, ${p.d.from}, ${p.d.to}, ${r.subject_names.join(" + ").slice(0, 200)}, ${imp.id}, ${me.id}, null)`;
            });
            blocks++;
          } catch (e) {
            if ((e as { code?: string }).code !== "23P01") throw e;
            conflicts.push(`${r.student_name} · ${r.course}`);
          }
        }
      }
      refresh();
      return { ok: true as const, stage: "done" as const, students: students.length, blocks, conflicts: [...new Set(conflicts)] };
    });
  } catch (e) {
    console.error("[substitutions]", e);
    return { ok: false, error: "unknown" };
  }
}

