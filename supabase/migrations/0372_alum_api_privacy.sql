-- 0372: Eternity Alumni, package E (3/5): open API, signed webhooks, privacy (consent log in use, notice, data export and erasure, retention).
--   alum.api_key / api_key_use / api_idem     keys per organisation (stored only as a SHA-256 hash), scopes, optional IP allow-list, expiry, own rate limit
--   alum.api_call                             the ONE call each /api/v1 request makes (service role only): checks key, address, scope, rate limit, does the work
--   alum.webhook_endpoint / webhook_delivery  customer HTTPS endpoints (signing secret in Vault); outbox + delivery log, retries with backoff; pg_cron every minute
--   Scopes: members:read (verified, directory-listed alumni: name, batch, programme, campus; never contact details), events:read (public events), giving:read (totals only).
--   Events: member.verified, donation.recorded (no donor name, PAN or address), event.registered.
--   Signature: X-Eternity-Signature: v1=hex(HMAC_SHA256(secret, timestamp + "." + raw body)), X-Eternity-Timestamp (unix seconds); each retry is signed afresh.
--   Privacy: alum.consent_set (withdrawal acts at once), notice and retention settings, member data export, erase requests approved by the office
--   (personal fields go, donation rows and receipts stay with the donor name as the law requires), nightly retention sweep.
-- Pattern of Desk 0356 / Finance 0344. Idempotent. Needs 0370 and 0371.
begin;

create extension if not exists pg_net;
create temp table _e_before on commit drop as select oid from pg_proc where pronamespace = 'alum'::regnamespace;

-- ------------------------------------------------------------------ tables
create table if not exists alum.api_key (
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
create index if not exists alum_api_key_org on alum.api_key (org_id);

create table if not exists alum.api_key_use (
  key_id       bigint primary key references alum.api_key(id) on delete cascade,
  org_id       uuid not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);

create table if not exists alum.api_idem (
  key_id     bigint not null references alum.api_key(id) on delete cascade,
  idem       text not null check (char_length(idem) between 1 and 80),
  req_hash   text not null,
  status     integer not null,
  body       jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem)
);
create index if not exists alum_api_idem_old on alum.api_idem (created_at);

create table if not exists alum.webhook_endpoint (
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
create index if not exists alum_webhook_endpoint_org on alum.webhook_endpoint (org_id) where active;

create table if not exists alum.webhook_delivery (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  endpoint_id     bigint not null references alum.webhook_endpoint(id) on delete cascade,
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
create index if not exists alum_webhook_delivery_due on alum.webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists alum_webhook_delivery_org on alum.webhook_delivery (org_id, id desc);

alter table alum.api_key enable row level security;
alter table alum.api_key_use enable row level security;
alter table alum.api_idem enable row level security;
alter table alum.webhook_endpoint enable row level security;
alter table alum.webhook_delivery enable row level security;
drop policy if exists api_key_read on alum.api_key;
create policy api_key_read on alum.api_key for select to authenticated using (alum.has_role(org_id, 'office_admin'));
drop policy if exists api_key_use_read on alum.api_key_use;
create policy api_key_use_read on alum.api_key_use for select to authenticated using (alum.has_role(org_id, 'office_admin'));
drop policy if exists webhook_endpoint_read on alum.webhook_endpoint;
create policy webhook_endpoint_read on alum.webhook_endpoint for select to authenticated using (alum.has_role(org_id, 'office_admin'));
drop policy if exists webhook_delivery_read on alum.webhook_delivery;
create policy webhook_delivery_read on alum.webhook_delivery for select to authenticated using (alum.has_role(org_id, 'office_admin'));

revoke all on alum.api_key, alum.api_key_use, alum.api_idem, alum.webhook_endpoint, alum.webhook_delivery from public, anon, authenticated;
grant select (id, org_id, name, key_hint, scopes, ip_allow, expires_at, revoked_at, rate_limit, created_by, created_at) on alum.api_key to authenticated;
grant select on alum.api_key_use to authenticated;
grant select (id, org_id, url, description, events, secret_hint, active, fail_streak, disabled_reason, disabled_at, created_at) on alum.webhook_endpoint to authenticated;
grant select (id, org_id, endpoint_id, event_id, event, status, attempts, next_attempt_at, http_status, last_error, created_at, delivered_at) on alum.webhook_delivery to authenticated;
grant select, insert, update, delete on alum.api_key, alum.api_key_use, alum.api_idem, alum.webhook_endpoint, alum.webhook_delivery to service_role;
grant usage, select on all sequences in schema alum to service_role;

-- ------------------------------------------------------------------ helpers
create or replace function alum._api_scopes() returns text[] language sql immutable as $$
  select array['members:read', 'events:read', 'giving:read']
$$;
create or replace function alum._webhook_events() returns text[] language sql immutable as $$
  select array['member.verified', 'donation.recorded', 'event.registered']
$$;

-- Only public HTTPS addresses with a host name (no IP numbers, localhost, internal names, user names or odd ports).
create or replace function alum._webhook_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 500
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s#]*)?$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '^[0-9.]+$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)'
$$;

-- Cuts one extra row off a list (fetched limit + 1) and names the cursor (the id of the last row kept).
create or replace function alum._api_page(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then (p_rows -> (p_lim - 1)) ->> 'id' end)
$$;


create or replace function alum._api_err(p_status integer, p_code text, p_msg text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status', p_status, 'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_msg)))
$$;

