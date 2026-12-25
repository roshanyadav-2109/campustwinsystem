-- 1062: email + 6-digit PIN for institution people (owner, 25 Dec 2026), replacing email + password + authenticator.
--   core.sign_in_pin     one row per login: the PIN's bcrypt hash (pgcrypto, never the PIN), wrong-try counter, lock.
--                        The PIN is NOT the Supabase password: GoTrue would let anyone try it straight against /token with
--                        no per-account lock and no device check. Setting a PIN replaces the password with a random one
--                        nobody knows, so the old password stops working at once.
--   core.device          (0298) gains pin_trusted_at / pin_trusted_via: this browser has been confirmed for PIN sign-in on
--                        this login (by Google / Microsoft with the login's own email, or while already signed in safely).
--                        Signing a device out, or the office's 2-step reset, forgets it.
--   core.pin_check       5 wrong PINs lock PIN sign-in for that login for 15 minutes (counted here, not in the browser).
--   core.pin_link_*      the office's one-time link now sets (or resets) a PIN; it uses the same rows as the old
--                        set-password links, so a link made before this migration still works, now for a PIN.
--   core.mfa_reset       (0290) also forgets the login's confirmed devices.
-- Everything is security definer, executable by service_role only. Eternity console logins keep password + second step.
begin;

create table if not exists core.sign_in_pin (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  pin_hash     text not null,
  fails        int not null default 0,
  last_fail_at timestamptz,
  locked_until timestamptz,
  set_at       timestamptz not null default now()
);
alter table core.sign_in_pin enable row level security;
revoke all on core.sign_in_pin from public, anon, authenticated;
grant all on core.sign_in_pin to service_role;

alter table core.device add column if not exists pin_trusted_at timestamptz;
alter table core.device add column if not exists pin_trusted_via text check (pin_trusted_via is null or char_length(pin_trusted_via) <= 20);

-- Signing a device out (device_revoke, device_revoke_others: they set revoked_at) also forgets it for PIN sign-in, and a later
-- sign-in that clears revoked_at (device_register) does not bring the trust back.
create or replace function core.device_forget_pin_trust() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then new.pin_trusted_at := null; new.pin_trusted_via := null; end if;
  return new;
end $$;
drop trigger if exists device_forget_pin_trust on core.device;
create trigger device_forget_pin_trust before update of revoked_at on core.device for each row execute function core.device_forget_pin_trust();

-- ------------------------------------------------------------ the PIN itself
-- Why a PIN is refused, in plain words (null = fine): 6 digits, not one digit repeated, not a run up or down
-- (123456, 654321, 345678), not a short pattern repeated (121212, 123123).
create or replace function core.pin_problem(p_pin text) returns text
language plpgsql immutable set search_path = '' as $$
declare v_up boolean := true; v_down boolean := true; v_i int;
begin
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then return 'Use exactly 6 digits.'; end if;
  for v_i in 2..6 loop
    if substr(p_pin, v_i, 1)::int <> substr(p_pin, v_i - 1, 1)::int + 1 then v_up := false; end if;
    if substr(p_pin, v_i, 1)::int <> substr(p_pin, v_i - 1, 1)::int - 1 then v_down := false; end if;
  end loop;
  if v_up or v_down or p_pin = repeat(substr(p_pin, 1, 1), 6) or p_pin = repeat(substr(p_pin, 1, 2), 3) or p_pin = repeat(substr(p_pin, 1, 3), 2) then
    return 'That PIN is too easy to guess. Pick another.';
  end if;
  return null;
end $$;

-- Set or change a login's PIN. The Supabase password is replaced by a random one (the old password stops working; kept for
-- people who also use another Eternity product), and the
-- login is marked: app_metadata.pin_set = true, pw_set = false. Raises with the plain reason for a refused PIN.
create or replace function core.pin_set(p_user uuid, p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_problem text := core.pin_problem(p_pin);
begin
  if v_problem is not null then raise exception '%', v_problem; end if;
  if not exists (select 1 from auth.users where id = p_user) then return false; end if;
  insert into core.sign_in_pin as s (user_id, pin_hash) values (p_user, extensions.crypt(p_pin, extensions.gen_salt('bf', 10)))
  on conflict (user_id) do update set pin_hash = excluded.pin_hash, fails = 0, last_fail_at = null, locked_until = null, set_at = now();
  -- Someone who also works in another Eternity product (Finance, HR, Desk...) signs in there with a password until those
  -- products take PINs too, so theirs is kept; CampusTwin itself still asks for the PIN (pin_state says so).
  if exists (select 1 from core.membership m join core.product_access a on a.membership_id = m.id
              where m.user_id = p_user and m.status = 'active' and a.product_code <> 'campustwin') then
    update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"pin_set": true}'::jsonb where id = p_user;
  else
    update auth.users
       set encrypted_password = extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf', 10)),
           raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"pin_set": true, "pw_set": false}'::jsonb
     where id = p_user;
  end if;
  return true;
