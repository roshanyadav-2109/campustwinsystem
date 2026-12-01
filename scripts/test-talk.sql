-- Self-test for 0243 (TALK). Westbridge University (campuses 14 North, 15 City) shares one TALK; Meridian (11, a college) has
-- its own; SRM Test University (52) is another university; Greenfield (8) is a school and has no TALK. Campus A and campus B
-- students both see a thread; Meridian and SRM do not; a school student gets nothing; a college parent is refused; a
-- non-moderator cannot pin; the campus office moderates its campus; every post is named; tags, campus filter, search,
-- unanswered, accept, votes, follow and notify, report. Rolled back.
begin;
do $$ declare
  su1 uuid := gen_random_uuid(); su2 uuid := gen_random_uuid(); su3 uuid := gen_random_uuid(); su4 uuid := gen_random_uuid();
  tu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); au uuid := gen_random_uuid(); su5 uuid := gen_random_uuid(); mo uuid := gen_random_uuid();
  k1 bigint; k2 bigint; k3 bigint; k4 bigint; k5 bigint; v_t bigint; v_o bigint; v_mo bigint; v_au bigint; g11 bigint;
  j jsonb; ok boolean; n int; th bigint; th2 bigint; th3 bigint; rp bigint; v_cat bigint; v_help bigint; v_ann bigint; v_wb bigint; v_mit bigint; v_name text;
