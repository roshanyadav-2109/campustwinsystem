-- =============================================================================
-- 1004: the exam cell is its own office in colleges and universities (owner, 13 Dec 2026). Schools are unchanged.
--
-- 1. WHO DOES EXAM-CELL WORK. In a college or university (public.is_higher_ed) exam-cell work (papers, question papers, hall
--    tickets, seating, invigilation, scripts and decoding, end-semester marks, moderation, revaluation, supplementary, result
--    computing and publishing) belongs to the exam positions (access types exams_head, exams_deputy, exams_staff) and the
--    exam-cell account only:
--      app.is_exams()             higher-ed: an exam position; schools: as before (office, head or an exam position)
--      app.is_exams_lead()        higher-ed: exams_head or exams_deputy; schools: as before
--      app.can_publish_results()  higher-ed: exams_head (or exams_deputy where nobody holds exams_head); schools: as before
--      app.decides_late_exam(), exam-day absence rules: higher-ed: the publisher only (no longer the head)
--    The head (Principal / VC), the office, management, Deans and HoDs only SEE results: published results and summaries.
--    Teachers keep their internal marks (assessments with no exam paper) for their own courses.
-- 2. ENFORCED IN THE DATABASE, not only the menu:
--      * helpers app.exam_admin() / app.exam_mgmt() / app.exam_office() replace "office or head" inside the exam-cell work
--        functions that let administrators in besides app.is_exams() (hall tickets, supplementary hall tickets, seating,
--        result computing, the exam-cell overview, exam registration by staff, holding back a result);
--      * restrictive row rules for higher-ed administrators without an exam position (app.he_exam_admin_blocked()):
--        no writes on the exam-cell tables; and for them plus Deans/HoDs/coordinators (app.he_exam_outsider()): no reading
--        of scripts, question papers, unpublished course/semester results or unpublished end-semester marks.
-- 3. THE EXAM-CELL ACCOUNT: a position account like office@ (owner, 7 Dec: position-wise institutional logins), e.g.
--    examcell@college.edu: a non-teaching staff record holding the campus title "Exam Cell" (access type exams_head).
--    public.exam_cell_account_info() / public.exam_cell_account_create(email, name): the office, the head, the account's main
--    admin or the IT coordinator creates it from Roles and positions; the email must be on the institution's official domains
--    (core._official_gate, 0988). Sign-in is made from the staff record on first sign-in, as for every staff member.
-- Self-test: scripts/test-1004.sql. Idempotent.
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. who does exam-cell work
create or replace function app.he_here() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.is_higher_ed(public.current_school_id()), false);
$$;

create or replace function app.is_exams() returns boolean
language sql stable security definer set search_path = '' as $$
  select case when app.he_here()
    then coalesce(app.my_access_types() && array['exams_head', 'exams_deputy', 'exams_staff'], false)
    else app.is_office() or app.is_head() or app.my_access_types() && array['exams_head', 'exams_deputy', 'exams_staff'] end;
$$;

create or replace function app.is_exams_lead() returns boolean
language sql stable security definer set search_path = '' as $$
  select case when app.he_here()
    then coalesce(app.my_access_types() && array['exams_head', 'exams_deputy'], false)
    else app.is_office() or app.is_head() or app.my_access_types() && array['exams_head', 'exams_deputy'] end;
$$;

create or replace function app.can_publish_results() returns boolean
language sql stable security definer set search_path = '' as $$
  select case when app.he_here()
    then app.has_access('exams_head') or (app.has_access('exams_deputy') and not exists (
      select 1 from public.positions_here() p join public.position_title t on t.id = p.title_id where t.access_type = 'exams_head'))
    else app.has_access('exams_head') or ((app.is_office() or app.is_head()) and not exists (
      select 1 from public.positions_here() p join public.position_title t on t.id = p.title_id where t.access_type = 'exams_head')) end;
$$;

-- "the head may also decide": schools only
create or replace function app.head_runs_exams() returns boolean
language sql stable security definer set search_path = '' as $$ select not app.he_here() and coalesce(app.is_head(), false); $$;

create or replace function app.decides_late_exam() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.can_publish_results(), false) or app.head_runs_exams();
$$;

