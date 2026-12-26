-- Self-test for 1142 (practice tests). Rolled back.
begin;
create or replace function pg_temp.be(p uuid) returns void language plpgsql as $f$ begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
end $f$;
-- one try by the signed-in student: the right choice (1) or the wrong one (0); returns the attempt
create or replace function pg_temp.try(p_test bigint, p_pick int) returns bigint language plpgsql as $f$
declare s jsonb; a bigint; begin
  s := public.start_test(p_test, null, null);
  if s ? 'error' then raise exception 'FAIL: start refused: %', s ->> 'error'; end if;
  a := (s ->> 'attempt')::bigint;
  perform public.save_test_answer(a, (s -> 'questions' -> 0 ->> 'id')::bigint, to_jsonb(p_pick));
  perform public.submit_test(a);
  return a;
end $f$;
do $$
declare u record; k record; kid uuid; stu bigint; o uuid; base jsonb; plain bigint; two bigint; pr bigint; cp bigint; ty bigint; a bigint; r jsonb; n int; tried int := 0;
begin
  for u in select m.user_id, st.school_id, t.section_id, t.subject_id from public.teacher_allotment t join public.person_membership m on m.staff_id = t.staff_id and m.user_id is not null join public.staff st on st.id = t.staff_id
     where t.subject_id is not null and exists (select 1 from public.student_enrollment e join public.person_membership sm on sm.student_id = e.student_id and sm.user_id is not null where e.section_id = t.section_id and e.status = 'active') limit 80 loop
    perform pg_temp.be(u.user_id);
    if public.current_school_id() is distinct from u.school_id or app.my_staff_id() is null or not coalesce(app.can_run_test(u.subject_id, array[u.section_id]), false) then continue; end if;
    base := jsonb_build_object('subject_id', u.subject_id, 'section_ids', jsonb_build_array(u.section_id), 'title', 'Ordinary', 'opens_at', now() - interval '1 hour', 'closes_at', now() + interval '1 day', 'minutes', 30, 'attempts', 1,
      'show_answers', 'after_close', 'questions', jsonb_build_array(jsonb_build_object('kind', 'single', 'prompt', 'Two and two', 'options', jsonb_build_array('3', '4'), 'answer', 1, 'marks', 2)));
    plain := public.save_test(null, base); perform public.publish_test(plain, true);
    for k in select sm.user_id, e.student_id from public.student_enrollment e join public.person_membership sm on sm.student_id = e.student_id and sm.user_id is not null where e.section_id = u.section_id and e.status = 'active' limit 10 loop
      perform pg_temp.be(k.user_id);
      if app.me_student() = k.student_id and public.current_school_id() = u.school_id and coalesce(app.test_is_for(plain, k.student_id), false) then kid := k.user_id; stu := k.student_id; exit; end if;
    end loop;
    exit when kid is not null;
  end loop;
  if kid is null then raise exception 'SKIP: no teacher with a student who can sign in'; end if;
  perform pg_temp.be(u.user_id);
  two := public.save_test(null, base || '{"title":"Two goes","attempts":2}'); perform public.publish_test(two, true);
  pr := public.save_test(null, base || '{"title":"Practice","results_mode":"manual","proctor":true}');
  perform public.set_test_practice(pr, true, null);
  if not exists (select 1 from exam.test_paper t where t.id = pr and t.practice and t.attempts = 1 and t.show_answers = 'after_submit' and t.results_mode = 'instant' and not t.proctor) then raise exception 'FAIL: the practice rules are not set'; end if;
  perform public.publish_test(pr, true);
  if exists (select 1 from exam.test_paper t where t.id in (plain, two) and (t.practice or t.show_answers <> 'after_close')) then raise exception 'FAIL: an ordinary test changed'; end if;

  -- an ordinary test as before: one try, then none; two tries, then none
  perform pg_temp.be(kid); a := pg_temp.try(plain, 1);
  if (public.review_attempt(a) ->> 'answers_shown')::boolean then raise exception 'FAIL: ordinary test shows answers before it closes'; end if;
  begin perform public.start_test(plain, null, null); raise exception 'FAIL: a second try on an ordinary test'; exception when others then if sqlerrm <> 'No attempts left' then raise; end if; end;
  perform pg_temp.try(two, 0); perform pg_temp.try(two, 1);
  begin perform public.start_test(two, null, null); raise exception 'FAIL: a third try'; exception when others then if sqlerrm <> 'No attempts left' then raise; end if; end;

  -- practice: again and again, the answers after each try
  a := pg_temp.try(pr, 1); r := public.review_attempt(a);
  if not (r ->> 'answers_shown')::boolean or (r ->> 'score')::numeric <> 2 or r -> 'questions' -> 0 ->> 'answer' <> '1' then raise exception 'FAIL: score and answers after a try: %', r; end if;
  perform pg_temp.try(pr, 0); a := pg_temp.try(pr, 0);
  if not (public.review_attempt(a) ->> 'answers_shown')::boolean then raise exception 'FAIL: answers after the third try'; end if;
  r := public.practice_tests() -> pr::text;
  if (r ->> 'tries')::int <> 3 or (r ->> 'best')::numeric <> 2 or (r ->> 'last')::numeric <> 0 then raise exception 'FAIL: the student''s practice figures: %', r; end if;
  if public.practice_tests() ? plain::text then raise exception 'FAIL: an ordinary test listed as practice'; end if;
  begin perform public.set_test_practice(pr, false, null); raise exception 'FAIL: a student changed a test'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  perform pg_temp.be(u.user_id);
  select count(*) into n from public.practice_results(pr) x where x.student_id = stu and x.tries = 3 and x.best = 2 and x.last = 0;
  if n <> 1 then raise exception 'FAIL: the teacher does not see tries, best and last'; end if;
  begin perform public.practice_results(plain); raise exception 'FAIL: practice results of an ordinary test'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- the number of tries the teacher sets
  perform public.set_test_practice(pr, true, 4);
  perform pg_temp.be(kid); perform pg_temp.try(pr, 1);
  begin perform public.start_test(pr, null, null); raise exception 'FAIL: more tries than set'; exception when others then if sqlerrm <> 'No tries left' then raise; end if; end;

  perform pg_temp.be(u.user_id);
  -- started tests cannot change kind, either way
  begin perform public.set_test_practice(plain, true, null); raise exception 'FAIL: a started test became practice'; exception when others then if sqlerrm not like 'Students have already started%' then raise; end if; end;
  begin perform public.set_test_practice(pr, false, null); raise exception 'FAIL: a tried practice test became ordinary'; exception when others then if sqlerrm not like 'Students have already started%' then raise; end if; end;
  begin perform public.grant_test_retake(pr, stu, 'power cut', null); raise exception 'FAIL: a retake on practice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- written answers and surveys cannot be practice
  cp := public.save_test(null, base || '{"title":"Written","questions":[{"kind":"short","prompt":"Why","marks":2}]}');
  begin perform public.set_test_practice(cp, true, null); raise exception 'FAIL: a written question in practice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  cp := public.save_test(null, base || '{"title":"Survey","kind":"survey"}');
  begin perform public.set_test_practice(cp, true, null); raise exception 'FAIL: a survey as practice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  cp := public.copy_test(pr);
  if not exists (select 1 from exam.test_paper t where t.id = cp and t.practice and t.practice_limit = 4) then raise exception 'FAIL: a copy is not practice'; end if;
  begin perform public.save_test(cp, base || '{"questions":[{"kind":"long","prompt":"Why","marks":2}]}'); raise exception 'FAIL: a written question added to practice'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- marks: never from practice, as before from an ordinary test
  update exam.test_paper set closes_at = now() - interval '1 minute' where id in (pr, plain);
  select id into ty from exam.assessment_type y where y.school_id = u.school_id limit 1;
  if ty is null then raise exception 'FAIL: no assessment type to try'; end if;
  select count(*) into n from exam.assessment x where x.school_id = u.school_id;
  begin perform public.test_send_marks(pr, ty, 10, 'Practice'); raise exception 'FAIL: practice marks sent'; exception when others then if sqlerrm <> 'A practice test never goes to the marks register' then raise; end if; end;
  if (select count(*) from exam.assessment x where x.school_id = u.school_id) <> n then raise exception 'FAIL: practice left a marks list'; end if;
  r := public.test_send_marks(plain, ty, 10, 'Ordinary');
  if (r ->> 'assessments')::int <> 1 then raise exception 'FAIL: ordinary marks not sent: %', r; end if;

  for o in select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> u.school_id limit 3 loop
    perform pg_temp.be(o);
    if public.practice_tests() ? pr::text then raise exception 'FAIL: an outsider saw it'; end if;
    begin perform public.set_test_practice(pr, true, null); raise exception 'FAIL: an outsider changed it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    begin perform public.practice_results(pr); raise exception 'FAIL: an outsider read results'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    tried := tried + 1;
  end loop;
  if tried = 0 then raise exception 'FAIL: no outsider tried'; end if;
  raise notice 'test-1142 OK: % outsiders refused', tried;
end $$;
rollback;
