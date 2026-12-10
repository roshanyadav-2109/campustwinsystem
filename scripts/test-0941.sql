-- Self-test for 0941 (promotion rules) on Westbridge North (14, a university campus), Meridian (11) and Greenfield (8, a school). Rolled back.
--  * a rule (12 credits, at most 1 backlog) proposes promote / ATKT / year back from results;
--  * a student short of the rule but with a revaluation or supplementary pending is provisional;
--  * nothing moves until confirmed; confirm moves to next year's class (same section letter), year back = same class again (retained);
--  * a revaluation that passes the course clears a provisional student by itself; a supplementary that still fails flags them
--    for review (they are not moved back by themselves); the reviewer sets year back and confirms that one student again;
--  * the time limit warns; students see their own outcome; only graduation admins write; another campus and a school can't.
begin;
do $t$ declare ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); su uuid := gen_random_uuid();
  v_o bigint; v_m bigint; v_g bigint; v_prog bigint; v_y1 bigint; v_y2 bigint; v_sec1 bigint; v_sec2 bigint; v_from bigint; v_to bigint; v_s1 bigint; v_s2 bigint;
  c1 bigint; c2 bigint; c3 bigint; c4 bigint; v_run bigint; v_sess bigint; v_res bigint;
  s bigint[] := '{}'; v bigint; i int; rec record; n int; ok boolean;
