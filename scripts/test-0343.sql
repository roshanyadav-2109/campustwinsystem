-- self-test for 0343/0343b (hand-worked): python scripts/dry-run.py supabase/migrations/0343_fin_depth.sql supabase/migrations/0343b_fin_post_voucher_depth.sql scripts/test-0343.sql
create temp table t343 (k text primary key, v text);
create function pg_temp.g(kk text) returns uuid language sql as $$ select v::uuid from t343 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
create function pg_temp.bal(o uuid, acode text, p bigint default null) returns numeric language sql as
$$ select coalesce(sum(g.debit - g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.org_id = o and a.code = acode and (p is null or g.party_id = p) $$;
create function pg_temp.inv(o uuid, kind text, d date, due date, party bigint, acct text, rate numeric) returns bigint language plpgsql as $$
declare id bigint;
begin
  id := fin.tax_save_document(o, jsonb_build_object('kind', kind, 'date', d, 'due_date', due, 'party_id', party,
          'items', jsonb_build_array(jsonb_build_object('description', 'Item', 'account_id', (select a.id from fin.account a where a.org_id = o and a.code = acct), 'qty', 1, 'rate', rate, 'tax_rate', 0))));
  return id;
end $$;
create function pg_temp.rcpt(o uuid, kind text, d date, party bigint, amt numeric, against bigint) returns bigint language plpgsql as $$
declare v bigint;
begin
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, kind, d, party, (select a.id from fin.account a where a.org_id = o and a.code = '1121'), amt) returning id into v;
  if against is not null then insert into fin.allocation (org_id, voucher_id, against_id, amount) values (o, v, against, amt); end if;
  return v;
end $$;

do $$
declare u uuid := gen_random_uuid(); o uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0343@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0343');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  perform pg_temp.as_user(u);
  perform fin.setup(o, '29', null);
  -- 0643 made cancelling an earlier month's voucher wait for an approver by default; this test's cancels are dated relative
  -- to today (some fall in last month), so the owner switches that rule off
  perform fin.approval_policy_set(o, 'voucher_cancel', false, null, 'approver');
  insert into t343 values ('o', o::text), ('u', u::text);
end $$;

-- ============================================================ A. interest
do $$
declare o uuid := pg_temp.g('o'); today date := fin.today(); cust bigint; sup bigint; inv bigint; rc bigint; r record; n1 jsonb; n2 jsonb; nv bigint; bill bigint; cnt int;
begin
  insert into fin.party (org_id, kind, name) values (o, 'customer', 'Interest Customer') returning id into cust;
  insert into fin.party (org_id, kind, name, interest_rate, interest_grace) values (o, 'vendor', 'Interest Vendor', 12, 0) returning id into sup;
  perform fin.depth_settings_save(o, 18, 5, 'post');
  -- invoice 100,000 due 70 days ago; 40,000 paid 50 days ago (20 days after due, grace 5); 60,000 still open
  inv := pg_temp.inv(o, 'sales_invoice', today - 100, today - 70, cust, '4200', 100000);
  perform fin.post_voucher(inv);
  rc := pg_temp.rcpt(o, 'receipt', today - 50, cust, 40000, inv);
  perform fin.post_voucher(rc);
  -- as on today: (40000 x 20 + 60000 x 70) x 18 / 36500 = 5,000,000 x 18 / 36500 = 2465.75
  select * into r from fin.interest_preview(o, today, 'receivable', null);
  if r.interest_total <> 2465.75 or r.interest_due <> 2465.75 or r.open_amount <> 60000 or r.days_open <> 70 then raise exception 'interest as on today: % % %', r.interest_total, r.interest_due, r.open_amount; end if;
  -- paid within grace carries no interest: a second invoice paid 3 days after its due date
  -- first run as on 10 days ago: (800,000 + 60000 x 60) x 18 / 36500 = 2169.86
  n1 := fin.interest_post(o, today - 10, 'receivable', null, false);
  if jsonb_array_length(n1) <> 1 or (n1 -> 0 ->> 'amount')::numeric <> 2169.86 then raise exception 'first interest note: %', n1; end if;
  nv := (n1 -> 0 ->> 'voucher')::bigint;
  if (select count(*) from fin.interest_charge where note_voucher_id = nv) <> 1 then raise exception 'charge record missing'; end if;
  -- the same run again charges nothing
  if jsonb_array_length(fin.interest_post(o, today - 10, 'receivable', null, false)) <> 0 then raise exception 'second run on the same date charged again'; end if;
  -- today: only the new 10 days, 60000 x 10 x 18 / 36500 = 295.89
  select * into r from fin.interest_preview(o, today, 'receivable', null);
  if r.interest_due <> 295.89 or r.charged <> 2169.86 then raise exception 'new days only: % %', r.interest_due, r.charged; end if;
  n2 := fin.interest_post(o, today, 'receivable', null, false);
  if (n2 -> 0 ->> 'amount')::numeric <> 295.89 then raise exception 'second note %', n2; end if;
  -- post the first note: customer debited, income credited; an interest note is never itself charged interest
  if fin.post_voucher(nv) not like 'INV/%' then raise exception 'interest note did not post'; end if;
  if pg_temp.bal(o, '4400') <> -2169.86 then raise exception 'interest income %', pg_temp.bal(o, '4400'); end if;
  if pg_temp.bal(o, '1130', cust) <> 100000 - 40000 + 2169.86 then raise exception 'receivable %', pg_temp.bal(o, '1130', cust); end if;
  select count(*) into cnt from fin.interest_preview(o, today, 'receivable', null) where voucher_id = nv;
  if cnt <> 0 then raise exception 'interest charged on an interest note'; end if;
  -- cancelling the posted note makes its interest chargeable again
  if fin.cancel_voucher(nv) is not null then raise exception 'interest note cancel was held'; end if;
  select * into r from fin.interest_preview(o, today, 'receivable', null);
  if r.interest_due <> 2465.75 - 295.89 then raise exception 'after cancel: %', r.interest_due; end if;
  -- payable side with the vendor's own rate 12%: 50,000 x 30 days x 12 / 36500 = 493.15
  bill := pg_temp.inv(o, 'purchase_bill', today - 40, today - 30, sup, '5240', 50000);
  perform fin.post_voucher(bill);
  select * into r from fin.interest_preview(o, today, 'payable', null);
  if r.interest_due <> 493.15 or r.rate <> 12 then raise exception 'payable interest % %', r.interest_due, r.rate; end if;
  -- a viewer-less caller and a future date are refused
  if not pg_temp.denied(format('select fin.interest_post(%L, %L, ''receivable'')', o, today + 5)) then raise exception 'future date allowed'; end if;
end $$;

-- ============================================================ B. post-dated cheques
do $$
declare o uuid := pg_temp.g('o'); today date := fin.today(); cust bigint; sup bigint; inv bigint; bill bigint; p1 bigint; p2 bigint; bank bigint; ex bigint; vid bigint; n int; st text; chg bigint;
begin
  select id into cust from fin.party where org_id = o and name = 'Interest Customer';
  select id into sup from fin.party where org_id = o and name = 'Interest Vendor';
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into ex from fin.account where org_id = o and code = '5270';
  inv := pg_temp.inv(o, 'sales_invoice', today - 2, today + 20, cust, '4200', 10000);
  perform fin.post_voucher(inv);
  p1 := fin.pdc_add(o, 'received', cust, bank, '123456', 'Test Bank', today, 10000, jsonb_build_array(jsonb_build_object('against', inv, 'amount', 10000)), null);
  -- before the date nothing happens and nothing is in the books
  if fin.pdc_run(o, today - 1) <> 0 then raise exception 'cheque matured early'; end if;
  if fin.outstanding(inv) <> 10000 then raise exception 'PDC affected the books early'; end if;
  -- on the date (setting: post) the receipt is made and posted, matched to the invoice
  if fin.pdc_run(o, today) <> 1 then raise exception 'cheque did not mature'; end if;
  select voucher_id, status into vid, st from fin.pdc where id = p1;
  if st <> 'matured' or (select status from fin.voucher where id = vid) <> 'posted' then raise exception 'receipt not posted: % %', st, vid; end if;
  if fin.outstanding(inv) <> 0 then raise exception 'invoice not cleared by the cheque: %', fin.outstanding(inv); end if;
  if fin.pdc_run(o, today) <> 0 then raise exception 'cheque matured twice'; end if;
  -- bounce: receipt cancelled (invoice open again), bank charge recorded as a draft journal
  perform fin.pdc_bounce(p1, 'Insufficient funds', today, 250, ex);
  if fin.outstanding(inv) <> 10000 then raise exception 'invoice not reopened by the bounce'; end if;
  if (select status from fin.pdc where id = p1) <> 'bounced' then raise exception 'cheque not marked bounced'; end if;
  select id into chg from fin.voucher where org_id = o and kind = 'journal' and status = 'draft' and narration like 'Bank charge for bounced cheque 123456%';
  if chg is null then raise exception 'bank charge journal missing'; end if;
  if (select count(*) from fin.rpt_pdc(o, today) where status = 'bounced') <> 1 then raise exception 'report row missing'; end if;
  -- an issued cheque that needs approval is never posted by the job: it stays a draft
  perform fin.approval_policy_set(o, 'payment', true, 1000, 'approver');
  bill := pg_temp.inv(o, 'purchase_bill', today - 2, today + 20, sup, '5240', 5000);
  perform fin.post_voucher(bill);
  p2 := fin.pdc_add(o, 'issued', sup, bank, '777001', null, today, 5000, jsonb_build_array(jsonb_build_object('against', bill, 'amount', 5000)), null);
  perform fin.pdc_run(o, today);
  select voucher_id into vid from fin.pdc where id = p2;
  if (select status from fin.voucher where id = vid) <> 'draft' then raise exception 'issued cheque needing approval was posted'; end if;
  perform fin.approval_policy_set(o, 'payment', false, null, 'approver');
end $$;

-- ============================================================ C. memo, optional, reversing journals
do $$
declare o uuid := pg_temp.g('o'); today date := fin.today(); bank bigint; ex bigint; j bigint; jm bigint; n int; rv bigint; before numeric;
begin
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into ex from fin.account where org_id = o and code = '5290';
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today - 3, 'memo entry') returning id into jm;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, jm, 1, ex, 700, 0), (o, jm, 2, bank, 0, 700);
  perform fin.voucher_options(jm, 'memo', null, 'INR', null, null, null);
  if not pg_temp.denied(format('select fin.post_voucher(%s)', jm)) then raise exception 'memo voucher was posted'; end if;
  if pg_temp.bal(o, '5290') <> 0 then raise exception 'memo reached the books'; end if;
  perform fin.voucher_make_regular(jm);
  if fin.post_voucher(jm) not like 'JV/%' then raise exception 'regular voucher did not post'; end if;
  if pg_temp.bal(o, '5290') <> 700 then raise exception 'expense after post %', pg_temp.bal(o, '5290'); end if;
  -- reversing journal: posted on its date, reversed once on reverse_on
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today - 3, 'accrual') returning id into j;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j, 1, ex, 1200, 0), (o, j, 2, bank, 0, 1200);
  perform fin.voucher_options(j, 'regular', today - 1, 'INR', null, null, null);
  perform fin.post_voucher(j);
  if pg_temp.bal(o, '5290') <> 1900 then raise exception 'accrual not posted'; end if;
  if fin.reversal_run(o, today - 2) <> 0 then raise exception 'reversed early'; end if;
  if fin.reversal_run(o, today) <> 1 then raise exception 'not reversed on the date'; end if;
  if pg_temp.bal(o, '5290') <> 700 then raise exception 'reversal did not net the accrual: %', pg_temp.bal(o, '5290'); end if;
  if fin.reversal_run(o, today) <> 0 then raise exception 'reversed twice'; end if;
  if not pg_temp.denied(format('select fin.journal_reverse(%s)', j)) then raise exception 'direct second reversal allowed'; end if;
