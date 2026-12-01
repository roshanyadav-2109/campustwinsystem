-- Self-test for 0411 (Placement E: training and mock tests), with 0413's test_answer contract (late answers return finished). Rolled back by the dry run:
--   python scripts/dry-run.py supabase/migrations/0411_plc_training_tests.sql scripts/test-0411.sql
-- Covers: office-only writes, answer key never readable by a student (table and paper), shuffle stable per attempt, server timer
-- (late answers refused, auto-finish), scoring with negative marking / multi / numeric, attempts limit, audience, leaderboard opt-in,
-- training capacity + waitlist promotion, QR check-in, completion and certificate verify, cross-org isolation, audit attached.
do $$
declare
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); us3 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; s3 bigint; q1 bigint; q2 bigint; q3 bigint; q4 bigint; t1 bigint; at1 bigint; at2 bigint; tr bigint; ss bigint; j jsonb; r jsonb; n int; v text; missing text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plce2-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uo, uc, us1, us2, us3, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc E2'), (o2, 'Sample — plc E2 b');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id, display_name) values (o1, 'Sample E2'), (o2, 'Sample E2 b');
  insert into core.membership (org_id, user_id, role) values (o1, uo, 'owner'), (o2, ux, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'T1', 'Test One', 'BTech', 2026, us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'T2', 'Test Two', 'BTech', 2026, us2) returning id into s2;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'T3', 'Test Three', 'MBA', 2026, us3) returning id into s3;

  -- 0. every new table carries the audit trail
  select string_agg(t, ', ') into missing from unnest(array['training', 'training_session', 'enrolment', 'training_attendance', 'training_certificate', 'question_bank', 'test', 'test_question', 'test_attempt']) t
   where not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 0: no audit on %', missing; end if;

  -- 1. office writes; students cannot
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.qb_save(o1, null, '{"topic":"x","kind":"single","body":"b","options":["a","b"],"answer":[0]}'); raise exception 'FAIL 1: student wrote a question'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  q1 := plc.qb_save(o1, null, '{"topic":"Quant","kind":"single","body":"2+2?","options":["3","4","5"],"answer":[1],"marks":2}');
  q2 := plc.qb_save(o1, null, '{"topic":"Quant","kind":"multi","body":"Even numbers?","options":["1","2","3","4"],"answer":[1,3]}');
  q3 := plc.qb_save(o1, null, '{"topic":"Logic","kind":"numeric","body":"pi to 2 places","answer":{"value":3.14,"tolerance":0.005}}');
  q4 := plc.qb_save(o1, null, '{"topic":"Logic","kind":"true_false","body":"Sky is blue","answer":[0]}');
  begin perform plc.qb_save(o1, null, '{"topic":"x","kind":"single","body":"b","options":["a","b"],"answer":[5]}'); raise exception 'FAIL 1: bad key accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := plc.qb_import(o1, '[{"topic":"Verbal","kind":"single","body":"Synonym of big","options":["large","tiny"],"answer":[0]},{"topic":"","body":"no topic","answer":[0]}]');
  if (j ->> 'added')::int <> 1 or jsonb_array_length(j -> 'rejected') <> 1 then raise exception 'FAIL 1: import %', j; end if;
  t1 := plc.test_save(o1, null, jsonb_build_object('title', 'Mock 1', 'duration_min', 10, 'negative_marking', 0.25, 'pass_mark', 2, 'max_attempts', 1, 'leaderboard', true, 'audience', jsonb_build_object('programmes', jsonb_build_array('BTech'))));
  begin perform plc.test_set_status(o1, t1, 'published'); raise exception 'FAIL 1: empty test published'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.test_set_questions(o1, t1, array[q1, q2, q3, q4]) <> 4 then raise exception 'FAIL 1: questions'; end if;
  perform plc.test_set_status(o1, t1, 'published');
  reset role;

  -- 2. the key is never readable by a student
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin select answer::text into v from plc.question_bank limit 1; raise exception 'FAIL 2: answer column readable'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.question_bank; if n <> 0 then raise exception 'FAIL 2: student lists questions'; end if;
  if plc.qb_get(o1, q1) is not null then raise exception 'FAIL 2: qb_get for student'; end if;
  if (select count(*) from plc.my_tests(o1)) <> 1 then raise exception 'FAIL 2: my_tests'; end if;
  j := plc.test_start(o1, t1); at1 := (j ->> 'attempt')::bigint;
  if j::text like '%"answer"%' or j::text like '%explanation%' or jsonb_array_length(j -> 'questions') <> 4 then raise exception 'FAIL 2: paper leaks or short %', j; end if;
  r := plc.test_start(o1, t1);   -- resume, same order
  if (r -> 'questions') <> (j -> 'questions') or (r ->> 'attempt')::bigint <> at1 then raise exception 'FAIL 2: resume changed the paper'; end if;
  -- answers: q1 right (+2), q2 wrong (-0.25), q3 right (+1), q4 skipped
  perform plc.test_answer(o1, at1, jsonb_build_object(q1::text, jsonb_build_array(1), q2::text, jsonb_build_array(1), q3::text, '3.14'::jsonb, '999999', jsonb_build_array(0)));
  r := plc.test_submit(o1, at1);
  if (r ->> 'score')::numeric <> 2.75 or (r ->> 'correct')::int <> 2 or (r ->> 'wrong')::int <> 1 or (r ->> 'skipped')::int <> 1 or not (r ->> 'passed')::boolean then raise exception 'FAIL 2: score %', r; end if;
  if (r ->> 'key_shown')::boolean or r -> 'questions' <> 'null'::jsonb then raise exception 'FAIL 2: key shown before close %', r; end if;
  r := plc.test_answer(o1, at1, jsonb_build_object(q2::text, jsonb_build_array(1, 3))); if not coalesce((r ->> 'finished')::boolean, false) then raise exception 'FAIL 2: answer after submit %', r; end if;
  begin perform plc.test_start(o1, t1); raise exception 'FAIL 2: second attempt beyond limit'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.test_board_opt(o1, at1, true);
  reset role;

  -- 3. audience: MBA student does not see the BTech test
  perform set_config('request.jwt.claims', json_build_object('sub', us3, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from plc.my_tests(o1)) <> 0 then raise exception 'FAIL 3: audience'; end if;
  begin perform plc.test_start(o1, t1); raise exception 'FAIL 3: outside audience started'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 4. server timer: an attempt past its deadline refuses answers and finishes as timed out
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.test_start(o1, t1); at2 := (j ->> 'attempt')::bigint;
  perform plc.test_answer(o1, at2, jsonb_build_object(q2::text, jsonb_build_array(3, 1)));
  reset role;
  update plc.test_attempt set deadline_at = now() - interval '5 minutes' where id = at2;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.test_answer(o1, at2, jsonb_build_object(q1::text, jsonb_build_array(1))); if not coalesce((r ->> 'finished')::boolean, false) then raise exception 'FAIL 4: late answer saved %', r; end if;
  reset role;
  perform plc._test_finish_due();
  if (select status from plc.test_attempt where id = at2) <> 'timed_out' or (select score from plc.test_attempt where id = at2) <> 1 then
    raise exception 'FAIL 4: timed out grading % %', (select status from plc.test_attempt where id = at2), (select score from plc.test_attempt where id = at2); end if;
  -- leaderboard: only the opted-in student
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from plc.test_leaderboard(o1, t1)) <> 1 then raise exception 'FAIL 4: leaderboard'; end if;
  select count(*) into n from plc.test_attempt; if n <> 1 then raise exception 'FAIL 4: student sees other attempts (%)', n; end if;
  reset role;
  -- closing shows the key
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.test_set_status(o1, t1, 'closed');
  r := plc.test_report(o1, t1);
  if (r -> 'summary' ->> 'attempts')::int <> 2 then raise exception 'FAIL 4: report %', r; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.test_result(o1, at1);
  if not (r ->> 'key_shown')::boolean or jsonb_array_length(r -> 'questions') <> 4 then raise exception 'FAIL 4: key after close %', r; end if;
  reset role;

  -- 5. training: capacity 1, waitlist, promotion on withdrawal, QR check-in, completion, certificate
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  tr := plc.training_save(o1, null, '{"name":"Aptitude bootcamp","kind":"aptitude","capacity":1,"status":"open","min_attendance_pct":50}');
  ss := plc.training_session_save(o1, tr, null, now() - interval '1 hour', now() + interval '1 hour', 'Day 1');
  j := plc.training_session_qr(o1, ss, 10);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.training_join(o1, tr, true) <> 'enrolled' then raise exception 'FAIL 5: enrol'; end if;
  begin select count(*) into n from plc.training_session where qr_code is not null; raise exception 'FAIL 5: QR code readable'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.training_join(o1, tr, true) <> 'waitlisted' then raise exception 'FAIL 5: waitlist'; end if;
  begin perform plc.training_checkin(o1, j ->> 'code'); raise exception 'FAIL 5: waitlisted checked in'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.training_checkin(o1, j ->> 'code');
  perform plc.training_join(o1, tr, false);
  reset role;
  if (select status from plc.enrolment where training_id = tr and student_id = s2) <> 'enrolled' then raise exception 'FAIL 5: waitlist not promoted'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.training_checkin(o1, j ->> 'code');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.training_complete(o1, tr);
  if (j ->> 'certificates')::int <> 1 then raise exception 'FAIL 5: certificates %', j; end if;
  r := plc.training_report(o1, null);
  reset role;
  r := plc.training_certificate_verify((select token from plc.training_certificate where training_id = tr));
  if r ->> 'student' <> 'Test Two' or not (r ->> 'valid')::boolean then raise exception 'FAIL 5: verify %', r; end if;

  -- 6. other organisation sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.test; if n <> 0 then raise exception 'FAIL 6: tests leak'; end if;
  select count(*) into n from plc.training; if n <> 0 then raise exception 'FAIL 6: training leaks'; end if;
  begin perform plc.test_report(o1, t1); raise exception 'FAIL 6: report across orgs'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.training_save(o1, tr, '{"name":"hijack"}'); raise exception 'FAIL 6: write across orgs'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  raise notice 'test-0411 passed';
end $$;
