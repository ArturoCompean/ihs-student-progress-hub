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
import { putReportFile, reportObjectPath } from "@/lib/storage";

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
  const ext = file.name.toLowerCase().endsWith(".csv") ? "csv" : "xlsx";
  const originalName = file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 160);

  const r = await asAdmin(async (tx, me) => {
    const [prov] = await tx`select code from providers where id = ${p.data.providerId}`;
    if (!prov) return { ok: false as const, error: "invalid" };
    const [same] = await tx`select id from provider_reports where provider_id = ${p.data.providerId} and file_sha256 = ${sha} and status = 'committed' limit 1`;
    if (same && form.get("force") !== "1") return { ok: false as const, error: "duplicateFile", detail: same.id };
    const objectPath = reportObjectPath(prov.code, p.data.reportDate, id, ext);
    await putReportFile(objectPath, buf, ext === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    // The provider's default template (or the last mapping used) pre-fills step 2.
    const [tpl] = await tx`select mapping from column_mappings where provider_id = ${p.data.providerId} order by is_default desc, updated_at desc limit 1`;
    const usable = tpl && checkMapping(tpl.mapping as Mapping, parsed.headers).length === 0 ? tpl.mapping : null;
    await tx`insert into provider_reports (id, provider_id, report_date, uploaded_by, file_path, original_filename, status, row_count,
               headers, sheet_name, file_sha256, file_size, column_mapping)
             values (${id}, ${p.data.providerId}, ${p.data.reportDate}, ${me}, ${objectPath}, ${originalName}, 'uploaded', ${parsed.rows.length},
               ${parsed.headers}, ${parsed.sheetName}, ${sha}, ${buf.byteLength}, ${usable ? tx.json(usable) : null})`;
    for (let i = 0; i < parsed.rows.length; i += 500) {
      const chunk = parsed.rows.slice(i, i + 500).map((raw, k) => ({ report_id: id, row_number: i + k + 1, raw }));
      await tx`insert into provider_report_rows ${tx(chunk.map((c) => ({ ...c, raw: tx.json(c.raw as never) })), "report_id", "row_number", "raw")}`;
    }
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

    // One progress record per enrollment (first ready row with a value). History is append-only.
    const progress = await tx`
      insert into progress_records (enrollment_id, report_id, report_date, progress_pct, expected_pct, grade_pct, grade_letter, last_activity_at, created_by)
      select distinct on (rr.enrollment_id)
             rr.enrollment_id, ${reportId}, ${rep.report_date}::date, (rr.data->>'progress_pct')::numeric,
             expected_progress(e.start_date, e.target_end_date, ${rep.report_date}::date),
             (rr.data->>'grade_pct')::numeric, rr.data->>'grade_letter', (rr.data->>'last_activity')::date, ${me}
      from provider_report_rows rr join enrollments e on e.id = rr.enrollment_id
      where rr.report_id = ${reportId} and rr.match_status = 'matched' and rr.data ? 'progress_pct'
      order by rr.enrollment_id, rr.row_number
      returning id, enrollment_id, review_status::text`;

    // Assignments only when the report has them; nothing is invented. Each report keeps its own list.
    const assignments = await tx`
      insert into assignments (enrollment_id, title, status, due_date, source, report_id, created_by)
      select distinct on (rr.enrollment_id, lower(rr.data->>'assignment_title'))
             rr.enrollment_id, rr.data->>'assignment_title',
             coalesce((rr.data->>'assignment_status')::assignment_status,
                      case when (rr.data->>'assignment_due')::date < ${rep.report_date}::date then 'overdue' else 'pending' end::assignment_status),
             (rr.data->>'assignment_due')::date, 'provider_report', ${reportId}, ${me}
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
      update progress_update_requests set status = 'resolved', resolved_by = ${me}, resolved_at = now()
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
    for (const q of resolved) {
      await tx`insert into notifications (recipient_id, type, params, link)
               values (${q.requested_by}, 'update_request_resolved', ${tx.json({ provider: rep.provider, date: rep.report_date, student_id: q.student_id })}, null)`;
    }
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
