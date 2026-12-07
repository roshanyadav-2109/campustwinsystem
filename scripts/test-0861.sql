-- Self-test for 0861 (the fee engine with the books off). Rolled-back dry run; raises on failure. Builds its own data.
-- The same fee flow runs twice: organisation A with books (a Finance plan) and organisation B on Finance Basic. Payers, concession with
-- approval, two demand runs, cash / UPI / cheque receipts, an overpayment (advance), a cancelled receipt (approval), a bounced cheque with
-- a charge, fines, a waiver (approval), an advance refund (approval), a one-off charge, applying the advance, a payer who left and a day
-- close. Then:
--   * the fee results (dues, advances, demand and receipt states, adjustments, statement balances) are the same for A and B;
--   * A's ledger agrees with its fee books as before (fin.fee_receivable_check zero, every entry balanced);
--   * B has no voucher, journal line, GL entry or account at all; its receipts carry the own series numbers;
--   * fin.post_voucher refuses a voucher of B; a fee head without an account is refused in A and allowed in B; my_context;
--   * B is upgraded (paid plan, chart, head accounts, fin.fee_books_start): the brought-forward journal makes the receivable equal to
--     the fee books, later receipts post vouchers, and a receipt taken under Basic is cancelled through the books.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

-- The fee position of an organisation, without ids, numbers or dates that differ between two runs.
create function pg_temp.position(o uuid) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'adm', p.admission_no, 'status', p.status,
    'dues', (select coalesce(sum(l.balance), 0) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where l.payer_id = p.id and d.status <> 'cancelled'),
    'advance', (select coalesce(sum(r.advance), 0) from fin.fee_receipt r where r.payer_id = p.id and r.status = 'posted'),
    'demands', (select jsonb_agg(jsonb_build_array(d.kind, d.label, d.status, d.gross, d.concession, d.waived, d.paid) order by d.kind, d.label, d.status, d.gross)
                  from fin.fee_demand d where d.payer_id = p.id),
    'receipts', (select jsonb_agg(jsonb_build_array(r.mode, r.status, r.amount, r.allocated, r.adv_refunded) order by r.amount, r.mode, r.status)
                   from fin.fee_receipt r where r.payer_id = p.id),
    'adjustments', (select jsonb_agg(jsonb_build_array(a.kind, a.amount) order by a.kind, a.amount) from fin.fee_adjustment a where a.payer_id = p.id),
    'statement', (select coalesce(sum(x.debit - x.credit), 0) from fin.fee_payer_statement(o, p.id) x)
  ) order by p.admission_no), '[]'::jsonb)
  from fin.payer p where p.org_id = o
$$;

-- The flow. books = false runs it with no account given anywhere (the app sends none either).
create function pg_temp.flow(o uuid, books boolean, own uuid, acct uuid, cash uuid, appr uuid) returns void language plpgsql as $$
declare
  bank bigint; inc bigint; dep bigint; fineacc bigint; h_t bigint; h_d bigint; h_f bigint; h_c bigint; st bigint; rule10 bigint; fr bigint;
  p1 bigint; p2 bigint; p3 bigint; p4 bigint; b bigint; rc bigint; cq bigint; ap bigint; dmd bigint; v_fy text := fin.fy(fin.today());
