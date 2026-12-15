"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser, type Tx } from "@/lib/db";
import { MAX_FILE_BYTES, ParseError, parseReport } from "@/lib/import/parse";
import { createAuthUser, deleteAuthUsers, flagTemporaryPassword, generateTempPassword, setAuthPassword, studentLoginEmail } from "@/lib/auth/accounts";
import {
  checkRosterColumns, guessRosterColumns, newGradeNames, planRoster, readRosterRows, rosterSheetScore,
  type PlannedRow, type RosterColumns, type RosterProblem, type RosterSummary, type Snapshot,
} from "@/lib/roster/roster";

/** One printed access card. The password exists only in this response; it is stored hashed. */
export type Credential = { kind: "student" | "parent"; name: string; login: string; password: string; detail: string };

export type PreviewRow = Pick<PlannedRow, "row" | "code" | "first" | "last" | "email" | "groupRaw" | "action" | "changes" | "errors" | "warnings" | "newAccount" | "newGroup" | "newGrade"> & {
  grade: string | null; parents: { email: string; name: string; newAccount: boolean; newLink: boolean }[];
};
export type RosterResult =
  | { ok: false; error: string; problems?: RosterProblem[]; headers?: string[] }
  | { ok: true; stage: "preview"; fileName: string; sheet: string | null; columns: RosterColumns; summary: RosterSummary; rows: PreviewRow[] }
  | { ok: true; stage: "done"; summary: RosterSummary; credentials: Credential[]; skipped: string[] };

async function admin() {
  const p = await getCurrentProfile();
  return p?.role === "admin" ? p : null;
}

async function snapshot(tx: Tx): Promise<Snapshot> {
  const [grades, groups, students, parents, profiles, links] = await Promise.all([
    tx<Snapshot["grades"]>`select id, name_es, name_en, sort_order from grades order by sort_order`,
    tx<Snapshot["groups"]>`select g.id, g.grade_id, g.name from groups g join school_years y on y.id = g.school_year_id where y.is_current`,
    tx<Snapshot["students"]>`select id, profile_id, student_code, first_name, last_name, email, grade_id, group_id from students`,
    tx<Snapshot["parents"]>`select id, profile_id, lower(email) as email from parents`,
    tx<Snapshot["profiles"]>`select id, lower(email) as email, role::text from profiles`,
    tx<{ k: string }[]>`select parent_id || ':' || student_id as k from parent_students`,
  ]);
  return { grades, groups, students, parents, profiles, links: links.map((l) => l.k) };
}

async function readFile(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "empty" as const };
  if (file.size > MAX_FILE_BYTES) return { error: "tooBig" as const };
  const buf = new Uint8Array(await file.arrayBuffer());
  try {
    const sheet = await parseReport(file.name, buf, null, rosterSheetScore);
    return { file, buf, sheet };
  } catch (e) {
    return { error: (e instanceof ParseError ? e.code : "format") as string };
  }
}

async function plan(form: FormData, profileId: string) {
  const f = await readFile(form);
  if ("error" in f) return { ok: false as const, error: f.error! };
  const columns = guessRosterColumns(f.sheet.headers);
  const problems = checkRosterColumns(columns);
  if (problems.length) return { ok: false as const, error: "columns", problems, headers: f.sheet.headers };
  const snap = await withUser(profileId, snapshot);
  const rows = readRosterRows(f.sheet.rows, columns);
  if (!rows.length) return { ok: false as const, error: "empty" };
  return { ok: true as const, f, columns, snap, ...planRoster(rows, snap) };
}

/** Step 1: read the file and show what would be created or updated. Nothing is saved. */
export async function previewRosterAction(form: FormData): Promise<RosterResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  const p = await plan(form, me.id);
  if (!p.ok) return p;
  const gradeName = new Map(p.snap.grades.map((g) => [g.id, g.name_es]));
  return {
    ok: true, stage: "preview", fileName: p.f.file.name, sheet: p.f.sheet.sheetName, columns: p.columns, summary: p.summary,
    rows: p.rows.map((r) => ({
      row: r.row, code: r.code, first: r.first, last: r.last, email: r.email, groupRaw: r.groupRaw, action: r.action, changes: r.changes,
      errors: r.errors, warnings: r.warnings, newAccount: r.newAccount, newGroup: r.newGroup, newGrade: r.newGrade, grade: r.grade_id ? gradeName.get(r.grade_id) ?? null : r.newGrade ? newGradeNames(r.newGrade).name_es : r.gradeRaw || null,
      parents: r.parents.map((x) => ({ email: x.email, name: `${x.first} ${x.last}`.trim(), newAccount: x.newAccount, newLink: x.newLink })),
    })),
  };
}

