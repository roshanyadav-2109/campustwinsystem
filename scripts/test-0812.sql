-- Self-test for 0812 (TALK spaces from data). Westbridge North (14) is a campus of the Westbridge university TALK;
-- Meridian (11) has its own TALK. Promotion (Past), a mid-semester move (Earlier, read up to the move), a withdrawn
-- course, a student who left, notices style, isolation and grants. Rolled back.
begin;
do $$ declare
  su uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  k1 bigint; k2 bigint; k5 bigint; v_t bigint; v_sec bigint; v_sec2 bigint; v_sec3 bigint; v_year bigint; v_y0 bigint; v_reg bigint;
  v_class bigint; v_past bigint; v_course bigint; v_campus bigint; v_cat bigint; th_old bigint; th_new bigint; j jsonb; n int; rs record; f record; ok boolean;
begin
  -- grants: definer functions with an empty search_path; nothing for anon; tables and helpers closed
  for f in select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and p.proname in ('talk_my_spaces', 'talk_space_view', 'talk_space_topics', 'talk_space_members', 'talk_space_pinned', 'talk_space_follow') loop
    if not f.prosecdef or not ('search_path=""' = any (f.proconfig)) then raise exception 'FAIL % not definer with empty search_path', f.proname; end if;
  end loop;
  if has_function_privilege('anon', 'public.talk_my_spaces()', 'execute') or has_function_privilege('authenticated', 'app.talk_rooms_for(bigint, bigint, bigint, bigint, boolean, bigint)', 'execute')
     or has_function_privilege('authenticated', 'app.talk_gate(bigint, bigint, boolean)', 'execute') then raise exception 'FAIL grants'; end if;
  if has_table_privilege('authenticated', 'talk.talk_room', 'select') or has_table_privilege('authenticated', 'talk.talk_section_move', 'select') then raise exception 'FAIL tables readable'; end if;

  -- a North student with a current section and a course registration; a classmate in another section; their teacher
  select y.id into v_year from public.academic_year y where y.school_id = 14 and y.is_current;
  select e.student_id, e.section_id into k1, v_sec from public.student_enrollment e join public.student s on s.id = e.student_id
   where e.school_id = 14 and e.academic_year_id = v_year and s.status = 'active' and not exists (select 1 from public.profile p where p.student_id = s.id)
     and exists (select 1 from acad.course_registration r where r.student_id = s.id and r.status = 'approved' and r.withdrawn_at is null)
     and exists (select 1 from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id where a.section_id = e.section_id and a.academic_year_id = v_year
                   and not exists (select 1 from public.profile p where p.staff_id = sf.id) and sf.role::text in ('subject_teacher', 'class_teacher'))
   order by e.student_id limit 1;
  select e.student_id, e.section_id into k2, v_sec2 from public.student_enrollment e join public.student s on s.id = e.student_id
   where e.school_id = 14 and e.academic_year_id = v_year and e.section_id <> v_sec and s.status = 'active'
     and not exists (select 1 from public.profile p where p.student_id = s.id) order by e.student_id limit 1;
  select a.staff_id into v_t from public.teacher_allotment a join public.staff sf on sf.id = a.staff_id
   where a.section_id = v_sec and a.academic_year_id = v_year and not exists (select 1 from public.profile p where p.staff_id = sf.id)
     and sf.role::text in ('subject_teacher', 'class_teacher') order by a.is_class_teacher desc, a.staff_id limit 1;
  select st.id into k5 from public.student st where st.school_id = 11 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  if k1 is null or k2 is null or v_t is null or k5 is null then raise exception 'FAIL sample people missing % % % %', k1, k2, v_t, k5; end if;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk812-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su, ou, tu, mu]) x;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA812 S', 14, k1), (ou, 'student', 'QA812 O', 14, k2), (mu, 'student', 'QA812 M', 11, k5);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA812 T', 14, v_t);

  -- an older year in which the student was in another section (promotion → Past)
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (14, 'QA 2025-26', '2025-06-01', '2026-05-31', false) returning id into v_y0;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, k1, v_y0, v_sec2, 1, 'active');

  -- the student's spaces: campus, this year's class (current, notices: cannot ask), last year's class (past), courses
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_my_spaces();
  select (x ->> 'id')::bigint into v_class from jsonb_array_elements(j) x where x ->> 'kind' = 'class' and x ->> 'state' = 'current';
  select (x ->> 'id')::bigint into v_past from jsonb_array_elements(j) x where x ->> 'kind' = 'class' and x ->> 'state' = 'past' and x ->> 'year' = 'QA 2025-26';
  select (x ->> 'id')::bigint into v_course from jsonb_array_elements(j) x where x ->> 'kind' = 'course' and x ->> 'state' = 'current' limit 1;
  select (x ->> 'id')::bigint into v_campus from jsonb_array_elements(j) x where x ->> 'kind' = 'campus' and x ->> 'state' = 'current';
  if v_class is null or v_past is null or v_course is null or v_campus is null then raise exception 'FAIL spaces % % % % %', v_class, v_past, v_course, v_campus, j; end if;
  j := public.talk_space_view(v_class);
  if (j ->> 'can_ask')::boolean or not (j ->> 'can_post')::boolean or j ->> 'style' <> 'notices' then raise exception 'FAIL class notices for a student %', j; end if;
  if (public.talk_space_view(v_course) ->> 'can_ask')::boolean is not true then raise exception 'FAIL course forum: a student can ask'; end if;
  if (public.talk_space_view(v_past) ->> 'can_post')::boolean is not true then raise exception 'FAIL past spaces stay open for posting'; end if;
  if (public.talk_space_members(v_class) ->> 'student_count')::int < 1 then raise exception 'FAIL members'; end if;
  -- following by default; unfollow and back
  if (public.talk_space_view(v_class) ->> 'following')::boolean is not true then raise exception 'FAIL follows by default'; end if;
  perform public.talk_space_follow(v_class, false, null);
  if (public.talk_space_view(v_class) ->> 'following')::boolean then raise exception 'FAIL unfollow'; end if;
  perform public.talk_space_follow(v_class, true, 'all');

  -- the teacher: the same class space is current and they may start topics
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true);
  j := public.talk_my_spaces();
  if not exists (select 1 from jsonb_array_elements(j) x where (x ->> 'id')::bigint = v_class and x ->> 'state' = 'current') then raise exception 'FAIL teacher sees the class %', j; end if;
  if (public.talk_space_view(v_class) ->> 'can_ask')::boolean is not true then raise exception 'FAIL teacher can post notices'; end if;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c order by (c ->> 'answers')::boolean desc limit 1;
  th_old := public.talk_post_thread(v_cat, 'QA812 old notice', 'Before the move', '{}', '{}');
  th_new := public.talk_post_thread(v_cat, 'QA812 new notice', 'After the move', '{}', '{}');
  reset role;
  update talk.talk_thread set room_id = v_class, created_at = now() - interval '2 hours', last_activity_at = now() - interval '2 hours' where id = th_old;
  update talk.talk_thread set room_id = v_class, created_at = now(), last_activity_at = now() where id = th_new;

  -- the classmate in another section cannot open the class space or its topics
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.talk_space_view(v_class); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another section opened the class space'; end if;
  ok := false; begin perform app.talk_gate(th_old, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL gate let another section read'; end if;

  -- the student reads both notices; then moves section mid-semester
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true);
  perform app.talk_gate(th_old, null, true);
  perform app.talk_gate(th_new, null, true);
  select s.id into v_sec3 from public.section s where s.school_id = 14 and s.id not in (v_sec, v_sec2) order by s.id limit 1;
  perform set_config('request.jwt.claims', '', true);   -- the office moves the student
  update public.student_enrollment set section_id = v_sec3 where student_id = k1 and academic_year_id = v_year;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true);
  select count(*) into n from talk.talk_section_move m where m.student_id = k1 and m.from_section = v_sec and m.to_section = v_sec3;
  if n <> 1 then raise exception 'FAIL move recorded %', n; end if;
  update talk.talk_section_move set moved_at = now() - interval '1 hour' where student_id = k1 and from_section = v_sec;
  select * into rs from app.talk_room_state(v_class);
  if rs.state <> 'earlier' or rs.until_at is null then raise exception 'FAIL earlier state %', rs.state; end if;
  perform app.talk_gate(th_old, null, false);                       -- written before the move: readable
  ok := false; begin perform app.talk_gate(th_old, null, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL earlier space must be read-only'; end if;
  ok := false; begin perform app.talk_gate(th_new, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a topic written after the move is hidden'; end if;
  set local role authenticated;
  j := public.talk_space_topics(v_class, null);
  if exists (select 1 from jsonb_array_elements(j) x where (x ->> 'id')::bigint = th_new) or not exists (select 1 from jsonb_array_elements(j) x where (x ->> 'id')::bigint = th_old)
    then raise exception 'FAIL earlier topics cut off at the move %', j; end if;
  if (public.talk_space_view(v_class) ->> 'can_post')::boolean then raise exception 'FAIL earlier: no posting'; end if;
  j := public.talk_my_spaces();
  if not exists (select 1 from jsonb_array_elements(j) x where (x ->> 'id')::bigint = v_class and x ->> 'state' = 'earlier') then raise exception 'FAIL earlier listed'; end if;
  if not exists (select 1 from jsonb_array_elements(j) x where x ->> 'kind' = 'class' and x ->> 'state' = 'current' and (x ->> 'id')::bigint <> v_class) then raise exception 'FAIL new section is current'; end if;

  -- a withdrawn course ends access
  reset role;
  update acad.course_registration r set withdrawn_at = now() from acad.programme_course pc, talk.talk_room rm
   where r.student_id = k1 and pc.id = r.programme_course_id and rm.id = v_course and pc.course_id = rm.course_id and r.semester_id = rm.semester_id;
  set local role authenticated;
  ok := false; begin perform public.talk_space_view(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL withdrawn course still open'; end if;

  -- another institution's TALK cannot see it
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true);
  ok := false; begin perform public.talk_space_view(v_campus); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Meridian opened a Westbridge space'; end if;

  -- a student who left has nothing
  reset role;
  perform set_config('request.jwt.claims', '', true);
  update public.student set status = 'discontinued' where id = k1;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_my_spaces(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student who left still has spaces'; end if;
  reset role;
  raise notice 'test-0812 PASS';
end $$;
rollback;
