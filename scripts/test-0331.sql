-- Self-test for 0331 (banking and payments). Rolled-back dry run:
--   python scripts/dry-run.py supabase/migrations/0331_fin_bank.sql scripts/test-0331.sql
-- Covers: roles through real sessions, statement import (5,000 lines under 8 s, re-import adds nothing, identical lines kept),
-- auto / manual / rule matching, BRS difference 0 after a full match, maker-checker on payment files, payment files, settle,
-- Razorpay settings (secrets never shown), payment links and the webhook, audit triggers on every new table.
begin;
create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin execute p_sql; return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true; end $$;
grant execute on function pg_temp.denied(text) to public;

-- one posted journal: bank debited (a deposit) or credited
create or replace function pg_temp.jv(p_org uuid, p_date date, p_bank bigint, p_other bigint, p_amt numeric, p_in boolean default true) returns bigint language plpgsql as $$
declare v bigint; n text;
begin
  insert into fin.voucher (org_id, kind, date, narration) values (p_org, 'journal', p_date, 'test') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values
    (p_org, v, 1, p_bank, case when p_in then p_amt else 0 end, case when p_in then 0 else p_amt end),
    (p_org, v, 2, p_other, case when p_in then 0 else p_amt end, case when p_in then p_amt else 0 end);
  n := fin.post_voucher(v);
  if n like 'pending:%' then raise exception 'TEST SETUP: journal needs approval'; end if;
  return v;
end $$;
grant execute on function pg_temp.jv(uuid, date, bigint, bigint, numeric, boolean) to public;

create or replace function pg_temp.bill(p_org uuid, p_party bigint, p_amt numeric, p_acct bigint) returns bigint language plpgsql as $$
declare v bigint; n text;
begin
  insert into fin.voucher (org_id, kind, date, party_id, narration) values (p_org, 'purchase_bill', current_date - 3, p_party, 'bill') returning id into v;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate) values (p_org, v, 1, 'Supplies', p_acct, 1, p_amt, 0);
  n := fin.post_voucher(v);
  return v;
end $$;
grant execute on function pg_temp.bill(uuid, bigint, numeric, bigint) to public;

do $$
declare u0 uuid; u1 uuid; u2 uuid; u3 uuid; u4 uuid; o uuid; a1 bigint; a2 bigint; inc bigint; chg bigint; intr bigint; exp bigint;
        b1 bigint; b2 bigint; j jsonb; t0 timestamptz; imp bigint; k int; rows jsonb; l1 bigint; l2 bigint; l3 bigint; l4 bigint; l5 bigint; l6 bigint;
        jv4 bigint; jv5 bigint; g uuid; vend bigint; vend2 bigint; bill1 bigint; bill2 bigint; bill3 bigint; bill4 bigint; pb bigint; pb2 bigint; pb3 bigint;
        ap bigint; n int; link jsonb; lid bigint; rc bigint; txt text; pid bigint;