-- exam-cell work where administrators used to pass besides the exam cell
create or replace function app.exam_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_exams(), false) or (not app.he_here() and coalesce(app.is_admin_scope(), false));
$$;
create or replace function app.exam_mgmt() returns boolean
language sql stable security definer set search_path = '' as $$ select not app.he_here() and coalesce(app.is_management(), false); $$;
create or replace function app.exam_office() returns boolean
language sql stable security definer set search_path = '' as $$ select not app.he_here() and coalesce(app.is_office(), false); $$;

-- higher-ed administrators with no exam position: no exam-cell writes
create or replace function app.he_exam_admin_blocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.he_here() and not coalesce(app.is_exams(), false)
     and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false));
$$;
-- ... and with Deans, HoDs and programme coordinators: published results only
create or replace function app.he_exam_outsider() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.he_here() and not coalesce(app.is_exams(), false)
     and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)
          or coalesce(app.my_access_types() && array['dean', 'dept_head', 'programme_coord'], false));
$$;

grant execute on function app.decides_late_exam() to authenticated, service_role;
revoke all on function app.he_here(), app.head_runs_exams(), app.exam_admin(), app.exam_mgmt(), app.exam_office(),
  app.he_exam_admin_blocked(), app.he_exam_outsider() from public, anon;
grant execute on function app.he_here(), app.head_runs_exams(), app.exam_admin(), app.exam_mgmt(), app.exam_office(),
  app.he_exam_admin_blocked(), app.he_exam_outsider() to authenticated, service_role;

-- ------------------------------------------------------------ 2a. the work functions (text swaps, each must apply)
do $do$
declare r record; v text; n int := 0;
begin
  for r in select * from (values
      ('public', 'prepare_admit_cards', 'app.is_admin_scope() or app.is_exams()', 'app.exam_admin()'),
      ('public', 'prepare_supp_admit_cards', 'app.is_exams() or coalesce(app.is_admin_scope(), false)', 'app.exam_admin()'),
      ('public', 'session_seats', '(select app.is_exams()) or (select coalesce((app.is_admin_scope() or app.is_management()), false))', '(select app.exam_admin() or app.exam_mgmt())'),
      ('public', 'exam_cell_overview', 'app.is_exams() or coalesce((app.is_admin_scope() or app.is_management()), false)', 'app.exam_admin() or app.exam_mgmt()'),
      ('public', 'compute_course_results', 'coalesce((app.is_admin_scope() or app.is_management()), false) or app.is_exams() or p_section in (select app.my_scope_sections())',
                                           'app.exam_admin() or app.exam_mgmt() or (not app.he_here() and p_section in (select app.my_scope_sections()))'),
      ('public', 'register_for_exam', 'v_staff := v_exams or coalesce(app.is_office(), false);', 'v_staff := v_exams or app.exam_office();'),
      ('public', 'withhold_result', 'coalesce(app.is_office(), false) or app.is_exams()', 'app.exam_office() or app.is_exams()'),
      ('public', 'exam_absence_settings', 'coalesce(app.can_publish_results(), false) or coalesce(app.is_head(), false)', 'coalesce(app.can_publish_results(), false) or app.head_runs_exams()'),
      ('public', 'set_exam_absence_settings', 'coalesce(app.can_publish_results(), false) or coalesce(app.is_head(), false)', 'coalesce(app.can_publish_results(), false) or app.head_runs_exams()'),
      ('exam', 'refuse_debarred', 'coalesce(app.is_exams(), false) or coalesce(app.is_admin_scope(), false)', 'app.exam_admin()')
    ) t(sch, fn, a, b) loop
    select pg_get_functiondef(p.oid) into v from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = r.sch and p.proname = r.fn;
    if v is null then raise exception '1004: % not found', r.fn; end if;
    if position(r.b in v) > 0 then continue; end if;                          -- already swapped (a second run)
    if position(r.a in v) = 0 then raise exception '1004: the check in %.% is not what was expected', r.sch, r.fn; end if;
    execute replace(v, r.a, r.b);
    n := n + 1;
  end loop;
  raise notice '1004: % exam-cell functions narrowed', n;
end $do$;

