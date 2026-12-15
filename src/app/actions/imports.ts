"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentProfile } from "@/lib/auth/session";
import { withUser, type Tx } from "@/lib/db";
import { checkMapping, TARGET_FIELDS, type Mapping } from "@/lib/import/mapping";
import { courseKey, studentKey } from "@/lib/import/match";
import { MAX_FILE_BYTES, ParseError, parseReport } from "@/lib/import/parse";
import { validateReport } from "@/lib/import/validate";
import { getReportFile, putReportFile, reportObjectPath } from "@/lib/storage";

export type ImportResult = { ok: true; id?: string; message?: string } | { ok: false; error: string; detail?: string };

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

async function asAdmin<T>(fn: (tx: Tx, profileId: string) => Promise<T>): Promise<T | ImportResult> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") return { ok: false, error: "forbidden" };
  try {
    return await withUser(profile.id, (tx) => fn(tx, profile.id));
  } catch (e) {
    console.error("[imports]", e);
    return { ok: false, error: "unknown" };
  }
}

const refresh = () => revalidatePath("/[locale]/admin/imports", "layout");

const CONTENT_TYPE = {
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
} as const;

async function insertRows(tx: Tx, reportId: string, rows: Record<string, unknown>[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((raw, k) => ({ report_id: reportId, row_number: i + k + 1, raw: tx.json(raw as never) }));
    await tx`insert into provider_report_rows ${tx(chunk, "report_id", "row_number", "raw")}`;
  }
}

// ── Step 1 · upload ──
export async function uploadReportAction(_: unknown, form: FormData): Promise<ImportResult> {
  const p = z.object({ providerId: uuid, reportDate: date }).safeParse({ providerId: form.get("providerId"), reportDate: form.get("reportDate") });
  const file = form.get("file");
  if (!p.success || !(file instanceof File) || file.size === 0) return { ok: false, error: "invalid" };
  if (file.size > MAX_FILE_BYTES) return { ok: false, error: "tooBig" };
  const buf = new Uint8Array(await file.arrayBuffer());

  let parsed;
  try {
    parsed = await parseReport(file.name, buf);
  } catch (e) {
    return { ok: false, error: e instanceof ParseError ? e.code : "format" };
  }
  const sha = createHash("sha256").update(buf).digest("hex");
  const id = randomUUID();
  const lower = file.name.toLowerCase();
  const ext = lower.endsWith(".csv") ? "csv" : lower.endsWith(".xls") ? "xls" : "xlsx";
  const originalName = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 160);

  const r = await asAdmin(async (tx, me) => {
    const [prov] = await tx`select code from providers where id = ${p.data.providerId}`;
    if (!prov) return { ok: false as const, error: "invalid" };
    const [same] = await tx`select id from provider_reports where provider_id = ${p.data.providerId} and file_sha256 = ${sha} and status = 'committed' limit 1`;
    if (same && form.get("force") !== "1") return { ok: false as const, error: "duplicateFile", detail: same.id };
    const objectPath = reportObjectPath(prov.code, p.data.reportDate, id, ext);
    await putReportFile(objectPath, buf, CONTENT_TYPE[ext]);
    // The provider's default template (or the last mapping used) pre-fills step 2.
    const [tpl] = await tx`select mapping from column_mappings where provider_id = ${p.data.providerId} order by is_default desc, updated_at desc limit 1`;
    const usable = tpl && checkMapping(tpl.mapping as Mapping, parsed.headers).length === 0 ? tpl.mapping : null;
    await tx`insert into provider_reports (id, provider_id, report_date, uploaded_by, file_path, original_filename, status, row_count,
               headers, sheet_name, sheet_names, file_sha256, file_size, column_mapping)
             values (${id}, ${p.data.providerId}, ${p.data.reportDate}, ${me}, ${objectPath}, ${originalName}, 'uploaded', ${parsed.rows.length},
               ${parsed.headers}, ${parsed.sheetName}, ${parsed.sheetNames}, ${sha}, ${buf.byteLength}, ${usable ? tx.json(usable) : null})`;
    await insertRows(tx, id, parsed.rows);
    return { ok: true as const, id };
  });
  refresh();
  return r as ImportResult;
}

