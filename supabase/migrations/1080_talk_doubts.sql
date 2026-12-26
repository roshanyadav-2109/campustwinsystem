-- 1080 Course doubts live inside TALK (owner, 26 Dec 2026): the doubt board (0227) opens as "Doubts" in the course's TALK
-- space instead of a page of its own. The board's tables and rules stay; this migration
--   1. ends the office's view of doubts: only the course's students and teachers, and the principal, heads and coordinators
--      who are part of TALK (TALK is for students and academic staff);
--   2. gives a course space to everyone who can open its doubts and had none: backlog batches (students and teachers), and
--      whoever looks after a programme, for the courses of its sections this semester;
--   3. tells the space who the person is on the board and how many doubts wait (talk_space_view);
--   4. finds the space of a doubt, for old links and the inbox (talk_doubt_place).
begin;

create or replace function app.talk_open_to_me() returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce((select t.can_read from app.talk_me() t limit 1), false) $$;
revoke all on function app.talk_open_to_me() from public, anon, authenticated;

-- 1. The same small change in both functions that decide a person's part (test-0827 checks that they agree).
do $mig$
declare d text; n text;
begin
  select pg_get_functiondef('app.board_me(bigint,bigint)'::regprocedure) into d;
  if position('app.talk_open_to_me' in d) = 0 then
    n := replace(d, 'if coalesce(app.is_admin_scope(), false) then return query',
                    'if not app.talk_open_to_me() then return; end if;  -- 1080: the office is not part of TALK, so not of doubts' || chr(10) || '  if coalesce(app.is_admin_scope(), false) then return query');
    if n = d then raise exception '1080: board_me is not as expected'; end if;
    execute n;
  end if;
  select pg_get_functiondef('public.my_course_boards()'::regprocedure) into d;
  if position('app.talk_open_to_me' in d) = 0 then
    n := replace(d, 'if not v_admin then v_sections := array(select app.my_scope_sections()); end if;',
                    'if not v_admin then v_sections := array(select app.my_scope_sections()); end if;' || chr(10) ||
                    '    if not app.talk_open_to_me() then v_admin := false; v_wide := false; v_sections := ''{}''; end if;  -- 1080, as in board_me');
    if n = d then raise exception '1080: my_course_boards is not as expected'; end if;
    execute n;
  end if;

  -- 2a. spaces are made for backlog batches too
  select pg_get_functiondef('app.talk_rooms_ensure(bigint,bigint,bigint)'::regprocedure) into d;
  if position('backlog_batch' in d) = 0 then
    n := regexp_replace(d, 'end \$function\$\s*$', $x$  -- 1080: backlog batches of this person, as a student or a teacher
  insert into talk.talk_room (space_id, school_id, kind, course_id, semester_id, name)
  select distinct p_space, c.school_id, 'course', b.course_id, b.semester_id, c.name
    from exam.backlog_batch b join acad.course c on c.id = b.course_id
   where (p_student is not null and exists (select 1 from exam.backlog_batch_member m where m.batch_id = b.id and m.student_id = p_student))
      or (p_staff is not null and p_staff = any(b.teacher_ids))
  on conflict do nothing;
end $function$$x$);
    if n = d then raise exception '1080: talk_rooms_ensure is not as expected'; end if;
    execute n;
  end if;

  -- 2b. and open to them, and to coordinators and advisors for the courses of their sections this year
  select pg_get_functiondef('app.talk_rooms_for(bigint,bigint,bigint,bigint,boolean,bigint)'::regprocedure) into d;
  if position('backlog_batch' in d) = 0 then
    n := replace(d, '    -- moderators: every class and course space', $x$    -- 1080: a backlog batch of the course, as its student or teacher
    select r.id, case when sm.is_current then 'current' else 'past' end, null, true
      from exam.backlog_batch b
      join talk.talk_room r on r.kind = 'course' and r.course_id = b.course_id and r.semester_id = b.semester_id
      join public.semester sm on sm.id = b.semester_id
     where (p_student is not null and exists (select 1 from exam.backlog_batch_member m where m.batch_id = b.id and m.student_id = p_student))
        or (p_staff is not null and p_staff = any(b.teacher_ids))
    union all
    -- 1080: whoever looks after a programme: this year's courses of the sections in their care
    select r.id, 'mod', null, true
      from talk.talk_room r join public.semester sm on sm.id = r.semester_id and sm.is_current
     where p_staff is not null and r.kind = 'course' and r.school_id = p_school
       and exists (select 1 from public.teacher_allotment a join public.subject sb on sb.id = a.subject_id
                    where a.academic_year_id = sm.academic_year_id and sb.course_id = r.course_id and a.section_id in (select app.my_scope_sections()))
    union all
    -- moderators: every class and course space$x$);
    if n = d then raise exception '1080: talk_rooms_for is not as expected'; end if;
    execute n;
  end if;

  -- 3. what the space needs to show its Doubts
  select pg_get_functiondef('public.talk_space_view(bigint)'::regprocedure) into d;
  if position('''doubts''' in d) = 0 then
    n := replace(d, '''school_id'', r.school_id, ''closed'',', $x$'semester_id', r.semester_id, 'course_id', r.course_id,
    'doubts', case when r.kind = 'course' and r.school_id = public.current_school_id() then
      (select jsonb_build_object('role', b.role, 'open', (select sm.is_current from public.semester sm where sm.id = r.semester_id),
                'waiting', case when b.role in ('teacher', 'lead', 'admin', 'ta') then
                  (select count(*) from acad.course_thread t where t.semester_id = r.semester_id and t.course_id = r.course_id and t.kind = 'doubt'
                    and t.accepted_reply_id is null and not t.staff_replied and not t.closed and not t.hidden) else 0 end)
         from app.board_me(r.semester_id, r.course_id) b limit 1) end,
    'school_id', r.school_id, 'closed',$x$);
    if n = d then raise exception '1080: talk_space_view is not as expected'; end if;
    execute n;
  end if;
end $mig$;

-- 4. Where a doubt, or a course's doubts, are in TALK. {open: is TALK open to me, room: the space, or null when I have no part in it}
create or replace function public.talk_doubt_place(p_thread bigint default null, p_semester bigint default null, p_course bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me record; v_sem bigint := p_semester; v_course bigint := p_course; v_room bigint; v_school bigint := public.current_school_id();
begin
  select * into me from app.talk_me() limit 1;
  if not coalesce(me.can_read, false) then return jsonb_build_object('open', false, 'room', null); end if;
  if p_thread is not null then
    select t.semester_id, t.course_id into v_sem, v_course from acad.course_thread t where t.id = p_thread and t.school_id = v_school;
  end if;
  if v_sem is null or v_course is null or not exists (select 1 from app.board_me(v_sem, v_course) b where b.role is not null) then
    return jsonb_build_object('open', true, 'room', null);
  end if;
  insert into talk.talk_room (space_id, school_id, kind, course_id, semester_id, name)
  select me.space_id, c.school_id, 'course', c.id, v_sem, c.name from acad.course c where c.id = v_course
  on conflict do nothing;
  select r.id into v_room from talk.talk_room r where r.kind = 'course' and r.course_id = v_course and r.semester_id = v_sem and r.space_id = me.space_id;
  return jsonb_build_object('open', true, 'room', v_room);
end $$;
revoke all on function public.talk_doubt_place(bigint, bigint, bigint) from public, anon;
grant execute on function public.talk_doubt_place(bigint, bigint, bigint) to authenticated;
commit;
