-- Self-test for 0581 (CampusTwin fees -> Finance). Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); cu text; cv text; cx text;
  s1 bigint; s2 bigint; a1 uuid; a2 uuid; f uuid := gen_random_uuid(); f2 uuid := gen_random_uuid();
  y1 bigint; y2 bigint; st bigint; st2 bigint; h1 bigint; h2 bigint; i1 bigint; i2 bigint; i3 bigint; l_lab bigint; p1 bigint; n int; n2 int;
  recv bigint; v_pty bigint; e bigint; ev core.link_event; j jsonb; bal numeric; v_ok boolean;
begin
  -- 0874 switched Basic auto-provisioning on; this link test is not about Basic, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0581@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0581@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ux, 'other-0581@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  cv := jsonb_build_object('sub', uv, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  cx := jsonb_build_object('sub', ux, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;

  -- two campuses in two accounts, each with CampusTwin and Finance books
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0581 One', 'sample-qa-0581-one', true) returning id into s1;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0581 Two', 'sample-qa-0581-two', true) returning id into s2;
  if (select org_id from public.school where id = s1) is null then raise exception 'FAIL: school has no organisation'; end if;
  a1 := core.account_of_school(s1); a2 := core.account_of_school(s2);
  if a1 is null or a1 = a2 then raise exception 'FAIL: accounts % %', a1, a2; end if;
  insert into core.subscription (org_id, product_code, status)
  select s.org_id, 'campustwin', 'active' from public.school s where s.id in (s1, s2)
     and not exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f, 'QA 0581 Books', a1), (f2, 'QA 0581 Books Two', a2);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active'), (f2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, u, 'owner', 'active'), (f2, ux, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f, uv, 'viewer');
  perform set_config('request.jwt.claims', cu, true); perform fin.setup(f, '29', null);
  perform set_config('request.jwt.claims', cx, true); perform fin.setup(f2, '29', null);
  perform set_config('request.jwt.claims', '', true);
  select receivable_account into recv from fin.settings where org_id = f;

  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QA year', current_date - 200, current_date + 200, true) returning id into y1;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s2, 'QA year', current_date - 200, current_date + 200, true) returning id into y2;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-581-1', 'QA Pupil') returning id into st;
  insert into public.student (school_id, admission_no, full_name) values (s2, 'QA-581-2', 'QA Pupil Two') returning id into st2;
  insert into fees.fee_head (school_id, name) values (s1, 'QA Tuition') returning id into h1;
  insert into fees.fee_head (school_id, name) values (s1, 'QA Laboratory') returning id into h2;

  -- link off: CampusTwin works alone, nothing is stored
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st, y1, 'QA Term 0', 0, current_date + 10) returning id into i1;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i1, h1, 500, 'charge');
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on) values (s1, i1, 500, 'cash', current_date);
  if exists (select 1 from core.link_event where account_id = a1) then raise exception 'FAIL: events stored with the link off'; end if;
  if (select status from fees.fee_invoice where id = i1) <> 'paid' then raise exception 'FAIL: CampusTwin alone broke'; end if;

  -- link on (account 1 only)
  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'campustwin_finance_fees', true);
  if not core.link_on_school(s1, 'campustwin_finance_fees') or core.link_on_school(s2, 'campustwin_finance_fees') then raise exception 'FAIL: link switch'; end if;
  -- the older nightly sync steps aside for this campus
  if pg_get_functiondef('public.post_fees_to_finance(bigint)'::regprocedure) not like '%link_on_school(s.id, ''campustwin_finance_fees'')%' then raise exception 'FAIL: legacy sync not patched'; end if;

  -- an invoice: tuition 10,000 + lab 2,000 - concession 1,000
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st, y1, 'QA Term 1', 0, current_date + 30) returning id into i2;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i2, h1, 10000, 'charge');
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i2, h2, 2000, 'charge') returning id into l_lab;
  insert into fees.fee_invoice_line (school_id, invoice_id, amount, kind, label) values (s1, i2, 1000, 'concession', 'Sibling');
  if (select count(*) from core.link_event where account_id = a1 and kind = 'fee.invoice_changed' and payload ->> 'invoice_id' = i2::text) <> 1 then
    raise exception 'FAIL: one event per invoice per transaction';
  end if;
  -- the other account's campus does not emit (link off there)
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s2, st2, y2, 'QA Other', 0, current_date + 30) returning id into i3;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s2, i3, null, 700, 'other');
  if exists (select 1 from core.link_event where account_id = a2) then raise exception 'FAIL: account 2 emitted'; end if;

  perform core.link_dispatch(200);
  select e2.id into e from core.link_event e2 where e2.account_id = a1 and e2.kind = 'fee.invoice_changed';
  if (select status from core.link_event where id = e) <> 'done' then raise exception 'FAIL: invoice event %', (select last_error from core.link_event where id = e); end if;
  select l.party_id into v_pty from core.link_fin_party l where l.org_id = f and l.source_ref = 'student:' || st;
  if v_pty is null or (select name from fin.party where id = v_pty) <> 'QA Pupil (QA-581-1)' then raise exception 'FAIL: payer party'; end if;
  select coalesce(sum(debit - credit), 0) into bal from fin.gl_entry where org_id = f and account_id = recv and party_id = v_pty;
  if bal <> 11000 then raise exception 'FAIL: receivable after invoice %', bal; end if;
  if (select count(*) from fin.voucher where org_id = f and kind = 'sales_invoice' and status = 'posted') <> 1
     or (select count(*) from fin.voucher where org_id = f and kind = 'credit_note' and status = 'posted') <> 1 then raise exception 'FAIL: invoice + credit note'; end if;
  -- income per head on the default ledger (4100 fee income), concession reduces it
  if (select coalesce(sum(credit - debit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = f and a.code = '4100') <> 11000 then
    raise exception 'FAIL: fee income';
  end if;

  -- a receipt of 5,000 in cash, matched to the invoice
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on) values (s1, i2, 5000, 'cash', current_date) returning id into p1;
  -- a test payment never emits
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, is_test) values (s1, i2, 1, 'upi', current_date, true);
  if (select count(*) from core.link_event where account_id = a1 and kind = 'fee.paid') <> 1 then raise exception 'FAIL: payment events'; end if;
  perform core.link_dispatch(200);
  select coalesce(sum(debit - credit), 0) into bal from fin.gl_entry where org_id = f and account_id = recv and party_id = v_pty;
  if bal <> 6000 then raise exception 'FAIL: receivable after receipt %', bal; end if;
  if (select coalesce(sum(debit - credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = f and a.code = '1110') <> 5000 then raise exception 'FAIL: cash'; end if;
  if not exists (select 1 from fin.allocation al join fin.voucher v on v.id = al.voucher_id where v.org_id = f and v.kind = 'receipt' and al.amount = 5000) then
    raise exception 'FAIL: receipt not matched to the invoice';
  end if;

  -- a waiver of the lab fee (a later transaction): credit note of 2,000
  update fees.fee_invoice_line set waived = true, waive_reason = 'QA' where id = l_lab;
  perform core.emit_link_event_school(s1, 'campustwin', 'fee.invoice_changed', jsonb_build_object('invoice_id', i2), 'fee.invoice:' || i2 || ':t2');
  perform core.link_dispatch(200);
  select coalesce(sum(debit - credit), 0) into bal from fin.gl_entry where org_id = f and account_id = recv and party_id = v_pty;
  if bal <> 4000 then raise exception 'FAIL: receivable after waiver %', bal; end if;

  -- idempotent: dispatch and emit again, nothing new
  select count(*) into n from fin.voucher where org_id = f;
  perform core.emit_link_event_school(s1, 'campustwin', 'fee.invoice_changed', jsonb_build_object('invoice_id', i2), 'fee.invoice:' || i2 || ':t2');
  perform core.emit_link_event_school(s1, 'campustwin', 'fee.paid', jsonb_build_object('payment_id', p1), 'fee.paid:' || p1);
  perform core.link_dispatch(200);
  -- a fresh event for an unchanged invoice posts nothing either (state is read at delivery)
  perform core.emit_link_event_school(s1, 'campustwin', 'fee.invoice_changed', jsonb_build_object('invoice_id', i2), 'fee.invoice:' || i2 || ':t2b');
  perform core.link_dispatch(200);
  if (select count(*) from fin.voucher where org_id = f) <> n then raise exception 'FAIL: posted twice'; end if;

  -- cancellation reverses everything still held: tuition 10,000 credited, the concession 1,000 billed back; the payer is 5,000 in advance
  update fees.fee_invoice set status = 'cancelled' where id = i2;
  perform core.emit_link_event_school(s1, 'campustwin', 'fee.invoice_changed', jsonb_build_object('invoice_id', i2), 'fee.invoice:' || i2 || ':t3');
  perform core.link_dispatch(200);
  select coalesce(sum(debit - credit), 0) into bal from fin.gl_entry where org_id = f and account_id = recv and party_id = v_pty;
  if bal <> -5000 then raise exception 'FAIL: receivable after cancel %', bal; end if;
  if exists (select 1 from core.link_fin_fee_line where org_id = f and invoice_id = i2) then raise exception 'FAIL: held lines after cancel'; end if;

  -- refund of 5,000 (under the approval limit): posted as a payment; the payer is square
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, is_refund) values (s1, i2, 5000, 'bank', current_date, true);
  perform core.link_dispatch(200);
  select coalesce(sum(debit - credit), 0) into bal from fin.gl_entry where org_id = f and account_id = recv and party_id = v_pty;
  if bal <> 0 then raise exception 'FAIL: receivable after refund % %', bal, (select string_agg(kind || ':' || status || ':' || coalesce(last_error, ''), ' | ') from core.link_event where account_id = a1); end if;
  -- a refund over the limit waits for approval as a draft
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on, is_refund) values (s1, i2, 60000, 'bank', current_date, true);
  perform core.link_dispatch(200);
  if not exists (select 1 from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id
                  where l.org_id = f and l.measure = 'refunded' and l.state = 'waiting_approval' and v.status = 'draft' and l.amount = 60000) then
    raise exception 'FAIL: big refund did not wait for approval';
  end if;

  -- reconciliation: the day's CampusTwin collections equal Finance's (the waiting refund shows as a difference)
  perform set_config('request.jwt.claims', cv, true);
  j := fin.link_fee_recon(f, current_date - 1, current_date + 1);
  if j is null then raise exception 'FAIL: viewer cannot reconcile'; end if;
  if (select coalesce((d ->> 'ct_collected')::numeric, -1) from jsonb_array_elements(j -> 'days') d where (d ->> 'day')::date = current_date) <> 5500 then
    raise exception 'FAIL: recon CampusTwin collections %', j -> 'days';
  end if;
  if (select coalesce((d ->> 'fin_collected')::numeric, -1) from jsonb_array_elements(j -> 'days') d where (d ->> 'day')::date = current_date) <> 5000 then
    raise exception 'FAIL: recon Finance collections %', j -> 'days';
  end if;
  if (select coalesce((d ->> 'diff')::numeric, -1) from jsonb_array_elements(j -> 'days') d where (d ->> 'day')::date = current_date) <> -59500 then
    raise exception 'FAIL: recon difference %', j -> 'days';
  end if;
  if jsonb_array_length(j -> 'invoices') <> 1 then raise exception 'FAIL: recon invoices (i1 from before the link differs) %', j -> 'invoices'; end if;
  v_ok := false;
  begin perform fin.link_fee_backfill(f, current_date - 5); exception when others then v_ok := sqlerrm like '%Finance head%'; end;
  if not v_ok then raise exception 'FAIL: viewer brought in records'; end if;
  perform set_config('request.jwt.claims', cx, true);
  if fin.link_fee_recon(f, current_date - 1, current_date) is not null then raise exception 'FAIL: stranger reconciles'; end if;
  -- bringing in existing records (the head): the invoice made before the link was switched on
  perform set_config('request.jwt.claims', cu, true);
  j := fin.link_fee_backfill(f, current_date - 5);
  if (j -> 0 -> 'sent' ->> 'invoices')::int < 1 then raise exception 'FAIL: backfill %', j; end if;
  j := fin.link_map_keys(f, 'campustwin_finance_fees');
  if not exists (select 1 from jsonb_array_elements(j) k where k ->> 'key' = 'head:' || h1 and k ->> 'default_name' like '4100%') then raise exception 'FAIL: map keys %', j; end if;
  perform set_config('request.jwt.claims', '', true);
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_event where account_id = a1 and status <> 'done') then
    raise exception 'FAIL: backfill not delivered: %', (select string_agg(last_error, ' | ') from core.link_event where account_id = a1 and status <> 'done');
  end if;
  -- the backfilled payment of i1 was already in i1's flow: payer of i1 square too
  select coalesce(sum(debit - credit), 0) into bal from fin.gl_entry where org_id = f and account_id = recv and party_id = v_pty;
  if bal <> 0 then raise exception 'FAIL: receivable after backfill %', bal; end if;

  -- locked period: refused with a clear reason, retried, then a dead letter shown in Finance
  update fin.settings set books_locked_until = current_date where org_id = f;
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on) values (s1, i1, 100, 'upi', current_date) returning id into p1;
  perform core.link_dispatch(200);
  select * into ev from core.link_event where account_id = a1 and idempotency_key = 'fee.paid:' || p1;
  if ev.status <> 'pending' or ev.last_error not like '%locked up to%' then raise exception 'FAIL: locked period: % %', ev.status, ev.last_error; end if;
  update core.link_event set attempts = 7, next_try = now() - interval '1 second' where id = ev.id;
  perform core.link_dispatch(200);
  if (select status from core.link_event where id = ev.id) <> 'dead' then raise exception 'FAIL: not dead after 8 tries'; end if;
  if exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'fee_payment' and source_id = p1::text) then raise exception 'FAIL: wrote into a locked period'; end if;
  perform set_config('request.jwt.claims', cu, true);
  if not exists (select 1 from jsonb_array_elements(fin.link_overview(f) -> 'failures') x where (x ->> 'id')::bigint = ev.id and x ->> 'error' like '%locked%') then
    raise exception 'FAIL: dead letter not shown in Finance';
  end if;
  -- unlocked and retried from Finance: posts once
  perform set_config('request.jwt.claims', '', true);
  update fin.settings set books_locked_until = null where org_id = f;
  perform set_config('request.jwt.claims', cu, true);
  if fin.link_retry(f, ev.id) is not null then raise exception 'FAIL: retry from Finance'; end if;
  perform set_config('request.jwt.claims', cx, true);
  if fin.link_retry(f2, ev.id) is null then raise exception 'FAIL: another account retried our event'; end if;
  perform set_config('request.jwt.claims', '', true);
  perform core.link_dispatch(200);
  if (select status from core.link_event where id = ev.id) <> 'done' then raise exception 'FAIL: retry did not post'; end if;

  -- isolation: nothing ever reached the other account's books
  if exists (select 1 from fin.voucher where org_id = f2) then raise exception 'FAIL: other books got postings'; end if;

  -- switched off: nothing more flows, CampusTwin carries on
  update core.link_setting set enabled = false where account_id = a1 and link_key = 'campustwin_finance_fees';
  select count(*) into n2 from core.link_event where account_id = a1;
  insert into fees.fee_payment (school_id, invoice_id, amount, mode, paid_on) values (s1, i1, 50, 'cash', current_date);
  if (select count(*) from core.link_event where account_id = a1) <> n2 then raise exception 'FAIL: emitted with the link off'; end if;
  raise notice 'test-0581 OK';
end $$;
