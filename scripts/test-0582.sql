-- Self-test for 0582 (HR payroll -> Finance). Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); cu text; ca text; cv text;
  h uuid := gen_random_uuid(); f uuid := gen_random_uuid(); h2 uuid := gen_random_uuid(); f2 uuid := gen_random_uuid(); a1 uuid; a2 uuid;
  e1 bigint; e2 bigint; e3 bigint; r1 bigint; r2 bigint; r3 bigint; s bigint; ch bigint; m1 date := (date_trunc('month', current_date) - interval '3 month')::date;
  m2 date := (date_trunc('month', current_date) - interval '2 month')::date; cc bigint; ev core.link_event; v bigint; t text; ap bigint; n int; j jsonb; v_ok boolean;
  acc_canteen bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0582@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ua, 'appr-0582@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0582@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  ca := jsonb_build_object('sub', ua, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  cv := jsonb_build_object('sub', uv, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into core.organisation (id, name) values (h, 'QA 0582 HR');
  a1 := core.account_of_org(h);
  insert into core.organisation (id, name, account_id) values (f, 'QA 0582 Books', a1);
  insert into core.organisation (id, name) values (h2, 'QA 0582 HR Two');
  a2 := core.account_of_org(h2);
  insert into core.organisation (id, name, account_id) values (f2, 'QA 0582 Books Two', a2);
  insert into core.subscription (org_id, product_code, status) values (h, 'hr', 'active'), (f, 'finance', 'active'), (h2, 'hr', 'active'), (f2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, u, 'owner', 'active'), (f2, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f, ua, 'approver'), (f, uv, 'viewer');
  perform set_config('request.jwt.claims', cu, true); perform fin.setup(f, '29', null); perform fin.setup(f2, '29', null);
  insert into fin.cost_centre (org_id, code, name) values (f, 'SCI', 'Science') returning id into cc;
  perform set_config('request.jwt.claims', '', true);

  insert into hr.employee (org_id, code, full_name) values (h, 'QA1', 'QA Teacher') returning id into e1;
  insert into hr.employee (org_id, code, full_name) values (h, 'QA2', 'QA Clerk') returning id into e2;
  insert into hr.employee (org_id, code, full_name) values (h2, 'QB1', 'QA Other') returning id into e3;
  -- run 1 (link off), run 2 (link on); one payslip each per employee (as the payroll calculation does)
  perform set_config('hr.payroll_calc', 'on', true);
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, m1, m1, (m1 + interval '1 month - 1 day')::date, 'calculated') returning id into r1;
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h, m2, m2, (m2 + interval '1 month - 1 day')::date, 'calculated') returning id into r2;
  insert into hr.payroll_run (org_id, month, period_start, period_end, status) values (h2, m2, m2, (m2 + interval '1 month - 1 day')::date, 'calculated') returning id into r3;
  for v in select unnest(array[r1, r2]) loop
    insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, period_start, period_end, snapshot, gross_pay, total_deduction, net_pay)
    values (h, v, e1, (select month from hr.payroll_run where id = v), 30, 30, 30, 30, (select period_start from hr.payroll_run where id = v), (select period_end from hr.payroll_run where id = v),
            '{"department": "Science"}', 40000, 1800, 38200) returning id into s;
    insert into hr.payslip_line (org_id, payslip_id, code, label, kind, amount) values
      (h, s, 'BASIC', 'Basic', 'earning', 40000), (h, s, 'PF_EE', 'PF', 'deduction', 1800), (h, s, 'PF_ER', 'Employer PF', 'employer', 1800);
    insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, period_start, period_end, snapshot, gross_pay, total_deduction, net_pay)
    values (h, v, e2, (select month from hr.payroll_run where id = v), 30, 30, 30, 30, (select period_start from hr.payroll_run where id = v), (select period_end from hr.payroll_run where id = v),
            '{"department": "Admin"}', 30000, 700, 29300) returning id into s;
    insert into hr.payslip_line (org_id, payslip_id, code, label, kind, amount) values
      (h, s, 'BASIC', 'Basic', 'earning', 30000), (h, s, 'PT', 'Professional tax', 'deduction', 200), (h, s, 'CANTEEN', 'Canteen', 'deduction', 500);
  end loop;
  insert into hr.payslip (org_id, run_id, employee_id, month, days_in_month, employed_days, basis_days, paid_days, period_start, period_end, gross_pay, total_deduction, net_pay)
  values (h2, r3, e3, m2, 30, 30, 30, 30, m2, (m2 + interval '1 month - 1 day')::date, 1000, 0, 1000) returning id into s;
  insert into hr.payslip_line (org_id, payslip_id, code, label, kind, amount) values (h2, s, 'BASIC', 'Basic', 'earning', 1000);

  perform set_config('hr.payroll_calc', '', true);
  -- link off: HR works alone, nothing stored
  update hr.payroll_run set status = 'approved', approved_at = now() where id = r1;
  if exists (select 1 from core.link_event where account_id = a1) then raise exception 'FAIL: events with the link off'; end if;

  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'hr_finance_payroll', true);
  -- account 2 stays off
  update hr.payroll_run set status = 'approved', approved_at = now() where id = r3;
  if exists (select 1 from core.link_event where account_id = a2) then raise exception 'FAIL: account 2 emitted'; end if;

  -- run 2 approved: the salary journal; the canteen deduction has no default ledger -> clear reason
  update hr.payroll_run set status = 'approved', approved_at = now() where id = r2;
  perform core.link_dispatch(200);
  select * into ev from core.link_event where account_id = a1 and kind = 'payroll.approved';
  if ev.status <> 'pending' or ev.last_error not like '%No ledger for "Canteen"%Linked postings%' then raise exception 'FAIL: unmapped deduction: % %', ev.status, ev.last_error; end if;
  -- the head maps it; a viewer cannot
  select id into acc_canteen from fin.account where org_id = f and code = '2100';
  perform set_config('request.jwt.claims', cv, true);
  if fin.link_map_set(f, 'hr_finance_payroll', 'payable:CANTEEN', acc_canteen) is null then raise exception 'FAIL: viewer mapped'; end if;
  v_ok := false;
  begin perform fin.link_payroll_backfill(f, current_date - 100); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: viewer backfilled'; end if;
  perform set_config('request.jwt.claims', cu, true);
  t := fin.link_map_set(f, 'hr_finance_payroll', 'payable:CANTEEN', acc_canteen);
  if t is not null then raise exception 'FAIL: map %', t; end if;
  j := fin.link_map_keys(f, 'hr_finance_payroll');
  if not exists (select 1 from jsonb_array_elements(j) k where k ->> 'key' = 'cc:Science') then raise exception 'FAIL: map keys %', j; end if;
  if fin.link_retry(f, ev.id) is not null then raise exception 'FAIL: retry'; end if;
  perform set_config('request.jwt.claims', '', true);
  perform core.link_dispatch(200);
  if (select status from core.link_event where id = ev.id) <> 'done' then raise exception 'FAIL: salary not posted: %', (select last_error from core.link_event where id = ev.id); end if;
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'payroll_run' and l.source_id = r2::text and l.part = 'salary';
  if (select status from fin.voucher where id = v) <> 'posted' then raise exception 'FAIL: salary voucher'; end if;
  if (select coalesce(sum(g.debit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code = '5100') <> 70000 then raise exception 'FAIL: salary expense'; end if;
  if (select coalesce(sum(g.debit), 0) from fin.gl_entry g where g.voucher_id = v and g.cost_centre_id = cc) <> 41800 then raise exception 'FAIL: Science cost centre'; end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code = '2140') <> 3800 then raise exception 'FAIL: PF/PT payable'; end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code = '2130') <> 67500 then raise exception 'FAIL: net payable'; end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g where g.voucher_id = v and g.account_id = acc_canteen) <> 500 then raise exception 'FAIL: mapped canteen'; end if;
  -- idempotent
  select count(*) into n from fin.voucher where org_id = f;
  perform core.emit_link_event(h, 'hr', 'payroll.approved', jsonb_build_object('run_id', r2), 'payroll.approved:' || r2);
  perform core.link_dispatch(200);
  if (select count(*) from fin.voucher where org_id = f) <> n then raise exception 'FAIL: salary posted twice'; end if;

  -- paid: 67,500 out of the bank is over the payment approval limit -> waits; the accountant sends it, the approver approves, it posts
  update hr.payroll_run set status = 'paid', paid_at = now(), payment_ref = 'QA-UTR' where id = r2;
  perform core.link_dispatch(200);
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'payroll_run' and l.source_id = r2::text and l.part = 'payment';
  if v is null or (select status from fin.voucher where id = v) <> 'draft' then raise exception 'FAIL: salary payment did not wait'; end if;
  perform set_config('request.jwt.claims', cu, true);
  t := fin.post_voucher(v);
  if t not like 'pending:%' then raise exception 'FAIL: accountant post should ask approval: %', t; end if;
  ap := substr(t, 9)::bigint;
  perform set_config('request.jwt.claims', ca, true);
  perform fin.approval_decide(ap, true, null);
  perform set_config('request.jwt.claims', '', true);
  if (select status from fin.voucher where id = v) <> 'posted' then raise exception 'FAIL: approved payment not posted'; end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code = '1121') <> 67500 then raise exception 'FAIL: bank credit'; end if;

  -- a PF challan settles the dues; an edit re-posts; a void reverses
  insert into hr.challan (org_id, kind, period, trrn, paid_on, amount) values (h, 'pf', m2, '1234567890123', current_date, 3600) returning id into ch;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.debit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id join fin.account a on a.id = g.account_id
       where x.org_id = f and x.source_ref like 'hr_finance_payroll:challan:' || ch || ':%' and a.code = '2140') <> 3600 then raise exception 'FAIL: challan'; end if;
  update hr.challan set amount = 3700, interest_amt = 100 where id = ch;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id join fin.account a on a.id = g.account_id
       where x.org_id = f and x.source_ref like 'hr_finance_payroll:challan:' || ch || ':%' and a.code = '2140') <> 3600 then raise exception 'FAIL: edited challan dues'; end if;
  if (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id join fin.account a on a.id = g.account_id
       where x.org_id = f and x.source_ref like 'hr_finance_payroll:challan:' || ch || ':%' and a.code in ('5920', '5290')) <> 100 then raise exception 'FAIL: challan interest'; end if;
  update hr.challan set void_at = now(), void_reason = 'QA' where id = ch;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id
       where x.org_id = f and x.source_ref like 'hr_finance_payroll:challan:' || ch || ':%' and g.account_id = (select id from fin.account where org_id = f and code = '1121')) <> 0 then
    raise exception 'FAIL: void challan not reversed';
  end if;

  -- reversed run: salary and payment both undone
  update hr.payroll_run set status = 'reversed', reversed_at = now(), reverse_reason = 'QA' where id = r2;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_event where account_id = a1 and status <> 'done') then
    raise exception 'FAIL: undelivered: %', (select string_agg(kind || ' ' || coalesce(last_error, ''), ' | ') from core.link_event where account_id = a1 and status <> 'done');
  end if;
  if (select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id join fin.account a on a.id = g.account_id
       where x.org_id = f and x.source_ref like 'hr_finance_payroll:payroll_run:' || r2 || ':%' and a.code in ('5100', '1121', '2130')) <> 0 then
    raise exception 'FAIL: reversal not net zero';
  end if;

  -- locked period: refused with the reason, nothing written
  update fin.settings set books_locked_until = current_date + 1 where org_id = f;   -- IST may already be tomorrow
  insert into hr.challan (org_id, kind, period, trrn, paid_on, amount) values (h, 'pf', m1, '1234567890125', current_date, 50) returning id into ch;
  perform core.link_dispatch(200);
  if (select last_error from core.link_event where account_id = a1 and kind = 'hr.challan_paid' and payload ->> 'challan_id' = ch::text and last_error like '%locked up to%') is null then raise exception 'FAIL: locked period'; end if;
  if exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'challan' and source_id = ch::text) then raise exception 'FAIL: wrote into a locked period'; end if;
  update fin.settings set books_locked_until = null where org_id = f;
  -- isolation and link off
  if exists (select 1 from fin.voucher where org_id = f2) then raise exception 'FAIL: other books got postings'; end if;
  update core.link_setting set enabled = false where account_id = a1 and link_key = 'hr_finance_payroll';
  select count(*) into n from core.link_event where account_id = a1;
  insert into hr.challan (org_id, kind, period, trrn, paid_on, amount) values (h, 'pf', m1, '1234567890124', current_date, 10);
  if (select count(*) from core.link_event where account_id = a1) <> n then raise exception 'FAIL: emitted with the link off'; end if;
  raise notice 'test-0582 OK';
end $$;
