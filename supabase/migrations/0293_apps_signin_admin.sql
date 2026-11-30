-- 0293: sign-in administration for Eternity Desk, Finance and Alumni (needs 0290 and 0291).
-- An organisation's admin may (a) make a one-time "set your password" link for a new person of theirs and
-- (b) reset a person's second step (lost device). Both are decided here, in the database, and logged in core.audit_event:
--   core.app_person_access(product, org, person, action)   returns null when allowed (and logs it), otherwise the reason
--   desk.person_access / fin.person_access / alum.person_access   wrappers a signed-in admin's own session calls
-- The Worker only acts (makes the link / removes the second steps, with the service role) after this said yes.
-- Allowed only when ALL hold:
--   * the caller is an admin of this organisation in this product (desk.role / fin.role / alum.role, which already
--     refuse a password session that has not passed its second step - see 0293b);
--   * the person belongs to this organisation in this product (team, or alumni member with a login, or org owner/admin);
--   * the person's login is used nowhere else: no other organisation (membership or any product team), no CampusTwin
--     school record, not a platform owner or support officer, no Google/Microsoft identity - otherwise the person
--     manages it themselves (one login serves every Eternity product, so this stops an administrator taking over
--     someone else's account);
--   * a link is only for a person with no password yet (forgotten-password reset is on hold, owner decision);
--   * 2-step reset is not for yourself.
begin;

create or replace function core.app_person_access(p_product text, p_org uuid, p_target uuid, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_role text; v_in boolean; u auth.users; a auth.users;
begin
  if v_actor is null then return 'Sign in first.'; end if;
  if p_action not in ('set_password_link', 'reset_2step') then return 'Unknown action.'; end if;
  select * into u from auth.users where id = p_target;
  if not found then return 'This person has no login yet.'; end if;
  select * into a from auth.users where id = v_actor;

  if p_product = 'desk' then
    v_role := desk.role(p_org);
    v_in := exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = p_target);
  elsif p_product = 'finance' then
    v_role := fin.role(p_org);
    v_in := exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = p_target);
  elsif p_product = 'alumni' then
    v_role := alum.role(p_org);
    v_in := exists (select 1 from alum.team t where t.org_id = p_org and t.user_id = p_target)
         or exists (select 1 from alum.member m where m.org_id = p_org and m.user_id = p_target and m.status = 'verified');
  else
    return 'Unknown product.';
  end if;
  if v_role is distinct from 'admin' then return 'Only an administrator can do this.'; end if;
  v_in := v_in or exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = p_target and m.status = 'active' and m.role in ('owner', 'admin'));
  if not v_in then return 'This person is not part of this organisation here.'; end if;

  if lower(u.email) like '%@hr-demo.example.test' or u.raw_app_meta_data ->> 'demo' = 'true' then return 'Demo logins cannot be changed.'; end if;
  if exists (select 1 from auth.identities i where i.user_id = p_target and i.provider <> 'email') then
    return 'This person signs in with Google or Microsoft, so there is nothing to set up here.';
  end if;
  if exists (select 1 from core.membership m where m.user_id = p_target and m.org_id <> p_org)
     or exists (select 1 from desk.team t where t.user_id = p_target and t.org_id <> p_org)
     or exists (select 1 from fin.team t where t.user_id = p_target and t.org_id <> p_org)
     or exists (select 1 from alum.team t where t.user_id = p_target and t.org_id <> p_org)
     or exists (select 1 from alum.member m where m.user_id = p_target and m.org_id <> p_org)
     or exists (select 1 from hr.team t where t.user_id = p_target and t.org_id <> p_org)
     or exists (select 1 from hr.employee e where e.user_id = p_target and e.org_id <> p_org)
     or exists (select 1 from public.person_membership p where p.user_id = p_target)
     or exists (select 1 from public.platform_owner o where lower(o.email) = lower(u.email))
     or exists (select 1 from public.support_officer s where lower(s.email) = lower(u.email)) then
    return 'This login is also used outside this organisation. The person must manage it themselves.';
  end if;

  if p_action = 'set_password_link' and core.user_has_password(p_target) then
    return 'This person already has a password.';
  end if;
  if p_action = 'reset_2step' and p_target = v_actor then
    return 'Use a backup code to reset your own second step.';
  end if;

  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (p_org, p_product, v_actor, a.email, case p_action when 'set_password_link' then 'signin.set_password_link' else 'signin.reset_2step' end,
          'login', p_target::text, jsonb_build_object('person', u.email));
  return null;
end $$;
revoke all on function core.app_person_access(text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function core.app_person_access(text, uuid, uuid, text) to service_role;

create or replace function desk.person_access(p_org uuid, p_target uuid, p_action text) returns text
language sql security definer set search_path = '' as $$ select core.app_person_access('desk', p_org, p_target, p_action) $$;
create or replace function fin.person_access(p_org uuid, p_target uuid, p_action text) returns text
language sql security definer set search_path = '' as $$ select core.app_person_access('finance', p_org, p_target, p_action) $$;
create or replace function alum.person_access(p_org uuid, p_target uuid, p_action text) returns text
language sql security definer set search_path = '' as $$ select core.app_person_access('alumni', p_org, p_target, p_action) $$;
revoke all on function desk.person_access(uuid, uuid, text), fin.person_access(uuid, uuid, text), alum.person_access(uuid, uuid, text) from public, anon;
grant execute on function desk.person_access(uuid, uuid, text), fin.person_access(uuid, uuid, text), alum.person_access(uuid, uuid, text) to authenticated, service_role;
-- the wrapper runs as its owner, so core.app_person_access must be callable by that owner (it is: owner = postgres)

-- What the admin screens show about a person: has a password? which second steps? (service role)
create or replace function core.app_person_state(p_users uuid[]) returns table (user_id uuid, has_password boolean, totp int, passkeys int, via_provider boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, coalesce(u.encrypted_password, '') <> '',
         (select count(*)::int from auth.mfa_factors f where f.user_id = u.id and f.factor_type = 'totp' and f.status = 'verified'),
         (select count(*)::int from core.passkey k where k.user_id = u.id),
         exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'email')
  from auth.users u where u.id = any (p_users)
$$;
revoke all on function core.app_person_state(uuid[]) from public, anon, authenticated;
grant execute on function core.app_person_state(uuid[]) to service_role;

notify pgrst, 'reload schema';
commit;
