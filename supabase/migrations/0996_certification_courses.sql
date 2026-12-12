-- =============================================================================
-- 0996: CERTIFICATION COURSES the institution runs itself (value-added / add-on / certificate courses). Colleges and universities only
-- (a NAAC item); schools: off, nothing shown. Owner, 12 Dec 2026.
--
-- One "Certification courses" area in CampusTwin covers two kinds:
--   (a) outside MOOCs (SWAYAM, NPTEL, Coursera...): already built (0470 outside credits, 0870 outside courses at registration); untouched.
--   (b) THIS migration: courses the institution runs: the coordinator, HoD, IQAC or office creates one (title, department, coordinator,
--       hours, mode, dates, seats, who may join, optional fee through public.ct_raise_bill, optional credits, pass rule = attendance %
--       and/or test marks, certificate text). Students apply (or are approved at once), wait when it is full, the coordinator
--       approves; each session gets a simple tick sheet; marks are entered; "Finish the course" decides pass or fail, issues a
--       numbered certificate with a QR check (public.verify_cert_course) and, if the course counts credits, adds approved outside credits
--       the same way a reported MOOC does (acad.external_credit, platform Other). The PDF is drawn in the browser; nothing new is stored.
--
-- Edition fit: school = off; college and university campus = the same (a university runs it per campus). Students use it in CampusTwin.
-- Who: manager = principal/office (admin scope), the HoD or dean of the course's department, the course's coordinator.
--      Creator = those plus the IQAC (accreditation readers). Readers (IQAC) see everything and the NAAC list but change nothing
--      unless they are the creator/manager. Students: their own rows only.
-- Tables are closed to the browser (RLS on, restrictive tenant wall, no grants); everything goes through the functions below.
-- Self-test: scripts/test-0996.sql. Idempotent.
-- =============================================================================
begin;

-- ---------------------------------------------------------------- 1. tables
create table if not exists acad.cert_course (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  title          text not null check (char_length(title) between 3 and 160),
  department_id  bigint references public.department(id) on delete set null,
  coordinator_id bigint references public.staff(id) on delete set null,
  description    text check (description is null or char_length(description) <= 2000),
  hours          numeric(6,1) not null check (hours > 0 and hours <= 2000),
  mode           text not null default 'campus' check (mode in ('campus', 'online', 'hybrid')),
  starts_on      date,
  ends_on        date,
  schedule_note  text check (schedule_note is null or char_length(schedule_note) <= 300),
  apply_by       date,
  seats          integer check (seats is null or seats between 1 and 5000),
  programme_ids  bigint[] not null default '{}' check (cardinality(programme_ids) <= 60),
  year_nos       smallint[] not null default '{}' check (cardinality(year_nos) <= 10),
  fee            numeric(10,2) check (fee is null or (fee > 0 and fee <= 1000000)),
  credits        numeric(4,1) check (credits is null or (credits > 0 and credits <= 40)),
  approval       text not null default 'coordinator' check (approval in ('auto', 'coordinator')),
  min_attendance numeric(5,2) check (min_attendance is null or (min_attendance > 0 and min_attendance <= 100)),
  pass_marks     numeric(6,2) check (pass_marks is null or pass_marks >= 0),
  max_marks      numeric(6,2) check (max_marks is null or max_marks > 0),
  cert_text      text check (cert_text is null or char_length(cert_text) <= 600),
  status         text not null default 'draft' check (status in ('draft', 'open', 'closed')),
  created_by     bigint references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (pass_marks is null or (max_marks is not null and pass_marks <= max_marks))
);
create index if not exists idx_cc_course_school on acad.cert_course (school_id, status);
create index if not exists idx_cc_course_department on acad.cert_course (department_id) where department_id is not null;
create index if not exists idx_cc_course_coordinator on acad.cert_course (coordinator_id) where coordinator_id is not null;
create index if not exists idx_cc_course_created_by on acad.cert_course (created_by) where created_by is not null;

create table if not exists acad.cert_session (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  course_id  bigint not null references acad.cert_course(id) on delete cascade,
  on_date    date not null,
  topic      text check (topic is null or char_length(topic) <= 200),
  hours      numeric(4,1) check (hours is null or (hours > 0 and hours <= 24)),
  created_at timestamptz not null default now()
);
create index if not exists idx_cc_session_course on acad.cert_session (course_id, on_date);
create index if not exists idx_cc_session_school on acad.cert_session (school_id);

