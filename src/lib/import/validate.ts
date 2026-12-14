import "server-only";
import type { Tx } from "@/lib/db";
import { applyMapping, type Mapping } from "./mapping";
import { isBlocked, matchRows, missingEnrollments, type Catalog } from "./match";

export type ReportSummary = {
  total: number; ready: number; blocked: number; ignored: number; warnings: number; drops: number;
  missing: { student: string; course: string; student_id: string }[];
  duplicateOf?: string | null;
  committed_progress?: number; committed_assignments?: number; pending_drops?: number; resolved_requests?: number;
};

export async function loadCatalog(tx: Tx, providerId: string, reportDate: string): Promise<Catalog> {
  const [students, courses, enrollments, ids] = await Promise.all([
    tx`select id, student_code, email, first_name, last_name from students where is_ihs_active`,
    tx`select id, provider_course_code, name_en, name_es from courses where provider_id = ${providerId}`,
    tx`select e.id, e.student_id, e.course_id, e.status::text, e.start_date::text, e.target_end_date::text,
              lp.progress_pct as last_pct, lp.report_date::text as last_date
       from enrollments e
       join courses c on c.id = e.course_id and c.provider_id = ${providerId}
       join school_years y on y.id = e.school_year_id and y.is_current
       left join lateral (
         select p.progress_pct, p.report_date from progress_records p
         where p.enrollment_id = e.id and p.review_status in ('none','accepted') and p.report_date <= ${reportDate}::date
         order by p.report_date desc, p.created_at desc limit 1) lp on true`,
    tx`select kind::text, external_key, student_id, course_id from external_identities where provider_id = ${providerId}`,
  ]);
  return {
    students: students as unknown as Catalog["students"],
    courses: courses as unknown as Catalog["courses"],
    enrollments: enrollments as unknown as Catalog["enrollments"],
    studentIdentities: new Map(ids.filter((i) => i.kind === "student").map((i) => [i.external_key, i.student_id])),
    courseIdentities: new Map(ids.filter((i) => i.kind === "course").map((i) => [i.external_key, i.course_id])),
  };
}

/** Re-runs mapping + matching for every row of a non-final report and stores the result. */
export async function validateReport(tx: Tx, reportId: string): Promise<ReportSummary> {
  const [rep] = await tx`select id, provider_id, report_date::text, column_mapping, file_sha256, status from provider_reports where id = ${reportId} for update`;
  if (!rep || !rep.column_mapping) throw new Error("not mapped");
  const rows = await tx`select id, row_number, raw, match_status::text, ignored_reason from provider_report_rows where report_id = ${reportId} order by row_number`;
  const mapping = rep.column_mapping as Mapping;
  const applied = applyMapping(rows.map((r) => r.raw as Record<string, unknown>), mapping);
  const cat = await loadCatalog(tx, rep.provider_id, rep.report_date);
  // Only the admin's own "ignore" survives a re-validation; rows without data are re-evaluated each time.
  const ignored = new Set(rows.map((r, i) => (r.match_status === "ignored" && r.ignored_reason === "manual" ? i : -1)).filter((i) => i >= 0));
  const matched = matchRows(applied, cat, ignored);

  const updates = rows.map((r, i) => {
    const m = matched[i];
    const empty = m.issues.length === 1 && m.issues[0] === "no_values";
    const status = ignored.has(i) || empty ? "ignored" : m.issues.includes("student_ambiguous") ? "ambiguous" : isBlocked(m.issues) ? "unmatched" : "matched";
    return {
      id: r.id, student_id: m.student_id, course_id: m.course_id, enrollment_id: m.enrollment_id, match_status: status,
      ignored_reason: ignored.has(i) ? "manual" : empty ? "no_values" : null,
      issues: m.issues, data: { ...applied[i].data, ...(m.suggestion ? { _suggest: m.suggestion } : {}) },
    };
  });
  for (let i = 0; i < updates.length; i += 500) {
    const chunk = tx.json(updates.slice(i, i + 500) as never);
    await tx`update provider_report_rows r set student_id = x.student_id, course_id = x.course_id, enrollment_id = x.enrollment_id,
               match_status = x.match_status::match_status, issues = x.issues, data = x.data, ignored_reason = x.ignored_reason
             from jsonb_to_recordset(${chunk}) as x(id uuid, student_id uuid, course_id uuid, enrollment_id uuid,
               match_status text, issues text[], data jsonb, ignored_reason text)
             where r.id = x.id`;
  }

  const missing = missingEnrollments(matched, cat, new Set(updates.map((u, i) => (u.match_status === "ignored" ? i : -1)).filter((i) => i >= 0)));
  const names = missing.length
    ? await tx`select e.id, s.id as student_id, s.first_name || ' ' || s.last_name as student, c.name_es as course
               from enrollments e join students s on s.id = e.student_id join courses c on c.id = e.course_id
               where e.id = any(${missing.map((m) => m.id)}::uuid[]) order by s.last_name, c.name_es`
    : [];
  const [dup] = rep.file_sha256
    ? await tx`select id from provider_reports where provider_id = ${rep.provider_id} and file_sha256 = ${rep.file_sha256}
               and id <> ${reportId} and status = 'committed' limit 1`
    : [];
  const live = updates.filter((u) => u.match_status !== "ignored");
  const summary: ReportSummary = {
    total: rows.length,
    ready: live.filter((u) => u.match_status === "matched").length,
    blocked: live.filter((u) => u.match_status !== "matched").length,
    ignored: rows.length - live.length,
    warnings: live.filter((u) => u.match_status === "matched" && u.issues.length > 0).length,
    drops: live.filter((u) => u.issues.includes("progress_drop")).length,
    missing: names.slice(0, 300).map((n) => ({ student: n.student, course: n.course, student_id: n.student_id })),
    duplicateOf: dup?.id ?? null,
  };
  await tx`update provider_reports set status = 'validated', summary = ${tx.json(summary)},
             matched_count = ${summary.ready}, unmatched_count = ${summary.blocked}
           where id = ${reportId}`;
  return summary;
}
