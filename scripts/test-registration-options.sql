-- Self-test for 0218 on Meridian (11): a shared seat limit counts across programmes; an elective whose prerequisite is
-- not passed is refused; a circle of prerequisites is refused; a core course with a missing prerequisite is flagged
-- and only the office can approve that slip; in preference mode students rank instead of choosing, the allotment
-- gives the one seat to one student and lists the other, a re-run gives the same result, confirming stops it; the
-- reports count. Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); s2u uuid := gen_random_uuid();
  v_of bigint; v_ct bigint; s public.semester; v_stu bigint; v_stu2 bigint; v_sec bigint; v_prog bigint; v_prog2 bigint; v_no int;
  c0 bigint; c1 bigint; ca bigint; cb bigint; cs bigint; p1 bigint; e1 bigint; e2 bigint; e3 bigint; e4 bigint; j jsonb; ok boolean; n int; w bigint; v_txt text;
begin
  select * into s from public.semester where school_id = 11 and is_current;
  -- two students of one section of a programme, nothing overdue
  select e.student_id, e.section_id, c.programme_id, (2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end)::int into v_stu, v_sec, v_prog, v_no
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.academic_year_id = s.academic_year_id and e.status = 'active' and sec.school_id = 11 and c.programme_id is not null and c.year_no is not null
    and public.overdue_fees(e.student_id, (now() at time zone 'Asia/Kolkata')::date) = 0
    and not exists (select 1 from public.library_issue i where i.student_id = e.student_id and i.returned_on is null and i.due_on < current_date)
    and (select count(*) from public.student_enrollment e2 where e2.section_id = e.section_id and e2.academic_year_id = s.academic_year_id and e2.status = 'active'
           and public.overdue_fees(e2.student_id, (now() at time zone 'Asia/Kolkata')::date) = 0) >= 2
  limit 1;
  select e.student_id into v_stu2 from public.student_enrollment e where e.section_id = v_sec and e.academic_year_id = s.academic_year_id and e.status = 'active' and e.student_id <> v_stu
    and public.overdue_fees(e.student_id, (now() at time zone 'Asia/Kolkata')::date) = 0
    and not exists (select 1 from public.library_issue i where i.student_id = e.student_id and i.returned_on is null and i.due_on < current_date) limit 1;
  if v_stu2 is null then raise exception 'FAIL no two students to test with'; end if;
  delete from public.course_registration where semester_id = s.id and student_id in (v_stu, v_stu2);
  -- real elective groups of that semester would keep the slips open: set them aside for the test
  update public.programme_course set elective_group = null where programme_id = v_prog and semester_no = v_no and elective_group is not null;
  delete from public.programme_course where programme_id = v_prog and semester_no = v_no;
  -- courses: QAP0 (never taken), core QAP1 needs QAP0; a preference group of A (1 seat) and B (needs QAP0); a shared course S
  insert into public.course (school_id, code, name, credits) values (11, 'QAP0', 'QA Basics', 3) returning id into c0;
  insert into public.course (school_id, code, name, credits) values (11, 'QAP1', 'QA Core', 4) returning id into c1;
  insert into public.course (school_id, code, name, credits) values (11, 'QAPA', 'QA Elective A', 3) returning id into ca;
  insert into public.course (school_id, code, name, credits) values (11, 'QAPB', 'QA Elective B', 3) returning id into cb;
  insert into public.course (school_id, code, name, credits, shared_seat_limit) values (11, 'QAPS', 'QA Shared', 3, 1) returning id into cs;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no) values (11, v_prog, c1, v_no) returning id into p1;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (11, v_prog, ca, v_no, 'QA pref', 1) returning id into e1;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (11, v_prog, cb, v_no, 'QA pref') returning id into e2;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (11, v_prog, cs, v_no, 'QA shared') returning id into e3;
  -- the shared course in a second programme too
  select id into v_prog2 from public.programme where school_id = 11 and id <> v_prog limit 1;
  if v_prog2 is null then insert into public.programme (school_id, code, name, years, semesters) values (11, 'QAPR', 'QA Programme', 3, 6) returning id into v_prog2; end if;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (11, v_prog2, cs, 1, 'QA shared') returning id into e4;

  insert into auth.users (id, email, aud, role) select x, 'qa-ro-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[ou, cu, su, s2u]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-ro-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Advisor', 'qa-ro-c@example.com', 'class_teacher') returning id into v_ct;
  update public.teacher_allotment set staff_id = v_ct where section_id = v_sec and academic_year_id = s.academic_year_id and is_class_teacher;
  if not found then insert into public.teacher_allotment (school_id, staff_id, section_id, academic_year_id, is_class_teacher) values (11, v_ct, v_sec, s.academic_year_id, true); end if;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 11, v_of), (cu, 'staff', 'QA Advisor', 11, v_ct);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 11, v_stu), (s2u, 'student', 'QA Student 2', 11, v_stu2);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_course_prerequisite(c1, c0, 'passed');
  perform public.save_course_prerequisite(cb, c0, 'passed');
  ok := false; begin perform public.save_course_prerequisite(c0, c1, 'passed'); exception when others then ok := sqlerrm like '%circle%'; end;
  if not ok then raise exception 'FAIL a circle of prerequisites was saved'; end if;
  perform public.open_semester_registration(s.id, current_date - 1, current_date + 10, null, null);
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.register_for_semester(v_stu, s.id);
  if j ->> 'status' <> 'registered' or coalesce(j ->> 'prerequisites_missing', '') not like '%QAP1 needs QAP0%' then raise exception 'FAIL core prerequisite not flagged: %', j; end if;
  -- shared seat: one seat across programmes
  perform public.register_course(s.id, v_stu, e3);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_for_semester(v_stu2, s.id);
  ok := false; begin perform public.register_course(s.id, v_stu2, e3); exception when others then ok := sqlerrm like '%across programmes%'; end;
  if not ok then raise exception 'FAIL shared seat limit not kept'; end if;
  -- an elective whose prerequisite is not passed
  ok := false; begin perform public.register_course(s.id, v_stu2, e2); exception when others then ok := sqlerrm like '%needs QAP0%'; end;
  if not ok then raise exception 'FAIL elective prerequisite not checked'; end if;
  if (select shared_used from public.course_seat_usage(s.id) where programme_course_id = e4) <> 1 then raise exception 'FAIL shared usage across programmes'; end if;
  reset role;

  -- the office: more shared seats for the second student; electives by preference
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_course_shared_seats(cs, 2);
  perform public.register_course(s.id, v_stu2, e3);
  perform public.set_elective_mode(s.id, 'preference');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_course(s.id, v_stu, e1); exception when others then ok := sqlerrm like '%ranked preferences%'; end;
  if not ok then raise exception 'FAIL chose an elective in preference mode'; end if;
  ok := false; begin perform public.drop_course(s.id, v_stu, e3); exception when others then ok := sqlerrm like '%allotted%'; end;
  if not ok then raise exception 'FAIL dropped an elective in preference mode'; end if;
  if public.save_elective_preferences(s.id, v_stu, 'QA pref', array[e1, e2]) <> 2 then raise exception 'FAIL preferences'; end if;
  ok := false; begin perform public.save_elective_preferences(s.id, v_stu, 'QA pref', array[e1, e3]); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ranked a course of another group'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_elective_preferences(s.id, v_stu2, 'QA pref', array[e1, e2]);
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.allot_electives(s.id, v_prog, 'first_come');
  reset role;
  select count(*) into n from public.course_registration where semester_id = s.id and programme_course_id = e1 and status = 'registered' and allotted;
  if n <> 1 then raise exception 'FAIL one seat, % allotted: %', n, j; end if;
  if exists (select 1 from public.course_registration where semester_id = s.id and programme_course_id = e2 and status <> 'dropped') then raise exception 'FAIL allotted past a prerequisite'; end if;
  select student_id into w from public.course_registration where semester_id = s.id and programme_course_id = e1 and status = 'registered';
  if not exists (select 1 from jsonb_array_elements(j -> 'unallotted') u where (u ->> 'student_id')::bigint in (v_stu, v_stu2) and (u ->> 'student_id')::bigint <> w and u ->> 'group' = 'QA pref' and (u ->> 'ranked')::boolean) then
    raise exception 'FAIL the student without a seat is not listed: %', j;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.allot_electives(s.id, v_prog, 'first_come');
  reset role;
  if (select count(*) from public.course_registration where semester_id = s.id and programme_course_id = e1 and status = 'registered') <> 1
     or not exists (select 1 from public.course_registration where semester_id = s.id and programme_course_id = e1 and student_id = w and status = 'registered') then raise exception 'FAIL re-run changed the allotment'; end if;

  -- the slip of the student with a seat: prerequisite missing, so the class teacher cannot approve, the office can
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  select prereq_missing into v_txt from public.semester_registration_board(s.id, v_sec) b where b.student_id = w;
  if coalesce(v_txt, '') not like '%QAP1 needs QAP0%' then raise exception 'FAIL board prerequisite: %', v_txt; end if;
  if public.approve_semester_registrations(s.id, array[w]) <> 0 then raise exception 'FAIL class teacher approved past a prerequisite'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.approve_semester_registrations(s.id, array[w]) <> 1 then raise exception 'FAIL the office could not approve'; end if;
  perform public.confirm_elective_allotment(s.id, true);
  ok := false; begin perform public.allot_electives(s.id, v_prog, 'cgpa'); exception when others then ok := sqlerrm like '%confirmed%'; end;
  if not ok then raise exception 'FAIL allotted after confirming'; end if;
  if not exists (select 1 from public.registration_report(s.id) r where r.section_id = v_sec and r.approved >= 1) then raise exception 'FAIL report'; end if;
  if (select registered from public.course_registration_counts(s.id) where course_id = cs) <> 2 or (select seat_limit from public.course_registration_counts(s.id) where course_id = cs) <> 2 then raise exception 'FAIL course counts'; end if;
  reset role;
  raise notice 'registration options ok';
end $$;
rollback;