end $$;

-- A PIN sign-in try. Returns {ok, user, wait}: ok with the login on a right PIN; otherwise wait = seconds PIN sign-in is still
-- locked for this login (0 = try again). 5 wrong PINs in a row lock it for 15 minutes; a wrong try more than a day after the
-- last one starts the count again. An unknown email or a login with no PIN answers like a wrong PIN (and takes as long).
create or replace function core.pin_check(p_email text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_row core.sign_in_pin; v_fails int;
begin
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, ''))) and u.deleted_at is null limit 1;
  if v_user is not null then select * into v_row from core.sign_in_pin where user_id = v_user for update; end if;
  if v_row.user_id is null then
    perform extensions.crypt(coalesce(p_pin, ''), '$2a$10$abcdefghijklmnopqrstuu');   -- the same work as a real check
    return jsonb_build_object('ok', false, 'user', null, 'wait', 0);
  end if;
  if v_row.locked_until > now() then
    return jsonb_build_object('ok', false, 'user', null, 'wait', ceil(extract(epoch from v_row.locked_until - now()))::int);
  end if;
  if coalesce(p_pin, '') ~ '^[0-9]{6}$' and v_row.pin_hash = extensions.crypt(p_pin, v_row.pin_hash) then
    update core.sign_in_pin set fails = 0, last_fail_at = null, locked_until = null where user_id = v_user;
    return jsonb_build_object('ok', true, 'user', v_user, 'wait', 0);
  end if;
  v_fails := case when v_row.last_fail_at < now() - interval '24 hours' then 1 else v_row.fails + 1 end;
  if v_fails >= 5 then
    update core.sign_in_pin set fails = 0, last_fail_at = now(), locked_until = now() + interval '15 minutes' where user_id = v_user;
    return jsonb_build_object('ok', false, 'user', null, 'wait', 900);
  end if;
  update core.sign_in_pin set fails = v_fails, last_fail_at = now() where user_id = v_user;
  return jsonb_build_object('ok', false, 'user', null, 'wait', 0);
end $$;

-- Where a login stands: has a PIN; still has an old password (set with a link before PINs) and no PIN, so it is asked to set one.
create or replace function core.pin_state(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'has_pin', exists (select 1 from core.sign_in_pin s where s.user_id = p_user),
    'has_password', not exists (select 1 from core.sign_in_pin s where s.user_id = p_user)
                    and coalesce((select u.raw_app_meta_data ->> 'pw_set' from auth.users u where u.id = p_user), '') = 'true');
$$;

-- After the email on the sign-in page (owner, 25 Dec 2026): has this email set a PIN? No -> "You're new here, set your PIN"
-- with Google / Microsoft; yes -> the six PIN boxes. An unknown email answers false too, so it says nothing about who is
-- registered; only whether a PIN exists. Called from the server only (the sign-in edge limits apply).
create or replace function core.pin_known(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u join core.sign_in_pin s on s.user_id = u.id where lower(u.email) = lower(trim(coalesce(p_email, ''))));
$$;

