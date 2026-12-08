-- 0876 Group views for HR, Desk and Operations, part 1: which organisation of each product is which campus of a group.
--
-- A group is the Finance trust group (0335): fin.entity_group owned by the head office's Finance organisation, its
-- campuses in fin.entity_group_member, and the people who may see group-wide figures in fin.group_role. HR, Desk and
-- Operations reuse that group and those people; nothing new to set up.
--
-- Each product keeps its own organisation per campus (0560: all of them in one institution account). The campus's
-- organisation in another product is found inside the same account:
--   HR / Desk   the same organisation if it has the product, else the account's organisation with the product and the
--               same name (trimmed, any case);
--   Operations  the CampusTwin campus (public.school) with the same name in the account, or the only campus of that
--               organisation.
-- The head office (the group's owner) is one more row with head_office = true.
-- Server only: the product functions (0877-0879) call it after checking the caller.
begin;

create index if not exists group_role_user on fin.group_role (user_id);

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
  mo as (select m.mid, m.label, m.ho, o.name, o.account_id, lower(btrim(o.name)) k from m join core.organisation o on o.id = m.mid)
  select mo.mid, mo.label, mo.name, mo.ho, po.id, ps.id, ps.slug
  from mo
  left join lateral (
    select o.id from core.organisation o
     where p_product in ('hr', 'desk') and o.account_id = mo.account_id and o.status = 'active'
       and (o.id = mo.mid or lower(btrim(o.name)) = mo.k)
       and exists (select 1 from core.subscription s where s.org_id = o.id and s.product_code = p_product and s.status in ('trial', 'active', 'past_due'))
     order by (o.id = mo.mid) desc, o.created_at, o.id
     limit 1) po on true
  left join lateral (
    select s.id, s.slug from public.school s join core.organisation so on so.id = s.org_id
     where p_product = 'ops' and so.account_id = mo.account_id and coalesce(s.status, 'active') <> 'deleted'
       and (lower(btrim(s.name)) = mo.k
            or (s.org_id = mo.mid and not exists (select 1 from public.school s2 where s2.org_id = s.org_id and s2.id <> s.id
                                                    and coalesce(s2.status, 'active') <> 'deleted')))
     order by (lower(btrim(s.name)) = mo.k) desc, s.id
     limit 1) ps on true
  order by mo.ho desc, coalesce(mo.label, mo.name)
$$;

revoke all on function core.group_product_orgs(bigint, text) from public, anon, authenticated;
grant execute on function core.group_product_orgs(bigint, text) to service_role;

commit;
