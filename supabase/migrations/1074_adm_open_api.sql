-- 1074: open API (/api/v1), webhooks and the developer console for Eternity Admissions (25 Dec 2026). Pattern of 0344 + 1067.
--   adm.api_key / api_key_use        tokens per organisation (stored only as a SHA-256 hash), scopes, IP allow-list, start and end date
--   adm.api_key_log                  one row per API request, kept 90 days
--   adm.api_idem                     answers kept 24 h for the Idempotency-Key header on writes
--   adm.api_call_logged              what /api/v1 calls (service role only): checks the token, does the work (adm.api_call), writes the log
--   adm.webhook_endpoint / delivery  signed HTTPS events (secret in Vault): lead.created, lead.stage_changed, application.submitted
-- Managed by an admissions head or the IT coordinator. Writes need consent for a new lead and never set applied / offered / admitted.
-- Never given out: date of birth, category, address, documents, payments, application form answers, a source's intake key.
-- Safe to run twice.
begin;

-- ------------------------------------------------------------------ tables
create table if not exists adm.api_key (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  key_hash   text not null unique,
  key_hint   text not null,
  scopes     text[] not null check (cardinality(scopes) between 1 and 16),
  ip_allow   cidr[],
  starts_at  timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  rate_limit integer not null default 300 check (rate_limit between 10 and 3000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists adm_api_key_org on adm.api_key (org_id);
create table if not exists adm.api_key_use (
  key_id       bigint primary key references adm.api_key(id) on delete cascade,
  org_id       uuid not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);
-- no tenant column on purpose: these rows belong to their key
create table if not exists adm.api_key_log (
  id     bigint generated always as identity primary key,
  key_id bigint not null references adm.api_key(id) on delete cascade,
  at     timestamptz not null default now(),
  method text not null,
  path   text not null,
  status integer not null,
  ms     integer not null default 0,
  ip     text
);
create index if not exists adm_api_key_log_key on adm.api_key_log (key_id, at desc);
create table if not exists adm.api_idem (
  key_id     bigint not null references adm.api_key(id) on delete cascade,
  idem       text not null check (char_length(idem) between 1 and 80),
  req_hash   text not null,
  status     integer not null,
  body       jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem)
);
create index if not exists adm_api_idem_old on adm.api_idem (created_at);
create table if not exists adm.webhook_endpoint (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  url             text not null check (char_length(url) <= 500),
  description     text check (description is null or char_length(description) <= 120),
  events          text[] not null check (cardinality(events) between 1 and 10),
  secret_id       uuid,
  secret_hint     text not null default '',
  active          boolean not null default true,
  fail_streak     integer not null default 0,
  disabled_reason text,
  disabled_at     timestamptz,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists adm_webhook_endpoint_org on adm.webhook_endpoint (org_id) where active;
create table if not exists adm.webhook_delivery (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  endpoint_id     bigint not null references adm.webhook_endpoint(id) on delete cascade,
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
create index if not exists adm_webhook_delivery_due on adm.webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists adm_webhook_delivery_org on adm.webhook_delivery (org_id, id desc);
create index if not exists adm_webhook_delivery_endpoint on adm.webhook_delivery (endpoint_id);

-- reached only through the functions below. The automatic row trail and plan guard are taken off: changes to tokens and
-- addresses are logged by hand (no fingerprint or secret in the trail), counters and queues are bookkeeping.
do $$ declare t text; begin
  foreach t in array array['api_key', 'api_key_use', 'api_key_log', 'api_idem', 'webhook_endpoint', 'webhook_delivery'] loop
    execute format('alter table adm.%I enable row level security', t);
    execute format('revoke all on adm.%I from public, anon, authenticated', t);
    execute format('grant all on adm.%I to service_role', t);
    execute format('drop trigger if exists audit_change on adm.%I', t);
    execute format('drop trigger if exists write_guard on adm.%I', t);
  end loop;
end $$;
-- a closed institution's queue is left out quietly (as the other products' delivery queues)
drop trigger if exists aaa_closure_guard on adm.webhook_delivery;
create trigger aaa_closure_guard before insert or update or delete on adm.webhook_delivery for each row execute function core.closure_guard('skip', 'org_id');

-- ------------------------------------------------------------------ helpers
create or replace function adm._api_scopes() returns text[] language sql immutable set search_path = '' as $$
  select array['leads:read', 'leads:write', 'applications:read', 'tasks:read', 'tasks:write', 'sources:read', 'counsellors:read']
$$;
create or replace function adm._webhook_events() returns text[] language sql immutable set search_path = '' as $$
  select array['lead.created', 'lead.stage_changed', 'application.submitted']
$$;
create or replace function adm._webhook_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is not null and char_length(p_url) <= 500
    and p_url ~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[^\s#]*)?$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '^[0-9.]+$'
    and split_part(split_part(regexp_replace(lower(p_url), '^https://', ''), '/', 1), ':', 1) !~ '(^localhost$|\.(local|localhost|internal|localdomain|lan|home|corp|intranet)$)'
$$;
create or replace function adm._api_err(p_status integer, p_code text, p_msg text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status', p_status, 'body', jsonb_build_object('error', jsonb_build_object('code', p_code, 'message', p_msg)))
$$;
create or replace function adm._api_page(p_rows jsonb, p_lim integer) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'data', coalesce((select jsonb_agg(x order by o) from jsonb_array_elements(p_rows) with ordinality t(x, o) where o <= p_lim), '[]'::jsonb),
    'next_cursor', case when jsonb_array_length(p_rows) > p_lim then (p_rows -> (p_lim - 1)) ->> 'id' end)
$$;
create or replace function adm._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(adm._conn_admin(p_org), false) then
    raise exception 'Only an admissions head or the IT coordinator can %', p_what using errcode = '42501'; end if;
end $$;

-- ------------------------------------------------------------------ tokens
create or replace function adm.api_key_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_expires timestamptz, p_rate integer default 300)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_key text; v_id bigint; v_ips cidr[]; v_sc text[];
begin
  perform adm._api_head(p_org, 'create API tokens');
  if not adm.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  v_key := 'adm_' || left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48);
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the token a name (up to 80 characters)'; end if;
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (adm._api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 300) not between 10 and 3000 then raise exception 'The rate limit is 10 to 3000 calls a minute'; end if;
  if (select count(*) from adm.api_key k where k.org_id = p_org and k.revoked_at is null) >= 20 then raise exception 'At most 20 active tokens; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into adm.api_key (org_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, rate_limit)
  values (p_org, btrim(p_name), encode(sha256(convert_to(v_key, 'utf8')), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, coalesce(p_rate, 300)) returning id into v_id;
  insert into adm.api_key_use (key_id, org_id) values (v_id, p_org);
  perform adm._log(p_org, 'change', 'api_key_created', 'api_key', v_id::text, btrim(p_name), null, null, null, jsonb_build_object('scopes', v_sc));
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function adm.api_token_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_starts timestamptz, p_expires timestamptz, p_rate integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_res jsonb;
begin
  if p_expires is null then raise exception 'Choose an end date'; end if;
  if p_starts is not null and p_starts >= p_expires then raise exception 'The start date must be before the end date'; end if;
  v_res := adm.api_key_create(p_org, p_name, p_scopes, p_ip_allow, p_expires, coalesce(p_rate, 300));
  if p_starts > now() then update adm.api_key set starts_at = p_starts where id = (v_res ->> 'id')::bigint; end if;
  return v_res;
end $$;

create or replace function adm.api_key_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform adm._api_head(p_org, 'revoke API tokens');
  update adm.api_key set revoked_at = now() where org_id = p_org and id = p_id and revoked_at is null returning name into v_name;
  if v_name is null then raise exception 'Token not found or already revoked'; end if;
  perform adm._log(p_org, 'change', 'api_key_revoked', 'api_key', p_id::text, v_name, null, null, null, null);
end $$;

-- permissions can only be taken away from an existing token, never added
create or replace function adm.api_key_narrow(p_org uuid, p_id bigint, p_scopes text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text[]; v_new text[]; v_name text;
begin
  perform adm._api_head(p_org, 'manage API tokens');
  select k.scopes, k.name into v_old, v_name from adm.api_key k where k.org_id = p_org and k.id = p_id and k.revoked_at is null for update;
  if v_name is null then raise exception 'Token not found or revoked'; end if;
  select array_agg(distinct s order by s) into v_new from unnest(p_scopes) s;
  if v_new is null or not v_new <@ v_old then raise exception 'Permissions can only be removed, and at least one must stay'; end if;
  update adm.api_key set scopes = v_new where id = p_id;
  perform adm._log(p_org, 'change', 'api_key_narrowed', 'api_key', p_id::text, v_name, null, null, null, jsonb_build_object('before', v_old, 'after', v_new));
end $$;

-- the same token with a new secret; the old secret stops working at once
create or replace function adm.api_key_roll(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_key text;
begin
  perform adm._api_head(p_org, 'manage API tokens');
  select k.name into v_name from adm.api_key k
   where k.org_id = p_org and k.id = p_id and k.revoked_at is null and (k.expires_at is null or k.expires_at > now()) for update;
  if v_name is null then raise exception 'Only an active token can be rolled'; end if;
  v_key := 'adm_' || left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48);
  update adm.api_key set key_hash = encode(sha256(convert_to(v_key, 'utf8')), 'hex'), key_hint = left(v_key, 8) || '...' || right(v_key, 4) where id = p_id;
  perform adm._log(p_org, 'change', 'api_key_rolled', 'api_key', p_id::text, v_name, null, null, null, null);
  return jsonb_build_object('id', p_id, 'key', v_key);
end $$;

create or replace function adm.api_console(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform adm._api_head(p_org, 'manage API tokens');
  return jsonb_build_object(
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'key_hint', k.key_hint, 'scopes', k.scopes, 'ip_allow', k.ip_allow,
        'starts_at', k.starts_at, 'expires_at', k.expires_at, 'revoked_at', k.revoked_at, 'rate_limit', k.rate_limit, 'created_at', k.created_at,
        'last_used_at', u.last_used_at, 'last_ip', u.last_ip,
        'requests_7d', (select count(*) from adm.api_key_log l where l.key_id = k.id and l.at > now() - interval '7 days'),
        'used', coalesce((select jsonb_agg(distinct jsonb_build_object('method', l.method, 'path', regexp_replace(l.path, '/[0-9]+(?=/|$)', '/{id}', 'g')))
                            from adm.api_key_log l where l.key_id = k.id and l.at > now() - interval '30 days' and l.status < 500 and l.status not in (401, 403, 404, 429)), '[]'::jsonb)
      ) order by k.id desc)
      from (select * from adm.api_key k0 where k0.org_id = p_org order by (k0.revoked_at is null) desc, k0.id desc limit 50) k
      left join adm.api_key_use u on u.key_id = k.id), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select x.* from adm.api_key k cross join lateral (
          select l.id, l.key_id, l.at, l.method, l.path, l.status, l.ms, l.ip from adm.api_key_log l where l.key_id = k.id order by l.at desc limit 200) x
        where k.org_id = p_org order by x.id desc limit 200) r), '[]'::jsonb),
    'hooks', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'url', w.url, 'description', w.description, 'events', w.events, 'secret_hint', w.secret_hint,
        'active', w.active, 'fail_streak', w.fail_streak, 'disabled_reason', w.disabled_reason) order by w.id)
      from adm.webhook_endpoint w where w.org_id = p_org), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'endpoint_id', d.endpoint_id, 'event', d.event, 'status', d.status, 'attempts', d.attempts,
        'http_status', d.http_status, 'last_error', d.last_error, 'created_at', d.created_at, 'next_attempt_at', d.next_attempt_at) order by d.id desc)
      from (select * from adm.webhook_delivery d0 where d0.org_id = p_org order by d0.id desc limit 60) d), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------------ webhooks
