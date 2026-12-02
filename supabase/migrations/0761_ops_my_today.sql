-- Operations Home: "needs you today" counts in one cheap read. Only counts things the signed-in person works on
-- (their hostels, units and work orders, the same scope helpers the pages use); a count of 0 is not shown.
-- Each count is capped at 100 rows, so a large campus never makes Home slow.
create or replace function public.ops_my_today()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select app.my_staff_id() as staff, public.current_school_id() as school, app.my_ops_unit_ids('staff') as units)
  select case when me.staff is null or me.school is null then '{}'::jsonb else jsonb_build_object(
    'hostel_passes', (select count(*) from (select 1 from ops.hostel_pass p where p.school_id = me.school and p.status = 'pending' and app.runs_hostel(p.hostel_id) limit 100) x),
    'hostel_late', (select count(*) from (select 1 from ops.hostel_pass p where p.school_id = me.school and p.status = 'out' and p.back_by < now() and app.runs_hostel(p.hostel_id) limit 100) x),
    'gate_passes', (select count(*) from (select 1 from ops.gate_pass g where g.school_id = me.school and g.status = 'requested' and g.ops_unit_id = any (me.units) limit 100) x),
    'visitors_inside', (select count(*) from (select 1 from ops.visitor v where v.school_id = me.school and v.out_at is null and v.in_at > now() - interval '2 days' and v.ops_unit_id = any (me.units) limit 100) x),
    'maintenance_new', (select count(*) from (select 1 from ops.maintenance_request r where r.school_id = me.school and r.status = 'new' and (r.unit_id = any (me.units) or r.hostel_unit_id = any (me.units)) limit 100) x),
    'my_work', (select count(*) from (select 1 from ops.work_order w where w.school_id = me.school and w.assignee_staff_id = me.staff and w.status in ('open', 'assigned', 'in_progress', 'on_hold') limit 100) x),
    'sick_meals', (select count(*) from (select 1 from ops.mess_sick_meal m where m.school_id = me.school and m.status = 'requested' and m.mess_id = any (me.units) limit 100) x),
    'purchase_requests', (select count(*) from (select 1 from ops.inventory_purchase_request q where q.school_id = me.school and q.status = 'requested' and q.store_unit_id = any (me.units) limit 100) x)
  ) end
  from me;
$$;

revoke all on function public.ops_my_today() from public, anon;
grant execute on function public.ops_my_today() to authenticated;

notify pgrst, 'reload schema';
