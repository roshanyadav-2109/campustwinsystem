-- Self-test for 0227 on Meridian (11): a course board is closed to students not registered and to another campus;
-- a doubt shows its writer's name to classmates and the teacher (asking "anonymously" is ignored: no anonymous posts); a section-only thread is not seen
-- by another section; only the asker, a teacher or a TA accepts; no upvoting one's own post; a closed thread refuses
-- replies; a hidden reply is seen only by its writer and the teacher; a graded lock holds replies; a report reaches the
-- teacher; similar questions and search find the thread; a named TA can accept. Rolled back.
begin;
do $$ declare s public.semester; v_course bigint; v_subj bigint; k1 bigint; k2 bigint; k3 bigint; sec1 bigint; sec2 bigint;
  su1 uuid := gen_random_uuid(); su2 uuid := gen_random_uuid(); su3 uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); ou uuid := gen_random_uuid();
  v_t bigint; v_o bigint; th1 bigint; th2 bigint; th3 bigint; rp1 bigint; rp2 bigint; j jsonb; ok boolean; n int; v_name text; v_k1name text;
begin
  select * into s from public.semester where school_id = 11 and is_current;
  -- a course with a subject and two registered students without a login
  select pc.course_id, min(sb.id) into v_course, v_subj
  from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.course_id = pc.course_id and sb.school_id = 11
  where r.semester_id = s.id and r.status not in ('dropped', 'withdrawn') and not exists (select 1 from public.profile p where p.student_id = r.student_id)
    and (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1) is not null
  group by pc.course_id having count(distinct r.student_id) >= 2 order by count(distinct (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1)) desc limit 1;
  if v_course is null then raise exception 'FAIL no course to test with'; end if;
  select r.student_id into k1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
   where r.semester_id = s.id and pc.course_id = v_course and r.status not in ('dropped', 'withdrawn') and not exists (select 1 from public.profile p where p.student_id = r.student_id)
     and (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1) is not null
   order by r.student_id limit 1;
  sec1 := (select e.section_id from public.student_enrollment e where e.student_id = k1 and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1);
  select r.student_id into k2 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
   where r.semester_id = s.id and pc.course_id = v_course and r.status not in ('dropped', 'withdrawn') and r.student_id <> k1 and not exists (select 1 from public.profile p where p.student_id = r.student_id)
     and (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1) is not null
   order by ((select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1) is distinct from sec1) desc, r.student_id limit 1;
  sec2 := (select e.section_id from public.student_enrollment e where e.student_id = k2 and e.academic_year_id = s.academic_year_id order by (e.status = 'active') desc limit 1);
  select st.id into k3 from public.student st where st.school_id = 11 and not exists (select 1 from public.profile p where p.student_id = st.id)
   and not exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id where r.student_id = st.id and r.semester_id = s.id and pc.course_id = v_course)
   limit 1;

  insert into auth.users (id, email, aud, role) select x, 'qa-cb-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[su1, su2, su3, tu, ou]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Board Teacher', 'qa-cb-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Other Campus', 'qa-cb-o@example.com', 'office') returning id into v_o;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (11, v_t, sec1, v_subj, s.academic_year_id);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su1, 'student', 'QA S1', 11, k1), (su2, 'student', 'QA S2', 11, k2), (su3, 'student', 'QA S3', 11, k3);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (tu, 'staff', 'QA Board Teacher', 11, v_t), (ou, 'staff', 'QA Other Campus', 8, v_o);

  -- not registered: closed
  perform set_config('request.jwt.claims', json_build_object('sub', su3, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.course_threads(s.id, v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL an unregistered student opened the board'; end if;
  reset role;
  -- another campus: closed
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.course_threads(s.id, v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another campus opened the board'; end if;
  reset role;

  select full_name into v_k1name from public.student where id = k1;
  -- student 1: a doubt for the course (asks anonymously, which is ignored), and a section-only discussion
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.my_course_boards() b where b.course_id = v_course and b.role = 'student') then raise exception 'FAIL board not listed for the student'; end if;
  th1 := public.post_thread(s.id, v_course, 'QA How does the recurrence in week three unfold', 'I do not follow the second step.', 'doubt', 3, array['Week3', 'recurrence'], true, false);
  th2 := public.post_thread(s.id, v_course, 'QA Section study group', 'Meet on Friday?', 'discussion', null, '{}', false, true);
  ok := false; begin perform public.post_thread(s.id, v_course, 'QA An announcement', 'x', 'announcement'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student posted an announcement'; end if;
  ok := false; begin perform public.board_vote(th1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL upvoted own thread'; end if;
  reset role;

  -- student 2: sees the writer's name, not the section-only thread of another section; replies; cannot accept
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  select author into v_name from public.course_threads(s.id, v_course) where id = th1;
  if v_name is distinct from v_k1name then raise exception 'FAIL author name not visible to a classmate: %', v_name; end if;
  if sec2 is distinct from sec1 and exists (select 1 from public.course_threads(s.id, v_course) where id = th2) then raise exception 'FAIL another section saw a section-only thread'; end if;
  if not exists (select 1 from public.similar_threads(s.id, v_course, 'How does the recurrence in week 3 unfold?') where id = th1) then raise exception 'FAIL similar questions'; end if;
  if not exists (select 1 from public.course_threads(s.id, v_course, 'all', null, null, 'recurrence') where id = th1) then raise exception 'FAIL search'; end if;
  if not exists (select 1 from public.course_threads(s.id, v_course, 'unanswered') where id = th1) then raise exception 'FAIL unanswered filter'; end if;
  rp1 := public.post_reply(th1, 'Write out the first three terms and look for the pattern.');
  if not public.board_vote(th1) then raise exception 'FAIL upvote'; end if;
  ok := false; begin perform public.accept_reply(rp1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a classmate accepted an answer'; end if;
  reset role;

  if (select anonymous from public.course_thread where id = th1) then raise exception 'FAIL an anonymous thread was stored'; end if;
  -- the teacher sees the name; replies; the asker accepts
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  select author into v_name from public.course_threads(s.id, v_course) where id = th1;
  if v_name is distinct from v_k1name then raise exception 'FAIL teacher did not see who asked: %', v_name; end if;
  if not exists (select 1 from public.board_queue() q where q.thread_id = th1) then raise exception 'FAIL not in the teacher''s queue'; end if;
  rp2 := public.post_reply(th1, 'See the worked example in the notes, page 4.');
  if exists (select 1 from public.board_queue() q where q.thread_id = th1) then raise exception 'FAIL still unanswered after the teacher replied'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  if not public.accept_reply(rp1) then raise exception 'FAIL asker could not accept'; end if;
  j := public.thread_view(th1);
  if (j ->> 'accepted_reply_id')::bigint <> rp1 or (j -> 'replies' -> 0 ->> 'id')::bigint <> rp1 then raise exception 'FAIL accepted answer not first'; end if;
  reset role;

  -- the teacher hides student 2's reply; student 1 no longer reads it, student 2 still does
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.moderate_post(null, rp1, 'hide', ''); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL hidden without a reason'; end if;
  perform public.moderate_post(null, rp1, 'hide', 'QA off topic');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su1, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.thread_view(th1);
  if exists (select 1 from jsonb_array_elements(j -> 'replies') x where (x ->> 'id')::bigint = rp1) then raise exception 'FAIL a classmate saw a hidden reply'; end if;
  if (j ->> 'accepted_reply_id') is not null then raise exception 'FAIL a hidden reply stayed the answer'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.thread_view(th1);
  if not exists (select 1 from jsonb_array_elements(j -> 'replies') x where (x ->> 'id')::bigint = rp1 and x ->> 'hidden_reason' = 'QA off topic') then raise exception 'FAIL the writer cannot see their hidden reply'; end if;
  -- a report reaches the teacher
  perform public.flag_post(th1, rp2, 'QA rude reply');
  reset role;
  if not exists (select 1 from public.notification nt where nt.staff_id = v_t and nt.event_key = 'board_flag') then raise exception 'FAIL the teacher was not told of the report'; end if;

  -- a graded lock, then closing
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  th3 := public.post_thread(s.id, v_course, 'QA Assignment 2 discussion', 'Discuss after the due date.', 'discussion');
  perform public.moderate_post(th3, null, 'lock', null, now() + interval '1 day');
  perform public.post_reply(th3, 'Solutions after the deadline.');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.post_reply(th3, 'Answer is 42'); exception when others then ok := sqlerrm like 'Replies open on%'; end;
  if not ok then raise exception 'FAIL replied before the lock lifted'; end if;
  j := public.thread_view(th3);
  if jsonb_array_length(j -> 'replies') <> 0 or (j ->> 'replies_held')::int <> 1 then raise exception 'FAIL replies not held: %', j -> 'replies'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.moderate_post(th1, null, 'close');
  perform public.set_course_ta(s.id, v_course, k2, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.post_reply(th1, 'One more thing'); exception when others then ok := sqlerrm = 'This thread is closed'; end;
  if not ok then raise exception 'FAIL replied to a closed thread'; end if;
  -- now a TA: accepts the teacher's reply
  if not public.accept_reply(rp2) then raise exception 'FAIL the TA could not accept'; end if;
  reset role;
  select count(*) into n from public.course_thread where course_id = v_course and semester_id = s.id and title like 'QA %';
  if n <> 3 then raise exception 'FAIL thread count %', n; end if;
  raise notice 'course board ok';
end $$;
rollback;
