-- Self-test for 0866 (fee merge P4: CampusTwin's fee writers, cancellations and readers through one door, by fees.school_source).
-- Rolled-back dry run; raises on failure. Builds its own data: a sample college with Finance Basic (books off), a programme with two
-- elective courses that bill before they count (CBCS pay to confirm), two students (one with a guardian), a transcript fee, a webhook
-- for fee.paid, and another school for isolation.
--   Every writer and reader is patched (markers), the bill columns lost their foreign key to fees.fee_invoice and check either side,
--   the new functions and views are not open to signed-in people.
--   On 'ct': ct_raise_bill inserts the very row the writers inserted; overdue_fees gives the old formula; a CBCS course registration bills
--   in CampusTwin, my_course_payments shows it, a payment confirms it (the paid hook through trg_cbcs_invoice_paid); a transcript bills in
--   CampusTwin; a Finance receipt of this campus sends no CampusTwin notice and no webhook; fee structures are CampusTwin's.
--   On 'fin': CampusTwin refuses new bills for the school; ct_raise_bill makes a Finance charge (ct_bill_id, payer, head made once and
--   mapped, academic year, section, kind, once per source); gates (overdue_fees, graduation dues, ct_bill_state) read Finance and no
--   longer the archive; a CBCS registration bills in Finance, a Finance receipt confirms it exactly once, a drop cancels the demand;
--   a transcript bills in Finance and a withdrawal cancels it; a bill column refuses an unknown bill; reduce (waiver) and cancel by
--   source; a Finance receipt queues the family's notice and the fee.paid webhook exactly once and no CampusTwin payment; the fan-out reads
--   it; the daily reminder reads Finance; console figures and fee structures come from Finance; isolation between families.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;
create function pg_temp.pump(a uuid) returns integer language plpgsql as $$
declare e core.link_event; n int := 0;
begin
  perform pg_temp.su();
  for e in select * from core.link_event where account_id = a and kind = 'students.fin_sync' and status = 'pending' order by id loop
    perform fin.link_payer_sync(e);
    update core.link_event set status = 'done', done_at = now() where id = e.id;
    n := n + 1;
  end loop;
  return n;
end $$;
create function pg_temp.lines(p_bill bigint) returns bigint[] language sql as $$
  select array_agg(l.id order by l.id) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.ct_bill_id = p_bill
$$;

do $$
declare
  own uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); stu1 uuid := gen_random_uuid(); stu2 uuid := gen_random_uuid(); par1 uuid := gen_random_uuid();
  ok boolean; s1 bigint; s9 bigint; o uuid; acc uuid; y bigint; y9 bigint; sem bigint; prog bigint; c bigint; sa bigint; st1 bigint; st2 bigint; st9 bigint; g1 bigint;
  p1 bigint; p2 bigint; co1 bigint; co2 bigint; pc1 bigint; pc2 bigint; reg bigint; reg2 bigint; reg3 bigint; hf bigint; fh bigint; ep bigint;
  b bigint; b2 bigint; b3 bigint; b4 bigint; b5 bigint; b6 bigint; b7 bigint; b8 bigint; b9 bigint; inv bigint; rq bigint; rq2 bigint;
  rc bigint; rc2 bigint; rc3 bigint; df bigint; n int; n0 int; dl0 int; pay0 int; r text; x numeric; j jsonb; rec record; dm fin.fee_demand;
  v_today date := (now() at time zone 'Asia/Kolkata')::date; f text; t record;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0866-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, acct, stu1, stu2, par1]) with ordinality t(u, i);

  -- ===================================================================================== the patches, the bill columns, the grants
  foreach f in array array['app.cbcs_bill(bigint)', 'public.relax_apply(bigint)', 'public.request_campus_transfer(bigint, bigint, text)',
      'public.request_revaluation(bigint, text)', 'public.request_transcript(bigint, integer, text, boolean, text, text)',
      'public.register_for_semester(bigint, bigint)', 'public.register_repeat_course(bigint, bigint, bigint, bigint)',
      'public.register_for_exam(bigint, bigint, text)', 'public.register_backlogs(bigint, bigint, bigint)', 'public.mess_post_bills(date, bigint)',
      'public.ct_import(text, jsonb, boolean, text, text)'] loop
    if position('public.ct_raise_bill(' in pg_get_functiondef(f::regprocedure)) = 0 then raise exception 'FAIL writer not patched: %', f; end if;
  end loop;
  foreach f in array array['public.revoke_relaxation(bigint, text)', 'public.decide_transfer_request(bigint, boolean, bigint, jsonb, text, boolean)',
      'public.withdraw_revaluation(bigint)', 'public.withdraw_transcript_request(bigint)', 'public.decide_transcript_request(bigint, boolean, text, text)',
      'public.cancel_repeat_course(bigint, bigint, bigint)', 'public.drop_course(bigint, bigint, bigint)', 'public.withdraw_course(bigint, bigint, bigint, text)',
      'public.cbcs_registration_after()', 'public.cancel_exam_registration(bigint, bigint)', 'public.withdraw_supp(bigint)', 'public.mess_bill_cancel(bigint, text)',
      'public.raise_instalment(bigint, bigint, bigint)', 'public.fee_bill_hostel_rent(date, date)', 'public.fee_bill_joiner(bigint, date, text, integer)',
      'public.apply_late_fees(bigint)', 'fees.fees_on_student_exit()', 'fin.scholarship_disburse(uuid, bigint, text, numeric, bigint, bigint, text, date, text)',
      'public.home_todo_counts(bigint, date, boolean, boolean, boolean, boolean, boolean)', 'public.fan_out_one(comms.notification_outbox)'] loop
    if position('-- 0866' in pg_get_functiondef(f::regprocedure)) = 0 then raise exception 'FAIL not patched: %', f; end if;
  end loop;
  foreach f in array array['app.student_open_dues(bigint[])', 'public.prepare_admit_cards(bigint, bigint, bigint)',
      'public.slot_candidates(bigint, date, time without time zone)', 'public.prepare_supp_admit_cards(bigint)', 'public.current_holds(bigint)',
      'public.transfer_student(bigint, text, bigint, bigint, text, boolean, jsonb)', 'public.decide_revaluation(bigint, numeric, text)',
      'public.supply_photocopy(bigint, text)', 'public.release_unpaid_registrations(bigint)', 'public.my_supp_registrations(bigint)',
      'public.my_course_payments(bigint, bigint)', 'public.exam_registration_summary(bigint)', 'public.exam_cell_overview()', 'public.class_summary(bigint)',
      'public.he_mentees()', 'public.mess_bills(bigint, date)', 'public.transport_head_summary()', 'public.ops_verify_bus_pass(text, bigint)',
      'public.ct_api_call(text, text, text, text[], jsonb)', 'app.year_switch_facts(bigint, bigint, bigint)', 'public.overdue_fees(bigint, date)',
      'public.queue_fee_due_reminders()'] loop
    if position('fees.bill ' in pg_get_functiondef(f::regprocedure)) = 0 or position('fees.fee_invoice ' in pg_get_functiondef(f::regprocedure)) > 0 then
      raise exception 'FAIL reader not on fees.bill: %', f;
    end if;
  end loop;
  if position('fees.structure_rows(' in pg_get_functiondef('public.golive_checklist()'::regprocedure)) = 0
     or position('fees.structure_rows(' in pg_get_functiondef('app.year_switch_facts(bigint, bigint, bigint)'::regprocedure)) = 0
     or position('fees.bill_line ' in pg_get_functiondef('public.transport_head_summary()'::regprocedure)) = 0
     or position('ct_on_bill_paid' in pg_get_functiondef('public.cbcs_invoice_paid()'::regprocedure)) = 0 then
    raise exception 'FAIL structure / line / paid hook patches';
  end if;
  for t in select * from (values ('exam.supp_registration', 'invoice_id'), ('exam.reval_request', 'invoice_id'), ('exam.transcript_request', 'invoice_id'),
                                 ('exam.exam_registration', 'invoice_id'), ('public.transfer_request', 'invoice_id'), ('acad.semester_registration', 'fine_invoice_id'),
                                 ('acad.course_registration', 'invoice_id'), ('ops.mess_bill', 'fee_invoice_id')) v(tbl, col) loop
    if exists (select 1 from pg_constraint k where k.conrelid = t.tbl::regclass and k.contype = 'f' and k.confrelid = 'fees.fee_invoice'::regclass
                  and k.conkey = array[(select a.attnum from pg_attribute a where a.attrelid = t.tbl::regclass and a.attname = t.col)])
       or not exists (select 1 from pg_trigger g where g.tgrelid = t.tbl::regclass and g.tgname = 'bill_ref_' || t.col) then
      raise exception 'FAIL bill column %.%', t.tbl, t.col;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'public.ct_raise_bill(bigint, text, text, numeric, text, date, text, bigint, bigint, bigint)', 'execute')
     or has_function_privilege('authenticated', 'public.ct_cancel_bill(bigint, text)', 'execute')
     or has_function_privilege('authenticated', 'public.ct_bill_state(bigint)', 'execute')
     or has_function_privilege('authenticated', 'fees.console_bills(bigint, bigint)', 'execute')
     or has_function_privilege('authenticated', 'public.overdue_fees(bigint, date)', 'execute')
     or has_table_privilege('authenticated', 'fees.bill', 'select') or has_table_privilege('anon', 'fees.bill_line', 'select')
     or not has_function_privilege('service_role', 'fees.console_bills(bigint, bigint)', 'execute') then
    raise exception 'FAIL grants';
  end if;

  -- ===================================================================================== a sample college with Finance Basic
  update core.fin_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0866', 'sample-qa-0866', true) returning id into s1;
  update core.fin_basic_config set auto_provision = false where id;
  update public.school set institution_type = 'college', cbcs_pay_to_confirm = true, cbcs_pay_days = 7, transcript_fee = 200 where id = s1;
  select org_id into o from public.school where id = s1;
  acc := core.account_of_org(o);
  if not core.fin_is_basic(o) then raise exception 'FAIL no Finance Basic'; end if;
  insert into core.membership (org_id, user_id, role, status) values (o, own, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o, acct, 'accountant') on conflict do nothing;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QZ 0866', current_date - 100, current_date + 250, true) returning id into y;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current) values (s1, y, 'odd', current_date - 60, current_date + 100, true) returning id into sem;
  insert into public.programme (school_id, code, name, years, semesters) values (s1, 'QZ66', 'QZ Programme', 3, 6) returning id into prog;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (s1, 'QZ 66 Year 1', 92, 'senior', prog, 1) returning id into c;
  insert into public.section (school_id, class_id, name) values (s1, c, 'A') returning id into sa;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QZ866-1', 'QZ First', '2006-01-01', 'active') returning id into st1;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QZ866-2', 'QZ Second', '2006-02-01', 'active') returning id into st2;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (s1, st1, y, sa, 1, 'active'), (s1, st2, y, sa, 2, 'active');
  insert into public.guardian (school_id, full_name, phone, email) values (s1, 'QZ Parent', '9000000866', 'parent@qa-0866.test') returning id into g1;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (s1, g1, st1, true);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (par1, 'guardian', 'QZ Parent', s1, g1);
  insert into public.profile (id, role, full_name, school_id, student_id) values (stu1, 'student', 'QZ First', s1, st1), (stu2, 'student', 'QZ Second', s1, st2);
  insert into acad.course (school_id, code, name, credits, kind) values (s1, 'QZE1', 'QZ Elective One', 3, 'elective') returning id into co1;
  insert into acad.course (school_id, code, name, credits, kind) values (s1, 'QZE2', 'QZ Elective Two', 2, 'elective') returning id into co2;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group, course_fee) values (s1, prog, co1, 1, 'QZG1', 1500) returning id into pc1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no, elective_group, course_fee) values (s1, prog, co2, 1, 'QZG2', 900) returning id into pc2;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed) values (s1, sem, st1, co1, 1, 3, 'A', 9, true);
  insert into public.ct_webhook_endpoint (school_id, url, events) values (s1, 'https://qa-0866.example.test/hook', array['fee.paid']) returning id into ep;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0866 Other', 'sample-qa-0866-other', true) returning id into s9;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s9, 'QZ 0866', current_date - 100, current_date + 250, true) returning id into y9;
  insert into public.student (school_id, admission_no, full_name, status) values (s9, 'QZ866-9', 'QZ Far', 'active') returning id into st9;
  n := pg_temp.pump(acc);
  select id into p1 from fin.payer where org_id = o and campus_student_id = st1;
  select id into p2 from fin.payer where org_id = o and campus_student_id = st2;
  if p1 is null or p2 is null then raise exception 'FAIL payers not made'; end if;

  -- ===================================================================================== 'ct': as before
  if fees.school_source(s1) <> 'ct' then raise exception 'FAIL a school without a cut-over is not on CampusTwin'; end if;
  b := public.ct_raise_bill(st1, 'exam', 'exam', 250, 'QZ CT bill', v_today + 5, 'qz.ct:1', sa, y);
  if not exists (select 1 from fees.fee_invoice i where i.id = b and i.school_id = s1 and i.student_id = st1 and i.section_id = sa and i.academic_year_id = y
                    and i.title = 'QZ CT bill' and i.amount = 250 and i.due_date = v_today + 5 and i.status = 'due' and coalesce(i.paid_amount, 0) = 0)
     or exists (select 1 from fin.fee_demand where ct_bill_id = b) then
    raise exception 'FAIL ct_raise_bill on CampusTwin';
  end if;
  if public.ct_bill_state(b) <> 'due' or (select source from fees.bill where id = b) <> 'ct' then raise exception 'FAIL CampusTwin bill state'; end if;
  if public.ct_cancel_bill(b, 'QZ') or (select status from fees.fee_invoice where id = b) <> 'due' then raise exception 'FAIL ct_cancel_bill touched a CampusTwin bill'; end if;
  inv := public.ct_raise_bill(st1, 'exam', 'exam', 300, 'QZ CT overdue', v_today - 3, null, sa, y);
  x := (select coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0) - fees.sponsor_pending(i.id), 0)), 0) from fees.fee_invoice i
         where i.student_id = st1 and i.status in ('due', 'part') and i.due_date < v_today);
  if public.overdue_fees(st1, v_today) <> x or x <> 300 then raise exception 'FAIL overdue_fees (ct): % vs %', public.overdue_fees(st1, v_today), x; end if;
  if (select s.amount from app.student_open_dues(array[st1]) s where s.source = 'fees') <> 550 then raise exception 'FAIL graduation dues (ct)'; end if;
  -- CBCS: the course fee is a CampusTwin bill; paying it confirms the registration
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id) values (s1, sem, st1, pc1) returning id into reg;
  select * into rec from acad.course_registration where id = reg;
  if rec.pay_state is distinct from 'provisional' or not exists (select 1 from fees.fee_invoice i where i.id = rec.invoice_id and i.amount = 1500 and i.title like 'Course registration: QZE1%') then
    raise exception 'FAIL CBCS bill (ct): %', to_jsonb(rec);
  end if;
  perform pg_temp.as_user(stu1);
  if (select m.invoice_status from public.my_course_payments(sem, st1) m where m.programme_course_id = pc1) is distinct from 'due' then raise exception 'FAIL my_course_payments (ct)'; end if;
  perform pg_temp.su();
  dl0 := (select count(*) from public.ct_webhook_delivery where endpoint_id = ep);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode) values (s1, rec.invoice_id, 1500, v_today, 'cash');
  if (select pay_state from acad.course_registration where id = reg) <> 'confirmed' then raise exception 'FAIL paid hook (ct)'; end if;
  if (select count(*) from public.ct_webhook_delivery where endpoint_id = ep and event = 'fee.paid') <> dl0 + 1 then raise exception 'FAIL CampusTwin fee.paid webhook'; end if;
  -- a transcript bills in CampusTwin
  perform pg_temp.as_user(stu1);
  rq := public.request_transcript(st1, 2, 'QZ higher studies', false);
  perform pg_temp.su();
  if not exists (select 1 from exam.transcript_request tq join fees.fee_invoice i on i.id = tq.invoice_id where tq.id = rq and i.amount = 400) then raise exception 'FAIL transcript fee (ct)'; end if;
  -- a Finance receipt of a campus that is still on CampusTwin: no CampusTwin notice, no webhook
  perform pg_temp.as_user(acct);
  insert into fin.fee_head (org_id, name, kind) values (o, 'QZ Fin Charge', 'charge') returning id into hf;
  df := fin.add_charge(o, p1, hf, 100, 'QZ Fin ct-campus', fin.today());
  rc := fin.collect_fee(o, p1, 100, 'cash', p_lines => (select array_agg(id) from fin.fee_demand_line where demand_id = df));
  perform pg_temp.su();
  set constraints fin.fee_receipt_ct_events immediate;
  set constraints fin.fee_receipt_ct_events deferred;
  if exists (select 1 from comms.notification_outbox where event_key = 'fee_receipt' and ref_id = rc and payload ->> 'fin' = 'true')
     or (select count(*) from public.ct_webhook_delivery where endpoint_id = ep) <> dl0 + 1 then
    raise exception 'FAIL a Finance receipt of a CampusTwin campus notified the family';
  end if;
  -- fee structures: CampusTwin's
  insert into fees.fee_head (school_id, name) values (s1, 'QZ Tuition') returning id into fh;
  insert into fees.fee_structure (school_id, academic_year_id, class_id, fee_head_id, amount) values (s1, y, c, fh, 40000);
  if (select count(*) from fees.structure_rows(s1, y)) <> 1 then raise exception 'FAIL structure rows (ct)'; end if;

  -- ===================================================================================== cut over: 'fin'
  insert into fees.cutover (school_id, source, org_id, switched_at) values (s1, 'fin', o, now());
  pay0 := (select count(*) from fees.fee_payment where school_id = s1);
  r := pg_temp.try(format('insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (%s, %s, %s, ''QZ x'', 10, current_date)', s1, st1, y));
  if r not like '%Eternity Finance%' then raise exception 'FAIL CampusTwin took a new bill after the cut-over: %', r; end if;
  if exists (select 1 from fees.bill where id in (b, inv)) or public.ct_bill_state(b) is not null then raise exception 'FAIL the archive is still read'; end if;
  -- a bill raised through the door is a Finance charge
  b2 := public.ct_raise_bill(st1, 'exam', 'exam', 250, 'QZ Fin exam', v_today + 10, 'qz.fin:1', sa, y);
  select * into dm from fin.fee_demand where ct_bill_id = b2;
  if dm.id is null or dm.org_id <> o or dm.payer_id <> p1 or dm.label <> 'QZ Fin exam' or dm.net <> 250 or dm.due_date <> v_today + 10 or dm.status <> 'open'
     or dm.academic_year_id is distinct from y or dm.campus_section_id is distinct from sa or dm.ct_kind is distinct from 'exam' or dm.source_ref <> 'qz.fin:1'
     or exists (select 1 from fees.fee_invoice where id = b2) then
    raise exception 'FAIL Finance charge: %', to_jsonb(dm);
  end if;
  if (select h.name from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id where l.demand_id = dm.id) <> 'Examination fee'
     or (select h.id from fin.fee_head h where h.org_id = o and h.name = 'Examination fee') is distinct from (select m.head_id from fin.fee_ct_head m where m.org_id = o and m.head_key = 'exam') then
    raise exception 'FAIL the exam head';
  end if;
  if public.ct_raise_bill(st1, 'exam', 'exam', 250, 'QZ Fin exam', v_today + 10, 'qz.fin:1', sa, y) <> b2
     or (select count(*) from fin.fee_demand where org_id = o and source_ref = 'qz.fin:1') <> 1 then
    raise exception 'FAIL a second raise with the same source';
  end if;
  if public.ct_bill_state(b2) <> 'due' or not exists (select 1 from fees.bill where id = b2 and school_id = s1 and student_id = st1 and source = 'fin' and academic_year_id = y) then
    raise exception 'FAIL Finance bill read';
  end if;
  -- gates read Finance
  b3 := public.ct_raise_bill(st1, 'exam', 'exam', 120, 'QZ Fin overdue', v_today - 2, 'qz.fin:2', sa, y);
  if public.overdue_fees(st1, v_today) <> 120 then raise exception 'FAIL overdue_fees (fin): %', public.overdue_fees(st1, v_today); end if;
  if (select s.amount from app.student_open_dues(array[st1]) s where s.source = 'fees') <> 370 then raise exception 'FAIL graduation dues (fin)'; end if;
  -- CBCS in Finance: billed, confirmed once when Finance is paid
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id) values (s1, sem, st2, pc1) returning id into reg2;
  select invoice_id into b4 from acad.course_registration where id = reg2;
  if (select pay_state from acad.course_registration where id = reg2) is distinct from 'provisional' or exists (select 1 from fees.fee_invoice where id = b4)
     or not exists (select 1 from fin.fee_demand d where d.ct_bill_id = b4 and d.payer_id = p2 and d.net = 1500 and d.label like 'Course registration: QZE1%'
                     and d.source_ref = 'ct.course_reg:' || reg2 and d.ct_kind = 'course') then
    raise exception 'FAIL CBCS bill (fin)';
  end if;
  perform pg_temp.as_user(stu2);
  select * into rec from public.my_course_payments(sem, st2) m where m.programme_course_id = pc1;
  if rec.invoice_status is distinct from 'due' or rec.amount <> 1500 or rec.invoice_id <> b4 then raise exception 'FAIL my_course_payments (fin): %', to_jsonb(rec); end if;
  if exists (select 1 from public.my_course_payments(sem, st1)) then raise exception 'FAIL a student saw another student''s course fees'; end if;
  perform pg_temp.as_user(acct);
  rc2 := fin.collect_fee(o, p2, 1500, 'cash', p_lines => pg_temp.lines(b4));
  perform pg_temp.su();
  set constraints fin.fee_receipt_ct_events immediate;   -- what commit would do
  set constraints fin.fee_receipt_ct_events deferred;
  if (select count(*) from comms.notification_outbox where school_id = s1 and event_key = 'fee_receipt' and ref_id = rc2 and payload ->> 'fin' = 'true') <> 1 then
    raise exception 'FAIL Finance receipt notice (course fee)';
  end if;
  if (select pay_state from acad.course_registration where id = reg2) <> 'confirmed' or public.ct_bill_state(b4) <> 'paid' then raise exception 'FAIL paid hook (fin)'; end if;
  update acad.course_registration set pay_state = 'provisional' where id = reg2;
  perform fin._demand_refresh(array[(select id from fin.fee_demand where ct_bill_id = b4)]);
  if (select pay_state from acad.course_registration where id = reg2) <> 'provisional' then raise exception 'FAIL the paid hook fired again without a change'; end if;
  -- a dropped course cancels its unpaid Finance bill
  insert into acad.course_registration (school_id, semester_id, student_id, programme_course_id) values (s1, sem, st1, pc2) returning id into reg3;
  select invoice_id into b5 from acad.course_registration where id = reg3;
  if public.ct_bill_state(b5) <> 'due' then raise exception 'FAIL second course bill (fin)'; end if;
  update acad.course_registration set status = 'dropped' where id = reg3;
  if public.ct_bill_state(b5) <> 'cancelled' or (select pay_state from acad.course_registration where id = reg3) is not null then raise exception 'FAIL drop cancelled the Finance bill'; end if;
  -- a transcript bills in Finance; withdrawing it cancels the bill; a bill column refuses an unknown bill
  update exam.transcript_request set status = 'withdrawn' where id = rq;
  perform pg_temp.as_user(stu1);
  rq2 := public.request_transcript(st1, 1, 'QZ visa', false);
  perform pg_temp.su();
  select invoice_id into b6 from exam.transcript_request where id = rq2;
  if exists (select 1 from fees.fee_invoice where id = b6)
     or not exists (select 1 from fin.fee_demand d where d.ct_bill_id = b6 and d.payer_id = p1 and d.net = 200 and d.ct_kind = 'transcript' and d.status = 'open') then
    raise exception 'FAIL transcript fee (fin)';
  end if;
  r := pg_temp.try(format('update exam.transcript_request set invoice_id = %s where id = %s', b6 + 1000000000, rq2));
  if r not like '%does not exist%' then raise exception 'FAIL an unknown bill was accepted: %', r; end if;
  perform pg_temp.as_user(stu1);
  perform public.withdraw_transcript_request(rq2);
  perform pg_temp.su();
  if public.ct_bill_state(b6) <> 'cancelled' then raise exception 'FAIL withdrawn transcript bill'; end if;
  -- part of a bill taken off (a waiver), all of an unpaid one (cancelled), and a bill found by its source
  b7 := public.ct_raise_bill(st2, 'supplementary', 'supplementary', 500, 'QZ Supp', v_today + 10, 'qz.fin:3', sa, y);
  perform public.ct_reduce_bill(b7, 200, 'QZ one course withdrawn');
  select * into dm from fin.fee_demand where ct_bill_id = b7;
  if dm.waived <> 200 or dm.net <> 300 or dm.status <> 'open'
     or not exists (select 1 from fin.fee_adjustment a where a.demand_id = dm.id and a.kind = 'waiver' and a.amount = 200) then
    raise exception 'FAIL reduce: %', to_jsonb(dm);
  end if;
  b8 := public.ct_raise_bill(st2, 'supplementary', 'supplementary', 80, 'QZ Small', v_today + 10, 'qz.fin:4', sa, y);
  perform public.ct_reduce_bill(b8, 80, 'QZ all withdrawn');
  if public.ct_bill_state(b8) <> 'cancelled' then raise exception 'FAIL reduce to nothing'; end if;
  b9 := public.ct_raise_bill(st2, 'condonation', 'condonation', 60, 'QZ Condonation #999001', v_today + 7, 'ct.condonation:999001', sa, y);
  ok := public.ct_cancel_source(s1, 'ct.condonation:999001', 'QZ revoked');   -- its own statement: the check below must see it done
  if not ok or public.ct_bill_state(b9) is distinct from 'cancelled' then
    raise exception 'FAIL cancel by source: % %', public.ct_bill_state(b9), (select jsonb_agg(jsonb_build_object('id', id, 'ct', ct_bill_id, 'src', source_ref, 'st', status, 'paid', paid, 'w', waived)) from fin.fee_demand where ct_bill_id = b9 or source_ref = 'ct.condonation:999001');
  end if;
  if public.ct_cancel_source(s9, 'ct.condonation:999001', 'QZ') then raise exception 'FAIL cancel by source at a CampusTwin school'; end if;
  -- a Finance receipt: the family's notice and the webhook, once; no CampusTwin payment
  dl0 := (select count(*) from public.ct_webhook_delivery where endpoint_id = ep);
  perform pg_temp.as_user(acct);
  rc3 := fin.collect_fee(o, p1, 120, 'cash', p_lines => pg_temp.lines(b3));
  perform pg_temp.su();
  set constraints fin.fee_receipt_ct_events immediate;
  set constraints fin.fee_receipt_ct_events deferred;
  if (select count(*) from comms.notification_outbox where school_id = s1 and event_key = 'fee_receipt' and ref_id = rc3 and payload ->> 'fin' = 'true') <> 1 then
    raise exception 'FAIL Finance receipt notice';
  end if;
  if (select count(*) from public.ct_webhook_delivery where endpoint_id = ep) <> dl0 + 1 then raise exception 'FAIL fee.paid webhook (fin)'; end if;
  j := (select d.payload -> 'data' -> 'payment' from public.ct_webhook_delivery d where d.endpoint_id = ep order by d.id desc limit 1);
  if (j ->> 'receipt_no') <> (select number from fin.fee_receipt where id = rc3) or (j ->> 'invoice_id')::bigint <> b3 or (j ->> 'student_id')::bigint <> st1 then
    raise exception 'FAIL webhook payload: %', j;
  end if;
  if (select count(*) from fees.fee_payment where school_id = s1) <> pay0 then raise exception 'FAIL a CampusTwin payment was made for a Finance receipt'; end if;
  n := public.fan_out_one((select ob from comms.notification_outbox ob where ob.school_id = s1 and ob.event_key = 'fee_receipt' and ob.ref_id = rc3 order by ob.id desc limit 1));
  if n is null then raise exception 'FAIL fan-out of a Finance receipt'; end if;
  -- the daily reminder reads Finance
  perform public.ct_raise_bill(st1, 'exam', 'exam', 75, 'QZ Due today', v_today, 'qz.fin:5', sa, y);
  perform public.queue_fee_due_reminders();
  if not exists (select 1 from comms.notification_outbox where school_id = s1 and event_key = 'fee_due' and ref_id = g1) then raise exception 'FAIL fee due reminder (fin)'; end if;
  -- fee structures and console figures from Finance
  if exists (select 1 from fees.structure_rows(s1, y)) then raise exception 'FAIL structure rows (fin)'; end if;
  if not exists (select 1 from fees.console_bills(s1, y) where id = b2) or exists (select 1 from fees.console_bills(s1, y) where id in (b, inv, b5)) then
    raise exception 'FAIL console bills (fin)';
  end if;
  if (select m.amount from fees.console_pay_modes(s1) m where m.mode = 'cash')
     <> (select sum(r.amount) from fin.fee_receipt r join fin.payer p on p.id = r.payer_id where r.org_id = o and p.campus_school_id = s1 and r.status = 'posted' and r.mode = 'cash') then
    raise exception 'FAIL console payment modes (fin)';
  end if;
  -- isolation and the other school
  if fees.school_source(s9) <> 'ct' or exists (select 1 from fees.bill where school_id = s9 and source = 'fin') then raise exception 'FAIL another school changed'; end if;
  perform pg_temp.as_user(stu2);
  -- the test session keeps its database role, so the rule is read from the grants: no signed-in user may call the writers
  if has_function_privilege('authenticated', 'public.ct_raise_bill(bigint, text, text, numeric, text, date, text, bigint, bigint, bigint)', 'execute')
     or has_function_privilege('anon', 'public.ct_raise_bill(bigint, text, text, numeric, text, date, text, bigint, bigint, bigint)', 'execute')
     or has_function_privilege('authenticated', 'public.ct_cancel_bill(bigint, text)', 'execute') then raise exception 'FAIL a student may raise or cancel a bill'; end if;
  if has_table_privilege('authenticated', 'fees.bill', 'select') or has_table_privilege('anon', 'fees.bill', 'select')
     or has_table_privilege('authenticated', 'fees.bill_line', 'select') then raise exception 'FAIL a signed-in user may read every bill'; end if;

  perform pg_temp.su();
  raise notice 'test-0866: all checks passed';
end $$;
