-- Self-test for 0220 on Meridian (11), current odd semester. Last year a Year 2 CSE student failed CSE101 (semester 1).
-- CSE101 is set to have its own backlog class: re-registering gives no junior section and joins the class; a teacher
-- marks a backlog lecture at any hour and enters the marks; the course publishes as attempt 2 (repeat) and a revision
-- keeps attempt 2. 'Exam only' refuses re-registering. A paid repeat fee is reused after cancelling and registering
-- again; a paid exam fee is reused after an exam registration is cancelled and made again. Another institution's
-- office cannot cancel the repeat or read the exam registration counts. Rolled back.
begin;
do $$ declare u uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); su uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); xu uuid := gen_random_uuid();
  v_coe bigint; v_of bigint; v_t bigint; v_x bigint; v_sem bigint := 9; v_old_year bigint; v_old bigint; v_type bigint; v_sec2 bigint;
  k bigint; c101 bigint; v_sub101 bigint; v_batch bigint; v_sch bigint; v_rec record; ok boolean; t text; n int; v_cr exam.course_result; v_inv bigint; v_reg bigint; v_subj54 bigint;
begin
  -- keep the semester around today (it may have ended since the demo data was made); rolled back
  update public.semester set ends_on = greatest(ends_on, (now() at time zone 'Asia/Kolkata')::date + 1) where id = v_sem;
  update public.semester set starts_on = greatest(starts_on, (now() at time zone 'Asia/Kolkata')::date + 2), ends_on = greatest(ends_on, (now() at time zone 'Asia/Kolkata')::date + 120)
   where school_id = 11 and id <> v_sem and academic_year_id = (select academic_year_id from public.semester where id = v_sem) and starts_on > (select starts_on from public.semester where id = v_sem);
  select course_id into c101 from acad.programme_course where id = 121;
  select id into v_sub101 from public.subject where course_id = c101 and school_id = 11 order by id limit 1;
  select id into v_type from exam.assessment_type where school_id = 11 and code = 'annual';
  select e.section_id into v_sec2 from public.student_enrollment e join public.section sec on sec.id = e.section_id
   where sec.class_id = 54 and e.academic_year_id = 10 and e.status = 'active'
     and exists (select 1 from acad.course_registration r where r.student_id = e.student_id and r.semester_id = v_sem and r.programme_course_id = 126 and r.status <> 'dropped')
   group by e.section_id order by count(*) desc limit 1;
  select e.student_id into k from public.student_enrollment e where e.section_id = v_sec2 and e.academic_year_id = 10 and e.status = 'active'
     and exists (select 1 from acad.course_registration r where r.student_id = e.student_id and r.semester_id = v_sem and r.programme_course_id = 126 and r.status <> 'dropped') order by e.student_id limit 1;
  if k is null then raise exception 'FAIL no student to test with'; end if;
  update acad.semester_registration set status = 'registered' where semester_id = v_sem and student_id = k;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (11, 'QA 2025-26', '2025-04-01', '2026-03-31', false) returning id into v_old_year;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on) values (11, v_old_year, 'odd', '2025-07-01', '2025-11-30') returning id into v_old;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, cia, cia_max, ese, ese_max, percent, grade, point, passed)
  values (11, v_old, k, c101, 1, 4, 10, 40, 10, 60, 20, 'F', 0, false);

  insert into auth.users (id, email, aud, role) select x, 'qa-bc-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[u, ou, su, tu, xu]) x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA CoE', 'qa-bc-coe@example.com', 'subject_teacher') returning id into v_coe;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-bc-o@example.com', 'office') returning id into v_of;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Backlog Teacher', 'qa-bc-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Other Office', 'qa-bc-x@example.com', 'office') returning id into v_x;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u, 'staff', 'QA CoE', 11, v_coe), (ou, 'staff', 'QA Office', 11, v_of), (tu, 'staff', 'QA Teacher', 11, v_t), (xu, 'staff', 'QA Other', 8, v_x);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Repeater', 11, k);
  insert into public.staff_position (school_id, staff_id, title_id) select 11, v_coe, id from public.position_title where school_id = 11 and access_type = 'exams_head' and scope_level in ('campus', 'university') limit 1;

  -- the office: re-registering on, a fee of Rs 500; CSE101 exam only first
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_course_change_rules(true, false, 500, null);
  update public.semester set add_drop_until = null where id = v_sem;
  perform public.set_course_backlog_mode(c101, 'exam_only');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_repeat_course(v_sem, k, 121); exception when others then ok := sqlerrm like '%no classes for backlogs%'; end;
  if not ok then raise exception 'FAIL re-registered an exam-only course'; end if;
  ok := false; begin perform public.set_course_backlog_mode(c101, 'separate'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student changed the backlog mode'; end if;
  reset role;
  -- a backlog class of its own, with a teacher
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_course_backlog_mode(c101, 'separate');
  v_batch := public.save_backlog_batch(null, v_sem, c101, 'QA Evening batch', array[v_t]);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  t := public.register_repeat_course(v_sem, k, 121);
  if t <> 'registered:separate' then raise exception 'FAIL register: %', t; end if;
  reset role;
  if (select attend_section_id from acad.course_registration where semester_id = v_sem and student_id = k and programme_course_id = 121) is not null then raise exception 'FAIL a junior section was given'; end if;
  if not exists (select 1 from exam.backlog_batch_member where batch_id = v_batch and student_id = k) then raise exception 'FAIL not put in the backlog class'; end if;
  select invoice_id into v_inv from acad.course_registration where semester_id = v_sem and student_id = k and programme_course_id = 121;
  if v_inv is null then raise exception 'FAIL repeat fee not billed'; end if;
  update fees.fee_invoice set paid_amount = 500, status = 'paid' where id = v_inv;
  -- cancel and register again: the paid fee is used again
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cancel_repeat_course(v_sem, k, 121);
  if public.register_repeat_course(v_sem, k, 121) <> 'registered:separate' then raise exception 'FAIL register again'; end if;
  reset role;
  if (select invoice_id from acad.course_registration where semester_id = v_sem and student_id = k and programme_course_id = 121) <> v_inv
     or (select count(*) from fees.fee_invoice where student_id = k and title like 'Re-registration fee%') <> 1 then raise exception 'FAIL repeat fee billed twice'; end if;
  -- another institution cannot cancel it
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.cancel_repeat_course(v_sem, k, 121); exception when others then ok := true; end;
  reset role;
  if not ok or not exists (select 1 from acad.course_registration where semester_id = v_sem and student_id = k and programme_course_id = 121 and status = 'registered') then raise exception 'FAIL another institution cancelled the repeat'; end if;

  -- the teacher marks a backlog lecture in the evening, and the marks
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.backlog_batches(v_sem) where id = v_batch and mine and members = 1) then raise exception 'FAIL teacher does not see the class'; end if;
  if public.mark_backlog_lecture(v_batch, current_date, '18:30', '{}') <> 1 then raise exception 'FAIL marking'; end if;
  if not exists (select 1 from public.backlog_batch_roster(v_batch) where student_id = k and held = 1 and attended = 1) then raise exception 'FAIL roster attendance'; end if;
  if (select count(*) from public.backlog_lectures(v_batch) where hour = 18) <> 1 then raise exception 'FAIL lecture list'; end if;
  select p.eval_scheme_id into v_sch from acad.programme_course pc join public.programme p on p.id = pc.programme_id where pc.id = 121;
  for v_rec in select distinct ec.assessment_type_id from exam.eval_component ec where ec.scheme_id = v_sch loop
    n := public.save_backlog_marks(v_batch, 'QA test ' || v_rec.assessment_type_id, v_rec.assessment_type_id, 100, current_date, array[k], array[92]::numeric[], array[false]);
    if n <> 1 then raise exception 'FAIL saving marks'; end if;
  end loop;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.mark_backlog_lecture(v_batch, (now() at time zone 'Asia/Kolkata')::date + 1, '18:30', '{}'); exception when others then ok := sqlerrm like '%future%'; end;
  if not ok then raise exception 'FAIL marked a future day'; end if;
  reset role;

  -- publishing the student's own section: CSE101 attempt 2 (repeat), passed; a revision keeps attempt 2
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.compute_course_results(v_sem, v_sec2) where student_id = k and course_id = c101 and is_repeat and status = 'pass') then
    raise exception 'FAIL compute: %', (select string_agg(status || ' ' || coalesce(percent::text, '-'), ',') from public.compute_course_results(v_sem, v_sec2) where student_id = k and course_id = c101);
  end if;
  perform public.publish_semester_results(v_sem, v_sec2);
  select * into v_cr from exam.course_result where semester_id = v_sem and student_id = k and course_id = c101;
  if v_cr.id is null or v_cr.attempt <> 2 or v_cr.kind <> 'repeat' or not v_cr.passed then raise exception 'FAIL repeat result'; end if;
  perform public.publish_semester_results(v_sem, v_sec2, 'QA recheck');
  if (select count(*) from exam.course_result where student_id = k and course_id = c101 and kind = 'repeat') <> 1
     or (select attempt from exam.course_result where student_id = k and course_id = c101 and kind = 'repeat') <> 2 then raise exception 'FAIL revision renumbered the repeat'; end if;
  reset role;

  -- exam registration: cancel and register again reuses a paid fee; another institution sees nothing
  select cs.subject_id into v_subj54 from public.class_subject cs where cs.class_id = 54 limit 1;
  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, needs_registration, exam_fee) values (11, 10, 'QA Reg exam', 1, v_type, 'regular', true, 300) returning id into v_reg;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks) values (11, v_reg, 54, v_subj54, current_date + 20, '10:00', '13:00', 100);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.register_for_exam(v_reg, k) <> 1 then raise exception 'FAIL exam registration'; end if;
  reset role;
  select invoice_id into v_inv from exam.exam_registration where session_id = v_reg and student_id = k;
  update fees.fee_invoice set paid_amount = 300, status = 'paid' where id = v_inv;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.cancel_exam_registration(v_reg, k);
  if exists (select 1 from public.exam_registration_summary(v_reg) where registered > 0) then raise exception 'FAIL cancelled still counted'; end if;
  if public.register_for_exam(v_reg, k) <> 1 then raise exception 'FAIL registering again'; end if;
  reset role;
  if (select invoice_id from exam.exam_registration where session_id = v_reg and student_id = k) <> v_inv
     or (select count(*) from fees.fee_invoice where student_id = k and title like 'Exam fee: QA Reg exam%') <> 1 then raise exception 'FAIL exam fee billed twice'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.exam_registration_summary(v_reg)) then raise exception 'FAIL another institution read the counts'; end if;
  reset role;
  raise notice 'backlog classes ok';
end $$;
rollback;
