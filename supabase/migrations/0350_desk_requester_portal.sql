-- Eternity Desk, package B (2 of 2): the requester side. The public portal, the tracking page and the signed server-to-server
-- requester API all call the SAME functions below, so behaviour is identical. Requesters never have accounts; every function here
-- is for the server only (service role): a tracking token (unguessable uuid) names one ticket, a requester key names one organisation.
-- Needs 0349. Idempotent.
--
-- REQUESTER KEYS (how "signed" and "stored hashed" fit together): the customer receives drk_<id>.<secret> once. The database stores
-- sha256(secret) as hex (key_hash). That hex string is the HMAC-SHA256 signing key: the customer's server computes
--   signature = hex(hmac_sha256(key = sha256hex(secret), data = timestamp \n METHOD \n path \n sorted-query \n sha256hex(body)))
-- and sends X-Desk-Key (<id>), X-Desk-Timestamp (unix seconds, +-5 minutes) and X-Desk-Signature. The secret itself is never sent or
-- stored. Honest limit: key_hash is enough to forge signatures, so the table is closed to every user session (service role only,
-- masked in the audit trail); a database leak therefore exposes signing ability, which is why keys are rotatable, expire, can be pinned
-- to IP ranges and are rate limited. POST calls need an Idempotency-Key.
begin;

-- ============================================================ keys
create table if not exists desk.requester_key (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  key_hash   text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  key_hint   text not null,
  ip_allow   cidr[],
  expires_at timestamptz,
  revoked_at timestamptz,
  rate_limit integer not null default 120 check (rate_limit between 10 and 3000),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  last_ip    text
);
create index if not exists requester_key_org on desk.requester_key (org_id);

create table if not exists desk.requester_idem (
  key_id     bigint not null references desk.requester_key(id) on delete cascade,
  idem       text not null check (char_length(idem) between 1 and 80),
  req_hash   text not null,
  status     integer not null default 0,
  body       jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem)
);
create index if not exists requester_idem_old on desk.requester_idem (created_at);

alter table desk.requester_key enable row level security;
alter table desk.requester_idem enable row level security;
revoke all on desk.requester_key, desk.requester_idem from anon, authenticated;
grant select, insert, update, delete on desk.requester_key, desk.requester_idem to service_role;

create or replace function desk.requester_key_create(p_org uuid, p_name text, p_ip_allow text[], p_expires timestamptz, p_rate integer default 120) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_secret text := left(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 48); v_id bigint; v_ips cidr[];
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can create requester keys'; end if;
  if nullif(btrim(p_name), '') is null then raise exception 'Give the key a name'; end if;
  if p_expires is not null and (p_expires <= now() or p_expires > now() + interval '2 years') then raise exception 'The expiry must be in the future and within 2 years'; end if;
  if coalesce(p_rate, 120) not between 10 and 3000 then raise exception 'The rate limit is 10 to 3000 calls a minute'; end if;
  if (select count(*) from desk.requester_key k where k.org_id = p_org and k.revoked_at is null) >= 10 then raise exception 'At most 10 active keys; revoke one first'; end if;
  begin
    select array_agg(btrim(a)::cidr) into v_ips from unnest(coalesce(p_ip_allow, '{}')) a where btrim(a) <> '';
  exception when others then raise exception 'An allowed address is not valid (use 203.0.113.5 or 203.0.113.0/24)'; end;
  insert into desk.requester_key (org_id, name, key_hash, key_hint, ip_allow, expires_at, rate_limit)
  values (p_org, btrim(p_name), encode(sha256(convert_to(v_secret, 'utf8')), 'hex'), left(v_secret, 4) || '...' || right(v_secret, 4), v_ips, p_expires, coalesce(p_rate, 120)) returning id into v_id;
  return jsonb_build_object('id', v_id, 'key', 'drk_' || v_id || '.' || v_secret);
end $$;

