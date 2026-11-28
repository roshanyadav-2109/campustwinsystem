-- Self-test for 0206 on Greenfield (8): dropdown and auto-checked short answers (case and spaces do not matter); a pool
-- of 3 questions picked from 4 (marks and total go by the 3 given); an access code (refused without it, never sent);
-- shuffled choices keep the original numbering; no going back; leaving the page too often submits; the summary of
-- responses; a copy of the test. Rolled back.
begin;
do $$ declare tu uuid := gen_random_uuid(); su uuid := gen_random_uuid();
  v_t bigint; v_sec bigint; v_sub bigint; v_year bigint; v_stu bigint; v_test bigint; v_t2 bigint; v_copy bigint; j jsonb; v_att bigint; v_ids bigint[]; x jsonb; v_q record; v_sum jsonb;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select a.section_id, a.subject_id into v_sec, v_sub from public.teacher_allotment a where a.school_id = 8 and a.academic_year_id = v_year and not a.is_class_teacher limit 1;
  select student_id into v_stu from public.student_enrollment where section_id = v_sec and academic_year_id = v_year and status = 'active' limit 1;
  insert into auth.users (id, email, aud, role) values (tu, 'qa-tf-t@example.com', 'authenticated', 'authenticated'), (su, 'qa-tf-s@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Form Teacher', 'qa-tf-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA Form Teacher', 8, v_t);
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (8, v_t, v_sec, v_sub, v_year, false);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 8, v_stu);

  -- test 1: a pool of 3 from 4 (all 2 marks), an access code, shuffled choices, a pass mark
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  begin
    perform public.save_test(null, jsonb_build_object('subject_id', v_sub, 'section_ids', jsonb_build_array(v_sec), 'title', 'QA bad', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '1 day',
      'minutes', 30, 'questions', jsonb_build_array(jsonb_build_object('kind', 'text', 'prompt', 'QA no answers', 'answer', '[]'::jsonb))));
    raise exception 'FAIL a short answer with no accepted answers';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  v_test := public.save_test(null, jsonb_build_object('subject_id', v_sub, 'section_ids', jsonb_build_array(v_sec), 'title', 'QA Form test', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '1 day',
    'minutes', 30, 'attempts', 1, 'show_answers', 'after_submit', 'access_code', 'Blue42', 'pick_count', 3, 'shuffle_options', true, 'pass_marks', 4,
    'questions', jsonb_build_array(
      jsonb_build_object('kind', 'dropdown', 'prompt', 'QA largest planet', 'options', jsonb_build_array('Mars', 'Jupiter', 'Venus'), 'answer', 1, 'marks', 2, 'section_title', 'QA Part A', 'hint', 'QA think big', 'feedback', 'QA it is Jupiter'),
      jsonb_build_object('kind', 'text', 'prompt', 'QA chemical symbol of gold', 'answer', jsonb_build_array('Au'), 'marks', 2, 'required', true),
      jsonb_build_object('kind', 'text', 'prompt', 'QA author of Gitanjali', 'answer', jsonb_build_array('Rabindranath Tagore', 'Tagore'), 'marks', 2),
      jsonb_build_object('kind', 'single', 'prompt', 'QA 3x3', 'options', jsonb_build_array('6', '9'), 'answer', 1, 'marks', 2))));
  begin
    perform public.save_test(v_test, jsonb_build_object('subject_id', v_sub, 'section_ids', jsonb_build_array(v_sec), 'title', 'QA Form test', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '1 day',
      'minutes', 30, 'pick_count', 9, 'questions', jsonb_build_array(jsonb_build_object('kind', 'truefalse', 'prompt', 'QA x', 'answer', true))));
    raise exception 'FAIL picked more questions than the test has';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.publish_test(v_test, true);
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.start_test(v_test) ->> 'error' is null then raise exception 'FAIL started without the code'; end if;
  if public.start_test(v_test, 'red') ->> 'error' is null then raise exception 'FAIL started with a wrong code'; end if;
  if (select has_code from public.my_tests() where id = v_test) is not true then raise exception 'FAIL has_code'; end if;
  if (select questions from public.my_tests() where id = v_test) <> 3 then raise exception 'FAIL questions count'; end if;
  j := public.start_test(v_test, '  blue42 ');
  reset role;
  if j::text ~ 'Blue42' or j::text ~ '"answer"' or j::text ~ 'QA it is Jupiter' then raise exception 'FAIL the code, an answer or feedback reached the student'; end if;
  if jsonb_array_length(j -> 'questions') <> 3 or (j ->> 'total')::numeric <> 6 then raise exception 'FAIL pool: % questions, total %', jsonb_array_length(j -> 'questions'), j ->> 'total'; end if;
  v_att := (j ->> 'attempt')::bigint;
  -- answer every given question right (choices by their original number, whatever the shown order)
  for x in select * from jsonb_array_elements(j -> 'questions') loop
    select * into v_q from public.test_question where id = (x ->> 'id')::bigint;
    if v_q.kind in ('dropdown', 'single') and jsonb_array_length(x -> 'order') <> jsonb_array_length(v_q.options) then raise exception 'FAIL choice order missing'; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
    perform public.save_test_answer(v_att, v_q.id, case v_q.prompt when 'QA chemical symbol of gold' then '"  au "'::jsonb when 'QA author of Gitanjali' then '"rabindranath   TAGORE"'::jsonb else v_q.answer end);
    reset role;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.submit_test(v_att);
  reset role;
  if (j ->> 'score')::numeric <> 6 then raise exception 'FAIL pool marking: %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.review_attempt(v_att);
  reset role;
  if jsonb_array_length(j -> 'questions') <> 3 or (j ->> 'total')::numeric <> 6 or (j ->> 'pass_marks')::numeric <> 4 then raise exception 'FAIL review: %', j; end if;

  -- the summary and a copy
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  v_sum := public.test_summary(v_test);
  if (v_sum ->> 'responses')::int <> 1 or (v_sum ->> 'passed')::int <> 1 or jsonb_array_length(v_sum -> 'questions') <> 4 then raise exception 'FAIL summary: %', v_sum; end if;
  if (select (q ->> 'seen')::int from jsonb_array_elements(v_sum -> 'questions') q where q ->> 'prompt' = 'QA largest planet') = 1
     and (select q -> 'choices' from jsonb_array_elements(v_sum -> 'questions') q where q ->> 'prompt' = 'QA largest planet') <> '[0, 1, 0]'::jsonb then raise exception 'FAIL choice counts'; end if;
  if (select score from public.test_results(v_test) where attempt_id = v_att) <> 6 then raise exception 'FAIL results'; end if;
  v_copy := public.copy_test(v_test);
  reset role;
  if (select count(*) from public.test_question where test_id = v_copy) <> 4 or (select published from public.test_paper where id = v_copy) then raise exception 'FAIL copy'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;

  -- test 2: one at a time, no going back, submitted after leaving the page 3 times (limit 2)
  v_t2 := public.save_test(null, jsonb_build_object('subject_id', v_sub, 'section_ids', jsonb_build_array(v_sec), 'title', 'QA Strict', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '1 day',
    'minutes', 30, 'one_per_page', true, 'no_back', true, 'max_leaves', 2, 'questions', jsonb_build_array(
      jsonb_build_object('kind', 'truefalse', 'prompt', 'QA one', 'answer', true), jsonb_build_object('kind', 'truefalse', 'prompt', 'QA two', 'answer', false))));
  perform public.publish_test(v_t2, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.start_test(v_t2);
  v_att := (j ->> 'attempt')::bigint;
  select array_agg((q ->> 'id')::bigint order by o) into v_ids from jsonb_array_elements(j -> 'questions') with ordinality t(q, o);
  if jsonb_array_length(j -> 'questions') <> 1 or (j ->> 'count')::int <> 2 then raise exception 'FAIL no going back sent more than the first question'; end if;
  begin perform public.save_test_answer(v_att, (select id from public.test_question where test_id = v_t2 and id <> v_ids[1]), 'false'::jsonb); raise exception 'FAIL answered ahead'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.save_test_answer(v_att, v_ids[1], 'true'::jsonb);
  perform public.test_advance(v_att, 2);
  j := public.start_test(v_t2);
  select array_agg((q ->> 'id')::bigint order by o) into v_ids from jsonb_array_elements(j -> 'questions') with ordinality t(q, o);
  begin perform public.save_test_answer(v_att, v_ids[1], 'false'::jsonb); raise exception 'FAIL went back'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.save_test_answer(v_att, v_ids[2], 'false'::jsonb);
  if (public.report_test_leave(v_att) ->> 'submitted')::boolean then raise exception 'FAIL submitted on the first leave'; end if;
  perform public.report_test_leave(v_att);
  j := public.report_test_leave(v_att);
  if not (j ->> 'submitted')::boolean then raise exception 'FAIL not submitted after 3 leaves: %', j; end if;
  reset role;
  if (select score from public.test_attempt where id = v_att) <> 2 or (select leaves from public.test_attempt where id = v_att) <> 3 then raise exception 'FAIL strict test marks'; end if;
  raise notice 'test forms ok';
end $$;
rollback;
