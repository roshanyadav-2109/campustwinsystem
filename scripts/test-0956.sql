-- Self-test for 0956 (NEP tracks, optional per programme) on Westbridge North (14, a university campus) and Meridian (11). Rolled back.
--  * nothing switched on: the audit and the student's NEP picture are as before;
--  * honours on: no approval = not eligible; a 3-year programme can't switch honours on;
--  * minor: offered from another department only; the student applies, their HoD approves (another HoD can't); the minor's
--    courses don't count as open electives; met = "with Minor in" on the title;
--  * honours with research: CGPA after semester 6 gate (refused below), office approves, research project credits checked,
--    the research title; honours for the lower CGPA student, approved by the HoD;
--  * exit: refused while the exit course is not passed; pending exit shows on promotion; the office approves: award record,
--    student off the rolls; re-entry: wrong year refused, too late refused, then back into year 2 of the next year;
--  * promotion: a year-3 student without honours approval is told; staff can't apply; reject needs a reason; another campus
--    can't change settings; tables can't be written directly; helpers are closed.
begin;
do $t$ declare ou uuid := gen_random_uuid(); hu uuid := gen_random_uuid(); h2u uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  v_o bigint; v_h bigint; v_h2 bigint; v_m bigint; v_d1 bigint; v_d2 bigint; v_prog bigint; v_prog3 bigint; v_year bigint; v_next bigint; v_s1 bigint; v_lvl smallint;
  cls bigint[] := '{}'; sec bigint[] := '{}'; cr bigint[] := '{}'; m1 bigint; m2 bigint; pj bigint; ex1 bigint; v_minor bigint; v_minor_same bigint;
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; v_req bigint; v_award bigint; i int; rec record; ok boolean; j jsonb; v_msg text;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  if v_s1 is null then raise exception 'SETUP no semester at 14'; end if;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current)
  select 14, 'QA NEP next year', start_date + interval '1 year', end_date + interval '1 year', false from public.academic_year where id = v_year returning id into v_next;
  insert into public.department (school_id, code, name) values (14, 'QNP1', 'QA NEP Physics') returning id into v_d1;
  insert into public.department (school_id, code, name) values (14, 'QNP2', 'QA NEP Economics') returning id into v_d2;
  insert into public.programme (school_id, code, name, level, years, semesters, department_id, eval_scheme_id)
  values (14, 'QNEP', 'QA NEP BSc', 'ug', 4, 8, v_d1, (select eval_scheme_id from public.programme where id = 1)) returning id into v_prog;
  insert into public.programme (school_id, code, name, level, years, semesters) values (14, 'QNEP3', 'QA NEP 3-year', 'ug', 3, 6) returning id into v_prog3;
  for i in 1..6 loop
    insert into acad.course (school_id, code, name, kind, credits) values (14, 'QNC' || i, 'QA NEP Core ' || i, 'core', 4) returning id into rec;
    cr := cr || (select id from acad.course where school_id = 14 and code = 'QNC' || i);
    insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, cr[i], i);
  end loop;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QNM1', 'QA NEP Micro', 'core', 3) returning id into m1;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QNM2', 'QA NEP Macro', 'core', 3) returning id into m2;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QNPJ', 'QA NEP Research Project', 'project', 6) returning id into pj;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QNEX', 'QA NEP Summer Internship', 'sec', 2) returning id into ex1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, pj, 8);
  select coalesce(max(level), 0) into v_lvl from public.class where school_id = 14;
  for i in 1..4 loop
    insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA NEP Year ' || i, v_lvl + i, 'senior', v_prog, i) returning id into rec;
    cls := cls || (select id from public.class where school_id = 14 and name = 'QA NEP Year ' || i);
    insert into public.section (school_id, class_id, name) values (14, cls[i], 'N');
    sec := sec || (select id from public.section where class_id = cls[i]);
  end loop;
  -- S1, S2 in year 4 (CGPA 8 and 7 after semester 6), S3 in year 1, S4 in year 3
  insert into public.student (school_id, admission_no, full_name, status) values (14, 'QN-1', 'QA NEP A', 'active') returning id into s1;
  insert into public.student (school_id, admission_no, full_name, status) values (14, 'QN-2', 'QA NEP B', 'active') returning id into s2;
  insert into public.student (school_id, admission_no, full_name, status) values (14, 'QN-3', 'QA NEP C', 'active') returning id into s3;
  insert into public.student (school_id, admission_no, full_name, status) values (14, 'QN-4', 'QA NEP D', 'active') returning id into s4;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
  values (14, s1, v_year, sec[4], 1, 'active'), (14, s2, v_year, sec[4], 2, 'active'), (14, s3, v_year, sec[1], 1, 'active'), (14, s4, v_year, sec[3], 1, 'active');
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  select 14, v_s1, x.s, cr[x.k], 1, 4, 'A', x.p, true, true, 'regular', now() from (select s1 s, k, 8 p from generate_series(1, 6) k union all select s2, k, 7 from generate_series(1, 6) k
    union all select s4, k, 8 from generate_series(1, 4) k) x;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  values (14, v_s1, s3, cr[1], 1, 4, 'A', 8, true, true, 'regular', now());
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs)
  values (14, v_s1, s1, 6, 4, 4, 8, 8, 0), (14, v_s1, s2, 6, 4, 4, 7, 7, 0);

  insert into auth.users (id, email, aud, role) values (ou, 'qa-nep-o@example.com', 'authenticated', 'authenticated'), (hu, 'qa-nep-h@example.com', 'authenticated', 'authenticated'),
    (h2u, 'qa-nep-h2@example.com', 'authenticated', 'authenticated'), (mu, 'qa-nep-m@example.com', 'authenticated', 'authenticated'),
    (u1, 'qa-nep-s1@example.com', 'authenticated', 'authenticated'), (u2, 'qa-nep-s2@example.com', 'authenticated', 'authenticated'), (u3, 'qa-nep-s3@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA NEP Office', 'qa-nep-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA NEP HoD', 'qa-nep-h@example.com', 'subject_teacher') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA NEP Other HoD', 'qa-nep-h2@example.com', 'subject_teacher') returning id into v_h2;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA NEP Meridian', 'qa-nep-m@example.com', 'office') returning id into v_m;
  insert into public.staff_position (school_id, staff_id, title_id, department_id) select 14, v_h, id, v_d1 from public.position_title where school_id = 14 and access_type = 'dept_head' limit 1;
  insert into public.staff_position (school_id, staff_id, title_id, department_id) select 14, v_h2, id, v_d2 from public.position_title where school_id = 14 and access_type = 'dept_head' limit 1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA NEP Office', 14, v_o), (hu, 'staff', 'QA NEP HoD', 14, v_h),
    (h2u, 'staff', 'QA NEP Other HoD', 14, v_h2), (mu, 'staff', 'QA NEP Meridian', 11, v_m);
  insert into public.profile (id, role, full_name, school_id, student_id) values (u1, 'student', 'QA NEP A', 14, s1), (u2, 'student', 'QA NEP B', 14, s2), (u3, 'student', 'QA NEP C', 14, s3);

  -- rules (office): 24 credits, an open elective category, nothing compulsory
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into acad.graduation_rule (programme_id, degree_title, total_credits, no_backlogs, core_mandatory) values (v_prog, 'QA BSc (Honours)', 24, true, false);
  insert into acad.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Open', 'open', '{}', 0);

  -- 1. nothing switched on: as before
  select * into rec from public.student_degree_audit(s1);
  if not rec.eligible or rec.degree_title <> 'QA BSc (Honours)' or rec.credits_earned <> 24 then raise exception 'FAIL 0956 A1: % % %', rec.eligible, rec.degree_title, rec.reasons; end if;
  if (public.student_nep_status(s1) ->> 'on')::boolean then raise exception 'FAIL 0956 A2: NEP on with nothing switched on'; end if;
  -- 2. switch on; a 3-year programme can't have honours
  perform public.save_nep_setting(v_prog, jsonb_build_object('minor_on', true, 'minor_credits', 6, 'minor_from_semester', 3, 'honours_on', true, 'research_on', true,
    'research_title', 'QA BSc (Honours with Research)', 'research_min_cgpa', 7.5, 'research_credits', 6, 'gate_semester', 6, 'exits_on', true, 'reentry_years', 3));
  ok := false; begin perform public.save_nep_setting(v_prog3, jsonb_build_object('honours_on', true)); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 A3: honours on a 3-year programme'; end if;
  select * into rec from public.student_degree_audit(s1);
  if rec.eligible or not ('No honours approval yet' = any(rec.reasons)) then raise exception 'FAIL 0956 A4: honours approval not asked % %', rec.eligible, rec.reasons; end if;
  -- minors: one from another department, one from the programme's own
  v_minor := public.save_nep_minor(null, 'QA Economics', v_d2, true);
  perform public.set_nep_minor_course(v_minor, m1, true); perform public.set_nep_minor_course(v_minor, m2, true);
  v_minor_same := public.save_nep_minor(null, 'QA Own Dept', v_d1, true);
  perform public.set_nep_minor_course(v_minor_same, m1, true);
  perform public.save_nep_exit_level(v_prog, 1, 'QA UG Certificate', 6, ex1);
  ok := false; begin perform public.save_nep_exit_level(v_prog, 4, 'QA too late', 1, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 A5: exit after the last year accepted'; end if;
  -- staff can't apply for a student
  ok := false; begin perform public.nep_apply('minor', v_minor); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 A6: staff applied'; end if;
  reset role;

  -- 3. minor: S1 applies; own department refused
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.nep_apply('minor', v_minor_same); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 B1: minor of the own department accepted'; end if;
  v_req := public.nep_apply('minor', v_minor, null, 'Interested in economics');
  ok := false; begin perform public.nep_apply('minor', v_minor); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 B2: a second pending minor request'; end if;
  ok := false; begin insert into acad.nep_request (school_id, student_id, kind) values (14, s1, 'exit'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 B3: a direct insert went through'; end if;
  if jsonb_array_length(public.student_nep_status(s1) -> 'minors') <> 1 then raise exception 'FAIL 0956 B4: minors offered %', public.student_nep_status(s1) -> 'minors'; end if;
  reset role;
  -- the other department's HoD can't decide it; the programme's HoD can
  perform set_config('request.jwt.claims', json_build_object('sub', h2u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.decide_nep_request(v_req, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 B5: another HoD decided'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (select r.can_decide from public.nep_requests('pending') r where r.id = v_req) then raise exception 'FAIL 0956 B6: HoD does not see it to decide'; end if;
  j := public.decide_nep_request(v_req, true, 'Approved');
  reset role;
  if (select minor_id from acad.nep_student where student_id = s1) <> v_minor then raise exception 'FAIL 0956 B7: minor not set'; end if;
  -- minor courses: 3 of 6, not open electives; then 6 of 6 -> title with the minor
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  values (14, v_s1, s1, m1, 1, 3, 'A', 8, true, true, 'regular', now());
  select * into rec from app.degree_audit_rows(array[s1]);
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Open') <> 0
     or (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'match' = 'minor') <> 3 or rec.degree_title like '%Minor%' then
    raise exception 'FAIL 0956 B8: minor half way % %', rec.categories, rec.degree_title; end if;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  values (14, v_s1, s1, m2, 1, 3, 'A', 8, true, true, 'regular', now());
  select * into rec from app.degree_audit_rows(array[s1]);
  if rec.degree_title <> 'QA BSc (Honours) with Minor in QA Economics' then raise exception 'FAIL 0956 B9: title %', rec.degree_title; end if;

  -- 4. research: S2 (CGPA 7) refused, applies for honours; S1 (8) applies for research
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.nep_apply('research'); exception when others then ok := true; get stacked diagnostics v_msg = message_text; end;
  if not ok or v_msg not like '%research needs 7.5%' then raise exception 'FAIL 0956 C1: research with CGPA 7 (%)', v_msg; end if;
  v_req := public.nep_apply('honours');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.decide_nep_request(v_req, false, ''); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 C2: rejected without a reason'; end if;
  perform public.decide_nep_request(v_req, true);
  reset role;
  select * into rec from app.degree_audit_rows(array[s2]);
  if not rec.eligible or rec.degree_title <> 'QA BSc (Honours)' then raise exception 'FAIL 0956 C3: honours student % % %', rec.eligible, rec.degree_title, rec.reasons; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  v_req := public.nep_apply('research');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.decide_nep_request(v_req, true);
  select * into rec from public.student_degree_audit(s1);
  if rec.eligible or not exists (select 1 from unnest(rec.reasons) x where x like 'Research project credits 0.0 of 6.0%')
     or rec.degree_title <> 'QA BSc (Honours with Research) with Minor in QA Economics' then raise exception 'FAIL 0956 C4: research % % %', rec.eligible, rec.reasons, rec.degree_title; end if;
  reset role;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  values (14, v_s1, s1, pj, 1, 6, 'O', 10, true, true, 'regular', now());
  select * into rec from app.degree_audit_rows(array[s1]);
  if not rec.eligible then raise exception 'FAIL 0956 C5: research done, still % ', rec.reasons; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.student_nep_status(s1);
  reset role;
  if j ->> 'qualifies' <> 'QA BSc (Honours with Research) with Minor in QA Economics' or j ->> 'track' <> 'research' then raise exception 'FAIL 0956 C6: status %', j; end if;

  -- 5. promotion: S4 in year 3 has no honours approval yet
  select * into rec from app.promotion_standing(array[s4], v_year);
  if not exists (select 1 from unnest(rec.reasons) x where x like 'No honours approval yet%') then raise exception 'FAIL 0956 D1: promotion %', rec.reasons; end if;

  -- 6. exit: S3 (year 1) can't without the exit course
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.nep_apply('exit', null, 1); exception when others then ok := true; get stacked diagnostics v_msg = message_text; end;
  if not ok or v_msg not like '%Exit course QNEX not passed%' then raise exception 'FAIL 0956 E1: exit without the course (%)', v_msg; end if;
  reset role;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  values (14, v_s1, s3, ex1, 1, 2, 'A', 8, true, true, 'regular', now());
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  v_req := public.nep_apply('exit', null, 1, 'Taking up a job');
  if (public.student_nep_status(s3) -> 'exits' -> 0 -> 'reasons') <> '[]'::jsonb then raise exception 'FAIL 0956 E2: exit option %', public.student_nep_status(s3) -> 'exits'; end if;
  reset role;
  select * into rec from app.promotion_standing(array[s3], v_year);
  if not ('Exit request pending' = any(rec.pending)) then raise exception 'FAIL 0956 E3: promotion pending %', rec.pending; end if;
  -- the HoD can't approve an exit; the office can
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.decide_nep_request(v_req, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 E4: HoD approved an exit'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.decide_nep_request(v_req, true, 'Certificate to be issued');
  v_award := (j ->> 'award')::bigint;
  reset role;
  select * into rec from acad.nep_award where id = v_award;
  if rec.title <> 'QA UG Certificate' or rec.credits <> 6 or rec.year_no <> 1 then raise exception 'FAIL 0956 E5: award %', rec; end if;
  if (select status || '/' || left_reason from public.student where id = s3) <> 'discontinued/passed_out' then raise exception 'FAIL 0956 E6: status %', (select status from public.student where id = s3); end if;

  -- 7. re-entry: wrong year refused, too late refused, then into year 2 of next year
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.nep_reenter(v_award, sec[3], v_next); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 F1: re-entry into year 3'; end if;
  reset role;
  update acad.nep_award set awarded_on = awarded_on - interval '5 years' where id = v_award;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.nep_reenter(v_award, sec[2], v_next); exception when others then ok := true; get stacked diagnostics v_msg = message_text; end;
  if not ok or v_msg not like 'Too late%' then raise exception 'FAIL 0956 F2: late re-entry (%)', v_msg; end if;
  reset role;
  update acad.nep_award set awarded_on = awarded_on + interval '5 years' where id = v_award;
  -- the student asks to come back, then the office re-admits
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  v_req := public.nep_apply('reentry', null, null, 'Back after a year');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.nep_reenter(v_award, sec[2], v_next, 'Welcome back');
  ok := false; begin perform public.nep_reenter(v_award, sec[2], v_next); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 F3: re-entered twice'; end if;
  reset role;
  if (select status from public.student where id = s3) <> 'active'
     or not exists (select 1 from public.student_enrollment e where e.student_id = s3 and e.academic_year_id = v_next and e.section_id = sec[2] and e.status = 'active')
     or (select status from acad.nep_request where id = v_req) <> 'approved' or (select reentered_at from acad.nep_award where id = v_award) is null then
    raise exception 'FAIL 0956 F4: re-entry not recorded'; end if;
  -- credits carried: the audit still counts S3's earlier results
  if (select credits_earned from app.degree_audit_rows(array[s3])) <> 6 then raise exception 'FAIL 0956 F5: credits not carried'; end if;

  -- 8. another campus can't; no direct writes; helpers closed
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.save_nep_setting(v_prog, jsonb_build_object('minor_on', false)); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 G1: another campus changed the setting'; end if;
  if exists (select 1 from acad.nep_setting where programme_id = v_prog) then raise exception 'FAIL 0956 G2: another campus reads the setting'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin update acad.nep_setting set minor_on = false where programme_id = v_prog; get diagnostics i = row_count; ok := i = 0; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0956 G3: a direct update went through'; end if;
  reset role;
  if has_function_privilege('authenticated', 'app.nep_do_exit(bigint,int,bigint,boolean)', 'execute') or has_function_privilege('authenticated', 'app.nep_place(bigint)', 'execute')
     or has_function_privilege('authenticated', 'app.nep_level_reasons(bigint,int,numeric,int)', 'execute') or has_function_privilege('authenticated', 'app.nep_gate_cgpa(bigint,int)', 'execute')
     or has_function_privilege('authenticated', 'app.nep_reentry_until(bigint)', 'execute') or has_function_privilege('authenticated', 'app.nep_approver_for(bigint)', 'execute')
     or has_function_privilege('authenticated', 'app.nep_me()', 'execute') or has_function_privilege('authenticated', 'app.nep_guard()', 'execute')
     or has_function_privilege('anon', 'public.nep_apply(text,bigint,int,text)', 'execute') or has_function_privilege('anon', 'public.decide_nep_request(bigint,boolean,text,boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.nep_apply(text,bigint,int,text)', 'execute') then
    raise exception 'FAIL 0956 H1: function privileges'; end if;
  raise notice 'test-0956 OK';
end $t$;
rollback;
