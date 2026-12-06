-- Self-test for 0209 on Greenfield (8): an exam area; a test that must be taken inside it; refused without location
-- and from far away; started inside (place, device and address kept); a linear scale with no answer key (not marked)
-- and a grid (half the rows right = half the marks); leaving the area and coming back noted; the invigilator watches
-- live, a teacher of another subject cannot; the office (examinations) sees the summary; the timeline. Rolled back.
begin;
do $$ declare tu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); iu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); ou uuid := gen_random_uuid();
  v_t bigint; v_inv bigint; v_x bigint; v_of bigint; v_sec bigint; v_sub bigint; v_year bigint; v_stu bigint; v_test bigint; v_zone bigint; j jsonb; v_att bigint; x jsonb; v_q record; r record; n int;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select a.section_id, a.subject_id into v_sec, v_sub from public.teacher_allotment a where a.school_id = 8 and a.academic_year_id = v_year and not a.is_class_teacher limit 1;
  select student_id into v_stu from public.student_enrollment where section_id = v_sec and academic_year_id = v_year and status = 'active' limit 1;
  insert into auth.users (id, email, aud, role) values (tu, 'qa-tm-t@example.com', 'authenticated', 'authenticated'), (su, 'qa-tm-s@example.com', 'authenticated', 'authenticated'),
    (iu, 'qa-tm-i@example.com', 'authenticated', 'authenticated'), (xu, 'qa-tm-x@example.com', 'authenticated', 'authenticated'), (ou, 'qa-tm-o@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Monitor Teacher', 'qa-tm-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Invigilator', 'qa-tm-i@example.com', 'subject_teacher') returning id into v_inv;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Other Teacher', 'qa-tm-x@example.com', 'subject_teacher') returning id into v_x;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office', 'qa-tm-o@example.com', 'office') returning id into v_of;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA Monitor Teacher', 8, v_t), (iu, 'staff', 'QA Invigilator', 8, v_inv), (xu, 'staff', 'QA Other Teacher', 8, v_x), (ou, 'staff', 'QA Office', 8, v_of);
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (8, v_t, v_sec, v_sub, v_year, false);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 8, v_stu);

  -- the office marks the exam area: 200 m around a point
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  v_zone := public.save_geo_zone(null, 'QA Main block', 28.6000, 77.2000, 200);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.save_geo_zone(null, 'QA teacher area', 28.6, 77.2, 200); raise exception 'FAIL a teacher made an exam area'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  v_test := public.save_test(null, jsonb_build_object('subject_id', v_sub, 'section_ids', jsonb_build_array(v_sec), 'title', 'QA Watched', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '1 day',
    'minutes', 30, 'location_mode', 'inside', 'zone_ids', jsonb_build_array(v_zone), 'show_answers', 'after_submit', 'questions', jsonb_build_array(
      jsonb_build_object('kind', 'scale', 'prompt', 'QA how hard was it', 'config', jsonb_build_object('min', 1, 'max', 5, 'low', 'easy', 'high', 'hard')),
      jsonb_build_object('kind', 'grid', 'prompt', 'QA match', 'options', jsonb_build_array('Noun', 'Verb', 'Adjective'), 'config', jsonb_build_object('rows', jsonb_build_array('run', 'happy')), 'answer', jsonb_build_array(1, 2), 'marks', 2),
      jsonb_build_object('kind', 'single', 'prompt', 'QA 1+1', 'options', jsonb_build_array('1', '2'), 'answer', 1))));
  perform public.publish_test(v_test, true);
  perform public.set_test_invigilators(v_test, array[v_inv]);
  reset role;
  if (select marks from exam.test_question where test_id = v_test and kind = 'scale') <> 0 then raise exception 'FAIL an ungraded scale has marks'; end if;

  -- the student: no location, far away, then inside
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not coalesce((public.start_test(v_test) ->> 'need_location')::boolean, false) then raise exception 'FAIL started without location'; end if;
  j := public.start_test(v_test, null, jsonb_build_object('lat', 28.6200, 'lng', 77.2000, 'acc', 20));
  if j ->> 'error' is null or j ->> 'error' not like '%outside it%' then raise exception 'FAIL started 2 km away: %', j; end if;
  j := public.start_test(v_test, null, jsonb_build_object('lat', 28.6005, 'lng', 77.2003, 'acc', 15, 'ip', '203.0.113.9', 'device', 'QA phone'));
  if j ->> 'error' is not null then raise exception 'FAIL refused inside: %', j; end if;
  v_att := (j ->> 'attempt')::bigint;
  for x in select * from jsonb_array_elements(j -> 'questions') loop
    if x ->> 'kind' = 'grid' then perform public.save_test_answer(v_att, (x ->> 'id')::bigint, '[1, 0]'::jsonb);         -- one row of two right
    elsif x ->> 'kind' = 'scale' then
      begin perform public.save_test_answer(v_att, (x ->> 'id')::bigint, '9'::jsonb); raise exception 'FAIL off the scale'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
      perform public.save_test_answer(v_att, (x ->> 'id')::bigint, '4'::jsonb);
    else perform public.save_test_answer(v_att, (x ->> 'id')::bigint, '1'::jsonb); end if;
  end loop;
  -- walks out of the area, then back; leaves the page once
  perform public.test_ping(v_att, 2, true, 28.6100, 77.2000, 10);
  perform public.test_ping(v_att, 2, true, 28.6001, 77.2001, 10);
  perform public.report_test_leave(v_att);
  perform public.test_ping(v_att, 3, true, 28.6001, 77.2001, 10);
  reset role;
  -- location stops for over four minutes (0820): "not shared", then back
  update exam.test_attempt set last_loc_at = now() - interval '5 minutes' where id = v_att;   -- past the 4 minutes of 0820
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.test_ping(v_att, 3, true, null, null, null);
  reset role;
  if not (select loc_off from exam.test_attempt where id = v_att) or (select last_inside from exam.test_attempt where id = v_att) is not null then raise exception 'FAIL location off not noted'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.test_ping(v_att, 3, true, 28.6001, 77.2001, 10);
  reset role;

  -- the invigilator watches: on question 3, online, inside, left once, outside once
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.test_monitor(v_test) m where m.student_id = v_stu;
  if r.status <> 'in_progress' or r.viewing <> 3 or not r.online or not r.inside or r.leaves <> 1 or r.outside_count <> 1 or r.ip <> '203.0.113.9' or r.answered <> 3 then raise exception 'FAIL live view: %', r; end if;
  if (select my_role from public.my_set_tests() where id = v_test) <> 'invigilator' then raise exception 'FAIL invigilator does not see the test'; end if;
  select count(*) into n from public.test_events(r.attempt_id) e where e.kind in ('start', 'outside', 'inside', 'leave', 'return');
  if n < 5 then raise exception 'FAIL timeline has % events', n; end if;
  begin perform public.save_test(v_test, '{}'::jsonb); raise exception 'FAIL the invigilator edited the test'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.test_monitor(v_test); raise exception 'FAIL another teacher watched'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- submitted: 1 (half the grid) + 1 = 2 of 3; the office's summary
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.submit_test(v_att);
  reset role;
  if (j ->> 'score')::numeric <> 2 then raise exception 'FAIL marks: %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.test_monitor(v_test) m where m.student_id = v_stu;
  if r.status <> 'submitted' or r.seconds_used is null or r.start_inside is not true or r.total <> 3 then raise exception 'FAIL summary: %', r; end if;
  if jsonb_array_length((select q -> 'choices' from jsonb_array_elements(public.test_summary(v_test) -> 'questions') q where q ->> 'kind' = 'grid')) <> 2 then raise exception 'FAIL grid summary'; end if;
  reset role;
  -- an anonymous survey: no answers needed, no marks; the teacher sees "Response 1", not the name, and not the answers
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_test := public.save_test(null, jsonb_build_object('kind', 'survey', 'anonymous', true, 'subject_id', v_sub, 'section_ids', jsonb_build_array(v_sec), 'title', 'QA Feedback', 'opens_at', now() - interval '1 hour',
    'closes_at', now() + interval '1 day', 'minutes', 30, 'questions', jsonb_build_array(
      jsonb_build_object('kind', 'single', 'prompt', 'QA pace of the class', 'options', jsonb_build_array('slow', 'right', 'fast')),
      jsonb_build_object('kind', 'short', 'prompt', 'QA anything else'))));
  perform public.publish_test(v_test, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.start_test(v_test);
  v_att := (j ->> 'attempt')::bigint;
  perform public.save_test_answer(v_att, (j -> 'questions' -> 0 ->> 'id')::bigint, '2'::jsonb);
  perform public.save_test_answer(v_att, (j -> 'questions' -> 1 ->> 'id')::bigint, '"QA more examples please"'::jsonb);
  j := public.submit_test(v_att);
  if (select kind from public.my_tests() where id = v_test) <> 'survey' then raise exception 'FAIL survey kind'; end if;
  reset role;
  if (j ->> 'to_mark')::int <> 0 then raise exception 'FAIL a survey waits for marking'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select student_name from public.test_results(v_test)) <> 'Response 1' or (select student_id from public.test_results(v_test)) is not null then raise exception 'FAIL the survey named the student'; end if;
  begin perform public.review_attempt(v_att); raise exception 'FAIL the teacher read an anonymous response'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select (q -> 'choices') from jsonb_array_elements(public.test_summary(v_test) -> 'questions') q where q ->> 'kind' = 'single') <> '[0, 0, 1]'::jsonb then raise exception 'FAIL survey summary'; end if;
  reset role;
  -- anonymity stays once answered; removing the area takes it out of the test
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_test(v_test, jsonb_build_object('kind', 'test', 'anonymous', false, 'subject_id', v_sub, 'section_ids', jsonb_build_array(v_sec), 'title', 'QA Feedback', 'opens_at', now() - interval '1 hour',
    'closes_at', now() + interval '1 day', 'minutes', 30, 'questions', jsonb_build_array(jsonb_build_object('kind', 'truefalse', 'prompt', 'x', 'answer', true))));
  if (select student_name from public.test_results(v_test)) <> 'Response 1' then raise exception 'FAIL anonymity switched off after answers'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.remove_geo_zone(v_zone);
  reset role;
  if exists (select 1 from exam.test_paper where school_id = 8 and v_zone = any(zone_ids)) then raise exception 'FAIL a removed area stayed in a test'; end if;
  raise notice 'test monitoring ok';
end $$;
rollback;
