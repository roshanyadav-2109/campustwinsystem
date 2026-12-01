-- Self-test for 0221 on Meridian (11), with no semester registration list opened: a waived prerequisite lets the
-- student choose; the old approval queue refuses a missing prerequisite to the class teacher and lets the office; a
-- course withdrawn this semester cannot be registered again; students rank with no list and are allotted; who ranked
-- first keeps their place after editing; the programme's maximum credits are kept; confirming then reopening and
-- running again replaces the allotment; dropping a course taken again cancels its unpaid fee; a move to another
-- programme or year drops the old registrations and rankings; app.prereq_missing is not callable by users. Rolled back.
begin;
do $$ declare ou uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); s2u uuid := gen_random_uuid();
  v_of bigint; v_ct bigint; s public.semester; v_stu bigint; v_stu2 bigint; v_sec bigint; v_prog bigint; v_no int; v_other bigint;
  c0 bigint; ca bigint; cb bigint; cw bigint; e1 bigint; e2 bigint; ew bigint; j jsonb; ok boolean; n int; v_reg bigint; v_inv bigint; v_max numeric;
begin
  select * into s from public.semester where school_id = 11 and is_current;
  select e.student_id, e.section_id, c.programme_id, (2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end)::int into v_stu, v_sec, v_prog, v_no
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.academic_year_id = s.academic_year_id and e.status = 'active' and sec.school_id = 11 and c.programme_id is not null and c.year_no is not null
    and not exists (select 1 from public.profile p where p.student_id = e.student_id)
    and (select count(*) from public.student_enrollment e2 where e2.section_id = e.section_id and e2.academic_year_id = s.academic_year_id and e2.status = 'active'
           and not exists (select 1 from public.profile p where p.student_id = e2.student_id)) >= 2
  limit 1;
  select e.student_id into v_stu2 from public.student_enrollment e where e.section_id = v_sec and e.academic_year_id = s.academic_year_id and e.status = 'active' and e.student_id <> v_stu
    and not exists (select 1 from public.profile p where p.student_id = e.student_id) limit 1;
  if v_stu2 is null then raise exception 'FAIL no two students to test with'; end if;
  -- a section of another class (another programme or year), for the move
  select sec.id into v_other from public.section sec join public.class c on c.id = sec.class_id
   where sec.school_id = 11 and c.programme_id is not null and c.year_no is not null and sec.class_id <> (select class_id from public.section where id = v_sec) limit 1;
  delete from acad.semester_registration where semester_id = s.id;
  delete from acad.course_registration where semester_id = s.id and student_id in (v_stu, v_stu2);
  delete from acad.elective_preference where semester_id = s.id;
  update acad.programme_course set elective_group = null where programme_id = v_prog and semester_no = v_no and elective_group is not null;
  delete from acad.programme_course where programme_id = v_prog and semester_no = v_no;
  update public.programme set max_credits_per_semester = null where id = v_prog;
  insert into acad.course (school_id, code, name, credits) values (11, 'QAG0', 'QA Basics', 3) returning id into c0;
  insert into acad.course (school_id, code, name, credits) values (11, 'QAGA', 'QA Elective A', 3) returning id into ca;
  insert into acad.course (school_id, code, name, credits) values (11, 'QAGB', 'QA Elective B', 3) returning id into cb;
  insert into acad.course (school_id, code, name, credits) values (11, 'QAGW', 'QA Withdrawn', 2) returning id into cw;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (11, v_prog, ca, v_no, 'QA g', 1) returning id into e1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (11, v_prog, cb, v_no, 'QA g') returning id into e2;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (11, v_prog, cw, v_no) returning id into ew;

  insert into auth.users (id, email, aud, role) select x, 'qa-rg-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[ou, cu, su, s2u]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-rg-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Advisor', 'qa-rg-c@example.com', 'class_teacher') returning id into v_ct;
  update public.teacher_allotment set staff_id = v_ct where section_id = v_sec and academic_year_id = s.academic_year_id and is_class_teacher;
  if not found then insert into public.teacher_allotment (school_id, staff_id, section_id, academic_year_id, is_class_teacher) values (11, v_ct, v_sec, s.academic_year_id, true); end if;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 11, v_of), (cu, 'staff', 'QA Advisor', 11, v_ct);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 11, v_stu), (s2u, 'student', 'QA Student 2', 11, v_stu2);

  -- student 1 was registered for B before B had a prerequisite (the old approval queue holds such rows)
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_course(s.id, v_stu, e2);
  -- prerequisites: B needs QAG0; not callable by users
  perform public.save_course_prerequisite(cb, c0, 'passed');
  -- since 0470 the office too must give a reason (Override) to register past a prerequisite
  ok := false; begin perform public.register_course(s.id, v_stu2, e2); exception when others then ok := sqlerrm like '%use Override with the reason%'; end;
  if not ok then raise exception 'FAIL the office registered past a prerequisite without an override'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform app.prereq_missing(v_stu2, cb); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL app.prereq_missing callable by a student'; end if;
  ok := false; begin perform public.register_course(s.id, v_stu2, e2); exception when others then ok := sqlerrm like '%needs QAG0%'; end;
  if not ok then raise exception 'FAIL prerequisite not checked'; end if;
  reset role;
  -- the class teacher cannot approve student 1's registration in the old queue, the office can
  select id into v_reg from acad.course_registration where semester_id = s.id and student_id = v_stu and programme_course_id = e2;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.approve_registrations(s.id, array[v_reg]) <> 0 then raise exception 'FAIL class teacher approved past a prerequisite'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.approve_registrations(s.id, array[v_reg]) <> 1 then raise exception 'FAIL the office could not approve'; end if;
  if public.waive_missing_prerequisites(s.id, v_stu, 'QA lateral entry') <> 1 then raise exception 'FAIL waiving the missing prerequisites'; end if;
  -- a waiver lets student 2 choose B
  perform public.waive_prerequisite(v_stu2, c0, 'QA lateral entry');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_course(s.id, v_stu2, e2);
  reset role;
  if not exists (select 1 from acad.course_registration where semester_id = s.id and student_id = v_stu2 and programme_course_id = e2 and status = 'registered') then raise exception 'FAIL waiver not honoured'; end if;

  -- a course withdrawn this semester cannot be registered again
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id, status) values (11, s.id, v_stu2, ew, 'withdrawn');
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_course(s.id, v_stu2, ew); exception when others then ok := sqlerrm like '%withdrawn this semester%'; end;
  if not ok then raise exception 'FAIL re-registered a withdrawn course'; end if;

  -- electives by preference with no registration list
  reset role;
  update acad.course_registration set status = 'dropped' where semester_id = s.id and student_id in (v_stu, v_stu2) and programme_course_id = e2;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_elective_mode(s.id, 'preference');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_elective_preferences(s.id, v_stu, 'QA g', array[e1, e2]);
  reset role;
  update acad.elective_preference set first_ranked_at = now() - interval '2 days', created_at = now() - interval '2 days' where semester_id = s.id and student_id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_elective_preferences(s.id, v_stu2, 'QA g', array[e1, e2]);
  reset role;
  update acad.elective_preference set first_ranked_at = now() - interval '1 day', created_at = now() - interval '1 day' where semester_id = s.id and student_id = v_stu2;
  -- student 1 edits their ranking now: still the first to have ranked
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_elective_preferences(s.id, v_stu, 'QA g', array[e1, e2]);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.allot_electives(s.id, v_prog, 'first_come');
  reset role;
  if not exists (select 1 from acad.course_registration where semester_id = s.id and student_id = v_stu and programme_course_id = e1 and status = 'registered' and allotted) then
    raise exception 'FAIL the first to rank lost the seat: %', j;
  end if;
  -- student 2: B (waived); now limit credits so B does not fit, and re-run
  if not exists (select 1 from acad.course_registration where semester_id = s.id and student_id = v_stu2 and programme_course_id = e2 and status = 'registered') then raise exception 'FAIL student 2 not allotted B: %', j; end if;
  select coalesce(sum(co.credits), 0) into v_max from acad.course_registration z join acad.programme_course y on y.id = z.programme_course_id join acad.course co on co.id = y.course_id
   where z.semester_id = s.id and z.student_id = v_stu2 and z.status not in ('dropped', 'withdrawn') and not z.allotted;
  update public.programme set max_credits_per_semester = greatest(v_max, 0) + 1 where id = v_prog;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.allot_electives(s.id, v_prog, 'first_come');
  reset role;
  if exists (select 1 from acad.course_registration where semester_id = s.id and student_id = v_stu2 and programme_course_id = e2 and status = 'registered') then raise exception 'FAIL allotted over the maximum credits'; end if;
  update public.programme set max_credits_per_semester = null where id = v_prog;
  -- confirm keeps the marks; reopen and run again replaces (no second course in the group)
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.allot_electives(s.id, v_prog, 'first_come');
  perform public.confirm_elective_allotment(s.id, true);
  reset role;
  if (select count(*) from acad.course_registration where semester_id = s.id and allotted and status = 'registered' and student_id in (v_stu, v_stu2)) <> 2 then raise exception 'FAIL confirming cleared the marks'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.confirm_elective_allotment(s.id, false);
  perform public.waive_prerequisite(v_stu, c0, 'QA lateral entry');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_elective_preferences(s.id, v_stu, 'QA g', array[e2, e1]);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.allot_electives(s.id, v_prog, 'first_come');
  reset role;
  if (select count(*) from acad.course_registration z join acad.programme_course y on y.id = z.programme_course_id
      where z.semester_id = s.id and z.student_id = v_stu and y.elective_group = 'QA g' and z.status = 'registered') <> 1 then raise exception 'FAIL re-run after reopening topped up'; end if;
  if not exists (select 1 from acad.course_registration where semester_id = s.id and student_id = v_stu2 and programme_course_id = e1 and status = 'registered') then raise exception 'FAIL freed seat not given on re-run: %', j; end if;

  -- dropping a course taken again cancels its unpaid fee
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status) values (11, v_stu2, v_sec, s.academic_year_id, 'QA repeat fee', 100, current_date + 5, 'due') returning id into v_inv;
  update acad.course_registration set is_repeat = true, invoice_id = v_inv where semester_id = s.id and student_id = v_stu2 and programme_course_id = ew;
  update acad.course_registration set status = 'registered' where semester_id = s.id and student_id = v_stu2 and programme_course_id = ew;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.drop_course(s.id, v_stu2, ew);
  reset role;
  if (select status from fees.fee_invoice where id = v_inv) <> 'cancelled' then raise exception 'FAIL repeat fee not cancelled'; end if;

  -- a move to another programme or year
  if v_other is not null then
    update public.student_enrollment set section_id = v_other where student_id = v_stu and academic_year_id = s.academic_year_id and status = 'active';
    if exists (select 1 from acad.course_registration z join acad.programme_course y on y.id = z.programme_course_id
               where z.semester_id = s.id and z.student_id = v_stu and z.status in ('registered', 'approved') and y.programme_id = v_prog and y.semester_no = v_no)
       and (select c.programme_id from public.section sec join public.class c on c.id = sec.class_id where sec.id = v_other) is distinct from v_prog then
      raise exception 'FAIL old programme registrations kept after the move';
    end if;
    if exists (select 1 from acad.elective_preference where semester_id = s.id and student_id = v_stu) then raise exception 'FAIL rankings kept after the move'; end if;
  end if;
  raise notice 'registration gaps ok';
end $$;
rollback;