create or replace function desk.requester_key_revoke(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not desk.has_role(p_org, 'desk_admin') then raise exception 'Only a desk admin can revoke requester keys'; end if;
  update desk.requester_key set revoked_at = now() where org_id = p_org and id = p_id and revoked_at is null;
  if not found then raise exception 'Key not found or already revoked'; end if;
end $$;

create or replace function desk.requester_key_list(p_org uuid)
returns table (id bigint, name text, key_hint text, ip_allow text[], expires_at timestamptz, revoked_at timestamptz, rate_limit integer, created_at timestamptz, last_used_at timestamptz, last_ip text)
language sql stable security definer set search_path = '' as $$
  select k.id, k.name, k.key_hint, (select array_agg(x::text) from unnest(k.ip_allow) x), k.expires_at, k.revoked_at, k.rate_limit, k.created_at, k.last_used_at, k.last_ip
  from desk.requester_key k where k.org_id = p_org and desk.has_role(p_org, 'desk_admin') order by k.id desc
$$;

-- Server: look the key up, check expiry, address and rate. Returns the signing key for the Worker to verify the signature with.
create or replace function desk.requester_auth(p_key bigint, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k desk.requester_key; ok_ip boolean;
begin
  select * into k from desk.requester_key where id = p_key;
  if k.id is null or k.revoked_at is not null or (k.expires_at is not null and k.expires_at <= now()) then return jsonb_build_object('ok', false, 'status', 401, 'code', 'invalid_key'); end if;
  if not desk.subscribed(k.org_id) then return jsonb_build_object('ok', false, 'status', 403, 'code', 'not_available'); end if;
  if k.ip_allow is not null and cardinality(k.ip_allow) > 0 then
    begin ok_ip := exists (select 1 from unnest(k.ip_allow) a where p_ip::inet <<= a);
    exception when others then ok_ip := false; end;
    if not ok_ip then return jsonb_build_object('ok', false, 'status', 403, 'code', 'address_not_allowed'); end if;
  end if;
  if not desk.rate_hit('rk:' || k.id, k.rate_limit, 60) then return jsonb_build_object('ok', false, 'status', 429, 'code', 'rate_limited', 'retry_after', 30); end if;
  update desk.requester_key set last_used_at = now(), last_ip = left(p_ip, 64) where id = k.id and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return jsonb_build_object('ok', true, 'org_id', k.org_id, 'signing_key', k.key_hash);
end $$;

-- Idempotency for POSTs: 'new' (go ahead), 'replay' (answer stored), 'conflict' (same key, different request), 'busy' (still running)
create or replace function desk.requester_idem_begin(p_key bigint, p_idem text, p_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r desk.requester_idem;
begin
  if random() < 0.02 then delete from desk.requester_idem where created_at < now() - interval '24 hours'; end if;
  insert into desk.requester_idem (key_id, idem, req_hash) values (p_key, left(p_idem, 80), p_hash) on conflict do nothing;
  if found then return jsonb_build_object('state', 'new'); end if;
  select * into r from desk.requester_idem where key_id = p_key and idem = left(p_idem, 80);
  if r.req_hash <> p_hash then return jsonb_build_object('state', 'conflict'); end if;
  if r.status = 0 then return jsonb_build_object('state', 'busy'); end if;
  return jsonb_build_object('state', 'replay', 'status', r.status, 'body', r.body);
end $$;
create or replace function desk.requester_idem_save(p_key bigint, p_idem text, p_status integer, p_body jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status >= 500 then delete from desk.requester_idem where key_id = p_key and idem = left(p_idem, 80);
  else update desk.requester_idem set status = p_status, body = p_body where key_id = p_key and idem = left(p_idem, 80); end if;
end $$;

-- ============================================================ portal
-- What the public help page needs: the organisation, whether it takes requests, and the public request types with their forms.
create or replace function desk._types_json(p_org uuid, p_audience text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ty.id, 'name', ty.name, 'kind', ty.kind, 'description', ty.description, 'audience', ty.audience, 'anonymous_allowed', ty.anonymous_allowed, 'allow_media', ty.allow_media,
    'confidential', ty.confidential,
    'fields', coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'kind', f.kind, 'required', f.required, 'options', f.options, 'show_if', f.show_if, 'help', f.help) order by f.sort, f.id)
                          from desk.form_field f where f.form_id = ty.form_id and f.active), '[]'::jsonb)) order by ty.sort, ty.name), '[]'::jsonb)
  from desk.ticket_type ty
  where ty.org_id = p_org and ty.active and ty.public and (p_audience is null or ty.audience in ('anyone', p_audience))
$$;

