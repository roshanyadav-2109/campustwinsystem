-- 0881 Campus links: one list per institution account, saved by ID; no name matching anywhere (owner, 9 Dec).
--
-- core.campus_link   each CampusTwin campus (public.school; university campuses one by one) -> its HR, Desk, Alumni and
--                    Placement organisation, chosen from a list and saved by a person (confirmed). A row that is not
--                    confirmed is only a suggestion on the screen and is never used.
--   Finance keeps its own saved routes (core.link_fin_route 'school:<id>', 0580: Finance head of the books decides); the
--   Campus links screen shows and sets those same rows, so there is one place per campus and product.
--   Operations runs on the campus itself: nothing to link.
-- Everything that used names now reads only saved links:
--   core.campus_org_pref (0872)  campus -> product organisation: the confirmed link (Finance: its route), else null
--   core.org_campus (0872)       product organisation -> campus: a confirmed link, a Finance route of one campus, or the
--                                CampusTwin organisation of exactly one campus (same record, by ID); else null
--   product switcher             another campus's organisation is hidden only when it is linked to that other campus
--                                (public.link_switcher now passes the organisation id; core.link_switch_keep is dropped)
--   core.group_product_orgs      a group member that is a campus uses the campus list; a member that is not a campus
--                                (a trust head office) keeps its group link (0880). 0880 rows for campuses move here.
--   public.group_settings        no name suggestions; campus members show the campus list (read only there)
-- Unlinked: routing falls back to the account's default (oldest organisation), never to a name guess.
-- Today's name matches are kept as suggestions (not confirmed), so the admins can confirm them with one pick.
-- Self-test: scripts/test-0881.sql. Idempotent.
begin;

create table if not exists core.campus_link (
  account_id uuid not null references core.institution_account(id) on delete cascade,
  school_id  bigint not null references public.school(id) on delete cascade,
  product    text not null check (product in ('hr', 'desk', 'alumni', 'placement')),
  target_org uuid not null references core.organisation(id) on delete cascade,
  confirmed  boolean not null default false,
  set_by     uuid default auth.uid(),
  set_at     timestamptz not null default now(),
  primary key (school_id, product)
);
create unique index if not exists campus_link_target on core.campus_link (product, target_org) where confirmed;
create index if not exists campus_link_org on core.campus_link (target_org) where confirmed;
alter table core.campus_link enable row level security;
revoke all on core.campus_link from public, anon, authenticated;
grant all on core.campus_link to service_role;

-- today's matches (the same organisation, else the same name) become suggestions, once
insert into core.campus_link (account_id, school_id, product, target_org, confirmed, set_by)
select z.acc, z.sid, z.p, z.t, false, null from (
  select o.account_id acc, s.id sid, p.p,
    coalesce(
      (select x from core.account_orgs(o.account_id, p.p) x where x = s.org_id
         and not exists (select 1 from public.school s2 where s2.org_id = s.org_id and s2.id <> s.id and coalesce(s2.status, 'active') <> 'deleted')),
      (select x.id from core.organisation x where x.id in (select core.account_orgs(o.account_id, p.p))
         and lower(btrim(x.name)) = lower(btrim(s.name)) order by x.created_at, x.id limit 1)) t
  from public.school s join core.organisation o on o.id = s.org_id
  cross join (values ('hr'), ('desk'), ('alumni'), ('placement')) p(p)
  where o.account_id is not null and coalesce(s.status, 'active') <> 'deleted') z
where z.t is not null
on conflict do nothing;