begin
  select id into u0 from auth.users order by created_at limit 1 offset 0;
  select id into u1 from auth.users order by created_at limit 1 offset 1;
  select id into u2 from auth.users order by created_at limit 1 offset 2;
  select id into u3 from auth.users order by created_at limit 1 offset 3;
  select id into u4 from auth.users order by created_at limit 1 offset 4;
  if u4 is null then raise exception 'SETUP: need five logins'; end if;
  insert into core.organisation (name, kind) values ('Sample — Finance bank', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role) values (o, u0, 'owner');
  insert into fin.role_grant (org_id, user_id, role) values (o, u1, 'accountant'), (o, u2, 'approver'), (o, u3, 'auditor');

  -- owner sets up the books
  perform set_config('request.jwt.claims', json_build_object('sub', u0, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform fin.setup(o, null, null);
  reset role;
  select id into a1 from fin.account where org_id = o and code = '1121';
  select id into inc from fin.account where org_id = o and code = '4900';
  select id into chg from fin.account where org_id = o and code = '5270';
  select id into intr from fin.account where org_id = o and code = '4400';
  select id into exp from fin.account where org_id = o and code = '5290';
  insert into fin.account (org_id, code, name, root_type, account_type, parent_id)
    values (o, '1122', 'Second bank', 'asset', 'bank', (select id from fin.account where org_id = o and code = '1120')) returning id into a2;

  -- ===== roles: accountant creates, others cannot
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into fin.bank_account (org_id, account_id, label, bank_name, bank_account_no, ifsc, statement_format) values (o, a1, 'Main', 'Test Bank', '123456789012', 'HDFC0001234', 'hdfc') returning id into b1;
  insert into fin.bank_account (org_id, account_id, label, pay_format) values (o, a2, 'Second', 'hdfc') returning id into b2;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from fin.bank_account where org_id = o) <> 2 then raise exception 'FAIL auditor cannot read bank accounts'; end if;
  if pg_temp.denied(format($f$insert into fin.bank_account (org_id, account_id, label) values (%L, %s, 'x')$f$, o, exp)) is not true then raise exception 'FAIL auditor wrote a bank account'; end if;
  if pg_temp.denied(format($f$select fin.bank_import_rows(%s, null, 'f.csv', '[]'::jsonb)$f$, b1)) is not true then raise exception 'FAIL auditor imported'; end if;
  if pg_temp.denied(format($f$select fin.gateway_get(%L)$f$, o)) is not true then raise exception 'FAIL auditor read gateway settings'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u4, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from fin.bank_account) <> 0 then raise exception 'FAIL stranger sees bank accounts'; end if;
  if pg_temp.denied(format($f$select fin.bank_brs(%s, null)$f$, b1)) is not true then raise exception 'FAIL stranger ran BRS'; end if;
  reset role;

  -- ===== import 5,000 lines in 5 chunks; two identical pairs (one straddles a chunk boundary) must both be kept
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  t0 := clock_timestamp(); imp := null;
  for k in 1..5 loop
    select jsonb_agg(jsonb_build_object('d', to_char(date '2026-04-01' + (x.i % 28), 'YYYY-MM-DD'), 't', 'UPI/' || x.i || '/PAYER ' || (x.i % 97), 'r', 'R' || x.i,
             'dr', case when x.i % 3 = 0 then (x.i % 900 + 10) + 0.25 else 0 end, 'cr', case when x.i % 3 <> 0 then (x.i % 1500 + 20) + 0.5 else 0 end) order by x.g)
      into rows from (select s as g, case when s = 1001 then 1000 when s = 4 then 3 else s end as i from generate_series((k - 1) * 1000 + 1, k * 1000) s) x;
    j := fin.bank_import_rows(b1, imp, 'big.csv', rows);
    imp := (j ->> 'import_id')::bigint;
    if (j ->> 'added')::int <> 1000 then raise exception 'FAIL chunk % added %', k, j; end if;
  end loop;
  if clock_timestamp() - t0 > interval '8 seconds' then raise exception 'FAIL import of 5000 lines took %', clock_timestamp() - t0; end if;
  raise notice 'import of 5000 lines took %', clock_timestamp() - t0;
  if (select count(*) from fin.bank_statement_line where bank_account_id = b1) <> 5000 then raise exception 'FAIL 5000 lines expected'; end if;
  -- the same file again adds nothing
  imp := null;
  for k in 1..5 loop
    select jsonb_agg(jsonb_build_object('d', to_char(date '2026-04-01' + (x.i % 28), 'YYYY-MM-DD'), 't', 'UPI/' || x.i || '/PAYER ' || (x.i % 97), 'r', 'R' || x.i,
             'dr', case when x.i % 3 = 0 then (x.i % 900 + 10) + 0.25 else 0 end, 'cr', case when x.i % 3 <> 0 then (x.i % 1500 + 20) + 0.5 else 0 end) order by x.g)
      into rows from (select s as g, case when s = 1001 then 1000 when s = 4 then 3 else s end as i from generate_series((k - 1) * 1000 + 1, k * 1000) s) x;
    j := fin.bank_import_rows(b1, imp, 'big.csv', rows);
    imp := (j ->> 'import_id')::bigint;
    if (j ->> 'added')::int <> 0 or (j ->> 'duplicates')::int <> 1000 then raise exception 'FAIL re-import chunk % %', k, j; end if;
  end loop;
  if (select count(*) from fin.bank_statement_line where bank_account_id = b1) <> 5000 then raise exception 'FAIL re-import changed the count'; end if;
  -- bad rows are counted, not silently dropped
  j := fin.bank_import_rows(b1, null, 'bad.csv', '[{"d":"2026-02-31","t":"x","dr":0,"cr":5},{"d":"2026-05-01","t":"x","dr":5,"cr":5},{"d":"2026-05-01","t":"ok","dr":0,"cr":5}]'::jsonb);
  if (j ->> 'invalid')::int <> 2 or (j ->> 'added')::int <> 1 then raise exception 'FAIL invalid rows: %', j; end if;
  if pg_temp.denied(format($f$select fin.bank_import_rows(%s, null, 'f', '[{"d":"2026-05-01","t":"x","dr":0,"cr":5}]'::jsonb)$f$, 999999)) is not true then raise exception 'FAIL unknown bank account'; end if;
  reset role;

  -- ===== matching and the BRS on the second account (statement running balances present)
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := fin.bank_import_rows(b2, null, 'apr.csv', jsonb_build_array(
    jsonb_build_object('d', '2026-04-02', 't', 'NEFT FROM ALPHA', 'r', 'N1', 'dr', 0, 'cr', 1000, 'b', 1000),
    jsonb_build_object('d', '2026-04-05', 't', 'NEFT FROM BETA', 'dr', 0, 'cr', 2500, 'b', 3500),
    jsonb_build_object('d', '2026-04-09', 't', 'UPI GAMMA', 'dr', 0, 'cr', 700, 'b', 4200),
    jsonb_build_object('d', '2026-04-10', 't', 'BANK CHARGES QTR', 'dr', 118, 'cr', 0, 'b', 4082),
    jsonb_build_object('d', '2026-04-30', 't', 'INTEREST CREDIT', 'dr', 0, 'cr', 50.25, 'b', 4132.25),
    jsonb_build_object('d', '2026-05-02', 't', 'DEPOSIT SLIP 77', 'dr', 0, 'cr', 500, 'b', 4632.25)));
  if (j ->> 'added')::int <> 6 then raise exception 'FAIL small import %', j; end if;
  perform pg_temp.jv(o, date '2026-04-02', a2, inc, 1000);
  perform pg_temp.jv(o, date '2026-04-06', a2, inc, 2500);
  perform pg_temp.jv(o, date '2026-04-09', a2, inc, 700);
  jv4 := pg_temp.jv(o, date '2026-05-01', a2, inc, 300);
  jv5 := pg_temp.jv(o, date '2026-05-01', a2, inc, 200);
  select id into l1 from fin.bank_statement_line where bank_account_id = b2 and description = 'NEFT FROM ALPHA';
  select id into l4 from fin.bank_statement_line where bank_account_id = b2 and description = 'BANK CHARGES QTR';
  select id into l5 from fin.bank_statement_line where bank_account_id = b2 and description = 'INTEREST CREDIT';
  select id into l6 from fin.bank_statement_line where bank_account_id = b2 and description = 'DEPOSIT SLIP 77';
  -- before matching: items are listed, and the figures still tie out
  j := fin.bank_brs(b2, date '2026-05-31');
  if (j ->> 'difference')::numeric <> 0 or (j ->> 'reconciled')::boolean or (j ->> 'book_items')::int <> 5 or (j ->> 'bank_items')::int <> 6 then raise exception 'FAIL BRS before matching %', j - 'book_list' - 'bank_list'; end if;
  if (j ->> 'book_balance')::numeric <> 4700 or (j ->> 'statement_balance')::numeric <> 4632.25 then raise exception 'FAIL BRS balances %', j - 'book_list' - 'bank_list'; end if;
  -- auto: three certain pairs (credit line = book debit); the 500 deposit has no single candidate
  j := fin.bank_auto_match(b2, 5);
  if (j ->> 'matched')::int <> 3 then raise exception 'FAIL auto matched %', j; end if;
  if (select status from fin.bank_statement_line where id = l6) <> 'open' then raise exception 'FAIL deposit matched wrongly'; end if;
  -- manual: wrong total refused, then the two receipts against the one deposit
  if pg_temp.denied(format($f$select fin.bank_match_manual(%s, array[%s], (select array_agg(id) from fin.gl_entry where voucher_id = %s and account_id = %s))$f$, b2, l6, jv4, a2)) is not true then raise exception 'FAIL unequal manual match accepted'; end if;
  g := fin.bank_match_manual(b2, array[l6], (select array_agg(id) from fin.gl_entry where voucher_id in (jv4, jv5) and account_id = a2));
  -- undo and redo
  if fin.bank_unmatch(b2, g) <> 3 then raise exception 'FAIL unmatch'; end if;
  g := fin.bank_match_manual(b2, array[l6], (select array_agg(id) from fin.gl_entry where voucher_id in (jv4, jv5) and account_id = a2));
  -- a ledger entry cannot be matched twice
  if pg_temp.denied(format($f$select fin.bank_match_manual(%s, array[%s], (select array_agg(id) from fin.gl_entry where voucher_id = %s and account_id = %s))$f$, b2, l4, jv4, a2)) is not true then raise exception 'FAIL double match'; end if;
  -- rule: bank charges go to Bank charges without asking; interest by hand
  insert into fin.bank_rule (org_id, bank_account_id, name, direction, contains, account_id, auto_apply) values (o, b2, 'Charges', 'out', 'bank charges', chg, true);
  j := fin.bank_apply_rules(b2);
  if (j ->> 'done')::int <> 1 then raise exception 'FAIL rules %', j; end if;
  if pg_temp.denied(format($f$select fin.bank_create_voucher(%s, %s)$f$, l5, (select id from fin.account where org_id = o and code = '1000'))) is not true then raise exception 'FAIL group account accepted'; end if;
  perform fin.bank_create_voucher(l5, intr, null, 'Interest for the quarter');
  j := fin.bank_brs(b2, date '2026-05-31');
  if (j ->> 'difference')::numeric <> 0 or not (j ->> 'reconciled')::boolean or (j ->> 'book_items')::int <> 0 or (j ->> 'bank_items')::int <> 0 then raise exception 'FAIL BRS after full match %', j - 'book_list' - 'bank_list'; end if;
  if (j ->> 'book_balance')::numeric <> 4632.25 then raise exception 'FAIL book balance after match %', j - 'book_list' - 'bank_list'; end if;
  -- as on an earlier date the items cleared later show again (cut-off by date)
  j := fin.bank_brs(b2, date '2026-04-30');
  if (j ->> 'difference')::numeric <> 0 then raise exception 'FAIL BRS cut-off %', j - 'book_list' - 'bank_list'; end if;
  -- a rule posting stays open when it cannot post: a line in a cancelled-then-ignored state is not needed; ignore works
  perform fin.bank_ignore((select id from fin.bank_statement_line where bank_account_id = b1 limit 1), true, 'test');
  reset role;
  if exists (select 1 from fin.bank_statement_line where status = 'matched' and not exists (select 1 from fin.bank_match m where m.line_id = bank_statement_line.id)) then raise exception 'FAIL matched line without a match row'; end if;

  -- an open statement line blocks year close (lines of bank 1 are open, dated 2026-04..05 = FY 2026-27)
  if not exists (select 1 from fin.year_close_blockers(o, '2026-27') where blocker = 'unreconciled bank lines') then raise exception 'FAIL year close not blocked by open bank lines'; end if;
  -- ===== vendor bank details and payment batches (maker-checker)
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Vendor One') returning id into vend;
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Vendor Two (no bank)') returning id into vend2;
  perform fin.party_bank_save(vend, 'Vendor One Pvt Ltd', '9876 5432 10', 'sbin0001234', 'SBI');
  if pg_temp.denied(format($f$select account_number_enc from fin.party_bank where party_id = %s$f$, vend)) is not true then raise exception 'FAIL encrypted account number readable'; end if;
  if pg_temp.denied(format($f$select fin.party_bank_save(%s, 'X', '12', 'BAD', null)$f$, vend)) is not true then raise exception 'FAIL bad bank details accepted'; end if;
  bill1 := pg_temp.bill(o, vend, 1180, exp);
  bill2 := pg_temp.bill(o, vend, 60000, exp);
  bill3 := pg_temp.bill(o, vend, 100, exp);
  bill4 := pg_temp.bill(o, vend2, 500, exp);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select fin.pay_batch_create(%s, 'x', current_date, jsonb_build_array(jsonb_build_object('party_id', %s, 'bill_id', %s, 'amount', 1180)))$f$, b2, vend, bill1)) is not true then raise exception 'FAIL approver created a batch'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select fin.pay_batch_create(%s, 'x', current_date, jsonb_build_array(jsonb_build_object('party_id', %s, 'bill_id', %s, 'amount', 99999)))$f$, b2, vend, bill1)) is not true then raise exception 'FAIL overpaying a bill accepted'; end if;
  pb := fin.pay_batch_create(b2, 'October vendors', current_date, jsonb_build_array(
          jsonb_build_object('party_id', vend, 'bill_id', bill1, 'amount', 1180), jsonb_build_object('party_id', vend, 'bill_id', bill2, 'amount', 60000)));
  if pg_temp.denied(format($f$select fin.pay_batch_create(%s, 'again', current_date, jsonb_build_array(jsonb_build_object('party_id', %s, 'bill_id', %s, 'amount', 100)))$f$, b2, vend, bill1)) is not true then raise exception 'FAIL a bill in two batches'; end if;
  if (select count(*) from fin.bank_open_bills(o) where id in (bill1, bill2, bill3, bill4)) <> 4 or (select has_bank from fin.bank_open_bills(o) where id = bill4) then raise exception 'FAIL open bills'; end if;
  j := fin.pay_batch_check(pb);
  if jsonb_array_length(j -> 'issues') <> 0 or (j ->> 'rows')::int <> 2 or (j ->> 'total')::numeric <> 61180 then raise exception 'FAIL batch check %', j - 'content'; end if;
  if pg_temp.denied(format($f$select fin.pay_batch_file(%s)$f$, pb)) is not true then raise exception 'FAIL file before approval'; end if;
  j := fin.pay_batch_submit(pb);
  if j ->> 'status' <> 'submitted' then raise exception 'FAIL submit %', j; end if;
  ap := (j ->> 'approval_id')::bigint;
  if pg_temp.denied(format($f$select fin.pay_batch_file(%s)$f$, pb)) is not true then raise exception 'FAIL file while waiting for approval'; end if;
  if pg_temp.denied(format($f$select fin.approval_decide(%s, true, null)$f$, ap)) is not true then raise exception 'FAIL maker approved own batch'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform fin.approval_decide(ap, true, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := fin.pay_batch_file(pb);
  if (j ->> 'rows')::int <> 2 or j ->> 'content' not like 'N,%' or array_length(string_to_array(j ->> 'content', E'\r\n'), 1) <> 2 then raise exception 'FAIL file content %', j; end if;
  if j ->> 'content' like '%987654%' and j ->> 'content' not like '%9876543210%' then raise exception 'FAIL account number mangled'; end if;
  if (select status from fin.pay_batch where id = pb) <> 'exported' then raise exception 'FAIL not exported'; end if;
  -- the approval was used once; a second download of the same approved batch is allowed and counted
  perform fin.pay_batch_file(pb);
  if (select export_count from fin.pay_batch where id = pb) <> 2 then raise exception 'FAIL export count'; end if;
  -- settle: the large payment also waits for a voucher approval (organisation limit), the small one posts at once
  j := fin.pay_batch_settle(pb);
  if (j ->> 'posted')::int <> 1 or (j ->> 'waiting_for_approval')::int <> 1 or (j ->> 'settled')::boolean then raise exception 'FAIL settle first pass %', j; end if;
  reset role;
  select id into ap from fin.approval where org_id = o and kind = 'payment' and status = 'pending';
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform fin.approval_decide(ap, true, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := fin.pay_batch_settle(pb);
  if (j ->> 'posted')::int <> 1 or not (j ->> 'settled')::boolean then raise exception 'FAIL settle second pass %', j; end if;
  if fin.outstanding(bill1) <> 0 or fin.outstanding(bill2) <> 0 then raise exception 'FAIL bills still outstanding'; end if;
  if (select status from fin.pay_batch where id = pb) <> 'settled' then raise exception 'FAIL not settled'; end if;
  -- vendor without bank details: batch can be made but not submitted
  pb2 := fin.pay_batch_create(b2, 'No bank', current_date, jsonb_build_array(jsonb_build_object('party_id', vend2, 'bill_id', bill4, 'amount', 500)));
  if pg_temp.denied(format($f$select fin.pay_batch_submit(%s)$f$, pb2)) is not true then raise exception 'FAIL submitted a payment with no bank details'; end if;
  perform fin.pay_batch_cancel(pb2, 'test');
  reset role;
  -- a checker can turn a batch down (a finance head is both maker and checker here: the database refuses their own)
  perform set_config('request.jwt.claims', json_build_object('sub', u0, 'role', 'authenticated')::text, true);
  set local role authenticated;
  pb3 := fin.pay_batch_create(b2, 'Owner batch', current_date, jsonb_build_array(jsonb_build_object('party_id', vend, 'bill_id', bill3, 'amount', 100)));
  j := fin.pay_batch_submit(pb3);
  if pg_temp.denied(format($f$select fin.approval_decide(%s, true, null)$f$, (j ->> 'approval_id')::bigint)) is not true then raise exception 'FAIL owner approved own batch'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform fin.approval_decide((j ->> 'approval_id')::bigint, false, 'Not this week');
  if fin.pay_batch_sync(pb3) <> 'rejected' then raise exception 'FAIL rejected state'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u0, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select fin.pay_batch_file(%s)$f$, pb3)) is not true then raise exception 'FAIL file of a rejected batch'; end if;
  reset role;

  -- ===== Razorpay settings (customer's own keys; secrets stay in Vault)
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select fin.gateway_save(%L, 'rzp_test_abcdef123456', 'SECRETVALUE9876', 'WEBHOOK5432', %s, true, null)$f$, o, a1)) is not true then raise exception 'FAIL accountant saved gateway keys'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u0, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select fin.gateway_save(%L, 'key_1', 'S', 'W', %s, true, null)$f$, o, a1)) is not true then raise exception 'FAIL bad key id accepted'; end if;
  if pg_temp.denied(format($f$select fin.gateway_save(%L, 'rzp_live_abcdef123456', 'SECRETVALUE9876', 'WEBHOOK5432', %s, true, 'wrong')$f$, o, a1)) is not true then raise exception 'FAIL live without confirmation'; end if;
  perform fin.gateway_save(o, 'rzp_test_abcdef123456', 'SECRETVALUE9876', 'WEBHOOK5432', a1, true, null);
  j := fin.gateway_get(o);
  if j ->> 'mode' <> 'test' or (j -> 'hints' ->> 'key_secret') <> '9876' or j::text like '%SECRETVALUE%' or j::text like '%WEBHOOK5432%' then raise exception 'FAIL gateway_get %', j; end if;
  perform fin.gateway_save(o, 'rzp_test_abcdef123456', '', '', a1, true, null);   -- blank keeps the stored secret
  if (fin.gateway_get(o) -> 'hints' ->> 'key_secret') <> '9876' then raise exception 'FAIL blank wiped the secret'; end if;
  if pg_temp.denied(format($f$select fin.gateway_svc_creds(%L)$f$, o)) is not true then raise exception 'FAIL a signed-in person read the secrets'; end if;
  if pg_temp.denied(format($f$select * from fin.gateway_setting where org_id = %L$f$, o)) is not true then raise exception 'FAIL gateway table readable'; end if;
  reset role;
  j := fin.gateway_svc_creds(o);
  if j -> 'secrets' ->> 'key_secret' <> 'SECRETVALUE9876' or j -> 'secrets' ->> 'webhook_secret' <> 'WEBHOOK5432' then raise exception 'FAIL service creds %', j; end if;

  -- ===== payment links: draft, recorded, webhook (twice), draft receipt
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  link := fin.pay_link_draft(o, vend, null, 'Asha Parent', 'asha@example.test', '9876543210', 5000, 'Term 1 fee', null, 'campustwin', 'demand-1');
  lid := (link ->> 'id')::bigint;
  if (fin.pay_link_draft(o, vend, null, 'Asha Parent', null, null, 5000, 'Term 1 fee', null, 'campustwin', 'demand-1') ->> 'id')::bigint <> lid then raise exception 'FAIL same source made a second link'; end if;
  if pg_temp.denied(format($f$select fin.pay_link_draft(%L, %s, null, 'x', null, null, 0.5, 'x')$f$, o, vend)) is not true then raise exception 'FAIL tiny amount accepted'; end if;
  if pg_temp.denied(format($f$select fin.pay_link_set(%s, 'bad', 'http://x', 'created')$f$, lid)) is not true then raise exception 'FAIL bad gateway answer accepted'; end if;
  perform fin.pay_link_set(lid, 'plink_TestLink12345', 'https://rzp.io/i/abcd', 'created');
  reset role;
  if fin.gateway_svc_event(o, 'evt_1', 'payment_link.paid', 'plink_TestLink12345', 'paid', 500000, 'pay_ABC123456') is not true then raise exception 'FAIL first event'; end if;
  if fin.gateway_svc_event(o, 'evt_1', 'payment_link.paid', 'plink_TestLink12345', 'paid', 500000, 'pay_ABC123456') is not false then raise exception 'FAIL repeated event applied twice'; end if;
  if (select status from fin.pay_link where id = lid) <> 'paid' or (select paid_amount from fin.pay_link where id = lid) <> 5000 then raise exception 'FAIL link not paid'; end if;
  -- a late "expired" never undoes a paid link
  perform fin.gateway_svc_event(o, 'evt_2', 'payment_link.expired', 'plink_TestLink12345', 'expired', 0, null);
  if (select status from fin.pay_link where id = lid) <> 'paid' then raise exception 'FAIL paid link moved back'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rc := fin.pay_link_receipt(lid);
  if rc is null or fin.pay_link_receipt(lid) <> rc then raise exception 'FAIL receipt not idempotent'; end if;
  if (select status from fin.voucher where id = rc) <> 'draft' or (select amount from fin.voucher where id = rc) <> 5000 then raise exception 'FAIL receipt %', rc; end if;
  reset role;

  -- ===== audit trail on every new table, and no secrets in the gateway trail
  for txt in select unnest(array['bank_account', 'bank_import', 'bank_statement_line', 'bank_match', 'bank_rule', 'party_bank', 'pay_batch', 'pay_item', 'gateway_setting', 'pay_link', 'gateway_event']) loop
    if not exists (select 1 from pg_trigger t where t.tgrelid = ('fin.' || txt)::regclass and t.tgname = 'audit_change' and not t.tgisinternal) then raise exception 'FAIL no audit trigger on fin.%', txt; end if;
  end loop;
  if exists (select 1 from fin.audit_event where org_id = o and entity = 'gateway_setting' and (new_data::text like '%SECRETVALUE%' or diff::text like '%SECRETVALUE%')) then raise exception 'FAIL secret in audit trail'; end if;
  if not exists (select 1 from fin.audit_event where org_id = o and kind = 'batch' and entity = 'bank_statement_line') then raise exception 'FAIL no summary audit row for the import'; end if;
  if not exists (select 1 from fin.audit_event where org_id = o and kind = 'export' and entity = 'pay_batch') then raise exception 'FAIL file download not logged'; end if;
  raise notice 'TEST 0331 OK';
end $$;
rollback;