// ── Step 2 · mapping (then step 3 runs automatically) ──
export async function saveMappingAction(_: unknown, form: FormData): Promise<ImportResult> {
  const reportId = String(form.get("reportId"));
  if (!uuid.safeParse(reportId).success) return { ok: false, error: "invalid" };
  const mapping: Mapping = {};
  for (const f of TARGET_FIELDS) {
    const v = String(form.get(`map_${f}`) ?? "");
    if (v) mapping[f] = v;
  }
  mapping.date_order = form.get("date_order") === "dmy" ? "dmy" : "mdy";
  const saveTemplate = form.get("saveTemplate") === "on";

  const r = await asAdmin(async (tx) => {
    const [rep] = await tx`select r.id, r.status, r.headers, r.provider_id, p.name as provider from provider_reports r join providers p on p.id = r.provider_id where r.id = ${reportId}`;
    if (!rep || !["uploaded", "mapped", "validated"].includes(rep.status)) return { ok: false as const, error: "locked" };
    const problems = checkMapping(mapping, rep.headers);
    if (problems.length) return { ok: false as const, error: problems[0] };
    await tx`update provider_reports set column_mapping = ${tx.json(mapping)}, status = 'mapped' where id = ${reportId}`;
    if (saveTemplate) {
      await tx`update column_mappings set is_default = false where provider_id = ${rep.provider_id}`;
      await tx`insert into column_mappings (provider_id, name, mapping, is_default)
               values (${rep.provider_id}, ${"Plantilla " + rep.provider}, ${tx.json(mapping)}, true)
               on conflict (provider_id, name) do update set mapping = excluded.mapping, is_default = true, updated_at = now()`;
    }
    await validateReport(tx, reportId);
    return { ok: true as const, id: reportId };
  });
  refresh();
  return r as ImportResult;
}

export async function revalidateReportAction(reportId: string): Promise<ImportResult> {
  if (!uuid.safeParse(reportId).success) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const [rep] = await tx`select status from provider_reports where id = ${reportId}`;
    if (!rep || !["mapped", "validated"].includes(rep.status)) return { ok: false as const, error: "locked" };
    await validateReport(tx, reportId);
    return { ok: true as const };
  });
  refresh();
  return r as ImportResult;
}

/** Reads another sheet of the same workbook (before commit). The stored original file is re-parsed. */
export async function changeSheetAction(reportId: string, sheet: string): Promise<ImportResult> {
  if (!uuid.safeParse(reportId).success || !sheet || sheet.length > 100) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const [rep] = await tx`select status, file_path, original_filename, sheet_names from provider_reports where id = ${reportId} for update`;
    if (!rep || !["uploaded", "mapped", "validated"].includes(rep.status) || !rep.sheet_names.includes(sheet)) return { ok: false as const, error: "locked" };
    const buf = await getReportFile(rep.file_path);
    if (!buf) return { ok: false as const, error: "unknown" };
    let parsed;
    try {
      parsed = await parseReport(rep.file_path, buf, sheet);
    } catch (e) {
      return { ok: false as const, error: e instanceof ParseError ? e.code : "format" };
    }
    if (parsed.sheetName !== sheet) return { ok: false as const, error: "noHeader" };
    await tx`delete from provider_report_rows where report_id = ${reportId}`;
    await tx`update provider_reports set sheet_name = ${sheet}, headers = ${parsed.headers}, row_count = ${parsed.rows.length},
               column_mapping = null, status = 'uploaded', summary = '{}' where id = ${reportId}`;
    await insertRows(tx, reportId, parsed.rows);
    return { ok: true as const };
  });
  refresh();
  return r as ImportResult;
}

/** Back to step 2 (only before commit). */
export async function editMappingAction(reportId: string): Promise<ImportResult> {
  if (!uuid.safeParse(reportId).success) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const res = await tx`update provider_reports set status = 'uploaded' where id = ${reportId} and status in ('mapped','validated') returning id`;
    return res.length ? { ok: true as const } : { ok: false as const, error: "locked" };
  });
  refresh();
  return r as ImportResult;
}

// ── Step 3 · fix rows ──
/** Links the report's student/course to a record in the app and remembers it for next week's reports. */
export async function resolveRowAction(reportId: string, rowId: string, kind: "student" | "course", targetId: string): Promise<ImportResult> {
  if (![reportId, rowId, targetId].every((v) => uuid.safeParse(v).success) || !["student", "course"].includes(kind)) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const [row] = await tx`select rr.data, r.provider_id, r.status from provider_report_rows rr join provider_reports r on r.id = rr.report_id
                           where rr.id = ${rowId} and rr.report_id = ${reportId}`;
    if (!row || row.status !== "validated") return { ok: false as const, error: "locked" };
    const key = kind === "student" ? studentKey(row.data) : courseKey(row.data);
    if (!key) return { ok: false as const, error: "invalid" };
    if (kind === "course") {
      const [c] = await tx`select 1 from courses where id = ${targetId} and provider_id = ${row.provider_id}`;
      if (!c) return { ok: false as const, error: "invalid" };
    }
    await tx`insert into external_identities (provider_id, kind, external_key, student_id, course_id)
             values (${row.provider_id}, ${kind}, ${key}, ${kind === "student" ? targetId : null}, ${kind === "course" ? targetId : null})
             on conflict (provider_id, kind, external_key) do update set student_id = excluded.student_id, course_id = excluded.course_id`;
    await validateReport(tx, reportId);
    return { ok: true as const };
  });
  refresh();
  return r as ImportResult;
}

