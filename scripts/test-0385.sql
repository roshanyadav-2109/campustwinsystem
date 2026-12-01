-- Self-test for 0385 (Finance M4, M5, Low). python scripts/dry-run.py supabase/migrations/0385_fin_pdc_hash_reverse_approvals.sql scripts/test-0385.sql
create temp table t385 (k text primary key, v text);
create function pg_temp.g(kk text) returns uuid language sql as $$ select v::uuid from t385 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
do $$
declare u uuid := gen_random_uuid(); o uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0385@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0385');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  perform pg_temp.as_user(u);
  perform fin.setup(o, '29', null);
  insert into t385 values ('o', o::text), ('u', u::text);
end $$;
do $$
declare o uuid := pg_temp.g('o'); today date := fin.today(); sup bigint; bank bigint; ex bigint; p1 bigint; p2 bigint; v1 bigint; v2 bigint; j bigint; rv bigint;
        h1 text; h2 text; bill bigint;
begin
  insert into fin.party (org_id, kind, name) values (o, 'vendor', 'Sub-limit Vendor') returning id into sup;
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into ex from fin.account where org_id = o and code = '5290';
  perform fin.depth_settings_save(o, 18, 5, 'post');
  perform fin.approval_policy_set(o, 'payment', true, 1000, 'approver');

  -- M4: two cheques of 800 to one party on one day, each under the 1000 limit: the second is held as a draft
  p1 := fin.pdc_add(o, 'issued', sup, bank, '900001', null, today, 800, null, null);
  p2 := fin.pdc_add(o, 'issued', sup, bank, '900002', null, today, 800, null, null);
  perform fin.pdc_run(o, today);
  select voucher_id into v1 from fin.pdc where id = p1; select voucher_id into v2 from fin.pdc where id = p2;
  if (select status from fin.voucher where id = v1) <> 'posted' then raise exception 'FAIL 1 first sub-limit cheque not posted'; end if;
  if (select status from fin.voucher where id = v2) <> 'draft' then raise exception 'FAIL 2 second cheque posted unattended past the limit'; end if;

  -- M5: the hash moves with voucher_tax, voucher_item_tax and fc_amount
  insert into fin.voucher (org_id, kind, date, party_id, narration) values (o, 'purchase_bill', today, sup, 'hash bill') returning id into bill;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate) values (o, bill, 1, 'Item', ex, 1, 100, 0);
  h1 := fin._voucher_hash(bill);
  update fin.voucher_item set fc_amount = 5 where voucher_id = bill;
  h2 := fin._voucher_hash(bill);
  if h1 = h2 then raise exception 'FAIL 3 hash ignores fc_amount'; end if;
  insert into fin.voucher_item_tax (org_id, voucher_id, line_no, hsn_sac) values (o, bill, 1, '9983');
  h1 := fin._voucher_hash(bill);
  update fin.voucher_item_tax set hsn_sac = '9984' where voucher_id = bill;
  if h1 = fin._voucher_hash(bill) then raise exception 'FAIL 4 hash ignores voucher_item_tax'; end if;
  insert into fin.voucher_tax (org_id, voucher_id, place_of_supply) values (o, bill, '29');
  h1 := fin._voucher_hash(bill);
  update fin.voucher_tax set reverse_charge = not reverse_charge where voucher_id = bill;
  if h1 = fin._voucher_hash(bill) then raise exception 'FAIL 5 hash ignores voucher_tax'; end if;

  -- Low: a reversal that credits bank is held under the same rule (the journal debits bank, so its reversal credits it)
  perform fin.approval_policy_set(o, 'payment', false, null, 'approver');
  insert into fin.voucher (org_id, kind, date, narration) values (o, 'journal', today - 3, 'income accrual') returning id into j;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values (o, j, 1, bank, 5000, 0), (o, j, 2, ex, 0, 5000);
  perform fin.voucher_options(j, 'regular', today - 1, 'INR', null, null, null);
  perform fin.post_voucher(j);
  perform fin.approval_policy_set(o, 'payment', true, 1000, 'approver');
  rv := fin.journal_reverse(j);
  if (select status from fin.voucher where id = rv) <> 'draft' then raise exception 'FAIL 6 bank-crediting reversal was not held'; end if;
  raise notice 'test-0385 OK';
end $$;
