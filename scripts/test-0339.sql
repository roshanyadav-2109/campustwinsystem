-- self-test for 0339, 0339b, 0339c, 0339d, 0339e (Finance review round 1): run after them in a rolled-back transaction:
--   python scripts/dry-run.py supabase/migrations/0339_fin_approvals_fix.sql supabase/migrations/0339b_fin_fee_sync_fix.sql \
--     supabase/migrations/0339c_fin_tds_fix.sql supabase/migrations/0339d_fin_access_fix.sql supabase/migrations/0339e_fin_demo_bank.sql scripts/test-0339.sql
create temp table t339 (k text primary key, v text);
create function pg_temp.g(kk text) returns uuid language sql as $$ select v::uuid from t339 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

-- ================================================================ fixture
do $$
declare u uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); uy uuid := gen_random_uuid(); po uuid := gen_random_uuid();
        o uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0339@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (u2, 'chk-0339@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ua, 'acc-0339@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ux, 'str-0339@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uy, 'new-0339@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (po, 'po-0339@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0339');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, u2, 'finance_head'), (o, u2, 'approver'), (o, ua, 'accountant');
  perform pg_temp.as_user(u);
  perform fin.setup(o, '29', null);
  insert into t339 values ('o', o::text), ('u', u::text), ('u2', u2::text), ('ua', ua::text), ('ux', ux::text), ('uy', uy::text), ('po', po::text);
end $$;

-- ================================================================ H1, H2, H3, M2, M3, U2: approvals
do $$
declare
  o uuid := pg_temp.g('o'); u uuid := pg_temp.g('u'); u2 uuid := pg_temp.g('u2');
  bank bigint; eq bigint; ex bigint; inc bigint; vnd bigint; vnd2 bigint; v bigint; v2 bigint; v3 bigint; vj bigint; r text; a1 bigint; a2 bigint; n int;
