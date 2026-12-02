-- 0657 (conditions check, Operations): reminders that were missing.
-- 1. An AMC or warranty ending within 30 days: the heads of the asset's unit, the facilities head and the ops head are
--    told once for that end date.
-- 2. A maintenance request with no first response past its response time: the heads of its unit and the facilities
--    head are told once.
-- In-app notices only (no email or SMS). Runs every 30 minutes.

alter table ops.asset add column if not exists amc_told_for date;
alter table ops.asset add column if not exists warranty_told_for date;
alter table ops.maintenance_request add column if not exists overdue_told_at timestamptz;

create or replace function app.ops_area_heads(p_school bigint, p_unit bigint) returns table (staff_id bigint)
language sql stable security definer set search_path = '' as $$
  select us.staff_id from ops.ops_unit_staff us
   where p_unit is not null and us.unit_id = p_unit and us.unit_role = 'head'
     and (us.ends_on is null or us.ends_on >= current_date) and (us.starts_on is null or us.starts_on <= current_date)
  union
  select g.staff_id from ops.ops_role_grant g where g.school_id = p_school and g.role in ('facilities_head', 'ops_head');
$$;
revoke all on function app.ops_area_heads(bigint, bigint) from public, anon, authenticated;

create or replace function public.ops_due_alerts() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n_amc int := 0; n_war int := 0; n_mr int := 0; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  for r in update ops.asset a set amc_told_for = a.amc_to
            where a.amc_to between v_today and v_today + 30 and a.amc_told_for is distinct from a.amc_to and a.status not in ('written_off', 'disposed', 'lost')
            returning a.id, a.school_id, a.unit_id, a.code, a.name, a.amc_to, a.amc_vendor loop
    perform public.notify_safe(r.school_id, 'announcement', 'amc:' || r.id || ':' || r.amc_to, null, h.staff_id, null,
      jsonb_build_object('asset', left(coalesce(r.code || ' ', '') || r.name, 120), 'on', to_char(r.amc_to, 'DD Mon YYYY'), 'vendor', coalesce(r.amc_vendor, 'the vendor')),
      'AMC ends soon: {asset}', 'The AMC with {vendor} for {asset} ends on {on}. Renew it or plan the repairs.', '/assets')
    from app.ops_area_heads(r.school_id, r.unit_id) h;
    n_amc := n_amc + 1;
  end loop;
  for r in update ops.asset a set warranty_told_for = a.warranty_to
            where a.warranty_to between v_today and v_today + 30 and a.warranty_told_for is distinct from a.warranty_to and a.status not in ('written_off', 'disposed', 'lost')
            returning a.id, a.school_id, a.unit_id, a.code, a.name, a.warranty_to loop
    perform public.notify_safe(r.school_id, 'announcement', 'warranty:' || r.id || ':' || r.warranty_to, null, h.staff_id, null,
      jsonb_build_object('asset', left(coalesce(r.code || ' ', '') || r.name, 120), 'on', to_char(r.warranty_to, 'DD Mon YYYY')),
      'Warranty ends soon: {asset}', 'The warranty for {asset} ends on {on}. Get any faults fixed under warranty before then.', '/assets')
    from app.ops_area_heads(r.school_id, r.unit_id) h;
    n_war := n_war + 1;
  end loop;
  for r in update ops.maintenance_request m set overdue_told_at = now()
            where m.first_response_at is null and m.respond_due_at < now() and m.respond_due_at > now() - interval '14 days'
              and m.overdue_told_at is null and m.status in ('new', 'assigned')
            returning m.id, m.school_id, m.unit_id, m.title, m.priority loop
    perform public.notify_safe(r.school_id, 'announcement', 'mr-late:' || r.id, null, h.staff_id, null,
      jsonb_build_object('title', left(r.title, 120), 'priority', r.priority),
      'No response yet: {title}', 'The maintenance request "{title}" ({priority}) has had no response in its time. Please assign it.', '/maintenance')
    from app.ops_area_heads(r.school_id, r.unit_id) h;
    n_mr := n_mr + 1;
  end loop;
  return jsonb_build_object('amc', n_amc, 'warranty', n_war, 'maintenance', n_mr);
end $$;
revoke all on function public.ops_due_alerts() from public, anon, authenticated;
select cron.unschedule('ops-due-alerts') where exists (select 1 from cron.job where jobname = 'ops-due-alerts');
select cron.schedule('ops-due-alerts', '20,50 * * * *', 'select public.ops_due_alerts()');
