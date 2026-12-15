-- PASO 1 de 3. Generado por scripts/build-install-sql.sh. Copia TODO y presiona Run.

-- ===== supabase/migrations/0001_schema.sql
-- IHS Student Progress Hub · core schema
-- Phase 1 creates every table so later phases add features, not migrations of existing data.

create extension if not exists btree_gist;
create extension if not exists pgcrypto;

-- ───────────────────────── Enums ─────────────────────────
create type public.app_role as enum ('admin', 'teacher', 'student', 'parent');
create type public.app_locale as enum ('es', 'en');
create type public.enrollment_status as enum ('active', 'completed', 'withdrawn', 'paused');
create type public.exception_kind as enum ('cancel', 'move', 'add');
create type public.report_status as enum ('uploaded', 'mapped', 'validated', 'committed', 'discarded');
create type public.match_status as enum ('matched', 'unmatched', 'ambiguous', 'ignored');
create type public.review_status as enum ('none', 'pending', 'accepted', 'rejected');
create type public.assignment_status as enum ('pending', 'in_progress', 'submitted', 'graded', 'overdue', 'done');
create type public.assignment_source as enum ('provider_report', 'admin_manual');
create type public.attendance_status as enum ('present', 'late', 'absent', 'excused');
create type public.attendance_method as enum ('qr', 'manual');
create type public.request_status as enum ('pending', 'in_progress', 'resolved', 'cancelled');
create type public.identity_kind as enum ('student', 'course');

-- ───────────────────────── People ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.app_role not null,
  full_name text not null,
  email text not null unique,
  preferred_locale public.app_locale not null default 'es',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.school_years (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,              -- e.g. "2026-2027"
  starts_on date not null,
  ends_on date not null,
  is_current boolean not null default false,
  check (ends_on > starts_on)
);
create unique index school_years_one_current on public.school_years (is_current) where is_current;

create table public.grades (
  id uuid primary key default gen_random_uuid(),
  name_en text not null,
  name_es text not null,
  sort_order int not null unique
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  school_year_id uuid not null references public.school_years (id) on delete restrict,
  grade_id uuid not null references public.grades (id) on delete restrict,
  name text not null,                     -- "A", "B" …
  unique (school_year_id, grade_id, name)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles (id) on delete set null,
  student_code text not null unique,      -- school ID / matrícula
  first_name text not null,
  last_name text not null,
  email text,
  grade_id uuid not null references public.grades (id) on delete restrict,
  group_id uuid references public.groups (id) on delete set null,
  is_ihs_active boolean not null default true,
  ihs_joined_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index students_group_idx on public.students (group_id);

create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles (id) on delete set null,
  employee_code text unique,
  first_name text not null,
  last_name text not null,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table public.teacher_groups (
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  regular_subject text,                   -- e.g. "Matemáticas"
  primary key (teacher_id, group_id)
);

create table public.parents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles (id) on delete set null,
  first_name text not null,
  last_name text not null,
  email text not null unique,
  phone text,
  created_at timestamptz not null default now()
);

create table public.parent_students (
  parent_id uuid not null references public.parents (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  relationship text not null default 'guardian',
  primary key (parent_id, student_id)
);
create index parent_students_student_idx on public.parent_students (student_id);

-- ───────────────────────── Academic catalog ─────────────────────────
create table public.providers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code in ('KEYSTONE', 'DLX', 'USPA')),
  name text not null,
  short_name text not null,
  color text not null,                    -- base hex for the provider family
  report_cadence_days int not null default 7
);

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers (id) on delete restrict,
  provider_course_code text,
  name_en text not null,
  name_es text not null,
  color text not null,                    -- unique subject colour, used everywhere
  credits numeric(3,1),
  is_active boolean not null default true,
  unique (provider_id, name_en)
);

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete restrict,
  school_year_id uuid not null references public.school_years (id) on delete restrict,
  start_date date not null,
  target_end_date date not null,
  status public.enrollment_status not null default 'active',
  created_at timestamptz not null default now(),
  check (target_end_date > start_date),
  unique (student_id, course_id, school_year_id)
);
create index enrollments_student_idx on public.enrollments (student_id);
create index enrollments_course_idx on public.enrollments (course_id);

