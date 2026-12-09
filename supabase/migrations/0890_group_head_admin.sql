-- 0890 Head-office admins (owner, 9 Dec): a Finance trust group's "head" (fin.group_role.role = 'head') is now an admin of
-- every member campus's organisation in HR, Desk and Finance, and an Operations head at every member campus where they work.
-- A 'viewer' stays read-only (group figures only).
--
-- It is an effective role, worked out in the database on each request; no membership or role rows are made:
--   core.group_head_orgs(product)  the member organisations (HR / Desk: the campus's organisation in that product, 0876;
--                                  Finance: the member organisations themselves) of every group where the person is head and
--                                  still an active member of the head office's organisation. The head office itself is not
--                                  included (its own roles apply there). Second step must be done. Remembered for the request.
--   core.group_head_of(org, product)  one organisation.
--   core.group_head_schools()      the CampusTwin campuses (Operations) of those groups.
-- Almost nobody is a group head, so for everyone else this costs one index probe on fin.group_role.
--
-- Applied in: hr.has_role (hr_head, hr_exec), hr.is_admin, desk.has_role (desk_admin), desk.role, fin.has_role (finance_head),
-- fin.role, fin._orgs (the organisations the row rules look at), app._ops_my_grants (ops_head at the current campus, only for
-- someone who is staff there: Operations runs on the campus's own staff records).
-- Rebased on the LIVE definitions of 9 Dec.
begin;

create or replace function core.group_head_orgs(p_product text) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare k text; memo text; v uuid[];
begin
  if auth.uid() is null or p_product not in ('hr', 'desk', 'finance') then return '{}'; end if;
  if not exists (select 1 from fin.group_role r where r.user_id = auth.uid() and r.role = 'head') then return '{}'; end if;
  if app.second_step_pending() then return '{}'; end if;
  k := app.id_key(); memo := current_setting('app.m_gh_' || p_product, true);
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then return substr(memo, 34)::uuid[]; end if;
  select coalesce(array_agg(distinct x.o), '{}') into v from (
    select case when p_product = 'finance' then c.member_org else c.org_id end o
      from fin.group_role r
      join fin.entity_group g on g.id = r.group_id
      cross join lateral core.group_product_orgs(r.group_id, p_product) c
     where r.user_id = auth.uid() and r.role = 'head' and not c.head_office
       and exists (select 1 from core.membership m where m.org_id = g.org_id and m.user_id = r.user_id and m.status = 'active')) x
  where x.o is not null;
  perform set_config('app.m_gh_' || p_product, k || ':' || v::text, true);
  return v;
end $$;

create or replace function core.group_head_of(p_org uuid, p_product text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and p_org = any (core.group_head_orgs(p_product))
$$;

create or replace function core.group_head_schools() returns bigint[]
language plpgsql stable security definer set search_path = '' as $$
declare k text; memo text; v bigint[];
begin
  if auth.uid() is null then return '{}'; end if;
  if not exists (select 1 from fin.group_role r where r.user_id = auth.uid() and r.role = 'head') then return '{}'; end if;
  if app.second_step_pending() then return '{}'; end if;
  k := app.id_key(); memo := current_setting('app.m_gh_ops', true);
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then return substr(memo, 34)::bigint[]; end if;
  select coalesce(array_agg(distinct c.school_id), '{}') into v
    from fin.group_role r
    join fin.entity_group g on g.id = r.group_id
    cross join lateral core.group_product_orgs(r.group_id, 'ops') c
   where r.user_id = auth.uid() and r.role = 'head' and not c.head_office and c.school_id is not null
     and exists (select 1 from core.membership m where m.org_id = g.org_id and m.user_id = r.user_id and m.status = 'active');
  perform set_config('app.m_gh_ops', k || ':' || v::text, true);
  return v;
end $$;

revoke all on function core.group_head_orgs(text), core.group_head_of(uuid, text), core.group_head_schools() from public, anon, authenticated;
grant execute on function core.group_head_orgs(text), core.group_head_of(uuid, text), core.group_head_schools() to authenticated, service_role;

-- ---------------------------------------------------------------- HR
create or replace function hr.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.subscribed(p_org)
    and exists (select 1 from core.organisation o where o.id = p_org and o.status = 'active')
    and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'suspended')
    and case p_role
    when 'owner' then exists (select 1 from core.membership m
                              where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'hr_head' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'hr_head')
                        or core.group_head_of(p_org, 'hr')
    when 'hr_exec' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role in ('hr_head', 'hr_exec'))
                        or core.group_head_of(p_org, 'hr')
    when 'payroll' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'payroll')
    when 'accounts' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'accounts')
    when 'approver' then exists (select 1 from hr.employee e
                                 where e.org_id = p_org and e.status <> 'left' and e.manager_id = hr.my_employee(p_org))
    when 'employee' then hr.my_employee(p_org) is not null
    else false end
$$;

create or replace function hr.is_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.subscribed(p_org) and (
    hr.is_platform_owner()
    or (exists (select 1 from core.organisation o where o.id = p_org and o.status = 'active')
        and not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'suspended')
        and (exists (select 1 from core.membership m
                      where m.org_id = p_org and m.user_id = auth.uid()
                        and m.status = 'active' and m.role in ('owner', 'admin'))
             or exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role in ('hr_head', 'hr_exec'))
             or core.group_head_of(p_org, 'hr'))))
$$;