begin
  select st.id into k1 from public.student st where st.school_id = 14 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k2 from public.student st where st.school_id = 15 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k3 from public.student st where st.school_id = 8 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k4 from public.student st where st.school_id = 52 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select st.id into k5 from public.student st where st.school_id = 11 and st.status = 'active' and not exists (select 1 from public.profile p where p.student_id = st.id) order by st.id limit 1;
  select gs.guardian_id into g11 from public.guardian_student gs join public.student st on st.id = gs.student_id where st.school_id = 11
    and not exists (select 1 from public.profile p where p.guardian_id = gs.guardian_id) and not exists (select 1 from public.person_membership m where m.guardian_id = gs.guardian_id) limit 1;
  if k1 is null or k2 is null or k3 is null or k5 is null or g11 is null then raise exception 'FAIL sample people missing (% % % % %)', k1, k2, k3, k5, g11; end if;

  insert into auth.users (id, email, aud, role) select x, 'qa-talk-' || x || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[su1, su2, su3, su4, tu, ou, cu, au, su5, mo]) x;
  insert into public.staff (school_id, full_name, email, role) values (15, 'QA Talk Teacher', 'qa-talk-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Talk North Office', 'qa-talk-o@example.com', 'principal') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Talk MIT Office', 'qa-talk-mo@example.com', 'principal') returning id into v_mo;
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Talk Central', 'qa-talk-au@example.com', 'principal') returning id into v_au;
  insert into public.profile (id, role, full_name, school_id, student_id) values (su1, 'student', 'QA T1', 14, k1), (su2, 'student', 'QA T2', 15, k2), (su3, 'student', 'QA T3', 8, k3), (su5, 'student', 'QA T5', 11, k5);
  if k4 is not null then insert into public.profile (id, role, full_name, school_id, student_id) values (su4, 'student', 'QA T4', 52, k4); end if;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA Talk Teacher', 15, v_t), (ou, 'staff', 'QA Talk North Office', 14, v_o), (mo, 'staff', 'QA MIT Office', 11, v_mo);
  insert into public.profile (id, role, full_name, school_id, staff_id, university_id) values (au, 'staff', 'QA Talk Central', 14, v_au, 2);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (cu, 'guardian', 'QA College Parent', 11, g11);

  -- since 30 Nov 2026 TALK is for students and academic staff only: the campus "office" users of this test are the
  -- campus principals (they moderate their campus); a real office clerk is refused
  declare xo uuid := gen_random_uuid(); v_xo bigint; begin
    insert into auth.users (id, email, aud, role) values (xo, 'qa-talk-xo@example.com', 'authenticated', 'authenticated');
    insert into public.staff (school_id, full_name, email, role) values (14, 'QA Talk Clerk', 'qa-talk-xo@example.com', 'office') returning id into v_xo;
    insert into public.profile (id, role, full_name, school_id, staff_id) values (xo, 'staff', 'QA Talk Clerk', 14, v_xo);
    perform set_config('request.jwt.claims', json_build_object('sub', xo, 'role', 'authenticated')::text, true); set local role authenticated;
    begin perform count(*) from public.talk_threads(); raise exception 'FAIL an office clerk reads TALK';
    exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlerrm not like '%students and academic staff%' then raise; end if; end;
    reset role;
  end;
  -- names: one TALK per university, its own per standalone college, none for schools
  select id into v_wb from talk.talk_space where university_id = 2;
  select id into v_mit from talk.talk_space where school_id = 11;
  if v_wb is null or v_mit is null then raise exception 'FAIL spaces not made'; end if;
  if (select count(*) from talk.talk_space where school_id in (14, 15, 16)) > 0 then raise exception 'FAIL a campus got its own TALK'; end if;
  if exists (select 1 from talk.talk_space sp join public.school s on s.id = sp.school_id where s.institution_type = 'school' and s.university_id is null) then raise exception 'FAIL a school has a TALK'; end if;
  if app.talk_ensure(8) is not null then raise exception 'FAIL a TALK was made for a school'; end if;
  if (select talk_name from public.school where id = 8) is not null then raise exception 'FAIL a school row carries a TALK name'; end if;
  if (select name from talk.talk_space where id = v_mit) <> 'TALK MIT' then raise exception 'FAIL Meridian name %', (select name from talk.talk_space where id = v_mit); end if;
  if (select talk_name from public.school where id = 15) is distinct from (select name from talk.talk_space where id = v_wb) then raise exception 'FAIL campus row lacks the TALK name'; end if;
  if (select count(*) from talk.talk_tag where space_id = v_wb and campus_id is not null) < 3 then raise exception 'FAIL campus tags missing'; end if;
  if (select name from talk.talk_tag where space_id = v_wb and campus_id = 14) <> 'North Campus' then raise exception 'FAIL campus label %', (select name from talk.talk_tag where space_id = v_wb and campus_id = 14); end if;

  -- student at North posts in General, tagged with the City campus and a free tag
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_home();
  if not (j -> 'me' ->> 'allowed')::boolean or not (j -> 'space' ->> 'university')::boolean then raise exception 'FAIL home for a campus student %', j; end if;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(j -> 'categories') c where c ->> 'name' = 'General';
  select (c ->> 'id')::bigint into v_help from jsonb_array_elements(j -> 'categories') c where c ->> 'name' = 'Help';
  select (c ->> 'id')::bigint into v_ann from jsonb_array_elements(j -> 'categories') c where c ->> 'name' = 'Announcements';
  if v_cat is null or v_help is null or v_ann is null then raise exception 'FAIL categories %', j -> 'categories'; end if;
  th := public.talk_post_thread(v_cat, 'QA Inter-campus fest volunteers', 'Who can help at the City campus fest?', array['Fest 2026', 'volunteers'], array[15::bigint]);
  th2 := public.talk_post_thread(v_help, 'QA Where is the library card form', 'I cannot find it on the portal.', '{}', array[14::bigint]);
  ok := false; begin perform public.talk_post_thread(v_ann, 'QA Student announcement', 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student posted in Announcements'; end if;
  ok := false; begin perform public.talk_vote(th); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL upvoted own thread'; end if;
  reset role;
  if (select count(*) from talk.talk_thread_tag where thread_id = th) <> 3 then raise exception 'FAIL tags on the thread'; end if;
  if (select author_student from talk.talk_thread where id = th) <> k1 then raise exception 'FAIL writer not recorded'; end if;

  -- student at City sees it (another campus, same university), with the writer's name and campus; replies
  select full_name into v_name from public.student where id = k1;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.talk_threads() t where t.id = th and t.author = v_name and t.author_campus = 'North Campus') then raise exception 'FAIL campus B does not see the thread named'; end if;
  if not exists (select 1 from public.talk_threads(null, null, 15) t where t.id = th) then raise exception 'FAIL City filter misses a thread tagged City'; end if;
  if exists (select 1 from public.talk_threads(null, null, 15) t where t.id = th2) then raise exception 'FAIL City filter shows a North-only thread'; end if;
  if not exists (select 1 from public.talk_threads(null, null, null, 'latest', 'library card') t where t.id = th2) then raise exception 'FAIL search'; end if;
  if not exists (select 1 from public.talk_threads(null, null, null, 'unanswered') t where t.id = th2) then raise exception 'FAIL unanswered'; end if;
  rp := public.talk_post_reply(th2, 'It is under Library, then Forms.');
  perform public.talk_vote(th2);
  if exists (select 1 from public.talk_threads(null, null, null, 'unanswered') t where t.id = th2) then raise exception 'FAIL answered thread still unanswered'; end if;
  ok := false; begin perform public.talk_moderate(th, null, 'pin'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student pinned'; end if;
  ok := false; begin perform public.talk_accept(rp); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL someone else accepted an answer on another''s thread'; end if;
  perform public.talk_flag(th, null, 'QA testing a report');
  reset role;
  if not exists (select 1 from comms.notification n where n.event_key = 'talk_reply' and n.student_id = k1) then raise exception 'FAIL the follower was not told of the reply'; end if;
  -- talk_flag tells the first five principals / office staff of the writer's campus (demo data may already fill those five)
  if not exists (select 1 from comms.notification n join public.staff st on st.id = n.staff_id
                 where n.event_key = 'talk_flag' and n.school_id = 14 and st.school_id = 14 and st.role in ('principal', 'office')) then raise exception 'FAIL the campus office was not told of the report'; end if;
  if (select upvotes from talk.talk_thread where id = th2) <> 1 then raise exception 'FAIL upvote count'; end if;

  -- the writer accepts the answer
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  if not public.talk_accept(rp) then raise exception 'FAIL accept'; end if;
  j := public.talk_thread_view(th2);
  if (j ->> 'accepted_reply_id')::bigint <> rp or not (j ->> 'following')::boolean then raise exception 'FAIL view after accept %', j; end if;
  reset role;

  -- a teacher at City (not a moderator) cannot pin; the North office moderates the North thread; the central admin everything
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_moderate(th, null, 'pin'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a non-moderator pinned'; end if;
  ok := false; begin perform public.talk_settings(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher opened TALK settings'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_moderate(th, null, 'pin');
  ok := false; begin perform public.talk_moderate(th, null, 'hide', null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL hidden without a reason'; end if;
  perform public.talk_moderate(th2, null, 'lock');
  ok := false; begin perform public.talk_settings(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a campus office changed the university TALK settings'; end if;
  reset role;
  if not (select pinned from talk.talk_thread where id = th) then raise exception 'FAIL pin'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_post_reply(th2, 'late reply'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL replied to a locked thread'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_settings();
  if not (j -> 'space' ->> 'university')::boolean then raise exception 'FAIL university settings %', j -> 'space'; end if;
  perform public.talk_settings_save('TALK WBU', 'Westbridge community', '#0F6CBD', true, true);
  reset role;
  if (select talk_name from public.school where id = 16) <> 'TALK WBU' then raise exception 'FAIL rename not on the campuses'; end if;

  -- a standalone college (Meridian) has its own TALK and sees nothing of Westbridge
  perform set_config('request.jwt.claims', json_build_object('sub', su5, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.talk_home();
  if not (j -> 'me' ->> 'allowed')::boolean or (j -> 'space' ->> 'university')::boolean or (j -> 'space' ->> 'name') <> 'TALK MIT' then raise exception 'FAIL Meridian home %', j; end if;
  if jsonb_array_length(j -> 'campuses') <> 0 then raise exception 'FAIL a standalone college shows campuses'; end if;
  select (c ->> 'id')::bigint into v_cat from jsonb_array_elements(j -> 'categories') c where c ->> 'name' = 'General';
  th3 := public.talk_post_thread(v_cat, 'QA Meridian robotics club', 'Anyone in for robotics?', array['clubs']);
  if exists (select 1 from public.talk_threads() t where t.id in (th, th2)) then raise exception 'FAIL Meridian sees Westbridge threads'; end if;
  ok := false; begin perform public.talk_thread_view(th); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Meridian opened a Westbridge thread'; end if;
  ok := false; begin perform public.talk_post_reply(th, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Meridian replied to a Westbridge thread'; end if;
  ok := false; begin perform public.talk_post_thread(v_cat, 'QA campus tag elsewhere', 'x', '{}', array[14::bigint]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Meridian tagged a Westbridge campus'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.talk_threads() t where t.id = th3) then raise exception 'FAIL Westbridge sees a Meridian thread'; end if;
  reset role;
  -- the Meridian office administers its own TALK, not Westbridge's
  perform set_config('request.jwt.claims', json_build_object('sub', mo, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.talk_settings() -> 'space' ->> 'name') <> 'TALK MIT' then raise exception 'FAIL Meridian office settings'; end if;
  perform public.talk_moderate(th3, null, 'pin');
  ok := false; begin perform public.talk_moderate(th, null, 'unpin'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL the Meridian office moderated Westbridge'; end if;
  reset role;

  -- a school (Greenfield) student gets no TALK at all
  perform set_config('request.jwt.claims', json_build_object('sub', su3, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.talk_home(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school student opened TALK'; end if;
  ok := false; begin perform public.talk_threads(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school student listed TALK threads'; end if;
  ok := false; begin perform public.talk_thread_view(th); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school student opened a thread'; end if;
  reset role;
  if exists (select 1 from talk.talk_space where school_id = 8) then raise exception 'FAIL opening TALK made one for a school'; end if;
  if k4 is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', su4, 'role', 'authenticated')::text, true); set local role authenticated;
    if exists (select 1 from public.talk_threads() t where t.id in (th, th2)) then raise exception 'FAIL another university sees Westbridge threads'; end if;
    ok := false; begin perform public.talk_vote(th); exception when others then ok := true; end;
    if not ok then raise exception 'FAIL another university voted'; end if;
    reset role;
  end if;

  -- parents are not part of TALK: a college parent is refused
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.talk_home() -> 'me' ->> 'allowed')::boolean then raise exception 'FAIL a college parent allowed in'; end if;
  ok := false; begin perform public.talk_threads(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a college parent read TALK'; end if;
  ok := false; begin perform public.talk_post_thread(v_cat, 'QA parent post', 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a college parent posted'; end if;
  reset role;

  -- named moderator (a student, City campus only)
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_moderator_set('student', k2, 15, true);
  ok := false; begin perform public.talk_moderator_set('student', k3, null, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a moderator from another institution'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.talk_moderate(th, null, 'unpin');   -- tagged City
  ok := false; begin perform public.talk_moderate(th2, null, 'unlock'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a City moderator acted on a North thread'; end if;
  reset role;

  -- no anonymous posts: there is no such column, and names show
  if exists (select 1 from information_schema.columns where table_schema = 'talk' and table_name in ('talk_thread', 'talk_reply') and column_name = 'anonymous') then
    raise exception 'FAIL an anonymous column exists';
  end if;
  -- direct table reads are closed
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform 1 from talk.talk_thread limit 1; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL talk_thread readable directly'; end if;
  reset role;
  raise notice 'TALK OK';
end $$;
rollback;
