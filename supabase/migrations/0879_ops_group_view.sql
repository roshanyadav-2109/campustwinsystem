-- 0879 Eternity Operations: group view for the head office (read only, figures only).
--
-- The group is Finance's trust group (0335); campuses map to CampusTwin campuses (Operations runs on them) through
-- core.group_product_orgs (0876).
-- Who may look (the same two ways Finance allows, 0335 fin._group_access):
--   * a person given a group role in Finance (fin.group_role) who also works at one of the group's campuses
--     (public.ops_my_institutions), or
--   * an Operations admin or management member of the current campus who works at every campus of the group.
-- Per campus, only for the areas the campus has switched on (app.ops_modules): visitors today and still inside, gate
-- movements today (in, out, flagged), hostel beds and residents, purchase requests waiting for approval or to be
-- ordered, store items and those at or below the minimum, transport riders, routes and buses running, repairs open
-- and late. Today is India time. Set-based: one grouped pass per table over the group's campuses.
begin;

create or replace function ops._group_access(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  with c as (select x.school_id from core.group_product_orgs(p_group, 'ops') x where x.school_id is not null),
  mine as (select (x ->> 'school_id')::bigint id from jsonb_array_elements(coalesce(public.ops_my_institutions(), '[]'::jsonb)) x)
  select auth.uid() is not null and not app.second_step_pending() and exists (select 1 from c) and (
    (exists (select 1 from fin.group_role r where r.group_id = p_group and r.user_id = auth.uid())
     and exists (select 1 from c join mine on mine.id = c.school_id))
    or (public.current_school_id() in (select school_id from c)
        and (coalesce(app.ops_admin(), false) or 'management' = any(coalesce(app.ops_roles(), '{}')))
        and not exists (select 1 from c where c.school_id not in (select id from mine))))
$$;

create or replace function public.ops_group_mine() returns jsonb
language sql stable security definer set search_path = '' as $$
  with cur as (select o.account_id from public.school s join core.organisation o on o.id = s.org_id where s.id = public.current_school_id()),
  cand as (
    select r.group_id id from fin.group_role r where r.user_id = auth.uid()
    union
    select m.group_id from fin.entity_group_member m join core.organisation mo on mo.id = m.member_org_id
     where mo.account_id = (select account_id from cur)
       and (coalesce(app.ops_admin(), false) or 'management' = any(coalesce(app.ops_roles(), '{}')))
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name) order by g.name), '[]'::jsonb)
  from fin.entity_group g join core.organisation o on o.id = g.org_id
  where g.id in (select id from cand) and auth.uid() is not null and ops._group_access(g.id)
$$;

