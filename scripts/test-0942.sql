-- Self-test for 0942 (who runs our exams) on Meridian (11, a college), Westbridge North (14) and Greenfield (8, a school). Rolled back.
--  * every institution starts as 'own' (except the QA group's affiliated test college); nothing is refused in 'own';
--  * 'university': our own semester result and our own revaluation decision are refused; an import is accepted;
--    a revaluation is sent to the university and closed with its answer;
--  * 'mixed': only the programmes marked as university-examined are refused;
--  * only graduation admins change it; a school can't; the menu facts carry the mode.
begin;
do $t$ declare cu uuid := gen_random_uuid(); wu uuid := gen_random_uuid(); gu uuid := gen_random_uuid();
  v_c bigint; v_w bigint; v_g bigint; v_year bigint; v_sem bigint; v_prog bigint; v_other bigint; v_st bigint; v_st2 bigint; v_course bigint; v_res bigint; v_req bigint;
  n int; ok boolean; j jsonb;
begin
  if exists (select 1 from public.school where exam_mode <> 'own' and slug <> 'qa-vcc-jaipur') then raise exception 'FAIL 0942 A1: an institution changed mode'; end if;
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select id into v_sem from public.semester where academic_year_id = v_year and kind = 'odd';
  -- two students of two different programmes at Meridian this year
  select e.student_id, c.programme_id into v_st, v_prog from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
   where e.academic_year_id = v_year and c.programme_id is not null order by e.student_id limit 1;
  select e.student_id, c.programme_id into v_st2, v_other from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
   where e.academic_year_id = v_year and c.programme_id is not null and c.programme_id <> v_prog order by e.student_id limit 1;
  if v_st is null or v_st2 is null or v_sem is null then raise exception 'SETUP Meridian has no students in two programmes'; end if;
  delete from exam.semester_result where semester_id = v_sem and student_id in (v_st, v_st2);
  insert into acad.course (school_id, code, name, kind, credits) values (11, 'QXM1', 'QA Exam Mode Course', 'core', 4) returning id into v_course;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, grade, point, passed, counts, kind, published_at)
  values (11, v_sem, v_st, v_course, 1, 4, 30, 40, 20, 60, 'F', 0, false, true, 'regular', now()) returning id into v_res;

  insert into auth.users (id, email, aud, role) values (cu, 'qa-xm-c@example.com', 'authenticated', 'authenticated'), (wu, 'qa-xm-w@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-xm-g@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA XM CoE', 'qa-xm-c@example.com', 'support') returning id into v_c;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA XM Westbridge', 'qa-xm-w@example.com', 'office') returning id into v_w;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA XM School', 'qa-xm-g@example.com', 'office') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (cu, 'staff', 'QA XM CoE', 11, v_c), (wu, 'staff', 'QA XM Westbridge', 14, v_w), (gu, 'staff', 'QA XM School', 8, v_g);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
  select 11, v_c, t.id, current_date - 1 from public.position_title t where t.access_type = 'exams_head' and t.school_id = 11 limit 1;
  if not found then raise exception 'SETUP no exams head title at Meridian'; end if;
  insert into exam.reval_request (school_id, result_id, student_id, kind, status, course_id, semester_id) values (11, v_res, v_st, 'revaluation', 'requested', v_course, v_sem) returning id into v_req;

  -- own: our result goes through
  insert into exam.semester_result (school_id, semester_id, student_id, credits_registered, credits_earned, sgpa, backlogs, published_as) values (11, v_sem, v_st, 4, 0, 0, 1, 'Controller of Examinations');
  delete from exam.semester_result where semester_id = v_sem and student_id = v_st;

  -- the Controller of Examinations switches to 'university'
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.exam_mode_info() ->> 'mode') <> 'own' or not (public.exam_mode_info() ->> 'can_edit')::boolean then raise exception 'FAIL 0942 B1: %', public.exam_mode_info(); end if;
  perform public.set_exam_mode('university');
  if (public.my_menu_facts() ->> 'exam_mode') <> 'university' then raise exception 'FAIL 0942 B2: menu facts'; end if;
  if not public.section_exams_by_university((select section_id from public.student_enrollment where student_id = v_st and academic_year_id = v_year)) then raise exception 'FAIL 0942 B3: section'; end if;
  ok := false; begin perform public.set_exam_mode('sometimes'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0942 B4: a wrong mode accepted'; end if;
  -- our revaluation decision is refused; sent on, then closed with the university's answer
  ok := false; begin perform public.decide_revaluation(v_req, 45, 'ours'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0942 B5: we decided a revaluation the university runs'; end if;
  if public.forward_revaluations(array[v_req]) <> 1 then raise exception 'FAIL 0942 B6: not forwarded'; end if;
  reset role;
  -- the university's revised result is imported (as the import writes it), then the request is closed
  update exam.course_result set ese = 40, grade = 'B', point = 6, passed = true where id = v_res;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.close_forwarded_revaluation(v_req, true, null);
  reset role;
  if (select status || '/' || new_grade from exam.reval_request where id = v_req) <> 'revised/B' then raise exception 'FAIL 0942 B7: % ', (select status || '/' || new_grade from exam.reval_request where id = v_req); end if;
  -- our own semester result refused, the import accepted
  ok := false; begin insert into exam.semester_result (school_id, semester_id, student_id, credits_registered, credits_earned, sgpa, backlogs, published_as) values (11, v_sem, v_st, 4, 4, 6, 0, 'Controller of Examinations'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0942 C1: our result published in university mode'; end if;
  insert into exam.semester_result (school_id, semester_id, student_id, credits_registered, credits_earned, sgpa, backlogs, published_as) values (11, v_sem, v_st, 0, 0, null, 0, 'Imported from the university');
  delete from exam.semester_result where semester_id = v_sem and student_id = v_st;

  -- mixed: only the marked programme
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_exam_mode('mixed');
  perform public.set_programme_exams_by_university(v_prog, true);
  j := public.exam_mode_info();
  if (j -> 'university_programmes') <> jsonb_build_array(v_prog) then raise exception 'FAIL 0942 D1: %', j; end if;
  reset role;
  ok := false; begin insert into exam.semester_result (school_id, semester_id, student_id, credits_registered, credits_earned, sgpa, backlogs, published_as) values (11, v_sem, v_st, 4, 4, 6, 0, 'Controller of Examinations'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0942 D2: the university programme was published by us'; end if;
  insert into exam.semester_result (school_id, semester_id, student_id, credits_registered, credits_earned, sgpa, backlogs, published_as) values (11, v_sem, v_st2, 4, 4, 6, 0, 'Controller of Examinations');

  -- another campus and a school can't change Meridian's or their own
  perform set_config('request.jwt.claims', json_build_object('sub', wu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_programme_exams_by_university(v_prog, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0942 E1: another campus changed a Meridian programme'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_exam_mode('university'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0942 E2: a school set an exam mode'; end if;
  if public.exam_mode_info() is not null then raise exception 'FAIL 0942 E3: a school got exam mode info'; end if;
  reset role;
  if (select exam_mode from public.school where id = 8) <> 'own' then raise exception 'FAIL 0942 E4: school changed'; end if;
  if has_function_privilege('authenticated', 'app.university_runs_exams(bigint,bigint)', 'execute') or has_function_privilege('authenticated', 'app.exam_mode_result_guard()', 'execute')
     or has_function_privilege('authenticated', 'app.programme_in_semester(bigint,bigint)', 'execute') or has_function_privilege('anon', 'public.set_exam_mode(text)', 'execute') then
    raise exception 'FAIL 0942 F1: internal function open'; end if;
  raise notice 'test-0942 OK';
end $t$;
rollback;
