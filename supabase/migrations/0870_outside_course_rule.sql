-- Outside courses (SWAYAM, NPTEL, other MOOCs) at course registration (colleges and universities only; schools
-- never see it). Tester list item 8 (owner, 8 Dec). Today the student only reports a finished outside course (Outside credits,
-- 0470); that stays. New: the institution's rule, with an optional rule per programme:
--   report : (default, today's behaviour) no registration; the student reports a finished course
--   list   : choose from the list: the institution prescribes outside courses, the student registers from the list only
--   all    : all compulsory: every prescribed course of the student's programme and semester is on their registration
--   free   : free choice: no list; the student registers any outside course (name, platform, code, link)
-- The completion report (acad.external_credit) links to the registered outside course where there is one.
-- UGC (SWAYAM credit transfer): up to 40% of a semester's credits; the institution decides which courses (0637 warns).
-- Backward compatible: new tables, a nullable column, a new 10-argument overload of submit_external_credit (the
-- 9-argument one is unchanged), and cbcs_settings() gains one key.
begin;

alter table public.school add column if not exists cbcs_outside_rule text not null default 'report'
  check (cbcs_outside_rule in ('report', 'list', 'all', 'free'));

-- a different rule for one programme (none = the institution's rule)
create table if not exists acad.outside_programme_rule (
  id           bigint generated always as identity primary key,
  programme_id bigint not null unique references public.programme(id) on delete cascade,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  rule         text not null check (rule in ('report', 'list', 'all', 'free')),
  updated_at   timestamptz not null default now()
);
create index if not exists idx_outside_prog_rule_school on acad.outside_programme_rule (school_id);

-- the prescribed list (programme null = every programme; semester null = any semester)
create table if not exists acad.outside_course (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  programme_id bigint references public.programme(id) on delete cascade,
  semester_no  smallint check (semester_no is null or semester_no between 1 and 20),
  platform     text not null check (platform in ('SWAYAM', 'NPTEL', 'MOOC', 'Other')),
  course_name  text not null check (char_length(course_name) between 2 and 200),
  provider     text check (provider is null or char_length(provider) <= 120),
  course_code  text check (course_code is null or char_length(course_code) <= 40),
  link         text check (link is null or (char_length(link) <= 400 and link ~ '^https?://')),
  credits      numeric(4,1) check (credits is null or (credits > 0 and credits <= 40)),
  active       boolean not null default true,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists idx_outside_course_school on acad.outside_course (school_id, active);

-- a student's registered outside course (one semester)
create table if not exists acad.outside_registration (
  id                bigint generated always as identity primary key,
  school_id         bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  semester_id       bigint not null references public.semester(id) on delete cascade,
  student_id        bigint not null references public.student(id) on delete cascade,
  outside_course_id bigint references acad.outside_course(id) on delete set null,
  platform          text not null check (platform in ('SWAYAM', 'NPTEL', 'MOOC', 'Other')),
  course_name       text not null check (char_length(course_name) between 2 and 200),
  provider          text check (provider is null or char_length(provider) <= 120),
  course_code       text check (course_code is null or char_length(course_code) <= 40),
  link              text check (link is null or (char_length(link) <= 400 and link ~ '^https?://')),
  credits           numeric(4,1) check (credits is null or (credits > 0 and credits <= 40)),
  required          boolean not null default false,
  status            text not null default 'registered' check (status in ('registered', 'dropped')),
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now()
);
-- a prescribed course once per student (in any semester); a free course once in a semester.
create unique index if not exists uq_outside_reg_listed on acad.outside_registration (student_id, outside_course_id) where status = 'registered' and outside_course_id is not null;
create unique index if not exists uq_outside_reg_free on acad.outside_registration (student_id, semester_id, platform, lower(course_name)) where status = 'registered' and outside_course_id is null;
create index if not exists idx_outside_reg_sem on acad.outside_registration (semester_id, status);
create index if not exists idx_outside_reg_course on acad.outside_registration (outside_course_id) where outside_course_id is not null;

alter table acad.external_credit add column if not exists registration_id bigint references acad.outside_registration(id) on delete set null;
create index if not exists idx_ext_credit_reg on acad.external_credit (registration_id) where registration_id is not null;

do $$ declare t text; begin
  foreach t in array array['outside_programme_rule', 'outside_course', 'outside_registration'] loop
    execute format('alter table acad.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on acad.%I', t);
    execute format('create policy tenant_isolation on acad.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on acad.%I from public, anon, authenticated', t);
    execute format('grant select on acad.%I to authenticated', t);
    execute format('grant all on acad.%I to service_role', t);
  end loop;
end $$;
drop policy if exists outside_rule_read on acad.outside_programme_rule;
create policy outside_rule_read on acad.outside_programme_rule for select to authenticated using (true);
drop policy if exists outside_course_read on acad.outside_course;
create policy outside_course_read on acad.outside_course for select to authenticated using (true);
drop policy if exists outside_reg_read on acad.outside_registration;
create policy outside_reg_read on acad.outside_registration for select to authenticated
  using (app.owns_student(student_id) or (select app.runs_registration()) or (select coalesce(app.is_office(), false)) or public.staff_sees_student(student_id));

drop trigger if exists trg_log_change on acad.outside_programme_rule;
create trigger trg_log_change after insert or update or delete on acad.outside_programme_rule for each row execute function public.log_change('Outside course rule');
drop trigger if exists trg_log_change on acad.outside_course;
create trigger trg_log_change after insert or update or delete on acad.outside_course for each row execute function public.log_change('Outside course list');
drop trigger if exists trg_log_change on acad.outside_registration;
create trigger trg_log_change after insert or update or delete on acad.outside_registration for each row execute function public.log_change('Outside course registration');

-- ---------- the rule ----------
create or replace function app.outside_rule(p_school bigint, p_programme bigint) returns text
language sql stable security definer set search_path = '' as $fn$
  select coalesce((select r.rule from acad.outside_programme_rule r where r.programme_id = p_programme and r.school_id = p_school),
                  (select sc.cbcs_outside_rule from public.school sc where sc.id = p_school), 'report');
$fn$;
revoke all on function app.outside_rule(bigint, bigint) from public, anon, authenticated;

-- cbcs_settings (0470) with the outside-course rule added
create or replace function public.cbcs_settings() returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object('clash_mode', sc.cbcs_clash_mode, 'pay_to_confirm', sc.cbcs_pay_to_confirm, 'fee_per_credit', sc.cbcs_fee_per_credit,
    'pay_days', sc.cbcs_pay_days, 'oe_other_dept', sc.cbcs_oe_other_dept, 'outside_rule', sc.cbcs_outside_rule, 'can_edit', app.cbcs_staff())
  from public.school sc where sc.id = public.current_school_id() and public.is_higher_ed(sc.id);
$fn$;

-- the setup screen: the rule, the programme rules and the list (staff only)
create or replace function public.outside_course_setup() returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
    'rule', sc.cbcs_outside_rule,
    'can_edit', app.cbcs_staff(),
    'programmes', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'rule', r.rule) order by p.code)
                            from public.programme p left join acad.outside_programme_rule r on r.programme_id = p.id
                            where p.school_id = sc.id), '[]'::jsonb),
    'courses', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'programme_id', c.programme_id, 'programme', p.code, 'semester_no', c.semester_no,
                           'platform', c.platform, 'course_name', c.course_name, 'provider', c.provider, 'course_code', c.course_code, 'link', c.link, 'credits', c.credits,
                           'registered', (select count(*) from acad.outside_registration x where x.outside_course_id = c.id and x.status = 'registered'))
                           order by p.code nulls first, c.semester_no nulls first, c.course_name)
                         from acad.outside_course c left join public.programme p on p.id = c.programme_id
                         where c.school_id = sc.id and c.active), '[]'::jsonb))
  from public.school sc
  where sc.id = public.current_school_id() and public.is_higher_ed(sc.id)
    and (coalesce(app.is_office(), false) or coalesce(app.runs_registration(), false));