export async function ignoreRowAction(reportId: string, rowId: string, ignore: boolean): Promise<ImportResult> {
  if (![reportId, rowId].every((v) => uuid.safeParse(v).success)) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const [rep] = await tx`select status from provider_reports where id = ${reportId}`;
    if (rep?.status !== "validated") return { ok: false as const, error: "locked" };
    await tx`update provider_report_rows set match_status = ${ignore ? "ignored" : "unmatched"}, ignored_reason = ${ignore ? "manual" : null}
             where id = ${rowId} and report_id = ${reportId}`;
    await validateReport(tx, reportId);
    return { ok: true as const };
  });
  refresh();
  return r as ImportResult;
}

/** Ignores every unmatched row of the same course (e.g. USPA's orientation section "USPA_101"). */
export async function ignoreCourseRowsAction(reportId: string, rowId: string): Promise<ImportResult> {
  if (![reportId, rowId].every((v) => uuid.safeParse(v).success)) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const [rep] = await tx`select status from provider_reports where id = ${reportId}`;
    if (rep?.status !== "validated") return { ok: false as const, error: "locked" };
    await tx`update provider_report_rows x set match_status = 'ignored', ignored_reason = 'manual'
             from provider_report_rows src
             where src.id = ${rowId} and src.report_id = ${reportId} and x.report_id = ${reportId}
               and x.course_id is null and x.match_status <> 'ignored'
               and coalesce(x.data->>'course_code', '') = coalesce(src.data->>'course_code', '')
               and coalesce(x.data->>'course_name', '') = coalesce(src.data->>'course_name', '')`;
    await validateReport(tx, reportId);
    return { ok: true as const };
  });
  refresh();
  return r as ImportResult;
}

/** Forgets a saved "this provider ID / name is this student (or course)" link, e.g. one linked to the wrong person. */
export async function deleteIdentityAction(identityId: string): Promise<ImportResult> {
  if (!uuid.safeParse(identityId).success) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    await tx`delete from external_identities where id = ${identityId}`;
    // Reports still under review are matched again without that link.
    const open = await tx<{ id: string }[]>`select id from provider_reports where status = 'validated'`;
    for (const o of open) await validateReport(tx, o.id);
    return { ok: true as const };
  });
  refresh();
  return r as ImportResult;
}

export async function discardReportAction(reportId: string): Promise<ImportResult> {
  if (!uuid.safeParse(reportId).success) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const res = await tx`update provider_reports set status = 'discarded' where id = ${reportId} and status <> 'committed' and status <> 'discarded' returning id`;
    return res.length ? { ok: true as const } : { ok: false as const, error: "locked" };
  });
  refresh();
  return r as ImportResult;
}

