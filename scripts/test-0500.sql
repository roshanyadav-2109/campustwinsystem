-- Self-test for 0500-0502 (online tests and exams with proctoring). Rolled back. Uses the demo logins of Westbridge
-- North (college) and the demo school snm. Function calls carry the person's token (role checks of the definer
-- functions); "permission denied" checks run as role authenticated (pg_temp.fails). Checks:
--  * the timer and auto-submit are the server's; no answer key reaches the student; pools pick N per student
--  * admission: no start without the server's admission of this session; allowed networks; consent before starting
--  * a second device is refused and logged; the invigilator's Allow switch moves the attempt, and the first session is refused (0820)
--  * events only add: the student cannot clear flags (no lowering event, no direct insert/update/delete); weights are the server's
--  * invigilator actions need the invigilator role; warn/add time/end/review are logged with the member of staff
--  * results held until released; long and file answers marked by hand; marks into assessments
--  * exam-cell online exam: run by the examinations department, the subject teacher cannot read it
--  * isolation: another institution's student/teacher cannot reach any of it; parents cannot act
begin;
create function pg_temp.act(p_email text, p_slug text, p_sess uuid default null) returns void language plpgsql as $$
declare u uuid;
begin
  perform set_config('role', 'postgres', true);
  u := (select id from auth.users where lower(email) = lower(p_email));
  if u is null then raise exception 'FAIL demo login % missing', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_sess, 'app_metadata', json_build_object('demo', true))::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
