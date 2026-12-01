-- Self-test for 0344: python scripts/dry-run.py supabase/migrations/0344_fin_open_api.sql scripts/test-0344.sql   (rolled back)
create temp table t344 (k text primary key, v text);
create function pg_temp.g(kk text) returns text language sql as $$ select v from t344 where k = kk $$;
create function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claims', jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true) $$;
create function pg_temp.api(tok text, m text, path text[], q jsonb default '{}', body jsonb default null, idem text default null, ip text default '1.2.3.4') returns jsonb
language sql as $$ select fin.api_call(tok, ip, m, path, q, body, idem) $$;
create function pg_temp.denied(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;

do $$
declare u uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0344@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0344@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ux, 'out-0344@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 0344'), (o2, 'Sample - 0344 other');
  insert into core.subscription (org_id, product_code, status) values (o, 'finance', 'active'), (o2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o, uv, 'viewer');
  perform pg_temp.as_user(u);
  perform fin.setup(o, '29', null);
  perform pg_temp.as_user(ux);
  perform fin.setup(o2, '29', null);
  insert into t344 values ('o', o::text), ('o2', o2::text), ('u', u::text), ('uv', uv::text), ('ux', ux::text);
end $$;

do $$
declare
  o uuid := pg_temp.g('o')::uuid; o2 uuid := pg_temp.g('o2')::uuid; u uuid := pg_temp.g('u')::uuid; uv uuid := pg_temp.g('uv')::uuid; ux uuid := pg_temp.g('ux')::uuid;
  bank bigint; inc bigint; cust bigint; xcust bigint; k1 jsonb; k2 jsonb; k3 jsonb; k4 jsonb; t1 text; t2 text; t3 text; t4 text; r jsonb; r2 jsonb;
  inv bigint; rc bigint; jv bigint; n int; cur text; pages int; seen bigint[]; w jsonb; ep bigint; ep2 bigint; today date := fin.today(); d bigint; kid bigint;