create or replace function adm.webhook_endpoint_add(p_org uuid, p_url text, p_events text[], p_desc text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ev text[]; v_sid uuid;
begin
  perform adm._api_head(p_org, 'manage webhooks');
  if not adm.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if not adm._webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (adm._webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from adm.webhook_endpoint w where w.org_id = p_org) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'admwh:' || p_org || ':' || gen_random_uuid(), 'Eternity Admissions webhook signing secret');
  insert into adm.webhook_endpoint (org_id, url, description, events, secret_id, secret_hint)
  values (p_org, btrim(p_url), left(nullif(btrim(p_desc), ''), 120), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  perform adm._log(p_org, 'change', 'webhook_added', 'webhook_endpoint', v_id::text, btrim(p_url), null, null, null, jsonb_build_object('events', v_ev));
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function adm.webhook_endpoint_update(p_org uuid, p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev text[]; v_url text;
begin
  perform adm._api_head(p_org, 'manage webhooks');
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (adm._webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update adm.webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.org_id = p_org and w.id = p_id returning w.url into v_url;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform adm._log(p_org, 'change', 'webhook_changed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

create or replace function adm.webhook_endpoint_rotate(p_org uuid, p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_sid uuid; v_url text;
begin
  perform adm._api_head(p_org, 'manage webhooks');
  select w.secret_id, w.url into v_sid, v_url from adm.webhook_endpoint w where w.org_id = p_org and w.id = p_id;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update adm.webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  perform adm._log(p_org, 'change', 'webhook_secret_renewed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
  return v_sec;
end $$;

create or replace function adm.webhook_endpoint_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_sid uuid;
begin
  perform adm._api_head(p_org, 'manage webhooks');
  delete from adm.webhook_endpoint where org_id = p_org and id = p_id returning url, secret_id into v_url, v_sid;
  if v_url is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'admwh:' || p_org || ':%'; end if;
  perform adm._log(p_org, 'change', 'webhook_removed', 'webhook_endpoint', p_id::text, v_url, null, null, null, null);
end $$;

create or replace function adm._webhook_wanted(p_org uuid, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from adm.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events))
$$;
create or replace function adm.webhook_emit(p_org uuid, p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid();
begin
  insert into adm.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, p_event, jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'org_id', p_org, 'data', p_data)
    from adm.webhook_endpoint w where w.org_id = p_org and w.active and p_event = any (w.events);
end $$;

-- settles answers of sent requests, then sends what is due (as fin.webhook_dispatch). p_org null = every organisation (cron).
create or replace function adm.webhook_dispatch(p_org uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare dl record; v_ts bigint := extract(epoch from now())::bigint; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  if not exists (select 1 from adm.webhook_delivery d where d.status in ('pending', 'sending') and (p_org is null or d.org_id = p_org)) then return 0; end if;
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg, coalesce(r.status_code between 200 and 299, false) as ok
      from adm.webhook_delivery d left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_org is null or d.org_id = p_org) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update adm.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end, http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update adm.webhook_endpoint w set fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x where w.id = x.endpoint_id;
  with off as (
    update adm.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_org is null or w.org_id = p_org) returning w.id)
  update adm.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);
  for dl in
    select q.id, q.event, q.event_id, q.payload, w.url, w.secret_id
      from adm.webhook_delivery q join adm.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_org is null or q.org_id = p_org)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then update adm.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id; continue; end if;
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || dl.payload::text, v_sec, 'sha256'), 'hex');
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'EternityAdmissions-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update adm.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function adm.webhook_test(p_org uuid, p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  perform adm._api_head(p_org, 'manage webhooks');
  insert into adm.webhook_delivery (org_id, endpoint_id, event_id, event, payload)
  select p_org, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(), 'org_id', p_org,
         'data', jsonb_build_object('message', 'This is a test event from Eternity Admissions.'))
    from adm.webhook_endpoint w where w.org_id = p_org and w.id = p_id returning id into v_d;
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform adm.webhook_dispatch(p_org);
  return v_d;