$fn$;
revoke all on function public.outside_course_setup() from public, anon;
grant execute on function public.outside_course_setup() to authenticated;

-- set the institution's rule (p_programme null) or one programme's (p_rule null = back to the institution's)
create or replace function public.set_outside_rule(p_rule text, p_programme bigint default null) returns void
language plpgsql security definer set search_path = '' as $fn$
declare v_school bigint := public.current_school_id();
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department sets registration rules'; end if;
  if p_rule is not null and p_rule not in ('report', 'list', 'all', 'free') then raise exception 'Choose the rule'; end if;
  if p_programme is null then
    if p_rule is null then raise exception 'Choose the rule'; end if;
    update public.school set cbcs_outside_rule = p_rule where id = v_school;
    return;
  end if;
  if not exists (select 1 from public.programme where id = p_programme and school_id = v_school) then raise exception 'Unknown programme'; end if;
  if p_rule is null then
    delete from acad.outside_programme_rule where programme_id = p_programme and school_id = v_school;
  else
    insert into acad.outside_programme_rule (programme_id, school_id, rule) values (p_programme, v_school, p_rule)
    on conflict (programme_id) do update set rule = excluded.rule, updated_at = now();
  end if;
end $fn$;
revoke all on function public.set_outside_rule(text, bigint) from public, anon;
grant execute on function public.set_outside_rule(text, bigint) to authenticated;

create or replace function app.outside_check(p_platform text, p_name text, p_link text, p_credits numeric) returns void
language plpgsql immutable set search_path = '' as $fn$
begin
  if p_platform is null or p_platform not in ('SWAYAM', 'NPTEL', 'MOOC', 'Other') then raise exception 'Choose the platform'; end if;
  if char_length(coalesce(trim(p_name), '')) < 2 then raise exception 'Give the course name'; end if;
  if nullif(trim(p_link), '') is not null and (trim(p_link) !~ '^https?://' or char_length(trim(p_link)) > 400) then raise exception 'The link starts with http:// or https://'; end if;
  if p_credits is not null and (p_credits <= 0 or p_credits > 40) then raise exception 'Credits are between 0.5 and 40'; end if;
end $fn$;
revoke all on function app.outside_check(text, text, text, numeric) from public, anon, authenticated;

-- add (p_id null) or change a prescribed course
create or replace function public.save_outside_course(p_id bigint, p_programme bigint, p_semester_no int, p_platform text, p_course_name text, p_provider text,
  p_course_code text, p_link text, p_credits numeric) returns bigint
language plpgsql security definer set search_path = '' as $fn$
declare v_school bigint := public.current_school_id(); v_id bigint;
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department keeps the list'; end if;
  perform app.outside_check(p_platform, p_course_name, p_link, p_credits);
  if p_programme is not null and not exists (select 1 from public.programme where id = p_programme and school_id = v_school) then raise exception 'Unknown programme'; end if;
  if p_semester_no is not null and (p_semester_no < 1 or p_semester_no > 20) then raise exception 'Check the semester'; end if;
  if p_id is null then
    insert into acad.outside_course (school_id, programme_id, semester_no, platform, course_name, provider, course_code, link, credits)
    values (v_school, p_programme, p_semester_no, p_platform, left(trim(p_course_name), 200), left(nullif(trim(p_provider), ''), 120), left(nullif(trim(p_course_code), ''), 40),
            nullif(trim(p_link), ''), p_credits)
    returning id into v_id;
  else
    update acad.outside_course set programme_id = p_programme, semester_no = p_semester_no, platform = p_platform, course_name = left(trim(p_course_name), 200),
      provider = left(nullif(trim(p_provider), ''), 120), course_code = left(nullif(trim(p_course_code), ''), 40), link = nullif(trim(p_link), ''), credits = p_credits
    where id = p_id and school_id = v_school and active returning id into v_id;
    if v_id is null then raise exception 'Not on the list'; end if;
  end if;
  return v_id;
end $fn$;
revoke all on function public.save_outside_course(bigint, bigint, int, text, text, text, text, text, numeric) from public, anon;
grant execute on function public.save_outside_course(bigint, bigint, int, text, text, text, text, text, numeric) to authenticated;

-- take a course off the list (students already registered keep it)
create or replace function public.remove_outside_course(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $fn$
begin
  if not app.cbcs_staff() then raise exception 'Only the office or the examinations department keeps the list'; end if;
  update acad.outside_course set active = false where id = p_id and school_id = public.current_school_id() and active;
  if not found then raise exception 'Not on the list'; end if;
end $fn$;
revoke all on function public.remove_outside_course(bigint) from public, anon;
grant execute on function public.remove_outside_course(bigint) to authenticated;

-- ---------- the student ----------
-- the student's rule, the list they may choose from and their registered outside courses (with the report on each).
-- Under "all compulsory" the prescribed courses are put on the registration here (once per course).
create or replace function public.my_outside_courses(p_semester bigint, p_student bigint) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare v_school bigint := public.current_school_id(); s public.semester; st record; v_rule text;
begin
  if v_school is null or not public.is_higher_ed(v_school) then return null; end if;
  if not (app.owns_student(p_student) or app.cbcs_staff() or public.staff_sees_student(p_student)) then return null; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null then return null; end if;
  select * into st from public.student_semester(p_student, p_semester);
  if st.programme_id is null then return null; end if;
  v_rule := app.outside_rule(v_school, st.programme_id);
  if v_rule = 'all' and s.is_current then
    insert into acad.outside_registration (school_id, semester_id, student_id, outside_course_id, platform, course_name, provider, course_code, link, credits, required)
    select v_school, p_semester, p_student, c.id, c.platform, c.course_name, c.provider, c.course_code, c.link, c.credits, true
    from acad.outside_course c
    where c.school_id = v_school and c.active and (c.programme_id is null or c.programme_id = st.programme_id) and (c.semester_no is null or c.semester_no = st.semester_no)
      and not exists (select 1 from acad.outside_registration x where x.student_id = p_student and x.outside_course_id = c.id)
    on conflict do nothing;
  end if;
  return jsonb_build_object(
    'rule', v_rule,
    'open', s.is_current and (coalesce(s.add_drop_until, s.registration_closes) is null or (now() at time zone 'Asia/Kolkata')::date <= coalesce(s.add_drop_until, s.registration_closes)),
    'list', case when v_rule in ('list', 'all') then coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'platform', c.platform, 'course_name', c.course_name, 'provider', c.provider,
              'course_code', c.course_code, 'link', c.link, 'credits', c.credits) order by c.course_name)
            from acad.outside_course c where c.school_id = v_school and c.active and (c.programme_id is null or c.programme_id = st.programme_id)
              and (c.semester_no is null or c.semester_no = st.semester_no)), '[]'::jsonb) else '[]'::jsonb end,
    'mine', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'outside_course_id', r.outside_course_id, 'semester_id', r.semester_id, 'platform', r.platform,
              'course_name', r.course_name, 'provider', r.provider, 'course_code', r.course_code, 'link', r.link, 'credits', r.credits, 'required', r.required,
              'report', (select e.status from acad.external_credit e where e.registration_id = r.id order by (e.status = 'rejected'), e.created_at desc limit 1))
              order by r.required desc, r.created_at)
            from acad.outside_registration r where r.student_id = p_student and r.school_id = v_school and r.status = 'registered'
              and (r.semester_id = p_semester or not exists (select 1 from acad.external_credit e where e.registration_id = r.id and e.status = 'approved'))), '[]'::jsonb));
