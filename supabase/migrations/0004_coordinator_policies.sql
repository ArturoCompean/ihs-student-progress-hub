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
