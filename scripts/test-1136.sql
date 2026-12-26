-- Self-test for 1136 (live quiz in class). Rolled back.
begin;
create or replace function pg_temp.be(p uuid) returns void language plpgsql as $f$ begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
end $f$;
do $$
declare u record; k record; o uuid; b1 bigint; b2 bigint; b3 bigint; z bigint; h jsonb; seen int := 0; tried int := 0; kid uuid;
begin
  for u in select m.user_id, st.school_id, t.section_id, t.subject_id from public.teacher_allotment t join public.person_membership m on m.staff_id = t.staff_id and m.user_id is not null join public.staff st on st.id = t.staff_id
     where t.subject_id is not null and exists (select 1 from public.student_enrollment e join public.person_membership sm on sm.student_id = e.student_id and sm.user_id is not null where e.section_id = t.section_id and e.status = 'active') limit 60 loop
    perform pg_temp.be(u.user_id);
    if public.current_school_id() is distinct from u.school_id or not coalesce(app.can_run_test(u.subject_id, array[u.section_id]), false) or app.my_staff_id() is null or not coalesce(app.not_device(), false) then continue; end if;
    insert into exam.test_bank_question (school_id, subject_id, kind, prompt, options, answer, marks) values (u.school_id, u.subject_id, 'single', 'Two and two', '["3","4"]', '1', 1) returning id into b1;
    insert into exam.test_bank_question (school_id, subject_id, kind, prompt, options, answer, marks) values (u.school_id, u.subject_id, 'truefalse', 'Water is wet', '[]', 'true', 1) returning id into b2;
    insert into exam.test_bank_question (school_id, subject_id, kind, prompt, options, answer, marks) values (u.school_id, u.subject_id, 'text', 'Name it', '[]', '"x"', 1) returning id into b3;
    begin perform public.live_quiz_make(u.subject_id, array[u.section_id], 'Quiz', 30, array[b3]); raise exception 'FAIL: a written question was taken'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    z := public.live_quiz_make(u.subject_id, array[u.section_id], 'Quiz', 30, array[b1, b2]);
    for k in select sm.user_id, e.student_id from public.student_enrollment e join public.person_membership sm on sm.student_id = e.student_id and sm.user_id is not null where e.section_id = u.section_id and e.status = 'active' limit 10 loop
      perform pg_temp.be(k.user_id);
      if app.me_student() = k.student_id and coalesce(app.live_quiz_for(z, k.student_id), false) then kid := k.user_id; exit; end if;
    end loop;
    exit when kid is not null;
  end loop;
  if kid is null then raise exception 'SKIP: no teacher with a student who can sign in'; end if;
  if public.live_quiz_now() ->> 'id' = z::text then raise exception 'FAIL: seen before it started'; end if;
  begin perform public.live_quiz_move(z, 'next'); raise exception 'FAIL: a student ran the quiz'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if public.live_quiz_host(z) is not null then raise exception 'FAIL: a student saw the teacher''s screen'; end if;
  perform pg_temp.be(u.user_id); perform public.live_quiz_move(z, 'next');
  if not exists (select 1 from app.live_event where topic = 'exam:lq-' || z) then raise exception 'FAIL: no signal'; end if;
  if public.live_quiz_host(z) -> 'question' -> 'answer' <> 'null'::jsonb then raise exception 'FAIL: the answer shows while open'; end if;
  perform pg_temp.be(kid); h := public.live_quiz_now();
  if h ->> 'id' <> z::text or h -> 'question' -> 'answer' <> 'null'::jsonb then raise exception 'FAIL: the student does not see the question, or sees the answer: %', h; end if;
  begin perform public.live_quiz_answer(z, 1, '{7}'); raise exception 'FAIL: a choice that is not there'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.live_quiz_answer(z, 1, '{1}'); perform public.live_quiz_answer(z, 1, '{0}'); -- the first counts
  if (public.live_quiz_now() ->> 'right')::int <> 0 then raise exception 'FAIL: told whether it is right before the answer is shown'; end if;
  perform pg_temp.be(u.user_id); perform public.live_quiz_move(z, 'show'); h := public.live_quiz_host(z);
  if h -> 'chose' <> '[0, 1]'::jsonb or (h ->> 'answered')::int <> 1 then raise exception 'FAIL: the count is wrong: %', h; end if;
  perform pg_temp.be(kid); h := public.live_quiz_now();
  if (h ->> 'correct')::boolean is not true or (h ->> 'right')::int <> 1 then raise exception 'FAIL: the right answer not counted: %', h; end if;
  begin perform public.live_quiz_answer(z, 1, '{0}'); raise exception 'FAIL: answered after it closed'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform pg_temp.be(u.user_id); perform public.live_quiz_move(z, 'next');
  perform pg_temp.be(kid); perform public.live_quiz_answer(z, 2, '{1}');
  perform pg_temp.be(u.user_id); perform public.live_quiz_move(z, 'show'); perform public.live_quiz_move(z, 'end'); h := public.live_quiz_host(z);
  if (h -> 'students' -> 0 ->> 'right')::int <> 1 or (h -> 'students' -> 0 ->> 'answered')::int <> 2 or jsonb_array_length(h -> 'questions') <> 2 then raise exception 'FAIL: the result is wrong: %', h; end if;
  if not exists (select 1 from public.live_quizzes() x where x.id = z and x.joined = 1 and x.score = 50) then raise exception 'FAIL: not in the list'; end if;
  for o in select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> u.school_id limit 3 loop
    perform pg_temp.be(o);
    if public.live_quiz_host(z) is not null or exists (select 1 from public.live_quizzes() x where x.id = z) then raise exception 'FAIL: an outsider saw it'; end if;
    begin perform public.live_quiz_remove(z); raise exception 'FAIL: an outsider removed it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    tried := tried + 1;
  end loop;
  if tried = 0 then raise exception 'FAIL: no outsider tried'; end if;
  perform pg_temp.be(u.user_id); perform public.live_quiz_remove(z);
  raise notice 'test-1136 OK: % outsiders refused', tried;
end $$;
rollback;
