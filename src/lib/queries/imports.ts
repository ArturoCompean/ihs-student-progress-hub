import "server-only";
import { withUser } from "@/lib/db";
import type { Mapping } from "@/lib/import/mapping";
import type { ReportSummary } from "@/lib/import/validate";

export type ReportListItem = {
  id: string; provider: string; provider_code: string; color: string; report_date: string; original_filename: string;
  status: "uploaded" | "mapped" | "validated" | "committed" | "discarded"; row_count: number; matched_count: number; unmatched_count: number;
  uploaded_at: string; uploaded_by: string | null; committed_at: string | null; summary: Partial<ReportSummary>;
  progress_count?: number; pending_drops?: number;
};

export async function getImportsHome(userId: string, locale: "es" | "en") {
  return withUser(userId, async (tx) => {
    const providers = await tx<{ id: string; name: string; code: string; color: string; last_date: string | null; template: boolean }[]>`
      select p.id, p.name, p.code, p.color,
             (select max(report_date)::text from provider_reports r where r.provider_id = p.id and r.status = 'committed') as last_date,
             exists (select 1 from column_mappings m where m.provider_id = p.id) as template
      from providers p order by p.name`;
    const reports = await tx<ReportListItem[]>`
      select r.id, p.name as provider, p.code as provider_code, p.color, r.report_date::text, r.original_filename, r.status::text as status,
             r.row_count, r.matched_count, r.unmatched_count, r.uploaded_at::text, r.committed_at::text, r.summary,
             u.full_name as uploaded_by,
             (select count(*)::int from progress_records q where q.report_id = r.id) as progress_count,
             (select count(*)::int from progress_records q where q.report_id = r.id and q.review_status = 'pending') as pending_drops
      from provider_reports r join providers p on p.id = r.provider_id left join profiles u on u.id = r.uploaded_by
      order by r.uploaded_at desc limit 100`;
    const col = locale === "en" ? "name_en" : "name_es";
    const drops = await tx<{ id: string; student_id: string; student: string; course: string; color: string; provider: string;
      report_date: string; progress_pct: number; previous_pct: number | null; previous_date: string | null; report_id: string | null }[]>`
      select p.id, s.id as student_id, s.first_name || ' ' || s.last_name as student, c.${tx(col)} as course, c.color, pv.short_name as provider,
             p.report_date::text, p.progress_pct, prev.progress_pct as previous_pct, prev.report_date::text as previous_date, p.report_id
      from progress_records p
      join enrollments e on e.id = p.enrollment_id join students s on s.id = e.student_id
      join courses c on c.id = e.course_id join providers pv on pv.id = c.provider_id
      left join lateral (
        select q.progress_pct, q.report_date from progress_records q
        where q.enrollment_id = p.enrollment_id and q.review_status in ('none','accepted') and q.id <> p.id
          and (q.report_date, q.created_at) < (p.report_date, p.created_at)
        order by q.report_date desc, q.created_at desc limit 1) prev on true
      where p.review_status = 'pending'
      order by p.report_date desc, s.last_name`;
    return { providers, reports, drops };
  });
}

export type ReportRow = {
  id: string; row_number: number; raw: Record<string, unknown>; data: Record<string, unknown> & { _suggest?: { student_id?: string; course_id?: string } };
  match_status: "matched" | "unmatched" | "ambiguous" | "ignored"; issues: string[]; ignored_reason: string | null;
  student: string | null; student_id: string | null; course: string | null; course_id: string | null; course_color: string | null; enrollment_id: string | null;
  last_pct: number | null;
};

export async function getImportDetail(userId: string, id: string, locale: "es" | "en") {
  return withUser(userId, async (tx) => {
    const [report] = await tx<(ReportListItem & { provider_id: string; headers: string[]; column_mapping: Mapping | null; sheet_name: string | null; sheet_names: string[];
      file_size: number | null; committed_by: string | null })[]>`
      select r.id, r.provider_id, p.name as provider, p.code as provider_code, p.color, r.report_date::text, r.original_filename,
             r.status::text as status, r.row_count, r.matched_count, r.unmatched_count, r.uploaded_at::text, r.committed_at::text,
             r.summary, r.headers, r.column_mapping, r.sheet_name, r.sheet_names, r.file_size,
             u.full_name as uploaded_by,
             c.full_name as committed_by
      from provider_reports r join providers p on p.id = r.provider_id
      left join profiles u on u.id = r.uploaded_by left join profiles c on c.id = r.committed_by
      where r.id = ${id}`;
    if (!report) return null;
    const col = locale === "en" ? "name_en" : "name_es";
    const rows = await tx<ReportRow[]>`
      select rr.id, rr.row_number, rr.raw, rr.data, rr.match_status::text as match_status, rr.issues, rr.ignored_reason,
             s.first_name || ' ' || s.last_name as student, rr.student_id, c.${tx(col)} as course, rr.course_id, c.color as course_color, rr.enrollment_id,
             (select q.progress_pct from progress_records q where q.enrollment_id = rr.enrollment_id and q.review_status in ('none','accepted')
                and (q.report_id is distinct from rr.report_id) and q.report_date <= ${report.report_date}::date
              order by q.report_date desc, q.created_at desc limit 1) as last_pct
      from provider_report_rows rr left join students s on s.id = rr.student_id left join courses c on c.id = rr.course_id
      where rr.report_id = ${id} order by rr.row_number`;
    const [tpl] = await tx<{ mapping: Mapping }[]>`select mapping from column_mappings where provider_id = ${report.provider_id} order by is_default desc, updated_at desc limit 1`;
    const students = await tx<{ id: string; label: string }[]>`
      select s.id, s.last_name || ', ' || s.first_name || ' · ' || s.student_code as label from students s where s.is_ihs_active order by s.last_name, s.first_name`;
    const courses = await tx<{ id: string; label: string }[]>`
      select id, ${tx(col)} || coalesce(' · ' || provider_course_code, '') as label from courses where provider_id = ${report.provider_id} order by 2`;
    return { report, rows, template: tpl?.mapping ?? null, students, courses };
  });
}

/** For the original-file download route. */
export async function getReportFileInfo(userId: string, id: string) {
  return withUser(userId, async (tx) => {
    const [r] = await tx<{ file_path: string; original_filename: string }[]>`select file_path, original_filename from provider_reports where id = ${id}`;
    return r ?? null;
  });
}