end $$;
create or replace function adm.webhook_redeliver(p_org uuid, p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform adm._api_head(p_org, 'manage webhooks');
  update adm.webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where org_id = p_org and id = p_delivery and status = 'dead' and exists (select 1 from adm.webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform adm.webhook_dispatch(p_org);
end $$;
create or replace function adm.webhook_sweep(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  perform adm._api_head(p_org, 'manage webhooks');
  return adm.webhook_dispatch(p_org);
end $$;

-- event triggers (never fail the real write; a file import or the old-enquiry copy sends nothing)
create or replace function adm.wh_trg_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ev text;
begin
  begin
    if current_setting('adm.quiet', true) = 'on' or new.merged_into is not null then return null; end if;
    if tg_op = 'INSERT' then v_ev := 'lead.created';
    elsif new.stage is distinct from old.stage then v_ev := 'lead.stage_changed';
    else return null; end if;
    if adm._webhook_wanted(new.org_id, v_ev) then
      perform adm.webhook_emit(new.org_id, v_ev, jsonb_build_object('lead', jsonb_build_object('id', new.id, 'lead_no', new.lead_no, 'full_name', new.full_name,
        'phone', new.phone, 'email', new.email, 'stage', new.stage, 'programme_id', new.programme_id, 'source_id', new.source_id, 'created_at', new.created_at))
        || case when tg_op = 'UPDATE' then jsonb_build_object('previous_stage', old.stage) else '{}'::jsonb end);
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on adm.lead;
create trigger zz_webhook after insert or update of stage on adm.lead for each row execute function adm.wh_trg_lead();

create or replace function adm.wh_trg_application() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if new.status = 'submitted' and old.status is distinct from 'submitted' and adm._webhook_wanted(new.org_id, 'application.submitted') then
      perform adm.webhook_emit(new.org_id, 'application.submitted', jsonb_build_object('application', jsonb_build_object('id', new.id, 'app_no', new.app_no,
        'full_name', new.full_name, 'status', new.status, 'lead_id', new.lead_id, 'submitted_at', new.submitted_at)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on adm.application;
create trigger zz_webhook after update of status on adm.application for each row execute function adm.wh_trg_application();

-- ------------------------------------------------------------------ the API call
create or replace function adm.api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k adm.api_key; u adm.api_key_use; v_res jsonb; v_rows jsonb; v_d jsonb; v_lim integer; v_cur bigint := 0; v_id bigint; v_scope text;
  v_write boolean := p_method in ('POST', 'PATCH'); v_prev text; v_rh text; v_status integer; v_tag text;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := coalesce(p_path[2], ''); v_p3 text := lower(coalesce(p_path[3], ''));
  b jsonb := p_body; v_src bigint; v_prog bigint; v_owner uuid; v_lead adm.lead; v_task adm.task; v_stage text; v_next timestamptz; v_kind text; v_done boolean; r jsonb;
begin
  if p_token is null or p_token !~ '^adm_[0-9a-f]{48}$' then return adm._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from adm.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return adm._api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if not adm.subscribed(k.org_id) then return adm._api_err(403, 'not_subscribed', 'This organisation does not have an active Eternity Admissions plan'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return adm._api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  insert into adm.api_key_use (key_id, org_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.org_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = adm.api_key_use.total + 1,
    win_count = case when adm.api_key_use.win_start is null or adm.api_key_use.win_start < now() - interval '1 minute' then 1 else adm.api_key_use.win_count + 1 end,
    win_start = case when adm.api_key_use.win_start is null or adm.api_key_use.win_start < now() - interval '1 minute' then now() else adm.api_key_use.win_start end
  returning * into u;
  if u.win_count > k.rate_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', k.rate_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || k.rate_limit || ' a minute for this key')));
  end if;
  v_tag := 'API token "' || k.name || '"';

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    if nullif(p_q ->> 'cursor', '') is not null then
      if p_q ->> 'cursor' !~ '^[0-9]{1,18}$' then raise exception 'cursor'; end if;
      v_cur := (p_q ->> 'cursor')::bigint;
    end if;
    v_id := case when v_p2 ~ '^[0-9]{1,15}$' then v_p2::bigint end;
  exception when others then return adm._api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, id)'); end;

  v_scope := case
    when v_p1 = 'whoami' and p_method = 'GET' and v_p2 = '' then ''
    when v_p1 = 'leads' and p_method = 'GET' and v_p3 = '' and (v_p2 = '' or v_id is not null) then 'leads:read'
    when v_p1 = 'leads' and p_method = 'POST' and v_p2 = '' then 'leads:write'
    when v_p1 = 'leads' and p_method = 'PATCH' and v_id is not null and v_p3 = '' then 'leads:write'
    when v_p1 = 'leads' and p_method = 'POST' and v_id is not null and v_p3 = 'activities' then 'leads:write'
    when v_p1 = 'applications' and p_method = 'GET' and v_p3 = '' and (v_p2 = '' or v_id is not null) then 'applications:read'
    when v_p1 = 'tasks' and p_method = 'GET' and v_p2 = '' then 'tasks:read'
    when v_p1 = 'tasks' and p_method = 'POST' and v_p2 = '' then 'tasks:write'
    when v_p1 = 'tasks' and p_method = 'PATCH' and v_id is not null and v_p3 = '' then 'tasks:write'
    when v_p1 in ('sources', 'programmes') and p_method = 'GET' and v_p2 = '' then 'sources:read'
    when v_p1 = 'counsellors' and p_method = 'GET' and v_p2 = '' then 'counsellors:read'
    else null end;
  if v_scope is null then return adm._api_err(404, 'not_found', 'No such endpoint'); end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then
    perform adm._access_system(k.org_id, 'other', 'api_refused', k.id::text, left(k.name || ' needs ' || v_scope, 160), null);
    return adm._api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access')
           || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
  end if;
  if v_write then
    if not adm.writable(k.org_id) then return adm._api_err(402, 'read_only', 'This organisation''s trial or plan has ended, so Eternity Admissions is read-only'); end if;
    if b is null or jsonb_typeof(b) <> 'object' then return adm._api_err(400, 'bad_body', 'Send a JSON object'); end if;
    if p_idem is not null then
      if char_length(p_idem) > 80 then return adm._api_err(400, 'bad_idempotency_key', 'Idempotency-Key is at most 80 characters'); end if;
      v_rh := encode(sha256(convert_to(p_method || ' ' || array_to_string(p_path, '/') || ' ' || b::text, 'utf8')), 'hex');
      select jsonb_build_object('status', i.status, 'body', i.body, 'replay', true), i.req_hash into v_res, v_prev from adm.api_idem i where i.key_id = k.id and i.idem = p_idem;
      if v_res is not null then
        if v_prev is distinct from v_rh then return adm._api_err(422, 'idempotency_conflict', 'This Idempotency-Key was already used with a different request'); end if;
        return v_res || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
      end if;
    end if;
  end if;

  begin
    -- ================================================================== reads
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'organisation', (select coalesce(s.brand_name, s.display_name, o.name) from core.organisation o left join adm.settings s on s.org_id = o.id where o.id = k.org_id)));

    elsif v_p1 = 'leads' and p_method = 'GET' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select l.id, l.lead_no, l.full_name, l.phone, l.alt_phone, l.email, l.city, l.state, l.parent_name, pr.code as programme_code, pr.name as programme,
               l.source_id, so.name as source, l.utm, l.stage, l.temperature, l.score, l.owner_id,
               (select coalesce(nullif(a.raw_user_meta_data ->> 'full_name', ''), a.email) from auth.users a where a.id = l.owner_id) as owner,
               l.next_follow_up_at, l.last_contact_at, l.attempts, l.lost_reason, l.created_at, l.updated_at
          from adm.lead l left join adm.programme pr on pr.id = l.programme_id left join adm.source so on so.id = l.source_id
         where l.org_id = k.org_id and l.merged_into is null and l.id > v_cur and (v_id is null or l.id = v_id)
           and (p_q ->> 'stage' is null or l.stage = p_q ->> 'stage')
           and (p_q ->> 'temperature' is null or l.temperature = p_q ->> 'temperature')
           and (p_q ->> 'source_id' is null or l.source_id = (p_q ->> 'source_id')::bigint)
           and (p_q ->> 'programme_code' is null or pr.code = upper(p_q ->> 'programme_code'))
           and (p_q ->> 'owner_id' is null or l.owner_id = (p_q ->> 'owner_id')::uuid)
           and (p_q ->> 'phone' is null or l.phone = adm._norm_phone(p_q ->> 'phone'))
           and (p_q ->> 'email' is null or l.email = adm._norm_email(p_q ->> 'email'))
           and (p_q ->> 'q' is null or l.full_name ilike '%' || replace(replace(left(p_q ->> 'q', 60), '%', ''), '_', '') || '%')
           and (p_q ->> 'updated_since' is null or l.updated_at >= (p_q ->> 'updated_since')::timestamptz)
           and (p_q ->> 'follow_up_before' is null or l.next_follow_up_at < (p_q ->> 'follow_up_before')::timestamptz)
         order by l.id limit v_lim + 1) x;
      if v_id is not null then
        v_d := v_rows -> 0;
        if v_d is not null then
          v_d := v_d || jsonb_build_object('activities', coalesce((select jsonb_agg(to_jsonb(t) order by t.at desc) from (
            select a.id, a.at, a.by_name, a.kind, a.outcome, a.note, a.next_follow_up_at from adm.activity a where a.lead_id = v_id and a.org_id = k.org_id order by a.at desc limit 50) t), '[]'));
        end if;
        v_res := case when v_d is null then adm._api_err(404, 'not_found', 'Lead not found') else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_d)) end;
      else v_res := jsonb_build_object('status', 200, 'body', adm._api_page(v_rows, v_lim)); end if;

    elsif v_p1 = 'applications' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select ap.id, ap.app_no, ap.status, ap.full_name, ap.phone, who.email, ap.lead_id,
               (select p.code from adm.programme p where p.id = ap.programme1_id) as programme_code,
               (select p.code from adm.programme p where p.id = ap.programme2_id) as programme2_code,
               ap.fee_status, ap.docs_ok, ap.submitted_at, ap.admitted_at, ap.created_at, ap.updated_at
          from adm.application ap join adm.applicant who on who.id = ap.applicant_id
         where ap.org_id = k.org_id and ap.id > v_cur and (v_id is null or ap.id = v_id)
           and (p_q ->> 'status' is null or ap.status = p_q ->> 'status')
           and (p_q ->> 'lead_id' is null or ap.lead_id = (p_q ->> 'lead_id')::bigint)
           and (p_q ->> 'updated_since' is null or ap.updated_at >= (p_q ->> 'updated_since')::timestamptz)
         order by ap.id limit v_lim + 1) x;
      v_res := case when v_id is null then jsonb_build_object('status', 200, 'body', adm._api_page(v_rows, v_lim))
                    when v_rows -> 0 is null then adm._api_err(404, 'not_found', 'Application not found')
                    else jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows -> 0)) end;

    elsif v_p1 = 'tasks' and p_method = 'GET' then
      v_done := coalesce((p_q ->> 'done')::boolean, false);
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select t.id, t.lead_id, l.lead_no, l.full_name as lead_name, t.title, t.due_at, t.owner_id,
               (select coalesce(nullif(a.raw_user_meta_data ->> 'full_name', ''), a.email) from auth.users a where a.id = t.owner_id) as owner, t.done_at, t.created_at
          from adm.task t join adm.lead l on l.id = t.lead_id
         where t.org_id = k.org_id and t.id > v_cur and (t.done_at is not null) = v_done
           and (p_q ->> 'lead_id' is null or t.lead_id = (p_q ->> 'lead_id')::bigint)
           and (p_q ->> 'owner_id' is null or t.owner_id = (p_q ->> 'owner_id')::uuid)
           and (p_q ->> 'due_before' is null or t.due_at < (p_q ->> 'due_before')::timestamptz)
         order by t.id limit v_lim + 1) x;
      v_res := jsonb_build_object('status', 200, 'body', adm._api_page(v_rows, v_lim));

    elsif v_p1 = 'sources' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select s.id, s.kind, s.name, s.campaign, s.utm_source, s.utm_medium, s.utm_campaign, s.cost, s.starts_on, s.ends_on, s.is_active
          from adm.source s where s.org_id = k.org_id and s.id > v_cur order by s.id limit v_lim + 1) x;
      v_res := jsonb_build_object('status', 200, 'body', adm._api_page(v_rows, v_lim));

    elsif v_p1 = 'programmes' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select p.id, p.code, p.name, p.level, p.campus, p.department, p.intake, p.is_open
          from adm.programme p where p.org_id = k.org_id and p.id > v_cur order by p.id limit v_lim + 1) x;
      v_res := jsonb_build_object('status', 200, 'body', adm._api_page(v_rows, v_lim));

    elsif v_p1 = 'counsellors' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.name), '[]') into v_rows from (
        select g.user_id as id, coalesce(nullif(a.raw_user_meta_data ->> 'full_name', ''), a.email) as name,
               case when bool_or(g.role = 'adm_head') then 'head' else 'counsellor' end as role,
               (select count(*) from adm.lead l where l.org_id = k.org_id and l.owner_id = g.user_id and l.merged_into is null and l.stage not in ('admitted', 'lost')) as open_leads
          from adm.role_grant g join auth.users a on a.id = g.user_id
         where g.org_id = k.org_id and g.role in ('counsellor', 'adm_head') group by g.user_id, a.raw_user_meta_data, a.email limit 200) x;
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', v_rows, 'next_cursor', null));

    -- ================================================================== writes
    elsif v_p1 = 'leads' and p_method = 'POST' and v_p2 = '' then
      if coalesce((b ->> 'consent')::boolean, false) is not true then
        v_res := adm._api_err(422, 'consent_required', 'The lead must carry consent: true (the person agreed to be contacted)');
      else
        v_src := coalesce((b ->> 'source_id')::bigint, (select s.id from adm.source s where s.org_id = k.org_id and lower(s.name) = lower(btrim(b ->> 'source'))));
        if nullif(btrim(b ->> 'source'), '') is not null and v_src is null then
          v_res := adm._api_err(422, 'unknown_source', 'No source has that name (GET /sources lists them)');
        else
          r := adm._make_lead(k.org_id, jsonb_strip_nulls(jsonb_build_object(
                 'full_name', left(b ->> 'full_name', 120), 'phone', b ->> 'phone', 'alt_phone', b ->> 'alt_phone', 'email', b ->> 'email',
                 'city', left(b ->> 'city', 80), 'state', left(b ->> 'state', 60), 'parent_name', left(b ->> 'parent_name', 120),
                 'last_exam', left(b ->> 'last_exam', 80), 'last_exam_pct', b ->> 'last_exam_pct', 'programme_code', left(b ->> 'programme_code', 20),
                 'note', left(b ->> 'note', 500), 'source_id', v_src,
                 'utm', case when jsonb_typeof(b -> 'utm') = 'object' then (select jsonb_object_agg(e.k2, left(e.v2, 120)) from jsonb_each_text(b -> 'utm') e(k2, v2)
                          where e.k2 in ('utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'referrer')) end)),
               'webhook', 'consent sent through ' || v_tag, false);
          v_id := (r ->> 'id')::bigint;
          v_res := jsonb_build_object('status', case when (r ->> 'repeat')::boolean then 200 else 201 end,
                     'body', jsonb_build_object('data', jsonb_build_object('id', v_id, 'lead_no', r ->> 'lead_no', 'repeat', (r ->> 'repeat')::boolean)));
        end if;
      end if;

    elsif v_p1 = 'leads' and p_method = 'PATCH' then
      select * into v_lead from adm.lead l where l.id = v_id and l.org_id = k.org_id for update;
      v_stage := nullif(b ->> 'stage', '');
      if v_lead.id is null then v_res := adm._api_err(404, 'not_found', 'Lead not found');
      elsif v_lead.merged_into is not null then v_res := adm._api_err(422, 'merged', 'This enquiry was merged into another');
      elsif v_stage is not null and v_stage <> v_lead.stage and (v_stage not in ('new', 'contacted', 'interested', 'visit_booked', 'visited', 'lost') or v_lead.stage in ('applied', 'offered', 'admitted')) then
        v_res := adm._api_err(422, 'stage_not_allowed', 'applied, offered and admitted are set in the app');
      elsif v_stage = 'lost' and v_lead.stage <> 'lost' and coalesce(b ->> 'lost_reason', '') not in ('not_reachable', 'not_interested', 'fees', 'joined_elsewhere', 'not_eligible', 'distance', 'duplicate', 'other') then
        v_res := adm._api_err(422, 'lost_reason_required', 'lost_reason is not_reachable, not_interested, fees, joined_elsewhere, not_eligible, distance, duplicate or other');
      elsif b ? 'programme_code' and nullif(b ->> 'programme_code', '') is not null and not exists (select 1 from adm.programme p where p.org_id = k.org_id and p.code = upper(b ->> 'programme_code')) then
        v_res := adm._api_err(422, 'unknown_programme', 'Unknown programme_code');
      elsif b ? 'phone' and adm._norm_phone(b ->> 'phone') is not null and adm._norm_phone(b ->> 'phone') !~ '^[0-9]{8,15}$' then
        v_res := adm._api_err(422, 'bad_phone', 'Enter a valid phone number');
      else
        update adm.lead set
          full_name = coalesce(nullif(btrim(left(b ->> 'full_name', 120)), ''), full_name),
          phone = case when b ? 'phone' then adm._norm_phone(b ->> 'phone') else phone end,
          alt_phone = case when b ? 'alt_phone' then adm._norm_phone(b ->> 'alt_phone') else alt_phone end,
          email = case when b ? 'email' then adm._norm_email(b ->> 'email') else email end,
          city = case when b ? 'city' then nullif(btrim(left(b ->> 'city', 80)), '') else city end,
          state = case when b ? 'state' then nullif(btrim(left(b ->> 'state', 60)), '') else state end,
          parent_name = case when b ? 'parent_name' then nullif(btrim(left(b ->> 'parent_name', 120)), '') else parent_name end,
          programme_id = case when b ? 'programme_code' then (select p.id from adm.programme p where p.org_id = k.org_id and p.code = upper(b ->> 'programme_code')) else programme_id end,
          temperature = case when b ? 'temperature' then nullif(b ->> 'temperature', '') else temperature end,
          next_follow_up_at = case when coalesce(v_stage, stage) in ('lost', 'admitted') then null when b ? 'next_follow_up_at' then nullif(b ->> 'next_follow_up_at', '')::timestamptz else next_follow_up_at end,
          stage = coalesce(v_stage, stage),
          lost_reason = case when v_stage = 'lost' then coalesce(b ->> 'lost_reason', lost_reason) when v_stage is not null then null else lost_reason end,
          lost_to = case when v_stage = 'lost' then nullif(btrim(left(b ->> 'lost_to', 120)), '') when v_stage is not null then null else lost_to end
        where id = v_id;
        if v_stage is not null and v_stage <> v_lead.stage then
          insert into adm.activity (org_id, lead_id, by_name, kind, detail)
          values (k.org_id, v_id, v_tag, 'stage', jsonb_build_object('from', v_lead.stage, 'to', v_stage, 'lost_reason', b ->> 'lost_reason'));
        end if;
        v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id)));
      end if;

    elsif v_p1 = 'leads' and p_method = 'POST' then
      select * into v_lead from adm.lead l where l.id = v_id and l.org_id = k.org_id for update;
      v_kind := b ->> 'kind'; v_next := nullif(b ->> 'next_follow_up_at', '')::timestamptz;
      if v_lead.id is null then v_res := adm._api_err(404, 'not_found', 'Lead not found');
      elsif v_lead.merged_into is not null then v_res := adm._api_err(422, 'merged', 'This enquiry was merged into another');
      elsif coalesce(v_kind, '') not in ('call', 'whatsapp', 'sms', 'email', 'visit', 'note') then v_res := adm._api_err(422, 'bad_kind', 'kind is call, whatsapp, sms, email, visit or note');
      elsif v_kind = 'call' and nullif(b ->> 'outcome', '') is null then v_res := adm._api_err(422, 'outcome_required', 'A call needs an outcome');
      elsif v_kind = 'note' and nullif(btrim(b ->> 'note'), '') is null then v_res := adm._api_err(422, 'note_required', 'Write the note');
      elsif v_next is not null and v_next < now() - interval '1 day' then v_res := adm._api_err(422, 'bad_date', 'The next follow-up cannot be in the past');
      else
        insert into adm.activity (org_id, lead_id, by_name, kind, outcome, note, next_follow_up_at)
        values (k.org_id, v_id, v_tag, v_kind, case when v_kind = 'call' then b ->> 'outcome' end, left(nullif(btrim(b ->> 'note'), ''), 1000), v_next)
        returning to_jsonb(adm.activity.*) into v_d;
        update adm.lead set
          last_contact_at = case when v_kind <> 'note' then now() else last_contact_at end,
          attempts = attempts + case when v_kind = 'call' then 1 else 0 end,
          next_follow_up_at = coalesce(v_next, next_follow_up_at),
          stage = case when stage = 'new' and v_kind <> 'note' and coalesce(b ->> 'outcome', 'connected') not in ('no_answer', 'busy', 'switched_off', 'wrong_number') then 'contacted'
                       when v_kind = 'visit' and stage in ('new', 'contacted', 'interested', 'visit_booked') then 'visited' else stage end
        where id = v_id;
        v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', (v_d ->> 'id')::bigint, 'lead_id', v_id)));
      end if;

    elsif v_p1 = 'tasks' and p_method = 'POST' then
      select * into v_lead from adm.lead l where l.id = (b ->> 'lead_id')::bigint and l.org_id = k.org_id and l.merged_into is null;
      v_owner := coalesce(nullif(b ->> 'owner_id', '')::uuid, v_lead.owner_id);
      if v_lead.id is null then v_res := adm._api_err(422, 'unknown_lead', 'lead_id must be one of your open enquiries');
      elsif char_length(btrim(coalesce(b ->> 'title', ''))) not between 2 and 200 then v_res := adm._api_err(422, 'bad_title', 'title is 2 to 200 characters');
      elsif nullif(b ->> 'due_at', '') is null then v_res := adm._api_err(422, 'bad_date', 'due_at is required (ISO 8601)');
      elsif nullif(b ->> 'owner_id', '') is not null and not exists (select 1 from adm.role_grant g where g.org_id = k.org_id and g.user_id = v_owner and g.role in ('counsellor', 'adm_head')) then
        v_res := adm._api_err(422, 'unknown_owner', 'owner_id must be a counsellor (GET /counsellors)');
      else
        insert into adm.task (org_id, lead_id, owner_id, title, due_at) values (k.org_id, v_lead.id, v_owner, btrim(b ->> 'title'), (b ->> 'due_at')::timestamptz) returning id into v_id;
        v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id)));
      end if;

    elsif v_p1 = 'tasks' and p_method = 'PATCH' then
      select * into v_task from adm.task t where t.id = v_id and t.org_id = k.org_id for update;
      if v_task.id is null then v_res := adm._api_err(404, 'not_found', 'Task not found');
      elsif b ? 'title' and char_length(btrim(coalesce(b ->> 'title', ''))) not between 2 and 200 then v_res := adm._api_err(422, 'bad_title', 'title is 2 to 200 characters');
      else
        update adm.task set
          title = case when b ? 'title' then btrim(b ->> 'title') else title end,
          due_at = coalesce(nullif(b ->> 'due_at', '')::timestamptz, due_at),
          done_at = case when b ? 'done' then case when (b ->> 'done')::boolean then coalesce(done_at, now()) end else done_at end,
          done_by = case when b ? 'done' and not (b ->> 'done')::boolean then null else done_by end
        where id = v_id;
        v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id)));
      end if;
    end if;
    if v_res is null then v_res := adm._api_err(404, 'not_found', 'No such endpoint'); end if;
  exception when others then
    v_res := case when sqlstate in ('22P02', '22007', '22008', '22003', '23502', '23514', '23505', '23503', 'P0001') then adm._api_err(422, 'refused', left(sqlerrm, 300))
                  else adm._api_err(500, 'server_error', 'The request could not be completed') end;
  end;

  v_status := (v_res ->> 'status')::int;
  if v_p1 <> 'whoami' then
    perform adm._access_system(k.org_id, case when v_write then 'other' else 'view' end, 'api_' || v_p1, v_id::text,
      left(k.name || ' ' || p_method || ' /' || array_to_string(p_path, '/'), 160), jsonb_build_object('status', v_status));
  end if;
  if v_write and p_idem is not null and v_status < 500 then
    insert into adm.api_idem (key_id, idem, req_hash, status, body) values (k.id, p_idem, v_rh, v_status, v_res -> 'body') on conflict do nothing;
  end if;
  return v_res || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
