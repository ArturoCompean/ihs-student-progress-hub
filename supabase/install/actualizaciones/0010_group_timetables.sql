-- ACTUALIZACIÓN 0010_group_timetables. Generado por scripts/build-install-sql.sh. Copia TODO y presiona Run (una sola vez).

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
