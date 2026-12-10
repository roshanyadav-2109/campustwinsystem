-- Self-test for 0960 (late exam form with fines) on Meridian (11, a college). Rolled back.
--  * the exam cell sets a late window (fine) and a very late window (bigger fine, needs approval); wrong dates refused;
--  * in the late window a student registers and one bill carries the exam fee and the fine; the hall ticket waits for it;
--  * in the very late window the student must ask; the Controller of Examinations approves (registered, billed) or
--    declines with a reason; the family is told;
--  * after every window the office can still register, with a reason, logged; a student can't.
begin;
do $t$ declare cu uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  v_coe bigint; v_year bigint; v_type bigint; v_sec bigint; v_cls bigint; v_subj bigint; v_s bigint; k1 bigint; k2 bigint; k3 bigint; v_req bigint;
  ok boolean; n int; r record; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  select id into v_type from exam.assessment_type where school_id = 11 and code = 'annual';
  select e.section_id into v_sec from public.student_enrollment e where e.academic_year_id = v_year and e.status = 'active'
   group by e.section_id having count(*) >= 3 order by e.section_id limit 1;
  select class_id into v_cls from public.section where id = v_sec;
  select e.student_id into k1 from public.student_enrollment e where e.section_id = v_sec and e.academic_year_id = v_year and e.status = 'active' order by e.student_id limit 1;
  select e.student_id into k2 from public.student_enrollment e where e.section_id = v_sec and e.academic_year_id = v_year and e.status = 'active' order by e.student_id offset 1 limit 1;
  select e.student_id into k3 from public.student_enrollment e where e.section_id = v_sec and e.academic_year_id = v_year and e.status = 'active' order by e.student_id offset 2 limit 1;
  select id into v_subj from public.subject where school_id = 11 order by id limit 1;
  if k3 is null or v_type is null or v_subj is null then raise exception 'SETUP Meridian has no section with three students'; end if;

  insert into auth.users (id, email, aud, role) values (cu, 'qa-0960-coe@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 0960 CoE', 'qa-0960-coe@example.com', 'subject_teacher') returning id into v_coe;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (cu, 'staff', 'QA 0960 CoE', 11, v_coe);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
  select 11, v_coe, t.id, current_date - 1 from public.position_title t where t.school_id = 11 and t.access_type = 'exams_head' limit 1;
  if not found then raise exception 'SETUP no exams head title at Meridian'; end if;
  -- the students' own sign-ins (made for those without one)
  u1 := coalesce((select id from public.profile where student_id = k1), u1);
  u2 := coalesce((select id from public.profile where student_id = k2), u2);
  u3 := coalesce((select id from public.profile where student_id = k3), u3);
  insert into auth.users (id, email, aud, role) select x.u, 'qa-0960-' || x.u || '@example.com', 'authenticated', 'authenticated'
    from (values (u1), (u2), (u3)) x(u) where not exists (select 1 from auth.users a where a.id = x.u);
  insert into public.profile (id, role, full_name, school_id, student_id) select x.u, 'student', 'QA student', 11, x.k
    from (values (u1, k1), (u2, k2), (u3, k3)) x(u, k) where not exists (select 1 from public.profile p where p.id = x.u);

  insert into exam.exam_session (school_id, academic_year_id, name, term, assessment_type_id, kind, needs_registration, exam_fee, registration_closes)
  values (11, v_year, 'QA 0960 End semester', 1, v_type, 'regular', true, 300, v_today - 1) returning id into v_s;
  insert into exam.exam_paper (school_id, session_id, class_id, subject_id, exam_date, starts_at, ends_at, max_marks)
  values (11, v_s, v_cls, v_subj, v_today + 20, '10:00', '13:00', 100);

  -- A. closed with no late window: the student can't register
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_for_exam(v_s, k1); exception when others then ok := sqlerrm like 'Registration for this exam closed on%'; end;
  if not ok then raise exception 'FAIL 0960 A1: registered after the closing date'; end if;
  ok := false; begin perform public.set_exam_late_windows(v_s, v_today + 2, 200, v_today + 5, 1000); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 A2: a student set the late windows'; end if;
  reset role;

  -- B. the exam cell sets the windows; wrong dates refused
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_exam_late_windows(v_s, v_today - 3, 200, null, null); exception when others then ok := sqlerrm like 'The late window must end after%'; end;
  if not ok then raise exception 'FAIL 0960 B1: a late window before the closing date'; end if;
  ok := false; begin perform public.set_exam_late_windows(v_s, v_today + 2, 200, v_today + 1, 1000); exception when others then ok := sqlerrm like 'The very late window%'; end;
  if not ok then raise exception 'FAIL 0960 B2: a very late window before the late one'; end if;
  ok := false; begin perform public.set_exam_late_windows(v_s, v_today + 2, -5, null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 B3: a negative fine'; end if;
  perform public.set_exam_late_windows(v_s, v_today + 2, 200, v_today + 5, 1000);
  reset role;

  -- C. late window: the student sees the fine, registers; one bill = fee + fine
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.my_exam_windows(k1) w where w.session_id = v_s;
  if r.tier is distinct from 'late' or r.fine <> 200 or r.until_day <> v_today + 2 or r.registered then raise exception 'FAIL 0960 C1: window %', row_to_json(r); end if;
  if not exists (select 1 from public.my_exam_offers(k1) o where o.session_id = v_s and o.mine = 'regular') then raise exception 'FAIL 0960 C2: the exam is hidden in the late window'; end if;
  if public.register_for_exam(v_s, k1) <> 1 then raise exception 'FAIL 0960 C3: could not register late'; end if;
  reset role;
  select er.tier, er.fine, er.invoice_id into r from exam.exam_registration er where er.session_id = v_s and er.student_id = k1;
  if r.tier <> 'late' or r.fine <> 200 then raise exception 'FAIL 0960 C4: % %', r.tier, r.fine; end if;
  if (select amount from fees.fee_invoice where id = r.invoice_id) <> 500 or (select title from fees.fee_invoice where id = r.invoice_id) not like 'Exam fee + late fine:%' then
    raise exception 'FAIL 0960 C5: bill % %', (select amount from fees.fee_invoice where id = r.invoice_id), (select title from fees.fee_invoice where id = r.invoice_id);
  end if;
  -- the hall ticket waits for the bill
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from public.prepare_admit_cards(v_s, v_sec, k1);
  if not r.withheld then raise exception 'FAIL 0960 C6: hall ticket before the late fine was paid'; end if;
  reset role;

  -- D. very late window: the student must ask; decided by the Controller of Examinations
  update exam.exam_session set registration_closes = v_today - 6, late_until = v_today - 2, super_late_until = v_today + 3 where id = v_s;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_for_exam(v_s, k2); exception when others then ok := sqlerrm like 'Registration is now very late%'; end;
  if not ok then raise exception 'FAIL 0960 D1: registered directly in the very late window'; end if;
  if (select w.tier from public.my_exam_windows(k2) w where w.session_id = v_s) <> 'super_late' then raise exception 'FAIL 0960 D2: window'; end if;
  ok := false; begin perform public.request_late_exam(v_s, k2, ''); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 D3: a request without a reason'; end if;
  v_req := public.request_late_exam(v_s, k2, 'I was in hospital');
  ok := false; begin perform public.request_late_exam(v_s, k2, 'again'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 D4: two requests waiting'; end if;
  ok := false; begin perform public.request_late_exam(v_s, k3, 'for a friend'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 D5: asked for another student'; end if;
  ok := false; begin perform public.decide_late_exam(v_req, true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 D6: a student approved their own request'; end if;
  if (select count(*) from exam.late_exam_request) <> 1 then raise exception 'FAIL 0960 D7: a student sees others'' requests'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.late_exam_requests() q where q.id = v_req and q.status = 'pending' and q.can_decide and q.fine = 1000) then raise exception 'FAIL 0960 D8: queue'; end if;
  ok := false; begin perform public.decide_late_exam(v_req, false, ''); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 D9: declined without a reason'; end if;
  perform public.decide_late_exam(v_req, true, null);
  ok := false; begin perform public.decide_late_exam(v_req, false, 'twice'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 D10: decided twice'; end if;
  reset role;
  select er.tier, er.fine, er.invoice_id into r from exam.exam_registration er where er.session_id = v_s and er.student_id = k2 and er.cancelled_at is null;
  if r.tier is distinct from 'super_late' or r.fine <> 1000 or (select amount from fees.fee_invoice where id = r.invoice_id) <> 1300 then raise exception 'FAIL 0960 D11: % %', r.tier, r.fine; end if;
  if not exists (select 1 from comms.notification where event_key = 'exam_late_decided' and student_id = k2) then raise exception 'FAIL 0960 D12: the student was not told'; end if;

  -- E. after every window: a student can't, the office can with a reason (logged)
  update exam.exam_session set super_late_until = v_today - 1 where id = v_s;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_for_exam(v_s, k3); exception when others then ok := sqlerrm like 'Registration for this exam closed on%'; end;
  if not ok then raise exception 'FAIL 0960 E1: registered after every window'; end if;
  ok := false; begin perform public.request_late_exam(v_s, k3, 'please'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0960 E2: asked after every window'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.register_for_exam(v_s, k3); exception when others then ok := sqlerrm like 'Give the reason%'; end;
  if not ok then raise exception 'FAIL 0960 E3: the office registered late without a reason'; end if;
  if public.register_for_exam(v_s, k3, 'Principal allowed: family emergency') <> 1 then raise exception 'FAIL 0960 E4: office override'; end if;
  reset role;
  select er.tier, er.fine, er.late_reason into r from exam.exam_registration er where er.session_id = v_s and er.student_id = k3;
  if r.tier <> 'office' or r.fine <> 1000 or r.late_reason not like 'Principal allowed%' then raise exception 'FAIL 0960 E5: % % %', r.tier, r.fine, r.late_reason; end if;
  if not exists (select 1 from audit.audit_log where school_id = 11 and entity = 'Exam registration after the last date' and entity_id = k3::text) then raise exception 'FAIL 0960 E6: not logged'; end if;

  -- F. everyone at once after the last date: no fine, office, logged
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  n := public.register_for_exam(v_s, null);
  reset role;
  if n < 1 or exists (select 1 from exam.exam_registration er where er.session_id = v_s and er.student_id not in (k1, k2, k3) and (er.tier <> 'office' or er.fine <> 0)) then
    raise exception 'FAIL 0960 F1: % registered', n;
  end if;
  raise notice 'test-0960 OK: late and very late windows, fines billed, approval, office override logged';
end $t$;
rollback;
