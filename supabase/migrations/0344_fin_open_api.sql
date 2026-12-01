-- 0344: open API (/api/v1) and webhooks for Eternity Finance (pattern of 0312 for HR).
--   fin.api_key / api_key_use   keys per organisation (stored only as a SHA-256 hash), scopes, optional IP allow-list, expiry, own rate limit
--   fin.api_idem                answers kept 24 h for the Idempotency-Key header on writes
--   fin.api_call                the ONE call each API request makes (service role only): checks key, IP, scope, rate limit, does the work, logs it
--   fin.webhook_endpoint        customer HTTPS endpoints with chosen events; signing secret kept in Vault
--   fin.webhook_delivery        outbox + delivery log in one table (retries with backoff, dead after 8 tries)
--   fin.webhook_dispatch        sends due deliveries with pg_net and settles the answers; run every minute by pg_cron, and by "Run now" on the page
-- Signature: X-Eternity-Signature: v1=hex(HMAC_SHA256(secret, timestamp + "." + raw body)), X-Eternity-Timestamp (unix seconds), each retry signed afresh.
-- Writes through the API only ever create DRAFTS (invoices, bills, receipts, payments, journals) and parties. Posting stays in the app, with approvals.
-- Never exposed: bank account numbers (last 4 only), logins, signing secrets, the payer's phone and email.
begin;

create extension if not exists pg_net;

-- ------------------------------------------------------------------ tables
create table if not exists fin.api_key (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  key_hash   text not null unique,
  key_hint   text not null,
  scopes     text[] not null check (cardinality(scopes) between 1 and 16),
  ip_allow   cidr[],
  expires_at timestamptz,
  revoked_at timestamptz,
  rate_limit integer not null default 300 check (rate_limit between 10 and 3000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists fin_api_key_org on fin.api_key (org_id);

create table if not exists fin.api_key_use (
  key_id       bigint primary key references fin.api_key(id) on delete cascade,
  org_id       uuid not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);

create table if not exists fin.api_idem (
  key_id     bigint not null references fin.api_key(id) on delete cascade,
  idem       text not null check (char_length(idem) between 1 and 80),
  req_hash   text not null,
  status     integer not null,
  body       jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem)
);
create index if not exists fin_api_idem_old on fin.api_idem (created_at);

create table if not exists fin.webhook_endpoint (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  url             text not null check (char_length(url) <= 500),
  description     text check (description is null or char_length(description) <= 120),
  events          text[] not null check (cardinality(events) between 1 and 20),
  secret_id       uuid,
  secret_hint     text not null default '',
  active          boolean not null default true,
  fail_streak     integer not null default 0,
  disabled_reason text,
  disabled_at     timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, id)
);
create index if not exists fin_webhook_endpoint_org on fin.webhook_endpoint (org_id) where active;

create table if not exists fin.webhook_delivery (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  endpoint_id     bigint not null references fin.webhook_endpoint(id) on delete cascade,
  event_id        uuid not null,
  event           text not null,
  payload         jsonb not null,
  status          text not null default 'pending' check (status in ('pending', 'sending', 'delivered', 'dead')),
  attempts        integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  request_id      bigint,
  sent_at         timestamptz,
  http_status     integer,
  last_error      text,
  created_at      timestamptz not null default now(),
  delivered_at    timestamptz
);
create index if not exists fin_webhook_delivery_due on fin.webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists fin_webhook_delivery_org on fin.webhook_delivery (org_id, id desc);

-- keyset paging of vouchers in posting order (the Tally helper walks this)
create index if not exists fin_voucher_api_k on fin.voucher (org_id, (coalesce(posted_at, created_at)), id);

alter table fin.api_key enable row level security;
alter table fin.api_key_use enable row level security;
alter table fin.api_idem enable row level security;
alter table fin.webhook_endpoint enable row level security;
alter table fin.webhook_delivery enable row level security;
drop policy if exists api_key_read on fin.api_key;
create policy api_key_read on fin.api_key for select to authenticated using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'));
drop policy if exists api_key_use_read on fin.api_key_use;
create policy api_key_use_read on fin.api_key_use for select to authenticated using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'));
drop policy if exists webhook_endpoint_read on fin.webhook_endpoint;
create policy webhook_endpoint_read on fin.webhook_endpoint for select to authenticated using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'));
drop policy if exists webhook_delivery_read on fin.webhook_delivery;
create policy webhook_delivery_read on fin.webhook_delivery for select to authenticated using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'));

revoke all on fin.api_key, fin.api_key_use, fin.api_idem, fin.webhook_endpoint, fin.webhook_delivery from public, anon, authenticated;
grant select (id, org_id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, rate_limit, created_by, created_at) on fin.api_key to authenticated;
grant select on fin.api_key_use to authenticated;
grant select (id, org_id, url, description, events, secret_hint, active, fail_streak, disabled_reason, disabled_at, created_at) on fin.webhook_endpoint to authenticated;
grant select (id, org_id, endpoint_id, event_id, event, status, attempts, next_attempt_at, http_status, last_error, created_at, delivered_at) on fin.webhook_delivery to authenticated;
grant select, insert, update, delete on fin.api_key, fin.api_key_use, fin.api_idem, fin.webhook_endpoint, fin.webhook_delivery to service_role;
grant usage, select on all sequences in schema fin to service_role;
-- keys and addresses are logged by hand (fin._log) so a key's fingerprint or a signing secret never lands in the trail
select fin.attach_write_guard('fin.api_key'), fin.attach_write_guard('fin.webhook_endpoint');

-- ------------------------------------------------------------------ helpers
create or replace function fin._api_scopes() returns text[] language sql immutable as $$
  select array['accounts:read', 'parties:read', 'parties:write', 'vouchers:read', 'vouchers:write', 'invoices:read', 'invoices:write',
               'fees:read', 'receipts:write', 'reports:read', 'bank:read']
$$;
create or replace function fin._webhook_events() returns text[] language sql immutable as $$
  select array['voucher.posted', 'voucher.cancelled', 'invoice.posted', 'receipt.posted', 'fee.demand_created', 'fee.receipt_posted',
               'approval.requested', 'approval.decided', 'bank.import_completed']
$$;

-- Only public HTTPS addresses with a host name (no IP numbers, localhost, internal names, user names or odd ports).
create or replace function fin._webhook_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 500
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s#]*)?$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '^[0-9.]+$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)'
$$;

-- Cuts one extra row off a list (fetched limit + 1) and names the cursor (the id of the last row kept).
create or replace function fin._api_page(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then (p_rows -> (p_lim - 1)) ->> 'id' end)
$$;

-- Voucher lists walk posting order: the cursor is "<posted-or-created microseconds>_<id>" (from the hidden _k column).
create or replace function fin._api_vpage(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x - '_k' order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then ((p_rows -> (p_lim - 1)) ->> '_k') || '_' || ((p_rows -> (p_lim - 1)) ->> 'id') end)
$$;

create or replace function fin._api_err(p_status integer, p_code text, p_msg text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status', p_status, 'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_msg)))
$$;

create or replace function fin._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(fin.has_role(p_org, 'owner'), false) or coalesce(fin.has_role(p_org, 'finance_head'), false)) then
    raise exception 'Only the owner or a Finance Head can %', p_what; end if;
end $$;