end $$;

create or replace function adm.api_call_logged(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_t0 timestamptz := clock_timestamp(); v_res jsonb; v_key bigint; v_start timestamptz;
begin
  if p_token is not null then
    select k.id, k.starts_at into v_key, v_start from adm.api_key k where k.key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  end if;
  if v_start > now() then v_res := adm._api_err(401, 'token_not_active', 'This token is not active yet');
  else v_res := adm.api_call(p_token, p_ip, p_method, p_path, p_q, p_body, p_idem); end if;
  if v_key is not null then
    begin
      insert into adm.api_key_log (key_id, method, path, status, ms, ip)
      values (v_key, left(coalesce(p_method, ''), 8), left('/' || array_to_string(p_path, '/'), 200), coalesce((v_res ->> 'status')::int, 200),
              greatest(0, round(extract(epoch from clock_timestamp() - v_t0) * 1000))::int, left(p_ip, 45));
      if random() < 0.01 then delete from adm.api_key_log l where l.key_id = v_key and l.at < now() - interval '90 days'; end if;
    exception when others then raise warning 'API request log failed: %', sqlerrm;
    end;
  end if;
  return v_res;
end $$;

-- ------------------------------------------------------------------ rights
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'adm' and (p.proname like 'api\_%' or p.proname like '\_api\_%' or p.proname like 'webhook\_%' or p.proname like '\_webhook\_%' or p.proname like 'wh\_trg\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
grant execute on function adm.api_console(uuid), adm.api_token_create(uuid, text, text[], text[], timestamptz, timestamptz, integer),
  adm.api_key_revoke(uuid, bigint), adm.api_key_narrow(uuid, bigint, text[]), adm.api_key_roll(uuid, bigint),
  adm.webhook_endpoint_add(uuid, text, text[], text), adm.webhook_endpoint_update(uuid, bigint, text[], boolean), adm.webhook_endpoint_rotate(uuid, bigint),
  adm.webhook_endpoint_remove(uuid, bigint), adm.webhook_test(uuid, bigint), adm.webhook_redeliver(uuid, bigint), adm.webhook_sweep(uuid) to authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('adm-webhook-dispatch', 'adm-api-purge');
  perform cron.schedule('adm-webhook-dispatch', '* * * * *', 'select adm.webhook_dispatch(null)');
  perform cron.schedule('adm-api-purge', '35 21 * * *',
    $q$delete from adm.webhook_delivery where created_at < now() - interval '30 days' and status in ('delivered', 'dead'); delete from adm.api_idem where created_at < now() - interval '24 hours'$q$);
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
