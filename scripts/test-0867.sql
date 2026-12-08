-- Self-test for 0867 (fee merge P5: bring a CampusTwin school's fees into Eternity Finance, prove it, undo it). Rolled-back dry run; raises
-- on failure. Builds its own data: for each state of the books (B: Finance Basic, N: books kept by the nightly sync, L: books with the money
-- link on) a sample college whose CampusTwin fee history has every kind of row: heads (a deposit, a tuition head, two heads of one name),
-- a structure with two instalments, concession types (percent, amount a year, automatic sibling), student concessions (active, removed,
-- pending), a late-fee rule, a refund policy, a test gateway with keys, instalment bills with concession, late fee, transport and hostel
-- lines, a bill with no lines, a zero bill, a cancelled bill, a waived line, a scholarship line, a condonation and an opening-balance bill,
-- cash / cheque (cleared) / UPI (cancelled) / DD (bounced) receipts, a combined receipt for two bills, a refund, a credit move, student
-- credit, a sponsor share, an issued fee letter, a counter day close, an online order with events, a paid application fee, a campus
-- scholarship credit, a student who left with dues. Then, for each state:
--   import in parts of two students -> recon all zero -> the mapping rules (bill ids, lines, spread concessions, waivers, receipts,
--   numbers, cheques, cancels, bounces, refunds, advance = credit, payers, rules, letters, orders, gateway, sponsor, scholarships, series)
--   -> the books (B: nothing; N: one opening journal only; L: the link's vouchers reused, nothing posted) -> a second import changes
--   nothing -> the switch: no family notice for history, Finance gates -> Finance activity (a new bill, a receipt with advance, a waiver, a
--   cancelled bill; books on: every helper posts a balanced journal) -> rollback: recon zero, the work written back into CampusTwin with the
--   same bill ids and receipt numbers, the school on CampusTwin, Finance cleared -> a fresh import of the CampusTwin tables is recon zero.
-- And the P4 leftovers on a cut-over college: the opening-balance import by the office, a revaluation fee, a campus scholarship credit,
-- the deceased-student waiver, the dashboards' collections, the office's Finance areas (public.fin_my_access), order routing after a
-- switch, and the grants.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

-- the link events of an account, through their handlers (a handler that cannot post leaves its event dead, as the dispatcher would)
create function pg_temp.pump(a uuid) returns integer language plpgsql as $$
declare e core.link_event; n int := 0;
begin
  perform pg_temp.su();
  for e in select * from core.link_event where account_id = a and status = 'pending' order by id loop
    begin
      if e.kind = 'students.fin_sync' then perform fin.link_payer_sync(e);
      elsif e.kind = 'fee.invoice_changed' then perform fin.link_fee_invoice(e);
      elsif e.kind = 'fee.paid' then perform fin.link_fee_paid(e);
      elsif e.kind = 'fee.cheque_cleared' then perform fin.link_fee_cheque_cleared(e);
      end if;
      update core.link_event set status = 'done', done_at = now() where id = e.id;
      n := n + 1;
    exception when others then
      update core.link_event set status = 'dead', last_error = left(sqlerrm, 300) where id = e.id;
    end;
  end loop;
  return n;
end $$;

-- one sample college with its Finance books in the given state; returns the school
create function pg_temp.campus(p_tag text, p_state text, p_own uuid, p_acct uuid, p_cash uuid) returns bigint language plpgsql as $$
declare s bigint; o uuid; acc uuid; v_std uuid;
begin
  perform pg_temp.su();
  update core.fin_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0867 ' || p_tag, 'sample-qa-0867-' || lower(p_tag), true) returning id into s;
  update core.fin_basic_config set auto_provision = false where id;
  update public.school set institution_type = 'college' where id = s;
  select org_id into o from public.school where id = s;
  acc := core.account_of_org(o);
  if o is null or not core.fin_is_basic(o) then raise exception 'FAIL (%) no Finance Basic', p_tag; end if;
  insert into core.membership (org_id, user_id, role, status) values (o, p_own, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o, p_acct, 'accountant'), (o, p_cash, 'cashier') on conflict do nothing;
  if p_state in ('N', 'L') then
    select id into v_std from core.plan where product_code = 'finance' and code = 'fin_standard';
    update core.subscription set plan_id = v_std where org_id = o and product_code = 'finance' and core.sub_live(status);
    perform pg_temp.as_user(p_own);
    perform fin.setup(o, '29', null);
    perform fin.fee_books_start(o, fin.today());
    perform pg_temp.su();
    if not fin.books_on(o) then raise exception 'FAIL (%) the books are not on', p_tag; end if;
  end if;
  if p_state = 'L' then
    delete from core.link_setting where account_id = acc and link_key = 'campustwin_finance_fees';
    insert into core.link_setting (account_id, link_key, enabled) values (acc, 'campustwin_finance_fees', true);
    if not core.link_on_school(s, 'campustwin_finance_fees') then raise exception 'FAIL (%) the money link is not on', p_tag; end if;
  end if;
  if fin._fee_ct_state(o, s) <> p_state then raise exception 'FAIL (%) books state % instead of %', p_tag, fin._fee_ct_state(o, s), p_state; end if;
  return s;
end $$;

-- the whole story for one state of the books
create function pg_temp.flow(p_state text) returns void language plpgsql as $$
declare
  own uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); cashu uuid := gen_random_uuid(); paru uuid := gen_random_uuid(); stu uuid := gen_random_uuid();
  t text := 'Q' || p_state; s bigint; o uuid; acc uuid; y bigint; c bigint; sa bigint; stf bigint; st1 bigint; st2 bigint; st3 bigint; st4 bigint; g1 bigint;
  h1 bigint; h2 bigint; h3 bigint; h4 bigint; i1 bigint; i2 bigint; ct1 bigint; ct2 bigint; ct3 bigint; gw bigint; enq bigint;
  b1 bigint; b2 bigint; b3 bigint; b4 bigint; b5 bigint; b6 bigint; b7 bigint; b8 bigint; b9 bigint; b10 bigint; b11 bigint; b12 bigint; b13 bigint; b14 bigint;
  p bigint; p2 bigint; grp bigint; po bigint; nb bigint; nb2 bigint; rc bigint; v_today date := fin.today(); r jsonb; rec jsonb; n int; n0 int; x numeric;
  v0 bigint; v1 bigint; v_rcpt text; dm fin.fee_demand; v_cnt0 bigint; v_cnt1 bigint; py1 bigint; schm bigint; app bigint;
begin
  perform pg_temp.su();
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0867-' || lower(p_state) || '-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, acct, cashu, paru, stu]) with ordinality q(u, i);
  s := pg_temp.campus(t, p_state, own, acct, cashu);
  select org_id into o from public.school where id = s;
  acc := core.account_of_org(o);

  -- ===================================================================================== CampusTwin's fee history
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s, 'QZ 0867', v_today - 120, v_today + 240, true) returning id into y;
  insert into public.class (school_id, name, level, stage) values (s, 'QZ 67 Year 1', 92, 'senior') returning id into c;
  insert into public.section (school_id, class_id, name) values (s, c, 'A') returning id into sa;
  insert into public.staff (school_id, full_name, email, role) values (s, 'QZ Cashier ' || t, 'qa-0867-cash-' || lower(p_state) || '@example.test', 'office') returning id into stf;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (cashu, 'staff', 'QZ Cashier ' || t, s, stf);
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s, t || '-1', 'QZ One ' || t, '2006-01-01', 'active') returning id into st1;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s, t || '-2', 'QZ Two ' || t, '2006-02-01', 'active') returning id into st2;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s, t || '-3', 'QZ Three ' || t, '2006-03-01', 'active') returning id into st3;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s, t || '-4', 'QZ Four ' || t, '2006-04-01', 'active') returning id into st4;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status)
  values (s, st1, y, sa, 1, 'active'), (s, st2, y, sa, 2, 'active'), (s, st3, y, sa, 3, 'active'), (s, st4, y, sa, 4, 'active');
  insert into public.guardian (school_id, full_name, phone, email) values (s, 'QZ Parent ' || t, '9000000867', 'parent-' || lower(p_state) || '@qa-0867.test') returning id into g1;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (s, g1, st1, true);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (paru, 'guardian', 'QZ Parent ' || t, s, g1);
  insert into public.profile (id, role, full_name, school_id, student_id) values (stu, 'student', 'QZ Two ' || t, s, st2);
  -- set-up
  insert into fees.fee_head (school_id, name, is_tuition) values (s, 'QZ Tuition', true) returning id into h1;
  insert into fees.fee_head (school_id, name, is_deposit, charge) values (s, 'QZ Caution', true, 'once') returning id into h2;
  insert into fees.fee_head (school_id, name, is_tuition) values (s, 'QZ Lab', false) returning id into h3;
  insert into fees.fee_head (school_id, name, is_tuition) values (s, 'QZ Lab Kit', false) returning id into h4;
  insert into fees.fee_structure (school_id, academic_year_id, class_id, fee_head_id, amount) values (s, y, c, h1, 30000), (s, y, c, h2, 2000), (s, y, c, h3, 1000);
  insert into fees.fee_instalment (school_id, academic_year_id, seq, name, due_date, share_pct) values (s, y, 1, 'Term 1', v_today - 40, 50) returning id into i1;
  insert into fees.fee_instalment (school_id, academic_year_id, seq, name, due_date, share_pct) values (s, y, 2, 'Term 2', v_today + 60, 50) returning id into i2;
  insert into fees.fee_concession_type (school_id, name, kind, value, head_ids) values (s, 'QZ Merit 10%', 'percent', 10, array[h1]) returning id into ct1;
  insert into fees.fee_concession_type (school_id, name, kind, value) values (s, 'QZ Sports 1200', 'amount', 1200) returning id into ct2;
  insert into fees.fee_concession_type (school_id, name, kind, value, auto_rule) values (s, 'QZ Sibling 5%', 'percent', 5, 'sibling') returning id into ct3;
  insert into fees.student_concession (school_id, student_id, concession_type_id, academic_year_id, status) values (s, st1, ct1, y, 'active'), (s, st2, ct2, y, 'removed');
  insert into fees.student_concession (school_id, student_id, concession_type_id, academic_year_id, status, is_auto) values (s, st1, ct3, y, 'pending', false);
  insert into fees.fee_late_rule (school_id, enabled, grace_days, kind, amount, max_amount) values (s, true, 5, 'per_week', 70, 500);
  insert into fees.refund_policy (school_id, academic_year_id, last_admission_date) values (s, y, v_today + 30);
  insert into fees.payment_gateway (school_id, provider, label, mode, active, config) values (s, 'test', 'QZ test gateway', 'test', true, '{}'::jsonb) returning id into gw;
  update fees.payment_gateway set secret_id = vault.create_secret('{"secret_key": "qa-0867-secret-' || p_state || '"}', 'pay:' || s || ':' || gw || ':' || gen_random_uuid(), 'QA 0867')
   where id = gw;
  -- bills of the first student
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, instalment_id) values (s, st1, sa, y, 'Term 1', 0, v_today - 40, i1) returning id into b1;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values
    (b1, h1, 15000, 'charge', null, s), (b1, h2, 2000, 'charge', null, s), (b1, h3, 500, 'charge', null, s), (b1, null, 1500, 'concession', 'QZ Merit 10%', s),
    (b1, null, 70, 'late_fee', 'Late fee', s), (b1, null, 1201, 'transport', 'Transport (R1)', s), (b1, null, 3000, 'hostel', 'Hostel', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, instalment_id) values (s, st1, sa, y, 'Term 2', 0, v_today + 60, i2) returning id into b2;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values (b2, h1, 15000, 'charge', null, s), (b2, h3, 499.99, 'charge', null, s),
    (b2, null, 1500, 'concession', 'QZ Merit 10%', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'Transcript fee #9067', 400, v_today + 5) returning id into b3;
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'QZ Lab extra', 0, v_today + 5) returning id into b4;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b4, h4, 600, 'charge', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'QZ Lab A', 0, v_today + 5) returning id into b5;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b5, h3, 800, 'charge', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'QZ Lab B', 0, v_today + 6) returning id into b6;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b6, h3, 800, 'charge', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'QZ Tuition top-up', 0, v_today - 10) returning id into b7;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b7, h1, 5000, 'charge', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'QZ Waived lab', 0, v_today - 5) returning id into b8;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, waived, waive_reason, school_id) values (b8, h3, 900, 'charge', true, 'QZ waived', s);
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b8, h1, 100, 'charge', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status) values (s, st1, sa, y, 'QZ Zero', 0, 0, v_today, 'paid') returning id into b9;
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'QZ Cancelled', 0, v_today + 9) returning id into b10;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b10, h1, 1000, 'charge', s);
  update fees.fee_invoice set status = 'cancelled' where id = b10;
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date)
  values (s, st1, sa, y, 'Condonation fee: QZ #7' || ascii(p_state), 250, v_today + 7) returning id into b11;
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st1, sa, y, 'Opening balance', 0, v_today - 30) returning id into b12;
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (b12, 3500, 'other', 'Opening balance (brought forward)', s);
  -- the second student, and the one who left
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st2, sa, y, 'QZ Term fee', 0, v_today - 20) returning id into b13;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b13, h1, 2000, 'charge', s);
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s, st3, sa, y, 'QZ Left student fee', 0, v_today - 60) returning id into b14;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, school_id) values (b14, h1, 3000, 'charge', s);
  -- money
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, received_by) values (s, b1, 10000, v_today - 35, 'cash', stf);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, cheque_status, cleared_on, received_by)
  values (s, b2, 13999.99, v_today - 30, 'cheque', 'CHQ-QZ-1', 'cleared', v_today - 28, stf);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, received_by) values (s, b3, 400, v_today - 25, 'upi', 'UPI-QZ-1', stf) returning id into p;
  update fees.fee_payment set status = 'cancelled', cancel_reason = 'QZ wrong student' where id = p;
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, is_refund, kind, reversal_of, cancel_reason, received_by)
  values (s, b3, 400, v_today - 24, 'upi', true, 'cancel', p, 'QZ wrong student', stf);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, received_by) values (s, b4, 600, v_today - 22, 'dd', 'DD-QZ-1', stf) returning id into p;
  update fees.fee_payment set status = 'bounced', cheque_status = 'bounced' where id = p;
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, is_refund, kind, reversal_of, cancel_reason, received_by)
  values (s, b4, 600, v_today - 20, 'dd', true, 'bounce', p, 'QZ funds insufficient', stf);
  insert into fees.receipt_group (school_id, receipt_no, student_id, amount, paid_on, mode, received_by) values (s, 'RC-QZ-' || p_state || '-1', st1, 1600, v_today - 15, 'upi', stf) returning id into grp;
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, group_id, received_by) values (s, b5, 800, v_today - 15, 'upi', grp, stf), (s, b6, 800, v_today - 15, 'upi', grp, stf);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, received_by) values (s, b7, 5000, v_today - 12, 'bank', stf);
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (b7, 1000, 'concession', 'Scholarship: QZ Trust', s);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, is_refund, kind, payee, note, received_by) values (s, b7, 300, v_today - 8, 'bank', true, 'refund', 'QZ Parent', 'QZ part refund', stf);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, note, is_refund, kind, received_by)
  values (s, b7, 200, v_today - 6, 'credit', 'Credit moved to bill ' || b11, 'QZ credit', true, 'credit_out', stf) returning id into p;
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, reference, note, is_refund, kind, reversal_of, received_by)
  values (s, b11, 200, v_today - 6, 'credit', 'Credit from bill ' || b7, 'QZ credit', false, 'credit_in', p, stf);
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode, received_by) values (s, b14, 1000, v_today - 50, 'cash', stf);
  insert into fees.invoice_sponsor (school_id, invoice_id, student_id, sponsor, scheme, amount, status) values (s, b12, st1, 'QZ Foundation', 'Merit grant', 1000, 'expected');
  -- a request always starts pending (fees.fee_letter_before_insert); the office then issues it
  insert into fees.fee_letter_request (school_id, student_id, academic_year_id, purpose, addressed_to) values (s, st2, y, 'visa', 'QZ Embassy');
  update fees.fee_letter_request set status = 'issued', content = '{"total": 2000}'::jsonb, decided_at = now()
   where school_id = s and student_id = st2 and addressed_to = 'QZ Embassy';
  insert into fees.cash_day (school_id, staff_id, day, system_cash, system_other, receipts, counted_cash) values (s, stf, v_today - 35, 10000, 0, 1, 10000);
  insert into fees.payment_order (school_id, invoice_id, student_id, gateway_id, provider, mode, created_by, amount, status, failure_reason)
  values (s, b13, st2, gw, 'test', 'test', stu, 2000, 'failed', 'QZ cancelled at the bank') returning id into po;
  insert into fees.payment_event (school_id, order_id, kind, detail) values (s, po, 'created', '{"amount": 2000}'), (s, po, 'failed', '{"reason": "QZ"}');
  insert into public.admission_enquiry (school_id, child_name, class_id, guardian_name, phone, source, status, academic_year_id)
  values (s, 'QZ Applicant ' || t, c, 'QZ Applicant Parent', '9000000868', 'online', 'applied', y) returning id into enq;
  insert into fees.payment_order (school_id, enquiry_id, gateway_id, provider, mode, amount, status, provider_payment_id, credited_amount, paid_at)
  values (s, enq, gw, 'test', 'test', 500, 'paid', 'pay_qz_' || p_state, 500, now() - interval '2 days');
  -- a campus scholarship credited on a CampusTwin bill (0846), before the move
  insert into fin.scholarship_scheme (org_id, name, kind, fy, amount_kind, amount, status) values (o, 'QZ Scheme ' || t, 'merit', fin.fy(v_today), 'amount', 5000, 'open') returning id into schm;
  insert into fin.scholarship_application (org_id, scheme_id, campus_school_id, campus_student_id, applicant_name, admission_no, status, awarded)
  values (o, schm, s, st2, 'QZ Two ' || t, t || '-2', 'approved', 500) returning id into app;
  insert into fin.scholarship_disbursement (org_id, application_id, scheme_id, amount, mode, campus_invoice_id) values (o, app, schm, 500, 'fee_credit', b13);
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id) values (b13, 500, 'concession', 'Scholarship: QZ Scheme ' || t, s);
  insert into fees.cash_day (school_id, staff_id, day, system_cash, system_other, receipts, counted_cash, note) values (s, stf, v_today - 50, 1000, 0, 1, 990, 'QZ short');
  update public.student set status = 'transferred', left_on = v_today - 45 where id = st3;
  n := pg_temp.pump(acc);
  if (select amount from fees.fee_invoice where id = b1) <> 20271 or (select amount from fees.fee_invoice where id = b7) <> 4000
     or (select paid_amount from fees.fee_invoice where id = b7) <> 4500 or (select amount from fees.fee_invoice where id = b13) <> 1500 then
    raise exception 'FAIL (%) the CampusTwin history is not as built: %', p_state, (select jsonb_agg(jsonb_build_array(id, amount, paid_amount, status)) from fees.fee_invoice where school_id = s);
  end if;

  -- ===================================================================================== import, in parts of two students
  v0 := (select count(*) from fin.voucher where org_id = o);
  v_cnt0 := (select count(*) from fin.fee_demand where org_id = o);
  n := 0;
  loop
    r := fin.fee_ct_import(s, 2);
    n := n + 1;
    exit when not (r ->> 'more')::boolean or n > 10;
  end loop;
  if n < 2 or not (r ->> 'finished')::boolean or (r ->> 'books') <> p_state then raise exception 'FAIL (%) import parts: % calls, %', p_state, n, r; end if;
  rec := fin.fee_ct_recon(s);
  if (rec ->> 'total')::bigint <> 0 then raise exception 'FAIL (%) recon after the import: %', p_state, rec -> 'checks'; end if;
  if (rec -> 'ready' ->> 'concessions_pending')::int <> 1 then raise exception 'FAIL (%) the pending concession is not reported: %', p_state, rec -> 'ready'; end if;

  -- the mapping rules
  if (select count(*) from fees.fee_invoice i where i.school_id = s and not exists (select 1 from fin.fee_demand d where d.ct_bill_id = i.id and d.org_id = o)) > 0 then
    raise exception 'FAIL (%) a bill has no demand', p_state;
  end if;
  select * into dm from fin.fee_demand where ct_bill_id = b1;
  if dm.kind <> 'fee' or dm.instalment_no <> 1 or dm.structure_id is null or dm.gross <> 21771 or dm.concession <> 1500 or dm.net <> 20271 or dm.paid <> 10000
     or dm.status <> 'open' or dm.academic_year_id <> y or dm.campus_section_id <> sa or dm.label <> 'Term 1' then
    raise exception 'FAIL (%) instalment bill: %', p_state, to_jsonb(dm);
  end if;
  -- the concession spread over the live lines only, paise by largest remainder
  if (select sum(l.concession) from fin.fee_demand_line l where l.demand_id = dm.id) <> 1500
     or exists (select 1 from fin.fee_demand_line l where l.demand_id = dm.id and l.concession * 100 <> floor(l.concession * 100)) then
    raise exception 'FAIL (%) concession spread', p_state;
  end if;
  if (select count(*) from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id where l.demand_id = dm.id
       and (h.kind = 'fine' and h.name = 'Late fee' or h.id = (select o2.head_id from fin.fee_ops_head o2 where o2.org_id = o and o2.kind = 'transport')
            or h.id = (select o2.head_id from fin.fee_ops_head o2 where o2.org_id = o and o2.kind = 'hostel'))) <> 3 then
    raise exception 'FAIL (%) late fee, transport and hostel heads', p_state;
  end if;
  if (select string_agg(h.name, ',' order by h.name) from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id join fin.fee_demand d on d.id = l.demand_id
       where d.ct_bill_id = b3) <> 'Transcript fee' or (select net from fin.fee_demand where ct_bill_id = b3) <> 400
     or (select ct_kind from fin.fee_demand where ct_bill_id = b3) <> 'transcript' then
    raise exception 'FAIL (%) a bill without lines gets one line of its kind', p_state;
  end if;
  if (select source_ref from fin.fee_demand where ct_bill_id = b11) <> 'ct.condonation:7' || ascii(p_state)
     or (select source_ref from fin.fee_demand where ct_bill_id = b12) is distinct from (select 'opening:' || d.payer_id from fin.fee_demand d where d.ct_bill_id = b12) then
    raise exception 'FAIL (%) source keys', p_state;
  end if;
  if exists (select 1 from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.ct_bill_id = b9)
     or (select status from fin.fee_demand where ct_bill_id = b9) <> 'paid' or (select status from fin.fee_demand where ct_bill_id = b10) <> 'cancelled' then
    raise exception 'FAIL (%) zero and cancelled bills', p_state;
  end if;
  select * into dm from fin.fee_demand where ct_bill_id = b7;
  if dm.waived <> 1000 or dm.net <> 4000 or dm.paid <> 4000 or dm.status <> 'paid'
     or not exists (select 1 from fin.fee_adjustment a where a.demand_id = dm.id and a.kind = 'waiver' and a.amount = 1000 and a.reason = 'Scholarship: QZ Trust') then
    raise exception 'FAIL (%) scholarship line as a waiver: %', p_state, to_jsonb(dm);
  end if;
  if (select waived from fin.fee_demand where ct_bill_id = b8) <> 900
     or not exists (select 1 from fin.fee_adjustment a join fin.fee_demand d on d.id = a.demand_id where d.ct_bill_id = b8 and a.kind = 'waiver' and a.amount = 900 and a.reason = 'QZ waived') then
    raise exception 'FAIL (%) waived line', p_state;
  end if;
  -- payers and money
  select id into py1 from fin.payer where org_id = o and campus_student_id = st1;
  if py1 is null or (select status from fin.payer where org_id = o and campus_student_id = st3) <> 'left' then raise exception 'FAIL (%) payers', p_state; end if;
  if (select sum(advance) from fin.fee_receipt where payer_id = py1 and status = 'posted')
     <> (select sum(greatest(paid_amount - amount, 0)) from fees.fee_invoice where student_id = st1 and status <> 'cancelled') then
    raise exception 'FAIL (%) advance is not the student credit', p_state;
  end if;
  if not exists (select 1 from fin.fee_receipt r where r.payer_id = py1 and r.number = 'RC-QZ-' || p_state || '-1' and r.amount = 1600 and r.mode = 'upi' and r.status = 'posted')
     or not exists (select 1 from fin.fee_receipt r join fin.fee_adjustment a on a.receipt_id = r.id and a.kind = 'receipt_cancel'
                     where r.payer_id = py1 and r.status = 'cancelled' and r.amount = 400 and r.mode = 'upi')
     or not exists (select 1 from fin.fee_receipt r join fin.fee_cheque ch on ch.receipt_id = r.id
                     where r.payer_id = py1 and r.status = 'bounced' and r.mode = 'dd' and ch.status = 'bounced' and ch.bounced_on = v_today - 20)
     or not exists (select 1 from fin.fee_receipt r join fin.fee_cheque ch on ch.receipt_id = r.id
                     where r.payer_id = py1 and r.status = 'posted' and r.mode = 'cheque' and ch.status = 'cleared' and ch.cheque_no = 'CHQ-QZ-1')
     or not exists (select 1 from fin.fee_adjustment a where a.payer_id = py1 and a.kind = 'refund' and a.amount = 300 and a.reason like 'Refund RF-%')
     or (select r.cashier_id from fin.fee_receipt r where r.payer_id = py1 and r.mode = 'cash') is distinct from cashu then
    raise exception 'FAIL (%) receipts: %', p_state, (select jsonb_agg(jsonb_build_array(r.number, r.amount, r.mode, r.status, r.allocated, r.adv_refunded)) from fin.fee_receipt r where r.payer_id = py1);
  end if;
  select p2.receipt_no into v_rcpt from fees.fee_payment p2 where p2.invoice_id = b1 and p2.kind = 'payment';
  if not exists (select 1 from fin.fee_receipt r where r.org_id = o and r.number = v_rcpt and r.receipt_date = v_today - 35 and r.amount = 10000) then
    raise exception 'FAIL (%) receipt number % not kept', p_state, v_rcpt;
  end if;
  if exists (select 1 from fin.fee_receipt r where r.org_id = o and r.status = 'posted' and r.amount - r.allocated - r.adv_refunded < 0) then raise exception 'FAIL (%) receipt over-allocated', p_state; end if;
  -- rules, letters, orders, gateway, sponsors, scholarships, day closes, series
  if not exists (select 1 from fin.payer_concession pc join fin.concession_rule cr on cr.id = pc.rule_id where pc.payer_id = py1 and cr.pct = 10 and pc.status = 'approved')
     or not exists (select 1 from fin.payer_concession pc join fin.concession_rule cr on cr.id = pc.rule_id join fin.payer pp on pp.id = pc.payer_id
                     where pp.campus_student_id = st2 and cr.per_year = 1200 and pc.status = 'ended')
     or exists (select 1 from fin.concession_rule cr where cr.org_id = o and cr.auto_rule is not null)
     or not exists (select 1 from fin.fine_rule f where f.org_id = o and f.mode = 'per_day' and f.amount = 10 and f.cap = 500 and f.grace_days = 5 and f.active)
     or not exists (select 1 from fin.fee_refund_policy rp where rp.org_id = o and rp.campus_school_id = s and rp.last_admission_date = v_today + 30)
     or (select count(*) from fin.fee_structure_line l join fin.fee_structure st on st.id = l.structure_id where st.org_id = o and st.campus_class_id = c) <> 3
     or (select count(*) from fin.fee_instalment fi join fin.fee_structure st on st.id = fi.structure_id where st.org_id = o and st.campus_class_id = c) <> 2
     or (select count(*) from fin.fee_head h where h.org_id = o and h.name like 'QZ Lab%') <> 2 then
    raise exception 'FAIL (%) heads, structures and rules', p_state;
  end if;
  if not exists (select 1 from fin.fee_letter_request l where l.org_id = o and l.campus_student_id = st2 and l.status = 'issued' and l.letter_no = (select c2.letter_no from fees.fee_letter_request c2 where c2.school_id = s and c2.student_id = st2 and c2.addressed_to = 'QZ Embassy') and l.content ->> 'total' = '2000')
     or not exists (select 1 from fin.fee_pay_order f join fees.payment_order c2 on c2.public_id = f.public_id
                     where c2.id = po and f.status = 'failed' and f.kind = 'fees' and (select count(*) from fin.fee_pay_event e where e.order_id = f.id) = 2)
     or not exists (select 1 from fin.fee_pay_order f join fin.fee_applicant_receipt ar on ar.id = f.applicant_receipt_id
                     where f.org_id = o and f.kind = 'application' and f.enquiry_id = enq and f.status = 'paid' and ar.amount = 500 and ar.is_test)
     or not exists (select 1 from fin.gateway_setting g where g.org_id = o and g.provider = 'test' and g.secret_id is not null and g.active and g.hints ? 'secret_key')
     or not exists (select 1 from fin.scholarship_disbursement x join fin.fee_demand d on d.id = x.demand_id
                     where x.org_id = o and x.mode = 'sponsor' and x.sponsor_status = 'expected' and x.amount = 1000 and d.ct_bill_id = b12)
     or not exists (select 1 from fin.scholarship_application a where a.id = app and a.payer_id is not null and a.campus_student_id = st2)
     or not exists (select 1 from fin.scholarship_disbursement x join fin.fee_demand d on d.id = x.demand_id where x.application_id = app and d.ct_bill_id = b13 and x.campus_invoice_id = b13)
     or (select count(*) from fin.fee_day_close dc where dc.org_id = o and dc.cashier_id = cashu) <> 2 then
    raise exception 'FAIL (%) letters, orders, gateway, sponsors, scholarships or day closes: % %', p_state, (select jsonb_agg(jsonb_build_object('st', l.status, 'no', l.letter_no, 'stu', l.campus_student_id = st2, 'total', l.content -> 'total', 'keys', (select jsonb_agg(k) from jsonb_object_keys(l.content) k))) from fin.fee_letter_request l where l.org_id = o), jsonb_build_object('0', (not exists (select 1 from fin.fee_letter_request l where l.org_id = o and l.campus_student_id = st2 and l.status = 'issued' and l.letter_no = (select c2.letter_no from fees.fee_letter_request c2 where c2.school_id = s and c2.student_id = st2 and c2.addressed_to = 'QZ Embassy') and l.content ->> 'total' = '2000')), '1', (not exists (select 1 from fin.fee_pay_order f join fees.payment_order c2 on c2.public_id = f.public_id
                     where c2.id = po and f.status = 'failed' and f.kind = 'fees' and (select count(*) from fin.fee_pay_event e where e.order_id = f.id) = 2)), '2', (not exists (select 1 from fin.fee_pay_order f join fin.fee_applicant_receipt ar on ar.id = f.applicant_receipt_id
                     where f.org_id = o and f.kind = 'application' and f.enquiry_id = enq and f.status = 'paid' and ar.amount = 500 and ar.is_test)), '3', (not exists (select 1 from fin.gateway_setting g where g.org_id = o and g.provider = 'test' and g.secret_id is not null and g.active and g.hints ? 'secret_key')), '4', (not exists (select 1 from fin.scholarship_disbursement x join fin.fee_demand d on d.id = x.demand_id
                     where x.org_id = o and x.mode = 'sponsor' and x.sponsor_status = 'expected' and x.amount = 1000 and d.ct_bill_id = b12)), '5', (not exists (select 1 from fin.scholarship_application a where a.id = app and a.payer_id is not null and a.campus_student_id = st2)), '6', (not exists (select 1 from fin.scholarship_disbursement x join fin.fee_demand d on d.id = x.demand_id where x.application_id = app and d.ct_bill_id = b13 and x.campus_invoice_id = b13)), '7', ((select count(*) from fin.fee_day_close dc where dc.org_id = o and dc.cashier_id = cashu) <> 2));
  end if;
  if (select ctr.last_no from fin.fee_receipt_counter ctr where ctr.org_id = o and ctr.scope = '' and ctr.period_key = fin.fy(v_today))
     < (select max(substring(p2.receipt_no from '([0-9]+)$')::bigint) from fees.fee_payment p2 where p2.school_id = s and p2.receipt_no like 'R-' || fin.fy(v_today) || '-%') then
    raise exception 'FAIL (%) the receipt series does not continue CampusTwin''s', p_state;
  end if;
  -- the books
  v1 := (select count(*) from fin.voucher where org_id = o);
  if p_state = 'B' and (v1 <> 0 or exists (select 1 from fin.fee_demand where org_id = o and voucher_id is not null) or exists (select 1 from fin.fee_receipt where org_id = o and voucher_id is not null)) then
    raise exception 'FAIL (B) Finance Basic got postings';
  end if;
  if p_state = 'N' then
    if v1 <> v0 + cardinality((select opening_vouchers from fin.fee_ct_run where school_id = s)) or cardinality((select opening_vouchers from fin.fee_ct_run where school_id = s)) <> 1 then
      raise exception 'FAIL (N) more than the opening journal was posted: % -> %', v0, v1;
    end if;
    if exists (select 1 from fin.gl_entry where org_id = o group by voucher_id having sum(debit) <> sum(credit)) then raise exception 'FAIL (N) unbalanced entry'; end if;
    if (select sum(g.debit - g.credit) from fin.gl_entry g join fin.settings st on st.org_id = g.org_id and st.receivable_account = g.account_id
         where g.org_id = o and g.voucher_id = any (coalesce((select opening_vouchers from fin.fee_ct_run where school_id = s), '{}'::bigint[])))
       <> (select coalesce(sum(l.balance), 0) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.org_id = o and d.status = 'open')
          - (select coalesce(sum(r2.advance), 0) from fin.fee_receipt r2 where r2.org_id = o and r2.status = 'posted') then
      raise exception 'FAIL (N) the opening receivable is not dues less advance';
    end if;
    if exists (select 1 from fin.fee_demand d where d.org_id = o and d.status <> 'cancelled' and d.voucher_id is null) then raise exception 'FAIL (N) demands in force do not carry the opening'; end if;
  end if;
  if p_state = 'L' then
    if v1 <> v0 then raise exception 'FAIL (L) the import posted % vouchers', v1 - v0; end if;
    if (select count(*) from fin.fee_demand d where d.org_id = o and d.voucher_id is not null)
       <> (select count(distinct l.source_id) from core.link_fin_voucher l join fin.voucher vv on vv.id = l.voucher_id and vv.status = 'posted'
            where l.org_id = o and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_invoice' and l.part like 'inv:%') then
      raise exception 'FAIL (L) the link''s invoice vouchers were not reused';
    end if;
  end if;
  -- a second import changes nothing
  v_cnt1 := (select count(*) from fin.fee_demand where org_id = o);
  n0 := (select count(*) from fin.fee_ct_map where school_id = s);
  r := fin.fee_ct_import(s);
  if (select count(*) from fin.fee_demand where org_id = o) <> v_cnt1 or (select count(*) from fin.fee_ct_map where school_id = s) <> n0
     or (select count(*) from fin.voucher where org_id = o) <> v1 then
    raise exception 'FAIL (%) a second import changed something: %', p_state, r;
  end if;

  -- ===================================================================================== the switch
  insert into fees.cutover (school_id, source, org_id, switched_at) values (s, 'fin', o, now());
  update fin.fee_ct_run set switched_at = now() where school_id = s;
  set constraints fin.fee_receipt_ct_events immediate;
  set constraints fin.fee_receipt_ct_events deferred;
  if exists (select 1 from comms.notification_outbox ob where ob.school_id = s and ob.event_key = 'fee_receipt' and ob.payload ->> 'fin' = 'true') then
    raise exception 'FAIL (%) history was announced to the family', p_state;
  end if;
  if public.ct_bill_state(b2) <> 'paid' or public.ct_bill_state(b10) <> 'cancelled' or public.overdue_fees(st1, v_today) <> (20271 - 10000) + 100 + (3500 - 1000)
     or public.overdue_fees(st3, v_today) <> 2000 then
    raise exception 'FAIL (%) gates read Finance after the switch: % %', p_state, public.overdue_fees(st1, v_today), public.overdue_fees(st3, v_today);
  end if;
  if fees._order_is_ct((select public_id from fees.payment_order where id = po)) then raise exception 'FAIL (%) an order kept on both sides still routes to CampusTwin', p_state; end if;

  -- ===================================================================================== Finance's work after the switch
  nb := public.ct_raise_bill(st1, 'exam', 'exam', 750, 'QZ new exam fee', v_today + 10, 'qz.0867:' || p_state || ':1', sa, y, s);
  nb2 := public.ct_raise_bill(st2, 'exam', 'exam', 100, 'QZ fee raised by mistake', v_today + 10, 'qz.0867:' || p_state || ':2', sa, y, s);
  if not public.ct_cancel_bill(nb2, 'QZ raised by mistake') then raise exception 'FAIL (%) cancel a Finance bill', p_state; end if;
  perform public.ct_reduce_bill(b13, 500, 'QZ waived in Finance');
  perform pg_temp.as_user(cashu);
  rc := fin.collect_fee(o, py1, 1000, 'cash', p_lines => (select array_agg(l.id) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.ct_bill_id = nb));
  perform pg_temp.su();
  if (select status from fin.fee_demand where ct_bill_id = nb) <> 'paid' or (select advance from fin.fee_receipt where id = rc) <> 250 then raise exception 'FAIL (%) Finance receipt', p_state; end if;
  if p_state <> 'B' then
    -- books on: the helpers post through the books, every entry balanced
    if (select d.voucher_id from fin.fee_demand d where d.ct_bill_id = nb) is null
       or ((select d.voucher_id from fin.fee_demand d where d.ct_bill_id = b13) is not null
           and not exists (select 1 from fin.fee_adjustment a join fin.fee_demand d on d.id = a.demand_id where d.ct_bill_id = b13 and a.kind = 'waiver' and a.amount = 500 and a.voucher_id is not null))
       or not exists (select 1 from fin.fee_adjustment a join fin.fee_demand d on d.id = a.demand_id where d.ct_bill_id = nb2 and a.kind = 'demand_cancel' and a.voucher_id is not null)
       or (select voucher_id from fin.fee_receipt where id = rc) is null
       or exists (select 1 from fin.gl_entry where org_id = o group by voucher_id having sum(debit) <> sum(credit)) then
      raise exception 'FAIL (%) books-on postings of the P4 helpers', p_state;
    end if;
  end if;
  v_rcpt := (select number from fin.fee_receipt where id = rc);

  -- ===================================================================================== rollback
  r := fin.fee_ct_rollback(s);
  if ((r -> 'recon' ->> 'total')::bigint - coalesce((r -> 'recon' -> 'checks' ->> 'structures')::bigint, 0) - coalesce((r -> 'recon' -> 'checks' ->> 'student_concessions')::bigint, 0)) <> 0
     or (r ->> 'bills_written')::int <> 2 then
    raise exception 'FAIL (%) rollback: %', p_state, r;
  end if;
  if fees.school_source(s) <> 'ct' or (select rolled_back_at from fin.fee_ct_run where school_id = s) is null then raise exception 'FAIL (%) the school is not back on CampusTwin', p_state; end if;
  if not exists (select 1 from fees.fee_invoice i where i.id = nb and i.school_id = s and i.student_id = st1 and i.amount = 750 and i.paid_amount >= 750 and i.status = 'paid')
     or (select status from fees.fee_invoice where id = nb2) <> 'cancelled' or (select amount from fees.fee_invoice where id = b13) <> 1000
     or not exists (select 1 from fees.fee_payment p2 where p2.school_id = s and p2.receipt_no = v_rcpt and p2.amount + coalesce((select sum(x2.amount) from fees.fee_payment x2
                      where x2.school_id = s and x2.receipt_no like v_rcpt || '-%'), 0) >= 750)
     or (select sum(greatest(paid_amount - amount, 0)) from fees.fee_invoice where student_id = st1 and status <> 'cancelled') <> 750 then
    raise exception 'FAIL (%) Finance''s work written back: %', p_state, (select jsonb_agg(jsonb_build_array(id, title, amount, paid_amount, status)) from fees.fee_invoice where school_id = s);
  end if;
  if exists (select 1 from fin.fee_demand d join fin.payer pp on pp.id = d.payer_id where pp.campus_school_id = s)
     or exists (select 1 from fin.fee_receipt r2 join fin.payer pp on pp.id = r2.payer_id where pp.campus_school_id = s)
     or exists (select 1 from fin.fee_ct_map where school_id = s) then
    raise exception 'FAIL (%) Finance still holds the school''s fee records', p_state;
  end if;
  if exists (select 1 from comms.notification_outbox ob where ob.school_id = s and ob.event_key = 'fee_receipt' and ob.ref_id in (select id from fees.fee_payment where receipt_no = v_rcpt)) then
    raise exception 'FAIL (%) the written-back receipt was announced again', p_state;
  end if;
  -- the CampusTwin tables are whole: a fresh import of them checks out
  loop
    r := fin.fee_ct_import(s);
    exit when not (r ->> 'more')::boolean;
  end loop;
  rec := fin.fee_ct_recon(s);
  if (rec ->> 'total')::bigint <> 0 then raise exception 'FAIL (%) recon of a fresh import after the rollback: %', p_state, rec -> 'checks'; end if;
  perform pg_temp.su();
end $$;

-- ===================================================================================== P4 leftovers on a cut-over college
create function pg_temp.p4() returns void language plpgsql as $$
declare
  own uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); offu uuid := gen_random_uuid(); stu uuid := gen_random_uuid();
  s bigint; s9 bigint; o uuid; acc uuid; y bigint; sem bigint; c bigint; sa bigint; stf bigint; st1 bigint; st2 bigint; co bigint; cr bigint; rq bigint;
  b bigint; r jsonb; v_today date := fin.today(); schm bigint; app bigint; f text; j jsonb; dm fin.fee_demand; x numeric; t text;
