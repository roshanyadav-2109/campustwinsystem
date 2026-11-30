-- self-test for 0328 (reports): run after 0327 inside a rolled-back transaction by dry-run.py
do $$
declare
  u uuid := gen_random_uuid(); o uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  cash bigint; bank bigint; recv bigint; inc bigint; exp bigint; eq bigint; ffund bigint; fnd bigint; fix bigint;
  pty bigint; v bigint; r text; d numeric; c numeric; x numeric; y numeric; n int;
  sa numeric; sl numeric;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'adm-0328@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (u2, 'out-0328@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0328');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  perform fin.setup(o, '29', null);
  perform fin.approval_policy_set(o, 'opening_balance', false, null, 'finance_head');
  perform fin.approval_policy_set(o, 'year_close', false, null, 'finance_head');
  perform fin.approval_policy_set(o, 'period_unlock', false, null, 'finance_head');
  select id into cash from fin.account where org_id = o and code = '1110';
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into recv from fin.account where org_id = o and code = '1130';
  select id into inc  from fin.account where org_id = o and code = '4100';
  select id into exp  from fin.account where org_id = o and code = '5200';
  select id into eq   from fin.account where org_id = o and code = '3100';
  select id into fix  from fin.account where org_id = o and code = '1210';
  insert into fin.account (org_id, code, name, root_type, parent_id) values (o, '3300', 'Scholarship fund', 'equity', (select id from fin.account where org_id = o and code = '3000')) returning id into ffund;
  insert into fin.fund (org_id, code, name, kind, surplus_account_id) values (o, 'SCH', 'Scholarship fund', 'restricted', ffund) returning id into fnd;
  insert into fin.party (org_id, kind, name) values (o, 'customer', 'Parent A') returning id into pty;

  -- opening 100000 bank = 100000 corpus
  insert into fin.opening_balance (org_id, fy, account_id, debit) values (o, '2025-26', bank, 100000);
  insert into fin.opening_balance (org_id, fy, account_id, credit) values (o, '2025-26', eq, 100000);
  perform fin.post_opening(o, '2025-26');
  -- fees invoiced and received (general fund)
  insert into fin.voucher (org_id, kind, date, party_id) values (o, 'sales_invoice', '2025-06-10', pty) returning id into v;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate) values (o, v, 1, 'Fee', inc, 1, 1000);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'receipt', '2025-06-25', pty, bank, 700) returning id into v;
  insert into fin.allocation (org_id, voucher_id, against_id, amount) values (o, v, (select id from fin.voucher where org_id = o and kind = 'sales_invoice'), 700);
  perform fin.post_voucher(v);
  -- rent paid in cash by journal (expense 300), restricted-fund donation 5000 into bank, restricted spend 800, fixed asset bought 2000 from bank
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-07-01') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, v, 1, exp, 300);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, v, 2, bank, 300);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-08-01') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, v, 1, bank, 5000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit, fund_id) values (o, v, 2, (select id from fin.account where org_id = o and code = '4300'), 5000, fnd);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-09-01') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, fund_id) values (o, v, 1, exp, 800, fnd);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, v, 2, bank, 800);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-10-01') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, v, 1, fix, 2000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, v, 2, bank, 2000);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, cash_account_id, to_account_id, amount) values (o, 'contra', '2025-11-01', bank, cash, 1500) returning id into v;
  perform fin.post_voucher(v);

  -- a signed-in user with no role sees nothing
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u2, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  if (select count(*) from fin.rpt_trial_balance(o, '2025-04-01', '2026-03-31')) <> 0
     or (select count(*) from fin.rpt_day_book(o, '2025-04-01', '2026-03-31')) <> 0
     or (select count(*) from fin.rpt_balance_sheet(o, '2026-03-31')) <> 0 then raise exception 'outsider sees reports'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);

  -- check the same things before and after closing the year
  for n in 1..2 loop
    -- trial balance: openings, movement and closings all balance
    select sum(opening), sum(debit) - sum(credit), sum(closing) into x, y, d from fin.rpt_trial_balance(o, '2025-04-01', '2026-03-31');
    if x <> 0 or y <> 0 or d <> 0 then raise exception 'TB out of balance (round %): % % %', n, x, y, d; end if;
    select sum(opening), sum(debit) - sum(credit), sum(closing) into x, y, d from fin.rpt_trial_balance(o, '2025-09-01', '2025-09-30');
    if x <> 0 or y <> 0 or d <> 0 then raise exception 'TB month out of balance (round %): % % %', n, x, y, d; end if;
    select sum(opening), sum(closing) into x, d from fin.rpt_trial_balance(o, '2026-04-01', '2026-06-30');
    if x <> 0 or d <> 0 then raise exception 'TB next year out of balance (round %): % %', n, x, d; end if;

    -- P&L: income 1000 + 5000, expense 300 + 800; ties to the trial balance movement
    select coalesce(sum(amount) filter (where root_type = 'income'), 0), coalesce(sum(amount) filter (where root_type = 'expense'), 0) into x, y from fin.rpt_pnl(o, '2025-04-01', '2026-03-31');
    if x <> 6000 or y <> 1100 then raise exception 'P&L wrong (round %): % %', n, x, y; end if;
    select coalesce(sum(credit - debit) filter (where root_type = 'income'), 0), coalesce(sum(debit - credit) filter (where root_type = 'expense'), 0) into c, d from fin.rpt_trial_balance(o, '2025-04-01', '2026-03-31');
    if c <> x or d <> y then raise exception 'P&L does not tie to TB (round %)', n; end if;
    select coalesce(sum(amount), 0) into x from fin.rpt_pnl(o, '2025-04-01', '2026-03-31', null, fnd);
    if x <> 5800 then raise exception 'fund P&L (round %): %', n, x; end if;

    -- balance sheet, both formats, balances
    select coalesce(sum(amount) filter (where sort in (10, 20)), 0), coalesce(sum(amount) filter (where sort >= 30), 0) into sa, sl from fin.rpt_balance_sheet(o, '2026-03-31', 'standard');
    -- assets: bank 100000+700-300+5000-800-2000-1500 = 101100, cash 1500, receivable 300, fixed 2000 = 104900
    if sa <> sl or sa <> 104900 then raise exception 'standard balance sheet (round %): assets % vs %', n, sa, sl; end if;
    select coalesce(sum(amount) filter (where sort in (10, 20)), 0), coalesce(sum(amount) filter (where sort >= 30), 0) into sa, sl from fin.rpt_balance_sheet(o, '2026-03-31', 'trust');
    if sa <> sl or sa <> 104900 then raise exception 'trust balance sheet (round %): % vs %', n, sa, sl; end if;
    if (select amount from fin.rpt_balance_sheet(o, '2026-03-31', 'trust') where sort = 45 and code = 'SCH') <> 4200 then raise exception 'restricted fund line (round %)', n; end if;

    -- receipts and payments: opening + receipts - payments = closing
    select coalesce(sum(amount) filter (where side = 'opening'), 0) + coalesce(sum(amount) filter (where side = 'receipt'), 0) - coalesce(sum(amount) filter (where side = 'payment'), 0)
           - coalesce(sum(amount) filter (where side = 'closing'), 0), coalesce(sum(amount) filter (where side = 'closing'), 0)
      into x, y from fin.rpt_receipts_payments(o, '2025-04-01', '2026-03-31');
    if x <> 0 or y <> 101100 + 1500 then raise exception 'R&P (round %): diff % closing %', n, x, y; end if;
    -- the contra is not a receipt or payment
    select coalesce(sum(amount), 0) into x from fin.rpt_receipts_payments(o, '2025-11-01', '2025-11-30') where side in ('receipt', 'payment');
    if x <> 0 then raise exception 'contra counted in R&P'; end if;

    -- bank ledger ends at TB closing; bank book with type gives the same last balance
    select balance into x from fin.rpt_ledger(o, '2025-04-01', '2026-03-31', bank) order by date desc nulls last, entry_id desc nulls last limit 1;
    select closing into y from fin.rpt_trial_balance(o, '2025-04-01', '2026-03-31') where account_id = bank;
    if x <> y then raise exception 'ledger end % vs TB %', x, y; end if;
    select count(*) into c from fin.rpt_ledger(o, '2025-04-01', '2026-03-31', null, 'bank') where row_type = 'entry';
    if c <> 6 then raise exception 'bank book entries %', c; end if;
    select balance into x from fin.rpt_ledger(o, '2025-04-01', '2026-03-31', bank) where row_type = 'opening';
    if x <> 100000 then raise exception 'ledger opening %', x; end if;
    -- party filter
    select count(*) into c from fin.rpt_ledger(o, '2025-04-01', '2026-03-31', recv, null, pty);
    if c <> 3 then raise exception 'receivable ledger rows %', c; end if;

    -- day book lists every posted voucher of the year (opening excluded by date? it is dated 1 Apr: included)
    select count(*) into c from fin.rpt_day_book(o, '2025-04-01', '2026-03-31');
    if c < 8 then raise exception 'day book rows %', c; end if;
    select count(*) into c from fin.rpt_day_book(o, '2025-04-01', '2026-03-31', array['contra']);
    if c <> 1 then raise exception 'day book kind filter %', c; end if;

    -- fund summary closing for the restricted fund
    select closing into x from fin.rpt_fund_summary(o, '2025-04-01', '2026-03-31') where code = 'SCH';
    if x <> 4200 then raise exception 'fund closing % (round %)', x, n; end if;

    if n = 1 then perform fin.close_year(o, '2025-26'); end if;
  end loop;
  raise notice '0328 tests passed';
end $$;