-- the exam-cell's own message for late registrations
do $do$
declare v text;
begin
  select pg_get_functiondef('public.decide_late_exam(bigint, boolean, text)'::regprocedure) into v;
  if position('approved by the principal or the Controller of Examinations' in v) > 0 then
    execute replace(v, 'approved by the principal or the Controller of Examinations', 'approved by the Controller of Examinations (or the head, in a school)');
  end if;
end $do$;

-- ------------------------------------------------------------ 2b. restrictive row rules (higher-ed administrators without an exam position)
do $do$
declare t text; c text;
begin
  -- no exam-cell writes
  foreach t in array array['exam_session', 'exam_paper', 'exam_room', 'exam_seat', 'exam_duty', 'exam_admit_card', 'exam_script',
                           'exam_incident', 'reval_request', 'supp_registration', 'course_result', 'course_result_revision', 'semester_result',
                           'transcript_issue', 'question_paper', 'question_paper_access', 'exam_barred_paper', 'eval_scheme', 'eval_component',
                           'eval_grade', 'exam_accommodation', 'exam_shortage_allow', 'late_exam_request', 'backlog_batch', 'backlog_batch_member'] loop
    if to_regclass('exam.' || t) is null then continue; end if;
    foreach c in array array['insert', 'update', 'delete'] loop
      execute format('drop policy if exists he_exam_cell_%s on exam.%I', c, t);
      if c = 'insert' then
        execute format('create policy he_exam_cell_%s on exam.%I as restrictive for insert to authenticated with check (not (select app.he_exam_admin_blocked()))', c, t);
      else
        execute format('create policy he_exam_cell_%s on exam.%I as restrictive for %s to authenticated using (not (select app.he_exam_admin_blocked()))', c, t, c);
      end if;
    end loop;
  end loop;
  -- scripts and question papers: never read by them
  foreach t in array array['exam_script', 'question_paper', 'question_paper_access'] loop
    execute format('drop policy if exists he_exam_cell_read on exam.%I', t);
    execute format('create policy he_exam_cell_read on exam.%I as restrictive for select to authenticated using (not (select app.he_exam_outsider()))', t);
  end loop;
  -- results: published only
  foreach t in array array['course_result', 'semester_result'] loop
    execute format('drop policy if exists he_exam_cell_read on exam.%I', t);
    execute format('create policy he_exam_cell_read on exam.%I as restrictive for select to authenticated using (published_at is not null or not (select app.he_exam_outsider()))', t);
  end loop;
end $do$;

-- end-semester marks (assessments tied to an exam paper): published only, and never written by them; internal marks unchanged
drop policy if exists he_exam_cell_read on exam.assessment;
create policy he_exam_cell_read on exam.assessment as restrictive for select to authenticated
  using (exam_paper_id is null or is_published or not (select app.he_exam_outsider()));
do $do$
declare c text; v_a text := '(exam_paper_id is null or not (select app.he_exam_admin_blocked()))';
  v_m text := '(not (select app.he_exam_admin_blocked()) or not exists (select 1 from exam.assessment a where a.id = mark.assessment_id and a.exam_paper_id is not null))';
begin
  drop policy if exists he_exam_cell_write on exam.assessment;
  drop policy if exists he_exam_cell_write on exam.mark;
  foreach c in array array['insert', 'update', 'delete'] loop
    execute format('drop policy if exists he_exam_cell_%s on exam.assessment', c);
    execute format('drop policy if exists he_exam_cell_%s on exam.mark', c);
    if c = 'insert' then
      execute format('create policy he_exam_cell_insert on exam.assessment as restrictive for insert to authenticated with check %s', v_a);
      execute format('create policy he_exam_cell_insert on exam.mark as restrictive for insert to authenticated with check %s', v_m);
    else
      execute format('create policy he_exam_cell_%s on exam.assessment as restrictive for %s to authenticated using %s', c, c, v_a);
      execute format('create policy he_exam_cell_%s on exam.mark as restrictive for %s to authenticated using %s', c, c, v_m);
    end if;
  end loop;
end $do$;

-- ------------------------------------------------------------ 3. the exam-cell account
-- who may create it: the office, the head, the account's main admin, the IT coordinator
create or replace function app.may_make_exam_cell() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not app.second_step_pending() and (
       coalesce(app.is_office(), false) or coalesce(app.is_head(), false) or coalesce(app.is_erp_coordinator(), false)
    or coalesce(core.account_main_admin(core.account_of_school(public.current_school_id())), false))
     and not coalesce(app.is_deputy_only(), false);