-- ───────────────────────── Scheduling ─────────────────────────
create table public.locations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  capacity int
);

create table public.bell_periods (
  id uuid primary key default gen_random_uuid(),
  day_of_week smallint not null check (day_of_week between 1 and 7),  -- ISO: 1 = Monday
  period_number smallint not null,
  starts_at time not null,
  ends_at time not null,
  label text,
  check (ends_at > starts_at),
  unique (day_of_week, period_number)
);

-- Regular (non-IHS) classes, so teachers can see who leaves their class for the Learning Hub.
create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  subject text not null,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  starts_at time not null,
  ends_at time not null,
  check (ends_at > starts_at)
);
create index class_sessions_teacher_idx on public.class_sessions (teacher_id, day_of_week);

-- Every Learning Hub block belongs to ONE enrollment (student + course + provider).
-- student_id is denormalised from the enrollment so the exclusion constraint can prevent overlaps.
create table public.schedule_slots (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.enrollments (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  starts_at time not null,
  ends_at time not null,
  bell_period_id uuid references public.bell_periods (id) on delete set null,
  location_id uuid not null references public.locations (id) on delete restrict,
  effective_from date not null,
  effective_to date,                      -- null = open-ended
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (effective_to is null or effective_to >= effective_from),
  constraint schedule_slots_no_overlap exclude using gist (
    student_id with =,
    day_of_week with =,
    tsrange(('2000-01-01'::date + starts_at), ('2000-01-01'::date + ends_at), '[)') with &&,
    daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[]') with &&
  )
);
create index schedule_slots_enrollment_idx on public.schedule_slots (enrollment_id);

-- Keep schedule_slots.student_id consistent with its enrollment.
create or replace function public.schedule_slot_sync_student()
returns trigger language plpgsql as $$
begin
  select e.student_id into new.student_id from public.enrollments e where e.id = new.enrollment_id;
  if new.student_id is null then
    raise exception 'Enrollment % not found', new.enrollment_id;
  end if;
  return new;
end $$;
create trigger schedule_slots_sync_student
  before insert or update of enrollment_id on public.schedule_slots
  for each row execute function public.schedule_slot_sync_student();

create table public.schedule_exceptions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  on_date date not null,
  kind public.exception_kind not null,
  schedule_slot_id uuid references public.schedule_slots (id) on delete cascade, -- slot cancelled or moved
  enrollment_id uuid references public.enrollments (id) on delete cascade,      -- for 'add'
  starts_at time,
  ends_at time,
  location_id uuid references public.locations (id),
  reason text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (kind = 'add' or schedule_slot_id is not null),
  check (kind = 'cancel' or (starts_at is not null and ends_at is not null and ends_at > starts_at)),
  check (kind <> 'add' or enrollment_id is not null)
);
create index schedule_exceptions_student_date_idx on public.schedule_exceptions (student_id, on_date);

-- ───────────────────────── Provider reports ─────────────────────────
create table public.column_mappings (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers (id) on delete cascade,
  name text not null,
  mapping jsonb not null,                 -- {"student_external_id":"Student ID","progress_pct":"% Complete",…}
  is_default boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (provider_id, name)
);

create table public.provider_reports (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers (id) on delete restrict,
  report_date date not null,
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references public.profiles (id) on delete set null,
  file_path text not null,                -- Storage path of the original file (never deleted)
  original_filename text not null,
  column_mapping jsonb,
  status public.report_status not null default 'uploaded',
  row_count int not null default 0,
  matched_count int not null default 0,
  unmatched_count int not null default 0,
  committed_at timestamptz,
  committed_by uuid references public.profiles (id) on delete set null
);
create index provider_reports_provider_date_idx on public.provider_reports (provider_id, report_date desc);

create table public.provider_report_rows (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.provider_reports (id) on delete cascade,
  row_number int not null,
  raw jsonb not null,
  student_id uuid references public.students (id) on delete set null,
  course_id uuid references public.courses (id) on delete set null,
  enrollment_id uuid references public.enrollments (id) on delete set null,
  match_status public.match_status not null default 'unmatched',
  issues text[] not null default '{}',
  unique (report_id, row_number)
);

