-- =============================================================================
-- 0973: the IT coordinator in Eternity Finance (owner, 10 Dec 2026). "Settings and fixes, never data."
-- Builds on 0970 (core.is_it_coordinator_org, core.it_protected_user, public.it_may_help).
--
-- 1. fin.it_here(org): the signed-in person is the institution's IT coordinator and the organisation has Finance. It adds them to
--    NO role: fin.has_role / fin.role / fin.my_orgs are unchanged, so every row rule and data function still says no.
-- 2. Entry: fin.my_org_list lists the coordinator's organisations too; fin.my_context answers them with it = true and no role.
-- 3. Roles: the coordinator gives, limits to campuses and removes the roles a Finance Head gives (accountant, cashier, auditor,
--    viewer). Never Finance Head or Approver (owner only, as before), never their own roles, never a protected login (the head,
--    the main admin, owner/admin logins, other coordinators). Role changes stay in the audit trail (fin.audit_change on role_grant).
--    fin.list_roles and fin.role_campus_info answer them (names, emails, roles; nothing else).
-- 4. Settings they may change: API keys and webhooks (fin._api_head), payment gateways' TECHNICAL setup (add in test or live mode,
--    keys, Razorpay webhook secret, test connection, remove an unused one). The account payments settle into is kept as it is
--    when the coordinator saves keys; switching online payment on/off, the gateway application and every bank account stay with
--    the owner / Finance Head. fin.it_developer lists keys, key use, webhook addresses and deliveries (no payloads) for the
--    Developer page.
-- 5. fin.it_logins(org): the organisation's logins for the Sign-in help page (name, email, roles, last sign-in, protected), for
--    the coordinator and the main admin.
-- Self-test: scripts/test-0973.sql. Idempotent (patches check their anchors, like 0881/0882).
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. who
create or replace function fin.it_here(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and auth.uid() is not null and coalesce(core.is_it_coordinator_org(p_org), false) and fin.subscribed(p_org)
$$;
revoke all on function fin.it_here(uuid) from public, anon;
grant execute on function fin.it_here(uuid) to authenticated, service_role;

-- a one-off patch helper (this session only): replace one anchor that must occur exactly once, unless already patched
create or replace function pg_temp.it_patch(p_fn regprocedure, p_from text, p_to text, p_done text) returns void
language plpgsql as $f$
declare v text := pg_get_functiondef(p_fn); n int;
begin
  if position(p_done in v) > 0 then return; end if;
  n := (length(v) - length(replace(v, p_from, ''))) / length(p_from);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_fn, n; end if;
  execute replace(v, p_from, p_to);
end $f$;

-- ------------------------------------------------------------ 2. entry
create or replace function fin.my_org_list() returns table(id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, o.name)::text
  from (select x from fin.my_orgs() x
        union
        -- the IT coordinator's organisations (0973): listed, with no role
        select o2.id from core.organisation o2
         where o2.status = 'active' and o2.account_id in (select core.it_accounts()) and fin.subscribed(o2.id)) m(id)
  join core.organisation o on o.id = m.id left join fin.settings s on s.org_id = o.id
  order by 2
$$;

select pg_temp.it_patch('fin.my_context(uuid)',
  'if p_org not in (select fin.my_orgs()) then return null; end if;',
  'if p_org not in (select fin.my_orgs()) and not fin.it_here(p_org) then return null; end if;',
  'fin.it_here(p_org)');
select pg_temp.it_patch('fin.my_context(uuid)',
  '''role'', fin.role(p_org), ''roles'', to_jsonb(v_roles),',
  '''role'', fin.role(p_org), ''roles'', to_jsonb(v_roles), ''it'', fin.it_here(p_org),',
  '''it'', fin.it_here(p_org)');

-- ------------------------------------------------------------ 3. roles
create or replace function fin.grant_role(p_org uuid, p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_it boolean;
begin
  if p_role not in ('finance_head', 'accountant', 'cashier', 'approver', 'auditor', 'viewer') then raise exception 'Unknown role'; end if;
  -- the IT coordinator (0973) gives what a Finance Head gives
  v_it := not (fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head')) and fin.it_here(p_org);
  if not (fin.has_role(p_org, 'owner') or ((fin.has_role(p_org, 'finance_head') or v_it) and p_role not in ('finance_head', 'approver'))) then
    raise exception 'Only the account owner can make a Finance Head or an Approver; Finance Heads and the IT coordinator give the other roles';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  if v_it and (v_user = auth.uid() or core.it_protected_user(p_org, v_user)) then
    raise exception 'The IT coordinator cannot change their own roles, or those of the head, the main admin, an owner login or another IT coordinator';
  end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'finance') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
end $$;

create or replace function fin.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_it boolean;
begin
  v_it := not (fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head')) and fin.it_here(p_org);
  if not (fin.has_role(p_org, 'owner') or (fin.has_role(p_org, 'finance_head') and p_role <> 'finance_head')
          or (v_it and p_role not in ('finance_head', 'approver'))) then
    raise exception 'Only the account owner can remove a Finance Head; Finance Heads and the IT coordinator remove the other roles';
  end if;
  if v_it and (p_user = auth.uid() or core.it_protected_user(p_org, p_user)) then
    raise exception 'The IT coordinator cannot change their own roles, or those of the head, the main admin, an owner login or another IT coordinator';
  end if;
  if p_role = 'finance_head'
     and not exists (select 1 from fin.role_grant g where g.org_id = p_org and g.role = 'finance_head' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user) then
    raise exception 'Keep at least one Finance Head';
  end if;
  delete from fin.role_grant where org_id = p_org and user_id = p_user and role = p_role;
  if p_role = 'finance_head' then delete from fin.team where org_id = p_org and user_id = p_user and role = 'admin'; end if;
end $$;

create or replace function fin.set_role_campuses(p_org uuid, p_user uuid, p_role text, p_campuses bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[] := core.org_served_campuses(p_org, 'finance'); v bigint[]; v_it boolean;
begin
  v_it := not (fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head')) and fin.it_here(p_org);
  if not (fin.has_role(p_org, 'owner') or ((fin.has_role(p_org, 'finance_head') or v_it) and p_role not in ('finance_head', 'approver'))) then
    raise exception 'Only the account owner can limit a Finance Head or an Approver; Finance Heads and the IT coordinator limit the other roles';
  end if;
  if v_it and (p_user = auth.uid() or core.it_protected_user(p_org, p_user)) then
    raise exception 'The IT coordinator cannot change their own roles, or those of the head, the main admin, an owner login or another IT coordinator';
  end if;
  v := coalesce((select array_agg(distinct c order by c) from unnest(p_campuses) c where c is not null), '{}');
  if v_all <@ v then v := '{}'; end if;
  update fin.role_grant set campuses = v where org_id = p_org and user_id = p_user and role = p_role;
  if not found then raise exception 'Role not found'; end if;
end $$;

create or replace function fin.list_roles(p_org uuid)
returns table(user_id uuid, email text, name text, role text, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active'
     and (fin.has_role(p_org, 'finance_head') or fin.has_role(p_org, 'owner') or fin.it_here(p_org))
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.granted_at
    from fin.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and (fin.has_role(p_org, 'finance_head') or fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'auditor') or fin.it_here(p_org))
   order by 4, 3
$$;

create or replace function fin.role_campus_info(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when fin.has_role(p_org, 'finance_head') or fin.has_role(p_org, 'owner') or fin.it_here(p_org) then jsonb_build_object(
    'campuses', core.org_campus_choices(p_org, 'finance'),
    'grants', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'role', g.role, 'campuses', to_jsonb(g.campuses)))
                          from fin.role_grant g where g.org_id = p_org), '[]'::jsonb),
    'mine', to_jsonb(fin.campus_limit(p_org))) end
$$;

-- ------------------------------------------------------------ 4. settings: API keys and webhooks
create or replace function fin._api_head(p_org uuid, p_what text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(fin.has_role(p_org, 'owner'), false) or coalesce(fin.has_role(p_org, 'finance_head'), false) or coalesce(fin.it_here(p_org), false)) then
    raise exception 'Only the owner, a Finance Head or the IT coordinator can %', p_what; end if;
end $$;
revoke all on function fin._api_head(uuid, text) from public, anon, authenticated;

-- the Developer page's lists (keys are fingerprints and hints only; deliveries without their payloads)
create or replace function fin.it_developer(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(fin.has_role(p_org, 'owner'), false) or coalesce(fin.has_role(p_org, 'finance_head'), false) or coalesce(fin.it_here(p_org), false)) then
    return jsonb_build_object('error', 'Not allowed.');
  end if;
  return jsonb_build_object('ok', true,
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'key_hint', k.key_hint, 'scopes', k.scopes, 'ip_allow', k.ip_allow,
                        'expires_at', k.expires_at, 'revoked_at', k.revoked_at, 'rate_limit', k.rate_limit, 'created_at', k.created_at) order by k.id desc)
                       from (select * from fin.api_key k where k.org_id = p_org order by k.id desc limit 50) k), '[]'::jsonb),
    'uses', coalesce((select jsonb_agg(jsonb_build_object('key_id', u.key_id, 'last_used_at', u.last_used_at, 'last_ip', u.last_ip, 'total', u.total))
                       from fin.api_key_use u where u.org_id = p_org), '[]'::jsonb),
    'hooks', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'url', w.url, 'description', w.description, 'events', w.events, 'secret_hint', w.secret_hint,
                        'active', w.active, 'fail_streak', w.fail_streak, 'disabled_reason', w.disabled_reason) order by w.id)
                       from fin.webhook_endpoint w where w.org_id = p_org), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'endpoint_id', d.endpoint_id, 'event', d.event, 'status', d.status, 'attempts', d.attempts,
                        'http_status', d.http_status, 'last_error', d.last_error, 'created_at', d.created_at, 'delivered_at', d.delivered_at,
                        'next_attempt_at', d.next_attempt_at) order by d.id desc)
                       from (select * from fin.webhook_delivery d where d.org_id = p_org order by d.id desc limit 40) d), '[]'::jsonb));
end $$;
revoke all on function fin.it_developer(uuid) from public, anon;
grant execute on function fin.it_developer(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ 4. settings: payment gateways (technical setup only)
select pg_temp.it_patch('fin.fee_gw_list(uuid)',
  'not (fin._bank_secret_admin(p_org) or fin.has_role(p_org, ''accountant''))',
  'not (fin._bank_secret_admin(p_org) or fin.has_role(p_org, ''accountant'') or fin.it_here(p_org))', 'fin.it_here(p_org)');
select pg_temp.it_patch('fin.fee_gw_add(uuid,text,text,text)',
  'not fin._bank_secret_admin(p_org) then', 'not (fin._bank_secret_admin(p_org) or fin.it_here(p_org)) then', 'fin.it_here(p_org)');
select pg_temp.it_patch('fin.fee_gw_test_result(uuid,bigint,boolean)',
  'not fin._bank_secret_admin(p_org) then', 'not (fin._bank_secret_admin(p_org) or fin.it_here(p_org)) then', 'fin.it_here(p_org)');
select pg_temp.it_patch('fin.fee_gw_webhook_secret(uuid,bigint,boolean)',
  'not fin._bank_secret_admin(p_org) then', 'not (fin._bank_secret_admin(p_org) or fin.it_here(p_org)) then', 'fin.it_here(p_org)');
select pg_temp.it_patch('fin.fee_gw_remove(uuid,bigint)',
  'not fin._bank_secret_admin(p_org) then', 'not (fin._bank_secret_admin(p_org) or fin.it_here(p_org)) then', 'fin.it_here(p_org)');
select pg_temp.it_patch('fin.fee_gw_save_keys(uuid,bigint,jsonb,jsonb,bigint,text)',
  'not fin._bank_secret_admin(p_org) then', 'not (fin._bank_secret_admin(p_org) or fin.it_here(p_org)) then', 'fin.it_here(p_org)');
-- a gateway key change asks for approval when the "Changes to bank, TDS and GST details" rule is on: the coordinator may ask
select pg_temp.it_patch('fin.approval_request(uuid,text,text,numeric,text,jsonb)',
  'if v_me is null or not fin.has_role(p_org, ''viewer'') then',
  'if v_me is null or not (fin.has_role(p_org, ''viewer'') or (p_kind = ''master_edit'' and p_ref like ''gateway:%'' and fin.it_here(p_org))) then',
  'fin.it_here(p_org)');
-- the account the payments settle into is not the coordinator's to change: kept as it is
select pg_temp.it_patch('fin.fee_gw_save_keys(uuid,bigint,jsonb,jsonb,bigint,text)',
  'if g.provider = ''test'' then raise exception ''The test gateway needs no keys''; end if;',
  'if g.provider = ''test'' then raise exception ''The test gateway needs no keys''; end if;' || chr(10)
  || '  if not fin._bank_secret_admin(p_org) then p_receipt_account := g.receipt_account; end if;   -- IT coordinator (0973): settlement account unchanged',
  'p_receipt_account := g.receipt_account');

-- ------------------------------------------------------------ 5. sign-in help: the organisation's logins
create or replace function fin.it_logins(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (coalesce(fin.it_here(p_org), false) or coalesce(core.account_main_admin(core.account_of_org(p_org)), false)) then
    return jsonb_build_object('error', 'Only the IT coordinator or the main admin can see this.');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('user_id', u.id, 'email', u.email,
             'name', coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email),
             'roles', coalesce((select jsonb_agg(x.r order by x.r) from (
                          select 'owner' r from core.membership m2 where m2.org_id = p_org and m2.user_id = u.id and m2.role = 'owner' and m2.status = 'active'
                          union select g.role from fin.role_grant g where g.org_id = p_org and g.user_id = u.id) x), '[]'::jsonb),
             'last_sign_in', u.last_sign_in_at, 'protected', core.it_protected_user(p_org, u.id)) order by lower(u.email))
      from auth.users u
     where u.id in (select m.user_id from core.membership m where m.org_id = p_org and m.status in ('active', 'invited')
                    union select g.user_id from fin.role_grant g where g.org_id = p_org)), '[]'::jsonb));
end $$;
revoke all on function fin.it_logins(uuid) from public, anon;
grant execute on function fin.it_logins(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
