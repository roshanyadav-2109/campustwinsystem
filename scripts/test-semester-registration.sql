-- Self-test for 0213 on Meridian (11, a college): the office opens semester registration; a student cannot choose an
-- elective before registering; an office hold stops registration (with the reason) and releasing it lets them
-- register; registering adds the core courses; a plain teacher cannot approve; the class teacher approves the whole
-- slip (courses approved too); the board shows the statuses. Rolled back.
begin;
insert into core.official_domain (account_id, domain) select distinct core.account_of_school(x), 'example.com' from unnest(array[8, 11, 14]) x where core.account_of_school(x) is not null on conflict do nothing;  -- fixture: the official-email rule (0988)
do $$ declare ou uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); s2u uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); v_stu2 bigint; v_x bigint;
  v_of bigint; v_ct bigint; v_t bigint; s public.semester; v_stu bigint; v_sec bigint; v_prog bigint; v_no int; v_core bigint; v_el bigint; j jsonb; n int; v_status text;
begin
  select * into s from public.semester where school_id = 11 and is_current;
  -- a student in a programme class with no overdue fees or books
  select e.student_id, e.section_id, c.programme_id, (2 * c.year_no - case when s.kind = 'odd' then 1 else 0 end)::int into v_stu, v_sec, v_prog, v_no
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class c on c.id = sec.class_id
  where e.academic_year_id = s.academic_year_id and e.status = 'active' and sec.school_id = 11 and c.programme_id is not null and c.year_no is not null
    and public.overdue_fees(e.student_id, (now() at time zone 'Asia/Kolkata')::date) = 0
    and not exists (select 1 from ops.library_issue i where i.student_id = e.student_id and i.returned_on is null and i.due_on < current_date)
  limit 1;
  if v_stu is null then raise exception 'FAIL no student to test with'; end if;
  delete from acad.course_registration where semester_id = s.id and student_id = v_stu;
  -- one core and one elective course in the student's semester
  insert into acad.course (school_id, code, name, credits) values (11, 'QASR1', 'QA Core Course', 4) returning id into v_core;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (11, v_prog, v_core, v_no) returning id into v_core;
  insert into acad.course (school_id, code, name, credits) values (11, 'QASR2', 'QA Elective Course', 3) returning id into v_el;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group) values (11, v_prog, v_el, v_no, 'QA group') returning id into v_el;

  insert into auth.users (id, email, aud, role) select x, 'qa-sr-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[ou, cu, tu, su]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-sr-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Advisor', 'qa-sr-c@example.com', 'class_teacher') returning id into v_ct;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Teacher', 'qa-sr-t@example.com', 'subject_teacher') returning id into v_t;
  update public.teacher_allotment set staff_id = v_ct where section_id = v_sec and academic_year_id = s.academic_year_id and is_class_teacher;
  if not found then insert into public.teacher_allotment (school_id, staff_id, section_id, academic_year_id, is_class_teacher) values (11, v_ct, v_sec, s.academic_year_id, true); end if;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Office', 11, v_of), (cu, 'staff', 'QA Advisor', 11, v_ct), (tu, 'staff', 'QA Teacher', 11, v_t);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 11, v_stu);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  n := public.open_semester_registration(s.id, current_date - 1, current_date + 10, current_date + 15, 500);
  if n < 1 then raise exception 'FAIL nobody opened'; end if;
  perform public.set_registration_hold(s.id, v_stu, 'QA documents pending');
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.register_course(s.id, v_stu, v_el); raise exception 'FAIL chose an elective before registering'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := public.register_for_semester(v_stu, s.id);
  if j ->> 'status' <> 'held' or (j -> 'holds' ->> 0) not like 'Office hold: QA documents%' then raise exception 'FAIL hold: %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_registration_hold(s.id, v_stu, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  j := public.register_for_semester(v_stu, s.id);
  if j ->> 'status' <> 'registered' then raise exception 'FAIL not registered: %', j; end if;
  reset role;
  -- not approved while an elective is still to choose
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.approve_semester_registrations(s.id, array[v_stu]) <> 0 then raise exception 'FAIL approved with an elective open'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_course(s.id, v_stu, v_el);
  if (public.my_semester_registration(v_stu, s.id) ->> 'status') <> 'registered' then raise exception 'FAIL my registration'; end if;
  reset role;
  -- staff of another campus learn nothing about this student
  insert into auth.users (id, email, aud, role) values (xu, 'qa-sr-x@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Other Campus', 'qa-sr-x@example.com', 'office') returning id into v_x;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (xu, 'staff', 'QA Other Campus', 8, v_x);
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.semester_reg_blockers(v_stu, s.id) is not null or public.my_semester_registration(v_stu, s.id) is not null then raise exception 'FAIL another campus read the registration'; end if;
  reset role;
  if not exists (select 1 from acad.course_registration where semester_id = s.id and student_id = v_stu and programme_course_id = v_core and status = 'registered') then raise exception 'FAIL core course not added'; end if;

  -- a plain teacher cannot approve; the class teacher approves the whole slip
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.approve_semester_registrations(s.id, array[v_stu]) <> 0 then raise exception 'FAIL a plain teacher approved'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  select status into v_status from public.semester_registration_board(s.id, v_sec) b where b.student_id = v_stu;
  if v_status <> 'registered' then raise exception 'FAIL board before: %', v_status; end if;
  if public.approve_semester_registrations(s.id, array[v_stu]) <> 1 then raise exception 'FAIL the advisor could not approve'; end if;
  select status into v_status from public.semester_registration_board(s.id, v_sec) b where b.student_id = v_stu;
  reset role;
  if v_status <> 'approved' then raise exception 'FAIL board after: %', v_status; end if;
  if exists (select 1 from acad.course_registration where semester_id = s.id and student_id = v_stu and status = 'registered') then raise exception 'FAIL courses not approved with the slip'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform public.register_course(s.id, v_stu, v_el); raise exception 'FAIL changed after approval'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- a late registration is charged the late fee as a bill
  select r.student_id into v_stu2 from acad.semester_registration r where r.semester_id = s.id and r.status = 'open' and r.student_id <> v_stu and not exists (select 1 from public.profile p where p.student_id = r.student_id)
    and public.overdue_fees(r.student_id, (now() at time zone 'Asia/Kolkata')::date) = 0
    and not exists (select 1 from ops.library_issue i where i.student_id = r.student_id and i.returned_on is null and i.due_on < current_date) limit 1;
  if v_stu2 is not null then
    update public.semester set registration_closes = current_date - 1, late_until = current_date + 2, late_fine = 500 where id = s.id;
    insert into auth.users (id, email, aud, role) values (s2u, 'qa-sr-s2@example.com', 'authenticated', 'authenticated');
    insert into public.profile (id, role, full_name, school_id, student_id) values (s2u, 'student', 'QA Late Student', 11, v_stu2);
    perform set_config('request.jwt.claims', json_build_object('sub', s2u, 'role', 'authenticated')::text, true); set local role authenticated;
    j := public.register_for_semester(v_stu2, s.id);
    reset role;
    if j ->> 'status' <> 'registered' or not (j ->> 'late')::boolean then raise exception 'FAIL late registration: %', j; end if;
    if not exists (select 1 from fees.fee_invoice i join acad.semester_registration r on r.fine_invoice_id = i.id where r.semester_id = s.id and r.student_id = v_stu2 and i.amount = 500) then
      raise exception 'FAIL the late fee was not billed';
    end if;
  end if;
  raise notice 'semester registration ok';
end $$;
rollback;
