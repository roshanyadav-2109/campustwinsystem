-- Self-test for 0217 on Meridian (11): results are published; a supplementary exam for every semester refuses
-- registrations until its course papers are listed; papers are copied from a regular exam for the courses with
-- backlogs; a student sees the exam period with their backlog marked and applies; a regular exam that takes
-- registrations withholds the hall ticket until the student registers (and the exam fee is billed). Rolled back.
begin;
do $$ declare u uuid := gen_random_uuid(); su uuid := gen_random_uuid(); v_coe bigint; v_sem bigint; v_sec bigint; v_type bigint; v_year bigint;
  v_reg bigint; v_supp bigint; k1 bigint; c1 bigint; n int; ok boolean; v_mine text; v_card record; v_cls bigint; v_subj bigint; v_inv bigint;
begin
  insert into auth.users (id, email, aud, role) values (u, 'qa-er-coe@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA CoE', 'qa-er-coe@example.com', 'subject_teacher') returning id into v_coe;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', 'QA CoE', 11, v_coe);
  insert into public.staff_position (school_id, staff_id, title_id) select 11, v_coe, id from public.position_title where school_id = 11 and access_type = 'exams_head' and scope_level in ('campus', 'university') limit 1;
  select id into v_sem from public.semester where school_id = 11 and kind = 'odd' order by starts_on desc limit 1;
  select e.section_id into v_sec from public.course_registration r join public.student_enrollment e on e.student_id = r.student_id and e.status = 'active'
   where r.semester_id = v_sem group by e.section_id order by count(*) desc limit 1;
  select id into v_type from public.assessment_type where school_id = 11 and code = 'annual';
  select id into v_year from public.academic_year where school_id = 11 and is_current;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.publish_semester_results(v_sem, v_sec);
  reset role;
  -- a backlog of a student still on the rolls, in a course taught as a subject of their class
  select b.student_id, b.course_id into k1, c1 from public.semester_backlogs(v_sem) b
   where exists (select 1 from public.student_enrollment e where e.student_id = b.student_id and e.academic_year_id = v_year and e.status = 'active')
     and exists (select 1 from public.subject sb where sb.course_id = b.course_id and sb.school_id = 11) limit 1;
  if k1 is null then
    -- the published results may have no fails: make one
    select cr.student_id, cr.course_id into k1, c1 from public.course_result cr
     where cr.semester_id = v_sem and cr.school_id = 11 and exists (select 1 from public.subject sb where sb.course_id = cr.course_id and sb.school_id = 11)
       and exists (select 1 from public.student_enrollment e where e.student_id = cr.student_id and e.academic_year_id = v_year and e.status = 'active') limit 1;
    update public.course_result set passed = false, grade = 'F', point = 0 where semester_id = v_sem and student_id = k1 and course_id = c1;
  end if;
  if k1 is null then raise exception 'FAIL no result to test with'; end if;
  select sec.class_id into v_cls from public.student_enrollment e join public.section sec on sec.id = e.section_id where e.student_id = k1 and e.academic_year_id = v_year and e.status = 'active';
  select id into v_subj from public.subject where course_id = c1 and school_id = 11 limit 1;

  -- a regular exam of the period with that course's paper for the student's class, taking registrations with a fee
  insert into public.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, needs_registration, exam_fee)
  values (11, v_year, 'QA End semester', 1, v_type, 'regular', true, 300) returning id into v_reg;
  insert into public.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks)
  values (11, v_reg, v_cls, v_subj, current_date + 20, '10:00', '13:00', 100);
  -- a supplementary exam for every semester
  insert into public.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, for_semester_id, fee_per_course)
  values (11, v_year, 'QA Backlogs all semesters', 1, v_type, 'supplementary', null, 400) returning id into v_supp;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_backlogs(v_supp); exception when others then ok := sqlerrm like 'List the course papers%'; end;
  if not ok then raise exception 'FAIL registered before the papers were listed'; end if;
  n := public.copy_backlog_papers(v_supp, v_reg);
  if n <> 1 then raise exception 'FAIL copied % papers', n; end if;
  if public.copy_backlog_papers(v_supp, v_reg) <> 0 then raise exception 'FAIL copied twice'; end if;
  if public.session_open_backlogs(v_supp) < 1 then raise exception 'FAIL no open backlogs counted'; end if;
  reset role;

  -- the student sees the period: their regular paper, and the backlog paper marked
  insert into auth.users (id, email, aud, role) values (su, 'qa-er-stu@example.com', 'authenticated', 'authenticated');
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student', 11, k1);
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  select mine into v_mine from public.my_exam_offers(k1) where session_id = v_supp and course_id = c1;
  if v_mine is distinct from 'backlog' then raise exception 'FAIL backlog not marked: %', v_mine; end if;
  if not exists (select 1 from public.my_exam_offers(k1) where session_id = v_reg and mine = 'regular' and not registered) then raise exception 'FAIL regular paper not shown'; end if;
  if not exists (select 1 from public.open_supplementary(k1) where session_id = v_supp and all_semesters and c1 = any(course_ids)) then raise exception 'FAIL open supplementary'; end if;
  -- applies for the backlog: attempt in the failed course's semester
  if public.register_backlogs(v_supp, k1, c1) <> 1 then raise exception 'FAIL could not apply'; end if;
  if (select mine from public.my_exam_offers(k1) where session_id = v_supp and course_id = c1) <> 'applied' then raise exception 'FAIL not shown as applied'; end if;
  reset role;
  if (select semester_id from public.supp_registration where session_id = v_supp and student_id = k1 and course_id = c1) <> v_sem then raise exception 'FAIL wrong semester on the attempt'; end if;

  -- the regular exam: no hall ticket before registering
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into v_card from public.prepare_admit_cards(v_reg, (select e.section_id from public.student_enrollment e where e.student_id = k1 and e.academic_year_id = v_year and e.status = 'active'), k1);
  if not v_card.withheld or v_card.reason <> 'Not registered for this exam' then raise exception 'FAIL hall ticket before registering: % %', v_card.withheld, v_card.reason; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_for_exam(v_reg, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student registered everyone'; end if;
  if public.register_for_exam(v_reg, k1) <> 1 then raise exception 'FAIL student could not register'; end if;
  if public.register_for_exam(v_reg, k1) <> 0 then raise exception 'FAIL registered twice'; end if;
  reset role;
  select invoice_id into v_inv from public.exam_registration where session_id = v_reg and student_id = k1;
  if (select amount from public.fee_invoice where id = v_inv) <> 300 then raise exception 'FAIL exam fee not billed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into v_card from public.prepare_admit_cards(v_reg, (select e.section_id from public.student_enrollment e where e.student_id = k1 and e.academic_year_id = v_year and e.status = 'active'), k1);
  if v_card.reason is null or v_card.reason not like 'Fees overdue%' and v_card.reason not like 'Held back%' and v_card.reason not like 'Attendance short%' then raise exception 'FAIL unpaid exam fee: %', v_card.reason; end if;
  if not exists (select 1 from public.exam_registration_summary(v_reg) where registered >= 1 and fee_unpaid >= 1) then raise exception 'FAIL summary'; end if;
  perform public.cancel_exam_registration(v_reg, k1);
  reset role;
  if (select status from public.fee_invoice where id = v_inv) <> 'cancelled' then raise exception 'FAIL fee not cancelled'; end if;
  raise notice 'exam registration ok';
end $$;
rollback;
