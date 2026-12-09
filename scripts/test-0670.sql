-- Self-test for 0670 (fees handoff: cancel / bounce as reversals, credit moves post nothing, cheques in hand and clearing,
-- deposit heads to a liability, online application fees, purchase bills default to draft). Rolled back; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); cu text; s1 bigint; a1 uuid; f uuid := gen_random_uuid();
  y1 bigint; st bigint; h1 bigint; hd bigint; i1 bigint; i2 bigint; p1 bigint; p2 bigint; p3 bigint; n int; v bigint; v_acc bigint; cls bigint; enq bigint; gw bigint; ord bigint;
  v_net numeric;
begin
  -- 0874 switched Basic auto-provisioning on; this link test is not about Basic, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0670@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0670', 'sample-qa-0670', true) returning id into s1;
  a1 := core.account_of_school(s1);
  insert into core.subscription (org_id, product_code, status)
  select s.org_id, 'campustwin', 'active' from public.school s where s.id = s1
     and not exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f, 'QA 0670 Books', a1);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, u, 'owner', 'active');
  perform set_config('request.jwt.claims', cu, true); perform fin.setup(f, '29', null);
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'campustwin_finance_fees', true);
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QA year', current_date - 200, current_date + 200, true) returning id into y1;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-670-1', 'QA Pupil') returning id into st;
  insert into fees.fee_head (school_id, name) values (s1, 'QA Tuition') returning id into h1;
  insert into fees.fee_head (school_id, name, is_deposit) values (s1, 'QA Caution money', true) returning id into hd;

  -- deposit head: billed to Refundable deposits (2160, liability), not income
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st, y1, 'QA Term', 0, current_date + 30) returning id into i1;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i1, h1, 6000, 'charge'), (s1, i1, hd, 2000, 'charge');
  perform core.link_dispatch(200);
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'fee_invoice' and l.source_id = i1::text and l.part like 'inv:%';
  if v is null then raise exception 'FAIL: invoice not billed'; end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code = '2160' and a.root_type = 'liability') <> 2000 then
    raise exception 'FAIL: deposit not on the liability';
  end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code = '4100') <> 6000 then raise exception 'FAIL: tuition income'; end if;

  -- cheque received (not cleared): cheques in hand; then cleared: moved to the bank
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, kind, cheque_status, reference) values (s1, i1, 3000, 'cheque', current_date, 'payment', 'received', 'CHQ 1') returning id into p1;
  perform core.link_dispatch(200);
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'fee_payment' and l.source_id = p1::text and l.part = 'receipt';
  if (select a.code from fin.voucher x join fin.account a on a.id = x.cash_account_id where x.id = v) <> '1125' then raise exception 'FAIL: cheque not in hand'; end if;
  update fees.fee_payment set cheque_status = 'cleared', cleared_on = current_date where id = p1;
  perform core.link_dispatch(200);
  if not exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'fee_payment' and source_id = p1::text and part = 'cleared') then
    raise exception 'FAIL: clearing not posted %', (select last_error from core.link_event where kind = 'fee.cheque_cleared' and account_id = a1);
  end if;
  select coalesce(sum(g.debit - g.credit), 0) into v_net from fin.gl_entry g join fin.account a on a.id = g.account_id
   where g.org_id = f and a.code = '1125';
  if v_net <> 0 then raise exception 'FAIL: cheques in hand not cleared to zero (%)', v_net; end if;

  -- the cleared cheque bounces later: receipt and clearing both reversed (net nothing in bank, receivable back)
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, kind, is_refund, reversal_of, status) values (s1, i1, 3000, 'cheque', current_date, 'bounce', true, p1, 'valid') returning id into p2;
  perform core.link_dispatch(200);
  if (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'fee_payment' and source_id = p1::text and part like 'rev:%') <> 2 then
    raise exception 'FAIL: bounce did not reverse receipt and clearing';
  end if;
  if exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'fee_payment' and source_id = p2::text) then raise exception 'FAIL: bounce posted as a refund'; end if;
  if (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = f and a.code in ('1121', '1125')) <> 0 then
    raise exception 'FAIL: bank not back to zero';
  end if;

  -- cash receipt cancelled: reversed
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, kind) values (s1, i1, 500, 'cash', current_date, 'payment') returning id into p3;
  perform core.link_dispatch(200);
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, kind, is_refund, reversal_of) values (s1, i1, 500, 'cash', current_date, 'cancel', true, p3);
  perform core.link_dispatch(200);
  if not exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'fee_payment' and source_id = p3::text and part = 'rev:receipt') then raise exception 'FAIL: cancel not reversed'; end if;

  -- credit moved between two bills: nothing posted
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st, y1, 'QA Term 2', 0, current_date + 60) returning id into i2;
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, kind, is_refund) values (s1, i1, 100, 'credit', current_date, 'credit_out', true), (s1, i2, 100, 'credit', current_date, 'credit_in', false);
  select count(*) into n from core.link_fin_voucher where org_id = f and source_kind = 'fee_payment';
  perform core.link_dispatch(200);
  if (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'fee_payment') <> n then raise exception 'FAIL: credit move posted'; end if;

  -- online application fee (live gateway): posted once; a test gateway is not
  select id into cls from public.class where school_id = s1 limit 1;
  if cls is null then insert into public.class (school_id, name, level, stage) values (s1, 'QA 1', 1, 'foundational') returning id into cls; end if;
  insert into public.admission_enquiry (school_id, academic_year_id, child_name, class_id, guardian_name, phone) values (s1, y1, 'QA Applicant', cls, 'QA Parent', '9000000670') returning id into enq;
  insert into fees.payment_gateway (school_id, provider, label, mode, active) values (s1, 'razorpay', 'QA', 'live', true) returning id into gw;
  insert into fees.payment_order (school_id, gateway_id, provider, mode, amount, enquiry_id, payer_name, status) values (s1, gw, 'razorpay', 'live', 750, enq, 'QA Parent', 'pending') returning id into ord;
  update fees.payment_order set status = 'paid', credited_amount = 750, paid_at = now() where id = ord;
  perform core.link_dispatch(200);
  if (select amount from core.link_fin_voucher where org_id = f and source_kind = 'application_fee' and source_id = ord::text) <> 750 then
    raise exception 'FAIL: application fee %', (select last_error from core.link_event where kind = 'fee.application_paid' and account_id = a1);
  end if;
  update fees.payment_gateway set mode = 'test' where id = gw;
  insert into fees.payment_order (school_id, gateway_id, provider, mode, amount, enquiry_id, payer_name, status) values (s1, gw, 'razorpay', 'test', 10, enq, 'QA Parent', 'pending') returning id into ord;
  update fees.payment_order set status = 'paid', credited_amount = 10 where id = ord;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'application_fee' and source_id = ord::text) then raise exception 'FAIL: test gateway posted'; end if;

  if (select default_settings ->> 'bills' from core.link_def where key = 'ops_finance_purchases') <> 'draft' then raise exception 'FAIL: purchase default'; end if;
  if exists (select 1 from core.link_event where account_id = a1 and status = 'dead') then raise exception 'FAIL: dead events'; end if;
  if has_function_privilege('authenticated', 'fin.link_fee_cheque_cleared(core.link_event)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0670 OK';
end $$;
