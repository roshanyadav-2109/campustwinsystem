-- 0510 (CT-E 1/3): data migration importers for CampusTwin, with preview, row-level errors and safe re-run.
--   public.ct_import(kind, rows, commit, source, file)  one entry point for the setup imports that had no importer yet:
--     classes (+ sections, schools) | programmes (+ departments, colleges) | subjects (+ class links, schools) | courses (colleges)
--     fee_heads | opening_balances | marks (past marks, schools) | results (past course results, colleges)
--     hostel_rooms | hostel_allocations | routes (+ stops) | riders
--   Students (with guardians), staff and the library catalogue keep their existing importers (students/manage, settings/teachers,
--   library actions); the new import screen feeds them through the same column mapping and presets.
--   ct_import is SECURITY INVOKER: every write goes through the table's own row security (office / finance / library / transport /
--   ERP coordinator, as the existing screens), so an importer can never do more than its user. A friendly role check comes first.
--   Only past course results (course_result has no direct write policy) use a definer helper that checks the exams lead.
--   Re-run safety: every row is matched on a natural key (class name, programme code + regulation, subject / course code, fee head
--   name, one "Opening balance" invoice per student and year, assessment = section + subject + year + exam name, course result =
--   semester + student + course + attempt, hostel + room name, one open bed per student, route code + stop number, one route per
--   student and year). A second run changes nothing it already wrote; rows with problems are skipped and listed with their line.
--   Each committed run is logged in public.ct_import_run (audited by log_change).
-- Needs 0272 (ERP coordinator), 0317 (transport), 0263 setup tables. Idempotent.

-- ============================================================ helpers
create or replace function public.ct_parse_date(p text) returns date
language plpgsql immutable set search_path = '' as $$
declare s text := btrim(coalesce(p, '')); m text[]; d date;
begin
  if s = '' then return null; end if;
  m := regexp_match(s, '^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$');
  if m is not null then
    begin d := make_date(m[1]::int, m[2]::int, m[3]::int); exception when others then return null; end;
    return d;
  end if;
  m := regexp_match(s, '^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$');
  if m is not null then
    begin d := make_date(m[3]::int, m[2]::int, m[1]::int); exception when others then return null; end;
    return d;
  end if;
  return null;
end $$;

create or replace function public.ct_parse_num(p text) returns numeric
language sql immutable set search_path = '' as $$
  select case when replace(btrim(coalesce(p, '')), ',', '') ~ '^-?\d{1,12}(\.\d{1,4})?$' then replace(btrim(p), ',', '')::numeric end
$$;

create or replace function public.ct_parse_bool(p text) returns boolean
language sql immutable set search_path = '' as $$
  select case when lower(btrim(coalesce(p, ''))) in ('y', 'yes', 'true', '1', 'pass', 'passed', 'p') then true
              when lower(btrim(coalesce(p, ''))) in ('n', 'no', 'false', '0', 'fail', 'failed', 'f') then false end
$$;
grant execute on function public.ct_parse_date(text), public.ct_parse_num(text), public.ct_parse_bool(text) to authenticated, service_role;