-- ---------------------------------------------------------------- Desk
create or replace function desk.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and desk.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'desk_admin' then
         exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'desk_admin')
      or exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'admin')
      or core.group_head_of(p_org, 'desk')
    when 'team_lead' then desk.has_role(p_org, 'desk_admin')
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'team_lead')
    when 'agent' then desk.has_role(p_org, 'team_lead')
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'agent')
      or exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'agent')
    when 'committee_member' then
         exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'committee_member')
    when 'ombudsperson' then
         exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'ombudsperson')
    when 'viewer' then
         desk.has_role(p_org, 'desk_admin')
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
      or exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = auth.uid())
    else false end
$$;

create or replace function desk.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not desk.subscribed(p_org) then null
    when desk.is_platform_owner() then 'admin'
    when core.group_head_of(p_org, 'desk') then 'admin'
    else (
      with r as (
        select 'desk_admin'::text x from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')
        union all select g.role from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
        union all select case t.role when 'admin' then 'desk_admin' else 'agent' end from desk.team t where t.org_id = p_org and t.user_id = auth.uid())
      select case when exists (select 1 from r where x = 'desk_admin') then 'admin'
                  when exists (select 1 from r) then 'agent' end)
  end
$$;

-- ---------------------------------------------------------------- Finance
create or replace function fin.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and fin.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'finance_head' then
         exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'finance_head')
      or exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'admin')
      or core.group_head_of(p_org, 'finance')
    when 'accountant' then fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'accountant')
      or exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'accountant')
    when 'cashier' then fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'cashier')
    when 'approver' then fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'approver')
    when 'auditor' then
         exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'auditor')
    when 'viewer' then
         fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
      or exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid())
    else false end
$$;

create or replace function fin.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not fin.subscribed(p_org) then null
    else coalesce((
      with r as (
        select 'finance_head'::text x from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')
        union all select g.role from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
        union all select case t.role when 'admin' then 'finance_head' else t.role end from fin.team t where t.org_id = p_org and t.user_id = auth.uid()
        union all select 'finance_head' where core.group_head_of(p_org, 'finance'))
      select case when exists (select 1 from r where x = 'finance_head') then 'admin'
                  when exists (select 1 from r where x = 'accountant') then 'accountant'
                  when exists (select 1 from r where x in ('approver', 'auditor', 'viewer')) then 'viewer' end),
      -- the Eternity operator sees every organisation but changes nothing, unless the owner gave a support grant that has not run out
      case when fin.is_platform_owner() then
             case when exists (select 1 from fin.support_grant g where g.org_id = p_org and g.until > now()) then 'admin' else 'viewer' end end)
  end
$$;

create or replace function fin._orgs(p_check text) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v uuid[];
begin
  if p_check not in ('_bank_manage', '_bank_secret_admin', '_bank_view', '_fee_all', '_fee_approve', '_fee_read', '_fee_setup', '_link_view', '_tax_read', 'can_write', 'has_role:accountant', 'has_role:approver', 'has_role:auditor', 'has_role:cashier', 'has_role:finance_head', 'has_role:owner', 'has_role:viewer', 'role', 'role=admin') then
    raise exception 'fin._orgs: unknown check %', p_check;
  end if;
  with cand as (
    select o.id from core.organisation o where v_uid is null or fin.is_platform_owner()
    union select m.org_id from core.membership m where m.user_id = v_uid
    union select g.org_id from fin.role_grant g where g.user_id = v_uid
    union select t.org_id from fin.team t where t.user_id = v_uid
    union select unnest(core.group_head_orgs('finance')) where v_uid is not null)
  select coalesce(array_agg(c.id order by c.id), '{}') into v from cand c
  where c.id is not null and coalesce(case p_check
    when '_bank_manage' then fin._bank_manage(c.id)
    when '_bank_secret_admin' then fin._bank_secret_admin(c.id)
    when '_bank_view' then fin._bank_view(c.id)
    when '_fee_all' then fin._fee_all(c.id)
    when '_fee_approve' then fin._fee_approve(c.id)
    when '_fee_read' then fin._fee_read(c.id)
    when '_fee_setup' then fin._fee_setup(c.id)
    when '_link_view' then fin._link_view(c.id)
    when '_tax_read' then fin._tax_read(c.id)
    when 'can_write' then fin.can_write(c.id)
    when 'has_role:accountant' then fin.has_role(c.id, 'accountant')
    when 'has_role:approver' then fin.has_role(c.id, 'approver')
    when 'has_role:auditor' then fin.has_role(c.id, 'auditor')
    when 'has_role:cashier' then fin.has_role(c.id, 'cashier')
    when 'has_role:finance_head' then fin.has_role(c.id, 'finance_head')
    when 'has_role:owner' then fin.has_role(c.id, 'owner')
    when 'has_role:viewer' then fin.has_role(c.id, 'viewer')
    when 'role' then fin.role(c.id) is not null
    when 'role=admin' then fin.role(c.id) = 'admin'
  end, false);
  return v;
end $$;

-- ---------------------------------------------------------------- Operations
create or replace function app._ops_my_grants() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x.role), '{}') from (
    select g.role from ops.ops_role_grant g
     where g.staff_id = app.my_staff_id() and g.school_id = public.current_school_id()
       and g.starts_on <= (now() at time zone 'Asia/Kolkata')::date
       and (g.ends_on is null or g.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
    union all
    select 'ops_head' where app.my_staff_id() is not null and public.current_school_id() = any (core.group_head_schools())) x
$$;

commit;
