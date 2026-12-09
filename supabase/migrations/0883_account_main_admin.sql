-- 0883 The account's main admin is an explicit record (owner, 9 Dec), like a Google Workspace super admin.
--
-- core.institution_account.main_admin_user_id / backup_admin_user_id   who decides account-wide settings (campus and group
--   links, 0882). The backup also approves. Every change is written to core.account_admin_log (from, to, by, when) by a trigger.
-- Backfill: the 0882 rule (an active owner login of the top institution of the account; the earliest one when several).
-- New accounts: the first owner login of a brand-new account (the person who signs up or buys any product) becomes main
--   admin: a trigger on core.membership, so every product's sign-up is covered.
-- core.account_main_admin: the main or backup admin; the old inferred rule only while the account has neither.
-- Changes: the main admin hands over (to an active owner/admin login of the account) and sets or clears the backup
--   (public.account_admin_handover / public.account_admin_set_backup); the Eternity team sets both from the console
--   (core.account_set_admins, service role only, the console checks the owner first).
-- Self-test: scripts/test-0883.sql. Idempotent.
begin;

alter table core.institution_account add column if not exists main_admin_user_id uuid references auth.users(id) on delete set null;
alter table core.institution_account add column if not exists backup_admin_user_id uuid references auth.users(id) on delete set null;

create table if not exists core.account_admin_log (
  id          bigint generated always as identity primary key,
  account_id  uuid not null references core.institution_account(id) on delete cascade,
  field       text not null check (field in ('main', 'backup')),
  from_user   uuid,
  to_user     uuid,
  by_user     uuid,
  by_email    text,
  at          timestamptz not null default now()
);
create index if not exists account_admin_log_account on core.account_admin_log (account_id, at desc);
alter table core.account_admin_log enable row level security;
revoke all on core.account_admin_log from public, anon, authenticated;
grant all on core.account_admin_log to service_role;

create or replace function core._account_admin_logged() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_email text := nullif(current_setting('core.actor_email', true), '');
begin
  if new.main_admin_user_id is distinct from old.main_admin_user_id then
    insert into core.account_admin_log (account_id, field, from_user, to_user, by_user, by_email)
    values (new.id, 'main', old.main_admin_user_id, new.main_admin_user_id, auth.uid(), v_email);
  end if;
  if new.backup_admin_user_id is distinct from old.backup_admin_user_id then
    insert into core.account_admin_log (account_id, field, from_user, to_user, by_user, by_email)
    values (new.id, 'backup', old.backup_admin_user_id, new.backup_admin_user_id, auth.uid(), v_email);
  end if;
  return null;
end $$;
drop trigger if exists account_admin_logged on core.institution_account;
create trigger account_admin_logged after update of main_admin_user_id, backup_admin_user_id on core.institution_account
  for each row execute function core._account_admin_logged();