begin
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into eq from fin.account where org_id = o and code = '3100';
  select id into ex from fin.account where org_id = o and code = '5100';
  select id into inc from fin.account where org_id = o and code = '4100';
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Vendor One') returning id into vnd;
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Vendor Two') returning id into vnd2;

  -- H2: a signed-in person cannot ask for an approval or write an approval line into the trail
  perform pg_temp.as_user(u);
  set local role authenticated;
  if pg_temp.denied(format($f$select fin.approval_request(%L, 'payment', 'X-1', 99999, 'forged')$f$, o)) is not true then raise exception 'FAIL H2: authenticated called approval_request'; end if;
  -- M3: nor a hand-written approval entry
  if pg_temp.denied(format($f$select fin.audit_event(%L, 'approval', 'approved', 'approval', '1', 'forged')$f$, o)) is not true then raise exception 'FAIL M3: approval row written by hand'; end if;
  reset role;
  if has_function_privilege('authenticated', 'fin.approval_request(uuid,text,text,numeric,text,jsonb)', 'execute') then raise exception 'FAIL H2: grant'; end if;

  -- H1 + U2: a payment waits; the payee is changed while it waits; the checker cannot approve the changed content
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, narration) values (o, 'payment', '2025-07-01', vnd, bank, 60000, 'to V') returning id into v;
  r := fin.post_voucher(v);
  if r not like 'pending:%' then raise exception 'FAIL H1: should wait, got %', r; end if;
  a1 := substr(r, 9)::bigint;
  update fin.voucher set party_id = vnd2 where id = v;
  perform pg_temp.as_user(u2);
  begin perform fin.approval_decide(a1, true); raise exception 'FAIL H1: approved changed content';
  exception when others then if sqlerrm not like '%changed after it was requested%' then raise; end if; end;
  -- the maker posts again: the old request is withdrawn and a new one made for the new content
  perform pg_temp.as_user(u);
  r := fin.post_voucher(v);
  a2 := substr(r, 9)::bigint;
  if a2 = a1 or (select status from fin.approval where id = a1) <> 'cancelled' then raise exception 'FAIL H1: old request not withdrawn'; end if;
  perform pg_temp.as_user(u2);
  perform fin.approval_decide(a2, true);
  -- U2: the decision posted it, as the maker's posting
  if (select status from fin.voucher where id = v) <> 'posted' then raise exception 'FAIL U2: not posted by the approval'; end if;
  if (select posted_by from fin.voucher where id = v) is distinct from u then raise exception 'FAIL U2: posted_by must be the maker'; end if;
  if (select status from fin.approval where id = a2) <> 'used' then raise exception 'FAIL U2: approval not used up'; end if;

  -- H1: approved, but the automatic posting could not run (August is locked): the request stays approved; unchanged content posts by hand
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, narration) values (o, 'payment', '2025-08-02', vnd, bank, 70000, 'aug') returning id into v2;
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, narration) values (o, 'payment', '2025-09-02', vnd2, bank, 71000, 'sep') returning id into v3;
  perform pg_temp.as_user(u);
  r := fin.post_voucher(v2); a1 := substr(r, 9)::bigint;
  r := fin.post_voucher(v3); a2 := substr(r, 9)::bigint;
  perform fin.lock_period(o, '2025-08-01', true);
  perform fin.lock_period(o, '2025-09-01', true);
  perform pg_temp.as_user(u2);
  perform fin.approval_decide(a1, true);
  perform fin.approval_decide(a2, true);
  if (select status from fin.approval where id = a1) <> 'approved' or (select status from fin.voucher where id = v2) <> 'draft'
     or (select reason from fin.approval where id = a1) not like 'Approved. Not posted automatically%' then raise exception 'FAIL U2: failed autopost must leave the request approved'; end if;
  update fin.period set status = 'open' where org_id = o and month in ('2025-08-01', '2025-09-01');
  perform pg_temp.as_user(u);
  r := fin.post_voucher(v3);                                  -- unchanged: uses the approval
  if r not like 'PAY/%' or (select status from fin.approval where id = a2) <> 'used' then raise exception 'FAIL H1: unchanged approved voucher: %', r; end if;
  update fin.voucher set narration = 'aug, changed after approval' where id = v2;
  r := fin.post_voucher(v2);                                  -- changed after the approval: asks again
  if r not like 'pending:%' or substr(r, 9)::bigint = a1 or (select status from fin.approval where id = a1) <> 'cancelled' then raise exception 'FAIL H1: changed after approval posted: %', r; end if;
  delete from fin.allocation where voucher_id = v2; delete from fin.voucher where id = v2;

  -- H1: opening balances: changed after the request, the request is made again
  insert into fin.opening_balance (org_id, fy, account_id, debit) values (o, '2025-26', bank, 500);
  insert into fin.opening_balance (org_id, fy, account_id, credit) values (o, '2025-26', eq, 500);
  r := fin.post_opening(o, '2025-26');
  if r not like 'pending:%' then raise exception 'FAIL H1: opening should wait, got %', r; end if;
  a1 := substr(r, 9)::bigint;
  perform pg_temp.as_user(u2);
  perform fin.approval_decide(a1, true);
  perform pg_temp.as_user(u);
  update fin.opening_balance set debit = 600 where org_id = o and fy = '2025-26' and account_id = bank;
  update fin.opening_balance set credit = 600 where org_id = o and fy = '2025-26' and account_id = eq;
  r := fin.post_opening(o, '2025-26');
  if r not like 'pending:%' or substr(r, 9)::bigint = a1 or (select status from fin.approval where id = a1) <> 'cancelled' then raise exception 'FAIL H1: opening changed after approval: %', r; end if;

  -- H3: a journal that pays out of the bank counts as a payment; small ones go through; money coming in is not held
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', '2025-10-01', 'Expense paid by journal') returning id into vj;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, vj, 1, ex, 900000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, vj, 2, bank, 900000);
  r := fin.post_voucher(vj);
  if r not like 'pending:%' then raise exception 'FAIL H3: 9 lakh journal out of the bank went through: %', r; end if;
  if (select kind from fin.approval where id = substr(r, 9)::bigint) <> 'payment' then raise exception 'FAIL H3: should be held as a payment'; end if;
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-10-02') returning id into vj;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, vj, 1, ex, 40000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, vj, 2, bank, 40000);
  if fin.post_voucher(vj) like 'pending:%' then raise exception 'FAIL H3: 40,000 journal held'; end if;
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-10-03') returning id into vj;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, vj, 1, bank, 900000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, vj, 2, eq, 900000);
  if fin.post_voucher(vj) like 'pending:%' then raise exception 'FAIL H3: money coming in held'; end if;
  -- H3: payments to one party on one day are added up (30,000 + 30,000 > 50,000), another party is counted separately
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'payment', '2025-10-05', vnd, bank, 30000) returning id into v;
  if fin.post_voucher(v) like 'pending:%' then raise exception 'FAIL H3: first 30,000 held'; end if;
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'payment', '2025-10-05', vnd, bank, 30000) returning id into v;
  if fin.post_voucher(v) not like 'pending:%' then raise exception 'FAIL H3: split payment not caught'; end if;
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'payment', '2025-10-05', vnd2, bank, 30000) returning id into v;
  if fin.post_voucher(v) like 'pending:%' then raise exception 'FAIL H3: other party held'; end if;

  -- H3: with the journal rule on, fee entries still post (they are system postings), including a refund day that credits the bank
  perform fin.approval_policy_set(o, 'journal', true, null, 'approver');
  vj := fin._fee_journal(o, '2025-10-10', 'Fees', jsonb_build_array(jsonb_build_object('account_id', bank, 'debit', 100000), jsonb_build_object('account_id', inc, 'credit', 100000)));
  if (select status from fin.voucher where id = vj) <> 'posted' then raise exception 'FAIL H3: fee journal not posted with the journal rule on'; end if;
  vj := fin._fee_journal(o, '2025-10-11', 'Refunds', jsonb_build_array(jsonb_build_object('account_id', inc, 'debit', 80000), jsonb_build_object('account_id', bank, 'credit', 80000)));
  if (select status from fin.voucher where id = vj) <> 'posted' then raise exception 'FAIL H3: fee refund journal not posted'; end if;
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-10-12') returning id into vj;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, vj, 1, ex, 5000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, vj, 2, bank, 5000);
  if fin.post_voucher(vj) not like 'pending:%' then raise exception 'FAIL H3: a person''s journal must wait with the rule on'; end if;
  delete from fin.journal_line where voucher_id = vj; delete from fin.voucher where id = vj;
  perform fin.approval_policy_set(o, 'journal', false, null, 'approver');

  -- M2: cancelling a posted voucher waits when the owner switched that on; the maker repeats it after the approval
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-10-13') returning id into vj;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, vj, 1, ex, 1000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, vj, 2, eq, 1000);
  perform fin.post_voucher(vj);
  -- 0643 made this rule on by default (earlier-month cancels wait), so the owner switches it off explicitly here
  perform fin.approval_policy_set(o, 'voucher_cancel', false, null, 'approver');
  if fin.cancel_voucher(vj) is not null then raise exception 'FAIL M2: cancel held with the rule off'; end if;
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-10-14') returning id into vj;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, vj, 1, ex, 1000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, vj, 2, eq, 1000);
  perform fin.post_voucher(vj);
  perform fin.approval_policy_set(o, 'voucher_cancel', true, null, 'approver');
  r := fin.cancel_voucher(vj);
  if r not like 'pending:%' or (select status from fin.voucher where id = vj) <> 'posted' then raise exception 'FAIL M2: cancel should wait: %', r; end if;
  perform pg_temp.as_user(u2);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  perform pg_temp.as_user(u);
  r := fin.cancel_voucher(vj);
  if r is not null or (select status from fin.voucher where id = vj) <> 'cancelled' then raise exception 'FAIL M2: cancel after approval: % %', r, (select status from fin.voucher where id = vj); end if;
  perform fin.approval_policy_set(o, 'voucher_cancel', false, null, 'approver');

  -- M2: bank, gateway and tax details wait when the owner switched master edits on
  perform fin.approval_policy_set(o, 'master_edit', true, null, 'approver');
  r := fin.tax_profile_save(o, 'regular', 'ineligible', null, null);
  if r not like 'pending:%' then raise exception 'FAIL M2: tax profile change should wait: %', r; end if;
  r := fin.party_bank_save(vnd, 'Vendor One', '123456789012', 'HDFC0001234', 'Test Bank');
  if r not like 'pending:%' then raise exception 'FAIL M2: bank details change should wait: %', r; end if;
  perform pg_temp.as_user(u2);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  perform pg_temp.as_user(u);
  if fin.party_bank_save(vnd, 'Vendor One', '123456789012', 'HDFC0001234', 'Test Bank') is not null then raise exception 'FAIL M2: bank details after approval'; end if;
  if fin.party_bank_save(vnd, 'Vendor One', '123456789013', 'HDFC0001234', 'Test Bank') not like 'pending:%' then raise exception 'FAIL M2: different details need their own approval'; end if;
  perform fin.approval_policy_set(o, 'master_edit', false, null, 'approver');
  if fin.tax_profile_save(o, 'regular', 'ineligible', null, null) is not null then raise exception 'FAIL M2: tax profile with the rule off'; end if;
  raise notice 'approvals tests passed';
