-- =============================================================================
-- 0974: the IT coordinator in Eternity HR (owner, 10 Dec 2026). "Settings and fixes, never data."
-- Builds on 0970 (core.is_it_coordinator_org, core.it_protected_user, public.it_may_help).
--
-- 1. hr.it_here(org): the signed-in person is the institution's IT coordinator and the organisation has HR. It adds them to NO
--    role: hr.has_role / hr.is_admin / hr.my_orgs (used by the row rules) are unchanged, so employees, salaries, payslips, leave
--    and attendance stay closed.
-- 2. Entry: hr.my_org_list lists the coordinator's organisations too; hr.my_context answers them with it = true and no role.
-- 3. Roles: the coordinator gives, limits to campuses and removes HR Executive, Payroll and Accounts. Never HR Head (owner only),
--    never their own roles, never a protected login (the head, the main admin, owner/admin logins, other coordinators). Logged
--    in the access log as before. hr.list_roles / hr.role_campus_info answer them (names, emails, roles).
-- 4. Settings they may change:
--    * API keys and webhooks (0312). A key with payroll access still needs someone who can see pay (hr.can_see_pay), so the
--      coordinator cannot make one. hr.it_developer lists keys, key use, webhook addresses and deliveries (no payloads).
--    * attendance machines (0308, 0910): add, rename (new: hr.punch_device_rename), switch on/off (retire), new secret, allowed
--      addresses, campus and student use, remove; hr.it_machines lists them (no secrets).
--    * unknown machine codes (punches from user codes no employee has): the coordinator may link a code to an employee, choosing
--      from hr.it_employee_codes, which gives employee number and name ONLY (no other personal data).
--    Office locations (state for professional tax) are organisation records, not technical settings: left with HR admins.
-- 5. hr.it_logins(org): the organisation's logins for the Sign-in help page (name, email, roles, last sign-in, protected).
-- Self-test: scripts/test-0974.sql. Idempotent (patches check their anchors, like 0881/0882).
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. who
create or replace function hr.it_here(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and auth.uid() is not null and coalesce(core.is_it_coordinator_org(p_org), false) and hr.subscribed(p_org)
     and exists (select 1 from core.organisation o where o.id = p_org and o.status = 'active')
$$;
revoke all on function hr.it_here(uuid) from public, anon;
grant execute on function hr.it_here(uuid) to authenticated, service_role;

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
create or replace function hr.my_org_list() returns table(id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, o.name)::text
  from (select x from hr.my_orgs() x
        union
        -- the IT coordinator's organisations (0974): listed, with no role
        select o2.id from core.organisation o2
         where o2.status = 'active' and o2.account_id in (select core.it_accounts()) and hr.subscribed(o2.id)) m(id)
  join core.organisation o on o.id = m.id left join hr.settings s on s.org_id = o.id
  order by 2
$$;

select pg_temp.it_patch('hr.my_context(uuid)',
  'if p_org not in (select hr.my_orgs()) then return null; end if;',
  'if p_org not in (select hr.my_orgs()) and not hr.it_here(p_org) then return null; end if;',
  'hr.it_here(p_org)');
select pg_temp.it_patch('hr.my_context(uuid)',
  '''roles'', coalesce(v_roles, ''{}''),',
  '''roles'', coalesce(v_roles, ''{}''), ''it'', hr.it_here(p_org),',
  '''it'', hr.it_here(p_org)');

-- ------------------------------------------------------------ 3. roles
create or replace function hr.grant_role(p_org uuid, p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_it boolean;
begin
  if p_role not in ('hr_head', 'hr_exec', 'payroll', 'accounts') then raise exception 'Unknown role'; end if;
  -- the IT coordinator (0974) gives what an HR Head gives
  v_it := not (hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head')) and hr.it_here(p_org);
  if not (hr.has_role(p_org, 'owner') or ((hr.has_role(p_org, 'hr_head') or v_it) and p_role <> 'hr_head')) then
    raise exception 'Only the account owner can make an HR Head; HR Heads and the IT coordinator give the other roles';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);
  if v_user is null then return; end if;
  if v_it and (v_user = auth.uid() or core.it_protected_user(p_org, v_user)) then
    raise exception 'The IT coordinator cannot change their own roles, or those of the head, the main admin, an owner login or another IT coordinator';
  end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user)
    on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'hr') on conflict do nothing;
  insert into hr.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
  perform hr.log_event(p_org, 'change', case when v_user = auth.uid() then 'granted_self' else 'granted' end, 'role_grant', v_user::text,
    case when v_user = auth.uid() then 'The caller gave themselves ' || p_role else 'Role ' || p_role || ' given' || case when v_it then ' by the IT coordinator' else '' end end, null,
    jsonb_build_object('role', p_role, 'to_self', v_user = auth.uid(), 'it', v_it));
end $$;

create or replace function hr.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_it boolean;
begin
  v_it := not (hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head')) and hr.it_here(p_org);
  if not (hr.has_role(p_org, 'owner') or ((hr.has_role(p_org, 'hr_head') or v_it) and p_role <> 'hr_head')) then
    raise exception 'Only the account owner can remove an HR Head; HR Heads and the IT coordinator remove the other roles';
  end if;
  if v_it and (p_user = auth.uid() or core.it_protected_user(p_org, p_user)) then
    raise exception 'The IT coordinator cannot change their own roles, or those of the head, the main admin, an owner login or another IT coordinator';
  end if;
  if p_role = 'hr_head'
     and not exists (select 1 from hr.role_grant g where g.org_id = p_org and g.role = 'hr_head' and g.user_id <> p_user) then
    raise exception 'Keep at least one HR Head';
  end if;
  delete from hr.role_grant where org_id = p_org and user_id = p_user and role = p_role;
  if v_it and found then
    perform hr.log_event(p_org, 'change', 'revoked', 'role_grant', p_user::text, 'Role ' || p_role || ' removed by the IT coordinator', null, jsonb_build_object('role', p_role, 'it', true));
  end if;
end $$;

create or replace function hr.set_role_campuses(p_org uuid, p_user uuid, p_role text, p_campuses bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[] := core.org_served_campuses(p_org, 'hr'); v bigint[]; v_it boolean;
begin
  v_it := not (hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head')) and hr.it_here(p_org);
  if not (hr.has_role(p_org, 'owner') or ((hr.has_role(p_org, 'hr_head') or v_it) and p_role <> 'hr_head')) then
    raise exception 'Only the account owner can limit an HR Head; HR Heads and the IT coordinator limit the other roles';
  end if;
  if v_it and (p_user = auth.uid() or core.it_protected_user(p_org, p_user)) then
    raise exception 'The IT coordinator cannot change their own roles, or those of the head, the main admin, an owner login or another IT coordinator';
  end if;
  v := coalesce((select array_agg(distinct c order by c) from unnest(p_campuses) c where c is not null), '{}');
  if v_all <@ v then v := '{}'; end if;
  update hr.role_grant set campuses = v where org_id = p_org and user_id = p_user and role = p_role;
  if not found then raise exception 'Role not found'; end if;
end $$;

create or replace function hr.list_roles(p_org uuid)
returns table(user_id uuid, email text, name text, role text, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active' and (hr.is_hr_admin(p_org) or hr.has_role(p_org, 'owner') or hr.it_here(p_org))
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.granted_at
    from hr.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and (hr.is_hr_admin(p_org) or hr.has_role(p_org, 'owner') or hr.it_here(p_org))
   order by 4, 3
$$;

create or replace function hr.role_campus_info(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when hr.is_hr_admin(p_org) or hr.has_role(p_org, 'owner') or hr.it_here(p_org) then jsonb_build_object(
    'campuses', core.org_campus_choices(p_org, 'hr'),
    'grants', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'role', g.role, 'campuses', to_jsonb(g.campuses)))
                          from hr.role_grant g where g.org_id = p_org), '[]'::jsonb),
    'mine', to_jsonb(hr.campus_limit(p_org))) end
$$;

-- ------------------------------------------------------------ 4. API keys and webhooks
select pg_temp.it_patch('hr._webhook_head(uuid)',
  'coalesce(hr.has_role(p_org, ''owner''), false) or coalesce(hr.has_role(p_org, ''hr_head''), false)',
  'coalesce(hr.has_role(p_org, ''owner''), false) or coalesce(hr.has_role(p_org, ''hr_head''), false) or coalesce(hr.it_here(p_org), false)',
  'hr.it_here(p_org)');
select pg_temp.it_patch('hr.api_key_create(uuid,text,text[],text[],timestamptz)',
  'coalesce(hr.has_role(p_org, ''owner''), false) or coalesce(hr.has_role(p_org, ''hr_head''), false)',
  'coalesce(hr.has_role(p_org, ''owner''), false) or coalesce(hr.has_role(p_org, ''hr_head''), false) or coalesce(hr.it_here(p_org), false)',
  'hr.it_here(p_org)');
select pg_temp.it_patch('hr.api_key_revoke(uuid,bigint)',
  'coalesce(hr.has_role(p_org, ''owner''), false) or coalesce(hr.has_role(p_org, ''hr_head''), false)',
  'coalesce(hr.has_role(p_org, ''owner''), false) or coalesce(hr.has_role(p_org, ''hr_head''), false) or coalesce(hr.it_here(p_org), false)',
  'hr.it_here(p_org)');
revoke all on function hr._webhook_head(uuid) from public, anon, authenticated;

create or replace function hr.it_developer(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(hr.has_role(p_org, 'owner'), false) or coalesce(hr.has_role(p_org, 'hr_head'), false) or coalesce(hr.it_here(p_org), false)) then
    return jsonb_build_object('error', 'Not allowed.');
  end if;
  return jsonb_build_object('ok', true,
    'keys', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'key_hint', k.key_hint, 'scopes', k.scopes, 'ip_allow', k.ip_allow,
                        'expires_at', k.expires_at, 'revoked_at', k.revoked_at, 'created_at', k.created_at) order by k.id desc)
                       from (select * from hr.api_key k where k.org_id = p_org order by k.id desc limit 50) k), '[]'::jsonb),
    'uses', coalesce((select jsonb_agg(jsonb_build_object('key_id', u.key_id, 'last_used_at', u.last_used_at, 'last_ip', u.last_ip, 'total', u.total))
                       from hr.api_key_use u where u.org_id = p_org), '[]'::jsonb),
    'hooks', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'url', w.url, 'description', w.description, 'events', w.events, 'secret_hint', w.secret_hint,
                        'active', w.active, 'fail_streak', w.fail_streak, 'disabled_reason', w.disabled_reason) order by w.id)
                       from hr.webhook_endpoint w where w.org_id = p_org), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'endpoint_id', d.endpoint_id, 'event', d.event, 'status', d.status, 'attempts', d.attempts,
                        'http_status', d.http_status, 'last_error', d.last_error, 'created_at', d.created_at, 'delivered_at', d.delivered_at,
                        'next_attempt_at', d.next_attempt_at) order by d.id desc)
                       from (select * from hr.webhook_delivery d where d.org_id = p_org order by d.id desc limit 40) d), '[]'::jsonb));
end $$;
revoke all on function hr.it_developer(uuid) from public, anon;
grant execute on function hr.it_developer(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ 4. attendance machines
select pg_temp.it_patch(f::regprocedure, 'if not coalesce(hr.is_admin(p_org), false) then',
  'if not (coalesce(hr.is_admin(p_org), false) or coalesce(hr.it_here(p_org), false)) then', 'hr.it_here(p_org)')
  from unnest(array['hr.punch_device_add(uuid,text,text,text,text,text,text)', 'hr.punch_device_ips(uuid,bigint,text[],boolean)',
                    'hr.punch_device_remove(uuid,bigint)', 'hr.punch_device_rotate(uuid,bigint)', 'hr.punch_device_set_active(uuid,bigint,boolean)',
                    'hr.punch_device_use(uuid,bigint,bigint,boolean)', 'hr.punch_campuses(uuid)', 'hr.punch_unknown_codes(uuid)',
                    'hr.punch_map_code(uuid,text,bigint)']) f;

create or replace function hr.punch_device_rename(p_org uuid, p_id bigint, p_name text, p_location text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not (coalesce(hr.is_admin(p_org), false) or coalesce(hr.it_here(p_org), false)) then raise exception 'Only HR admins or the IT coordinator can change attendance machines'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the machine a name (up to 80 letters)'; end if;
  select d.name into v_old from hr.punch_device d where d.org_id = p_org and d.id = p_id for update;
  if v_old is null then raise exception 'Machine not found'; end if;
  update hr.punch_device set name = btrim(p_name), location = nullif(btrim(coalesce(p_location, '')), '') where org_id = p_org and id = p_id;
  perform hr.log_event(p_org, 'change', 'renamed', 'punch_device', p_id::text, btrim(p_name), null, jsonb_build_object('was', v_old));
end $$;
revoke all on function hr.punch_device_rename(uuid, bigint, text, text) from public, anon;
grant execute on function hr.punch_device_rename(uuid, bigint, text, text) to authenticated, service_role;

create or replace function hr.it_machines(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(hr.is_admin(p_org), false) or coalesce(hr.it_here(p_org), false)) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', d.name, 'vendor', d.vendor, 'serial', d.serial, 'model', d.model, 'location', d.location, 'tz', d.tz, 'token_hint', d.token_hint,
      'active', d.active, 'last_seen_at', d.last_seen_at, 'last_push_at', d.last_push_at, 'last_rows', d.last_rows, 'total_rows', d.total_rows,
      'allowed_ips', d.allowed_ips, 'ip_flag', d.ip_flag, 'ip_flag_at', d.ip_flag_at, 'school_id', d.school_id, 'for_staff', d.for_staff,
      'for_students', d.for_students, 'retired_at', d.retired_at) order by d.name)
    from hr.punch_device d where d.org_id = p_org), '[]'::jsonb));
end $$;
revoke all on function hr.it_machines(uuid) from public, anon;
grant execute on function hr.it_machines(uuid) to authenticated, service_role;

-- employee number and name only, to link an unknown machine code (nothing else about the person)
create or replace function hr.it_employee_codes(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(hr.is_admin(p_org), false) or coalesce(hr.it_here(p_org), false)) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'code', e.code, 'name', e.full_name) order by e.full_name)
    from (select e.id, e.code, e.full_name from hr.employee e where e.org_id = p_org and e.status <> 'left' order by e.full_name limit 2000) e), '[]'::jsonb));
end $$;
revoke all on function hr.it_employee_codes(uuid) from public, anon;
grant execute on function hr.it_employee_codes(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ 5. sign-in help: the organisation's logins
create or replace function hr.it_logins(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (coalesce(hr.it_here(p_org), false) or coalesce(core.account_main_admin(core.account_of_org(p_org)), false)) then
    return jsonb_build_object('error', 'Only the IT coordinator or the main admin can see this.');
  end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('user_id', u.id, 'email', u.email,
             'name', coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email),
             'roles', coalesce((select jsonb_agg(x.r order by x.r) from (
                          select 'owner' r from core.membership m2 where m2.org_id = p_org and m2.user_id = u.id and m2.role = 'owner' and m2.status = 'active'
                          union select g.role from hr.role_grant g where g.org_id = p_org and g.user_id = u.id
                          union select 'employee' from hr.employee e where e.org_id = p_org and e.user_id = u.id and e.status <> 'left') x), '[]'::jsonb),
             'last_sign_in', u.last_sign_in_at, 'protected', core.it_protected_user(p_org, u.id)) order by lower(u.email))
      from auth.users u
     where u.id in (select m.user_id from core.membership m where m.org_id = p_org and m.status in ('active', 'invited')
                    union select g.user_id from hr.role_grant g where g.org_id = p_org
                    union select e.user_id from hr.employee e where e.org_id = p_org and e.user_id is not null and e.status <> 'left')), '[]'::jsonb));
end $$;
revoke all on function hr.it_logins(uuid) from public, anon;
grant execute on function hr.it_logins(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
