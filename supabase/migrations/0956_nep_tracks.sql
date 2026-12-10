-- =============================================================================
-- 0956: NEP structures, OPTIONAL per programme ("if needed", owner 10 Dec). Colleges and universities only.
--   Nothing changes for a programme until it switches something on (no acad.nep_setting row = all off).
--   * Minor: a basket of another department's courses (acad.nep_minor, institution-wide); the student chooses one from
--     the semester the programme says; the HoD or the office approves. The audit shows "Minor: <name>, credits x of y";
--     met = the award title gets "with Minor in <name>" (not met = degree without the minor, never blocking). A chosen
--     minor's courses don't also count as open electives.
--   * Honours (4-year UG): the final year needs an approved application, optionally with a CGPA after semester N
--     (default 6). The graduation rule (0480) stays the full award: its title and total credits.
--   * Honours with research: application, CGPA after semester N at least research_min_cgpa (default 7.5), research
--     project credits (passed courses of type project, default 12); the award title is the research title.
--   * Multiple exits: per programme and year, an exit award (certificate after year 1, diploma after year 2, degree after
--     year 3 for a 4-year programme...) with credits needed and an optional exit course (vocational / summer internship).
--     The student asks to exit; the office approves: credits and the exit course are checked, open dues stop it (the
--     head may approve anyway), an award record is written (acad.nep_award: the certificate can use the certificate
--     flow later) and the student leaves the rolls (discontinued, reason "passed out").
--   * Re-entry: within the programme's re-entry years (default 3) of the exit, and before the time limit to finish
--     (0941: from the first year in the programme, the break counts), the office re-admits the student into the next
--     year; their results stay, so credits carry. Credits from another institution (ABC) come in as a transfer (0940).
--   * Degree audit: title per track (research, minor), research and honours checks as reasons; promotion shows a pending
--     exit or honours request and a missing honours approval before the final year; exited students are off the rolls,
--     so promotion skips them.
-- Who: graduation admins (office, head, Controller of Examinations and deputy) set the programme rules, approve exits and
-- re-admit; they or the student's HoD approve minors and honours; the student applies; anyone on the staff reads the rules.
-- =============================================================================
begin;

create table if not exists acad.nep_setting (
  programme_id         bigint primary key references public.programme(id) on delete cascade,
  school_id            bigint not null references public.school(id) on delete cascade,
  minor_on             boolean not null default false,
  minor_credits        numeric(5,1) not null default 18 check (minor_credits between 1 and 200),
  minor_from_semester  smallint not null default 3 check (minor_from_semester between 1 and 12),
  honours_on           boolean not null default false,
  honours_min_cgpa     numeric(4,2) check (honours_min_cgpa is null or honours_min_cgpa between 0 and 10),
  research_on          boolean not null default false,
  research_title       text check (research_title is null or char_length(research_title) between 1 and 160),
  research_min_cgpa    numeric(4,2) not null default 7.5 check (research_min_cgpa between 0 and 10),
  research_credits     numeric(5,1) not null default 12 check (research_credits between 0 and 100),
  gate_semester        smallint not null default 6 check (gate_semester between 1 and 12),
  exits_on             boolean not null default false,
  reentry_years        smallint not null default 3 check (reentry_years between 1 and 10),
  updated_at           timestamptz not null default now()
);
create index if not exists idx_nep_setting_school on acad.nep_setting (school_id);

create table if not exists acad.nep_exit_level (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
  programme_id    bigint not null references public.programme(id) on delete cascade,
  year_no         smallint not null check (year_no between 1 and 5),
  title           text not null check (char_length(title) between 1 and 160),
  min_credits     numeric(6,1) not null check (min_credits between 0 and 1000),
  exit_course_id  bigint references acad.course(id) on delete set null,
  unique (programme_id, year_no)
);
create index if not exists idx_nep_exit_level_school on acad.nep_exit_level (school_id);
create index if not exists idx_nep_exit_level_course on acad.nep_exit_level (exit_course_id);