-- ------------------------------------------------------------ campus <-> organisation, saved links only
create or replace function core.campus_org_pref(p_account uuid, p_product text, p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when p_product = 'finance' then
      (select r.org_id from core.link_fin_route r
        where r.account_id = p_account and r.source_ref = 'school:' || p_school
          and r.org_id in (select core.account_orgs(p_account, 'finance')))
    else
      (select l.target_org from core.campus_link l
        where l.school_id = p_school and l.product = p_product and l.confirmed and l.account_id = p_account
          and l.target_org in (select core.account_orgs(p_account, p_product)))
    end
  where p_school is not null and p_school in (select core.account_schools(p_account))
$$;

create or replace function core.org_campus(p_account uuid, p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select x.id from (
    select (select l.school_id from core.campus_link l where l.target_org = p_org and l.confirmed and l.account_id = p_account limit 1) id, 1 k
    union all
    select (select case when count(*) = 1 then min(substr(r.source_ref, 8)::bigint) end
              from core.link_fin_route r where r.account_id = p_account and r.org_id = p_org and r.source_ref like 'school:%'), 2
    union all
    select (select case when count(*) = 1 then min(s.id) end
              from public.school s where s.org_id = p_org and coalesce(s.status, 'active') <> 'deleted'), 3
  ) x
  where x.id is not null and x.id in (select core.account_schools(p_account))
  order by x.k limit 1
$$;

-- switcher: an organisation linked to another campus than the one being worked in is not offered
create or replace function core.link_switch_keep_org(p_account uuid, p_product text, p_org uuid, p_item_product text, p_item_org text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_cur bigint; v_item bigint;
begin
  if p_item_product in ('campustwin', 'ops') then return true; end if;
  if coalesce(p_item_org, '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return true; end if;
  v_cur := core.link_cur_campus(p_account, p_product, p_org);
  if v_cur is null then return true; end if;
  v_item := core.org_campus(p_account, p_item_org::uuid);
  return v_item is null or v_item = v_cur;
end $$;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $p$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $p$;
select pg_temp._patch('public.link_switcher(text, uuid)',
  'core.link_switch_keep(v_acc, p_product, p_org, x.product, x.place)',
  'core.link_switch_keep_org(v_acc, p_product, p_org, x.product, x.org)');
drop function if exists core.link_switch_keep(uuid, text, uuid, text, text);

revoke all on function core.campus_org_pref(uuid, text, bigint), core.org_campus(uuid, uuid),
  core.link_switch_keep_org(uuid, text, uuid, text, text) from public, anon, authenticated;
grant execute on function core.campus_org_pref(uuid, text, bigint), core.org_campus(uuid, uuid),
  core.link_switch_keep_org(uuid, text, uuid, text, text) to service_role;

-- ------------------------------------------------------------ groups read the campus list
-- the campus of a group member (null for a member that is no campus, such as a trust office)
create or replace function core._member_campus(p_member uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select core.org_campus(o.account_id, o.id) from core.organisation o where o.id = p_member and o.account_id is not null
$$;
revoke all on function core._member_campus(uuid) from public, anon, authenticated;
grant execute on function core._member_campus(uuid) to service_role;

create or replace function core.group_product_orgs(p_group bigint, p_product text)
returns table (member_org uuid, label text, name text, head_office boolean, org_id uuid, school_id bigint, school_slug text)
language sql stable security definer set search_path = '' as $$
  with g as (select eg.id, eg.org_id from fin.entity_group eg where eg.id = p_group),
  m as (
    select mm.member_org_id mid, mm.label, false ho from fin.entity_group_member mm join g on g.id = mm.group_id
    union all
    select g.org_id, null::text, true from g
     where not exists (select 1 from fin.entity_group_member x where x.group_id = g.id and x.member_org_id = g.org_id)
  ),
  mc as (select m.*, o.name, o.account_id acc, core._member_campus(m.mid) campus from m join core.organisation o on o.id = m.mid),
  t as (
    select mc.*,
      case when p_product in ('hr', 'desk') then
             case when mc.campus is not null then core.campus_org_pref(mc.acc, p_product, mc.campus)
                  else (select l.target_org from core.group_member_link l where l.group_id = p_group and l.member_org_id = mc.mid and l.product = p_product) end
      end tor,
      case when p_product = 'ops' then
             coalesce(mc.campus, (select l.target_school from core.group_member_link l where l.group_id = p_group and l.member_org_id = mc.mid and l.product = 'ops'))
      end tsc
    from mc)
  select t.mid, t.label, t.name, t.ho, po.id, ps.id, ps.slug
  from t
  left join core.organisation po on po.id = t.tor and po.status = 'active'
        and exists (select 1 from core.subscription s where s.org_id = po.id and s.product_code = p_product and s.status in ('trial', 'active', 'past_due'))
  left join public.school ps on ps.id = t.tsc and coalesce(ps.status, 'active') <> 'deleted'
  order by t.ho desc, coalesce(t.label, t.name)
$$;

-- 0880 group links of members that are campuses move to the campus list (only where the campus has no saved link yet)
insert into core.campus_link (account_id, school_id, product, target_org, confirmed, set_by, set_at)
select o.account_id, c.campus, l.product, l.target_org, true, l.set_by, l.set_at
  from core.group_member_link l join core.organisation o on o.id = l.member_org_id
  cross join lateral (select core._member_campus(l.member_org_id) campus) c
 where l.product in ('hr', 'desk') and c.campus is not null
   and not exists (select 1 from core.campus_link x where x.product = l.product and x.target_org = l.target_org and x.confirmed)
on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, set_by = excluded.set_by, set_at = excluded.set_at
  where not core.campus_link.confirmed;
delete from core.group_member_link l where core._member_campus(l.member_org_id) is not null;

-- group settings: no suggestions; a campus member shows the campus list's link (changed on the Campus links screen)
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
    hro as (select x.id, x.name from core.organisation x where x.id in (select core.account_orgs(v_acc, 'hr'))),
    dko as (select x.id, x.name from core.organisation x where x.id in (select core.account_orgs(v_acc, 'desk'))),
    sch as (select s.id, s.name from public.school s where s.id in (select core.account_schools(v_acc))),
    m as (
      select mm.member_org_id mid, mm.label, false ho from fin.entity_group_member mm where mm.group_id = v_g
      union all
      select g.org_id, null::text, true from g
       where not exists (select 1 from fin.entity_group_member x where x.group_id = v_g and x.member_org_id = g.org_id)),
    mo as (select m.*, o.name, core._member_campus(m.mid) campus from m join core.organisation o on o.id = m.mid),
    rows as (
      select mo.mid, mo.label, mo.ho, mo.name, mo.campus,
        jsonb_build_object(
          'hr', jsonb_build_object('from_campus', mo.campus is not null, 'suggest', null, 'saved',
                  case when mo.campus is not null then core.campus_org_pref(v_acc, 'hr', mo.campus) else lh.target_org end),
          'desk', jsonb_build_object('from_campus', mo.campus is not null, 'suggest', null, 'saved',
                  case when mo.campus is not null then core.campus_org_pref(v_acc, 'desk', mo.campus) else ld.target_org end),
          'ops', jsonb_build_object('from_campus', mo.campus is not null, 'suggest', null, 'saved', coalesce(mo.campus, lo.target_school))) links
      from mo
      left join core.group_member_link lh on lh.group_id = v_g and lh.member_org_id = mo.mid and lh.product = 'hr'
      left join core.group_member_link ld on ld.group_id = v_g and ld.member_org_id = mo.mid and ld.product = 'desk'
      left join core.group_member_link lo on lo.group_id = v_g and lo.member_org_id = mo.mid and lo.product = 'ops')
    select jsonb_build_object(
      'id', g.id, 'name', g.name, 'owner_org', g.org_id,
      'members', coalesce((select jsonb_agg(jsonb_build_object('org', r.mid, 'name', r.name, 'label', r.label, 'head_office', r.ho,
                                              'campus', (select s.name from sch s where s.id = r.campus), 'links', r.links)
                                            order by r.ho desc, coalesce(r.label, r.name)) from rows r), '[]'::jsonb),
      'choices', jsonb_build_object(
        'hr', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name) order by h.name) from hro h), '[]'::jsonb),
        'desk', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.name) order by h.name) from dko h), '[]'::jsonb),
        'ops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name) from sch s), '[]'::jsonb)),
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