-- ------------------------------------------------------------------ keys: create / revoke
create or replace function fin.api_key_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_expires timestamptz, p_rate integer default 300)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text := 'efn_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ips cidr[]; v_sc text[];
begin
  perform fin._api_head(p_org, 'create API keys');
  v_key := left(v_key, 52);                                   -- efn_ + 48 hex
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (fin._api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 300) not between 10 and 3000 then raise exception 'The rate limit is 10 to 3000 calls a minute'; end if;
  if (select count(*) from fin.api_key k where k.org_id = p_org and k.revoked_at is null) >= 20 then raise exception 'At most 20 active keys; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into fin.api_key (org_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, rate_limit)
  values (p_org, btrim(p_name), encode(sha256(convert_to(v_key, 'utf8')), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, coalesce(p_rate, 300)) returning id into v_id;
  insert into fin.api_key_use (key_id, org_id) values (v_id, p_org);
  perform fin._log(p_org, 'change', 'api_key_created', 'api_key', v_id::text, btrim(p_name), null, null, null, jsonb_build_object('scopes', v_sc));
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function fin.api_key_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform fin._api_head(p_org, 'revoke API keys');
  update fin.api_key set revoked_at = now() where org_id = p_org and id = p_id and revoked_at is null returning name into v_name;
  if v_name is null then raise exception 'Key not found or already revoked'; end if;
  perform fin._log(p_org, 'change', 'api_key_revoked', 'api_key', p_id::text, v_name, null, null, null, null);
end $$;

-- ------------------------------------------------------------------ webhooks: endpoints
create or replace function fin.webhook_endpoint_add(p_org uuid, p_url text, p_events text[], p_desc text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ev text[]; v_sid uuid;
begin
  perform fin._api_head(p_org, 'manage webhooks');
  if not fin._webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (fin._webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from fin.webhook_endpoint w where w.org_id = p_org) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'finwh:' || p_org || ':' || gen_random_uuid(), 'Eternity Finance webhook signing secret');
  insert into fin.webhook_endpoint (org_id, url, description, events, secret_id, secret_hint)
  values (p_org, btrim(p_url), nullif(btrim(p_desc), ''), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  perform fin._log(p_org, 'change', 'webhook_added', 'webhook_endpoint', v_id::text, btrim(p_url), null, null, null, jsonb_build_object('events', v_ev));
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function fin.webhook_endpoint_update(p_org uuid, p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev text[]; v_url text;
begin
  perform fin._api_head(p_org, 'manage webhooks');
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (fin._webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update fin.webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.org_id = p_org and w.id = p_id returning w.url into v_url;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform fin._log(p_org, 'change', 'webhook_changed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

create or replace function fin.webhook_endpoint_rotate(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_sid uuid; v_url text;
begin
  perform fin._api_head(p_org, 'manage webhooks');
  select w.secret_id, w.url into v_sid, v_url from fin.webhook_endpoint w where w.org_id = p_org and w.id = p_id;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update fin.webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  perform fin._log(p_org, 'change', 'webhook_secret_renewed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
  return v_sec;
end $$;

create or replace function fin.webhook_endpoint_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_sid uuid;
begin
  perform fin._api_head(p_org, 'manage webhooks');
  delete from fin.webhook_endpoint where org_id = p_org and id = p_id returning url, secret_id into v_url, v_sid;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'finwh:' || p_org || ':%'; end if;
  perform fin._log(p_org, 'change', 'webhook_removed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

-- ------------------------------------------------------------------ events: queue
create or replace function fin.webhook_emit(p_org uuid, p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid();
begin
  insert into fin.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, p_event,
         jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'org_id', p_org, 'data', p_data)
    from fin.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events);
end $$;

create or replace function fin._webhook_wanted(p_org uuid, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fin.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events))
$$;

create or replace function fin.webhook_test(p_org uuid, p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  perform fin._api_head(p_org, 'manage webhooks');
  insert into fin.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(), 'org_id', p_org,
         'data', jsonb_build_object('message', 'This is a test event from Eternity Finance.'))
    from fin.webhook_endpoint w where w.org_id = p_org and w.id = p_id returning id into v_d;
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform fin.webhook_dispatch(p_org);
  return v_d;
end $$;

-- Sends a failed or dead delivery again.
create or replace function fin.webhook_redeliver(p_org uuid, p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform fin._api_head(p_org, 'manage webhooks');
  update fin.webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where org_id = p_org and id = p_delivery and status = 'dead'
     and exists (select 1 from fin.webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform fin.webhook_dispatch(p_org);
end $$;

-- ------------------------------------------------------------------ triggers that queue events (never fail the real write)
create or replace function fin._wh_voucher_data(v fin.voucher) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('voucher', jsonb_build_object(
    'id', v.id, 'kind', v.kind, 'number', v.number, 'date', v.date, 'status', v.status, 'party_id', v.party_id,
    'party_name', (select p.name from fin.party p where p.id = v.party_id), 'amount', v.amount, 'total', v.total, 'reference', v.reference,
    'posted_at', v.posted_at, 'cancelled_at', v.cancelled_at, 'original_id', v.original_id))
$$;

create or replace function fin._wh_voucher_post(r fin.voucher) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if fin._webhook_wanted(r.org_id, 'voucher.posted') then perform fin.webhook_emit(r.org_id, 'voucher.posted', fin._wh_voucher_data(r)); end if;
  if r.kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') and fin._webhook_wanted(r.org_id, 'invoice.posted') then
    perform fin.webhook_emit(r.org_id, 'invoice.posted', fin._wh_voucher_data(r)); end if;
  if r.kind = 'receipt' and fin._webhook_wanted(r.org_id, 'receipt.posted') then
    perform fin.webhook_emit(r.org_id, 'receipt.posted', fin._wh_voucher_data(r)); end if;
end $$;

-- vouchers inserted already posted (fee receipts, imports)
create or replace function fin.wh_trg_voucher_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r fin.voucher;
begin
  begin
    for r in select n.* from new_rows n where n.status = 'posted' loop perform fin._wh_voucher_post(r); end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;

-- draft to posted, posted to cancelled
create or replace function fin.wh_trg_voucher_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r fin.voucher;
begin
  begin
    for r in select n.* from new_rows n join old_rows o on o.id = n.id where n.status = 'posted' and o.status <> 'posted' loop perform fin._wh_voucher_post(r); end loop;
    for r in select n.* from new_rows n join old_rows o on o.id = n.id where n.status = 'cancelled' and o.status <> 'cancelled' loop
      if fin._webhook_wanted(r.org_id, 'voucher.cancelled') then perform fin.webhook_emit(r.org_id, 'voucher.cancelled', fin._wh_voucher_data(r)); end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook_ins on fin.voucher;
create trigger zz_webhook_ins after insert on fin.voucher referencing new table as new_rows for each statement execute function fin.wh_trg_voucher_ins();
drop trigger if exists zz_webhook_upd on fin.voucher;
create trigger zz_webhook_upd after update on fin.voucher referencing old table as old_rows new table as new_rows for each statement execute function fin.wh_trg_voucher_upd();

-- Fee demands arrive in bulk: one event per organisation per statement (counts and range), not one per demand.
create or replace function fin.wh_trg_demand() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.org_id, count(*) c, count(distinct n.payer_id) p, coalesce(sum(n.net), 0) amt, min(n.id) a, max(n.id) b, min(n.kind) kind, min(n.demand_date) d1, max(n.due_date) d2
               from new_rows n group by n.org_id loop
      if fin._webhook_wanted(r.org_id, 'fee.demand_created') then
        perform fin.webhook_emit(r.org_id, 'fee.demand_created', jsonb_build_object('demands', r.c, 'payers', r.p, 'amount', r.amt, 'first_id', r.a, 'last_id', r.b,
          'kind', r.kind, 'demand_date', r.d1, 'last_due_date', r.d2));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on fin.fee_demand;
create trigger zz_webhook after insert on fin.fee_demand referencing new table as new_rows for each statement execute function fin.wh_trg_demand();

create or replace function fin.wh_trg_fee_receipt() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.* from new_rows n where n.status = 'posted' loop
      if fin._webhook_wanted(r.org_id, 'fee.receipt_posted') then
        perform fin.webhook_emit(r.org_id, 'fee.receipt_posted', jsonb_build_object('receipt', jsonb_build_object(
          'id', r.id, 'number', r.number, 'payer_id', r.payer_id, 'receipt_date', r.receipt_date, 'amount', r.amount, 'mode', r.mode, 'voucher_id', r.voucher_id)));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on fin.fee_receipt;
create trigger zz_webhook after insert on fin.fee_receipt referencing new table as new_rows for each statement execute function fin.wh_trg_fee_receipt();

create or replace function fin.wh_trg_approval_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.* from new_rows n where n.status = 'pending' loop
      if fin._webhook_wanted(r.org_id, 'approval.requested') then
        perform fin.webhook_emit(r.org_id, 'approval.requested', jsonb_build_object('approval', jsonb_build_object(
          'id', r.id, 'kind', r.kind, 'ref', r.ref, 'amount', r.amount, 'summary', r.summary, 'checker_role', r.checker_role, 'created_at', r.created_at)));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook_ins on fin.approval;
create trigger zz_webhook_ins after insert on fin.approval referencing new table as new_rows for each statement execute function fin.wh_trg_approval_ins();

create or replace function fin.wh_trg_approval_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.* from new_rows n join old_rows o on o.id = n.id where o.status = 'pending' and n.status in ('approved', 'rejected') loop
      if fin._webhook_wanted(r.org_id, 'approval.decided') then
        perform fin.webhook_emit(r.org_id, 'approval.decided', jsonb_build_object('approval', jsonb_build_object(
          'id', r.id, 'kind', r.kind, 'ref', r.ref, 'amount', r.amount, 'status', r.status, 'decided_at', r.decided_at)));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook_upd on fin.approval;
create trigger zz_webhook_upd after update on fin.approval referencing old table as old_rows new table as new_rows for each statement execute function fin.wh_trg_approval_upd();

-- A statement import is written in chunks (counts grow on the import row); each finished chunk is one event with the running totals.
create or replace function fin.wh_trg_bank_import() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    for r in select n.* from new_rows n join old_rows o on o.id = n.id where n.received > o.received loop
      if fin._webhook_wanted(r.org_id, 'bank.import_completed') then
        perform fin.webhook_emit(r.org_id, 'bank.import_completed', jsonb_build_object('import', jsonb_build_object(
          'id', r.id, 'bank_account_id', r.bank_account_id, 'file_name', r.file_name, 'received', r.received, 'added', r.added,
          'duplicates', r.duplicates, 'invalid', r.invalid, 'first_date', r.first_date, 'last_date', r.last_date)));
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook_upd on fin.bank_import;
create trigger zz_webhook_upd after update on fin.bank_import referencing old table as old_rows new table as new_rows for each statement execute function fin.wh_trg_bank_import();

-- ------------------------------------------------------------------ delivery (pg_net + pg_cron)
-- Settles answers of sent requests, then sends due ones. p_org null = every organisation (cron).
create or replace function fin.webhook_dispatch(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare dl record; v_ts bigint := extract(epoch from now())::bigint; v_body text; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  -- 1. settle: a 2xx answer delivers; anything else (or no answer within 10 minutes) retries with growing delay, dead after 8 tries
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg,
           coalesce(r.status_code between 200 and 299, false) as ok
      from fin.webhook_delivery d
      left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_org is null or d.org_id = p_org) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update fin.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end,
      http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update fin.webhook_endpoint w set
    fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x
  where w.id = x.endpoint_id;
  -- an address that keeps failing is switched off; what was waiting for it is marked failed (can be sent again after switching on)
  with off as (
    update fin.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_org is null or w.org_id = p_org) returning w.id)
  update fin.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);

  -- 2. send what is due
  for dl in
    select q.id, q.event, q.event_id, q.payload, q.attempts, w.url, w.secret_id
      from fin.webhook_delivery q join fin.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_org is null or q.org_id = p_org)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then
      update fin.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id;
      continue;
    end if;
    v_body := dl.payload::text;                       -- pg_net sends exactly this text
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || v_body, v_sec, 'sha256'), 'hex');
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'EternityFinance-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update fin.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function fin.webhook_dispatch(uuid) from public, anon, authenticated;
grant execute on function fin.webhook_dispatch(uuid) to service_role;

-- "Run now" on the Developer page.
create or replace function fin.webhook_sweep(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform fin._api_head(p_org, 'manage webhooks');
  return fin.webhook_dispatch(p_org);
end $$;

-- ------------------------------------------------------------------ drafts through the API (never posts)
-- kind: sales_invoice | purchase_bill | receipt | payment | journal. Returns {status, body}. Validation problems are 422.
create or replace function fin._api_draft(p_org uuid, p_kind text, p_b jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_date date; v_due date; v_party bigint; v_cash bigint; v_amt numeric; v_ref text; v_narr text; v_ext text; v_id bigint; v_n integer; v_ok integer; v_dr numeric; v_cr numeric;
  v_items jsonb := coalesce(p_b -> 'items', '[]'); v_lines jsonb := coalesce(p_b -> 'lines', '[]'); v_alloc jsonb := coalesce(p_b -> 'allocations', '[]');
  v_dup bigint;
begin
  perform set_config('fin.system', '1', true);
  begin
    v_date := (p_b ->> 'date')::date;
    v_due := nullif(p_b ->> 'due_date', '')::date;
    v_party := nullif(p_b ->> 'party_id', '')::bigint;
    v_cash := nullif(p_b ->> 'cash_account_id', '')::bigint;
    v_amt := nullif(p_b ->> 'amount', '')::numeric;
  exception when others then perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_value', 'A value is not valid (date, due_date, party_id, cash_account_id or amount)'); end;
  v_ref := nullif(btrim(p_b ->> 'reference'), ''); v_narr := nullif(btrim(p_b ->> 'narration'), ''); v_ext := nullif(btrim(p_b ->> 'external_ref'), '');
  if v_date is null or v_date < date '2000-01-01' or v_date > date '2100-01-01' then perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_date', 'date is required (YYYY-MM-DD)'); end if;
  if v_due is not null and v_due < v_date then perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_date', 'due_date must be on or after date'); end if;
  if v_ref is not null and char_length(v_ref) > 80 then perform set_config('fin.system', '', true); return fin._api_err(422, 'too_long', 'reference is at most 80 characters'); end if;
  if v_narr is not null and char_length(v_narr) > 500 then perform set_config('fin.system', '', true); return fin._api_err(422, 'too_long', 'narration is at most 500 characters'); end if;
  if v_ext is not null and char_length(v_ext) > 120 then perform set_config('fin.system', '', true); return fin._api_err(422, 'too_long', 'external_ref is at most 120 characters'); end if;
  if p_kind in ('sales_invoice', 'purchase_bill', 'receipt', 'payment') then
    if v_party is null or not exists (select 1 from fin.party p where p.id = v_party and p.org_id = p_org) then
      perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_party', 'party_id is required and must be one of your customers or vendors'); end if;
  end if;
  -- the same external_ref sent twice answers with the first draft
  if v_ext is not null then
    select v.id into v_dup from fin.voucher v where v.org_id = p_org and v.source_product = 'api' and v.source_ref = v_ext and v.kind = p_kind limit 1;
    if v_dup is not null then perform set_config('fin.system', '', true);
      return jsonb_build_object('status', 409, 'body', jsonb_build_object('error', jsonb_build_object('code', 'duplicate_external_ref', 'message', 'A draft with this external_ref already exists'), 'data', jsonb_build_object('id', v_dup))); end if;
  end if;

  if p_kind in ('sales_invoice', 'purchase_bill') then
    v_n := case when jsonb_typeof(v_items) = 'array' then jsonb_array_length(v_items) else 0 end;
    if v_n < 1 or v_n > 200 then perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_items', 'items needs 1 to 200 lines'); end if;
    begin
      select count(*) into v_ok from jsonb_array_elements(v_items) i
        join fin.account a on a.org_id = p_org and a.id = (i ->> 'account_id')::bigint and not a.is_group and a.active
       where char_length(btrim(coalesce(i ->> 'description', ''))) between 1 and 300
         and coalesce((i ->> 'qty')::numeric, 1) > 0 and (i ->> 'rate')::numeric >= 0 and round((i ->> 'rate')::numeric, 2) = (i ->> 'rate')::numeric
         and coalesce((i ->> 'tax_rate')::numeric, 0) in (0, 0.25, 3, 5, 12, 18, 28);
    exception when others then v_ok := -1; end;
    if v_ok <> v_n then perform set_config('fin.system', '', true);
      return fin._api_err(422, 'bad_items', 'Each item needs description, an active account_id of yours, qty above 0, rate in rupees and paise, tax_rate 0, 0.25, 3, 5, 12, 18 or 28'); end if;
    insert into fin.voucher (org_id, kind, date, due_date, party_id, reference, narration, source_product, source_ref)
    values (p_org, p_kind, v_date, v_due, v_party, v_ref, v_narr, 'api', v_ext) returning id into v_id;
    insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate)
    select p_org, v_id, o::smallint, btrim(i ->> 'description'), (i ->> 'account_id')::bigint, coalesce((i ->> 'qty')::numeric, 1), (i ->> 'rate')::numeric, coalesce((i ->> 'tax_rate')::numeric, 0)
      from jsonb_array_elements(v_items) with ordinality t(i, o);

  elsif p_kind in ('receipt', 'payment') then
    if v_amt is null or v_amt <= 0 or round(v_amt, 2) <> v_amt then perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_amount', 'amount is required in rupees and paise, above 0'); end if;
    if v_cash is null or not exists (select 1 from fin.account a where a.id = v_cash and a.org_id = p_org and not a.is_group and a.active) then
      perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_account', 'cash_account_id must be one of your bank or cash accounts'); end if;
    v_n := case when jsonb_typeof(v_alloc) = 'array' then jsonb_array_length(v_alloc) else -1 end;
    if v_n < 0 or v_n > 100 then perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_allocations', 'allocations is a list of at most 100 {invoice_id, amount}'); end if;
    if v_n > 0 then
      begin
        select count(*), coalesce(sum((x ->> 'amount')::numeric), 0) into v_ok, v_dr from jsonb_array_elements(v_alloc) x
          join fin.voucher inv on inv.org_id = p_org and inv.id = (x ->> 'invoice_id')::bigint and inv.status = 'posted' and inv.party_id = v_party
         where (x ->> 'amount')::numeric > 0 and round((x ->> 'amount')::numeric, 2) = (x ->> 'amount')::numeric;
      exception when others then v_ok := -1; end;
      if v_ok <> v_n or v_dr > v_amt then perform set_config('fin.system', '', true);
        return fin._api_err(422, 'bad_allocations', 'Each allocation needs a posted invoice_id of this party and an amount; together they cannot exceed amount'); end if;
    end if;
    insert into fin.voucher (org_id, kind, date, due_date, party_id, reference, narration, amount, cash_account_id, source_product, source_ref)
    values (p_org, p_kind, v_date, null, v_party, v_ref, v_narr, v_amt, v_cash, 'api', v_ext) returning id into v_id;
    if v_n > 0 then
      insert into fin.allocation (org_id, voucher_id, against_id, amount)
      select p_org, v_id, (x ->> 'invoice_id')::bigint, (x ->> 'amount')::numeric from jsonb_array_elements(v_alloc) x;
    end if;

  else  -- journal
    v_n := case when jsonb_typeof(v_lines) = 'array' then jsonb_array_length(v_lines) else 0 end;
    if v_n < 2 or v_n > 200 then perform set_config('fin.system', '', true); return fin._api_err(422, 'bad_lines', 'lines needs 2 to 200 entries'); end if;
    begin
      select count(*), coalesce(sum(coalesce((l ->> 'debit')::numeric, 0)), 0), coalesce(sum(coalesce((l ->> 'credit')::numeric, 0)), 0) into v_ok, v_dr, v_cr
        from jsonb_array_elements(v_lines) l
        join fin.account a on a.org_id = p_org and a.id = (l ->> 'account_id')::bigint and not a.is_group and a.active
       where (coalesce((l ->> 'debit')::numeric, 0) > 0) <> (coalesce((l ->> 'credit')::numeric, 0) > 0)
         and round(coalesce((l ->> 'debit')::numeric, 0), 2) = coalesce((l ->> 'debit')::numeric, 0) and round(coalesce((l ->> 'credit')::numeric, 0), 2) = coalesce((l ->> 'credit')::numeric, 0)
         and coalesce((l ->> 'debit')::numeric, 0) >= 0 and coalesce((l ->> 'credit')::numeric, 0) >= 0
         and (nullif(l ->> 'party_id', '') is null or exists (select 1 from fin.party p where p.org_id = p_org and p.id = (l ->> 'party_id')::bigint));
    exception when others then v_ok := -1; end;
    if v_ok <> v_n then perform set_config('fin.system', '', true);
      return fin._api_err(422, 'bad_lines', 'Each line needs an active account_id of yours and either debit or credit (rupees and paise), above 0'); end if;
    if v_dr <> v_cr then perform set_config('fin.system', '', true); return fin._api_err(422, 'unbalanced', 'Debits (' || v_dr || ') and credits (' || v_cr || ') must be equal'); end if;
    insert into fin.voucher (org_id, kind, date, reference, narration, source_product, source_ref)
    values (p_org, 'journal', v_date, v_ref, v_narr, 'api', v_ext) returning id into v_id;
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo)
    select p_org, v_id, o::smallint, (l ->> 'account_id')::bigint, nullif(l ->> 'party_id', '')::bigint, coalesce((l ->> 'debit')::numeric, 0), coalesce((l ->> 'credit')::numeric, 0), left(nullif(btrim(l ->> 'memo'), ''), 200)
      from jsonb_array_elements(v_lines) with ordinality t(l, o);
  end if;
  perform set_config('fin.system', '', true);
  return jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id, 'kind', p_kind, 'status', 'draft')));
