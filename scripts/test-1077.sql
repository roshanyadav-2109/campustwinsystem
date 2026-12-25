-- Self-test for 1077 (instant gateway payments). Rolled back by the runner; raises on failure.
do $$
declare u uuid := gen_random_uuid(); x uuid := gen_random_uuid(); o uuid := gen_random_uuid(); gw bigint; acc bigint; party bigint; payer bigint;
        rows jsonb; j jsonb; v_row bigint; tok text; v_claims text;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-1077@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (x, 'out-1077@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 1077');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, u, 'finance_head') on conflict do nothing;
  v_claims := jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  perform set_config('request.jwt.claims', v_claims, true);
  perform fin.setup(o, '29', null);
  perform fin.fee_setup(o);
  select id into acc from fin.account where org_id = o and account_type = 'bank' and active and not is_group order by code limit 1;
  update fin.fee_settings set default_bank_account = acc where org_id = o;
  insert into fin.party (org_id, kind, name) values (o, 'customer', 'Asha 1077') returning id into party;
  insert into fin.payer (org_id, party_id, admission_no, name, phone) values (o, party, 'A-1077', 'Asha 1077', '9000000771') returning id into payer;
  gw := fin.fee_gw_add(o, 'razorpay', 'live', null);
  select h.token into tok from fin.gateway_hooks(o) h where h.gateway_id = gw;
  assert tok ~ '^[a-f0-9]{48}$', 'token';

  -- the server, with no signed-in person
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);
  assert (select provider from fin.gateway_hook_svc(tok)) = 'razorpay', 'hook by token';
  rows := jsonb_build_array(
    jsonb_build_object('id', 'pay_1077a', 'order_id', 'order_1077a', 'amount', 1500, 'currency', 'INR', 'status', 'captured', 'paid_at', now(), 'method', 'upi',
      'payer', jsonb_build_object('phone', '+919000000771'), 'detail', jsonb_build_object('notes', '{}'::jsonb), 'raw', jsonb_build_object('payment', jsonb_build_object('id', 'pay_1077a'))),
    jsonb_build_object('id', 'pay_1077b', 'amount', 700, 'currency', 'INR', 'status', 'captured', 'paid_at', now(), 'payer', jsonb_build_object('name', 'Nobody'), 'detail', '{}'::jsonb, 'raw', '{}'::jsonb));
  j := fin.gateway_inbox_add(gw, rows, 'notice');
  assert (j ->> 'imported')::int = 1 and (j ->> 'review')::int = 1, 'first notice ' || j || ' ' || coalesce((select string_agg(error, '; ') from fin.gateway_import_row where org_id = o), '');
  assert (select receipt_id is not null from fin.gateway_payment where org_id = o and payment_id = 'pay_1077a'), 'matched payment has its receipt';
  j := fin.gateway_inbox_add(gw, rows, 'notice');
  assert (j ->> 'imported')::int = 0 and (select count(*) from fin.fee_receipt where org_id = o) = 1, 'a repeat doubled ' || j;

  -- a refund is kept on the payment; the receipt stays
  j := fin.gateway_inbox_add(gw, jsonb_build_array(jsonb_build_object('id', 'pay_1077a', 'detail', jsonb_build_object('refunds', jsonb_build_object('rfnd_1', jsonb_build_object('Amount', 200, 'Status', 'processed'))), 'raw', jsonb_build_object('refund_rfnd_1', '{}'::jsonb))), 'notice');
  assert (select refunded = 200 and refund_noted_at is null and receipt_id is not null from fin.gateway_payment where org_id = o and payment_id = 'pay_1077a'), 'refund';
  assert (select status from fin.fee_receipt where org_id = o) = 'posted', 'receipt untouched';

  -- a held payment waits; the sweep confirming it records it
  j := fin.gateway_inbox_add(gw, jsonb_build_array(jsonb_build_object('id', 'pay_1077h', 'amount', 50, 'paid_at', now(), 'payer', jsonb_build_object('phone', '9000000771'), 'hold', 'Not confirmed yet')), 'notice');
  assert (j ->> 'imported')::int = 0, 'held was recorded';
  j := fin.gateway_inbox_add(gw, jsonb_build_array(jsonb_build_object('id', 'pay_1077h', 'amount', 50, 'paid_at', now(), 'payer', jsonb_build_object('phone', '9000000771'))), 'sync');
  assert (j ->> 'imported')::int = 1, 'sweep confirm ' || j;

  -- only the owner or a Finance Head acts on "To review"
  select id into v_row from fin.gateway_import_row where org_id = o and payment_id = 'pay_1077b';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', x, 'role', 'authenticated')::text, true);
  begin perform fin.gateway_review_act(o, v_row, 'unmatched'); raise exception 'FAIL stranger recorded';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  assert fin.gateway_review_count(o) = 0, 'stranger sees a count';
  perform set_config('request.jwt.claims', v_claims, true);
  assert fin.gateway_review_count(o) = 2, 'one payment and one refund';
  assert fin.gateway_review_act(o, v_row, 'student', 'a-1077') = 'Recorded.', 'assign ' || coalesce((select error from fin.gateway_import_row where id = v_row), '');
  assert (select count(*) from fin.fee_receipt where org_id = o) = 3, 'assigned receipt';
  perform fin.gateway_refund_noted(o, (select id from fin.gateway_payment where org_id = o and payment_id = 'pay_1077a'));
  assert fin.gateway_review_count(o) = 0, 'nothing left';

  -- the organisation may choose to record unmatched ones at once
  perform fin.gateway_hook_set(o, gw, true);
  perform set_config('request.jwt.claims', jsonb_build_object('role', 'service_role')::text, true);
  j := fin.gateway_inbox_add(gw, jsonb_build_array(jsonb_build_object('id', 'pay_1077c', 'amount', 90, 'paid_at', now())), 'notice');
  assert (j ->> 'imported')::int = 1 and (select voucher_id is not null from fin.gateway_payment where org_id = o and payment_id = 'pay_1077c'), 'unmatched posted ' || j;

  assert not has_function_privilege('authenticated', 'fin.gateway_inbox_add(bigint, jsonb, text)', 'execute'), 'inbox open';
  assert not has_function_privilege('authenticated', 'fin.gateway_hook_svc(text)', 'execute'), 'secrets open';
  assert not has_function_privilege('authenticated', 'fin.gateway_sweep_next()', 'execute'), 'sweep open';
  assert not has_table_privilege('authenticated', 'fin.gateway_hook', 'select'), 'hook readable';
end $$;