create table public.external_identities (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.providers (id) on delete cascade,
  kind public.identity_kind not null,
  external_key text not null,             -- provider's ID or normalised name
  student_id uuid references public.students (id) on delete cascade,
  course_id uuid references public.courses (id) on delete cascade,
  unique (provider_id, kind, external_key),
  check ((kind = 'student' and student_id is not null) or (kind = 'course' and course_id is not null))
);

-- Immutable history: one row per enrollment per report (or manual entry).
create table public.progress_records (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.enrollments (id) on delete cascade,
  report_id uuid references public.provider_reports (id) on delete restrict,
  report_date date not null,
  progress_pct numeric(5,2) not null check (progress_pct between 0 and 100),
  expected_pct numeric(5,2) check (expected_pct between 0 and 100),
  grade_pct numeric(5,2) check (grade_pct between 0 and 100),
  grade_letter text,
  last_activity_at date,
  review_status public.review_status not null default 'none',
  review_note text,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  is_manual boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index progress_records_enrollment_idx on public.progress_records (enrollment_id, report_date desc, created_at desc);

-- Flag decreases for review instead of trusting them.
create or replace function public.progress_flag_decrease()
returns trigger language plpgsql as $$
declare prev numeric;
begin
  select p.progress_pct into prev
  from public.progress_records p
  where p.enrollment_id = new.enrollment_id
    and p.review_status in ('none', 'accepted')
    and p.report_date <= new.report_date
  order by p.report_date desc, p.created_at desc
  limit 1;
  if prev is not null and new.progress_pct < prev and new.review_status = 'none' then
    new.review_status := 'pending';
  end if;
  return new;
end $$;
create trigger progress_records_flag_decrease
  before insert on public.progress_records
  for each row execute function public.progress_flag_decrease();

-- History is append-only: only the review fields may change.
create or replace function public.progress_immutable()
returns trigger language plpgsql as $$
begin
  if (new.enrollment_id, new.report_id, new.report_date, new.progress_pct, new.grade_pct, new.grade_letter)
     is distinct from (old.enrollment_id, old.report_id, old.report_date, old.progress_pct, old.grade_pct, old.grade_letter) then
    raise exception 'progress_records are immutable; insert a new record instead';
  end if;
  return new;
end $$;
create trigger progress_records_immutable
  before update on public.progress_records
  for each row execute function public.progress_immutable();

create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.enrollments (id) on delete cascade,
  title text not null,
  status public.assignment_status not null default 'pending',
  due_date date,
  source public.assignment_source not null,
  report_id uuid references public.provider_reports (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source <> 'provider_report' or report_id is not null)
);
create index assignments_enrollment_idx on public.assignments (enrollment_id, status);