create table if not exists acad.nep_minor (
  id             bigint generated always as identity primary key,
  school_id      bigint not null references public.school(id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  department_id  bigint references public.department(id) on delete set null,
  active         boolean not null default true,
  unique (school_id, name)
);
create index if not exists idx_nep_minor_dept on acad.nep_minor (department_id);

create table if not exists acad.nep_minor_course (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  minor_id   bigint not null references acad.nep_minor(id) on delete cascade,
  course_id  bigint not null references acad.course(id) on delete cascade,
  unique (minor_id, course_id)
);
create index if not exists idx_nep_minor_course_school on acad.nep_minor_course (school_id);
create index if not exists idx_nep_minor_course_course on acad.nep_minor_course (course_id);

create table if not exists acad.nep_student (
  student_id  bigint primary key references public.student(id) on delete cascade,
  school_id   bigint not null references public.school(id) on delete cascade,
  minor_id    bigint references acad.nep_minor(id) on delete set null,
  track       text check (track is null or track in ('honours', 'research')),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_nep_student_school on acad.nep_student (school_id);
create index if not exists idx_nep_student_minor on acad.nep_student (minor_id);

create table if not exists acad.nep_request (
  id             bigint generated always as identity primary key,
  school_id      bigint not null references public.school(id) on delete cascade,
  student_id     bigint not null references public.student(id) on delete cascade,
  kind           text not null check (kind in ('minor', 'honours', 'research', 'exit', 'reentry')),
  minor_id       bigint references acad.nep_minor(id) on delete set null,
  exit_year      smallint check (exit_year is null or exit_year between 1 and 5),
  note           text check (note is null or char_length(note) <= 300),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  decision_note  text check (decision_note is null or char_length(decision_note) <= 300),
  decided_by     bigint references public.staff(id) on delete set null,
  decided_at     timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists idx_nep_request_school on acad.nep_request (school_id, status);
create index if not exists idx_nep_request_student on acad.nep_request (student_id);
create index if not exists idx_nep_request_minor on acad.nep_request (minor_id);
create index if not exists idx_nep_request_by on acad.nep_request (decided_by);
-- one open request of a kind per student (honours and research count as one kind)
create unique index if not exists uq_nep_request_pending on acad.nep_request (student_id, (case when kind = 'research' then 'honours' else kind end)) where status = 'pending';

create table if not exists acad.nep_award (
  id                  bigint generated always as identity primary key,
  school_id           bigint not null references public.school(id) on delete cascade,
  student_id          bigint not null references public.student(id) on delete cascade,
  programme_id        bigint not null references public.programme(id) on delete cascade,
  year_no             smallint not null check (year_no between 1 and 5),
  title               text not null check (char_length(title) between 1 and 200),
  credits             numeric(6,1) not null default 0,
  cgpa                numeric(4,2),
  awarded_on          date not null default ((now() at time zone 'Asia/Kolkata')::date),
  request_id          bigint references acad.nep_request(id) on delete set null,
  awarded_by          bigint references public.staff(id) on delete set null,
  reentered_at        timestamptz,
  reentry_year_id     bigint references public.academic_year(id) on delete set null,
  reentry_section_id  bigint references public.section(id) on delete set null
);
create index if not exists idx_nep_award_school on acad.nep_award (school_id);
create index if not exists idx_nep_award_student on acad.nep_award (student_id);
create index if not exists idx_nep_award_programme on acad.nep_award (programme_id);
create index if not exists idx_nep_award_request on acad.nep_award (request_id);
create index if not exists idx_nep_award_by on acad.nep_award (awarded_by);
create index if not exists idx_nep_award_year on acad.nep_award (reentry_year_id);
create index if not exists idx_nep_award_section on acad.nep_award (reentry_section_id);

-- references stay inside the institution, and only colleges and universities
create or replace function app.nep_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
-- each table's own fields are read inside its own branch (plpgsql resolves new.x even behind a false "and")
begin
  if not public.is_higher_ed(new.school_id) then raise exception 'NEP tracks are for colleges and universities'; end if;
  if tg_table_name in ('nep_setting', 'nep_exit_level', 'nep_award') then
    if not exists (select 1 from public.programme p where p.id = new.programme_id and p.school_id = new.school_id) then raise exception 'That programme is not at this institution'; end if;
  end if;
  if tg_table_name in ('nep_student', 'nep_request', 'nep_award') then
    if not exists (select 1 from public.student s where s.id = new.student_id and s.school_id = new.school_id) then raise exception 'That student is not at this institution'; end if;
  end if;
  if tg_table_name = 'nep_exit_level' then
    if new.exit_course_id is not null and not exists (select 1 from acad.course c where c.id = new.exit_course_id and c.school_id = new.school_id) then
      raise exception 'That course is not at this institution'; end if;
  elsif tg_table_name = 'nep_minor' then
    if new.department_id is not null and not exists (select 1 from public.department d where d.id = new.department_id and d.school_id = new.school_id) then
      raise exception 'That department is not at this institution'; end if;
  elsif tg_table_name = 'nep_minor_course' then
    if not exists (select 1 from acad.nep_minor m where m.id = new.minor_id and m.school_id = new.school_id)
       or not exists (select 1 from acad.course c where c.id = new.course_id and c.school_id = new.school_id) then raise exception 'That minor or course is not at this institution'; end if;
  elsif tg_table_name in ('nep_student', 'nep_request') then
    if new.minor_id is not null and not exists (select 1 from acad.nep_minor m where m.id = new.minor_id and m.school_id = new.school_id) then
      raise exception 'That minor is not at this institution'; end if;
  end if;
  if tg_table_name = 'nep_setting' then new.updated_at := now();
  elsif tg_table_name = 'nep_student' then new.updated_at := now(); end if;
  return new;
end $$;
revoke all on function app.nep_guard() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['nep_setting', 'nep_exit_level', 'nep_minor', 'nep_minor_course', 'nep_student', 'nep_request', 'nep_award'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('drop trigger if exists trg_nep_guard on acad.%I', t);
    execute format('create trigger trg_nep_guard before insert or update on acad.%I for each row execute function app.nep_guard()', t);
    execute format('revoke all on acad.%I from anon, authenticated', t);
    execute format('grant select on acad.%I to authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
  end loop;
  -- programme rules: anyone on the staff reads them (students read theirs through student_nep_status)
  foreach t in array array['nep_setting', 'nep_exit_level', 'nep_minor', 'nep_minor_course'] loop
    execute format('drop policy if exists nep_read on acad.%I', t);
    execute format('create policy nep_read on acad.%I for select to authenticated using ((select app.grad_reader()) or app.my_staff_id() is not null)', t);
  end loop;
  -- a student's own rows: readers, staff who see the student, the student (and parents)
  foreach t in array array['nep_student', 'nep_request', 'nep_award'] loop
    execute format('drop policy if exists nep_read on acad.%I', t);
    execute format('create policy nep_read on acad.%I for select to authenticated using ((select app.grad_reader()) or app.owns_student(student_id) or public.staff_sees_student(student_id))', t);
  end loop;
end $$;

do $$ declare t record; begin
  for t in select * from (values ('nep_setting', 'NEP options of a programme'), ('nep_exit_level', 'NEP exit award'), ('nep_minor', 'Minor'),
      ('nep_minor_course', 'Course of a minor'), ('nep_student', 'Minor or honours of a student'), ('nep_request', 'NEP request'), ('nep_award', 'Exit award')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on acad.%I', t.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on acad.%I for each row execute function public.log_change(%L)', t.tbl, t.words);
  end loop;
end $$;

-- ---- helpers (no permission checks: callers check) --------------------------------------------------------------------
-- the student's programme and year (latest enrolment in a programme class, the active one first)
create or replace function app.nep_place(p_student bigint, out programme_id bigint, out year_no smallint, out department_id bigint, out years smallint)
language sql stable security definer set search_path = '' as $$
  select c.programme_id, c.year_no, p.department_id, p.years
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  join public.programme p on p.id = c.programme_id
  where e.student_id = p_student and c.programme_id is not null
  order by (e.status = 'active') desc, e.academic_year_id desc limit 1;
$$;
revoke all on function app.nep_place(bigint) from public, anon, authenticated;

-- CGPA "after semester N": the stored CGPA of the first published semester line at or after N
create or replace function app.nep_gate_cgpa(p_student bigint, p_semester int) returns numeric
language sql stable security definer set search_path = '' as $$
  select sr.cgpa from exam.semester_result sr
  where sr.student_id = p_student and sr.semester_no >= p_semester and sr.withheld_reason is null
  order by sr.semester_no, sr.published_at desc limit 1;
$$;
revoke all on function app.nep_gate_cgpa(bigint, int) from public, anon, authenticated;

-- HoD of the student's programme's department, or a graduation admin
create or replace function app.nep_approver_for(p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.grad_admin() or exists (select 1 from app.nep_place(p_student) pl where pl.department_id in (select app.my_headed_departments()));
$$;
revoke all on function app.nep_approver_for(bigint) from public, anon, authenticated;

-- the student signed in (not a parent, not staff)
create or replace function app.nep_me() returns bigint
language sql stable security definer set search_path = '' as $$
  select m.student_id from public.current_membership() m where m.role = 'student' and m.student_id is not null limit 1;
$$;
revoke all on function app.nep_me() from public, anon, authenticated;

-- why a student can't take the exit award of a year yet (empty = qualifies); credits from the degree audit
create or replace function app.nep_level_reasons(p_student bigint, p_year int, p_credits numeric, p_cur_year int) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when l.id is null then 'No exit award after year ' || p_year end,
    case when coalesce(p_cur_year, 0) < p_year then 'Finish year ' || p_year || ' first' end,
    case when l.id is not null and coalesce(p_credits, 0) < l.min_credits then 'Credits ' || trim(to_char(coalesce(p_credits, 0), 'FM9999990.0')) || ' of ' || trim(to_char(l.min_credits, 'FM9999990.0')) end,
    case when l.exit_course_id is not null and not exists (select 1 from exam.course_result cr where cr.student_id = p_student and cr.course_id = l.exit_course_id and cr.counts and cr.passed)
         then 'Exit course ' || (select c.code from acad.course c where c.id = l.exit_course_id) || ' not passed' end], null)
  from (select 1) one
  left join acad.nep_exit_level l on l.programme_id = (select pl.programme_id from app.nep_place(p_student) pl) and l.year_no = p_year;
$$;
revoke all on function app.nep_level_reasons(bigint, int, numeric, int) from public, anon, authenticated;

-- ---- programme rules (graduation admins) -------------------------------------------------------------------------------
-- p: {minor_on, minor_credits, minor_from_semester, honours_on, honours_min_cgpa, research_on, research_title, research_min_cgpa,
--     research_credits, gate_semester, exits_on, reentry_years}; keys left out keep their value
create or replace function public.save_nep_setting(p_programme bigint, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); pr public.programme; o acad.nep_setting;
  n_hon boolean; n_res boolean; n_exit boolean;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change NEP options'; end if;
  select * into pr from public.programme where id = p_programme and school_id = v_school;
  if pr.id is null then raise exception 'Unknown programme'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save'; end if;
  select * into o from acad.nep_setting where programme_id = p_programme;
  n_hon := coalesce((p ->> 'honours_on')::boolean, o.honours_on, false);
  n_res := coalesce((p ->> 'research_on')::boolean, o.research_on, false);
  n_exit := coalesce((p ->> 'exits_on')::boolean, o.exits_on, false);
  if (n_hon or n_res) and (pr.level <> 'ug' or pr.years < 4) then raise exception 'Honours is for 4-year undergraduate programmes'; end if;
  if n_exit and pr.years < 2 then raise exception 'Exits need a programme of 2 years or more'; end if;
  insert into acad.nep_setting (programme_id, school_id, minor_on, minor_credits, minor_from_semester, honours_on, honours_min_cgpa, research_on, research_title,
                                research_min_cgpa, research_credits, gate_semester, exits_on, reentry_years)
  values (p_programme, v_school,
    coalesce((p ->> 'minor_on')::boolean, o.minor_on, false),
    coalesce((p ->> 'minor_credits')::numeric, o.minor_credits, 18),
    coalesce((p ->> 'minor_from_semester')::smallint, o.minor_from_semester, 3),
    n_hon,
    case when p ? 'honours_min_cgpa' then (p ->> 'honours_min_cgpa')::numeric else o.honours_min_cgpa end,
    n_res,
    case when p ? 'research_title' then left(nullif(btrim(coalesce(p ->> 'research_title', '')), ''), 160) else o.research_title end,
    coalesce((p ->> 'research_min_cgpa')::numeric, o.research_min_cgpa, 7.5),
    coalesce((p ->> 'research_credits')::numeric, o.research_credits, 12),
    coalesce((p ->> 'gate_semester')::smallint, o.gate_semester, 6),
    n_exit,
    coalesce((p ->> 'reentry_years')::smallint, o.reentry_years, 3))
  on conflict (programme_id) do update set minor_on = excluded.minor_on, minor_credits = excluded.minor_credits, minor_from_semester = excluded.minor_from_semester,
    honours_on = excluded.honours_on, honours_min_cgpa = excluded.honours_min_cgpa, research_on = excluded.research_on, research_title = excluded.research_title,
    research_min_cgpa = excluded.research_min_cgpa, research_credits = excluded.research_credits, gate_semester = excluded.gate_semester,
    exits_on = excluded.exits_on, reentry_years = excluded.reentry_years;
exception when invalid_text_representation or numeric_value_out_of_range or check_violation then
  raise exception 'Check the numbers: credits and years as numbers, CGPA between 0 and 10, semesters between 1 and 12';
end $$;
revoke all on function public.save_nep_setting(bigint, jsonb) from public, anon;
grant execute on function public.save_nep_setting(bigint, jsonb) to authenticated;

create or replace function public.save_nep_exit_level(p_programme bigint, p_year int, p_title text, p_min_credits numeric, p_exit_course bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_years int;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change NEP options'; end if;
  select p.years into v_years from public.programme p where p.id = p_programme and p.school_id = v_school;
  if v_years is null then raise exception 'Unknown programme'; end if;
  if p_year is null or p_year < 1 or p_year >= v_years then raise exception 'An exit is after year 1 to year %', v_years - 1; end if;
  if coalesce(btrim(p_title), '') = '' then raise exception 'Name the award, for example UG Certificate in Physics'; end if;
  if p_min_credits is null or p_min_credits < 0 or p_min_credits > 1000 then raise exception 'Credits needed between 0 and 1000'; end if;
  if p_exit_course is not null and not exists (select 1 from acad.course c where c.id = p_exit_course and c.school_id = v_school) then raise exception 'Unknown course'; end if;
  insert into acad.nep_exit_level (school_id, programme_id, year_no, title, min_credits, exit_course_id)
  values (v_school, p_programme, p_year, left(btrim(p_title), 160), p_min_credits, p_exit_course)
  on conflict (programme_id, year_no) do update set title = excluded.title, min_credits = excluded.min_credits, exit_course_id = excluded.exit_course_id;
end $$;
revoke all on function public.save_nep_exit_level(bigint, int, text, numeric, bigint) from public, anon;
grant execute on function public.save_nep_exit_level(bigint, int, text, numeric, bigint) to authenticated;

create or replace function public.remove_nep_exit_level(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change NEP options'; end if;
  delete from acad.nep_exit_level where id = p_id and school_id = public.current_school_id();
end $$;
revoke all on function public.remove_nep_exit_level(bigint) from public, anon;
grant execute on function public.remove_nep_exit_level(bigint) to authenticated;

-- a minor (p_id null = new); returns its id
create or replace function public.save_nep_minor(p_id bigint, p_name text, p_department bigint, p_active boolean default true) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change minors'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Name the minor, for example Economics'; end if;
  if p_department is not null and not exists (select 1 from public.department d where d.id = p_department and d.school_id = v_school) then raise exception 'Unknown department'; end if;
  if p_id is null then
    insert into acad.nep_minor (school_id, name, department_id, active) values (v_school, left(btrim(p_name), 80), p_department, coalesce(p_active, true)) returning id into v_id;
  else
    update acad.nep_minor set name = left(btrim(p_name), 80), department_id = p_department, active = coalesce(p_active, true)
     where id = p_id and school_id = v_school returning id into v_id;
    if v_id is null then raise exception 'Unknown minor'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'There is already a minor with that name';
end $$;
revoke all on function public.save_nep_minor(bigint, text, bigint, boolean) from public, anon;
grant execute on function public.save_nep_minor(bigint, text, bigint, boolean) to authenticated;

create or replace function public.set_nep_minor_course(p_minor bigint, p_course bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head change minors'; end if;
  if not exists (select 1 from acad.nep_minor m where m.id = p_minor and m.school_id = v_school) then raise exception 'Unknown minor'; end if;
  if p_on then
    if not exists (select 1 from acad.course c where c.id = p_course and c.school_id = v_school) then raise exception 'Unknown course'; end if;
    insert into acad.nep_minor_course (school_id, minor_id, course_id) values (v_school, p_minor, p_course) on conflict (minor_id, course_id) do nothing;
  else
    delete from acad.nep_minor_course where minor_id = p_minor and course_id = p_course and school_id = v_school;
  end if;
end $$;
revoke all on function public.set_nep_minor_course(bigint, bigint, boolean) from public, anon;
grant execute on function public.set_nep_minor_course(bigint, bigint, boolean) to authenticated;

-- ---- exit and re-entry (internal: callers check who) -------------------------------------------------------------------
create or replace function app.nep_do_exit(p_student bigint, p_year int, p_request bigint, p_confirm_dues boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); pl record; a record; v_reasons text[]; v_title text; v_dues text; v_id bigint; v_status text;
begin
  if p_year is null then raise exception 'Choose the year of the exit'; end if;
  select * into pl from app.nep_place(p_student);
  if pl.programme_id is null then raise exception 'The student is not in a programme'; end if;
  if not exists (select 1 from acad.nep_setting n where n.programme_id = pl.programme_id and n.exits_on) then raise exception 'Exits are not switched on for this programme'; end if;
  select s.status into v_status from public.student s where s.id = p_student and s.school_id = v_school for update;
  if not app.student_on_roll(v_status) then raise exception 'This student is not on the rolls now'; end if;
  select x.credits_earned, x.cgpa into a from app.degree_audit_rows(array[p_student]) x;
  v_reasons := app.nep_level_reasons(p_student, p_year, a.credits_earned, pl.year_no);
  if cardinality(v_reasons) > 0 then raise exception 'Not yet: %', array_to_string(v_reasons, '; '); end if;
  select string_agg(d.source || coalesce(': ' || d.note, '') || case when coalesce(d.amount, 0) > 0 then ' (Rs ' || d.amount || ')' else '' end, '; ')
    into v_dues from app.student_open_dues(array[p_student]) d;
  if v_dues is not null then
    if not coalesce(p_confirm_dues, false) then raise exception 'Open dues: %. Confirm to approve the exit anyway.', left(v_dues, 300); end if;
    if not coalesce(app.is_head(), false) then raise exception 'Dues are open (%). Only the head can approve the exit before they are cleared.', left(v_dues, 200); end if;
  end if;
  select l.title into v_title from acad.nep_exit_level l where l.programme_id = pl.programme_id and l.year_no = p_year;
  insert into acad.nep_award (school_id, student_id, programme_id, year_no, title, credits, cgpa, request_id, awarded_by)
  values (v_school, p_student, pl.programme_id, p_year, v_title, coalesce(a.credits_earned, 0), a.cgpa, p_request, app.my_staff_id())
  returning id into v_id;
  update public.student set status = 'discontinued', left_reason = 'passed_out', left_on = (now() at time zone 'Asia/Kolkata')::date,
         exit_remark = left('Exited with ' || v_title, 200) where id = p_student;
  return v_id;
end $$;
revoke all on function app.nep_do_exit(bigint, int, bigint, boolean) from public, anon, authenticated;

-- when a student who exited may come back: by the re-entry years, and before the programme's time limit (null = no limit known)
create or replace function app.nep_reentry_until(p_award bigint) returns date
language sql stable security definer set search_path = '' as $$
  select least((a.awarded_on + make_interval(years => coalesce(n.reentry_years, 3)))::date,
               (select (min(y.start_date) + make_interval(years => coalesce(t.max_years, p.years + 2)))::date - 1
                from public.student_enrollment e join public.section s2 on s2.id = e.section_id join public.class c2 on c2.id = s2.class_id and c2.programme_id = a.programme_id
                join public.academic_year y on y.id = e.academic_year_id
                where e.student_id = a.student_id))
  from acad.nep_award a join public.programme p on p.id = a.programme_id
  left join acad.nep_setting n on n.programme_id = a.programme_id
  left join acad.programme_time_limit t on t.programme_id = a.programme_id
  where a.id = p_award;
$$;
revoke all on function app.nep_reentry_until(bigint) from public, anon, authenticated;

-- ---- the student applies ---------------------------------------------------------------------------------------------------
create or replace function public.nep_apply(p_kind text, p_minor bigint default null, p_exit_year int default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_sid bigint := app.nep_me(); pl record; n acad.nep_setting; v_status text; v_g numeric; v_id bigint;
  v_md bigint; v_cur acad.nep_student; a record; v_reasons text[]; v_aw bigint;
begin
  if v_sid is null then raise exception 'Only the student applies, from their own login'; end if;
  if not public.is_higher_ed(v_school) then raise exception 'NEP tracks are for colleges and universities'; end if;
  if p_kind not in ('minor', 'honours', 'research', 'exit', 'reentry') then raise exception 'Choose minor, honours, research, exit or re-entry'; end if;
  select * into pl from app.nep_place(v_sid);
  if pl.programme_id is null then raise exception 'You are not in a programme'; end if;
  select * into n from acad.nep_setting where programme_id = pl.programme_id;
  select s.status into v_status from public.student s where s.id = v_sid;
  select * into v_cur from acad.nep_student where student_id = v_sid;
  if p_kind <> 'reentry' and not app.student_on_roll(v_status) then raise exception 'You are not on the rolls now'; end if;
  if exists (select 1 from acad.nep_request r where r.student_id = v_sid and r.status = 'pending'
             and (case when r.kind = 'research' then 'honours' else r.kind end) = (case when p_kind = 'research' then 'honours' else p_kind end)) then
    raise exception 'You already have a request waiting for this'; end if;
  if p_kind = 'minor' then
    if not coalesce(n.minor_on, false) then raise exception 'Your programme has no minors'; end if;
    if 2 * coalesce(pl.year_no, 0) < n.minor_from_semester then raise exception 'You choose a minor from semester %', n.minor_from_semester; end if;
    select m.department_id into v_md from acad.nep_minor m where m.id = p_minor and m.school_id = v_school and m.active
      and exists (select 1 from acad.nep_minor_course mc where mc.minor_id = m.id);
    if not found then raise exception 'Choose one of the minors offered'; end if;
    if v_md is not null and v_md = pl.department_id then raise exception 'A minor is from another department: choose another'; end if;
    if v_cur.minor_id = p_minor then raise exception 'This is already your minor'; end if;
  elsif p_kind in ('honours', 'research') then
    if p_kind = 'honours' and not coalesce(n.honours_on, false) then raise exception 'Your programme has no honours application'; end if;
    if p_kind = 'research' and not coalesce(n.research_on, false) then raise exception 'Your programme has no honours with research'; end if;
    if v_cur.track = p_kind then raise exception 'This is already approved for you'; end if;
    v_g := app.nep_gate_cgpa(v_sid, n.gate_semester);
    if v_g is null then raise exception 'Apply after the results of semester % are out', n.gate_semester; end if;
    if p_kind = 'honours' and n.honours_min_cgpa is not null and v_g < n.honours_min_cgpa then
      raise exception 'Your CGPA after semester % is %; honours needs %', n.gate_semester, v_g, n.honours_min_cgpa; end if;
    if p_kind = 'research' and v_g < n.research_min_cgpa then
      raise exception 'Your CGPA after semester % is %; research needs %. You can apply for honours', n.gate_semester, v_g, n.research_min_cgpa; end if;
  elsif p_kind = 'exit' then
    if not coalesce(n.exits_on, false) then raise exception 'Your programme has no exits with an award'; end if;
    if p_exit_year is null then raise exception 'Choose the year you exit after'; end if;
    select x.credits_earned into a from app.degree_audit_rows(array[v_sid]) x;
    v_reasons := app.nep_level_reasons(v_sid, p_exit_year, a.credits_earned, pl.year_no);
    if cardinality(v_reasons) > 0 then raise exception 'Not yet: %', array_to_string(v_reasons, '; '); end if;
  else
    select aw.id into v_aw from acad.nep_award aw where aw.student_id = v_sid and aw.reentered_at is null order by aw.awarded_on desc limit 1;
    if v_aw is null or app.student_on_roll(v_status) then raise exception 'Re-entry is for students who exited with an award'; end if;
    if app.nep_reentry_until(v_aw) < (now() at time zone 'Asia/Kolkata')::date then
      raise exception 'The time to come back ended on %', to_char(app.nep_reentry_until(v_aw), 'DD Mon YYYY'); end if;
  end if;
  insert into acad.nep_request (school_id, student_id, kind, minor_id, exit_year, note)
  values (v_school, v_sid, p_kind, case when p_kind = 'minor' then p_minor end, case when p_kind = 'exit' then p_exit_year end,
          left(nullif(btrim(coalesce(p_note, '')), ''), 300))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.nep_apply(text, bigint, int, text) from public, anon;
grant execute on function public.nep_apply(text, bigint, int, text) to authenticated;

create or replace function public.nep_withdraw(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update acad.nep_request set status = 'withdrawn', decided_at = now()
   where id = p_id and student_id = app.nep_me() and status = 'pending' and school_id = public.current_school_id();
  if not found then raise exception 'Nothing to withdraw'; end if;
end $$;
revoke all on function public.nep_withdraw(bigint) from public, anon;
grant execute on function public.nep_withdraw(bigint) to authenticated;

-- ---- the office or the HoD decides -----------------------------------------------------------------------------------------
create or replace function public.decide_nep_request(p_id bigint, p_approve boolean, p_note text default null, p_confirm_dues boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); r acad.nep_request; pl record; n acad.nep_setting; v_g numeric; v_award bigint;
  v_note text := left(nullif(btrim(coalesce(p_note, '')), ''), 300);
begin
  select * into r from acad.nep_request where id = p_id and school_id = v_school for update;
  if r.id is null then raise exception 'Unknown request'; end if;
  if r.status <> 'pending' then raise exception 'This request was already decided'; end if;
  if r.kind in ('exit', 'reentry') then
    if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head decide exits and re-entry'; end if;
  elsif not app.nep_approver_for(r.student_id) then
    raise exception 'Only the student''s Head of Department, the Registrar, the Controller of Examinations or the head decide this';
  end if;
  if not p_approve then
    if v_note is null then raise exception 'Give the student a reason'; end if;
    update acad.nep_request set status = 'rejected', decision_note = v_note, decided_by = app.my_staff_id(), decided_at = now() where id = r.id;
    return jsonb_build_object('status', 'rejected');
  end if;
  if r.kind = 'reentry' then raise exception 'Re-admit the student from the exit awards: choose the class section'; end if;
  select * into pl from app.nep_place(r.student_id);
  select * into n from acad.nep_setting where programme_id = pl.programme_id;
  if r.kind = 'minor' then
    if not coalesce(n.minor_on, false) then raise exception 'Minors are switched off for this programme'; end if;
    if not exists (select 1 from acad.nep_minor m where m.id = r.minor_id and m.active) then raise exception 'That minor is no longer offered'; end if;
    insert into acad.nep_student (student_id, school_id, minor_id) values (r.student_id, v_school, r.minor_id)
    on conflict (student_id) do update set minor_id = excluded.minor_id;
  elsif r.kind in ('honours', 'research') then
    if (r.kind = 'honours' and not coalesce(n.honours_on, false)) or (r.kind = 'research' and not coalesce(n.research_on, false)) then
      raise exception 'This is switched off for the programme'; end if;
    v_g := app.nep_gate_cgpa(r.student_id, n.gate_semester);
    if v_g is null then raise exception 'Results of semester % are not out for this student', n.gate_semester; end if;
    if r.kind = 'research' and v_g < n.research_min_cgpa then raise exception 'CGPA after semester % is %; research needs %', n.gate_semester, v_g, n.research_min_cgpa; end if;
    if r.kind = 'honours' and n.honours_min_cgpa is not null and v_g < n.honours_min_cgpa then raise exception 'CGPA after semester % is %; honours needs %', n.gate_semester, v_g, n.honours_min_cgpa; end if;
    insert into acad.nep_student (student_id, school_id, track) values (r.student_id, v_school, r.kind)
    on conflict (student_id) do update set track = excluded.track;
  else
    v_award := app.nep_do_exit(r.student_id, r.exit_year, r.id, p_confirm_dues);
  end if;
  update acad.nep_request set status = 'approved', decision_note = v_note, decided_by = app.my_staff_id(), decided_at = now() where id = r.id;
  return jsonb_build_object('status', 'approved', 'award', v_award);
end $$;
revoke all on function public.decide_nep_request(bigint, boolean, text, boolean) from public, anon;
grant execute on function public.decide_nep_request(bigint, boolean, text, boolean) to authenticated;

-- the office records an exit for a student who did not apply in the app (by admission number)
create or replace function public.nep_record_exit(p_admission_no text, p_year int, p_note text default null, p_confirm_dues boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_sid bigint; v_req bigint; v_award bigint;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head decide exits and re-entry'; end if;
  select s.id into v_sid from public.student s where s.school_id = v_school and s.admission_no = btrim(coalesce(p_admission_no, ''));
  if v_sid is null then raise exception 'No student with that admission no'; end if;
  if exists (select 1 from acad.nep_request r where r.student_id = v_sid and r.kind = 'exit' and r.status = 'pending') then
    raise exception 'This student has an exit request waiting: decide it below'; end if;
  insert into acad.nep_request (school_id, student_id, kind, exit_year, note, status, decided_by, decided_at)
  values (v_school, v_sid, 'exit', p_year, left(nullif(btrim(coalesce(p_note, '')), ''), 300), 'approved', app.my_staff_id(), now()) returning id into v_req;
  v_award := app.nep_do_exit(v_sid, p_year, v_req, p_confirm_dues);
  return v_award;
end $$;
revoke all on function public.nep_record_exit(text, int, text, boolean) from public, anon;
grant execute on function public.nep_record_exit(text, int, text, boolean) to authenticated;

-- re-admit a student who exited, into the next year of the programme
create or replace function public.nep_reenter(p_award bigint, p_section bigint, p_year bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); a acad.nep_award; v_cls public.class; y public.academic_year; v_until date; v_status text;
begin
  if not app.grad_admin() then raise exception 'Only the Registrar, the Controller of Examinations or the head decide exits and re-entry'; end if;
  select * into a from acad.nep_award where id = p_award and school_id = v_school for update;
  if a.id is null then raise exception 'Unknown award'; end if;
  if a.reentered_at is not null then raise exception 'This student already came back'; end if;
  select s.status into v_status from public.student s where s.id = a.student_id for update;
  if app.student_on_roll(v_status) then raise exception 'This student is on the rolls'; end if;
  if v_status in ('deceased', 'expelled') then raise exception 'This student cannot come back'; end if;
  select c.* into v_cls from public.section sec join public.class c on c.id = sec.class_id where sec.id = p_section and sec.school_id = v_school;
  if v_cls.id is null then raise exception 'Choose a class section here'; end if;
  if v_cls.programme_id is distinct from a.programme_id or v_cls.year_no is distinct from (a.year_no + 1)::smallint then
    raise exception 'Choose a section of year % of the same programme', a.year_no + 1; end if;
  select * into y from public.academic_year where id = p_year and school_id = v_school;
  if y.id is null then raise exception 'Choose the year they come back in'; end if;
  v_until := app.nep_reentry_until(a.id);
  if v_until is not null and y.start_date > v_until then
    raise exception 'Too late to come back: re-entry was open until % (re-entry years and the time limit to finish)', to_char(v_until, 'DD Mon YYYY'); end if;
  perform set_config('student.keep_current', 'on', true);
  update public.student set status = 'active' where id = a.student_id;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
  values (v_school, a.student_id, y.id, p_section, 0, 'active')
  on conflict (student_id, academic_year_id) do update set section_id = excluded.section_id, status = 'active';
  perform set_config('student.keep_current', 'off', true);
  update acad.nep_award set reentered_at = now(), reentry_year_id = y.id, reentry_section_id = p_section where id = a.id;
  update acad.nep_request set status = 'approved', decision_note = coalesce(left(nullif(btrim(coalesce(p_note, '')), ''), 300), decision_note),
         decided_by = app.my_staff_id(), decided_at = now()
   where student_id = a.student_id and kind = 'reentry' and status = 'pending';
  perform app.grad_audit(v_school, 'changed', 'Re-entry', a.id, 'Re-admitted into year ' || (a.year_no + 1) || ' after ' || a.title, '{}');
end $$;
revoke all on function public.nep_reenter(bigint, bigint, bigint, text) from public, anon;
grant execute on function public.nep_reenter(bigint, bigint, bigint, text) to authenticated;

-- ---- screens -----------------------------------------------------------------------------------------------------------------
-- a student's NEP picture: rules of their programme, minor and track, requests, awards, and the awards they qualify for
create or replace function public.student_nep_status(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); pl record; n acad.nep_setting; ns acad.nep_student; au record; v_opts jsonb; v_best text;
  v_minor jsonb; v_g numeric;
begin
  if not public.is_higher_ed(v_school) then return null; end if;
  if not exists (select 1 from public.student s where s.id = p_student and s.school_id = v_school) then return null; end if;
  if not (app.owns_student(p_student) or app.grad_reader() or public.staff_sees_student(p_student)) then return null; end if;
  select * into pl from app.nep_place(p_student);
  select * into n from acad.nep_setting where programme_id = pl.programme_id;
  if n.programme_id is null or not (n.minor_on or n.honours_on or n.research_on or n.exits_on) then
    -- nothing switched on: only awards from earlier (if any)
    if not exists (select 1 from acad.nep_award a where a.student_id = p_student) then return jsonb_build_object('on', false); end if;
  end if;
  select * into ns from acad.nep_student where student_id = p_student;
  select * into au from app.degree_audit_rows(array[p_student]);
  v_g := case when n.honours_on or n.research_on then app.nep_gate_cgpa(p_student, n.gate_semester) end;
  select c into v_minor from jsonb_array_elements(coalesce(au.categories, '[]'::jsonb)) c where c ->> 'match' = 'minor' limit 1;
  select coalesce(jsonb_agg(jsonb_build_object('year_no', l.year_no, 'title', l.title, 'min_credits', l.min_credits,
           'exit_course', (select c.code || ' ' || c.name from acad.course c where c.id = l.exit_course_id),
           'reasons', to_jsonb(app.nep_level_reasons(p_student, l.year_no, au.credits_earned, pl.year_no))) order by l.year_no), '[]'::jsonb)
    into v_opts from acad.nep_exit_level l where l.programme_id = pl.programme_id and coalesce(n.exits_on, false);
  v_best := case when au.eligible then au.degree_title
                 else (select o ->> 'title' from jsonb_array_elements(v_opts) o where jsonb_array_length(o -> 'reasons') = 0 order by (o ->> 'year_no')::int desc limit 1) end;
  return jsonb_build_object(
    'on', true, 'programme_id', pl.programme_id, 'year_no', pl.year_no, 'years', pl.years,
    'setting', case when n.programme_id is null then null else jsonb_build_object('minor_on', n.minor_on, 'minor_credits', n.minor_credits, 'minor_from_semester', n.minor_from_semester,
      'honours_on', n.honours_on, 'honours_min_cgpa', n.honours_min_cgpa, 'research_on', n.research_on, 'research_title', n.research_title,
      'research_min_cgpa', n.research_min_cgpa, 'research_credits', n.research_credits, 'gate_semester', n.gate_semester,
      'exits_on', n.exits_on, 'reentry_years', n.reentry_years) end,
    'minor', case when ns.minor_id is null then null else jsonb_build_object('id', ns.minor_id, 'name', (select m.name from acad.nep_minor m where m.id = ns.minor_id),
      'earned', coalesce((v_minor ->> 'earned')::numeric, 0), 'required', n.minor_credits) end,
    'minors', case when coalesce(n.minor_on, false) then coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name,
        'courses', (select jsonb_agg(c.code || ' ' || c.name order by c.code) from acad.nep_minor_course mc join acad.course c on c.id = mc.course_id where mc.minor_id = m.id)) order by m.name)
      from acad.nep_minor m where m.school_id = v_school and m.active and (m.department_id is null or m.department_id is distinct from pl.department_id)
        and exists (select 1 from acad.nep_minor_course mc where mc.minor_id = m.id)), '[]'::jsonb) else '[]'::jsonb end,
    'track', ns.track, 'gate_cgpa', v_g,
    'requests', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'minor', (select m.name from acad.nep_minor m where m.id = r.minor_id),
        'exit_year', r.exit_year, 'note', r.note, 'status', r.status, 'decision_note', r.decision_note, 'created_at', r.created_at, 'decided_at', r.decided_at) order by r.created_at desc)
      from acad.nep_request r where r.student_id = p_student), '[]'::jsonb),
    'awards', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'year_no', a.year_no, 'title', a.title, 'credits', a.credits, 'cgpa', a.cgpa,
        'awarded_on', a.awarded_on, 'reentered_at', a.reentered_at, 'reentry_until', app.nep_reentry_until(a.id)) order by a.awarded_on desc)
      from acad.nep_award a where a.student_id = p_student), '[]'::jsonb),
    'exits', v_opts, 'credits', au.credits_earned, 'cgpa', au.cgpa,
    'full', jsonb_build_object('title', au.degree_title, 'eligible', au.eligible, 'reasons', to_jsonb(au.reasons)),
    'qualifies', v_best);
