-- self-test for 0340: python scripts/dry-run.py supabase/migrations/0340_fin_best_of.sql scripts/test-0340.sql
create temp table t340 (k text primary key, v text);
create function pg_temp.g(kk text) returns uuid language sql as $$ select v::uuid from t340 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

do $$
declare u uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0340@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0340@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ux, 'out-0340@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0340'), (o2, 'Sample - 0340 other');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active'), (o2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, uv, 'viewer');
  perform pg_temp.as_user(u);
  perform fin.setup(o, '29', null);
  insert into t340 values ('o', o::text), ('u', u::text), ('uv', uv::text), ('ux', ux::text);
end $$;

do $$
declare
  o uuid := pg_temp.g('o'); u uuid := pg_temp.g('u'); uv uuid := pg_temp.g('uv'); ux uuid := pg_temp.g('ux');
  bank bigint; eq bigint; ex bigint; sup bigint; cust bigint; inc bigint; b1 bigint; b2 bigint; inv bigint; rc bigint; imp bigint; n int; d jsonb; r record; bk bigint; ch bigint; today date := fin.today();
  cf numeric;
begin
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into eq from fin.account where org_id = o and code = '3100';
  select id into ex from fin.account where org_id = o and code = '5240';
  select id into inc from fin.account where org_id = o and code = '4200';
  perform pg_temp.as_user(u);
  insert into fin.party (org_id, kind, name, state_code, gstin) values (o, 'vendor', 'Sample Supplier', '29', '29AABCD1234E1Z5') returning id into sup;
  insert into fin.party (org_id, kind, name, state_code) values (o, 'customer', 'Sample Customer', '29') returning id into cust;
  -- money in, a bill and an invoice, partly settled
  perform fin._demo_jv(o, today - 20, '1121', '3100', 100000, 'corpus');
  select fin.tax_save_document(o, jsonb_build_object('kind', 'purchase_bill', 'date', today - 10, 'party_id', sup, 'reference', 'INV/0007', 'itc', 'eligible',
    'items', jsonb_build_array(jsonb_build_object('description', 'x', 'account_id', ex, 'qty', 1, 'rate', 1000, 'tax_rate', 18)))) into b1;
  perform fin.post_voucher(b1);
  select fin.tax_save_document(o, jsonb_build_object('kind', 'sales_invoice', 'date', today - 40, 'due_date', today - 30, 'party_id', cust,
    'items', jsonb_build_array(jsonb_build_object('description', 'y', 'account_id', inc, 'qty', 1, 'rate', 5000, 'tax_rate', 0)))) into inv;
  perform fin.post_voucher(inv);
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount) values (o, 'receipt', today - 5, cust, bank, 2000) returning id into rc;
  insert into fin.allocation (org_id, voucher_id, against_id, amount) values (o, rc, inv, 2000);
  perform fin.post_voucher(rc);

  -- ageing
  select * into r from fin.rpt_ageing(o, 'receivable', today) where voucher_id = inv;
  if r.balance <> 3000 or r.days_over <> 30 then raise exception 'ageing wrong: % %', r.balance, r.days_over; end if;
  select count(*) into n from fin.rpt_ageing(o, 'payable', today);
  if n <> 1 then raise exception 'payable ageing rows %', n; end if;
  select count(*) into n from fin.rpt_ageing(o, 'receivable', today - 6) where voucher_id = inv and balance = 5000;
  if n <> 1 then raise exception 'ageing as on an earlier date should ignore later receipts'; end if;

  -- party statement
  select balance into cf from fin.party_statement(o, cust, today - 60, today) order by (row_type <> 'opening'), date desc, voucher_id desc limit 1;
  select count(*) into n from fin.party_statement(o, cust, today - 60, today);
  if n <> 3 then raise exception 'statement rows %', n; end if;
  select balance into cf from fin.party_statement(o, cust, today - 60, today) where row_type = 'line' order by date desc limit 1;
  if cf <> 3000 then raise exception 'statement closing %', cf; end if;
  select balance into cf from fin.party_statement(o, cust, today - 3, today) where row_type = 'opening';
  if cf <> 3000 then raise exception 'statement opening %', cf; end if;

  -- cash flow ties to the bank movement
  select amount into cf from fin.rpt_cash_flow(o, today - 60, today) where sort = 53;
  if cf <> 0 then raise exception 'cash flow does not tie: %', cf; end if;
  select amount into cf from fin.rpt_cash_flow(o, today - 60, today) where sort = 52;
  if cf <> 102000 then raise exception 'closing cash %', cf; end if;
  select count(*) into n from fin.rpt_ratios(o, today - 60, today);
  if n < 5 then raise exception 'ratios %', n; end if;

  -- GSTR-2B: one agrees, one differs in tax, one is not in the books
  d := jsonb_build_object('data', jsonb_build_object('rtnprd', to_char(today - 10, 'MMYYYY'), 'docdata', jsonb_build_object('b2b', jsonb_build_array(
    jsonb_build_object('ctin', '29AABCD1234E1Z5', 'trdnm', 'Sample Supplier', 'inv', jsonb_build_array(
      jsonb_build_object('inum', 'inv-0007', 'dt', '01-01-2026', 'txval', 1000, 'cgst', 90, 'sgst', 90, 'igst', 0, 'cess', 0, 'itcavl', 'Y'),
      jsonb_build_object('inum', 'INV/0008', 'dt', '01-01-2026', 'items', jsonb_build_array(jsonb_build_object('txval', 500, 'igst', 90)), 'itcavl', 'N')))))));
  imp := fin.gstr2b_import(o, 't.json', d);
  select count(*) into n from fin.gstr2b_row where import_id = imp and status = 'matched' and voucher_id = b1;
  if n <> 1 then raise exception 'matched rows %', n; end if;
  select count(*) into n from fin.gstr2b_row where import_id = imp and status = 'missing_in_books';
  if n <> 1 then raise exception 'missing rows %', n; end if;
  -- bad file
  if not pg_temp.denied(format('select fin.gstr2b_import(%L, ''x'', ''{"a":1}'')', o)) then raise exception 'bad file accepted'; end if;
  -- a bill whose tax differs
  perform fin.gstr2b_import(o, 't.json', jsonb_set(d, '{data,docdata,b2b,0,inv,0,cgst}', '50'));
  select count(*) into n from fin.gstr2b_row r2 join fin.gstr2b_import i on i.id = r2.import_id where i.org_id = o and r2.status = 'mismatch';
  if n <> 1 then raise exception 'mismatch rows %', n; end if;

  -- recurring: copies the invoice, makes drafts for each due month, stops at the end date
  rc := fin.recurring_from_voucher(inv, 'Monthly', 'monthly', today - 70, today - 35);
  n := fin.recurring_run(o, today);
  if n <> 2 then raise exception 'recurring drafts % (expected 2)', n; end if;
  select count(*) into n from fin.voucher where org_id = o and kind = 'sales_invoice' and status = 'draft';
  if n <> 2 then raise exception 'draft invoices %', n; end if;
  if (select active from fin.recurring where id = rc) then raise exception 'ended schedule still active'; end if;
  if fin.recurring_run(o, today) <> 0 then raise exception 'ran twice'; end if;

  -- cheque register
  select id into bk from fin.bank_account where org_id = o limit 1;
  if bk is null then insert into fin.bank_account (org_id, account_id, label) values (o, bank, 'Main') returning id into bk; end if;
  ch := fin.cheque_record(o, bk, '000555', 'Sample Supplier', 1180, today, true, null);
  if not pg_temp.denied(format('select fin.cheque_record(%L, %s, ''000555'', ''X'', 5, current_date, true, null)', o, bk)) then raise exception 'duplicate cheque accepted'; end if;
  perform fin.cheque_void(ch, 'misprint');
  perform fin.cheque_record(o, bk, '000555', 'Sample Supplier', 1180, today, true, null);

  -- who may do what
  perform pg_temp.as_user(uv);
  set local role authenticated;
  n := (select count(*) from fin.recurring);
  reset role;
  if n <> 1 then raise exception 'viewer cannot read recurring'; end if;
  if not pg_temp.denied(format('select fin.recurring_run(%L, current_date)', o)) then raise exception 'viewer ran recurring'; end if;
  if not pg_temp.denied(format('select fin.gstr2b_import(%L, ''x'', %L::jsonb)', o, d::text)) then raise exception 'viewer imported'; end if;
  if not pg_temp.denied(format('select fin.cheque_record(%L, %s, ''000777'', ''X'', 5, current_date, true, null)', o, bk)) then raise exception 'viewer recorded cheque'; end if;
  if (select count(*) from fin.rpt_ageing(o, 'payable', today)) <> 1 then raise exception 'viewer cannot read ageing'; end if;
  perform pg_temp.as_user(ux);
  if (select count(*) from fin.rpt_ageing(o, 'payable', today)) <> 0 then raise exception 'outsider read ageing'; end if;
  set local role authenticated;
  n := (select count(*) from fin.gstr2b_row) + (select count(*) from fin.cheque_print);
  reset role;
  if n <> 0 then raise exception 'outsider read rows'; end if;
  if not pg_temp.denied(format('select fin.recurring_from_voucher(%s, ''x'', ''monthly'', current_date, null)', inv)) then raise exception 'outsider copied invoice'; end if;
  set local role authenticated;
  if not pg_temp.denied('insert into fin.recurring (org_id, title, kind, frequency, next_date, doc) values (gen_random_uuid(), ''x'', ''sales_invoice'', ''monthly'', current_date, ''{}'')') then raise exception 'direct insert allowed'; end if;
  reset role;
  raise notice 'TEST 0340 OK';
end $$;
