-- self-test for 0329 + 0330 (fees): run inside a rolled-back transaction by dry-run.py
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;

do $$
declare
  owner uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); cash_u uuid := gen_random_uuid(); cash_u2 uuid := gen_random_uuid();
  appr uuid := gen_random_uuid(); view_u uuid := gen_random_uuid(); o uuid := gen_random_uuid();
  bank bigint; cashacc bigint; recv bigint; inc bigint; dep bigint; fineacc bigint;
  h_tuition bigint; h_dep bigint; h_fine bigint; h_chg bigint; st bigint; rule10 bigint; fr bigint;
  rows jsonb; n int; t0 timestamptz; secs numeric; b bigint;
  p1 bigint; p2 bigint; p3 bigint; p4 bigint; d1 bigint; rc1 bigint; rc2 bigint; rc3 bigint; ap bigint; ln bigint;
  x numeric; y numeric; r record; cq bigint; cnt int; dmd bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (owner, 'o-0329@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (acct, 'a-0329@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (cash_u, 'c-0329@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (cash_u2, 'c2-0329@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (appr, 'p-0329@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (view_u, 'v-0329@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0329');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, owner, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, acct, 'accountant'), (o, cash_u, 'cashier'), (o, cash_u2, 'cashier'),
    (o, appr, 'approver'), (o, view_u, 'viewer');
  perform pg_temp.as_user(owner);
  perform fin.setup(o, '29', null);
  perform fin.fee_setup(o);
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into cashacc from fin.account where org_id = o and code = '1110';
  select id into recv from fin.account where org_id = o and code = '1130';
  select id into inc from fin.account where org_id = o and code = '4100';
  select id into dep from fin.account where org_id = o and code = '2160';
  select id into fineacc from fin.account where org_id = o and code = '4130';

  -- masters (by the accountant)
  perform pg_temp.as_user(acct);
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Tuition', 'fee', inc) returning id into h_tuition;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Caution deposit', 'deposit', dep) returning id into h_dep;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Late fee', 'fine', fineacc) returning id into h_fine;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Bounce charge', 'charge', fineacc) returning id into h_chg;
  insert into fin.fee_structure (org_id, name, fy, class_key) values (o, 'Class 5', '2026-27', '5') returning id into st;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o, st, h_tuition, 30001, true), (o, st, h_dep, 2000, false);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values
    (o, st, 1, 'Term 1', '2026-04-10', 50), (o, st, 2, 'Term 2', '2026-10-10', 50);
  insert into fin.concession_rule (org_id, name, kind, pct, approval_needed) values (o, 'Sibling 10%', 'sibling', 10, true) returning id into rule10;
  insert into fin.fine_rule (org_id, name, head_id, mode, amount, grace_days) values (o, 'Late fee flat', h_fine, 'flat', 100, 5) returning id into fr;

  -- 2,000 payers added in one call
  select jsonb_agg(jsonb_build_object('admission_no', 'A' || g, 'name', 'Student ' || g, 'class_key', '5', 'phone', '9' || lpad(g::text, 9, '0')))
    into rows from generate_series(1, 2000) g;
  n := fin.add_payers(o, rows);
  if n <> 2000 then raise exception 'added % payers', n; end if;
  begin perform fin.add_payers(o, rows); raise exception 'duplicate admission numbers accepted';
  exception when others then if sqlerrm not like '%already exist%' then raise; end if; end;
  select id into p1 from fin.payer where org_id = o and admission_no = 'A1';
  select id into p2 from fin.payer where org_id = o and admission_no = 'A2';
  select id into p3 from fin.payer where org_id = o and admission_no = 'A3';
  select id into p4 from fin.payer where org_id = o and admission_no = 'A4';

  -- concession needs a checker: ask (accountant), approve (approver), repeat
  ap := fin.assign_concession(o, p1, rule10, 'sibling');
  if ap is null then raise exception 'concession given without approval'; end if;
  perform pg_temp.as_user(acct);
  begin perform fin.approval_decide(ap, true); raise exception 'maker approved own concession';
  exception when others then if sqlerrm not like '%cannot%' then raise; end if; end;
  perform pg_temp.as_user(appr);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(acct);
  if fin.assign_concession(o, p1, rule10, 'sibling') is not null then raise exception 'concession not given after approval'; end if;

  -- bulk demands: instalment 1 (taxable heads refused elsewhere), timed
  t0 := clock_timestamp();
  b := fin.generate_demands(o, st, 1::smallint, '2026-04-01', null, false);
  secs := extract(epoch from clock_timestamp() - t0);
  raise notice 'generate_demands for 2000 payers took % s', secs;
  if secs > 3 then raise exception 'billing run took % s', secs; end if;
  -- the books are filled in short calls, as the screen does
  loop
    t0 := clock_timestamp();
    cnt := fin.fee_post_pending(o, b, 5);
    if extract(epoch from clock_timestamp() - t0) > 3 then raise exception 'one posting call took % s', extract(epoch from clock_timestamp() - t0); end if;
    exit when cnt = 0;
  end loop;
  select count(*) into cnt from fin.fee_demand where batch_id = b;
  if cnt <> 2000 then raise exception 'demands %', cnt; end if;
  -- idempotent: running again bills nobody new
  b := fin.generate_demands(o, st, 1::smallint, '2026-04-01');
  if (select count(*) from fin.fee_demand where batch_id = b) <> 0 then raise exception 'second run billed again'; end if;
  -- instalment 1: tuition 15000.50 -> 15000.50? (50% of 30001 = 15000.50) + deposit 2000; payer 1 has 10% off tuition
  select net into x from fin.fee_demand where payer_id = p2 and instalment_no = 1;
  if x <> 17000.50 then raise exception 'net for plain payer %', x; end if;
  select net into x from fin.fee_demand where payer_id = p1 and instalment_no = 1;
  if x <> 17000.50 - 1500.05 then raise exception 'net with concession %', x; end if;
  -- instalment 2 takes the rounding remainder: 30001 - 15000.50 = 15000.50
  b := fin.generate_demands(o, st, 2::smallint, '2026-04-01', array[p2]);
  select net into x from fin.fee_demand where payer_id = p2 and instalment_no = 2;
  if x <> 15000.50 then raise exception 'instalment 2 net %', x; end if;
  -- ledger: receivable equals demands; everything balances
  select difference into x from fin.fee_receivable_check(o);
  if x <> 0 then raise exception 'receivable differs from fee books by %', x; end if;
  select sum(debit) - sum(credit) into x from fin.gl_entry where org_id = o;
  if x <> 0 then raise exception 'ledger unbalanced %', x; end if;

  -- cashier collects: exact allocation, oldest first, advance when overpaid
  perform pg_temp.as_user(cash_u);
  rc1 := fin.collect_fee(o, p2, 10000, 'cash', null, null, null, null, null, null, 'Counter 1');
  select allocated, advance into x, y from fin.fee_receipt where id = rc1;
  if x <> 10000 or y <> 0 then raise exception 'receipt allocation % %', x, y; end if;
  select coalesce(sum(amount), 0) into x from fin.fee_receipt_alloc where receipt_id = rc1;
  if x <> 10000 then raise exception 'alloc rows %', x; end if;
  -- the oldest due line (tuition and deposit share one due date; instalment 1 first) is filled before instalment 2
  if exists (select 1 from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where d.payer_id = p2 and d.instalment_no = 2 and l.paid > 0) then
    raise exception 'allocated to a later instalment first';
  end if;
  rc2 := fin.collect_fee(o, p2, 25000, 'upi', null, 'UPI123');          -- pays instalment 1 rest (7000.50) + instalment 2 (15000.50) + 2999 advance
  select advance into y from fin.fee_receipt where id = rc2;
  if y <> 2999.00 then raise exception 'advance %', y; end if;
  if (select status from fin.fee_demand where payer_id = p2 and instalment_no = 1) <> 'paid' then raise exception 'demand not marked paid'; end if;
  -- receipt vouchers carry the numbers
  if (select number from fin.fee_receipt where id = rc1) not like 'RCT/%' then raise exception 'receipt number'; end if;
  -- a closed day blocks more receipts for that cashier
  perform fin.day_close(o, fin.today(), 10000, null);
  begin perform fin.collect_fee(o, p3, 100, 'cash'); raise exception 'collected after day close';
  exception when others then if sqlerrm not like '%closed%' then raise; end if; end;
  select difference into x from fin.fee_day_close where org_id = o and cashier_id = cash_u;
  if x <> 0 then raise exception 'day close difference %', x; end if;
  perform pg_temp.as_user(owner);
  perform fin.day_reopen((select id from fin.fee_day_close where org_id = o and cashier_id = cash_u), 'recount');
  perform pg_temp.as_user(cash_u);

  -- a cashier cannot cancel directly or take a stranger's receipt; the request waits for a checker
  begin perform fin.cancel_voucher((select voucher_id from fin.fee_receipt where id = rc1)); raise exception 'cashier cancelled a voucher';
  exception when others then if sqlerrm not like '%cannot cancel%' then raise; end if; end;
  ap := fin.fee_cancel_receipt(o, rc1, 'wrong payer');
  if ap is null or (select status from fin.fee_receipt where id = rc1) <> 'posted' then raise exception 'cancel went through without approval'; end if;
  perform pg_temp.as_user(appr);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(cash_u);
  if fin.fee_cancel_receipt(o, rc1, 'wrong payer') is not null then raise exception 'cancel not done after approval'; end if;
  if (select status from fin.fee_receipt where id = rc1) <> 'cancelled' then raise exception 'receipt not cancelled'; end if;
  if (select number from fin.fee_receipt where id = rc1) is null then raise exception 'cancelled receipt lost its number'; end if;
  select difference into x from fin.fee_receivable_check(o);
  if x <> 0 then raise exception 'receivable differs after cancel by %', x; end if;
  -- the other cashier cannot see this cashier's receipts
  perform pg_temp.as_user(cash_u2);
  set local role authenticated;
  select count(*) into cnt from fin.fee_receipt where org_id = o;
  reset role;
  if cnt <> 0 then raise exception 'cashier 2 sees % receipts of cashier 1', cnt; end if;
  perform pg_temp.as_user(cash_u);
  set local role authenticated;
  select count(*) into cnt from fin.fee_receipt where org_id = o;
  begin insert into fin.fee_head (org_id, name, account_id) values (o, 'x', inc); raise exception 'cashier added a head';
  exception when insufficient_privilege or others then if sqlerrm not like '%row-level security%' and sqlerrm not like '%permission denied%' then reset role; raise; end if; end;
  reset role;
  if cnt <> 2 then raise exception 'cashier sees % own receipts', cnt; end if;
  -- a viewer cannot collect
  perform pg_temp.as_user(view_u);
  begin perform fin.collect_fee(o, p3, 100, 'cash'); raise exception 'viewer collected';
  exception when others then if sqlerrm not like '%cannot collect%' then raise; end if; end;

  -- cheque: receipt, bounce (accountant): ledger reversed, dues back, charge raised
  perform pg_temp.as_user(cash_u);
  rc3 := fin.collect_fee(o, p3, 5000, 'cheque', null, null, bank, 'CHQ001', 'State Bank', '2026-05-01');
  select id into cq from fin.fee_cheque where receipt_id = rc3;
  perform pg_temp.as_user(acct);
  perform fin.cheque_move(cq, 'deposited');
  perform fin.cheque_bounce(cq, 'Funds insufficient', 250, h_chg);
  if (select status from fin.fee_receipt where id = rc3) <> 'bounced' then raise exception 'receipt not bounced'; end if;
  select coalesce(sum(paid), 0) into x from fin.fee_demand where payer_id = p3 and kind = 'fee';
  if x <> 0 then raise exception 'dues not restored after bounce: %', x; end if;
  if not exists (select 1 from fin.fee_demand where payer_id = p3 and kind = 'charge' and net = 250) then raise exception 'bounce charge missing'; end if;
  select difference into x from fin.fee_receivable_check(o);
  if x <> 0 then raise exception 'receivable differs after bounce by %', x; end if;

  -- fines: increase only, no repeat
  b := fin.assess_fines(o, fr, '2026-04-20');
  select count(*) into cnt from fin.fee_demand where batch_id = b;
  if cnt < 1990 then raise exception 'fines billed to % payers', cnt; end if;
  b := fin.assess_fines(o, fr, '2026-04-25');
  if (select count(*) from fin.fee_demand where batch_id = b) <> 0 then raise exception 'flat fine charged twice'; end if;
  select difference into x from fin.fee_receivable_check(o);
  if x <> 0 then raise exception 'receivable differs after fines by %', x; end if;

  -- waiver by accountant, approved by approver, repeated
  select id into dmd from fin.fee_demand where payer_id = p4 and kind = 'fine';
  ap := fin.fee_waive(o, dmd, 100, 'hardship');
  if ap is null then raise exception 'waiver without approval'; end if;
  perform pg_temp.as_user(appr);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(acct);
  if fin.fee_waive(o, dmd, 100, 'hardship') is not null then raise exception 'waiver not done'; end if;
  if (select status from fin.fee_demand where id = dmd) <> 'paid' then raise exception 'waived fine still open'; end if;
  select difference into x from fin.fee_receivable_check(o);
  if x <> 0 then raise exception 'receivable differs after waiver by %', x; end if;

  -- refund of the advance (2,999 held for p2)
  ap := fin.fee_refund(o, p2, null, 1000, bank, 'excess paid');
  if ap is null then raise exception 'refund without approval'; end if;
  perform pg_temp.as_user(appr);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(acct);
  if fin.fee_refund(o, p2, null, 1000, bank, 'excess paid') is not null then raise exception 'refund not done'; end if;
  select coalesce(sum(advance), 0) into y from fin.fee_receipt where payer_id = p2 and status = 'posted';
  if y <> 1999.00 then raise exception 'advance after refund %', y; end if;
  begin perform fin.fee_refund(o, p2, null, 5000, bank, 'too much'); raise exception 'refund above advance accepted';
  exception when others then if sqlerrm not like '%more than the advance%' then raise; end if; end;
  select difference into x from fin.fee_receivable_check(o);
  if x <> 0 then raise exception 'receivable differs after refund by %', x; end if;

  -- deposit return: paid deposit line of p2
  select l.id into ln from fin.fee_demand_line l where l.payer_id = p2 and l.head_id = h_dep;
  ap := fin.fee_refund(o, p2, ln, 2000, bank, 'left school');
  perform pg_temp.as_user(appr);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(acct);
  perform fin.fee_refund(o, p2, ln, 2000, bank, 'left school');
  if (select refunded from fin.fee_demand_line where id = ln) <> 2000 then raise exception 'deposit not returned'; end if;
  select difference into x from fin.fee_receivable_check(o);
  if x <> 0 then raise exception 'receivable differs after deposit return by %', x; end if;

  -- the generic voucher path cannot cancel fee entries behind the fee books' back
  begin perform fin.cancel_voucher((select voucher_id from fin.fee_receipt where id = rc2)); raise exception 'fee receipt cancelled through generic path';
  exception when others then if sqlerrm not like '%fee books%' then raise; end if; end;
  begin perform fin.cancel_voucher((select voucher_id from fin.fee_demand where payer_id = p2 and instalment_no = 1)); raise exception 'fee demand cancelled through generic path';
  exception when others then if sqlerrm not like '%fee books%' then raise; end if; end;
  -- a used concession rule cannot be loosened
  begin update fin.concession_rule set pct = 90 where id = rule10; raise exception 'rule loosened';
  exception when others then if sqlerrm not like '%already given%' then raise; end if; end;
  -- reports
  select count(*) into cnt from fin.fee_defaulters(o, '2026-05-01', 1, null, 5000);
  if cnt < 1990 then raise exception 'defaulters %', cnt; end if;
  select sum(overdue + not_yet_due) into x from fin.fee_defaulters(o, '2026-05-01', 1, null, 5000);
  -- all overdue lines in the list; p2 owes nothing; plus charges and fines already included
  select coalesce(sum(l.balance), 0) into y from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where l.org_id = o and d.status = 'open' and l.balance > 0;
  if x <> y then raise exception 'defaulter total % differs from demand balances %', x, y; end if;
  select coalesce(sum(amount), 0) into x from fin.fee_collection(o, '2026-01-01', '2026-12-31', 'mode');
  if x <> 25000 then raise exception 'collection by mode %', x; end if;
  select count(*) into cnt from fin.fee_payer_statement(o, p2);
  if cnt < 3 then raise exception 'statement rows %', cnt; end if;
  select balance into x from fin.fee_payer_statement(o, p2) order by date desc, balance limit 1;

  -- audit trail got the changes, bulk runs wrote summary rows only
  if not exists (select 1 from fin.audit_event where org_id = o and entity = 'fee_receipt') then raise exception 'fee receipts not audited'; end if;
  if (select count(*) from fin.audit_event where org_id = o and entity = 'fee_demand_line') > 50 then raise exception 'bulk run flooded the audit trail'; end if;
  if (select count(*) from pg_trigger t where t.tgrelid in (select c.oid from pg_class c where c.relnamespace = 'fin'::regnamespace and c.relname like 'fee\_%' and c.relkind = 'r')
        and t.tgname = 'audit_change') < 12 then raise exception 'fee tables missing audit triggers'; end if;
  raise notice 'test-0329 ok';
end $$;
