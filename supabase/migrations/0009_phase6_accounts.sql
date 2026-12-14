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
