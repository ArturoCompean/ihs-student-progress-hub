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
