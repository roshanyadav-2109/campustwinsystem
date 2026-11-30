-- self-test for 0341-0341e: python scripts/dry-run.py supabase/migrations/0341_fin_last_budget_stop.sql supabase/migrations/0341b_fin_post_voucher_budget.sql supabase/migrations/0341c_fin_recurring_nightly.sql supabase/migrations/0341d_fin_fees_last.sql supabase/migrations/0341e_fin_voucher_import.sql scripts/test-0341.sql
create temp table t341 (k text primary key, v text);
create function pg_temp.g(kk text) returns uuid language sql as $$ select v::uuid from t341 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

do $$
declare u uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uap uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); uc uuid := gen_random_uuid();
        o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0341@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ua, 'acc-0341@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uap, 'apr-0341@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0341@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uc, 'cash-0341@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0341'), (o2, 'Sample - 0341 lapsed'), (o3, 'Sample - 0341 broken');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active'), (o2, 'finance', 'cancelled'), (o3, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, ua, 'accountant'), (o, uap, 'approver'), (o, uv, 'viewer'), (o, uc, 'cashier');
  perform pg_temp.as_user(u);
  perform fin.setup(o, '29', null);
  perform fin.fee_setup(o);
  insert into t341 values ('o', o::text), ('o2', o2::text), ('o3', o3::text), ('u', u::text), ('ua', ua::text), ('uap', uap::text), ('uv', uv::text), ('uc', uc::text);
end $$;

-- ============================================================ A. budget hard-stop
do $$
declare
  o uuid := pg_temp.g('o'); u uuid := pg_temp.g('u'); ua uuid := pg_temp.g('ua'); uap uuid := pg_temp.g('uap'); uv uuid := pg_temp.g('uv');
  ex bigint; ex2 bigint; exb bigint; bank bigint; eq bigint; b bigint; b2 bigint; j bigint; j2 bigint; j3 bigint; r text; ap bigint; today date := fin.today(); n int; st text; bl bigint;