-- a campus member is linked on the Campus links screen, not per group
select pg_temp._patch('public.group_link_set(text, uuid, bigint, uuid, text, text)',
  E'  if coalesce(btrim(p_target), '''') = '''' then',
  E'  if core._member_campus(p_member) is not null then\n    return jsonb_build_object(''error'', ''This campus is linked on the Campus links screen.'');\n  end if;\n  if coalesce(btrim(p_target), '''') = '''' then');

-- ------------------------------------------------------------ the Campus links screen
create or replace function public.campus_links(p_product text, p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_acc uuid;
begin
  if p_product not in ('hr', 'desk', 'ops', 'finance') then return null; end if;
  v_org := core._group_admin_org(p_product, p_org);
  if v_org is null then return null; end if;
  select o.account_id into v_acc from core.organisation o where o.id = v_org;
  if v_acc is null then return jsonb_build_object('org_name', (select o.name from core.organisation o where o.id = v_org), 'campuses', '[]'::jsonb); end if;
  return (
    with sch as (select s.id, s.name, s.university_id from public.school s where s.id in (select core.account_schools(v_acc))),
    ch as (select p.p, x.id, x.name from (values ('hr'), ('desk'), ('alumni'), ('placement'), ('finance')) p(p)
             cross join lateral (select o.id, o.name from core.organisation o where o.id in (select core.account_orgs(v_acc, p.p))) x)
    select jsonb_build_object(
      'org_name', (select o.name from core.organisation o where o.id = v_org),
      'universities', coalesce((select jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) order by u.name)
                                  from public.university u where u.id in (select university_id from sch)), '[]'::jsonb),
      'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'university_id', s.university_id,
          'links', (select jsonb_object_agg(p.p, jsonb_build_object(
                      'saved', case when p.p = 'finance' then core.campus_org_pref(v_acc, 'finance', s.id)
                                    else (select l.target_org from core.campus_link l where l.school_id = s.id and l.product = p.p and l.confirmed) end,
                      'suggest', case when p.p = 'finance' then null
                                      else (select l.target_org from core.campus_link l where l.school_id = s.id and l.product = p.p and not l.confirmed) end))
                    from (values ('hr'), ('desk'), ('alumni'), ('placement'), ('finance')) p(p)))
        order by s.university_id nulls first, s.name) from sch s), '[]'::jsonb),
      'choices', (select jsonb_object_agg(p.p, coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name) from ch c where c.p = p.p), '[]'::jsonb))
                    from (values ('hr'), ('desk'), ('alumni'), ('placement'), ('finance')) p(p)))
  );
