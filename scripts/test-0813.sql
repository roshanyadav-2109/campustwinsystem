-- Self-test for 0813 (every TALK function checks the thread's space). Westbridge North (14). Rolled back.
begin;
do $$ declare
  su uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  k1 bigint; k2 bigint; v_t bigint; v_sec bigint; v_sec3 bigint; v_year bigint; v_class bigint; v_cat bigint;
  th bigint; th2 bigint; rp_before bigint; rp_after bigint; j jsonb; n int; ok boolean;
begin
  select y.id into v_year from public.academic_year y where y.school_id = 14 and y.is_current;
  select e.student_id, e.section_id into k1, v_sec from public.student_enrollment e join public.student s on s.id = e.student_id
   where e.school_id = 14 and e.academic_year_id = v_year and s.status = 'active' and not exists (select 1 from public.profile p where p.student_id = s.id)
     and exists (select 1 from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id where a.section_id = e.section_id and a.academic_year_id = v_year
                   and not exists (select 1 from public.profile p where p.staff_id = sf.id) and sf.role::text in ('subject_teacher', 'class_teacher'))
   order by e.student_id limit 1;
  select e.student_id into k2 from public.student_enrollment e join public.student s on s.id = e.student_id
   where e.school_id = 14 and e.academic_year_id = v_year and e.section_id <> v_sec and s.status = 'active'
     and not exists (select 1 from public.profile p where p.student_id = s.id) order by e.student_id limit 1;
  select a.staff_id into v_t from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id
   where a.section_id = v_sec and a.academic_year_id = v_year and not exists (select 1 from public.profile p where p.staff_id = sf.id)
     and sf.role::text in ('subject_teacher', 'class_teacher') order by a.is_class_teacher desc, a.staff_id limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk813-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su, ou, tu]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA813 S', 14, k1), (ou, 'student', 'QA813 O', 14, k2);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA813 T', 14, v_t);

  -- the teacher posts a notice in the class space
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  select (x ->> 'id')::bigint into v_class from jsonb_array_elements(public.talk_my_spaces()) x where x ->> 'kind' = 'class' and x ->> 'state' = 'current' limit 1;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c order by (c ->> 'answers')::boolean desc limit 1;
  th := public.talk_post_thread(v_cat, 'QA813 class notice', 'Read this', '{}', '{}');
  reset role;
  -- the student's class: make sure it is the same space
  select r.id into v_class from talk.talk_room r where r.kind = 'class' and r.section_id = v_sec and r.academic_year_id = v_year;
  update talk.talk_thread set room_id = v_class, created_at = now() - interval '3 hours', last_activity_at = now() - interval '3 hours' where id = th;

  -- another section: not in the list, cannot open, reply, vote, bookmark or follow
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, null) x where x.id = th;
  if n <> 0 then raise exception 'FAIL listed for another section'; end if;
  select count(*) into n from public.talk_threads(null, null, null, 'latest', null, 0, null) x where x.id = th;
  if n <> 0 then raise exception 'FAIL old list shows it to another section'; end if;
  ok := false; begin perform public.talk_thread_view(th); exception when others then ok := true; end; if not ok then raise exception 'FAIL view'; end if;
  ok := false; begin perform public.talk_post_reply(th, 'hi'); exception when others then ok := true; end; if not ok then raise exception 'FAIL reply'; end if;
  ok := false; begin perform public.talk_vote(th, null); exception when others then ok := true; end; if not ok then raise exception 'FAIL vote'; end if;
  ok := false; begin perform public.talk_bookmark(th, true); exception when others then ok := true; end; if not ok then raise exception 'FAIL bookmark'; end if;
  ok := false; begin perform public.talk_follow(th, true); exception when others then ok := true; end; if not ok then raise exception 'FAIL follow'; end if;
  ok := false; begin perform public.talk_flag(th, null, 'spam'); exception when others then ok := true; end; if not ok then raise exception 'FAIL flag'; end if;

  -- the student: listed, can reply; mentioning someone outside the space is refused
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true);
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, null) x where x.id = th;
  if n <> 1 then raise exception 'FAIL not listed for the class'; end if;
  ok := false; begin perform public.talk_post_reply(th, 'cc @[st:' || k2 || ']'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL mentioned someone outside the space'; end if;
  rp_before := public.talk_post_reply(th, 'Thanks, noted.');
  j := public.talk_thread_view(th);
  if (j -> 'room' ->> 'id')::bigint <> v_class or (j ->> 'can_reply')::boolean is not true then raise exception 'FAIL view names the space %', j - 'replies'; end if;
  reset role;
  update talk.talk_reply set created_at = now() - interval '2 hours' where id = rp_before;

  -- the student moves section; later the teacher replies and posts again
  perform set_config('request.jwt.claims', '', true);
  select s.id into v_sec3 from public.section s where s.school_id = 14 and s.id <> v_sec order by s.id limit 1;
  update public.student_enrollment set section_id = v_sec3 where student_id = k1 and academic_year_id = v_year;
  update talk.talk_section_move set moved_at = now() - interval '1 hour' where student_id = k1 and from_section = v_sec;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  rp_after := public.talk_post_reply(th, 'One more thing after the move.');
  th2 := public.talk_post_thread(v_cat, 'QA813 later notice', 'After the move', '{}', '{}');
  reset role;
  update talk.talk_thread set room_id = v_class where id = th2;

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_thread_view(th);
  if (j ->> 'can_reply')::boolean or (j ->> 'can_vote')::boolean then raise exception 'FAIL earlier is read-only'; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'replies') r where (r ->> 'id')::bigint = rp_before)
     or exists (select 1 from jsonb_array_elements(j -> 'replies') r where (r ->> 'id')::bigint = rp_after) then raise exception 'FAIL replies cut at the move %', j -> 'replies'; end if;
  ok := false; begin perform public.talk_post_reply(th, 'Can I still reply?'); exception when others then ok := true; end; if not ok then raise exception 'FAIL earlier reply'; end if;
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, null) x where x.id = th;
  if n <> 1 then raise exception 'FAIL earlier topic still listed'; end if;
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, null) x where x.id = th2;
  if n <> 0 then raise exception 'FAIL topic after the move listed'; end if;
  ok := false; begin perform public.talk_thread_view(th2); exception when others then ok := true; end; if not ok then raise exception 'FAIL topic after the move opens'; end if;
  perform public.talk_unread_count();
  reset role;
  raise notice 'test-0813 PASS';
end $$;
rollback;