create table public.progress_update_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  enrollment_id uuid references public.enrollments (id) on delete cascade,  -- null = all courses
  requested_by uuid not null references public.profiles (id) on delete cascade,
  note text,
  status public.request_status not null default 'pending',
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
-- One open request per student + course.
create unique index progress_update_requests_one_open
  on public.progress_update_requests (student_id, coalesce(enrollment_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('pending', 'in_progress');

-- ───────────────────────── Follow-up, notifications, attendance ─────────────────────────
create table public.interventions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  occurred_on date not null,
  reason text not null,
  contacted_student boolean not null default false,
  contacted_parents boolean not null default false,
  contacted_provider boolean not null default false,
  agreements text,
  follow_up_on date,
  outcome text,
  confidential_notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index interventions_student_idx on public.interventions (student_id, occurred_on desc);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,                     -- report_uploaded, progress_drop, delay, deadline, schedule_change, follow_up, update_request
  params jsonb not null default '{}',     -- rendered with i18n keys in the UI
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_recipient_idx on public.notifications (recipient_id, read_at, created_at desc);

create table public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  on_date date not null,
  schedule_slot_id uuid references public.schedule_slots (id) on delete set null,
  enrollment_id uuid references public.enrollments (id) on delete set null,
  check_in_at timestamptz,
  check_out_at timestamptz,
  status public.attendance_status not null,
  method public.attendance_method not null,
  recorded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (student_id, on_date, schedule_slot_id)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,                   -- INSERT / UPDATE / DELETE
  table_name text not null,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  at timestamptz not null default now()
);

create table public.app_settings (
  id boolean primary key default true check (id),   -- single row
  attention_threshold numeric(5,2) not null default 5,
  risk_threshold numeric(5,2) not null default 15,
  teachers_see_grades boolean not null default false,
  teachers_see_assignments boolean not null default true,
  stale_report_days int not null default 7,
  school_timezone text not null default 'America/Mexico_City',
  update_request_cooldown_days int not null default 3
);
insert into public.app_settings default values;

-- ───────────────────────── Audit trigger ─────────────────────────
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (
    auth.uid(), tg_op, tg_table_name,
    coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'id', null),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'profiles','students','teachers','parents','parent_students','teacher_groups','groups','courses',
    'enrollments','schedule_slots','schedule_exceptions','provider_reports','progress_records',
    'assignments','interventions','attendance_records','app_settings','progress_update_requests'
  ] loop
    execute format('create trigger %I_audit after insert or update or delete on public.%I
                    for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- ───────────────────────── updated_at ─────────────────────────
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger students_touch before update on public.students for each row execute function public.touch_updated_at();
create trigger assignments_touch before update on public.assignments for each row execute function public.touch_updated_at();

-- ───────────────────────── Views ─────────────────────────
-- Expected progress: linear between enrollment start and target end date.
create or replace function public.expected_progress(p_start date, p_end date, p_on date)
returns numeric language sql immutable as $$
  select round(least(100, greatest(0,
    100.0 * (p_on - p_start) / nullif(p_end - p_start, 0)
  ))::numeric, 2)
$$;

-- Latest trusted record per enrollment + computed status.
create or replace view public.v_enrollment_progress
with (security_invoker = true) as
with latest as (
  select distinct on (p.enrollment_id) p.*
  from public.progress_records p
  where p.review_status in ('none', 'accepted')
  order by p.enrollment_id, p.report_date desc, p.created_at desc
),
pending as (
  select enrollment_id, count(*) as pending_reviews
  from public.progress_records where review_status = 'pending' group by enrollment_id
),
open_tasks as (
  select enrollment_id, count(*) as pending_assignments
  from public.assignments where status in ('pending', 'in_progress', 'overdue') group by enrollment_id
)
select
  e.id as enrollment_id,
  e.student_id,
  e.course_id,
  c.provider_id,
  e.status as enrollment_status,
  l.progress_pct,
  coalesce(l.expected_pct, public.expected_progress(e.start_date, e.target_end_date, current_date)) as expected_pct,
  l.progress_pct - coalesce(l.expected_pct, public.expected_progress(e.start_date, e.target_end_date, current_date)) as gap_pct,
  l.grade_pct,
  l.grade_letter,
  l.report_date as last_report_date,
  coalesce(pd.pending_reviews, 0) as pending_reviews,
  coalesce(ot.pending_assignments, 0) as pending_assignments,
  case
    when coalesce(pd.pending_reviews, 0) > 0 then 'review'
    when l.progress_pct is null then 'no_data'
    when l.progress_pct >= 100 or e.status = 'completed' then 'completed'
    when l.progress_pct - coalesce(l.expected_pct, public.expected_progress(e.start_date, e.target_end_date, current_date))
         < -(select risk_threshold from public.app_settings) then 'at_risk'
    when l.progress_pct - coalesce(l.expected_pct, public.expected_progress(e.start_date, e.target_end_date, current_date))
         < -(select attention_threshold from public.app_settings) then 'attention'
    else 'on_track'
  end as academic_status
from public.enrollments e
join public.courses c on c.id = e.course_id
left join latest l on l.enrollment_id = e.id
left join pending pd on pd.enrollment_id = e.id
left join open_tasks ot on ot.enrollment_id = e.id;

-- Effective Learning Hub schedule for a student on a given date (base + exceptions).
create or replace function public.student_schedule_on(p_student uuid, p_date date)
returns table (
  slot_id uuid, enrollment_id uuid, course_id uuid, starts_at time, ends_at time,
  location_id uuid, is_exception boolean, exception_kind public.exception_kind
)
language sql stable security invoker as $$
  select s.id, s.enrollment_id, e.course_id,
         coalesce(x.starts_at, s.starts_at), coalesce(x.ends_at, s.ends_at),
         coalesce(x.location_id, s.location_id), x.id is not null, x.kind
  from public.schedule_slots s
  join public.enrollments e on e.id = s.enrollment_id and e.status = 'active'
  left join public.schedule_exceptions x
    on x.schedule_slot_id = s.id and x.on_date = p_date
  where s.student_id = p_student
    and s.day_of_week = extract(isodow from p_date)
    and p_date between s.effective_from and coalesce(s.effective_to, 'infinity'::date)
    and (x.kind is null or x.kind = 'move')
  union all
  select null, x.enrollment_id, e.course_id, x.starts_at, x.ends_at, x.location_id, true, x.kind
  from public.schedule_exceptions x
  join public.enrollments e on e.id = x.enrollment_id
  where x.student_id = p_student and x.on_date = p_date and x.kind = 'add'
  order by 4
$$;

-- ===== supabase/migrations/0002_rls.sql
-- IHS Student Progress Hub · row-level security
-- The UI hides what a role should not use; these policies make sure the data cannot be read anyway.

-- ───────────────────────── Helper functions ─────────────────────────
-- SECURITY DEFINER so they can read the link tables without recursive RLS.
create or replace function public.current_app_role()
returns public.app_role language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_app_role() = 'admin', false)
$$;