// ── Step 4 · commit ──
export async function commitReportAction(reportId: string): Promise<ImportResult> {
  if (!uuid.safeParse(reportId).success) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx, me) => {
    const [rep] = await tx`select r.status, r.report_date::text, r.provider_id, p.name as provider from provider_reports r
                           join providers p on p.id = r.provider_id where r.id = ${reportId}`;
    if (!rep || rep.status !== "validated") return { ok: false as const, error: "locked" };
    const summary = await validateReport(tx, reportId); // the catalog may have changed since step 3
    if (summary.ready === 0) return { ok: false as const, error: "nothingReady" };

    // One record per enrollment (first ready row with a value). History is append-only; columns the
    // provider did not send stay null.
    const progress = await tx`
      insert into progress_records (enrollment_id, report_id, report_date, progress_pct, expected_pct, provider_expected_pct, grade_pct, grade_letter,
                                    last_activity_at, activities_total, activities_completed, activities_missing, course_end_date, created_by)
      select distinct on (rr.enrollment_id)
             rr.enrollment_id, ${reportId}, ${rep.report_date}::date, (rr.data->>'progress_pct')::numeric,
             expected_progress(e.start_date, e.target_end_date, ${rep.report_date}::date), (rr.data->>'provider_expected_pct')::numeric,
             (rr.data->>'grade_pct')::numeric, rr.data->>'grade_letter', (rr.data->>'last_activity')::date,
             (rr.data->>'activities_total')::int, (rr.data->>'activities_completed')::int, (rr.data->>'activities_missing')::int,
             (rr.data->>'course_end_date')::date, ${me}
      from provider_report_rows rr join enrollments e on e.id = rr.enrollment_id
      where rr.report_id = ${reportId} and rr.match_status = 'matched'
        and (rr.data ?| array['progress_pct','grade_pct','grade_letter','activities_missing'])
      order by rr.enrollment_id, (rr.data ? 'progress_pct') desc, (rr.data ? 'grade_pct') desc, rr.row_number
      returning id, enrollment_id, review_status::text`;

    // Remember how this provider names our students and courses, so next week matches by ID.
    const matchedRows = await tx`select rr.data, rr.student_id, rr.course_id from provider_report_rows rr
                                 where rr.report_id = ${reportId} and rr.match_status = 'matched'`;
    const ids = new Map<string, { kind: "student" | "course"; key: string; student_id: string | null; course_id: string | null }>();
    for (const m of matchedRows) {
      const sk = studentKey(m.data), ck = courseKey(m.data);
      if (sk?.startsWith("id:")) ids.set(`s|${sk}`, { kind: "student", key: sk, student_id: m.student_id, course_id: null });
      if (ck) ids.set(`c|${ck}`, { kind: "course", key: ck, student_id: null, course_id: m.course_id });
    }
    for (const i of ids.values()) {
      await tx`insert into external_identities (provider_id, kind, external_key, student_id, course_id)
               values (${rep.provider_id}, ${i.kind}, ${i.key}, ${i.student_id}, ${i.course_id}) on conflict do nothing`;
    }

    // Assignments only when the report has them; nothing is invented. Each report keeps its own list.
    const assignments = await tx`
      insert into assignments (enrollment_id, title, status, due_date, source, report_id, report_date, created_by)
      select distinct on (rr.enrollment_id, lower(rr.data->>'assignment_title'))
             rr.enrollment_id, rr.data->>'assignment_title',
             coalesce((rr.data->>'assignment_status')::assignment_status,
                      case when (rr.data->>'assignment_due')::date < ${rep.report_date}::date then 'overdue' else 'pending' end::assignment_status),
             (rr.data->>'assignment_due')::date, 'provider_report', ${reportId}, ${rep.report_date}::date, ${me}
      from provider_report_rows rr
      where rr.report_id = ${reportId} and rr.match_status = 'matched' and rr.data ? 'assignment_title'
      order by rr.enrollment_id, lower(rr.data->>'assignment_title'), rr.row_number
      returning id`;

    const drops = progress.filter((p) => p.review_status === "pending").length;
    const enrollmentIds = [...new Set(progress.map((p) => p.enrollment_id))];
    const [aff] = await tx`select coalesce(array_agg(distinct rr.enrollment_id), '{}') as enr, coalesce(array_agg(distinct rr.student_id), '{}') as stu
                           from provider_report_rows rr where rr.report_id = ${reportId} and rr.match_status = 'matched'`;

    // Open update requests for these students/courses are answered by this report.
    const resolved = await tx`
      update progress_update_requests set status = 'resolved', resolved_by = ${me}, resolved_at = now(),
          resolution_note = ${'report:' + rep.report_date}
      where status in ('pending','in_progress')
        and (enrollment_id = any(${aff.enr}::uuid[]) or (enrollment_id is null and student_id = any(${aff.stu}::uuid[])))
      returning requested_by, student_id, enrollment_id`;

    const final = { ...summary, committed_progress: progress.length, committed_assignments: assignments.length, pending_drops: drops, resolved_requests: resolved.length };
    await tx`update provider_reports set status = 'committed', committed_at = now(), committed_by = ${me}, summary = ${tx.json(final)}
             where id = ${reportId}`;

    const params = { provider: rep.provider, date: rep.report_date, count: enrollmentIds.length, drops };
    await tx`insert into notifications (recipient_id, type, params, link)
             select id, 'report_uploaded', ${tx.json(params)}, ${"/admin/imports/" + reportId} from profiles where role = 'admin' and is_active`;
    if (drops > 0) {
      await tx`insert into notifications (recipient_id, type, params, link)
               select id, 'progress_drop', ${tx.json(params)}, '/admin/imports#review' from profiles where role = 'admin' and is_active`;
    }
    // Requesters are notified by the database trigger on progress_update_requests.
    return { ok: true as const, id: reportId };
  });
  revalidatePath("/[locale]", "layout");
  return r as ImportResult;
}

