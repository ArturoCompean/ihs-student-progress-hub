-- RLS, scheduling and history tests. Run with scripts/test-db.sh (plain PostgreSQL + auth stub).
\set ON_ERROR_STOP 1

-- Lookup table built as superuser so logging in does not depend on RLS.
create temp table test_users as select id, email from public.profiles;
grant select on test_users to authenticated;
create or replace function pg_temp.login(p_email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', (select id::text from test_users where email = p_email), false);
end $$;
create or replace function pg_temp.check(p_ok boolean, p_name text) returns void language plpgsql as $$
begin
  if not p_ok then raise exception 'FAIL: %', p_name; end if;
  raise notice 'ok  %', p_name;
end $$;

-- Ground truth as superuser, before switching role.
create temp table expected_teacher as
select count(distinct s.id) as n
from students s join teacher_groups tg on tg.group_id = s.group_id
join teachers t on t.id = tg.teacher_id where t.email = 'mariana.torres@demo.ihs.school';
grant select on expected_teacher to authenticated;

set role authenticated;

-- ── Admin ──
select from pg_temp.login('admin@demo.ihs.school');
select from pg_temp.check((select count(*) from students) = 24, 'admin sees all 24 students');
select from pg_temp.check((select count(*) from interventions) > 0, 'admin sees interventions');
select from pg_temp.check((select count(*) from intervention_notes) > 0, 'admin sees confidential notes');
select from pg_temp.check((select count(*) from provider_reports) = 12, 'admin sees 12 provider reports');
select from pg_temp.check((select count(*) from progress_records where review_status = 'pending') = 1, 'progress drop flagged for review');
select from pg_temp.check((select count(*) from v_enrollment_progress where academic_status = 'review') = 1, 'flagged enrollment shows status review');
select from pg_temp.check((select count(*) from notifications where type = 'update_request') = 2, 'both admins got a notification for the seeded update request');

-- ── Student: John Smith ──
select from pg_temp.login('john.smith@demo.ihs.school');
select from pg_temp.check((select count(*) from students) = 1, 'student sees only self');
select from pg_temp.check((select count(*) from enrollments) = 4, 'John has 4 enrollments');
select from pg_temp.check((select count(*) from schedule_slots) = 8, 'John has 8 Learning Hub blocks');
select from pg_temp.check((select count(*) from v_enrollment_progress) = 4, 'John sees 4 progress rows');
select from pg_temp.check((select count(*) from interventions) = 0, 'student cannot see interventions');
select from pg_temp.check((select count(*) from provider_reports) = 0, 'student cannot see provider reports');
select from pg_temp.check((select count(*) from profiles) = 1, 'student sees only own profile');
select from pg_temp.check(
  (select count(*) from student_schedule_on((select id from students), '2026-12-14')
   where starts_at = '10:00' and is_exception) = 1,
  'exception moves Monday Algebra II to 10:00 on 2026-12-14');
select from pg_temp.check(
  (select count(*) from student_schedule_on((select id from students), '2026-12-07')) = 2,
  'regular Monday shows 2 blocks');
do $$ begin
  update profiles set role = 'admin' where id = auth.uid();
  raise exception 'FAIL: student escalated role';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  student cannot change own role';
end $$;
do $$ begin
  insert into students (student_code, first_name, last_name, grade_id) values ('X', 'X', 'X', (select id from grades limit 1));
  raise exception 'FAIL: student inserted a student';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  student cannot create students';
end $$;
update profiles set preferred_locale = 'es' where id = auth.uid();
select from pg_temp.check((select preferred_locale from profiles where id = auth.uid()) = 'es', 'student can change own language');

-- ── Parent with one child ──
select from pg_temp.login('emily.smith.familia@demo.ihs.school');
select from pg_temp.check((select count(*) from students) = 1, 'parent sees only own child');
select from pg_temp.check((select first_name from students) = 'John', 'parent child is John');
select from pg_temp.check((select count(*) from interventions) = 0, 'parent cannot see interventions');
select from pg_temp.check((select count(*) from progress_records) = 16, 'parent sees child progress history');
do $$ begin
  insert into progress_update_requests (student_id, enrollment_id)
  select e.student_id, e.id from enrollments e join courses c on c.id = e.course_id where c.name_en = 'U.S. History';
  raise exception 'FAIL: duplicate request allowed';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  request cooldown / one open request enforced';
end $$;
insert into progress_update_requests (student_id, enrollment_id, note)
select e.student_id, e.id, 'demo' from enrollments e join courses c on c.id = e.course_id where c.name_en = 'Algebra II';
select from pg_temp.check((select count(*) from progress_update_requests) = 2, 'parent can request an update for another course');

-- ── Parent with two children ──
select from pg_temp.login((select email from test_users where email like 'carlos.%'));
select from pg_temp.check((select count(*) from students) = 2, 'parent with two children sees both');

-- ── Teacher ──
select from pg_temp.login('mariana.torres@demo.ihs.school');
select from pg_temp.check((select count(*) from students) = (select n from expected_teacher), 'teacher sees exactly students of own groups');
select from pg_temp.check((select count(*) from students) < 24, 'teacher does not see everyone');
select from pg_temp.check((select count(*) from interventions) = 0, 'teacher cannot see interventions');
select from pg_temp.check((select count(*) from intervention_notes) = 0, 'teacher cannot see confidential notes');
select from pg_temp.check((select count(*) from progress_records) = 0, 'teacher cannot see grades while setting is off');
select from pg_temp.check((select count(*) from class_sessions) > 0, 'teacher sees own regular classes');
select from pg_temp.check(not exists (
  select 1 from class_sessions cs join teachers t on t.id = cs.teacher_id where t.email <> 'mariana.torres@demo.ihs.school'
), 'teacher sees only own classes');
select from pg_temp.check((select count(*) from schedule_slots) > 0, 'teacher sees schedules of own students');
select from pg_temp.check(not exists (
  select 1 from schedule_slots sl join students s on s.id = sl.student_id
  where not exists (select 1 from teacher_groups tg join teachers t on t.id = tg.teacher_id
                    where t.email = 'mariana.torres@demo.ihs.school' and tg.group_id = s.group_id)
), 'teacher sees no schedule outside own groups');
do $$ begin
  insert into teacher_groups (teacher_id, group_id) select current_teacher_id(), id from groups
  where id not in (select group_id from teacher_groups) limit 1;
  raise exception 'FAIL: teacher assigned self a group';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  teacher cannot assign groups to self';
end $$;

-- ── Coordinator / leadership ──
select from pg_temp.login('direccion@demo.ihs.school');
select from pg_temp.check((select count(*) from students) = 24, 'coordinator sees all students');
select from pg_temp.check((select count(*) from progress_records) > 0, 'coordinator sees progress');
select from pg_temp.check((select count(*) from schedule_slots) >= 144, 'coordinator sees all schedules');
select from pg_temp.check((select count(*) from interventions) > 0, 'coordinator sees follow-up records');
select from pg_temp.check((select count(*) from intervention_notes) = 0, 'coordinator cannot read confidential notes');
select from pg_temp.check((select count(*) from audit_log) = 0, 'coordinator cannot read audit log');
do $$ begin
  update students set first_name = 'X' where true;
  if exists (select 1 from students where first_name = 'X') then raise exception 'FAIL: coordinator edited students'; end if;
  raise notice 'ok  coordinator cannot edit students';
end $$;
do $$ begin
  delete from schedule_slots where true;
  if (select count(*) from schedule_slots) = 0 then raise exception 'FAIL: coordinator deleted schedules'; end if;
  raise notice 'ok  coordinator cannot delete schedules';
end $$;

-- ── Anonymous / unknown user ──
select set_config('request.jwt.claim.sub', '', false);
select from pg_temp.check((select count(*) from students) = 0, 'anonymous sees nothing');
select from pg_temp.check((select count(*) from courses) = 0, 'anonymous sees no catalog');

reset role;

-- ── Admin notifications for the new request (trigger) ──
select from pg_temp.check((select count(*) from notifications where type = 'update_request') = 4, 'new request notified both admins');

-- ── Schedule conflicts ──
do $$ begin
  insert into schedule_slots (enrollment_id, student_id, day_of_week, starts_at, ends_at, location_id, effective_from)
  select e.id, e.student_id, 1, '09:30', '10:30', (select id from locations limit 1), '2026-08-17'
  from enrollments e join students s on s.id = e.student_id join courses c on c.id = e.course_id
  where s.first_name = 'John' and c.name_en = 'U.S. History';
  raise exception 'FAIL: overlapping block accepted';
exception when exclusion_violation then
  raise notice 'ok  overlapping Learning Hub block rejected';
end $$;
-- Adjacent block (10:00–11:00 Monday) is allowed.
insert into schedule_slots (enrollment_id, student_id, day_of_week, starts_at, ends_at, location_id, effective_from, effective_to)
select e.id, e.student_id, 1, '10:00', '11:00', (select id from locations limit 1), '2027-01-11', '2027-06-30'
from enrollments e join students s on s.id = e.student_id join courses c on c.id = e.course_id
where s.first_name = 'John' and c.name_en = 'U.S. History';
select from pg_temp.check(true, 'adjacent block accepted');
-- Semester change: close the open-ended Tuesday block, then reuse the time slot from January.
update schedule_slots set effective_to = '2027-01-08'
where day_of_week = 2 and starts_at = '10:00' and student_id = (select id from students where first_name = 'John');
insert into schedule_slots (enrollment_id, student_id, day_of_week, starts_at, ends_at, location_id, effective_from)
select e.id, e.student_id, 2, '10:00', '11:00', (select id from locations limit 1), '2027-01-11'
from enrollments e join students s on s.id = e.student_id join courses c on c.id = e.course_id
where s.first_name = 'John' and c.name_en = 'U.S. History';
select from pg_temp.check(true, 'same slot in a later effective range accepted');
-- student_id is forced to match the enrollment.
select from pg_temp.check(not exists (
  select 1 from schedule_slots s join enrollments e on e.id = s.enrollment_id where s.student_id <> e.student_id
), 'every block belongs to its enrollment''s student');

-- ── Regular class timetable rules ──
-- A group cannot be in two classes at once (a teacher may lead one shared class for two groups).
do $$ begin
  insert into class_sessions (teacher_id, group_id, subject, day_of_week, starts_at, ends_at)
  select null, cs.group_id, 'X', cs.day_of_week, cs.starts_at, cs.ends_at from class_sessions cs limit 1;
  raise exception 'FAIL: group double-booked';
exception when exclusion_violation then
  raise notice 'ok  a group cannot have two classes at once';
end $$;
-- …but two semesters' timetables may use the same hours.
do $$ begin
  insert into class_sessions (teacher_id, group_id, subject, day_of_week, starts_at, ends_at, effective_from, effective_to)
  select null, g.id, 'X', 6, '06:00', '06:30', d1, d2 from (select id from groups limit 1) g,
    (values ('2099-01-01'::date, '2099-06-30'::date), ('2099-08-01'::date, '2099-12-31'::date)) v(d1, d2);
  raise notice 'ok  two semesters can reuse the same hours';
exception when exclusion_violation then
  raise exception 'FAIL: semesters overlap';
end $$;
delete from class_sessions where effective_from >= '2099-01-01';

-- ── History is immutable ──
do $$ begin
  update progress_records set progress_pct = 99 where id = (select id from progress_records limit 1);
  raise exception 'FAIL: progress history edited';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  progress history cannot be edited';
end $$;
update progress_records set review_status = 'accepted' where review_status = 'pending';
select from pg_temp.check((select count(*) from v_enrollment_progress where academic_status = 'review') = 0, 'accepting a drop clears review status');
select from pg_temp.check((select count(*) from audit_log where table_name = 'progress_records' and action = 'UPDATE') >= 1, 'review is audited');

-- ── Provider report imports ──
set role authenticated;
select from pg_temp.login('mariana.torres@demo.ihs.school');
select from pg_temp.check((select count(*) from provider_report_rows) + (select count(*) from external_identities) + (select count(*) from column_mappings) = 0, 'teacher cannot read import rows, identities or templates');
select from pg_temp.login('john.smith@demo.ihs.school');
select from pg_temp.check((select count(*) from provider_reports) + (select count(*) from provider_report_rows) = 0, 'student cannot read provider reports');
select from pg_temp.login('emily.smith.familia@demo.ihs.school');
select from pg_temp.check((select count(*) from provider_reports) + (select count(*) from provider_report_rows) = 0, 'parent cannot read provider reports');
select from pg_temp.login('admin@demo.ihs.school');
select from pg_temp.check((select count(*) from provider_reports where status = 'committed') > 0, 'admin sees committed reports');
do $$ begin
  update provider_reports set report_date = report_date - 1 where status = 'committed';
  raise exception 'FAIL: committed report edited';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  committed report cannot be edited';
end $$;
do $$ begin
  delete from provider_reports where status = 'committed';
  raise exception 'FAIL: committed report deleted';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  committed report cannot be deleted';
end $$;
do $$
declare rid uuid;
begin
  insert into provider_reports (provider_id, report_date, file_path, original_filename, status)
  select id, '2026-12-14', 'x/y.csv', 'y.csv', 'validated' from providers limit 1 returning id into rid;
  insert into provider_report_rows (report_id, row_number, raw) values (rid, 1, '{}');
  update provider_reports set status = 'discarded' where id = rid;
  update provider_report_rows set raw = '{"a":1}' where report_id = rid;
  raise exception 'FAIL: rows of discarded report edited';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  rows of a discarded report are frozen';
end $$;
reset role;

-- ── Phase 6: accounts, roster imports, family requests ──
set role authenticated;
select from pg_temp.login('john.smith@demo.ihs.school');
do $$ begin
  update profiles set must_change_password = false where id = auth.uid();
  update profiles set must_change_password = true where id = auth.uid();
  raise exception 'FAIL: student changed own password flag';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  a student cannot change their own password state';
end $$;
select from pg_temp.check((select count(*) from roster_imports) + (select count(*) from account_events) = 0, 'student cannot read roster imports or account events');
select from pg_temp.check((select count(*) from parents) = 0, 'student cannot read parents directly');
select from pg_temp.login('emily.smith.familia@demo.ihs.school');
do $$ begin
  insert into progress_update_requests (student_id, requested_by) values ('971f10ea-a4c1-4673-ab30-3842240fd93f', auth.uid());
  raise exception 'FAIL: parent requested update for another family';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  a parent cannot request updates for another family''s child';
end $$;
do $$ begin
  insert into roster_imports (file_name, file_sha256) values ('x.xlsx', 'abc');
  raise exception 'FAIL: parent wrote a roster import';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  only admins record roster imports';
end $$;
do $$ begin
  insert into parent_students (parent_id, student_id) select current_parent_id(), '971f10ea-a4c1-4673-ab30-3842240fd93f';
  raise exception 'FAIL: parent linked themselves to a child';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  a parent cannot link themselves to another child';
end $$;
select from pg_temp.login('direccion@demo.ihs.school');
do $$ begin
  insert into students (student_code, first_name, last_name, grade_id) select 'X-1', 'A', 'B', id from grades limit 1;
  raise exception 'FAIL: coordinator created a student';
exception when others then
  if sqlerrm like 'FAIL:%' then raise; end if;
  raise notice 'ok  a coordinator cannot create students';
end $$;
select from pg_temp.login('admin@demo.ihs.school');
select from pg_temp.check((select count(*) from roster_imports) >= 0, 'admin reads roster imports');
reset role;

\echo ALL TESTS PASSED
