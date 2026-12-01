-- 0383 (Fable C1): password self-sign-up no longer lets a stranger pre-register someone else's email.
--  1. Password sign-up is allowed only when the email matches no record anywhere (core.email_has_record) and the login is
--     created with email_proven=false. 0382's blanket block becomes this rule (same trigger, still the enforcement point).
--  2. Every email-based link skips a login with pw_signup=true and email_proven not true (core.login_unproven).
--  3. A Google / Microsoft sign-in (which proves the email) landing on such a login proves it and clears its password,
--     authenticator factors, passkeys, backup codes and sessions (core.neutralise_login), then records link to the real person.
--  4. Email proof by code (core.email_proof_issue/confirm), behind the switch core.feature_switch 'email_proof' (off until a sender exists).
-- Existing logins are untouched: only pw_signup logins can be "unproven", and none exist.

create or replace function core.login_unproven(p_meta jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_meta ->> 'pw_signup', '') = 'true' and coalesce(p_meta ->> 'email_proven', '') <> 'true'
$$;
grant execute on function core.login_unproven(jsonb) to service_role;

-- True when the email is on any record: an institution's staff/parent/student, an HR employee, an alumnus, a desk committee
-- member, a platform owner / support officer, or a sign-up in progress.
create or replace function core.email_has_record(p_email text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  if e = '' then return false; end if;
  return exists (select 1 from public.staff where lower(email) = e)
      or exists (select 1 from public.student where lower(email) = e)
      or exists (select 1 from public.guardian where lower(email) = e)
      or exists (select 1 from hr.employee where lower(email) = e)
      or exists (select 1 from alum.member where lower(email) = e)
      or exists (select 1 from desk.committee_member where lower(email) = e)
      or exists (select 1 from public.platform_owner where lower(email) = e)
      or exists (select 1 from public.support_officer where lower(email) = e)
      or exists (select 1 from core.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now())
      or exists (select 1 from fin.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now())
      or exists (select 1 from desk.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now())
      or exists (select 1 from alum.signup_intent i where i.email = e and i.used_at is null and i.expires_at > now());
end $$;
revoke all on function core.email_has_record(text) from public, anon, authenticated;
grant execute on function core.email_has_record(text) to service_role;

-- The provider has proven this login's email: mark it proven and remove everything a squatter could still use.
create or replace function core.neutralise_login(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare u auth.users;
begin
  select * into u from auth.users where id = p_user;
  if not found or not core.login_unproven(u.raw_app_meta_data) then return false; end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('email_proven', true, 'pw_set', false),
                        encrypted_password = ''
   where id = p_user;
  perform core.mfa_reset(p_user, null);
  delete from auth.webauthn_credentials where user_id = p_user;
  delete from auth.webauthn_challenges where user_id = p_user;
  return true;
end $$;
revoke all on function core.neutralise_login(uuid) from public, anon, authenticated;
grant execute on function core.neutralise_login(uuid) to service_role;

-- For a sign-in whose email the provider has just proven (CampusTwin callback, before any record is linked).
create or replace function core.prove_login_email(p_email text) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id from auth.users where lower(email) = lower(btrim(p_email)) and core.login_unproven(raw_app_meta_data) loop
    if core.neutralise_login(r.id) then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function core.prove_login_email(text) from public, anon, authenticated;
grant execute on function core.prove_login_email(text) to service_role;

-- A Google / Microsoft identity with the login's own email proves it (Supabase links by verified email).
create or replace function core.identity_proves_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.provider <> 'email'
     and lower(coalesce(new.identity_data ->> 'email', '')) = (select lower(u.email) from auth.users u where u.id = new.user_id)
     and coalesce(new.identity_data ->> 'email_verified', 'true') <> 'false' then
    perform core.neutralise_login(new.user_id);
  end if;
  return new;
end $$;
revoke all on function core.identity_proves_email() from public, anon, authenticated;
drop trigger if exists zz_identity_proves_email on auth.identities;
create trigger zz_identity_proves_email after insert on auth.identities for each row execute function core.identity_proves_email();

-- 5. The sign-up rule (replaces 0382's blanket block; still a BEFORE INSERT trigger on auth.users).
create or replace function core.block_pw_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'pw_signup', '') = 'true' then
    if core.email_has_record(new.email) then
      raise exception 'This email is already on someone''s records. Sign in with Google or Microsoft instead.' using errcode = 'P0001';
    end if;
    new.raw_app_meta_data := new.raw_app_meta_data || '{"email_proven": false}'::jsonb;
  end if;
  return new;
end $$;
revoke all on function core.block_pw_signup() from public, anon, authenticated;

-- 4. Email proof by code, behind a switch.
create table if not exists core.feature_switch (name text primary key, enabled boolean not null default false);
alter table core.feature_switch enable row level security;
revoke all on core.feature_switch from public, anon, authenticated;
insert into core.feature_switch (name, enabled) values ('email_proof', false) on conflict (name) do nothing;
create table if not exists core.email_proof (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code_hash text not null, expires_at timestamptz not null, tries int not null default 0);
alter table core.email_proof enable row level security;
revoke all on core.email_proof from public, anon, authenticated;

create or replace function core.email_proof_issue(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not coalesce((select enabled from core.feature_switch where name = 'email_proof'), false) then raise exception 'Email proof is not switched on'; end if;
  v_code := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text, 6, '0');
  insert into core.email_proof (user_id, code_hash, expires_at, tries)
  values (p_user, encode(sha256(convert_to(v_code || p_user::text, 'utf8')), 'hex'), now() + interval '15 minutes', 0)
  on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0;
  return v_code;  -- the caller emails it; never shown on screen
end $$;
create or replace function core.email_proof_confirm(p_user uuid, p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare r core.email_proof;
begin
  select * into r from core.email_proof where user_id = p_user for update;
  if not found or r.expires_at < now() or r.tries >= 5 then return false; end if;
  if r.code_hash <> encode(sha256(convert_to(coalesce(p_code, '') || p_user::text, 'utf8')), 'hex') then
    update core.email_proof set tries = tries + 1 where user_id = p_user;
    return false;
  end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"email_proven": true}'::jsonb where id = p_user;
  delete from core.email_proof where user_id = p_user;
  return true;
end $$;
revoke all on function core.email_proof_issue(uuid) from public, anon, authenticated;
revoke all on function core.email_proof_confirm(uuid, text) from public, anon, authenticated;
grant execute on function core.email_proof_issue(uuid) to service_role;
grant execute on function core.email_proof_confirm(uuid, text) to service_role;

-- 2. Patch the CURRENT definitions of every email-based link.
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); d2 text;
begin
  d2 := replace(d, p_find, p_repl);
  if d2 = d then raise exception 'patch did not apply to %', p_sig; end if;
  execute d2;
end $$;

select pg_temp._patch(v.sig::regprocedure, 'where lower(u.email) = lower(btrim(p_email));', 'where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);')
from (values ('hr.grant_role(uuid,text,text)'), ('fin.grant_role(uuid,text,text)'), ('desk.grant_role(uuid,text,text)'), ('alum.grant_role(uuid,text,text,jsonb)')) v(sig);
select pg_temp._patch('fin.group_grant(bigint,text,text)', 'from auth.users where lower(email) = lower(btrim(p_email));', 'from auth.users where lower(email) = lower(btrim(p_email)) and not core.login_unproven(raw_app_meta_data);');
select pg_temp._patch('hr.employee_link()', 'where lower(u.email) = new.email limit 1;', 'where lower(u.email) = new.email and not core.login_unproven(u.raw_app_meta_data) limit 1;');
select pg_temp._patch('alum.member_rules()', 'where lower(u.email) = new.email limit 1;', 'where lower(u.email) = new.email and not core.login_unproven(u.raw_app_meta_data) limit 1;');
select pg_temp._patch('hr.link_login(bigint,text)', 'where lower(u.email) = v_email;', 'where lower(u.email) = v_email and not core.login_unproven(u.raw_app_meta_data);');
select pg_temp._patch('core.login_for_email(text)', 'where lower(u.email) = lower(btrim(p_email))', 'where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data)');
select pg_temp._patch('public.auth_user_for_email(text)', 'where lower(u.email) = lower(trim(p_email))', 'where lower(u.email) = lower(trim(p_email)) and not core.login_unproven(u.raw_app_meta_data)');
select pg_temp._patch('alum._link_on_sign_in()', 'new.email_confirmed_at is not null then', 'new.email_confirmed_at is not null and not core.login_unproven(new.raw_app_meta_data) then');
select pg_temp._patch('core.app_person_access(text,uuid,uuid,text)', 'if exists (select 1 from auth.identities i where i.user_id = p_target and i.provider <> ''email'') then',
  'if core.login_unproven(u.raw_app_meta_data) then return ''This login has not proven its email yet. The person should sign in with Google or Microsoft.''; end if;
  if exists (select 1 from auth.identities i where i.user_id = p_target and i.provider <> ''email'') then');

-- the alumni link also runs the moment a login becomes proven
drop trigger if exists alum_link_on_sign_in on auth.users;
create trigger alum_link_on_sign_in after insert or update of last_sign_in_at, raw_app_meta_data on auth.users for each row execute function alum._link_on_sign_in();

-- Sign-up checks in each app: an existing login OR a record anywhere means "not available" (all-zero id = a record exists).
create or replace function hr.user_id_for_email(p_email text) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1),
                  case when core.email_has_record(p_email) then '00000000-0000-0000-0000-000000000000'::uuid end) $$;
create or replace function fin.user_id_for_email(p_email text) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1),
                  case when core.email_has_record(p_email) then '00000000-0000-0000-0000-000000000000'::uuid end) $$;
create or replace function desk.user_id_for_email(p_email text) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1),
                  case when core.email_has_record(p_email) then '00000000-0000-0000-0000-000000000000'::uuid end) $$;
create or replace function alum.user_id_for_email(p_email text) returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1),
                  case when core.email_has_record(p_email) then '00000000-0000-0000-0000-000000000000'::uuid end) $$;

-- CampusTwin's callback reaches it through the public schema (service role only).
create or replace function public.prove_login_email(p_email text) returns integer language sql security definer set search_path = '' as $$
  select core.prove_login_email(p_email) $$;
revoke all on function public.prove_login_email(text) from public, anon, authenticated;
grant execute on function public.prove_login_email(text) to service_role;