end $$;
revoke all on function public.student_nep_status(bigint) from public, anon;
grant execute on function public.student_nep_status(bigint) to authenticated;

-- requests for the office and HoDs (the ones the caller can see; can_decide says whether they decide it)
create or replace function public.nep_requests(p_status text default 'pending')
returns table (id bigint, student_id bigint, full_name text, admission_no text, programme_code text, year_no smallint, kind text, minor text, exit_year smallint,
               exit_title text, note text, status text, decision_note text, created_at timestamptz, decided_at timestamptz, gate_cgpa numeric, can_decide boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.student_id, s.full_name, s.admission_no, p.code, pl.year_no, r.kind, m.name, r.exit_year,
         (select l.title from acad.nep_exit_level l where l.programme_id = pl.programme_id and l.year_no = r.exit_year),
         r.note, r.status, r.decision_note, r.created_at, r.decided_at,
         case when r.kind in ('honours', 'research') then app.nep_gate_cgpa(r.student_id, coalesce(n.gate_semester, 6)) end,
         r.status = 'pending' and case when r.kind in ('exit', 'reentry') then app.grad_admin() else app.nep_approver_for(r.student_id) end
  from acad.nep_request r join public.student s on s.id = r.student_id
  cross join lateral app.nep_place(r.student_id) pl
  left join public.programme p on p.id = pl.programme_id
  left join acad.nep_setting n on n.programme_id = pl.programme_id
  left join acad.nep_minor m on m.id = r.minor_id
  where r.school_id = public.current_school_id() and public.is_higher_ed(public.current_school_id())
    and (p_status is null or r.status = p_status)
    and (app.grad_reader() or pl.department_id in (select app.my_headed_departments()))
  order by r.created_at desc limit 500;
$$;
revoke all on function public.nep_requests(text) from public, anon;
grant execute on function public.nep_requests(text) to authenticated;

create or replace function public.nep_awards()
returns table (id bigint, student_id bigint, full_name text, admission_no text, programme_id bigint, programme_code text, year_no smallint, title text,
               credits numeric, cgpa numeric, awarded_on date, reentered_at timestamptz, reentry_until date)
language sql stable security definer set search_path = '' as $$
  select a.id, a.student_id, s.full_name, s.admission_no, a.programme_id, p.code, a.year_no, a.title, a.credits, a.cgpa, a.awarded_on, a.reentered_at, app.nep_reentry_until(a.id)
  from acad.nep_award a join public.student s on s.id = a.student_id join public.programme p on p.id = a.programme_id
  where a.school_id = public.current_school_id() and app.grad_reader()
  order by a.awarded_on desc, s.full_name limit 1000;
$$;
revoke all on function public.nep_awards() from public, anon;
grant execute on function public.nep_awards() to authenticated;

-- ---- the degree audit (0955, and the NEP tracks) ---------------------------------------------------------------------------
create or replace function app.degree_audit_rows(p_students bigint[])
returns table (student_id bigint, full_name text, admission_no text, reg_no text, programme_id bigint, programme_code text, degree_title text,
               credits_earned numeric, credits_required numeric, cgpa numeric, min_cgpa numeric, backlogs int,
               categories jsonb, missing_courses jsonb, extras jsonb, eligible boolean, reasons text[])
language plpgsql stable security definer set search_path = '' as $fn$
begin
  -- dynamic so the plan sees the real list of students (a generic plan is far slower for a whole batch)
  return query execute $q$
  with st as (
    select s.id sid, s.full_name, s.admission_no, s.university_reg_no, pe.programme_id, pe.fail_counts
    from public.student s
    cross join lateral (
      select c.programme_id, coalesce(es.fail_counts_in_gpa, true) fail_counts
      from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
      left join public.programme p on p.id = c.programme_id left join exam.eval_scheme es on es.id = p.eval_scheme_id
      where e.student_id = s.id and c.programme_id is not null
      order by (e.status = 'active') desc, e.academic_year_id desc limit 1) pe
    where s.id in (select unnest($1))),
  -- bridge courses of lateral entrants: must be passed; counted in credits / CGPA / a category only when the programme says so
  brg as materialized (select b.student_id, b.course_id, b.in_credits, b.in_cgpa, b.fill_category_id from app.bridge_rows_full($1) b),
  -- NEP (0956): the programme's options and the student's minor and track; the chosen minor's courses
  nep as materialized (
    select st.sid, n.*, ns.minor_id, ns.track, m.name minor_name
    from st join acad.nep_setting n on n.programme_id = st.programme_id
    left join acad.nep_student ns on ns.student_id = st.sid
    left join acad.nep_minor m on m.id = ns.minor_id and n.minor_on),
  mcs as materialized (
    select nep.sid student_id, mc.course_id from nep join acad.nep_minor_course mc on mc.minor_id = nep.minor_id where nep.minor_on),
  -- latest counted attempt of each course (as student_standing)
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.point, cr.passed,
           (brg.course_id is not null) is_bridge, coalesce(brg.in_credits, true) in_credits, coalesce(brg.in_cgpa, true) in_cgpa, brg.fill_category_id
    from exam.course_result cr
    left join brg on brg.student_id = cr.student_id and brg.course_id = cr.course_id
    where cr.student_id in (select unnest($1)) and cr.counts
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  -- backlogs (as student_backlogs): latest of counted or withdrawn attempts not passed, and never passed
  latw as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
    from exam.course_result cr
    where cr.student_id in (select unnest($1)) and (cr.counts or cr.grade = 'W')
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  passed_any as (select distinct cr.student_id, cr.course_id from exam.course_result cr where cr.student_id in (select unnest($1)) and cr.counts and cr.passed),
  bl as (
    select w.student_id, count(*)::int n from latw w
    left join passed_any p on p.student_id = w.student_id and p.course_id = w.course_id
    where not w.passed and p.student_id is null
    group by w.student_id),
  mooc as (select m.student_id, sum(m.credits) credits from app.grad_mooc_credits($1) m group by m.student_id),
  -- credits a lateral entrant is exempt from, or a transfer student brings (a course passed here is not counted twice)
  ent as materialized (
    select e.* from app.entry_credit_rows($1) e
    where e.course_id is null or not exists (select 1 from passed_any p where p.student_id = e.student_id and p.course_id = e.course_id)),
  entsum as (
    select e.student_id, sum(e.credits) credits,
           max(case when e.source = 'exempt' then 1 else 0 end) has_exempt, sum(e.credits) filter (where e.source = 'exempt') exempt_credits,
           sum(e.credits) filter (where e.source = 'transfer') transfer_credits
    from ent e group by e.student_id),
  std as (
    select st.sid,
      round(sum(l.credits * l.point) filter (where l.in_cgpa and (l.passed or st.fail_counts)) / nullif(sum(l.credits) filter (where l.in_cgpa and (l.passed or st.fail_counts)), 0), 2) cgpa,
      coalesce(sum(l.credits) filter (where l.passed and l.in_credits), 0) earned
    from st left join lat l on l.student_id = st.sid group by st.sid),
  -- passed courses with their type and whether they belong to the student's programme (exempt and transferred ones too;
  -- bridge courses only go into the category the programme chose for them, below; a chosen minor's courses are not open electives)
  pc_passed as materialized (
    select l.student_id, l.credits, c.kind, (pc.id is not null and not coalesce(pc.open_elective, false)) in_prog,
           exists (select 1 from mcs where mcs.student_id = l.student_id and mcs.course_id = l.course_id) is_minor
    from lat l join st on st.sid = l.student_id join acad.course c on c.id = l.course_id
    left join acad.programme_course pc on pc.programme_id = st.programme_id and pc.course_id = l.course_id
    where l.passed and not l.is_bridge
    union all
    select e.student_id, e.credits, e.kind,
      e.course_id is null or exists (select 1 from acad.programme_course pc where pc.programme_id = st.programme_id and pc.course_id = e.course_id and not coalesce(pc.open_elective, false)),
      false
    from ent e join st on st.sid = e.student_id
    where e.kind is not null),
  catsum as (
    select u.student_id, u.gid, sum(u.credits) earned from (
      select x.student_id, g.id gid, x.credits
      from pc_passed x join st on st.sid = x.student_id
      join acad.graduation_rule_category g on g.programme_id = st.programme_id
        and ((g.match = 'open' and not x.in_prog and not x.is_minor) or (g.match = 'kinds' and x.in_prog and x.kind = any(g.kinds)))
      union all
      select l.student_id, l.fill_category_id, l.credits from lat l where l.passed and l.is_bridge and l.fill_category_id is not null) u
    group by u.student_id, u.gid),
  cats as (
    select st.sid, jsonb_agg(jsonb_build_object('name', g.name, 'match', g.match, 'required', g.min_credits,
             'earned', case when g.match = 'mooc' then coalesce(m.credits, 0) else coalesce(cs.earned, 0) end) order by g.id) j
    from st join acad.graduation_rule_category g on g.programme_id = st.programme_id
    left join catsum cs on cs.student_id = st.sid and cs.gid = g.id
    left join mooc m on m.student_id = st.sid
    group by st.sid),
  -- NEP figures: minor credits (passed basket courses outside the programme's own), research project credits, CGPA after semester N
  nepx as (
    select nep.sid, nep.minor_on, nep.minor_name, nep.minor_credits, nep.track, nep.honours_on, nep.honours_min_cgpa, nep.research_on, nep.research_title,
      nep.research_min_cgpa, nep.research_credits, nep.gate_semester,
      coalesce((select sum(l.credits) from lat l join mcs on mcs.student_id = l.student_id and mcs.course_id = l.course_id
                where l.student_id = nep.sid and l.passed and not l.is_bridge
                  and not exists (select 1 from acad.programme_course pc where pc.programme_id = nep.programme_id and pc.course_id = l.course_id and not coalesce(pc.open_elective, false))), 0) minor_earned,
      coalesce((select sum(l.credits) from lat l join acad.course c on c.id = l.course_id where l.student_id = nep.sid and l.passed and c.kind = 'project'), 0) research_earned,
      case when nep.honours_on or nep.research_on then
        (select sr.cgpa from exam.semester_result sr where sr.student_id = nep.sid and sr.semester_no >= nep.gate_semester and sr.withheld_reason is null
         order by sr.semester_no, sr.published_at desc limit 1) end gate_cgpa
    from nep),
  -- shown as information lines in the categories (nothing required: never blocking)
  entcats as (
    select st.sid,
      case when es.exempt_credits is not null then jsonb_build_array(jsonb_build_object('name', 'Exempt on lateral entry', 'match', 'entry', 'required', 0, 'earned', es.exempt_credits)) else '[]'::jsonb end
      || case when es.transfer_credits is not null then jsonb_build_array(jsonb_build_object('name', 'Transferred in', 'match', 'entry', 'required', 0, 'earned', es.transfer_credits)) else '[]'::jsonb end
      || case when nx.minor_name is not null then jsonb_build_array(jsonb_build_object('name', 'Minor: ' || nx.minor_name, 'match', 'minor', 'required', nx.minor_credits, 'earned', nx.minor_earned)) else '[]'::jsonb end
      || case when nx.track = 'research' and nx.research_on then jsonb_build_array(jsonb_build_object('name', 'Research project', 'match', 'research', 'required', nx.research_credits, 'earned', nx.research_earned)) else '[]'::jsonb end j
    from st left join entsum es on es.student_id = st.sid left join nepx nx on nx.sid = st.sid
    where es.student_id is not null or nx.sid is not null),
  need as (
    select st.sid, pc.course_id from st join acad.graduation_rule r on r.programme_id = st.programme_id and r.core_mandatory
      join acad.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null
    union
    select st.sid, rc.course_id from st join acad.graduation_rule_course rc on rc.programme_id = st.programme_id
    union
    select b.student_id, b.course_id from brg b),
  miss as (
    select n.sid, jsonb_agg(jsonb_build_object('course_id', c.id, 'code', c.code, 'name', c.name) order by c.code) j, count(*)::int k
    from need n join acad.course c on c.id = n.course_id
    left join passed_any p on p.student_id = n.sid and p.course_id = n.course_id
    where p.student_id is null
      and not exists (select 1 from ent e where e.student_id = n.sid and e.course_id = n.course_id)
    group by n.sid),
  ext as (
    select st.sid, jsonb_agg(jsonb_build_object('id', x.id, 'label', x.label, 'met', coalesce(s.met, false), 'note', s.note) order by x.id) j,
           count(*) filter (where not coalesce(s.met, false))::int open_n
    from st join acad.graduation_rule_extra x on x.programme_id = st.programme_id
    left join acad.graduation_extra_status s on s.extra_id = x.id and s.student_id = st.sid
    group by st.sid),
  res as (
    select st.*, p.code pcode, r.id rule_id,
      -- the award title: the research title on that track; "with Minor in X" once the minor's credits are met
      case when r.degree_title is null then null
           else case when nx.track = 'research' and nx.research_on then coalesce(nx.research_title, r.degree_title || ' (with Research)') else r.degree_title end
                || case when nx.minor_name is not null and nx.minor_earned >= nx.minor_credits then ' with Minor in ' || nx.minor_name else '' end end degree_title,
      r.total_credits, r.min_cgpa, r.no_backlogs,
      std.earned + coalesce(m.credits, 0) + coalesce(es.credits, 0) earned, std.cgpa, coalesce(bl.n, 0) backlogs,
      coalesce(cats.j, '[]'::jsonb) cats, coalesce(ec.j, '[]'::jsonb) ecats, coalesce(miss.j, '[]'::jsonb) miss, coalesce(miss.k, 0) miss_n,
      coalesce(ext.j, '[]'::jsonb) ext, coalesce(ext.open_n, 0) ext_open,
      nx.sid is not null has_nep, nx.track, nx.honours_on, nx.honours_min_cgpa, nx.research_on, nx.research_min_cgpa, nx.research_credits,
      nx.research_earned, nx.gate_semester, nx.gate_cgpa
    from st join std on std.sid = st.sid
    left join public.programme p on p.id = st.programme_id
    left join acad.graduation_rule r on r.programme_id = st.programme_id
    left join mooc m on m.student_id = st.sid
    left join entsum es on es.student_id = st.sid
    left join entcats ec on ec.sid = st.sid
    left join bl on bl.student_id = st.sid
    left join cats on cats.sid = st.sid
    left join miss on miss.sid = st.sid
    left join ext on ext.sid = st.sid
    left join nepx nx on nx.sid = st.sid),
  why as (
    select res.*, array_remove(array[
      case when res.rule_id is null then 'No graduation rules for this programme yet' end,
      case when res.total_credits is not null and res.earned < res.total_credits then 'Credits ' || trim(to_char(res.earned, 'FM9999990.0')) || ' of ' || trim(to_char(res.total_credits, 'FM9999990.0')) end,
      case when res.min_cgpa is not null and coalesce(res.cgpa, 0) < res.min_cgpa then 'CGPA ' || coalesce(res.cgpa::text, 'none') || ', needs ' || res.min_cgpa end,
      case when res.rule_id is not null and res.no_backlogs and res.backlogs > 0 then res.backlogs || ' active backlog' || case when res.backlogs > 1 then 's' else '' end end,
      case when res.miss_n > 0 then res.miss_n || ' compulsory course' || case when res.miss_n > 1 then 's' else '' end || ' not passed' end,
      case when res.ext_open > 0 then res.ext_open || ' condition' || case when res.ext_open > 1 then 's' else '' end || ' not met' end,
      -- NEP tracks
      case when res.has_nep and res.honours_on and res.track is null then 'No honours approval yet' end,
      case when res.has_nep and res.track = 'honours' and res.honours_on and res.honours_min_cgpa is not null and coalesce(res.gate_cgpa, 0) < res.honours_min_cgpa
           then 'CGPA after semester ' || res.gate_semester || ' ' || coalesce(res.gate_cgpa::text, 'none') || ', honours needs ' || res.honours_min_cgpa end,
      case when res.has_nep and res.track = 'research' and res.research_on and coalesce(res.gate_cgpa, 0) < res.research_min_cgpa
           then 'CGPA after semester ' || res.gate_semester || ' ' || coalesce(res.gate_cgpa::text, 'none') || ', research needs ' || res.research_min_cgpa end,
      case when res.has_nep and res.track = 'research' and res.research_on and res.research_earned < res.research_credits
           then 'Research project credits ' || trim(to_char(res.research_earned, 'FM9999990.0')) || ' of ' || trim(to_char(res.research_credits, 'FM9999990.0')) end]
      || coalesce((select array_agg(c ->> 'name' || ' credits ' || (c ->> 'earned') || ' of ' || (c ->> 'required'))
                   from jsonb_array_elements(res.cats) c where (c ->> 'earned')::numeric < (c ->> 'required')::numeric), '{}'), null) reasons
    from res)
  select why.sid, why.full_name, why.admission_no, why.university_reg_no, why.programme_id, why.pcode, why.degree_title,
         why.earned, why.total_credits, why.cgpa, why.min_cgpa, why.backlogs, why.cats || why.ecats, why.miss, why.ext,
         cardinality(why.reasons) = 0, why.reasons
  from why order by why.full_name
$q$ using p_students;
end $fn$;
revoke all on function app.degree_audit_rows(bigint[]) from public, anon, authenticated;

-- ---- promotion (0943): a pending exit or honours request, and the honours approval before the final year ----------------------
create or replace function app.promotion_standing(p_students bigint[], p_from_year bigint)
returns table (student_id bigint, programme_id bigint, year_no smallint, section_id bigint, credits numeric, backlogs int,
               pending text[], proposed text, reasons text[], deadline date, time_flag text)
language sql stable security definer set search_path = '' as $$
  with st as materialized (
    select e.student_id sid, e.section_id, c.programme_id, c.year_no, ent.entry_semester
    from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
    left join acad.student_entry ent on ent.student_id = e.student_id
    where e.academic_year_id = p_from_year and e.student_id = any(p_students) and c.programme_id is not null and c.year_no is not null),
  -- bridge courses that don't count towards credits (the programme's setting)
  brg as materialized (select b.student_id, b.course_id from app.bridge_rows(p_students) b where not b.in_credits),
  lat as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.credits, cr.passed
    from exam.course_result cr
    where cr.student_id = any(p_students) and cr.counts
      and not exists (select 1 from brg where brg.student_id = cr.student_id and brg.course_id = cr.course_id)
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  latw as (
    select distinct on (cr.student_id, cr.course_id) cr.student_id, cr.course_id, cr.passed
    from exam.course_result cr
    where cr.student_id = any(p_students) and (cr.counts or cr.grade = 'W')
    order by cr.student_id, cr.course_id, cr.attempt desc, cr.published_at desc),
  passed_any as (select distinct cr.student_id, cr.course_id from exam.course_result cr where cr.student_id = any(p_students) and cr.counts and cr.passed),
  bl as (
    select w.student_id, count(*)::int n from latw w
    left join passed_any p on p.student_id = w.student_id and p.course_id = w.course_id
    where not w.passed and p.student_id is null group by w.student_id),
  ent as materialized (
    select e.* from app.entry_credit_rows(p_students) e
    where e.course_id is null or not exists (select 1 from passed_any p where p.student_id = e.student_id and p.course_id = e.course_id)),
  cred as (
    select st.sid, coalesce((select sum(l.credits) from lat l where l.student_id = st.sid and l.passed), 0)
                 + coalesce((select sum(e.credits) from ent e where e.student_id = st.sid), 0) credits
    from st),
  rule as (
    select st.sid, r.id rid, r.min_credits, r.max_backlogs, r.must_clear_year
    from st left join acad.promotion_rule r on r.programme_id = st.programme_id and r.year_no = st.year_no),
  -- core courses of year K and before not passed (exempt and transferred ones count as passed)
  unclear as (
    select st.sid, count(*)::int n
    from st join rule ru on ru.sid = st.sid and ru.must_clear_year is not null
    join acad.programme_course pc on pc.programme_id = st.programme_id and pc.elective_group is null and pc.semester_no <= ru.must_clear_year * 2
    where not exists (select 1 from passed_any p where p.student_id = st.sid and p.course_id = pc.course_id)
      and not exists (select 1 from ent e where e.student_id = st.sid and e.course_id = pc.course_id)
    group by st.sid),
  pend as (
    select st.sid, array_remove(array[
      case when exists (select 1 from exam.reval_request r where r.student_id = st.sid and r.status in ('requested', 'forwarded') and r.kind in ('revaluation', 'retotalling'))
           then 'Revaluation pending' end,
      case when exists (select 1 from exam.supp_registration s where s.student_id = st.sid and s.status = 'registered')
           then 'Supplementary result pending' end,
      (select case when count(*) > 0 then 'Results not out for ' || count(*) || ' course' || case when count(*) > 1 then 's' else '' end end
         from acad.course_registration cr join public.semester sm on sm.id = cr.semester_id and sm.academic_year_id = p_from_year
         join acad.programme_course pc on pc.id = cr.programme_course_id
         where cr.student_id = st.sid and cr.status in ('registered', 'approved')
           and not exists (select 1 from exam.course_result r where r.student_id = st.sid and r.course_id = pc.course_id and r.semester_id = cr.semester_id)),
      -- NEP (0956)
      case when exists (select 1 from acad.nep_request q where q.student_id = st.sid and q.status = 'pending' and q.kind = 'exit') then 'Exit request pending' end,
      case when exists (select 1 from acad.nep_request q where q.student_id = st.sid and q.status = 'pending' and q.kind in ('honours', 'research')) then 'Honours application pending' end
    ], null) p
    from st),
  -- NEP (0956): moving into the final year of a programme whose final year needs honours approval
  hon as (
    select st.sid from st join public.programme p on p.id = st.programme_id
    join acad.nep_setting n on n.programme_id = st.programme_id and n.honours_on
    where st.year_no = p.years - 1
      and not exists (select 1 from acad.nep_student ns where ns.student_id = st.sid and ns.track is not null)),
  -- the time limit runs from the student's first year in the programme (a break after an exit counts); a lateral entrant has the years they skipped less
  tl as (
    select st.sid, ((min(y.start_date) + make_interval(years => greatest(1, coalesce(t.max_years, p.years + 2)
              - (coalesce(st.entry_semester, 1) - 1) / 2)))::date - 1) deadline,
           coalesce(t.warn_months, 6) warn_months
    from st join public.programme p on p.id = st.programme_id
    left join acad.programme_time_limit t on t.programme_id = st.programme_id
    join public.student_enrollment e2 on e2.student_id = st.sid
    join public.section s2 on s2.id = e2.section_id join public.class c2 on c2.id = s2.class_id and c2.programme_id = st.programme_id
    join public.academic_year y on y.id = e2.academic_year_id
    where t.max_years is not null or p.years is not null
    group by st.sid, st.entry_semester, t.max_years, t.warn_months, p.years),
  base as (
    select st.*, c.credits, coalesce(bl.n, 0) backlogs, coalesce(u.n, 0) unclear_n, ru.rid, ru.min_credits, ru.max_backlogs, ru.must_clear_year, pe.p pending,
      tl.deadline, case when tl.deadline is null then 'ok' when tl.deadline < current_date then 'over'
                        when tl.deadline < (current_date + make_interval(months => tl.warn_months))::date then 'warn' else 'ok' end time_flag,
      (ru.min_credits is null or c.credits >= ru.min_credits) credit_ok, (ru.must_clear_year is null or coalesce(u.n, 0) = 0) clear_ok,
      hon.sid is not null no_honours
    from st join cred c on c.sid = st.sid join rule ru on ru.sid = st.sid join pend pe on pe.sid = st.sid
    left join bl on bl.student_id = st.sid left join unclear u on u.sid = st.sid left join tl on tl.sid = st.sid left join hon on hon.sid = st.sid),
  judged as (
    select b.*, case when b.backlogs = 0 and b.credit_ok and b.clear_ok then 'promote'
                     when b.credit_ok and b.clear_ok and (b.max_backlogs is null or b.backlogs <= b.max_backlogs) then 'atkt'
                     else 'year_back' end res
    from base b)
  select j.sid, j.programme_id, j.year_no, j.section_id, j.credits, j.backlogs, j.pending,
    case when j.res = 'year_back' and cardinality(j.pending) > 0 then 'provisional' else j.res end,
    array_remove(array[
      case when j.rid is null then 'No promotion rule for year ' || j.year_no || ' yet: moves up with any backlogs' end,
      case when not j.credit_ok then 'Credits ' || trim(to_char(j.credits, 'FM9999990.0')) || ', needs ' || trim(to_char(j.min_credits, 'FM9999990.0')) end,
      case when j.backlogs > 0 and j.max_backlogs is not null and j.backlogs > j.max_backlogs
           then j.backlogs || ' backlog' || case when j.backlogs > 1 then 's' else '' end || ', at most ' || j.max_backlogs || ' allowed' end,
      case when j.backlogs > 0 and (j.max_backlogs is null or j.backlogs <= j.max_backlogs)
           then j.backlogs || ' backlog' || case when j.backlogs > 1 then 's' else '' end || ' carried' end,
      case when not j.clear_ok then j.unclear_n || ' course' || case when j.unclear_n > 1 then 's' else '' end || ' of year ' || j.must_clear_year || ' or before not passed' end,
      case when j.no_honours then 'No honours approval yet for the final year: apply, or exit with the award' end,
      case when j.time_flag = 'over' then 'Time limit to finish passed on ' || to_char(j.deadline, 'DD Mon YYYY') end,
      case when j.time_flag = 'warn' then 'Time limit to finish ends on ' || to_char(j.deadline, 'DD Mon YYYY') end], null),
    j.deadline, j.time_flag
  from judged j;
$$;
revoke all on function app.promotion_standing(bigint[], bigint) from public, anon, authenticated;
commit;
notify pgrst, 'reload schema';