// ── Review of progress decreases ──
export async function reviewDropAction(recordId: string, decision: "accepted" | "rejected", note: string): Promise<ImportResult> {
  if (!uuid.safeParse(recordId).success || !["accepted", "rejected"].includes(decision)) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx, me) => {
    const res = await tx`update progress_records set review_status = ${decision}, review_note = ${note.slice(0, 500) || null},
                           reviewed_by = ${me}, reviewed_at = now()
                         where id = ${recordId} and review_status = 'pending' returning id`;
    return res.length ? { ok: true as const } : { ok: false as const, error: "locked" };
  });
  revalidatePath("/[locale]", "layout");
  return r as ImportResult;
}

// ── Onboarding helpers: create what the report shows is missing ──
const COURSE_COLORS = ["#2563EB", "#7C3AED", "#0D9488", "#DB2777", "#EA580C", "#16A34A", "#0891B2", "#CA8A04", "#9333EA", "#DC2626", "#4F46E5", "#059669"];

async function enrollRows(tx: Tx, reportId: string, rowIds: string[] | null): Promise<number> {
  const [rep] = await tx`select report_date::text, status from provider_reports where id = ${reportId}`;
  if (rep?.status !== "validated") return -1;
  const [year] = await tx`select id, starts_on::text, ends_on::text from school_years where is_current`;
  const rows = await tx`select id, student_id, course_id, data from provider_report_rows
                        where report_id = ${reportId} and 'no_enrollment' = any(issues) and student_id is not null and course_id is not null
                          and (${rowIds}::uuid[] is null or id = any(${rowIds}::uuid[]))`;
  let n = 0;
  for (const r of rows) {
    // Dates come from the report when it has them; otherwise the school year.
    const start = r.data.course_start_date ?? year.starts_on;
    let end = r.data.course_end_date ?? year.ends_on;
    if (end <= start) end = year.ends_on > start ? year.ends_on : rep.report_date;
    if (end <= start) continue;
    const res = await tx`insert into enrollments (student_id, course_id, school_year_id, start_date, target_end_date)
                         values (${r.student_id}, ${r.course_id}, ${year.id}, ${start}, ${end})
                         on conflict (student_id, course_id, school_year_id) do nothing returning id`;
    n += res.length;
  }
  return n;
}

export async function enrollFromReportAction(reportId: string, rowId: string | null): Promise<ImportResult> {
  if (!uuid.safeParse(reportId).success || (rowId !== null && !uuid.safeParse(rowId).success)) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const n = await enrollRows(tx, reportId, rowId ? [rowId] : null);
    if (n < 0) return { ok: false as const, error: "locked" };
    await validateReport(tx, reportId);
    return { ok: true as const, message: String(n) };
  });
  refresh();
  return r as ImportResult;
}

/** Creates the provider courses the report names and the app does not have yet (one per distinct name/code). */
export async function createCoursesFromReportAction(reportId: string, rowId: string | null): Promise<ImportResult> {
  if (!uuid.safeParse(reportId).success || (rowId !== null && !uuid.safeParse(rowId).success)) return { ok: false, error: "invalid" };
  const r = await asAdmin(async (tx) => {
    const [rep] = await tx`select provider_id, status from provider_reports where id = ${reportId}`;
    if (rep?.status !== "validated") return { ok: false as const, error: "locked" };
    const rows = await tx`select data from provider_report_rows where report_id = ${reportId} and 'course_unmatched' = any(issues)
                          and match_status <> 'ignored' and (${rowId}::uuid is null or id = ${rowId}::uuid)`;
    const [{ n: existing }] = await tx`select count(*)::int as n from courses`;
    const seen = new Set<string>();
    let i = 0;
    for (const row of rows) {
      const key = courseKey(row.data);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const name = String(row.data.course_name ?? row.data.course_code).slice(0, 120);
      const [c] = await tx`insert into courses (provider_id, provider_course_code, name_en, name_es, color)
                           values (${rep.provider_id}, ${row.data.course_code ?? null}, ${name}, ${name}, ${COURSE_COLORS[(existing + i++) % COURSE_COLORS.length]})
                           on conflict (provider_id, name_en) do update set name_en = excluded.name_en returning id`;
      await tx`insert into external_identities (provider_id, kind, external_key, course_id) values (${rep.provider_id}, 'course', ${key}, ${c.id})
               on conflict (provider_id, kind, external_key) do update set course_id = excluded.course_id`;
    }
    await validateReport(tx, reportId);
    return { ok: true as const, message: String(seen.size) };
  });
  refresh();
  return r as ImportResult;
}