exception when others then
  perform set_config('fin.system', '', true);
  return fin._api_err(422, 'refused', left(sqlerrm, 300));
end $$;

-- ------------------------------------------------------------------ the API call
create or replace function fin.api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k fin.api_key; u fin.api_key_use; v_res jsonb; v_lim integer; v_cur bigint := 0; v_ctxt text; v_since timestamptz; v_id bigint; v_ts timestamptz; v_vid bigint := 0;
  v_act text; v_entity text; v_write boolean := p_method in ('POST', 'PATCH'); v_scope text; v_rows jsonb; v_rh text; v_kind text := 'view';
  v_from date; v_to date; v_as date; v_status integer := 200; v_prev text; v_cnt integer; v_lines boolean; v_bank bigint; v_payer bigint; v_party bigint;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], ''); v_p3 text := lower(coalesce(p_path[3], ''));
  v_limit integer; v_d jsonb; v_st text; v_tmp numeric; v_n integer;
begin
  if p_token is null or p_token !~ '^efn_[0-9a-f]{48}$' then return fin._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from fin.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return fin._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if not fin.subscribed(k.org_id) then return fin._api_err(403, 'not_subscribed', 'This organisation does not have an active Eternity Finance plan'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return fin._api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  v_limit := k.rate_limit;
  insert into fin.api_key_use (key_id, org_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.org_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = fin.api_key_use.total + 1,
    win_count = case when fin.api_key_use.win_start is null or fin.api_key_use.win_start < now() - interval '1 minute' then 1 else fin.api_key_use.win_count + 1 end,
    win_start = case when fin.api_key_use.win_start is null or fin.api_key_use.win_start < now() - interval '1 minute' then now() else fin.api_key_use.win_start end
  returning * into u;
  if u.win_count > v_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', v_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || v_limit || ' a minute for this key')));
  end if;

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    v_ctxt := nullif(p_q ->> 'cursor', '');
    if v_ctxt is not null and v_ctxt !~ '^[0-9]{1,18}(_[0-9]{1,18})?$' then raise exception 'cursor'; end if;
    if v_ctxt is not null and v_ctxt !~ '_' then v_cur := v_ctxt::bigint; end if;
    v_since := nullif(p_q ->> 'updated_since', '')::timestamptz;
    v_from := nullif(p_q ->> 'from', '')::date; v_to := nullif(p_q ->> 'to', '')::date; v_as := coalesce(nullif(p_q ->> 'as_on', '')::date, (now() at time zone 'Asia/Kolkata')::date);
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
    v_bank := nullif(p_q ->> 'bank_account_id', '')::bigint; v_payer := nullif(p_q ->> 'payer_id', '')::bigint; v_party := nullif(p_q ->> 'party_id', '')::bigint;
    v_lines := coalesce(p_q ->> 'lines', '') in ('1', 'true');
    if v_lines then v_lim := least(v_lim, 100); end if;
    v_st := coalesce(nullif(p_q ->> 'status', ''), 'posted');
  exception when others then return fin._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, updated_since, from, to, as_on, ids)'); end;

  -- ---- route to scope
  v_entity := 'api:' || v_p1 || case when v_p2 <> '' and v_id is null then '/' || left(v_p2, 30) else '' end;
  v_scope := case
    when v_p1 = 'whoami' and p_method = 'GET' then ''
    when v_p1 = 'accounts' and p_method = 'GET' then 'accounts:read'
    when v_p1 = 'parties' and p_method = 'GET' then 'parties:read'
    when v_p1 = 'parties' and v_write then 'parties:write'
    when v_p1 = 'vouchers' and p_method = 'GET' then 'vouchers:read'
    when v_p1 = 'vouchers' and p_method = 'POST' and v_p2 = '' then 'vouchers:write'
    when v_p1 = 'invoices' and p_method = 'GET' then 'invoices:read'
    when v_p1 = 'invoices' and p_method = 'POST' and v_p2 = '' then 'invoices:write'
    when v_p1 = 'receipts' and p_method = 'POST' and v_p2 = '' then 'receipts:write'
    when v_p1 = 'fees' and p_method = 'GET' and v_p2 in ('demands', 'receipts', 'payers') then 'fees:read'
    when v_p1 = 'reports' and p_method = 'GET' and v_p2 in ('trial-balance', 'profit-and-loss', 'balance-sheet') then 'reports:read'
    when v_p1 = 'bank' and p_method = 'GET' and v_p2 in ('accounts', 'statement-lines') then 'bank:read'
    else null end;
  if v_scope is null then return fin._api_err(404, 'not_found', 'No such endpoint'); end if;

  v_act := case when v_write then 'api_write' else 'api_read' end;
  if v_write then v_kind := 'change'; end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then
    insert into fin.audit_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua)
    values (k.org_id, 'API key: ' || k.name, 'refused', 'api_refused', v_entity, null, left(k.name || ' needs ' || v_scope, 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    return fin._api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access');
  end if;
  if v_write and not fin.writable(k.org_id) then
    return fin._api_err(402, 'read_only', 'This organisation''s trial or plan has ended, so Eternity Finance is read-only');
  end if;

  -- ---- idempotency for writes
  if v_write and p_idem is not null then
    if char_length(p_idem) > 80 then return fin._api_err(400, 'bad_idempotency_key', 'Idempotency-Key is at most 80 characters'); end if;
    v_rh := encode(sha256(convert_to(p_method || ' ' || array_to_string(p_path, '/') || ' ' || coalesce(p_body::text, ''), 'utf8')), 'hex');
    select jsonb_build_object('status', i.status, 'body', i.body, 'replay', true), i.req_hash into v_res, v_prev from fin.api_idem i where i.key_id = k.id and i.idem = p_idem;
    if v_res is not null then
      if v_prev is distinct from v_rh then return fin._api_err(422, 'idempotency_conflict', 'This Idempotency-Key was already used with a different request'); end if;
      return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
    end if;
  end if;

  begin
    -- ================================================================== reads
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'organisation', (select o.name from core.organisation o where o.id = k.org_id)));

    elsif v_p1 = 'accounts' then
      if v_ctxt ~ '_' then raise exception 'cursor'; end if;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select a.id, a.code, a.name, a.root_type, a.account_type, a.parent_id, a.is_group, a.active, a.tally_group
          from fin.account a where a.org_id = k.org_id and a.id > v_cur and (v_id is null or a.id = v_id)
           and (p_q ->> 'active' is null or a.active = (p_q ->> 'active')::boolean)
         order by a.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', fin._api_page(v_rows, v_lim));

    elsif v_p1 = 'parties' and p_method = 'GET' then
      if v_ctxt ~ '_' then raise exception 'cursor'; end if;
      if v_id is not null then
        select to_jsonb(r) into v_d from (select p.id, p.kind, p.name, p.gstin, p.state_code, p.email, p.phone, p.address, p.active, p.created_at from fin.party p where p.org_id = k.org_id and p.id = v_id) r;
        v_res := case when v_d is null then fin._api_err(404, 'not_found', 'Party not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select p.id, p.kind, p.name, p.gstin, p.state_code, p.email, p.phone, p.address, p.active, p.created_at from fin.party p
           where p.org_id = k.org_id and p.id > v_cur and (p_q ->> 'kind' is null or p.kind = p_q ->> 'kind')
             and (p_q ->> 'q' is null or p.name ilike '%' || replace(replace(left(p_q ->> 'q', 60), '%', ''), '_', '') || '%')
           order by p.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', fin._api_page(v_rows, v_lim));
      end if;

    elsif v_p1 in ('vouchers', 'invoices') and p_method = 'GET' then
      -- posting-order keyset: cursor "<microseconds>_<id>"; from posted_since (or the start) when there is no cursor
      if v_ctxt ~ '_' then
        v_ts := timestamptz 'epoch' + (split_part(v_ctxt, '_', 1) || ' microseconds')::interval; v_vid := split_part(v_ctxt, '_', 2)::bigint;
      elsif v_ctxt is not null then raise exception 'cursor';
      else
        v_ts := coalesce(nullif(p_q ->> 'posted_since', '')::timestamptz, timestamptz 'epoch'); v_vid := 0;
      end if;
      if v_st not in ('posted', 'draft', 'cancelled', 'any') then raise exception 'status'; end if;
      if v_id is not null then
        select to_jsonb(r) into v_d from (
          select v.id, v.kind, v.number, v.date, v.due_date, v.status, v.party_id, p.name as party_name, v.amount, v.subtotal, v.tax_total, v.total, v.reference, v.narration,
                 v.cash_account_id, v.original_id, v.source_product, v.source_ref, v.created_at, v.posted_at, v.cancelled_at,
                 (select jsonb_agg(jsonb_build_object('line_no', i.line_no, 'description', i.description, 'account_id', i.account_id, 'qty', i.qty, 'rate', i.rate, 'tax_rate', i.tax_rate, 'amount', i.amount) order by i.line_no) from fin.voucher_item i where i.voucher_id = v.id) as items,
                 (select jsonb_agg(jsonb_build_object('line_no', j.line_no, 'account_id', j.account_id, 'party_id', j.party_id, 'debit', j.debit, 'credit', j.credit, 'memo', j.memo) order by j.line_no) from fin.journal_line j where j.voucher_id = v.id) as journal_lines,
                 (select jsonb_agg(jsonb_build_object('invoice_id', al.against_id, 'amount', al.amount) order by al.id) from fin.allocation al where al.voucher_id = v.id) as allocations,
                 (select jsonb_agg(jsonb_build_object('account_id', g.account_id, 'account_code', a.code, 'account_name', a.name, 'tally_group', a.tally_group, 'root_type', a.root_type, 'party_id', g.party_id, 'party_name', gp.name,
                                                      'debit', g.debit, 'credit', g.credit, 'narration', g.narration, 'is_reversal', g.is_reversal) order by g.id)
                    from fin.gl_entry g join fin.account a on a.id = g.account_id left join fin.party gp on gp.id = g.party_id where g.voucher_id = v.id) as lines
            from fin.voucher v left join fin.party p on p.id = v.party_id
           where v.org_id = k.org_id and v.id = v_id and (v_p1 = 'vouchers' or v.kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note'))) r;
        v_res := case when v_d is null then fin._api_err(404, 'not_found', 'Not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        select coalesce(jsonb_agg(to_jsonb(r) order by r._k, r.id), '[]') into v_rows from (
          select v.id, v.kind, v.number, v.date, v.due_date, v.status, v.party_id, p.name as party_name, v.amount, v.subtotal, v.tax_total, v.total, v.reference, v.narration,
                 v.cash_account_id, v.original_id, v.source_product, v.source_ref, v.created_at, v.posted_at, v.cancelled_at,
                 case when v_p1 = 'invoices' and v.status = 'posted' then
                   greatest(coalesce(v.total, 0) - coalesce((select sum(al.amount) from fin.allocation al join fin.voucher rv on rv.id = al.voucher_id and rv.status = 'posted' where al.against_id = v.id), 0), 0) end as outstanding,
                 floor(extract(epoch from coalesce(v.posted_at, v.created_at)) * 1000000)::bigint as _k,
                 case when v_lines then (select jsonb_agg(jsonb_build_object('account_id', g.account_id, 'account_code', a.code, 'account_name', a.name, 'tally_group', a.tally_group, 'root_type', a.root_type,
                        'party_id', g.party_id, 'party_name', gp.name, 'debit', g.debit, 'credit', g.credit, 'narration', g.narration, 'is_reversal', g.is_reversal) order by g.id)
                    from fin.gl_entry g join fin.account a on a.id = g.account_id left join fin.party gp on gp.id = g.party_id where g.voucher_id = v.id) end as lines
            from fin.voucher v left join fin.party p on p.id = v.party_id
           where v.org_id = k.org_id and (v_st = 'any' or v.status = v_st)
             and (v_p1 = 'vouchers' or v.kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note'))
             and (p_q ->> 'kind' is null or v.kind = p_q ->> 'kind')
             and (v_party is null or v.party_id = v_party)
             and (v_from is null or v.date >= v_from) and (v_to is null or v.date <= v_to)
             and coalesce(v.posted_at, v.created_at) < clock_timestamp() - interval '2 seconds'   -- a voucher still being written is served on the next call
             and (coalesce(v.posted_at, v.created_at), v.id) > (v_ts, v_vid)
           order by coalesce(v.posted_at, v.created_at), v.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', fin._api_vpage(v_rows, v_lim));
      end if;

    elsif v_p1 = 'fees' and v_p2 = 'demands' then
      if v_ctxt ~ '_' then raise exception 'cursor'; end if;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select d.id, d.payer_id, py.name as payer_name, py.admission_no, py.class_key, d.kind, d.label, d.instalment_no, d.demand_date, d.due_date, d.gross, d.concession, d.waived, d.paid, d.net, d.status, d.created_at
          from fin.fee_demand d join fin.payer py on py.id = d.payer_id
         where d.org_id = k.org_id and d.id > v_cur and (v_payer is null or d.payer_id = v_payer)
           and (p_q ->> 'status' is null or d.status = p_q ->> 'status')
           and (v_from is null or d.due_date >= v_from) and (v_to is null or d.due_date <= v_to)
         order by d.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', fin._api_page(v_rows, v_lim));

    elsif v_p1 = 'fees' and v_p2 = 'receipts' then
      if v_ctxt ~ '_' then raise exception 'cursor'; end if;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select fr.id, fr.number, fr.payer_id, py.name as payer_name, py.admission_no, fr.receipt_date, fr.amount, fr.mode, fr.reference, fr.allocated, fr.advance, fr.status, fr.voucher_id, fr.created_at
          from fin.fee_receipt fr join fin.payer py on py.id = fr.payer_id
         where fr.org_id = k.org_id and fr.id > v_cur and (v_payer is null or fr.payer_id = v_payer)
           and (p_q ->> 'status' is null or fr.status = p_q ->> 'status')
           and (v_from is null or fr.receipt_date >= v_from) and (v_to is null or fr.receipt_date <= v_to)
         order by fr.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', fin._api_page(v_rows, v_lim));

    elsif v_p1 = 'fees' and v_p2 = 'payers' then
      if v_ctxt ~ '_' then raise exception 'cursor'; end if;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select py.id, py.name, py.admission_no, py.class_key, py.section, py.category, py.guardian_name, py.status, py.created_at
          from fin.payer py where py.org_id = k.org_id and py.id > v_cur and (p_q ->> 'status' is null or py.status = p_q ->> 'status')
         order by py.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', fin._api_page(v_rows, v_lim));

    elsif v_p1 = 'reports' and v_p2 = 'trial-balance' then
      v_from := coalesce(v_from, make_date(case when extract(month from v_as) >= 4 then extract(year from v_as)::int else extract(year from v_as)::int - 1 end, 4, 1));
      v_to := coalesce(v_to, v_as);
      select coalesce(jsonb_agg(to_jsonb(r) order by r.code), '[]') into v_rows from (
        select a.id as account_id, a.code, a.name, a.root_type, a.account_type,
               coalesce(sum(g.debit - g.credit) filter (where g.date < v_from and (a.root_type in ('asset', 'liability', 'equity') or (g.date >= make_date(case when extract(month from v_from) >= 4 then extract(year from v_from)::int else extract(year from v_from)::int - 1 end, 4, 1) and not g.is_closing))), 0) as opening,
               coalesce(sum(g.debit) filter (where g.date between v_from and v_to and (a.root_type in ('asset', 'liability', 'equity') or not g.is_closing)), 0) as debit,
               coalesce(sum(g.credit) filter (where g.date between v_from and v_to and (a.root_type in ('asset', 'liability', 'equity') or not g.is_closing)), 0) as credit,
               coalesce(sum(g.debit - g.credit) filter (where g.date <= v_to and (a.root_type in ('asset', 'liability', 'equity') or (g.date >= make_date(case when extract(month from v_from) >= 4 then extract(year from v_from)::int else extract(year from v_from)::int - 1 end, 4, 1) and not g.is_closing))), 0) as closing
          from fin.account a left join fin.gl_entry g on g.account_id = a.id and g.org_id = k.org_id
         where a.org_id = k.org_id and not a.is_group group by a.id order by a.code limit 3000) r;
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('from', v_from, 'to', v_to, 'data', v_rows));

    elsif v_p1 = 'reports' and v_p2 = 'profit-and-loss' then
      v_to := coalesce(v_to, v_as);
      v_from := coalesce(v_from, make_date(case when extract(month from v_to) >= 4 then extract(year from v_to)::int else extract(year from v_to)::int - 1 end, 4, 1));
      select coalesce(jsonb_agg(to_jsonb(r) order by r.root_type desc, r.code), '[]') into v_rows from (
        select a.id as account_id, a.code, a.name, a.root_type,
               case when a.root_type = 'income' then sum(g.credit - g.debit) else sum(g.debit - g.credit) end as amount
          from fin.gl_entry g join fin.account a on a.id = g.account_id
         where g.org_id = k.org_id and a.root_type in ('income', 'expense') and g.date between v_from and v_to and not g.is_closing
         group by a.id, a.code, a.name, a.root_type having sum(g.credit - g.debit) <> 0 limit 3000) r;
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('from', v_from, 'to', v_to, 'data', v_rows,
        'total_income', coalesce((select sum((x ->> 'amount')::numeric) from jsonb_array_elements(v_rows) x where x ->> 'root_type' = 'income'), 0),
        'total_expense', coalesce((select sum((x ->> 'amount')::numeric) from jsonb_array_elements(v_rows) x where x ->> 'root_type' = 'expense'), 0),
        'net_surplus', coalesce((select sum(case when x ->> 'root_type' = 'income' then (x ->> 'amount')::numeric else -(x ->> 'amount')::numeric end) from jsonb_array_elements(v_rows) x), 0)));

    elsif v_p1 = 'reports' and v_p2 = 'balance-sheet' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.sort, r.code), '[]') into v_rows from (
        select case a.root_type when 'asset' then 'Assets' when 'liability' then 'Liabilities' else 'Equity' end as section,
               case a.root_type when 'asset' then 10 when 'liability' then 20 else 30 end as sort,
               a.id as account_id, a.code, a.name,
               case when a.root_type = 'asset' then sum(g.debit - g.credit) else sum(g.credit - g.debit) end as amount
          from fin.gl_entry g join fin.account a on a.id = g.account_id
         where g.org_id = k.org_id and a.root_type in ('asset', 'liability', 'equity') and g.date <= v_as
         group by a.id, a.code, a.name, a.root_type having sum(g.debit - g.credit) <> 0 limit 3000) r;
      -- profit and loss not yet closed into equity (zero once the year is closed)
      select -coalesce(sum(g.debit - g.credit), 0) into v_tmp from fin.gl_entry g join fin.account a on a.id = g.account_id
       where g.org_id = k.org_id and a.root_type in ('income', 'expense') and g.date <= v_as;
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('as_on', v_as, 'data', v_rows, 'unclosed_profit', v_tmp,
        'total_assets', coalesce((select sum((x ->> 'amount')::numeric) from jsonb_array_elements(v_rows) x where x ->> 'section' = 'Assets'), 0),
        'total_liabilities_and_equity', coalesce((select sum((x ->> 'amount')::numeric) from jsonb_array_elements(v_rows) x where x ->> 'section' <> 'Assets'), 0) + v_tmp));

    elsif v_p1 = 'bank' and v_p2 = 'accounts' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select b.id, b.label, b.bank_name, case when b.bank_account_no is null then null else '••••' || right(b.bank_account_no, 4) end as account_no_last4, b.branch,
               b.opening_balance, b.opening_date, b.active, b.account_id
          from fin.bank_account b where b.org_id = k.org_id and b.id > v_cur order by b.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', fin._api_page(v_rows, v_lim));

    elsif v_p1 = 'bank' and v_p2 = 'statement-lines' then
      if v_ctxt ~ '_' then raise exception 'cursor'; end if;
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select l.id, l.bank_account_id, l.import_id, l.txn_date, l.value_date, l.description, l.reference, l.debit, l.credit, l.balance, l.status, l.voucher_id
          from fin.bank_statement_line l
         where l.org_id = k.org_id and l.id > v_cur and (v_bank is null or l.bank_account_id = v_bank)
           and (p_q ->> 'status' is null or l.status = p_q ->> 'status')
           and (v_from is null or l.txn_date >= v_from) and (v_to is null or l.txn_date <= v_to)
         order by l.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', fin._api_page(v_rows, v_lim));

    -- ================================================================== writes (drafts and parties only)
    elsif v_p1 = 'parties' and p_method = 'POST' and v_p2 = '' then
      if p_body is null or jsonb_typeof(p_body) <> 'object' then v_res := fin._api_err(400, 'bad_body', 'Send a JSON object');
      else
        perform set_config('fin.system', '1', true);
        insert into fin.party (org_id, kind, name, gstin, state_code, email, phone, address)
        values (k.org_id, coalesce(nullif(p_body ->> 'kind', ''), 'customer'), btrim(p_body ->> 'name'), nullif(upper(btrim(p_body ->> 'gstin')), ''), nullif(p_body ->> 'state_code', ''),
                nullif(lower(btrim(p_body ->> 'email')), ''), nullif(btrim(p_body ->> 'phone'), ''), nullif(btrim(p_body ->> 'address'), '')) returning id into v_id;
        perform set_config('fin.system', '', true);
        v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id)));
      end if;

    elsif v_p1 = 'parties' and p_method = 'PATCH' then
      if v_id is null or p_body is null or jsonb_typeof(p_body) <> 'object' then v_res := fin._api_err(400, 'bad_request', 'Use PATCH /parties/{id} with a JSON object');
      else
        perform set_config('fin.system', '1', true);
        update fin.party p set kind = coalesce(nullif(p_body ->> 'kind', ''), p.kind), name = coalesce(nullif(btrim(p_body ->> 'name'), ''), p.name),
               gstin = case when p_body ? 'gstin' then nullif(upper(btrim(p_body ->> 'gstin')), '') else p.gstin end,
               state_code = case when p_body ? 'state_code' then nullif(p_body ->> 'state_code', '') else p.state_code end,
               email = case when p_body ? 'email' then nullif(lower(btrim(p_body ->> 'email')), '') else p.email end,
               phone = case when p_body ? 'phone' then nullif(btrim(p_body ->> 'phone'), '') else p.phone end,
               address = case when p_body ? 'address' then nullif(btrim(p_body ->> 'address'), '') else p.address end,
               active = coalesce((p_body ->> 'active')::boolean, p.active)
         where p.org_id = k.org_id and p.id = v_id;
        get diagnostics v_n = row_count;
        perform set_config('fin.system', '', true);
        v_res := case when v_n > 0 then jsonb_build_object('status', 200, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id))) else fin._api_err(404, 'not_found', 'Party not found') end;
      end if;

    elsif v_p1 = 'invoices' and p_method = 'POST' then
      if p_body is null or jsonb_typeof(p_body) <> 'object' then v_res := fin._api_err(400, 'bad_body', 'Send a JSON object');
      elsif coalesce(p_body ->> 'type', 'sales') not in ('sales', 'purchase') then v_res := fin._api_err(422, 'bad_type', 'type is sales or purchase');
      else v_res := fin._api_draft(k.org_id, case coalesce(p_body ->> 'type', 'sales') when 'sales' then 'sales_invoice' else 'purchase_bill' end, p_body); end if;

    elsif v_p1 = 'receipts' and p_method = 'POST' then
      if p_body is null or jsonb_typeof(p_body) <> 'object' then v_res := fin._api_err(400, 'bad_body', 'Send a JSON object');
      else v_res := fin._api_draft(k.org_id, 'receipt', p_body); end if;

    elsif v_p1 = 'vouchers' and p_method = 'POST' then
      if p_body is null or jsonb_typeof(p_body) <> 'object' then v_res := fin._api_err(400, 'bad_body', 'Send a JSON object');
      elsif coalesce(p_body ->> 'kind', '') not in ('journal', 'payment') then v_res := fin._api_err(422, 'bad_kind', 'kind is journal or payment (use /invoices and /receipts for those)');
      else v_res := fin._api_draft(k.org_id, p_body ->> 'kind', p_body); end if;
    end if;
    if v_res is null then v_res := fin._api_err(404, 'not_found', 'No such endpoint'); end if;
    v_cnt := case when v_res -> 'body' ? 'data' and jsonb_typeof(v_res -> 'body' -> 'data') = 'array' then jsonb_array_length(v_res -> 'body' -> 'data') end;
  exception when others then
    perform set_config('fin.system', '', true);
    v_res := case when sqlerrm = 'cursor' or sqlerrm = 'status' then fin._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, status)')
                  when sqlstate in ('22P02', '22007', '22008', '22003', '23502', '23514', '23505', '23503', 'P0001') then fin._api_err(422, 'refused', left(sqlerrm, 300))
                  else fin._api_err(500, 'server_error', 'The request could not be completed') end;
  end;

  -- ---- log (one line per call) and keep the answer for the Idempotency-Key
  v_status := (v_res ->> 'status')::int;
  insert into fin.audit_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua, detail)
  values (k.org_id, 'API key: ' || k.name, case when v_status >= 400 then 'refused' else v_kind end, case when v_status >= 400 then 'api_failed' else v_act end, v_entity,
          coalesce(v_id::text, v_res -> 'body' -> 'data' ->> 'id'),
          left(k.name || ' ' || p_method || ' /' || array_to_string(p_path, '/'), 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api',
          case when v_cnt is not null then jsonb_build_object('rows', v_cnt, 'status', v_status) else jsonb_build_object('status', v_status) end);
  if v_write and p_idem is not null and v_status < 500 and v_status <> 429 then
    insert into fin.api_idem (key_id, idem, req_hash, status, body) values (k.id, p_idem, v_rh, v_status, v_res -> 'body') on conflict do nothing;
  end if;
  return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
end $$;

revoke all on function fin.api_call(text, text, text, text[], jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function fin.api_call(text, text, text, text[], jsonb, jsonb, text) to service_role;
revoke all on function fin.api_key_create(uuid, text, text[], text[], timestamptz, integer), fin.api_key_revoke(uuid, bigint),
  fin.webhook_endpoint_add(uuid, text, text[], text), fin.webhook_endpoint_update(uuid, bigint, text[], boolean), fin.webhook_endpoint_rotate(uuid, bigint),
  fin.webhook_endpoint_remove(uuid, bigint), fin.webhook_test(uuid, bigint), fin.webhook_redeliver(uuid, bigint), fin.webhook_sweep(uuid) from public, anon;
grant execute on function fin.api_key_create(uuid, text, text[], text[], timestamptz, integer), fin.api_key_revoke(uuid, bigint),
  fin.webhook_endpoint_add(uuid, text, text[], text), fin.webhook_endpoint_update(uuid, bigint, text[], boolean), fin.webhook_endpoint_rotate(uuid, bigint),
  fin.webhook_endpoint_remove(uuid, bigint), fin.webhook_test(uuid, bigint), fin.webhook_redeliver(uuid, bigint), fin.webhook_sweep(uuid) to authenticated, service_role;
revoke all on function fin._api_draft(uuid, text, jsonb), fin._api_head(uuid, text), fin.webhook_emit(uuid, text, jsonb), fin._webhook_wanted(uuid, text),
  fin._wh_voucher_data(fin.voucher), fin._wh_voucher_post(fin.voucher),
  fin.wh_trg_voucher_ins(), fin.wh_trg_voucher_upd(), fin.wh_trg_demand(), fin.wh_trg_fee_receipt(), fin.wh_trg_approval_ins(), fin.wh_trg_approval_upd(), fin.wh_trg_bank_import()
  from public, anon, authenticated;
grant execute on function fin._api_draft(uuid, text, jsonb) to service_role;

-- ------------------------------------------------------------------ schedules
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('fin-webhook-dispatch', 'fin-webhook-purge');
  perform cron.schedule('fin-webhook-dispatch', '* * * * *', 'select fin.webhook_dispatch(null)');
  perform cron.schedule('fin-webhook-purge', '25 21 * * *',
    $q$delete from fin.webhook_delivery where created_at < now() - interval '30 days' and status in ('delivered', 'dead'); delete from fin.api_idem where created_at < now() - interval '24 hours'$q$);
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