end $$;

-- ================================================================ H5: TDS threshold arithmetic, worked by hand
-- Section 1027 (fees for professional services): yearly limit 50,000, rate 10%. Section 1024 (contractor, company): single limit 30,000,
-- yearly limit 100,000, rate 2%.
do $$
declare
  o uuid := pg_temp.g('o'); u uuid := pg_temp.g('u');
  p1 bigint; p2 bigint; c jsonb; d date := date '2026-07-15';
begin
  perform pg_temp.as_user(u);
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Pro One') returning id into p1;
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Contractor Two') returning id into p2;
  insert into fin.party_tax (org_id, party_id, pan, gst_registration) values (o, p1, 'AAACD0001D', 'registered'), (o, p2, 'AAACD0002D', 'registered');
  -- case A. Two payments of 20,000 were below the limit; they were recorded without a bill (voucher_id null)
  insert into fin.tds_deduction (org_id, party_id, section_code, credit_date, deduct_date, amount_paid, tax_base, rate, tds_amount, reason, tax_year, quarter)
  values (o, p1, '1027', '2026-06-01', '2026-06-01', 20000, 0, 0, 0, 'Y', fin.tds_ty(d), fin.tds_quarter(d)),
         (o, p1, '1027', '2026-06-10', '2026-06-10', 20000, 0, 0, 0, 'Y', fin.tds_ty(d), fin.tds_quarter(d));
  -- 8,000 more: 40,000 + 8,000 = 48,000, still under 50,000: no tax, and the earlier 40,000 is seen (it was dropped before: null exclude)
  c := fin._tds_calc(o, p1, '1027', d, 8000, null);
  if (c ->> 'prior')::numeric <> 40000 or (c ->> 'tds')::numeric <> 0 or c ->> 'reason' <> 'Y' then raise exception 'FAIL H5 under-deduction: %', c; end if;
  -- 15,000: 55,000 > 50,000. Tax on 15,000 + 40,000 = 55,000 at 10% = 5,500
  c := fin._tds_calc(o, p1, '1027', d, 15000, null);
  if (c ->> 'tax_base')::numeric <> 55000 or (c ->> 'tds')::numeric <> 5500 then raise exception 'FAIL H5 crossing: %', c; end if;
  insert into fin.tds_deduction (org_id, party_id, section_code, credit_date, deduct_date, amount_paid, tax_base, rate, tds_amount, tax_year, quarter)
  values (o, p1, '1027', d, d, 15000, 55000, 10, 5500, fin.tds_ty(d), fin.tds_quarter(d));
  -- next, 10,000: the 40,000 was taken in above, so tax on 10,000 only = 1,000 (it used to be 10,000 + 40,000 -> 5,000)
  c := fin._tds_calc(o, p1, '1027', d + 5, 10000, null);
  if (c ->> 'tax_base')::numeric <> 10000 or (c ->> 'tds')::numeric <> 1000 then raise exception 'FAIL H5 over-deduction: %', c; end if;
  -- cancelling the crossing deduction puts the 40,000 back by itself
  update fin.tds_deduction set status = 'cancelled' where org_id = o and party_id = p1 and amount_paid = 15000;
  c := fin._tds_calc(o, p1, '1027', d, 15000, null);
  if (c ->> 'tax_base')::numeric <> 55000 or (c ->> 'tds')::numeric <> 5500 then raise exception 'FAIL H5 after cancel: %', c; end if;
  -- case B. One payment of 20,000 under every limit
  insert into fin.tds_deduction (org_id, party_id, section_code, credit_date, deduct_date, amount_paid, tax_base, rate, tds_amount, reason, tax_year, quarter)
  values (o, p2, '1024', '2026-06-01', '2026-06-01', 20000, 0, 0, 0, 'Y', fin.tds_ty(d), fin.tds_quarter(d));
  c := fin._tds_calc(o, p2, '1024', d, 25000, null);
  if (c ->> 'tds')::numeric <> 0 or c ->> 'reason' <> 'Y' then raise exception 'FAIL H5 B1: %', c; end if;
  -- 31,000 is over the single limit: taxed on its own, 2% = 620 (earlier small payments are not pulled in: the year is at 51,000, under 100,000)
  c := fin._tds_calc(o, p2, '1024', d, 31000, null);
  if (c ->> 'tax_base')::numeric <> 31000 or (c ->> 'tds')::numeric <> 620 then raise exception 'FAIL H5 B2: %', c; end if;
  insert into fin.tds_deduction (org_id, party_id, section_code, credit_date, deduct_date, amount_paid, tax_base, rate, tds_amount, tax_year, quarter)
  values (o, p2, '1024', d, d, 31000, 31000, 2, 620, fin.tds_ty(d), fin.tds_quarter(d));
  -- 60,000 takes the year to 111,000, over 100,000: the 20,000 paid earlier (never taxed) is pulled in: 80,000 at 2% = 1,600
  c := fin._tds_calc(o, p2, '1024', d + 1, 60000, null);
  if (c ->> 'tax_base')::numeric <> 80000 or (c ->> 'tds')::numeric <> 1600 then raise exception 'FAIL H5 B3: %', c; end if;
  raise notice 'TDS tests passed';