end $$;

-- p_target: the organisation id; empty clears the link (and any suggestion). Finance: the same rules as Finance > Linked postings.
create or replace function public.campus_link_set(p_product text, p_org uuid, p_school bigint, p_for text, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_acc uuid; v_t uuid; v_prev uuid; v_msg text; v_other text;
begin
  if p_product not in ('hr', 'desk', 'ops', 'finance') or p_for not in ('hr', 'desk', 'alumni', 'placement', 'finance') then
    return jsonb_build_object('error', 'Unknown product.'); end if;
  v_org := core._group_admin_org(p_product, p_org);
  if v_org is null then return jsonb_build_object('error', 'Only an admin can change campus links.'); end if;
  select o.account_id into v_acc from core.organisation o where o.id = v_org;
  if v_acc is null or p_school is null or p_school not in (select core.account_schools(v_acc)) then
    return jsonb_build_object('error', 'Choose a campus of this institution.'); end if;
  if coalesce(btrim(p_target), '') <> '' then
    v_t := case when btrim(p_target) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then btrim(p_target)::uuid end;
    if v_t is null or v_t not in (select core.account_orgs(v_acc, p_for)) then return jsonb_build_object('error', 'Choose an organisation of this institution.'); end if;
  end if;

  if p_for = 'finance' then
    if v_t is null then
      select r.org_id into v_prev from core.link_fin_route r where r.account_id = v_acc and r.source_ref = 'school:' || p_school;
      if v_prev is null then return jsonb_build_object('ok', true); end if;
      if not fin._link_manage(v_prev) then return jsonb_build_object('error', 'Only the Finance head of those books can change where this campus posts.'); end if;
      delete from core.link_fin_route r where r.account_id = v_acc and r.source_ref = 'school:' || p_school;
      return jsonb_build_object('ok', true);
    end if;
    v_msg := fin.link_route_set(v_t, 'school:' || p_school);
    return case when v_msg is null then jsonb_build_object('ok', true) else jsonb_build_object('error', v_msg) end;
  end if;

  if v_t is null then
    delete from core.campus_link where school_id = p_school and product = p_for;
    return jsonb_build_object('ok', true);
  end if;
  select s.name into v_other from core.campus_link l join public.school s on s.id = l.school_id
   where l.product = p_for and l.target_org = v_t and l.confirmed and l.school_id <> p_school;
  if v_other is not null then return jsonb_build_object('error', 'That organisation is already linked to ' || v_other || '.'); end if;
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed, set_by, set_at)
  values (v_acc, p_school, p_for, v_t, true, auth.uid(), now())
  on conflict (school_id, product) do update
    set account_id = excluded.account_id, target_org = excluded.target_org, confirmed = true, set_by = excluded.set_by, set_at = now();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.campus_links(text, uuid), public.campus_link_set(text, uuid, bigint, text, text) from public, anon;
grant execute on function public.campus_links(text, uuid), public.campus_link_set(text, uuid, bigint, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
