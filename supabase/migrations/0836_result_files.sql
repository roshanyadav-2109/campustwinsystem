-- 0836: marks files. Each student's published marks (what the Progress page shows a student or a parent) are kept as one small
-- JSON file in R2 (bucket eternity-results, key marks/v1/<student id>.json), so a result day is answered by file reads, not
-- by the database. docs/strategy/system-design-for-scale.md §4.2 and §5 (result day).
--
-- Measured on the sandbox (6 Dec 2026, 364 students and parents): the view read as the student costs 394 ms of database time
-- on average (827 ms at most); building the same rows here costs 1.2 ms. The file is the view's rows exactly: a student sees
-- marks of published assessments only, and the change from the previous mark (delta, prev_percent) is counted over those
-- only, as the row rules make the view do.
--
-- How a file stays right:
--   - any change that alters what a student sees marks the student due (statement triggers below: marks; assessments
--     published, withdrawn or edited; subject, year and assessment-type names and switches);
--   - the jobs Worker (eternity-jobs, relay) calls result_files_take every few seconds: it takes due students (marked taken,
--     skip-locked), builds their files here and returns only those that differ from the last one written (a checksum), then
--     writes them to R2 and reports them to result_files_done, which clears a due row only if no newer change came meanwhile;
--   - a student no longer on the books returns no file: the Worker deletes it;
--   - every night at 02:30 IST every student with published marks is marked due once more: unchanged files are not written
--     again, so this costs no storage writes;
--   - the Worker also writes marks/v1/_beat.json: the time, and per school the oldest change not yet in a file. The page uses
--     a file only if that beat is under 3 minutes old and the file was built after the school's oldest pending change;
--     otherwise it reads the database as before. A stopped relay therefore never shows old marks.
-- Holds, approvals of semester results, ranks and everything else on the page stay live reads.
-- Undo: data/migrations/revert/0836_revert.sql on the server (the page then reads the database, as the beat goes stale).

create table if not exists app.result_file_due (
  student_id bigint primary key,
  school_id bigint not null,
  since timestamptz not null default clock_timestamp(),
  taken_at timestamptz
);
create index if not exists result_file_due_since on app.result_file_due (since);
revoke all on app.result_file_due from public, anon, authenticated;

create table if not exists app.result_file_sum (
  student_id bigint primary key,
  sum text not null,
  written_at timestamptz not null default now()
);
revoke all on app.result_file_sum from public, anon, authenticated;

-- The file of one student: null when the student is gone.
create or replace function app.result_file_body(p_student bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('v', 1, 'student_id', st.id, 'school_id', st.school_id, 'trend',
    (select coalesce(jsonb_agg(to_jsonb(t) order by t.assessed_on, t.assessment_id, t.subject_id), '[]'::jsonb) from (
       select d.subject_id, d.subject_name, d.subject_code, d.assessment_id, d.assessment_name, d.assessed_on, d.percent,
              round(d.percent - lag(d.percent) over w, 2) as delta, lag(d.percent) over w as prev_percent,
              d.band, d.year_name, d.academic_year_id, d.is_current, d.term
       from exam.v_mark_detail d join exam.assessment a on a.id = d.assessment_id
       where d.student_id = st.id and a.is_published and d.is_numeric and d.marks_obtained is not null
       window w as (partition by d.student_id, d.subject_id order by d.assessed_on, d.assessment_id)) t))
  from public.student st where st.id = p_student;
$$;
revoke all on function app.result_file_body(bigint) from public, anon, authenticated;

-- Mark students due (a newer change moves "since" on and frees a taken row, so the take in flight does not clear it).
create or replace function app.result_files_mark(p_students bigint[]) returns void
language sql security definer set search_path = '' as $$
  insert into app.result_file_due (student_id, school_id)
  select st.id, st.school_id from public.student st where st.id = any(p_students)
  union
  -- a student just deleted: due all the same, so the file goes (school from the last file written is not needed: 0 = none)
  select s, 0 from unnest(p_students) s where s is not null and not exists (select 1 from public.student st where st.id = s)
  on conflict (student_id) do update set since = clock_timestamp(), taken_at = null;
$$;
revoke all on function app.result_files_mark(bigint[]) from public, anon, authenticated;

-- Marks: inserted, changed or deleted on a published assessment (or with the assessment gone, deleted with it).
create or replace function app.rf_mark_ins() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(select distinct n.student_id from new_rows n
    join exam.assessment a on a.id = n.assessment_id where a.is_published));
  return null;
