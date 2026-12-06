-- Self-test for 0845 (the exam room). Every call through public.exam_room_run must end exactly as the same call made
-- directly by the student: the same answer or refusal text, the same attempt row afterwards, the same proctoring events and
-- the same audit rows (none today for a student's save or check-in: the attempt's audit trigger is on invigilator fields;
-- compared so that any future one must match too). Cases: answers of each kind, clearing one,
-- too long, a file answer typed in, an answer that does not fit, a question of another test, another student's attempt,
-- another device, no going back, the network to be checked again, outside the allowed network, time up, submitted; the
-- check-in (visible, hidden, with a location). Then: several students in one call, each as themselves; a token that is not
-- a signed-in person; more than 50 items; only the service key may call it; the switch and test_admit's 'room'.
-- Rolled back.
begin;
set local statement_timeout = 0;
create function pg_temp.claims(p_email text, p_sess uuid) returns jsonb language sql as $$
  select jsonb_build_object('sub', u.id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_sess, 'app_metadata', jsonb_build_object('demo', true))
    from auth.users u where lower(u.email) = lower(p_email) $$;
create function pg_temp.act(p_claims jsonb, p_slug text) returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', p_claims::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); perform set_config('request.headers', '{}', true); end $$;
grant execute on function pg_temp.su() to authenticated;

-- What a call leaves behind: the attempt row, the events and audit rows written after the marks.
create function pg_temp.trace(p_att bigint, p_ev bigint, p_au bigint) returns jsonb language sql as $$
  select jsonb_build_object(
    'attempt', (select to_jsonb(x) from exam.test_attempt x where x.id = p_att),
    'events', (select coalesce(jsonb_agg(jsonb_build_array(e.kind, e.data) order by e.id), '[]') from exam.test_event e where e.attempt_id = p_att and e.id > p_ev),
    'audit', (select coalesce(jsonb_agg(jsonb_build_array(a.actor_id, a.actor_role, a.action, a.entity, a.entity_id, a.diff, host(a.ip), a.ua, a.country) order by a.id), '[]')
                from audit.access_event a where a.id > p_au)) $$;

-- One call made directly (then undone) and through the room (kept): returns null when both end the same, else the difference.
create function pg_temp.same(p_item jsonb) returns text language plpgsql as $$
declare v_att bigint := (p_item ->> 'a')::bigint; ev bigint; au bigint; e1 text; e2 text; d1 jsonb; d2 jsonb; t1 jsonb; t2 jsonb; r jsonb;
begin
  perform pg_temp.su();
  ev := coalesce((select max(id) from exam.test_event), 0); au := coalesce((select max(id) from audit.access_event), 0);
  begin
    perform set_config('request.jwt.claims', (p_item -> 'c')::text, true);
    perform set_config('request.headers', (p_item -> 'h')::text, true);
    perform set_config('role', 'authenticated', true);
    begin
      if p_item ->> 'op' = 'save' then perform public.save_test_answer(v_att, (p_item ->> 'q')::bigint, nullif(p_item -> 'v', 'null'::jsonb));
      else d1 := public.test_ping(v_att, (p_item ->> 'pos')::int, (p_item ->> 'vis')::boolean, (p_item ->> 'lat')::float8, (p_item ->> 'lng')::float8, (p_item ->> 'acc')::float8); end if;
      e1 := 'ok';
    exception when others then e1 := sqlerrm; end;
    perform pg_temp.su();
    t1 := pg_temp.trace(v_att, ev, au);
    raise exception 'undo-0845';
  exception when others then if sqlerrm <> 'undo-0845' then raise; end if; end;
  perform pg_temp.su();
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true);
  perform set_config('role', 'service_role', true);
  r := public.exam_room_run(jsonb_build_array(p_item)) -> 0;
  perform pg_temp.su();
  e2 := case when (r ->> 'ok')::boolean then 'ok' else r ->> 'error' end; d2 := r -> 'data';
  t2 := pg_temp.trace(v_att, ev, au);
  if e1 is distinct from e2 then return format('answer: directly "%s", room "%s"', e1, e2); end if;
  if d1 is distinct from d2 then return format('check-in: directly %s, room %s', d1, d2); end if;
  if t1 is distinct from t2 then return format('left behind: directly %s, room %s', left(t1::text, 400), left(t2::text, 400)); end if;
  if current_setting('request.jwt.claims', true) <> '{}' then return 'the claims were not put back'; end if;
  return null;
end $$;