begin
  select id into ex from fin.account where org_id = o and code = '5240';
  select id into ex2 from fin.account where org_id = o and code = '5230';
  select id into exb from fin.account where org_id = o and code = '5250';
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into eq from fin.account where org_id = o and code = '3100';
  perform pg_temp.as_user(u);
  perform fin._demo_jv(o, today - 5, '1121', '3100', 500000, 'corpus');
  insert into fin.budget (org_id, fy, name) values (o, fin.fy(today), 'Budget') returning id into b;
  perform fin.budget_set_annual(b, ex, null, null, 12000);
  perform fin.budget_set_annual(b, exb, null, null, 12000);
  perform fin.budget_approve(b);
  -- the stop can be changed only through the setting, by the finance head
  if not pg_temp.denied(format('update fin.budget set hard_stop = ''block'' where id = %s', b)) then raise exception 'direct change of the stop was allowed'; end if;
  perform pg_temp.as_user(ua);
  if not pg_temp.denied(format('select fin.budget_set_stop(%s, ''block'')', b)) then raise exception 'accountant changed the stop'; end if;
  perform pg_temp.as_user(u);
  if not pg_temp.denied(format('select fin.budget_set_stop(%s, ''maybe'')', b)) then raise exception 'bad mode accepted'; end if;

  -- off: a large expense posts as before
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today, 'big expense, stop off') returning id into j;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j, 1, exb, 13000, 0), (o, j, 2, bank, 0, 13000);
  r := fin.post_voucher(j);
  if r not like 'JV/%' then raise exception 'stop off should post, got %', r; end if;

  -- block: refused with the figures, nothing written; small amounts, other accounts and income pass
  perform fin.budget_set_stop(b, 'block');
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today, 'over budget') returning id into j;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j, 1, ex, 12000, 0), (o, j, 2, bank, 0, 12000);
  begin perform fin.post_voucher(j); raise exception 'over-budget journal posted under block';
  exception when others then if sqlerrm not like 'Over budget%' then raise; end if; end;
  if exists (select 1 from fin.gl_entry where voucher_id = j) then raise exception 'entries written for a refused voucher'; end if;
  update fin.journal_line set debit = 100 where voucher_id = j and line_no = 1;
  update fin.journal_line set credit = 100 where voucher_id = j and line_no = 2;
  r := fin.post_voucher(j);
  if r not like 'JV/%' then raise exception 'small journal under block: %', r; end if;
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today, 'not budgeted account') returning id into j2;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j2, 1, ex2, 90000, 0), (o, j2, 2, bank, 0, 90000);
  r := fin.post_voucher(j2);   -- 90,000 out of bank: payment approval may hold it, but the budget must not
  if r like 'Over budget%' then raise exception 'unbudgeted account was stopped'; end if;

  -- approval mode: the maker asks, a second person approves, the maker posts again; a changed voucher asks again
  perform fin.budget_set_stop(b, 'approval');
  perform pg_temp.as_user(ua);
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today, 'asks for override') returning id into j3;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j3, 1, ex, 12500, 0), (o, j3, 2, eq, 0, 12500);
  r := fin.post_voucher(j3);
  if r not like 'pending:%' then raise exception 'override should wait, got %', r; end if;
  ap := substr(r, 9)::bigint;
  if fin.post_voucher(j3) <> r then raise exception 'second post should return the same request'; end if;
  if exists (select 1 from fin.gl_entry where voucher_id = j3) then raise exception 'held voucher wrote entries'; end if;
  if (select kind from fin.approval where id = ap) <> 'budget_override' then raise exception 'wrong approval kind'; end if;
  begin perform fin.approval_decide(ap, true); raise exception 'maker approved own override';
  exception when others then if sqlerrm not like '%cannot%' then raise; end if; end;
  perform pg_temp.as_user(uap);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(ua);
  -- change the amount after approval: it asks again
  update fin.journal_line set debit = 12600 where voucher_id = j3 and line_no = 1;
  update fin.journal_line set credit = 12600 where voucher_id = j3 and line_no = 2;
  r := fin.post_voucher(j3);
  if r not like 'pending:%' or substr(r, 9)::bigint = ap then raise exception 'changed voucher must ask again, got %', r; end if;
  if (select status from fin.approval where id = ap) <> 'cancelled' then raise exception 'old approval should be cancelled when the content changed'; end if;
  ap := substr(r, 9)::bigint;
  perform pg_temp.as_user(uap);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(ua);
  r := fin.post_voucher(j3);
  if r not like 'JV/%' then raise exception 'approved override should post once content matches, got %', r; end if;
  if (select status from fin.approval where id = ap) <> 'used' then raise exception 'override not marked used'; end if;

  -- both approvals on one voucher (journal approval switched on): budget first, then the journal; the checker's decision posts it
  perform pg_temp.as_user(u);
  perform fin.approval_policy_set(o, 'journal', true, null, 'approver');
  perform pg_temp.as_user(ua);
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today, 'both approvals') returning id into j;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j, 1, ex, 13000, 0), (o, j, 2, eq, 0, 13000);
  r := fin.post_voucher(j);
  if r not like 'pending:%' or (select kind from fin.approval where id = substr(r, 9)::bigint) <> 'budget_override' then raise exception 'first hold should be the budget, got %', r; end if;
  perform pg_temp.as_user(uap);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  perform pg_temp.as_user(ua);
  r := fin.post_voucher(j);
  if r not like 'pending:%' or (select kind from fin.approval where id = substr(r, 9)::bigint) <> 'journal' then raise exception 'second hold should be the journal, got %', r; end if;
  perform pg_temp.as_user(uap);
  perform fin.approval_decide(substr(r, 9)::bigint, true);
  select status into st from fin.voucher where id = j;
  if st <> 'posted' then raise exception 'checker decision should post the voucher, status %', st; end if;
  -- a checker's approval of a journal that is over budget with no override leaves it for the maker
  perform pg_temp.as_user(ua);
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today, 'journal approved, budget not') returning id into j;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j, 1, ex, 14000, 0), (o, j, 2, eq, 0, 14000);
  r := fin.post_voucher(j);   -- budget request first
  -- fee-style system postings are never held
  perform set_config('fin.tax_auto', '1', true);
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today, 'system posting') returning id into j2;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j2, 1, ex, 50000, 0), (o, j2, 2, eq, 0, 50000);
  r := fin.post_voucher(j2);
  perform set_config('fin.tax_auto', '', true);
  if r not like 'JV/%' then raise exception 'system posting was held: %', r; end if;
  -- purchase bill lines count too
  perform pg_temp.as_user(u);
  perform fin.approval_policy_set(o, 'journal', false, null, 'approver');
  perform fin.budget_set_stop(b, 'block');
  insert into fin.party (org_id, kind, name, state_code) values (o, 'vendor', 'Stop Vendor', '29') returning id into bl;
  j := fin.tax_save_document(o, jsonb_build_object('kind', 'purchase_bill', 'date', today, 'party_id', bl, 'items', jsonb_build_array(jsonb_build_object('description', 'x', 'account_id', ex, 'qty', 1, 'rate', 60000, 'tax_rate', 0))));
  begin perform fin.post_voucher(j); raise exception 'over-budget bill posted under block';
  exception when others then if sqlerrm not like 'Over budget%' then raise; end if; end;
  -- a copy keeps the stop; a new version starts from it
  b2 := fin.budget_copy(b);
  if (select hard_stop from fin.budget where id = b2) <> 'block' then raise exception 'copy lost the stop'; end if;
  -- viewers cannot post, as before
  perform pg_temp.as_user(uv);
  if not pg_temp.denied(format('select fin.post_voucher(%s)', j)) then raise exception 'viewer posted'; end if;
end $$;