/**
 * Step 2: apply the plan (rows with errors are skipped). Creates groups, students, parents, parent–child links and
 * sign-in accounts with temporary passwords, which are returned once for printing.
 */
export async function commitRosterAction(form: FormData): Promise<RosterResult> {
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  const p = await plan(form, me.id);
  if (!p.ok) return p;
  const rows = p.rows.filter((r) => r.action !== "error");
  if (!rows.length) return { ok: false, error: "nothingToDo" };
  const gradeName = new Map(p.snap.grades.map((g) => [g.id, g.name_es]));
  const gradeLabel = (r: PlannedRow) => (r.grade_id ? gradeName.get(r.grade_id) : r.newGrade ? newGradeNames(r.newGrade).name_es : "") ?? "";
  const takenEmails = new Set(p.snap.profiles.map((x) => x.email));

  // 1. Sign-in accounts (outside the database transaction: Supabase Auth is a separate service).
  const created: string[] = [];
  const credentials: Credential[] = [];
  const skipped: string[] = [];
  const studentAccount = new Map<number, { id: string; login: string; email: string }>();
  const parentAccount = new Map<string, { id: string }>();
  try {
    for (const r of rows) {
      if (!r.newAccount) continue;
      const name = `${r.first} ${r.last}`;
      const email = r.email && !takenEmails.has(r.email) ? r.email : studentLoginEmail(r.code);
      const password = generateTempPassword();
      let id: string;
      try {
        id = await createAuthUser(email, password, name);
      } catch (e) {
        if ((e as Error).message !== "email_taken") throw e;
        skipped.push(`${r.code} · ${name}`);
        continue;
      }
      created.push(id);
      takenEmails.add(email);
      studentAccount.set(r.row, { id, login: r.code, email });
      credentials.push({ kind: "student", name, login: r.code, password, detail: `${gradeLabel(r)} ${r.groupRaw ?? ""}`.trim() });
    }
    for (const r of rows) {
      for (const par of r.parents) {
        if (!par.newAccount || parentAccount.has(par.email)) continue;
        const name = `${par.first} ${par.last}`.trim();
        const password = generateTempPassword();
        let id: string;
        try {
          id = await createAuthUser(par.email, password, name);
        } catch (e) {
          if ((e as Error).message !== "email_taken") throw e;
          skipped.push(`${par.email}`);
          continue;
        }
        created.push(id);
        parentAccount.set(par.email, { id });
        credentials.push({ kind: "parent", name, login: par.email, password, detail: "" });
      }
    }

    // 2. School records, all or nothing, as the admin (RLS + audit triggers apply).
    await withUser(me.id, async (tx) => {
      const [year] = await tx<{ id: string }[]>`select id from school_years where is_current`;
      const groupIds = new Map(p.snap.groups.map((g) => [`${g.grade_id}:${g.name.toUpperCase()}`, g.id]));
      const groupFor = async (gradeId: string, name: string | null) => {
        if (!name) return null;
        const k = `${gradeId}:${name}`;
        if (!groupIds.has(k)) {
          const [g] = await tx<{ id: string }[]>`insert into groups (school_year_id, grade_id, name) values (${year.id}, ${gradeId}, ${name})
            on conflict (school_year_id, grade_id, name) do update set name = excluded.name returning id`;
          groupIds.set(k, g.id);
        }
        return groupIds.get(k)!;
      };
      // Grades the catalog does not have yet (e.g. 8th grade).
      const gradeIds = new Map<number, string>();
      for (const n of [...new Set(rows.map((r) => r.newGrade).filter((n): n is number => n !== null))]) {
        const names = newGradeNames(n);
        const [g] = await tx<{ id: string }[]>`insert into grades (name_es, name_en, sort_order) values (${names.name_es}, ${names.name_en}, ${n})
          on conflict (sort_order) do update set sort_order = excluded.sort_order returning id`;
        gradeIds.set(n, g.id);
      }
      for (const r of rows) if (!r.grade_id && r.newGrade) r.grade_id = gradeIds.get(r.newGrade)!;
      const profilesToInsert = (role: "student" | "parent", id: string, name: string, email: string) => tx`
        insert into profiles (id, role, full_name, email, preferred_locale, must_change_password) values (${id}, ${role}, ${name}, ${email}, 'es', true)`;
      const studentIds = new Map<number, string>();
      for (const r of rows) {
        const groupId = await groupFor(r.grade_id!, r.groupRaw);
        const acct = studentAccount.get(r.row);
        if (acct) await profilesToInsert("student", acct.id, `${r.first} ${r.last}`, acct.email);
        if (r.student_id) {
          await tx`update students set first_name = ${r.first}, last_name = ${r.last}, email = coalesce(${r.email}, email), grade_id = ${r.grade_id},
                     group_id = coalesce(${groupId}, group_id), profile_id = coalesce(profile_id, ${acct?.id ?? null}), updated_at = now()
                   where id = ${r.student_id}`;
          studentIds.set(r.row, r.student_id);
        } else {
          const [s] = await tx<{ id: string }[]>`
            insert into students (profile_id, student_code, first_name, last_name, email, grade_id, group_id, ihs_joined_on)
            values (${acct?.id ?? null}, ${r.code}, ${r.first}, ${r.last}, ${r.email}, ${r.grade_id}, ${groupId}, current_date) returning id`;
          studentIds.set(r.row, s.id);
        }
        if (acct) await tx`insert into account_events (profile_id, event, actor_id) values (${acct.id}, 'created', ${me.id})`;
      }
      const parentIds = new Map<string, string>();
      for (const r of rows) {
        for (const par of r.parents) {
          let pid = par.parent_id ?? parentIds.get(par.email);
          const acct = parentAccount.get(par.email);
          if (acct && !parentIds.has(par.email)) {
            await profilesToInsert("parent", acct.id, `${par.first} ${par.last}`.trim(), par.email);
            await tx`insert into account_events (profile_id, event, actor_id) values (${acct.id}, 'created', ${me.id})`;
          }
          if (!pid) {
            const [x] = await tx<{ id: string }[]>`
              insert into parents (profile_id, first_name, last_name, email, phone)
              values (${acct?.id ?? par.profile_id}, ${par.first}, ${par.last || "—"}, ${par.email}, ${par.phone}) returning id`;
            pid = x.id;
          } else if (acct) {
            await tx`update parents set profile_id = coalesce(profile_id, ${acct.id}) where id = ${pid}`;
          }
          parentIds.set(par.email, pid);
          await tx`insert into parent_students (parent_id, student_id, relationship) values (${pid}, ${studentIds.get(r.row)!}, ${par.relationship})
                   on conflict (parent_id, student_id) do nothing`;
        }
      }
      // Who each parent's card is for.
      for (const c of credentials) {
        if (c.kind !== "parent") continue;
        const kids = rows.filter((r) => r.parents.some((x) => x.email === c.login)).map((r) => r.first);
        c.detail = kids.join(", ");
      }
      await tx`insert into roster_imports (file_name, file_sha256, uploaded_by, summary)
               values (${p.f.file.name.slice(0, 200)}, ${createHash("sha256").update(p.f.buf).digest("hex")}, ${me.id},
                       ${tx.json({ ...p.summary, accountsCreated: credentials.length, skipped: skipped.length })})`;
    });
    await flagTemporaryPassword(created);
  } catch (e) {
    console.error("[roster]", e);
    await deleteAuthUsers(created);
    return { ok: false, error: "failed" };
  }
  revalidatePath("/[locale]/admin", "layout");
  return { ok: true, stage: "done", summary: p.summary, credentials, skipped };
}