create or replace function public.current_student_id()
returns uuid language sql stable security definer set search_path = public as $$
  select s.id from public.students s join public.profiles p on p.id = s.profile_id
  where s.profile_id = auth.uid() and p.is_active
$$;

create or replace function public.current_teacher_id()
returns uuid language sql stable security definer set search_path = public as $$
  select t.id from public.teachers t join public.profiles p on p.id = t.profile_id
  where t.profile_id = auth.uid() and p.is_active
$$;

create or replace function public.current_parent_id()
returns uuid language sql stable security definer set search_path = public as $$
  select pa.id from public.parents pa join public.profiles p on p.id = pa.profile_id
  where pa.profile_id = auth.uid() and p.is_active
$$;

create or replace function public.teacher_can_see_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.students s
    join public.groups g on g.id = s.group_id
    join public.school_years y on y.id = g.school_year_id and y.is_current
    join public.teacher_groups tg on tg.group_id = s.group_id
    where s.id = p_student and tg.teacher_id = public.current_teacher_id()
  )
$$;

create or replace function public.parent_can_see_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.parent_students ps
    where ps.student_id = p_student and ps.parent_id = public.current_parent_id()
  )
$$;

-- Admin, the student themself, their parents, or a teacher of their group.
create or replace function public.can_see_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or p_student = public.current_student_id()
      or public.parent_can_see_student(p_student)
      or public.teacher_can_see_student(p_student)
$$;

