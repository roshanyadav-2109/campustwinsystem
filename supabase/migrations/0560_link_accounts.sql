-- 0560 Product linking, part 1: one institution account per customer.
--
-- core.organisation already is "a customer org of one product" (CampusTwin school/university, HR org,
-- Finance org, Desk org, Alumni org, Placement org; Operations runs on the CampusTwin school). Each
-- organisation now belongs to exactly one core.institution_account; several organisations (one per product,
-- or a trust and its schools) can share one account. core.subscription is unchanged (still per org), so every
-- product's own `subscribed()` check works exactly as before; the account's subscriptions are read through
-- core.account_subscription / core.account_subscribed().
--
-- Backfill: one account per organisation, grouped only when two organisations already share the same owner
-- login (core.membership role 'owner') or an explicit parent link (organisation.parent_id). Platform-owner
-- logins never group anything. The console can merge or split later.
--
-- Server only: anon/authenticated get nothing on core.

begin;

-- Operations is its own product in the family. Today it runs on the CampusTwin school, so an account with
-- CampusTwin counts as having Operations (see core.account_subscribed); an explicit 'ops' subscription also counts.
insert into core.product (code, name, unit, status, sort)
values ('ops', 'Eternity Operations', 'organisation', 'beta', 60)
on conflict (code) do nothing;

create table if not exists core.institution_account (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(name) between 1 and 200),
  status     text not null default 'active' check (status in ('active', 'closed')),
  notes      text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table core.institution_account enable row level security;
revoke all on core.institution_account from public, anon, authenticated;
grant select, insert, update, delete on core.institution_account to service_role;
drop trigger if exists institution_account_touch on core.institution_account;
create trigger institution_account_touch before update on core.institution_account
  for each row execute function core.touch_updated_at();

alter table core.organisation add column if not exists account_id uuid references core.institution_account(id) on delete restrict;
create index if not exists organisation_account on core.organisation (account_id);

-- A new organisation gets an account: its parent's (a trust's school) or a fresh one of its own.
create or replace function core.organisation_account_default() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is null and new.parent_id is not null then
    select o.account_id into new.account_id from core.organisation o where o.id = new.parent_id;
  end if;
  if new.account_id is null then
    insert into core.institution_account (name) values (left(new.name, 200)) returning id into new.account_id;
  end if;
  return new;
end $$;
drop trigger if exists organisation_account_default on core.organisation;
create trigger organisation_account_default before insert on core.organisation
  for each row execute function core.organisation_account_default();

-- The last organisation of an account leaves: the empty account goes too (its link settings cascade).
-- Demo rebuilds delete organisations with triggers off; core.link_housekeeping() sweeps those leftovers.
create or replace function core.organisation_account_release() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.account_id is not null
     and not exists (select 1 from core.organisation o where o.account_id = old.account_id) then
    delete from core.institution_account a where a.id = old.account_id;
  end if;
  return null;
end $$;
drop trigger if exists organisation_account_release on core.organisation;
create trigger organisation_account_release after delete or update of account_id on core.organisation
  for each row execute function core.organisation_account_release();

-- ------------------------------------------------------------ backfill
create temp table _acc_group (org uuid primary key, grp uuid not null) on commit drop;
insert into _acc_group (org, grp) select o.id, o.id from core.organisation o where o.account_id is null;

do $$
declare v_n int := 0;
begin
  loop
    v_n := v_n + 1;
    with owners as (
      select m.org_id, m.user_id from core.membership m
      join auth.users u on u.id = m.user_id
      where m.role = 'owner' and m.status = 'active'
        and not exists (select 1 from public.platform_owner p where lower(p.email) = lower(u.email))),
    edges as (
      select a.org_id x, b.org_id y from owners a join owners b on a.user_id = b.user_id and a.org_id <> b.org_id
      union all select o.id, o.parent_id from core.organisation o where o.parent_id is not null
      union all select o.parent_id, o.id from core.organisation o where o.parent_id is not null),
    best as (
      select e.x org, (array_agg(g.grp order by g.grp::text))[1] grp
      from edges e join _acc_group g on g.org = e.y group by e.x)
    update _acc_group t set grp = b.grp from best b
     where t.org = b.org and b.grp::text < t.grp::text;
    exit when not found or v_n > 50;
  end loop;
end $$;

create temp table _acc_new on commit drop as
select g.grp, gen_random_uuid() as account_id,
       (select o.name from core.organisation o join _acc_group g2 on g2.org = o.id
         where g2.grp = g.grp order by (o.parent_id is null) desc, o.created_at, o.id limit 1) as name,
       (select min(o.created_at) from core.organisation o join _acc_group g2 on g2.org = o.id where g2.grp = g.grp) as created_at
from (select distinct grp from _acc_group) g;

insert into core.institution_account (id, name, created_at)
select n.account_id, left(n.name, 200), n.created_at from _acc_new n;

update core.organisation o set account_id = n.account_id
  from _acc_group g join _acc_new n on n.grp = g.grp
 where o.id = g.org and o.account_id is null;

alter table core.organisation alter column account_id set not null;

-- ------------------------------------------------------------ reading an account
-- Live statuses are the same as every product's own subscribed() check.
create or replace function core.sub_live(p_status text) returns boolean
language sql immutable set search_path = '' as $$
  select p_status in ('trial', 'active', 'past_due')
$$;

-- One row per account and product it can use (Operations counts with CampusTwin).
create or replace view core.account_subscription with (security_invoker = true) as
select o.account_id, s.product_code, s.org_id, s.id as subscription_id, s.plan_id, s.status,
       s.started_at, s.trial_ends_at, s.current_period_end, s.cancelled_at
from core.subscription s join core.organisation o on o.id = s.org_id;
revoke all on core.account_subscription from public, anon, authenticated;
grant select on core.account_subscription to service_role;

create or replace function core.account_subscribed(p_account uuid, p_product text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from core.subscription s join core.organisation o on o.id = s.org_id
    where o.account_id = p_account and o.status = 'active' and core.sub_live(s.status)
      and (s.product_code = p_product or (p_product = 'ops' and s.product_code = 'campustwin')))
$$;

create or replace function core.account_of_org(p_org uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select o.account_id from core.organisation o where o.id = p_org
$$;

create or replace function core.account_of_school(p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select o.account_id from public.school s join core.organisation o on o.id = s.org_id where s.id = p_school
$$;

-- The organisations of an account that hold a live subscription to a product (a handler's target orgs).
create or replace function core.account_orgs(p_account uuid, p_product text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct o.id from core.subscription s join core.organisation o on o.id = s.org_id
  where o.account_id = p_account and o.status = 'active' and core.sub_live(s.status)
    and (s.product_code = p_product or (p_product = 'ops' and s.product_code = 'campustwin'))
$$;

-- The CampusTwin campuses (school ids) of an account.
create or replace function core.account_schools(p_account uuid) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s.id from public.school s join core.organisation o on o.id = s.org_id
  where o.account_id = p_account and coalesce(s.status, 'active') <> 'deleted'
$$;

revoke all on function core.organisation_account_default(), core.organisation_account_release(),
  core.account_subscribed(uuid, text), core.account_of_org(uuid), core.account_of_school(bigint),
  core.account_orgs(uuid, text), core.account_schools(uuid) from public, anon, authenticated;
grant execute on function core.account_subscribed(uuid, text), core.account_of_org(uuid), core.account_of_school(bigint),
  core.account_orgs(uuid, text), core.account_schools(uuid) to service_role;

commit;
notify pgrst, 'reload schema';
