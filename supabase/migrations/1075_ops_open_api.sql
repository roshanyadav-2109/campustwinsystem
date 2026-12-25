-- 1075: open API (/api/v1), webhooks and the developer console for Eternity Operations (25 Dec 2026). Pattern of 0512 + 1072.
--   ops.api_key / api_key_use        tokens per institution (stored only as a SHA-256 hash), scopes, IP allow-list, start and end date
--   app.ops_api_key_log              one row per API request, kept 90 days
--   ops.api_idem                     answers kept 24 h for the Idempotency-Key header on writes
--   public.ops_api_call_logged       what /api/v1 calls (service role only): checks the token, does the work (ops_api_call), writes the log
--   ops.webhook_endpoint / delivery  signed HTTPS events (secret in Vault)
-- Managed by whoever may manage Operations (app.ops_admin: office, principal, IT coordinator, Operations Head).
-- Books are lent and taken back through public.ops_lib_issue / ops_lib_return AS THE PERSON WHO MADE THE TOKEN, so every library rule
-- and that person's current rights apply. Never given out: phone numbers, ID proofs, visitor photos, fees, login details.
-- Safe to run twice.
begin;

-- ------------------------------------------------------------------ tables
create table if not exists ops.api_key (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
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
create index if not exists ops_api_key_school on ops.api_key (school_id);
create table if not exists ops.api_key_use (
  key_id       bigint primary key references ops.api_key(id) on delete cascade,
  school_id    bigint not null,
  last_used_at timestamptz,
  last_ip      text,
  win_start    timestamptz,
  win_count    integer not null default 0,
  total        bigint not null default 0
);
-- no tenant column on purpose: these rows belong to their key
create table if not exists app.ops_api_key_log (
  id     bigint generated always as identity primary key,
  key_id bigint not null references ops.api_key(id) on delete cascade,
  at     timestamptz not null default now(),
  method text not null,
  path   text not null,
  status integer not null,
  ms     integer not null default 0,
  ip     text
);
create index if not exists ops_api_key_log_key on app.ops_api_key_log (key_id, at desc);
create table if not exists ops.api_idem (
  key_id     bigint not null references ops.api_key(id) on delete cascade,
  idem       text not null check (char_length(idem) between 1 and 80),
  req_hash   text not null,
  status     integer not null,
  body       jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem)
);
create index if not exists ops_api_idem_old on ops.api_idem (created_at);
create table if not exists ops.webhook_endpoint (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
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
create index if not exists ops_webhook_endpoint_school on ops.webhook_endpoint (school_id) where active;
create table if not exists ops.webhook_delivery (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
  endpoint_id     bigint not null references ops.webhook_endpoint(id) on delete cascade,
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
create index if not exists ops_webhook_delivery_due on ops.webhook_delivery (next_attempt_at) where status in ('pending', 'sending');
create index if not exists ops_webhook_delivery_school on ops.webhook_delivery (school_id, id desc);
create index if not exists ops_webhook_delivery_endpoint on ops.webhook_delivery (endpoint_id);

do $$ declare t text; begin
  foreach t in array array['api_key', 'api_key_use', 'api_idem', 'webhook_endpoint', 'webhook_delivery'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('revoke all on ops.%I from public, anon, authenticated', t);
    execute format('grant all on ops.%I to service_role', t);
  end loop;
  foreach t in array array['api_key', 'api_key_use', 'webhook_endpoint', 'webhook_delivery'] loop
    execute format('drop policy if exists tenant_isolation on ops.%I', t);
    execute format('create policy tenant_isolation on ops.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
  end loop;
end $$;
alter table app.ops_api_key_log enable row level security;
revoke all on app.ops_api_key_log from public, anon, authenticated;
grant select, insert, delete on app.ops_api_key_log to service_role;
drop trigger if exists aaa_closure_guard on ops.webhook_delivery;
create trigger aaa_closure_guard before insert or update or delete on ops.webhook_delivery for each row execute function core.closure_guard('skip', 'school_id');
drop trigger if exists trg_log_change on ops.api_key;
create trigger trg_log_change after insert or update or delete on ops.api_key for each row execute function public.log_change('API token');
drop trigger if exists trg_log_change on ops.webhook_endpoint;
create trigger trg_log_change after insert or update of url, events, active, secret_hint, description or delete on ops.webhook_endpoint for each row execute function public.log_change('Webhook address');

-- ------------------------------------------------------------------ helpers
create or replace function app._ops_api_scopes() returns text[] language sql immutable set search_path = '' as $$
  select array['hostels:read', 'mess:read', 'transport:read', 'library:read', 'library:write', 'visitors:read', 'visitors:write', 'stores:read', 'facilities:read']
$$;
create or replace function app._ops_webhook_events() returns text[] language sql immutable set search_path = '' as $$
  select array['visitor.checked_in', 'visitor.checked_out', 'book.issued', 'book.returned', 'maintenance.requested']
$$;
create or replace function app._ops_dev_school(p_what text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint := public.current_school_id();
begin
  if v is null or not coalesce(app.ops_admin(), false) then
    raise exception 'Only the office, the principal, the Operations head or the IT coordinator can %', p_what using errcode = '42501'; end if;
  return v;
end $$;

-- ------------------------------------------------------------------ tokens
create or replace function public.ops_api_key_create(p_name text, p_scopes text[], p_ip_allow text[], p_expires timestamptz, p_rate integer default 300)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('create API tokens'); v_key text; v_id bigint; v_ips cidr[]; v_sc text[];
begin
  v_key := 'ops_' || left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48);
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the token a name (up to 80 characters)'; end if;
  select array_agg(distinct s order by s) into v_sc from unnest(p_scopes) s where s = any (app._ops_api_scopes());
  if v_sc is null or cardinality(v_sc) <> (select count(distinct s) from unnest(p_scopes) s) then raise exception 'Choose at least one valid access'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 300) not between 10 and 3000 then raise exception 'The rate limit is 10 to 3000 calls a minute'; end if;
  if (select count(*) from ops.api_key k where k.school_id = v_school and k.revoked_at is null) >= 20 then raise exception 'At most 20 active tokens; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into ops.api_key (school_id, name, key_hash, key_hint, scopes, ip_allow, expires_at, rate_limit)
  values (v_school, btrim(p_name), encode(sha256(convert_to(v_key, 'utf8')), 'hex'), left(v_key, 8) || '...' || right(v_key, 4), v_sc, v_ips, p_expires, coalesce(p_rate, 300)) returning id into v_id;
  insert into ops.api_key_use (key_id, school_id) values (v_id, v_school);
  return jsonb_build_object('id', v_id, 'key', v_key);
end $$;

create or replace function public.ops_api_token_create(p_name text, p_scopes text[], p_ip_allow text[], p_starts timestamptz, p_expires timestamptz, p_rate integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_res jsonb;
begin
  if p_expires is null then raise exception 'Choose an end date'; end if;
  if p_starts is not null and p_starts >= p_expires then raise exception 'The start date must be before the end date'; end if;
  v_res := public.ops_api_key_create(p_name, p_scopes, p_ip_allow, p_expires, coalesce(p_rate, 300));
  if p_starts > now() then update ops.api_key set starts_at = p_starts where id = (v_res ->> 'id')::bigint; end if;
  return v_res;
end $$;

create or replace function public.ops_api_key_revoke(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('revoke API tokens');
begin
  update ops.api_key set revoked_at = now() where school_id = v_school and id = p_id and revoked_at is null;
  if not found then raise exception 'Token not found or already revoked'; end if;
end $$;

create or replace function public.ops_api_key_narrow(p_id bigint, p_scopes text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage API tokens'); v_old text[]; v_new text[]; v_found bigint;
begin
  select k.scopes, k.id into v_old, v_found from ops.api_key k where k.school_id = v_school and k.id = p_id and k.revoked_at is null for update;
  if v_found is null then raise exception 'Token not found or revoked'; end if;
  select array_agg(distinct s order by s) into v_new from unnest(p_scopes) s;
  if v_new is null or not v_new <@ v_old then raise exception 'Permissions can only be removed, and at least one must stay'; end if;
  update ops.api_key set scopes = v_new where id = p_id;
end $$;

create or replace function public.ops_api_key_roll(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage API tokens'); v_key text;
begin
  v_key := 'ops_' || left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48);
  update ops.api_key set key_hash = encode(sha256(convert_to(v_key, 'utf8')), 'hex'), key_hint = left(v_key, 8) || '...' || right(v_key, 4)
   where school_id = v_school and id = p_id and revoked_at is null and (expires_at is null or expires_at > now());
  if not found then raise exception 'Only an active token can be rolled'; end if;
  return jsonb_build_object('id', p_id, 'key', v_key);
end $$;

create or replace function public.ops_api_console() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('see API tokens');
begin
  return jsonb_build_object(
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'key_hint', k.key_hint, 'scopes', k.scopes, 'ip_allow', k.ip_allow,
        'starts_at', k.starts_at, 'expires_at', k.expires_at, 'revoked_at', k.revoked_at, 'rate_limit', k.rate_limit, 'created_at', k.created_at,
        'last_used_at', u.last_used_at, 'last_ip', u.last_ip,
        'requests_7d', (select count(*) from app.ops_api_key_log l where l.key_id = k.id and l.at > now() - interval '7 days'),
        'used', coalesce((select jsonb_agg(distinct jsonb_build_object('method', l.method, 'path', regexp_replace(l.path, '/[0-9]+(?=/|$)', '/{id}', 'g')))
                            from app.ops_api_key_log l where l.key_id = k.id and l.at > now() - interval '30 days' and l.status < 500 and l.status not in (401, 403, 404, 429)), '[]'::jsonb)
      ) order by k.id desc)
      from (select * from ops.api_key k0 where k0.school_id = v_school order by (k0.revoked_at is null) desc, k0.id desc limit 50) k
      left join ops.api_key_use u on u.key_id = k.id), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select x.* from ops.api_key k cross join lateral (
          select l.id, l.key_id, l.at, l.method, l.path, l.status, l.ms, l.ip from app.ops_api_key_log l where l.key_id = k.id order by l.at desc limit 200) x
        where k.school_id = v_school order by x.id desc limit 200) r), '[]'::jsonb),
    'hooks', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'url', w.url, 'description', w.description, 'events', w.events, 'secret_hint', w.secret_hint,
        'active', w.active, 'fail_streak', w.fail_streak, 'disabled_reason', w.disabled_reason) order by w.id)
      from ops.webhook_endpoint w where w.school_id = v_school), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'endpoint_id', d.endpoint_id, 'event', d.event, 'status', d.status, 'attempts', d.attempts,
        'http_status', d.http_status, 'last_error', d.last_error, 'created_at', d.created_at, 'next_attempt_at', d.next_attempt_at) order by d.id desc)
      from (select * from ops.webhook_delivery d0 where d0.school_id = v_school order by d0.id desc limit 60) d), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------------ webhooks