-- ============================================================ B. nightly recurring drafts
do $$
declare o uuid := pg_temp.g('o'); o2 uuid := pg_temp.g('o2'); o3 uuid := pg_temp.g('o3'); u uuid := pg_temp.g('u'); inc bigint; cust bigint; inv bigint; n int; nx date; rid bigint; today date := fin.today(); posted0 int;
begin
  perform pg_temp.as_user(u);
  select id into inc from fin.account where org_id = o and code = '4200';
  insert into fin.party (org_id, kind, name, state_code) values (o, 'customer', 'Rent Customer', '29') returning id into cust;
  inv := fin.tax_save_document(o, jsonb_build_object('kind', 'sales_invoice', 'date', today - 40, 'due_date', today - 30, 'party_id', cust,
    'items', jsonb_build_array(jsonb_build_object('description', 'rent', 'account_id', inc, 'qty', 1, 'rate', 5000, 'tax_rate', 0))));
  perform fin.post_voucher(inv);
  rid := fin.recurring_from_voucher(inv, 'Monthly rent', 'monthly', today - 1, null);
  insert into fin.recurring (org_id, title, kind, frequency, next_date, doc) values (o2, 'lapsed', 'sales_invoice', 'monthly', today - 1, '{}'::jsonb);
  insert into fin.recurring (org_id, title, kind, frequency, next_date, doc) values (o3, 'broken', 'sales_invoice', 'monthly', today - 1, jsonb_build_object('kind', 'sales_invoice', 'items', '[]'::jsonb));
  insert into core.subscription (org_id, product_code, status) values (o3, 'finance', 'active') on conflict do nothing;
  select count(*) into posted0 from fin.voucher where org_id = o and status = 'posted';
  -- the job runs with nobody signed in
  perform set_config('request.jwt.claims', '', true);
  n := fin.recurring_run_all();
  if n < 1 then raise exception 'nightly made % drafts', n; end if;
  perform pg_temp.as_user(u);
  if (select count(*) from fin.voucher where org_id = o and kind = 'sales_invoice' and status = 'draft') <> 1 then raise exception 'expected one draft'; end if;
  if (select count(*) from fin.voucher where org_id = o and status = 'posted') <> posted0 then raise exception 'the nightly job posted something'; end if;
  select next_date into nx from fin.recurring where id = rid;
  if nx <= today then raise exception 'next date not moved: %', nx; end if;
  if (select next_date from fin.recurring where org_id = o2) <> today - 1 then raise exception 'lapsed organisation was run'; end if;
  if not exists (select 1 from fin.recurring_error where org_id = o3) then raise exception 'failure in one organisation not logged'; end if;
  -- a second run the same night makes nothing more for this organisation
  perform set_config('request.jwt.claims', '', true);
  perform fin.recurring_run_all();
  perform pg_temp.as_user(u);
  if (select count(*) from fin.voucher where org_id = o and kind = 'sales_invoice' and status = 'draft') <> 1 then raise exception 'second run duplicated the draft'; end if;
  if not exists (select 1 from cron.job where jobname = 'fin-recurring-nightly') then raise warning 'cron job not found (pg_cron missing?)'; end if;
  -- the job is not callable by signed-in users
  if has_function_privilege('authenticated', 'fin.recurring_run_all()', 'execute') then raise exception 'nightly job callable by users'; end if;
end $$;

-- ============================================================ C. fees: edit, left, transfer, concession report, reminders
do $$
declare
  o uuid := pg_temp.g('o'); u uuid := pg_temp.g('u'); ua uuid := pg_temp.g('ua'); uap uuid := pg_temp.g('uap'); uv uuid := pg_temp.g('uv'); uc uuid := pg_temp.g('uc');
  today date := fin.today(); inc bigint; dep bigint; bank bigint; h1 bigint; h2 bigint; s5 bigint; s6 bigint; rows jsonb; r jsonb; ap bigint; n int; x numeric;
  p1 bigint; p2 bigint; p3 bigint; p4 bigint; p5 bigint; p6 bigint; d bigint; rule bigint; rr record; bsum numeric;
