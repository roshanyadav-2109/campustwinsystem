-- 0880 Trust groups for every product, linked by ID (owner, 9 Dec).
--
-- 1. No name matching. Which HR / Desk organisation and which Operations campus belong to each campus of a group is now
--    a saved link (core.group_member_link), chosen by a person from a list of the account's real organisations / campuses.
--    core.group_product_orgs (0876) reads only these links: a campus without a link is "not linked yet" in every group
--    view, never guessed. Names are only used to pre-select a suggestion on the settings screen.
-- 2. Groups without Finance. The group tables stay in fin.* (0335), but HR, Desk and Operations can now create a group,
--    add and remove campuses, set the links and give group roles, through public.group_* below. Finance's own screen and
--    functions are unchanged. Billing of Finance never blocks these writes.
--
-- Who may manage a group: an admin (core.link_can_manage, or Finance head / Operations admin) of the group's head office
-- in that product: the owning organisation itself, or the organisation (Operations: campus) saved as the head office's
-- link for that product. Every function checks auth.uid() and the second step.
-- Creating a group from HR / Desk / Operations saves the head office's own link at once; adding a campus there saves that
-- product's link for it (the person picked that very organisation / campus).
-- Self-test: scripts/test-0880.sql. Idempotent.
begin;

create table if not exists core.group_member_link (
  group_id      bigint not null references fin.entity_group(id) on delete cascade,
  member_org_id uuid not null references core.organisation(id) on delete cascade,  -- a campus of the group, or its head office
  product       text not null check (product in ('hr', 'desk', 'ops')),
  target_org    uuid references core.organisation(id) on delete cascade,          -- HR / Desk organisation
  target_school bigint references public.school(id) on delete cascade,            -- Operations campus
  set_by        uuid default auth.uid(),
  set_at        timestamptz not null default now(),
  primary key (group_id, member_org_id, product),
  check (case when product = 'ops' then target_school is not null and target_org is null
              else target_org is not null and target_school is null end)
);
create unique index if not exists group_member_link_target
  on core.group_member_link (group_id, product, coalesce(target_org::text, target_school::text));
alter table core.group_member_link enable row level security;
revoke all on core.group_member_link from public, anon, authenticated;
grant all on core.group_member_link to service_role;

-- a campus leaving its group takes its links with it
create or replace function core._group_member_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from core.group_member_link l where l.group_id = old.group_id and l.member_org_id = old.member_org_id;
  return null;
end $$;
drop trigger if exists group_member_gone on fin.entity_group_member;
create trigger group_member_gone after delete on fin.entity_group_member for each row execute function core._group_member_gone();

-- ------------------------------------------------------------ the mapping, saved links only
create or replace function core.group_product_orgs(p_group bigint, p_product text)
returns table (member_org uuid, label text, name text, head_office boolean, org_id uuid, school_id bigint, school_slug text)
language sql stable security definer set search_path = '' as $$
  with g as (select eg.id, eg.org_id from fin.entity_group eg where eg.id = p_group),
  m as (
    select mm.member_org_id mid, mm.label, false ho from fin.entity_group_member mm join g on g.id = mm.group_id
    union all
    select g.org_id, null::text, true from g
     where not exists (select 1 from fin.entity_group_member x where x.group_id = g.id and x.member_org_id = g.org_id)
  )
  select m.mid, m.label, o.name, m.ho, po.id, ps.id, ps.slug
  from m
  join core.organisation o on o.id = m.mid
  left join core.group_member_link l on l.group_id = p_group and l.member_org_id = m.mid and l.product = p_product
  left join core.organisation po on p_product in ('hr', 'desk') and po.id = l.target_org and po.status = 'active'
        and exists (select 1 from core.subscription s where s.org_id = po.id and s.product_code = p_product and s.status in ('trial', 'active', 'past_due'))
  left join public.school ps on p_product = 'ops' and ps.id = l.target_school and coalesce(ps.status, 'active') <> 'deleted'
  order by m.ho desc, coalesce(m.label, o.name)