create or replace function public.ops_webhook_add(p_url text, p_events text[], p_desc text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage webhooks'); v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_ev text[]; v_sid uuid;
begin
  if not public._ct_webhook_url_ok(btrim(p_url)) then raise exception 'Enter a public https:// address with a host name (no IP numbers or internal names)'; end if;
  select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (app._ops_webhook_events());
  if v_ev is null then raise exception 'Choose at least one event'; end if;
  if (select count(*) from ops.webhook_endpoint w where w.school_id = v_school) >= 10 then raise exception 'At most 10 webhook addresses'; end if;
  v_sid := vault.create_secret(v_sec, 'opswh:' || v_school || ':' || gen_random_uuid(), 'Eternity Operations webhook signing secret');
  insert into ops.webhook_endpoint (school_id, url, description, events, secret_id, secret_hint)
  values (v_school, btrim(p_url), left(nullif(btrim(p_desc), ''), 120), v_ev, v_sid, right(v_sec, 4)) returning id into v_id;
  return jsonb_build_object('id', v_id, 'secret', v_sec);
end $$;

create or replace function public.ops_webhook_update(p_id bigint, p_events text[], p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage webhooks'); v_ev text[];
begin
  if p_events is not null then
    select array_agg(distinct e order by e) into v_ev from unnest(p_events) e where e = any (app._ops_webhook_events());
    if v_ev is null then raise exception 'Choose at least one event'; end if;
  end if;
  update ops.webhook_endpoint w set events = coalesce(v_ev, w.events), active = coalesce(p_active, w.active),
         fail_streak = case when p_active is true then 0 else w.fail_streak end,
         disabled_reason = case when p_active is true then null else w.disabled_reason end,
         disabled_at = case when p_active is true then null else w.disabled_at end
   where w.school_id = v_school and w.id = p_id;
  if not found then raise exception 'Webhook address not found'; end if;
end $$;

create or replace function public.ops_webhook_rotate(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage webhooks'); v_sec text := 'whsec_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_sid uuid; v_found bigint;
begin
  select w.secret_id, w.id into v_sid, v_found from ops.webhook_endpoint w where w.school_id = v_school and w.id = p_id;
  if v_found is null then raise exception 'Webhook address not found'; end if;
  perform vault.update_secret(v_sid, v_sec);
  update ops.webhook_endpoint set secret_hint = right(v_sec, 4) where id = p_id;
  return v_sec;
end $$;

create or replace function public.ops_webhook_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage webhooks'); v_sid uuid; v_found bigint;
begin
  delete from ops.webhook_endpoint where school_id = v_school and id = p_id returning secret_id, id into v_sid, v_found;
  if v_found is null then raise exception 'Webhook address not found'; end if;
  if v_sid is not null then delete from vault.secrets where id = v_sid and name like 'opswh:' || v_school || ':%'; end if;
end $$;

create or replace function app._ops_webhook_wanted(p_school bigint, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ops.webhook_endpoint w where w.school_id = p_school and w.active and p_event = any (w.events))
$$;
create or replace function app._ops_webhook_emit(p_school bigint, p_event text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ev uuid := gen_random_uuid();
begin
  insert into ops.webhook_delivery (school_id, endpoint_id, event_id, event, payload)
  select p_school, w.id, v_ev, p_event, jsonb_build_object('id', v_ev, 'type', p_event, 'created_at', now(), 'institution', (select s.slug from public.school s where s.id = p_school), 'data', p_data)
    from ops.webhook_endpoint w where w.school_id = p_school and w.active and p_event = any (w.events);
end $$;

create or replace function public.ops_webhook_dispatch(p_school bigint default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare dl record; v_ts bigint := extract(epoch from now())::bigint; v_sec text; v_sig text; v_req bigint; v_n integer := 0;
begin
  if not exists (select 1 from ops.webhook_delivery d where d.status in ('pending', 'sending') and (p_school is null or d.school_id = p_school)) then return 0; end if;
  with s as (
    select d.id, d.endpoint_id, d.attempts, r.status_code, r.timed_out, r.error_msg, coalesce(r.status_code between 200 and 299, false) as ok
      from ops.webhook_delivery d left join net._http_response r on r.id = d.request_id
     where d.status = 'sending' and (p_school is null or d.school_id = p_school) and (r.id is not null or d.sent_at < now() - interval '10 minutes')
     for update of d skip locked),
  u as (
    update ops.webhook_delivery d set
      status = case when s.ok then 'delivered' when s.attempts >= 8 then 'dead' else 'pending' end,
      delivered_at = case when s.ok then now() end, http_status = s.status_code,
      last_error = case when s.ok then null when s.status_code is not null then 'HTTP ' || s.status_code
                        else left(coalesce(s.error_msg, case when s.timed_out then 'Timed out' else 'No answer' end), 200) end,
      next_attempt_at = now() + (case s.attempts when 1 then 60 when 2 then 300 when 3 then 900 when 4 then 3600 when 5 then 10800 when 6 then 21600 else 43200 end) * interval '1 second'
    from s where d.id = s.id returning d.endpoint_id, s.ok)
  update ops.webhook_endpoint w set fail_streak = case when x.good > 0 and x.bad = 0 then 0 else w.fail_streak + x.bad end
  from (select endpoint_id, count(*) filter (where ok) good, count(*) filter (where not ok) bad from u group by endpoint_id) x where w.id = x.endpoint_id;
  with off as (
    update ops.webhook_endpoint w set active = false, disabled_at = now(), disabled_reason = 'Switched off after ' || w.fail_streak || ' failed deliveries in a row'
     where w.active and w.fail_streak >= 10 and (p_school is null or w.school_id = p_school) returning w.id)
  update ops.webhook_delivery d set status = 'dead', last_error = coalesce(d.last_error, '') || ' (address switched off)'
   where d.status in ('pending', 'sending') and d.endpoint_id in (select id from off);
  for dl in
    select q.id, q.event, q.event_id, q.payload, w.url, w.secret_id
      from ops.webhook_delivery q join ops.webhook_endpoint w on w.id = q.endpoint_id and w.active
     where q.status = 'pending' and q.next_attempt_at <= now() and (p_school is null or q.school_id = p_school)
     order by q.next_attempt_at limit 200 for update of q skip locked
  loop
    select ds.decrypted_secret into v_sec from vault.decrypted_secrets ds where ds.id = dl.secret_id;
    if v_sec is null then update ops.webhook_delivery set status = 'dead', last_error = 'Signing secret missing' where id = dl.id; continue; end if;
    v_sig := 'v1=' || encode(extensions.hmac(v_ts::text || '.' || dl.payload::text, v_sec, 'sha256'), 'hex');
    v_req := net.http_post(url := dl.url, body := dl.payload,
      headers := jsonb_build_object('Content-Type', 'application/json', 'User-Agent', 'EternityOperations-Webhooks/1',
        'X-Eternity-Event', dl.event, 'X-Eternity-Delivery', dl.event_id::text, 'X-Eternity-Timestamp', v_ts::text, 'X-Eternity-Signature', v_sig),
      timeout_milliseconds := 8000);
    update ops.webhook_delivery set status = 'sending', attempts = attempts + 1, request_id = v_req, sent_at = now() where id = dl.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.ops_webhook_test(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage webhooks'); v_ev uuid := gen_random_uuid(); v_d bigint;
begin
  insert into ops.webhook_delivery (school_id, endpoint_id, event_id, event, payload)
  select v_school, w.id, v_ev, 'test.ping', jsonb_build_object('id', v_ev, 'type', 'test.ping', 'created_at', now(),
         'institution', (select s.slug from public.school s where s.id = v_school), 'data', jsonb_build_object('message', 'This is a test event from Eternity Operations.'))
    from ops.webhook_endpoint w where w.school_id = v_school and w.id = p_id returning id into v_d;
  if v_d is null then raise exception 'Webhook address not found'; end if;
  perform public.ops_webhook_dispatch(v_school);
  return v_d;
end $$;
create or replace function public.ops_webhook_redeliver(p_delivery bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := app._ops_dev_school('manage webhooks');
begin
  update ops.webhook_delivery set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null
   where school_id = v_school and id = p_delivery and status = 'dead' and exists (select 1 from ops.webhook_endpoint w where w.id = endpoint_id and w.active);
  if not found then raise exception 'Only a failed delivery to a switched-on address can be sent again'; end if;
  perform public.ops_webhook_dispatch(v_school);
end $$;

-- event triggers (never fail the real write)
create or replace function app._ops_wh_visitor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ev text;
begin
  begin
    if tg_op = 'INSERT' then v_ev := 'visitor.checked_in';
    elsif old.out_at is null and new.out_at is not null then v_ev := 'visitor.checked_out';
    else return null; end if;
    if app._ops_webhook_wanted(new.school_id, v_ev) then
      perform app._ops_webhook_emit(new.school_id, v_ev, jsonb_build_object('visitor', jsonb_build_object('id', new.id, 'name', new.name, 'purpose', new.purpose,
        'meeting', new.meeting, 'badge_no', new.badge_no, 'gate_id', new.ops_unit_id, 'in_at', new.in_at, 'out_at', new.out_at)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on ops.visitor;
create trigger zz_webhook after insert or update of out_at on ops.visitor for each row execute function app._ops_wh_visitor();

create or replace function app._ops_wh_library() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ev text;
begin
  begin
    if tg_op = 'INSERT' then v_ev := 'book.issued';
    elsif old.returned_on is null and new.returned_on is not null then v_ev := 'book.returned';
    else return null; end if;
    if app._ops_webhook_wanted(new.school_id, v_ev) then
      perform app._ops_webhook_emit(new.school_id, v_ev, jsonb_build_object('issue', jsonb_build_object('id', new.id, 'book_id', new.book_id,
        'title', (select b.title from ops.library_book b where b.id = new.book_id), 'student_id', new.student_id, 'staff_id', new.staff_id,
        'issued_on', new.issued_on, 'due_on', new.due_on, 'returned_on', new.returned_on, 'fine_amount', new.fine_amount)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on ops.library_issue;
create trigger zz_webhook after insert or update of returned_on on ops.library_issue for each row execute function app._ops_wh_library();

create or replace function app._ops_wh_maintenance() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if app._ops_webhook_wanted(new.school_id, 'maintenance.requested') then
      perform app._ops_webhook_emit(new.school_id, 'maintenance.requested', jsonb_build_object('request', jsonb_build_object('id', new.id, 'category', new.category,
        'priority', new.priority, 'title', new.title, 'location', new.location, 'status', new.status, 'created_at', new.created_at)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm; end;
  return null;
end $$;
drop trigger if exists zz_webhook on ops.maintenance_request;
create trigger zz_webhook after insert on ops.maintenance_request for each row execute function app._ops_wh_maintenance();

-- ------------------------------------------------------------------ the API call
create or replace function public.ops_api_call(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k ops.api_key; u ops.api_key_use; v_res jsonb; v_rows jsonb; v_lim integer; v_cur bigint := 0; v_id bigint; v_scope text; v_area text;
  v_write boolean := p_method in ('POST', 'PATCH'); v_prev text; v_rh text; v_status integer; b jsonb := p_body;
  v_p1 text := lower(coalesce(p_path[1], '')); v_p2 text := lower(coalesce(p_path[2], '')); v_p3 text := coalesce(p_path[3], '');
  v_today date := (now() at time zone 'Asia/Kolkata')::date; v_from date; v_to date; v_year bigint; v_slug text;
  v_claims text; v_headers text; v_member bigint; v_kind text; v_branch bigint; v_gate bigint; v_st text; j jsonb;
begin
  if p_token is null or p_token !~ '^ops_[0-9a-f]{48}$' then return public._ct_api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  select * into k from ops.api_key where key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then
    return public._ct_api_err(401, 'invalid_key', 'The API key is missing or not valid'); end if;
  if public.sc_status_off(k.school_id) then return public._ct_api_err(403, 'suspended', 'This institution is not active'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0
     and not (coalesce(p_ip, '') ~ '^[0-9a-fA-F:.]+$' and exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a)) then
    return public._ct_api_err(403, 'ip_not_allowed', 'This key cannot be used from this address'); end if;

  insert into ops.api_key_use (key_id, school_id, last_used_at, last_ip, win_start, win_count, total)
  values (k.id, k.school_id, now(), left(p_ip, 45), now(), 1, 1)
  on conflict (key_id) do update set last_used_at = now(), last_ip = left(p_ip, 45), total = ops.api_key_use.total + 1,
    win_count = case when ops.api_key_use.win_start is null or ops.api_key_use.win_start < now() - interval '1 minute' then 1 else ops.api_key_use.win_count + 1 end,
    win_start = case when ops.api_key_use.win_start is null or ops.api_key_use.win_start < now() - interval '1 minute' then now() else ops.api_key_use.win_start end
  returning * into u;
  if u.win_count > k.rate_limit then
    return jsonb_build_object('status', 429, 'retry_after', greatest(1, ceil(extract(epoch from (u.win_start + interval '1 minute' - now())))::int), 'limit', k.rate_limit, 'remaining', 0,
      'body', jsonb_build_object('error', jsonb_build_object('code', 'rate_limited', 'message', 'Too many requests: ' || k.rate_limit || ' a minute for this key')));
  end if;

  begin
    v_lim := least(greatest(coalesce(nullif(p_q ->> 'limit', '')::int, 50), 1), 200);
    if nullif(p_q ->> 'cursor', '') is not null then
      if p_q ->> 'cursor' !~ '^[0-9]{1,18}$' then raise exception 'cursor'; end if;
      v_cur := (p_q ->> 'cursor')::bigint;
    end if;
    v_from := nullif(p_q ->> 'from', '')::date; v_to := nullif(p_q ->> 'to', '')::date;
    v_id := case when v_p3 ~ '^[0-9]{1,15}$' then v_p3::bigint end;
  exception when others then return public._ct_api_err(400, 'bad_param', 'A query value is not valid (limit, cursor, from, to)'); end;

  v_scope := case
    when v_p1 = 'whoami' and p_method = 'GET' and v_p2 = '' then ''
    when v_p1 = 'hostels' and p_method = 'GET' and v_p2 in ('rooms', 'allotments') and v_p3 = '' then 'hostels:read'
    when v_p1 = 'mess' and p_method = 'GET' and v_p2 in ('menus', 'attendance') and v_p3 = '' then 'mess:read'
    when v_p1 = 'transport' and p_method = 'GET' and v_p2 in ('routes', 'vehicles', 'riders') and v_p3 = '' then 'transport:read'
    when v_p1 = 'library' and p_method = 'GET' and v_p2 in ('books', 'issues') and v_p3 = '' then 'library:read'
    when v_p1 = 'library' and p_method = 'POST' and v_p2 in ('issues', 'returns') and v_p3 = '' then 'library:write'
    when v_p1 = 'gate' and p_method = 'GET' and v_p2 in ('visitors', 'log') and v_p3 = '' then 'visitors:read'
    when v_p1 = 'gate' and p_method = 'POST' and v_p2 = 'visitors' and v_p3 = '' then 'visitors:write'
    when v_p1 = 'gate' and p_method = 'PATCH' and v_p2 = 'visitors' and v_id is not null then 'visitors:write'
    when v_p1 = 'stores' and p_method = 'GET' and v_p2 = 'items' and v_p3 = '' then 'stores:read'
    when v_p1 = 'facilities' and p_method = 'GET' and v_p2 = 'requests' and v_p3 = '' then 'facilities:read'
    else null end;
  if v_scope is null then return public._ct_api_err(404, 'not_found', 'No such endpoint'); end if;
  if v_scope <> '' and not (v_scope = any (k.scopes)) then
    return public._ct_api_err(403, 'missing_scope', 'This key does not have the ' || v_scope || ' access')
           || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
  end if;
  v_area := case v_p1 when 'hostels' then 'hostel' when 'mess' then 'mess' when 'transport' then 'transport' when 'library' then 'library'
                      when 'gate' then 'gate' when 'stores' then 'inventory' when 'facilities' then 'facilities' end;
  if v_area is not null and not coalesce((app.ops_modules(k.school_id) ->> v_area)::boolean, false) then
    return public._ct_api_err(403, 'area_off', 'This institution has this Operations area switched off');
  end if;
  if v_write then
    if b is null or jsonb_typeof(b) <> 'object' then return public._ct_api_err(400, 'bad_body', 'Send a JSON object'); end if;
    if p_idem is not null then
      if char_length(p_idem) > 80 then return public._ct_api_err(400, 'bad_idempotency_key', 'Idempotency-Key is at most 80 characters'); end if;
      v_rh := encode(sha256(convert_to(p_method || ' ' || array_to_string(p_path, '/') || ' ' || b::text, 'utf8')), 'hex');
      select jsonb_build_object('status', i.status, 'body', i.body, 'replay', true), i.req_hash into v_res, v_prev from ops.api_idem i where i.key_id = k.id and i.idem = p_idem;
      if v_res is not null then
        if v_prev is distinct from v_rh then return public._ct_api_err(422, 'idempotency_conflict', 'This Idempotency-Key was already used with a different request'); end if;
        return v_res || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
      end if;
    end if;
  end if;
  select s.slug into v_slug from public.school s where s.id = k.school_id;
  select y.id into v_year from public.academic_year y where y.school_id = k.school_id and y.is_current limit 1;

  begin
    if v_p1 = 'whoami' then
      v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('key', jsonb_build_object('id', k.id, 'name', k.name, 'scopes', k.scopes, 'expires_at', k.expires_at, 'rate_limit', k.rate_limit),
        'institution', (select jsonb_build_object('name', s.name, 'slug', s.slug, 'type', s.institution_type) from public.school s where s.id = k.school_id)));

    elsif v_p1 = 'hostels' and v_p2 = 'rooms' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select r.id, r.hostel_id, h.name as hostel, r.name as room, r.floor, r.beds,
               (select count(*) from ops.hostel_allocation a where a.room_id = r.id and (a.to_date is null or a.to_date >= v_today) and coalesce(a.from_date, v_today) <= v_today) as occupied
          from ops.hostel_room r join ops.hostel h on h.id = r.hostel_id
         where r.school_id = k.school_id and r.id > v_cur and (p_q ->> 'hostel_id' is null or r.hostel_id = (p_q ->> 'hostel_id')::bigint)
         order by r.id limit v_lim + 1) x;

    elsif v_p1 = 'hostels' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select a.id, r.hostel_id, h.name as hostel, a.room_id, r.name as room, a.bed_no, a.student_id, s.admission_no, s.full_name as student, a.from_date, a.to_date
          from ops.hostel_allocation a join ops.hostel_room r on r.id = a.room_id join ops.hostel h on h.id = r.hostel_id join public.student s on s.id = a.student_id
         where a.school_id = k.school_id and a.id > v_cur and (p_q ->> 'hostel_id' is null or r.hostel_id = (p_q ->> 'hostel_id')::bigint)
           and (p_q ->> 'admission_no' is null or upper(s.admission_no) = upper(p_q ->> 'admission_no'))
           and (p_q ->> 'all' = 'true' or a.to_date is null or a.to_date >= v_today)
         order by a.id limit v_lim + 1) x;

    elsif v_p1 = 'mess' and v_p2 = 'menus' then
      v_from := coalesce(v_from, v_today); v_to := coalesce(v_to, v_from + 6);
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select m.id, m.mess_id, n.name as mess, m.on_date, m.meal, m.items, m.veg, m.note
          from ops.mess_menu m left join ops.ops_unit n on n.id = m.mess_id
         where m.school_id = k.school_id and m.id > v_cur and m.on_date between v_from and v_to and (p_q ->> 'mess_id' is null or m.mess_id = (p_q ->> 'mess_id')::bigint)
         order by m.id limit v_lim + 1) x;

    elsif v_p1 = 'mess' then
      v_to := coalesce(v_to, v_today); v_from := coalesce(v_from, v_to - 6);
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select m.id, m.mess_id, n.name as mess, m.on_date, m.meal, m.status, m.source, m.student_id, s.admission_no, m.at
          from ops.mess_meal_log m join public.student s on s.id = m.student_id left join ops.ops_unit n on n.id = m.mess_id
         where m.school_id = k.school_id and m.id > v_cur and m.on_date between v_from and v_to and (p_q ->> 'mess_id' is null or m.mess_id = (p_q ->> 'mess_id')::bigint)
         order by m.id limit v_lim + 1) x;

    elsif v_p1 = 'transport' and v_p2 = 'routes' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select r.id, r.code, r.name, r.is_active,
               coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'seq', t.seq, 'name', t.name, 'landmark', t.landmark, 'lat', t.lat, 'lng', t.lng, 'sched_am', t.sched_am, 'sched_pm', t.sched_pm) order by t.seq)
                           from ops.route_stop t where t.route_id = r.id), '[]') as stops,
               (select count(*) from ops.student_transport st where st.route_id = r.id and st.is_active and st.academic_year_id = v_year) as riders
          from ops.route r where r.school_id = k.school_id and r.id > v_cur order by r.id limit v_lim + 1) x;

    elsif v_p1 = 'transport' and v_p2 = 'vehicles' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select bs.id, bs.code, bs.registration_no, bs.capacity, bs.is_active,
               (select jsonb_agg(jsonb_build_object('route_id', r.id, 'route', r.code)) from ops.bus_assignment a join ops.route r on r.id = a.route_id
                 where a.bus_id = bs.id and a.is_active and a.academic_year_id = v_year) as routes
          from ops.bus bs where bs.school_id = k.school_id and bs.id > v_cur order by bs.id limit v_lim + 1) x;

    elsif v_p1 = 'transport' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select st.id, st.student_id, s.admission_no, s.full_name as student, st.route_id, r.code as route,
               p.name as pickup_stop, d.name as drop_stop, st.academic_year_id, st.is_active
          from ops.student_transport st join public.student s on s.id = st.student_id join ops.route r on r.id = st.route_id
          left join ops.route_stop p on p.id = st.pickup_stop_id left join ops.route_stop d on d.id = st.drop_stop_id
         where st.school_id = k.school_id and st.id > v_cur and st.is_active and st.academic_year_id = v_year
           and (p_q ->> 'route_id' is null or st.route_id = (p_q ->> 'route_id')::bigint)
           and (p_q ->> 'admission_no' is null or upper(s.admission_no) = upper(p_q ->> 'admission_no'))
         order by st.id limit v_lim + 1) x;

    elsif v_p1 = 'library' and p_method = 'GET' and v_p2 = 'books' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select bk.id, bk.accession_no, bk.title, bk.author, bk.publisher, bk.isbn, bk.category, bk.language, bk.shelf, bk.copies_total,
               (select count(*) from ops.library_issue i where i.book_id = bk.id and i.returned_on is null) as copies_out, bk.is_active, bk.library_branch_id as branch_id
          from ops.library_book bk where bk.school_id = k.school_id and bk.id > v_cur
           and (p_q ->> 'isbn' is null or bk.isbn = p_q ->> 'isbn')
           and (p_q ->> 'q' is null or bk.title ilike '%' || replace(replace(left(p_q ->> 'q', 60), '%', ''), '_', '') || '%'
                or bk.author ilike '%' || replace(replace(left(p_q ->> 'q', 60), '%', ''), '_', '') || '%')
         order by bk.id limit v_lim + 1) x;

    elsif v_p1 = 'library' and p_method = 'GET' then
      v_st := coalesce(nullif(p_q ->> 'status', ''), 'open');
      if v_st not in ('open', 'overdue', 'returned', 'all') then raise exception 'status is open, overdue, returned or all'; end if;
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select i.id, i.book_id, bk.accession_no, bk.title, case when i.student_id is not null then 'student' else 'staff' end as member_kind,
               coalesce(s.admission_no, f.employee_code) as member_no, coalesce(s.full_name, f.full_name) as member,
               i.issued_on, i.due_on, i.returned_on, i.fine_amount, i.fine_paid, i.renewals, i.library_branch_id as branch_id
          from ops.library_issue i join ops.library_book bk on bk.id = i.book_id
          left join public.student s on s.id = i.student_id left join public.staff f on f.id = i.staff_id
         where i.school_id = k.school_id and i.id > v_cur
           and case v_st when 'open' then i.returned_on is null when 'overdue' then i.returned_on is null and i.due_on < v_today when 'returned' then i.returned_on is not null else true end
           and (p_q ->> 'member_no' is null or upper(coalesce(s.admission_no, f.employee_code)) = upper(p_q ->> 'member_no'))
         order by i.id limit v_lim + 1) x;

    elsif v_p1 = 'library' then
      -- as the person who made the token: every library rule and their rights today apply
      if v_p2 = 'issues' then
        v_kind := case when nullif(btrim(b ->> 'admission_no'), '') is not null then 'student' when nullif(btrim(b ->> 'employee_code'), '') is not null then 'staff' end;
        if v_kind = 'student' then
          select s.id into v_member from public.student s where s.school_id = k.school_id and upper(s.admission_no) = upper(btrim(b ->> 'admission_no'));
        elsif v_kind = 'staff' then
          select f.id into v_member from public.staff f where f.school_id = k.school_id and upper(f.employee_code) = upper(btrim(b ->> 'employee_code'));
        end if;
        v_branch := nullif(b ->> 'branch_id', '')::bigint;
        if v_branch is null then
          select coalesce(c.branch_unit_id, bk.library_branch_id) into v_branch from ops.library_book bk
            left join ops.library_copy c on c.book_id = bk.id and c.school_id = k.school_id and (c.barcode = btrim(b ->> 'code') or c.rfid_tag = upper(btrim(b ->> 'code')))
           where bk.school_id = k.school_id and (c.id is not null or bk.accession_no = btrim(b ->> 'code')) limit 1;
        end if;
      end if;
      if v_p2 = 'issues' and v_member is null then v_res := public._ct_api_err(422, 'unknown_member', 'Send admission_no of a student or employee_code of a staff member of this institution');
      elsif nullif(btrim(b ->> 'code'), '') is null and (v_p2 = 'issues' or nullif(b ->> 'issue_id', '') is null) then
        v_res := public._ct_api_err(422, 'code_required', 'Send code (barcode, RFID tag or accession number)');
      else
        v_claims := current_setting('request.jwt.claims', true); v_headers := current_setting('request.headers', true);
        perform set_config('request.jwt.claims', json_build_object('sub', k.created_by, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(),
          'amr', json_build_array(json_build_object('method', 'totp')))::text, true);
        perform set_config('request.headers', json_build_object('x-campustwin-school', v_slug, 'cf-connecting-ip', p_ip)::text, true);
        if public.current_school_id() is distinct from k.school_id or app.my_staff_id() is null then
          v_res := public._ct_api_err(403, 'token_owner_left', 'The person who made this token can no longer work in this institution; make a new token');
        elsif v_p2 = 'issues' then
          j := public.ops_lib_issue(v_branch, v_kind, v_member, btrim(b ->> 'code'), left('Through API token ' || k.name || coalesce(': ' || nullif(btrim(b ->> 'note'), ''), ''), 300));
          v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', j));
        else
          j := public.ops_lib_return(nullif(b ->> 'issue_id', '')::bigint, nullif(btrim(b ->> 'code'), ''));
          v_res := jsonb_build_object('status', 200, 'body', jsonb_build_object('data', j));
        end if;
        perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
        perform set_config('request.headers', coalesce(nullif(v_headers, ''), '{}'), true);
      end if;

    elsif v_p1 = 'gate' and p_method = 'GET' and v_p2 = 'visitors' then
      v_to := coalesce(v_to, v_today); v_from := coalesce(v_from, v_to);
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select v.id, v.name, v.purpose, v.meeting, v.vehicle, v.badge_no, v.in_at, v.out_at, v.ops_unit_id as gate_id, n.name as gate
          from ops.visitor v left join ops.ops_unit n on n.id = v.ops_unit_id
         where v.school_id = k.school_id and v.id > v_cur
           and case when p_q ->> 'inside' = 'true' then v.out_at is null
                    else (v.in_at at time zone 'Asia/Kolkata')::date between v_from and v_to end
         order by v.id limit v_lim + 1) x;

    elsif v_p1 = 'gate' and p_method = 'GET' then
      v_to := coalesce(v_to, v_today); v_from := coalesce(v_from, v_to);
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select g.id, g.at, g.direction, g.subject, g.label, g.vehicle_no, g.result, g.note, g.source, g.ops_unit_id as gate_id, n.name as gate
          from ops.gate_log g left join ops.ops_unit n on n.id = g.ops_unit_id
         where g.school_id = k.school_id and g.id > v_cur and (g.at at time zone 'Asia/Kolkata')::date between v_from and v_to
         order by g.id limit v_lim + 1) x;

    elsif v_p1 = 'gate' and p_method = 'POST' then
      v_gate := nullif(b ->> 'gate_id', '')::bigint;
      if char_length(btrim(coalesce(b ->> 'name', ''))) not between 1 and 80 then v_res := public._ct_api_err(422, 'name_required', 'name is 1 to 80 characters');
      elsif v_gate is not null and not exists (select 1 from ops.ops_unit n where n.id = v_gate and n.school_id = k.school_id and n.kind = 'gate' and n.active) then
        v_res := public._ct_api_err(422, 'unknown_gate', 'gate_id is not a gate of this institution');
      else
        insert into ops.visitor (school_id, name, phone, purpose, meeting, vehicle, badge_no, id_proof, ops_unit_id)
        values (k.school_id, btrim(b ->> 'name'), nullif(btrim(b ->> 'phone'), ''), nullif(btrim(b ->> 'purpose'), ''), nullif(btrim(b ->> 'meeting'), ''),
                nullif(btrim(b ->> 'vehicle'), ''), nullif(btrim(b ->> 'badge_no'), ''), nullif(btrim(b ->> 'id_proof'), ''), v_gate)
        returning id into v_id;
        v_res := jsonb_build_object('status', 201, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id)));
      end if;

    elsif v_p1 = 'gate' and p_method = 'PATCH' then
      if coalesce((b ->> 'out')::boolean, false) is not true then v_res := public._ct_api_err(422, 'bad_body', 'Send {"out": true} to sign the visitor out');
      else
        update ops.visitor set out_at = now() where id = v_id and school_id = k.school_id and out_at is null;
        v_res := case when found then jsonb_build_object('status', 200, 'body', jsonb_build_object('data', jsonb_build_object('id', v_id)))
                      else public._ct_api_err(404, 'not_found', 'No visitor of this id is inside') end;
      end if;

    elsif v_p1 = 'stores' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select i.id, i.code, i.name, i.category, i.unit, i.stock, i.min_stock, i.reorder_qty, i.active, i.store_unit_id as store_id, n.name as store
          from ops.inventory_item i left join ops.ops_unit n on n.id = i.store_unit_id
         where i.school_id = k.school_id and i.id > v_cur
           and (p_q ->> 'store_id' is null or i.store_unit_id = (p_q ->> 'store_id')::bigint)
           and (coalesce(p_q ->> 'low', '') <> 'true' or i.stock <= i.min_stock)
         order by i.id limit v_lim + 1) x;

    elsif v_p1 = 'facilities' then
      select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') into v_rows from (
        select m.id, m.category, m.priority, m.title, m.location, m.status, m.facility_id, f.name as facility, m.asset_id, m.sla_due_at, m.done_at, m.closed_at, m.created_at
          from ops.maintenance_request m left join ops.facility f on f.id = m.facility_id
         where m.school_id = k.school_id and m.id > v_cur and (p_q ->> 'status' is null or m.status = p_q ->> 'status')
         order by m.id limit v_lim + 1) x;
    end if;
    if v_res is null and v_rows is not null then v_res := jsonb_build_object('status', 200, 'body', public._ct_api_page(v_rows, v_lim)); end if;
    if v_res is null then v_res := public._ct_api_err(404, 'not_found', 'No such endpoint'); end if;
  exception when others then
    -- a sub-transaction rollback also puts the request settings back
    v_res := case when sqlstate in ('22P02', '22007', '22008', '22003', '23502', '23514', '23505', '23503', 'P0001', '42501') then public._ct_api_err(422, 'refused', left(sqlerrm, 300))
                  else public._ct_api_err(500, 'server_error', 'The request could not be completed') end;
    if sqlstate not in ('22P02', '22007', '22008', '22003', '23502', '23514', '23505', '23503', 'P0001', '42501') then raise warning 'ops_api_call failed: %', sqlerrm; end if;
  end;

  v_status := (v_res ->> 'status')::int;
  if v_p1 <> 'whoami' then
    insert into audit.access_event (school_id, university_id, actor_name, actor_role, kind, action, entity, entity_id, label, ip, ua)
    values (k.school_id, (select s.university_id from public.school s where s.id = k.school_id), 'API key: ' || k.name, 'api',
            case when v_status >= 400 then 'refused' when v_write then 'change' else 'view' end, case when v_write then 'changed through the API' else 'read through the API' end,
            'api_' || v_p1, v_id::text, left(p_method || ' /' || array_to_string(p_path, '/') || ' (' || k.name || ')', 160),
            case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end, 'api');
  end if;
  if v_write and p_idem is not null and v_status < 500 then
    insert into ops.api_idem (key_id, idem, req_hash, status, body) values (k.id, p_idem, v_rh, v_status, v_res -> 'body') on conflict do nothing;
  end if;
  return v_res || jsonb_build_object('limit', k.rate_limit, 'remaining', greatest(k.rate_limit - u.win_count, 0));
