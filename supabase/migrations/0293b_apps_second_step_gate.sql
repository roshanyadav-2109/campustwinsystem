-- 0293b: the database side of 2-step for Desk, Finance and Alumni (needs 0290 + 0291, and the 2-step Workers deployed).
-- Same rule as 0291's app.second_step_pending(): a session that signed in with a password and has not passed its second
-- step (authenticator code = aal2, or a passkey row) is treated as nobody. Done in the one place each product's row
-- security is built on - desk.role / fin.role / alum.role / alum.my_member - plus the two alum.member policies that
-- test the login directly. Google / Microsoft sessions and demo logins are unaffected (see app.second_step_pending).
-- APPLY ONLY AFTER the Desk, Finance and Alumni Workers with the 2-step pages are live; before that, a password
-- session (there are none today) would see "no access" with nowhere to finish its second step.
begin;

create or replace function desk.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not desk.subscribed(p_org) then null
    when exists (select 1 from public.platform_owner po join auth.users u on lower(u.email) = lower(po.email) where u.id = auth.uid()) then 'admin'
    when exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid()
                  and m.status = 'active' and m.role in ('owner', 'admin')) then 'admin'
    else (select t.role from desk.team t where t.org_id = p_org and t.user_id = auth.uid())
  end
$$;

create or replace function fin.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not fin.subscribed(p_org) then null
    when fin.is_platform_owner() then 'admin'
    when exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid()
                  and m.status = 'active' and m.role in ('owner', 'admin')) then 'admin'
    else (select t.role from fin.team t where t.org_id = p_org and t.user_id = auth.uid())
  end
$$;

create or replace function alum.my_member(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select m.id from alum.member m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'verified'
     and not app.second_step_pending() limit 1
$$;

create or replace function alum.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not alum.subscribed(p_org) then null
    when exists (select 1 from public.platform_owner po join auth.users u on lower(u.email) = lower(po.email) where u.id = auth.uid()) then 'admin'
    when exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid()
                  and m.status = 'active' and m.role in ('owner', 'admin')) then 'admin'
    when exists (select 1 from alum.team t where t.org_id = p_org and t.user_id = auth.uid()) then
      (select t.role from alum.team t where t.org_id = p_org and t.user_id = auth.uid())
    when alum.my_member(p_org) is not null then 'member'
    else null
  end
$$;

drop policy if exists member_read on alum.member;
create policy member_read on alum.member for select to authenticated
  using (alum.is_staff(org_id) or (user_id = auth.uid() and not app.second_step_pending()));
drop policy if exists member_self on alum.member;
create policy member_self on alum.member for update to authenticated
  using (user_id = auth.uid() and status = 'verified' and not app.second_step_pending())
  with check (user_id = auth.uid() and not app.second_step_pending());

notify pgrst, 'reload schema';
commit;
