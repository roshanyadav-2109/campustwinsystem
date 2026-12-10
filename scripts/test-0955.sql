-- Self-test for 0955 (bridge courses: which category they fill, and whether they are in the semester SGPA) on Westbridge
-- North (14, a university campus) and Meridian (11). Rolled back.
--  * default: no category, in the SGPA (as before 0955);
--  * a category chosen: the bridge credits go into it (course-type or open elective), the total follows "count towards credits";
--    a MOOC category or another programme's category is refused; 0943's three-value save keeps the new two;
--  * "not in SGPA": the stored SGPA leaves the bridge course out, for results already there and for imported results;
--    back to yes, removing the bridge course, or making the student regular restores the ordinary SGPA;
--  * a regular student with the same course is untouched; another campus can't change it; the helpers are closed.
begin;
do $t$ declare ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  v_o bigint; v_m bigint; v_prog bigint; v_prog2 bigint; v_cls bigint; v_sec bigint; v_year bigint; v_s1 bigint; v_s2 bigint; v_batch bigint;
  c1 bigint; c2 bigint; c3 bigint; c4 bigint; c5 bigint; b1 bigint; b2 bigint; g_core bigint; g_open bigint; g_mooc bigint; g_other bigint;
  v_sr bigint; v_sr_r bigint; s bigint[] := '{}'; v bigint; i int; rec record; ok boolean; j jsonb; n int;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  select id into v_s2 from public.semester where academic_year_id = v_year and kind = 'even';
  if v_s1 is null or v_s2 is null then raise exception 'SETUP no semesters at 14'; end if;
  insert into public.programme (school_id, code, name, years, semesters, eval_scheme_id) values (14, 'QB55', 'QA Bridge 948', 2, 4, (select eval_scheme_id from public.programme where id = 1)) returning id into v_prog;
  insert into public.programme (school_id, code, name, years, semesters) values (14, 'QB55X', 'QA Bridge 948 other', 2, 4) returning id into v_prog2;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'Q55C1', 'QA 955 Core 1', 'core', 4) returning id into c1;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'Q55C2', 'QA 955 Core 2', 'core', 4) returning id into c2;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'Q55C3', 'QA 955 Core 3', 'core', 4) returning id into c3;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'Q55C4', 'QA 955 Core 4', 'core', 4) returning id into c4;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'Q55C5', 'QA 955 Core 5', 'core', 4) returning id into c5;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'Q55B1', 'QA 955 Bridge Maths', 'core', 2) returning id into b1;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'Q55B2', 'QA 955 Bridge Physics', 'core', 2) returning id into b2;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1), (14, v_prog, c2, 2), (14, v_prog, c3, 3), (14, v_prog, c4, 3), (14, v_prog, c5, 4);
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA 955 Year 2', 96, 'senior', v_prog, 2) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'Q') returning id into v_sec;
  -- L lateral entrant (semester 3): C3, C4 at 8, bridge B1 at 10 in semester s1. R regular with the same results.
  for i in 1..2 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'Q55-' || i, 'QA 955 ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  select 14, v_s1, s[x.k], x.c, 1, x.cr, x.g, x.p, true, true, 'regular', now() - interval '1 day' from (values
    (1, c3, 4, 'A', 8), (1, c4, 4, 'A', 8), (1, b1, 2, 'O', 10),
    (2, c3, 4, 'A', 8), (2, c4, 4, 'A', 8), (2, b1, 2, 'O', 10)) x(k, c, cr, g, p);
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs)
  values (14, v_s1, s[1], 3, 10, 10, 8.4, 8.4, 0) returning id into v_sr;
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs)
  values (14, v_s1, s[2], 3, 10, 10, 8.4, 8.4, 0) returning id into v_sr_r;

  insert into auth.users (id, email, aud, role) values (ou, 'qa-955-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-955-m@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA 955 Office', 'qa-955-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 955 Meridian', 'qa-955-m@example.com', 'office') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA 955 Office', 14, v_o), (mu, 'staff', 'QA 955 Meridian', 11, v_m);
  -- the office also holds the Controller of Examinations post (imports results)
  insert into public.staff_position (school_id, staff_id, title_id) select 14, v_o, id from public.position_title where school_id = 14 and access_type = 'exams_head' limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into acad.graduation_rule (programme_id, degree_title, total_credits, min_cgpa, no_backlogs, core_mandatory) values (v_prog, 'QA 955 Degree', 16, 5, true, false);
  insert into acad.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Core', 'kinds', '{core}', 16) returning id into g_core;
  insert into acad.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Open', 'open', '{}', 0) returning id into g_open;
  insert into acad.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'MOOC', 'mooc', '{}', 0) returning id into g_mooc;
  insert into acad.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog2, 'Core', 'kinds', '{core}', 0) returning id into g_other;
  insert into acad.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, 'QA 955 batch') returning id into v_batch;
  j := public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'Q55-1', 'kind', 'lateral', 'entry_semester', 3)));
  perform public.set_bridge_course(v_prog, b1, true);
  perform public.set_bridge_course(v_prog, b2, true);

  -- 1. default: no category, in the SGPA (the stored 8.4 stays)
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Core') <> 16
     or (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Open') <> 0 then
    raise exception 'FAIL 0955 A1: default categories %', rec.categories; end if;
  if (select sgpa from exam.semester_result where id = v_sr) <> 8.4 then raise exception 'FAIL 0955 A2: default SGPA %', (select sgpa from exam.semester_result where id = v_sr); end if;

  -- 2. fills Core: Core 18, the total stays 16 (not counted towards credits)
  perform public.save_bridge_setting(v_prog, false, false, g_core, true);
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Core') <> 18 or rec.credits_earned <> 16 then
    raise exception 'FAIL 0955 B1: fill core % %', rec.categories, rec.credits_earned; end if;
  -- fills Open, and counts towards credits: Open 2, Core 16, total 18
  perform public.save_bridge_setting(v_prog, true, false, g_open, true);
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Open') <> 2
     or (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Core') <> 16 or rec.credits_earned <> 18 then
    raise exception 'FAIL 0955 B2: fill open % %', rec.categories, rec.credits_earned; end if;
  -- the regular student: B1 is an ordinary course outside the programme for them (Core 8, Open 2), whatever the setting
  select * into rec from public.degree_audit(v_batch) where student_id = s[2];
  if (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Core') <> 8
     or (select (c ->> 'earned')::numeric from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Open') <> 2 then raise exception 'FAIL 0955 B3: regular %', rec.categories; end if;
  -- a MOOC category, or another programme's, is refused
  ok := false; begin perform public.save_bridge_setting(v_prog, true, false, g_mooc, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0955 B4: a MOOC category was accepted'; end if;
  ok := false; begin perform public.save_bridge_setting(v_prog, true, false, g_other, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0955 B5: another programme''s category was accepted'; end if;
  -- 0943's save leaves the category and SGPA settings alone
  perform public.save_bridge_setting(v_prog, false, false);
  if (select fill_category_id from acad.bridge_setting where programme_id = v_prog) is distinct from g_open
     or not (select in_sgpa from acad.bridge_setting where programme_id = v_prog) then raise exception 'FAIL 0955 B6: three-value save changed the new settings'; end if;

  -- 3. not in SGPA: the stored line leaves B1 out (8), the regular student keeps 8.4
  perform public.save_bridge_setting(v_prog, false, false, null, false);
  if (select sgpa from exam.semester_result where id = v_sr) <> 8 then raise exception 'FAIL 0955 C1: SGPA without bridge %', (select sgpa from exam.semester_result where id = v_sr); end if;
  if (select sgpa from exam.semester_result where id = v_sr_r) <> 8.4 then raise exception 'FAIL 0955 C2: regular SGPA changed'; end if;
  -- an imported semester (results publishing path): C5 at 8, B2 at 10 -> SGPA 8 without the bridge course
  n := public.import_university_results(v_s2, jsonb_build_array(
         jsonb_build_object('admission_no', 'Q55-1', 'course_code', 'Q55C5', 'grade', 'A', 'point', 8, 'passed', true),
         jsonb_build_object('admission_no', 'Q55-1', 'course_code', 'Q55B2', 'grade', 'O', 'point', 10, 'passed', true)), 'regular');
  if n <> 2 then raise exception 'FAIL 0955 C3: imported %', n; end if;
  select * into rec from exam.semester_result where student_id = s[1] and semester_id = v_s2;
  if rec.sgpa <> 8 or rec.credits_registered <> 6 then raise exception 'FAIL 0955 C4: imported line SGPA % credits %', rec.sgpa, rec.credits_registered; end if;
  -- back to yes: both semesters as before (8.4 and (32+20)/6 = 8.67)
  perform public.save_bridge_setting(v_prog, false, false, null, true);
  if (select sgpa from exam.semester_result where id = v_sr) <> 8.4 or (select sgpa from exam.semester_result where student_id = s[1] and semester_id = v_s2) <> 8.67 then
    raise exception 'FAIL 0955 C5: back to yes % %', (select sgpa from exam.semester_result where id = v_sr), (select sgpa from exam.semester_result where student_id = s[1] and semester_id = v_s2); end if;
  -- no again, then B1 is no longer a bridge course: semester 1 back to 8.4, semester 2 stays 8
  perform public.save_bridge_setting(v_prog, false, false, null, false);
  perform public.set_bridge_course(v_prog, b1, false);
  if (select sgpa from exam.semester_result where id = v_sr) <> 8.4 or (select sgpa from exam.semester_result where student_id = s[1] and semester_id = v_s2) <> 8 then
    raise exception 'FAIL 0955 D1: bridge removed % %', (select sgpa from exam.semester_result where id = v_sr), (select sgpa from exam.semester_result where student_id = s[1] and semester_id = v_s2); end if;
  -- made regular: every semester ordinary again
  perform public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'Q55-1', 'kind', 'regular')));
  if (select sgpa from exam.semester_result where student_id = s[1] and semester_id = v_s2) <> 8.67 then raise exception 'FAIL 0955 D2: made regular %', (select sgpa from exam.semester_result where student_id = s[1] and semester_id = v_s2); end if;
  -- lateral again: bridge semester 2 loses B2 again
  perform public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'Q55-1', 'kind', 'lateral', 'entry_semester', 3)));
  if (select sgpa from exam.semester_result where student_id = s[1] and semester_id = v_s2) <> 8 then raise exception 'FAIL 0955 D3: lateral again'; end if;
  -- no direct writes
  ok := false; begin update acad.bridge_setting set in_sgpa = true where programme_id = v_prog; get diagnostics i = row_count; ok := i = 0; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0955 E1: a direct update went through'; end if;
  reset role;

  -- another campus can't
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.save_bridge_setting(v_prog, true, true, null, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0955 F1: another campus changed the setting'; end if;
  reset role;
  if (select in_sgpa from acad.bridge_setting where programme_id = v_prog) then raise exception 'FAIL 0955 F2: changed by another campus'; end if;
  if has_function_privilege('authenticated', 'app.bridge_rows_full(bigint[])', 'execute') or has_function_privilege('authenticated', 'app.bridge_sgpa(bigint[])', 'execute')
     or has_function_privilege('authenticated', 'app.plain_sgpa(bigint[],bigint)', 'execute') or has_function_privilege('authenticated', 'public.refresh_cgpa(bigint[])', 'execute')
     or has_function_privilege('anon', 'public.save_bridge_setting(bigint,boolean,boolean,bigint,boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.save_bridge_setting(bigint,boolean,boolean,bigint,boolean)', 'execute') then
    raise exception 'FAIL 0955 G1: function privileges'; end if;
  raise notice 'test-0955 OK';
end $t$;
rollback;