end $$;

create or replace function public.ops_api_call_logged(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_t0 timestamptz := clock_timestamp(); v_res jsonb; v_key bigint; v_start timestamptz;
begin
  if p_token is not null then
    select k.id, k.starts_at into v_key, v_start from ops.api_key k where k.key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  end if;
  if v_start > now() then v_res := public._ct_api_err(401, 'token_not_active', 'This token is not active yet');
  else v_res := public.ops_api_call(p_token, p_ip, p_method, p_path, p_q, p_body, p_idem); end if;
  if v_key is not null then
    begin
      insert into app.ops_api_key_log (key_id, method, path, status, ms, ip)
      values (v_key, left(coalesce(p_method, ''), 8), left('/' || array_to_string(p_path, '/'), 200), coalesce((v_res ->> 'status')::int, 200),
              greatest(0, round(extract(epoch from clock_timestamp() - v_t0) * 1000))::int, left(p_ip, 45));
      if random() < 0.01 then delete from app.ops_api_key_log l where l.key_id = v_key and l.at < now() - interval '90 days'; end if;
    exception when others then raise warning 'API request log failed: %', sqlerrm;
    end;
  end if;
  return v_res;
end $$;

-- ------------------------------------------------------------------ rights
revoke all on function app._ops_api_scopes(), app._ops_webhook_events(), app._ops_dev_school(text), app._ops_webhook_wanted(bigint, text),
  app._ops_webhook_emit(bigint, text, jsonb), app._ops_wh_visitor(), app._ops_wh_library(), app._ops_wh_maintenance() from public, anon, authenticated;
revoke all on function public.ops_api_call(text, text, text, text[], jsonb, jsonb, text), public.ops_api_call_logged(text, text, text, text[], jsonb, jsonb, text),
  public.ops_webhook_dispatch(bigint) from public, anon, authenticated;
grant execute on function public.ops_api_call(text, text, text, text[], jsonb, jsonb, text), public.ops_api_call_logged(text, text, text, text[], jsonb, jsonb, text),
  public.ops_webhook_dispatch(bigint) to service_role;
revoke all on function public.ops_api_console(), public.ops_api_key_create(text, text[], text[], timestamptz, integer),
  public.ops_api_token_create(text, text[], text[], timestamptz, timestamptz, integer), public.ops_api_key_revoke(bigint),
  public.ops_api_key_narrow(bigint, text[]), public.ops_api_key_roll(bigint), public.ops_webhook_add(text, text[], text),
  public.ops_webhook_update(bigint, text[], boolean), public.ops_webhook_rotate(bigint), public.ops_webhook_remove(bigint),
  public.ops_webhook_test(bigint), public.ops_webhook_redeliver(bigint) from public, anon;
grant execute on function public.ops_api_console(), public.ops_api_key_create(text, text[], text[], timestamptz, integer),
  public.ops_api_token_create(text, text[], text[], timestamptz, timestamptz, integer), public.ops_api_key_revoke(bigint),
  public.ops_api_key_narrow(bigint, text[]), public.ops_api_key_roll(bigint), public.ops_webhook_add(text, text[], text),
  public.ops_webhook_update(bigint, text[], boolean), public.ops_webhook_rotate(bigint), public.ops_webhook_remove(bigint),
  public.ops_webhook_test(bigint), public.ops_webhook_redeliver(bigint) to authenticated, service_role;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('ops-webhook-dispatch', 'ops-api-purge');
  perform cron.schedule('ops-webhook-dispatch', '* * * * *', 'select public.ops_webhook_dispatch(null)');
  perform cron.schedule('ops-api-purge', '45 21 * * *',
    $q$delete from ops.webhook_delivery where created_at < now() - interval '30 days' and status in ('delivered', 'dead'); delete from ops.api_idem where created_at < now() - interval '24 hours'$q$);
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
