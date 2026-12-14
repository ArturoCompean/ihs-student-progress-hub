-- Real provider formats (Dec 2026):
--  · USPA exports only the current grade (no % complete) → a record may carry a grade without progress.
--  · Nelson DLX exports total / completed / missing activities.
--  · Keystone exports its own expected pace ("% of course duration consumed") and the course end date.
-- Nothing is inferred: a column the provider does not send stays null.

alter table public.progress_records alter column progress_pct drop not null;
-- Extra credit: US providers report grades above 100%.
alter table public.progress_records drop constraint progress_records_grade_pct_check;
alter table public.progress_records add constraint progress_records_grade_pct_check check (grade_pct between 0 and 150);
alter table public.progress_records
  add column activities_total int check (activities_total >= 0),
  add column activities_completed int check (activities_completed >= 0),
  add column activities_missing int check (activities_missing >= 0),
  add column provider_expected_pct numeric(5,2) check (provider_expected_pct between 0 and 100),
  add column course_end_date date,
  add constraint progress_records_has_value check (
    progress_pct is not null or grade_pct is not null or grade_letter is not null or activities_missing is not null);

alter table public.app_settings add column passing_grade numeric(5,2) not null default 70;

-- Immutable history now covers the new columns.
create or replace function public.progress_immutable()
returns trigger language plpgsql as $$
begin
  if (new.enrollment_id, new.report_id, new.report_date, new.progress_pct, new.grade_pct, new.grade_letter,
      new.activities_total, new.activities_completed, new.activities_missing, new.provider_expected_pct, new.course_end_date)
     is distinct from
     (old.enrollment_id, old.report_id, old.report_date, old.progress_pct, old.grade_pct, old.grade_letter,
      old.activities_total, old.activities_completed, old.activities_missing, old.provider_expected_pct, old.course_end_date) then
    raise exception 'progress_records are immutable; insert a new record instead';
  end if;
  return new;
end $$;

-- Decreases are only judged between records that both carry progress.
create or replace function public.progress_flag_decrease()
returns trigger language plpgsql as $$
declare prev numeric;
begin
  if new.progress_pct is null then return new; end if;
  select p.progress_pct into prev
  from public.progress_records p
  where p.enrollment_id = new.enrollment_id
    and p.progress_pct is not null
    and p.review_status in ('none', 'accepted')
    and p.report_date <= new.report_date
  order by p.report_date desc, p.created_at desc
  limit 1;
  if prev is not null and new.progress_pct < prev and new.review_status = 'none' then
    new.review_status := 'pending';
  end if;
  return new;
end $$;

-- Snapshot date of provider assignments (readable by everyone who can read the assignment).
alter table public.assignments add column report_date date;
update public.assignments a set report_date = r.report_date from public.provider_reports r where r.id = a.report_id;

-- Assignments from a provider report are a snapshot: only the latest report that carried assignments for
-- that enrollment is "current". Older lists stay as history. Manual assignments always count.
create or replace view public.v_current_assignments
with (security_invoker = true) as
select a.*
from public.assignments a
where a.source = 'admin_manual'
   or a.report_id = (
     select a2.report_id from public.assignments a2
     where a2.enrollment_id = a.enrollment_id and a2.source = 'provider_report'
     order by a2.report_date desc nulls last, a2.created_at desc limit 1);
grant select on public.v_current_assignments to authenticated;

drop view public.v_enrollment_progress;
create view public.v_enrollment_progress
with (security_invoker = true) as
with trusted as (
  select p.* from public.progress_records p where p.review_status in ('none', 'accepted')
),
latest as (            -- latest record of any kind (report date, activities, grade-only reports)
  select distinct on (enrollment_id) * from trusted order by enrollment_id, report_date desc, created_at desc
),
latest_progress as (
  select distinct on (enrollment_id) * from trusted where progress_pct is not null
  order by enrollment_id, report_date desc, created_at desc
),
latest_grade as (
  select distinct on (enrollment_id) * from trusted where grade_pct is not null or grade_letter is not null
  order by enrollment_id, report_date desc, created_at desc
),
pending as (
  select enrollment_id, count(*) as pending_reviews
  from public.progress_records where review_status = 'pending' group by enrollment_id
),
open_tasks as (
  select enrollment_id, count(*) as pending_assignments
  from public.v_current_assignments where status in ('pending', 'in_progress', 'overdue') group by enrollment_id
),
calc as (
  select e.*, c.provider_id,
         lp.progress_pct,
         -- provider pace when it sends one, otherwise linear between start and target end
         coalesce(lp.provider_expected_pct, lp.expected_pct,
                  public.expected_progress(e.start_date, e.target_end_date, current_date)) as expected_pct,
         lg.grade_pct, lg.grade_letter,
         l.report_date as last_report_date, l.activities_total, l.activities_completed, l.activities_missing,
         (select max(t.last_activity_at) from trusted t where t.enrollment_id = e.id) as last_activity_at,
         coalesce(pd.pending_reviews, 0) as pending_reviews,
         coalesce(ot.pending_assignments, 0) as pending_assignments
  from public.enrollments e
  join public.courses c on c.id = e.course_id
  left join latest l on l.enrollment_id = e.id
  left join latest_progress lp on lp.enrollment_id = e.id
  left join latest_grade lg on lg.enrollment_id = e.id
  left join pending pd on pd.enrollment_id = e.id
  left join open_tasks ot on ot.enrollment_id = e.id
)
select
  id as enrollment_id, student_id, course_id, provider_id, status as enrollment_status,
  progress_pct, expected_pct, progress_pct - expected_pct as gap_pct,
  grade_pct, grade_letter, last_report_date, pending_reviews, pending_assignments,
  case
    when pending_reviews > 0 then 'review'
    when status = 'completed' or progress_pct >= 100 then 'completed'
    when progress_pct is null and grade_pct is not null and grade_pct < (select passing_grade from public.app_settings) then 'at_risk'
    when progress_pct is null then 'no_data'
    when progress_pct - expected_pct < -(select risk_threshold from public.app_settings) then 'at_risk'
    when progress_pct - expected_pct < -(select attention_threshold from public.app_settings) then 'attention'
    when grade_pct is not null and grade_pct < (select passing_grade from public.app_settings) then 'attention'
    else 'on_track'
  end as academic_status,
  activities_total, activities_completed, activities_missing, last_activity_at,
  (grade_pct is not null and grade_pct < (select passing_grade from public.app_settings)) as low_grade,
  start_date, target_end_date
from calc;
grant select on public.v_enrollment_progress to authenticated;

-- Workbooks with several sheets (Keystone): the admin can switch the sheet before mapping.
alter table public.provider_reports add column sheet_names text[] not null default '{}';
