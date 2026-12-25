-- Self-test for 1073 (import past gateway payments). Rolled back by the runner; raises on failure.
do $$
declare u uuid := gen_random_uuid(); x uuid := gen_random_uuid(); o uuid := gen_random_uuid(); gw bigint; b bigint; b2 bigint; j jsonb;
        acc bigint; party bigint; payer bigint; rows jsonb; rc bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-1073@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (x, 'out-1073@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 1073');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, u, 'finance_head') on conflict do nothing;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  perform fin.setup(o, '29', null);
  perform fin.fee_setup(o);
  select id into acc from fin.account where org_id = o and account_type = 'bank' and active and not is_group order by code limit 1;
  assert acc is not null, 'no bank account';
  update fin.fee_settings set default_bank_account = acc where org_id = o;
  insert into fin.party (org_id, kind, name) values (o, 'customer', 'Asha 1073') returning id into party;
  insert into fin.payer (org_id, party_id, admission_no, name, phone) values (o, party, 'A-1073', 'Asha 1073', '9000000731') returning id into payer;

  -- live gateway: matched, unmatched, and an extra that only adds detail
  gw := fin.fee_gw_add(o, 'razorpay', 'live', null);
  b := fin.gateway_import_start(o, gw, 'api', fin.today() - 10, fin.today());
  rows := jsonb_build_array(
    jsonb_build_object('id', 'pay_1073a', 'order_id', 'order_1073a', 'amount', 1500, 'currency', 'INR', 'status', 'captured', 'paid_at', now() - interval '2 days', 'method', 'upi', 'fee', 35.4,
      'payer', jsonb_build_object('name', 'Parent', 'phone', '+919000000731'), 'detail', jsonb_build_object('method', jsonb_build_object('UPI id', 'a@upi'), 'notes', jsonb_build_object()), 'raw', jsonb_build_object('payment', jsonb_build_object('id', 'pay_1073a'))),
    jsonb_build_object('id', 'pay_1073b', 'amount', 700, 'currency', 'INR', 'status', 'captured', 'paid_at', now() - interval '1 day', 'payer', jsonb_build_object('name', 'Nobody'), 'detail', '{}'::jsonb, 'raw', '{}'::jsonb),
    jsonb_build_object('id', 'pay_1073a', 'detail', jsonb_build_object('settlement', jsonb_build_object('UTR', 'U1')), 'raw', jsonb_build_object('settlement', jsonb_build_object('utr', 'U1'))),
    jsonb_build_object('id', 'pay_elsewhere', 'detail', jsonb_build_object('refunds', jsonb_build_object('r1', jsonb_build_object('Amount', 1))), 'raw', '{}'::jsonb));
  assert fin.gateway_import_stage(b, rows, null, true) = 2, 'two payments expected';
  assert (select match from fin.gateway_import_row where batch_id = b and payment_id = 'pay_1073a') = 'new', 'phone match';
  assert (select match from fin.gateway_import_row where batch_id = b and payment_id = 'pay_1073b') = 'unmatched', 'unmatched';
  assert (select detail -> 'settlement' ->> 'UTR' = 'U1' and detail -> 'method' ->> 'UPI id' = 'a@upi' and raw ? 'settlement' and raw ? 'payment'
            from fin.gateway_import_row where batch_id = b and payment_id = 'pay_1073a'), 'details merged';
  j := fin.gateway_import_commit(b, true, null);
  assert (j ->> 'imported')::int = 2 and (j ->> 'left')::int = 0, 'commit ' || j || ' ' || coalesce((select string_agg(error, '; ') from fin.gateway_import_row where batch_id = b), '');
  select receipt_id into rc from fin.gateway_payment where org_id = o and payment_id = 'pay_1073a';
  assert (select amount = 1500 and mode = 'gateway' and reference = 'razorpay pay_1073a' and receipt_date = ((now() - interval '2 days') at time zone 'Asia/Kolkata')::date
            from fin.fee_receipt where id = rc), 'receipt';
  assert (select voucher_id is not null and receipt_id is null from fin.gateway_payment where org_id = o and payment_id = 'pay_1073b'), 'unmatched voucher';

  -- the same payments again: nothing new
  b2 := fin.gateway_import_start(o, gw, 'csv', null, null, 'r.csv');
  perform fin.gateway_import_stage(b2, rows, null, true);
  assert (select count(*) from fin.gateway_import_row where batch_id = b2 and match = 'existing') = 2, 'already in finance';
  j := fin.gateway_import_commit(b2, true, null);
  assert (j ->> 'imported')::int = 0, 'imported twice ' || j;

  -- test-mode payments never reach the books of an organisation that is not a sample institution
  gw := fin.fee_gw_add(o, 'test', 'test', null);
  b := fin.gateway_import_start(o, gw, 'api', fin.today() - 1, fin.today());
  perform fin.gateway_import_stage(b, jsonb_build_array(jsonb_build_object('id', 't1', 'amount', 10, 'currency', 'INR', 'paid_at', now())), null, true);
  begin perform fin.gateway_import_commit(b, true, null); raise exception 'FAIL test payment in real books';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  begin perform fin.gateway_import_start(o, gw, 'api', fin.today() - 100, fin.today()); raise exception 'FAIL long range';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', x, 'role', 'authenticated')::text, true);
  begin perform fin.gateway_import_commit(b2, true, null); raise exception 'FAIL stranger committed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.gateway_import_start(o, gw, 'csv'); raise exception 'FAIL stranger started';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  assert not has_table_privilege('authenticated', 'fin.gateway_import_row', 'insert'), 'staging writable';
  assert not has_table_privilege('authenticated', 'fin.gateway_payment', 'insert'), 'link record writable';
end $$;