begin
  if books then
    select id into bank from fin.account where org_id = o and code = '1121';
    select id into inc from fin.account where org_id = o and code = '4100';
    select id into dep from fin.account where org_id = o and code = '2160';
    select id into fineacc from fin.account where org_id = o and code = '4130';
  end if;
  perform pg_temp.as_user(acct);
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Tuition', 'fee', inc) returning id into h_t;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Caution deposit', 'deposit', dep) returning id into h_d;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Late fee', 'fine', fineacc) returning id into h_f;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Other charge', 'charge', fineacc) returning id into h_c;
  insert into fin.fee_structure (org_id, name, fy, class_key) values (o, 'Class 5', v_fy, '5') returning id into st;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o, st, h_t, 30001, true), (o, st, h_d, 2000, false);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values
    (o, st, 1, 'Term 1', fin.today() - 40, 50), (o, st, 2, 'Term 2', fin.today() + 60, 50);
  perform pg_temp.as_user(own);
  insert into fin.concession_rule (org_id, name, kind, pct, approval_needed) values (o, 'Sibling 10%', 'sibling', 10, true) returning id into rule10;
  perform pg_temp.as_user(acct);
  insert into fin.fine_rule (org_id, name, head_id, mode, amount, grace_days) values (o, 'Late fee flat', h_f, 'flat', 100, 5) returning id into fr;
  perform fin.add_payers(o, jsonb_build_array(
    jsonb_build_object('admission_no', 'Q1', 'name', 'QA One', 'class_key', '5'), jsonb_build_object('admission_no', 'Q2', 'name', 'QA Two', 'class_key', '5'),
    jsonb_build_object('admission_no', 'Q3', 'name', 'QA Three', 'class_key', '5'), jsonb_build_object('admission_no', 'Q4', 'name', 'QA Four', 'class_key', '5')));
  select id into p1 from fin.payer where org_id = o and admission_no = 'Q1';
  select id into p2 from fin.payer where org_id = o and admission_no = 'Q2';
  select id into p3 from fin.payer where org_id = o and admission_no = 'Q3';
  select id into p4 from fin.payer where org_id = o and admission_no = 'Q4';
  -- concession: asked, approved by someone else, given
  ap := fin.assign_concession(o, p1, rule10, 'sibling');
  perform pg_temp.as_user(appr); perform fin.approval_decide(ap, true); perform pg_temp.as_user(acct);
  if fin.assign_concession(o, p1, rule10, 'sibling') is not null then raise exception 'FAIL (%) concession not given', books; end if;
  -- demand runs
  b := fin.generate_demands(o, st, 1::smallint);
  b := fin.generate_demands(o, st, 2::smallint);
  -- receipts at the counter
  perform pg_temp.as_user(cash);
  perform fin.collect_fee(o, p2, 10000, 'cash', null, null, null, null, null, null, 'Counter 1');
  perform fin.collect_fee(o, p2, 25000, 'upi', null, 'UPI123');                                -- 2,999 more than due: advance
  perform fin.collect_fee(o, p3, 5000, 'cheque', null, null, null, 'CHQ001', 'State Bank', fin.today());
  rc := fin.collect_fee(o, p1, 3000, 'cash');
  ap := fin.fee_cancel_receipt(o, rc, 'wrong payer');
  perform pg_temp.as_user(appr); perform fin.approval_decide(ap, true); perform pg_temp.as_user(cash);
  if fin.fee_cancel_receipt(o, rc, 'wrong payer') is not null then raise exception 'FAIL (%) receipt not cancelled', books; end if;
  -- the cheque bounces, with a charge
  perform pg_temp.as_user(acct);
  select c.id into cq from fin.fee_cheque c join fin.fee_receipt r on r.id = c.receipt_id where r.payer_id = p3;
  perform fin.cheque_move(cq, 'deposited');
  perform fin.cheque_bounce(cq, 'Funds insufficient', 250, h_c);
  -- fines, a waiver
  b := fin.assess_fines(o, fr, fin.today());
  select id into dmd from fin.fee_demand where payer_id = p4 and kind = 'fine';
  ap := fin.fee_waive(o, dmd, 100, 'hardship');
  perform pg_temp.as_user(appr); perform fin.approval_decide(ap, true); perform pg_temp.as_user(acct);
  if fin.fee_waive(o, dmd, 100, 'hardship') is not null then raise exception 'FAIL (%) waiver not done', books; end if;
  -- part of the advance refunded, a charge, the rest of the advance applied
  ap := fin.fee_refund(o, p2, null, 999, case when books then bank end, 'refund part');
  perform pg_temp.as_user(appr); perform fin.approval_decide(ap, true); perform pg_temp.as_user(acct);
  if fin.fee_refund(o, p2, null, 999, case when books then bank end, 'refund part') is not null then raise exception 'FAIL (%) refund not done', books; end if;
  perform fin.add_charge(o, p2, h_c, 500, 'Certificate');
  perform pg_temp.as_user(cash);
  if fin.apply_advance(o, p2) <> 500 then raise exception 'FAIL (%) advance applied', books; end if;
  -- a payer leaves: the later instalment is cancelled
  perform pg_temp.as_user(acct);
  perform fin.payer_mark_left(o, p4, fin.today(), 'moved away');
  -- the cashier closes the day
  perform pg_temp.as_user(cash);
  perform fin.day_close(o, fin.today(), 10000);
  if (select difference from fin.fee_day_close where org_id = o and cashier_id = cash) <> 0 then raise exception 'FAIL (%) day close', books; end if;
end $$;