end $$;

-- ================================================================ M1, M4, M5, M6, M7, Low
do $$
declare
  o uuid := pg_temp.g('o'); u uuid := pg_temp.g('u'); u2 uuid := pg_temp.g('u2'); ux uuid := pg_temp.g('ux'); uy uuid := pg_temp.g('uy'); po uuid := pg_temp.g('po');
  bank bigint; v bigint; r text; a1 bigint; ba bigint; pb bigint; vv bigint;
begin
  select id into bank from fin.account where org_id = o and code = '1121';
  -- M1: the lock date moves only through fin.books_lock_set
  perform pg_temp.as_user(u);
  set local role authenticated;
  if pg_temp.denied(format($f$update fin.settings set books_locked_until = date '2025-04-30' where org_id = %L$f$, o)) is not true then raise exception 'FAIL M1: direct update of the lock date'; end if;
  reset role;
  if fin.books_lock_set(o, date '2025-05-31') is not null then raise exception 'FAIL M1: locking should not wait'; end if;
  if (select books_locked_until from fin.settings where org_id = o) <> date '2025-05-31' then raise exception 'FAIL M1: lock not set'; end if;
  r := fin.books_lock_set(o, date '2025-03-31', 'Reopen for an audit entry');
  if r not like 'pending:%' or (select books_locked_until from fin.settings where org_id = o) <> date '2025-05-31' then raise exception 'FAIL M1: opening books must wait: %', r; end if;
  perform pg_temp.as_user(u2);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  perform pg_temp.as_user(u);
  r := fin.books_lock_set(o, date '2025-03-31', 'Reopen for an audit entry');
  if r is not null or (select books_locked_until from fin.settings where org_id = o) <> date '2025-03-31' then raise exception 'FAIL M1: after approval: %', r; end if;
  -- a plain settings save (other columns) still works
  set local role authenticated;
  update fin.settings set legal_name = 'Sample - 0339 trust' where org_id = o;
  reset role;

  -- M4: nobody writes fin.team; only the owner makes an Approver or Finance Head
  perform pg_temp.as_user(u2);
  set local role authenticated;
  if pg_temp.denied(format($f$insert into fin.team (org_id, user_id, role) values (%L, %L, 'admin')$f$, o, ux)) is not true then raise exception 'FAIL M4: fin.team written'; end if;
  if pg_temp.denied(format($f$select fin.grant_role(%L, 'new-0339@example.test', 'approver')$f$, o)) is not true then raise exception 'FAIL M4: a Finance Head made an Approver'; end if;
  if pg_temp.denied(format($f$select fin.grant_role(%L, 'new-0339@example.test', 'finance_head')$f$, o)) is not true then raise exception 'FAIL M4: a Finance Head made a Finance Head'; end if;
  if pg_temp.denied(format($f$select fin.grant_role(%L, 'new-0339@example.test', 'viewer')$f$, o)) is not false then raise exception 'FAIL M4: a Finance Head could not give viewer'; end if;
  reset role;
  perform pg_temp.as_user(u);
  perform fin.grant_role(o, 'new-0339@example.test', 'approver');
  if not exists (select 1 from fin.role_grant where org_id = o and user_id = uy and role = 'approver') then raise exception 'FAIL M4: owner could not make an Approver'; end if;

  -- M5: a browser cannot say a payment link is paid
  if has_function_privilege('authenticated', 'fin.pay_link_sync(bigint,text,bigint,text)', 'execute') then raise exception 'FAIL M5: pay_link_sync open'; end if;
  if has_function_privilege('authenticated', 'fin.pay_link_svc_sync(uuid,bigint,text,bigint,text)', 'execute')
     or not has_function_privilege('service_role', 'fin.pay_link_svc_sync(uuid,bigint,text,bigint,text)', 'execute') then raise exception 'FAIL M5: service function grants'; end if;

  -- M6: the Eternity operator sees but does not change, unless the owner gives a time-limited support grant
  insert into public.platform_owner (email) values ('po-0339@example.test');
  perform pg_temp.as_user(po);
  if fin.role(o) is distinct from 'viewer' then raise exception 'FAIL M6: operator role %', fin.role(o); end if;
  set local role authenticated;
  if pg_temp.denied(format($f$insert into fin.party (org_id, kind, name) values (%L, 'vendor', 'By the operator')$f$, o)) is not true then raise exception 'FAIL M6: operator wrote'; end if;
  if pg_temp.denied(format($f$select fin.support_access_set(%L, 3, 'sneaky')$f$, o)) is not true then raise exception 'FAIL M6: operator gave itself access'; end if;
  reset role;
  perform pg_temp.as_user(u2);
  if (select pg_temp.denied(format($f$select fin.support_access_set(%L, 3, 'a finance head cannot')$f$, o))) is not true then raise exception 'FAIL M6: finance head gave support access'; end if;
  perform pg_temp.as_user(u);
  perform fin.support_access_set(o, 3, 'Help with a Tally import');
  perform pg_temp.as_user(po);
  if fin.role(o) is distinct from 'admin' then raise exception 'FAIL M6: support grant not honoured'; end if;
  perform pg_temp.as_user(u);
  perform fin.support_access_set(o, 0, null);
  perform pg_temp.as_user(po);
  if fin.role(o) is distinct from 'viewer' then raise exception 'FAIL M6: support grant not taken back'; end if;

  -- M7: Tally import limits
  perform pg_temp.as_user(u);
  begin perform fin.import_tally_stage(o, '<ENVELOPE>' || repeat('<VOUCHER></VOUCHER>', 8001) || '</ENVELOPE>', 'x.xml'); raise exception 'FAIL M7: 8001 vouchers accepted';
  exception when others then if sqlerrm not like '%too many vouchers%' then raise; end if; end;
  begin perform fin.import_tally_stage(o, repeat('x', 6000001), 'x.xml'); raise exception 'FAIL M7: 6 MB file accepted';
  exception when others then if sqlerrm not like '%too large%' then raise; end if; end;

  -- Low: a stranger gets nothing from fin.postable / fin.outstanding
  select id into v from fin.voucher where org_id = o and kind = 'payment' and status = 'posted' limit 1;
  perform pg_temp.as_user(u);
  if fin.outstanding(v) is null or not fin.postable(o, bank) then raise exception 'FAIL Low: member answers'; end if;
  perform pg_temp.as_user(ux);
  if fin.outstanding(v) is not null or fin.postable(o, bank) then raise exception 'FAIL Low: stranger answers'; end if;

  -- Low: moving a batch to approved uses the approval up
  perform pg_temp.as_user(u);
  insert into fin.bank_account (org_id, account_id, label) values (o, bank, 'Main') returning id into ba;
  insert into fin.approval (org_id, kind, ref, amount, checker_role, status, maker_id, checker_id, decided_at) values (o, 'bank_file', 'batch:0339', 100, 'approver', 'approved', u, u2, now()) returning id into a1;
  insert into fin.pay_batch (org_id, bank_account_id, title, value_date, status, approval_id) values (o, ba, 'T', '2025-10-20', 'submitted', a1) returning id into pb;
  r := fin.pay_batch_sync(pb);
  if r <> 'approved' or (select status from fin.approval where id = a1) <> 'used' then raise exception 'FAIL Low: batch approval not used up: %', r; end if;
  raise notice 'access tests passed';
