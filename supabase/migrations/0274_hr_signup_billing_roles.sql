-- Eternity HR phase 0: HR roles first (this part is applied early so the other
-- HR builds can use it), then self sign-up, trial and billing, branding,
-- locations and the access log (later parts of this same file).
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 1. roles
-- Who may do what inside HR. The account owner (core.membership.role = owner),
-- approvers (anyone with direct reports) and employees (anyone linked to an
-- employee record) are worked out; the four below are given explicitly.
--   hr_head  all HR: records, policies, approvals, letters, reports, payroll checker
--   hr_exec  records, documents, onboarding, attendance fixes, leave admin, letters; no salary figures
--   payroll  structures, monthly run (maker), statutory files, tax declarations
--   accounts payroll register, totals, bank file, challans
create table if not exists hr.role_grant (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('hr_head', 'hr_exec', 'payroll', 'accounts')),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index if not exists role_grant_user on hr.role_grant (user_id);

-- The existing HR team and each organisation's owners and admins keep their
-- full HR access as HR Head.
insert into hr.role_grant (org_id, user_id, role)
select t.org_id, t.user_id, 'hr_head' from hr.team t
on conflict do nothing;
insert into hr.role_grant (org_id, user_id, role)
select m.org_id, m.user_id, 'hr_head'
from core.membership m
where m.role in ('owner', 'admin') and m.status = 'active'
  and exists (select 1 from core.subscription s where s.org_id = m.org_id and s.product_code = 'hr')
on conflict do nothing;

-- has_role(org, role): role is one of owner, hr_head, hr_exec, payroll, accounts,
-- approver, employee. hr_head also counts as hr_exec. The Eternity platform owner
-- (support) has no HR role here: support can administer through is_admin but
-- never reads salary.
create or replace function hr.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m
                              where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'hr_head' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'hr_head')
                     or exists (select 1 from hr.team t where t.org_id = p_org and t.user_id = auth.uid())
    when 'hr_exec' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role in ('hr_head', 'hr_exec'))
                     or exists (select 1 from hr.team t where t.org_id = p_org and t.user_id = auth.uid())
    when 'payroll' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'payroll')
    when 'accounts' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'accounts')
    when 'approver' then exists (select 1 from hr.employee e
                                 where e.org_id = p_org and e.status <> 'left' and e.manager_id = hr.my_employee(p_org))
    when 'employee' then hr.my_employee(p_org) is not null
    else false end
$$;

-- HR Head or HR Executive (the people who edit HR records).
create or replace function hr.is_hr_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.has_role(p_org, 'hr_exec')
$$;

-- May the signed-in person see this employee's salary figures? Payroll, HR Head,
-- Accounts, and the employee themself. NOT the account owner, HR Executive,
-- approvers or Eternity support. Every read of salary data should also call
-- hr.log_view (below) so it is logged.
create or replace function hr.can_see_pay(p_org uuid, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.subscribed(p_org) and (
    hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts')
    or (p_employee is not null and p_employee = hr.my_employee(p_org)))
$$;

-- hr.is_admin keeps its meaning (existing policies use it) and now also admits
-- HR Heads and HR Executives given through role_grant.
create or replace function hr.is_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.subscribed(p_org) and (
    hr.is_platform_owner()
    or exists (select 1 from core.membership m
             where m.org_id = p_org and m.user_id = auth.uid()
               and m.status = 'active' and m.role in ('owner', 'admin'))
    or exists (select 1 from hr.team t where t.org_id = p_org and t.user_id = auth.uid())
    or exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role in ('hr_head', 'hr_exec')))
$$;

-- Payroll and Accounts people may open HR too.
create or replace function hr.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o.id from core.organisation o
  where o.status = 'active' and hr.subscribed(o.id)
    and (hr.is_admin(o.id) or hr.my_employee(o.id) is not null
         or exists (select 1 from hr.role_grant g where g.org_id = o.id and g.user_id = auth.uid()))
$$;

alter table hr.role_grant enable row level security;
drop policy if exists role_grant_read on hr.role_grant;
create policy role_grant_read on hr.role_grant for select to authenticated
  using (user_id = auth.uid() or hr.is_hr_admin(org_id) or hr.has_role(org_id, 'owner'));

revoke all on hr.role_grant from anon, authenticated;
grant select on hr.role_grant to authenticated;
grant all on hr.role_grant to service_role;
grant execute on function hr.has_role(uuid, text), hr.is_hr_admin(uuid), hr.can_see_pay(uuid, bigint),
  hr.is_admin(uuid), hr.my_orgs() to authenticated, service_role;

-- ============================================================ (end of part 1)
commit;
