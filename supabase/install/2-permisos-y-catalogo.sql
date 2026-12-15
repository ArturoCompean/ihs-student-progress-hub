-- PASO 2 de 3. Generado por scripts/build-install-sql.sh. Copia TODO y presiona Run.

-- ===== supabase/migrations/0004_coordinator_policies.sql
-- Coordinators and school leadership: read everything school-wide, edit nothing,
-- and never read confidential follow-up notes or the audit log.

create or replace function public.is_coordinator()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() = 'coordinator', false)
$$;

-- Coordinators see every student (used by every student-scoped policy).
create or replace function public.can_see_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or public.is_coordinator()
      or p_student = public.current_student_id()
      or public.parent_can_see_student(p_student)
      or public.teacher_can_see_student(p_student)
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'students','teachers','teacher_groups','class_sessions','parents','parent_students',
    'enrollments','schedule_slots','schedule_exceptions','provider_reports','progress_records',
    'assignments','progress_update_requests','attendance_records','column_mappings'
  ] loop
    execute format('create policy coordinator_read on public.%I for select to authenticated
                    using (public.is_coordinator())', t);
  end loop;
end $$;

-- Coordinators may see who other staff are (names on requests, follow-ups), not change them.
create policy coordinator_read on public.profiles for select to authenticated using (public.is_coordinator());

-- Interventions: confidential notes move to their own admin-only table, so coordinators can read the
-- follow-up record (date, reason, contacts, agreements, outcome) without ever reaching the notes.
create table public.intervention_notes (
  intervention_id uuid primary key references public.interventions (id) on delete cascade,
  notes text not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.intervention_notes (intervention_id, notes, updated_by)
select id, confidential_notes, created_by from public.interventions where confidential_notes is not null;
alter table public.interventions drop column confidential_notes;

alter table public.intervention_notes enable row level security;
alter table public.intervention_notes force row level security;
create policy admin_all on public.intervention_notes for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create trigger intervention_notes_audit after insert or update or delete on public.intervention_notes
  for each row execute function public.audit_row();

create policy coordinator_read on public.interventions for select to authenticated using (public.is_coordinator());

-- ===== supabase/migrations/0005_class_sessions_rules.sql
-- Regular class timetable rules: a teacher cannot teach two classes at once,
-- and a group cannot be in two classes at once.
alter table public.class_sessions
  add constraint class_sessions_teacher_no_overlap exclude using gist (
    teacher_id with =, day_of_week with =,
    tsrange(('2000-01-01'::date + starts_at), ('2000-01-01'::date + ends_at), '[)') with &&),
  add constraint class_sessions_group_no_overlap exclude using gist (
    group_id with =, day_of_week with =,
    tsrange(('2000-01-01'::date + starts_at), ('2000-01-01'::date + ends_at), '[)') with &&);

create trigger class_sessions_audit after insert or update or delete on public.class_sessions
  for each row execute function public.audit_row();

-- ===== supabase/migrations/0006_imports.sql
-- Phase 4 · provider report imports
-- Keeps the original column order, the normalised values of every row and a file fingerprint so the
-- same file is not committed twice. Reports and their rows are never updated after commit.

alter table public.provider_reports
  add column headers text[] not null default '{}',
  add column sheet_name text,
  add column file_sha256 text,
  add column file_size int,
  add column summary jsonb not null default '{}';  -- counts shown in history (ready, skipped, drops, missing…)
create index provider_reports_sha_idx on public.provider_reports (provider_id, file_sha256);

alter table public.provider_report_rows
  add column data jsonb not null default '{}',     -- mapped + normalised values
  add column ignored_reason text;

-- A committed or discarded report is frozen.
create or replace function public.provider_report_frozen()
returns trigger language plpgsql as $$
begin
  if old.status in ('committed', 'discarded') then
    raise exception 'provider report % is %; it cannot change', old.id, old.status;
  end if;
  return new;
end $$;
create trigger provider_reports_frozen
  before update on public.provider_reports
  for each row execute function public.provider_report_frozen();

create or replace function public.provider_report_rows_frozen()
returns trigger language plpgsql as $$
declare st public.report_status;
begin
  select status into st from public.provider_reports where id = coalesce(new.report_id, old.report_id);
  if st in ('committed', 'discarded') then
    raise exception 'rows of a % report cannot change', st;
  end if;
  return coalesce(new, old);
end $$;
create trigger provider_report_rows_frozen
  before update or delete on public.provider_report_rows
  for each row execute function public.provider_report_rows_frozen();

-- Committed reports cannot be deleted (history is permanent).
create or replace function public.provider_report_no_delete()
returns trigger language plpgsql as $$
begin
  if old.status = 'committed' then
    raise exception 'committed provider reports are permanent';
  end if;
  return old;
end $$;
create trigger provider_reports_no_delete
  before delete on public.provider_reports
  for each row execute function public.provider_report_no_delete();

-- Audit trail for import decisions (provider_reports is already audited since 0001).
create trigger audit_external_identities after insert or update or delete on public.external_identities
  for each row execute function public.audit_row();
create trigger audit_column_mappings after insert or update or delete on public.column_mappings
  for each row execute function public.audit_row();

-- ===== supabase/migrations/0007_real_report_formats.sql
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

-- ===== supabase/migrations/0008_phase5.sql
-- Phase 5 · progress follow-up
alter table public.app_settings add column inactivity_days int not null default 10;   -- "no activity" alert
alter table public.progress_update_requests add column resolution_note text;

-- Tell whoever asked for an update when the admin answers it by hand (imports already notify).
create or replace function public.update_request_resolved_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('resolved', 'cancelled') and old.status in ('pending', 'in_progress') and new.resolved_at is not null
     and coalesce(current_setting('ihs.skip_request_notify', true), '') <> 'on' then
    insert into public.notifications (recipient_id, type, params, link)
    values (new.requested_by, 'update_request_' || new.status,
            jsonb_build_object('student_id', new.student_id, 'enrollment_id', new.enrollment_id, 'note', new.resolution_note), null);
  end if;
  return new;
end $$;
create trigger progress_update_requests_resolved_notify after update on public.progress_update_requests
  for each row execute function public.update_request_resolved_notify();

create index assignments_due_idx on public.assignments (due_date) where status in ('pending', 'in_progress', 'overdue');

-- ===== supabase/migrations/0009_phase6_accounts.sql
-- Phase 6: student/parent accounts with printed temporary passwords, roster imports, family portals.

-- First sign-in with a temporary password must end in a password change.
alter table public.profiles
  add column must_change_password boolean not null default false,
  add column password_changed_at timestamptz;

-- Non-admins may only change their own name and language. The password flag is cleared only by the
-- server after a verified password change (privileged connection, no JWT), never by the user directly.
create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active
       or new.email is distinct from old.email
       or new.must_change_password is distinct from old.must_change_password
       or new.password_changed_at is distinct from old.password_changed_at then
      raise exception 'Only administrators can change role, status, email or password state';
    end if;
  end if;
  return new;
end $$;

-- Roster imports: one row per uploaded student list (the file itself is not kept; only the summary).
create table public.roster_imports (
  id uuid primary key default gen_random_uuid(),
  file_name text not null,
  file_sha256 text not null,
  uploaded_by uuid references public.profiles (id) on delete set null,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.roster_imports enable row level security;
alter table public.roster_imports force row level security;
create policy admin_all on public.roster_imports for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert on public.roster_imports to authenticated;
create trigger roster_imports_audit after insert or update or delete on public.roster_imports
  for each row execute function public.audit_row();

-- Account events (creation, temporary password issued, password changed) for the audit trail.
-- Passwords are never stored here or anywhere in plain text.
create table public.account_events (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  event text not null check (event in ('created', 'temp_password_issued', 'password_changed')),
  actor_id uuid references public.profiles (id) on delete set null,
  at timestamptz not null default now()
);
alter table public.account_events enable row level security;
alter table public.account_events force row level security;
create policy admin_all on public.account_events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert on public.account_events to authenticated;
grant usage on sequence public.account_events_id_seq to authenticated;

-- ===== supabase/migrations/0010_group_timetables.sql
-- Group timetables (imported from aSc Timetables PDFs) and IHS courses that replace a group class.

-- Subject abbreviations used in the school's timetables, per level ("MAT" → "Matemáticas").
create table public.school_subjects (
  id uuid primary key default gen_random_uuid(),
  level text not null check (level in ('secundaria', 'preparatoria')),
  code text not null,                         -- as printed, e.g. "MAT", "Ly C"
  code_key text not null,                     -- lower case, no spaces: "lyc"
  name text not null default '',              -- full name, as written in the IHS concentrado
  created_at timestamptz not null default now(),
  unique (level, code_key)
);

-- One row per uploaded timetable PDF / concentrado (the files themselves are not kept).
create table public.timetable_imports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('group_timetable', 'substitutions')),
  file_name text not null,
  file_sha256 text not null,
  effective_from date not null,
  effective_to date,
  uploaded_by uuid references public.profiles (id) on delete set null,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);

-- Regular classes now come from the timetable: the teacher may not have an account yet (initials only),
-- and each semester has its own timetable.
alter table public.class_sessions
  alter column teacher_id drop not null,
  add column subject_code text,
  add column room text,
  add column teacher_initials text,
  add column effective_from date,
  add column effective_to date,
  add column timetable_import_id uuid references public.timetable_imports (id) on delete set null,
  add constraint class_sessions_dates check (effective_to is null or effective_from is null or effective_to >= effective_from);

alter table public.class_sessions drop constraint class_sessions_teacher_no_overlap;
alter table public.class_sessions drop constraint class_sessions_group_no_overlap;
-- A teacher may lead one class for two groups at once (e.g. a shared lab), so only the group rule stays.
alter table public.class_sessions
  add constraint class_sessions_group_no_overlap exclude using gist (
    group_id with =, day_of_week with =,
    tsrange(('2000-01-01'::date + starts_at), ('2000-01-01'::date + ends_at), '[)') with &&,
    daterange(coalesce(effective_from, '-infinity'::date), coalesce(effective_to, 'infinity'::date), '[]') with &&);
create index class_sessions_group_idx on public.class_sessions (group_id, day_of_week);

-- Teachers can be matched to the timetable by their initials ("JS").
alter table public.teachers add column initials text;

-- An IHS block created from the concentrado remembers which class it replaces.
alter table public.schedule_slots
  add column replaces_subject text,
  add column timetable_import_id uuid references public.timetable_imports (id) on delete set null;

-- RLS
alter table public.school_subjects enable row level security;
alter table public.school_subjects force row level security;
alter table public.timetable_imports enable row level security;
alter table public.timetable_imports force row level security;
create policy admin_all on public.school_subjects for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy read_all on public.school_subjects for select to authenticated using (true);
create policy admin_all on public.timetable_imports for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy coordinator_read on public.timetable_imports for select to authenticated using (public.is_coordinator());
grant select, insert, update, delete on public.school_subjects to authenticated;
grant select, insert on public.timetable_imports to authenticated;

-- Students and families see the classes of their own group (to show which class an IHS block replaces).
create policy family_read on public.class_sessions for select to authenticated using (
  exists (select 1 from public.students s where s.group_id = class_sessions.group_id and public.family_can_see_student(s.id)));

create trigger school_subjects_audit after insert or update or delete on public.school_subjects
  for each row execute function public.audit_row();
create trigger timetable_imports_audit after insert or update or delete on public.timetable_imports
  for each row execute function public.audit_row();

-- ===== permisos de la app
-- Permisos para el rol "authenticated" (las personas que inician sesión). Necesario cuando el proyecto de Supabase
-- se creó con "Grant API access to new tables automatically" desmarcado. Las reglas de RLS siguen decidiendo
-- qué filas ve cada quien; esto solo permite que la app consulte las tablas. Se puede ejecutar varias veces.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;

-- ===== catálogo base
-- Catálogo base REAL (sin alumnos ni datos personales): ciclo escolar, grados, proveedores, ubicación y horario de timbres.
-- Ajusta fechas o periodos después desde la app o aquí mismo antes de ejecutarlo.
insert into public.school_years (name, starts_on, ends_on, is_current)
values ('2026-2027', '2026-08-17', '2027-06-30', true) on conflict (name) do nothing;

insert into public.grades (name_en, name_es, sort_order) values
  ('8th Grade', '8° grado', 8), ('9th Grade', '9° grado', 9), ('10th Grade', '10° grado', 10),
  ('11th Grade', '11° grado', 11), ('12th Grade', '12° grado', 12)
on conflict (sort_order) do nothing;

insert into public.providers (code, name, short_name, color, report_cadence_days) values
  ('KEYSTONE', 'Keystone', 'Keystone', '#2563EB', 7),
  ('DLX', 'Nelson Academy DLX', 'DLX', '#7C3AED', 7),
  ('USPA', 'USPA', 'USPA', '#0D9488', 7)
on conflict (code) do nothing;

insert into public.locations (name, capacity)
select 'Learning Hub', 30 where not exists (select 1 from public.locations where name = 'Learning Hub');

-- Timbres P1–P6, lunes a viernes (provisional, 8:00–15:00).
insert into public.bell_periods (day_of_week, period_number, starts_at, ends_at, label)
select d, p.n, p.s::time, p.e::time, 'P' || p.n
from generate_series(1, 5) d
cross join (values (1, '08:00', '09:00'), (2, '09:00', '10:00'), (3, '10:00', '11:00'),
                   (4, '11:30', '12:30'), (5, '13:00', '14:00'), (6, '14:00', '15:00')) as p(n, s, e)
where not exists (select 1 from public.bell_periods);

-- Bucket privado para los reportes originales de los proveedores (solo en Supabase).
do $$ begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public) values ('provider-reports', 'provider-reports', false) on conflict (id) do nothing;
  end if;
end $$;