grant execute on function pg_temp.act(text, text, uuid), pg_temp.su() to authenticated;
-- calls run as the signed-in person (role authenticated), table checks as the owner
create function pg_temp.fails(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin perform set_config('role', 'authenticated', true); execute p_sql; exception when others then
    perform set_config('role', 'postgres', true);
    if sqlerrm ilike p_like then return; end if;
    raise exception 'FAIL % raised "%" (expected %)', left(p_sql, 80), sqlerrm, p_like;
  end;
  perform set_config('role', 'postgres', true);
  raise exception 'FAIL % did not raise (expected %)', left(p_sql, 80), p_like;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated;
create function pg_temp.fails_owner(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm ilike p_like then return; end if;
    raise exception 'FAIL % raised "%" (expected %)', left(p_sql, 80), sqlerrm, p_like;
  end;
  raise exception 'FAIL % did not raise (expected %)', left(p_sql, 80), p_like;
end $$;

do $$
declare v_stu_user uuid := (select id from auth.users where email = 'student@westbridge.kv.demo');
  s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); d1 uuid; d2 uuid; v_test bigint; v_late bigint; v_exam bigint; v_paper bigint; v_sess bigint;
  j jsonb; a exam.test_attempt; v_att bigint; q jsonb; v_long bigint; v_file bigint; v_single bigint; n int; v_dl timestamptz; v_susp int; v_prefix text; v_type bigint;
begin
  -- fixtures: two sign-in sessions of the student, each on its own named device (0298)
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s1, v_stu_user, now(), now()), (s2, v_stu_user, now(), now());
  insert into core.device (user_id, device_key_hash, name, browser, os) values (v_stu_user, repeat('a', 64), 'Lab PC 12', 'Chrome', 'Windows') returning id into d1;
  insert into core.device (user_id, device_key_hash, name, browser, os) values (v_stu_user, repeat('b', 64), 'My phone', 'Chrome', 'Android') returning id into d2;
  insert into core.device_session (session_id, device_id) values (s1, d1), (s2, d2);

  -- ---------------------------------------------------------------- the teacher sets a proctored test
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  v_test := public.save_test(null, jsonb_build_object('subject_id', 93, 'section_ids', jsonb_build_array(151), 'title', 'CT-D proctored quiz', 'instructions', 'x',
    'opens_at', now() - interval '1 minute', 'closes_at', now() + interval '1 hour', 'minutes', 30, 'attempts', 1, 'shuffle', true, 'show_answers', 'after_submit',
    'proctor', true, 'require_fullscreen', true, 'allowed_ips', jsonb_build_array('10.0.0.0/8'), 'results_mode', 'manual', 'susp_review', 5, 'susp_high', 12,
    'pool_picks', jsonb_build_object('A', 2),
    'questions', jsonb_build_array(
      jsonb_build_object('kind', 'single', 'prompt', 'P1', 'options', jsonb_build_array('x', 'y'), 'answer', 1, 'marks', 2, 'negative', 0.5, 'pool', 'A'),
      jsonb_build_object('kind', 'single', 'prompt', 'P2', 'options', jsonb_build_array('x', 'y'), 'answer', 0, 'marks', 2, 'pool', 'A'),
      jsonb_build_object('kind', 'truefalse', 'prompt', 'P3', 'answer', true, 'marks', 2, 'pool', 'A'),
      jsonb_build_object('kind', 'number', 'prompt', 'N', 'answer', jsonb_build_object('value', 3.14, 'tolerance', 0.01), 'marks', 1),
      jsonb_build_object('kind', 'long', 'prompt', 'Explain', 'marks', 5),
      jsonb_build_object('kind', 'file', 'prompt', 'Upload your working', 'marks', 3))));
  perform public.publish_test(v_test, true);
  if (select count(*) from exam.test_question where test_id = v_test and kind in ('long', 'file') and answer is null) <> 2 then raise exception 'FAIL long/file kinds'; end if;
  perform pg_temp.fails(format('select public.save_test(%s, %L)', v_test, jsonb_build_object('subject_id', 93, 'section_ids', jsonb_build_array(151), 'title', 'x', 'opens_at', now(), 'closes_at', now() + interval '1 hour', 'minutes', 5,
    'pool_picks', jsonb_build_object('A', 9), 'questions', jsonb_build_array(jsonb_build_object('kind', 'truefalse', 'prompt', 'p', 'answer', true, 'pool', 'A')))), '%Pool "A" has 1%');

  -- ---------------------------------------------------------------- the student: admission, network, consent
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s1);
  if not exists (select 1 from public.my_tests() x where x.id = v_test) then raise exception 'FAIL test not listed for the student'; end if;
  j := public.start_test(v_test, null, '{"ack": true}');
  if not coalesce((j ->> 'need_admit')::boolean, false) then raise exception 'FAIL started without admission: %', j; end if;
  perform pg_temp.fails('select public.test_admit(null, null, 1, null, null)', '%permission denied%');   -- the browser cannot admit itself
  perform pg_temp.su();
  j := public.test_admit(v_stu_user, s1, v_test, '203.0.113.5', 'Mozilla/5.0 (Windows NT 10.0) Chrome/120');
  if (j ->> 'allowed')::boolean or j ->> 'device' not like 'Lab PC 12%' then raise exception 'FAIL admit outside %', j; end if;
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s1);
  j := public.start_test(v_test, null, '{"ack": true, "ip": "10.1.1.1"}');   -- a forged address in the call means nothing
  if not coalesce((j ->> 'ip_blocked')::boolean, false) then raise exception 'FAIL outside network started: %', j; end if;
  perform pg_temp.su();
  perform public.test_admit(v_stu_user, s1, v_test, '10.20.30.40', 'Mozilla/5.0 Chrome/120');
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s1);
  j := public.start_test(v_test, null, '{}');
  if not coalesce((j ->> 'need_ack')::boolean, false) then raise exception 'FAIL started without consent: %', j; end if;
  j := public.start_test(v_test, null, '{"ack": true}');
  v_att := (j ->> 'attempt')::bigint;
  if v_att is null then raise exception 'FAIL start: %', j; end if;
  -- no answer key, pools: 2 of the 3 in pool A + the 3 others
  for q in select * from jsonb_array_elements(j -> 'questions') loop
    if q ? 'answer' or q ? 'feedback' then raise exception 'FAIL the answer key reached the student: %', q; end if;
  end loop;
  if jsonb_array_length(j -> 'questions') <> 5 then raise exception 'FAIL pool picks gave % questions', jsonb_array_length(j -> 'questions'); end if;
  if not (j -> 'proctor' ->> 'fullscreen_required')::boolean then raise exception 'FAIL proctor info %', j -> 'proctor'; end if;
  select * into a from exam.test_attempt where id = v_att;
  if a.session_id <> s1 or a.device_id <> d1 or host(a.ip_last) <> '10.20.30.40' or a.ack_at is null then raise exception 'FAIL binding % % % %', a.session_id, a.device_id, a.ip_last, a.ack_at; end if;
  if not exists (select 1 from exam.test_event where attempt_id = v_att and kind = 'ack') then raise exception 'FAIL consent not logged'; end if;
  select id into v_single from exam.test_question where test_id = v_test and kind = 'number';
  select id into v_long from exam.test_question where test_id = v_test and kind = 'long';
  select id into v_file from exam.test_question where test_id = v_test and kind = 'file';
  perform public.save_test_answer(v_att, v_single, '3.14');
  perform public.save_test_answer(v_att, v_long, to_jsonb(repeat('word ', 2000)));   -- 10,000 characters: a long answer
  perform pg_temp.fails(format('select public.save_test_answer(%s, %s, %L)', v_att, v_file, '{"key": "x"}'), '%upload button%');
  v_prefix := public.test_file_slot(v_att, v_file);
  perform pg_temp.fails(format('select public.save_test_file(%s, %s, %L, %L, 1000, %L)', v_att, v_file, 'schools/other/test-answers/1/' || gen_random_uuid() || '.pdf', 'a.pdf', 'application/pdf'), '%did not upload%');
  perform public.save_test_file(v_att, v_file, v_prefix || gen_random_uuid() || '.pdf', 'working.pdf', 2000, 'application/pdf');

  -- ---------------------------------------------------------------- network change and a second device
  perform pg_temp.su();
  update exam.test_admission set at = now() - interval '8 minutes' where test_id = v_test;
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s1);
  perform pg_temp.fails(format('select public.save_test_answer(%s, %s, %L)', v_att, v_single, '3'), '%network again%');
  perform pg_temp.su();
  perform public.test_admit(v_stu_user, s1, v_test, '198.51.100.9', null);   -- moved to a home network mid-exam
  if not exists (select 1 from exam.test_event where attempt_id = v_att and kind = 'ip_outside') or not exists (select 1 from exam.test_event where attempt_id = v_att and kind = 'ip_change') then
    raise exception 'FAIL network change not flagged';
  end if;
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s1);
  perform pg_temp.fails(format('select public.save_test_answer(%s, %s, %L)', v_att, v_single, '3'), '%allowed network%');
  perform pg_temp.su();
  perform public.test_admit(v_stu_user, s1, v_test, '10.20.30.41', null);
  perform public.test_admit(v_stu_user, s2, v_test, '10.20.30.99', 'Mozilla/5.0 (Linux; Android 14) Chrome/120');
  -- since 0820 a second device is REFUSED and logged; only the invigilator's "Allow switch" moves the attempt to it
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  j := public.start_test(v_test, null, '{}');
  if not coalesce((j ->> 'other_device')::boolean, false) then raise exception 'FAIL a second device was not refused: %', j; end if;
  select * into a from exam.test_attempt where id = v_att;
  if a.session_id <> s1 or a.switch_req ->> 'session' <> s2::text or not exists (select 1 from exam.test_event where attempt_id = v_att and kind like 'second_device%') then
    raise exception 'FAIL the refused second device was not logged: % %', a.session_id, a.switch_req; end if;
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  perform public.proctor_action(v_att, 'allow_switch', null, null);
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  j := public.start_test(v_test, null, '{}');
  if (j ->> 'attempt')::bigint is distinct from v_att then raise exception 'FAIL the allowed second device did not resume: %', j; end if;
  select * into a from exam.test_attempt where id = v_att;
  if a.session_id <> s2 or a.takeovers <> 1 or not exists (select 1 from exam.test_event where attempt_id = v_att and kind = 'switch_allowed') then raise exception 'FAIL takeover not recorded'; end if;
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s1);
  perform pg_temp.fails(format('select public.save_test_answer(%s, %s, %L)', v_att, v_single, '3'), '%another device%');
  perform pg_temp.fails(format('select public.submit_test(%s)', v_att), '%another device%');
  perform pg_temp.fails(format('select public.test_ping(%s, 1, true)', v_att), '%another device%');
  perform pg_temp.fails(format('select public.proctor_event(%s, %L)', v_att, 'focus'), '%another device%');

  -- ---------------------------------------------------------------- events only add; weights are the server's
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  v_susp := (select suspicion from exam.test_attempt where id = v_att);
  -- ip_outside 10 + ip_change 2 + a second device on the same network 5 (0820 weights)
  if v_susp < 10 + 2 + 5 then raise exception 'FAIL suspicion % after ip_outside + second device', v_susp; end if;
  perform public.proctor_event(v_att, 'fullscreen_exit', 2);
  perform public.proctor_event(v_att, 'paste');
  perform public.proctor_event(v_att, 'paste');   -- the same kind within 3 seconds counts once
  perform public.proctor_event(v_att, 'fullscreen_enter');
  perform public.proctor_event(v_att, 'focus');
  if (select suspicion from exam.test_attempt where id = v_att) <> v_susp + 3 + 3 then raise exception 'FAIL suspicion % (expected %)', (select suspicion from exam.test_attempt where id = v_att), v_susp + 6; end if;
  perform pg_temp.fails(format('select public.proctor_event(%s, %L)', v_att, 'reviewed'), '%Unknown event%');
  perform pg_temp.fails(format('insert into exam.test_event (school_id, attempt_id, kind, weight) values (14, %s, %L, -50)', v_att, 'focus'), '%permission denied%');
  perform pg_temp.fails(format('update exam.test_attempt set suspicion = 0 where id = %s', v_att), '%permission denied%');
  perform pg_temp.su();
  perform pg_temp.fails_owner(format('update exam.test_event set weight = 0 where attempt_id = %s', v_att), '%cannot be changed%');
  perform pg_temp.fails_owner(format('delete from exam.test_event where attempt_id = %s', v_att), '%cannot be removed%');
  insert into exam.test_event (school_id, attempt_id, kind, weight) values (14, v_att, 'paste', -100);   -- even the database owner cannot set a weight
  if (select weight from exam.test_event where attempt_id = v_att order by id desc limit 1) <> 3 then raise exception 'FAIL weight from the caller'; end if;

  -- ---------------------------------------------------------------- invigilator actions
  perform pg_temp.act('invigilator@westbridge.kv.demo', 'westbridge-north');
  perform pg_temp.fails(format('select public.proctor_action(%s, %L, null, %L)', v_att, 'warn', 'Eyes on your screen'), '%Not allowed%');
  perform pg_temp.fails(format('select public.proctor_monitor(%s)', v_test), '%Unknown test%');
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  perform public.set_test_invigilators(v_test, array[(select staff_id from public.profile p join auth.users u on u.id = p.id where u.email = 'invigilator@westbridge.kv.demo')]);
  perform pg_temp.act('invigilator@westbridge.kv.demo', 'westbridge-north');
  j := public.proctor_monitor(v_test);
  if not (j ->> 'can_act')::boolean or not exists (select 1 from jsonb_array_elements(j -> 'rows') r where (r ->> 'attempt_id')::bigint = v_att and r ->> 'level' = 'high' and r ->> 'device_name' like 'My phone%') then
    raise exception 'FAIL monitor %', left(j::text, 400);
  end if;
  if exists (select 1 from jsonb_array_elements(j -> 'rows') r where r ? 'answers') then raise exception 'FAIL monitor shows answers'; end if;
  perform public.proctor_action(v_att, 'warn', null, 'Stay in full screen');
  perform pg_temp.fails(format('select public.proctor_action(%s, %L, 10, null)', v_att, 'add_time'), '%reason%');
  v_dl := (select deadline from exam.test_attempt where id = v_att);
  perform public.proctor_action(v_att, 'add_time', 10, 'Power cut in the lab');
  if (select deadline from exam.test_attempt where id = v_att) <> v_dl + interval '10 minutes' then raise exception 'FAIL add time'; end if;
  perform public.proctor_action(v_att, 'review', null, 'Phone takeover: student says the lab PC froze');
  if (select count(*) from exam.test_event where attempt_id = v_att and kind in ('warn', 'add_time', 'reviewed') and staff_id is not null) <> 3 then raise exception 'FAIL actions not logged with staff'; end if;
  if not exists (select 1 from audit.access_event where entity = 'test_attempt' and entity_id = v_att::text) then raise exception 'FAIL actions not in the access log'; end if;
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  j := public.test_ping(v_att, 1, true);
  if j ->> 'warn_text' <> 'Stay in full screen' then raise exception 'FAIL warning not shown to the student: %', j; end if;
  if j ? 'suspicion' then raise exception 'FAIL the student sees the score'; end if;

  -- ---------------------------------------------------------------- the server keeps the time; held results
  perform pg_temp.su();
  update exam.test_attempt set deadline = now() - interval '1 second' where id = v_att;
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  perform pg_temp.fails(format('select public.save_test_answer(%s, %s, %L)', v_att, v_single, '3'), '%Time is up%');
  perform public.my_tests();   -- closes overdue attempts
  select * into a from exam.test_attempt where id = v_att;
  if a.submitted_at is null or a.auto_reason <> 'time' then raise exception 'FAIL not auto-submitted'; end if;
  if (select best from public.my_tests() x where x.id = v_test) is not null then raise exception 'FAIL score shown before release'; end if;
  j := public.review_attempt(v_att);
  if j ->> 'score' is not null or j ? 'questions' then raise exception 'FAIL review before release %', j; end if;
  if (public.submit_test(v_att)) ->> 'score' is not null then raise exception 'FAIL submit shows a held score'; end if;
  if public.test_file_key(v_att, v_file) ->> 'name' <> 'working.pdf' then raise exception 'FAIL own file'; end if;

  -- marking by hand, release, marks
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  perform pg_temp.su();
  update exam.test_paper set closes_at = now() - interval '1 second', opens_at = now() - interval '2 hours' where id = v_test;
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  perform pg_temp.fails(format('select public.release_test_results(%s, true)', v_test), '%Mark the written answers first%');
  perform public.mark_short_answer(v_att, v_long, 4);
  perform public.mark_short_answer(v_att, v_file, 2);
  if public.test_file_key(v_att, v_file) ->> 'key' not like v_prefix || '%' then raise exception 'FAIL teacher file key'; end if;
  perform public.release_test_results(v_test, true);
  select id into v_type from exam.assessment_type where school_id = 14 and code = 'periodic_test' limit 1;
  j := public.test_send_marks(v_test, v_type, 20, 'Online quiz 1');
  if (j ->> 'assessments')::int <> 1 then raise exception 'FAIL marks %', j; end if;
  if not exists (select 1 from exam.mark m where m.assessment_id = (select marks_assessment_ids[1] from exam.test_paper where id = v_test) and m.student_id = 3736 and m.marks_obtained is not null) then raise exception 'FAIL mark row'; end if;
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  if (select best from public.my_tests() x where x.id = v_test) is null then raise exception 'FAIL score not shown after release'; end if;

  -- ---------------------------------------------------------------- late entry
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  v_late := public.save_test(null, jsonb_build_object('subject_id', 93, 'section_ids', jsonb_build_array(151), 'title', 'CT-D late', 'opens_at', now() - interval '20 minutes', 'closes_at', now() + interval '1 hour',
    'minutes', 30, 'late_minutes', 10, 'questions', jsonb_build_array(jsonb_build_object('kind', 'truefalse', 'prompt', 'p', 'answer', true))));
  perform public.publish_test(v_late, true);
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  perform pg_temp.fails(format('select public.start_test(%s)', v_late), '%Entry closed 10 minutes after the start%');

  -- ---------------------------------------------------------------- exam-cell online exam
  perform pg_temp.su();
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id) values (14, 12, 'CT-D End Semester', 1, (select id from exam.assessment_type where school_id = 14 and code = 'annual' limit 1)) returning id into v_sess;
  -- demo timetables may hold a paper for this class today: move them to a far-past day (same times, so they still don't clash with each other)
  update exam.exam_paper set exam_date = date '1999-01-04' where class_id = (select class_id from public.section where id = 151) and exam_date = current_date;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks) values (14, v_sess, (select class_id from public.section where id = 151), 93, current_date, '00:00', '23:59', 50)
    returning id into v_paper;
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  perform pg_temp.fails(format('select public.create_online_exam(%s)', v_paper), '%examinations department%');
  perform pg_temp.act('coe@westbridge.kv.demo', 'westbridge-north');
  v_exam := public.create_online_exam(v_paper);
  if public.create_online_exam(v_paper) <> v_exam then raise exception 'FAIL exam made twice'; end if;
  perform public.save_test(v_exam, jsonb_build_object('subject_id', 1, 'section_ids', jsonb_build_array(1), 'title', 'End semester online', 'opens_at', now() - interval '1 minute', 'closes_at', now() + interval '2 hours', 'minutes', 60,
    'questions', jsonb_build_array(jsonb_build_object('kind', 'single', 'prompt', 'Q', 'options', jsonb_build_array('a', 'b'), 'answer', 0, 'marks', 5))));
  if (select subject_id from exam.test_paper where id = v_exam) <> 93 then raise exception 'FAIL exam subject changed'; end if;
  if public.test_for_teacher(v_exam) is null then raise exception 'FAIL exam cell cannot read its exam'; end if;
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  if public.test_for_teacher(v_exam) is not null then raise exception 'FAIL the subject teacher reads the exam paper'; end if;
  perform pg_temp.fails(format('select public.save_test(%s, %L)', v_exam, jsonb_build_object('subject_id', 93, 'section_ids', jsonb_build_array(151), 'title', 'x', 'opens_at', now(), 'closes_at', now() + interval '1 hour', 'minutes', 5,
    'questions', jsonb_build_array(jsonb_build_object('kind', 'truefalse', 'prompt', 'p', 'answer', true)))), '%can set this test%');

  -- ---------------------------------------------------------------- question bank
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  n := public.bank_from_test(v_test, 'Unit 1');
  if n <> 6 or jsonb_array_length(public.bank_list(93)) < 6 then raise exception 'FAIL bank from test %', n; end if;
  perform public.bank_save(null, jsonb_build_object('subject_id', 93, 'kind', 'single', 'prompt', 'Bank Q', 'options', jsonb_build_array('a', 'b'), 'answer', 1, 'topic', 'Unit 2', 'difficulty', 'easy'));
  perform pg_temp.fails('select public.bank_save(null, ''{"subject_id": 93, "kind": "single", "prompt": "x", "options": ["a","b"]}'')', '%correct answer%');

  -- ---------------------------------------------------------------- roles and isolation
  perform pg_temp.act('parent@westbridge.kv.demo', 'westbridge-north');
  perform pg_temp.fails(format('select public.proctor_event(%s, %L)', v_att, 'focus'), '%Unknown attempt%');
  perform pg_temp.fails(format('select public.proctor_action(%s, %L, null, %L)', v_att, 'end', 'x'), '%Not allowed%');
  perform pg_temp.act('student@kv.demo', 'snm');
  perform pg_temp.fails(format('select public.start_test(%s)', v_test), '%not for you%');
  perform pg_temp.fails(format('select public.test_file_slot(%s, %s)', v_att, v_file), '%Unknown attempt%');
  perform pg_temp.act('teacher@kv.demo', 'snm');
  if public.test_for_teacher(v_test) is not null then raise exception 'FAIL other school teacher reads the test'; end if;
  perform pg_temp.fails(format('select public.proctor_monitor(%s)', v_test), '%Unknown test%');
  perform pg_temp.fails(format('select public.proctor_events(%s)', v_att), '%Unknown attempt%');
  perform pg_temp.fails('select public.bank_list(93)', '%Not allowed%');
  perform pg_temp.act('office@kv.demo', 'snm');
  perform pg_temp.fails(format('select public.create_online_exam(%s)', v_paper), '%Unknown paper%');

  -- ---------------------------------------------------------------- automatic submit at the "end at" score
  perform pg_temp.act('professor@westbridge.kv.demo', 'westbridge-north');
  v_late := public.save_test(null, jsonb_build_object('subject_id', 93, 'section_ids', jsonb_build_array(151), 'title', 'CT-D auto end', 'opens_at', now() - interval '1 minute', 'closes_at', now() + interval '1 hour',
    'minutes', 30, 'proctor', true, 'susp_review', 1, 'susp_high', 2, 'susp_end', 4, 'questions', jsonb_build_array(jsonb_build_object('kind', 'truefalse', 'prompt', 'p', 'answer', true))));
  perform public.publish_test(v_late, true);
  perform pg_temp.su();
  perform public.test_admit(v_stu_user, s2, v_late, '10.1.1.1', null);
  perform pg_temp.act('student@westbridge.kv.demo', 'westbridge-north', s2);
  v_att := (public.start_test(v_late, null, '{"ack": true}') ->> 'attempt')::bigint;
  perform public.proctor_event(v_att, 'paste');
  perform public.proctor_event(v_att, 'fullscreen_exit');
  select * into a from exam.test_attempt where id = v_att;
  if a.submitted_at is null or a.auto_reason <> 'flags' then raise exception 'FAIL auto end at the score (% %)', a.suspicion, a.auto_reason; end if;

  -- events go only with their test (cascade), never on their own
  perform pg_temp.su();
  delete from exam.test_paper where id = v_late;
  if exists (select 1 from exam.test_event where attempt_id = v_att) then raise exception 'FAIL events left behind'; end if;

  raise notice 'test-0500 OK';
end $$;
rollback;
