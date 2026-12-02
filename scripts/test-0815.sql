-- Self-test for 0815 (TALK insights and nudge). Westbridge North (14). Rolled back.
begin;
do $$ declare
  su uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); ou uuid := gen_random_uuid();
  v_course bigint; k1 bigint; k2 bigint; v_t bigint; v_room bigint; v_cat bigint; th bigint; j jsonb; ok boolean;
begin
  if has_function_privilege('anon', 'public.talk_insights(bigint, text)', 'execute') or has_function_privilege('anon', 'public.talk_my_insights(text)', 'execute')
     or has_function_privilege('anon', 'public.talk_nudge(bigint)', 'execute') then raise exception 'FAIL grants'; end if;
  -- a course with a registered student and its teacher
  select cr.student_id, pc.course_id into k1, v_course from acad.course_registration cr join acad.programme_course pc on pc.id = cr.programme_course_id
    join public.semester sm on sm.id = cr.semester_id and sm.is_current join public.student s on s.id = cr.student_id
   where cr.school_id = 14 and cr.status = 'approved' and cr.withdrawn_at is null and s.status = 'active' and not exists (select 1 from public.profile p where p.student_id = s.id)
     and exists (select 1 from public.subject sb join public.teacher_allotment a on a.subject_id = sb.id join public.staff sf on sf.id = a.staff_id
                  where sb.course_id = pc.course_id and not exists (select 1 from public.profile p where p.staff_id = sf.id) and sf.role::text in ('subject_teacher', 'class_teacher'))
   order by cr.student_id limit 1;
  select a.staff_id into v_t from public.subject sb join public.teacher_allotment a on a.subject_id = sb.id join public.staff sf on sf.id = a.staff_id
   where sb.course_id = v_course and not exists (select 1 from public.profile p where p.staff_id = sf.id) and sf.role::text in ('subject_teacher', 'class_teacher') order by a.staff_id limit 1;
  select st.id into k2 from public.student st where st.school_id = 14 and st.status = 'active' and st.id <> k1 and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk815-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su, tu, ou]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA815 S', 14, k1), (ou, 'student', 'QA815 O', 14, k2);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA815 T', 14, v_t);

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_my_spaces();
  reset role;
  select r.id into v_room from talk.talk_room r join public.semester sm on sm.id = r.semester_id and sm.is_current where r.kind = 'course' and r.course_id = v_course and r.school_id = 14;
  set local role authenticated;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c where (c ->> 'answers')::boolean limit 1;
  th := public.talk_post_thread(v_cat, 'QA815 doubt', 'Why?', '{}', '{}');
  reset role;
  update talk.talk_thread set room_id = v_room where id = th;
  set local role authenticated;
  -- a student sees only their own numbers
  ok := false; begin perform public.talk_insights(v_room, 'month'); exception when others then ok := true; end; if not ok then raise exception 'FAIL student read space insights'; end if;
  j := public.talk_my_insights('month');
  if (j -> 'tiles' ->> 'asked')::int < 1 or jsonb_array_length(j -> 'unanswered') < 1 or jsonb_array_length(j -> 'per_week') < 1 then raise exception 'FAIL my insights %', j; end if;
  -- nudge: once, by the writer only
  if public.talk_nudge(th) is not true then raise exception 'FAIL nudge'; end if;
  ok := false; begin perform public.talk_nudge(th); exception when others then ok := true; end; if not ok then raise exception 'FAIL nudged twice'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.talk_nudge(th); exception when others then ok := true; end; if not ok then raise exception 'FAIL someone else nudged'; end if;
  -- the course teacher sees the space; all spaces is for moderators
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true);
  j := public.talk_insights(v_room, 'month');
  if (j -> 'tiles' ->> 'waiting')::int < 1 or jsonb_array_length(j -> 'waiting') < 1 or jsonb_array_length(j -> 'when') <> 7 then raise exception 'FAIL course insights %', j; end if;
  perform public.talk_insights(v_room, 'semester');
  perform public.talk_insights(v_room, 'week');
  ok := false; begin perform public.talk_insights(null, 'month'); exception when others then ok := true; end; if not ok then raise exception 'FAIL a teacher read all spaces'; end if;
  reset role;
  raise notice 'test-0815 PASS';
end $$;
rollback;