$$;

-- ------------------------------------------------------------ who may manage
-- The caller's organisation in this product when they are its admin, else null. Operations: the current campus's organisation.
create or replace function core._group_admin_org(p_product text, p_org uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid := p_org;
begin
  if auth.uid() is null or app.second_step_pending() then return null; end if;
  if p_product = 'ops' then
    select s.org_id into v_org from public.school s where s.id = public.current_school_id();
    if v_org is not null and (coalesce(app.ops_admin(), false) or core.link_can_manage('ops', v_org)) then return v_org; end if;
    return null;
  elsif p_product = 'finance' then
    if p_org is not null and (fin.has_role(p_org, 'finance_head') or core.link_can_manage('finance', p_org)) then return p_org; end if;
    return null;
  elsif p_product in ('hr', 'desk') then
    if p_org is not null and core.link_can_manage(p_product, p_org) then return p_org; end if;
    return null;
  end if;
  return null;
end $$;

-- Is v_org (already checked as admin) the group's head office in this product?
create or replace function core._group_heads(p_group bigint, p_product text, p_admin_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_admin_org is not null and exists (
    select 1 from fin.entity_group g
     where g.id = p_group
       and case p_product
             when 'finance' then g.org_id = p_admin_org
             when 'ops' then exists (select 1 from core.group_member_link l where l.group_id = g.id and l.member_org_id = g.org_id
                                       and l.product = 'ops' and l.target_school = public.current_school_id())
             else g.org_id = p_admin_org
                  or exists (select 1 from core.group_member_link l where l.group_id = g.id and l.member_org_id = g.org_id
                               and l.product = p_product and l.target_org = p_admin_org) end)
$$;

-- ------------------------------------------------------------ the settings screen (one call)
create or replace function public.group_settings(p_product text, p_org uuid, p_group bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_acc uuid; v_list jsonb; v_g bigint; v_detail jsonb;
begin
  if p_product not in ('hr', 'desk', 'ops', 'finance') then return null; end if;
  v_org := core._group_admin_org(p_product, p_org);
  if v_org is null then return null; end if;
  select o.account_id into v_acc from core.organisation o where o.id = v_org;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'owner', x.owner, 'manage', x.can) order by x.can desc, x.name), '[]'::jsonb)
    into v_list
    from (select g.id, g.name, o.name owner, core._group_heads(g.id, p_product, v_org) can
            from fin.entity_group g join core.organisation o on o.id = g.org_id
           where o.account_id = v_acc or g.org_id = v_org) x;

  select (e ->> 'id')::bigint into v_g from jsonb_array_elements(v_list) e
   where (e ->> 'manage')::boolean and (p_group is null or (e ->> 'id')::bigint = p_group)
   order by (e ->> 'id')::bigint = p_group desc nulls last limit 1;

  if v_g is not null then
    with g as (select eg.id, eg.org_id, eg.name from fin.entity_group eg where eg.id = v_g),
    hro as (select x.id, x.name, x.created_at from core.organisation x where x.id in (select core.account_orgs(v_acc, 'hr'))),
    dko as (select x.id, x.name, x.created_at from core.organisation x where x.id in (select core.account_orgs(v_acc, 'desk'))),
    sch as (select s.id, s.name, s.org_id from public.school s where s.id in (select core.account_schools(v_acc))),
    m as (
      select mm.member_org_id mid, mm.label, false ho, mm.added_at from fin.entity_group_member mm where mm.group_id = v_g
      union all
      select g.org_id, null::text, true, null::timestamptz from g
       where not exists (select 1 from fin.entity_group_member x where x.group_id = v_g and x.member_org_id = g.org_id)),
    mo as (select m.*, o.name, lower(btrim(o.name)) k from m join core.organisation o on o.id = m.mid),
    rows as (
      select mo.mid, mo.label, mo.ho, mo.name,
        jsonb_build_object(
          'hr', jsonb_build_object('saved', lh.target_org, 'suggest',
                  case when lh.target_org is null then coalesce(
                    (select h.id from hro h where h.id = mo.mid),
                    (select h.id from hro h where lower(btrim(h.name)) = mo.k order by h.created_at, h.id limit 1)) end),
          'desk', jsonb_build_object('saved', ld.target_org, 'suggest',
                  case when ld.target_org is null then coalesce(
                    (select h.id from dko h where h.id = mo.mid),
                    (select h.id from dko h where lower(btrim(h.name)) = mo.k order by h.created_at, h.id limit 1)) end),
          'ops', jsonb_build_object('saved', lo.target_school, 'suggest',
                  case when lo.target_school is null then coalesce(
                    (select min(s.id) from sch s where s.org_id = mo.mid having count(*) = 1),
                    (select s.id from sch s where lower(btrim(s.name)) = mo.k order by s.id limit 1)) end)) links
      from mo
      left join core.group_member_link lh on lh.group_id = v_g and lh.member_org_id = mo.mid and lh.product = 'hr'
      left join core.group_member_link ld on ld.group_id = v_g and ld.member_org_id = mo.mid and ld.product = 'desk'
      left join core.group_member_link lo on lo.group_id = v_g and lo.member_org_id = mo.mid and lo.product = 'ops')
    select jsonb_build_object(
      'id', g.id, 'name', g.name, 'owner_org', g.org_id,
      'members', coalesce((select jsonb_agg(jsonb_build_object('org', r.mid, 'name', r.name, 'label', r.label, 'head_office', r.ho, 'links', r.links)
                                            order by r.ho desc, coalesce(r.label, r.name)) from rows r), '[]'::jsonb),
      'choices', jsonb_build_object(
        'hr', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name) order by h.name) from hro h), '[]'::jsonb),
        'desk', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name) order by h.name) from dko h), '[]'::jsonb),
        'ops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name) from sch s), '[]'::jsonb)),
      -- organisations of this product in the account that are in no group yet (Finance adds its own way)
      'candidates', case when p_product = 'finance' then '[]'::jsonb else coalesce((
          select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name) order by x.name)
            from core.organisation x
           where x.id in (select core.account_orgs(v_acc, case when p_product = 'ops' then 'campustwin' else p_product end))
             and x.id <> g.org_id
             and not exists (select 1 from fin.entity_group_member em where em.member_org_id = x.id)), '[]'::jsonb) end,
      'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'email', u.email, 'role', r.role) order by u.email)
                            from fin.group_role r left join auth.users u on u.id = r.user_id where r.group_id = v_g), '[]'::jsonb))
      into v_detail
      from g;
  end if;

  return jsonb_build_object('product', p_product, 'groups', v_list, 'group', v_detail,
    'org_name', (select o.name from core.organisation o where o.id = v_org));