-- ============================================================ run log
create table if not exists public.ct_import_run (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school (id) on delete cascade,
  kind       text not null check (char_length(kind) <= 40),
  source     text check (source is null or char_length(source) <= 40),
  file_name  text check (file_name is null or char_length(file_name) <= 200),
  label      text,
  total      integer not null default 0,
  added      integer not null default 0,
  updated    integer not null default 0,
  failed     integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists ct_import_run_school on public.ct_import_run (school_id, id desc);
alter table public.ct_import_run enable row level security;
drop policy if exists tenant_isolation on public.ct_import_run;
create policy tenant_isolation on public.ct_import_run as restrictive for all to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists ct_import_run_read on public.ct_import_run;
create policy ct_import_run_read on public.ct_import_run for select to authenticated
  using ((select app.is_office()) or (select app.is_erp_coordinator()) or (select app.is_head()) or (select app.is_finance()) or (select app.is_library())
         or (select app.is_transport_admin()));
revoke all on public.ct_import_run from public, anon, authenticated;
grant select on public.ct_import_run to authenticated;
grant all on public.ct_import_run to service_role;
drop trigger if exists trg_log_change on public.ct_import_run;
create trigger trg_log_change after insert or update or delete on public.ct_import_run for each row execute function public.log_change('Data import');

-- staff of this institution only; the counts come from ct_import itself
create or replace function public._ct_import_log(p_kind text, p_source text, p_file text, p_total int, p_added int, p_updated int, p_failed int) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if public.current_school_id() is null or app.my_staff_id() is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  insert into public.ct_import_run (school_id, kind, source, file_name, label, total, added, updated, failed)
  values (public.current_school_id(), left(p_kind, 40), left(nullif(btrim(p_source), ''), 40), left(nullif(btrim(p_file), ''), 200),
          left('Import ' || p_kind || ': ' || p_added || ' added, ' || p_updated || ' updated, ' || p_failed || ' skipped', 160),
          greatest(p_total, 0), greatest(p_added, 0), greatest(p_updated, 0), greatest(p_failed, 0))
  returning id into v;
  return v;
end $$;
revoke all on function public._ct_import_log(text, text, text, int, int, int, int) from public, anon;
grant execute on function public._ct_import_log(text, text, text, int, int, int, int) to authenticated;

-- ============================================================ past course results (colleges): definer, exams lead only
create or replace function public._ct_import_results(p_rows jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_out jsonb;
begin
  if v_school is null or not (app.is_exams_lead() or app.is_erp_coordinator()) then
    raise exception 'Only the exam cell, the office or the ERP coordinator can import past results' using errcode = '42501'; end if;
  if not public.is_higher_ed(v_school) then raise exception 'Past course results are for colleges and universities'; end if;
  with r as (
    select x.line, btrim(coalesce(x.admission_no, '')) adm, upper(btrim(coalesce(x.course_code, ''))) cc, btrim(coalesce(x.academic_year, '')) yr,
           lower(btrim(coalesce(x.term, ''))) term, upper(btrim(coalesce(x.grade, ''))) grade, public.ct_parse_num(x.grade_point) pt,
           x.grade_point pt_raw, public.ct_parse_num(x.credits) cr, x.credits cr_raw, public.ct_parse_bool(x.passed) passed, x.passed passed_raw,
           public.ct_parse_num(x.attempt) att, x.attempt att_raw, public.ct_parse_num(x.cia) cia, public.ct_parse_num(x.ese) ese
      from jsonb_to_recordset(p_rows) x(line int, admission_no text, course_code text, academic_year text, term text, grade text, grade_point text,
                                        credits text, passed text, attempt text, cia text, ese text)),
  j as (
    select r.*, s.id sid, c.id cid, c.credits ccr, m.id semid,
           row_number() over (partition by r.adm, r.cc, r.yr, r.term, coalesce(r.att, 1) order by r.line) dup
      from r
      left join public.student s on s.school_id = v_school and (upper(s.admission_no) = upper(r.adm) or upper(s.university_reg_no) = upper(r.adm))
      left join public.course c on c.school_id = v_school and upper(c.code) = r.cc
      left join public.academic_year y on y.school_id = v_school and lower(y.name) = lower(r.yr)
      left join public.semester m on m.school_id = v_school and m.academic_year_id = y.id and m.kind = r.term),
  e as (
    select j.*, array_remove(array[
      case when j.adm = '' then 'Admission no is missing' when j.sid is null then 'No student with admission no ' || j.adm end,
      case when j.cc = '' then 'Course code is missing' when j.cid is null then 'No course with code ' || j.cc end,
      case when j.yr = '' or j.term = '' then 'Academic year and term (odd, even or summer) are needed'
           when j.semid is null then 'No ' || j.term || ' semester in ' || j.yr end,
      case when j.grade = '' then 'Grade is missing' when char_length(j.grade) > 4 then 'Grade should be like A+, B or F' end,
      case when j.pt is null or j.pt < 0 or j.pt > 10 then 'Grade point should be a number from 0 to 10' end,
      case when btrim(coalesce(j.cr_raw, '')) <> '' and (j.cr is null or j.cr < 0 or j.cr > 30) then 'Credits should be a number from 0 to 30' end,
      case when btrim(coalesce(j.passed_raw, '')) <> '' and j.passed is null then 'Passed should be Yes or No' end,
      case when btrim(coalesce(j.att_raw, '')) <> '' and (j.att is null or j.att not between 1 and 9 or j.att <> trunc(j.att)) then 'Attempt should be 1 to 9' end,
      case when j.dup > 1 then 'This result appears twice in the file' end], null) errs
      from j),
  f as (
    select e.*, cr0.id existing, cr0.grade old_grade, cr0.point old_point
      from e left join public.course_result cr0 on cr0.semester_id = e.semid and cr0.student_id = e.sid and cr0.course_id = e.cid and cr0.attempt = coalesce(e.att, 1)::smallint),
  w as (
    insert into public.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, ese, grade, point, passed, kind, counts)
    select v_school, f.semid, f.sid, f.cid, coalesce(f.att, 1)::smallint, coalesce(f.cr, f.ccr), f.cia, f.ese, f.grade, f.pt,
           coalesce(f.passed, f.pt > 0), case when coalesce(f.att, 1) > 1 then 'supplementary' else 'regular' end, true
      from f where p_commit and cardinality(f.errs) = 0
    on conflict (semester_id, student_id, course_id, attempt) do update set grade = excluded.grade, point = excluded.point, passed = excluded.passed,
      credits = excluded.credits, cia = coalesce(excluded.cia, public.course_result.cia), ese = coalesce(excluded.ese, public.course_result.ese)
      where (public.course_result.grade, public.course_result.point, public.course_result.passed) is distinct from (excluded.grade, excluded.point, excluded.passed)
    returning 1)
  select jsonb_agg(jsonb_build_object('line', f.line, 'errors', to_jsonb(f.errs),
           'action', case when cardinality(f.errs) > 0 then 'error' when f.existing is null then 'new'
                          when (f.old_grade, f.old_point) is not distinct from (f.grade, f.pt) then 'same' else 'update' end) order by f.line)
         || jsonb_build_array(jsonb_build_object('written', (select count(*) from w)))
    into v_out from f;
  return coalesce(v_out, '[]'::jsonb);
end $$;
revoke all on function public._ct_import_results(jsonb, boolean) from public, anon;
grant execute on function public._ct_import_results(jsonb, boolean) to authenticated;

-- ============================================================ the entry point (SECURITY INVOKER: row security decides every write)
create or replace function public.ct_import(p_kind text, p_rows jsonb, p_commit boolean default false, p_source text default null, p_file text default null)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_school bigint := public.current_school_id();
  v_year bigint := app.current_year_id();
  v_he boolean;
  v_res jsonb;   -- array of {line, action, errors}
  v_n int;
  v_added int; v_updated int; v_failed int;
begin
  if v_school is null then raise exception 'Sign in again' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'There are no rows to import'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n = 0 then raise exception 'There are no rows to import'; end if;
  if v_n > 2000 then raise exception 'Please import at most 2000 rows at a time'; end if;
  v_he := public.is_higher_ed(v_school);

  -- who may: the same people the table's own rules allow (a friendly message before the database refuses)
  if p_kind in ('classes', 'subjects') then
    if v_he then raise exception 'Colleges and universities import programmes and courses instead'; end if;
    if not (app.is_admin_scope() or app.is_erp_coordinator()) then raise exception 'Only the office, the head or the ERP coordinator can import this' using errcode = '42501'; end if;
  elsif p_kind in ('programmes', 'courses') then
    if not v_he then raise exception 'Programmes and courses are for colleges and universities'; end if;
    if not (app.is_office() or app.is_erp_coordinator()) then raise exception 'Only the office or the ERP coordinator can import this' using errcode = '42501'; end if;
  elsif p_kind in ('fee_heads', 'opening_balances') then
    if not app.is_finance() then raise exception 'Only the office or the finance head can import fees' using errcode = '42501'; end if;
  elsif p_kind = 'marks' then
    if v_he then raise exception 'Colleges import past course results instead'; end if;
    if not app.is_office() then raise exception 'Only the office can import past marks' using errcode = '42501'; end if;
  elsif p_kind = 'results' then
    null;  -- checked inside _ct_import_results
  elsif p_kind in ('hostel_rooms', 'hostel_allocations') then
    if not app.is_office() then raise exception 'Only the office can import hostel rooms and allocations' using errcode = '42501'; end if;
  elsif p_kind in ('routes', 'riders') then
    if not (app.is_transport_admin() or coalesce(app.ops_transport_admin(), false)) then
      raise exception 'Only the office or the transport head can import routes and riders' using errcode = '42501'; end if;
  else
    raise exception 'Unknown import %', p_kind;
  end if;
  if p_kind in ('opening_balances', 'marks', 'hostel_allocations', 'riders') and v_year is null then
    raise exception 'There is no current academic year set up yet'; end if;

  -- ---------------------------------------------------------------- classes + sections (schools)
  if p_kind = 'classes' then
    with r as (
      select x.line, btrim(coalesce(x.class, '')) nm, x.level lvl_raw,
             case when btrim(coalesce(x.level, '')) ~ '^-?\d{1,2}$' then btrim(x.level)::int end lvl,
             lower(btrim(coalesce(x.stage, ''))) stg,
             array(select distinct upper(btrim(s)) from unnest(regexp_split_to_array(coalesce(x.sections, ''), '\s*[,;/|]\s*')) s where btrim(s) <> '') secs
        from jsonb_to_recordset(p_rows) x(line int, class text, level text, stage text, sections text)),
    j as (
      select r.*, c.id cid, c.level clevel, o.name other_name,
             row_number() over (partition by lower(r.nm) order by r.line) dup, row_number() over (partition by r.lvl order by r.line) dupl
        from r left join public.class c on c.school_id = v_school and lower(c.name) = lower(r.nm)
               left join public.class o on o.school_id = v_school and o.level = r.lvl and lower(o.name) <> lower(r.nm)),
    e as (
      select j.*, array_remove(array[
        case when j.nm = '' then 'Class is missing' when char_length(j.nm) > 20 then 'Class name is too long' end,
        case when j.lvl is null then 'Level should be a whole number, like 8 for class VIII' when j.lvl not between -3 and 14 then 'Level should be from -3 to 14' end,
        case when j.other_name is not null then 'Level ' || j.lvl || ' is already class ' || j.other_name end,
        case when j.cid is not null and j.clevel <> j.lvl then 'Class ' || j.nm || ' already has level ' || j.clevel end,
        case when j.stg <> '' and j.stg not in ('foundational', 'preparatory', 'middle', 'senior') then 'Stage should be Foundational, Preparatory, Middle or Senior' end,
        case when exists (select 1 from unnest(j.secs) s where char_length(s) > 10) then 'A section name is too long' end,
        case when j.dup > 1 then 'This class appears twice in the file' when j.dupl > 1 and j.lvl is not null then 'Level ' || j.lvl || ' appears twice in the file' end], null) errs
        from j),
    ins as (
      insert into public.class (name, level, stage)
      select e.nm, e.lvl, (case when e.stg <> '' then e.stg
                                when e.lvl <= 2 then 'foundational' when e.lvl <= 5 then 'preparatory' when e.lvl <= 8 then 'middle' else 'senior' end)::public.nep_stage
        from e where p_commit and cardinality(e.errs) = 0 and e.cid is null
      returning id, name),
    allc as (select e.line, coalesce(e.cid, i.id) cid, e.secs, e.errs from e left join ins i on lower(i.name) = lower(e.nm)),
    secs as (
      insert into public.section (class_id, name)
      select a.cid, s from allc a, unnest(a.secs) s where p_commit and cardinality(a.errs) = 0 and a.cid is not null
      on conflict (class_id, name) do nothing returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.cid is null then 'new'
                            when exists (select 1 from unnest(e.secs) s where not exists (select 1 from public.section x where x.class_id = e.cid and upper(x.name) = s)) then 'update'
                            else 'same' end) order by e.line)
      into v_res from e where (select count(*) from secs) >= 0;

  -- ---------------------------------------------------------------- programmes (+ departments)
  elsif p_kind = 'programmes' then
    with r as (
      select x.line, upper(btrim(coalesce(x.code, ''))) code, btrim(coalesce(x.name, '')) nm, lower(btrim(coalesce(x.level, 'ug'))) lvl,
             public.ct_parse_num(x.years) yrs, public.ct_parse_num(x.semesters) sems, public.ct_parse_num(x.intake) intake, x.intake intake_raw,
             coalesce(nullif(btrim(coalesce(x.regulation, '')), ''), 'R2024') reg,
             upper(btrim(coalesce(x.department_code, ''))) dcode, btrim(coalesce(x.department_name, '')) dname
        from jsonb_to_recordset(p_rows) x(line int, code text, name text, level text, years text, semesters text, intake text, regulation text,
                                          department_code text, department_name text)),
    j as (
      select r.*, p.id pid, p.name pname, d.id did, row_number() over (partition by r.code, r.reg order by r.line) dup
        from r left join public.programme p on p.school_id = v_school and upper(p.code) = r.code and p.regulation = r.reg
               left join public.department d on d.school_id = v_school and upper(d.code) = r.dcode),
    e as (
      select j.*, array_remove(array[
        case when j.code = '' then 'Code is missing' when char_length(j.code) > 16 then 'Code is at most 16 characters' end,
        case when j.nm = '' then 'Name is missing' when char_length(j.nm) > 100 then 'Name is too long' end,
        case when j.lvl not in ('diploma', 'ug', 'pg', 'phd') then 'Level should be Diploma, UG, PG or PhD' end,
        case when j.yrs is null or j.yrs not between 1 and 6 or j.yrs <> trunc(j.yrs) then 'Years should be 1 to 6' end,
        case when j.sems is null or j.sems not between 1 and 12 or j.sems <> trunc(j.sems) then 'Semesters should be 1 to 12' end,
        case when btrim(coalesce(j.intake_raw, '')) <> '' and (j.intake is null or j.intake not between 0 and 10000) then 'Intake should be a number' end,
        case when char_length(j.reg) > 20 then 'Regulation is too long' end,
        case when j.dcode <> '' and j.did is null and j.dname = '' then 'No department ' || j.dcode || ' (add a Department name column to create it)'
             when j.dcode <> '' and char_length(j.dcode) > 12 then 'Department code is at most 12 characters' end,
        case when j.dup > 1 then 'This programme appears twice in the file' end], null) errs
        from j),
    dep as (
      insert into public.department (code, name)
      select distinct on (e.dcode) e.dcode, left(e.dname, 80) from e where p_commit and cardinality(e.errs) = 0 and e.dcode <> '' and e.did is null
      on conflict (school_id, code) do nothing returning id, code),
    up as (
      insert into public.programme (code, name, level, years, semesters, intake, regulation, department_id)
      select e.code, e.nm, e.lvl, e.yrs::smallint, e.sems::smallint, e.intake::int, e.reg,
             coalesce(e.did, (select d.id from dep d where d.code = e.dcode))
        from e where p_commit and cardinality(e.errs) = 0
      on conflict (school_id, code, regulation) do update set name = excluded.name, level = excluded.level, years = excluded.years, semesters = excluded.semesters,
        intake = coalesce(excluded.intake, public.programme.intake), department_id = coalesce(excluded.department_id, public.programme.department_id)
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.pid is null then 'new' else 'update' end) order by e.line)
      into v_res from e where (select count(*) from up) >= 0;

  -- ---------------------------------------------------------------- subjects (+ class links, schools)
  elsif p_kind = 'subjects' then
    with r as (
      select x.line, upper(btrim(coalesce(x.code, ''))) code, btrim(coalesce(x.name, '')) nm,
             array(select distinct btrim(s) from unnest(regexp_split_to_array(coalesce(x.classes, ''), '\s*[,;|]\s*')) s where btrim(s) <> '') cls
        from jsonb_to_recordset(p_rows) x(line int, code text, name text, classes text)),
    j as (
      select r.*, s.id sid, s.name sname, row_number() over (partition by r.code order by r.line) dup,
             array(select c from unnest(r.cls) c where not exists (select 1 from public.class k where k.school_id = v_school and upper(k.name) = upper(c))) missing,
             array(select k.id from public.class k where k.school_id = v_school and upper(k.name) = any (select upper(c) from unnest(r.cls) c)) cids
        from r left join public.subject s on s.school_id = v_school and upper(s.code) = r.code),
    e as (
      select j.*, array_remove(array[
        case when j.code = '' then 'Code is missing' when char_length(j.code) > 16 then 'Code is at most 16 characters' end,
        case when j.nm = '' then 'Name is missing' when char_length(j.nm) > 80 then 'Name is too long' end,
        case when cardinality(j.missing) > 0 then 'No class called ' || array_to_string(j.missing, ', ') end,
        case when j.dup > 1 then 'This subject code appears twice in the file' end], null) errs
        from j),
    up as (
      insert into public.subject (code, name) select e.code, e.nm from e where p_commit and cardinality(e.errs) = 0
      on conflict (school_id, code) do update set name = excluded.name where public.subject.name is distinct from excluded.name
      returning id, code),
    lk as (
      insert into public.class_subject (class_id, subject_id)
      select c, coalesce(e.sid, (select u.id from up u where u.code = e.code)) from e, unnest(e.cids) c
       where p_commit and cardinality(e.errs) = 0 and coalesce(e.sid, (select u.id from up u where u.code = e.code)) is not null
         and not exists (select 1 from public.class_subject cs where cs.class_id = c and cs.subject_id = coalesce(e.sid, (select u.id from up u where u.code = e.code)))
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.sid is null then 'new'
                            when e.sname is distinct from e.nm or exists (select 1 from unnest(e.cids) c where not exists (select 1 from public.class_subject cs where cs.class_id = c and cs.subject_id = e.sid)) then 'update'
                            else 'same' end) order by e.line)
      into v_res from e where (select count(*) from lk) >= 0;

  -- ---------------------------------------------------------------- courses (colleges)
  elsif p_kind = 'courses' then
    with r as (
      select x.line, upper(btrim(coalesce(x.code, ''))) code, btrim(coalesce(x.name, '')) nm, public.ct_parse_num(x.credits) cr,
             coalesce(public.ct_parse_num(nullif(btrim(coalesce(x.lecture, '')), '')), 3) l, coalesce(public.ct_parse_num(nullif(btrim(coalesce(x.tutorial, '')), '')), 0) t,
             coalesce(public.ct_parse_num(nullif(btrim(coalesce(x.practical, '')), '')), 0) p, x.lecture lr, x.tutorial tr, x.practical pr,
             coalesce(nullif(lower(btrim(coalesce(x.kind, ''))), ''), 'core') knd, upper(btrim(coalesce(x.department_code, ''))) dcode
        from jsonb_to_recordset(p_rows) x(line int, code text, name text, credits text, lecture text, tutorial text, practical text, kind text, department_code text)),
    j as (
      select r.*, c.id cid, d.id did, row_number() over (partition by r.code order by r.line) dup
        from r left join public.course c on c.school_id = v_school and upper(c.code) = r.code
               left join public.department d on d.school_id = v_school and upper(d.code) = r.dcode),
    e as (
      select j.*, array_remove(array[
        case when j.code = '' then 'Code is missing' when char_length(j.code) > 16 then 'Code is at most 16 characters' end,
        case when j.nm = '' then 'Name is missing' when char_length(j.nm) > 120 then 'Name is too long' end,
        case when j.cr is null or j.cr < 0 or j.cr > 30 then 'Credits should be a number from 0 to 30' end,
        case when (btrim(coalesce(j.lr, '')) <> '' and public.ct_parse_num(j.lr) is null) or j.l not between 0 and 10
               or (btrim(coalesce(j.tr, '')) <> '' and public.ct_parse_num(j.tr) is null) or j.t not between 0 and 10
               or (btrim(coalesce(j.pr, '')) <> '' and public.ct_parse_num(j.pr) is null) or j.p not between 0 and 20 then 'Lecture, tutorial and practical hours should be small whole numbers' end,
        case when j.knd not in ('core', 'elective', 'lab', 'aec', 'sec', 'vac', 'project') then 'Kind should be Core, Elective, Lab, AEC, SEC, VAC or Project' end,
        case when j.dcode <> '' and j.did is null then 'No department ' || j.dcode end,
        case when j.dup > 1 then 'This course code appears twice in the file' end], null) errs
        from j),
    up as (
      insert into public.course (code, name, credits, lecture, tutorial, practical, kind, department_id)
      select e.code, e.nm, e.cr, e.l::smallint, e.t::smallint, e.p::smallint, e.knd, e.did from e where p_commit and cardinality(e.errs) = 0
      on conflict (school_id, code) do update set name = excluded.name, credits = excluded.credits, lecture = excluded.lecture, tutorial = excluded.tutorial,
        practical = excluded.practical, kind = excluded.kind, department_id = coalesce(excluded.department_id, public.course.department_id)
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.cid is null then 'new' else 'update' end) order by e.line)
      into v_res from e where (select count(*) from up) >= 0;

  -- ---------------------------------------------------------------- fee heads
  elsif p_kind = 'fee_heads' then
    with r as (
      select x.line, btrim(regexp_replace(coalesce(x.name, ''), '\s+', ' ', 'g')) nm, lower(btrim(coalesce(x.charge, ''))) chg, x.tuition tu_raw, public.ct_parse_bool(x.tuition) tu
        from jsonb_to_recordset(p_rows) x(line int, name text, charge text, tuition text)),
    j as (
      select r.*, h.id hid, h.charge old_charge, h.is_tuition old_tu, row_number() over (partition by lower(r.nm) order by r.line) dup,
             case when r.chg in ('', 'split', 'instalments', 'instalment', 'installments', 'split across instalments') then 'split'
                  when r.chg in ('once', 'one time', 'one-time', 'onetime', 'annual', 'yearly') then 'once' end ch
        from r left join public.fee_head h on h.school_id = v_school and lower(h.name) = lower(r.nm)),
    e as (
      select j.*, array_remove(array[
        case when j.nm = '' then 'Name is missing' when char_length(j.nm) > 60 then 'Name is at most 60 characters' end,
        case when j.ch is null then 'Charge should be Split or Once' end,
        case when btrim(coalesce(j.tu_raw, '')) <> '' and j.tu is null then 'Tuition should be Yes or No' end,
        case when j.dup > 1 then 'This fee head appears twice in the file' end], null) errs
        from j),
    ins as (insert into public.fee_head (name, charge, is_tuition) select e.nm, e.ch, coalesce(e.tu, false) from e where p_commit and cardinality(e.errs) = 0 and e.hid is null returning 1),
    upd as (update public.fee_head h set charge = e.ch, is_tuition = coalesce(e.tu, h.is_tuition)
              from e where p_commit and cardinality(e.errs) = 0 and h.id = e.hid and (h.charge, h.is_tuition) is distinct from (e.ch, coalesce(e.tu, h.is_tuition)) returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.hid is null then 'new'
                            when (e.old_charge, e.old_tu) is distinct from (e.ch, coalesce(e.tu, e.old_tu)) then 'update' else 'same' end) order by e.line)
      into v_res from e where (select count(*) from ins) + (select count(*) from upd) >= 0;

  -- ---------------------------------------------------------------- opening balances: one "Opening balance" invoice per student and year
  -- (an invoice only, never a payment: no receipt, no Finance voucher, no payment notification)
  elsif p_kind = 'opening_balances' then
    with r as (
      select x.line, btrim(coalesce(x.admission_no, '')) adm, public.ct_parse_num(x.amount) amt, x.amount amt_raw, x.due_date due_raw,
             coalesce(public.ct_parse_date(x.due_date), app.school_today()) due, left(nullif(btrim(coalesce(x.note, '')), ''), 60) note
        from jsonb_to_recordset(p_rows) x(line int, admission_no text, amount text, due_date text, note text)),
    j as (
      select r.*, s.id sid, en.section_id sec, i.id iid, i.paid_amount paid, i.amount old_amt, i.status old_status,
             row_number() over (partition by upper(r.adm) order by r.line) dup
        from r left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)
               left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = v_year
               left join lateral (select * from public.fee_invoice f where f.student_id = s.id and f.academic_year_id = v_year and f.title = 'Opening balance'
                                   and f.status <> 'cancelled' order by f.id limit 1) i on true),
    e as (
      select j.*, array_remove(array[
        case when j.adm = '' then 'Admission no is missing' when j.sid is null then 'No student with admission no ' || j.adm end,
        case when j.amt is null or j.amt <= 0 or j.amt > 10000000 then 'Amount should be a number above 0' end,
        case when btrim(coalesce(j.due_raw, '')) <> '' and public.ct_parse_date(j.due_raw) is null then 'Due date "' || j.due_raw || '" is not a date' end,
        case when j.iid is not null and j.paid > 0 and j.old_amt <> j.amt then 'This student''s opening balance already has payments; change it on the Fees page' end,
        case when j.dup > 1 then 'This student appears twice in the file' end], null) errs
        from j),
    inv as (
      insert into public.fee_invoice (student_id, section_id, academic_year_id, title, amount, due_date)
      select e.sid, e.sec, v_year, 'Opening balance', e.amt, e.due from e where p_commit and cardinality(e.errs) = 0 and e.iid is null
      returning id, student_id),
    lines as (
      insert into public.fee_invoice_line (invoice_id, amount, kind, label)
      select i.id, e.amt, 'other', coalesce(e.note, 'Opening balance (brought forward)') from inv i join e on e.sid = i.student_id
      returning 1),
    upd as (
      update public.fee_invoice_line l set amount = e.amt
        from e where p_commit and cardinality(e.errs) = 0 and e.iid is not null and coalesce(e.paid, 0) = 0 and e.old_amt <> e.amt and l.invoice_id = e.iid
      returning 1),
    upd2 as (
      update public.fee_invoice f set due_date = e.due
        from e where p_commit and cardinality(e.errs) = 0 and e.iid is not null and coalesce(e.paid, 0) = 0 and f.id = e.iid and f.due_date <> e.due
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.iid is null then 'new' when e.old_amt <> e.amt then 'update' else 'same' end) order by e.line)
      into v_res from e where (select count(*) from lines) + (select count(*) from upd) + (select count(*) from upd2) >= 0;

  -- ---------------------------------------------------------------- past marks (schools): saved as drafts; the principal releases them as usual
  elsif p_kind = 'marks' then
    with r as (
      select x.line, btrim(coalesce(x.admission_no, '')) adm, upper(btrim(coalesce(x.subject_code, ''))) sc, btrim(coalesce(x.exam, '')) exam,
             upper(btrim(coalesce(x.exam_type, ''))) et, public.ct_parse_num(x.max_marks) mx, x.max_marks mx_raw,
             upper(btrim(coalesce(x.marks, ''))) mk_raw, public.ct_parse_num(x.marks) mk, x.exam_date d_raw,
             coalesce(public.ct_parse_date(x.exam_date), app.school_today()) d, btrim(coalesce(x.academic_year, '')) yr
        from jsonb_to_recordset(p_rows) x(line int, admission_no text, subject_code text, exam text, exam_type text, max_marks text, marks text,
                                          exam_date text, academic_year text)),
    j as (
      select r.*, s.id sid, sub.id subid, y.id yid, en.section_id sec,
             coalesce((select t.id from public.assessment_type t where t.school_id = v_school and upper(t.code) = r.et),
                      case when r.et = '' then (select t.id from public.assessment_type t where t.school_id = v_school order by t.id limit 1) end) tid,
             row_number() over (partition by upper(r.adm), r.sc, lower(r.exam), r.yr order by r.line) dup
        from r
        left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)
        left join public.subject sub on sub.school_id = v_school and upper(sub.code) = r.sc
        left join public.academic_year y on y.school_id = v_school and (case when r.yr = '' then y.id = v_year else lower(y.name) = lower(r.yr) end)
        left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = y.id),
    a as (
      select j.*, asmt.id aid, asmt.is_published pub, asmt.max_marks amax, m.marks_obtained old_mk, m.is_absent old_ab, m.id mid
        from j left join public.assessment asmt on asmt.school_id = v_school and asmt.section_id = j.sec and asmt.subject_id = j.subid
                     and asmt.academic_year_id = j.yid and lower(asmt.name) = lower(j.exam)
               left join public.mark m on m.assessment_id = asmt.id and m.student_id = j.sid),
    e as (
      select a.*, array_remove(array[
        case when a.adm = '' then 'Admission no is missing' when a.sid is null then 'No student with admission no ' || a.adm end,
        case when a.sc = '' then 'Subject code is missing' when a.subid is null then 'No subject with code ' || a.sc end,
        case when a.exam = '' then 'Exam name is missing' when char_length(a.exam) > 60 then 'Exam name is too long' end,
        case when a.yid is null then 'No academic year ' || coalesce(nullif(a.yr, ''), '(current)') end,
        case when a.sid is not null and a.yid is not null and a.sec is null then 'The student has no class in that year' end,
        case when a.tid is null then case when a.et = '' then 'No exam types are set up yet' else 'No exam type with code ' || a.et end end,
        case when a.mx is null or a.mx <= 0 or a.mx > 1000 then 'Max marks should be a number above 0' end,
        case when a.mk_raw not in ('AB', 'ABSENT', 'A') and (a.mk is null or a.mk < 0 or a.mk > coalesce(a.mx, 0)) then 'Marks should be 0 to max marks, or AB' end,
        case when btrim(coalesce(a.d_raw, '')) <> '' and public.ct_parse_date(a.d_raw) is null then 'Exam date "' || a.d_raw || '" is not a date' end,
        case when a.aid is not null and a.pub then 'These marks are already released; take them back on the Marks page first' end,
        case when a.aid is not null and a.amax <> a.mx then 'This exam already has max marks ' || a.amax end,
        case when a.dup > 1 then 'This mark appears twice in the file' end], null) errs
        from a),
    newa as (
      insert into public.assessment (assessment_type_id, subject_id, section_id, academic_year_id, name, assessed_on, max_marks)
      select distinct on (e.sec, e.subid, e.yid, lower(e.exam)) e.tid, e.subid, e.sec, e.yid, e.exam, e.d, e.mx
        from e where p_commit and cardinality(e.errs) = 0 and e.aid is null
       order by e.sec, e.subid, e.yid, lower(e.exam), e.line
      returning id, section_id, subject_id, academic_year_id, name),
    mk as (
      insert into public.mark (assessment_id, student_id, marks_obtained, is_absent)
      select coalesce(e.aid, (select n.id from newa n where n.section_id = e.sec and n.subject_id = e.subid and n.academic_year_id = e.yid and lower(n.name) = lower(e.exam))),
             e.sid, case when e.mk_raw in ('AB', 'ABSENT', 'A') then null else e.mk end, e.mk_raw in ('AB', 'ABSENT', 'A')
        from e where p_commit and cardinality(e.errs) = 0
      on conflict (assessment_id, student_id) do update set marks_obtained = excluded.marks_obtained, is_absent = excluded.is_absent
        where (public.mark.marks_obtained, public.mark.is_absent) is distinct from (excluded.marks_obtained, excluded.is_absent)
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.mid is null then 'new'
                            when (e.old_mk, e.old_ab) is not distinct from (case when e.mk_raw in ('AB', 'ABSENT', 'A') then null else e.mk end, e.mk_raw in ('AB', 'ABSENT', 'A')) then 'same'
                            else 'update' end) order by e.line)
      into v_res from e where (select count(*) from mk) >= 0;

  -- ---------------------------------------------------------------- past course results (colleges)
  elsif p_kind = 'results' then
    v_res := public._ct_import_results(p_rows, p_commit);
    v_res := (select coalesce(jsonb_agg(x order by (x ->> 'line')::int), '[]'::jsonb) from jsonb_array_elements(v_res) x where x ? 'line');

  -- ---------------------------------------------------------------- hostel rooms (+ hostels)
  elsif p_kind = 'hostel_rooms' then
    with r as (
      select x.line, btrim(coalesce(x.hostel, '')) hn, lower(btrim(coalesce(x.hostel_kind, ''))) hk, btrim(coalesce(x.room, '')) rn,
             public.ct_parse_num(x.beds) beds, public.ct_parse_num(x.floor) fl, x.floor fl_raw
        from jsonb_to_recordset(p_rows) x(line int, hostel text, hostel_kind text, room text, beds text, floor text)),
    j as (
      select r.*, h.id hid, rm.id rid, rm.beds old_beds, rm.floor old_floor,
             (select max(a.bed_no) from public.hostel_allocation a where a.room_id = rm.id and a.to_date is null) top_bed,
             row_number() over (partition by lower(r.hn), lower(r.rn) order by r.line) dup
        from r left join public.hostel h on h.school_id = v_school and lower(h.name) = lower(r.hn)
               left join public.hostel_room rm on rm.hostel_id = h.id and lower(rm.name) = lower(r.rn)),
    e as (
      select j.*, array_remove(array[
        case when j.hn = '' then 'Hostel is missing' when char_length(j.hn) > 60 then 'Hostel name is too long' end,
        case when j.hk <> '' and j.hk not in ('boys', 'girls', 'mixed') then 'Hostel kind should be Boys, Girls or Mixed' end,
        case when j.rn = '' then 'Room is missing' when char_length(j.rn) > 30 then 'Room name is too long' end,
        case when j.beds is null or j.beds not between 1 and 40 or j.beds <> trunc(j.beds) then 'Beds should be 1 to 40' end,
        case when btrim(coalesce(j.fl_raw, '')) <> '' and (j.fl is null or j.fl not between -2 and 60) then 'Floor should be a number' end,
        case when j.top_bed is not null and j.beds < j.top_bed then 'A student is in bed ' || j.top_bed || '; move them before reducing beds' end,
        case when j.dup > 1 then 'This room appears twice in the file' end], null) errs
        from j),
    hs as (
      insert into public.hostel (name, kind)
      select distinct on (lower(e.hn)) e.hn, coalesce(nullif(e.hk, ''), 'mixed') from e where p_commit and cardinality(e.errs) = 0 and e.hid is null
      order by lower(e.hn), e.line
      on conflict (school_id, name) do nothing returning id, name),
    rm as (
      insert into public.hostel_room (hostel_id, name, beds, floor)
      select coalesce(e.hid, (select h.id from hs h where lower(h.name) = lower(e.hn))), e.rn, e.beds::smallint, e.fl::smallint
        from e where p_commit and cardinality(e.errs) = 0
      on conflict (hostel_id, name) do update set beds = excluded.beds, floor = coalesce(excluded.floor, public.hostel_room.floor)
        where (public.hostel_room.beds, public.hostel_room.floor) is distinct from (excluded.beds, coalesce(excluded.floor, public.hostel_room.floor))
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.rid is null then 'new'
                            when (e.old_beds, e.old_floor) is distinct from (e.beds, coalesce(e.fl, e.old_floor)) then 'update' else 'same' end) order by e.line)
      into v_res from e where (select count(*) from rm) >= 0;

  -- ---------------------------------------------------------------- hostel allocations: a student in a bed (never moves anyone silently)
  elsif p_kind = 'hostel_allocations' then
    with r as (
      select x.line, btrim(coalesce(x.admission_no, '')) adm, btrim(coalesce(x.hostel, '')) hn, btrim(coalesce(x.room, '')) rn,
             public.ct_parse_num(x.bed) bed, x.from_date d_raw, coalesce(public.ct_parse_date(x.from_date), app.school_today()) d
        from jsonb_to_recordset(p_rows) x(line int, admission_no text, hostel text, room text, bed text, from_date text)),
    j as (
      select r.*, s.id sid, rm.id rid, rm.beds,
             (select a.room_id || ':' || a.bed_no from public.hostel_allocation a where a.student_id = s.id and a.to_date is null limit 1) cur,
             (select a.student_id from public.hostel_allocation a where a.room_id = rm.id and a.bed_no = r.bed and a.to_date is null limit 1) occupant,
             row_number() over (partition by upper(r.adm) order by r.line) dup, row_number() over (partition by rm.id, r.bed order by r.line) dupb
        from r left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)
               left join public.hostel h on h.school_id = v_school and lower(h.name) = lower(r.hn)
               left join public.hostel_room rm on rm.hostel_id = h.id and lower(rm.name) = lower(r.rn)),
    e as (
      select j.*, array_remove(array[
        case when j.adm = '' then 'Admission no is missing' when j.sid is null then 'No student with admission no ' || j.adm end,
        case when j.rid is null then 'No room ' || j.rn || ' in hostel ' || j.hn || ' (import rooms first)' end,
        case when j.bed is null or j.bed < 1 or j.bed <> trunc(j.bed) then 'Bed should be a number like 1'
             when j.rid is not null and j.bed > j.beds then 'Room ' || j.rn || ' has only ' || j.beds || ' beds' end,
        case when btrim(coalesce(j.d_raw, '')) <> '' and public.ct_parse_date(j.d_raw) is null then 'From date "' || j.d_raw || '" is not a date' end,
        case when j.cur is not null and j.cur <> j.rid || ':' || j.bed then 'The student already has another bed; move them on the Hostel page' end,
        case when j.occupant is not null and j.occupant <> j.sid then 'That bed is taken by another student' end,
        case when j.dup > 1 then 'This student appears twice in the file' when j.dupb > 1 and j.rid is not null then 'This bed appears twice in the file' end], null) errs
        from j),
    ins as (
      insert into public.hostel_allocation (room_id, bed_no, student_id, from_date)
      select e.rid, e.bed::smallint, e.sid, e.d from e where p_commit and cardinality(e.errs) = 0 and e.cur is null returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.cur is null then 'new' else 'same' end) order by e.line)
      into v_res from e where (select count(*) from ins) >= 0;

  -- ---------------------------------------------------------------- routes + stops
  elsif p_kind = 'routes' then
    with r as (
      select x.line, upper(btrim(coalesce(x.route_code, ''))) code, btrim(coalesce(x.route_name, '')) rname, public.ct_parse_num(x.annual_fee) fee, x.annual_fee fee_raw,
             public.ct_parse_num(x.stop_no) seq, btrim(coalesce(x.stop_name, '')) sname, left(nullif(btrim(coalesce(x.landmark, '')), ''), 120) lm,
             public.ct_parse_num(x.latitude) lat, public.ct_parse_num(x.longitude) lng,
             case when btrim(coalesce(x.morning_time, '')) ~ '^\d{1,2}[:.]\d{2}$' then replace(btrim(x.morning_time), '.', ':')::time end am, x.morning_time am_raw,
             case when btrim(coalesce(x.evening_time, '')) ~ '^\d{1,2}[:.]\d{2}$' then replace(btrim(x.evening_time), '.', ':')::time end pm, x.evening_time pm_raw
        from jsonb_to_recordset(p_rows) x(line int, route_code text, route_name text, annual_fee text, stop_no text, stop_name text, landmark text,
                                          latitude text, longitude text, morning_time text, evening_time text)),
    j as (
      select r.*, rt.id rid, st.id stid, st.name old_name, st.lat old_lat, st.lng old_lng,
             row_number() over (partition by r.code, r.seq order by r.line) dup,
             max(nullif(r.rname, '')) over (partition by r.code) rname_any, max(r.fee) over (partition by r.code) fee_any
        from r left join public.route rt on rt.school_id = v_school and upper(rt.code) = r.code
               left join public.route_stop st on st.route_id = rt.id and st.seq = r.seq),
    e as (
      select j.*, array_remove(array[
        case when j.code = '' then 'Route code is missing' when char_length(j.code) > 20 then 'Route code is too long' end,
        case when j.rid is null and j.rname_any is null then 'Route name is needed for a new route' end,
        case when btrim(coalesce(j.fee_raw, '')) <> '' and (j.fee is null or j.fee < 0) then 'Annual fee should be a number' end,
        case when j.seq is null or j.seq not between 1 and 200 or j.seq <> trunc(j.seq) then 'Stop no should be 1, 2, 3...' end,
        case when j.sname = '' then 'Stop name is missing' when char_length(j.sname) > 80 then 'Stop name is too long' end,
        case when j.lat is null or j.lat not between -90 and 90 or j.lng is null or j.lng not between -180 and 180 then 'Latitude and longitude are needed (from Google Maps, like 28.61, 77.21)' end,
        case when (btrim(coalesce(j.am_raw, '')) <> '' and j.am is null) or (btrim(coalesce(j.pm_raw, '')) <> '' and j.pm is null) then 'Times should be like 07:40' end,
        case when j.dup > 1 then 'This stop number appears twice for the route' end], null) errs
        from j),
    rt as (
      insert into public.route (code, name, annual_fee)
      select distinct on (e.code) e.code, coalesce(e.rname_any, e.code), coalesce(e.fee_any, 0)
        from e where p_commit and cardinality(e.errs) = 0 and e.rid is null order by e.code, e.line
      on conflict (school_id, code) do nothing returning id, code),
    rtu as (
      update public.route x set name = coalesce(nullif(e.rname, ''), x.name), annual_fee = coalesce(e.fee, x.annual_fee)
        from (select distinct on (code) * from e where cardinality(errs) = 0 and rid is not null order by code, line) e
       where p_commit and x.id = e.rid and (x.name, x.annual_fee) is distinct from (coalesce(nullif(e.rname, ''), x.name), coalesce(e.fee, x.annual_fee))
      returning 1),
    st as (
      insert into public.route_stop (route_id, seq, name, landmark, lat, lng, sched_am, sched_pm)
      select coalesce(e.rid, (select t.id from rt t where t.code = e.code)), e.seq::smallint, e.sname, e.lm, e.lat, e.lng, e.am, e.pm
        from e where p_commit and cardinality(e.errs) = 0
      on conflict (route_id, seq) do update set name = excluded.name, landmark = coalesce(excluded.landmark, public.route_stop.landmark), lat = excluded.lat, lng = excluded.lng,
        sched_am = coalesce(excluded.sched_am, public.route_stop.sched_am), sched_pm = coalesce(excluded.sched_pm, public.route_stop.sched_pm)
        where (public.route_stop.name, public.route_stop.lat, public.route_stop.lng) is distinct from (excluded.name, excluded.lat, excluded.lng)
           or (excluded.sched_am is not null and excluded.sched_am is distinct from public.route_stop.sched_am)
           or (excluded.sched_pm is not null and excluded.sched_pm is distinct from public.route_stop.sched_pm)
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.stid is null then 'new'
                            when (e.old_name, e.old_lat, e.old_lng) is distinct from (e.sname, e.lat::float8, e.lng::float8) then 'update' else 'same' end) order by e.line)
      into v_res from e where (select count(*) from st) + (select count(*) from rtu) >= 0;

  -- ---------------------------------------------------------------- riders: one route per student this year
  elsif p_kind = 'riders' then
    with r as (
      select x.line, btrim(coalesce(x.admission_no, '')) adm, upper(btrim(coalesce(x.route_code, ''))) code,
             btrim(coalesce(x.pickup_stop, '')) pk, coalesce(nullif(btrim(coalesce(x.drop_stop, '')), ''), btrim(coalesce(x.pickup_stop, ''))) dp
        from jsonb_to_recordset(p_rows) x(line int, admission_no text, route_code text, pickup_stop text, drop_stop text)),
    j as (
      select r.*, s.id sid, rt.id rid,
             (select st.id from public.route_stop st where st.route_id = rt.id and (lower(st.name) = lower(r.pk) or st.seq::text = r.pk) order by st.seq limit 1) pid,
             (select st.id from public.route_stop st where st.route_id = rt.id and (lower(st.name) = lower(r.dp) or st.seq::text = r.dp) order by st.seq limit 1) did,
             t.id tid, t.route_id old_route, t.pickup_stop_id old_p, t.drop_stop_id old_d, t.is_active old_active,
             row_number() over (partition by upper(r.adm) order by r.line) dup
        from r left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)
               left join public.route rt on rt.school_id = v_school and upper(rt.code) = r.code
               left join public.student_transport t on t.student_id = s.id and t.academic_year_id = v_year),
    e as (
      select j.*, array_remove(array[
        case when j.adm = '' then 'Admission no is missing' when j.sid is null then 'No student with admission no ' || j.adm end,
        case when j.code = '' then 'Route code is missing' when j.rid is null then 'No route ' || j.code || ' (import routes first)' end,
        case when j.rid is not null and j.pid is null then 'No stop "' || j.pk || '" on route ' || j.code end,
        case when j.rid is not null and j.pid is not null and j.did is null then 'No stop "' || j.dp || '" on route ' || j.code end,
        case when j.dup > 1 then 'This student appears twice in the file' end], null) errs
        from j),
    up as (
      insert into public.student_transport (student_id, academic_year_id, route_id, pickup_stop_id, drop_stop_id, is_active)
      select e.sid, v_year, e.rid, e.pid, e.did, true from e where p_commit and cardinality(e.errs) = 0
      on conflict (student_id, academic_year_id) do update set route_id = excluded.route_id, pickup_stop_id = excluded.pickup_stop_id,
        drop_stop_id = excluded.drop_stop_id, is_active = true
        where (public.student_transport.route_id, public.student_transport.pickup_stop_id, public.student_transport.drop_stop_id, public.student_transport.is_active)
              is distinct from (excluded.route_id, excluded.pickup_stop_id, excluded.drop_stop_id, true)
      returning 1)
    select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
             'action', case when cardinality(e.errs) > 0 then 'error' when e.tid is null then 'new'
                            when (e.old_route, e.old_p, e.old_d, e.old_active) is not distinct from (e.rid, e.pid, e.did, true) then 'same' else 'update' end) order by e.line)
      into v_res from e where (select count(*) from up) >= 0;
  end if;

  v_res := coalesce(v_res, '[]'::jsonb);
  select count(*) filter (where x ->> 'action' = 'new'), count(*) filter (where x ->> 'action' = 'update'), count(*) filter (where x ->> 'action' = 'error')
    into v_added, v_updated, v_failed from jsonb_array_elements(v_res) x;
  if p_commit then perform public._ct_import_log(p_kind, p_source, p_file, v_n, v_added, v_updated, v_failed); end if;
  return jsonb_build_object('kind', p_kind, 'committed', p_commit, 'rows', v_res, 'added', v_added, 'updated', v_updated, 'failed', v_failed,
                            'unchanged', v_n - v_added - v_updated - v_failed);
end $$;
revoke all on function public.ct_import(text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.ct_import(text, jsonb, boolean, text, text) to authenticated;

notify pgrst, 'reload schema';