begin
  select id into bank from fin.account where org_id = o and code = '1121';
  select id into inc from fin.account where org_id = o and code = '4200';
  perform pg_temp.as_user(u);
  insert into fin.party (org_id, kind, name, state_code) values (o, 'customer', 'Sample Customer', '29') returning id into cust;
  insert into fin.party (org_id, kind, name, state_code) values (o2, 'customer', 'Other Org Customer', '29') returning id into xcust;

  -- ---------------------------------------------------------------- keys: who can make them, shape, hashing
  perform pg_temp.as_user(uv);
  if not pg_temp.denied($q$select fin.api_key_create(pg_temp.g('o')::uuid, 'x', array['accounts:read'], null, null)$q$) then raise exception 'FAIL viewer made a key'; end if;
  perform pg_temp.as_user(ux);
  if not pg_temp.denied($q$select fin.api_key_create(pg_temp.g('o')::uuid, 'x', array['accounts:read'], null, null)$q$) then raise exception 'FAIL other org owner made a key here'; end if;
  perform pg_temp.as_user(u);
  if not pg_temp.denied($q$select fin.api_key_create(pg_temp.g('o')::uuid, 'x', array['nonsense:read'], null, null)$q$) then raise exception 'FAIL bad scope accepted'; end if;
  if not pg_temp.denied($q$select fin.api_key_create(pg_temp.g('o')::uuid, 'x', array['accounts:read'], array['not-an-ip'], null)$q$) then raise exception 'FAIL bad ip accepted'; end if;
  if not pg_temp.denied($q$select fin.api_key_create(pg_temp.g('o')::uuid, 'x', array['accounts:read'], null, now() - interval '1 day')$q$) then raise exception 'FAIL past expiry accepted'; end if;
  if not pg_temp.denied($q$select fin.api_key_create(pg_temp.g('o')::uuid, 'x', array['accounts:read'], null, null, 5)$q$) then raise exception 'FAIL rate 5 accepted'; end if;

  k1 := fin.api_key_create(o, 'Everything', array['accounts:read', 'parties:read', 'parties:write', 'vouchers:read', 'vouchers:write', 'invoices:read', 'invoices:write', 'fees:read', 'receipts:write', 'reports:read', 'bank:read'], null, null);
  t1 := k1 ->> 'key'; kid := (k1 ->> 'id')::bigint;
  if t1 !~ '^efn_[0-9a-f]{48}$' then raise exception 'FAIL key shape %', t1; end if;
  if (select string_agg(to_jsonb(a)::text, '') from fin.api_key a) like '%' || t1 || '%' then raise exception 'FAIL key stored in clear'; end if;
  if (select key_hash from fin.api_key where id = kid) <> encode(sha256(convert_to(t1, 'utf8')), 'hex') then raise exception 'FAIL key hash'; end if;
  if exists (select 1 from fin.audit_event a where a.org_id = o and a.action = 'api_key_created' and a.detail::text like '%' || t1 || '%') then raise exception 'FAIL key in audit trail'; end if;

  -- ---------------------------------------------------------------- read basics, pagination, isolation
  r := pg_temp.api(t1, 'GET', array['whoami']);
  if (r ->> 'status') <> '200' or (r -> 'body' -> 'key' ->> 'name') <> 'Everything' then raise exception 'FAIL whoami %', r; end if;
  if pg_temp.api('efn_' || repeat('0', 48), 'GET', array['whoami']) ->> 'status' <> '401' then raise exception 'FAIL unknown key accepted'; end if;
  if pg_temp.api('junk', 'GET', array['whoami']) ->> 'status' <> '401' then raise exception 'FAIL junk key accepted'; end if;
  select count(*) into n from fin.account where org_id = o;
  cur := null; pages := 0; seen := '{}';
  loop
    r := pg_temp.api(t1, 'GET', array['accounts'], jsonb_build_object('limit', '7') || case when cur is null then '{}'::jsonb else jsonb_build_object('cursor', cur) end);
    if (r ->> 'status') <> '200' then raise exception 'FAIL accounts page %', r; end if;
    pages := pages + 1;
    seen := seen || (select array_agg((x ->> 'id')::bigint order by ordinality) from jsonb_array_elements(r -> 'body' -> 'data') with ordinality t(x, ordinality));
    cur := r -> 'body' ->> 'next_cursor';
    exit when cur is null or pages > 200;
  end loop;
  if cardinality(seen) <> n or (select count(distinct s) from unnest(seen) s) <> n or seen <> (select array_agg(s order by s) from unnest(seen) s) then
    raise exception 'FAIL paging: % rows expected, saw % in % pages', n, cardinality(seen), pages; end if;
  if pg_temp.api(t1, 'GET', array['accounts'], '{"cursor":"abc"}') ->> 'status' <> '400' then raise exception 'FAIL bad cursor'; end if;
  r := pg_temp.api(t1, 'GET', array['parties']);
  if r::text like '%Other Org Customer%' or jsonb_array_length(r -> 'body' -> 'data') <> 1 then raise exception 'FAIL party list leaks other org %', r; end if;
  if pg_temp.api(t1, 'GET', array['parties', xcust::text]) ->> 'status' <> '404' then raise exception 'FAIL other org party reachable'; end if;
  if pg_temp.api(t1, 'GET', array['nothing']) ->> 'status' <> '404' then raise exception 'FAIL unknown route'; end if;

  -- ---------------------------------------------------------------- scopes
  k2 := fin.api_key_create(o, 'Accounts only', array['accounts:read'], null, null); t2 := k2 ->> 'key';
  if pg_temp.api(t2, 'GET', array['accounts']) ->> 'status' <> '200' then raise exception 'FAIL scoped key cannot read accounts'; end if;
  if pg_temp.api(t2, 'GET', array['parties']) ->> 'status' <> '403' then raise exception 'FAIL parties read without scope'; end if;
  if pg_temp.api(t2, 'GET', array['reports', 'trial-balance']) ->> 'status' <> '403' then raise exception 'FAIL report without scope'; end if;
  if pg_temp.api(t2, 'GET', array['bank', 'statement-lines']) ->> 'status' <> '403' then raise exception 'FAIL bank without scope'; end if;
  if pg_temp.api(t2, 'POST', array['invoices'], '{}', '{"date":"2026-04-10"}') ->> 'status' <> '403' then raise exception 'FAIL invoice write without scope'; end if;
  if pg_temp.api(t2, 'POST', array['parties'], '{}', '{"name":"X"}') ->> 'status' <> '403' then raise exception 'FAIL party write without scope'; end if;
  if not exists (select 1 from fin.audit_event a where a.org_id = o and a.actor_name = 'API key: Accounts only' and a.kind = 'refused') then raise exception 'FAIL refusals not in audit trail'; end if;
  if not exists (select 1 from fin.audit_event a where a.org_id = o and a.actor_name = 'API key: Everything' and a.action = 'api_read') then raise exception 'FAIL calls not in audit trail'; end if;

  -- ---------------------------------------------------------------- writes make drafts only
  r := pg_temp.api(t1, 'POST', array['parties'], '{}', '{"name":"API Customer","kind":"customer","state_code":"29","email":"a@x.test"}');
  if (r ->> 'status') <> '201' then raise exception 'FAIL party create %', r; end if;
  r := pg_temp.api(t1, 'PATCH', array['parties', (r -> 'body' -> 'data' ->> 'id')], '{}', '{"phone":"98450 00000"}');
  if (r ->> 'status') <> '200' then raise exception 'FAIL party patch %', r; end if;
  r := pg_temp.api(t1, 'POST', array['invoices'], '{}', jsonb_build_object('type', 'sales', 'date', today, 'due_date', today + 10, 'party_id', cust, 'reference', 'ERP-1', 'external_ref', 'erp-inv-1',
        'items', jsonb_build_array(jsonb_build_object('description', 'Tuition', 'account_id', inc, 'qty', 2, 'rate', 500.50, 'tax_rate', 0))), 'idem-1');
  if (r ->> 'status') <> '201' then raise exception 'FAIL invoice draft %', r; end if;
  inv := (r -> 'body' -> 'data' ->> 'id')::bigint;
  if (select status from fin.voucher where id = inv) <> 'draft' or (select number from fin.voucher where id = inv) is not null then raise exception 'FAIL invoice not a draft'; end if;
  if exists (select 1 from fin.gl_entry where voucher_id = inv) then raise exception 'FAIL draft posted entries'; end if;
  if (select source_product from fin.voucher where id = inv) <> 'api' then raise exception 'FAIL source_product'; end if;
  -- idempotency: same key and body replays; other body conflicts; same external_ref is 409
  r2 := pg_temp.api(t1, 'POST', array['invoices'], '{}', jsonb_build_object('type', 'sales', 'date', today, 'due_date', today + 10, 'party_id', cust, 'reference', 'ERP-1', 'external_ref', 'erp-inv-1',
        'items', jsonb_build_array(jsonb_build_object('description', 'Tuition', 'account_id', inc, 'qty', 2, 'rate', 500.50, 'tax_rate', 0))), 'idem-1');
  if (r2 ->> 'replay') is distinct from 'true' or (r2 -> 'body' -> 'data' ->> 'id')::bigint <> inv then raise exception 'FAIL idempotent replay %', r2; end if;
  r2 := pg_temp.api(t1, 'POST', array['invoices'], '{}', '{"date":"2026-04-11"}', 'idem-1');
  if (r2 ->> 'status') <> '422' then raise exception 'FAIL idempotency conflict %', r2; end if;
  r2 := pg_temp.api(t1, 'POST', array['invoices'], '{}', jsonb_build_object('type', 'sales', 'date', today, 'party_id', cust, 'external_ref', 'erp-inv-1',
        'items', jsonb_build_array(jsonb_build_object('description', 'Tuition', 'account_id', inc, 'qty', 1, 'rate', 10, 'tax_rate', 0))), 'idem-2');
  if (r2 ->> 'status') <> '409' then raise exception 'FAIL duplicate external_ref %', r2; end if;
  if (select count(*) from fin.voucher where org_id = o and source_ref = 'erp-inv-1') <> 1 then raise exception 'FAIL duplicate draft created'; end if;
  -- bad input
  if pg_temp.api(t1, 'POST', array['invoices'], '{}', jsonb_build_object('date', today, 'party_id', xcust, 'items', jsonb_build_array(jsonb_build_object('description', 'x', 'account_id', inc, 'rate', 1)))) ->> 'status' <> '422' then raise exception 'FAIL other org party accepted'; end if;
  if pg_temp.api(t1, 'POST', array['invoices'], '{}', jsonb_build_object('date', today, 'party_id', cust, 'items', jsonb_build_array(jsonb_build_object('description', 'x', 'account_id', (select min(id) from fin.account where org_id = o2), 'rate', 1)))) ->> 'status' <> '422' then raise exception 'FAIL other org account accepted'; end if;
  if pg_temp.api(t1, 'POST', array['invoices'], '{}', jsonb_build_object('date', today, 'party_id', cust, 'items', jsonb_build_array(jsonb_build_object('description', 'x', 'account_id', inc, 'rate', 1.005)))) ->> 'status' <> '422' then raise exception 'FAIL 3 decimals accepted'; end if;
  if pg_temp.api(t1, 'POST', array['invoices'], '{}', jsonb_build_object('date', today, 'party_id', cust, 'items', jsonb_build_array(jsonb_build_object('description', 'x', 'account_id', inc, 'rate', 1, 'tax_rate', 7)))) ->> 'status' <> '422' then raise exception 'FAIL odd gst rate accepted'; end if;
  -- receipt draft, journal draft
  r := pg_temp.api(t1, 'POST', array['receipts'], '{}', jsonb_build_object('date', today, 'party_id', cust, 'amount', 300, 'cash_account_id', bank, 'reference', 'UTR1'));
  if (r ->> 'status') <> '201' then raise exception 'FAIL receipt draft %', r; end if;
  rc := (r -> 'body' -> 'data' ->> 'id')::bigint;
  if (select status from fin.voucher where id = rc) <> 'draft' then raise exception 'FAIL receipt not draft'; end if;
  r := pg_temp.api(t1, 'POST', array['vouchers'], '{}', jsonb_build_object('kind', 'journal', 'date', today, 'lines', jsonb_build_array(
        jsonb_build_object('account_id', bank, 'debit', 100), jsonb_build_object('account_id', inc, 'credit', 90))));
  if (r ->> 'status') <> '422' then raise exception 'FAIL unbalanced journal %', r; end if;
  r := pg_temp.api(t1, 'POST', array['vouchers'], '{}', jsonb_build_object('kind', 'journal', 'date', today, 'lines', jsonb_build_array(
        jsonb_build_object('account_id', bank, 'debit', 100), jsonb_build_object('account_id', inc, 'credit', 100))));
  if (r ->> 'status') <> '201' then raise exception 'FAIL journal draft %', r; end if;
  jv := (r -> 'body' -> 'data' ->> 'id')::bigint;
  if pg_temp.api(t1, 'POST', array['vouchers'], '{}', jsonb_build_object('kind', 'sales_invoice', 'date', today)) ->> 'status' <> '422' then raise exception 'FAIL invoice through /vouchers'; end if;
  if pg_temp.api(t1, 'POST', array['vouchers'], '{}', jsonb_build_object('kind', 'receipt', 'date', today)) ->> 'status' <> '422' then raise exception 'FAIL receipt through /vouchers'; end if;
  -- there is no way to post, cancel or delete through the API
  if pg_temp.api(t1, 'POST', array['vouchers', inv::text, 'post']) ->> 'status' <> '404' then raise exception 'FAIL post endpoint exists'; end if;
  if pg_temp.api(t1, 'PATCH', array['vouchers', inv::text], '{}', '{"status":"posted"}') ->> 'status' <> '404' then raise exception 'FAIL voucher patch exists'; end if;
  if pg_temp.api(t1, 'GET', array['vouchers', inv::text]) -> 'body' -> 'data' ->> 'status' <> 'draft' then raise exception 'FAIL voucher detail'; end if;
  -- a closed period refuses
  perform fin.books_lock_set(o, today - 30, 'test');
  r := pg_temp.api(t1, 'POST', array['vouchers'], '{}', jsonb_build_object('kind', 'journal', 'date', today - 60, 'lines', jsonb_build_array(
        jsonb_build_object('account_id', bank, 'debit', 5), jsonb_build_object('account_id', inc, 'credit', 5))));
  if (r ->> 'status') <> '422' then raise exception 'FAIL closed period accepted %', r; end if;

  -- ---------------------------------------------------------------- webhooks: addresses
  perform pg_temp.as_user(uv);
  if not pg_temp.denied($q$select fin.webhook_endpoint_add(pg_temp.g('o')::uuid, 'https://hooks.example.org/a', array['voucher.posted'], null)$q$) then raise exception 'FAIL viewer added a webhook'; end if;
  perform pg_temp.as_user(u);
  if not pg_temp.denied($q$select fin.webhook_endpoint_add(pg_temp.g('o')::uuid, 'http://hooks.example.org/a', array['voucher.posted'], null)$q$) then raise exception 'FAIL http accepted'; end if;
  if not pg_temp.denied($q$select fin.webhook_endpoint_add(pg_temp.g('o')::uuid, 'https://10.0.0.5/a', array['voucher.posted'], null)$q$) then raise exception 'FAIL ip address accepted'; end if;
  if not pg_temp.denied($q$select fin.webhook_endpoint_add(pg_temp.g('o')::uuid, 'https://localhost/a', array['voucher.posted'], null)$q$) then raise exception 'FAIL localhost accepted'; end if;
  if not pg_temp.denied($q$select fin.webhook_endpoint_add(pg_temp.g('o')::uuid, 'https://hooks.example.org/a', array['nope.event'], null)$q$) then raise exception 'FAIL bad event accepted'; end if;
  w := fin.webhook_endpoint_add(o, 'https://hooks.example.org/fin', array['voucher.posted', 'invoice.posted', 'fee.receipt_posted', 'approval.requested', 'approval.decided', 'bank.import_completed', 'voucher.cancelled'], 'Accounting');
  ep := (w ->> 'id')::bigint;
  if (w ->> 'secret') !~ '^whsec_[0-9a-f]{64}$' then raise exception 'FAIL secret shape'; end if;
  if (select decrypted_secret from vault.decrypted_secrets where id = (select secret_id from fin.webhook_endpoint where id = ep)) <> (w ->> 'secret') then raise exception 'FAIL secret not in vault'; end if;
  if (select string_agg(to_jsonb(e)::text, '') from fin.webhook_endpoint e) like '%' || (w ->> 'secret') || '%' then raise exception 'FAIL secret stored in table'; end if;
  -- another organisation's address must never receive this organisation's events
  perform pg_temp.as_user(ux);
  ep2 := (fin.webhook_endpoint_add(o2, 'https://hooks.example.net/fin', array['voucher.posted', 'invoice.posted'], null) ->> 'id')::bigint;
  perform pg_temp.as_user(u);

  -- ---------------------------------------------------------------- posting (in the app) queues events
  perform fin.post_voucher(inv);
  select count(*) into n from fin.webhook_delivery where org_id = o and event = 'voucher.posted' and (payload -> 'data' -> 'voucher' ->> 'id')::bigint = inv;
  if n <> 1 then raise exception 'FAIL voucher.posted not queued (%)', n; end if;
  select count(*) into n from fin.webhook_delivery where org_id = o and event = 'invoice.posted' and (payload -> 'data' -> 'voucher' ->> 'id')::bigint = inv;
  if n <> 1 then raise exception 'FAIL invoice.posted not queued (%)', n; end if;
  if exists (select 1 from fin.webhook_delivery where endpoint_id = ep2) then raise exception 'FAIL other org endpoint got an event'; end if;
  if (select payload ->> 'type' from fin.webhook_delivery where event = 'voucher.posted' and org_id = o limit 1) <> 'voucher.posted' then raise exception 'FAIL payload shape'; end if;
  -- the receipt draft allocated to the posted invoice, then posted (this address did not ask for receipt.posted)
  insert into fin.allocation (org_id, voucher_id, against_id, amount) values (o, rc, inv, 300);
  perform fin.post_voucher(rc);
  if exists (select 1 from fin.webhook_delivery where event = 'receipt.posted') then raise exception 'FAIL receipt.posted queued without being asked'; end if;
  perform fin.post_voucher(jv);
  -- cancel (internal switch, as the app's own function does)
  perform set_config('fin.internal', '1', true);
  update fin.voucher set status = 'cancelled', cancelled_at = now() where id = jv;
  perform set_config('fin.internal', '', true);
  if not exists (select 1 from fin.webhook_delivery where event = 'voucher.cancelled' and (payload -> 'data' -> 'voucher' ->> 'id')::bigint = jv) then raise exception 'FAIL voucher.cancelled not queued'; end if;
  -- approvals, bank imports
  insert into fin.approval (org_id, kind, ref, amount, summary, maker_id, checker_role, status) values (o, 'payment', 'TEST-1', 1000, 'Test approval', uv, 'approver', 'pending') returning id into d;
  if not exists (select 1 from fin.webhook_delivery where event = 'approval.requested' and (payload -> 'data' -> 'approval' ->> 'id')::bigint = d) then raise exception 'FAIL approval.requested not queued'; end if;
  update fin.approval set status = 'approved', checker_id = u, decided_at = now() where id = d;
  if not exists (select 1 from fin.webhook_delivery where event = 'approval.decided' and (payload -> 'data' -> 'approval' ->> 'status') = 'approved') then raise exception 'FAIL approval.decided not queued'; end if;
  insert into fin.bank_account (org_id, account_id, label, bank_name) values (o, bank, 'Main', 'Sample Bank') returning id into d;
  insert into fin.bank_import (org_id, bank_account_id, file_name) values (o, d, 'jan.csv') returning id into kid;
  update fin.bank_import set received = 5, added = 5 where id = kid;
  if not exists (select 1 from fin.webhook_delivery where event = 'bank.import_completed' and (payload -> 'data' -> 'import' ->> 'added')::int = 5) then raise exception 'FAIL bank.import_completed not queued'; end if;
  -- an address that asks for receipt.posted now gets it
  update fin.webhook_endpoint set events = events || array['receipt.posted'] where id = ep;

  -- ---------------------------------------------------------------- reading posted vouchers (cursor, lines, reports)
  perform pg_sleep(2.3);
  r := pg_temp.api(t1, 'GET', array['vouchers'], '{"limit":"1","lines":"1"}');
  if (r ->> 'status') <> '200' or jsonb_array_length(r -> 'body' -> 'data') <> 1 or (r -> 'body' ->> 'next_cursor') !~ '^[0-9]+_[0-9]+$' then raise exception 'FAIL voucher page 1 %', r; end if;
  if jsonb_array_length(r -> 'body' -> 'data' -> 0 -> 'lines') < 2 then raise exception 'FAIL posted voucher lines missing %', r; end if;
  if (r -> 'body' -> 'data' -> 0) ? '_k' then raise exception 'FAIL hidden cursor column leaked'; end if;
  cur := null; pages := 0; seen := '{}';
  loop
    r := pg_temp.api(t1, 'GET', array['vouchers'], jsonb_build_object('limit', '1', 'status', 'any') || case when cur is null then '{}'::jsonb else jsonb_build_object('cursor', cur) end);
    pages := pages + 1;
    seen := seen || (select array_agg((x ->> 'id')::bigint order by ordinality) from jsonb_array_elements(r -> 'body' -> 'data') with ordinality t(x, ordinality));
    cur := r -> 'body' ->> 'next_cursor';
    exit when cur is null or pages > 100;
  end loop;
  select count(*) into n from fin.voucher where org_id = o;
  if cardinality(seen) <> n or (select count(distinct s) from unnest(seen) s) <> n then raise exception 'FAIL voucher paging saw % of % (% pages)', cardinality(seen), n, pages; end if;
  r := pg_temp.api(t1, 'GET', array['vouchers'], '{"status":"posted"}');
  if exists (select 1 from jsonb_array_elements(r -> 'body' -> 'data') x where x ->> 'status' <> 'posted') then raise exception 'FAIL draft in posted list'; end if;
  r := pg_temp.api(t1, 'GET', array['invoices']);
  if jsonb_array_length(r -> 'body' -> 'data') <> 1 or ((r -> 'body' -> 'data' -> 0 ->> 'outstanding')::numeric <> 1001.00 - 300) then raise exception 'FAIL invoice outstanding %', r; end if;
  r := pg_temp.api(t1, 'GET', array['reports', 'trial-balance']);
  if (r ->> 'status') <> '200' or jsonb_array_length(r -> 'body' -> 'data') < 5 then raise exception 'FAIL trial balance %', r; end if;
  if abs((select sum((x ->> 'debit')::numeric) - sum((x ->> 'credit')::numeric) from jsonb_array_elements(r -> 'body' -> 'data') x)) > 0.005 then raise exception 'FAIL trial balance does not balance'; end if;
  r := pg_temp.api(t1, 'GET', array['reports', 'profit-and-loss']);
  if (r ->> 'status') <> '200' or (r -> 'body' ->> 'total_income')::numeric < 1001.00 then raise exception 'FAIL profit and loss %', r; end if;
  r := pg_temp.api(t1, 'GET', array['reports', 'balance-sheet']);
  if (r ->> 'status') <> '200' or (r -> 'body' ->> 'total_assets')::numeric <> (r -> 'body' ->> 'total_liabilities_and_equity')::numeric then raise exception 'FAIL balance sheet does not balance %', r; end if;
  r := pg_temp.api(t1, 'GET', array['bank', 'accounts']);
  if (r ->> 'status') <> '200' then raise exception 'FAIL bank accounts %', r; end if;
  if pg_temp.api(t1, 'GET', array['fees', 'demands']) ->> 'status' <> '200' or pg_temp.api(t1, 'GET', array['fees', 'receipts']) ->> 'status' <> '200' or pg_temp.api(t1, 'GET', array['fees', 'payers']) ->> 'status' <> '200' then raise exception 'FAIL fee reads'; end if;
  if pg_temp.api(t1, 'GET', array['bank', 'statement-lines']) ->> 'status' <> '200' then raise exception 'FAIL statement lines'; end if;
  -- the other organisation sees none of it
  perform pg_temp.as_user(ux);
  k3 := fin.api_key_create(o2, 'Other', array['vouchers:read', 'parties:read', 'accounts:read'], null, null); t3 := k3 ->> 'key';
  if jsonb_array_length(pg_temp.api(t3, 'GET', array['vouchers'], '{"status":"any"}') -> 'body' -> 'data') <> 0 then raise exception 'FAIL org 2 sees org 1 vouchers'; end if;
  if pg_temp.api(t3, 'GET', array['vouchers', inv::text]) ->> 'status' <> '404' then raise exception 'FAIL org 2 reads org 1 voucher'; end if;
  perform pg_temp.as_user(u);

  -- ---------------------------------------------------------------- webhook delivery: send, test, fail streak, switch off
  n := fin.webhook_dispatch(o);
  if n < 5 then raise exception 'FAIL dispatch sent only %', n; end if;
  if exists (select 1 from fin.webhook_delivery where org_id = o and status = 'pending' and next_attempt_at <= now()) then raise exception 'FAIL due deliveries left pending'; end if;
  if (select count(*) from fin.webhook_delivery where org_id = o and status = 'sending' and attempts = 1 and request_id is not null) <> n then raise exception 'FAIL sending state'; end if;
  d := fin.webhook_test(o, ep);
  if (select event from fin.webhook_delivery where id = d) <> 'test.ping' then raise exception 'FAIL test event'; end if;
  -- no answer for 11 minutes: counted as a failure; ten failures in a row switch the address off
  update fin.webhook_delivery set sent_at = now() - interval '11 minutes', request_id = null where id = d;
  update fin.webhook_endpoint set fail_streak = 9 where id = ep;
  perform fin.webhook_dispatch(o);
  if (select active from fin.webhook_endpoint where id = ep) then raise exception 'FAIL address not switched off after 10 failures'; end if;
  if exists (select 1 from fin.webhook_delivery where endpoint_id = ep and status in ('pending', 'sending')) then raise exception 'FAIL waiting deliveries not closed'; end if;
  perform fin.webhook_endpoint_update(o, ep, null, true);
  if not (select active from fin.webhook_endpoint where id = ep) or (select fail_streak from fin.webhook_endpoint where id = ep) <> 0 then raise exception 'FAIL switch on'; end if;
  perform fin.webhook_redeliver(o, d);
  if (select status from fin.webhook_delivery where id = d) not in ('pending', 'sending') then raise exception 'FAIL redeliver'; end if;
  if fin.webhook_endpoint_rotate(o, ep) !~ '^whsec_' then raise exception 'FAIL rotate'; end if;
  perform fin.webhook_endpoint_remove(o, ep);
  if exists (select 1 from fin.webhook_delivery where endpoint_id = ep) then raise exception 'FAIL deliveries kept after removal'; end if;

  -- ---------------------------------------------------------------- keys: IP allow-list, expiry, revoke, rate limit
  k4 := fin.api_key_create(o, 'Office only', array['accounts:read'], array['203.0.113.0/24'], null); t4 := k4 ->> 'key';
  if pg_temp.api(t4, 'GET', array['accounts'], '{}', null, null, '198.51.100.9') ->> 'status' <> '403' then raise exception 'FAIL ip outside allow-list'; end if;
  if pg_temp.api(t4, 'GET', array['accounts'], '{}', null, null, '203.0.113.77') ->> 'status' <> '200' then raise exception 'FAIL ip inside allow-list'; end if;
  if pg_temp.api(t4, 'GET', array['accounts'], '{}', null, null, 'not an ip') ->> 'status' <> '403' then raise exception 'FAIL odd ip'; end if;
  update fin.api_key set expires_at = now() - interval '1 second' where id = (k4 ->> 'id')::bigint;
  if pg_temp.api(t4, 'GET', array['accounts'], '{}', null, null, '203.0.113.77') ->> 'status' <> '401' then raise exception 'FAIL expired key works'; end if;
  perform fin.api_key_revoke(o, (k2 ->> 'id')::bigint);
  if pg_temp.api(t2, 'GET', array['accounts']) ->> 'status' <> '401' then raise exception 'FAIL revoked key works'; end if;
  k4 := fin.api_key_create(o, 'Slow', array['accounts:read'], null, null, 10); t4 := k4 ->> 'key';
  for n in 1..10 loop
    if pg_temp.api(t4, 'GET', array['accounts']) ->> 'status' <> '200' then raise exception 'FAIL call % refused early', n; end if;
  end loop;
  r := pg_temp.api(t4, 'GET', array['accounts']);
  if (r ->> 'status') <> '429' or (r ->> 'retry_after') is null then raise exception 'FAIL rate limit %', r; end if;
  -- a plan that is no longer live closes the key
  update core.subscription set status = 'cancelled' where org_id = o and product_code = 'finance';
  if pg_temp.api(t1, 'GET', array['accounts']) ->> 'status' <> '403' then raise exception 'FAIL key works without a plan'; end if;
  update core.subscription set status = 'active' where org_id = o and product_code = 'finance';

  -- ---------------------------------------------------------------- tidy
  delete from core.organisation where id in (o, o2);
  delete from auth.users where id in (u, uv, ux);
end $$;
