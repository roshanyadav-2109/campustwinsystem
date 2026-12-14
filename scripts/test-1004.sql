-- Self-test for 1004 (the exam cell is its own office in colleges and universities; schools unchanged). Rolled back.
-- Meridian (11) is a college, SNM (1) a school. Any failure raises 'FAIL ...'.
begin;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
end $$;

do $$
declare
  u_pr uuid := gen_random_uuid(); u_of uuid := gen_random_uuid(); u_coe uuid := gen_random_uuid(); u_sof uuid := gen_random_uuid(); u_spr uuid := gen_random_uuid();
  u_ma uuid := gen_random_uuid(); u_t uuid := gen_random_uuid();
  s_pr bigint; s_of bigint; s_coe bigint; s_sof bigint; s_spr bigint; s_ma bigint; s_t bigint; v_acc uuid; v_dom text; j jsonb; b boolean; n int; v_sess bigint; v_sem bigint; v_sec bigint;
  ok boolean; v_cr bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (u_pr, 'qa1004-pr@example.com', 'authenticated', 'authenticated'), (u_of, 'qa1004-of@example.com', 'authenticated', 'authenticated'),
    (u_coe, 'qa1004-coe@example.com', 'authenticated', 'authenticated'), (u_sof, 'qa1004-sof@example.com', 'authenticated', 'authenticated'),
    (u_spr, 'qa1004-spr@example.com', 'authenticated', 'authenticated'),
    (u_t, 'qa1004-t@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA1004 Principal', 'qa1004-pr@example.com', 'principal') returning id into s_pr;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA1004 Office', 'qa1004-of@example.com', 'office') returning id into s_of;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA1004 CoE', 'qa1004-coe@example.com', 'subject_teacher') returning id into s_coe;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA1004 Teacher', 'qa1004-t@example.com', 'subject_teacher') returning id into s_t;
  insert into public.staff (school_id, full_name, email, role) values (1, 'QA1004 School office', 'qa1004-sof@example.com', 'office') returning id into s_sof;
  insert into public.staff (school_id, full_name, email, role) values (1, 'QA1004 School principal', 'qa1004-spr@example.com', 'principal') returning id into s_spr;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_pr, 'staff', 'QA1004 Principal', 11, s_pr), (u_of, 'staff', 'QA1004 Office', 11, s_of), (u_coe, 'staff', 'QA1004 CoE', 11, s_coe),
    (u_t, 'staff', 'QA1004 Teacher', 11, s_t), (u_sof, 'staff', 'QA1004 School office', 1, s_sof), (u_spr, 'staff', 'QA1004 School principal', 1, s_spr);
  insert into public.staff_position (school_id, staff_id, title_id)
  select 11, s_coe, id from public.position_title where school_id = 11 and access_type = 'exams_head' and scope_level in ('campus', 'university') limit 1;
  if not found then
    insert into public.position_title (school_id, name, access_type, scope_level) values (11, 'QA1004 CoE title', 'exams_head', 'campus') returning id into v_cr;
    insert into public.staff_position (school_id, staff_id, title_id) values (11, s_coe, v_cr);
  end if;

  -- A. the helpers per edition
  set local role authenticated;
  perform pg_temp.as_user(u_pr);
  if app.is_exams() or app.is_exams_lead() or app.can_publish_results() or app.decides_late_exam() then raise exception 'FAIL A1: college principal still runs exams'; end if;
  if not app.he_exam_outsider() or not app.he_exam_admin_blocked() then raise exception 'FAIL A2: college principal not an exam outsider'; end if;
  perform pg_temp.as_user(u_of);
  if app.is_exams() or app.is_exams_lead() or app.can_publish_results() then raise exception 'FAIL A3: college office still runs exams'; end if;
  perform pg_temp.as_user(u_coe);
  if not (app.is_exams() and app.is_exams_lead() and app.can_publish_results()) then raise exception 'FAIL A4: the CoE lost the exam cell'; end if;
  if app.he_exam_outsider() then raise exception 'FAIL A5: the CoE is an outsider'; end if;
  perform pg_temp.as_user(u_t);
  if app.is_exams() or app.he_exam_outsider() or app.he_exam_admin_blocked() then raise exception 'FAIL A6: a plain teacher changed'; end if;
  perform pg_temp.as_user(u_sof);
  if not (app.is_exams() and app.is_exams_lead()) or app.he_exam_outsider() then raise exception 'FAIL A7: school office lost exams'; end if;
  perform pg_temp.as_user(u_spr);
  if not app.is_exams() or not app.decides_late_exam() then raise exception 'FAIL A8: school principal lost exams'; end if;

  -- B. work functions: the college principal is refused, the CoE is not
  select id into v_sem from public.semester where school_id = 11 and kind = 'odd' order by starts_on desc limit 1;
  select e.section_id into v_sec from acad.course_registration r join public.student_enrollment e on e.student_id = r.student_id where r.semester_id = v_sem and e.school_id = 11 limit 1;
  if v_sec is not null then
    perform pg_temp.as_user(u_pr);
    ok := false; begin perform * from public.compute_course_results(v_sem, v_sec); exception when raise_exception then ok := sqlerrm ~* 'not allowed'; end;
    if not ok then raise exception 'FAIL B1: college principal computed results'; end if;
    perform pg_temp.as_user(u_coe);
    perform * from public.compute_course_results(v_sem, v_sec);
  end if;
  perform pg_temp.as_user(u_pr);
  if public.exam_cell_overview() is not null then raise exception 'FAIL B2: college principal sees the exam-cell overview'; end if;
  perform pg_temp.as_user(u_coe);
  if public.exam_cell_overview() is null then raise exception 'FAIL B3: the CoE lost the overview'; end if;
  perform pg_temp.as_user(u_sof);
  if public.exam_cell_overview() is null then raise exception 'FAIL B4: school office lost the overview'; end if;

  -- C. row rules: the college principal adds no exam room and reads no unpublished result / script; the CoE and a school office do
  perform pg_temp.as_user(u_pr);
  ok := false;
  begin insert into exam.exam_room (school_id, name, capacity) values (11, 'QA1004 room', 30);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL C1: college principal added an exam room'; end if;
  if exists (select 1 from exam.course_result where published_at is null) then raise exception 'FAIL C2: college principal reads unpublished results'; end if;
  if exists (select 1 from exam.exam_script) then raise exception 'FAIL C3: college principal reads scripts'; end if;
  reset role;
  select count(*) into n from exam.course_result where school_id = 11 and published_at is not null;
  set local role authenticated;
  perform pg_temp.as_user(u_pr);
  if (select count(*) from exam.course_result where school_id = 11 and published_at is not null) <> n then raise exception 'FAIL C4: college principal misses published results'; end if;
  perform pg_temp.as_user(u_coe);
  insert into exam.exam_room (school_id, name, capacity) values (11, 'QA1004 room by CoE', 30) returning id into v_sess;
  if v_sess is null then raise exception 'FAIL C5: the CoE could not add a room'; end if;
  perform pg_temp.as_user(u_sof);
  insert into exam.exam_room (school_id, name, capacity) values (1, 'QA1004 school room', 30);

  -- D. the exam-cell account: needs an official domain; created by the office; then it is the exam cell
  reset role;
  v_acc := core.account_of_school(11);
  select domain into v_dom from core.official_domain where account_id = v_acc limit 1;
  if v_dom is null then v_dom := 'qa1004-meridian.example.org'; insert into core.official_domain (account_id, domain) values (v_acc, v_dom); end if;
  set local role authenticated;
  perform pg_temp.as_user(u_t);
  if public.exam_cell_account_create('examcell@' || v_dom) ? 'ok' then raise exception 'FAIL D1: a teacher made the exam-cell login'; end if;
  perform pg_temp.as_user(u_of);
  j := public.exam_cell_account_create('qa1004-examcell@gmail.com');
  if not (j ? 'error') then raise exception 'FAIL D2: a personal email was accepted: %', j; end if;
  j := public.exam_cell_account_create('qa1004-examcell@' || v_dom);
  if not (j ? 'ok') then raise exception 'FAIL D3: the office could not make the exam-cell login: %', j; end if;
  if (public.exam_cell_account_create('qa1004-examcell@' || v_dom)->>'staff_id')::bigint <> (j->>'staff_id')::bigint then raise exception 'FAIL D4: not idempotent'; end if;
  if jsonb_array_length(public.exam_cell_account_info()->'accounts') < 1 then raise exception 'FAIL D5: account not listed'; end if;
  reset role;
  insert into auth.users (id, email, aud, role) values (u_ma, 'qa1004-examcell@' || v_dom, 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u_ma, 'staff', 'Exam Cell', 11, (j->>'staff_id')::bigint);
  set local role authenticated;
  perform pg_temp.as_user(u_ma);
  if not (app.is_exams() and app.can_publish_results()) then raise exception 'FAIL D6: the exam-cell login is not the exam cell'; end if;
  if public.exam_cell_overview() is null then raise exception 'FAIL D7: the exam-cell login has no overview'; end if;
  -- a school has no exam-cell login
  perform pg_temp.as_user(u_sof);
  if public.exam_cell_account_create('examcell@' || v_dom) ? 'ok' then raise exception 'FAIL D8: a school made an exam-cell login'; end if;
  reset role;
  raise notice 'test-1004: PASS';
end $$;
rollback;
