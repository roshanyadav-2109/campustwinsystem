-- 0877 Eternity HR: group view for the head office (read only, figures only).
--
-- The group is Finance's trust group (0335); campuses map to HR organisations through core.group_product_orgs (0876).
-- Who may look (the same two ways Finance allows, 0335 fin._group_access):
--   * a person given a group role in Finance (fin.group_role) who also works in HR at one of the group's HR
--     organisations (HR head or executive, payroll, or owner), or
--   * a person who is HR head or executive (or owner) in every campus HR organisation of the group.
-- What they see, per campus and in total: headcount by employment type and staff category, joiners and leavers this
-- month, people on approved leave today, and this month's payroll (runs by stage, employees, gross, net).
-- Set-based: one pass per table over the group's organisations.
begin;

create or replace function hr._group_access(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  with c as (select x.org_id, x.head_office from core.group_product_orgs(p_group, 'hr') x where x.org_id is not null)
  select auth.uid() is not null and not app.second_step_pending() and exists (select 1 from c) and (
    (exists (select 1 from fin.group_role r where r.group_id = p_group and r.user_id = auth.uid())
     and exists (select 1 from c where hr.has_role(c.org_id, 'hr_exec') or hr.has_role(c.org_id, 'payroll') or hr.has_role(c.org_id, 'owner')))
    or (exists (select 1 from c where not c.head_office)
        and not exists (select 1 from c where not c.head_office and not (hr.has_role(c.org_id, 'hr_exec') or hr.has_role(c.org_id, 'owner')))))
$$;

-- Groups this person may open from the HR organisation they are in (empty for almost everyone: no group in the
-- account and no group role means nothing else is checked).
create or replace function hr.group_mine(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with acc as (select o.account_id from core.organisation o where o.id = p_org),
  cand as (
    select r.group_id id from fin.group_role r where r.user_id = auth.uid()
    union
    select m.group_id from fin.entity_group_member m join core.organisation mo on mo.id = m.member_org_id
     where mo.account_id = (select account_id from acc) and (hr.has_role(p_org, 'hr_exec') or hr.has_role(p_org, 'owner'))
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name) order by g.name), '[]'::jsonb)
  from fin.entity_group g join core.organisation o on o.id = g.org_id
  where g.id in (select id from cand) and auth.uid() is not null and hr._group_access(g.id)
$$;

-- The figures (no caller check: only hr.group_overview calls it). p_mine = organisations the caller may open.
create or replace function hr._group_data(p_group bigint, p_mine uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with km as (
    select x.t, date_trunc('month', x.t)::date m, (date_trunc('month', x.t) + interval '1 month - 1 day')::date me
    from (select (now() at time zone 'Asia/Kolkata')::date t) x),
  c as (select * from core.group_product_orgs(p_group, 'hr')),
  ids as (select c.org_id id from c where c.org_id is not null),
  emp as (
    select e.org_id,
      count(*) filter (where e.status <> 'left') headcount,
      count(*) filter (where e.status = 'on_notice') on_notice,
      count(*) filter (where e.date_of_joining between km.m and km.me) joiners,
      count(*) filter (where e.date_of_leaving between km.m and km.me) leavers
    from hr.employee e cross join km
    where e.org_id in (select id from ids)
    group by e.org_id),
  typ as (
    select x.org_id, jsonb_object_agg(x.k, x.n) j from (
      select e.org_id, e.employment_type k, count(*) n from hr.employee e
       where e.org_id in (select id from ids) and e.status <> 'left' group by 1, 2) x
    group by x.org_id),
  cat as (
    select x.org_id, jsonb_object_agg(x.k, x.n) j from (
      select e.org_id, coalesce(e.staff_category, 'not_set') k, count(*) n from hr.employee e
       where e.org_id in (select id from ids) and e.status <> 'left' group by 1, 2) x
    group by x.org_id),
  lv as (
    select l.org_id, count(distinct l.employee_id) n
    from hr.leave_request l cross join km
    where l.org_id in (select id from ids) and l.status = 'approved' and l.from_date <= km.t and l.to_date >= km.t
    group by l.org_id),
  pr as (
    select p.org_id, count(*) runs,
      count(*) filter (where p.status = 'draft') draft,
      count(*) filter (where p.status in ('calculated', 'submitted')) in_progress,
      count(*) filter (where p.status = 'approved') approved,
      count(*) filter (where p.status = 'paid') paid,
      coalesce(sum(p.employee_count), 0) employees, coalesce(sum(p.total_gross), 0) gross, coalesce(sum(p.total_net), 0) net
    from hr.payroll_run p cross join km
    where p.org_id in (select id from ids) and p.month = km.m and p.status <> 'reversed' and not coalesce(p.projected, false)
    group by p.org_id)
  select jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name)
                from fin.entity_group g join core.organisation o on o.id = g.org_id where g.id = p_group),
    'today', (select t from km), 'month', (select m from km),
    'campuses', coalesce((select jsonb_agg(jsonb_build_object(
        'member_org', c.member_org, 'label', coalesce(c.label, c.name), 'name', c.name, 'head_office', c.head_office,
        'org_id', c.org_id, 'can_open', coalesce(c.org_id = any(p_mine), false),
        'headcount', coalesce(emp.headcount, 0), 'on_notice', coalesce(emp.on_notice, 0),
        'joiners', coalesce(emp.joiners, 0), 'leavers', coalesce(emp.leavers, 0), 'on_leave_today', coalesce(lv.n, 0),
        'by_type', coalesce(typ.j, '{}'::jsonb), 'by_category', coalesce(cat.j, '{}'::jsonb),
        'payroll', case when pr.org_id is null then null else jsonb_build_object(
          'runs', pr.runs, 'draft', pr.draft, 'in_progress', pr.in_progress, 'approved', pr.approved, 'paid', pr.paid,
          'employees', pr.employees, 'gross', pr.gross, 'net', pr.net) end)
      order by c.head_office desc, coalesce(c.label, c.name))
      from c
      left join emp on emp.org_id = c.org_id left join typ on typ.org_id = c.org_id left join cat on cat.org_id = c.org_id
      left join lv on lv.org_id = c.org_id left join pr on pr.org_id = c.org_id), '[]'::jsonb))
$$;

-- What the screen calls: null when the person may not see the group.
create or replace function hr.group_overview(p_group bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when hr._group_access(p_group)
    then hr._group_data(p_group, coalesce((select array_agg(x) from hr.my_orgs() x), '{}')) end
$$;

revoke all on function hr._group_access(bigint), hr._group_data(bigint, uuid[]), hr.group_mine(uuid), hr.group_overview(bigint)
  from public, anon, authenticated;
grant execute on function hr.group_mine(uuid), hr.group_overview(bigint) to authenticated;
grant execute on function hr._group_access(bigint), hr._group_data(bigint, uuid[]), hr.group_mine(uuid), hr.group_overview(bigint) to service_role;

commit;
