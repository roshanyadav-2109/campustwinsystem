-- Eternity HR (0292b): the database side of the second step. Apply together with the HR Worker that has the second-step
-- screens (until then a password session has no way to pass it).
-- hr.subscribed / hr.is_platform_owner answer "no" while a password session has not passed its second step. Every HR
-- row-security policy is built on these (has_role, my_orgs, my_employee), so a password used directly against the REST API
-- reads nothing until the second step is done. Google / Microsoft sessions, demo logins (app_metadata.demo) and server
-- (service role) calls are unaffected: see app.second_step_pending() in 0291. Needs 0290, 0291, 0292 applied first.
begin;

create or replace function hr.subscribed(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from core.subscription s
    where s.org_id = p_org and s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due'))
    and not app.second_step_pending()
$$;

create or replace function hr.is_platform_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.platform_owner po
    join auth.users u on lower(u.email) = lower(po.email)
    where u.id = auth.uid()) and not app.second_step_pending()
$$;

-- the demo school's seven logins are marked now, so they keep working the moment the gate is on
select hr.demo_flag(u.email) from auth.users u where lower(u.email) like '%@hr-demo.example.test';

notify pgrst, 'reload schema';
commit;