end $$;

-- ------------------------------------------------------------ changes (each returns {"ok": ...} or {"error": "..."})
create or replace function public.group_new(p_product text, p_org uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_id bigint; v_name text := btrim(coalesce(p_name, ''));
begin
  if p_product not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Create Finance groups in Finance.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  if v_org is null then return jsonb_build_object('error', 'Only an admin of the head office can create a group.'); end if;
  if char_length(v_name) not between 1 and 120 then return jsonb_build_object('error', 'Give the group a name (up to 120 letters).'); end if;
  if exists (select 1 from fin.entity_group g where g.org_id = v_org and lower(g.name) = lower(v_name)) then
    return jsonb_build_object('error', 'A group with this name already exists.'); end if;
  perform set_config('fin.wok', v_org::text, true);   -- a Finance plan never blocks groups made in other products
  insert into fin.entity_group (org_id, name) values (v_org, v_name) returning id into v_id;
  insert into fin.group_role (org_id, group_id, user_id, role) values (v_org, v_id, auth.uid(), 'head') on conflict do nothing;
  -- this organisation (Operations: this campus) is the head office's own link in this product
  insert into core.group_member_link (group_id, member_org_id, product, target_org, target_school)
  values (v_id, v_org, p_product, case when p_product <> 'ops' then v_org end, case when p_product = 'ops' then public.current_school_id() end);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.group_member_add(p_product text, p_org uuid, p_group bigint, p_member uuid, p_label text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; g fin.entity_group; v_acc uuid; v_school bigint;
begin
  if p_product not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Add Finance entities in Finance.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  select * into g from fin.entity_group where id = p_group;
  if not found or not core._group_heads(p_group, p_product, v_org) then return jsonb_build_object('error', 'Only an admin of the head office can change this group.'); end if;
  select o.account_id into v_acc from core.organisation o where o.id = g.org_id;
  if p_member is null or p_member = g.org_id
     or p_member not in (select core.account_orgs(v_acc, case when p_product = 'ops' then 'campustwin' else p_product end)) then
    return jsonb_build_object('error', 'Choose an organisation of this institution.'); end if;
  if exists (select 1 from fin.entity_group_member where member_org_id = p_member) then
    return jsonb_build_object('error', 'This organisation already belongs to a group.'); end if;
  perform set_config('fin.wok', g.org_id::text, true);
  insert into fin.entity_group_member (org_id, group_id, member_org_id, label) values (g.org_id, g.id, p_member, nullif(left(btrim(coalesce(p_label, '')), 80), ''));
  -- the picked organisation is this product's own link for the campus (Operations: when it runs one campus only)
  if p_product = 'ops' then
    select min(s.id) into v_school from public.school s where s.org_id = p_member and coalesce(s.status, 'active') <> 'deleted' having count(*) = 1;
    if v_school is not null then
      insert into core.group_member_link (group_id, member_org_id, product, target_school) values (g.id, p_member, 'ops', v_school) on conflict do nothing;
    end if;
  else
    insert into core.group_member_link (group_id, member_org_id, product, target_org) values (g.id, p_member, p_product, p_member) on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.group_member_remove(p_product text, p_org uuid, p_group bigint, p_member uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; g fin.entity_group;
begin
  if p_product not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Remove Finance entities in Finance.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  select * into g from fin.entity_group where id = p_group;
  if not found or not core._group_heads(p_group, p_product, v_org) then return jsonb_build_object('error', 'Only an admin of the head office can change this group.'); end if;
  if not exists (select 1 from fin.entity_group_member where group_id = g.id and member_org_id = p_member) then
    return jsonb_build_object('error', 'This organisation is not in the group.'); end if;
  -- same clean-up as Finance (0335 fin.group_remove_member)
  delete from fin.ic_account where counterparty_org = p_member and org_id in (select member_org_id from fin.entity_group_member where group_id = g.id);
  delete from fin.ic_account where org_id = p_member;
  perform set_config('fin.wok', g.org_id::text, true);
  delete from fin.entity_group_member where group_id = g.id and member_org_id = p_member;
  return jsonb_build_object('ok', true);
end $$;

-- p_target: an organisation id (HR, Desk) or campus id (Operations); empty clears the link.
create or replace function public.group_link_set(p_product text, p_org uuid, p_group bigint, p_member uuid, p_for text, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; g fin.entity_group; v_acc uuid; v_t uuid; v_s bigint;
begin
  if p_product not in ('hr', 'desk', 'ops', 'finance') or p_for not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Unknown product.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  select * into g from fin.entity_group where id = p_group;
  if not found or not core._group_heads(p_group, p_product, v_org) then return jsonb_build_object('error', 'Only an admin of the head office can change this group.'); end if;
  if p_member is null or not (p_member = g.org_id or exists (select 1 from fin.entity_group_member where group_id = g.id and member_org_id = p_member)) then
    return jsonb_build_object('error', 'This organisation is not in the group.'); end if;
  if coalesce(btrim(p_target), '') = '' then
    delete from core.group_member_link where group_id = g.id and member_org_id = p_member and product = p_for;
    return jsonb_build_object('ok', true);
  end if;
  select o.account_id into v_acc from core.organisation o where o.id = g.org_id;
  if p_for = 'ops' then
    v_s := case when btrim(p_target) ~ '^\d{1,15}$' then btrim(p_target)::bigint end;
    if v_s is null or v_s not in (select core.account_schools(v_acc)) then return jsonb_build_object('error', 'Choose a campus of this institution.'); end if;
  else
    v_t := case when btrim(p_target) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then btrim(p_target)::uuid end;
    if v_t is null or v_t not in (select core.account_orgs(v_acc, p_for)) then return jsonb_build_object('error', 'Choose an organisation of this institution.'); end if;
  end if;
  if exists (select 1 from core.group_member_link l where l.group_id = g.id and l.product = p_for and l.member_org_id <> p_member
               and (l.target_org = v_t or l.target_school = v_s)) then
    return jsonb_build_object('error', 'That one is already linked to another campus of this group.'); end if;
  insert into core.group_member_link (group_id, member_org_id, product, target_org, target_school)
  values (g.id, p_member, p_for, v_t, v_s)
  on conflict (group_id, member_org_id, product) do update
    set target_org = excluded.target_org, target_school = excluded.target_school, set_by = auth.uid(), set_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.group_role_set(p_product text, p_org uuid, p_group bigint, p_email text, p_role text default 'viewer') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; g fin.entity_group; v_user uuid;
begin
  if p_product not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Give Finance group access in Finance.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  select * into g from fin.entity_group where id = p_group;
  if not found or not core._group_heads(p_group, p_product, v_org) then return jsonb_build_object('error', 'Only an admin of the head office can change this group.'); end if;
  if p_role not in ('head', 'viewer') then return jsonb_build_object('error', 'Unknown group role.'); end if;
  select id into v_user from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then return jsonb_build_object('error', 'That person has no account yet.'); end if;
  perform set_config('fin.wok', g.org_id::text, true);
  insert into fin.group_role (org_id, group_id, user_id, role) values (g.org_id, g.id, v_user, p_role)
  on conflict (group_id, user_id) do update set role = excluded.role;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.group_role_remove(p_product text, p_org uuid, p_group bigint, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; g fin.entity_group;
begin
  if p_product not in ('hr', 'desk', 'ops') then return jsonb_build_object('error', 'Change Finance group access in Finance.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  select * into g from fin.entity_group where id = p_group;
  if not found or not core._group_heads(p_group, p_product, v_org) then return jsonb_build_object('error', 'Only an admin of the head office can change this group.'); end if;
  if exists (select 1 from fin.group_role where group_id = g.id and user_id = p_user and role = 'head')
     and (select count(*) from fin.group_role where group_id = g.id and role = 'head') <= 1 then
    return jsonb_build_object('error', 'A group needs at least one group head.'); end if;
  perform set_config('fin.wok', g.org_id::text, true);
  delete from fin.group_role where group_id = g.id and user_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function core._group_member_gone(), core._group_admin_org(text, uuid), core._group_heads(bigint, text, uuid)
  from public, anon, authenticated;
grant execute on function core._group_admin_org(text, uuid), core._group_heads(bigint, text, uuid) to service_role;
revoke all on function public.group_settings(text, uuid, bigint), public.group_new(text, uuid, text),
  public.group_member_add(text, uuid, bigint, uuid, text), public.group_member_remove(text, uuid, bigint, uuid),
  public.group_link_set(text, uuid, bigint, uuid, text, text), public.group_role_set(text, uuid, bigint, text, text),
  public.group_role_remove(text, uuid, bigint, uuid) from public, anon;
grant execute on function public.group_settings(text, uuid, bigint), public.group_new(text, uuid, text),
  public.group_member_add(text, uuid, bigint, uuid, text), public.group_member_remove(text, uuid, bigint, uuid),
  public.group_link_set(text, uuid, bigint, uuid, text, text), public.group_role_set(text, uuid, bigint, text, text),
  public.group_role_remove(text, uuid, bigint, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