end $$;

-- ================================================================ H4: nightly fee posting continues past a failing school
-- School 9100001 has an inactive income account (fails), 9100002 is fine with the journal rule on, 9100003 is read-only (trial ended),
-- 9100004 has locked months (re-dated into the first open day). Foreign keys are switched off for the synthetic payments only.
do $$
declare
  s_bad constant bigint := 9100001; s_ok constant bigint := 9100002; s_ro constant bigint := 9100003; s_lock constant bigint := 9100004;
  ob uuid := gen_random_uuid(); ok_ uuid := gen_random_uuid(); orr uuid := gen_random_uuid(); ol uuid := gen_random_uuid();
  uo uuid := gen_random_uuid(); n int; r int; i int; o uuid; s bigint; v_date date; v_status text;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (uo, 'fees-0339@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  i := 0;
  foreach o in array array[ob, ok_, orr, ol] loop
    i := i + 1;
    insert into core.organisation (id, name) values (o, 'Sample - 0339 fees ' || i);
    insert into core.subscription (org_id, product_code, status, trial_ends_at) values (o, 'finance', case when o = orr then 'trial' else 'active' end, case when o = orr then now() - interval '2 days' end);
    insert into core.membership (org_id, user_id, role, status) values (o, uo, 'owner', 'active');
  end loop;
  -- the read-only organisation must be set up while it can still be written: set up first, then end the trial
  update core.subscription set trial_ends_at = now() + interval '1 day' where org_id = orr and product_code = 'finance';
  perform pg_temp.as_user(uo);
  foreach o in array array[ob, ok_, orr, ol] loop perform fin.setup(o, '29', null); end loop;
  update core.subscription set trial_ends_at = now() - interval '2 days' where org_id = orr and product_code = 'finance';
  if fin.writable(orr) then raise exception 'FAIL fixture: read-only organisation is writable'; end if;
  perform set_config('request.jwt.claims', '', true);

  update fin.account set active = false where org_id = ob and code = '4100';
  update fin.settings set books_locked_until = date '2025-11-30' where org_id = ol;
  insert into fin.period (org_id, month, status, reason) values (ol, '2025-12-01', 'locked', 'test');

  set local session_replication_role = replica;
  i := 0;
  foreach s in array array[s_bad, s_ok, s_ro, s_lock] loop
    i := i + 1;
    o := case s when s_bad then ob when s_ok then ok_ when s_ro then orr else ol end;
    insert into public.school (id, name, slug, org_id) overriding system value values (s, 'Sample 0339 school ' || i, 'sample-0339-' || i, o);
    insert into fees.fee_invoice (id, student_id, academic_year_id, title, amount, due_date, school_id) overriding system value
      values (s, s, 1, 'Fees', 100000, '2025-11-30', s);
    insert into fees.fee_payment (id, invoice_id, student_id, amount, paid_on, mode, receipt_no, school_id, is_refund, created_at) overriding system value values
      (s * 10 + 1, s, s, 1000, '2025-11-03', 'cash', 'R-' || s || '-1', s, false, now() - interval '3 days'),
      (s * 10 + 2, s, s, 2000, '2025-11-04', 'upi', 'R-' || s || '-2', s, false, now() - interval '3 days');
  end loop;
  -- the good school also has a refund day that credits the bank by more than the payment limit
  -- (0640: a refund row carries kind = 'refund')
  insert into fees.fee_payment (id, invoice_id, student_id, amount, paid_on, mode, receipt_no, school_id, is_refund, kind, created_at) overriding system value
    values (s_ok * 10 + 3, s_ok, s_ok, 60000, '2025-11-06', 'upi', 'R-ok-3', s_ok, true, 'refund', now() - interval '3 days');

  -- the journal rule is on for the good school
  insert into fin.approval_policy (org_id, kind, required, threshold, checker_role) values (ok_, 'journal', true, null, 'approver')
    on conflict (org_id, kind) do update set required = true, threshold = null;

  r := public.post_fees_to_finance();                       -- the whole run: must not stop at the failing school
  -- good school: both days and the refund day posted, journal rule or not
  select count(*) into n from fees.fee_payment where school_id = s_ok and fin_voucher_id > 0;
  if n <> 3 then raise exception 'FAIL H4: good school posted % of 3 payments (run % ; errors: %)', n, r, (select string_agg(school_id || ' ' || coalesce(paid_on::text, '-') || ' ' || message, ' | ') from fin.fee_sync_error); end if;
  if (select count(*) from fin.voucher where org_id = ok_ and status = 'posted' and narration like 'Fee collections%') <> 3 then raise exception 'FAIL H4: good school vouchers'; end if;
  -- failing school: nothing posted, one error recorded for the day
  if exists (select 1 from fees.fee_payment where school_id = s_bad and fin_voucher_id is not null) then raise exception 'FAIL H4: failing school posted'; end if;
  select count(*) into n from fin.fee_sync_error where school_id = s_bad and resolved_at is null;
  if n <> 2 then raise exception 'FAIL H4: error rows for the failing school: %', n; end if;
  -- read-only school: skipped, no error, payments wait
  if exists (select 1 from fees.fee_payment where school_id = s_ro and fin_voucher_id is not null) or exists (select 1 from fin.fee_sync_error where school_id = s_ro) then raise exception 'FAIL H4: read-only school'; end if;
  -- locked months: dated into the first open day (November is locked up to the 30th, December is locked: January 1st)
  select count(*) into n from fees.fee_payment where school_id = s_lock and fin_voucher_id > 0;
  if n <> 2 then raise exception 'FAIL H4: locked school posted % of 2', n; end if;
  if (select count(*) from fin.voucher where org_id = ol and status = 'posted' and date = date '2026-01-01') <> 2 then raise exception 'FAIL H4: locked school date'; end if;
  -- a second run adds a try to the errors and posts nothing new
  r := public.post_fees_to_finance();
  if (select max(tries) from fin.fee_sync_error where school_id = s_bad) <> 2 then raise exception 'FAIL H4: tries not counted'; end if;
  -- the account is fixed: the next run posts and the errors are cleared
  update fin.account set active = true where org_id = ob and code = '4100';
  r := public.post_fees_to_finance(s_bad);
  if exists (select 1 from fin.fee_sync_error where school_id = s_bad and resolved_at is null) or (select count(*) from fees.fee_payment where school_id = s_bad and fin_voucher_id > 0) <> 2 then raise exception 'FAIL H4: recovery'; end if;
  -- the read-only school posts once its books are writable again
  update core.subscription set trial_ends_at = now() + interval '5 days' where org_id = orr and product_code = 'finance';
  r := public.post_fees_to_finance(s_ro);
  if (select count(*) from fees.fee_payment where school_id = s_ro and fin_voucher_id > 0) <> 2 then raise exception 'FAIL H4: read-only school after renewal'; end if;
  set local session_replication_role = origin;
  raise notice 'fee sync tests passed';
end $$;

-- ================================================================ U3: the demo rebuild has every role's data
do $$
declare r jsonb; o uuid; n int;
begin
  perform set_config('request.jwt.claims', '', true);
  r := fin.demo_rebuild();
  if r is null then raise notice 'demo logins are not there: demo checks skipped'; return; end if;
  if r -> 'extensions_failed' <> '[]'::jsonb then raise exception 'FAIL U3: extensions failed: %', r -> 'extensions_failed'; end if;
  o := (r ->> 'org')::uuid;
  if (select count(*) from fin.bank_account where org_id = o) <> 1 then raise exception 'FAIL U3: bank account'; end if;
  if (select count(*) from fin.bank_statement_line where org_id = o) < 15 then raise exception 'FAIL U3: statement lines'; end if;
  if (select count(*) from fin.bank_match where org_id = o) < 2 then raise exception 'FAIL U3: nothing matched'; end if;
  if (select count(*) from fin.payer where org_id = o) < 30 then raise exception 'FAIL U3: payers'; end if;
  if (select count(*) from fin.fee_demand where org_id = o) < 30 then raise exception 'FAIL U3: demands'; end if;
  if (select count(*) from fin.fee_receipt where org_id = o) < 10 then raise exception 'FAIL U3: receipts'; end if;
  if (select tan from fin.tax_profile where org_id = o) is null or (select d_addr1 from fin.tax_profile where org_id = o) is null then raise exception 'FAIL U3: deductor details'; end if;
  if (select count(*) from fin.voucher where org_id = o and status = 'posted' and kind = 'journal' and narration = 'Salaries paid') <> 3 then raise exception 'FAIL U3: salary journals held by approval'; end if;
  raise notice 'demo tests passed: %', r;
end $$;
