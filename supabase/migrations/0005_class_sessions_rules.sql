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
