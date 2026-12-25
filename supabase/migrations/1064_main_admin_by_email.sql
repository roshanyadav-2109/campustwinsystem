-- 1064 The main admin named at go-live is recognised (found while testing, 25 Dec 2026). go-live (1003) records the main
-- admin's EMAIL on the billing customer and a principal record, but nothing linked that person's login to the account when they first
-- signed in, so the new institution had no main admin at all (official email domains, co-admins, closure... all refused).
-- Now: while the account has no main admin login yet, whoever signs in with exactly the recorded main admin email (proven by
-- Google / Microsoft / PIN) is the main admin; the first such call also stamps the login on the account.
begin;

create or replace function core.account_main_admin(p_account uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare a core.institution_account;
begin
  if p_account is null or auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return false; end if;
  select * into a from core.institution_account where id = p_account;
  if not found then return false; end if;
  if a.main_admin_user_id is not null or exists (select 1 from core.account_co_admin c where c.account_id = p_account) then
    return coalesce(auth.uid() = a.main_admin_user_id, false)
        or exists (select 1 from core.account_co_admin c where c.account_id = p_account and c.user_id = auth.uid());
  end if;
  -- named at go-live and not linked yet: the login with that exact email
  if exists (select 1 from billing.customer bc join auth.users u on u.id = auth.uid()
              where bc.account_id = p_account and bc.main_admin_email is not null and lower(bc.main_admin_email) = lower(u.email)) then return true; end if;
  return exists (select 1 from core.membership m
                  where m.org_id in (select core._account_top_orgs(p_account))
                    and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active');
end $$;

-- links the login named at go-live to its account(s); called at sign-in by the server, harmless when nothing matches
create or replace function core.main_admin_claim(p_user uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_email text; v_n int;
begin
  select lower(u.email) into v_email from auth.users u where u.id = p_user;
  if v_email is null then return 0; end if;
  update core.institution_account a set main_admin_user_id = p_user
   where a.main_admin_user_id is null
     and exists (select 1 from billing.customer bc where bc.account_id = a.id and lower(bc.main_admin_email) = v_email)
     and not exists (select 1 from core.account_co_admin c where c.account_id = a.id);
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function core.main_admin_claim(uuid) from public, anon, authenticated;
grant execute on function core.main_admin_claim(uuid) to service_role;

-- the accounts that went live before this: link them now where the login already exists
update core.institution_account a set main_admin_user_id = x.uid
  from (select distinct on (bc.account_id) bc.account_id, u.id uid from billing.customer bc join auth.users u on lower(u.email) = lower(bc.main_admin_email)
         where bc.account_id is not null and bc.main_admin_email is not null order by bc.account_id, bc.live_at desc nulls last) x
 where a.id = x.account_id and a.main_admin_user_id is null
   and not exists (select 1 from core.account_co_admin c where c.account_id = a.id);

notify pgrst, 'reload schema';
commit;