begin
  perform pg_temp.su();
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0867-p-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, acct, offu, stu]) with ordinality q(u, i);
  -- patches, grants
  foreach f in array array['public.management_overview()', 'acad.mgmt_summary(bigint[])', 'public.he_head_summary()'] loop
    if position('fees.money ' in pg_get_functiondef(f::regprocedure)) = 0 or position('fees.fee_payment ' in pg_get_functiondef(f::regprocedure)) > 0
       or position('fees.fee_invoice i' in pg_get_functiondef(f::regprocedure)) > 0 then
      raise exception 'FAIL dashboard not on fees.bill / fees.money: %', f;
    end if;
  end loop;
  foreach f in array array['fees.fees_on_student_exit()', 'public.ct_import(text, jsonb, boolean, text, text)', 'fin._ct_receipt_events()', 'public.payment_order_status(text)'] loop
    if position('-- 0867' in pg_get_functiondef(f::regprocedure)) = 0 then raise exception 'FAIL not patched: %', f; end if;
  end loop;
  foreach f in array array['fees.link_fin_emit_invoices(jsonb)', 'fees.link_fin_payment_trg()', 'fees.link_fin_cheque_trg()', 'public.outbox_fee_payment()',
                           'public._ct_wh_fee_payment()', 'public.fee_payment_before_insert()'] loop
    if position('fees.replay' in pg_get_functiondef(f::regprocedure)) = 0 then raise exception 'FAIL not quiet on write-back: %', f; end if;
  end loop;
  if has_function_privilege('authenticated', 'fin.fee_ct_import(bigint, integer)', 'execute') or has_function_privilege('service_role', 'fin.fee_ct_recon(bigint)', 'execute')
     or has_function_privilege('authenticated', 'fin.fee_ct_rollback(bigint, boolean, boolean)', 'execute') or has_table_privilege('authenticated', 'fees.money', 'select')
     or has_table_privilege('authenticated', 'fin.fee_ct_run', 'select') or not has_function_privilege('authenticated', 'public.fin_my_access()', 'execute') then
    raise exception 'FAIL grants';
  end if;

  update core.fin_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0867 P4', 'sample-qa-0867-p4', true) returning id into s;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0867 P4 Other', 'sample-qa-0867-p4-other', true) returning id into s9;
  update core.fin_basic_config set auto_provision = false where id;
  update public.school set institution_type = 'college', reval_fee = 300, reval_window_days = 30 where id = s;
  select org_id into o from public.school where id = s;
  acc := core.account_of_org(o);
  insert into core.membership (org_id, user_id, role, status) values (o, own, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o, acct, 'accountant'), (o, offu, 'cashier') on conflict do nothing;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s, 'QZ 0867 P', v_today - 100, v_today + 250, true) returning id into y;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current) values (s, y, 'odd', v_today - 60, v_today + 100, true) returning id into sem;
  insert into public.class (school_id, name, level, stage) values (s, 'QZ 67 P Year 1', 92, 'senior') returning id into c;
  insert into public.section (school_id, class_id, name) values (s, c, 'A') returning id into sa;
  insert into public.staff (school_id, full_name, email, role) values (s, 'QZ Office P', 'qa-0867-office-p@example.test', 'office') returning id into stf;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (offu, 'staff', 'QZ Office P', s, stf);
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s, 'QZP-1', 'QZ P One', '2006-01-01', 'active') returning id into st1;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s, 'QZP-2', 'QZ P Two', '2006-02-01', 'active') returning id into st2;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (s, st1, y, sa, 1, 'active'), (s, st2, y, sa, 2, 'active');
  insert into public.profile (id, role, full_name, school_id, student_id) values (stu, 'student', 'QZ P One', s, st1);
  perform pg_temp.pump(acc);
  if not exists (select 1 from fin.payer where org_id = o and campus_student_id = st1) then raise exception 'FAIL payer sync'; end if;
  -- before the switch: no Finance areas for the office
  perform pg_temp.as_user(offu);
  if public.fin_my_access() is not null then raise exception 'FAIL Finance areas at a school still on CampusTwin'; end if;
  perform pg_temp.su();
  insert into fees.cutover (school_id, source, org_id, switched_at) values (s, 'fin', o, now());
  perform pg_temp.as_user(offu);
  j := public.fin_my_access();
  if j is null or (j ->> 'org')::uuid <> o or not (j -> 'areas') ? 'fees' or (j -> 'areas') ? 'gateway' then raise exception 'FAIL Finance areas of the cashier: %', j; end if;

  -- the opening-balance import by the office (ct_import runs as the office person; Finance is reached through 0867's function)
  r := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 1, 'admission_no', 'QZP-1', 'amount', '1500', 'due_date', '', 'note', 'QZ opening')), true);
  perform pg_temp.su();
  if (r ->> 'failed')::int <> 0 or not exists (select 1 from fin.fee_demand d join fin.payer p on p.id = d.payer_id
                                                 where p.campus_student_id = st1 and d.source_ref = 'opening:' || p.id and d.net = 1500 and d.ct_kind = 'opening') then
    raise exception 'FAIL opening import (fin): %', r;
  end if;
  perform pg_temp.as_user(offu);
  r := public.ct_import('opening_balances', jsonb_build_array(jsonb_build_object('line', 1, 'admission_no', 'QZP-1', 'amount', '1600', 'due_date', '', 'note', 'QZ')), false);
  perform pg_temp.su();
  if (r ->> 'failed')::int <> 1 then raise exception 'FAIL a changed opening balance was not refused: %', r; end if;
  -- a revaluation fee bills in Finance; withdrawing it cancels the bill
  insert into acad.course (school_id, code, name, credits, kind) values (s, 'QZP1', 'QZ P Course', 3, 'elective') returning id into co;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, published_at)
  values (s, sem, st1, co, 1, 3, 'B', 6, true, now()) returning id into cr;
  perform pg_temp.as_user(stu);
  rq := public.request_revaluation(cr, 'revaluation');
  perform pg_temp.su();
  select invoice_id into b from exam.reval_request where id = rq;
  select * into dm from fin.fee_demand where ct_bill_id = b;
  if b is null or exists (select 1 from fees.fee_invoice where id = b) or dm.net <> 300 or dm.ct_kind <> 'revaluation' or dm.source_ref <> 'ct.reval:' || rq then
    raise exception 'FAIL revaluation fee (fin): %', to_jsonb(dm);
  end if;
  perform pg_temp.as_user(stu);
  perform public.withdraw_revaluation(rq);
  perform pg_temp.su();
  if public.ct_bill_state(b) <> 'cancelled' then raise exception 'FAIL withdrawn revaluation bill'; end if;
  -- a campus scholarship credit on a cut-over campus waives the Finance demand behind the CampusTwin bill id
  b := public.ct_raise_bill(st2, 'transcript', 'transcript', 800, 'QZ P transcript', v_today + 5, 'qz.0867:p:1', sa, y, s);
  insert into fin.scholarship_scheme (org_id, name, kind, fy, amount_kind, amount, status) values (o, 'QZ P Scheme', 'merit', fin.fy(v_today), 'amount', 5000, 'open') returning id into schm;
  insert into fin.scholarship_application (org_id, scheme_id, campus_school_id, campus_student_id, applicant_name, admission_no, status, awarded)
  values (o, schm, s, st2, 'QZ P Two', 'QZP-2', 'approved', 1000) returning id into app;
  perform pg_temp.as_user(acct);
  perform fin.scholarship_disburse(o, app, 'fee_credit', 300, b, null, null, null, 'QZ');
  perform pg_temp.su();
  if (select waived from fin.fee_demand where ct_bill_id = b) <> 300 or not exists (select 1 from fin.scholarship_disbursement x where x.application_id = app and x.demand_id is not null) then
    raise exception 'FAIL scholarship campus branch';
  end if;
  -- the dashboards' collections come from Finance
  perform pg_temp.as_user(offu);
  perform fin.collect_fee(o, (select id from fin.payer where org_id = o and campus_student_id = st2), 500, 'cash',
                          p_lines => (select array_agg(l.id) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.ct_bill_id = b));
  perform pg_temp.su();
  j := acad.mgmt_summary(array[s]);
  if (j ->> 'collected_month')::numeric <> 500 or (j -> 'fees' ->> 'collected_year')::numeric <> 500 then raise exception 'FAIL management summary from Finance: %', j; end if;
  -- a student who died: the open Finance bills are waived (cancelled when nothing was paid)
  if not exists (select 1 from fin.fee_demand d join fin.payer p on p.id = d.payer_id where p.campus_student_id = st1 and d.status = 'open') then
    raise exception 'FAIL no open bill to waive';
  end if;
  update public.student set status = 'deceased' where id = st1;
  insert into public.student_exit (school_id, student_id, kind, from_status, to_status, on_date) values (s, st1, 'left', 'active', 'deceased', v_today);
  if exists (select 1 from fin.fee_demand d join fin.payer p on p.id = d.payer_id where p.campus_student_id = st1 and d.status = 'open') then
    raise exception 'FAIL deceased student''s Finance bills still open: %', (select jsonb_agg(jsonb_build_array(d.ct_bill_id, d.net, d.paid, d.status)) from fin.fee_demand d
                                                                              join fin.payer p on p.id = d.payer_id where p.campus_student_id = st1);
  end if;
  -- the other school stays on CampusTwin and is not touched
  if fees.school_source(s9) <> 'ct' or exists (select 1 from fin.fee_ct_run where school_id = s9) then raise exception 'FAIL another school changed'; end if;
  -- the import refuses a school already on Finance without a run, and an unknown school
  t := pg_temp.try(format('select fin.fee_ct_import(%s)', s));
  if t not like '%already keeps its fees in Eternity Finance%' then raise exception 'FAIL import of a cut-over school: %', t; end if;
  t := pg_temp.try('select fin.fee_ct_import(-1)');
  if t not like '%Unknown school%' then raise exception 'FAIL import of an unknown school: %', t; end if;
  perform pg_temp.su();
end $$;

do $$
begin
  perform pg_temp.flow('B');
  perform pg_temp.flow('N');
  perform pg_temp.flow('L');
  perform pg_temp.p4();
  raise notice 'test-0867: all checks passed';
end $$;
