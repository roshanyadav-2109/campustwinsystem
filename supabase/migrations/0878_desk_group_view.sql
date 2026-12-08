-- 0878 Eternity Desk: group view for the head office (read only, figures only).
--
-- The group is Finance's trust group (0335); campuses map to Desk organisations through core.group_product_orgs (0876).
-- Who may look (the same two ways Finance allows, 0335 fin._group_access):
--   * a person given a group role in Finance (fin.group_role) who also works in Desk at one of the group's Desk
--     organisations (any Desk role), or
--   * a person who is Desk admin in every campus Desk organisation of the group.
-- Per campus and in total: open tickets, overdue (past the respond or resolve time), unassigned, high and urgent,
-- SLA breaches this week, created and closed this week and last week, and the group's top categories over the last
-- 30 days (by category name; confidential tickets are counted in the totals but never in the categories).
-- Merged tickets are left out. Weeks start on Monday, India time. One pass over the group's tickets.
begin;

create or replace function desk._group_access(p_group bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  with c as (select x.org_id, x.head_office from core.group_product_orgs(p_group, 'desk') x where x.org_id is not null)
  select auth.uid() is not null and not app.second_step_pending() and exists (select 1 from c) and (
    (exists (select 1 from fin.group_role r where r.group_id = p_group and r.user_id = auth.uid())
     and exists (select 1 from c where desk.role(c.org_id) is not null))
    or (exists (select 1 from c where not c.head_office)
        and not exists (select 1 from c where not c.head_office and not desk.has_role(c.org_id, 'desk_admin'))))
$$;

create or replace function desk.group_mine(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with acc as (select o.account_id from core.organisation o where o.id = p_org),
  cand as (
    select r.group_id id from fin.group_role r where r.user_id = auth.uid()
    union
    select m.group_id from fin.entity_group_member m join core.organisation mo on mo.id = m.member_org_id
     where mo.account_id = (select account_id from acc) and desk.has_role(p_org, 'desk_admin')
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name) order by g.name), '[]'::jsonb)
  from fin.entity_group g join core.organisation o on o.id = g.org_id
  where g.id in (select id from cand) and auth.uid() is not null and desk._group_access(g.id)
$$;

create or replace function desk._group_data(p_group bigint, p_mine uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  with k as (
    select (date_trunc('week', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') wk, now() - interval '30 days' d30),
  w as (select k.wk, k.wk - interval '7 days' lwk, k.d30 from k),
  c as (select * from core.group_product_orgs(p_group, 'desk')),
  ids as (select c.org_id id from c where c.org_id is not null),
  t as (
    select t.org_id,
      count(*) filter (where t.status not in ('resolved', 'closed')) open,
      count(*) filter (where t.status not in ('resolved', 'closed')
                        and (t.resolve_by < now() or (t.first_response_at is null and t.respond_by < now()))) overdue,
      count(*) filter (where t.status not in ('resolved', 'closed') and t.assignee_id is null) unassigned,
      count(*) filter (where t.status not in ('resolved', 'closed') and t.priority in ('high', 'urgent')) high,
      count(*) filter (where t.respond_breached_at >= w.wk or t.resolve_breached_at >= w.wk) breached_week,
      count(*) filter (where t.created_at >= w.wk) created_week,
      count(*) filter (where coalesce(t.resolved_at, t.closed_at) >= w.wk) closed_week,
      count(*) filter (where t.created_at >= w.lwk and t.created_at < w.wk) created_last_week,
      count(*) filter (where coalesce(t.resolved_at, t.closed_at) >= w.lwk and coalesce(t.resolved_at, t.closed_at) < w.wk) closed_last_week
    from desk.ticket t cross join w
    where t.org_id in (select id from ids) and t.merged_into is null
      and (t.status not in ('resolved', 'closed') or t.created_at >= w.lwk or coalesce(t.resolved_at, t.closed_at) >= w.lwk
           or t.respond_breached_at >= w.wk or t.resolve_breached_at >= w.wk)
    group by t.org_id),
  cats as (
    select coalesce(cg.name, 'No category') name, count(*) created, count(*) filter (where t.status not in ('resolved', 'closed')) open,
           count(distinct t.org_id) campuses
    from desk.ticket t cross join w left join desk.category cg on cg.id = t.category_id
    where t.org_id in (select id from ids) and t.merged_into is null and t.created_at >= w.d30 and not coalesce(t.confidential, false)
    group by 1
    order by 2 desc, 1
    limit 8)
  select jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name, 'owner', o.name)
                from fin.entity_group g join core.organisation o on o.id = g.org_id where g.id = p_group),
    'week_from', (select (wk at time zone 'Asia/Kolkata')::date from w),
    'campuses', coalesce((select jsonb_agg(jsonb_build_object(
        'member_org', c.member_org, 'label', coalesce(c.label, c.name), 'name', c.name, 'head_office', c.head_office,
        'org_id', c.org_id, 'can_open', coalesce(c.org_id = any(p_mine), false),
        'open', coalesce(t.open, 0), 'overdue', coalesce(t.overdue, 0), 'unassigned', coalesce(t.unassigned, 0),
        'high', coalesce(t.high, 0), 'breached_week', coalesce(t.breached_week, 0),
        'created_week', coalesce(t.created_week, 0), 'closed_week', coalesce(t.closed_week, 0),
        'created_last_week', coalesce(t.created_last_week, 0), 'closed_last_week', coalesce(t.closed_last_week, 0))
      order by c.head_office desc, coalesce(c.label, c.name))
      from c left join t on t.org_id = c.org_id), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'created', created, 'open', open, 'campuses', campuses)
                                             order by created desc, name) from cats), '[]'::jsonb))
$$;

create or replace function desk.group_overview(p_group bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when desk._group_access(p_group)
    then desk._group_data(p_group, coalesce((select array_agg(x) from desk.my_orgs() x), '{}')) end
$$;

revoke all on function desk._group_access(bigint), desk._group_data(bigint, uuid[]), desk.group_mine(uuid), desk.group_overview(bigint)
  from public, anon, authenticated;
grant execute on function desk.group_mine(uuid), desk.group_overview(bigint) to authenticated;
grant execute on function desk._group_access(bigint), desk._group_data(bigint, uuid[]), desk.group_mine(uuid), desk.group_overview(bigint) to service_role;

commit;
