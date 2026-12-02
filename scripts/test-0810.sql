-- Self-test for 0810 (TALK redesign: bookmarks, topics with posters/views, Solved / Bookmarks / My activity filters,
-- People, and the staff inbox). Westbridge North (14) is a campus of a university TALK; Meridian (11) has its own TALK.
-- Rolled back.
begin;
do $$ declare
  su uuid := gen_random_uuid(); pu uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  k1 bigint; k5 bigint; v_p bigint; v_cat bigint; th bigint; rp bigint; j jsonb; ok boolean; n int; v_sec bigint; v_year bigint; v_leave bigint;
  f record;
begin
  -- definer functions with an empty search_path, not for anon
  for f in select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'public' and p.proname in ('talk_bookmark', 'talk_topics', 'talk_directory', 'talk_waiting', 'talk_thread_view') loop
    if not f.prosecdef or not ('search_path=""' = any (f.proconfig)) then raise exception 'FAIL % not definer with empty search_path', f.proname; end if;
  end loop;
  if has_function_privilege('anon', 'public.talk_waiting()', 'execute') or has_function_privilege('anon', 'public.talk_topics(bigint, bigint, bigint, text, text, integer, text)', 'execute')
     or has_function_privilege('anon', 'public.talk_bookmark(bigint, boolean)', 'execute') then raise exception 'FAIL anon can execute'; end if;
  if has_table_privilege('authenticated', 'talk.talk_bookmark', 'select') then raise exception 'FAIL bookmark table readable directly'; end if;

  select st.id into k1 from public.student st where st.school_id = 14 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k5 from public.student st where st.school_id = 11 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  if k1 is null or k5 is null then raise exception 'FAIL sample people missing'; end if;
  insert into auth.users (id, email, aud, role) select x, 'qa-talk810-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su, pu, mu]) x;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA810 North Principal', 'qa-talk810-p@example.com', 'principal') returning id into v_p;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA810 Student', 14, k1), (mu, 'student', 'QA810 Meridian', 11, k5);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (pu, 'staff', 'QA810 North Principal', 14, v_p);

  -- a student posts and bookmarks; the topic list shows posters, views and bookmarked
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(public.talk_home() -> 'categories') c order by (c ->> 'answers')::boolean desc limit 1;
  th := public.talk_post_thread(v_cat, 'QA810 how do I register', 'Question text', '{}', '{}');
  perform public.talk_mark_read(th);
  if public.talk_bookmark(th, true) is not true then raise exception 'FAIL bookmark'; end if;
  perform public.talk_bookmark(th, true);   -- twice is fine
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, 'bookmarks') x where x.id = th and x.bookmarked;
  if n <> 1 then raise exception 'FAIL bookmarks filter %', n; end if;
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, 'solved') x where x.id = th;
  if n <> 0 then raise exception 'FAIL unsolved topic in Solved'; end if;
  j := public.talk_thread_view(th);
  if (j ->> 'bookmarked')::boolean is not true or (j ->> 'views')::int < 1 or j ->> 'title' <> 'QA810 how do I register' then raise exception 'FAIL view extras %', j - 'replies'; end if;
  -- a student is never given the staff inbox
  ok := false; begin perform public.talk_waiting(); exception when others then ok := sqlerrm = 'This is for staff'; end;
  if not ok then raise exception 'FAIL student opened the staff inbox'; end if;
  reset role;

  -- a Meridian student cannot bookmark or see Westbridge topics
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_bookmark(th, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL bookmark across TALKs'; end if;
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, null) x where x.id = th;
  if n <> 0 then raise exception 'FAIL topic visible in another TALK'; end if;
  reset role;

  -- the principal replies; the answer is accepted: Solved, My activity, posters
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  rp := public.talk_post_reply(th, 'Answer text');
  perform public.talk_accept(rp);
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, 'solved') x where x.id = th;
  if n <> 1 then raise exception 'FAIL solved filter'; end if;
  select count(*) into n from public.talk_topics(null, null, null, 'latest', null, 0, 'activity') x where x.id = th and jsonb_array_length(x.posters) = 2 and not x.bookmarked;
  if n <> 1 then raise exception 'FAIL activity / posters / own bookmark state'; end if;
  select count(*) into n from public.talk_directory() d where d.name = 'QA810 North Principal' and d.replies = 1 and d.solutions = 1;
  if n <> 1 then raise exception 'FAIL directory'; end if;
  j := public.talk_waiting();
  if not (j ? 'student_leave' and j ? 'staff_step' and j ? 'staff_final' and j ? 'desk' and j ? 'doubts') then raise exception 'FAIL inbox shape %', j; end if;
  reset role;

  -- a pending student leave at this campus reaches the head's inbox (decide_student_leave lets the head decide it)
  select e.section_id, e.academic_year_id into v_sec, v_year from public.student_enrollment e where e.student_id = k1 order by e.academic_year_id desc limit 1;
  if v_sec is null then raise exception 'FAIL sample student has no enrolment'; end if;
  begin
    insert into acad.leave_application (student_id, section_id, academic_year_id, from_date, to_date, reason, status, school_id)
    values (k1, v_sec, v_year, current_date + 30, current_date + 31, 'QA810 leave', 'pending', 14) returning id into v_leave;
    perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
    j := public.talk_waiting();
    if not exists (select 1 from jsonb_array_elements(j -> 'student_leave') x where (x ->> 'id')::bigint = v_leave) then raise exception 'FAIL leave missing from inbox'; end if;
    perform public.decide_student_leave(v_leave, 'approved', null);
    j := public.talk_waiting();
    if exists (select 1 from jsonb_array_elements(j -> 'student_leave') x where (x ->> 'id')::bigint = v_leave) then raise exception 'FAIL decided leave still waiting'; end if;
    reset role;
  end;
  raise notice 'PASS 0810';
end $$;
rollback;