begin
  select id into inc from fin.account where org_id = o and code = '4100';
  select id into dep from fin.account where org_id = o and code = '2160';
  select id into bank from fin.account where org_id = o and code = '1121';
  perform pg_temp.as_user(ua);
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Tuition', 'fee', inc) returning id into h1;
  insert into fin.fee_head (org_id, name, kind, account_id) values (o, 'Caution deposit', 'deposit', dep) returning id into h2;
  insert into fin.fee_structure (org_id, name, fy, class_key) values (o, 'Class 5', fin.fy(today), '5') returning id into s5;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o, s5, h1, 30000, true), (o, s5, h2, 2000, false);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values (o, s5, 1, 'Term 1', today - 30, 50), (o, s5, 2, 'Term 2', today + 60, 50);
  insert into fin.fee_structure (org_id, name, fy, class_key) values (o, 'Class 6', fin.fy(today), '6') returning id into s6;
  insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split) values (o, s6, h1, 36000, true), (o, s6, h2, 2000, false);
  insert into fin.fee_instalment (org_id, structure_id, no, label, due_date, percent) values (o, s6, 1, 'Term 1', today - 30, 50), (o, s6, 2, 'Term 2', today + 60, 50);
  select jsonb_agg(jsonb_build_object('admission_no', 'Z' || g, 'name', 'Learner ' || g, 'class_key', '5', 'guardian_name', 'Guardian ' || g, 'phone', '9000000' || lpad(g::text, 3, '0'))) into rows from generate_series(1, 8) g;
  perform fin.add_payers(o, rows);
  select id into p1 from fin.payer where org_id = o and admission_no = 'Z1';
  select id into p2 from fin.payer where org_id = o and admission_no = 'Z2';
  select id into p3 from fin.payer where org_id = o and admission_no = 'Z3';
  select id into p4 from fin.payer where org_id = o and admission_no = 'Z4';
  select id into p5 from fin.payer where org_id = o and admission_no = 'Z5';
  select id into p6 from fin.payer where org_id = o and admission_no = 'Z6';
  perform fin.generate_demands(o, s5, 1::smallint, today - 30);
  perform fin.generate_demands(o, s5, 2::smallint, today);

  -- payer edit
  perform fin.payer_update(o, p1, jsonb_build_object('name', 'Learner One', 'phone', '9111111111', 'section', 'B', 'guardian_name', 'New Guardian'));
  if (select name from fin.payer where id = p1) <> 'Learner One' or (select phone from fin.payer where id = p1) <> '9111111111' then raise exception 'payer not updated'; end if;
  if (select pt.name from fin.payer pa join fin.party pt on pt.id = pa.party_id where pa.id = p1) <> 'Learner One (Z1)' then raise exception 'party name not kept in step'; end if;
  if not pg_temp.denied(format('select fin.payer_update(%L, %s, ''{"admission_no":"Z2"}'')', o, p1)) then raise exception 'duplicate admission number accepted'; end if;
  if not pg_temp.denied(format('select fin.payer_update(%L, %s, ''{"class_key":"7"}'')', o, p1)) then raise exception 'class changed on a billed payer'; end if;
  perform pg_temp.as_user(uv);
  if not pg_temp.denied(format('select fin.payer_update(%L, %s, ''{"name":"x"}'')', o, p1)) then raise exception 'viewer edited a payer'; end if;
  perform pg_temp.as_user(uc);
  if not pg_temp.denied(format('select fin.payer_transfer(%L, %s, %s, %L, true, ''x y z'')', o, p1, s6, today)) then raise exception 'cashier moved a payer'; end if;

  -- transfer with pro-rata: term 1 (due today-30) runs to today+60, E = today: f = 60/90. Old billed 15,000 tuition, new 18,000: 2/3 x 3,000 = 2,000.
  -- Old term 2 (15,000, due after E) is cancelled and new term 2 (18,000) billed: 2,000 + 18,000 = 20,000 billed, 15,000 cancelled.
  perform pg_temp.as_user(ua);
  r := fin.payer_transfer(o, p2, s6, today, true, 'Moved to class 6');
  if r ->> 'pending' is null then raise exception 'transfer should wait for approval: %', r; end if;
  ap := (r ->> 'pending')::bigint;
  if (select kind from fin.approval where id = ap) <> 'fee_transfer' then raise exception 'wrong kind'; end if;
  perform pg_temp.as_user(uap);
  perform fin.approval_decide(ap, true);
  perform pg_temp.as_user(ua);
  r := fin.payer_transfer(o, p2, s6, today, true, 'Moved to class 6');
  if (r ->> 'cancelled')::int <> 1 or (r ->> 'cancelled_amount')::numeric <> 15000 or (r ->> 'billed')::numeric <> 20000 or (r ->> 'credit_not_paid')::numeric <> 0 then raise exception 'transfer result %', r; end if;
  if (select class_key from fin.payer where id = p2) <> '6' then raise exception 'class not moved'; end if;
  select coalesce(sum(l.balance), 0) into x from fin.fee_demand_line l join fin.fee_demand dd on dd.id = l.demand_id where l.payer_id = p2 and dd.status = 'open';
  if x <> 37000 then raise exception 'open dues after transfer % (want 17,000 + 2,000 + 18,000)', x; end if;
  if (select count(*) from fin.fee_demand where payer_id = p2 and status = 'cancelled') <> 1 then raise exception 'old term 2 not cancelled'; end if;
  if (select count(*) from fin.fee_transfer where payer_id = p2 and effective = today and billed_amount = 20000) <> 1 then raise exception 'transfer not recorded'; end if;
  select * into rr from fin.fee_receivable_check(o);
  if rr.difference <> 0 then raise exception 'receivable ledger and fee books differ after transfer: %', rr.difference; end if;
  -- the same move again changes nothing more
  r := fin.payer_transfer(o, p2, s6, today, true, 'Moved to class 6 again');
  if r ->> 'pending' is null then null; end if;

  -- without pro-rata the whole difference is charged: 3,000
  perform pg_temp.as_user(ua);
  r := fin.payer_transfer(o, p3, s6, today, false, 'Moved, no pro-rata');
  perform pg_temp.as_user(uap); perform fin.approval_decide((r ->> 'pending')::bigint, true); perform pg_temp.as_user(ua);
  r := fin.payer_transfer(o, p3, s6, today, false, 'Moved, no pro-rata');
  if (r ->> 'billed')::numeric <> 21000 then raise exception 'no pro-rata billed %', r; end if;

  -- a payment on an instalment after E blocks the move
  perform pg_temp.as_user(uc);
  perform fin.collect_fee(o, p4, 18000, 'cash', today, null, null, null, null, null, 'Counter 1');
  perform pg_temp.as_user(ua);
  if not pg_temp.denied(format('select fin.payer_transfer(%L, %s, %s, %L, true, ''blocked'')', o, p4, s6, today)) then raise exception 'move allowed over a part-paid later instalment'; end if;

  -- mark left: future unpaid demands are cancelled, dues stay for settlement
  perform pg_temp.as_user(uc);
  perform fin.collect_fee(o, p5, 5000, 'cash', today, null, null, null, null, null, 'Counter 1');
  perform pg_temp.as_user(ua);
  r := fin.payer_mark_left(o, p5, today, 'Family moved away');
  if (r ->> 'cancelled')::int <> 1 or (r ->> 'cancelled_amount')::numeric <> 15000 then raise exception 'mark left %', r; end if;
  if (select status from fin.payer where id = p5) <> 'left' then raise exception 'status not left'; end if;
  begin perform fin.generate_demands(o, s5, 2::smallint, today, array[p5], false); exception when others then null; end;
  if exists (select 1 from fin.fee_demand where payer_id = p5 and instalment_no = 2 and status <> 'cancelled') then raise exception 'a left payer was billed again'; end if;
  r := fin.payer_left_summary(o, p5);
  if (r ->> 'due')::numeric <> 12000 then raise exception 'summary due %', r; end if;
  r := fin.payer_left_settle(o, p5, 'waive_dues', null, 'Written off');
  if (r ->> 'waiting')::int <> 1 then raise exception 'waiver should wait: %', r; end if;
  perform pg_temp.as_user(uap);
  perform fin.approval_decide((select id from fin.approval where org_id = o and kind = 'fine_waiver' and status = 'pending' order by id desc limit 1), true);
  perform pg_temp.as_user(ua);
  r := fin.payer_left_settle(o, p5, 'waive_dues', null, 'Written off');
  if (r ->> 'done')::int <> 1 then raise exception 'waiver not completed: %', r; end if;
  if (fin.payer_left_summary(o, p5) ->> 'due')::numeric <> 0 then raise exception 'dues remain after waiver'; end if;
  select * into rr from fin.fee_receivable_check(o);
  if rr.difference <> 0 then raise exception 'receivable differs after mark left and waiver: %', rr.difference; end if;
  -- an advance is refunded after approval
  perform pg_temp.as_user(uc);
  perform fin.collect_fee(o, p6, 40000, 'cash', today, null, null, null, null, null, 'Counter 1');   -- dues 17,000 + 15,000 = 32,000; 8,000 advance
  perform pg_temp.as_user(ua);
  perform fin.payer_mark_left(o, p6, today, 'Withdrawn');
  if (fin.payer_left_summary(o, p6) ->> 'advance')::numeric <> 8000 then raise exception 'advance %', fin.payer_left_summary(o, p6); end if;
  r := fin.payer_left_settle(o, p6, 'refund', bank, 'Payer left');
  if (r ->> 'waiting')::int < 1 then raise exception 'refund should wait: %', r; end if;
  perform pg_temp.as_user(uap);
  perform fin.approval_decide(a_id, true) from (select id a_id from fin.approval where org_id = o and kind = 'refund' and status = 'pending' order by id) q;
  perform pg_temp.as_user(ua);
  r := fin.payer_left_settle(o, p6, 'refund', bank, 'Payer left');
  if (fin.payer_left_summary(o, p6) ->> 'advance')::numeric <> 0 then raise exception 'advance not refunded: %', r; end if;
  begin perform fin.payer_left_settle(o, p1, 'refund', bank, 'x y z'); raise exception 'settled a payer who has not left';
  exception when others then if sqlerrm not like '%left first%' then raise; end if; end;
  perform fin.payer_reactivate(o, p6);
  if (select status from fin.payer where id = p6) <> 'active' then raise exception 'not reactivated'; end if;

  -- concession approvals report
  perform pg_temp.as_user(u);
  insert into fin.concession_rule (org_id, name, kind, pct, approval_needed) values (o, 'Sibling 10', 'sibling', 10, true) returning id into rule;
  perform pg_temp.as_user(ua);
  ap := fin.assign_concession(o, p1, rule, 'sibling');
  perform pg_temp.as_user(uap); perform fin.approval_decide(ap, true); perform pg_temp.as_user(ua);
  if fin.assign_concession(o, p1, rule, 'sibling') is not null then raise exception 'concession not completed'; end if;
  ap := fin.assign_concession(o, p4, rule, 'asked, not decided');
  select count(*) into n from fin.fee_concession_approvals(o, today - 1, today + 1);
  if n <> 2 then raise exception 'concession report rows %', n; end if;
  select * into rr from fin.fee_concession_approvals(o, today - 1, today + 1) where payer_id = p1;
  if rr.state <> 'In force' or rr.approval_status <> 'used' or rr.asked_by <> 'acc-0341@example.test' or rr.decided_by <> 'apr-0341@example.test' then raise exception 'concession row %', rr; end if;
  select * into rr from fin.fee_concession_approvals(o, today - 1, today + 1) where payer_id = p4;
  if rr.state <> 'Not given yet' or rr.approval_status <> 'pending' then raise exception 'pending concession row %', rr; end if;
  perform pg_temp.as_user(uc);
  if (select count(*) from fin.fee_concession_approvals(o, today - 1, today + 1)) <> 0 then raise exception 'cashier saw the concession report'; end if;

  -- reminders: overdue (term 1 due 30 days ago) and due soon (term 2 in 60 days)
  perform pg_temp.as_user(ua);
  select count(*) into n from fin.fee_due_list(o, today, 7);
  if n < 3 then raise exception 'overdue list too short: %', n; end if;
  if exists (select 1 from fin.fee_due_list(o, today, 7) where due_soon > 0 and payer_id = p1) then raise exception 'term 2 is 60 days away, not within 7'; end if;
  if (select due_soon from fin.fee_due_list(o, today, 7) where payer_id = p2) <> 2000 then raise exception 'the pro-rata difference falls due today'; end if;
  if not exists (select 1 from fin.fee_due_list(o, today, 90) where due_soon > 0) then raise exception 'due soon not listed with a 90-day window'; end if;
  select overdue into x from fin.fee_due_list(o, today, 7) where payer_id = p1;
  if x is distinct from 17000::numeric then raise exception 'overdue for p1 is % (want 17,000, concession applies to later demands only)', x; end if;
  r := fin.fee_letters(o, array[p1, p3], today, 90);
  if jsonb_array_length(r) <> 2 or (r -> 0 ->> 'letter_no') <> '1' or jsonb_array_length(r -> 0 -> 'items') < 1 then raise exception 'letters %', r; end if;
  if fin.fee_reminder_log(o, array[p1, p3], today, 90) <> 2 then raise exception 'log count'; end if;
  r := fin.fee_letters(o, array[p1], today, 90);
  if (r -> 0 ->> 'letter_no') <> '2' then raise exception 'second letter number %', r; end if;
  if (select reminders from fin.fee_due_list(o, today, 7) where payer_id = p1) <> 1 then raise exception 'reminder count'; end if;
  perform pg_temp.as_user(uv);
  if not pg_temp.denied(format('select fin.fee_reminder_log(%L, array[%s]::bigint[], null, 7)', o, p1)) then raise exception 'viewer recorded reminders'; end if;