do $$
declare
  a uuid := gen_random_uuid(); bo uuid := gen_random_uuid();
  ownA uuid := gen_random_uuid(); acA uuid := gen_random_uuid(); caA uuid := gen_random_uuid(); apA uuid := gen_random_uuid();
  ownB uuid := gen_random_uuid(); acB uuid := gen_random_uuid(); caB uuid := gen_random_uuid(); apB uuid := gen_random_uuid();
  v_std uuid; jA jsonb; jB jsonb; j jsonb; r text; x numeric; v bigint; n int; rc bigint; ap bigint; v_vouchers int;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0861-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[ownA, acA, caA, apA, ownB, acB, caB, apB]) with ordinality t(u, i);
  select id into v_std from core.plan where product_code = 'finance' and code = 'fin_standard';

  -- A: books (a paid Finance plan, chart and fee accounts set up)
  insert into core.organisation (id, name) values (a, 'Sample - QA 0861 Books');
  insert into core.subscription (org_id, product_code, plan_id, status) values (a, 'finance', v_std, 'active');
  insert into core.membership (org_id, user_id, role, status) values (a, ownA, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (a, acA, 'accountant'), (a, caA, 'cashier'), (a, apA, 'approver');
  perform pg_temp.as_user(ownA);
  perform fin.setup(a, '29', null);
  perform fin.fee_setup(a);
  -- B: Finance Basic (as 0860 makes it): no chart, no books
  insert into core.organisation (id, name) values (bo, 'Sample - QA 0861 Basic');
  perform core._fin_basic_provision(bo);
  insert into core.membership (org_id, user_id, role, status) values (bo, ownB, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (bo, acB, 'accountant'), (bo, caB, 'cashier'), (bo, apB, 'approver');
  perform pg_temp.as_user(ownB);
  perform fin.fee_setup(bo);   -- Basic: fee settings and the receipt series, no accounts

  if not fin.books_on(a) or fin.books_on(bo) then raise exception 'FAIL books_on (A on, B off)'; end if;
  if exists (select 1 from fin.account where org_id = bo) or exists (select 1 from fin.settings where org_id = bo) then raise exception 'FAIL Basic fee set-up made books'; end if;
  if not exists (select 1 from fin.fee_receipt_series where org_id = bo) then raise exception 'FAIL Basic receipt series missing'; end if;

  -- refusals and what the app is told
  perform pg_temp.as_user(acA);
  r := pg_temp.try(format('insert into fin.fee_head (org_id, name, kind) values (%L, ''No account'', ''fee'')', a));
  if r not like '%Choose the account%' then raise exception 'FAIL fee head without account in books: %', r; end if;
  perform pg_temp.as_user(ownA);
  j := fin.my_context(a);
  if not (j ->> 'books')::boolean or not (j ->> 'books_plan')::boolean or (j ->> 'basic')::boolean or (j ->> 'fees_ready')::boolean is distinct from (j ->> 'set_up')::boolean then
    raise exception 'FAIL my_context A: %', j;
  end if;
  perform pg_temp.as_user(ownB);
  j := fin.my_context(bo);
  if (j ->> 'books')::boolean or (j ->> 'books_plan')::boolean or not (j ->> 'basic')::boolean or not (j ->> 'fees_ready')::boolean then
    raise exception 'FAIL my_context B: %', j;
  end if;

  -- ===================================================================================== the same flow, books on and off
  perform pg_temp.flow(a, true, ownA, acA, caA, apA);
  perform pg_temp.flow(bo, false, ownB, acB, caB, apB);
  perform pg_temp.as_user(ownA); jA := pg_temp.position(a);
  perform pg_temp.as_user(ownB); jB := pg_temp.position(bo);
  perform set_config('request.jwt.claims', '{}', true);
  if jA is distinct from jB then raise exception 'FAIL fee results differ between books on and off:% A %% B %', chr(10), jA, jB; end if;
  if jsonb_array_length(jA) <> 4 then raise exception 'FAIL payers %', jA; end if;

  -- A: the ledger agrees with the fee books, as before
  select difference into x from fin.fee_receivable_check(a);
  if x <> 0 then raise exception 'FAIL A receivable differs from the fee books by %', x; end if;
  if exists (select 1 from fin.gl_entry where org_id = a group by voucher_id having sum(debit) <> sum(credit)) then raise exception 'FAIL A unbalanced entry'; end if;
  if exists (select 1 from fin.fee_receipt where org_id = a and (voucher_id is null or account_id is null)) then raise exception 'FAIL A receipt without voucher'; end if;
  if exists (select 1 from fin.fee_demand where org_id = a and status <> 'cancelled' and net > 0 and voucher_id is null) then raise exception 'FAIL A demand not posted'; end if;
  -- B: the ledger is untouched
  if exists (select 1 from fin.voucher where org_id = bo) or exists (select 1 from fin.journal_line where org_id = bo)
     or exists (select 1 from fin.gl_entry where org_id = bo) or exists (select 1 from fin.account where org_id = bo) then
    raise exception 'FAIL Basic touched the ledger';
  end if;
  if exists (select 1 from fin.fee_receipt where org_id = bo and (voucher_id is not null or account_id is not null or number not like 'R-' || fin.fy(fin.today()) || '-%')) then
    raise exception 'FAIL Basic receipts: %', (select jsonb_agg(number) from fin.fee_receipt where org_id = bo);
  end if;
  if (select count(distinct number) from fin.fee_receipt where org_id = bo) <> (select count(*) from fin.fee_receipt where org_id = bo) then raise exception 'FAIL Basic receipt numbers repeat'; end if;
  if exists (select 1 from fin.fee_demand where org_id = bo and voucher_id is not null) or exists (select 1 from fin.fee_adjustment where org_id = bo and voucher_id is not null) then
    raise exception 'FAIL Basic demand or adjustment has a voucher';
  end if;
  -- defence in depth: no voucher can be posted in Basic books
  perform pg_temp.as_user(ownB);
  insert into fin.voucher (org_id, kind, date, narration) values (bo, 'journal', fin.today(), 'QA') returning id into v;
  r := pg_temp.try(format('select fin.post_voucher(%s)', v));
  if r not like '%Finance Basic%' then raise exception 'FAIL post_voucher in Basic: %', r; end if;
  if (select status from fin.voucher where id = v) <> 'draft' then raise exception 'FAIL the refused voucher changed'; end if;

  -- ===================================================================================== the upgrade: Basic -> books
  r := pg_temp.try(format('select fin.fee_books_start(%L, fin.today())', bo));
  if r not like '%Move to an Eternity Finance plan%' then raise exception 'FAIL books started on the Basic plan: %', r; end if;
  perform set_config('request.jwt.claims', '{}', true);
  update core.subscription set plan_id = v_std where org_id = bo and product_code = 'finance' and core.sub_live(status);
  if fin.books_on(bo) then raise exception 'FAIL books on before they were started'; end if;
  perform pg_temp.as_user(ownB);
  perform fin.setup(bo, '29', null);
  r := pg_temp.try(format('select fin.fee_books_start(%L, fin.today())', bo));
  if r not like '%account of every fee head%' then raise exception 'FAIL started with heads lacking accounts: %', r; end if;
  update fin.fee_head h set account_id = (select x.id from fin.account x where x.org_id = bo and x.code = case h.kind when 'fee' then '4100' when 'deposit' then '2150' else '4900' end)
   where h.org_id = bo;
  j := fin.fee_books_start(bo, fin.today());
  if not fin.books_on(bo) or jsonb_array_length(j -> 'vouchers') < 1 then raise exception 'FAIL books start: %', j; end if;
  select difference into x from fin.fee_receivable_check(bo);
  if x <> 0 then raise exception 'FAIL after the start the receivable differs from the fee books by % (%)', x, j; end if;
  if exists (select 1 from fin.gl_entry where org_id = bo group by voucher_id having sum(debit) <> sum(credit)) then raise exception 'FAIL opening unbalanced'; end if;
  if exists (select 1 from fin.fee_demand where org_id = bo and status <> 'cancelled' and voucher_id is null) then raise exception 'FAIL demands in force do not carry the opening voucher'; end if;
  r := pg_temp.try(format('select fin.fee_books_start(%L, fin.today())', bo));
  if r not like '%already started%' then raise exception 'FAIL books started twice: %', r; end if;
  -- after the start: a receipt posts a voucher; a receipt taken under Basic is cancelled through the books
  select count(*) into v_vouchers from fin.voucher where org_id = bo;
  rc := fin.collect_fee(bo, (select id from fin.payer where org_id = bo and admission_no = 'Q1'), 1000, 'cash');
  if (select voucher_id from fin.fee_receipt where id = rc) is null then raise exception 'FAIL receipt after the start has no voucher'; end if;
  select r2.id into rc from fin.fee_receipt r2 join fin.payer p on p.id = r2.payer_id
   where r2.org_id = bo and p.admission_no = 'Q2' and r2.status = 'posted' and r2.voucher_id is null and r2.adv_refunded = 0 order by r2.id limit 1;
  ap := fin.fee_cancel_receipt(bo, rc, 'entered twice');
  if ap is not null then
    perform pg_temp.as_user(apB); perform fin.approval_decide(ap, true); perform pg_temp.as_user(ownB);
    if fin.fee_cancel_receipt(bo, rc, 'entered twice') is not null then raise exception 'FAIL pre-books receipt not cancelled'; end if;
  end if;
  if (select status from fin.fee_receipt where id = rc) <> 'cancelled' then raise exception 'FAIL pre-books receipt still posted'; end if;
  select difference into x from fin.fee_receivable_check(bo);
  if x <> 0 then raise exception 'FAIL after cancelling a pre-books receipt the receivable differs by %', x; end if;
  if (select count(*) from fin.voucher where org_id = bo) < v_vouchers + 2 then raise exception 'FAIL receipt and reversal vouchers missing'; end if;
  -- A was never touched by any of this
  select difference into x from fin.fee_receivable_check(a);
  if x <> 0 then raise exception 'FAIL A changed'; end if;
  raise notice 'test-0861 passed';
end $$;
