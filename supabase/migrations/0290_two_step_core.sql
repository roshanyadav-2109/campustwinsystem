-- 0290: 2-step sign-in for every Eternity product (shared, in core).
-- Email + password sign-in must pass a second step: a passkey (recommended) or an authenticator-app code (Supabase
-- TOTP, which gives an aal2 session). Hosted Supabase cannot do WebAuthn MFA itself, so passkeys are ours:
--   core.passkey           one row per registered passkey (credential id, public key, counter)
--   core.second_step_done  "this Supabase session passed its second step by passkey" (row dies with the session)
--   core.mfa_backup_code   10 one-time backup codes per person (salted sha256, never stored in the clear)
--   core.auth_throttle     lockout with growing back-off after repeated wrong passwords, codes or passkeys
--   core.password_set_link one-time "set your password" links an administrator makes for a new person (24 h, no email)
--   core.mfa_reset(user)   an administrator (or a used backup code) removes a person's second steps so they enrol again
--   public.access_log_security  writes a CampusTwin access-log entry for those administrator actions
-- Implementation lives in core (service_role); core is not exposed to browsers, so the person-facing backup-code
-- calls have thin wrappers in public. 0291 makes row security honour the second step.
begin;

create table if not exists core.passkey (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  credential_id text not null unique,          -- base64url
  public_key    text not null,                 -- base64url COSE key
  counter       bigint not null default 0,
  transports    text[] not null default '{}',
  device_type   text,
  backed_up     boolean not null default false,
  name          text,
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index if not exists passkey_user on core.passkey (user_id);
alter table core.passkey enable row level security;
revoke all on core.passkey from anon, authenticated;
grant all on core.passkey to service_role;

-- A password session that passed a passkey check. Tied to the Supabase session: sign-out or a reset deletes it.
create table if not exists core.second_step_done (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id    uuid not null,
  method     text not null,
  at         timestamptz not null default now()
);
create index if not exists second_step_done_user on core.second_step_done (user_id);
alter table core.second_step_done enable row level security;
revoke all on core.second_step_done from anon, authenticated;
grant all on core.second_step_done to service_role;

create table if not exists core.mfa_backup_code (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  salt       text not null,
  code_hash  text not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mfa_backup_code_user on core.mfa_backup_code (user_id) where used_at is null;
alter table core.mfa_backup_code enable row level security;
revoke all on core.mfa_backup_code from anon, authenticated;
grant all on core.mfa_backup_code to service_role;
grant usage, select on sequence core.mfa_backup_code_id_seq to service_role;

create table if not exists core.auth_throttle (
  key          text primary key,
  fails        int not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
alter table core.auth_throttle enable row level security;
revoke all on core.auth_throttle from anon, authenticated;
grant all on core.auth_throttle to service_role;

create table if not exists core.password_set_link (
  id         bigserial primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  created_by uuid,
  school_id  bigint,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  used_at    timestamptz
);
create index if not exists password_set_link_user on core.password_set_link (user_id);
alter table core.password_set_link enable row level security;
revoke all on core.password_set_link from anon, authenticated;
grant all on core.password_set_link to service_role;
grant usage, select on sequence core.password_set_link_id_seq to service_role;

-- ------------------------------------------------------------ throttle (service_role)
-- seconds still locked (0 = free to try)
create or replace function core.auth_throttle_check(p_key text) returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select greatest(0, ceil(extract(epoch from t.locked_until - now())))::int from core.auth_throttle t where t.key = p_key), 0);
$$;
-- a failed try: after p_free free tries the lock starts at 15 minutes and doubles each time, up to 6 hours
create or replace function core.auth_throttle_fail(p_key text, p_free int default 5) returns int
language plpgsql security definer set search_path = '' as $$
declare v_fails int;
begin
  insert into core.auth_throttle as t (key, fails, updated_at) values (p_key, 1, now())
  on conflict (key) do update set
    fails = case when t.updated_at < now() - interval '24 hours' and (t.locked_until is null or t.locked_until < now()) then 1 else t.fails + 1 end,
    updated_at = now()
  returning fails into v_fails;
  if v_fails >= p_free then
    update core.auth_throttle set locked_until = now() + make_interval(mins => least(15 * power(2, least(v_fails - p_free, 10)), 360)::int) where key = p_key;
  end if;
  return core.auth_throttle_check(p_key);
end $$;
create or replace function core.auth_throttle_clear(p_key text) returns void
language sql security definer set search_path = '' as $$ delete from core.auth_throttle where key = p_key; $$;
revoke all on function core.auth_throttle_check(text), core.auth_throttle_fail(text, int), core.auth_throttle_clear(text) from public, anon, authenticated;
grant execute on function core.auth_throttle_check(text), core.auth_throttle_fail(text, int), core.auth_throttle_clear(text) to service_role;

-- ------------------------------------------------------------ second step state (service_role)
-- What a person has set up: verified authenticator apps, passkeys, unused backup codes.
create or replace function core.second_step_methods(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'totp', (select count(*) from auth.mfa_factors f where f.user_id = p_user and f.factor_type = 'totp' and f.status = 'verified'),
    'passkeys', (select count(*) from core.passkey k where k.user_id = p_user),
    'codes', (select count(*) from core.mfa_backup_code c where c.user_id = p_user and c.used_at is null));
$$;
-- A passkey was just verified for this session: record it (only for a session that really is this person's).
create or replace function core.second_step_mark(p_session uuid, p_user uuid, p_method text default 'passkey') returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into core.second_step_done (session_id, user_id, method)
  select s.id, s.user_id, left(p_method, 20) from auth.sessions s where s.id = p_session and s.user_id = p_user
  on conflict (session_id) do nothing;
  return found or exists (select 1 from core.second_step_done where session_id = p_session);
end $$;
-- "Has a password": its owner chose it through an institution's set-your-password link (app_metadata.pw_set), or the
-- login predates that and already has a second step or is a demo login. NOT encrypted_password, which is filled with a
-- random hash for logins made without one.
create or replace function core.user_has_password(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(u.raw_app_meta_data ->> 'pw_set', '') = 'true' or coalesce(u.raw_app_meta_data ->> 'demo', '') = 'true'
                          or (u.encrypted_password <> '' and exists (select 1 from auth.mfa_factors f where f.user_id = u.id))
                          or (u.encrypted_password <> '' and exists (select 1 from core.passkey k where k.user_id = u.id))
                     from auth.users u where u.id = p_user), false);
$$;

-- ------------------------------------------------------------ backup codes
-- 10 codes of 10 letters/digits (no 0 O 1 I), shown as XXXXX-XXXXX, returned in the clear once. Needs a session that
-- has passed its second step (aal2 by authenticator, or a passkey row); replaces any earlier codes.
create or replace function core.mfa_backup_issue() returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_codes text[] := '{}'; v_code text; v_salt text; b bytea;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2'
     and not exists (select 1 from core.second_step_done d where d.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and d.user_id = v_uid) then
    raise exception 'Finish the second step first';
  end if;
  delete from core.mfa_backup_code where user_id = v_uid;
  for i in 1..10 loop
    b := extensions.gen_random_bytes(10);
    v_code := '';
    for j in 0..9 loop v_code := v_code || substr(alphabet, (get_byte(b, j) % 32) + 1, 1); end loop;
    v_salt := encode(extensions.gen_random_bytes(8), 'hex');
    insert into core.mfa_backup_code (user_id, salt, code_hash) values (v_uid, v_salt, encode(extensions.digest(convert_to(v_salt || v_code, 'UTF8'), 'sha256'), 'hex'));
    v_codes := v_codes || (substr(v_code, 1, 5) || '-' || substr(v_code, 6));
  end loop;
  return v_codes;
end $$;

create or replace function core.mfa_backup_left() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from core.mfa_backup_code where user_id = auth.uid() and used_at is null;
$$;

-- Lost phone: a backup code used once. Design: a good code removes the person's authenticators and passkeys (and the
-- other codes), which sends them to set up a new one at once (password session + nothing set up = set-up page).
-- So a code is never a way round the check, only a way to start over. Wrong tries lock out (5 free, then 15 min doubling).
create or replace function core.mfa_backup_use(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_key text; v_id bigint;
begin
  if v_uid is null then raise exception 'Sign in first'; end if;
  v_key := 'bk:' || v_uid;
  if core.auth_throttle_check(v_key) > 0 then raise exception 'Too many tries. Try again later.'; end if;
  select c.id into v_id from core.mfa_backup_code c
   where c.user_id = v_uid and c.used_at is null
     and c.code_hash = encode(extensions.digest(convert_to(c.salt || v_norm, 'UTF8'), 'sha256'), 'hex')
   limit 1;
  if v_id is null then perform core.auth_throttle_fail(v_key); return false; end if;
  perform core.auth_throttle_clear(v_key);
  perform core.mfa_reset(v_uid, nullif(auth.jwt() ->> 'session_id', '')::uuid);
  return true;
end $$;

-- Take away a person's second steps: authenticators, passkeys, codes, counters, "second step done" marks, and every
-- session except p_keep (the one the person is using, if any). Their next password sign-in sets up again.
-- Returns how many authenticators and passkeys were removed.
create or replace function core.mfa_reset(p_user uuid, p_keep uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_a int; v_b int;
begin
  delete from auth.mfa_factors where user_id = p_user;
  get diagnostics v_a = row_count;
  delete from core.passkey where user_id = p_user;
  get diagnostics v_b = row_count;
  delete from core.mfa_backup_code where user_id = p_user;
  delete from core.second_step_done where user_id = p_user;
  delete from core.auth_throttle where key in ('bk:' || p_user, 'totp:' || p_user, 'pk:' || p_user);
  delete from auth.sessions where user_id = p_user and (p_keep is null or id <> p_keep);
  return v_a + v_b;
end $$;

revoke all on function core.second_step_methods(uuid), core.second_step_mark(uuid, uuid, text), core.user_has_password(uuid),
  core.mfa_backup_issue(), core.mfa_backup_left(), core.mfa_backup_use(text), core.mfa_reset(uuid, uuid) from public, anon, authenticated;
grant execute on function core.second_step_methods(uuid), core.second_step_mark(uuid, uuid, text), core.user_has_password(uuid),
  core.mfa_backup_issue(), core.mfa_backup_left(), core.mfa_backup_use(text), core.mfa_reset(uuid, uuid) to service_role;

-- the wrappers a signed-in person's server client calls (core is not exposed)
create or replace function public.mfa_backup_issue() returns text[]
language sql security definer set search_path = '' as $$ select core.mfa_backup_issue(); $$;
create or replace function public.mfa_backup_left() returns int
language sql stable security definer set search_path = '' as $$ select core.mfa_backup_left(); $$;
create or replace function public.mfa_backup_use(p_code text) returns boolean
language sql security definer set search_path = '' as $$ select core.mfa_backup_use(p_code); $$;
revoke all on function public.mfa_backup_issue(), public.mfa_backup_left(), public.mfa_backup_use(text) from public, anon;
grant execute on function public.mfa_backup_issue(), public.mfa_backup_left(), public.mfa_backup_use(text) to authenticated;

-- ------------------------------------------------------------ one-time "set your password" links (service_role)
-- Only for a person who has no password yet (new people). The administrator's server makes the link and shows it on
-- screen; no email is sent. Earlier unused links of the same person stop working. The plain token is returned once.
create or replace function core.password_set_issue(p_user uuid, p_by uuid default null, p_school bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if core.user_has_password(p_user) then raise exception 'This person already has a password'; end if;
  update core.password_set_link set used_at = now() where user_id = p_user and used_at is null;
  insert into core.password_set_link (user_id, token_hash, created_by, school_id)
  values (p_user, encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'), p_by, p_school);
  return v_token;
end $$;
-- is the link good (not used, not past 24 h, person still without a password)? returns the person, without using it
create or replace function core.password_set_peek(p_token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select l.user_id from core.password_set_link l
   where l.token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex')
     and l.used_at is null and l.expires_at > now() and not core.user_has_password(l.user_id);
$$;
-- use the link (once): returns the person, or null when it is used, expired or unknown
create or replace function core.password_set_use(p_token text) returns uuid
language sql security definer set search_path = '' as $$
  update core.password_set_link l set used_at = now()
   where l.token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex')
     and l.used_at is null and l.expires_at > now() and not core.user_has_password(l.user_id)
  returning l.user_id;
$$;
revoke all on function core.password_set_issue(uuid, uuid, bigint), core.password_set_peek(text), core.password_set_use(text) from public, anon, authenticated;
grant execute on function core.password_set_issue(uuid, uuid, bigint), core.password_set_peek(text), core.password_set_use(text) to service_role;

-- ------------------------------------------------------------ CampusTwin access log for these actions (service_role)
create or replace function public.access_log_security(p_school bigint, p_actor uuid, p_target text, p_action text, p_label text,
                                                      p_ip text default null, p_ua text default null, p_country text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uni bigint; v_name text; v_role text; v_ip inet;
begin
  if p_school is null then return; end if;
  select s.university_id into v_uni from public.school s where s.id = p_school;
  if p_actor is not null then select p.full_name, p.role::text into v_name, v_role from public.profile p where p.id = p_actor; end if;
  v_ip := case when p_ip ~ '^[0-9a-fA-F:.]+$' then p_ip::inet end;
  insert into public.access_event (school_id, university_id, actor_id, actor_name, actor_role, kind, action, entity, label, detail, ip, ua, country, ok)
  values (p_school, v_uni, p_actor, coalesce(v_name, 'CampusTwin team'), v_role, 'change', left(p_action, 40), 'Sign-in security', left(p_label, 200),
          jsonb_build_object('person', left(p_target, 120)), v_ip, app.access_ua_family(p_ua), left(p_country, 2), true);
end $$;
revoke all on function public.access_log_security(bigint, uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.access_log_security(bigint, uuid, text, text, text, text, text, text) to service_role;

notify pgrst, 'reload schema';