-- Student or parent (not teacher): the "family" scope for grades and pending work.
create or replace function public.family_can_see_student(p_student uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_student = public.current_student_id() or public.parent_can_see_student(p_student)
$$;

create or replace function public.enrollment_student(p_enrollment uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select student_id from public.enrollments where id = p_enrollment
$$;

create or replace function public.setting_teachers_see_grades()
returns boolean language sql stable security definer set search_path = public as $$
  select teachers_see_grades from public.app_settings
$$;

create or replace function public.setting_teachers_see_assignments()
returns boolean language sql stable security definer set search_path = public as $$
  select teachers_see_assignments from public.app_settings
$$;

-- Non-admins may only change their own name and language, never their role or status.
create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active
       or new.email is distinct from old.email then
      raise exception 'Only administrators can change role, status or email';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.profiles_guard();

-- Requests: requester must be the student or a parent of the student, and respect the cooldown.
create or replace function public.update_request_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare cooldown int;
begin
  if auth.uid() is not null then
    new.requested_by := auth.uid();
    new.status := 'pending';
  end if;
  if new.enrollment_id is not null and public.enrollment_student(new.enrollment_id) <> new.student_id then
    raise exception 'Enrollment does not belong to student';
  end if;
  select update_request_cooldown_days into cooldown from public.app_settings;
  if exists (
    select 1 from public.progress_update_requests r
    where r.student_id = new.student_id
      and r.enrollment_id is not distinct from new.enrollment_id
      and r.created_at > now() - make_interval(days => cooldown)
  ) then
    raise exception 'update_request_cooldown';
  end if;
  return new;
end $$;
create trigger progress_update_requests_guard before insert on public.progress_update_requests
  for each row execute function public.update_request_guard();

-- Notify every admin when a request is created.
create or replace function public.update_request_notify()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (recipient_id, type, params, link)
  select p.id, 'update_request',
         jsonb_build_object('student_id', new.student_id, 'enrollment_id', new.enrollment_id, 'request_id', new.id),
         '/admin/requests'
  from public.profiles p where p.role = 'admin' and p.is_active;
  return new;
end $$;
create trigger progress_update_requests_notify after insert on public.progress_update_requests
  for each row execute function public.update_request_notify();

-- ───────────────────────── Enable RLS everywhere ─────────────────────────
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end $$;

-- Admin can do everything on every table.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('create policy admin_all on public.%I for all to authenticated
                    using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

-- ───────────────────────── Read policies by role ─────────────────────────
-- Shared catalogs: any signed-in, active user.
create policy read_catalog on public.school_years for select to authenticated using (public.current_app_role() is not null);
create policy read_catalog on public.grades for select to authenticated using (public.current_app_role() is not null);
create policy read_catalog on public.groups for select to authenticated using (public.current_app_role() is not null);
create policy read_catalog on public.providers for select to authenticated using (public.current_app_role() is not null);
create policy read_catalog on public.courses for select to authenticated using (public.current_app_role() is not null);
create policy read_catalog on public.locations for select to authenticated using (public.current_app_role() is not null);
create policy read_catalog on public.bell_periods for select to authenticated using (public.current_app_role() is not null);
create policy read_settings on public.app_settings for select to authenticated using (public.current_app_role() is not null);

-- Own profile.
create policy self_read on public.profiles for select to authenticated using (id = auth.uid());
create policy self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Students and everything hanging off them.
create policy scoped_read on public.students for select to authenticated using (public.can_see_student(id));
create policy scoped_read on public.enrollments for select to authenticated using (public.can_see_student(student_id));
create policy scoped_read on public.schedule_slots for select to authenticated using (public.can_see_student(student_id));
create policy scoped_read on public.schedule_exceptions for select to authenticated using (public.can_see_student(student_id));
create policy scoped_read on public.attendance_records for select to authenticated using (public.can_see_student(student_id));

-- Progress and assignments: family always; teachers only if the admin enabled it.
create policy family_read on public.progress_records for select to authenticated
  using (public.family_can_see_student(public.enrollment_student(enrollment_id))
         or (public.setting_teachers_see_grades() and public.teacher_can_see_student(public.enrollment_student(enrollment_id))));
create policy family_read on public.assignments for select to authenticated
  using (public.family_can_see_student(public.enrollment_student(enrollment_id))
         or (public.setting_teachers_see_assignments() and public.teacher_can_see_student(public.enrollment_student(enrollment_id))));

-- Teachers: own row, own groups, own regular classes.
create policy self_read on public.teachers for select to authenticated using (id = public.current_teacher_id());
create policy self_read on public.teacher_groups for select to authenticated using (teacher_id = public.current_teacher_id());
create policy self_read on public.class_sessions for select to authenticated using (teacher_id = public.current_teacher_id());

-- Parents: own row and own links.
create policy self_read on public.parents for select to authenticated using (id = public.current_parent_id());
create policy self_read on public.parent_students for select to authenticated using (parent_id = public.current_parent_id());

-- Notifications: own only; may mark as read.
create policy self_read on public.notifications for select to authenticated using (recipient_id = auth.uid());
create policy self_mark_read on public.notifications for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());

-- Update requests: students and parents create for their own scope and see their own.
create policy family_insert on public.progress_update_requests for insert to authenticated
  with check (public.family_can_see_student(student_id));
create policy self_read on public.progress_update_requests for select to authenticated
  using (requested_by = auth.uid() or public.family_can_see_student(student_id));

-- Interventions, reports, mappings, identities, audit log: admin_all only (no other policy).

-- Views run with the caller's rights (security_invoker), so RLS above applies to them too.
grant select on public.v_enrollment_progress to authenticated;

-- ===== supabase/migrations/0003_coordinator_role.sql
-- Leadership / coordination role. Kept in its own migration: a new enum value cannot be used
-- in the same transaction that adds it.
alter type public.app_role add value if not exists 'coordinator';