create or replace function alum._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(alum.has_role(p_org, 'office_admin'), false) then
    raise exception 'Only the office can %', p_what; end if;
end $$;

-- ------------------------------------------------------------------ keys: create / revoke
create or replace function alum.api_key_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_expires timestamptz, p_rate integer default 300)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text := 'eak_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ips cidr[]; v_sc text[];
begin
  perform alum._api_head(p_org, 'create API keys');
  v_key := left(v_key, 52);                                   -- edk_ + 48 hex
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (alum._api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 300) not between 10 and 3000 then raise exception 'The rate limit is 10 to 3000 calls a minute'; end if;
  if (select count(*) from alum.api_key k where k.org_id = p_org and k.revoked_at is null) >= 20 then raise exception 'At most 20 active keys; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into alum.api_key (org_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, rate_limit)
  values (p_org, btrim(p_name), encode(sha256(convert_to(v_key, 'utf8')), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, coalesce(p_rate, 300)) returning id into v_id;
  perform set_config('alum.quiet', 'on', true);
  insert into alum.api_key_use (key_id, org_id) values (v_id, p_org);
  perform set_config('alum.quiet', '', true);
  perform alum._log(p_org, 'change', 'api_key_created', 'api_key', v_id::text, btrim(p_name), null, null, null, jsonb_build_object('scopes', v_sc));
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function alum.api_key_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform alum._api_head(p_org, 'revoke API keys');
  update alum.api_key set revoked_at = now() where org_id = p_org and id = p_id and revoked_at is null returning name into v_name;
  if v_name is null then raise exception 'Key not found or already revoked'; end if;
  perform alum._log(p_org, 'change', 'api_key_revoked', 'api_key', p_id::text, v_name, null, null, null, null);
end $$;

-- ------------------------------------------------------------------ webhooks: endpoints
create or replace function alum.webhook_endpoint_add(p_org uuid, p_url text, p_events text[], p_desc text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ev text[]; v_sid uuid;
begin
  perform alum._api_head(p_org, 'manage webhooks');
  if not alum._webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (alum._webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from alum.webhook_endpoint w where w.org_id = p_org) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'alumwh:' || p_org || ':' || gen_random_uuid(), 'Eternity Alumni webhook signing secret');
  insert into alum.webhook_endpoint (org_id, url, description, events, secret_id, secret_hint)
  values (p_org, btrim(p_url), nullif(btrim(p_desc), ''), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  perform alum._log(p_org, 'change', 'webhook_added', 'webhook_endpoint', v_id::text, btrim(p_url), null, null, null, jsonb_build_object('events', v_ev));
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function alum.webhook_endpoint_update(p_org uuid, p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev text[]; v_url text;
begin
  perform alum._api_head(p_org, 'manage webhooks');
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (alum._webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update alum.webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.org_id = p_org and w.id = p_id returning w.url into v_url;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform alum._log(p_org, 'change', 'webhook_changed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

create or replace function alum.webhook_endpoint_rotate(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_sid uuid; v_url text;
begin
  perform alum._api_head(p_org, 'manage webhooks');
  select w.secret_id, w.url into v_sid, v_url from alum.webhook_endpoint w where w.org_id = p_org and w.id = p_id;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update alum.webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  perform alum._log(p_org, 'change', 'webhook_secret_renewed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
  return v_sec;
end $$;

create or replace function alum.webhook_endpoint_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_sid uuid;
begin
  perform alum._api_head(p_org, 'manage webhooks');
  delete from alum.webhook_endpoint where org_id = p_org and id = p_id returning url, secret_id into v_url, v_sid;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'alumwh:' || p_org || ':%'; end if;
  perform alum._log(p_org, 'change', 'webhook_removed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

-- ------------------------------------------------------------------ events: queue
create or replace function alum.webhook_emit(p_org uuid, p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_q text := current_setting('alum.quiet', true);
begin
  perform set_config('alum.quiet', 'on', true);
  insert into alum.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, p_event,
         jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'org_id', p_org, 'data', p_data)
    from alum.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events);
  perform set_config('alum.quiet', coalesce(v_q, ''), true);
end $$;

create or replace function alum._webhook_wanted(p_org uuid, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from alum.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events))
$$;

create or replace function alum.webhook_test(p_org uuid, p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  perform alum._api_head(p_org, 'manage webhooks');
  perform set_config('alum.quiet', 'on', true);
  insert into alum.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(), 'org_id', p_org,
         'data', jsonb_build_object('message', 'This is a test event from Eternity Alumni.'))
    from alum.webhook_endpoint w where w.org_id = p_org and w.id = p_id returning id into v_d;
  perform set_config('alum.quiet', '', true);
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform alum.webhook_dispatch(p_org);
  return v_d;
end $$;

-- Sends a failed or dead delivery again.
create or replace function alum.webhook_redeliver(p_org uuid, p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform alum._api_head(p_org, 'manage webhooks');
  update alum.webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where org_id = p_org and id = p_delivery and status = 'dead'
     and exists (select 1 from alum.webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform alum.webhook_dispatch(p_org);
end $$;

-- ------------------------------------------------------------------ delivery (pg_net + pg_cron)
-- Settles answers of sent requests, then sends due ones. p_org null = every organisation (cron).
create or replace function alum.webhook_dispatch(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_q text := current_setting('alum.quiet', true); dl record; v_ts bigint := extract(epoch from now())::bigint; v_body text; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  perform set_config('alum.quiet', 'on', true);
  -- 1. settle: a 2xx answer delivers; anything else (or no answer within 10 minutes) retries with growing delay, dead after 8 tries
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg,
           coalesce(r.status_code between 200 and 299, false) as ok
      from alum.webhook_delivery d
      left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_org is null or d.org_id = p_org) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update alum.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end,
      http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update alum.webhook_endpoint w set
    fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x
  where w.id = x.endpoint_id;
  -- an address that keeps failing is switched off; what was waiting for it is marked failed (can be sent again after switching on)
  with off as (
    update alum.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_org is null or w.org_id = p_org) returning w.id)
  update alum.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);

  -- 2. send what is due
  for dl in
    select q.id, q.event, q.event_id, q.payload, q.attempts, w.url, w.secret_id
      from alum.webhook_delivery q join alum.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_org is null or q.org_id = p_org)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then
      update alum.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id;
      continue;
    end if;
    v_body := dl.payload::text;                       -- pg_net sends exactly this text
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || v_body, v_sec, 'sha256'), 'hex');
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'EternityAlumni-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update alum.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  perform set_config('alum.quiet', coalesce(v_q, ''), true);
  return v_n;
end $$;
revoke all on function alum.webhook_dispatch(uuid) from public, anon, authenticated;
grant execute on function alum.webhook_dispatch(uuid) to service_role;

-- "Run now" on the Developer page.
create or replace function alum.webhook_sweep(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform alum._api_head(p_org, 'manage webhooks');
  return alum.webhook_dispatch(p_org);
end $$;

-- system-written tables: no row-by-row audit, writable in every plan state
drop trigger if exists audit_change on alum.api_key_use; drop trigger if exists write_guard on alum.api_key_use;
drop trigger if exists audit_change on alum.api_idem; drop trigger if exists write_guard on alum.api_idem;
drop trigger if exists audit_change on alum.webhook_delivery; drop trigger if exists write_guard on alum.webhook_delivery;

-- ------------------------------------------------------------------ the ONE call every /api/v1 request makes (service role only)
-- Read-only API: members (verified, listed in the directory, no contact details), public events, giving totals (no donor data).
create or replace function alum.api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k alum.api_key; u alum.api_key_use; v_res jsonb; v_lim integer; v_cur bigint := 0; v_ctxt text; v_id bigint; v_q0 text; v_scope text; v_rows jsonb; v_d jsonb;
  v_limit integer; v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], ''); v_fy integer; v_from date; v_to date; v_entity text;
begin
  if p_token is null or p_token !~ '^eak_[0-9a-f]{48}$' then return alum._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from alum.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return alum._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if not alum.subscribed(k.org_id) then return alum._api_err(403, 'not_subscribed', 'This organisation does not have an active Eternity Alumni plan'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return alum._api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  v_limit := k.rate_limit; v_q0 := current_setting('alum.quiet', true);
  perform set_config('alum.quiet', 'on', true);
  insert into alum.api_key_use (key_id, org_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.org_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = alum.api_key_use.total + 1,
    win_count = case when alum.api_key_use.win_start is null or alum.api_key_use.win_start < now() - interval '1 minute' then 1 else alum.api_key_use.win_count + 1 end,
    win_start = case when alum.api_key_use.win_start is null or alum.api_key_use.win_start < now() - interval '1 minute' then now() else alum.api_key_use.win_start end
  returning * into u;
  perform set_config('alum.quiet', coalesce(v_q0, ''), true);
  if u.win_count > v_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', v_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || v_limit || ' a minute for this key')));
  end if;
  if p_method <> 'GET' then return alum._api_err(405, 'method_not_allowed', 'This API is read-only') || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0)); end if;

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    v_ctxt := nullif(p_q ->> 'cursor', '');
    if v_ctxt is not null and v_ctxt !~ '^[0-9]{1,18}$' then raise exception 'cursor'; end if;
    if v_ctxt is not null then v_cur := v_ctxt::bigint; end if;
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
    v_fy := nullif(p_q ->> 'fy', '')::int;
  exception when others then return alum._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor or fy)'); end;

  v_entity := 'api:' || left(v_p1, 20);
  v_scope := case
    when cardinality(p_path) = 0 or cardinality(p_path) > 2 then null
    when v_p1 = 'whoami' and cardinality(p_path) = 1 then ''
    when v_p1 = 'members' then 'members:read'
    when v_p1 = 'events' then 'events:read'
    when v_p1 = 'giving' and v_p2 = 'summary' and cardinality(p_path) = 2 then 'giving:read'
    else null end;
  if v_scope is null then return alum._api_err(404, 'not_found', 'No such endpoint'); end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then
    perform alum._log(k.org_id, 'refused', 'api_refused', v_entity, null, left('API key ' || k.name || ' needs ' || v_scope, 160), null, null, null, null);
    return alum._api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access');
  end if;
  if v_p2 <> '' and v_p1 <> 'giving' and v_id is null then return alum._api_err(404, 'not_found', 'Not found'); end if;

  begin
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'organisation', (select o.name from core.organisation o where o.id = k.org_id)));

    elsif v_p1 = 'members' then
      if v_id is not null then
        select to_jsonb(r) into v_d from (select m.id, m.full_name, m.batch_year, m.programme, m.campus, m.verified_at from alum.member m
           where m.org_id = k.org_id and m.id = v_id and m.status = 'verified' and m.kind = 'alumnus' and m.show_in_directory and m.merged_into is null) r;
        v_res := case when v_d is null then alum._api_err(404, 'not_found', 'Member not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select m.id, m.full_name, m.batch_year, m.programme, m.campus, m.verified_at from alum.member m
           where m.org_id = k.org_id and m.id > v_cur and m.status = 'verified' and m.kind = 'alumnus' and m.show_in_directory and m.merged_into is null
             and (nullif(p_q ->> 'batch_year', '') is null or m.batch_year = (p_q ->> 'batch_year')::int)
             and (nullif(p_q ->> 'programme', '') is null or m.programme = p_q ->> 'programme')
           order by m.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', alum._api_page(v_rows, v_lim));
      end if;
      insert into alum.access_event (org_id, actor_name, actor_kind, action, entity, entity_id, label, ip, ua)
      values (k.org_id, 'API key: ' || k.name, 'system', 'view', 'api_members', v_id::text, left('Members read through the API (' || k.name || ')', 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');

    elsif v_p1 = 'events' then
      if v_id is not null then
        select to_jsonb(r) into v_d from (select e.id, e.title, e.kind, e.starts_at, e.ends_at, e.venue, e.description, e.capacity from alum.event e
           where e.org_id = k.org_id and e.id = v_id and e.status = 'published' and e.visibility = 'public') r;
        v_res := case when v_d is null then alum._api_err(404, 'not_found', 'Event not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else
        select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_rows from (
          select e.id, e.title, e.kind, e.starts_at, e.ends_at, e.venue, e.capacity from alum.event e
           where e.org_id = k.org_id and e.id > v_cur and e.status = 'published' and e.visibility = 'public'
             and (nullif(p_q ->> 'from', '') is null or e.starts_at >= (p_q ->> 'from')::timestamptz)
           order by e.id limit v_lim + 1) r;
        v_res := jsonb_build_object('status', 200, 'body', alum._api_page(v_rows, v_lim));
      end if;

    elsif v_p1 = 'giving' then
      v_fy := coalesce(v_fy, alum._fy_of(alum.today()));
      v_from := alum._fy_start(v_fy); v_to := alum._fy_start(v_fy + 1) - 1;
      select jsonb_build_object('fy', v_fy, 'from', v_from, 'to', v_to, 'gifts', count(*), 'total', coalesce(sum(d.amount), 0),
             'donors', count(distinct coalesce(d.member_id::text, lower(d.donor_name))),
             'by_fund_type', coalesce((select jsonb_object_agg(f, a) from (select coalesce(c2.fund_type, 'general') f, sum(d2.amount) a from alum.donation d2 left join alum.campaign c2 on c2.id = d2.campaign_id
                 where d2.org_id = k.org_id and d2.status = 'recorded' and not d2.is_test and d2.donated_on between v_from and v_to group by 1) z), '{}'::jsonb))
        into v_d from alum.donation d where d.org_id = k.org_id and d.status = 'recorded' and not d.is_test and d.donated_on between v_from and v_to;
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d));
      insert into alum.access_event (org_id, actor_name, actor_kind, action, entity, label, ip, ua)
      values (k.org_id, 'API key: ' || k.name, 'system', 'view', 'api_giving', left('Giving summary read through the API (' || k.name || ')', 160), case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
    end if;
  exception when others then
    return alum._api_err(500, 'server_error', 'Something went wrong; try again') || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
  end;
  return v_res || jsonb_build_object('limit', v_limit, 'remaining', greatest(v_limit - u.win_count, 0));
end $$;
revoke all on function alum.api_call(text, text, text, text[], jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function alum.api_call(text, text, text, text[], jsonb, jsonb, text) to service_role;

-- ------------------------------------------------------------------ webhook events (never fail the real write)
create or replace function alum._wh_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'verified' and new.kind = 'alumnus' and (tg_op = 'INSERT' or old.status is distinct from 'verified') and alum._webhook_wanted(new.org_id, 'member.verified') then
      perform alum.webhook_emit(new.org_id, 'member.verified', jsonb_build_object('member', jsonb_build_object('id', new.id, 'full_name', new.full_name, 'batch_year', new.batch_year,
        'programme', new.programme, 'campus', new.campus, 'verified_at', new.verified_at, 'source_product', new.source_product, 'source_ref', new.source_ref)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists wh_member on alum.member;
create trigger wh_member after insert or update of status on alum.member for each row execute function alum._wh_member();

create or replace function alum._wh_donation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'recorded' and not coalesce(new.is_test, false) and alum._webhook_wanted(new.org_id, 'donation.recorded') then
      perform alum.webhook_emit(new.org_id, 'donation.recorded', jsonb_build_object('donation', jsonb_build_object('id', new.id, 'campaign_id', new.campaign_id, 'member_id', new.member_id,
        'amount', new.amount, 'donated_on', new.donated_on, 'fy', alum._fy_of(new.donated_on), 'mode', new.mode, 'eligible_80g', new.eligible_80g, 'anonymous', coalesce(new.anonymous, false))));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists wh_donation on alum.donation;
create trigger wh_donation after insert on alum.donation for each row execute function alum._wh_donation();

create or replace function alum._wh_registration() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status is distinct from 'confirmed') and alum._webhook_wanted(new.org_id, 'event.registered') then
      perform alum.webhook_emit(new.org_id, 'event.registered', jsonb_build_object('registration', jsonb_build_object('id', new.id, 'event_id', new.event_id, 'member_id', new.member_id,
        'guest', new.member_id is null, 'guests', new.guests, 'ticket_type_id', new.ticket_type_id, 'created_at', new.created_at)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists wh_registration on alum.registration;
create trigger wh_registration after insert or update of status on alum.registration for each row execute function alum._wh_registration();

-- ------------------------------------------------------------------ privacy: consent log in use, notice, data requests, erasure, retention
alter table alum.member add column if not exists erased_at timestamptz;
alter table alum.consent drop constraint if exists consent_purpose_check;
do $c$
declare cn text;
begin
  select conname into cn from pg_constraint where conrelid = 'alum.consent'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%purpose%';
  if cn is not null then execute format('alter table alum.consent drop constraint %I', cn); end if;
  alter table alum.consent add constraint consent_purpose_ck check (purpose in ('directory', 'contact_sharing', 'communications', 'donor_recognition', 'photo_use', 'data_processing', 'leaderboard'));
end $c$;

create table if not exists alum.privacy_setting (
  org_id         uuid primary key references core.organisation(id) on delete cascade,
  notice         text check (notice is null or char_length(notice) <= 8000),
  notice_version text not null default 'v1' check (char_length(notice_version) <= 20),
  breach_contact text check (breach_contact is null or char_length(breach_contact) <= 200),
  retention_months integer not null default 84 check (retention_months between 12 and 240),
  updated_at     timestamptz not null default now()
);
create table if not exists alum.data_request (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  member_id     bigint not null references alum.member(id) on delete cascade,
  kind          text not null check (kind in ('export', 'erase')),
  status        text not null default 'open' check (status in ('open', 'done', 'rejected')),
  reason        text check (reason is null or char_length(reason) <= 500),
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  decided_by    uuid,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create unique index if not exists alum_data_request_open on alum.data_request (member_id, kind) where status = 'open';
alter table alum.privacy_setting enable row level security; alter table alum.data_request enable row level security;
drop policy if exists privacy_setting_read on alum.privacy_setting; create policy privacy_setting_read on alum.privacy_setting for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists data_request_read on alum.data_request; create policy data_request_read on alum.data_request for select to authenticated using (member_id = alum.my_member(org_id) or alum.has_role(org_id, 'office_admin'));
revoke all on alum.privacy_setting, alum.data_request from public, anon, authenticated;
grant select on alum.privacy_setting, alum.data_request to authenticated;
grant all on alum.privacy_setting, alum.data_request to service_role;

create or replace function alum.privacy_save(p_org uuid, p_notice text, p_breach text, p_retention integer, p_bump boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can edit privacy settings'; end if;
  insert into alum.privacy_setting (org_id, notice, breach_contact, retention_months) values (p_org, nullif(btrim(p_notice), ''), nullif(btrim(p_breach), ''), coalesce(p_retention, 84))
  on conflict (org_id) do update set notice = excluded.notice, breach_contact = excluded.breach_contact, retention_months = excluded.retention_months, updated_at = now(),
    notice_version = case when coalesce(p_bump, false) then 'v' || (coalesce(nullif(regexp_replace(alum.privacy_setting.notice_version, '[^0-9]', '', 'g'), ''), '1')::int + 1) else alum.privacy_setting.notice_version end;
end $$;

-- Withdrawal takes effect at once: the directory listing and shared contact fields close in the same call.
create or replace function alum.consent_set(p_org uuid, p_purpose text, p_granted boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); v_ver text;
begin
  if v_me is null then raise exception 'Only a verified alumnus can change consent'; end if;
  if p_purpose not in ('directory', 'contact_sharing', 'communications', 'donor_recognition', 'photo_use', 'data_processing', 'leaderboard') then raise exception 'Unknown purpose'; end if;
  select notice_version into v_ver from alum.privacy_setting where org_id = p_org;
  insert into alum.consent (org_id, member_id, purpose, granted, version) values (p_org, v_me, p_purpose, coalesce(p_granted, false), coalesce(v_ver, 'v1'));
  if not coalesce(p_granted, false) then
    if p_purpose = 'directory' then update alum.member set show_in_directory = false, map_pin = false where id = v_me; end if;
    if p_purpose = 'contact_sharing' then
      insert into alum.privacy (org_id, member_id, field, visible_to) select p_org, v_me, f, 'none' from unnest(array['email', 'phone']) f
      on conflict (member_id, field) do update set visible_to = 'none', updated_at = now();
    end if;
    if p_purpose = 'donor_recognition' then
      begin update alum.donation set consent_recognition = false where member_id = v_me and consent_recognition; exception when others then null; end;
    end if;
  end if;
end $$;

create or replace function alum.consent_state(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.purpose, jsonb_build_object('granted', x.granted, 'at', x.at, 'version', x.version)), '{}'::jsonb)
    from (select distinct on (c.purpose) c.purpose, c.granted, c.at, c.version from alum.consent c
           where c.org_id = p_org and c.member_id = alum.my_member(p_org) order by c.purpose, c.at desc, c.id desc) x
$$;

create or replace function alum.data_request_create(p_org uuid, p_kind text, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); v_id bigint;
begin
  if v_me is null then raise exception 'Only a verified alumnus can ask'; end if;
  if p_kind not in ('export', 'erase') then raise exception 'Choose export or erase'; end if;
  insert into alum.data_request (org_id, member_id, kind, reason) values (p_org, v_me, p_kind, left(nullif(btrim(p_reason), ''), 500)) returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'You already have an open request of this kind';
end $$;

-- Everything the institution holds about the signed-in alumnus, as one document.
create or replace function alum.my_data_export(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := alum.my_member(p_org); v jsonb;
begin
  if v_me is null then raise exception 'Only a verified alumnus can export their data'; end if;
  select jsonb_build_object('exported_at', now(), 'organisation', (select o.name from core.organisation o where o.id = p_org),
    'profile', (select to_jsonb(m) - 'org_id' - 'user_id' - 'edited_by_member' - 'merged_into' - 'verified_by' from alum.member m where m.id = v_me),
    'career', coalesce((select jsonb_agg(to_jsonb(c) - 'org_id' order by c.id) from alum.career c where c.member_id = v_me), '[]'),
    'study', coalesce((select jsonb_agg(to_jsonb(s) - 'org_id' order by s.id) from alum.study s where s.member_id = v_me), '[]'),
    'privacy', coalesce((select jsonb_agg(jsonb_build_object('field', p.field, 'visible_to', p.visible_to)) from alum.privacy p where p.member_id = v_me), '[]'),
    'consent_log', coalesce((select jsonb_agg(jsonb_build_object('purpose', c.purpose, 'granted', c.granted, 'version', c.version, 'at', c.at) order by c.at) from alum.consent c where c.member_id = v_me), '[]'),
    'event_registrations', coalesce((select jsonb_agg(jsonb_build_object('event', e.title, 'starts_at', e.starts_at, 'status', r.status, 'guests', r.guests, 'checked_in_at', r.checked_in_at) order by e.starts_at)
                                       from alum.registration r join alum.event e on e.id = r.event_id where r.member_id = v_me), '[]'),
    'donations', coalesce((select jsonb_agg(jsonb_build_object('amount', d.amount, 'date', d.donated_on, 'mode', d.mode, 'receipt_number', d.receipt_number, 'status', d.status) order by d.donated_on) from alum.donation d where d.member_id = v_me), '[]'),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('plan', x.plan_name, 'amount', x.amount, 'status', x.status, 'starts_on', x.starts_on, 'ends_on', x.ends_on, 'receipt_number', x.receipt_number) order by x.id) from alum.membership x where x.member_id = v_me), '[]'),
    'surveys_answered', coalesce((select jsonb_agg(jsonb_build_object('survey', s.title, 'at', d.at) order by d.at) from alum.survey_done d join alum.survey s on s.id = d.survey_id where d.member_id = v_me), '[]'),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('title', p.title, 'kind', p.kind, 'status', p.status, 'at', p.created_at) order by p.id) from alum.post p where p.member_id = v_me), '[]'),
    'messages_sent', coalesce((select jsonb_agg(jsonb_build_object('at', c.created_at, 'body', c.body) order by c.id) from alum.chat_message c where c.sender_id = v_me), '[]'))
  into v;
  return v;
end $$;

-- Anonymises one alumnus: personal fields and community content go; donation rows and receipts stay as the law requires (the donor's name stays on them).
create or replace function alum._erase_member(p_org uuid, p_member bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m alum.member; k text;
begin
  select * into m from alum.member where org_id = p_org and id = p_member for update;
  if m.id is null or m.erased_at is not null then return; end if;
  perform set_config('alum.quiet', 'on', true);
  for k in select r2_key from alum.proof where member_id = p_member and r2_key is not null loop perform alum.queue_file_delete(p_org, k, null); end loop;
  if m.photo_key is not null then perform alum.queue_file_delete(p_org, m.photo_key, null); end if;
  delete from alum.proof where member_id = p_member;
  delete from alum.career where member_id = p_member; delete from alum.study where member_id = p_member; delete from alum.privacy where member_id = p_member;
  delete from alum.mentor_profile where member_id = p_member; delete from alum.chat_pref where member_id = p_member;
  delete from alum.chat_block where blocker_id = p_member or blocked_id = p_member;
  delete from alum.notification where member_id = p_member; delete from alum.saved_job where member_id = p_member;
  update alum.chat_message set body = '[erased]' where sender_id = p_member;
  update alum.survey_response set member_id = null where member_id = p_member;
  update alum.id_card set status = 'revoked', revoked_reason = 'Data erased at the alumnus''s request' where member_id = p_member and status <> 'revoked';
  update alum.group_post set body = '[erased]', status = 'removed' where member_id = p_member;
  perform set_config('alum.quiet', '', true);
  update alum.member set full_name = 'Former alumnus', email = null, phone = null, linkedin_url = null, headline = null, bio = null, photo_key = null, company = null, job_title = null,
         higher_studies = null, city = null, skills = '{}', links = '{}'::jsonb, lat = null, lng = null, map_pin = false, show_in_directory = false, user_id = null, roll_number = null,
         industry = null, work_mode = null, status = 'rejected', erased_at = now()
   where id = p_member;
end $$;

create or replace function alum.data_request_decide(p_org uuid, p_id bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r alum.data_request;
begin
  if not alum.has_role(p_org, 'office_admin') then raise exception 'Only the office can decide data requests'; end if;
  select * into r from alum.data_request where org_id = p_org and id = p_id and status = 'open' for update;
  if r.id is null then raise exception 'Request not found or already decided'; end if;
  if not coalesce(p_approve, false) and nullif(btrim(p_note), '') is null then raise exception 'Give a reason when refusing'; end if;
  if coalesce(p_approve, false) and r.kind = 'erase' then perform alum._erase_member(p_org, r.member_id); end if;
  update alum.data_request set status = case when coalesce(p_approve, false) then 'done' else 'rejected' end, decision_note = left(nullif(btrim(p_note), ''), 500), decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;

-- Whole-organisation export for the owner (members, donations, events, surveys without anonymous links); each table in turn.
create or replace function alum.export_table(p_org uuid, p_table text, p_after bigint default 0, p_limit integer default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb; v_lim integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
begin
  if not (alum.has_role(p_org, 'owner') or alum.has_role(p_org, 'office_admin')) then raise exception 'Only the owner or the office can export data'; end if;
  if p_table not in ('member', 'donation', 'event', 'registration', 'post', 'job', 'chapter', 'membership', 'survey', 'contribution', 'career', 'study') then raise exception 'Unknown table'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t) order by t.id), ''[]''::jsonb) from (select * from alum.%I where org_id = $1 and id > $2 order by id limit $3) t', p_table) into v_rows using p_org, coalesce(p_after, 0), v_lim;
  perform alum.log_access(p_org, 'export', 'export:' || p_table, 'Data export: ' || p_table);
  return v_rows;
end $$;

-- Nightly housekeeping: retention of members who never became alumni, old notices, queues.
create or replace function alum.privacy_sweep() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_er int := 0; v_n int := 0;
begin
  for r in select m.org_id, m.id from alum.member m join alum.privacy_setting s on s.org_id = m.org_id
            where m.status in ('pending', 'rejected') and m.erased_at is null and m.created_at < now() - make_interval(months => s.retention_months)
              and not exists (select 1 from alum.donation d where d.member_id = m.id) limit 500 loop
    perform alum._erase_member(r.org_id, r.id); v_er := v_er + 1;
  end loop;
  delete from alum.notification where read_at < now() - interval '180 days'; get diagnostics v_n = row_count;
  delete from alum.outbox where created_at < now() - interval '365 days';
  delete from alum.webhook_delivery where status = 'delivered' and delivered_at < now() - interval '90 days';
  delete from alum.api_idem where created_at < now() - interval '2 days';
  return jsonb_build_object('erased', v_er, 'notifications', v_n);
end $$;

-- ------------------------------------------------------------------ grants and schedules
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'alum'::regnamespace and p.oid not in (select oid from _e_before) loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' or f.proname in ('webhook_dispatch', 'api_call', 'webhook_emit', 'privacy_sweep') then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $g$;

do $cron$
begin
  perform cron.schedule('alum-webhook-dispatch', '* * * * *', 'select alum.webhook_dispatch()');
  perform cron.schedule('alum-privacy-sweep', '40 20 * * *', 'select alum.privacy_sweep()');
exception when others then raise warning 'pg_cron schedule skipped: %', sqlerrm;
end $cron$;

notify pgrst, 'reload schema';
commit;