end $fn$;
revoke all on function public.my_outside_courses(bigint, bigint) from public, anon;
grant execute on function public.my_outside_courses(bigint, bigint) to authenticated;

-- register an outside course: from the list (p_course) or, under free choice, any course
create or replace function public.register_outside_course(p_semester bigint, p_student bigint, p_course bigint, p_platform text, p_course_name text,
  p_provider text, p_course_code text, p_link text, p_credits numeric) returns bigint
language plpgsql security definer set search_path = '' as $fn$
declare v_school bigint := public.current_school_id(); v_staff boolean := app.cbcs_staff(); s public.semester; st record; v_rule text;
  c acad.outside_course; v_id bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not (v_staff or app.owns_student(p_student)) then raise exception 'Not allowed'; end if;
  if not public.is_higher_ed(v_school) then raise exception 'Outside courses are for colleges and universities'; end if;
  if not exists (select 1 from public.student where id = p_student and school_id = v_school) then raise exception 'Unknown student'; end if;
  select * into s from public.semester where id = p_semester and school_id = v_school;
  if s.id is null or not s.is_current then raise exception 'Registration is only for the current semester'; end if;
  if not v_staff and coalesce(s.add_drop_until, s.registration_closes) is not null and v_today > coalesce(s.add_drop_until, s.registration_closes) then
    raise exception 'Course choices closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
  end if;
  select * into st from public.student_semester(p_student, p_semester);
  if st.programme_id is null then raise exception 'The student''s programme is not set up yet'; end if;
  v_rule := app.outside_rule(v_school, st.programme_id);
  if v_rule = 'report' then raise exception 'Outside courses are reported after you finish them (Outside credits)'; end if;
  if v_rule = 'all' then raise exception 'Your outside courses are set by the institution'; end if;
  perform pg_advisory_xact_lock(hashtextextended('outside_reg:' || p_student, 0));
  if v_rule = 'list' or p_course is not null then
    select * into c from acad.outside_course where id = p_course and school_id = v_school and active
      and (programme_id is null or programme_id = st.programme_id) and (semester_no is null or semester_no = st.semester_no);
    if c.id is null then raise exception 'Choose a course from the list'; end if;
    if exists (select 1 from acad.outside_registration x where x.student_id = p_student and x.outside_course_id = c.id and x.status = 'registered') then
      raise exception 'Already registered for this course';
    end if;
    insert into acad.outside_registration (school_id, semester_id, student_id, outside_course_id, platform, course_name, provider, course_code, link, credits)
    values (v_school, p_semester, p_student, c.id, c.platform, c.course_name, c.provider, c.course_code, c.link, c.credits)
    returning id into v_id;
    return v_id;
  end if;
  -- free choice
  perform app.outside_check(p_platform, p_course_name, p_link, p_credits);
  if exists (select 1 from acad.outside_registration x where x.student_id = p_student and x.semester_id = p_semester and x.status = 'registered'
             and x.outside_course_id is null and x.platform = p_platform and lower(x.course_name) = lower(left(trim(p_course_name), 200))) then
    raise exception 'Already registered for this course';
  end if;
  if (select count(*) from acad.outside_registration x where x.student_id = p_student and x.semester_id = p_semester and x.status = 'registered') >= 10 then
    raise exception 'At most 10 outside courses in a semester';
  end if;
  insert into acad.outside_registration (school_id, semester_id, student_id, platform, course_name, provider, course_code, link, credits)
  values (v_school, p_semester, p_student, p_platform, left(trim(p_course_name), 200), left(nullif(trim(p_provider), ''), 120), left(nullif(trim(p_course_code), ''), 40),
          nullif(trim(p_link), ''), p_credits)
  returning id into v_id;
  return v_id;
