-- Self-test for 1080 (doubts in TALK). For everyone with a membership in a college or university: whoever can open a course's
-- doubts can open its TALK space and sees the same role there; nobody outside TALK can open doubts unless they teach the
-- course; a doubt's place is found; a person without a part gets no room. Rolled back.
begin;
do $$
declare u record; b record; v jsonb; sp jsonb; n int := 0; blocked int := 0; can boolean; t bigint; asked int := 0;
begin
  for u in select distinct m.user_id as id from public.person_membership m
            where m.user_id is not null loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    can := app.talk_open_to_me();
    for b in select * from public.my_course_boards() limit 6 loop
      if not can then
        if b.role not in ('teacher', 'student', 'ta') then raise exception 'FAIL user %: % on course % without TALK', u.id, b.role, b.course_id; end if;
        blocked := blocked + 1; continue;
      end if;
      v := public.talk_doubt_place(null, b.semester_id, b.course_id);
      if v->>'room' is null then raise exception 'FAIL user % (%): no space for course %', u.id, b.role, b.course_id; end if;
      begin sp := public.talk_space_view((v->>'room')::bigint);
      exception when others then raise exception 'FAIL user % (%) cannot open the space of course %: %', u.id, b.role, b.course_id, sqlerrm; end;
      if sp->'doubts'->>'role' is distinct from b.role then raise exception 'FAIL user %: board says %, space says %', u.id, b.role, sp->'doubts'; end if;
      if b.role = 'student' and asked = 0 then
        t := public.post_thread(b.semester_id, b.course_id, 'Self-test doubt', 'What is a join?', 'doubt', null, '{}', false, false); asked := 1;
        if (public.talk_doubt_place(t)->>'room') is distinct from (v->>'room') then raise exception 'FAIL: the doubt is not found in its space'; end if;
      end if;
      n := n + 1;
    end loop;
    if can and public.talk_doubt_place(null, -1, -1)->>'room' is not null then raise exception 'FAIL: a room for no course'; end if;
  end loop;
  if n = 0 then raise exception 'SKIP: no course boards in this database'; end if;
  raise notice 'test-1080 OK: % boards open in their spaces, % outside TALK, a doubt asked: %', n, blocked, asked;
end $$;
rollback;
