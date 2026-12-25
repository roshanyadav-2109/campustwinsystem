-- Self-test for 1076 (real bank account names). Rolled back by the runner; raises on failure.
do $$
declare u uuid := gen_random_uuid(); x uuid := gen_random_uuid(); o uuid := gen_random_uuid(); gw bigint; j jsonb; j2 jsonb; main bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-1076@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (x, 'out-1076@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 1076');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, u, 'finance_head') on conflict do nothing;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  perform fin.setup(o, '29', null);
  select id into main from fin.account where org_id = o and code = '1121';
  gw := fin.fee_gw_add(o, 'razorpay', 'test', null);

  j := fin.bank_ledger_save(o, 'HDFC Bank', 'current', '1234', 'hdfc0000123', null, gw, 'hdfc');
  assert (j ->> 'account_id')::bigint = main, 'generic renamed, not duplicated';
  assert (select name = 'HDFC Bank Current ••1234' and code = '1121' and ifsc = 'HDFC0000123' from fin.account where id = main), 'name';
  assert (select receipt_account = main from fin.gateway_setting where id = gw), 'gateway settles into it';
  assert (select count(*) = 1 from fin.bank_account where org_id = o and account_id = main and pay_format = 'hdfc'), 'statement set-up';

  j2 := fin.bank_ledger_save(o, 'State Bank of India', 'savings', '4821');
  assert (j2 ->> 'account_id')::bigint <> main, 'second account is new';
  assert (fin.bank_ledger_save(o, 'State Bank of India', 'savings', '4821') ->> 'account_id') = (j2 ->> 'account_id'), 'same details reuse';

  begin perform fin.bank_ledger_save(o, 'Axis Bank', 'current', '123456789'); raise exception 'bad'; exception when others then assert sqlerrm like 'Enter the last 4%', sqlerrm; end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin perform fin.bank_ledger_save(o, 'Axis Bank', 'current', '9999'); raise exception 'bad'; exception when others then assert sqlerrm like 'Only the account owner%', sqlerrm; end;
end $$;
