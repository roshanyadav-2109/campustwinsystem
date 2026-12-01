-- Self-test for 0470 (CBCS registration depth) on Meridian (11, a college); Lakeview (12) for isolation; Greenfield (8,
-- a school) sees nothing. Rolled back. Proves: unlimited courses never block; waiting list order, promotion on a
-- drop and on a higher limit (exactly the free seats, a second run gives nothing); office move/remove with reasons;
-- prerequisites with a minimum grade block students and need an office override with a reason; timetable clash in
-- block and warn modes; add/drop window and its history; provisional -> confirmed on payment and release of unpaid
-- seats; MOOC credits counted after approval; open electives; cross-tenant isolation; a student sees only self.
begin;
do $$ declare
  ou uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); gu uuid := gen_random_uuid();
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid();
  v_sem bigint; v_year bigint; v_prog bigint; v_semno int; v_sec bigint; v_sec2 bigint; v_other_prog bigint;
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; v_off bigint; v_xoff bigint; v_goff bigint;
  c_e1 bigint; c_e2 bigint; c_e3 bigint; c_c1 bigint; c_pre bigint; e1 bigint; e2 bigint; e3 bigint; c1 bigint;
  sb_e1 bigint; sb_c1 bigint; v_id bigint; v_ext bigint; n int; t text; ok boolean; rec record; v_key text; v_today date := (now() at time zone 'Asia/Kolkata')::date; j jsonb;