/** Issues a new temporary password for a student or parent (lost password, or first card never printed). */
export async function resetPasswordAction(profileId: string): Promise<{ ok: true; credential: Credential } | { ok: false; error: string }> {
  if (!z.string().uuid().safeParse(profileId).success) return { ok: false, error: "invalid" };
  const me = await admin();
  if (!me) return { ok: false, error: "forbidden" };
  const target = await withUser(me.id, async (tx) => {
    const [row] = await tx<{ role: string; full_name: string; email: string; code: string | null; kids: string | null; grade: string | null }[]>`
      select p.role::text, p.full_name, p.email, s.student_code as code,
             (select string_agg(st.first_name, ', ' order by st.first_name) from parents pa join parent_students ps on ps.parent_id = pa.id
                join students st on st.id = ps.student_id where pa.profile_id = p.id) as kids,
             (select g.name_es || coalesce(' ' || gr.name, '') from grades g left join groups gr on gr.id = s.group_id where g.id = s.grade_id) as grade
      from profiles p left join students s on s.profile_id = p.id where p.id = ${profileId}`;
    return row;
  });
  if (!target || (target.role !== "student" && target.role !== "parent")) return { ok: false, error: "forbidden" };
  const password = generateTempPassword();
  try {
    await setAuthPassword(profileId, password);
    await flagTemporaryPassword([profileId]);
    await withUser(me.id, (tx) => tx`insert into account_events (profile_id, event, actor_id) values (${profileId}, 'temp_password_issued', ${me.id})`);
  } catch (e) {
    console.error("[reset]", e);
    return { ok: false, error: "failed" };
  }
  revalidatePath("/[locale]/admin/students/[id]", "page");
  return {
    ok: true,
    credential: target.role === "student"
      ? { kind: "student", name: target.full_name, login: target.code ?? target.email, password, detail: target.grade ?? "" }
      : { kind: "parent", name: target.full_name, login: target.email, password, detail: target.kids ?? "" },
  };
}