end $$;
create or replace function app.rf_mark_upd() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(
    select x.student_id from old_rows o join new_rows n on n.id = o.id
      cross join lateral (values (o.student_id, o.assessment_id), (n.student_id, n.assessment_id)) x(student_id, assessment_id)
      join exam.assessment a on a.id = x.assessment_id
    where a.is_published
      and (o.marks_obtained, o.is_absent, o.student_id, o.assessment_id) is distinct from (n.marks_obtained, n.is_absent, n.student_id, n.assessment_id)));
  return null;
end $$;
create or replace function app.rf_mark_del() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(select distinct o.student_id from old_rows o
    left join exam.assessment a on a.id = o.assessment_id where a.id is null or a.is_published));
  return null;
end $$;

-- Assessments: published or withdrawn, or a published one edited in anything the file shows.
create or replace function app.rf_assessment_upd() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(
    select distinct m.student_id from old_rows o join new_rows n on n.id = o.id join exam.mark m on m.assessment_id = n.id
    where (o.is_published or n.is_published)
      and (o.is_published, o.name, o.assessed_on, o.term, o.max_marks, o.subject_id, o.section_id, o.academic_year_id, o.assessment_type_id)
          is distinct from (n.is_published, n.name, n.assessed_on, n.term, n.max_marks, n.subject_id, n.section_id, n.academic_year_id, n.assessment_type_id)));
  return null;
end $$;

-- Names and switches the file carries: subject name and code, year name and "current", assessment type "numeric".
create or replace function app.rf_subject_upd() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(
    select distinct m.student_id from old_rows o join new_rows n on n.id = o.id
      join exam.assessment a on a.subject_id = n.id and a.is_published join exam.mark m on m.assessment_id = a.id
    where (o.name, o.code) is distinct from (n.name, n.code)));
  return null;
end $$;
create or replace function app.rf_year_upd() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(
    select distinct m.student_id from old_rows o join new_rows n on n.id = o.id
      join exam.assessment a on a.academic_year_id = n.id and a.is_published join exam.mark m on m.assessment_id = a.id
    where (o.name, o.is_current) is distinct from (n.name, n.is_current)));
  return null;
end $$;
create or replace function app.rf_type_upd() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app.result_files_mark(array(
    select distinct m.student_id from old_rows o join new_rows n on n.id = o.id
      join exam.assessment a on a.assessment_type_id = n.id and a.is_published join exam.mark m on m.assessment_id = a.id
    where o.is_numeric is distinct from n.is_numeric));
  return null;
end $$;
revoke all on function app.rf_mark_ins(), app.rf_mark_upd(), app.rf_mark_del(), app.rf_assessment_upd(), app.rf_subject_upd(),
  app.rf_year_upd(), app.rf_type_upd() from public, anon, authenticated;

drop trigger if exists result_file_insert on exam.mark;
create trigger result_file_insert after insert on exam.mark referencing new table as new_rows for each statement execute function app.rf_mark_ins();
drop trigger if exists result_file_update on exam.mark;
create trigger result_file_update after update on exam.mark referencing old table as old_rows new table as new_rows for each statement execute function app.rf_mark_upd();
drop trigger if exists result_file_delete on exam.mark;
create trigger result_file_delete after delete on exam.mark referencing old table as old_rows for each statement execute function app.rf_mark_del();
drop trigger if exists result_file_update on exam.assessment;
create trigger result_file_update after update on exam.assessment referencing old table as old_rows new table as new_rows for each statement execute function app.rf_assessment_upd();
drop trigger if exists result_file_update on public.subject;
create trigger result_file_update after update on public.subject referencing old table as old_rows new table as new_rows for each statement execute function app.rf_subject_upd();
drop trigger if exists result_file_update on public.academic_year;
create trigger result_file_update after update on public.academic_year referencing old table as old_rows new table as new_rows for each statement execute function app.rf_year_upd();
drop trigger if exists result_file_update on exam.assessment_type;
create trigger result_file_update after update on exam.assessment_type referencing old table as old_rows new table as new_rows for each statement execute function app.rf_type_upd();

