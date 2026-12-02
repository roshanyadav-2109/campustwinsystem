-- Self-test for 0814 (TALK settings, notification rules, rankings with privacy). Westbridge North (14). Rolled back.
begin;
do $$ declare
  au uuid := gen_random_uuid(); bu uuid := gen_random_uuid();
  ka bigint; kb bigint; na text; nb text; v_cat bigint; th bigint; rp bigint; j jsonb; r jsonb; ok boolean;
begin
  if has_function_privilege('anon', 'public.talk_rankings(bigint, text, text)', 'execute') or has_function_privilege('authenticated', 'app.talk_notify_ok(uuid, text, boolean)', 'execute')
     or has_table_privilege('authenticated', 'talk.talk_pref', 'select') then raise exception 'FAIL grants'; end if;
  select st.id into ka from public.student st where st.school_id = 14 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into kb from public.student st where st.school_id = 14 and st.status = 'active' and st.id > ka and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  na := app.talk_author(null, ka); nb := app.talk_author(null, kb);
  insert into auth.users (id, email, aud, role) select x, 'qa-talk814-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[au, bu]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (au, 'student', 'QA814 A', 14, ka), (bu, 'student', 'QA814 B', 14, kb);

  -- settings: defaults, save, quiet hours and pause decide what gets through
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_pref_get();
  if (j ->> 'replies')::boolean is not true or (j ->> 'show_in_rankings')::boolean is not true or (j ->> 'new_in_spaces')::boolean then raise exception 'FAIL defaults %', j; end if;
  j := public.talk_pref_save('{"quiet_on": true, "quiet_from": "00:00", "quiet_to": "23:59", "quiet_days": [1,2,3,4,5,6,7], "replies": true}'::jsonb);
  if (j ->> 'quiet_on')::boolean is not true or j ->> 'quiet_from' <> '00:00' then raise exception 'FAIL save %', j; end if;
  ok := false; begin perform public.talk_pref_save('{"quiet_days": [9]}'::jsonb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL bad day accepted'; end if;
  reset role;
  if app.talk_notify_ok(au, 'reply', false) then raise exception 'FAIL quiet hours let a reply through'; end if;
  if not app.talk_notify_ok(au, 'mention', true) then raise exception 'FAIL a staff mention comes through quiet hours'; end if;
  update talk.talk_pref set quiet_on = false, paused_until = now() + interval '1 hour' where uid = au;
  if app.talk_notify_ok(au, 'mention', true) then raise exception 'FAIL a pause holds everything'; end if;
  update talk.talk_pref set paused_until = null, n_replies = false where uid = au;
  if app.talk_notify_ok(au, 'reply', false) or not app.talk_notify_ok(au, 'mention', false) then raise exception 'FAIL toggles'; end if;

  -- rankings: A asks, B answers, A likes and accepts the answer
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c where (c ->> 'answers')::boolean limit 1;
  th := public.talk_post_thread(v_cat, 'QA814 question', 'How?', '{}', '{}');
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true);
  rp := public.talk_post_reply(th, 'Like this.');
  perform public.talk_follow(th, true);
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true);
  perform public.talk_vote(null, rp);
  perform public.talk_accept(rp);
  j := public.talk_rankings(null, 'students', 'month');
  select x into r from jsonb_array_elements(j -> 'rows') x where x ->> 'name' = nb;
  if r is null or (r ->> 'points')::int < 14 then raise exception 'FAIL B earns accepted 10 + liked 3 + reply 1: %', j; end if;
  if (j -> 'me' ->> 'points')::int < 2 then raise exception 'FAIL A earns 2 for a followed question %', j -> 'me'; end if;
  if (select count(*) from jsonb_array_elements(j -> 'rows') x where x ? 'student_id' or x ? 'staff_id' or x ? 'id') > 0 then raise exception 'FAIL ids in the payload'; end if;
  -- B hides: others see Hidden with no class; B still sees their own name
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true);
  perform public.talk_pref_save('{"show_in_rankings": false}'::jsonb);
  j := public.talk_rankings(null, 'students', 'month');
  if not exists (select 1 from jsonb_array_elements(j -> 'rows') x where (x ->> 'me')::boolean and x ->> 'name' = nb) then raise exception 'FAIL B sees self %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true);
  j := public.talk_rankings(null, 'students', 'month');
  if exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'name' = nb) then raise exception 'FAIL hidden name shown'; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'rows') x where x ->> 'name' = 'Hidden' and (x ->> 'hidden')::boolean and x -> 'detail' = 'null'::jsonb) then raise exception 'FAIL Hidden row %', j; end if;
  -- staff are ranked separately
  if exists (select 1 from jsonb_array_elements(public.talk_rankings(null, 'staff', 'month') -> 'rows') x where x ->> 'name' = na) then raise exception 'FAIL student in the staff ranking'; end if;
  reset role;
  raise notice 'test-0814 PASS';
end $$;
rollback;
