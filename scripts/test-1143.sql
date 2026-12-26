-- Self-test for 1143 (how a class is doing). Rolled back.
begin;
create or replace function pg_temp.be(p uuid) returns void language plpgsql as $f$ begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
end $f$;
do $$
declare u record; o uuid; other bigint; y bigint; d date; s1 bigint; s2 bigint; h1 bigint; h2 bigint; h3 bigint; t1 bigint; t2 bigint; before record; a record; b record; tried int := 0; t0 timestamptz; ms numeric; n int; extra bigint;
begin
  -- the biggest class with a teacher who can sign in and teaches a subject every student takes
  for u in select m.user_id, st.school_id, t.staff_id, t.section_id, t.subject_id, t.academic_year_id from public.teacher_allotment t join public.person_membership m on m.staff_id = t.staff_id and m.user_id is not null join public.staff st on st.id = t.staff_id
     join public.academic_year ay on ay.id = t.academic_year_id and ay.is_current
     where t.subject_id is not null order by (select count(*) from public.student_enrollment e where e.section_id = t.section_id and e.status = 'active' and e.academic_year_id = t.academic_year_id) desc limit 80 loop
    perform pg_temp.be(u.user_id);
    exit when public.current_school_id() = u.school_id and app.my_staff_id() = u.staff_id and not public.subject_is_elective(u.subject_id) and app.current_year_id() = u.academic_year_id;
    u.user_id := null;
  end loop;
  if u.user_id is null then raise exception 'SKIP: no teacher who can sign in'; end if;
  y := u.academic_year_id; d := app.school_today();
  select e.student_id into s1 from public.student_enrollment e where e.section_id = u.section_id and e.academic_year_id = y and e.status = 'active' order by e.roll_no, e.student_id limit 1;
  select e.student_id into s2 from public.student_enrollment e where e.section_id = u.section_id and e.academic_year_id = y and e.status = 'active' and e.student_id <> s1 order by e.roll_no, e.student_id limit 1;
  if s2 is null then raise exception 'SKIP: the class has one student'; end if;
  select * into a from public.class_activity(u.section_id, u.subject_id) x where x.student_id = s1;
  select * into b from public.class_activity(u.section_id, u.subject_id) x where x.student_id = s2;

  insert into acad.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by) values (u.school_id, y, u.section_id, u.subject_id, 'h1', d - 2, u.staff_id) returning id into h1;
  insert into acad.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by) values (u.school_id, y, u.section_id, u.subject_id, 'h2', d - 5, u.staff_id) returning id into h2;
  insert into acad.homework (school_id, academic_year_id, section_id, subject_id, title, due_date, created_by) values (u.school_id, y, u.section_id, u.subject_id, 'paper only', d - 3, u.staff_id) returning id into h3;
  insert into acad.homework_submission (school_id, homework_id, student_id) values (u.school_id, h1, s1), (u.school_id, h2, s1), (u.school_id, h1, s2);
  -- an ordinary test (s1 scores 8 of 10, s2 does not take it) and a practice test, which must not count
  insert into exam.test_paper (school_id, academic_year_id, subject_id, section_ids, title, opens_at, closes_at, minutes, published) values (u.school_id, y, u.subject_id, array[u.section_id], 'T', now() - interval '3 days', now() - interval '2 days', 30, true) returning id into t1;
  insert into exam.test_paper (school_id, academic_year_id, subject_id, section_ids, title, opens_at, closes_at, minutes, published, practice) values (u.school_id, y, u.subject_id, array[u.section_id], 'P', now() - interval '3 days', now() - interval '2 days', 30, true, true) returning id into t2;
  insert into exam.test_attempt (school_id, test_id, student_id, attempt_no, deadline, submitted_at, score, total) values (u.school_id, t1, s1, 1, now() - interval '2 days', now() - interval '2 days', 8, 10), (u.school_id, t2, s2, 1, now() - interval '2 days', now() - interval '2 days', 10, 10);

  select * into before from public.class_activity(u.section_id, u.subject_id) x where x.student_id = s1;
  if before.homework_given <> a.homework_given + 2 or before.homework_done <> a.homework_done + 2 or before.tests_given <> a.tests_given + 1 or before.tests_taken <> a.tests_taken + 1 then raise exception 'FAIL: the first student: % then %', a, before; end if;
  select * into before from public.class_activity(u.section_id, u.subject_id) x where x.student_id = s2;
  if before.homework_given <> b.homework_given + 2 or before.homework_done <> b.homework_done + 1 or before.tests_given <> b.tests_given + 1 or before.tests_taken <> b.tests_taken then raise exception 'FAIL: the second student (practice or paper homework counted?): % then %', b, before; end if;

  -- speed, with the class made up to 80 where the database lets students be added this simply
  begin
    select count(*) into n from public.student_enrollment e where e.section_id = u.section_id and e.academic_year_id = y and e.status = 'active';
    for i in n + 1 .. 80 loop
      insert into public.student (school_id, full_name, admission_no) values (u.school_id, 'Test ' || i, 'T1143-' || i) returning id into extra;
      insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (u.school_id, extra, y, u.section_id, 200 + i, 'active');
    end loop;
  exception when others then raise notice 'could not add students: %', sqlerrm; end;
  perform count(*) from public.class_activity(u.section_id, u.subject_id);
  t0 := clock_timestamp(); select count(*) into n from public.class_activity(u.section_id, u.subject_id); ms := extract(epoch from clock_timestamp() - t0) * 1000;
  if ms > 300 then raise exception 'FAIL: slow: % ms for % students', round(ms), n; end if;

  -- who may look
  select t.section_id into other from public.teacher_allotment t where t.school_id = u.school_id and t.academic_year_id = y
    and not exists (select 1 from public.teacher_allotment m where m.staff_id = u.staff_id and m.section_id = t.section_id and m.academic_year_id = y) limit 1;
  if other is not null and not coalesce(app.is_admin_scope() or app.is_exams() or app.my_staff_role() = 'management', false) then
    begin perform public.class_activity(other, u.subject_id); raise exception 'FAIL: a class they do not teach'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  end if;
  if not coalesce(app.is_admin_scope() or app.is_exams() or app.my_staff_role() = 'management', false)
     and not exists (select 1 from public.teacher_allotment m where m.staff_id = u.staff_id and m.section_id = u.section_id and m.academic_year_id = y and m.is_class_teacher) then
    begin perform public.class_activity(u.section_id, null); raise exception 'FAIL: a subject teacher saw the whole class'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  end if;
  for o in select m.user_id from public.person_membership m join public.student_enrollment e on e.student_id = m.student_id where m.user_id is not null and e.section_id = u.section_id limit 1 loop
    perform pg_temp.be(o);
    begin perform public.class_activity(u.section_id, u.subject_id); raise exception 'FAIL: a student saw the class'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  end loop;
  for o in select m.user_id from public.person_membership m join public.staff s on s.id = m.staff_id where m.user_id is not null and s.school_id <> u.school_id limit 3 loop
    perform pg_temp.be(o);
    begin perform public.class_activity(u.section_id, u.subject_id); raise exception 'FAIL: an outsider saw it'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    tried := tried + 1;
  end loop;
  if tried = 0 then raise exception 'FAIL: no outsider tried'; end if;
  raise notice 'test-1143 OK: % ms for % students, % outsiders refused', round(ms), (select count(*) from public.student_enrollment e where e.section_id = u.section_id and e.academic_year_id = y and e.status = 'active'), tried;
end $$;
rollback;