create table if not exists acad.cert_enrolment (
  id         bigint generated always as identity primary key,
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  course_id  bigint not null references acad.cert_course(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  status     text not null default 'applied' check (status in ('applied', 'waitlist', 'enrolled', 'rejected', 'withdrawn')),
  result     text check (result is null or result in ('pass', 'fail')),
  marks      numeric(6,2) check (marks is null or marks >= 0),
  note       text check (note is null or char_length(note) <= 300),
  bill_id    bigint,
  applied_at timestamptz not null default now(),
  decided_by bigint references public.staff(id) on delete set null,
  decided_at timestamptz,
  unique (course_id, student_id)
);
create index if not exists idx_cc_enrol_student on acad.cert_enrolment (student_id);
create index if not exists idx_cc_enrol_course on acad.cert_enrolment (course_id, status);
create index if not exists idx_cc_enrol_school on acad.cert_enrolment (school_id);
create index if not exists idx_cc_enrol_decided_by on acad.cert_enrolment (decided_by) where decided_by is not null;

create table if not exists acad.cert_attendance (
  school_id  bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  session_id bigint not null references acad.cert_session(id) on delete cascade,
  student_id bigint not null references public.student(id) on delete cascade,
  present    boolean not null,
  primary key (session_id, student_id)
);
create index if not exists idx_cc_att_student on acad.cert_attendance (student_id);
create index if not exists idx_cc_att_school on acad.cert_attendance (school_id);

create table if not exists acad.cert_certificate (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  course_id     bigint not null references acad.cert_course(id) on delete cascade,
  enrolment_id  bigint not null unique references acad.cert_enrolment(id) on delete cascade,
  student_id    bigint not null references public.student(id) on delete cascade,
  number        text not null,
  verify_token  text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  attendance_pct numeric(5,2),
  marks         numeric(6,2),
  issued_at     timestamptz not null default now(),
  revoked_at    timestamptz,
  revoke_reason text check (revoke_reason is null or char_length(revoke_reason) <= 300),
  unique (school_id, number)
);
create index if not exists idx_cc_cert_course on acad.cert_certificate (course_id);
create index if not exists idx_cc_cert_student on acad.cert_certificate (student_id);

-- credits of a finished institution course join the outside credits (the same table a reported MOOC lands in)
alter table acad.external_credit add column if not exists cert_enrolment_id bigint unique references acad.cert_enrolment(id) on delete set null;

-- the wall: RLS on, restrictive tenant rule, no grants to the browser (all through the functions below)
do $p$
declare t text;
begin
  foreach t in array array['cert_course', 'cert_session', 'cert_enrolment', 'cert_attendance', 'cert_certificate'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
  end loop;
end $p$;

drop trigger if exists trg_log_change on acad.cert_course;
create trigger trg_log_change after insert or update or delete on acad.cert_course for each row execute function public.log_change('Certification course');
drop trigger if exists trg_log_change on acad.cert_enrolment;
create trigger trg_log_change after insert or update or delete on acad.cert_enrolment for each row execute function public.log_change('Certification course enrolment');
drop trigger if exists trg_log_change on acad.cert_certificate;
create trigger trg_log_change after insert or update or delete on acad.cert_certificate for each row execute function public.log_change('Certification course certificate');

-- ---------------------------------------------------------------- 2. internal helpers (closed to signed-in people)
create or replace function app.cc_today() returns date
language sql stable set search_path = '' as $f$ select (now() at time zone 'Asia/Kolkata')::date $f$;

-- may start a course for this department: admin scope, the IQAC, the HoD or dean of the department
create or replace function app.cc_creator(p_department bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce(public.is_higher_ed(public.current_school_id()), false) and app.my_staff_id() is not null and (
    coalesce(app.is_admin_scope(), false) or coalesce(app.reads_accreditation(), false)
    or (p_department is not null and (p_department in (select app.my_headed_departments()) or p_department in (select app.my_dean_departments()))))
$f$;

-- may run the course: admin scope, HoD / dean of its department, its coordinator
create or replace function app.cc_manager(p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce((select public.is_higher_ed(c.school_id) and c.school_id = public.current_school_id() and app.my_staff_id() is not null and (
      coalesce(app.is_admin_scope(), false)
      or c.coordinator_id = app.my_staff_id()
      or c.department_id in (select app.my_headed_departments())
      or c.department_id in (select app.my_dean_departments()))
    from acad.cert_course c where c.id = p_course), false)
$f$;

-- may read the course (managers and the IQAC)
create or replace function app.cc_reader(p_course bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select app.cc_manager(p_course) or coalesce((select public.is_higher_ed(c.school_id) and c.school_id = public.current_school_id()
    and app.my_staff_id() is not null and coalesce(app.reads_accreditation(), false) from acad.cert_course c where c.id = p_course), false)
$f$;

-- a student's programme and year in the current academic year
create or replace function app.cc_class(p_student bigint) returns table (programme_id bigint, year_no smallint)
language sql stable security definer set search_path = '' as $f$
  select c.programme_id, c.year_no::smallint
  from public.student_enrollment e
  join public.academic_year y on y.id = e.academic_year_id and y.is_current
  join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.student_id = p_student and e.status = 'active' and e.school_id = public.current_school_id() and c.programme_id is not null
  order by e.id desc limit 1
$f$;

create or replace function app.cc_eligible(p_course bigint, p_student bigint) returns boolean
language sql stable security definer set search_path = '' as $f$
  select coalesce((
    select exists (select 1 from public.student s where s.id = p_student and s.school_id = c.school_id and s.status <> 'left')
      and ((cardinality(c.programme_ids) = 0 and cardinality(c.year_nos) = 0)
        or exists (select 1 from app.cc_class(p_student) k
                   where (cardinality(c.programme_ids) = 0 or k.programme_id = any (c.programme_ids))
                     and (cardinality(c.year_nos) = 0 or k.year_no = any (c.year_nos))))
    from acad.cert_course c where c.id = p_course), false)
$f$;

-- seats left (null = no limit)
create or replace function app.cc_seats_left(p_course bigint) returns integer
language sql stable security definer set search_path = '' as $f$
  select c.seats - (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status = 'enrolled')::int
  from acad.cert_course c where c.id = p_course
$f$;

-- the fee as a bill on the student (CampusTwin fees or Eternity Finance), once
create or replace function app.cc_bill(p_enrol bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare e acad.cert_enrolment; c acad.cert_course; v_year bigint; v_bill bigint;
begin
  select * into e from acad.cert_enrolment where id = p_enrol;
  if e.id is null or e.bill_id is not null then return; end if;
  select * into c from acad.cert_course where id = e.course_id;
  if c.fee is null then return; end if;
  select y.id into v_year from public.academic_year y where y.school_id = e.school_id and y.is_current order by y.start_date desc limit 1;
  v_bill := public.ct_raise_bill(e.student_id, 'other', 'other', c.fee, left('Certification course: ' || c.title, 80),
                                 app.cc_today() + 14, 'certcourse:' || e.id, app.student_section(e.student_id, v_year), v_year, e.school_id);
  update acad.cert_enrolment set bill_id = v_bill where id = e.id;
end $f$;

-- seat the student if there is room, else the waiting list
create or replace function app.cc_place(p_enrol bigint, p_by bigint) returns text
language plpgsql security definer set search_path = '' as $f$
declare e acad.cert_enrolment; c acad.cert_course; v_left int; v_status text;
begin
  select * into e from acad.cert_enrolment where id = p_enrol;
  select * into c from acad.cert_course where id = e.course_id for update;
  v_left := app.cc_seats_left(c.id);
  v_status := case when v_left is null or v_left > 0 then 'enrolled' else 'waitlist' end;
  update acad.cert_enrolment set status = v_status, decided_by = coalesce(p_by, decided_by), decided_at = now() where id = e.id;
  if v_status = 'enrolled' then
    perform app.cc_bill(e.id);
    perform public.notify_safe(e.school_id, 'announcement', 'cc:' || e.id || ':enrolled', null, null, e.student_id, '{}'::jsonb,
      'You are in: ' || left(c.title, 60), 'Your place in this certification course is confirmed.', '/dashboard/certification-courses');
  else
    perform public.notify_safe(e.school_id, 'announcement', 'cc:' || e.id || ':waitlist', null, null, e.student_id, '{}'::jsonb,
      'On the waiting list: ' || left(c.title, 60), 'The course is full. You will be told if a seat opens.', '/dashboard/certification-courses');
  end if;
  return v_status;
end $f$;

-- fill free seats from the waiting list, first come first served
create or replace function app.cc_promote(p_course bigint) returns integer
language plpgsql security definer set search_path = '' as $f$
declare n int := 0; w bigint; c acad.cert_course;
begin
  select * into c from acad.cert_course where id = p_course for update;
  if c.id is null or c.status = 'closed' then return 0; end if;
  loop
    exit when coalesce(app.cc_seats_left(p_course), 1) <= 0;
    select e.id into w from acad.cert_enrolment e where e.course_id = p_course and e.status = 'waitlist' order by e.applied_at, e.id limit 1;
    exit when w is null;
    perform app.cc_place(w, null);
    n := n + 1;
  end loop;
  return n;
end $f$;

-- attendance percentage of a student in a course (null when no session has been ticked yet)
create or replace function app.cc_attendance(p_course bigint, p_student bigint) returns table (held integer, present integer, pct numeric)
language sql stable security definer set search_path = '' as $f$
  select h.n, coalesce(p.n, 0), case when h.n > 0 then round(100.0 * coalesce(p.n, 0) / h.n, 2) end
  from (select count(distinct s.id)::int n from acad.cert_session s join acad.cert_attendance a on a.session_id = s.id where s.course_id = p_course) h,
       (select count(*)::int n from acad.cert_attendance a join acad.cert_session s on s.id = a.session_id
         where s.course_id = p_course and a.student_id = p_student and a.present) p
$f$;

revoke all on function app.cc_today(), app.cc_creator(bigint), app.cc_manager(bigint), app.cc_reader(bigint), app.cc_class(bigint),
  app.cc_eligible(bigint, bigint), app.cc_seats_left(bigint), app.cc_bill(bigint), app.cc_place(bigint, bigint), app.cc_promote(bigint),
  app.cc_attendance(bigint, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. the course (staff)
create or replace function public.cc_save_course(p_id bigint, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); c acad.cert_course; v_id bigint;
  v_title text := left(btrim(coalesce(p ->> 'title', '')), 160);
  v_dept bigint := nullif(p ->> 'department_id', '')::bigint; v_coord bigint := nullif(p ->> 'coordinator_id', '')::bigint;
  v_hours numeric := nullif(p ->> 'hours', '')::numeric; v_mode text := coalesce(nullif(p ->> 'mode', ''), 'campus');
  v_from date := nullif(p ->> 'starts_on', '')::date; v_to date := nullif(p ->> 'ends_on', '')::date; v_apply date := nullif(p ->> 'apply_by', '')::date;
  v_seats int := nullif(p ->> 'seats', '')::int; v_fee numeric := nullif(p ->> 'fee', '')::numeric; v_credits numeric := nullif(p ->> 'credits', '')::numeric;
  v_att numeric := nullif(p ->> 'min_attendance', '')::numeric; v_pass numeric := nullif(p ->> 'pass_marks', '')::numeric; v_max numeric := nullif(p ->> 'max_marks', '')::numeric;
  v_approval text := coalesce(nullif(p ->> 'approval', ''), 'coordinator');
  v_progs bigint[]; v_years smallint[];
begin
  if v_school is null or not public.is_higher_ed(v_school) or v_staff is null then raise exception 'Certification courses are run by staff of colleges and universities'; end if;
  if p_id is null then
    if not app.cc_creator(v_dept) then raise exception 'Only the office, the IQAC or the head of the department starts a certification course'; end if;
  else
    select * into c from acad.cert_course where id = p_id and school_id = v_school for update;
    if c.id is null or not app.cc_manager(c.id) then raise exception 'Only the coordinator or the head of the department changes this course'; end if;
    if not (coalesce(app.is_admin_scope(), false) or coalesce(app.reads_accreditation(), false) or v_dept is not distinct from c.department_id or app.cc_creator(v_dept)) then
      raise exception 'Choose one of your departments'; end if;
  end if;
  if char_length(v_title) < 3 then raise exception 'Give the course title'; end if;
  if v_hours is null or v_hours <= 0 or v_hours > 2000 then raise exception 'Give the hours (up to 2000)'; end if;
  if v_mode not in ('campus', 'online', 'hybrid') then raise exception 'Choose on campus, online or hybrid'; end if;
  if v_approval not in ('auto', 'coordinator') then raise exception 'Choose how students are accepted'; end if;
  if v_from is not null and v_to is not null and v_to < v_from then raise exception 'The course cannot end before it starts'; end if;
  if v_seats is not null and (v_seats < 1 or v_seats > 5000) then raise exception 'Seats are between 1 and 5000'; end if;
  if v_fee is not null and (v_fee <= 0 or v_fee > 1000000) then raise exception 'Check the fee'; end if;
  if v_credits is not null and (v_credits <= 0 or v_credits > 40) then raise exception 'Credits are between 0.5 and 40'; end if;
  if v_att is not null and (v_att <= 0 or v_att > 100) then raise exception 'Attendance is a percentage from 1 to 100'; end if;
  if v_pass is not null and (v_max is null or v_pass < 0 or v_pass > v_max) then raise exception 'Give the full marks, and a pass mark that is not above them'; end if;
  if v_max is not null and v_max <= 0 then raise exception 'Check the full marks'; end if;
  if v_dept is not null and not exists (select 1 from public.department where id = v_dept and school_id = v_school) then raise exception 'Unknown department'; end if;
  if v_coord is not null and not exists (select 1 from public.staff where id = v_coord and school_id = v_school) then raise exception 'Unknown coordinator'; end if;
  v_progs := coalesce(array(select pr.id from public.programme pr where pr.school_id = v_school
                              and pr.id in (select x::bigint from jsonb_array_elements_text(coalesce(p -> 'programme_ids', '[]'::jsonb)) x)), '{}');
  v_years := coalesce(array(select x::smallint from jsonb_array_elements_text(coalesce(p -> 'year_nos', '[]'::jsonb)) x where x::int between 1 and 10), '{}');
  if p_id is null then
    insert into acad.cert_course (school_id, title, department_id, coordinator_id, description, hours, mode, starts_on, ends_on, schedule_note, apply_by, seats,
      programme_ids, year_nos, fee, credits, approval, min_attendance, pass_marks, max_marks, cert_text, created_by)
    values (v_school, v_title, v_dept, v_coord, left(nullif(btrim(p ->> 'description'), ''), 2000), v_hours, v_mode, v_from, v_to,
      left(nullif(btrim(p ->> 'schedule_note'), ''), 300), v_apply, v_seats, v_progs, v_years, v_fee, v_credits, v_approval, v_att, v_pass, v_max,
      left(nullif(btrim(p ->> 'cert_text'), ''), 600), v_staff)
    returning id into v_id;
    return v_id;
  end if;
  if v_seats is not null and v_seats < (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status = 'enrolled') then
    raise exception 'More students are already in than the seats you gave'; end if;
  update acad.cert_course set title = v_title, department_id = v_dept, coordinator_id = v_coord, description = left(nullif(btrim(p ->> 'description'), ''), 2000),
    hours = v_hours, mode = v_mode, starts_on = v_from, ends_on = v_to, schedule_note = left(nullif(btrim(p ->> 'schedule_note'), ''), 300), apply_by = v_apply,
    seats = v_seats, programme_ids = v_progs, year_nos = v_years, fee = v_fee, credits = v_credits, approval = v_approval, min_attendance = v_att,
    pass_marks = v_pass, max_marks = v_max, cert_text = left(nullif(btrim(p ->> 'cert_text'), ''), 600)
  where id = c.id;
  perform app.cc_promote(c.id);
  return c.id;
end $f$;

create or replace function public.cc_set_status(p_course bigint, p_status text) returns void
language plpgsql security definer set search_path = '' as $f$
declare c acad.cert_course;
begin
  select * into c from acad.cert_course where id = p_course and school_id = public.current_school_id() for update;
  if c.id is null or not app.cc_manager(c.id) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  if p_status not in ('draft', 'open', 'closed') then raise exception 'Choose draft, open or closed'; end if;
  if p_status = 'draft' and exists (select 1 from acad.cert_enrolment e where e.course_id = c.id and e.status in ('applied', 'waitlist', 'enrolled')) then
    raise exception 'Students have already applied: close the course instead'; end if;
  update acad.cert_course set status = p_status where id = c.id;
  if p_status = 'open' then perform app.cc_promote(c.id); end if;
end $f$;

create or replace function public.cc_delete_course(p_course bigint) returns void
language plpgsql security definer set search_path = '' as $f$
begin
  if not app.cc_manager(p_course) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  if exists (select 1 from acad.cert_enrolment e where e.course_id = p_course and e.status <> 'withdrawn')
     or exists (select 1 from acad.cert_certificate k where k.course_id = p_course) then
    raise exception 'Students have applied: close the course instead'; end if;
  delete from acad.cert_course where id = p_course and school_id = public.current_school_id();
end $f$;

-- ---------------------------------------------------------------- 4. students apply, withdraw; the coordinator decides
create or replace function public.cc_apply(p_course bigint, p_student bigint default null) returns text
language plpgsql security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_me bigint := app.prj_me_student(); v_stu bigint; c acad.cert_course; e acad.cert_enrolment; v_id bigint; v_mgr boolean;
begin
  if v_school is null or not public.is_higher_ed(v_school) then raise exception 'Certification courses are for colleges and universities'; end if;
  select * into c from acad.cert_course where id = p_course and school_id = v_school for update;
  if c.id is null then raise exception 'Course not found'; end if;
  v_mgr := app.cc_manager(c.id);
  if p_student is not null and p_student is distinct from v_me then
    if not v_mgr then raise exception 'Not allowed'; end if;
    v_stu := p_student;
  else
    v_stu := v_me;
  end if;
  if v_stu is null then raise exception 'Only students apply for a course'; end if;
  if not v_mgr or p_student is null then
    if c.status <> 'open' then raise exception 'This course is not open for applications'; end if;
    if c.apply_by is not null and app.cc_today() > c.apply_by then raise exception 'Applications closed on %', to_char(c.apply_by, 'DD/MM/YYYY'); end if;
    if c.ends_on is not null and app.cc_today() > c.ends_on then raise exception 'This course has ended'; end if;
    if not app.cc_eligible(c.id, v_stu) then raise exception 'This course is not open to your programme or year'; end if;
  elsif not exists (select 1 from public.student s where s.id = v_stu and s.school_id = v_school and s.status <> 'left') then
    raise exception 'Unknown student';
  end if;
  select * into e from acad.cert_enrolment where course_id = c.id and student_id = v_stu for update;
  if e.id is not null then
    if e.status in ('applied', 'waitlist', 'enrolled') then raise exception 'Already applied for this course'; end if;
    if e.status = 'rejected' and not v_mgr then raise exception 'Your earlier application was not accepted. Ask the coordinator.'; end if;
    update acad.cert_enrolment set status = 'applied', note = null, applied_at = now(), decided_at = null, decided_by = null where id = e.id;
    v_id := e.id;
  else
    insert into acad.cert_enrolment (school_id, course_id, student_id) values (v_school, c.id, v_stu) returning id into v_id;
  end if;
  if c.approval = 'auto' or (v_mgr and p_student is not null) then
    return app.cc_place(v_id, case when v_mgr then app.my_staff_id() end);
  end if;
  return 'applied';
end $f$;

create or replace function public.cc_withdraw(p_enrolment bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare e acad.cert_enrolment; c acad.cert_course; v_mgr boolean; v_old text;
begin
  select * into e from acad.cert_enrolment where id = p_enrolment and school_id = public.current_school_id() for update;
  if e.id is null then raise exception 'Not found'; end if;
  v_mgr := app.cc_manager(e.course_id);
  if not (v_mgr or e.student_id = app.prj_me_student()) then raise exception 'Not allowed'; end if;
  if e.status not in ('applied', 'waitlist', 'enrolled') then raise exception 'Nothing to withdraw'; end if;
  if e.result is not null then raise exception 'The result is already out'; end if;
  if not v_mgr and exists (select 1 from acad.cert_attendance a join acad.cert_session s on s.id = a.session_id where s.course_id = e.course_id and a.student_id = e.student_id) then
    raise exception 'The course has begun. Ask the coordinator to take you off.'; end if;
  select * into c from acad.cert_course where id = e.course_id for update;
  v_old := e.status;
  update acad.cert_enrolment set status = 'withdrawn', decided_at = now() where id = e.id;
  if e.bill_id is not null then
    begin perform public.ct_cancel_bill(e.bill_id, 'Withdrew from the certification course'); exception when others then null; end;
  end if;
  if v_old = 'enrolled' then perform app.cc_promote(c.id); end if;
end $f$;

create or replace function public.cc_decide(p_enrolment bigint, p_approve boolean, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $f$
declare e acad.cert_enrolment; c acad.cert_course; v_staff bigint := app.my_staff_id();
begin
  select * into e from acad.cert_enrolment where id = p_enrolment and school_id = public.current_school_id() for update;
  if e.id is null or not app.cc_manager(e.course_id) then raise exception 'Only the coordinator or the head of the department decides'; end if;
  if e.status <> 'applied' then raise exception 'Already decided'; end if;
  select * into c from acad.cert_course where id = e.course_id;
  if coalesce(p_approve, false) then
    return app.cc_place(e.id, v_staff);
  end if;
  if char_length(coalesce(btrim(p_note), '')) < 3 then raise exception 'Give the reason'; end if;
  update acad.cert_enrolment set status = 'rejected', note = left(btrim(p_note), 300), decided_by = v_staff, decided_at = now() where id = e.id;
  perform public.notify_safe(e.school_id, 'announcement', 'cc:' || e.id || ':rejected', null, null, e.student_id, '{}'::jsonb,
    'Not accepted: ' || left(c.title, 60), left(btrim(p_note), 300), '/dashboard/certification-courses');
  return 'rejected';
end $f$;

-- ---------------------------------------------------------------- 5. sessions, attendance, marks
create or replace function public.cc_save_session(p_id bigint, p_course bigint, p_on date, p_topic text, p_hours numeric default null) returns bigint
language plpgsql security definer set search_path = '' as $f$
declare v_id bigint;
begin
  if not app.cc_manager(p_course) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  if p_on is null then raise exception 'Give the date'; end if;
  if p_hours is not null and (p_hours <= 0 or p_hours > 24) then raise exception 'Check the hours of the session'; end if;
  if p_id is null then
    insert into acad.cert_session (school_id, course_id, on_date, topic, hours) values (public.current_school_id(), p_course, p_on, left(nullif(btrim(p_topic), ''), 200), p_hours)
    returning id into v_id;
  else
    update acad.cert_session set on_date = p_on, topic = left(nullif(btrim(p_topic), ''), 200), hours = p_hours
    where id = p_id and course_id = p_course and school_id = public.current_school_id() returning id into v_id;
    if v_id is null then raise exception 'Session not found'; end if;
  end if;
  return v_id;
end $f$;

create or replace function public.cc_delete_session(p_session bigint) returns void
language plpgsql security definer set search_path = '' as $f$
declare s acad.cert_session;
begin
  select * into s from acad.cert_session where id = p_session and school_id = public.current_school_id();
  if s.id is null or not app.cc_manager(s.course_id) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  delete from acad.cert_session where id = s.id;
end $f$;

-- the tick sheet: the students listed were present, every other enrolled student was absent
create or replace function public.cc_mark_attendance(p_session bigint, p_present bigint[]) returns integer
language plpgsql security definer set search_path = '' as $f$
declare s acad.cert_session; n int;
begin
  select * into s from acad.cert_session where id = p_session and school_id = public.current_school_id();
  if s.id is null or not app.cc_manager(s.course_id) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  if s.on_date > app.cc_today() then raise exception 'This session has not happened yet'; end if;
  if exists (select 1 from unnest(coalesce(p_present, '{}'::bigint[])) x where not exists
      (select 1 from acad.cert_enrolment e where e.course_id = s.course_id and e.student_id = x and e.status = 'enrolled')) then
    raise exception 'Only students who are in the course can be ticked'; end if;
  insert into acad.cert_attendance (school_id, session_id, student_id, present)
  select s.school_id, s.id, e.student_id, e.student_id = any (coalesce(p_present, '{}'::bigint[]))
  from acad.cert_enrolment e where e.course_id = s.course_id and e.status = 'enrolled'
  on conflict (session_id, student_id) do update set present = excluded.present;
  get diagnostics n = row_count;
  return n;
end $f$;

create or replace function public.cc_save_marks(p_course bigint, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $f$
declare c acad.cert_course; r jsonb; v_m numeric; n int := 0;
begin
  select * into c from acad.cert_course where id = p_course and school_id = public.current_school_id();
  if c.id is null or not app.cc_manager(c.id) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  if c.max_marks is null then raise exception 'Give the full marks in the course settings first'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_m := nullif(r ->> 'marks', '')::numeric;
    if v_m is not null and (v_m < 0 or v_m > c.max_marks) then raise exception 'Marks are between 0 and %', c.max_marks; end if;
    update acad.cert_enrolment set marks = v_m where id = (r ->> 'enrolment_id')::bigint and course_id = c.id and status = 'enrolled';
    if found then n := n + 1; end if;
  end loop;
  return n;
end $f$;

-- ---------------------------------------------------------------- 6. result, certificate, credits
create or replace function app.cc_issue(p_enrol bigint, p_pct numeric) returns void
language plpgsql security definer set search_path = '' as $f$
declare e acad.cert_enrolment; c acad.cert_course; k acad.cert_certificate; v_n int; v_no text; v_school_name text;
begin
  select * into e from acad.cert_enrolment where id = p_enrol;
  select * into c from acad.cert_course where id = e.course_id;
  select * into k from acad.cert_certificate where enrolment_id = e.id;
  if k.id is null then
    perform pg_advisory_xact_lock(hashtextextended('cc_number:' || e.school_id, 0));
    select count(*) + 1 into v_n from acad.cert_certificate x where x.school_id = e.school_id;
    v_no := 'VAC/' || to_char(app.cc_today(), 'YYYY') || '/' || lpad(v_n::text, 4, '0');
    while exists (select 1 from acad.cert_certificate x where x.school_id = e.school_id and x.number = v_no) loop
      v_n := v_n + 1; v_no := 'VAC/' || to_char(app.cc_today(), 'YYYY') || '/' || lpad(v_n::text, 4, '0');
    end loop;
    insert into acad.cert_certificate (school_id, course_id, enrolment_id, student_id, number, attendance_pct, marks)
    values (e.school_id, e.course_id, e.id, e.student_id, v_no, p_pct, e.marks);
    perform public.notify_safe(e.school_id, 'announcement', 'cc:' || e.id || ':cert', null, null, e.student_id, '{}'::jsonb,
      'Certificate ready: ' || left(c.title, 60), 'You passed. Download your certificate under Certification courses.', '/dashboard/certification-courses');
  elsif k.revoked_at is not null and k.revoke_reason = 'Result changed' then
    update acad.cert_certificate set revoked_at = null, revoke_reason = null, attendance_pct = p_pct, marks = e.marks where id = k.id;
  elsif k.revoked_at is null then
    update acad.cert_certificate set attendance_pct = p_pct, marks = e.marks where id = k.id;
  end if;
  if c.credits is not null and exists (select 1 from acad.cert_certificate x where x.enrolment_id = e.id and x.revoked_at is null) then
    select name into v_school_name from public.school where id = e.school_id;
    insert into acad.external_credit (school_id, student_id, platform, course_name, provider, credits, completed_on, status, note, decided_at, cert_enrolment_id)
    values (e.school_id, e.student_id, 'Other', left(c.title, 200), left(coalesce(v_school_name, 'Our institution'), 120), c.credits,
            least(c.ends_on, app.cc_today()), 'approved', 'Certification course run by the institution', now(), e.id)
    on conflict (cert_enrolment_id) do update set status = 'approved', credits = excluded.credits, note = excluded.note, decided_at = now();
  end if;
end $f$;

create or replace function app.cc_unissue(p_enrol bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $f$
begin
  update acad.cert_certificate set revoked_at = coalesce(revoked_at, now()), revoke_reason = coalesce(revoke_reason, left(p_reason, 300)) where enrolment_id = p_enrol;
  update acad.external_credit set status = 'rejected', note = left('Certificate withdrawn: ' || p_reason, 300) where cert_enrolment_id = p_enrol and status = 'approved';
end $f$;
revoke all on function app.cc_issue(bigint, numeric), app.cc_unissue(bigint, text) from public, anon, authenticated;

-- decide pass or fail for everyone in the course, issue certificates and credits
create or replace function public.cc_finish(p_course bigint) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare c acad.cert_course; e acad.cert_enrolment; a record; v_fail boolean; v_pending boolean; v_pass int := 0; v_failed int := 0; v_wait int := 0;
begin
  select * into c from acad.cert_course where id = p_course and school_id = public.current_school_id() for update;
  if c.id is null or not app.cc_manager(c.id) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  -- no pass rule at all: everyone enrolled passes when the coordinator finishes the course
  for e in select * from acad.cert_enrolment where course_id = c.id and status = 'enrolled' order by id loop
    select * into a from app.cc_attendance(c.id, e.student_id);
    v_fail := (c.min_attendance is not null and a.pct is not null and a.pct < c.min_attendance)
           or (c.pass_marks is not null and e.marks is not null and e.marks < c.pass_marks);
    v_pending := (c.min_attendance is not null and a.pct is null) or (c.pass_marks is not null and e.marks is null);
    if v_fail then
      update acad.cert_enrolment set result = 'fail' where id = e.id;
      perform app.cc_unissue(e.id, 'Result changed');
      v_failed := v_failed + 1;
    elsif v_pending then
      update acad.cert_enrolment set result = null where id = e.id;
      v_wait := v_wait + 1;
    else
      update acad.cert_enrolment set result = 'pass' where id = e.id;
      perform app.cc_issue(e.id, a.pct);
      v_pass := v_pass + 1;
    end if;
  end loop;
  return jsonb_build_object('passed', v_pass, 'failed', v_failed, 'waiting', v_wait);
end $f$;

create or replace function public.cc_revoke_certificate(p_cert bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $f$
declare k acad.cert_certificate;
begin
  select * into k from acad.cert_certificate where id = p_cert and school_id = public.current_school_id();
  if k.id is null or not app.cc_manager(k.course_id) then raise exception 'Only the coordinator or the head of the department does this'; end if;
  if char_length(coalesce(btrim(p_reason), '')) < 3 or lower(btrim(p_reason)) = 'result changed' then raise exception 'Give the reason'; end if;
  if k.revoked_at is not null then raise exception 'Already withdrawn'; end if;
  perform app.cc_unissue(k.enrolment_id, btrim(p_reason));
end $f$;

-- ---------------------------------------------------------------- 7. what each person sees
create or replace function app.cc_course_row(c acad.cert_course) returns jsonb
language sql stable security definer set search_path = '' as $f$
  select jsonb_build_object('id', c.id, 'title', c.title, 'department_id', c.department_id, 'department', d.name, 'coordinator_id', c.coordinator_id,
    'coordinator', st.full_name, 'description', c.description, 'hours', c.hours, 'mode', c.mode, 'starts_on', c.starts_on, 'ends_on', c.ends_on,
    'schedule_note', c.schedule_note, 'apply_by', c.apply_by, 'seats', c.seats, 'programme_ids', c.programme_ids, 'year_nos', c.year_nos, 'fee', c.fee,
    'credits', c.credits, 'approval', c.approval, 'min_attendance', c.min_attendance, 'pass_marks', c.pass_marks, 'max_marks', c.max_marks,
    'cert_text', c.cert_text, 'status', c.status,
    'programmes', (select coalesce(string_agg(pr.code, ', ' order by pr.code), '') from public.programme pr where pr.id = any (c.programme_ids)),
    'enrolled', (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status = 'enrolled'),
    'waiting', (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status = 'waitlist'),
    'pending', (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status = 'applied'))
  from (select 1) z left join public.department d on d.id = c.department_id left join public.staff st on st.id = c.coordinator_id
$f$;
revoke all on function app.cc_course_row(acad.cert_course) from public, anon, authenticated;

-- the home: staff get their courses and what they can start; students get Available, My courses, Certificates
create or replace function public.cc_home() returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_stu bigint := app.prj_me_student();
  v_courses jsonb := '[]'::jsonb; v_create jsonb; v_avail jsonb := '[]'::jsonb; v_mine jsonb := '[]'::jsonb; v_certs jsonb := '[]'::jsonb;
  v_can boolean;
begin
  if v_school is null or not public.is_higher_ed(v_school) then return jsonb_build_object('on', false); end if;
  if v_staff is not null then
    select coalesce(jsonb_agg(app.cc_course_row(c) || jsonb_build_object('manage', app.cc_manager(c.id)) order by c.starts_on desc nulls first, c.title), '[]'::jsonb)
      into v_courses from acad.cert_course c where c.school_id = v_school and app.cc_reader(c.id);
    v_can := coalesce(app.is_admin_scope(), false) or coalesce(app.reads_accreditation(), false)
             or exists (select 1 from app.my_headed_departments()) or exists (select 1 from app.my_dean_departments());
    if v_can then
      v_create := jsonb_build_object(
        'departments', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) order by d.name), '[]'::jsonb)
                        from public.department d where d.school_id = v_school and app.cc_creator(d.id)),
        'any_department', coalesce(app.is_admin_scope(), false) or coalesce(app.reads_accreditation(), false),
        'programmes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.code || ' ' || p.name) order by p.code), '[]'::jsonb) from public.programme p where p.school_id = v_school),
        'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) order by s.full_name), '[]'::jsonb) from public.staff s where s.school_id = v_school));
    end if;
  end if;
  if v_stu is not null then
    select coalesce(jsonb_agg(app.cc_course_row(c) || jsonb_build_object('seats_left', app.cc_seats_left(c.id)) order by c.starts_on nulls last, c.title), '[]'::jsonb)
      into v_avail from acad.cert_course c
      where c.school_id = v_school and c.status = 'open' and (c.apply_by is null or c.apply_by >= app.cc_today()) and (c.ends_on is null or c.ends_on >= app.cc_today())
        and app.cc_eligible(c.id, v_stu)
        and not exists (select 1 from acad.cert_enrolment e where e.course_id = c.id and e.student_id = v_stu and e.status in ('applied', 'waitlist', 'enrolled', 'rejected'));
    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'course_id', c.id, 'title', c.title, 'hours', c.hours, 'mode', c.mode, 'starts_on', c.starts_on, 'ends_on', c.ends_on,
        'credits', c.credits, 'fee', c.fee, 'status', e.status, 'result', e.result, 'marks', e.marks, 'max_marks', c.max_marks, 'note', e.note,
        'min_attendance', c.min_attendance, 'pass_marks', c.pass_marks,
        'held', a.held, 'present', a.present, 'pct', a.pct,
        'place', case when e.status = 'waitlist' then (select count(*) from acad.cert_enrolment w where w.course_id = c.id and w.status = 'waitlist' and (w.applied_at, w.id) <= (e.applied_at, e.id)) end,
        'cert_id', k.id, 'cert_number', k.number,
        'sessions', (select coalesce(jsonb_agg(jsonb_build_object('on_date', s.on_date, 'topic', s.topic, 'present', x.present) order by s.on_date), '[]'::jsonb)
                     from acad.cert_session s left join acad.cert_attendance x on x.session_id = s.id and x.student_id = e.student_id where s.course_id = c.id))
        order by e.applied_at desc), '[]'::jsonb)
      into v_mine from acad.cert_enrolment e join acad.cert_course c on c.id = e.course_id
      left join lateral app.cc_attendance(c.id, e.student_id) a on true
      left join acad.cert_certificate k on k.enrolment_id = e.id and k.revoked_at is null
      where e.student_id = v_stu and e.school_id = v_school and e.status <> 'withdrawn';
    select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'number', k.number, 'title', c.title, 'hours', c.hours, 'issued_on', (k.issued_at at time zone 'Asia/Kolkata')::date, 'token', k.verify_token)
        order by k.issued_at desc), '[]'::jsonb)
      into v_certs from acad.cert_certificate k join acad.cert_course c on c.id = k.course_id
      where k.student_id = v_stu and k.school_id = v_school and k.revoked_at is null;
  end if;
  return jsonb_build_object('on', true, 'staff', v_staff is not null, 'student', v_stu is not null, 'courses', v_courses, 'create', v_create,
    'available', v_avail, 'mine', v_mine, 'certificates', v_certs,
    'export', v_staff is not null and (coalesce(app.is_admin_scope(), false) or coalesce(app.reads_accreditation(), false) or exists (select 1 from app.my_headed_departments())));
end $f$;

-- one course for the people who run or read it: sessions, the class list with ticks, marks, result
create or replace function public.cc_course_get(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare c acad.cert_course;
begin
  select * into c from acad.cert_course where id = p_id and school_id = public.current_school_id();
  if c.id is null or not app.cc_reader(c.id) then return null; end if;
  return jsonb_build_object('course', app.cc_course_row(c), 'manage', app.cc_manager(c.id),
    'sessions', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'on_date', s.on_date, 'topic', s.topic, 'hours', s.hours,
        'taken', exists (select 1 from acad.cert_attendance a where a.session_id = s.id),
        'present', (select count(*) from acad.cert_attendance a where a.session_id = s.id and a.present)) order by s.on_date, s.id), '[]'::jsonb)
      from acad.cert_session s where s.course_id = c.id),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'student_id', e.student_id, 'name', st.full_name, 'admission_no', st.admission_no,
        'status', e.status, 'applied_at', e.applied_at, 'note', e.note, 'marks', e.marks, 'result', e.result,
        'held', a.held, 'present_count', a.present, 'pct', a.pct, 'bill_id', e.bill_id,
        'ticks', (select coalesce(jsonb_object_agg(x.session_id::text, x.present), '{}'::jsonb) from acad.cert_attendance x join acad.cert_session s on s.id = x.session_id
                  where s.course_id = c.id and x.student_id = e.student_id),
        'cert_id', k.id, 'cert_number', k.number, 'cert_revoked', k.revoked_at is not null)
        order by (e.status = 'applied') desc, (e.status = 'waitlist') desc, st.full_name), '[]'::jsonb)
      from acad.cert_enrolment e join public.student st on st.id = e.student_id
      left join lateral app.cc_attendance(c.id, e.student_id) a on true
      left join acad.cert_certificate k on k.enrolment_id = e.id
      where e.course_id = c.id and e.status <> 'withdrawn'));