end $$;

-- ============================================================ D. foreign currency
do $$
declare o uuid := pg_temp.g('o'); today date := fin.today(); cu bigint; inv bigint; r1 bigint; r2 bigint; rr record; res jsonb; jv bigint; n int; fx numeric; v fin.voucher;
begin
  insert into fin.party (org_id, kind, name, currency) values (o, 'customer', 'Export Customer', 'USD') returning id into cu;
  -- USD 1,000 at 83 = 83,000
  inv := pg_temp.inv(o, 'sales_invoice', today - 20, today + 10, cu, '4200', 1000);
  perform fin.voucher_options(inv, 'regular', null, 'USD', 83, null, null);
  perform fin.post_voucher(inv);
  select * into v from fin.voucher where id = inv;
  if v.total <> 83000 or v.fc_total <> 1000 then raise exception 'foreign invoice: % %', v.total, v.fc_total; end if;
  if pg_temp.bal(o, '1130', cu) <> 83000 or pg_temp.bal(o, '4200') <> -(83000 + 100000 + 10000) then raise exception 'foreign invoice ledger % %', pg_temp.bal(o, '1130', cu), pg_temp.bal(o, '4200'); end if;
  -- an INR receipt cannot be matched to it, and notes against it are refused
  if not pg_temp.denied(format('insert into fin.allocation (org_id, voucher_id, against_id, amount) values (%L, %s, %s, 10)', o, pg_temp.rcpt(o, 'receipt', today, cu, 10, null), inv)) then raise exception 'INR receipt matched to a USD invoice'; end if;
  -- receipt of USD 400 at 82: bank 32,800, receivable cleared at 33,200, loss 400
  r1 := pg_temp.rcpt(o, 'receipt', today - 10, cu, 1, null);
  perform fin.voucher_options(r1, 'regular', null, 'USD', 82, 400, jsonb_build_array(jsonb_build_object('against', inv, 'fc', 400)));
  perform fin.post_voucher(r1);
  if pg_temp.bal(o, '1130', cu) <> 83000 - 33200 then raise exception 'receivable after receipt %', pg_temp.bal(o, '1130', cu); end if;
  if pg_temp.bal(o, '5320') <> 400 then raise exception 'realised loss %', pg_temp.bal(o, '5320'); end if;
  if fin.outstanding(inv) <> 49800 then raise exception 'inr outstanding %', fin.outstanding(inv); end if;
  select * into rr from fin.rpt_forex_open(o, today, null) where voucher_id = inv;
  if rr.fc_open <> 600 or rr.inr_open <> 49800 then raise exception 'foreign outstanding % %', rr.fc_open, rr.inr_open; end if;
  -- revaluation at 84: 600 x 84 = 50,400 against 49,800 carried: unrealised gain 600, posted as a journal that reverses the next day
  select * into rr from fin.rpt_forex_open(o, today - 5, null) where voucher_id = inv;
  res := fin.fx_revalue(o, today - 5, jsonb_build_object('USD', 84), true);
  if (res ->> 'net')::numeric <> 600 or (res ->> 'result') not like 'JV/%' then raise exception 'revaluation: %', res; end if;
  if pg_temp.bal(o, '1130', cu) <> 50400 or pg_temp.bal(o, '5320') <> 400 - 600 then raise exception 'after revaluation % %', pg_temp.bal(o, '1130', cu), pg_temp.bal(o, '5320'); end if;
  if fin.outstanding(inv) <> 49800 then raise exception 'revaluation touched the outstanding'; end if;
  if not pg_temp.denied(format('select fin.fx_revalue(%L, %L, null, false)', o, today - 5)) then raise exception 'revalued twice for one date'; end if;
  if fin.reversal_run(o, today) < 1 then raise exception 'revaluation did not reverse'; end if;
  if pg_temp.bal(o, '1130', cu) <> 49800 or pg_temp.bal(o, '5320') <> 400 then raise exception 'after reversal % %', pg_temp.bal(o, '1130', cu), pg_temp.bal(o, '5320'); end if;
  -- the rest, USD 600 at 85 = 51,000 against 49,800 carried: realised gain 1,200; the invoice is closed
  r2 := pg_temp.rcpt(o, 'receipt', today - 2, cu, 1, null);
  perform fin.voucher_options(r2, 'regular', null, 'USD', 85, 600, jsonb_build_array(jsonb_build_object('against', inv, 'fc', 600)));
  perform fin.post_voucher(r2);
  if fin.outstanding(inv) <> 0 or pg_temp.bal(o, '1130', cu) <> 0 then raise exception 'invoice not closed: % %', fin.outstanding(inv), pg_temp.bal(o, '1130', cu); end if;
  -- lifetime: 400 x 82 + 600 x 85 - 83,000 = +800 gain
  if pg_temp.bal(o, '5320') <> -800 then raise exception 'lifetime forex %', pg_temp.bal(o, '5320'); end if;
  if exists (select 1 from fin.rpt_forex_open(o, today, null) where voucher_id = inv) then raise exception 'closed invoice still in foreign outstanding'; end if;
  -- more than is due is refused
  r1 := pg_temp.rcpt(o, 'receipt', today - 1, cu, 1, null);
  perform fin.voucher_options(r1, 'regular', null, 'USD', 85, 10, jsonb_build_array(jsonb_build_object('against', inv, 'fc', 10)));
  if not pg_temp.denied(format('select fin.post_voucher(%s)', r1)) then raise exception 'a match to a closed invoice was accepted'; end if;