begin
  select id, academic_year_id into v_sem, v_year from public.semester where school_id = 11 and is_current;
  if v_sem is null then raise exception 'SETUP Meridian has no current semester'; end if;
  if exists (select 1 from public.semester_registration where semester_id = v_sem) then raise exception 'SETUP expected no semester registration list'; end if;
  -- four students of one section with core registrations this semester
  select e.section_id into v_sec from public.course_registration r join public.student_enrollment e on e.student_id = r.student_id and e.academic_year_id = v_year and e.status = 'active'
   where r.semester_id = v_sem and r.school_id = 11 and not exists (select 1 from public.profile p where p.student_id = r.student_id) group by e.section_id having count(distinct r.student_id) >= 4 order by e.section_id limit 1;
  select (array_agg(x))[1], (array_agg(x))[2], (array_agg(x))[3], (array_agg(x))[4] into s1, s2, s3, s4
    from (select distinct e.student_id x from public.student_enrollment e join public.course_registration r on r.student_id = e.student_id and r.semester_id = v_sem
          where e.section_id = v_sec and e.academic_year_id = v_year and e.status = 'active' and not exists (select 1 from public.profile p where p.student_id = e.student_id) order by 1 limit 4) q;
  select c.programme_id, (2 * c.year_no - case when sm.kind = 'odd' then 1 else 0 end)::int into v_prog, v_semno
    from public.semester sm join public.section sec on sec.id = v_sec join public.class c on c.id = sec.class_id where sm.id = v_sem;
  if v_prog is null or s4 is null then raise exception 'SETUP no programme students'; end if;
  select id into v_sec2 from public.section where school_id = 11 and id <> v_sec order by id limit 1;
  select id into v_other_prog from public.programme where school_id = 11 and id <> v_prog order by id limit 1;
  update public.programme set max_credits_per_semester = null where id = v_prog;
  update public.school set cbcs_clash_mode = 'off', cbcs_pay_to_confirm = false, cbcs_oe_other_dept = false where id = 11;

  insert into public.course (school_id, code, name, credits, kind) values (11, 'QAE1', 'QA Elective One', 3, 'elective') returning id into c_e1;
  insert into public.course (school_id, code, name, credits, kind) values (11, 'QAE2', 'QA Elective Two', 3, 'elective') returning id into c_e2;
  insert into public.course (school_id, code, name, credits, kind) values (11, 'QAE3', 'QA Elective Three', 3, 'elective') returning id into c_e3;
  insert into public.course (school_id, code, name, credits, kind) values (11, 'QAC1', 'QA Clash Course', 3, 'elective') returning id into c_c1;
  insert into public.course (school_id, code, name, credits) values (11, 'QAPRE', 'QA Foundations', 3) returning id into c_pre;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (11, v_prog, c_e1, v_semno, 'QAG1', 1) returning id into e1;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (11, v_prog, c_e2, v_semno, 'QAG1', null) returning id into e2;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (11, v_prog, c_e3, v_semno, 'QAG1', null) returning id into e3;
  insert into public.programme_course (school_id, programme_id, course_id, semester_no, elective_group, seat_limit) values (11, v_prog, c_c1, v_semno, 'QAG2', null) returning id into c1;

  insert into auth.users (id, email, aud, role) values (ou, 'qa-cbcs-o@example.com', 'authenticated', 'authenticated'), (xu, 'qa-cbcs-x@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-cbcs-g@example.com', 'authenticated', 'authenticated'), (u1, 'qa-cbcs-1@example.com', 'authenticated', 'authenticated'), (u2, 'qa-cbcs-2@example.com', 'authenticated', 'authenticated'),
    (u3, 'qa-cbcs-3@example.com', 'authenticated', 'authenticated'), (u4, 'qa-cbcs-4@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA CBCS Office', 'qa-cbcs-o@example.com', 'office') returning id into v_off;
  insert into public.staff (school_id, full_name, email, role) values (12, 'QA Lakeview Office', 'qa-cbcs-x@example.com', 'office') returning id into v_xoff;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA School Office', 'qa-cbcs-g@example.com', 'office') returning id into v_goff;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA CBCS Office', 11, v_off), (xu, 'staff', 'QA Lakeview Office', 12, v_xoff), (gu, 'staff', 'QA School Office', 8, v_goff);
  insert into public.profile (id, role, full_name, school_id, student_id) values (u1, 'student', 'QA S1', 11, s1), (u2, 'student', 'QA S2', 11, s2), (u3, 'student', 'QA S3', 11, s3), (u4, 'student', 'QA S4', 11, s4);

  -- ===== 1. unlimited courses never block =====
  foreach v_id in array array[s1, s2, s3] loop
    perform set_config('request.jwt.claims', json_build_object('sub', case v_id when s1 then u1 when s2 then u2 else u3 end, 'role', 'authenticated')::text, true); set local role authenticated;
    perform public.register_course(v_sem, v_id, e2);
    ok := false; begin perform public.join_waitlist(v_sem, v_id, e2); exception when others then ok := sqlerrm like '%no seat limit%'; end;
    if not ok then raise exception 'FAIL waiting list offered on an unlimited course'; end if;
    reset role;
  end loop;
  if app.seats_used(v_sem, e2) <> 3 then raise exception 'FAIL unlimited course has % seats used', app.seats_used(v_sem, e2); end if;

  -- ===== 2. waiting list =====
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_course(v_sem, s1, e1);                     -- the only seat; s1's E2 gives way
  reset role;
  if exists (select 1 from public.course_registration where semester_id = v_sem and student_id = s1 and programme_course_id = e2 and status <> 'dropped') then raise exception 'FAIL group swap'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_course(v_sem, s2, e1); exception when others then ok := sqlerrm like '%full%'; end;
  if not ok then raise exception 'FAIL a full course registered'; end if;
  n := public.join_waitlist(v_sem, s2, e1); if n <> 1 then raise exception 'FAIL s2 place %', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  n := public.join_waitlist(v_sem, s3, e1); if n <> 2 then raise exception 'FAIL s3 place %', n; end if;
  select place into n from public.my_waitlist(v_sem, s3) where programme_course_id = e1 and status = 'waiting';
  if n <> 2 then raise exception 'FAIL s3 sees place %', n; end if;
  -- a student sees only self
  select count(*) into n from public.course_waitlist; if n <> 1 then raise exception 'FAIL s3 sees % waiting rows', n; end if;
  select count(*) into n from public.my_waitlist(v_sem, s2); if n <> 0 then raise exception 'FAIL s3 sees s2''s waiting list'; end if;
  ok := false; begin perform public.join_waitlist(v_sem, s2, e1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL s3 queued for s2'; end if;
  ok := false; begin perform public.move_waitlist_entry((select id from public.course_waitlist limit 1), 1, 'jump'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student moved the queue'; end if;
  reset role;
  -- s1 drops: exactly s2 (first) gets the seat
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.drop_course(v_sem, s1, e1);
  reset role;
  if app.seats_used(v_sem, e1) <> 1 then raise exception 'FAIL % seats used after promotion', app.seats_used(v_sem, e1); end if;
  if not exists (select 1 from public.course_registration where semester_id = v_sem and student_id = s2 and programme_course_id = e1 and status = 'registered') then raise exception 'FAIL s2 not promoted'; end if;
  if exists (select 1 from public.course_registration where semester_id = v_sem and student_id = s2 and programme_course_id = e2 and status <> 'dropped') then raise exception 'FAIL s2 kept the other choice'; end if;
  if (select status from public.course_waitlist where student_id = s3 and programme_course_id = e1) <> 'waiting' then raise exception 'FAIL s3 promoted too'; end if;
  if (select count(*) from public.notification where student_id = s2 and title like 'You got a seat%') < 1 then raise exception 'FAIL no notice to s2'; end if;
  -- a second run gives nothing (the seat is taken)
  if app.promote_waitlist(v_sem, c_e1) <> 0 or app.seats_used(v_sem, e1) <> 1 then raise exception 'FAIL repeated promotion overfilled'; end if;
  -- a higher limit lets s3 in, and only s3
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  update public.programme_course set seat_limit = 2 where id = e1;
  reset role;
  if app.seats_used(v_sem, e1) <> 2 or (select status from public.course_waitlist where student_id = s3 and programme_course_id = e1) <> 'promoted' then raise exception 'FAIL raised limit did not promote s3'; end if;
  -- office: move and remove with reasons
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.join_waitlist(v_sem, s4, e1);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.join_waitlist(v_sem, s1, e1);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  select id into v_id from public.waitlist_board(v_sem) where student_id = s1;
  ok := false; begin perform public.move_waitlist_entry(v_id, 1, ''); exception when others then ok := sqlerrm like '%reason%'; end;
  if not ok then raise exception 'FAIL move without a reason'; end if;
  perform public.move_waitlist_entry(v_id, 1, 'Final-year student needs this elective');
  select place into n from public.waitlist_board(v_sem) where student_id = s1; if n <> 1 then raise exception 'FAIL s1 not first after move (%)', n; end if;
  select place into n from public.waitlist_board(v_sem) where student_id = s4; if n <> 2 then raise exception 'FAIL s4 not second after move (%)', n; end if;
  if not exists (select 1 from public.registration_override_log(v_sem) where kind = 'waitlist_move') then raise exception 'FAIL move not logged'; end if;
  select id into v_id from public.waitlist_board(v_sem) where student_id = s4;
  perform public.remove_waitlist_entry(v_id, 'Left the programme');
  if exists (select 1 from public.waitlist_board(v_sem) where student_id = s4) then raise exception 'FAIL remove'; end if;
  reset role;

  -- ===== 3. prerequisites with a minimum grade =====
  insert into public.course_prerequisite (school_id, course_id, needs_course_id, kind, min_point) values (11, c_e3, c_pre, 'passed', 7);
  insert into public.course_result (school_id, semester_id, student_id, course_id, credits, grade, point, passed) values (11, v_sem, s4, c_pre, 3, 'B', 6, true);
  insert into public.course_result (school_id, semester_id, student_id, course_id, credits, grade, point, passed) values (11, v_sem, s3, c_pre, 3, 'A', 8, true);
  if app.prereq_missing(s3, c_e3) is not null then raise exception 'FAIL grade 8 does not meet a 7 minimum'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_course(v_sem, s4, e3); exception when others then ok := sqlerrm like '%needs QAPRE%'; end;
  if not ok then raise exception 'FAIL grade 6 passed a 7 minimum'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_course(v_sem, s4, e3); exception when others then ok := sqlerrm like '%Override%'; end;
  if not ok then raise exception 'FAIL the office passed a prerequisite silently'; end if;
  ok := false; begin perform public.register_course_override(v_sem, s4, e3, 'x', array['prerequisite']); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL override without a reason'; end if;
  perform public.register_course_override(v_sem, s4, e3, 'Lateral entry: equivalent course at diploma', array['prerequisite']);
  reset role;
  if not exists (select 1 from public.course_registration where semester_id = v_sem and student_id = s4 and programme_course_id = e3 and status = 'registered') then raise exception 'FAIL override did not register'; end if;
  if not exists (select 1 from public.prerequisite_waiver where student_id = s4 and course_id = c_pre) then raise exception 'FAIL no waiver'; end if;
  if not exists (select 1 from public.registration_override where student_id = s4 and kind = 'prerequisite') then raise exception 'FAIL override not recorded'; end if;
  if not exists (select 1 from public.audit_log where entity = 'Registration override' and school_id = 11 and at > now() - interval '1 minute') then raise exception 'FAIL override not on the change log'; end if;

  -- ===== 4. timetable clash =====
  insert into public.subject (school_id, name, code, course_id) values (11, 'QA Elective One', 'QAE1', c_e1) returning id into sb_e1;
  insert into public.subject (school_id, name, code, course_id) values (11, 'QA Clash Course', 'QAC1', c_c1) returning id into sb_c1;
  delete from public.timetable_slot where academic_year_id = v_year and ((section_id = v_sec and day_of_week = 1 and period_no = 1) or (section_id = v_sec2 and day_of_week = 1 and period_no = 1));
  if not exists (select 1 from public.timetable_period where school_id = 11 and period_no = 1) then
    insert into public.timetable_period (school_id, period_no, label, start_time, end_time) values (11, 1, 'Period 1', '09:00', '10:00');
  end if;
  insert into public.timetable_slot (school_id, academic_year_id, section_id, day_of_week, period_no, subject_id) values (11, v_year, v_sec, 1, 1, sb_e1), (11, v_year, v_sec2, 1, 1, sb_c1);
  update public.school set cbcs_clash_mode = 'block' where id = 11;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.course_clashes(v_sem, s2) where programme_course_id = c1 and clashes like 'QAE1 (Mon period 1)%') then raise exception 'FAIL clash not listed'; end if;
  ok := false; begin perform public.register_course(v_sem, s2, c1); exception when others then ok := sqlerrm like '%clashes%QAE1%'; end;
  if not ok then raise exception 'FAIL block mode let a clash through'; end if;
  reset role;
  update public.school set cbcs_clash_mode = 'warn' where id = 11;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  t := public.register_course(v_sem, s2, c1);
  if t not like 'registered; clashes with QAE1%' then raise exception 'FAIL warn mode answer: %', t; end if;
  perform public.drop_course(v_sem, s2, c1);
  reset role;
  update public.school set cbcs_clash_mode = 'off' where id = 11;

  -- ===== 5. add and drop window, with history =====
  update public.semester set registration_closes = v_today - 5 where id = v_sem;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_add_drop_window(v_sem, v_today + 2, v_today + 10, 'Senate decision 12/2026');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_course(v_sem, s1, c1); exception when others then ok := sqlerrm like 'Add and drop opens%'; end;
  if not ok then raise exception 'FAIL student registered before add and drop opened'; end if;
  ok := false; begin perform public.set_add_drop_window(v_sem, null, null, 'x'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student set the window'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_course(v_sem, s1, c1);       -- the office may
  perform public.drop_course(v_sem, s1, c1);
  perform public.set_add_drop_window(v_sem, null, v_today - 1, 'Closed early');
  if (select count(*) from public.semester_window_history(v_sem) where reason is not null) < 3 then raise exception 'FAIL window history'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_course(v_sem, s1, c1); exception when others then ok := sqlerrm like '%closed on%'; end;
  if not ok then raise exception 'FAIL student registered after add and drop closed'; end if;
  reset role;
  update public.semester set registration_closes = null, add_drop_opens = null, add_drop_until = null where id = v_sem;

  -- ===== 6. pay to confirm =====
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_cbcs_settings('off', true, 1000, 7, false);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_course(v_sem, s4, c1);
  select * into rec from public.my_course_payments(v_sem, s4) where programme_course_id = c1;
  if rec.pay_state is distinct from 'provisional' or rec.amount <> 3000 or rec.invoice_status <> 'due' then raise exception 'FAIL not provisional with a 3000 bill: %', row_to_json(rec); end if;
  reset role;
  update public.fee_invoice set paid_amount = amount, status = 'paid' where id = rec.invoice_id;
  if (select pay_state from public.course_registration where semester_id = v_sem and student_id = s4 and programme_course_id = c1) <> 'confirmed' then raise exception 'FAIL payment did not confirm'; end if;
  -- an unpaid seat past its due date is released and its bill cancelled
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.register_course(v_sem, s3, c1);
  reset role;
  select invoice_id into v_id from public.course_registration where semester_id = v_sem and student_id = s3 and programme_course_id = c1;
  update public.fee_invoice set due_date = v_today - 1 where id = v_id;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  n := public.release_unpaid_registrations(v_sem); if n <> 1 then raise exception 'FAIL released %', n; end if;
  reset role;
  if (select status from public.course_registration where semester_id = v_sem and student_id = s3 and programme_course_id = c1) <> 'dropped'
     or (select status from public.fee_invoice where id = v_id) <> 'cancelled' then raise exception 'FAIL release'; end if;
  -- core courses are never billed
  if exists (select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id where pc.elective_group is null and r.pay_state is not null and r.semester_id = v_sem) then
    raise exception 'FAIL a core course was billed'; end if;
  update public.school set cbcs_pay_to_confirm = false where id = 11;

  -- ===== 7. credits from MOOCs =====
  v_key := public.tenant_prefix(11) || '/students/' || s1 || '/credits/' || gen_random_uuid() || '.pdf';
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.submit_external_credit(s1, 'SWAYAM', 'Data Science for Engineers', 'IIT Madras', 'noc24-cs1', 4, 'A', v_today - 30, null); exception when others then ok := sqlerrm like '%certificate%'; end;
  if not ok then raise exception 'FAIL credit without a certificate'; end if;
  ok := false; begin perform public.submit_external_credit(s1, 'SWAYAM', 'Data Science', null, null, 4, 'A', v_today - 30, 'schools/other/students/1/credits/x.pdf'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL foreign file key accepted'; end if;
  v_ext := public.submit_external_credit(s1, 'SWAYAM', 'Data Science for Engineers', 'IIT Madras', 'noc24-cs1', 4, 'A', v_today - 30,
    v_key);
  ok := false; begin perform public.decide_external_credit(v_ext, true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student approved own credits'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.external_credit) then raise exception 'FAIL s2 sees s1''s credits'; end if;
  if public.external_credit_file_key(v_ext) is not null then raise exception 'FAIL s2 opened s1''s certificate'; end if;
  if exists (select 1 from public.student_credit_summary(s1)) then raise exception 'FAIL s2 sees s1''s credit total'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.decide_external_credit(v_ext, true, null);
  if not exists (select 1 from public.abc_credit_export(v_today - 1, v_today) where admission_no = (select admission_no from public.student where id = s1) and source = 'SWAYAM') then raise exception 'FAIL ABC export'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into rec from public.student_credit_summary(s1);
  if rec.external <> 4 or rec.total <> rec.earned + 4 then raise exception 'FAIL MOOC credits not counted: %', row_to_json(rec); end if;
  if public.external_credit_file_key(v_ext) is null then raise exception 'FAIL s1 cannot open own certificate'; end if;
  reset role;

  -- ===== 8. open electives =====
  update public.course set department_id = (select department_id from public.programme where id = v_other_prog) where id = c_c1;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  n := public.offer_open_elective(c_c1, array[v_other_prog], 1, 'Open elective', 30);
  if n <> 1 or not exists (select 1 from public.open_elective_list(v_sem) where course_id = c_c1 and seat_limit = 30) then raise exception 'FAIL open elective offer'; end if;
  if (select department_id from public.programme where id = v_other_prog) is not null then
    perform public.set_cbcs_settings('off', false, null, 7, true);
    ok := false; begin perform public.offer_open_elective(c_c1, array[v_other_prog], 2, 'Open elective', 30); exception when others then ok := sqlerrm like '%other departments%'; end;
    if not ok then raise exception 'FAIL own-department open elective allowed'; end if;
  end if;
  reset role;

  -- ===== 9. another institution sees and changes nothing =====
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.waitlist_board(v_sem)) or exists (select 1 from public.course_waitlist) or exists (select 1 from public.external_credit where student_id = s1) then
    raise exception 'FAIL Lakeview sees Meridian''s registration'; end if;
  ok := false; begin perform public.decide_external_credit(v_ext, false, 'not ours'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Lakeview decided Meridian credits'; end if;
  ok := false; begin perform public.register_course_override(v_sem, s1, e2, 'cross tenant', '{}'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Lakeview registered a Meridian student'; end if;
  ok := false; begin perform public.join_waitlist(v_sem, s1, e1); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL Lakeview queued a Meridian student'; end if;
  if exists (select 1 from public.registration_override_log(v_sem)) then raise exception 'FAIL Lakeview read the override log'; end if;
  reset role;
  -- a school: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.cbcs_settings() is not null then raise exception 'FAIL a school sees CBCS settings'; end if;
  ok := false; begin perform public.set_cbcs_settings('block', true, 1, 7, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school set CBCS rules'; end if;
  reset role;
  raise notice 'test-0470 OK';
end $$;
rollback;
