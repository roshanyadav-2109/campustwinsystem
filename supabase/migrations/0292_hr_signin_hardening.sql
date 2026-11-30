-- Eternity HR sign-in (0292), on top of the shared 2-step core (0290, 0291).
--   (the database gate on hr.subscribed is in 0292b, applied together with the Worker that has the second-step screens)
--   * auth.mfa_factors insert guard          an authenticator app cannot be added to a login that already has a second
--     step older than 15 minutes (otherwise anyone with only the password could add their own app and pass).
--   * hr.setpw_link_check / hr.mfa_reset_check   HR Head or owner asks for a one-time "set your password" link or a
--     reset of a person's 2-step; the database checks who may and writes the access log, the Worker does the rest
--     (hr.setpw_issue / core.mfa_reset).
--   * hr.demo_flag / hr.user_id_for_email    service role helpers.
-- Forgotten-password reset is deliberately NOT built (owner decision): a link is only made for a login with no password.
-- Needs 0290 applied first.
begin;

create or replace function core.guard_factor_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from core.passkey k where k.user_id = new.user_id and k.created_at < now() - interval '15 minutes')
     or exists (select 1 from auth.mfa_factors f where f.user_id = new.user_id and f.status = 'verified' and f.created_at < now() - interval '15 minutes') then
    raise exception 'A second step is already set up for this login. Ask your administrator to reset it first.';
  end if;
  return new;
end $$;
drop trigger if exists guard_factor_insert on auth.mfa_factors;
create trigger guard_factor_insert before insert on auth.mfa_factors for each row execute function core.guard_factor_insert();

create or replace function hr.user_id_for_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1
$$;
revoke all on function hr.user_id_for_email(text) from public, anon, authenticated;
grant execute on function hr.user_id_for_email(text) to service_role;