-- Every student with published marks, due (the first fill, and the nightly check).
create or replace function app.result_files_all() returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  insert into app.result_file_due (student_id, school_id)
  select distinct m.student_id, m.school_id from exam.mark m join exam.assessment a on a.id = m.assessment_id where a.is_published
  on conflict (student_id) do update set since = clock_timestamp(), taken_at = null;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function app.result_files_all() from public, anon, authenticated;

-- The Worker's two calls. take: up to p_limit due students (a taken row not reported within 10 minutes is taken again).
-- Each item: s (student), since, sum (null = student gone: delete the file), body (only when it differs from the last written).
create or replace function public.result_files_take(p_limit int default 100) returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '20s' as $$
declare v jsonb;
begin
  with picked as (
    select d.student_id from app.result_file_due d
    where d.taken_at is null or d.taken_at < now() - interval '10 minutes'
    order by d.since limit greatest(1, least(coalesce(p_limit, 100), 500))
    for update skip locked),
  upd as (
    update app.result_file_due d set taken_at = now() from picked p where d.student_id = p.student_id
    returning d.student_id, d.since)
  select coalesce(jsonb_agg(jsonb_build_object('s', u.student_id, 'since', u.since, 'sum', x.sum,
           'body', case when x.sum is not null and x.sum is distinct from fs.sum then x.body || jsonb_build_object('built', now()) end)), '[]'::jsonb)
    into v
  from upd u
  cross join lateral (select b as body, md5(b::text) as sum from app.result_file_body(u.student_id) b) x
  left join app.result_file_sum fs on fs.student_id = u.student_id;
  return v;
end $$;
revoke all on function public.result_files_take(int) from public, anon, authenticated;
grant execute on function public.result_files_take(int) to service_role;

-- done: the items written (or deleted, sum null); returns, per school, the oldest change not yet in a file.
create or replace function public.result_files_done(p_done jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  insert into app.result_file_sum (student_id, sum, written_at)
  select (x ->> 's')::bigint, x ->> 'sum', now() from jsonb_array_elements(coalesce(p_done, '[]'::jsonb)) x where x ->> 'sum' is not null
  on conflict (student_id) do update set sum = excluded.sum, written_at = now();
  delete from app.result_file_sum fs using jsonb_array_elements(coalesce(p_done, '[]'::jsonb)) x
   where x ->> 'sum' is null and fs.student_id = (x ->> 's')::bigint;
  delete from app.result_file_due d using jsonb_array_elements(coalesce(p_done, '[]'::jsonb)) x
   where d.student_id = (x ->> 's')::bigint and d.since = (x ->> 'since')::timestamptz;
  return public.result_files_pending();
end $$;
revoke all on function public.result_files_done(jsonb) from public, anon, authenticated;
grant execute on function public.result_files_done(jsonb) to service_role;

-- Per school, the oldest change not yet in a file ({} = all files current).
create or replace function public.result_files_pending() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(school_id::text, oldest), '{}'::jsonb)
  from (select school_id, min(since) oldest from app.result_file_due group by school_id) s;
$$;
revoke all on function public.result_files_pending() from public, anon, authenticated;
grant execute on function public.result_files_pending() to service_role;

select cron.unschedule('result-files-nightly') where exists (select 1 from cron.job where jobname = 'result-files-nightly');
select cron.schedule('result-files-nightly', '0 21 * * *', 'select app.result_files_all()');

-- the first fill
select app.result_files_all();
