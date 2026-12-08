-- Self-test for 0865 (CampusTwin's family / principal fee reads and the online payment functions behind fees.school_source).
-- Rolled-back dry run; raises on failure. Builds its own data: a sample school with Finance Basic (books off), two families (one with two
-- children), a student login, a principal, and a family of another school.
--   On 'ct' (no cut-over row): the family functions give exactly what the old reads gave (bills with their lines, payments, the parent's
--   home figures, the latest receipt, the tuition certificate, the principal's counts, the payment availability); a CampusTwin order
--   is made, read and completed through the same public functions; letters are CampusTwin's.
--   app.owns_student isolation: another family, another school's parent and a student reading a sibling are refused everywhere.
--   On 'fin' (cut over): the same functions give Finance's demands (bill id = ct_bill_id from CampusTwin's invoice ids), receipts,
--   home figures, certificate, counts and year totals in the same shape; letters are Finance's; an order made before the switch still
--   completes where it lives; a fee order through the test gateway completes into a Finance receipt; ref, log, pending, fail, refund,
--   gateway keys; application fees mark the enquiry paid only when Finance records them, a fee paid at the office meanwhile is kept for
--   refund, a short payment leaves the enquiry alone, a refund makes it unpaid again. Finance's Razorpay webhook secret: made once,
--   in the vault only, a new one on request, the owner or a Finance Head only.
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
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$
  select string_agg(k, ',' order by k) from jsonb_object_keys(j) k
$$;

do $$
declare
  own uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); par1 uuid := gen_random_uuid(); par2 uuid := gen_random_uuid();
  stu1 uuid := gen_random_uuid(); prin uuid := gen_random_uuid(); par9 uuid := gen_random_uuid();
  s1 bigint; s9 bigint; o uuid; acc uuid; y bigint; y9 bigint; c bigint; sa bigint; st1 bigint; st1b bigint; st2 bigint; st9 bigint; g1 bigint; g2 bigint; g9 bigint;
  pr bigint; p1 bigint; p2 bigint; h bigint; i1 bigint; i2 bigint; i3 bigint; i4 bigint; pay1 bigint; gw bigint;
  hf bigint; df1 bigint; df2 bigint; df3 bigint; b1 bigint; b2 bigint; rc bigint; g bigint; g2r bigint; gp bigint;
  j jsonb; j2 jsonb; r text; x numeric; n int; v text; v2 text; rec record; d0 date;
  k_bill text; k_pay text; pid_ct text; pid text; pid2 text; pid3 text; pida text; pidb text; pidc text;
  e1 bigint; e2 bigint; e3 bigint; t1 text; t2 text; t3 text;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0865-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, acct, par1, par2, stu1, prin, par9]) with ordinality t(u, i);

  -- the kept CampusTwin functions and the switch
  if to_regprocedure('fees.complete_payment_order_ct(text, text, numeric, text, timestamptz, text, numeric)') is null
     or to_regprocedure('fees.create_payment_order_ct(bigint)') is null or to_regprocedure('fees.fee_year_totals_ct(bigint)') is null then
    raise exception 'FAIL the CampusTwin functions were not kept';
  end if;
  if has_function_privilege('authenticated', 'fees.complete_payment_order_ct(text, text, numeric, text, timestamptz, text, numeric)', 'execute')
     or has_function_privilege('authenticated', 'fees.create_payment_order_ct(bigint)', 'execute')
     or has_function_privilege('anon', 'public.my_fee_ledger(bigint)', 'execute')
     or has_function_privilege('authenticated', 'public.complete_payment_order(text, text, numeric, text, timestamptz, text, numeric)', 'execute')
     or not has_function_privilege('anon', 'public.create_application_payment(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.create_payment_order(bigint)', 'execute')
     or not has_function_privilege('service_role', 'public.payment_order_for_gateway(text)', 'execute') then
    raise exception 'FAIL grants';
  end if;
  if has_table_privilege('authenticated', 'fees.cutover', 'select') then raise exception 'FAIL the switch is readable by people'; end if;

  -- ===================================================================================== a sample school with Finance Basic
  update core.fin_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0865', 'sample-qa-0865', true) returning id into s1;
  update core.fin_basic_config set auto_provision = false where id;
  select org_id into o from public.school where id = s1;
  acc := core.account_of_org(o);
  if not core.fin_is_basic(o) then raise exception 'FAIL no Finance Basic'; end if;
  insert into core.membership (org_id, user_id, role, status) values (o, own, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o, acct, 'accountant') on conflict do nothing;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QZ 0865', current_date - 100, current_date + 250, true) returning id into y;
  insert into public.class (school_id, name, level, stage) values (s1, 'QZ 7', 93, 'middle') returning id into c;
  insert into public.section (school_id, class_id, name) values (s1, c, 'A') returning id into sa;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QZ865-1', 'QZ Elder', '2013-01-01', 'active') returning id into st1;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QZ865-2', 'QZ Younger', '2015-01-01', 'active') returning id into st1b;
  insert into public.student (school_id, admission_no, full_name, dob, status) values (s1, 'QZ865-3', 'QZ Other', '2014-01-01', 'active') returning id into st2;
  insert into public.guardian (school_id, full_name, phone, email) values (s1, 'QZ Parent', '9000000865', 'parent@qa-0865.test') returning id into g1;
  insert into public.guardian (school_id, full_name, phone, email) values (s1, 'QZ Other Parent', '9000000866', 'other@qa-0865.test') returning id into g2;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (s1, g1, st1, true), (s1, g1, st1b, true), (s1, g2, st2, true);
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values
    (s1, st1, y, sa, 1, 'active'), (s1, st1b, y, sa, 2, 'active'), (s1, st2, y, sa, 3, 'active');
  insert into public.staff (school_id, full_name, email, role) values (s1, 'QZ Principal', 'principal@qa-0865.test', 'principal') returning id into pr;
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (par1, 'guardian', 'QZ Parent', s1, g1), (par2, 'guardian', 'QZ Other Parent', s1, g2);
  insert into public.profile (id, role, full_name, school_id, student_id) values (stu1, 'student', 'QZ Elder', s1, st1);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (prin, 'staff', 'QZ Principal', s1, pr);
  -- another school's family
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0865 Other', 'sample-qa-0865-other', true) returning id into s9;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s9, 'QZ 0865', current_date - 100, current_date + 250, true) returning id into y9;
  insert into public.student (school_id, admission_no, full_name, status) values (s9, 'QZ865-9', 'QZ Far', 'active') returning id into st9;
  insert into public.guardian (school_id, full_name, phone) values (s9, 'QZ Far Parent', '9000000869') returning id into g9;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (s9, g9, st9, true);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (par9, 'guardian', 'QZ Far Parent', s9, g9);
  n := pg_temp.pump(acc);
  select id into p1 from fin.payer where org_id = o and campus_student_id = st1;
  select id into p2 from fin.payer where org_id = o and campus_student_id = st2;
  if p1 is null or p2 is null then raise exception 'FAIL payers not made'; end if;

  -- ===================================================================================== 'ct': CampusTwin's own fees, read as before
  if fees.school_source(s1) <> 'ct' then raise exception 'FAIL a school without a cut-over is not on CampusTwin'; end if;
  insert into fees.fee_head (school_id, name) values (s1, 'QZ Tuition') returning id into h;
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s1, st1, sa, y, 'QZ Term 1', 0, current_date - 10) returning id into i1;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i1, h, 6000, 'charge');
  insert into fees.fee_invoice_line (school_id, invoice_id, amount, kind, label) values (s1, i1, 500, 'concession', 'QZ Sibling');
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s1, st1, sa, y, 'QZ Term 2', 0, current_date + 20) returning id into i2;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i2, h, 4000, 'charge');
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s1, st2, sa, y, 'QZ Other Term', 0, current_date - 3) returning id into i3;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i3, h, 3000, 'charge');
  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date) values (s1, st1, sa, y, 'QZ Cancelled', 0, current_date + 5) returning id into i4;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i4, h, 100, 'charge');
  update fees.fee_invoice set status = 'cancelled' where id = i4;
  insert into fees.fee_payment (school_id, invoice_id, amount, paid_on, mode) values (s1, i1, 2000, current_date, 'cash') returning id into pay1;

  perform pg_temp.as_user(par1);
  j := public.my_fee_ledger(st1);
  if j ->> 'source' <> 'ct' then raise exception 'FAIL source: %', j ->> 'source'; end if;
  -- the bills: the same rows, order and figures as fees.fee_invoice (cancelled ones too; the page leaves them out)
  if (select jsonb_agg(e - 'lines' order by ord) from jsonb_array_elements(j -> 'invoices') with ordinality t(e, ord))
     is distinct from (select jsonb_agg(jsonb_build_object('id', i.id, 'student_id', i.student_id, 'title', i.title, 'amount', i.amount, 'paid', i.paid_amount,
                                                           'due_date', i.due_date, 'status', i.status) order by i.due_date desc, i.id desc)
                         from fees.fee_invoice i where i.student_id = st1) then
    raise exception 'FAIL ct bills differ: %', j -> 'invoices';
  end if;
  j2 := (select e -> 'lines' from jsonb_array_elements(j -> 'invoices') e where (e ->> 'id')::bigint = i1);
  if j2 <> '[{"name": "QZ Tuition", "amount": 6000}, {"name": "Concession: QZ Sibling", "amount": -500}]'::jsonb then
    raise exception 'FAIL ct bill lines: %', j2;
  end if;
  -- the payments: every payment row of the student, newest first, with the bill's title and the receipt number
  if (select jsonb_agg(jsonb_build_array(e ->> 'id', e ->> 'receipt_no', e ->> 'amount', e ->> 'invoice_title', e ->> 'kind', e ->> 'status') order by ord)
        from jsonb_array_elements(j -> 'payments') with ordinality t(e, ord))
     is distinct from (select jsonb_agg(jsonb_build_array(p.id::text, p.receipt_no, p.amount::text, i.title, coalesce(p.kind, 'payment'), coalesce(p.status, 'valid'))
                                        order by p.paid_on desc, p.id desc)
                         from fees.fee_payment p join fees.fee_invoice i on i.id = p.invoice_id where p.student_id = st1) then
    raise exception 'FAIL ct payments differ: %', j -> 'payments';
  end if;
  if (j -> 'payments' -> 0 ->> 'class_label') <> 'QZ 7-A' or (j -> 'payments' -> 0 ->> 'student_name') <> 'QZ Elder' then raise exception 'FAIL ct receipt names: %', j -> 'payments' -> 0; end if;
  k_bill := pg_temp.keys(j -> 'invoices' -> 0); k_pay := pg_temp.keys(j -> 'payments' -> 0);
  -- the parent's home: guardian_home's fee figures are the old ones
  x := (select sum(i.amount - i.paid_amount) from fees.fee_invoice i where i.student_id = st1 and i.status in ('due', 'part'));
  j2 := public.guardian_home();
  if (select (e ->> 'fee_due')::numeric from jsonb_array_elements(j2) e where (e ->> 'id')::bigint = st1) <> x
     or (select (e ->> 'fee_next')::date from jsonb_array_elements(j2) e where (e ->> 'id')::bigint = st1) <> current_date - 10
     or (select (e ->> 'fee_due')::numeric from jsonb_array_elements(j2) e where (e ->> 'id')::bigint = st1b) <> 0 then
    raise exception 'FAIL guardian_home fee part: %', j2;
  end if;
  -- several children: only the family's own; the latest receipt is the newest payment
  j2 := public.my_fee_summary(array[st1, st1b, st2]);
  if jsonb_array_length(j2) <> 2 or exists (select 1 from jsonb_array_elements(j2) e where (e ->> 'student_id')::bigint = st2) then raise exception 'FAIL summary children: %', j2; end if;
  if (select (e ->> 'due')::numeric from jsonb_array_elements(j2) e where (e ->> 'student_id')::bigint = st1) <> x
     or (select e -> 'latest_receipt' ->> 'receipt_no' from jsonb_array_elements(j2) e where (e ->> 'student_id')::bigint = st1) <> (select receipt_no from fees.fee_payment where id = pay1)
     or (select e -> 'latest_receipt' from jsonb_array_elements(j2) e where (e ->> 'student_id')::bigint = st1b) <> 'null'::jsonb then
    raise exception 'FAIL summary figures: %', j2;
  end if;
  if (public.my_fee_receipt(pay1) ->> 'receipt_no') <> (select receipt_no from fees.fee_payment where id = pay1) then raise exception 'FAIL my_fee_receipt (ct)'; end if;
  -- the tuition certificate: the old tuition_paid figures, the parents' names
  d0 := make_date(extract(year from current_date)::int - case when extract(month from current_date) < 4 then 1 else 0 end, 4, 1);
  j2 := public.my_tuition_certificate(st1, extract(year from d0)::int);
  if (j2 ->> 'paid')::numeric <> (select t.paid from public.tuition_paid(st1, d0) t) or (j2 ->> 'tuition')::numeric <> (select t.tuition from public.tuition_paid(st1, d0) t)
     or j2 -> 'parents' <> '["QZ Parent"]'::jsonb or j2 ->> 'admission_no' <> 'QZ865-1' then
    raise exception 'FAIL tuition certificate (ct): %', j2;
  end if;
  -- online payment: none yet
  if exists (select 1 from public.online_payment_available()) then raise exception 'FAIL online payment without a gateway'; end if;

  -- isolation: another family, another school, a student and a sibling
  perform pg_temp.as_user(par2);
  r := pg_temp.try(format('select public.my_fee_ledger(%s)', st1));
  if r not like '%could not be found%' then raise exception 'FAIL another family read the ledger: %', r; end if;
  r := pg_temp.try(format('select public.my_fee_receipt(%s)', pay1));
  if r not like '%could not be found%' then raise exception 'FAIL another family read a receipt: %', r; end if;
  r := pg_temp.try(format('select public.my_tuition_certificate(%s, 2026)', st1));
  if r not like '%could not be found%' then raise exception 'FAIL another family read the certificate: %', r; end if;
  if jsonb_array_length(public.my_fee_summary(array[st1, st1b])) <> 0 then raise exception 'FAIL another family got a summary'; end if;
  perform pg_temp.as_user(par9);
  r := pg_temp.try(format('select public.my_fee_ledger(%s)', st1));
  if r not like '%could not be found%' then raise exception 'FAIL another school''s parent read the ledger: %', r; end if;
  perform pg_temp.as_user(stu1);
  if (public.my_fee_ledger(st1) ->> 'source') <> 'ct' then raise exception 'FAIL the student reads their own fees'; end if;
  r := pg_temp.try(format('select public.my_fee_ledger(%s)', st1b));
  if r not like '%could not be found%' then raise exception 'FAIL a student read a sibling''s fees: %', r; end if;

  -- the principal's card: the old counts
  perform pg_temp.as_user(prin);
  if (select jsonb_agg(to_jsonb(t)) from public.fee_defaulter_counts() t) is distinct from (select jsonb_agg(to_jsonb(t)) from fees.fee_defaulter_counts_ct() t)
     or not exists (select 1 from public.fee_defaulter_counts() t where t.class_name = 'QZ 7' and t.students = 2) then
    raise exception 'FAIL principal counts (ct): %', (select jsonb_agg(to_jsonb(t)) from public.fee_defaulter_counts() t);
  end if;
  if (select to_jsonb(t) from public.fee_year_totals(y) t) is distinct from (select to_jsonb(t) from fees.fee_year_totals_ct(y) t) then raise exception 'FAIL year totals (ct)'; end if;

  -- a CampusTwin order through the same public functions (the test gateway of a sample school)
  insert into fees.payment_gateway (school_id, provider, label, mode, active) values (s1, 'test', 'QZ test', 'test', true) returning id into gw;
  perform pg_temp.as_user(par1);
  if (select provider from public.online_payment_available()) <> 'test' then raise exception 'FAIL online payment (ct)'; end if;
  select order_public_id into pid_ct from public.create_payment_order(i2);
  if not exists (select 1 from fees.payment_order where public_id = pid_ct) or exists (select 1 from fin.fee_pay_order where public_id = pid_ct) then raise exception 'FAIL ct order not in fees'; end if;
  if (select status from public.payment_order_status(pid_ct)) <> 'created' then raise exception 'FAIL ct order status for the payer'; end if;
  perform pg_temp.as_user(par2);
  if exists (select 1 from public.payment_order_status(pid_ct)) then raise exception 'FAIL another family saw the order'; end if;
  perform pg_temp.su();
  if (select school_id from public.payment_order_for_gateway(pid_ct)) <> s1 then raise exception 'FAIL ct order for the gateway'; end if;

  -- letters on CampusTwin (a college)
  update public.school set institution_type = 'college' where id = s1;
  perform pg_temp.as_user(par1);
  n := public.request_fee_letter(st1, 'visa', 'QZ Embassy');
  if not exists (select 1 from fees.fee_letter_request where id = n and student_id = st1 and status = 'pending') then raise exception 'FAIL ct letter request'; end if;
  r := pg_temp.try(format('select public.request_fee_letter(%s, ''employer'')', st1));
  if r not like '%already with the office%' then raise exception 'FAIL second ct letter: %', r; end if;
  r := pg_temp.try(format('select public.request_fee_letter(%s, ''education_loan'')', st1b));
  if r not like '%bank or loan company%' then raise exception 'FAIL loan letter without a bank: %', r; end if;
  if (public.my_fee_letters(st1) -> 0 ->> 'id')::bigint <> n or (public.my_fee_letters(st1) -> 0 ->> 'status') <> 'pending' then raise exception 'FAIL ct letters list'; end if;
  perform pg_temp.as_user(par2);
  r := pg_temp.try(format('select public.request_fee_letter(%s, ''visa'')', st1));
  if r not like '%only for yourself%' then raise exception 'FAIL another family asked for a letter: %', r; end if;

  -- ===================================================================================== cut over: 'fin'
  perform pg_temp.su();
  insert into fees.cutover (school_id, source, org_id, switched_at) values (s1, 'fin', o, now());
  if fees.school_source(s1) <> 'fin' or fees.school_source(s9) <> 'ct' then raise exception 'FAIL the switch'; end if;
  perform pg_temp.as_user(acct);
  insert into fin.fee_head (org_id, name, kind, is_tuition) values (o, 'QZ Fin Tuition', 'fee', true) returning id into hf;
  df1 := fin.add_charge(o, p1, hf, 7000, 'QZ Fin Term 1', fin.today() - 5);
  df2 := fin.add_charge(o, p1, hf, 3000, 'QZ Fin Term 2', fin.today() + 30);
  df3 := fin.add_charge(o, p2, hf, 2500, 'QZ Fin Other', fin.today() + 10);
  select ct_bill_id into b1 from fin.fee_demand where id = df1;
  select ct_bill_id into b2 from fin.fee_demand where id = df2;
  if b1 is null or b2 is null or b1 = b2 or exists (select 1 from fees.fee_invoice where id in (b1, b2)) then raise exception 'FAIL bill ids from CampusTwin''s sequence: % %', b1, b2; end if;
  rc := fin.collect_fee(o, p1, 2000, 'cash');

  perform pg_temp.as_user(par1);
  j := public.my_fee_ledger(st1);
  if j ->> 'source' <> 'fin' or jsonb_array_length(j -> 'invoices') <> 2 then raise exception 'FAIL fin ledger: %', j; end if;
  if pg_temp.keys(j -> 'invoices' -> 0) <> k_bill or pg_temp.keys(j -> 'payments' -> 0) <> k_pay then
    raise exception 'FAIL fin shape differs: % / % vs % / %', pg_temp.keys(j -> 'invoices' -> 0), pg_temp.keys(j -> 'payments' -> 0), k_bill, k_pay;
  end if;
  if (j -> 'invoices' -> 0 ->> 'id')::bigint <> b2 or (j -> 'invoices' -> 1 ->> 'id')::bigint <> b1 or (j -> 'invoices' -> 1 ->> 'status') <> 'part'
     or (j -> 'invoices' -> 1 ->> 'paid')::numeric <> 2000 or (j -> 'invoices' -> 1 ->> 'amount')::numeric <> 7000 or (j -> 'invoices' -> 0 ->> 'status') <> 'due'
     or (j -> 'invoices' -> 1 -> 'lines' -> 0 ->> 'name') <> 'QZ Fin Tuition' then
    raise exception 'FAIL fin bills: %', j -> 'invoices';
  end if;
  if jsonb_array_length(j -> 'payments') <> 1 or (j -> 'payments' -> 0 ->> 'receipt_no') <> (select number from fin.fee_receipt where id = rc)
     or (j -> 'payments' -> 0 ->> 'mode') <> 'cash' or (j -> 'payments' -> 0 ->> 'invoice_id')::bigint <> b1 or (j -> 'payments' -> 0 ->> 'invoice_title') <> 'QZ Fin Term 1' then
    raise exception 'FAIL fin payments: %', j -> 'payments';
  end if;
  if exists (select 1 from jsonb_array_elements(j -> 'invoices') e where (e ->> 'id')::bigint in (i1, i2)) then raise exception 'FAIL CampusTwin bills shown after the cut-over'; end if;
  j2 := public.guardian_home();
  if (select (e ->> 'fee_due')::numeric from jsonb_array_elements(j2) e where (e ->> 'id')::bigint = st1) <> 8000
     or (select (e ->> 'fee_next')::date from jsonb_array_elements(j2) e where (e ->> 'id')::bigint = st1) <> fin.today() - 5 then
    raise exception 'FAIL guardian_home (fin): %', j2;
  end if;
  j2 := public.my_fee_summary(array[st1, st1b, st2]);
  if jsonb_array_length(j2) <> 2 or (select (e ->> 'due')::numeric from jsonb_array_elements(j2) e where (e ->> 'student_id')::bigint = st1) <> 8000
     or (select e -> 'latest_receipt' ->> 'receipt_no' from jsonb_array_elements(j2) e where (e ->> 'student_id')::bigint = st1) <> (select number from fin.fee_receipt where id = rc)
     or (select e ->> 'source' from jsonb_array_elements(j2) e where (e ->> 'student_id')::bigint = st1) <> 'fin' then
    raise exception 'FAIL summary (fin): %', j2;
  end if;
  if (public.my_fee_receipt(rc) ->> 'receipt_no') <> (select number from fin.fee_receipt where id = rc) then raise exception 'FAIL my_fee_receipt (fin)'; end if;
  j2 := public.my_tuition_certificate(st1, extract(year from fin.fy_start(fin.fy(fin.today())))::int);
  if (j2 ->> 'paid')::numeric <> 2000 or (j2 ->> 'tuition')::numeric <> 2000 then raise exception 'FAIL tuition certificate (fin): %', j2; end if;
  perform pg_temp.as_user(par2);
  r := pg_temp.try(format('select public.my_fee_ledger(%s)', st1));
  if r not like '%could not be found%' then raise exception 'FAIL another family read Finance fees: %', r; end if;
  r := pg_temp.try(format('select public.my_fee_receipt(%s)', rc));
  if r not like '%could not be found%' then raise exception 'FAIL another family read a Finance receipt: %', r; end if;
  if (public.my_fee_ledger(st2) -> 'invoices' -> 0 ->> 'title') <> 'QZ Fin Other' then raise exception 'FAIL the other family reads its own Finance bill'; end if;
  perform pg_temp.as_user(par9);
  r := pg_temp.try(format('select public.my_fee_receipt(%s)', rc));
  if r not like '%could not be found%' then raise exception 'FAIL another school read a Finance receipt: %', r; end if;

  -- the principal's card and the office-home totals from Finance
  perform pg_temp.as_user(prin);
  select * into rec from public.fee_defaulter_counts() t where t.class_name = 'QZ 7';
  if rec.students <> 1 or rec.due <> 5000 then raise exception 'FAIL principal counts (fin): %', (select jsonb_agg(to_jsonb(t)) from public.fee_defaulter_counts() t); end if;
  select * into rec from public.fee_year_totals(y);
  if rec.billed <> 12500 or rec.collected <> 2000 or rec.overdue <> 5000 or rec.due <> 5500 then raise exception 'FAIL year totals (fin): %', to_jsonb(rec); end if;
  perform pg_temp.as_user(par1);
  if exists (select 1 from public.fee_defaulter_counts()) or (select billed from public.fee_year_totals(y)) <> 0 then raise exception 'FAIL a parent saw school figures (fin)'; end if;

  -- letters from Finance; scholarship bill titles
  n := public.request_fee_letter(st1, 'employer', 'QZ Corp');
  if not exists (select 1 from fin.fee_letter_request where id = n and campus_student_id = st1 and by_family) then raise exception 'FAIL fin letter request'; end if;
  if jsonb_array_length(public.my_fee_letters(st1)) <> 1 or (public.my_fee_letters(st1) -> 0 ->> 'id')::bigint <> n then raise exception 'FAIL fin letters list: %', public.my_fee_letters(st1); end if;
  if fees.bill_title(s1, null, df1) <> 'QZ Fin Term 1' or fees.bill_title(s1, i1, null) <> 'QZ Term 1' or fees.bill_title(s9, null, df1) is not null then raise exception 'FAIL bill titles'; end if;
  if position('fees.bill_title(v_school' in pg_get_functiondef('public.scholarship_my(bigint)'::regprocedure)) = 0
     or position('fees.family_due(st.id)' in pg_get_functiondef('public.guardian_home()'::regprocedure)) = 0
     or position('fees.online_ready(e.school_id)' in pg_get_functiondef('public.applicant_status(text)'::regprocedure)) = 0 then
    raise exception 'FAIL patches';
  end if;

  -- ===================================================================================== payments on 'fin'
  -- an order made before the switch still lives (and completes) in CampusTwin
  perform pg_temp.su();
  if (select school_id from public.payment_order_for_gateway(pid_ct)) <> s1 then raise exception 'FAIL old order after the switch'; end if;
  select * into rec from public.complete_payment_order(pid_ct, 'test_qz_ct', 4000);
  if not rec.ok or not exists (select 1 from fees.fee_payment p join fees.payment_order po on po.fee_payment_id = p.id where po.public_id = pid_ct) then
    raise exception 'FAIL old CampusTwin order completed: %', to_jsonb(rec);
  end if;
  -- Finance's test gateway
  perform pg_temp.as_user(par1);
  if exists (select 1 from public.online_payment_available()) or fees.online_ready(s1) then raise exception 'FAIL CampusTwin''s gateway used after the switch'; end if;
  perform pg_temp.as_user(own);
  g := fin.fee_gw_add(o, 'test', 'test');
  perform fin.fee_gw_activate(o, g);
  perform pg_temp.as_user(par1);
  if (select provider from public.online_payment_available()) <> 'test' or not fees.online_ready(s1) then raise exception 'FAIL Finance gateway not offered'; end if;
  r := pg_temp.try(format('select * from public.create_payment_order(%s)', i2));
  if r not like '%could not be found%' then raise exception 'FAIL a CampusTwin bill paid after the switch: %', r; end if;
  select order_public_id into pid from public.create_payment_order(b2);
  if not exists (select 1 from fin.fee_pay_order where public_id = pid and payer_id = p1 and demand_ids = array[df2] and amount = 3000 and created_by = par1)
     or exists (select 1 from fees.payment_order where public_id = pid) then
    raise exception 'FAIL Finance order';
  end if;
  if (select status from public.payment_order_status(pid)) <> 'created' then raise exception 'FAIL Finance order status for the payer'; end if;
  perform pg_temp.as_user(par2);
  r := pg_temp.try(format('select * from public.create_payment_order(%s)', b2));
  if r not like '%could not be found%' then raise exception 'FAIL another family paid a bill: %', r; end if;
  if exists (select 1 from public.payment_order_status(pid)) then raise exception 'FAIL another family saw a Finance order'; end if;
  perform pg_temp.su();
  select * into rec from public.payment_order_for_gateway(pid);
  if rec.school_id <> s1 or rec.amount <> 3000 or rec.provider <> 'test' or rec.student_name <> 'QZ Elder' then raise exception 'FAIL Finance order for the gateway: %', to_jsonb(rec); end if;
  perform public.set_payment_order_ref(pid, 'qz_ref_1');
  perform public.payment_log(pid, 'qz_note', '{"x": 1}'::jsonb);
  if (select provider_order_id from fin.fee_pay_order where public_id = pid) <> 'qz_ref_1'
     or not exists (select 1 from fin.fee_pay_event e join fin.fee_pay_order x on x.id = e.order_id where x.public_id = pid and e.kind = 'qz_note') then
    raise exception 'FAIL ref / log';
  end if;
  select * into rec from public.complete_payment_order(pid, 'test_qz1', 3000, 'qz_ref_1', null, 'test');
  if not rec.ok or rec.receipt_no is null or (select status from fin.fee_demand where id = df2) <> 'paid'
     or (select r.mode from fin.fee_receipt r join fin.fee_pay_order x on x.receipt_id = r.id where x.public_id = pid) <> 'gateway' then
    raise exception 'FAIL Finance completion: %', to_jsonb(rec);
  end if;
  select * into rec from public.complete_payment_order(pid, 'test_qz1', 3000);
  if not rec.ok or rec.message <> 'Already recorded' then raise exception 'FAIL repeated completion: %', to_jsonb(rec); end if;
  if (select receipt_no from public.payment_order_status(pid)) is null or (select status from public.payment_order_status(pid)) <> 'paid' then raise exception 'FAIL paid status'; end if;
  select * into rec from public.refund_payment_order(pid, 100, 'qz-rf-1');
  if not rec.ok or (select refunded_amount from fin.fee_pay_order where public_id = pid) <> 100 then raise exception 'FAIL Finance refund: %', to_jsonb(rec); end if;
  perform pg_temp.as_user(par1);
  if (select e ->> 'mode' from jsonb_array_elements(public.my_fee_ledger(st1) -> 'payments') e where (e ->> 'invoice_id')::bigint = b2) <> 'online' then raise exception 'FAIL online receipt in the ledger'; end if;
  select order_public_id into pid2 from public.create_payment_order(b1);
  perform pg_temp.su();
  perform public.fail_payment_order(pid2, 'QZ cancelled');
  if (select status from fin.fee_pay_order where public_id = pid2) <> 'failed' then raise exception 'FAIL Finance fail'; end if;
  perform pg_temp.as_user(par1);
  select order_public_id into pid3 from public.create_payment_order(b1);
  perform pg_temp.su();
  perform public.mark_payment_pending(pid3, 'QZ waiting');
  if (select status from fin.fee_pay_order where public_id = pid3) <> 'pending' then raise exception 'FAIL Finance pending'; end if;
  if (select provider from public.payment_gateway_keys(g, s1)) is distinct from 'test' then raise exception 'FAIL gateway keys by source'; end if;

  -- application fees through Finance
  update public.school set application_fee = 500 where id = s1;
  insert into public.admission_enquiry (school_id, child_name, class_id, guardian_name, phone, source, status, academic_year_id)
  values (s1, 'QZ Applicant A', c, 'QZ Applicant Parent', '9000000871', 'online', 'applied', y) returning id, public_token into e1, t1;
  insert into public.admission_enquiry (school_id, child_name, class_id, guardian_name, phone, source, status, academic_year_id)
  values (s1, 'QZ Applicant B', c, 'QZ Applicant Parent', '9000000872', 'online', 'applied', y) returning id, public_token into e2, t2;
  insert into public.admission_enquiry (school_id, child_name, class_id, guardian_name, phone, source, status, academic_year_id)
  values (s1, 'QZ Applicant C', c, 'QZ Applicant Parent', '9000000873', 'online', 'applied', y) returning id, public_token into e3, t3;
  set local role anon;
  select order_public_id into pida from public.create_application_payment(t1);
  select order_public_id into pidb from public.create_application_payment(t2);
  select order_public_id into pidc from public.create_application_payment(t3);
  reset role;
  if not exists (select 1 from fin.fee_pay_order where public_id = pida and kind = 'application' and enquiry_id = e1 and amount = 500) then raise exception 'FAIL application order in Finance'; end if;
  if not (select online_payment from public.applicant_status(t1)) then raise exception 'FAIL applicant page: online payment'; end if;
  select * into rec from public.complete_payment_order(pida, 'test_qzA', 500);
  if rec.message <> 'Application fee recorded' or (select app_fee_paid_on from public.admission_enquiry where id = e1) is null
     or (select app_fee_ref from public.admission_enquiry where id = e1) not like 'TEST Online test_qzA%' or not (select fee_paid from public.applicant_status(t1)) then
    raise exception 'FAIL application fee recorded: %', to_jsonb(rec);
  end if;
  set local role anon;
  begin
    perform public.create_application_payment(t1);
    r := 'ok';
  exception when others then r := sqlerrm;
  end;
  reset role;
  if r not like '%already paid%' then raise exception 'FAIL application fee paid twice: %', r; end if;
  -- paid at the office meanwhile: kept for refund, the application untouched
  update public.admission_enquiry set app_fee_paid_on = current_date, app_fee_ref = 'QZ counter' where id = e2;
  select * into rec from public.complete_payment_order(pidb, 'test_qzB', 500);
  if rec.ok or rec.message <> 'Already paid: kept for refund' or (select status from fin.fee_pay_order where public_id = pidb) <> 'review'
     or (select app_fee_ref from public.admission_enquiry where id = e2) <> 'QZ counter' or exists (select 1 from fin.fee_applicant_receipt a join fin.fee_pay_order x on x.id = a.order_id where x.public_id = pidb) then
    raise exception 'FAIL application paid at the office: %', to_jsonb(rec);
  end if;
  -- Finance does not record it (less money): the application stays unpaid
  select * into rec from public.complete_payment_order(pidc, 'test_qzC', 100);
  if rec.ok or rec.message = 'Application fee recorded' or (select app_fee_paid_on from public.admission_enquiry where id = e3) is not null then
    raise exception 'FAIL short application payment touched the application: %', to_jsonb(rec);
  end if;
  -- a refund of the whole fee makes it unpaid again
  select * into rec from public.refund_payment_order(pida, 500, 'qzA-rf');
  if not rec.ok or (select app_fee_paid_on from public.admission_enquiry where id = e1) is not null
     or (select app_fee_ref from public.admission_enquiry where id = e1) not like '%(refund)' then
    raise exception 'FAIL application refund: %', to_jsonb(rec);
  end if;

  -- ===================================================================================== Finance's Razorpay webhook secret
  perform pg_temp.as_user(own);
  g2r := fin.fee_gw_add(o, 'razorpay', 'test');
  v := fin.fee_gw_webhook_secret(o, g2r);
  if v !~ '^[0-9a-f]{64}$' or (fin._gw_keys(g2r) ->> 'webhook_secret') <> v or (select hints ->> 'webhook_secret' from fin.gateway_setting where id = g2r) <> right(v, 4) then
    raise exception 'FAIL webhook secret made';
  end if;
  if fin.fee_gw_list(o)::text like '%' || v || '%' then raise exception 'FAIL webhook secret shown in the list'; end if;
  r := pg_temp.try(format('select fin.fee_gw_webhook_secret(%L, %s)', o, g2r));
  if r not like '%saved already%' then raise exception 'FAIL webhook secret replaced without asking: %', r; end if;
  v2 := fin.fee_gw_webhook_secret(o, g2r, true);
  if v2 = v or (fin._gw_keys(g2r) ->> 'webhook_secret') <> v2 then raise exception 'FAIL new webhook secret'; end if;
  gp := fin.fee_gw_add(o, 'payu', 'test');
  r := pg_temp.try(format('select fin.fee_gw_webhook_secret(%L, %s)', o, gp));
  if r not like '%Only Razorpay%' then raise exception 'FAIL webhook secret for another gateway: %', r; end if;
  perform pg_temp.as_user(acct);
  r := pg_temp.try(format('select fin.fee_gw_webhook_secret(%L, %s, true)', o, g2r));
  if r not like '%owner or a Finance Head%' then raise exception 'FAIL an accountant made a webhook secret: %', r; end if;

  perform pg_temp.su();
  raise notice 'test-0865: all checks passed';
end $$;