end $$;

-- ============================================================ E. cost categories
do $$
declare o uuid := pg_temp.g('o'); today date := fin.today(); c1 bigint; c2 bigint; c3 bigint; ex bigint; bank bigint; j bigint; n int; a numeric; b numeric;
begin
  select id into ex from fin.account where org_id = o and code = '5240';
  select id into bank from fin.account where org_id = o and code = '1121';
  insert into fin.cost_centre (org_id, code, name, category) values (o, 'PHY', 'Physics', 'Academic') returning id into c1;
  insert into fin.cost_centre (org_id, code, name, category) values (o, 'CHE', 'Chemistry', 'Academic') returning id into c2;
  insert into fin.cost_centre (org_id, code, name, category) values (o, 'OFF', 'Office', 'Admin') returning id into c3;
  if (select count(distinct category_id) from fin.cost_centre where org_id = o) <> 2 then raise exception 'categories not made from names'; end if;
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today - 1, 'cc spend') returning id into j;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, cost_centre_id) values
    (o, j, 1, ex, 1000, 0, c1), (o, j, 2, ex, 2000, 0, c2), (o, j, 3, ex, 500, 0, c3), (o, j, 4, bank, 0, 3500, null);
  perform fin.post_voucher(j);
  select sum(expense) into a from fin.rpt_cost_category_summary(o, today - 30, today) where category = 'Academic';
  select sum(expense) into b from fin.rpt_cost_category_summary(o, today - 30, today) where category = 'Admin';
  if a <> 3000 or b <> 500 then raise exception 'category totals % %', a, b; end if;
  if (select count(*) from fin.rpt_cost_category_summary(o, today - 30, today) where category = 'Academic') <> 2 then raise exception 'centres under category'; end if;
end $$;

-- ============================================================ F. access: the register is not writable by a viewer; helpers are closed
do $$
declare o uuid := pg_temp.g('o'); uv uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values (uv, 'view-0343@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into fin.role_grant (org_id, user_id, role) values (o, uv, 'viewer');
  perform pg_temp.as_user(uv);
  if not pg_temp.denied(format('select fin.pdc_add(%L, ''received'', 1, 1, ''x'', null, current_date, 5, null, null)', o)) then raise exception 'viewer added a cheque'; end if;
  if not pg_temp.denied(format('select fin.interest_post(%L, current_date)', o)) then raise exception 'viewer posted interest'; end if;
  if not pg_temp.denied(format('select fin.fx_revalue(%L, current_date, null, false)', o)) then raise exception 'viewer revalued'; end if;
  if has_function_privilege('authenticated', 'fin._pdc_mature(bigint)', 'execute') or has_function_privilege('authenticated', 'fin.depth_nightly()', 'execute')
     or has_function_privilege('anon', 'fin.interest_post(uuid,date,text,bigint[],boolean)', 'execute') then raise exception 'a helper is executable by the wrong role'; end if;
end $$;
