-- 1119: audit courses (Digii comparison, row 4), colleges and universities only.
-- A course marked "audit" is attended and nothing else: no credits, no marks and no grade. The grade card says "Audit", or
-- "Audit not completed" when the attendance was short, and it never counts in SGPA, CGPA, credits or backlogs. A course that is
-- not marked (every course of today) is worked out exactly as before; test-1119 compares old and new.

alter table acad.course add column if not exists audit boolean not null default false;

create or replace function app.audit_course_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.audit is distinct from old.audit
     and exists (select 1 from exam.course_result r where r.course_id = new.id) then raise exception 'Results of this course are published: its type cannot change'; end if;
  if new.audit then new.credits := 0; end if;
  return new;
end $$;
revoke all on function app.audit_course_guard() from public, anon, authenticated;
drop trigger if exists trg_audit_course on acad.course;
create trigger trg_audit_course before insert or update of audit, credits on acad.course for each row execute function app.audit_course_guard();

create function pg_temp.swap(p_fn text, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare d text; n int; o oid;
begin
  select count(*), min(p.oid) into n, o from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname || '.' || p.proname = p_fn;
  if n <> 1 then raise exception '%: % functions of that name', p_fn, n; end if;
  d := replace(pg_get_functiondef(o), E'\r', '');
  n := (length(d) - length(replace(d, p_old, ''))) / length(p_old);
  if position(p_new in d) > 0 and (n = 0 or position(p_old in p_new) > 0) then return; end if;   -- run again: already exchanged
  if n <> p_times then raise exception '%: found % times, expected %: %', p_fn, n, p_times, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
do $$

begin
  -- an audit course has no scheme and no parts; it is complete as soon as the semester is worked out
  perform pg_temp.swap('public.compute_course_results', 'p.eval_scheme_id sch, r.status = ''withdrawn'' wd,', 'case when c.audit then null else p.eval_scheme_id end sch, c.audit aud, r.status = ''withdrawn'' wd,');
  perform pg_temp.swap('public.compute_course_results', 'case when g.wd then ''W'' when pt.ese_absent',
    'case when g.wd then ''W'' when g.aud then case when exists (select 1 from app.short_items(p_semester, array[g.sid]) sh join public.subject ss on ss.id = sh.subject_id where ss.course_id = g.course_id) then ''Audit not completed'' else ''Audit'' end when pt.ese_absent');
  perform pg_temp.swap('public.compute_course_results', 'case when g.wd then false else r.ok end', 'case when g.wd then false when g.aud then true else r.ok end');
  perform pg_temp.swap('public.compute_course_results', 'case when g.wd then ''withdrawn'' when g.sch is null', 'case when g.wd then ''withdrawn'' when g.aud then ''pass'' when g.sch is null');
  -- internal marks of an audit course are not waited for
  perform pg_temp.swap('public.check_cia_signoff', 'join public.semester s on s.id = r.semester_id', 'join acad.course aud on aud.id = pc.course_id and not aud.audit join public.semester s on s.id = r.semester_id', 2);
  -- no cut-offs, revaluation or improvement
  perform pg_temp.swap('public.relative_courses', 'join acad.course c on c.id = g.cid', 'join acad.course c on c.id = g.cid and not c.audit');
  perform pg_temp.swap('public.request_revaluation', 'if cr.attempt > 1 then', 'if cr.grade like ''Audit%'' then raise exception ''An audit course has no marks to revalue''; end if;' || E'\n  if cr.attempt > 1 then');
  perform pg_temp.swap('public.register_backlogs', 's.kind = ''improvement'' and l.passed and l.attempt = 1', 's.kind = ''improvement'' and l.passed and l.grade not like ''Audit%'' and l.attempt = 1');
  -- a compulsory audit course that was not attended is still to be done before the degree
  perform pg_temp.swap('app.degree_audit_rows', 'and cr.counts and cr.passed),', 'and cr.counts and cr.passed and cr.grade <> ''Audit not completed''),');
  perform pg_temp.swap('app.promotion_standing', 'and cr.counts and cr.passed),', 'and cr.counts and cr.passed and cr.grade <> ''Audit not completed''),');
  -- pass percentages are of courses with a result
  perform pg_temp.swap('public.he_department_detail', 'r.published_at is not null and r.counts', 'r.published_at is not null and r.counts and r.grade not like ''Audit%''');
  perform pg_temp.swap('public.he_department_summary', 'r.published_at is not null and r.counts', 'r.published_at is not null and r.counts and r.grade not like ''Audit%''');
  perform pg_temp.swap('public.he_head_summary', 'r.published_at is not null and r.counts', 'r.published_at is not null and r.counts and r.grade not like ''Audit%''');
end $$;
drop function pg_temp.swap(text, text, text, int);
notify pgrst, 'reload schema';
