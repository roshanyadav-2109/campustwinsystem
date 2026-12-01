-- 0356: Eternity Desk open API, webhooks, ticket import and data export (package E; pattern of Finance 0344 and HR 0312).
--   desk.api_key / api_key_use / api_idem   keys per organisation (stored only as a SHA-256 hash), scopes, optional IP allow-list, expiry, own rate limit
--   desk.api_call                           the ONE call each /api/v1 request makes (service role only): checks key, IP, scope, rate limit, does the work, logs it
--   desk.webhook_endpoint / webhook_delivery  customer HTTPS endpoints (signing secret in Vault); outbox + delivery log in one table, retries with backoff
--   desk.webhook_dispatch                   sends due deliveries with pg_net, settles the answers; every minute by pg_cron and by "Run now" on the page
--   desk.import_batch / import_row + import_stage, import_summary, import_commit, import_cancel   staged CSV/JSON ticket import (uses package B's desk.import_ticket)
--   desk.export_begin / export_table        full data export for the owner or a desk admin (confidential cases are never included)
-- Scopes: tickets:read, requesters:read, tickets:write (CREATE only, never a confidential type), articles:read.
-- Events: ticket.created, ticket.status_changed, ticket.breached, csat.received. A confidential case's events carry id, reference and type only.
-- Signature: X-Eternity-Signature: v1=hex(HMAC_SHA256(secret, timestamp + "." + raw body)), X-Eternity-Timestamp (unix seconds); each retry is signed afresh.
-- Bulk imports (desk.import_bulk = on) send no webhooks; other packages' triggers that mail requesters should also skip when it is on.
-- Needs 0346, 0347, 0349 and 0351. Idempotent.
begin;

create extension if not exists pg_net;

-- ------------------------------------------------------------------ tables
create table if not exists desk.api_key (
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
create index if not exists desk_api_key_org on desk.api_key (org_id);

create table if not exists desk.api_key_use (
  key_id       bigint primary key references desk.api_key(id) on delete cascade,
  org_id       uuid not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);

create table if not exists desk.api_idem (
  key_id     bigint not null references desk.api_key(id) on delete cascade,
  idem       text not null check (char_length(idem) between 1 and 80),
  req_hash   text not null,
  status     integer not null,
  body       jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem)
);
create index if not exists desk_api_idem_old on desk.api_idem (created_at);

create table if not exists desk.webhook_endpoint (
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
create index if not exists desk_webhook_endpoint_org on desk.webhook_endpoint (org_id) where active;

create table if not exists desk.webhook_delivery (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  endpoint_id     bigint not null references desk.webhook_endpoint(id) on delete cascade,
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
create index if not exists desk_webhook_delivery_due on desk.webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists desk_webhook_delivery_org on desk.webhook_delivery (org_id, id desc);

alter table desk.api_key enable row level security;
alter table desk.api_key_use enable row level security;
alter table desk.api_idem enable row level security;
alter table desk.webhook_endpoint enable row level security;
alter table desk.webhook_delivery enable row level security;
drop policy if exists api_key_read on desk.api_key;
create policy api_key_read on desk.api_key for select to authenticated using (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'));
drop policy if exists api_key_use_read on desk.api_key_use;
create policy api_key_use_read on desk.api_key_use for select to authenticated using (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'));
drop policy if exists webhook_endpoint_read on desk.webhook_endpoint;
create policy webhook_endpoint_read on desk.webhook_endpoint for select to authenticated using (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'));
drop policy if exists webhook_delivery_read on desk.webhook_delivery;
create policy webhook_delivery_read on desk.webhook_delivery for select to authenticated using (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'));

revoke all on desk.api_key, desk.api_key_use, desk.api_idem, desk.webhook_endpoint, desk.webhook_delivery from public, anon, authenticated;
grant select (id, org_id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, rate_limit, created_by, created_at) on desk.api_key to authenticated;
grant select on desk.api_key_use to authenticated;
grant select (id, org_id, url, description, events, secret_hint, active, fail_streak, disabled_reason, disabled_at, created_at) on desk.webhook_endpoint to authenticated;
grant select (id, org_id, endpoint_id, event_id, event, status, attempts, next_attempt_at, http_status, last_error, created_at, delivered_at) on desk.webhook_delivery to authenticated;
grant select, insert, update, delete on desk.api_key, desk.api_key_use, desk.api_idem, desk.webhook_endpoint, desk.webhook_delivery to service_role;
grant usage, select on all sequences in schema desk to service_role;

-- ------------------------------------------------------------------ helpers
create or replace function desk._api_scopes() returns text[] language sql immutable as $$
  select array['tickets:read', 'requesters:read', 'tickets:write', 'articles:read']
$$;
create or replace function desk._webhook_events() returns text[] language sql immutable as $$
  select array['ticket.created', 'ticket.status_changed', 'ticket.breached', 'csat.received']
$$;

-- Only public HTTPS addresses with a host name (no IP numbers, localhost, internal names, user names or odd ports).
create or replace function desk._webhook_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 500
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s#]*)?$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '^[0-9.]+$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)'
$$;

-- Cuts one extra row off a list (fetched limit + 1) and names the cursor (the id of the last row kept).
create or replace function desk._api_page(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then (p_rows -> (p_lim - 1)) ->> 'id' end)
$$;

-- Voucher lists walk posting order: the cursor is "<posted-or-created microseconds>_<id>" (from the hidden _k column).
create or replace function desk._api_vpage(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x - '_k' order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then ((p_rows -> (p_lim - 1)) ->> '_k') || '_' || ((p_rows -> (p_lim - 1)) ->> 'id') end)
$$;

create or replace function desk._api_err(p_status integer, p_code text, p_msg text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status', p_status, 'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_msg)))
$$;

create or replace function desk._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(desk.has_role(p_org, 'owner'), false) or coalesce(desk.has_role(p_org, 'desk_admin'), false)) then
    raise exception 'Only an owner or desk admin can %', p_what; end if;
end $$;

-- ------------------------------------------------------------------ keys: create / revoke
create or replace function desk.api_key_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_expires timestamptz, p_rate integer default 300)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text := 'edk_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ips cidr[]; v_sc text[];
begin
  perform desk._api_head(p_org, 'create API keys');
  v_key := left(v_key, 52);                                   -- edk_ + 48 hex
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (desk._api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 300) not between 10 and 3000 then raise exception 'The rate limit is 10 to 3000 calls a minute'; end if;
  if (select count(*) from desk.api_key k where k.org_id = p_org and k.revoked_at is null) >= 20 then raise exception 'At most 20 active keys; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into desk.api_key (org_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, rate_limit)
  values (p_org, btrim(p_name), encode(sha256(convert_to(v_key, 'utf8')), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, coalesce(p_rate, 300)) returning id into v_id;
  perform set_config('desk.quiet', 'on', true);
  insert into desk.api_key_use (key_id, org_id) values (v_id, p_org);
  perform set_config('desk.quiet', '', true);
  perform desk._log(p_org, 'change', 'api_key_created', 'api_key', v_id::text, btrim(p_name), null, null, null, jsonb_build_object('scopes', v_sc));
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function desk.api_key_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform desk._api_head(p_org, 'revoke API keys');
  update desk.api_key set revoked_at = now() where org_id = p_org and id = p_id and revoked_at is null returning name into v_name;
  if v_name is null then raise exception 'Key not found or already revoked'; end if;
  perform desk._log(p_org, 'change', 'api_key_revoked', 'api_key', p_id::text, v_name, null, null, null, null);
end $$;

-- ------------------------------------------------------------------ webhooks: endpoints
create or replace function desk.webhook_endpoint_add(p_org uuid, p_url text, p_events text[], p_desc text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ev text[]; v_sid uuid;
begin
  perform desk._api_head(p_org, 'manage webhooks');
  if not desk._webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (desk._webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from desk.webhook_endpoint w where w.org_id = p_org) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'deskwh:' || p_org || ':' || gen_random_uuid(), 'Eternity Desk webhook signing secret');
  insert into desk.webhook_endpoint (org_id, url, description, events, secret_id, secret_hint)
  values (p_org, btrim(p_url), nullif(btrim(p_desc), ''), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  perform desk._log(p_org, 'change', 'webhook_added', 'webhook_endpoint', v_id::text, btrim(p_url), null, null, null, jsonb_build_object('events', v_ev));
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function desk.webhook_endpoint_update(p_org uuid, p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev text[]; v_url text;
begin
  perform desk._api_head(p_org, 'manage webhooks');
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (desk._webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update desk.webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.org_id = p_org and w.id = p_id returning w.url into v_url;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform desk._log(p_org, 'change', 'webhook_changed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

create or replace function desk.webhook_endpoint_rotate(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_sid uuid; v_url text;
begin
  perform desk._api_head(p_org, 'manage webhooks');
  select w.secret_id, w.url into v_sid, v_url from desk.webhook_endpoint w where w.org_id = p_org and w.id = p_id;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update desk.webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  perform desk._log(p_org, 'change', 'webhook_secret_renewed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
  return v_sec;
end $$;

create or replace function desk.webhook_endpoint_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_sid uuid;
begin
  perform desk._api_head(p_org, 'manage webhooks');
  delete from desk.webhook_endpoint where org_id = p_org and id = p_id returning url, secret_id into v_url, v_sid;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'deskwh:' || p_org || ':%'; end if;
  perform desk._log(p_org, 'change', 'webhook_removed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

-- ------------------------------------------------------------------ events: queue
create or replace function desk.webhook_emit(p_org uuid, p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_q text := current_setting('desk.quiet', true);
begin
  perform set_config('desk.quiet', 'on', true);
  insert into desk.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, p_event,
         jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'org_id', p_org, 'data', p_data)
    from desk.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events);
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
end $$;

create or replace function desk._webhook_wanted(p_org uuid, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from desk.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events))
$$;

create or replace function desk.webhook_test(p_org uuid, p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  perform desk._api_head(p_org, 'manage webhooks');
  perform set_config('desk.quiet', 'on', true);
  insert into desk.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(), 'org_id', p_org,
         'data', jsonb_build_object('message', 'This is a test event from Eternity Desk.'))
    from desk.webhook_endpoint w where w.org_id = p_org and w.id = p_id returning id into v_d;
  perform set_config('desk.quiet', '', true);
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform desk.webhook_dispatch(p_org);
  return v_d;
end $$;

-- Sends a failed or dead delivery again.
create or replace function desk.webhook_redeliver(p_org uuid, p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform desk._api_head(p_org, 'manage webhooks');
  update desk.webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where org_id = p_org and id = p_delivery and status = 'dead'
     and exists (select 1 from desk.webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform desk.webhook_dispatch(p_org);
end $$;

-- ------------------------------------------------------------------ delivery (pg_net + pg_cron)
-- Settles answers of sent requests, then sends due ones. p_org null = every organisation (cron).
create or replace function desk.webhook_dispatch(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_q text := current_setting('desk.quiet', true); dl record; v_ts bigint := extract(epoch from now())::bigint; v_body text; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  perform set_config('desk.quiet', 'on', true);
  -- 1. settle: a 2xx answer delivers; anything else (or no answer within 10 minutes) retries with growing delay, dead after 8 tries
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg,
           coalesce(r.status_code between 200 and 299, false) as ok
      from desk.webhook_delivery d
      left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_org is null or d.org_id = p_org) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update desk.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end,
      http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update desk.webhook_endpoint w set
    fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x
  where w.id = x.endpoint_id;
  -- an address that keeps failing is switched off; what was waiting for it is marked failed (can be sent again after switching on)
  with off as (
    update desk.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_org is null or w.org_id = p_org) returning w.id)
  update desk.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);

  -- 2. send what is due
  for dl in
    select q.id, q.event, q.event_id, q.payload, q.attempts, w.url, w.secret_id
      from desk.webhook_delivery q join desk.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_org is null or q.org_id = p_org)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then
      update desk.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id;
      continue;
    end if;
    v_body := dl.payload::text;                       -- pg_net sends exactly this text
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || v_body, v_sec, 'sha256'), 'hex');
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'EternityDesk-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update desk.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
  return v_n;
end $$;
revoke all on function desk.webhook_dispatch(uuid) from public, anon, authenticated;
grant execute on function desk.webhook_dispatch(uuid) to service_role;

-- "Run now" on the Developer page.
create or replace function desk.webhook_sweep(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform desk._api_head(p_org, 'manage webhooks');
  return desk.webhook_dispatch(p_org);
end $$;

-- Counters and queues written by the system (not by people) stay writable in every plan state, and are not audited row by row.
drop trigger if exists write_guard on desk.api_key_use;
drop trigger if exists write_guard on desk.api_idem;
drop trigger if exists write_guard on desk.webhook_delivery;
drop trigger if exists write_guard on desk.article_stat;
drop trigger if exists write_guard on desk.article_vote;

-- Counters and queues written by the system (not by people) stay writable in every plan state, and are not audited row by row.
drop trigger if exists write_guard on desk.api_key_use;
drop trigger if exists write_guard on desk.api_idem;
drop trigger if exists write_guard on desk.webhook_delivery;
drop trigger if exists write_guard on desk.article_stat;
drop trigger if exists write_guard on desk.article_vote;

-- Counters and queues written by the system (not by people) stay writable in every plan state, and are not audited row by row.
drop trigger if exists write_guard on desk.api_key_use;
drop trigger if exists write_guard on desk.api_idem;
drop trigger if exists write_guard on desk.webhook_delivery;
drop trigger if exists write_guard on desk.article_stat;
drop trigger if exists write_guard on desk.article_vote;

-- Counters and queues written by the system (not by people) stay writable in every plan state, and are not audited row by row.
drop trigger if exists write_guard on desk.api_key_use;
drop trigger if exists write_guard on desk.api_idem;
drop trigger if exists write_guard on desk.webhook_delivery;
drop trigger if exists write_guard on desk.article_stat;
drop trigger if exists write_guard on desk.article_vote;

-- Counters and queues written by the system (not by people) stay writable in every plan state, and are not audited row by row.
drop trigger if exists write_guard on desk.api_key_use;
drop trigger if exists write_guard on desk.api_idem;
drop trigger if exists write_guard on desk.webhook_delivery;
drop trigger if exists write_guard on desk.article_stat;
drop trigger if exists write_guard on desk.article_vote;

-- ------------------------------------------------------------------ events: tickets and satisfaction ratings (never fail the real write)
-- What a message may carry. A confidential case: id, reference, type, never subject, text, people, status or score.
create or replace function desk._wh_ticket(t desk.ticket) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when t.confidential
    then jsonb_build_object('id', t.id, 'ref', t.ref, 'type_id', t.type_id, 'type', ty.name, 'confidential', true)
    else jsonb_build_object('id', t.id, 'ref', t.ref, 'subject', t.subject, 'kind', t.kind, 'type_id', t.type_id, 'type', ty.name, 'status', t.status,
           'priority', t.priority, 'source', t.source, 'source_product', t.source_product, 'source_ref', t.source_ref, 'created_at', t.created_at, 'confidential', false) end
    from (select 1) x left join desk.ticket_type ty on ty.org_id = t.org_id and ty.id = t.type_id
$$;

create or replace function desk._wh_bulk() returns boolean language sql stable as $$ select coalesce(current_setting('desk.import_bulk', true), '') = 'on' $$;

create or replace function desk.wh_trg_ticket_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r desk.ticket;
begin
  begin
    if not desk._wh_bulk() then
      for r in select n.* from new_rows n loop
        if desk._webhook_wanted(r.org_id, 'ticket.created') then perform desk.webhook_emit(r.org_id, 'ticket.created', jsonb_build_object('ticket', desk._wh_ticket(r))); end if;
      end loop;
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;

create or replace function desk.wh_trg_ticket_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; t desk.ticket;
begin
  begin
    if not desk._wh_bulk() then
      for r in select n.id, o.status as old_status, n.status as new_status,
                      (n.respond_breached_at is not null and o.respond_breached_at is null) as resp,
                      (n.resolve_breached_at is not null and o.resolve_breached_at is null) as res
                 from new_rows n join old_rows o on o.id = n.id
                where n.status is distinct from o.status
                   or (n.respond_breached_at is not null and o.respond_breached_at is null)
                   or (n.resolve_breached_at is not null and o.resolve_breached_at is null) loop
        select * into t from desk.ticket x where x.id = r.id;
        if r.new_status is distinct from r.old_status and desk._webhook_wanted(t.org_id, 'ticket.status_changed') then
          perform desk.webhook_emit(t.org_id, 'ticket.status_changed',
            jsonb_build_object('ticket', desk._wh_ticket(t)) || case when t.confidential then '{}'::jsonb else jsonb_build_object('from', r.old_status, 'to', r.new_status) end);
        end if;
        if r.resp and desk._webhook_wanted(t.org_id, 'ticket.breached') then
          perform desk.webhook_emit(t.org_id, 'ticket.breached', jsonb_build_object('ticket', desk._wh_ticket(t), 'which', 'respond', 'breached_at', t.respond_breached_at));
        end if;
        if r.res and desk._webhook_wanted(t.org_id, 'ticket.breached') then
          perform desk.webhook_emit(t.org_id, 'ticket.breached', jsonb_build_object('ticket', desk._wh_ticket(t), 'which', 'resolve', 'breached_at', t.resolve_breached_at));
        end if;
      end loop;
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;

create or replace function desk.wh_trg_csat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; t desk.ticket;
begin
  begin
    for r in select n.* from new_rows n loop
      if desk._webhook_wanted(r.org_id, 'csat.received') then
        select * into t from desk.ticket x where x.id = r.ticket_id;
        perform desk.webhook_emit(r.org_id, 'csat.received', jsonb_build_object('ticket', desk._wh_ticket(t))
          || case when t.confidential then '{}'::jsonb else jsonb_build_object('score', r.score, 'comment', r.comment) end);
      end if;
    end loop;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;

drop trigger if exists zz_webhook_ins on desk.ticket;
create trigger zz_webhook_ins after insert on desk.ticket referencing new table as new_rows for each statement execute function desk.wh_trg_ticket_ins();
drop trigger if exists zz_webhook_upd on desk.ticket;
create trigger zz_webhook_upd after update on desk.ticket referencing old table as old_rows new table as new_rows for each statement execute function desk.wh_trg_ticket_upd();
drop trigger if exists zz_webhook on desk.csat;
create trigger zz_webhook after insert on desk.csat referencing new table as new_rows for each statement execute function desk.wh_trg_csat();

-- ------------------------------------------------------------------ the API call
create or replace function desk.api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k desk.api_key; u desk.api_key_use; v_res jsonb; v_lim integer; v_cur bigint := 0; v_ctxt text; v_since timestamptz; v_id bigint; v_slug text;
  v_act text; v_entity text; v_write boolean := p_method = 'POST'; v_scope text; v_rows jsonb; v_rh text; v_kind text := 'view';
  v_status integer := 200; v_prev text; v_cnt integer; v_limit integer; v_d jsonb; v_q0 text; v_req boolean; v_tq tsquery; v_n integer;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], '');
  ty desk.ticket_type; v_type bigint; v_kindt text; v_prio text; v_ext text; v_prod text; v_in jsonb; v_c jsonb; v_name text; v_ans jsonb;
begin
  if p_token is null or p_token !~ '^edk_[0-9a-f]{48}$' then return desk._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from desk.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return desk._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if not desk.subscribed(k.org_id) then return desk._api_err(403, 'not_subscribed', 'This organisation does not have an active Eternity Desk plan'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return desk._api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  v_limit := k.rate_limit; v_q0 := current_setting('desk.quiet', true);
  perform set_config('desk.quiet', 'on', true);
  insert into desk.api_key_use (key_id, org_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.org_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = desk.api_key_use.total + 1,
    win_count = case when desk.api_key_use.win_start is null or desk.api_key_use.win_start < now() - interval '1 minute' then 1 else desk.api_key_use.win_count + 1 end,
    win_start = case when desk.api_key_use.win_start is null or desk.api_key_use.win_start < now() - interval '1 minute' then now() else desk.api_key_use.win_start end
  returning * into u;
  perform set_config('desk.quiet', coalesce(v_q0, ''), true);
  if u.win_count > v_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', v_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || v_limit || ' a minute for this key')));
  end if;
  v_req := 'requesters:read' = any (k.scopes);

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    v_ctxt := nullif(p_q ->> 'cursor', '');
    if v_ctxt is not null and v_ctxt !~ '^[0-9]{1,18}$' then raise exception 'cursor'; end if;
    if v_ctxt is not null then v_cur := v_ctxt::bigint; end if;
    v_since := nullif(p_q ->> 'updated_since', '')::timestamptz;
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
    v_slug := case when v_p2 <> '' and v_id is null and lower(v_p2) ~ '^[a-z0-9][a-z0-9-]{0,78}$' then lower(v_p2) end;
  exception when others then return desk._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor or updated_since)'); end;

  -- ---- route to scope
  v_entity := 'api:' || v_p1;
  v_scope := case
    when cardinality(p_path) > 2 or cardinality(p_path) = 0 then null
    when v_p1 = 'whoami' and p_method = 'GET' and cardinality(p_path) = 1 then ''
    when v_p1 = 'ticket-types' and p_method = 'GET' and cardinality(p_path) = 1 then 'tickets:read'
    when v_p1 = 'tickets' and p_method = 'GET' then 'tickets:read'
    when v_p1 = 'tickets' and p_method = 'POST' and cardinality(p_path) = 1 then 'tickets:write'
    when v_p1 = 'articles' and p_method = 'GET' then 'articles:read'
    else null end;
  if v_scope is null then return desk._api_err(404, 'not_found', 'No such endpoint'); end if;

  v_act := case when v_write then 'api_write' else 'api_read' end;
  if v_write then v_kind := 'change'; end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then
    insert into desk.audit_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua)
    values (k.org_id, 'API key: ' || k.name, 'refused', 'api_refused', v_entity, null, left(k.name || ' needs ' || v_scope, 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    return desk._api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access');
  end if;
  if v_write and not desk.writable(k.org_id) then
    return desk._api_err(402, 'read_only', 'This organisation''s trial or plan has ended, so Eternity Desk is read-only');
  end if;

  -- ---- idempotency for writes
  if v_write and p_idem is not null then
    if char_length(p_idem) > 80 then return desk._api_err(400, 'bad_idempotency_key', 'Idempotency-Key is at most 80 characters'); end if;
    v_rh := encode(sha256(convert_to(p_method || ' ' || array_to_string(p_path, '/') || ' ' || coalesce(p_body::text, ''), 'utf8')), 'hex');
    select jsonb_build_object('status', i.status, 'body', i.body, 'replay', true), i.req_hash into v_res, v_prev from desk.api_idem i where i.key_id = k.id and i.idem = p_idem;
    if v_res is not null then
      if v_prev is distinct from v_rh then return desk._api_err(422, 'idempotency_conflict', 'This Idempotency-Key was already used with a different request'); end if;
      return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
    end if;
  end if;

  begin
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'organisation', (select o.name from core.organisation o where o.id = k.org_id)));

    elsif v_p1 = 'ticket-types' then
      select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
        select t.id, t.name, t.kind, t.description, t.audience from desk.ticket_type t
         where t.org_id = k.org_id and t.id > v_cur and t.active and t.public and not t.confidential order by t.id limit v_lim + 1) r;
      v_res := jsonb_build_object('status', 200, 'body', desk._api_page(v_rows, v_lim));

    elsif v_p1 = 'tickets' and p_method = 'GET' then
      if v_id is null and v_p2 <> '' then v_res := desk._api_err(404, 'not_found', 'Ticket not found');
      elsif v_id is not null then
        select to_jsonb(r) into v_d from (
          select t.id, t.ref, case when t.confidential then null else t.subject end as subject, case when t.confidential then null else t.description end as description,
                 case when t.confidential then null else t.kind end as kind, t.type_id, tp.name as type, case when t.confidential then null else t.priority end as priority, t.status,
                 case when t.confidential then null else t.source end as source, case when t.confidential then null else t.source_product end as source_product,
                 case when t.confidential then null else t.source_ref end as source_ref, case when t.confidential then null else t.answers end as answers,
                 t.created_at, t.updated_at, t.first_response_at, t.resolved_at, t.closed_at, t.confidential,
                 case when v_req and not t.confidential and not t.anonymous then jsonb_build_object('name', t.requester_name, 'email', t.requester_email, 'kind', t.requester_kind) end as requester,
                 case when t.confidential then null else (select jsonb_agg(jsonb_build_object('id', m.id, 'author_kind', m.author_kind, 'formal', m.formal, 'body', m.body, 'created_at', m.created_at) order by m.id)
                    from (select * from desk.message x where x.ticket_id = t.id and not x.internal order by x.id limit 200) m) end as messages
            from desk.ticket t left join desk.ticket_type tp on tp.org_id = t.org_id and tp.id = t.type_id
           where t.org_id = k.org_id and t.id = v_id) r;
        v_res := case when v_d is null then desk._api_err(404, 'not_found', 'Ticket not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        if coalesce(p_q ->> 'status', 'x') not in ('x', 'open', 'in_progress', 'waiting', 'on_hold', 'resolved', 'closed') then raise exception 'status'; end if;
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select t.id, t.ref, case when t.confidential then null else t.subject end as subject, case when t.confidential then null else t.kind end as kind, t.type_id, tp.name as type,
                 case when t.confidential then null else t.priority end as priority, t.status, case when t.confidential then null else t.source end as source,
                 case when t.confidential then null else t.source_product end as source_product, case when t.confidential then null else t.source_ref end as source_ref,
                 t.created_at, t.updated_at, t.resolved_at, t.confidential,
                 case when v_req and not t.confidential and not t.anonymous then jsonb_build_object('name', t.requester_name, 'email', t.requester_email, 'kind', t.requester_kind) end as requester
            from desk.ticket t left join desk.ticket_type tp on tp.org_id = t.org_id and tp.id = t.type_id
           where t.org_id = k.org_id and t.id > v_cur
             and (p_q ->> 'status' is null or t.status = p_q ->> 'status')
             and (p_q ->> 'type_id' is null or t.type_id = (p_q ->> 'type_id')::bigint)
             and (v_since is null or t.updated_at >= v_since)
             and (p_q ->> 'source_product' is null or (not t.confidential and t.source_product = p_q ->> 'source_product'))
             and (p_q ->> 'source_ref' is null or (not t.confidential and t.source_ref = p_q ->> 'source_ref'))
           order by t.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', desk._api_page(v_rows, v_lim));
      end if;

    elsif v_p1 = 'articles' then
      if coalesce(p_q ->> 'audience', 'public') not in ('public', 'requesters') then raise exception 'status'; end if;
      if v_p2 <> '' then
        select to_jsonb(r) into v_d from (
          select a.id, a.slug, a.title, a.body, a.audience, c.name as category, a.updated_at from desk.article a left join desk.category c on c.org_id = a.org_id and c.id = a.category_id
           where a.org_id = k.org_id and a.published and a.audience in ('public', 'requesters') and ((v_id is not null and a.id = v_id) or (v_id is null and a.slug = v_slug))) r;
        v_res := case when v_d is null then desk._api_err(404, 'not_found', 'Article not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        if nullif(btrim(p_q ->> 'q'), '') is not null then v_tq := websearch_to_tsquery('english', left(p_q ->> 'q', 100)); end if;
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select a.id, a.slug, a.title, a.audience, c.name as category, left(regexp_replace(a.body, '\s+', ' ', 'g'), 200) as excerpt, a.updated_at
            from desk.article a left join desk.category c on c.org_id = a.org_id and c.id = a.category_id
           where a.org_id = k.org_id and a.id > v_cur and a.published and a.audience in ('public', 'requesters')
             and (p_q ->> 'audience' is null or a.audience = p_q ->> 'audience') and (v_tq is null or a.search @@ v_tq)
           order by a.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', desk._api_page(v_rows, v_lim));
      end if;

    -- ================================================================== write: create a ticket
    elsif v_p1 = 'tickets' and p_method = 'POST' then
      if p_body is null or jsonb_typeof(p_body) <> 'object' then v_res := desk._api_err(400, 'bad_body', 'Send a JSON object');
      else
        v_type := nullif(p_body ->> 'type_id', '')::bigint;
        if v_type is not null then
          select * into ty from desk.ticket_type t where t.org_id = k.org_id and t.id = v_type;
          if ty.id is null or not ty.active or not ty.public or ty.confidential then
            v_res := desk._api_err(422, 'bad_type', 'type_id must be one of your public request types (GET /ticket-types). Confidential and statutory types are raised in the app.');
          end if;
        end if;
        v_kindt := coalesce(nullif(p_body ->> 'kind', ''), 'request'); v_prio := coalesce(nullif(p_body ->> 'priority', ''), 'normal');
        v_ext := nullif(btrim(p_body ->> 'external_ref'), ''); v_prod := coalesce(nullif(btrim(p_body ->> 'source_product'), ''), 'api');
        v_c := coalesce(p_body -> 'requester', '{}'::jsonb);
        v_name := coalesce(nullif(btrim(p_body ->> 'requester_name'), ''), nullif(btrim(v_c ->> 'name'), ''));
        v_ans := coalesce(p_body -> 'answers', '{}'::jsonb);
        if v_res is not null then null;
        elsif char_length(btrim(coalesce(p_body ->> 'subject', ''))) not between 1 and 200 then v_res := desk._api_err(422, 'bad_subject', 'subject is required (up to 200 characters)');
        elsif char_length(btrim(coalesce(p_body ->> 'description', ''))) not between 1 and 8000 then v_res := desk._api_err(422, 'bad_description', 'description is required (up to 8000 characters)');
        elsif v_kindt not in ('request', 'complaint', 'grievance', 'incident') then v_res := desk._api_err(422, 'bad_kind', 'kind is request, complaint, grievance or incident');
        elsif v_prio not in ('low', 'normal', 'high', 'urgent') then v_res := desk._api_err(422, 'bad_priority', 'priority is low, normal, high or urgent');
        elsif v_name is null or char_length(v_name) > 150 then v_res := desk._api_err(422, 'bad_requester', 'requester_name is required (up to 150 characters)');
        elsif jsonb_typeof(v_ans) <> 'object' then v_res := desk._api_err(422, 'bad_answers', 'answers is an object of form field keys and values');
        elsif v_ext is not null and char_length(v_ext) > 120 then v_res := desk._api_err(422, 'too_long', 'external_ref is at most 120 characters');
        elsif v_prod !~ '^[a-z0-9_-]{1,40}$' then v_res := desk._api_err(422, 'bad_source_product', 'source_product is small letters, numbers, dashes and underscores (up to 40)');
        else
          -- who it is from: only what the caller asserts; "verified" is never accepted from an API key
          v_in := jsonb_build_object('source', 'api', 'subject', btrim(p_body ->> 'subject'), 'description', btrim(p_body ->> 'description'), 'kind', v_kindt, 'priority', v_prio,
            'answers', v_ans, 'anonymous', false,
            'requester', jsonb_strip_nulls(jsonb_build_object('name', v_name, 'email', coalesce(p_body ->> 'requester_email', v_c ->> 'email'), 'phone', coalesce(p_body ->> 'requester_phone', v_c ->> 'phone'),
              'person_ref', coalesce(p_body ->> 'person_ref', v_c ->> 'person_ref'),
              'kind', case when coalesce(p_body ->> 'requester_kind', v_c ->> 'kind') in ('student', 'parent', 'staff', 'other') then coalesce(p_body ->> 'requester_kind', v_c ->> 'kind') end)));
          if v_type is not null then v_in := v_in || jsonb_build_object('type_id', v_type); end if;
          if v_ext is not null then v_in := v_in || jsonb_build_object('source_product', v_prod, 'source_ref', v_ext); end if;
          v_d := desk.create_ticket(k.org_id, v_in);
          if (v_d ->> 'created')::boolean then
            v_id := (v_d ->> 'id')::bigint;
            v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id, 'ref', v_d ->> 'ref', 'public_token', v_d ->> 'token', 'created', true)));
          else
            v_res := jsonb_build_object('status', 409, 'body', jsonb_build_object('error', jsonb_build_object('code', 'duplicate_external_ref', 'message', 'A ticket with this external_ref already exists'),
              'data', jsonb_build_object('id', (v_d ->> 'id')::bigint, 'ref', v_d ->> 'ref')));
          end if;
        end if;
      end if;
    end if;
    if v_res is null then v_res := desk._api_err(404, 'not_found', 'No such endpoint'); end if;
    v_cnt := case when v_res -> 'body' ? 'data' and jsonb_typeof(v_res -> 'body' -> 'data') = 'array' then jsonb_array_length(v_res -> 'body' -> 'data') end;
  exception when others then
    v_res := case when sqlerrm = 'cursor' or sqlerrm = 'status' then desk._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, status, audience)')
                  when sqlstate in ('22P02', '22007', '22008', '22003', '23502', '23514', '23505', '23503', 'P0001') then desk._api_err(422, 'refused', left(sqlerrm, 300))
                  else desk._api_err(500, 'server_error', 'The request could not be completed') end;
  end;

  -- ---- log (one line per call) and keep the answer for the Idempotency-Key
  v_status := (v_res ->> 'status')::int;
  perform set_config('desk.quiet', 'on', true);
  insert into desk.audit_event (org_id, actor_name, kind, action, entity, entity_id, label, ip, ua, detail)
  values (k.org_id, 'API key: ' || k.name, case when v_status >= 400 then 'refused' else v_kind end, case when v_status >= 400 then 'api_failed' else v_act end, v_entity,
          coalesce(v_id::text, v_res -> 'body' -> 'data' ->> 'id'),
          left(k.name || ' ' || p_method || ' /' || array_to_string(p_path, '/'), 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api',
          case when v_cnt is not null then jsonb_build_object('rows', v_cnt, 'status', v_status) else jsonb_build_object('status', v_status) end);
  if v_write and p_idem is not null and v_status < 500 and v_status <> 429 then
    insert into desk.api_idem (key_id, idem, req_hash, status, body) values (k.id, p_idem, v_rh, v_status, v_res -> 'body') on conflict do nothing;
  end if;
  perform set_config('desk.quiet', coalesce(v_q0, ''), true);
  return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
end $$;

-- ------------------------------------------------------------------ import: stage, check, commit (uses package B's desk.import_ticket)
create table if not exists desk.import_batch (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  source_product text not null check (source_product ~ '^[a-z0-9_-]{1,30}$'),
  file_name      text check (file_name is null or char_length(file_name) <= 200),
  status         text not null default 'staged' check (status in ('staged', 'running', 'done', 'cancelled')),
  counts         jsonb not null default '{}'::jsonb,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  committed_at   timestamptz,
  unique (org_id, id)
);
create table if not exists desk.import_row (
  id        bigint generated always as identity primary key,
  org_id    uuid not null references core.organisation(id) on delete cascade,
  batch_id  bigint not null,
  row_no    integer not null,
  src_ref   text not null,
  data      jsonb not null,
  status    text not null default 'ready' check (status in ('ready', 'invalid', 'duplicate', 'done', 'failed')),
  error     text check (error is null or char_length(error) <= 400),
  ticket_id bigint,
  foreign key (org_id, batch_id) references desk.import_batch (org_id, id) on delete cascade
);
create index if not exists import_row_batch on desk.import_row (batch_id, status, row_no);
create index if not exists import_row_ref on desk.import_row (batch_id, src_ref);
create index if not exists import_row_ref on desk.import_row (batch_id, src_ref);
create index if not exists import_row_ref on desk.import_row (batch_id, src_ref);
create index if not exists import_row_ref on desk.import_row (batch_id, src_ref);
create index if not exists import_row_ref on desk.import_row (batch_id, src_ref);
alter table desk.import_batch enable row level security;
alter table desk.import_row enable row level security;
drop policy if exists import_batch_read on desk.import_batch;
create policy import_batch_read on desk.import_batch for select to authenticated using (desk.has_role(org_id, 'desk_admin'));
-- import_row: no policy for users (rows hold the imported text); the summary function shows problems only
revoke all on desk.import_batch, desk.import_row from public, anon, authenticated;
grant select on desk.import_batch to authenticated;
grant select, insert, update, delete on desk.import_batch, desk.import_row to service_role;
grant usage, select on all sequences in schema desk to service_role;
drop trigger if exists write_guard on desk.import_batch;
drop trigger if exists write_guard on desk.import_row;

create or replace function desk._import_ts(p text) returns timestamptz language plpgsql immutable set search_path = '' as $$
begin
  if nullif(btrim(p), '') is null then return null; end if;
  return btrim(p)::timestamptz;
exception when others then
  begin return to_timestamp(btrim(p), 'DD/MM/YYYY HH24:MI'); exception when others then
    begin return to_timestamp(btrim(p), 'DD-MM-YYYY'); exception when others then return null; end;
  end;
end $$;

create or replace function desk._import_status(p text) returns text language sql immutable set search_path = '' as $$
  select case lower(btrim(coalesce(p, '')))
    when '' then 'open' when 'open' then 'open' when 'new' then 'open' when 'in_progress' then 'in_progress' when 'in progress' then 'in_progress' when 'pending' then 'waiting'
    when 'waiting' then 'waiting' when 'on_hold' then 'on_hold' when 'on hold' then 'on_hold' when 'hold' then 'on_hold' when 'resolved' then 'resolved' when 'solved' then 'resolved'
    when 'closed' then 'closed' when 'complete' then 'closed' when 'completed' then 'closed' when 'done' then 'closed' else null end
$$;

-- null = fine, otherwise what is wrong with the row
create or replace function desk._import_check(p_org uuid, d jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_t timestamptz; v_r timestamptz; ty desk.ticket_type;
begin
  if jsonb_typeof(d) <> 'object' then return 'Not a ticket'; end if;
  if char_length(btrim(coalesce(d ->> 'subject', ''))) not between 1 and 200 then return 'subject is required (up to 200 characters)'; end if;
  if char_length(btrim(coalesce(d ->> 'description', ''))) > 8000 then return 'description is longer than 8000 characters'; end if;
  if nullif(btrim(d ->> 'kind'), '') is not null and lower(btrim(d ->> 'kind')) not in ('request', 'complaint', 'grievance', 'incident') then return 'kind must be request, complaint, grievance or incident'; end if;
  if nullif(btrim(d ->> 'priority'), '') is not null and lower(btrim(d ->> 'priority')) not in ('low', 'normal', 'medium', 'high', 'urgent') then return 'priority must be low, normal, high or urgent'; end if;
  if desk._import_status(d ->> 'status') is null then return 'status "' || left(d ->> 'status', 30) || '" is not known (open, in_progress, waiting, on_hold, resolved, closed)'; end if;
  if char_length(coalesce(d ->> 'requester_name', '')) > 150 then return 'requester_name is longer than 150 characters'; end if;
  if nullif(btrim(d ->> 'requester_email'), '') is not null and btrim(d ->> 'requester_email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return 'requester_email does not look right'; end if;
  if char_length(coalesce(d ->> 'requester_phone', '')) > 20 then return 'requester_phone is longer than 20 characters'; end if;
  if char_length(coalesce(d ->> 'source_ref', '')) > 120 then return 'source_ref is longer than 120 characters'; end if;
  if nullif(btrim(d ->> 'created_at'), '') is not null then
    v_t := desk._import_ts(d ->> 'created_at');
    if v_t is null or v_t < timestamptz '2000-01-01' or v_t > now() + interval '1 day' then return 'created_at is not a valid past date (use 2026-12-01 or 2026-12-01 10:30)'; end if;
  end if;
  if nullif(btrim(d ->> 'resolved_at'), '') is not null then
    v_r := desk._import_ts(d ->> 'resolved_at');
    if v_r is null or v_r < timestamptz '2000-01-01' or v_r > now() + interval '1 day' then return 'resolved_at is not a valid past date'; end if;
    if v_t is not null and v_r < v_t then return 'resolved_at is before created_at'; end if;
  end if;
  if nullif(btrim(d ->> 'type'), '') is not null then
    select * into ty from desk.ticket_type t where t.org_id = p_org and lower(t.name) = lower(btrim(d ->> 'type'));
    if ty.id is null then return 'request type "' || left(d ->> 'type', 40) || '" does not exist here'; end if;
    if ty.confidential then return 'confidential types cannot be imported; raise those cases in the app'; end if;
    if ty.workflow_id is not null then return 'types with a statutory workflow cannot be imported; raise those cases in the app'; end if;
    if ty.workflow_id is not null then return 'types with a statutory workflow cannot be imported; raise those cases in the app'; end if;
    if ty.workflow_id is not null then return 'types with a statutory workflow cannot be imported; raise those cases in the app'; end if;
    if ty.workflow_id is not null then return 'types with a statutory workflow cannot be imported; raise those cases in the app'; end if;
    if ty.workflow_id is not null then return 'types with a statutory workflow cannot be imported; raise those cases in the app'; end if;
  end if;
  if nullif(btrim(d ->> 'category'), '') is not null and not exists (select 1 from desk.category c where c.org_id = p_org and lower(c.name) = lower(btrim(d ->> 'category'))) then
    return 'category "' || left(d ->> 'category', 40) || '" does not exist here';
  end if;
  return null;
end $$;

create or replace function desk._import_head(p_org uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only an owner or desk admin can import tickets'; end if;
  if not desk.writable(p_org) then raise exception 'This desk is read-only until the plan is paid'; end if;
end $$;

-- Up to 600 rows per call; at most 5000 per batch. Returns the batch id (pass it back for the next part of the file).
create or replace function desk.import_stage(p_org uuid, p_source text, p_file text, p_rows jsonb, p_batch bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_b desk.import_batch; v_n integer; v_base integer; x jsonb; i integer := 0; v_ref text; v_err text; v_st text; v_q text;
begin
  perform desk._import_head(p_org);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 600 then raise exception 'Send between 1 and 600 rows at a time'; end if;
  if p_batch is null then
    if p_source !~ '^[a-z0-9_-]{1,30}$' then raise exception 'The source name is small letters, numbers and dashes (up to 30)'; end if;
    if (select count(*) from desk.import_batch b where b.org_id = p_org and b.status in ('staged', 'running')) >= 5 then raise exception 'Finish or cancel your earlier imports first'; end if;
    insert into desk.import_batch (org_id, source_product, file_name) values (p_org, p_source, nullif(btrim(p_file), '')) returning * into v_b;
  else
    select * into v_b from desk.import_batch b where b.org_id = p_org and b.id = p_batch;
    if v_b.id is null or v_b.status <> 'staged' then raise exception 'That import cannot take more rows'; end if;
  end if;
  select count(*) into v_base from desk.import_row r where r.batch_id = v_b.id;
  if v_base + jsonb_array_length(p_rows) > 5000 then raise exception 'At most 5000 tickets in one import'; end if;
  v_q := current_setting('desk.quiet', true);
  perform set_config('desk.quiet', 'on', true);
  for x in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_ref := coalesce(nullif(btrim(x ->> 'source_ref'), ''), 'b' || v_b.id || '-r' || (v_base + i));
    v_err := desk._import_check(p_org, x);
    v_st := case when v_err is not null then 'invalid'
                 when exists (select 1 from desk.ticket t where t.org_id = p_org and t.source_product = v_b.source_product and t.source_ref = v_ref)
                   or exists (select 1 from desk.import_row r where r.batch_id = v_b.id and r.src_ref = v_ref and r.status <> 'invalid') then 'duplicate'
                 else 'ready' end;
    insert into desk.import_row (org_id, batch_id, row_no, src_ref, data, status, error)
    values (p_org, v_b.id, v_base + i, v_ref, case when jsonb_typeof(x) = 'object' then x else '{}'::jsonb end, v_st, case when v_st = 'invalid' then v_err end);
  end loop;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
  return v_b.id;
end $$;

create or replace function desk.import_summary(p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b desk.import_batch; v_c jsonb; v_p jsonb; v_q text;
begin
  select * into b from desk.import_batch where id = p_batch;
  if b.id is null then raise exception 'Import not found'; end if;
  perform desk._import_head(b.org_id);
  select coalesce(jsonb_object_agg(status, n), '{}') into v_c from (select r.status, count(*) n from desk.import_row r where r.batch_id = b.id group by r.status) x;
  select coalesce(jsonb_agg(jsonb_build_object('row_no', r.row_no, 'status', r.status, 'error', r.error) order by r.row_no), '[]') into v_p
    from (select * from desk.import_row r where r.batch_id = b.id and r.status in ('invalid', 'failed') order by r.row_no limit 30) r;
  v_q := current_setting('desk.quiet', true);
  perform set_config('desk.quiet', 'on', true);
  update desk.import_batch set counts = v_c where id = b.id;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
  return jsonb_build_object('status', b.status, 'counts', v_c, 'problems', v_p);
end $$;

-- Creates up to p_limit ready tickets (default 100) and says how many are left. Imported tickets send no mail and no webhooks,
-- keep their dates, and take their historic status; the requester's email is lifted off while the status is set so no status
-- mail goes out (and put back straight after).
create or replace function desk.import_commit(p_batch bigint, p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b desk.import_batch; r record; d jsonb; v_res jsonb; v_done integer := 0; v_left integer; v_q text := current_setting('desk.quiet', true); v_bulk text := current_setting('desk.import_bulk', true);
  v_type bigint; v_cat bigint; v_st text; v_email text; v_res_at timestamptz; v_in jsonb; v_tid bigint;
begin
  select * into b from desk.import_batch where id = p_batch;
  if b.id is null then raise exception 'Import not found'; end if;
  perform desk._import_head(b.org_id);
  if b.status not in ('staged', 'running') then raise exception 'This import is already finished or cancelled'; end if;
  perform set_config('desk.import_bulk', 'on', true);
  for r in select * from desk.import_row x where x.batch_id = b.id and x.status = 'ready' order by x.row_no limit least(greatest(coalesce(p_limit, 100), 1), 200) for update skip locked loop
    d := r.data;
    begin
      select t.id into v_type from desk.ticket_type t where t.org_id = b.org_id and lower(t.name) = lower(btrim(coalesce(d ->> 'type', ''))) and not t.confidential;
      select c.id into v_cat from desk.category c where c.org_id = b.org_id and lower(c.name) = lower(btrim(coalesce(d ->> 'category', '')));
      v_st := desk._import_status(d ->> 'status');
      v_email := nullif(lower(btrim(d ->> 'requester_email')), '');
      v_res_at := desk._import_ts(d ->> 'resolved_at');
      v_in := jsonb_strip_nulls(jsonb_build_object(
        'subject', btrim(d ->> 'subject'), 'description', coalesce(nullif(btrim(d ->> 'description'), ''), btrim(d ->> 'subject')),
        'kind', lower(nullif(btrim(d ->> 'kind'), '')), 'priority', case lower(nullif(btrim(d ->> 'priority'), '')) when 'medium' then 'normal' else lower(nullif(btrim(d ->> 'priority'), '')) end,
        'type_id', v_type, 'category_id', v_cat, 'created_at', desk._import_ts(d ->> 'created_at'),
        'requester', jsonb_build_object('name', coalesce(nullif(btrim(d ->> 'requester_name'), ''), 'Unknown'), 'email', v_email, 'phone', nullif(btrim(d ->> 'requester_phone'), ''))));
      v_res := desk.import_ticket(b.org_id, b.source_product, r.src_ref, v_in);
      v_tid := (v_res ->> 'ticket_id')::bigint;
      if (v_res ->> 'created')::boolean then
        if v_st <> 'open' then
          update desk.ticket set requester_email = null where id = v_tid and requester_email is not null;
          update desk.ticket set status = v_st, resolved_at = case when v_st in ('resolved', 'closed') then coalesce(v_res_at, created_at) end where id = v_tid;
          if v_st = 'closed' then update desk.ticket set closed_at = coalesce(v_res_at, created_at) where id = v_tid; end if;
          if v_email is not null then update desk.ticket set requester_email = v_email where id = v_tid; end if;
        end if;
        perform set_config('desk.quiet', 'on', true);
        update desk.import_row set status = 'done', ticket_id = v_tid, data = '{}'::jsonb, error = null where id = r.id;
        perform set_config('desk.quiet', coalesce(v_q, ''), true);
        v_done := v_done + 1;
      else
        perform set_config('desk.quiet', 'on', true);
        update desk.import_row set status = 'duplicate', ticket_id = v_tid, data = '{}'::jsonb where id = r.id;
        perform set_config('desk.quiet', coalesce(v_q, ''), true);
      end if;
    exception when others then
      perform set_config('desk.quiet', 'on', true);
      update desk.import_row set status = 'failed', error = left(sqlerrm, 300), data = '{}'::jsonb where id = r.id;
      perform set_config('desk.quiet', coalesce(v_q, ''), true);
    end;
  end loop;
  perform set_config('desk.import_bulk', coalesce(v_bulk, ''), true);
  select count(*) into v_left from desk.import_row x where x.batch_id = b.id and x.status = 'ready';
  perform set_config('desk.quiet', 'on', true);
  update desk.import_batch set status = case when v_left = 0 then 'done' else 'running' end, committed_at = case when v_left = 0 then now() end,
         counts = (select coalesce(jsonb_object_agg(s, n), '{}') from (select x.status s, count(*) n from desk.import_row x where x.batch_id = b.id group by x.status) y)
   where id = b.id;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
  perform desk._log(b.org_id, 'batch', 'imported', 'import_batch', b.id::text, b.source_product || ' import', null, null, null, jsonb_build_object('created', v_done, 'batch', b.id));
  return jsonb_build_object('done', v_done, 'remaining', v_left);
end $$;

create or replace function desk.import_cancel(p_batch bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b desk.import_batch; v_q text := current_setting('desk.quiet', true);
begin
  select * into b from desk.import_batch where id = p_batch;
  if b.id is null then raise exception 'Import not found'; end if;
  if not desk.has_role(b.org_id, 'desk_admin') then raise exception 'Only an owner or desk admin can import tickets'; end if;
  if b.status = 'done' then raise exception 'This import is already finished'; end if;
  perform set_config('desk.quiet', 'on', true);
  update desk.import_row set data = '{}'::jsonb where batch_id = b.id and status = 'ready';
  update desk.import_row set status = 'invalid', error = 'Cancelled' where batch_id = b.id and status = 'ready';
  update desk.import_batch set status = 'cancelled' where id = b.id;
  perform set_config('desk.quiet', coalesce(v_q, ''), true);
end $$;

-- ------------------------------------------------------------------ data export (exit and data-protection requests)
-- Confidential cases are never included: ticket rows are filtered, and so is every table that holds a ticket_id.
create or replace function desk._export_names(p_org uuid) returns table (name text, has_id boolean, has_ticket boolean)
language sql stable security definer set search_path = '' as $$
  select c.relname::text,
         exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'id' and not x.attisdropped),
         exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'ticket_id' and not x.attisdropped)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'desk' and c.relkind in ('r', 'p') and not c.relispartition
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
     and c.relname !~* '(secret|credential|session|api_key|api_idem|webhook|import_row|demo|audit_event|access_event|article_vote|anon|ref_log|rate_hit|file_purge|upload_note|signup|billing|invoice|break_glass)'
$$;

create or replace function desk.export_begin(p_org uuid) returns table (name text, rows bigint, paged boolean)
language plpgsql security definer set search_path = '' as $$
declare r record; v_n bigint;
begin
  if not (desk.has_role(p_org, 'owner') or desk.has_role(p_org, 'desk_admin')) then raise exception 'Only an owner or desk admin can export all data'; end if;
  perform desk.audit_event(p_org, 'export', 'download', 'all_data', null, 'Full data export');
  perform desk.access_event(p_org, 'export', 'all_data', null, 'Full data export (confidential cases left out)');
  for r in select * from desk._export_names(p_org) order by 1 loop
    execute format('select count(*) from desk.%I x where x.org_id = $1%s', r.name,
      case when r.name = 'ticket' then ' and not x.confidential'
           when r.has_ticket then ' and not exists (select 1 from desk.ticket t where t.id = x.ticket_id and t.confidential)' else '' end) into v_n using p_org;
    name := r.name; rows := v_n; paged := r.has_id; return next;
  end loop;
end $$;

create or replace function desk._export_clean(j jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, case when k ~* '(password|secret|token|api_key|key_hash|credential|logo_data)' then null else v end), '{}'::jsonb) from jsonb_each(j) e(k, v)
$$;

create or replace function desk.export_table(p_org uuid, p_table text, p_after bigint default 0, p_limit integer default 2000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_rows jsonb; v_last bigint; v_more boolean := false; v_lim int := greatest(1, least(coalesce(p_limit, 2000), 5000)); v_where text;
begin
  if not (desk.has_role(p_org, 'owner') or desk.has_role(p_org, 'desk_admin')) then raise exception 'Only an owner or desk admin can export all data'; end if;
  select * into r from desk._export_names(p_org) x where x.name = p_table;
  if r.name is null then raise exception 'Unknown table'; end if;
  v_where := case when r.name = 'ticket' then ' and not t.confidential'
                  when r.has_ticket then ' and not exists (select 1 from desk.ticket k where k.id = t.ticket_id and k.confidential)' else '' end;
  if r.has_id then
    execute format($q$select coalesce(jsonb_agg(desk._export_clean(to_jsonb(t)) order by t.id), '[]'::jsonb), max(t.id) from (select * from desk.%I t where t.org_id = $1 and t.id > $2 %s order by t.id limit $3) t$q$, r.name, v_where)
      into v_rows, v_last using p_org, coalesce(p_after, 0), v_lim + 1;
    if jsonb_array_length(v_rows) > v_lim then
      v_more := true; v_rows := v_rows - v_lim; v_last := (v_rows -> (v_lim - 1) ->> 'id')::bigint;
    end if;
  else
    execute format($q$select coalesce(jsonb_agg(desk._export_clean(to_jsonb(t))), '[]'::jsonb) from desk.%I t where t.org_id = $1 %s$q$, r.name, v_where) into v_rows using p_org;
  end if;
  return jsonb_build_object('table', p_table, 'rows', v_rows, 'last_id', v_last, 'more', v_more);
end $$;

-- ------------------------------------------------------------------ grants
revoke all on function desk.api_call(text, text, text, text[], jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function desk.api_call(text, text, text, text[], jsonb, jsonb, text) to service_role;
revoke all on function desk.api_key_create(uuid, text, text[], text[], timestamptz, integer), desk.api_key_revoke(uuid, bigint),
  desk.webhook_endpoint_add(uuid, text, text[], text), desk.webhook_endpoint_update(uuid, bigint, text[], boolean), desk.webhook_endpoint_rotate(uuid, bigint),
  desk.webhook_endpoint_remove(uuid, bigint), desk.webhook_test(uuid, bigint), desk.webhook_redeliver(uuid, bigint), desk.webhook_sweep(uuid) from public, anon;
grant execute on function desk.api_key_create(uuid, text, text[], text[], timestamptz, integer), desk.api_key_revoke(uuid, bigint),
  desk.webhook_endpoint_add(uuid, text, text[], text), desk.webhook_endpoint_update(uuid, bigint, text[], boolean), desk.webhook_endpoint_rotate(uuid, bigint),
  desk.webhook_endpoint_remove(uuid, bigint), desk.webhook_test(uuid, bigint), desk.webhook_redeliver(uuid, bigint), desk.webhook_sweep(uuid) to authenticated, service_role;
revoke all on function desk._api_head(uuid, text), desk.webhook_emit(uuid, text, jsonb), desk._webhook_wanted(uuid, text), desk._wh_ticket(desk.ticket), desk._wh_bulk(),
  desk.wh_trg_ticket_ins(), desk.wh_trg_ticket_upd(), desk.wh_trg_csat(), desk._api_page(jsonb, integer), desk._api_err(integer, text, text), desk._webhook_url_ok(text),
  desk._api_scopes(), desk._webhook_events(), desk._import_ts(text), desk._import_status(text), desk._import_check(uuid, jsonb), desk._import_head(uuid),
  desk._export_names(uuid), desk._export_clean(jsonb) from public, anon, authenticated;
revoke all on function desk.webhook_dispatch(uuid) from public, anon, authenticated;
grant execute on function desk.webhook_dispatch(uuid) to service_role;
revoke all on function desk.import_stage(uuid, text, text, jsonb, bigint), desk.import_summary(bigint), desk.import_commit(bigint, integer), desk.import_cancel(bigint),
  desk.export_begin(uuid), desk.export_table(uuid, text, bigint, integer) from public, anon;
grant execute on function desk.import_stage(uuid, text, text, jsonb, bigint), desk.import_summary(bigint), desk.import_commit(bigint, integer), desk.import_cancel(bigint),
  desk.export_begin(uuid), desk.export_table(uuid, text, bigint, integer) to authenticated, service_role;

-- ------------------------------------------------------------------ schedules
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('desk-webhook-dispatch', 'desk-webhook-purge', 'desk-import-purge');
  perform cron.schedule('desk-webhook-dispatch', '* * * * *', 'select desk.webhook_dispatch(null)');
  perform cron.schedule('desk-webhook-purge', '35 21 * * *',
    $q$set local desk.quiet = 'on'; delete from desk.webhook_delivery where created_at < now() - interval '30 days' and status in ('delivered', 'dead'); delete from desk.api_idem where created_at < now() - interval '24 hours'$q$);
  perform cron.schedule('desk-import-purge', '45 21 * * *',
    $q$set local desk.quiet = 'on'; update desk.import_batch set status = 'cancelled' where status = 'staged' and created_at < now() - interval '3 days'; update desk.import_row set data = '{}'::jsonb where data <> '{}'::jsonb and batch_id in (select id from desk.import_batch where status in ('done', 'cancelled'))$q$);
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