-- A demo login (one of the demo organisation's seven) is marked in its app_metadata, which only the server can write.
-- The sign-in checks read that mark (the same one CampusTwin's demo logins carry) and skip the second step.
create or replace function hr.demo_flag(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.demo_login_ok(p_email) then return false; end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"demo": true}'::jsonb
   where lower(email) = lower(btrim(p_email)) and coalesce(raw_app_meta_data ->> 'demo', '') <> 'true';
  return true;
end $$;
revoke all on function hr.demo_flag(text) from public, anon, authenticated;
grant execute on function hr.demo_flag(text) to service_role;

-- Why this person's login may not be touched by an organisation's HR Head (null = it may).
create or replace function hr._login_untouchable(p_org uuid, p_user uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare u auth.users;
begin
  select * into u from auth.users where id = p_user;
  if not found then return 'This person has no login yet.'; end if;
  if lower(u.email) like '%@hr-demo.example.test' then return 'Demo logins cannot be changed.'; end if;
  if exists (select 1 from auth.identities i where i.user_id = p_user and i.provider <> 'email') then
    return 'This person signs in with Google or Microsoft, so there is nothing to set up here.';
  end if;
  if exists (select 1 from core.membership m where m.user_id = p_user and m.org_id <> p_org)
     or exists (select 1 from hr.team t where t.user_id = p_user and t.org_id <> p_org)
     or exists (select 1 from fin.team t where t.user_id = p_user)
     or exists (select 1 from alum.team t where t.user_id = p_user)
     or exists (select 1 from alum.member a where a.user_id = p_user)
     or exists (select 1 from desk.team t where t.user_id = p_user)
     or exists (select 1 from public.person_membership p where p.user_id = p_user)
     or exists (select 1 from public.platform_owner o where lower(o.email) = lower(u.email))
     or exists (select 1 from public.support_officer s where lower(s.email) = lower(u.email)) then
    return 'This login is also used outside this organisation. The person must manage it themselves.';
  end if;
  return null;
end $$;
revoke all on function hr._login_untouchable(uuid, uuid) from public, anon, authenticated;

-- Whether a login already has a password it can be used with. auth.users.encrypted_password cannot tell (a login made
-- without a password still holds a hash of a random value), so: a password set by us (app_metadata.pw_set), a sign-in
-- ever made, or a Google / Microsoft identity all count as "has one".
create or replace function hr._has_password(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(u.raw_app_meta_data ->> 'pw_set', '') = 'true' or u.last_sign_in_at is not null
                          or exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
                     from auth.users u where u.id = p_user), true)
$$;
revoke all on function hr._has_password(uuid) from public, anon, authenticated;

create table if not exists hr.setpw_link (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  used_at    timestamptz
);
alter table hr.setpw_link enable row level security;
revoke all on hr.setpw_link from public, anon, authenticated;

-- Worker only, after hr.setpw_link_check has agreed: make the link (token returned once, only its hash is kept; a new
-- link ends the person's earlier ones).
create or replace function hr.setpw_issue(p_user uuid, p_by uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if hr._has_password(p_user) then raise exception 'This person already has a password'; end if;
  update hr.setpw_link set used_at = now() where user_id = p_user and used_at is null;
  insert into hr.setpw_link (user_id, token_hash, created_by) values (p_user, encode(extensions.digest(v_token, 'sha256'), 'hex'), p_by);
  return v_token;
end $$;
-- a good link (unused, within 24 hours, login still without a password): the person it is for, without using it
create or replace function hr.setpw_peek(p_token text) returns uuid
language sql stable security definer set search_path = '' as $$
  select l.user_id from hr.setpw_link l
   where l.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and l.used_at is null and l.expires_at > now() and not hr._has_password(l.user_id)
$$;
create or replace function hr.setpw_use(p_token text) returns uuid
language sql security definer set search_path = '' as $$
  update hr.setpw_link l set used_at = now()
   where l.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and l.used_at is null and l.expires_at > now() and not hr._has_password(l.user_id)
  returning l.user_id
$$;
revoke all on function hr.setpw_issue(uuid, uuid), hr.setpw_peek(text), hr.setpw_use(text) from public, anon, authenticated;
grant execute on function hr.setpw_issue(uuid, uuid), hr.setpw_peek(text), hr.setpw_use(text) to service_role;

-- HR Head or owner asks for a "set your password" link for a person. Checks and logs; returns the login, for which the
-- Worker then makes the link (hr.setpw_issue; 24 hours, once; only for a login with no password yet).
create or replace function hr.setpw_link_check(p_employee bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_why text;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not (hr.has_role(e.org_id, 'hr_head') or hr.has_role(e.org_id, 'owner')) then
    raise exception 'You cannot do this';
  end if;
  if not hr.writable(e.org_id) then raise exception 'This organisation is read-only'; end if;
  if e.user_id is null then
    if e.email is null then raise exception 'Add this person''s email to the record first.'; end if;
    return null;  -- nobody has a login with this email yet: the Worker makes one (without a password) and asks again
  end if;
  if e.user_id = auth.uid() then raise exception 'You cannot make a link for yourself.'; end if;
  v_why := hr._login_untouchable(e.org_id, e.user_id);
  if v_why is not null then raise exception '%', v_why; end if;
  if hr._has_password(e.user_id) then raise exception 'This person already has a password. Use Reset 2-step if they lost their device.'; end if;
  perform hr.log_event(e.org_id, 'change', 'link_made', 'set_password_link', e.id::text, e.code || ' ' || e.full_name, null, jsonb_build_object('hours', 24));
  return e.user_id;
end $$;
revoke all on function hr.setpw_link_check(bigint) from public, anon;
grant execute on function hr.setpw_link_check(bigint) to authenticated;

-- Lost device: the HR Head or owner asks to clear a person's second step. Checks and logs; returns the login whose
-- factors the Worker then removes through the admin API.
create or replace function hr.mfa_reset_check(p_employee bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_why text;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not (hr.has_role(e.org_id, 'hr_head') or hr.has_role(e.org_id, 'owner')) then
    raise exception 'You cannot do this';
  end if;
  if not hr.writable(e.org_id) then raise exception 'This organisation is read-only'; end if;
  if e.user_id is null then raise exception 'This person has no login yet.'; end if;
  if e.user_id = auth.uid() then raise exception 'You cannot reset your own 2-step. Ask another HR Head.'; end if;
  v_why := hr._login_untouchable(e.org_id, e.user_id);
  if v_why is not null then raise exception '%', v_why; end if;
  -- an HR Head cannot reset the owner or another HR Head; the owner can reset anyone here
  if not hr.has_role(e.org_id, 'owner') and (
       exists (select 1 from core.membership m where m.org_id = e.org_id and m.user_id = e.user_id and m.role = 'owner' and m.status = 'active')
    or exists (select 1 from hr.role_grant g where g.org_id = e.org_id and g.user_id = e.user_id and g.role = 'hr_head')) then
    raise exception 'Only the account owner can reset the 2-step of the owner or an HR Head.';
  end if;
  perform hr.log_event(e.org_id, 'change', 'mfa_reset', 'two_step', e.id::text, e.code || ' ' || e.full_name, null, null);
  return e.user_id;
end $$;
revoke all on function hr.mfa_reset_check(bigint) from public, anon;
grant execute on function hr.mfa_reset_check(bigint) to authenticated;

-- The Worker writes this when a person has used their link (the person is not signed in yet, so the database cannot).
create or replace function hr.log_set_password_used(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e record;
begin
  for e in select org_id, id, code, full_name from hr.employee where user_id = p_user and status <> 'left' loop
    perform hr.log_event(e.org_id, 'change', 'link_used', 'set_password_link', e.id::text, e.code || ' ' || e.full_name, null, null);
  end loop;
end $$;
revoke all on function hr.log_set_password_used(uuid) from public, anon, authenticated;
grant execute on function hr.log_set_password_used(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