-- the 0882 rule, for a given account (no caller): the earliest active owner of its top institution
create or replace function core._account_top_owner(p_account uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  with top as (
    select o.id, case o.kind when 'trust' then 1 when 'university' then 2 when 'college' then 3 else 4 end r
      from core.organisation o where o.account_id = p_account and o.status = 'active' and o.parent_id is null)
  select m.user_id from core.membership m
   where m.org_id in (select t.id from top t where t.r = (select min(r) from top)) and m.role = 'owner' and m.status = 'active'
   order by m.created_at, m.user_id limit 1
$$;

-- backfill (logged as done by nobody: the migration)
select set_config('core.actor_email', 'migration 0883', true);
update core.institution_account a set main_admin_user_id = core._account_top_owner(a.id)
 where a.main_admin_user_id is null and core._account_top_owner(a.id) is not null;
select set_config('core.actor_email', '', true);

-- a brand-new account's first owner login becomes its main admin
create or replace function core._account_first_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid;
begin
  if new.role <> 'owner' or new.status <> 'active' then return null; end if;
  select o.account_id into v_acc from core.organisation o where o.id = new.org_id;
  if v_acc is null then return null; end if;
  update core.institution_account a set main_admin_user_id = new.user_id
   where a.id = v_acc and a.main_admin_user_id is null
     and (select count(*) from core.organisation o where o.account_id = v_acc) = 1;
  return null;
end $$;
drop trigger if exists account_first_owner on core.membership;
create trigger account_first_owner after insert on core.membership for each row execute function core._account_first_owner();

create or replace function core.account_main_admin(p_account uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare a core.institution_account;
begin
  if p_account is null or auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return false; end if;
  select * into a from core.institution_account where id = p_account;
  if not found then return false; end if;
  if a.main_admin_user_id is not null or a.backup_admin_user_id is not null then
    return auth.uid() in (a.main_admin_user_id, a.backup_admin_user_id);
  end if;
  return core._account_top_owner(p_account) is not null and exists (
    with top as (
      select o.id, case o.kind when 'trust' then 1 when 'university' then 2 when 'college' then 3 else 4 end r
        from core.organisation o where o.account_id = p_account and o.status = 'active' and o.parent_id is null)
    select 1 from core.membership m
     where m.org_id in (select t.id from top t where t.r = (select min(r) from top))
       and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active');
end $$;

-- may hand over / set the backup: the main admin (not the backup); while the account has none, the inferred main admin
create or replace function core._account_is_main(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when a.main_admin_user_id is not null then a.main_admin_user_id = auth.uid() and not app.second_step_pending()
                               else core.account_main_admin(a.id) end
                     from core.institution_account a where a.id = p_account), false)
$$;

create or replace function core._account_person(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when u.id is null then null else jsonb_build_object('id', u.id,
    'name', coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email), 'email', u.email) end
  from (select p_user id) x left join auth.users u on u.id = x.id left join public.profile p on p.id = x.id
$$;

-- people who can be main or backup admin: active owner / admin logins of the account's organisations
create or replace function core._account_admin_candidates(p_account uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct m.user_id from core.membership m join core.organisation o on o.id = m.org_id
   where o.account_id = p_account and o.status = 'active' and m.status = 'active' and m.role in ('owner', 'admin')
$$;

-- ------------------------------------------------------------ product screens
create or replace function public.account_admins(p_product text, p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; a core.institution_account; v_me boolean;
begin
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null then return null; end if;
  select * into a from core.institution_account where id = c.account;
  v_me := core._account_is_main(a.id);
  return jsonb_build_object(
    'main', core._account_person(a.main_admin_user_id),
    'backup', core._account_person(a.backup_admin_user_id),
    'me_main', v_me,
    'candidates', case when v_me then coalesce((
        select jsonb_agg(core._account_person(x) order by core._account_person(x) ->> 'name')
          from core._account_admin_candidates(a.id) x), '[]'::jsonb) else '[]'::jsonb end);
end $$;

create or replace function public.account_admin_handover(p_product text, p_org uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null or not core._account_is_main(c.account) then return jsonb_build_object('error', 'Only the main admin can hand over.'); end if;
  if p_user is null or p_user not in (select core._account_admin_candidates(c.account)) then
    return jsonb_build_object('error', 'Choose an owner or admin of this institution.'); end if;
  update core.institution_account set main_admin_user_id = p_user,
         backup_admin_user_id = case when backup_admin_user_id = p_user then null else backup_admin_user_id end
   where id = c.account;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.account_admin_set_backup(p_product text, p_org uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; v_main uuid;
begin
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null or not core._account_is_main(c.account) then return jsonb_build_object('error', 'Only the main admin can set the backup.'); end if;
  if p_user is not null and p_user not in (select core._account_admin_candidates(c.account)) then
    return jsonb_build_object('error', 'Choose an owner or admin of this institution.'); end if;
  select main_admin_user_id into v_main from core.institution_account where id = c.account;
  if p_user is not null and p_user = v_main then return jsonb_build_object('error', 'The main admin cannot also be the backup.'); end if;
  -- the inferred main admin of an account without one becomes it explicitly when setting a backup
  update core.institution_account set backup_admin_user_id = p_user, main_admin_user_id = coalesce(main_admin_user_id, auth.uid())
   where id = c.account;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ console (Eternity team; service role only)
create or replace function core.account_set_admins(p_account uuid, p_main_email text, p_backup_email text, p_actor_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_main uuid; v_backup uuid;
begin
  if not exists (select 1 from core.institution_account where id = p_account) then raise exception 'Account not found'; end if;
  select id into v_main from auth.users where lower(email) = lower(btrim(coalesce(p_main_email, '')));
  if v_main is null then raise exception 'No login with that main admin email'; end if;
  if coalesce(btrim(p_backup_email), '') <> '' then
    select id into v_backup from auth.users where lower(email) = lower(btrim(p_backup_email));
    if v_backup is null then raise exception 'No login with that backup admin email'; end if;
    if v_backup = v_main then raise exception 'The main admin cannot also be the backup'; end if;
  end if;
  perform set_config('core.actor_email', coalesce(p_actor_email, ''), true);
  update core.institution_account set main_admin_user_id = v_main, backup_admin_user_id = v_backup where id = p_account;
end $$;

create or replace function core.account_admins_list() returns table (account_id uuid, main_email text, backup_email text)
language sql stable security definer set search_path = '' as $$
  select a.id, mu.email, bu.email from core.institution_account a
  left join auth.users mu on mu.id = a.main_admin_user_id left join auth.users bu on bu.id = a.backup_admin_user_id
$$;

revoke all on function core._account_admin_logged(), core._account_top_owner(uuid), core._account_first_owner(), core._account_is_main(uuid),
  core._account_person(uuid), core._account_admin_candidates(uuid), core.account_set_admins(uuid, text, text, text), core.account_admins_list()
  from public, anon, authenticated;
grant execute on function core.account_set_admins(uuid, text, text, text), core.account_admins_list() to service_role;
revoke all on function public.account_admins(text, uuid), public.account_admin_handover(text, uuid, uuid), public.account_admin_set_backup(text, uuid, uuid)
  from public, anon;
grant execute on function public.account_admins(text, uuid), public.account_admin_handover(text, uuid, uuid), public.account_admin_set_backup(text, uuid, uuid)
  to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
