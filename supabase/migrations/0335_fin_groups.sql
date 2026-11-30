-- Eternity Finance, trust groups and consolidation (package F).
--
-- One trust, many entity organisations, each with its own books. A group is owned by one organisation (the trust's own);
-- entities are added by someone who is finance head of BOTH the group's owner and the entity (consent on both sides).
--   fin.entity_group / fin.entity_group_member   the group and its entities (an entity belongs to one group)
--   fin.group_role     people who may see the consolidated figures without a role in every entity (granted by the owner's finance head)
--   fin.ic_account     an account tagged "intercompany with <entity>": its balance is eliminated on consolidation
--   fin.rpt_group_tb / rpt_group_pnl / rpt_group_bs   consolidated trial balance, income and expenditure, balance sheet
--   fin.rpt_group_ic   pairwise intercompany check; any difference that does not net to zero stays visible
--   fin.rpt_group_summary   per entity: income, expense, cash and bank, receivable, payable
--   fin.group_push_chart   copy missing accounts of one entity's chart to the others (template version recorded)
-- Consolidated reports read every member's ledger as the database owner, so each function first checks the caller: a person
-- is allowed when they hold a group role, or have a role in every entity.
-- Idempotent. Needs 0324, 0327, 0334 (demo hook).
begin;

create table if not exists fin.entity_group (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,   -- the owning organisation (the trust)
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, name)
);

create table if not exists fin.entity_group_member (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,  -- the group's owner (same as the group)
  group_id      bigint not null,
  member_org_id uuid not null references core.organisation(id) on delete cascade,
  label         text check (label is null or char_length(label) <= 80),
  added_by      uuid default auth.uid(),
  added_at      timestamptz not null default now(),
  unique (member_org_id),
  unique (group_id, member_org_id),
  foreign key (org_id, group_id) references fin.entity_group (org_id, id) on delete cascade
);

create table if not exists fin.group_role (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  group_id   bigint not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'viewer' check (role in ('head', 'viewer')),
  granted_by uuid default auth.uid(),
  granted_at timestamptz not null default now(),
  primary key (group_id, user_id),
  foreign key (org_id, group_id) references fin.entity_group (org_id, id) on delete cascade
);

create table if not exists fin.ic_account (
  org_id           uuid not null references core.organisation(id) on delete cascade,
  account_id       bigint not null,
  counterparty_org uuid not null references core.organisation(id) on delete cascade,
  note             text check (note is null or char_length(note) <= 200),
  primary key (account_id),
  foreign key (org_id, account_id) references fin.account (org_id, id) on delete cascade
);

create table if not exists fin.chart_push (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  group_id    bigint not null,
  version     integer not null,
  from_org    uuid not null,
  accounts    integer not null default 0,
  detail      jsonb,
  pushed_by   uuid default auth.uid(),
  pushed_at   timestamptz not null default now(),
  foreign key (org_id, group_id) references fin.entity_group (org_id, id) on delete cascade
);

-- ------------------------------------------------------------ access
-- The owning organisation when the caller may see the group's consolidated figures, else null.
create or replace function fin._group_access(p_group bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select g.org_id from fin.entity_group g
  where g.id = p_group and not app.second_step_pending() and fin.subscribed(g.org_id)
    and (exists (select 1 from fin.group_role r where r.group_id = g.id and r.user_id = auth.uid())
         or (exists (select 1 from fin.entity_group_member m where m.group_id = g.id)
             and not exists (select 1 from fin.entity_group_member m where m.group_id = g.id and fin.role(m.member_org_id) is null)))
$$;

create or replace function fin.group_create(p_org uuid, p_name text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not fin.has_role(p_org, 'finance_head') then raise exception 'Only the finance head of the owning organisation can create a group'; end if;
  insert into fin.entity_group (org_id, name) values (p_org, btrim(p_name)) returning id into v_id;
  insert into fin.group_role (org_id, group_id, user_id, role) values (p_org, v_id, auth.uid(), 'head') on conflict do nothing;
  return v_id;
end $$;

create or replace function fin.group_add_member(p_group bigint, p_member uuid, p_label text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare g fin.entity_group;
begin
  select * into g from fin.entity_group where id = p_group;
  if not found then raise exception 'Group not found'; end if;
  if not fin.has_role(g.org_id, 'finance_head') then raise exception 'Only the finance head of the owning organisation can add entities'; end if;
  if not fin.has_role(p_member, 'finance_head') then raise exception 'You must also be finance head of the entity you add'; end if;
  if exists (select 1 from fin.entity_group_member where member_org_id = p_member) then raise exception 'This entity already belongs to a group'; end if;
  insert into fin.entity_group_member (org_id, group_id, member_org_id, label) values (g.org_id, g.id, p_member, left(p_label, 80));
end $$;

create or replace function fin.group_remove_member(p_group bigint, p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g fin.entity_group;
begin
  select * into g from fin.entity_group where id = p_group;
  if not found then raise exception 'Group not found'; end if;
  if not (fin.has_role(g.org_id, 'finance_head') or fin.has_role(p_member, 'finance_head')) then raise exception 'Not allowed'; end if;
  delete from fin.ic_account where counterparty_org = p_member and org_id in (select member_org_id from fin.entity_group_member where group_id = g.id);
  delete from fin.ic_account where org_id = p_member;
  delete from fin.entity_group_member where group_id = g.id and member_org_id = p_member;
end $$;

create or replace function fin.group_grant(p_group bigint, p_email text, p_role text default 'viewer') returns void
language plpgsql security definer set search_path = '' as $$
declare g fin.entity_group; v_user uuid;
begin
  select * into g from fin.entity_group where id = p_group;
  if not found or not fin.has_role(g.org_id, 'finance_head') then raise exception 'Not allowed'; end if;
  if p_role not in ('head', 'viewer') then raise exception 'Unknown group role'; end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(p_email));
  if v_user is null then raise exception 'That person has no account yet'; end if;
  insert into fin.group_role (org_id, group_id, user_id, role) values (g.org_id, g.id, v_user, p_role)
  on conflict (group_id, user_id) do update set role = excluded.role;
end $$;

create or replace function fin.group_revoke(p_group bigint, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g fin.entity_group;
begin
  select * into g from fin.entity_group where id = p_group;
  if not found or not fin.has_role(g.org_id, 'finance_head') then raise exception 'Not allowed'; end if;
  if p_user = auth.uid() and (select count(*) from fin.group_role where group_id = g.id and role = 'head') <= 1 then raise exception 'A group needs at least one head'; end if;
  delete from fin.group_role where group_id = g.id and user_id = p_user;
end $$;

-- Tag an account as intercompany with another entity of the same group (null untags).
create or replace function fin.ic_tag(p_account bigint, p_counterparty uuid, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a fin.account; v_g bigint;
begin
  select * into a from fin.account where id = p_account;
  if not found or not fin.can_write(a.org_id) then raise exception 'Not allowed'; end if;
  if p_counterparty is null then delete from fin.ic_account where account_id = a.id; return; end if;
  select group_id into v_g from fin.entity_group_member where member_org_id = a.org_id;
  if v_g is null then raise exception 'This organisation is not in a group'; end if;
  if p_counterparty = a.org_id or not exists (select 1 from fin.entity_group_member where group_id = v_g and member_org_id = p_counterparty) then
    raise exception 'Choose another entity of the same group';
  end if;
  insert into fin.ic_account (org_id, account_id, counterparty_org, note) values (a.org_id, a.id, p_counterparty, left(p_note, 200))
  on conflict (account_id) do update set counterparty_org = excluded.counterparty_org, note = excluded.note;
end $$;

-- groups the caller may open
create or replace function fin.my_groups() returns table (id bigint, org_id uuid, name text, entities bigint, head boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.org_id, g.name, (select count(*) from fin.entity_group_member m where m.group_id = g.id),
         fin.has_role(g.org_id, 'finance_head')
  from fin.entity_group g
  where fin._group_access(g.id) is not null or fin.has_role(g.org_id, 'finance_head')
  order by g.name
$$;

create or replace function fin.group_members(p_group bigint) returns table (member_org_id uuid, name text, label text, added_at timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
  select m.member_org_id, o.name, m.label, m.added_at, fin.role(m.member_org_id) is not null
  from fin.entity_group_member m join core.organisation o on o.id = m.member_org_id
  join fin.entity_group g on g.id = m.group_id
  where m.group_id = p_group and (fin._group_access(p_group) is not null or fin.has_role(g.org_id, 'finance_head'))
  order by o.name
$$;

-- ------------------------------------------------------------ consolidation
-- Raw rows per account code across the members, with the tagged accounts' own balances so callers can eliminate them.
create or replace function fin._group_rows(p_group bigint, p_from date, p_to date, p_elim boolean)
returns table (code text, name text, root_type text, opening numeric, debit numeric, credit numeric, closing numeric,
               elim_closing numeric, elim_movement numeric, entities integer)
language sql stable security definer set search_path = '' as $$
  with fy as (select make_date(case when extract(month from p_from) >= 4 then extract(year from p_from)::int else extract(year from p_from)::int - 1 end, 4, 1) d),
  acc as (
    select g.org_id, a.id aid, a.code, a.name, a.root_type,
      coalesce(sum(g.debit - g.credit) filter (where g.date < p_from and (a.root_type in ('asset', 'liability', 'equity') or (g.date >= (select d from fy) and not g.is_closing))), 0) o,
      coalesce(sum(g.debit) filter (where g.date between p_from and p_to and (a.root_type in ('asset', 'liability', 'equity') or not g.is_closing)), 0) d,
      coalesce(sum(g.credit) filter (where g.date between p_from and p_to and (a.root_type in ('asset', 'liability', 'equity') or not g.is_closing)), 0) c,
      coalesce(sum(g.debit - g.credit) filter (where g.date <= p_to and (a.root_type in ('asset', 'liability', 'equity') or (g.date >= (select d from fy) and not g.is_closing))), 0) cl
    from fin.gl_entry g join fin.account a on a.id = g.account_id
    where g.org_id in (select member_org_id from fin.entity_group_member where group_id = p_group)
    group by g.org_id, a.id
  ),
  carry as (
    select g.org_id, null::bigint aid, ''::text code, 'Surplus of earlier years (not yet transferred)'::text name, 'equity'::text root_type,
      coalesce(sum(g.debit - g.credit) filter (where g.date < p_from and (g.date < (select d from fy) or g.is_closing)), 0) o,
      coalesce(sum(g.debit) filter (where g.date between p_from and p_to and g.is_closing), 0) d,
      coalesce(sum(g.credit) filter (where g.date between p_from and p_to and g.is_closing), 0) c,
      coalesce(sum(g.debit - g.credit) filter (where g.date <= p_to and (g.date < (select d from fy) or g.is_closing)), 0) cl
    from fin.gl_entry g join fin.account a on a.id = g.account_id
    where g.org_id in (select member_org_id from fin.entity_group_member where group_id = p_group) and a.root_type in ('income', 'expense')
    group by g.org_id
  ),
  allr as (select * from acc union all select * from carry)
  select r.code, min(r.name), r.root_type, sum(r.o), sum(r.d), sum(r.c), sum(r.cl),
    sum(case when p_elim and i.account_id is not null then r.cl else 0 end),
    sum(case when p_elim and i.account_id is not null then r.d - r.c else 0 end),
    count(distinct r.org_id)::int
  from allr r left join fin.ic_account i on i.account_id = r.aid
  group by r.code, r.root_type
  having sum(r.o) <> 0 or sum(r.d) <> 0 or sum(r.c) <> 0 or sum(r.cl) <> 0
$$;

create or replace function fin.rpt_group_tb(p_group bigint, p_from date, p_to date, p_eliminate boolean default true)
returns table (code text, name text, root_type text, opening numeric, debit numeric, credit numeric, closing numeric,
               eliminated numeric, consolidated numeric, entities integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fin._group_access(p_group) is null then raise exception 'You need a role in every entity of the group, or a group role'; end if;
  return query
  with r as (select * from fin._group_rows(p_group, p_from, p_to, p_eliminate))
  select r.code, r.name, r.root_type, r.opening, r.debit, r.credit, r.closing, r.elim_closing, r.closing - r.elim_closing, r.entities from r
  union all
  select 'IC-DIFF', 'Intercompany difference (unmatched)', 'asset', 0::numeric, 0::numeric, 0::numeric, 0::numeric, 0::numeric, sum(r.elim_closing), 0 from r having sum(r.elim_closing) <> 0
  order by 1;
end $$;

-- Income and expenditure: amount is positive for income earned and for expense incurred.
create or replace function fin.rpt_group_pnl(p_group bigint, p_from date, p_to date, p_eliminate boolean default true)
returns table (code text, name text, root_type text, amount numeric, eliminated numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fin._group_access(p_group) is null then raise exception 'You need a role in every entity of the group, or a group role'; end if;
  return query
  select r.code, r.name, r.root_type,
    case when r.root_type = 'income' then -((r.debit - r.credit) - r.elim_movement) else (r.debit - r.credit) - r.elim_movement end,
    case when r.root_type = 'income' then -r.elim_movement else r.elim_movement end
  from fin._group_rows(p_group, p_from, p_to, p_eliminate) r
  where r.root_type in ('income', 'expense') order by r.root_type desc, r.code;
end $$;

-- Balance sheet: assets as debits, liabilities and equity as credits; the year's surplus and any unmatched intercompany difference are their own lines.
create or replace function fin.rpt_group_bs(p_group bigint, p_as_on date, p_eliminate boolean default true)
returns table (section text, code text, name text, amount numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := make_date(case when extract(month from p_as_on) >= 4 then extract(year from p_as_on)::int else extract(year from p_as_on)::int - 1 end, 4, 1);
begin
  if fin._group_access(p_group) is null then raise exception 'You need a role in every entity of the group, or a group role'; end if;
  return query
  with r as (select * from fin._group_rows(p_group, v_from, p_as_on, p_eliminate))
  select case x.root_type when 'asset' then 'Assets' when 'liability' then 'Liabilities' else 'Equity and funds' end, x.code, x.name,
         case when x.root_type = 'asset' then x.closing - x.elim_closing else -(x.closing - x.elim_closing) end
  from r x where x.root_type in ('asset', 'liability', 'equity') and (x.closing - x.elim_closing) <> 0
  union all
  select 'Equity and funds', 'SURPLUS', 'Surplus for the year', -sum(x.closing - x.elim_closing) from r x where x.root_type in ('income', 'expense') having sum(x.closing - x.elim_closing) <> 0
  union all
  select 'Assets', 'IC-DIFF', 'Intercompany difference (unmatched)', sum(x.elim_closing) from r x having sum(x.elim_closing) <> 0
  order by 1, 2;
end $$;

-- Intercompany pairs: what each side shows against the other. difference = a + b (debit positive); it should be zero.
create or replace function fin.rpt_group_ic(p_group bigint, p_as_on date)
returns table (org_a uuid, name_a text, org_b uuid, name_b text, balance_a numeric, balance_b numeric, difference numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fin._group_access(p_group) is null then raise exception 'You need a role in every entity of the group, or a group role'; end if;
  return query
  with t as (
    select i.org_id o, i.counterparty_org cp, coalesce(sum(g.debit - g.credit), 0) bal
    from fin.ic_account i
    join fin.entity_group_member m on m.member_org_id = i.org_id and m.group_id = p_group
    left join fin.gl_entry g on g.account_id = i.account_id and g.date <= p_as_on
    group by i.org_id, i.counterparty_org
  ), p as (
    select least(o, cp) a, greatest(o, cp) b, sum(case when o = least(o, cp) then bal else 0 end) ba, sum(case when o = greatest(o, cp) then bal else 0 end) bb
    from t group by 1, 2
  )
  select p.a, oa.name, p.b, ob.name, p.ba, p.bb, p.ba + p.bb
  from p join core.organisation oa on oa.id = p.a join core.organisation ob on ob.id = p.b order by oa.name, ob.name;
end $$;

-- Per entity: the year's income and expense, cash and bank, receivable, payable at p_to.
create or replace function fin.rpt_group_summary(p_group bigint, p_from date, p_to date)
returns table (member_org_id uuid, name text, label text, income numeric, expense numeric, cash_bank numeric, receivable numeric, payable numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fin._group_access(p_group) is null then raise exception 'You need a role in every entity of the group, or a group role'; end if;
  return query
  select m.member_org_id, o.name, m.label,
    coalesce(sum(g.credit - g.debit) filter (where a.root_type = 'income' and g.date between p_from and p_to and not g.is_closing), 0),
    coalesce(sum(g.debit - g.credit) filter (where a.root_type = 'expense' and g.date between p_from and p_to and not g.is_closing), 0),
    coalesce(sum(g.debit - g.credit) filter (where a.account_type in ('bank', 'cash') and g.date <= p_to), 0),
    coalesce(sum(g.debit - g.credit) filter (where a.account_type = 'receivable' and g.date <= p_to), 0),
    coalesce(sum(g.credit - g.debit) filter (where a.account_type = 'payable' and g.date <= p_to), 0)
  from fin.entity_group_member m
  join core.organisation o on o.id = m.member_org_id
  left join fin.gl_entry g on g.org_id = m.member_org_id
  left join fin.account a on a.id = g.account_id
  where m.group_id = p_group
  group by m.member_org_id, o.name, m.label order by o.name;
end $$;

-- Copy accounts the other entities lack from one entity's chart (by code). Only entities where the caller is finance head are changed.
create or replace function fin.group_push_chart(p_group bigint, p_source uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare g fin.entity_group; m record; v_added int; v_total int := 0; v_skipped jsonb := '[]'::jsonb; v_ver int; v_detail jsonb := '[]'::jsonb;
begin
  select * into g from fin.entity_group where id = p_group;
  if not found or not fin.has_role(g.org_id, 'finance_head') then raise exception 'Not allowed'; end if;
  if not fin.has_role(p_source, 'finance_head') or not exists (select 1 from fin.entity_group_member where group_id = g.id and member_org_id = p_source) then
    raise exception 'Choose an entity of this group where you are finance head';
  end if;
  for m in select member_org_id o from fin.entity_group_member where group_id = g.id and member_org_id <> p_source loop
    if not fin.has_role(m.o, 'finance_head') then v_skipped := v_skipped || to_jsonb(m.o::text); continue; end if;
    insert into fin.account (org_id, code, name, root_type, account_type, is_group, tally_group)
    select m.o, s.code, s.name, s.root_type, s.account_type, s.is_group, s.tally_group
    from fin.account s where s.org_id = p_source and s.active
      and not exists (select 1 from fin.account t where t.org_id = m.o and t.code = s.code)
    on conflict (org_id, code) do nothing;
    get diagnostics v_added = row_count;
    update fin.account t set parent_id = tp.id
      from fin.account s join fin.account sp on sp.id = s.parent_id and sp.org_id = p_source
      join fin.account tp on tp.org_id = m.o and tp.code = sp.code
     where t.org_id = m.o and t.code = s.code and s.org_id = p_source and t.parent_id is null;
    v_total := v_total + v_added;
    v_detail := v_detail || jsonb_build_object('org', m.o, 'added', v_added);
  end loop;
  select coalesce(max(version), 0) + 1 into v_ver from fin.chart_push where group_id = g.id;
  insert into fin.chart_push (org_id, group_id, version, from_org, accounts, detail) values (g.org_id, g.id, v_ver, p_source, v_total, v_detail);
  return jsonb_build_object('version', v_ver, 'added', v_total, 'skipped', v_skipped);
end $$;

-- ------------------------------------------------------------ row security, audit, grants
alter table fin.entity_group        enable row level security;
alter table fin.entity_group_member enable row level security;
alter table fin.group_role          enable row level security;
alter table fin.ic_account          enable row level security;
alter table fin.chart_push          enable row level security;

drop policy if exists entity_group_read on fin.entity_group;
create policy entity_group_read on fin.entity_group for select to authenticated
  using (fin.has_role(org_id, 'finance_head') or fin._group_access(id) is not null);
drop policy if exists entity_group_member_read on fin.entity_group_member;
create policy entity_group_member_read on fin.entity_group_member for select to authenticated
  using (fin.has_role(org_id, 'finance_head') or fin.has_role(member_org_id, 'finance_head') or fin._group_access(group_id) is not null);
drop policy if exists group_role_read on fin.group_role;
create policy group_role_read on fin.group_role for select to authenticated
  using (user_id = auth.uid() or fin.has_role(org_id, 'finance_head'));
drop policy if exists ic_account_read on fin.ic_account;
create policy ic_account_read on fin.ic_account for select to authenticated using (fin.role(org_id) is not null);
drop policy if exists chart_push_read on fin.chart_push;
create policy chart_push_read on fin.chart_push for select to authenticated using (fin.has_role(org_id, 'finance_head'));

do $$
declare t text;
begin
  foreach t in array array['entity_group', 'entity_group_member', 'group_role', 'ic_account', 'chart_push'] loop
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;

revoke all on fin.entity_group, fin.entity_group_member, fin.group_role, fin.ic_account, fin.chart_push from anon, authenticated;
grant select on fin.entity_group, fin.entity_group_member, fin.group_role, fin.ic_account, fin.chart_push to authenticated;
grant all on fin.entity_group, fin.entity_group_member, fin.group_role, fin.ic_account, fin.chart_push to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin._group_rows(bigint, date, date, boolean), fin._group_access(bigint) from public, anon, authenticated;
revoke all on function fin.group_create(uuid, text), fin.group_add_member(bigint, uuid, text), fin.group_remove_member(bigint, uuid), fin.group_grant(bigint, text, text),
  fin.group_revoke(bigint, uuid), fin.ic_tag(bigint, uuid, text), fin.my_groups(), fin.group_members(bigint), fin.rpt_group_tb(bigint, date, date, boolean),
  fin.rpt_group_pnl(bigint, date, date, boolean), fin.rpt_group_bs(bigint, date, boolean), fin.rpt_group_ic(bigint, date), fin.rpt_group_summary(bigint, date, date),
  fin.group_push_chart(bigint, uuid) from public, anon;
grant execute on function fin._group_access(bigint) to authenticated, service_role;
grant execute on function fin.group_create(uuid, text), fin.group_add_member(bigint, uuid, text), fin.group_remove_member(bigint, uuid), fin.group_grant(bigint, text, text),
  fin.group_revoke(bigint, uuid), fin.ic_tag(bigint, uuid, text), fin.my_groups(), fin.group_members(bigint), fin.rpt_group_tb(bigint, date, date, boolean),
  fin.rpt_group_pnl(bigint, date, date, boolean), fin.rpt_group_bs(bigint, date, boolean), fin.rpt_group_ic(bigint, date), fin.rpt_group_summary(bigint, date, date),
  fin.group_push_chart(bigint, uuid) to authenticated, service_role;

-- ============================================================ demo extension (called by the nightly demo rebuild, 0326)
-- Two assets with depreciation, a budget, and a sister school in a trust group with one intercompany balance.
create or replace function fin.demo_extend_assets(p_org uuid, p_users jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  uo uuid := (p_users ->> 'owner')::uuid; uh uuid := coalesce((p_users ->> 'head')::uuid, (p_users ->> 'owner')::uuid);
  ua uuid := coalesce((p_users ->> 'accountant')::uuid, (p_users ->> 'head')::uuid);
  d date := fin.today(); m date; i int; v_cls bigint; v_cls2 bigint; v_b bigint; v_exp bigint; v_fee bigint; v_bank bigint;
  s uuid; v_plan uuid; v_g bigint; v_due bigint; v_dueto bigint; v_bank2 bigint; v_eq2 bigint; v bigint; v_fy text := fin.fy(fin.today());
begin
  perform fin._demo_as(uh);
  perform fin.assets_setup(p_org);
  select id into v_cls from fin.asset_class where org_id = p_org and name = 'Computers and IT';
  select id into v_cls2 from fin.asset_class where org_id = p_org and name = 'Furniture and fixtures';
  insert into fin.asset (org_id, tag, name, class_id, cost, residual, purchase_date, in_use_from, location, serial_no) values
    (p_org, 'DEMO-IT-001', 'Computer lab, 30 desktops', v_cls, 1350000, 67500, (date_trunc('month', d) - interval '9 months')::date, (date_trunc('month', d) - interval '9 months')::date, 'Lab 1', 'LAB1-2026'),
    (p_org, 'DEMO-FF-001', 'Library furniture', v_cls2, 480000, 24000, (date_trunc('month', d) - interval '5 months')::date + 14, (date_trunc('month', d) - interval '5 months')::date + 14, 'Library', null);
  for i in reverse 4..1 loop
    m := (date_trunc('month', d) - make_interval(months => i))::date;
    perform fin.asset_depreciation_run(p_org, m);
  end loop;
  -- budget for this financial year: fee income and two expense heads
  select id into v_exp from fin.account where org_id = p_org and code = '5210';
  select id into v_fee from fin.account where org_id = p_org and code = '4100';
  insert into fin.budget (org_id, fy, name) values (p_org, v_fy, 'Budget ' || v_fy) returning id into v_b;
  perform fin.budget_set_annual(v_b, v_fee, null, null, 24000000);
  perform fin.budget_set_annual(v_b, v_exp, null, null, 900000);
  perform fin.budget_set_annual(v_b, (select id from fin.account where org_id = p_org and code = '5220'), null, null, 600000);
  perform fin.budget_approve(v_b);

  -- sister school in the same trust group
  perform fin._demo_as(null);
  select o.id into s from core.organisation o where o.name = 'Demo — Sister School';
  if s is not null then perform fin._demo_wipe(s); end if;
  s := gen_random_uuid();
  select plan_id into v_plan from core.subscription where org_id = p_org and product_code = 'finance';
  insert into core.organisation (id, name, kind, state, billing_email)
  values (s, 'Demo — Sister School', 'school', 'Karnataka', 'owner@fin-demo.example.test');
  insert into core.membership (org_id, user_id, role) values (s, uo, 'owner');
  insert into core.product_access (membership_id, product_code) select mm.id, 'finance' from core.membership mm where mm.org_id = s;
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, current_period_end) values (s, 'finance', v_plan, 'active', now(), now() + interval '20 years');
  insert into fin.settings (org_id, legal_name, brand_name, org_kind, state_code, colour) values (s, 'Demo Sister School', 'Demo — Sister School', 'school', '29', '#1f2937');
  perform fin._demo_as(uo);
  perform fin.setup(s, '29', null);
  v_g := fin.group_create(p_org, 'Demo Eternity Education Trust group');
  perform fin.group_add_member(v_g, p_org, 'Trust office');
  perform fin.group_add_member(v_g, s, 'Sister School');
  -- the trust lent the sister school 50,000: due from (trust) and due to (sister), tagged
  v_due := fin._ensure_account(p_org, '1160', 'Due from Sister School', 'asset', null, '1100');
  v_dueto := fin._ensure_account(s, '2160', 'Due to Trust office', 'liability', null, '2000');
  perform fin.ic_tag(v_due, s, 'Loan to sister school');
  perform fin.ic_tag(v_dueto, p_org, 'Loan from trust');
  select id into v_bank from fin.account where org_id = p_org and code = '1121';
  select id into v_bank2 from fin.account where org_id = s and code = '1121';
  insert into fin.voucher (org_id, kind, date, narration) values (p_org, 'journal', d - 10, 'Loan to sister school') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (p_org, v, 1, v_due, 50000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (p_org, v, 2, v_bank, 50000);
  perform fin.post_voucher(v);
  insert into fin.voucher (org_id, kind, date, narration) values (s, 'journal', d - 10, 'Loan from the trust office') returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit) values (s, v, 1, v_bank2, 50000);
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, credit) values (s, v, 2, v_dueto, 50000);
  perform fin.post_voucher(v);
  perform fin._demo_as(null);
exception when others then
  perform fin._demo_as(null);
  raise;
end $$;

revoke execute on function fin.demo_extend_assets(uuid, jsonb) from public, anon, authenticated;
grant execute on function fin.demo_extend_assets(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
