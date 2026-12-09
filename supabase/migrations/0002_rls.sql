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
