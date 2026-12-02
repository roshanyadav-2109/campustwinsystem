-- Self-test for 0811: a mentioned person finds the topic under Mentions; someone else does not. Rolled back.
begin;
do $$ declare su uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); k1 bigint; k2 bigint; v_cat bigint; th bigint; n int;
begin
  select st.id into k1 from public.student st where st.school_id = 14 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k2 from public.student st where st.school_id = 14 and st.status = 'active' and st.id <> k1 and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk811-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su, ou]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA811 A', 14, k1), (ou, 'student', 'QA811 B', 14, k2);
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c where not (c ->> 'staff_only')::boolean limit 1;
  th := public.talk_post_thread(v_cat, 'QA811 mention', 'Hello @[st:' || k2 || ']', '{}', '{}');
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, 'mentions') x where x.id = th;
  if n <> 0 then raise exception 'FAIL writer sees own mention'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, 'mentions') x where x.id = th;
  if n <> 1 then raise exception 'FAIL mentioned person misses it'; end if;
  reset role;
end $$;
rollback;
