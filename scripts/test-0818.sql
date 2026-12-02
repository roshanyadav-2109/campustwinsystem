-- Self-test for 0818 (TALK: download my data, delete all my posts). Westbridge North (14). Rolled back.
begin;
do $$ declare
  au uuid := gen_random_uuid(); bu uuid := gen_random_uuid(); ka bigint; kb bigint; v_cat bigint; th bigint; th_b bigint; rp bigint; rp_b bigint; j jsonb; n int;
begin
  if has_function_privilege('anon', 'public.talk_delete_mine()', 'execute') or has_function_privilege('anon', 'public.talk_my_data()', 'execute') then raise exception 'FAIL grants'; end if;
  select st.id into ka from public.student st where st.school_id = 14 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into kb from public.student st where st.school_id = 14 and st.status = 'active' and st.id > ka and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk818-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[au, bu]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (au, 'student', 'QA818 A', 14, ka), (bu, 'student', 'QA818 B', 14, kb);
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c where (c ->> 'answers')::boolean limit 1;
  th := public.talk_post_thread(v_cat, 'QA818 mine', 'Mine', '{}', '{}');
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true);
  rp_b := public.talk_post_reply(th, 'B answers A');
  th_b := public.talk_post_thread(v_cat, 'QA818 B topic', 'B', '{}', '{}');
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true);
  rp := public.talk_post_reply(th_b, 'A answers B');
  perform public.talk_accept(rp_b);
  j := public.talk_my_data();
  if jsonb_array_length(j -> 'topics') <> 1 or jsonb_array_length(j -> 'replies') <> 1 then raise exception 'FAIL my data %', j; end if;
  j := public.talk_delete_mine();
  if (j ->> 'topics')::int <> 1 or (j ->> 'replies')::int <> 1 then raise exception 'FAIL delete counts %', j; end if;
  j := public.talk_my_data();
  if jsonb_array_length(j -> 'topics') <> 0 or jsonb_array_length(j -> 'replies') <> 0 then raise exception 'FAIL still there %', j; end if;
  reset role;
  -- the other person's reply in my topic stays; my reply in their topic is deleted with a record
  select count(*) into n from talk.talk_reply where id = rp_b and deleted_at is null;
  if n <> 1 then raise exception 'FAIL replies from others stay'; end if;
  select count(*) into n from talk.talk_post_edit where reply_id = rp and kind = 'delete';
  if n <> 1 then raise exception 'FAIL delete record'; end if;
  raise notice 'test-0818 PASS';
end $$;
rollback;
