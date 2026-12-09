-- 0898 Eternity Alumni and Eternity Placement: group view for the head office (read only, figures only; owner, 9 Dec).
--
-- The group is Finance's trust group (0335), as for HR, Desk and Operations (0877-0879). Each member campus maps to its
-- Alumni / Placement organisation only through the saved campus list (core.campus_link, 0881, confirmed rows). A group
-- member that is no campus (a trust office) has no Alumni or Placement link: it is left out unless it is a campus.
-- core.group_product_orgs (0876/0881) is left alone; core.group_campus_orgs below is the same idea for these two products.
-- Who may look (the same two ways as HR, 0877):
--   * a person given a group role (fin.group_role) who also has an office role in one of the group's organisations of
--     that product, or
--   * an Alumni office admin (Placement: TPO head) in every linked campus organisation of the group.
-- The menu question (group_mine) takes no organisation, so the screen asks it together with its first two calls.
-- Alumni per campus: verified alumni, waiting for verification, active (event, mentoring, giving or job inside the office's
--   engagement window, alum._engagement), events held this financial year, giving this financial year (amount, gifts,
--   donors) and approved jobs posted this financial year. Financial year starts 1 April (India time).
-- Placement per campus, this season's graduating batch (as plc.mgmt_summary, 0600: graduating by next June): students,
--   eligible (active or placed), registered for at least one job, placed and placement % (the office's own formula),
--   offers, median and highest accepted package, companies that made offers.
-- Self-test: scripts/test-0898.sql. Idempotent.
begin;

-- Group members (and the head office) with their Alumni / Placement organisation from the saved campus list.
create or replace function core.group_campus_orgs(p_group bigint, p_product text)
returns table (member_org uuid, label text, name text, head_office boolean, org_id uuid)
language sql stable security definer set search_path = '' as $$
  with g as (select eg.id, eg.org_id from fin.entity_group eg where eg.id = p_group and p_product in ('alumni', 'placement')),
  m as (
    select mm.member_org_id mid, mm.label, false ho from fin.entity_group_member mm join g on g.id = mm.group_id
    union all
    select g.org_id, null::text, true from g
     where not exists (select 1 from fin.entity_group_member x where x.group_id = g.id and x.member_org_id = g.org_id)
  ),
  mc as (select m.*, o.name, o.account_id acc, core._member_campus(m.mid) campus from m join core.organisation o on o.id = m.mid),
  t as (select mc.*, case when mc.campus is not null then core.campus_org_pref(mc.acc, p_product, mc.campus) end tor from mc)
  select t.mid, t.label, t.name, t.ho, po.id
  from t
  left join core.organisation po on po.id = t.tor and po.status = 'active'
        and exists (select 1 from core.subscription s where s.org_id = po.id and s.product_code = p_product and s.status in ('trial', 'active', 'past_due'))
  where not t.ho or t.campus is not null
  order by t.ho desc, coalesce(t.label, t.name)
$$;

-- Candidate groups for the menu: groups the person has a role in, and groups with a campus in an account where the
-- person belongs to an organisation. The access check decides.
create or replace function core._group_candidates() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select r.group_id from fin.group_role r where r.user_id = auth.uid()
  union
  select m.group_id from fin.entity_group_member m join core.organisation mo on mo.id = m.member_org_id
   where mo.account_id in (select o.account_id from core.membership ms join core.organisation o on o.id = ms.org_id
                            where ms.user_id = auth.uid() and ms.status = 'active' and o.account_id is not null)
$$;

-- ------------------------------------------------------------ Alumni
create or replace function alum._group_access(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  with c as (select x.org_id from core.group_campus_orgs(p_group, 'alumni') x where x.org_id is not null)
  select auth.uid() is not null and not app.second_step_pending() and exists (select 1 from c) and (
    (exists (select 1 from fin.group_role r where r.group_id = p_group and r.user_id = auth.uid())
     and exists (select 1 from c where alum.has_role(c.org_id, 'viewer')))
    or not exists (select 1 from c where not alum.has_role(c.org_id, 'office_admin')))
$$;

create or replace function alum.group_mine() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name) order by g.name), '[]'::jsonb)
  from fin.entity_group g join core.organisation o on o.id = g.org_id
  where auth.uid() is not null and g.id in (select core._group_candidates()) and alum._group_access(g.id)
$$;

