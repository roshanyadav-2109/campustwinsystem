-- 1068: developer console for Eternity HR (25 Dec 2026).
--   hr.api_key_log   one row per API request (method, path, HTTP status, time taken, address), kept 90 days
--   hr.api_call_logged   what /api/v1 calls now: hr.api_call unchanged, plus the start date check and the log row
--   hr.api_console   everything the Developer page reads, for those who may manage API keys
--   hr.api_token_create / hr.api_key_narrow / hr.api_key_roll   start date, remove permissions, new secret
-- Safe to run twice.
begin;

alter table hr.api_key add column if not exists starts_at timestamptz;

-- no tenant column on purpose: the row belongs to its key (as api_idem does), so the audit and write-guard triggers that
-- every tenant table gets are not put on a request log
create table if not exists hr.api_key_log (
  id     bigint generated always as identity primary key,
  key_id bigint not null references hr.api_key(id) on delete cascade,
  at     timestamptz not null default now(),
  method text not null,
  path   text not null,
  status integer not null,
  ms     integer not null default 0,
  ip     text
);
create index if not exists hr_api_key_log_key on hr.api_key_log (key_id, at desc);
alter table hr.api_key_log enable row level security;
revoke all on hr.api_key_log from public, anon, authenticated;
grant select, insert, delete on hr.api_key_log to service_role;

create or replace function hr.api_call_logged(p_token text, p_ip text, p_method text, p_path text[], p_q jsonb, p_body jsonb, p_idem text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_t0 timestamptz := clock_timestamp(); v_res jsonb; v_key bigint; v_start timestamptz;
begin
  if p_token is not null then
    select k.id, k.starts_at into v_key, v_start from hr.api_key k where k.key_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex');
  end if;
  if v_start > now() then
    v_res := hr._api_err(401, 'token_not_active', 'This token is not active yet');
  else
    v_res := hr.api_call(p_token, p_ip, p_method, p_path, p_q, p_body, p_idem);
  end if;
  if v_key is not null then
    begin
      insert into hr.api_key_log (key_id, method, path, status, ms, ip)
      values (v_key, left(coalesce(p_method, ''), 8), left('/' || array_to_string(p_path, '/'), 200), coalesce((v_res ->> 'status')::int, 200),
              greatest(0, round(extract(epoch from clock_timestamp() - v_t0) * 1000))::int, left(p_ip, 45));
      if random() < 0.01 then delete from hr.api_key_log l where l.key_id = v_key and l.at < now() - interval '90 days'; end if;
    exception when others then raise warning 'API request log failed: %', sqlerrm;
    end;
  end if;
  return v_res;
end $$;

create or replace function hr.api_console(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(hr.has_role(p_org, 'owner'), false) or coalesce(hr.has_role(p_org, 'hr_head'), false) or coalesce(hr.it_here(p_org), false)) then
    raise exception 'Only the owner, an HR Head or the IT coordinator can manage API tokens'; end if;
  return jsonb_build_object(
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'key_hint', k.key_hint, 'scopes', k.scopes, 'ip_allow', k.ip_allow,
        'starts_at', k.starts_at, 'expires_at', k.expires_at, 'revoked_at', k.revoked_at, 'rate_limit', 300, 'created_at', k.created_at,
        'last_used_at', u.last_used_at, 'last_ip', u.last_ip,
        'requests_7d', (select count(*) from hr.api_key_log l where l.key_id = k.id and l.at > now() - interval '7 days'),
        'used', coalesce((select jsonb_agg(distinct jsonb_build_object('method', l.method, 'path', regexp_replace(l.path, '/[0-9]+(?=/|$)', '/{id}', 'g')))
                            from hr.api_key_log l where l.key_id = k.id and l.at > now() - interval '30 days' and l.status < 500 and l.status not in (401, 403, 404, 429)), '[]'::jsonb)
      ) order by k.id desc)
      from (select * from hr.api_key k0 where k0.org_id = p_org order by (k0.revoked_at is null) desc, k0.id desc limit 50) k
      left join hr.api_key_use u on u.key_id = k.id), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(to_jsonb(r) order by r.id desc) from (
        select x.* from hr.api_key k cross join lateral (
          select l.id, l.key_id, l.at, l.method, l.path, l.status, l.ms, l.ip from hr.api_key_log l where l.key_id = k.id order by l.at desc limit 200) x
        where k.org_id = p_org order by x.id desc limit 200) r), '[]'::jsonb),
    'hooks', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'url', w.url, 'description', w.description, 'events', w.events, 'secret_hint', w.secret_hint,
        'active', w.active, 'fail_streak', w.fail_streak, 'disabled_reason', w.disabled_reason) order by w.id)
      from hr.webhook_endpoint w where w.org_id = p_org), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'endpoint_id', d.endpoint_id, 'event', d.event, 'status', d.status, 'attempts', d.attempts,
        'http_status', d.http_status, 'last_error', d.last_error, 'created_at', d.created_at, 'next_attempt_at', d.next_attempt_at) order by d.id desc)
      from (select * from hr.webhook_delivery d0 where d0.org_id = p_org order by d0.id desc limit 60) d), '[]'::jsonb));