-- ------------------------------------------------------------ confirmed devices
-- This browser (SHA-256 of its device cookie) is confirmed for PIN sign-in on this login. Makes the device row if the browser
-- has not signed in to this login before (the first sign-in fills in the rest).
create or replace function core.pin_device_trust(p_user uuid, p_key_hash text, p_via text, p_ua text default null, p_browser text default null, p_os text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or coalesce(p_key_hash, '') !~ '^[0-9a-f]{64}$' then return false; end if;
  if not exists (select 1 from auth.users where id = p_user) then return false; end if;
  insert into core.device as d (user_id, device_key_hash, user_agent, browser, os, pin_trusted_at, pin_trusted_via)
  values (p_user, p_key_hash, left(p_ua, 300), left(p_browser, 60), left(p_os, 60), now(), left(coalesce(p_via, 'unknown'), 20))
  on conflict (user_id, device_key_hash) do update set revoked_at = null, pin_trusted_at = now(), pin_trusted_via = left(coalesce(p_via, 'unknown'), 20), last_seen = now();
  return true;
end $$;

create or replace function core.pin_device_trusted(p_user uuid, p_key_hash text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.device d where d.user_id = p_user and d.device_key_hash = p_key_hash
                    and d.pin_trusted_at is not null and d.revoked_at is null);
$$;

-- ------------------------------------------------------------ the office's one-time link: set (or reset) a PIN
-- Same table as the set-password links (0290). Unlike those, a link may be made for someone who already signed in: a
-- forgotten PIN is reset this way. A new PIN alone opens nothing on an unknown browser (Google / Microsoft confirm it).
create or replace function core.pin_link_issue(p_user uuid, p_by uuid default null, p_school bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not exists (select 1 from auth.users where id = p_user) then raise exception 'No such login'; end if;
  update core.password_set_link set used_at = now() where user_id = p_user and used_at is null;
  insert into core.password_set_link (user_id, token_hash, created_by, school_id)
  values (p_user, encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'), p_by, p_school);
  return v_token;
end $$;

create or replace function core.pin_link_peek(p_token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select l.user_id from core.password_set_link l
   where l.token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex')
     and l.used_at is null and l.expires_at > now();
$$;

-- Use the link (once) and set the PIN, together: a refused PIN leaves the link unused. Returns the login, or null when the
-- link is used, expired or unknown.
create or replace function core.pin_link_use(p_token text, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_problem text := core.pin_problem(p_pin); v_user uuid;
begin
  if v_problem is not null then raise exception '%', v_problem; end if;
  update core.password_set_link l set used_at = now()
   where l.token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex')
     and l.used_at is null and l.expires_at > now()
  returning l.user_id into v_user;
  if v_user is null then return null; end if;
  perform core.pin_set(v_user, p_pin);
  -- a PIN given by the office (or reset) starts again: every remembered device must be confirmed afresh (owner, 25 Dec 2026)
  update core.device set pin_trusted_at = null, pin_trusted_via = null where user_id = v_user and pin_trusted_at is not null;
  return v_user;
end $$;

-- ------------------------------------------------------------ 2-step reset (0290) also forgets confirmed devices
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
  update core.device set pin_trusted_at = null, pin_trusted_via = null where user_id = p_user and pin_trusted_at is not null;
  delete from auth.sessions where user_id = p_user and (p_keep is null or id <> p_keep);
  return v_a + v_b;
end $$;

revoke all on function core.device_forget_pin_trust(), core.pin_problem(text), core.pin_set(uuid, text), core.pin_check(text, text), core.pin_state(uuid), core.pin_known(text),
  core.pin_device_trust(uuid, text, text, text, text, text), core.pin_device_trusted(uuid, text),
  core.pin_link_issue(uuid, uuid, bigint), core.pin_link_peek(text), core.pin_link_use(text, text), core.mfa_reset(uuid, uuid) from public, anon, authenticated;
grant execute on function core.pin_problem(text), core.pin_set(uuid, text), core.pin_check(text, text), core.pin_state(uuid), core.pin_known(text),
  core.pin_device_trust(uuid, text, text, text, text, text), core.pin_device_trusted(uuid, text),
  core.pin_link_issue(uuid, uuid, bigint), core.pin_link_peek(text), core.pin_link_use(text, text), core.mfa_reset(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