end $f$;

-- students a manager may add by hand: active students of the school not yet in the course (search by name or admission number)
create or replace function public.cc_find_students(p_course bigint, p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
begin
  if not app.cc_manager(p_course) or char_length(coalesce(btrim(p_q), '')) < 2 then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'admission_no', s.admission_no) order by s.full_name), '[]'::jsonb)
    from (select st.id, st.full_name, st.admission_no from public.student st
          where st.school_id = public.current_school_id() and st.status <> 'left'
            and (st.full_name ilike '%' || replace(replace(btrim(p_q), '%', ''), '_', '') || '%' or st.admission_no ilike replace(replace(btrim(p_q), '%', ''), '_', '') || '%')
            and not exists (select 1 from acad.cert_enrolment e where e.course_id = p_course and e.student_id = st.id and e.status in ('applied', 'waitlist', 'enrolled'))
          order by st.full_name limit 15) s);
end $f$;

-- the certificate as data, for the PDF drawn in the browser (the student, a manager or a reader of the course)
create or replace function public.cc_certificate_data(p_cert bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare k acad.cert_certificate; c acad.cert_course;
begin
  select * into k from acad.cert_certificate where id = p_cert and school_id = public.current_school_id();
  if k.id is null or k.revoked_at is not null then return null; end if;
  if not (k.student_id = app.prj_me_student() or app.cc_reader(k.course_id)) then return null; end if;
  select * into c from acad.cert_course where id = k.course_id;
  return jsonb_build_object('number', k.number, 'token', k.verify_token, 'student', st.full_name, 'admission_no', st.admission_no,
    'course', c.title, 'department', d.name, 'hours', c.hours, 'mode', c.mode, 'starts_on', c.starts_on, 'ends_on', c.ends_on, 'cert_text', c.cert_text,
    'coordinator', co.full_name, 'issued_on', (k.issued_at at time zone 'Asia/Kolkata')::date, 'attendance_pct', k.attendance_pct, 'marks', k.marks, 'max_marks', c.max_marks,
    'credits', c.credits, 'school', sc.name)
  from public.student st join public.school sc on sc.id = k.school_id left join public.department d on d.id = c.department_id left join public.staff co on co.id = c.coordinator_id
  where st.id = k.student_id;
end $f$;

-- the public check from the QR code: shows only what proves the certificate is genuine
create or replace function public.verify_cert_course(p_token text)
returns table (valid boolean, number text, student_name text, course text, hours numeric, school_name text, issued_on date)
language sql stable security definer set search_path = '' as $f$
  select k.revoked_at is null, k.number, st.full_name, c.title, c.hours, sc.name, (k.issued_at at time zone 'Asia/Kolkata')::date
  from acad.cert_certificate k join public.student st on st.id = k.student_id join acad.cert_course c on c.id = k.course_id join public.school sc on sc.id = k.school_id
  where k.verify_token = p_token and length(p_token) between 20 and 64;
$f$;

-- NAAC / NBA list of value-added courses: offered, hours, enrolled, completed
create or replace function public.cc_export() returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_all boolean;
begin
  if v_school is null or not public.is_higher_ed(v_school) or app.my_staff_id() is null then return null; end if;
  v_all := coalesce(app.is_admin_scope(), false) or coalesce(app.reads_accreditation(), false);
  if not (v_all or exists (select 1 from app.my_headed_departments())) then return null; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('title', c.title, 'department', d.name, 'mode', c.mode, 'hours', c.hours, 'starts_on', c.starts_on, 'ends_on', c.ends_on,
      'coordinator', st.full_name, 'seats', c.seats, 'fee', c.fee, 'credits', c.credits, 'status', c.status,
      'applied', (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status in ('applied', 'waitlist', 'enrolled')),
      'enrolled', (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status = 'enrolled'),
      'completed', (select count(*) from acad.cert_enrolment e where e.course_id = c.id and e.status = 'enrolled' and e.result = 'pass'),
      'certificates', (select count(*) from acad.cert_certificate k where k.course_id = c.id and k.revoked_at is null))
      order by c.starts_on nulls last, c.title), '[]'::jsonb)
    from acad.cert_course c left join public.department d on d.id = c.department_id left join public.staff st on st.id = c.coordinator_id
    where c.school_id = v_school and c.status <> 'draft' and (v_all or c.department_id in (select app.my_headed_departments())));
end $f$;

-- ---------------------------------------------------------------- 8. grants
do $g$
declare f text;
begin
  foreach f in array array[
    'public.cc_save_course(bigint, jsonb)', 'public.cc_set_status(bigint, text)', 'public.cc_delete_course(bigint)', 'public.cc_apply(bigint, bigint)',
    'public.cc_withdraw(bigint)', 'public.cc_decide(bigint, boolean, text)', 'public.cc_save_session(bigint, bigint, date, text, numeric)',
    'public.cc_delete_session(bigint)', 'public.cc_mark_attendance(bigint, bigint[])', 'public.cc_save_marks(bigint, jsonb)', 'public.cc_finish(bigint)',
    'public.cc_revoke_certificate(bigint, text)', 'public.cc_home()', 'public.cc_course_get(bigint)', 'public.cc_find_students(bigint, text)',
    'public.cc_certificate_data(bigint)', 'public.cc_export()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $g$;
revoke all on function public.verify_cert_course(text) from public;
grant execute on function public.verify_cert_course(text) to anon, authenticated;

commit;