end $fn$;
revoke all on function public.register_outside_course(bigint, bigint, bigint, text, text, text, text, text, numeric) from public, anon;
grant execute on function public.register_outside_course(bigint, bigint, bigint, text, text, text, text, text, numeric) to authenticated;

-- drop a registered outside course: not a compulsory one (the office may), not one already reported
create or replace function public.drop_outside_course(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $fn$
declare r acad.outside_registration; v_staff boolean := app.cbcs_staff(); s public.semester; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into r from acad.outside_registration where id = p_id and school_id = public.current_school_id() and status = 'registered';
  if r.id is null or not (v_staff or app.owns_student(r.student_id)) then raise exception 'Not allowed'; end if;
  if r.required and not v_staff then raise exception 'This course is compulsory. Ask the office.'; end if;
  if exists (select 1 from acad.external_credit e where e.registration_id = r.id and e.status <> 'rejected') then raise exception 'Already reported: it cannot be dropped'; end if;
  if not v_staff then
    select * into s from public.semester where id = r.semester_id;
    if coalesce(s.add_drop_until, s.registration_closes) is not null and v_today > coalesce(s.add_drop_until, s.registration_closes) then
      raise exception 'Course choices closed on %', to_char(coalesce(s.add_drop_until, s.registration_closes), 'DD/MM/YYYY');
    end if;
  end if;
  update acad.outside_registration set status = 'dropped' where id = r.id;
end $fn$;
revoke all on function public.drop_outside_course(bigint) from public, anon;
grant execute on function public.drop_outside_course(bigint) to authenticated;

-- the completion report linked to the registered outside course (the 9-argument version stays for unlinked reports)
create or replace function public.submit_external_credit(p_student bigint, p_platform text, p_course_name text, p_provider text, p_course_code text,
  p_credits numeric, p_grade text, p_completed_on date, p_file_key text, p_registration bigint) returns bigint
language plpgsql security definer set search_path = '' as $fn$
declare v_id bigint; r acad.outside_registration;
begin
  if p_registration is not null then
    select * into r from acad.outside_registration where id = p_registration and school_id = public.current_school_id() and status = 'registered';
    if r.id is null or r.student_id <> p_student then raise exception 'Choose one of your registered outside courses'; end if;
    if exists (select 1 from acad.external_credit e where e.registration_id = r.id and e.status <> 'rejected') then raise exception 'This course is already reported'; end if;
  end if;
  v_id := public.submit_external_credit(p_student, p_platform, p_course_name, p_provider, p_course_code, p_credits, p_grade, p_completed_on, p_file_key);
  if p_registration is not null then
    update acad.external_credit set registration_id = p_registration where id = v_id;
  end if;
  return v_id;
end $fn$;
revoke all on function public.submit_external_credit(bigint, text, text, text, text, numeric, text, date, text, bigint) from public, anon;
grant execute on function public.submit_external_credit(bigint, text, text, text, text, numeric, text, date, text, bigint) to authenticated;

-- ---------- the desk ----------
-- outside courses registered this semester, with the state of each report
create or replace function public.outside_registration_board(p_semester bigint)
returns table (id bigint, student_id bigint, student_name text, admission_no text, platform text, course_name text, course_code text, credits numeric,
               required boolean, report text, created_at timestamptz)
language sql stable security definer set search_path = '' as $fn$
  select r.id, r.student_id, st.full_name, st.admission_no, r.platform, r.course_name, r.course_code, r.credits, r.required,
    (select e.status from acad.external_credit e where e.registration_id = r.id order by (e.status = 'rejected'), e.created_at desc limit 1), r.created_at
  from acad.outside_registration r join public.student st on st.id = r.student_id
  where r.semester_id = p_semester and r.status = 'registered' and r.school_id = public.current_school_id() and app.cbcs_staff()
  order by r.course_name, st.full_name
  limit 3000;
$fn$;
revoke all on function public.outside_registration_board(bigint) from public, anon;
grant execute on function public.outside_registration_board(bigint) to authenticated;

commit;
notify pgrst, 'reload schema';