create or replace function ops._group_data(p_group bigint, p_mine bigint[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with k as (
    select (now() at time zone 'Asia/Kolkata')::date d,
           ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata' t0),
  c as (select * from core.group_product_orgs(p_group, 'ops') x where not x.head_office or x.school_id is not null),
  ids as (select c.school_id id from c where c.school_id is not null),
  md as (select s.id, app.ops_modules(s.id) m from public.school s where s.id in (select id from ids)),
  vis as (
    select v.school_id, count(*) n, count(*) filter (where v.out_at is null) inside
    from ops.visitor v cross join k where v.school_id in (select id from ids) and v.in_at >= k.t0 group by 1),
  gate as (
    select l.school_id, count(*) filter (where l.direction = 'in') gin, count(*) filter (where l.direction = 'out') gout,
           count(*) filter (where l.result = 'flagged') flagged
    from ops.gate_log l cross join k where l.school_id in (select id from ids) and l.at >= k.t0 group by 1),
  beds as (select rm.school_id, coalesce(sum(rm.beds), 0) n from ops.hostel_room rm where rm.school_id in (select id from ids) group by 1),
  res as (
    select a.school_id, count(*) n from ops.hostel_allocation a cross join k
    where a.school_id in (select id from ids) and a.from_date <= k.d and (a.to_date is null or a.to_date >= k.d) group by 1),
  pur as (
    select p.school_id, count(*) filter (where p.status = 'pending') pending, count(*) filter (where p.status = 'approved') to_order
    from ops.pur_request p where p.school_id in (select id from ids) and p.status in ('pending', 'approved') group by 1),
  inv as (
    select i.school_id, count(*) items, count(*) filter (where coalesce(i.min_stock, 0) > 0 and coalesce(i.stock, 0) <= i.min_stock) low
    from ops.inventory_item i where i.school_id in (select id from ids) and coalesce(i.active, true) group by 1),
  rid as (
    select st.school_id, count(distinct st.student_id) riders, count(distinct st.route_id) routes
    from ops.student_transport st join public.academic_year y on y.id = st.academic_year_id and y.is_current
    where st.school_id in (select id from ids) and st.is_active group by 1),
  bus as (select b.school_id, count(*) n from ops.bus_live b where b.school_id in (select id from ids) and b.is_running group by 1),
  mnt as (
    select r.school_id, count(*) open, count(*) filter (where r.sla_due_at < now()) late
    from ops.maintenance_request r where r.school_id in (select id from ids) and r.status in ('new', 'assigned', 'in_progress', 'on_hold') group by 1)
  select jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name)
                from fin.entity_group g join core.organisation o on o.id = g.org_id where g.id = p_group),
    'today', (select d from k),
    'campuses', coalesce((select jsonb_agg(jsonb_build_object(
        'member_org', c.member_org, 'label', coalesce(c.label, c.name), 'name', c.name, 'head_office', c.head_office,
        'school_id', c.school_id, 'slug', c.school_slug, 'can_open', coalesce(c.school_id = any(p_mine), false),
        'areas', coalesce((select jsonb_agg(e.key order by e.key) from jsonb_each(md.m) e where e.value = 'true'::jsonb), '[]'::jsonb),
        'visitors', case when (md.m ->> 'front_desk')::boolean or (md.m ->> 'gate')::boolean
                         then jsonb_build_object('today', coalesce(vis.n, 0), 'inside', coalesce(vis.inside, 0)) end,
        'gate', case when (md.m ->> 'gate')::boolean
                     then jsonb_build_object('in', coalesce(gate.gin, 0), 'out', coalesce(gate.gout, 0), 'flagged', coalesce(gate.flagged, 0)) end,
        'hostel', case when (md.m ->> 'hostel')::boolean
                       then jsonb_build_object('beds', coalesce(beds.n, 0), 'residents', coalesce(res.n, 0)) end,
        'purchase', case when (md.m ->> 'inventory')::boolean
                         then jsonb_build_object('pending', coalesce(pur.pending, 0), 'to_order', coalesce(pur.to_order, 0)) end,
        'store', case when (md.m ->> 'inventory')::boolean
                      then jsonb_build_object('items', coalesce(inv.items, 0), 'low', coalesce(inv.low, 0)) end,
        'transport', case when (md.m ->> 'transport')::boolean
                          then jsonb_build_object('riders', coalesce(rid.riders, 0), 'routes', coalesce(rid.routes, 0), 'running', coalesce(bus.n, 0)) end,
        'repairs', case when (md.m ->> 'facilities')::boolean
                        then jsonb_build_object('open', coalesce(mnt.open, 0), 'late', coalesce(mnt.late, 0)) end)
      order by c.head_office desc, coalesce(c.label, c.name))
      from c
      left join md on md.id = c.school_id left join vis on vis.school_id = c.school_id left join gate on gate.school_id = c.school_id
      left join beds on beds.school_id = c.school_id left join res on res.school_id = c.school_id left join pur on pur.school_id = c.school_id
      left join inv on inv.school_id = c.school_id left join rid on rid.school_id = c.school_id left join bus on bus.school_id = c.school_id
      left join mnt on mnt.school_id = c.school_id), '[]'::jsonb))
$$;

create or replace function public.ops_group_overview(p_group bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when ops._group_access(p_group)
    then ops._group_data(p_group, coalesce((select array_agg((x ->> 'school_id')::bigint)
                                             from jsonb_array_elements(coalesce(public.ops_my_institutions(), '[]'::jsonb)) x), '{}')) end
$$;

revoke all on function ops._group_access(bigint), ops._group_data(bigint, bigint[]), public.ops_group_mine(), public.ops_group_overview(bigint)
  from public, anon, authenticated;
grant execute on function public.ops_group_mine(), public.ops_group_overview(bigint) to authenticated;
grant execute on function ops._group_access(bigint), ops._group_data(bigint, bigint[]), public.ops_group_mine(), public.ops_group_overview(bigint) to service_role;

commit;
