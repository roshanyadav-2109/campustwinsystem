-- Self-test for 0819: a member of another campus sees the count of students, not their names. Rolled back.
begin;
do $$ declare su uuid := gen_random_uuid(); k5 bigint; v_room bigint; j jsonb;
begin
  select st.id into k5 from public.student st where st.school_id = 15 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select r.id into v_room from talk.talk_room r where r.kind = 'campus' and r.school_id = 14;
  insert into auth.users (id, email, aud, role) values (su, 'qa-talk819-' || su || '@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA819', 15, k5);
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_space_members(v_room);
  if jsonb_array_length(j -> 'students') <> 0 or (j ->> 'student_count')::int < 1 then raise exception 'FAIL open space shows names %', left(j::text, 300); end if;
  reset role;
  raise notice 'test-0819 PASS';
end $$;
rollback;