end $$;

-- a token with an optional start date: everything else is checked by api_key_create
create or replace function hr.api_token_create(p_org uuid, p_name text, p_scopes text[], p_ip_allow text[], p_starts timestamptz, p_expires timestamptz, p_rate integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_res jsonb;
begin
  if p_expires is null then raise exception 'Choose an end date'; end if;
  if p_starts is not null and p_starts >= p_expires then raise exception 'The start date must be before the end date'; end if;
  v_res := hr.api_key_create(p_org, p_name, p_scopes, p_ip_allow, p_expires);
  if p_starts > now() then update hr.api_key set starts_at = p_starts where id = (v_res ->> 'id')::bigint; end if;
  return v_res;
end $$;

-- permissions can only be taken away from an existing token, never added
create or replace function hr.api_key_narrow(p_org uuid, p_id bigint, p_scopes text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text[]; v_new text[]; v_name text;
begin
  if not (coalesce(hr.has_role(p_org, 'owner'), false) or coalesce(hr.has_role(p_org, 'hr_head'), false) or coalesce(hr.it_here(p_org), false)) then
    raise exception 'Only the owner, an HR Head or the IT coordinator can manage API tokens'; end if;
  select k.scopes, k.name into v_old, v_name from hr.api_key k where k.org_id = p_org and k.id = p_id and k.revoked_at is null for update;
  if v_name is null then raise exception 'Token not found or revoked'; end if;
  select array_agg(distinct s order by s) into v_new from unnest(p_scopes) s;
  if v_new is null or not v_new <@ v_old then raise exception 'Permissions can only be removed, and at least one must stay'; end if;
  update hr.api_key set scopes = v_new where id = p_id;
  perform hr.log_event(p_org, 'change', 'api_key_narrowed', 'api_key', p_id::text, v_name, null, jsonb_build_object('before', v_old, 'after', v_new));
end $$;

-- the same token with a new secret; the old secret stops working at once
create or replace function hr.api_key_roll(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_hint text; v_scopes text[]; v_key text;
begin
  if not (coalesce(hr.has_role(p_org, 'owner'), false) or coalesce(hr.has_role(p_org, 'hr_head'), false) or coalesce(hr.it_here(p_org), false)) then
    raise exception 'Only the owner, an HR Head or the IT coordinator can manage API tokens'; end if;
  select k.name, k.key_hint, k.scopes into v_name, v_hint, v_scopes from hr.api_key k
   where k.org_id = p_org and k.id = p_id and k.revoked_at is null and (k.expires_at is null or k.expires_at > now()) for update;
  if v_name is null then raise exception 'Only an active token can be rolled'; end if;
  if 'payroll:read' = any (v_scopes) and not coalesce(hr.can_see_pay(p_org, null), false) then
    raise exception 'Only someone who can see pay can roll a token with payroll access'; end if;
  v_key := split_part(v_hint, '_', 1) || '_' || left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48);
  update hr.api_key set key_hash = encode(sha256(convert_to(v_key, 'utf8')), 'hex'), key_hint = left(v_key, 8) || '...' || right(v_key, 4) where id = p_id;
  perform hr.log_event(p_org, 'change', 'api_key_rolled', 'api_key', p_id::text, v_name, null, null);
  return jsonb_build_object('id', p_id, 'key', v_key);
end $$;

revoke all on function hr.api_call_logged(text, text, text, text[], jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function hr.api_call_logged(text, text, text, text[], jsonb, jsonb, text) to service_role;
revoke all on function hr.api_console(uuid), hr.api_token_create(uuid, text, text[], text[], timestamptz, timestamptz, integer),
  hr.api_key_narrow(uuid, bigint, text[]), hr.api_key_roll(uuid, bigint) from public, anon;
grant execute on function hr.api_console(uuid), hr.api_token_create(uuid, text, text[], text[], timestamptz, timestamptz, integer),
  hr.api_key_narrow(uuid, bigint, text[]), hr.api_key_roll(uuid, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