begin
  select id into v_from from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_from and kind = 'odd';
  select id into v_s2 from public.semester where academic_year_id = v_from and kind = 'even';
  if v_s1 is null or v_s2 is null then raise exception 'SETUP no semesters at 14'; end if;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current)
  select 14, 'QA next year', start_date + interval '1 year', end_date + interval '1 year', false from public.academic_year where id = v_from returning id into v_to;
  insert into public.programme (school_id, code, name, years, semesters, eval_scheme_id) values (14, 'QPRM', 'QA Promotion Programme', 2, 4, (select eval_scheme_id from public.programme where id = 1)) returning id into v_prog;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QPC1', 'QA P Core 1', 'core', 4) returning id into c1;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QPC2', 'QA P Core 2', 'core', 4) returning id into c2;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QPC3', 'QA P Core 3', 'core', 4) returning id into c3;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QPC4', 'QA P Core 4', 'core', 4) returning id into c4;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1), (14, v_prog, c2, 1), (14, v_prog, c3, 2), (14, v_prog, c4, 2);
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Prom Year 1', 93, 'senior', v_prog, 1) returning id into v_y1;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Prom Year 2', 94, 'senior', v_prog, 2) returning id into v_y2;
  insert into public.section (school_id, class_id, name) values (14, v_y1, 'Q') returning id into v_sec1;
  insert into public.section (school_id, class_id, name) values (14, v_y2, 'P'), (14, v_y2, 'Q');
  select id into v_sec2 from public.section where class_id = v_y2 and name = 'Q';
  -- A all passed, B one backlog, C two backlogs, D two backlogs + revaluation pending, E two backlogs + supplementary pending
  for i in 1..5 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'QP-' || i, 'QA Prom ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_from, v_sec1, i, 'active');
    s := s || v;
  end loop;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  select 14, x.sem, s[x.k], x.c, 1, 4, case when x.pass then 'A' else 'F' end, case when x.pass then 8 else 0 end, x.pass, true, 'regular', now() from (values
    (1, c1, v_s1, true), (1, c2, v_s1, true), (1, c3, v_s2, true), (1, c4, v_s2, true),
    (2, c1, v_s1, true), (2, c2, v_s1, true), (2, c3, v_s2, true), (2, c4, v_s2, false),
    (3, c1, v_s1, true), (3, c2, v_s1, true), (3, c3, v_s2, false), (3, c4, v_s2, false),
    (4, c1, v_s1, true), (4, c2, v_s1, true), (4, c3, v_s2, false), (4, c4, v_s2, false),
    (5, c1, v_s1, true), (5, c2, v_s1, true), (5, c3, v_s2, false), (5, c4, v_s2, false)) x(k, c, sem, pass);
  select id into v_res from exam.course_result where student_id = s[4] and course_id = c3;
  insert into exam.reval_request (school_id, result_id, student_id, kind, status, course_id, semester_id) values (14, v_res, s[4], 'revaluation', 'requested', c3, v_s2);
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind) values (14, v_from, 'QA supplementary', 1, (select assessment_type_id from exam.exam_session where school_id = 14 limit 1), 'supplementary') returning id into v_sess;
  insert into exam.supp_registration (school_id, session_id, student_id, course_id, semester_id, attempt, ese_max, status) values (14, v_sess, s[5], c3, v_s2, 2, 60, 'registered');

  insert into auth.users (id, email, aud, role) values (ou, 'qa-prom-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-prom-m@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-prom-g@example.com', 'authenticated', 'authenticated'), (su, 'qa-prom-s@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Prom Office', 'qa-prom-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Prom Meridian', 'qa-prom-m@example.com', 'office') returning id into v_m;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Prom School', 'qa-prom-g@example.com', 'office') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Prom Office', 14, v_o), (mu, 'staff', 'QA Prom Meridian', 11, v_m), (gu, 'staff', 'QA Prom School', 8, v_g);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Prom A', 14, s[1]);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_promotion_rule(v_prog, 1, 12, 1, null);
  ok := false; begin perform public.save_promotion_rule(v_prog, 1, 12, 1, 2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0941 A1: must-clear year later than the year accepted'; end if;
  perform public.save_time_limit(v_prog, 1, 36);
  v_run := public.propose_promotion(v_y1, v_from, v_to);
  select count(*) into n from public.promotion_run_rows(v_run); if n <> 5 then raise exception 'FAIL 0941 A2: % rows', n; end if;
  for rec in select * from public.promotion_run_rows(v_run) loop
    ok := rec.outcome = (case rec.admission_no when 'QP-1' then 'promote' when 'QP-2' then 'atkt' when 'QP-3' then 'year_back' else 'provisional' end);
    if not ok then
      raise exception 'FAIL 0941 A3: % proposed % (%)', rec.admission_no, rec.outcome, rec.reasons; end if;
    if rec.time_flag = 'ok' then raise exception 'FAIL 0941 A4: no time-limit warning for %', rec.admission_no; end if;
  end loop;
  select * into rec from public.promotion_run_rows(v_run) where admission_no = 'QP-3';
  if rec.credits <> 8 or rec.backlogs <> 2 or not ('Credits 8.0, needs 12.0' = any(rec.reasons)) or not ('2 backlogs, at most 1 allowed' = any(rec.reasons)) then raise exception 'FAIL 0941 A5: %', rec.reasons; end if;
  select * into rec from public.promotion_run_rows(v_run) where admission_no = 'QP-4';
  if rec.pending <> array['Revaluation pending'] then raise exception 'FAIL 0941 A6: %', rec.pending; end if;
  select * into rec from public.promotion_run_rows(v_run) where admission_no = 'QP-5';
  if rec.pending <> array['Supplementary result pending'] then raise exception 'FAIL 0941 A7: %', rec.pending; end if;
  -- nothing moved yet
  if exists (select 1 from public.student_enrollment where academic_year_id = v_to and student_id = any(s)) then raise exception 'FAIL 0941 A8: moved before confirming'; end if;

  -- the reviewer keeps C back with a note, then confirms
  perform public.set_promotion_outcome(v_run, array[s[3]], 'year_back', 'Two papers failed');
  n := public.confirm_promotion(v_run);
  if n <> 5 then raise exception 'FAIL 0941 B1: % moved', n; end if;
  if (select section_id from public.student_enrollment where student_id = s[1] and academic_year_id = v_to) <> v_sec2 then raise exception 'FAIL 0941 B2: A not in year 2 section Q'; end if;
  if (select section_id from public.student_enrollment where student_id = s[3] and academic_year_id = v_to) <> v_sec1 then raise exception 'FAIL 0941 B3: C not kept in year 1'; end if;
  if (select outcome from acad.promotion where student_id = s[3] and to_year_id = v_to) <> 'retained' or (select outcome from acad.promotion where student_id = s[2] and to_year_id = v_to) <> 'promoted' then
    raise exception 'FAIL 0941 B4: promotion record'; end if;
  if (select section_id from public.student_enrollment where student_id = s[4] and academic_year_id = v_to) <> v_sec2 then raise exception 'FAIL 0941 B5: provisional D did not move up'; end if;
  ok := false; begin perform public.propose_promotion(v_y1, v_from, v_to); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0941 B6: a confirmed run was proposed again'; end if;
  reset role;

  -- revaluation passes D's course: D clears by itself (ATKT: one backlog left, 12 credits)
  update exam.course_result set grade = 'B', point = 6, passed = true where id = v_res;
  update exam.reval_request set status = 'revised' where result_id = v_res;
  select * into rec from acad.promotion_proposal where run_id = v_run and student_id = s[4];
  if rec.outcome <> 'atkt' or rec.recheck <> 'cleared' or rec.credits <> 12 or rec.backlogs <> 1 then raise exception 'FAIL 0941 C1: % % % %', rec.outcome, rec.recheck, rec.credits, rec.backlogs; end if;
  -- E's supplementary is published as a fail: flagged for review, still provisional, still in year 2
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  values (14, v_s2, s[5], c3, 2, 4, 'F', 0, false, true, 'supplementary', now());
  update exam.supp_registration set status = 'published' where student_id = s[5];
  select * into rec from acad.promotion_proposal where run_id = v_run and student_id = s[5];
  if rec.outcome <> 'provisional' or rec.recheck <> 'now_fails' then raise exception 'FAIL 0941 C2: % %', rec.outcome, rec.recheck; end if;
  if (select section_id from public.student_enrollment where student_id = s[5] and academic_year_id = v_to) <> v_sec2 then raise exception 'FAIL 0941 C3: E moved back without review'; end if;

  -- the reviewer sends E back a year and confirms E alone
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_promotion_outcome(v_run, array[s[5]], 'year_back', 'Supplementary failed');
  n := public.confirm_promotion(v_run, array[s[5]]);
  if n <> 1 or (select section_id from public.student_enrollment where student_id = s[5] and academic_year_id = v_to) <> v_sec1
     or (select outcome from acad.promotion where student_id = s[5] and to_year_id = v_to) <> 'retained' then raise exception 'FAIL 0941 C4: E not moved back (%)', n; end if;
  if public.recheck_promotion(v_run) <> 0 then raise exception 'FAIL 0941 C5: recheck found provisional students'; end if;
  reset role;

  -- the student sees their own outcome only
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into rec from public.my_promotion_outcome(s[1]);
  if rec.outcome <> 'promote' or rec.class_name <> 'QA Prom Year 2' then raise exception 'FAIL 0941 D1: % %', rec.outcome, rec.class_name; end if;
  select count(*) into n from public.my_promotion_outcome(s[3]); if n <> 0 then raise exception 'FAIL 0941 D2: a student read another student''s outcome'; end if;
  select count(*) into n from acad.promotion_proposal; if n <> 1 then raise exception 'FAIL 0941 D3: student sees % proposals', n; end if;
  ok := false; begin perform public.set_promotion_outcome(v_run, array[s[1]], 'year_back'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0941 D4: a student changed an outcome'; end if;
  reset role;
  -- another campus and a school
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.promotion_run_rows(v_run); if n <> 0 then raise exception 'FAIL 0941 E1: another campus reads the run'; end if;
  ok := false; begin perform public.confirm_promotion(v_run); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0941 E2: another campus confirmed'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.save_promotion_rule(v_prog, 1, 1, 1, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0941 E3: a school set a promotion rule'; end if;
  reset role;
  if has_function_privilege('authenticated', 'app.promotion_standing(bigint[],bigint)', 'execute') or has_function_privilege('authenticated', 'app.promotion_recheck(bigint[])', 'execute')
     or has_function_privilege('authenticated', 'app.promotion_results_changed()', 'execute') or has_function_privilege('anon', 'public.confirm_promotion(bigint,bigint[])', 'execute') then
    raise exception 'FAIL 0941 F1: internal function open'; end if;
  raise notice 'test-0941 OK';
end $t$;
rollback;