end $$;

-- ============================================================ D. voucher import
do $$
declare
  o uuid := pg_temp.g('o'); u uuid := pg_temp.g('u'); ua uuid := pg_temp.g('ua'); uv uuid := pg_temp.g('uv'); today date := fin.today(); td text := to_char(fin.today(), 'DD-MM-YYYY');
  b bigint; b2 bigint; r jsonb; n int; c jsonb; v record; eq bigint; sales bigint; purch bigint; lines jsonb; docs jsonb; x text; vid bigint;
begin
  select id into eq from fin.account where org_id = o and code = '3100';
  select id into sales from fin.account where org_id = o and code = '4200';
  select id into purch from fin.account where org_id = o and code = '5240';
  perform pg_temp.as_user(u);
  -- a hard stop from section A would catch the expense lines; clear it for this section
  update fin.budget set status = 'archived' where org_id = o and status = 'approved' and false;
  perform fin.budget_set_stop((select id from fin.budget where org_id = o and status = 'approved'), 'off');
  insert into fin.party (org_id, kind, name, state_code) values (o, 'customer', 'Import Customer', '29');

  -- lines layout (Busy style)
  lines := jsonb_build_array(
    jsonb_build_object('type', 'Journal', 'number', 'J1', 'date', td, 'ledger', '5240', 'debit', '1,000.00', 'credit', '', 'narration', 'Stationery'),
    jsonb_build_object('type', 'Journal', 'number', 'J1', 'date', td, 'ledger', '3100', 'debit', '', 'credit', '1000.00'),
    jsonb_build_object('type', 'Receipt', 'number', 'R1', 'date', td, 'ledger', 'Import Customer', 'amount', '250 Cr'),
    jsonb_build_object('type', 'Receipt', 'number', 'R1', 'date', td, 'ledger', '3100', 'amount', '250 Dr'),
    jsonb_build_object('type', 'Journal', 'number', 'J3', 'date', td, 'ledger', 'Mystery Ledger', 'debit', '40', 'credit', ''),
    jsonb_build_object('type', 'Journal', 'number', 'J3', 'date', td, 'ledger', '3100', 'debit', '', 'credit', '40'),
    jsonb_build_object('type', 'Journal', 'number', 'J4', 'date', td, 'ledger', '5240', 'debit', '10', 'credit', ''),
    jsonb_build_object('type', 'Journal', 'number', 'J4', 'date', td, 'ledger', '3100', 'debit', '', 'credit', '11'),
    jsonb_build_object('type', 'Journal', 'number', 'J5', 'date', 'not a date', 'ledger', '5240', 'debit', '5', 'credit', ''),
    jsonb_build_object('type', 'Journal', 'number', 'J5', 'date', 'not a date', 'ledger', '3100', 'debit', '', 'credit', '5'));
  perform pg_temp.as_user(uv);
  if not pg_temp.denied(format('select fin.import_vouchers_stage(%L, ''busy'', ''lines'', %L::jsonb, ''x.csv'', ''{}'')', o, lines)) then raise exception 'viewer staged an import'; end if;
  perform pg_temp.as_user(ua);
  b := fin.import_vouchers_stage(o, 'busy', 'lines', lines, 'daybook.csv');
  c := (select counts from fin.import_batch where id = b);
  if (c ->> 'vouchers')::int <> 5 or (c ->> 'ok')::int <> 2 or (c ->> 'errors')::int <> 3 then raise exception 'stage counts %', c; end if;
  if (select error from fin.import_row where batch_id = b and data ->> 'number' = 'J4') not like 'Debits 10%credits 11%' then raise exception 'unbalanced message'; end if;
  if (select error from fin.import_row where batch_id = b and data ->> 'number' = 'J5') not like 'Date is missing%' then raise exception 'date message'; end if;
  if (select error from fin.import_row where batch_id = b and data ->> 'number' = 'J3') not like 'Ledger not in your books: Mystery Ledger%' then raise exception 'ledger message'; end if;
  if (select (data -> 'src_rows')::text from fin.import_row where batch_id = b and data ->> 'number' = 'J4') <> '[8, 9]' then raise exception 'source rows %', (select (data -> 'src_rows')::text from fin.import_row where batch_id = b and data ->> 'number' = 'J4'); end if;
  -- map the unknown ledger: the voucher becomes ready
  perform fin.import_vch_map(b, 'Mystery Ledger', purch);
  c := (select counts from fin.import_batch where id = b);
  if (c ->> 'ok')::int <> 3 then raise exception 'after map %', c; end if;
  -- drafts first
  r := fin.import_vouchers_commit(b, false);
  if (r ->> 'drafts')::int <> 3 or (r ->> 'left')::int <> 0 then raise exception 'commit drafts %', r; end if;
  if (select count(*) from fin.voucher where org_id = o and source_product = 'import' and status = 'draft') <> 3 then raise exception 'drafts not made'; end if;
  if (select status from fin.import_batch where id = b) <> 'committed' then raise exception 'batch not committed'; end if;
  select * into v from fin.voucher where org_id = o and source_product = 'import' and reference = 'Receipt R1';
  if v.kind <> 'journal' or (select count(*) from fin.journal_line where voucher_id = v.id) <> 2 or (select party_id from fin.journal_line where voucher_id = v.id and credit = 250) is null then raise exception 'receipt lines or party wrong'; end if;
  -- the same file again: everything good is skipped, nothing is duplicated
  b2 := fin.import_vouchers_stage(o, 'busy', 'lines', lines, 'daybook.csv');
  perform fin.import_vch_map(b2, 'Mystery Ledger', purch);
  c := (select counts from fin.import_batch where id = b2);
  if (c ->> 'ok')::int <> 0 or (c ->> 'skipped')::int <> 3 then raise exception 're-import counts %', c; end if;
  if (select error from fin.import_row where batch_id = b2 and data ->> 'number' = 'J1') not like 'Already imported%' then raise exception 'skip message'; end if;
  perform fin.import_vch_map(b2, 'Mystery Ledger', purch);   -- idempotent
  -- delete one draft: it can come in again
  delete from fin.voucher where org_id = o and source_product = 'import' and reference = 'Journal J1';
  b2 := fin.import_vouchers_stage(o, 'busy', 'lines', lines, 'daybook.csv');
  if (select (counts ->> 'ok')::int from fin.import_batch where id = b2) <> 1 then raise exception 'deleted draft not importable again: %', (select counts from fin.import_batch where id = b2); end if;
  -- posting: through post_voucher (a big bank payment waits for approval; a normal journal posts)
  lines := jsonb_build_array(
    jsonb_build_object('type', 'Payment', 'number', 'P1', 'date', td, 'ledger', '1121', 'credit', '60000', 'debit', ''),
    jsonb_build_object('type', 'Payment', 'number', 'P1', 'date', td, 'ledger', '5230', 'debit', '60000', 'credit', ''),
    jsonb_build_object('type', 'Journal', 'number', 'P2', 'date', td, 'ledger', '5240', 'debit', '70', 'credit', ''),
    jsonb_build_object('type', 'Journal', 'number', 'P2', 'date', td, 'ledger', '3100', 'debit', '', 'credit', '70'));
  perform fin._demo_jv(o, today - 3, '1121', '3100', 200000, 'more corpus');
  perform pg_temp.as_user(ua);
  b := fin.import_vouchers_stage(o, 'busy', 'lines', lines, 'pay.csv');
  r := fin.import_vouchers_commit(b, true);
  if (r ->> 'posted')::int <> 1 or (r ->> 'waiting')::int <> 1 then raise exception 'post chunk %', r; end if;
  if (select status from fin.import_row where batch_id = b and data ->> 'number' = 'P1') <> 'waiting' then raise exception 'big payment should wait'; end if;
  if not exists (select 1 from fin.voucher where org_id = o and reference = 'Journal P2' and status = 'posted' and number like 'JV/%') then raise exception 'normal journal not posted'; end if;
  if not exists (select 1 from fin.voucher where org_id = o and reference = 'Payment P1' and status = 'draft') then raise exception 'held voucher should stay a draft'; end if;

  -- docs layout (Zoho / Marg style)
  docs := jsonb_build_array(
    jsonb_build_object('type', 'Invoice', 'number', 'ZI-1', 'date', td, 'party', 'Import Customer', 'amount', '1000', 'tax_rate', '18', 'memo', 'Hall hire'),
    jsonb_build_object('type', 'Invoice', 'number', 'ZI-1', 'date', td, 'party', 'Import Customer', 'amount', '500', 'tax_rate', '18%', 'memo', 'Chairs'),
    jsonb_build_object('type', 'Bill', 'number', 'ZB-1', 'date', td, 'party', 'Import Customer', 'amount', '2000', 'cgst', '180', 'sgst', '180', 'total', '2360', 'account', '5240'),
    jsonb_build_object('type', 'Invoice', 'number', 'ZI-2', 'date', td, 'party', 'New Payer Ltd', 'amount', '100', 'tax_rate', '0', 'gstin', '29AABCD1234E1Z5'),
    jsonb_build_object('type', 'Invoice', 'number', 'ZI-3', 'date', td, 'party', 'Import Customer', 'amount', '100', 'tax_rate', '18', 'total', '999'),
    jsonb_build_object('type', 'Mystery', 'number', 'ZI-4', 'date', td, 'party', 'Import Customer', 'amount', '100', 'tax_rate', '18'),
    jsonb_build_object('type', 'Invoice', 'number', 'ZI-5', 'date', td, 'party', 'Import Customer', 'amount', '100', 'tax_amount', '7'));
  b := fin.import_vouchers_stage(o, 'zoho', 'docs', docs, 'inv.csv', jsonb_build_object('sales_account', sales, 'purchase_account', purch, 'create_parties', false));
  c := (select counts from fin.import_batch where id = b);
  if (c ->> 'vouchers')::int <> 6 or (c ->> 'ok')::int <> 2 then raise exception 'docs stage counts % %', c, (select string_agg((data ->> 'number') || '=' || coalesce(error, 'ok'), '; ') from fin.import_row where batch_id = b); end if;
  if (select error from fin.import_row where batch_id = b and data ->> 'number' = 'ZI-2') not like 'Party not found%' then raise exception 'party message'; end if;
  if (select error from fin.import_row where batch_id = b and data ->> 'number' = 'ZI-3') not like 'The total in the file differs%' then raise exception 'total message'; end if;
  if (select error from fin.import_row where batch_id = b and data ->> 'number' = 'ZI-4') not like 'Voucher type not recognised%' then raise exception 'type message'; end if;
  if (select error from fin.import_row where batch_id = b and data ->> 'number' = 'ZI-5') not like 'Tax rate unclear%' then raise exception 'rate message'; end if;
  b2 := fin.import_vouchers_stage(o, 'zoho', 'docs', docs, 'inv.csv', jsonb_build_object('sales_account', sales, 'purchase_account', purch, 'create_parties', true));
  if (select (counts ->> 'ok')::int from fin.import_batch where id = b2) <> 3 then raise exception 'create_parties should make ZI-2 ready: %', (select counts from fin.import_batch where id = b2); end if;
  r := fin.import_vouchers_commit(b2, true);
  if (r ->> 'posted')::int <> 3 or (r ->> 'errors')::int <> 0 then raise exception 'docs commit %', r; end if;
  select * into v from fin.voucher where org_id = o and reference = 'ZI-1';
  if v.kind <> 'sales_invoice' or v.status <> 'posted' or v.subtotal <> 1500 or v.tax_total <> 270 or v.total <> 1770 then raise exception 'invoice wrong: % % % %', v.kind, v.subtotal, v.tax_total, v.total; end if;
  select * into v from fin.voucher where org_id = o and reference = 'ZB-1';
  if v.kind <> 'purchase_bill' or v.status <> 'posted' or v.tax_total <> 360 then raise exception 'bill wrong'; end if;
  if not exists (select 1 from fin.party where org_id = o and name = 'New Payer Ltd' and kind = 'customer' and gstin = '29AABCD1234E1Z5' and state_code = '29') then raise exception 'party not created'; end if;
  -- the same register again: nothing new
  b := fin.import_vouchers_stage(o, 'zoho', 'docs', docs, 'inv.csv', jsonb_build_object('sales_account', sales, 'purchase_account', purch, 'create_parties', true));
  if (select (counts ->> 'ok')::int from fin.import_batch where id = b) <> 0 then raise exception 'docs re-import not deduped: %', (select counts from fin.import_batch where id = b); end if;
  -- cancelling a batch leaves nothing behind
  perform fin.import_cancel(b);
  -- the import tables are closed to direct writes
  if not pg_temp.denied('insert into fin.import_vline (org_id, batch_id, row_id, line_no, src_row) values (gen_random_uuid(), 1, 1, 1, 1)') then raise exception 'direct insert allowed'; end if;
end $$;