create or replace function desk.portal_info(p_code text, p_audience text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s desk.settings; v_name text;
begin
  select * into s from desk.settings where public_code = p_code;
  if s.org_id is null or not desk.subscribed(s.org_id) then return null; end if;
  select coalesce(s.brand_name, s.display_name, o.name) into v_name from core.organisation o where o.id = s.org_id;
  return jsonb_build_object('org_id', s.org_id, 'name', v_name, 'colour', s.colour, 'form_open', s.form_open, 'has_logo', s.logo_data is not null, 'logo_version', s.logo_version,
    'types', desk._types_json(s.org_id, p_audience));
end $$;

-- A request from the public form. Honeypot and rate limits are checked by the server before this.
create or replace function desk.portal_submit(p_code text, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s desk.settings; v_type bigint := nullif(p_in ->> 'type_id', '')::bigint;
begin
  select * into s from desk.settings where public_code = p_code;
  if s.org_id is null or not desk.subscribed(s.org_id) or not s.form_open then raise exception 'This help page is not taking requests at the moment'; end if;
  if v_type is null then
    if exists (select 1 from desk.ticket_type where org_id = s.org_id and active and public) then raise exception 'Choose what your request is about'; end if;
  elsif not exists (select 1 from desk.ticket_type where org_id = s.org_id and id = v_type and active and public) then
    raise exception 'That kind of request is not available';
  end if;
  return desk._create_ticket(s.org_id, (p_in - 'source_product' - 'source_ref' - 'created_at' - 'channel_ref') || jsonb_build_object('source', 'web'), null);
end $$;

-- the organisation and type a portal upload belongs to (for the server to make an upload link)
create or replace function desk.portal_upload_info(p_code text, p_type bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('org_id', s.org_id, 'allow_media', coalesce((select ty.allow_media from desk.ticket_type ty where ty.org_id = s.org_id and ty.id = p_type and ty.active and ty.public), false))
  from desk.settings s where s.public_code = p_code and s.form_open and desk.subscribed(s.org_id)
$$;

-- ============================================================ tracking (by token)
create or replace function desk._can_reopen(t desk.ticket) returns boolean
language sql stable security definer set search_path = '' as $$
  select t.merged_into is null and t.status in ('resolved', 'closed')
    and exists (select 1 from desk.settings s where s.org_id = t.org_id and s.reopen_days > 0
                  and now() <= coalesce(t.closed_at, t.resolved_at, t.updated_at) + make_interval(days => s.reopen_days))
$$;

create or replace function desk.track_get(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t desk.ticket; s desk.settings; ty desk.ticket_type; v_name text; v_until timestamptz; v_done boolean; v_into uuid;
begin
  select * into t from desk.ticket where public_token = p_token;
  if t.id is null then return null; end if;
  select * into s from desk.settings where org_id = t.org_id;
  select * into ty from desk.ticket_type where id = t.type_id and org_id = t.org_id;
  select coalesce(s.brand_name, s.display_name, o.name) into v_name from core.organisation o where o.id = t.org_id;
  v_done := t.status in ('resolved', 'closed');
  v_until := case when v_done then coalesce(t.closed_at, t.resolved_at, t.updated_at) + make_interval(days => s.reopen_days) end;
  select public_token into v_into from desk.ticket where id = t.merged_into;
  return jsonb_build_object(
    'ref', t.ref, 'subject', t.subject, 'description', t.description, 'status', t.status, 'kind', t.kind, 'type', ty.name,
    'confidential', t.confidential, 'anonymous', t.anonymous, 'requester_name', t.requester_name,
    'created_at', t.created_at, 'updated_at', t.updated_at, 'resolved_at', t.resolved_at, 'closed_at', t.closed_at,
    'expected_by', case when v_done then null else desk.expected_by(t) end,
    'can_reply', t.merged_into is null and (not v_done or desk._can_reopen(t)),
    'can_reopen', desk._can_reopen(t), 'reopen_until', case when desk._can_reopen(t) then v_until end,
    'merged_into_token', v_into, 'allow_media', coalesce(ty.allow_media, false),
    'org', jsonb_build_object('name', v_name, 'colour', s.colour, 'code', s.public_code, 'has_logo', s.logo_data is not null, 'logo_version', s.logo_version),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('label', f.label, 'value', t.answers -> f.key) order by f.sort, f.id)
                           from desk.form_field f where f.form_id = ty.form_id and t.answers ? f.key), '[]'::jsonb),
    'timeline', coalesce((select jsonb_agg(jsonb_build_object('kind', e.kind, 'to', e.data ->> 'to', 'at', e.created_at) order by e.id)
                            from desk.ticket_event e where e.ticket_id = t.id and e.public and (e.kind <> 'assigned' or e.data ->> 'from' is null)), '[]'::jsonb),
    'stages', desk._public_stages(t.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'mine', m.author_kind = 'requester', 'name', case when m.author_kind = 'agent' and t.confidential then 'Case team' else m.author_name end,
        'body', m.body, 'created_at', m.created_at, 'formal', m.formal,
        'files', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'size', a.size, 'mime', a.mime) order by a.id) from desk.attachment a where a.message_id = m.id), '[]'::jsonb)) order by m.id)
                           from desk.message m where m.ticket_id = t.id and not m.internal and (not t.confidential or m.author_kind = 'requester' or m.formal)), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'size', a.size, 'mime', a.mime) order by a.id) from desk.attachment a where a.ticket_id = t.id and a.message_id is null), '[]'::jsonb));