create or replace function alum._group_data(p_group bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with k as (
    select x.fy, make_date(x.fy, 4, 1) f0, make_date(x.fy + 1, 4, 1) f1,
           (make_date(x.fy, 4, 1)::timestamp at time zone 'Asia/Kolkata') t0, (make_date(x.fy + 1, 4, 1)::timestamp at time zone 'Asia/Kolkata') t1
    from (select case when extract(month from d) >= 4 then extract(year from d)::int else extract(year from d)::int - 1 end fy
            from (select (now() at time zone 'Asia/Kolkata')::date d) z) x),
  c as (select * from core.group_campus_orgs(p_group, 'alumni')),
  ids as (select c.org_id id from c where c.org_id is not null),
  mem as (
    select m.org_id, count(*) filter (where m.status = 'verified' and m.kind = 'alumnus') verified,
           count(*) filter (where m.status = 'pending') pending
    from alum.member m where m.org_id in (select id from ids) and m.merged_into is null and m.erased_at is null group by 1),
  act as (
    select i.id org_id, count(*) filter (where e.events + e.mentoring + e.donations + e.jobs > 0) active
    from ids i cross join lateral alum._engagement(i.id) e group by 1),
  ev as (
    select e.org_id, count(*) n from alum.event e cross join k
    where e.org_id in (select id from ids) and e.status = 'published' and e.starts_at >= k.t0 and e.starts_at < k.t1 group by 1),
  dn as (
    select d.org_id, coalesce(sum(d.amount), 0) amount, count(*) gifts,
           count(distinct coalesce(d.member_id::text, lower(d.donor_email), lower(d.donor_name))) donors
    from alum.donation d cross join k
    where d.org_id in (select id from ids) and d.status = 'recorded' and not d.is_test and d.donated_on >= k.f0 and d.donated_on < k.f1 group by 1),
  jb as (
    select j.org_id, count(*) n from alum.job j cross join k
    where j.org_id in (select id from ids) and j.moderation = 'approved' and j.created_at >= k.t0 and j.created_at < k.t1 group by 1)
  select jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name)
                from fin.entity_group g join core.organisation o on o.id = g.org_id where g.id = p_group),
    'fy_start', (select f0 from k),
    'campuses', coalesce((select jsonb_agg(jsonb_build_object(
        'member_org', c.member_org, 'label', coalesce(c.label, c.name), 'name', c.name, 'head_office', c.head_office,
        'org_id', c.org_id, 'can_open', c.org_id is not null and alum.role(c.org_id) is not null,
        'verified', coalesce(mem.verified, 0), 'pending', coalesce(mem.pending, 0), 'active', coalesce(act.active, 0),
        'events', coalesce(ev.n, 0), 'giving', coalesce(dn.amount, 0), 'gifts', coalesce(dn.gifts, 0), 'donors', coalesce(dn.donors, 0),
        'jobs', coalesce(jb.n, 0))
      order by c.head_office desc, coalesce(c.label, c.name))
      from c
      left join mem on mem.org_id = c.org_id left join act on act.org_id = c.org_id left join ev on ev.org_id = c.org_id
      left join dn on dn.org_id = c.org_id left join jb on jb.org_id = c.org_id), '[]'::jsonb))
$$;

create or replace function alum.group_overview(p_group bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when alum._group_access(p_group) then alum._group_data(p_group) end
$$;

-- ------------------------------------------------------------ Placement
create or replace function plc._group_access(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  with c as (select x.org_id from core.group_campus_orgs(p_group, 'placement') x where x.org_id is not null)
  select auth.uid() is not null and not app.second_step_pending() and exists (select 1 from c) and (
    (exists (select 1 from fin.group_role r where r.group_id = p_group and r.user_id = auth.uid())
     and exists (select 1 from c where plc.has_role(c.org_id, 'viewer')))
    or not exists (select 1 from c where not plc.has_role(c.org_id, 'tpo_head')))
$$;

create or replace function plc.group_mine() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name) order by g.name), '[]'::jsonb)
  from fin.entity_group g join core.organisation o on o.id = g.org_id
  where auth.uid() is not null and g.id in (select core._group_candidates()) and plc._group_access(g.id)
$$;

