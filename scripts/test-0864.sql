-- Self-test for 0864 (gateways per provider, fee pay orders, application fees, payment links in Finance Basic, Operations Basic).
-- Rolled-back dry run; raises on failure. Builds its own data:
--   Operations Basic: given with Finance Basic while both switches are on (same organisation, never a second one; the Operations charges
--   link is on); the Operations switch alone decides; core.ensure_ops_basic is safe to repeat; the backfill finds a school made while off.
--   A Finance Basic school (books off):
--   * gateways: only the owner or a Finance Head adds them and saves keys; a test-mode key on a live gateway is refused; secrets go to
--     one vault secret 'finpay:<org>:<id>:*' and are never shown (hints only); nobody signed in reads the settings table; live keys need
--     the organisation's name and the gateway application; one active gateway; the active one cannot be removed
--   * the service-only functions are not executable by signed-in people
--   * a fee order for two bills (reused on a second try, another payer's bill refused), what the adapter reads, completion into a fee
--     receipt of mode gateway with no voucher, repeated completion, a second payment kept for review and resolved, less money kept for
--     review, a refund at the gateway after the receipt, pending and created orders expiring, a failed order
--   * an application fee (receipt number = the order's id), a second payment for the same application refused, a campus the books do not
--     serve refused
--   * a payment link paid becomes a fee receipt (no voucher), once
--   A school with paid Finance books: a live gateway with a settlement account; the order's receipt posts a voucher into it and the
--   ledger agrees with the fee books; the application fee posts Dr bank / Cr 4140; a test-mode payment records nothing in the books;
--   a receipt that cannot be made keeps the order in review until the office makes it; a paid link still makes a draft receipt voucher.
create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  own uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); cash uuid := gen_random_uuid();
  ownB uuid := gen_random_uuid(); acB uuid := gen_random_uuid();
  s1 bigint; o uuid; acc uuid; s3 bigint; o3 uuid; s4 bigint; o4 uuid; n int; j jsonb; r text; v text; x numeric;
  p1 bigint; p2 bigint; h bigint; d1 bigint; d2 bigint; d3 bigint; g1 bigint; g2 bigint; pid text; pid2 text; pid3 text; rc bigint; lk bigint; oid bigint;
  ord record; v_std uuid; v_ops uuid; v_org text;
  s2 bigint; o2 uuid; hb bigint; pb bigint; db1 bigint; db2 bigint; db3 bigint; gb bigint; gt bigint; bank bigint; vid bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0864-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[own, acct, cash, ownB, acB]) with ordinality t(u, i);
  select id into v_ops from core.plan where product_code = 'ops' and code = 'ops_basic';
  if v_ops is null then raise exception 'FAIL no Operations Basic plan'; end if;

  -- ===================================================================================== Operations Basic
  update core.fin_basic_config set auto_provision = true where id;
  update core.ops_basic_config set auto_provision = true where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0864', 'sample-qa-0864', true) returning id into s1;
  update core.fin_basic_config set auto_provision = false where id;
  update core.ops_basic_config set auto_provision = false where id;
  select org_id into o from public.school where id = s1;
  acc := core.account_of_org(o);
  if not core.fin_is_basic(o) then raise exception 'FAIL no Finance Basic'; end if;
  if not core.ops_is_basic(o) then raise exception 'FAIL no Operations Basic'; end if;
  if (select count(*) from core.organisation where account_id = acc) <> 1 then raise exception 'FAIL a second organisation was made'; end if;
  if (select count(*) from core.subscription where org_id = o and product_code = 'ops') <> 1
     or (select plan_id from core.subscription where org_id = o and product_code = 'ops') <> v_ops
     or (select included_with from core.subscription where org_id = o and product_code = 'ops') is distinct from 'campustwin' then
    raise exception 'FAIL Operations Basic subscription';
  end if;
  if not core.plan_has(o, 'ops', 'library') or not core.plan_has(o, 'ops', 'inventory') or core.plan_has(o, 'ops', 'hostel') then raise exception 'FAIL Operations Basic features'; end if;
  if not core.account_subscribed(acc, 'ops') or not core.link_on_school(s1, 'ops_finance_fees') then raise exception 'FAIL Operations charges link not on'; end if;
  j := core.ensure_ops_basic(o);
  if j ->> 'action' <> 'basic' or (select count(*) from core.subscription where org_id = o and product_code = 'ops') <> 1 then raise exception 'FAIL ensure_ops_basic twice: %', j; end if;
  -- the Operations switch alone decides: Finance's own set-up does not add it while the switch is off
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0864 Off', 'sample-qa-0864-off', true) returning id into s3;
  select org_id into o3 from public.school where id = s3;
  if core.ops_is_basic(o3) then raise exception 'FAIL Operations Basic while the switch is off'; end if;
  j := core.ensure_basic_subscriptions(o3);
  if core.ops_is_basic(o3) or not core.fin_is_basic(o3) then raise exception 'FAIL switches: %', j; end if;
  j := core.ensure_ops_basic(o3);
  if not core.ops_is_basic(o3) then raise exception 'FAIL ensure_ops_basic: %', j; end if;
  -- the owner-run backfill
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0864 Back', 'sample-qa-0864-back', true) returning id into s4;
  select org_id into o4 from public.school where id = s4;
  insert into core.ops_basic_seen (org_id, result) select x.id, '{}'::jsonb from core.organisation x where x.id <> o4 on conflict (org_id) do nothing;
  j := core.ops_basic_backfill(50);
  if (j ->> 'looked_at')::int <> 1 or not core.ops_is_basic(o4) then raise exception 'FAIL backfill: %', j; end if;
  j := core.ops_basic_backfill(50);
  if (j ->> 'looked_at')::int <> 0 then raise exception 'FAIL backfill looked again: %', j; end if;
  -- the plan guard: leaving Operations Basic (an upgrade) clears included_with; Basic is never chosen as a plan
  insert into core.plan (product_code, code, name, price_paise, period, features) values ('ops', 'qa_ops_0864', 'QA Operations', 100, 'year', '{}'::jsonb);
  update core.subscription set plan_id = (select id from core.plan where product_code = 'ops' and code = 'qa_ops_0864') where org_id = o4 and product_code = 'ops';
  if (select included_with from core.subscription where org_id = o4 and product_code = 'ops') is not null or core.ops_is_basic(o4) then raise exception 'FAIL upgrade kept included_with'; end if;
  r := pg_temp.try(format('update core.subscription set plan_id = %L where org_id = %L and product_code = ''ops''', v_ops, o4));
  if r not like '%Operations Basic comes free%' then raise exception 'FAIL Operations Basic chosen as a plan: %', r; end if;

  -- ===================================================================================== Finance Basic: gateways
  insert into core.membership (org_id, user_id, role, status) values (o, own, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o, acct, 'accountant'), (o, cash, 'cashier') on conflict do nothing;
  select name into v_org from core.organisation where id = o;
  perform pg_temp.as_user(acct);
  n := fin.add_payers(o, '[{"admission_no": "QG864-1", "name": "QG One", "guardian_name": "QG Parent", "phone": "9000000864", "email": "parent@qa-0864.test"},
                           {"admission_no": "QG864-2", "name": "QG Two"}]'::jsonb);
  select id into p1 from fin.payer where org_id = o and admission_no = 'QG864-1';
  select id into p2 from fin.payer where org_id = o and admission_no = 'QG864-2';
  insert into fin.fee_head (org_id, name, kind) values (o, 'QG Tuition', 'fee') returning id into h;
  d1 := fin.add_charge(o, p1, h, 5000, 'QG Term 1', fin.today());
  d2 := fin.add_charge(o, p1, h, 3000, 'QG Term 2', fin.today() + 30);
  d3 := fin.add_charge(o, p2, h, 2000, 'QG Term 1', fin.today());

  perform pg_temp.as_user(cash);
  r := pg_temp.try(format('select fin.fee_gw_add(%L, ''razorpay'', ''test'')', o));
  if r not like '%owner or a Finance Head%' then raise exception 'FAIL a cashier added a gateway: %', r; end if;
  perform pg_temp.as_user(acct);
  r := pg_temp.try(format('select fin.fee_gw_add(%L, ''razorpay'', ''test'')', o));
  if r not like '%owner or a Finance Head%' then raise exception 'FAIL an accountant added a gateway: %', r; end if;
  perform pg_temp.as_user(own);
  g1 := fin.fee_gw_add(o, 'razorpay', 'test', 'Razorpay test');
  r := pg_temp.try(format('select fin.fee_gw_add(%L, ''razorpay'', ''test'')', o));
  if r not like '%already added%' then raise exception 'FAIL gateway added twice: %', r; end if;
  r := pg_temp.try(format('select fin.fee_gw_activate(%L, %s)', o, g1));
  if r not like '%keys first%' then raise exception 'FAIL activated without keys: %', r; end if;
  r := pg_temp.try(format('select fin.fee_gw_save_keys(%L, %s, ''{"key_id": "rzp_live_ABCDEFGH"}'', ''{"key_secret": "QGsecretKEY864"}'')', o, g1));
  if r not like '%test mode%' then raise exception 'FAIL live key on a test gateway: %', r; end if;
  r := pg_temp.try(format('select fin.fee_gw_save_keys(%L, %s, ''{"merchant_id": "X1"}'', ''{}'')', o, g1));
  if r not like '%Unknown field%' then raise exception 'FAIL unknown field: %', r; end if;
  v := fin.fee_gw_save_keys(o, g1, '{"key_id": "rzp_test_ABCDEFGH"}'::jsonb, '{"key_secret": "QGsecretKEY864", "webhook_secret": "QGwebhookSEC864"}'::jsonb);
  if v is not null then raise exception 'FAIL keys waited for approval: %', v; end if;
  j := fin.fee_gw_list(o);
  if j::text like '%QGsecretKEY864%' or j::text like '%QGwebhookSEC864%' then raise exception 'FAIL a secret was shown'; end if;
  if not (j -> 0 ->> 'ready')::boolean or j -> 0 -> 'hints' ->> 'key_secret' <> 'Y864' or j -> 0 -> 'config' ->> 'key_id' <> 'rzp_test_ABCDEFGH' then raise exception 'FAIL list: %', j; end if;
  if not exists (select 1 from vault.secrets s join fin.gateway_setting g on g.secret_id = s.id where g.id = g1 and s.name like 'finpay:' || o || ':' || g1 || ':%') then
    raise exception 'FAIL keys not in the vault under finpay:';
  end if;
  -- blank keeps what is saved
  v := fin.fee_gw_save_keys(o, g1, '{"key_id": "rzp_test_ABCDEFGH"}'::jsonb, '{"key_secret": ""}'::jsonb);
  if (fin._gw_keys(g1) ->> 'key_secret') <> 'QGsecretKEY864' then raise exception 'FAIL a blank secret replaced the saved one'; end if;
  if has_table_privilege('authenticated', 'fin.gateway_setting', 'select') or has_table_privilege('anon', 'fin.gateway_setting', 'select') then
    raise exception 'FAIL a signed-in person can read the gateway settings';
  end if;
  perform fin.fee_gw_activate(o, g1);   -- test mode: this is a sample institution
  -- a live gateway: the organisation's name to confirm, then the application
  g2 := fin.fee_gw_add(o, 'payu', 'live', null);
  r := pg_temp.try(format('select fin.fee_gw_save_keys(%L, %s, ''{"key": "QGPAYU"}'', ''{"salt": "QGsalt864"}'')', o, g2));
  if r not like '%type the organisation name%' then raise exception 'FAIL live keys without the name: %', r; end if;
  r := pg_temp.try(format('select fin.fee_gw_save_keys(%L, %s, ''{"key": "QGPAYU"}'', ''{}'', null, %L)', o, g2, v_org));
  if r not like '%secret key fields%' then raise exception 'FAIL keys without the salt: %', r; end if;
  v := fin.fee_gw_save_keys(o, g2, '{"key": "QGPAYU"}'::jsonb, '{"salt": "QGsalt864"}'::jsonb, null, v_org);
  r := pg_temp.try(format('select fin.fee_gw_activate(%L, %s)', o, g2));
  if r not like '%gateway application%' then raise exception 'FAIL live without the application: %', r; end if;
  perform fin.gateway_profile_save(o, '{"legal_name": "QG Trust", "address": "1 QA Road", "contact_phone": "9000000864"}'::jsonb);
  perform fin.fee_gw_activate(o, g2);
  if (select count(*) from fin.gateway_setting where org_id = o and active) <> 1 or not (select active from fin.gateway_setting where id = g2) then raise exception 'FAIL one active gateway'; end if;
  perform fin.fee_gw_activate(o, g1);
  r := pg_temp.try(format('select fin.fee_gw_remove(%L, %s)', o, g1));
  if r not like '%Switch online payment off%' then raise exception 'FAIL active gateway removed: %', r; end if;
  -- the old Razorpay functions read the same row
  j := fin.gateway_get(o);
  if not (j ->> 'connected')::boolean or j ->> 'key_id' <> 'rzp_test_ABCDEFGH' then raise exception 'FAIL gateway_get: %', j; end if;
  if (fin.gateway_svc_creds(o) -> 'secrets' ->> 'webhook_secret') <> 'QGwebhookSEC864' then raise exception 'FAIL gateway_svc_creds'; end if;
  -- service-only functions
  if has_function_privilege('authenticated', 'fin.fee_pay_complete(text, text, numeric, text, timestamp with time zone, text, numeric)', 'execute')
     or has_function_privilege('authenticated', 'fin.fee_pay_order_create(uuid, bigint, bigint[], uuid, text, text, text)', 'execute')
     or has_function_privilege('authenticated', 'fin.fee_pay_order_for_gateway(text)', 'execute')
     or has_function_privilege('authenticated', 'fin.fee_gw_svc_keys(uuid, bigint)', 'execute')
     or has_function_privilege('authenticated', 'fin.gateway_svc_creds(uuid)', 'execute')
     or has_function_privilege('anon', 'fin.fee_pay_refund(text, numeric, text, text)', 'execute') then
    raise exception 'FAIL a service-only function is open to signed-in people';
  end if;

  -- ===================================================================================== Finance Basic: orders
  perform pg_temp.su();
  if (select count(*) from fin.fee_pay_online_available(o)) <> 1 then raise exception 'FAIL online available'; end if;
  select * into ord from fin.fee_pay_order_create(o, p1, array[d1, d2], null, null, null, null);
  if ord.amount <> 8000 or ord.provider <> 'razorpay' or ord.mode <> 'test' then raise exception 'FAIL order: %', row_to_json(ord); end if;
  pid := ord.order_public_id;
  if (select order_public_id from fin.fee_pay_order_create(o, p1, array[d2, d1])) <> pid then raise exception 'FAIL open order not reused'; end if;
  r := pg_temp.try(format('select fin.fee_pay_order_create(%L, %s, array[%s]::bigint[])', o, p1, d3));
  if r not like '%could not be found%' then raise exception 'FAIL another payer''s bill: %', r; end if;
  select * into ord from fin.fee_pay_order_for_gateway(pid);
  if (ord.secret::jsonb ->> 'key_secret') <> 'QGsecretKEY864' or ord.config ->> 'key_id' <> 'rzp_test_ABCDEFGH' or ord.student_name <> 'QG One' or ord.payer_name <> 'QG Parent' then
    raise exception 'FAIL what the adapter reads';
  end if;
  perform fin.fee_pay_set_ref(pid, 'order_QG864a');
  select * into ord from fin.fee_pay_complete(pid, 'pay_QG864a', 8000, 'order_QG864a', now(), 'upi', 18);
  if not ord.ok or ord.receipt_no is null then raise exception 'FAIL completion: %', row_to_json(ord); end if;
  select id into oid from fin.fee_pay_order where public_id = pid;
  select receipt_id into rc from fin.fee_pay_order where id = oid;
  if (select mode from fin.fee_receipt where id = rc) <> 'gateway' or (select voucher_id from fin.fee_receipt where id = rc) is not null
     or (select amount from fin.fee_receipt where id = rc) <> 8000 or (select number from fin.fee_receipt where id = rc) <> ord.receipt_no then
    raise exception 'FAIL the fee receipt';
  end if;
  if (select status from fin.fee_demand where id = d1) <> 'paid' or (select status from fin.fee_demand where id = d2) <> 'paid' then raise exception 'FAIL bills not paid'; end if;
  select * into ord from fin.fee_pay_complete(pid, 'pay_QG864a', 8000, 'order_QG864a');
  if not ord.ok or ord.message <> 'Already recorded' or (select count(*) from fin.fee_receipt where payer_id = p1) <> 1 then raise exception 'FAIL repeated completion'; end if;
  select * into ord from fin.fee_pay_complete(pid, 'pay_QG864b', 8000, 'order_QG864a');
  if ord.ok or (select status from fin.fee_pay_order where id = oid) <> 'review' or (select refund_due from fin.fee_pay_order where id = oid) <> 8000 then
    raise exception 'FAIL second payment: %', row_to_json(ord);
  end if;
  perform pg_temp.as_user(cash);
  r := pg_temp.try(format('select fin.fee_pay_resolve(%L, %s, ''Refunded'')', o, oid));
  if r not like '%fee office%' then raise exception 'FAIL a cashier resolved: %', r; end if;
  perform pg_temp.as_user(acct);
  perform fin.fee_pay_resolve(o, oid, 'Second payment refunded by bank transfer');
  if (select status from fin.fee_pay_order where id = oid) <> 'paid' or (select refund_due from fin.fee_pay_order where id = oid) <> 0 then raise exception 'FAIL resolve'; end if;
  -- a refund at the gateway after the receipt goes to the office
  perform pg_temp.su();
  select * into ord from fin.fee_pay_refund(pid, 1000, 'rfnd_QG864');
  if not ord.ok or (select status from fin.fee_pay_order where id = oid) <> 'review' or (select refunded_amount from fin.fee_pay_order where id = oid) <> 1000 then raise exception 'FAIL refund'; end if;
  select * into ord from fin.fee_pay_refund(pid, 1000, 'rfnd_QG864');
  if ord.message <> 'Already recorded' or (select refunded_amount from fin.fee_pay_order where id = oid) <> 1000 then raise exception 'FAIL refund twice'; end if;
  select * into ord from fin.fee_pay_refund(pid, 99999, 'rfnd_QG864x');
  if ord.ok then raise exception 'FAIL refund larger than received'; end if;
  -- less money than the bill
  select order_public_id into pid2 from fin.fee_pay_order_create(o, p2, array[d3]);
  select * into ord from fin.fee_pay_complete(pid2, 'pay_QG864c', 1500);
  if ord.ok or (select status from fin.fee_pay_order where public_id = pid2) <> 'review' or exists (select 1 from fin.fee_receipt where payer_id = p2) then
    raise exception 'FAIL less money: %', row_to_json(ord);
  end if;
  -- pending never confirmed -> review; abandoned -> expired; failed
  select order_public_id into pid3 from fin.fee_pay_order_create(o, p2, array[d3]);
  perform fin.fee_pay_pending(pid3, 'Waiting for the bank');
  update fin.fee_pay_order set expires_at = now() - interval '1 minute' where public_id = pid3;
  r := pg_temp.try(format('select fin.fee_pay_order_create(%L, %s, array[%s]::bigint[])', o, p2, d3));
  if r not like '%still being processed%' then raise exception 'FAIL new order while one is pending: %', r; end if;
  j := fin.fee_pay_expire();
  if (select status from fin.fee_pay_order where public_id = pid3) <> 'review' then raise exception 'FAIL pending not sent to review: %', j; end if;
  select order_public_id into pid3 from fin.fee_pay_order_create(o, p2, array[d3]);
  update fin.fee_pay_order set expires_at = now() - interval '2 hours' where public_id = pid3;
  j := fin.fee_pay_expire();
  if (select status from fin.fee_pay_order where public_id = pid3) <> 'expired' then raise exception 'FAIL not expired: %', j; end if;
  select order_public_id into pid3 from fin.fee_pay_order_create(o, p2, array[d3]);
  perform fin.fee_pay_fail(pid3, 'Cancelled on the gateway');
  if (select status from fin.fee_pay_order where public_id = pid3) <> 'failed' or not exists (select 1 from fin.fee_pay_event e join fin.fee_pay_order x on x.id = e.order_id where x.public_id = pid3 and e.kind = 'failed') then
    raise exception 'FAIL failed order';
  end if;
  r := pg_temp.try(format('update fin.fee_pay_event set kind = ''x'' where org_id = %L', o));
  if r = 'ok' then raise exception 'FAIL the payment log changed'; end if;

  -- application fee (D12)
  select * into ord from fin.fee_pay_order_applicant(o, s1, -864, 500, 'QG Applicant Parent', 'applicant@qa-0864.test', '9000000001', 'QG Applicant');
  pid2 := ord.order_public_id;
  select * into ord from fin.fee_pay_complete(pid2, 'pay_QG864app', 500);
  if not ord.ok or ord.receipt_no <> upper(pid2) or ord.message <> 'Application fee recorded' then raise exception 'FAIL application fee: %', row_to_json(ord); end if;
  if not exists (select 1 from fin.fee_applicant_receipt where org_id = o and number = upper(pid2) and amount = 500 and voucher_id is null and enquiry_id = -864) then
    raise exception 'FAIL applicant receipt';
  end if;
  r := pg_temp.try(format('select fin.fee_pay_order_applicant(%L, %s, -864, 500)', o, s1));
  if r not like '%already paid%' then raise exception 'FAIL second application order: %', r; end if;
  r := pg_temp.try(format('select fin.fee_pay_order_applicant(%L, %s, -865, 500)', o, s3));
  if r not like '%does not keep its fees%' then raise exception 'FAIL a campus these books do not serve: %', r; end if;

  -- a payment link in Finance Basic (D13) becomes a fee receipt
  perform pg_temp.as_user(acct);
  j := fin.pay_link_draft(o, (select party_id from fin.payer where id = p2), null, 'QG Two', null, null, 700, 'Fee payment');
  lk := (j ->> 'id')::bigint;
  perform pg_temp.su();
  perform fin.pay_link_svc_sync(o, lk, 'paid', 70000, 'pay_QG864link');
  perform pg_temp.as_user(acct);
  rc := fin.pay_link_receipt(lk, null);
  if (select mode from fin.fee_receipt where id = rc) <> 'gateway' or (select payer_id from fin.fee_receipt where id = rc) <> p2
     or (select amount from fin.fee_receipt where id = rc) <> 700 or (select voucher_id from fin.fee_receipt where id = rc) is not null
     or (select fee_receipt_id from fin.pay_link where id = lk) <> rc then
    raise exception 'FAIL payment link receipt in Basic';
  end if;
  if fin.pay_link_receipt(lk, null) <> rc then raise exception 'FAIL payment link receipt twice'; end if;
  if exists (select 1 from fin.voucher where org_id = o) or exists (select 1 from fin.account where org_id = o) then raise exception 'FAIL Basic touched the books'; end if;

  -- ===================================================================================== a school with paid Finance books
  perform pg_temp.su();
  select id into v_std from core.plan where product_code = 'finance' and code = 'fin_standard';
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0864 Books', 'sample-qa-0864-books', true) returning id into s2;
  select org_id into o2 from public.school where id = s2;
  insert into core.subscription (org_id, product_code, plan_id, status) values (o2, 'finance', v_std, 'active');
  insert into core.membership (org_id, user_id, role, status) values (o2, ownB, 'owner', 'active') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role) values (o2, acB, 'accountant') on conflict do nothing;
  select name into v_org from core.organisation where id = o2;
  perform pg_temp.as_user(ownB);
  perform fin.setup(o2, '29', null);
  perform fin.fee_setup(o2);
  if not fin.books_on(o2) then raise exception 'FAIL books school has no books'; end if;
  select id into bank from fin.account where org_id = o2 and code = '1121';
  perform pg_temp.as_user(acB);
  n := fin.add_payers(o2, '[{"admission_no": "QB864-1", "name": "QB One"}]'::jsonb);
  select id into pb from fin.payer where org_id = o2 and admission_no = 'QB864-1';
  insert into fin.fee_head (org_id, name, kind, account_id) values (o2, 'QB Tuition', 'fee', (select id from fin.account where org_id = o2 and code = '4100')) returning id into hb;
  db1 := fin.add_charge(o2, pb, hb, 4000, 'QB Term 1', fin.today());
  db2 := fin.add_charge(o2, pb, hb, 1000, 'QB Term 2', fin.today());
  db3 := fin.add_charge(o2, pb, hb, 600, 'QB Term 3', fin.today());
  perform pg_temp.as_user(ownB);
  gb := fin.fee_gw_add(o2, 'razorpay', 'live', null);
  v := fin.fee_gw_save_keys(o2, gb, '{"key_id": "rzp_live_QGBOOKS1"}'::jsonb, '{"key_secret": "QBsecret864"}'::jsonb, bank, v_org);
  perform fin.gateway_profile_save(o2, '{"address": "2 QA Road", "contact_email": "office@qa-0864.test"}'::jsonb);
  perform fin.fee_gw_activate(o2, gb);
  perform pg_temp.su();
  select order_public_id into pid from fin.fee_pay_order_create(o2, pb, array[db1]);
  select * into ord from fin.fee_pay_complete(pid, 'pay_QB864a', 4000);
  if not ord.ok then raise exception 'FAIL books completion: %', row_to_json(ord); end if;
  select receipt_id into rc from fin.fee_pay_order where public_id = pid;
  select voucher_id into vid from fin.fee_receipt where id = rc;
  if vid is null or (select cash_account_id from fin.voucher where id = vid) <> bank or (select status from fin.voucher where id = vid) <> 'posted' then
    raise exception 'FAIL books receipt voucher into the settlement account';
  end if;
  -- application fee: Dr bank / Cr 4140
  select order_public_id into pid2 from fin.fee_pay_order_applicant(o2, s2, -8641, 300, 'QB Parent', null, null, 'QB Applicant');
  select * into ord from fin.fee_pay_complete(pid2, 'pay_QB864app', 300);
  if not ord.ok then raise exception 'FAIL books application fee: %', row_to_json(ord); end if;
  select voucher_id into vid from fin.fee_applicant_receipt where org_id = o2 and number = upper(pid2);
  if vid is null or not exists (select 1 from fin.gl_entry g where g.voucher_id = vid and g.account_id = bank and g.debit = 300)
     or not exists (select 1 from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = vid and a.code = '4140' and g.credit = 300) then
    raise exception 'FAIL application fee journal';
  end if;
  -- a test-mode payment records nothing in books that keep accounts
  perform pg_temp.as_user(ownB);
  gt := fin.fee_gw_add(o2, 'test', 'test', null);
  perform fin.fee_gw_activate(o2, gt);
  perform pg_temp.su();
  n := (select count(*) from fin.fee_receipt where org_id = o2);
  select order_public_id into pid3 from fin.fee_pay_order_create(o2, pb, array[db3]);
  select * into ord from fin.fee_pay_complete(pid3, 'test_' || pid3, 600);
  if (select status from fin.fee_pay_order where public_id = pid3) <> 'paid' or (select count(*) from fin.fee_receipt where org_id = o2) <> n
     or (select status from fin.fee_demand where id = db3) <> 'open' then
    raise exception 'FAIL test payment reached the books';
  end if;
  -- a receipt that cannot be made: the order waits for the office
  perform pg_temp.as_user(ownB);
  perform fin.fee_gw_activate(o2, gb);
  perform pg_temp.su();
  update fin.gateway_setting set receipt_account = null where id = gb;
  update fin.fee_settings set default_bank_account = null where org_id = o2;
  select order_public_id into pid3 from fin.fee_pay_order_create(o2, pb, array[db2]);
  select * into ord from fin.fee_pay_complete(pid3, 'pay_QB864b', 1000);
  if ord.ok or (select status from fin.fee_pay_order where public_id = pid3) <> 'review'
     or (select failure_reason from fin.fee_pay_order where public_id = pid3) not like 'Paid, but the receipt could not be made%' then
    raise exception 'FAIL receipt failure: %', row_to_json(ord);
  end if;
  update fin.fee_settings set default_bank_account = bank where org_id = o2;
  perform pg_temp.as_user(acB);
  j := fin.fee_pay_retry(o2, (select id from fin.fee_pay_order where public_id = pid3));
  if not (j ->> 'ok')::boolean or (select status from fin.fee_pay_order where public_id = pid3) <> 'paid' or (select status from fin.fee_demand where id = db2) <> 'paid' then
    raise exception 'FAIL retry: %', j;
  end if;
  -- a paid link with the books on still makes a draft receipt voucher (unchanged)
  j := fin.pay_link_draft(o2, (select party_id from fin.payer where id = pb), null, 'QB One', null, null, 100, 'Fee payment');
  lk := (j ->> 'id')::bigint;
  perform pg_temp.su();
  perform fin.pay_link_svc_sync(o2, lk, 'paid', 10000, 'pay_QB864link');
  perform pg_temp.as_user(acB);
  vid := fin.pay_link_receipt(lk, bank);
  if (select kind from fin.voucher where id = vid) <> 'receipt' or (select fee_receipt_id from fin.pay_link where id = lk) is not null then raise exception 'FAIL books payment link'; end if;
  select difference into x from fin.fee_receivable_check(o2);
  if x <> 0 then raise exception 'FAIL books receivable differs from the fee books by %', x; end if;
  if exists (select 1 from fin.gl_entry where org_id = o2 group by voucher_id having sum(debit) <> sum(credit)) then raise exception 'FAIL unbalanced entry'; end if;

  -- the old per-field Razorpay secrets are gone
  perform pg_temp.su();
  if exists (select 1 from vault.secrets s join fin.gateway_setting g on s.name like 'fin-rzp:' || g.org_id || ':%') then raise exception 'FAIL old vault secrets left'; end if;
  raise notice 'test-0864 passed';
end $$;