end $$;

create or replace function desk.track_reply(p_token uuid, p_body text, p_attachments jsonb default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where public_token = p_token;
  if t.id is null then raise exception 'This request was not found'; end if;
  return desk.add_requester_message(t.id, p_body, 'portal', null, p_attachments);
end $$;

create or replace function desk.track_reopen(p_token uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket;
begin
  select * into t from desk.ticket where public_token = p_token;
  if t.id is null then raise exception 'This request was not found'; end if;
  if not desk._can_reopen(t) then raise exception 'This request can no longer be reopened. Please raise a new one'; end if;
  perform desk.add_requester_message(t.id, coalesce(nullif(btrim(p_reason), ''), 'I would like this request reopened.'), 'portal', null, null);
end $$;

-- What an upload link needs: the organisation, whether media is allowed, and whether this ticket still takes messages.
create or replace function desk.track_upload_info(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('org_id', t.org_id, 'ticket_id', t.id, 'allow_media', coalesce(ty.allow_media, false))
  from desk.ticket t left join desk.ticket_type ty on ty.id = t.type_id and ty.org_id = t.org_id
  where t.public_token = p_token and t.merged_into is null and (t.status not in ('resolved', 'closed') or desk._can_reopen(t)) and desk.subscribed(t.org_id)
$$;

-- A requester may download only what they can see (their own and formal notices; never internal notes). Logged.
create or replace function desk.track_attachment(p_token uuid, p_att bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t desk.ticket; a desk.attachment; m desk.message;
begin
  select * into t from desk.ticket where public_token = p_token;
  if t.id is null then return null; end if;
  select * into a from desk.attachment where id = p_att and ticket_id = t.id;
  if a.id is null then return null; end if;
  if a.message_id is not null then
    select * into m from desk.message where id = a.message_id;
    if m.internal or (t.confidential and m.author_kind = 'agent' and not m.formal) then return null; end if;
  end if;
  perform desk._access_system(t.org_id, 'download', 'attachment', a.id::text, a.name, jsonb_build_object('by', 'requester', 'ticket', t.ref));
  return jsonb_build_object('org_id', t.org_id, 'key', a.r2_key, 'name', a.name, 'mime', a.mime);
end $$;

create or replace function desk.embed_origins(p_token uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select s.portal_origins from desk.ticket t join desk.settings s on s.org_id = t.org_id where t.public_token = p_token
$$;

-- ============================================================ requester API (organisation known from the verified key)
create or replace function desk.api_types(p_org uuid, p_audience text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select desk._types_json(p_org, p_audience)
$$;

-- person_ref is mandatory for API requests (the calling product has authenticated the person); the types must be public.
create or replace function desk.api_create(p_org uuid, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_type bigint := nullif(p_in ->> 'type_id', '')::bigint; v_ref text := nullif(btrim(p_in #>> '{requester,person_ref}'), '');
begin
  if v_ref is null then raise exception 'requester.person_ref is required'; end if;
  if v_type is null then raise exception 'type_id is required'; end if;
  if not exists (select 1 from desk.ticket_type where org_id = p_org and id = v_type and active and public) then raise exception 'That kind of request is not available'; end if;
  return desk._create_ticket(p_org, (p_in - 'source_product' - 'source_ref' - 'created_at' - 'channel_ref') || jsonb_build_object('source', 'api'), null);
end $$;

create or replace function desk.api_list(p_org uuid, p_person_ref text, p_email text, p_limit integer default 20, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_lim integer := least(greatest(coalesce(p_limit, 20), 1), 50); v_email text := nullif(lower(btrim(p_email)), ''); rows jsonb; n integer;
begin
  if nullif(btrim(p_person_ref), '') is null and v_email is null then raise exception 'person_ref or email is required'; end if;
  select coalesce(jsonb_agg(x.j order by x.created_at desc, x.id desc), '[]'::jsonb), count(*) into rows, n from (
    select t.id, t.created_at, jsonb_build_object(
        'ref', t.ref, 'token', t.public_token, 'type', ty.name, 'status', t.status, 'confidential', t.confidential,
        'subject', case when t.confidential then null else t.subject end,
        'expected_by', case when t.status in ('resolved', 'closed') then null else desk.expected_by(t) end,
        'created_at', t.created_at, 'updated_at', t.updated_at, 'resolved_at', t.resolved_at) j
    from desk.ticket t left join desk.ticket_type ty on ty.id = t.type_id and ty.org_id = t.org_id
    where t.org_id = p_org and t.merged_into is null
      and ((nullif(btrim(p_person_ref), '') is not null and (t.requester_person_ref = btrim(p_person_ref)
              or exists (select 1 from desk.anon_link l where l.ticket_id = t.id and l.secret_person_ref = btrim(p_person_ref))))
           or (v_email is not null and t.requester_email = v_email and t.requester_verified))
    order by t.created_at desc, t.id desc limit v_lim + 1 offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('rows', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(rows) with ordinality q(e, o) where o <= v_lim order by o) s), 'has_more', n > v_lim);
end $$;

-- the tracking token of a ticket the person owns (by reference); null otherwise, so one person cannot probe another's references
create or replace function desk.api_resolve(p_org uuid, p_ref text, p_person_ref text, p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select t.public_token from desk.ticket t
  where t.org_id = p_org and t.ref = desk.ref_normalize(p_ref) and t.merged_into is null
    and ((nullif(btrim(p_person_ref), '') is not null and (t.requester_person_ref = btrim(p_person_ref)
            or exists (select 1 from desk.anon_link l where l.ticket_id = t.id and l.secret_person_ref = btrim(p_person_ref))))
         or (nullif(lower(btrim(p_email)), '') is not null and t.requester_email = lower(btrim(p_email)) and t.requester_verified))
$$;

-- ============================================================ grants
revoke execute on function desk.requester_auth(bigint, text), desk.requester_idem_begin(bigint, text, text), desk.requester_idem_save(bigint, text, integer, jsonb),
  desk._types_json(uuid, text), desk.portal_info(text, text), desk.portal_submit(text, jsonb), desk.portal_upload_info(text, bigint), desk._can_reopen(desk.ticket),
  desk.track_get(uuid), desk.track_reply(uuid, text, jsonb), desk.track_reopen(uuid, text), desk.track_upload_info(uuid), desk.track_attachment(uuid, bigint),
  desk.embed_origins(uuid), desk.api_types(uuid, text), desk.api_create(uuid, jsonb), desk.api_list(uuid, text, text, integer, integer), desk.api_resolve(uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function desk.requester_auth(bigint, text), desk.requester_idem_begin(bigint, text, text), desk.requester_idem_save(bigint, text, integer, jsonb),
  desk._types_json(uuid, text), desk.portal_info(text, text), desk.portal_submit(text, jsonb), desk.portal_upload_info(text, bigint), desk._can_reopen(desk.ticket),
  desk.track_get(uuid), desk.track_reply(uuid, text, jsonb), desk.track_reopen(uuid, text), desk.track_upload_info(uuid), desk.track_attachment(uuid, bigint),
  desk.embed_origins(uuid), desk.api_types(uuid, text), desk.api_create(uuid, jsonb), desk.api_list(uuid, text, text, integer, integer), desk.api_resolve(uuid, text, text, text)
  to service_role;
revoke execute on function desk.requester_key_create(uuid, text, text[], timestamptz, integer), desk.requester_key_revoke(uuid, bigint), desk.requester_key_list(uuid) from public, anon;
grant execute on function desk.requester_key_create(uuid, text, text[], timestamptz, integer), desk.requester_key_revoke(uuid, bigint), desk.requester_key_list(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