do $$
declare
  v_stu uuid := (select id from auth.users where email = 'student@westbridge.kv.demo');
  s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid(); c1 jsonb; c2 jsonb; h jsonb; cp jsonb; v_other jsonb; v_osess uuid := gen_random_uuid();
  v_t1 bigint; v_t2 bigint; j jsonb; v_a1 bigint; v_a2 bigint; v_num bigint; v_single bigint; v_multi bigint; v_long bigint; v_file bigint; v_q2a bigint; v_q2b bigint;
  v_bad text := ''; v_n int := 0; x text; r jsonb; v_ou uuid; v_oa bigint; v_items jsonb; t0 timestamptz; v_ms1 numeric; v_ms2 numeric;
  cases jsonb[];
  it jsonb;
begin
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s1, v_stu, now(), now()), (s2, v_stu, now(), now());
  c1 := pg_temp.claims('student@westbridge.kv.demo', s1); c2 := pg_temp.claims('student@westbridge.kv.demo', s2);
  h := jsonb_build_object('x-campustwin-school', 'westbridge-north', 'cf-connecting-ip', '203.0.113.77', 'cf-ipcountry', 'IN', 'user-agent', 'Mozilla/5.0 (X11; Linux x86_64) Firefox/130.0');

  -- two tests: an open one, and one with an allowed network and no going back
  cp := pg_temp.claims('professor@westbridge.kv.demo', null);
  perform pg_temp.act(cp, 'westbridge-north');
  v_t1 := public.save_test(null, jsonb_build_object('subject_id', 93, 'section_ids', jsonb_build_array(151), 'title', '0845 open', 'instructions', 'x',
    'opens_at', now() - interval '1 minute', 'closes_at', now() + interval '1 hour', 'minutes', 30, 'attempts', 1, 'show_answers', 'after_submit',
    'questions', jsonb_build_array(
      jsonb_build_object('kind', 'number', 'prompt', 'N', 'answer', jsonb_build_object('value', 3.14, 'tolerance', 0.01), 'marks', 1),
      jsonb_build_object('kind', 'single', 'prompt', 'S', 'options', jsonb_build_array('x', 'y'), 'answer', 1, 'marks', 1),
      jsonb_build_object('kind', 'multi', 'prompt', 'M', 'options', jsonb_build_array('a', 'b', 'c'), 'answer', jsonb_build_array(0, 2), 'marks', 1),
      jsonb_build_object('kind', 'long', 'prompt', 'L', 'marks', 5),
      jsonb_build_object('kind', 'file', 'prompt', 'F', 'marks', 3))));
  perform public.publish_test(v_t1, true);
  v_t2 := public.save_test(null, jsonb_build_object('subject_id', 93, 'section_ids', jsonb_build_array(151), 'title', '0845 lab', 'instructions', 'x',
    'opens_at', now() - interval '1 minute', 'closes_at', now() + interval '1 hour', 'minutes', 30, 'attempts', 1, 'show_answers', 'after_submit',
    'one_per_page', true, 'no_back', true, 'allowed_ips', jsonb_build_array('10.0.0.0/8'),
    'questions', jsonb_build_array(
      jsonb_build_object('kind', 'truefalse', 'prompt', 'A', 'answer', true, 'marks', 1),
      jsonb_build_object('kind', 'truefalse', 'prompt', 'B', 'answer', false, 'marks', 1))));
  perform public.publish_test(v_t2, true);

  -- the switch: off at first, set by the teacher, told by test_admit
  if (select room from exam.test_paper where id = v_t1) then raise exception 'FAIL the room is on by default'; end if;
  perform public.set_test_room(v_t1, true);
  if not (select room from exam.test_paper where id = v_t1) then raise exception 'FAIL the switch did not turn the room on'; end if;
  perform pg_temp.act(c1, 'westbridge-north');
  begin perform public.set_test_room(v_t1, false); raise exception 'FAIL a student switched the room';
  exception when others then if sqlerrm not like '%Unknown test%' then raise; end if; end;

  -- the student is admitted and starts both
  perform pg_temp.su();
  j := public.test_admit(v_stu, s1, v_t1, '10.20.30.40', 'Mozilla/5.0 Chrome/120');
  if (j ->> 'room')::boolean is distinct from true then raise exception 'FAIL test_admit does not tell the room: %', j; end if;
  j := public.test_admit(v_stu, s1, v_t2, '10.20.30.40', 'Mozilla/5.0 Chrome/120');
  if (j ->> 'room')::boolean is distinct from false then raise exception 'FAIL test_admit room for a test without it: %', j; end if;
  perform pg_temp.act(c1, 'westbridge-north');
  v_a1 := (public.start_test(v_t1, null, '{}') ->> 'attempt')::bigint;
  v_a2 := (public.start_test(v_t2, null, '{}') ->> 'attempt')::bigint;
  if v_a1 is null or v_a2 is null then raise exception 'FAIL start % %', v_a1, v_a2; end if;
  perform pg_temp.su();
  select id into v_num from exam.test_question where test_id = v_t1 and kind = 'number';
  select id into v_single from exam.test_question where test_id = v_t1 and kind = 'single';
  select id into v_multi from exam.test_question where test_id = v_t1 and kind = 'multi';
  select id into v_long from exam.test_question where test_id = v_t1 and kind = 'long';
  select id into v_file from exam.test_question where test_id = v_t1 and kind = 'file';
  select (select id from exam.test_question where test_id = v_t2 and id = (select order_ids[1] from exam.test_attempt where id = v_a2)),
         (select id from exam.test_question where test_id = v_t2 and id = (select order_ids[2] from exam.test_attempt where id = v_a2)) into v_q2a, v_q2b;
  -- another student of the school with a sign-in (for "another student's attempt")
  select p.id into v_ou from public.profile p where p.role = 'student' and p.school_id = (select school_id from exam.test_paper where id = v_t1) and p.id <> v_stu limit 1;
  insert into auth.sessions (id, user_id, created_at, updated_at) values (v_osess, v_ou, now(), now());
  v_other := jsonb_build_object('sub', v_ou, 'role', 'authenticated', 'aal', 'aal2', 'session_id', v_osess, 'app_metadata', jsonb_build_object('demo', true));

  -- 1. answers and refusals while the attempt is open
  cases := array[
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_num, 'v', '3.14'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_single, 'v', '1'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_multi, 'v', '[0, 2]'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_multi, 'v', '[]'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_single, 'v', 'null'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_single),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_long, 'v', to_jsonb(repeat('word ', 2000))),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_long, 'v', to_jsonb(repeat('x', 40001))),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_num, 'v', to_jsonb(repeat('9', 6001))),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_file, 'v', '{"key": "x"}'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_single, 'v', '"abc"'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_q2a, 'v', 'true'::jsonb),
    jsonb_build_object('op', 'save', 'c', v_other, 'h', h, 'a', v_a1, 'q', v_num, 'v', '1'::jsonb),
    jsonb_build_object('op', 'save', 'c', c2, 'h', h, 'a', v_a1, 'q', v_num, 'v', '2'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h - 'x-campustwin-school', 'a', v_a1, 'q', v_num, 'v', '5'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h || '{"x-campustwin-school": "no-such-school"}', 'a', v_a1, 'q', v_num, 'v', '6'::jsonb),
    jsonb_build_object('op', 'ping', 'c', c1, 'h', h, 'a', v_a1, 'pos', 2, 'vis', true),
    jsonb_build_object('op', 'ping', 'c', c1, 'h', h, 'a', v_a1, 'pos', 3, 'vis', false, 'lat', 28.61, 'lng', 77.2, 'acc', 12),
    jsonb_build_object('op', 'ping', 'c', c1, 'h', h, 'a', v_a1, 'pos', 3, 'vis', true, 'lat', 28.62, 'lng', 77.21, 'acc', 9),
    jsonb_build_object('op', 'ping', 'c', c2, 'h', h, 'a', v_a1, 'pos', 1, 'vis', true),
    -- the lab test: no going back, then the network
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a2, 'q', v_q2b, 'v', 'true'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a2, 'q', v_q2a, 'v', 'true'::jsonb)];
  foreach it in array cases loop
    v_n := v_n + 1; x := pg_temp.same(it);
    if x is not null then v_bad := left(v_bad || format(' [%s %s q%s: %s]', v_n, it ->> 'op', it ->> 'q', x), 3000); end if;
  end loop;
  perform pg_temp.su();
  update exam.test_admission set at = now() - interval '8 minutes' where test_id = v_t2;
  v_n := v_n + 1; x := pg_temp.same(jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a2, 'q', v_q2a, 'v', 'false'::jsonb));
  if x is not null then v_bad := v_bad || format(' [network again: %s]', x); end if;
  perform pg_temp.su();
  update exam.test_admission set at = now(), ip = '198.51.100.9' where test_id = v_t2;
  v_n := v_n + 1; x := pg_temp.same(jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a2, 'q', v_q2a, 'v', 'false'::jsonb));
  if x is not null then v_bad := v_bad || format(' [allowed network: %s]', x); end if;
  -- time up, then submitted
  perform pg_temp.su();
  update exam.test_attempt set deadline = now() - interval '1 second' where id = v_a1;
  v_n := v_n + 1; x := pg_temp.same(jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_num, 'v', '7'::jsonb));
  if x is not null then v_bad := v_bad || format(' [time up: %s]', x); end if;
  v_n := v_n + 1; x := pg_temp.same(jsonb_build_object('op', 'ping', 'c', c1, 'h', h, 'a', v_a1, 'pos', 1, 'vis', true));
  if x is not null then v_bad := v_bad || format(' [check-in after time: %s]', x); end if;
  perform pg_temp.su();
  update exam.test_attempt set deadline = now() + interval '20 minutes', submitted_at = now() where id = v_a1;
  v_n := v_n + 1; x := pg_temp.same(jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_num, 'v', '8'::jsonb));
  if x is not null then v_bad := v_bad || format(' [submitted: %s]', x); end if;
  if v_bad <> '' then raise exception 'FAIL the room differs from the direct call:%', v_bad; end if;

  -- the refusals really were refusals (the comparison above would pass if both had wrongly accepted)
  perform pg_temp.su();
  update exam.test_attempt set submitted_at = null where id = v_a1;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); perform set_config('role', 'service_role', true);
  r := public.exam_room_run(jsonb_build_array(
    jsonb_build_object('op', 'save', 'c', c2, 'h', h, 'a', v_a1, 'q', v_num, 'v', '2'::jsonb),
    jsonb_build_object('op', 'save', 'c', v_other, 'h', h, 'a', v_a1, 'q', v_num, 'v', '2'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_single, 'v', '"abc"'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_num, 'v', '42'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1 || '{"role": "anon"}', 'h', h, 'a', v_a1, 'q', v_num, 'v', '1'::jsonb),
    jsonb_build_object('op', 'save', 'c', c1 - 'sub', 'h', h, 'a', v_a1, 'q', v_num, 'v', '1'::jsonb),
    jsonb_build_object('op', 'drop', 'c', c1, 'h', h, 'a', v_a1),
    jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_long, 'v', '"after the refusals"'::jsonb)));
  perform pg_temp.su();
  if r -> 0 ->> 'error' not like '%another device%' or r -> 1 ->> 'error' <> 'Unknown attempt' or r -> 2 ->> 'error' not like '%does not fit%'
     or (r -> 3 ->> 'ok')::boolean is not true or r -> 4 ->> 'error' <> 'Sign in again' or r -> 5 ->> 'error' <> 'Sign in again'
     or r -> 6 ->> 'error' <> 'Unknown call' or (r -> 7 ->> 'ok')::boolean is not true or r -> 0 ->> 'code' <> 'P0001' then
    raise exception 'FAIL several students in one call: %', r;
  end if;
  if (select answers ->> v_num::text from exam.test_attempt where id = v_a1) <> '42' or (select answers ->> v_long::text from exam.test_attempt where id = v_a1) <> 'after the refusals' then
    raise exception 'FAIL the accepted answers of a mixed call were not kept: %', (select answers from exam.test_attempt where id = v_a1);
  end if;

  -- more than 50 items; not callable by a signed-in person or a visitor
  begin
    perform public.exam_room_run((select jsonb_agg(jsonb_build_object('op', 'ping', 'c', c1, 'h', h, 'a', v_a1, 'pos', 1, 'vis', true)) from generate_series(1, 51)));
    raise exception 'FAIL 51 items were taken';
  exception when others then if sqlerrm not like '%up to 50%' then raise; end if; end;
  perform pg_temp.su();
  if has_function_privilege('authenticated', 'public.exam_room_run(jsonb)', 'execute') or has_function_privilege('anon', 'public.exam_room_run(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.exam_room_run(jsonb)', 'execute') then
    raise exception 'FAIL who may call the room';
  end if;

  -- the cost: 40 answers one by one as the student, and the same 40 in one call through the room
  t0 := clock_timestamp();
  perform pg_temp.act(c1, 'westbridge-north'); perform set_config('role', 'authenticated', true);
  for i in 1..40 loop perform public.save_test_answer(v_a1, v_num, to_jsonb(i)); end loop;
  perform pg_temp.su();
  v_ms1 := extract(epoch from clock_timestamp() - t0) * 1000;
  v_items := (select jsonb_agg(jsonb_build_object('op', 'save', 'c', c1, 'h', h, 'a', v_a1, 'q', v_num, 'v', to_jsonb(i))) from generate_series(1, 40) i);
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); perform set_config('role', 'service_role', true);
  t0 := clock_timestamp();
  r := public.exam_room_run(v_items);
  v_ms2 := extract(epoch from clock_timestamp() - t0) * 1000;
  perform pg_temp.su();
  if exists (select 1 from jsonb_array_elements(r) e where not (e ->> 'ok')::boolean) then raise exception 'FAIL the timed batch: %', r; end if;
  raise notice 'test-0845: 40 answers: % ms one by one inside the database, % ms in one room call (the data API''s own work per call is saved on top)', round(v_ms1, 1), round(v_ms2, 1);
  raise notice 'test-0845 OK: % calls ended the same through the room as directly; mixed students, refusals, limits and access checked', v_n;
end $$;
rollback;
