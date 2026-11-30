-- self-test for 0337 (ledger actions wait for a second person): run after 0327 and 0328 inside a rolled-back transaction
do $$
declare
  u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); o uuid := gen_random_uuid();
  c1 text; c2 text;
  bank bigint; eq bigint; inc bigint; vnd bigint; pty bigint; v bigint; v2 bigint;
  r text; a1 bigint; a2 bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0337@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (u2, 'chk-0337@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0337');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, u2, 'finance_head'), (o, u2, 'approver');
  c1 := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  c2 := jsonb_build_object('sub', u2, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  perform set_config('request.jwt.claims', c1, true);
  perform fin.setup(o, '29', null);
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into eq from fin.account where org_id = o and code = '3100';
  select id into inc from fin.account where org_id = o and code = '4100';
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Vendor V') returning id into vnd;

  -- opening balances wait, the maker cannot approve, the checker can, then it posts
  insert into fin.opening_balance (org_id, fy, account_id, debit) values (o, '2025-26', bank, 500);
  insert into fin.opening_balance (org_id, fy, account_id, credit) values (o, '2025-26', eq, 500);
  r := fin.post_opening(o, '2025-26');
  if r not like 'pending:%' then raise exception 'opening should wait, got %', r; end if;
  a1 := substr(r, 9)::bigint;
  if fin.post_opening(o, '2025-26') <> r then raise exception 'second ask must return the same request'; end if;
  begin perform fin.approval_decide(a1, true); raise exception 'maker approved own request';
  exception when others then if sqlerrm not like '%own request%' then raise; end if; end;
  perform set_config('request.jwt.claims', c2, true);
  perform fin.approval_decide(a1, true);
  perform set_config('request.jwt.claims', c1, true);
  r := fin.post_opening(o, '2025-26');
  if r <> 'OB/2025-26/0001' then raise exception 'opening after approval: %', r; end if;

  -- payments: 40,000 goes straight through, 60,000 waits
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'payment', '2025-07-01', vnd, bank, 40000) returning id into v;
  r := fin.post_voucher(v);
  if r like 'pending:%' then raise exception 'small payment waited'; end if;
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'payment', '2025-07-02', vnd, bank, 60000) returning id into v2;
  r := fin.post_voucher(v2);
  if r not like 'pending:%' then raise exception 'large payment should wait, got %', r; end if;
  if (select status from fin.voucher where id = v2) <> 'draft' then raise exception 'waiting payment must stay a draft'; end if;
  perform set_config('request.jwt.claims', c2, true);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  -- 0339: the decision itself posts it, as the maker's posting
  if (select status from fin.voucher where id = v2) <> 'posted' then raise exception 'payment not posted by the approval'; end if;
  if (select posted_by from fin.voucher where id = v2) is distinct from u then raise exception 'posted_by must be the maker'; end if;
  perform set_config('request.jwt.claims', c1, true);
  -- journals are free until the owner switches the rule on
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-07-03') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, v, 1, bank, 90000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, v, 2, eq, 90000);
  if fin.post_voucher(v) like 'pending:%' then raise exception 'journal waited with the rule off'; end if;
  perform fin.approval_policy_set(o, 'journal', true, 100000, 'approver');
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-07-04') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, v, 1, bank, 150000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, v, 2, eq, 150000);
  if fin.post_voucher(v) not like 'pending:%' then raise exception 'journal over threshold should wait'; end if;
  delete from fin.journal_line where voucher_id = v; delete from fin.voucher where id = v;

  -- period unlock and year close wait too
  perform fin.lock_period(o, '2025-07-01', true);
  r := fin.lock_period(o, '2025-07-01', false, 'Late bill to enter');
  if r not like 'pending:%' then raise exception 'unlock should wait, got %', r; end if;
  perform set_config('request.jwt.claims', c2, true);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  perform set_config('request.jwt.claims', c1, true);
  if fin.lock_period(o, '2025-07-01', false, 'Late bill to enter') is not null then raise exception 'unlock after approval'; end if;
  if (select status from fin.period where org_id = o and month = '2025-07-01') <> 'open' then raise exception 'month not open'; end if;

  insert into fin.voucher (org_id, kind, date, party_id) values (o, 'sales_invoice', '2025-08-01', null) returning id into v;
  delete from fin.voucher where id = v;
  r := fin.close_year(o, '2025-26');
  if r not like 'pending:%' then raise exception 'year close should wait, got %', r; end if;
  perform set_config('request.jwt.claims', c2, true);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  perform set_config('request.jwt.claims', c1, true);
  perform fin.close_year(o, '2025-26');
  if not exists (select 1 from fin.year_close where org_id = o and fy = '2025-26' and reopened_at is null) then raise exception 'year not closed'; end if;
  r := fin.reopen_year(o, '2025-26', 'Auditor adjustment');
  if r not like 'pending:%' then raise exception 'reopen should wait, got %', r; end if;
  raise notice '0337 tests passed';
end $$;
