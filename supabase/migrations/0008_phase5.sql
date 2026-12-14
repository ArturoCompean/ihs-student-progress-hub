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