$$;
revoke all on function app.may_make_exam_cell() from public, anon;
grant execute on function app.may_make_exam_cell() to authenticated, service_role;

create or replace function public.exam_cell_account_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or public.current_school_id() is null then null else jsonb_build_object(
    'higher_ed', app.he_here(),
    'can_create', app.he_here() and app.may_make_exam_cell(),
    'domains', coalesce((select jsonb_agg(d.domain order by d.domain) from core.official_domain d
                          where d.account_id = core.account_of_school(public.current_school_id())), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('staff_id', s.id, 'name', s.full_name, 'email', s.email,
                            'signed_in', exists (select 1 from public.profile pr where pr.staff_id = s.id)) order by s.id)
                          from public.staff s
                         where s.school_id = public.current_school_id() and s.left_on is null
                           and exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
                                        where p.staff_id = s.id and p.school_id = s.school_id and t.name = 'Exam Cell' and t.access_type = 'exams_head'
                                          and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))), '[]'::jsonb)) end;
$$;
revoke all on function public.exam_cell_account_info() from public, anon;
grant execute on function public.exam_cell_account_info() to authenticated, service_role;

create or replace function public.exam_cell_account_create(p_email text, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := coalesce(nullif(btrim(coalesce(p_name, '')), ''), 'Exam Cell'); v_err text; v_title bigint; v_staff bigint; s public.staff;
begin
  if v_school is null then return jsonb_build_object('error', 'Not signed in.'); end if;
  if not app.he_here() then return jsonb_build_object('error', 'The exam-cell login is for colleges and universities (a school''s office runs its exams).'); end if;
  if not app.may_make_exam_cell() then return jsonb_build_object('error', 'Only the office, the head, the main admin or the IT coordinator can do this.'); end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'Enter the exam cell''s email, for example examcell@college.edu.'); end if;
  if char_length(v_name) > 80 then return jsonb_build_object('error', 'Keep the name under 80 characters.'); end if;
  -- a position login: the institution's own domain only
  if core.account_of_school(v_school) is null then return jsonb_build_object('error', 'Set the institution''s official email domains first (Settings, Official email domains).'); end if;
  v_err := core._official_gate(core.account_of_school(v_school), v_email);
  if v_err is not null then
    return jsonb_build_object('error', replace(v_err, 'Office work needs', 'The exam cell''s login needs'));
  end if;
  select * into s from public.staff where school_id = v_school and lower(btrim(email)) = v_email order by (left_on is null) desc limit 1;
  if s.id is not null and (s.left_on is not null or s.role <> 'support') then
    return jsonb_build_object('error', 'Someone here already uses this email. Use a separate address for the exam cell (for example examcell@...).');
  end if;
  -- the title: one "Exam Cell" per campus (exams_head access)
  select id into v_title from public.position_title where school_id = v_school and lower(name) = 'exam cell';
  if v_title is null then
    insert into public.position_title (school_id, name, access_type, scope_level, active, sort) values (v_school, 'Exam Cell', 'exams_head', 'campus', true, 15)
    returning id into v_title;
  elsif not exists (select 1 from public.position_title where id = v_title and access_type = 'exams_head' and scope_level = 'campus') then
    return jsonb_build_object('error', 'A title named "Exam Cell" already exists with other access. Rename it in Roles and positions first.');
  else
    update public.position_title set active = true where id = v_title;
  end if;
  v_staff := s.id;
  if v_staff is null then
    insert into public.staff (school_id, full_name, email, role) values (v_school, v_name, v_email, 'support') returning id into v_staff;
  end if;
  if not exists (select 1 from public.staff_position where staff_id = v_staff and title_id = v_title
                  and (ends_on is null or ends_on >= (now() at time zone 'Asia/Kolkata')::date)) then
    insert into public.staff_position (school_id, staff_id, title_id) values (v_school, v_staff, v_title);
  end if;
  return jsonb_build_object('ok', true, 'staff_id', v_staff, 'email', v_email);
end $$;
revoke all on function public.exam_cell_account_create(text, text) from public, anon;
grant execute on function public.exam_cell_account_create(text, text) to authenticated, service_role;

commit;
