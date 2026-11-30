-- self-test for 0327 (ledger core): run inside a rolled-back transaction by dry-run.py
do $$
declare
  u uuid := gen_random_uuid(); o uuid := gen_random_uuid();
  cash bigint; bank bigint; bank2 bigint; recv bigint; inc bigint; exp bigint; eq bigint;
  cc bigint; fnd bigint; pty bigint; vnd bigint;
  inv bigint; cn bigint; bill bigint; dn bigint; ct bigint; jv bigint; dr bigint; rc bigint;
  r text; n int; d numeric; c numeric;
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'adm-0327@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0327');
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
  insert into fin.account (org_id, code, name, root_type, account_type, parent_id) values (o, '1122', 'Second bank', 'asset', 'bank', (select id from fin.account where org_id = o and code = '1120')) returning id into bank2;
  insert into fin.party (org_id, kind, name) values (o, 'customer', 'Parent A') returning id into pty;
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Vendor V') returning id into vnd;
  insert into fin.cost_centre (org_id, code, name, category) values (o, 'ADM', 'Administration', 'Department') returning id into cc;
  insert into fin.fund (org_id, code, name, kind) values (o, 'GEN', 'General fund', 'general') returning id into fnd;

  -- opening balances for 2025-26: unbalanced refused, balanced posts, then frozen
  insert into fin.opening_balance (org_id, fy, account_id, debit) values (o, '2025-26', bank, 100000);
  insert into fin.opening_balance (org_id, fy, account_id, credit) values (o, '2025-26', eq, 90000);
  begin perform fin.post_opening(o, '2025-26'); raise exception 'unbalanced opening accepted';
  exception when others then if sqlerrm not like '%must be equal%' then raise; end if; end;
  insert into fin.opening_balance (org_id, fy, account_id, credit) values (o, '2025-26', eq, 10000);
  r := fin.post_opening(o, '2025-26');
  if r <> 'OB/2025-26/0001' then raise exception 'opening number %', r; end if;
  begin insert into fin.opening_balance (org_id, fy, account_id, debit) values (o, '2025-26', cash, 1); raise exception 'posted opening editable';
  exception when others then if sqlerrm not like '%are posted%' then raise; end if; end;
  begin perform fin.post_opening(o, '2025-26'); raise exception 'double opening';
  exception when others then if sqlerrm not like '%already posted%' then raise; end if; end;

  -- sales invoice 1000 + credit note 400 auto-matched, receipt 600
  insert into fin.voucher (org_id, kind, date, party_id) values (o, 'sales_invoice', '2025-06-10', pty) returning id into inv;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate) values (o, inv, 1, 'Fee', inc, 1, 1000);
  perform fin.post_voucher(inv);
  insert into fin.voucher (org_id, kind, date, party_id, original_id) values (o, 'credit_note', '2025-06-20', pty, inv) returning id into cn;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate) values (o, cn, 1, 'Concession', inc, 1, 400);
  r := fin.post_voucher(cn);
  if r <> 'CN/2025-26/0001' then raise exception 'cn number %', r; end if;
  if fin.outstanding(inv) <> 600 then raise exception 'outstanding after credit note %', fin.outstanding(inv); end if;
  select coalesce(sum(debit), 0) - coalesce(sum(credit), 0) into d from fin.gl_entry where voucher_id = cn and account_id = recv;
  if d <> -400 then raise exception 'credit note must credit receivable, got %', d; end if;
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'receipt', '2025-06-25', pty, bank, 600) returning id into rc;
  insert into fin.allocation (org_id, voucher_id, against_id, amount) values (o, rc, inv, 600);
  perform fin.post_voucher(rc);
  if fin.outstanding(inv) <> 0 then raise exception 'invoice not settled'; end if;

  -- purchase bill 500 + debit note 100
  insert into fin.voucher (org_id, kind, date, party_id) values (o, 'purchase_bill', '2025-07-01', vnd) returning id into bill;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, cost_centre_id) values (o, bill, 1, 'Rent', exp, 1, 500, cc);
  perform fin.post_voucher(bill);
  insert into fin.voucher (org_id, kind, date, party_id, original_id) values (o, 'debit_note', '2025-07-05', vnd, bill) returning id into dn;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate) values (o, dn, 1, 'Return', exp, 1, 100);
  perform fin.post_voucher(dn);
  if fin.outstanding(bill) <> 400 then raise exception 'bill outstanding %', fin.outstanding(bill); end if;
  -- a note against another party's invoice is refused
  insert into fin.voucher (org_id, kind, date, party_id, original_id) values (o, 'debit_note', '2025-07-06', vnd, inv) returning id into dr;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate) values (o, dr, 1, 'x', exp, 1, 10);
  begin perform fin.post_voucher(dr); raise exception 'wrong original accepted';
  exception when others then if sqlerrm not like '%must be a posted%' then raise; end if; end;
  delete from fin.voucher_item where voucher_id = dr; delete from fin.voucher where id = dr;

  -- contra bank -> bank2; income account refused
  insert into fin.voucher (org_id, kind, date, cash_account_id, to_account_id, amount) values (o, 'contra', '2025-08-01', bank, bank2, 5000) returning id into ct;
  r := fin.post_voucher(ct);
  if r <> 'CNT/2025-26/0001' then raise exception 'contra number %', r; end if;
  select coalesce(sum(debit - credit), 0) into d from fin.gl_entry where org_id = o and account_id = bank2;
  if d <> 5000 then raise exception 'contra bank2 %', d; end if;
  insert into fin.voucher (org_id, kind, date, cash_account_id, to_account_id, amount) values (o, 'contra', '2025-08-02', bank, inc, 5) returning id into ct;
  begin perform fin.post_voucher(ct); raise exception 'contra to income accepted';
  exception when others then if sqlerrm not like '%bank and cash%' then raise; end if; end;
  delete from fin.voucher where id = ct;

  -- cost centre required
  update fin.account set cost_centre_required = true where id = exp;
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-09-01') returning id into jv;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (o, jv, 1, exp, 300);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (o, jv, 2, cash, 300);
  begin perform fin.post_voucher(jv); raise exception 'missing cost centre accepted';
  exception when others then if sqlerrm not like '%cost centre%' then raise; end if; end;
  update fin.journal_line set cost_centre_id = cc where voucher_id = jv and line_no = 1;
  perform fin.post_voucher(jv);
  update fin.account set cost_centre_required = false where id = exp;
  if (select count(*) from fin.gl_entry where voucher_id = jv and cost_centre_id = cc) <> 1 then raise exception 'cost centre not on ledger'; end if;

  -- period lock: draft, move, cancel refused; unlock needs a reason
  perform fin.lock_period(o, '2025-10-15', true);
  begin insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-10-20'); raise exception 'draft in locked month';
  exception when others then if sqlerrm not like '%locked%' then raise; end if; end;
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2025-11-02') returning id into dr;
  begin update fin.voucher set date = '2025-10-03' where id = dr; raise exception 'draft moved into locked month';
  exception when others then if sqlerrm not like '%locked%' then raise; end if; end;
  delete from fin.voucher where id = dr;
  begin perform fin.lock_period(o, '2025-10-01', false); raise exception 'unlock without reason';
  exception when others then if sqlerrm not like '%reason%' then raise; end if; end;
  perform fin.lock_period(o, '2025-10-01', false, 'Correction needed');
  perform fin.lock_period(o, '2025-09-01', true);
  begin perform fin.cancel_voucher(jv); raise exception 'cancel in locked month';
  exception when others then if sqlerrm not like '%locked%' then raise; end if; end;
  perform fin.lock_period(o, '2025-09-01', false, 'Done checking');

  -- year close 2025-26: a draft blocks; remove it; close
  insert into fin.voucher (org_id, kind, date) values (o, 'journal', '2026-01-05') returning id into dr;
  begin perform fin.close_year(o, '2025-26'); raise exception 'closed with a draft';
  exception when others then if sqlerrm not like '%open items%' then raise; end if; end;
  delete from fin.voucher where id = dr;
  perform fin.close_year(o, '2025-26');
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into d, c from fin.gl_entry where org_id = o;
  if d <> c then raise exception 'ledger out of balance % %', d, c; end if;
  select coalesce(sum(g.debit - g.credit), 0) into d from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = o and a.root_type in ('income', 'expense');
  if d <> 0 then raise exception 'P&L not cleared by close: %', d; end if;
  -- income 1000-400 = 600; expense 500-100+300 = 700; deficit 100
  select coalesce(sum(credit - debit), 0) into d from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = o and a.code = '3200';
  if d <> -100 then raise exception 'surplus transferred %', d; end if;
  if (select surplus from fin.year_close where org_id = o and fy = '2025-26') <> -100 then raise exception 'year_close surplus'; end if;
  -- next year opens at the prior closing for every balance sheet account
  select count(*) into n from (
    select a.account_id from fin.trial_balance(o, '2025-04-01', '2026-03-31') a
    join fin.trial_balance(o, '2026-04-01', '2026-04-30') b using (account_id)
    where a.root_type in ('asset', 'liability', 'equity') and a.closing <> b.opening) x;
  if n <> 0 then raise exception 'next year opening differs from prior closing for % accounts', n; end if;
  -- closed year refuses posting and cancelling
  begin insert into fin.voucher (org_id, kind, date, party_id) values (o, 'sales_invoice', '2026-02-10', pty); raise exception 'draft in closed year';
  exception when others then if sqlerrm not like '%closed%' then raise; end if; end;
  begin perform fin.cancel_voucher(inv); raise exception 'cancelled in closed year';
  exception when others then if sqlerrm not like '%closed%' then raise; end if; end;
  begin perform fin.cancel_voucher((select voucher_id from fin.year_close where org_id = o and fy = '2025-26')); raise exception 'closing voucher cancelled directly';
  exception when others then if sqlerrm not like '%Reopen%' then raise; end if; end;
  begin perform fin.close_year(o, '2025-26'); raise exception 'closed twice';
  exception when others then if sqlerrm not like '%already closed%' then raise; end if; end;
  -- next year works; reopen order enforced
  insert into fin.voucher (org_id, kind, date, party_id) values (o, 'sales_invoice', '2026-05-10', pty) returning id into dr;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate) values (o, dr, 1, 'Fee', inc, 1, 700);
  r := fin.post_voucher(dr);
  if r <> 'INV/2026-27/0001' then raise exception 'new year number %', r; end if;
  perform fin.close_year(o, '2026-27');
  begin perform fin.reopen_year(o, '2025-26', 'testing reopen'); raise exception 'reopened before later year';
  exception when others then if sqlerrm not like '%later closed year%' then raise; end if; end;
  perform fin.reopen_year(o, '2026-27', 'testing reopen');
  perform fin.reopen_year(o, '2025-26', 'testing reopen');
  select coalesce(sum(g.debit - g.credit), 0) into d from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = o and a.code = '3200';
  if d <> 0 then raise exception 'reopen left surplus in equity %', d; end if;
  -- invoice with a receipt and a note matched cannot be cancelled
  begin perform fin.cancel_voucher(inv); raise exception 'cancel with matches accepted';
  exception when others then if sqlerrm not like '%are matched%' then raise; end if; end;
  raise notice '0327 tests passed';
end $$;