create or replace function plc._group_data(p_group bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with k as (
    select extract(year from d)::int + case when extract(month from d) >= 7 then 1 else 0 end b
    from (select (now() at time zone 'Asia/Kolkata')::date d) z),
  c as (select * from core.group_campus_orgs(p_group, 'placement')),
  ids as (select c.org_id id from c where c.org_id is not null),
  st as (
    select s.id, s.org_id, s.status from plc.student s cross join k
    where s.org_id in (select id from ids) and s.batch_year = k.b and s.erased_at is null),
  o as (
    select x.student_id, count(*) filter (where x.status not in ('revoked', 'expired')) offers,
           count(*) filter (where x.status in ('accepted', 'joined') and x.kind in ('offer', 'ppo')) accepted,
           max(x.ctc_total) filter (where x.status in ('accepted', 'joined') and x.kind in ('offer', 'ppo')) best
    from plc.offer x join st on st.id = x.student_id
    where x.org_id in (select id from ids) and x.kind <> 'internship' group by 1),
  ap as (
    select distinct a.student_id from plc.application a join st on st.id = a.student_id
    where a.org_id in (select id from ids) and a.status <> 'withdrawn'),
  so as (
    select st.org_id, st.status, coalesce(o.offers, 0) offers, ap.student_id is not null registered,
           coalesce(o.accepted, 0) > 0 or coalesce(oc.kind = 'placed', false) placed,
           coalesce(oc.kind = 'higher_studies', false) and coalesce(o.accepted, 0) = 0 higher,
           coalesce(o.best, case when oc.kind = 'placed' then oc.package_inr end) best
    from st left join o on o.student_id = st.id left join ap on ap.student_id = st.id
    left join plc.outcome oc on oc.org_id = st.org_id and oc.student_id = st.id),
  per as (
    select so.org_id, count(*) n, count(*) filter (where so.status in ('active', 'placed')) eligible,
           count(*) filter (where registered) registered, count(*) filter (where placed) placed,
           count(*) filter (where higher) higher, count(*) filter (where so.status = 'opted_out' and not placed and not higher) opted,
           sum(offers) offers,
           percentile_cont(0.5) within group (order by best) filter (where placed and best is not null) median_ctc,
           max(best) filter (where placed) highest_ctc
    from so group by 1),
  den as (
    select per.*, round(100.0 * per.placed / nullif(per.n - case when (cf.c).subtract_higher_studies then per.higher else 0 end
                                                       - case when (cf.c).exclude_opted_out then per.opted else 0 end, 0), 1) pct
    from per cross join lateral (select plc._d_cfg(per.org_id) c) cf),
  co as (
    select x.org_id, count(distinct x.company_id) n from plc.offer x join st on st.id = x.student_id
    where x.org_id in (select id from ids) and x.kind <> 'internship' and x.status not in ('revoked', 'expired') and x.company_id is not null
    group by 1),
  pool as (select so.best from so where so.placed and so.best is not null)
  select jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name)
                from fin.entity_group g join core.organisation o on o.id = g.org_id where g.id = p_group),
    'batch', (select b from k),
    'total', jsonb_build_object('median_ctc', (select percentile_cont(0.5) within group (order by best) from pool),
                                'highest_ctc', (select max(best) from pool),
                                'companies', (select count(distinct x.company_id) from plc.offer x join st on st.id = x.student_id
                                               where x.org_id in (select id from ids) and x.kind <> 'internship'
                                                 and x.status not in ('revoked', 'expired') and x.company_id is not null)),
    'campuses', coalesce((select jsonb_agg(jsonb_build_object(
        'member_org', c.member_org, 'label', coalesce(c.label, c.name), 'name', c.name, 'head_office', c.head_office,
        'org_id', c.org_id, 'can_open', c.org_id is not null and plc.has_role(c.org_id, 'viewer'),
        'students', coalesce(den.n, 0), 'eligible', coalesce(den.eligible, 0), 'registered', coalesce(den.registered, 0),
        'placed', coalesce(den.placed, 0), 'placed_pct', den.pct, 'offers', coalesce(den.offers, 0),
        'median_ctc', den.median_ctc, 'highest_ctc', den.highest_ctc, 'companies', coalesce(co.n, 0))
      order by c.head_office desc, coalesce(c.label, c.name))
      from c left join den on den.org_id = c.org_id left join co on co.org_id = c.org_id), '[]'::jsonb))
$$;

create or replace function plc.group_overview(p_group bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when plc._group_access(p_group) then plc._group_data(p_group) end
$$;

revoke all on function core.group_campus_orgs(bigint, text), core._group_candidates(),
  alum._group_access(bigint), alum._group_data(bigint), alum.group_mine(), alum.group_overview(bigint),
  plc._group_access(bigint), plc._group_data(bigint), plc.group_mine(), plc.group_overview(bigint)
  from public, anon, authenticated;
grant execute on function alum.group_mine(), alum.group_overview(bigint), plc.group_mine(), plc.group_overview(bigint) to authenticated;
grant execute on function core.group_campus_orgs(bigint, text), core._group_candidates(),
  alum._group_access(bigint), alum._group_data(bigint), alum.group_mine(), alum.group_overview(bigint),
  plc._group_access(bigint), plc._group_data(bigint), plc.group_mine(), plc.group_overview(bigint) to service_role;

notify pgrst, 'reload schema';
commit;
