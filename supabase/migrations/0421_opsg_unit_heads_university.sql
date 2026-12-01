-- 0421 Eternity Operations, gap filler G (2): unit heads manage their own unit's staff; university-level heads see
-- every campus of their university (read only); the store side of 0420's links on the unit page.
--   * public.opsg_unit_staff_set / opsg_unit_staff_end: the head of a unit (an "in charge" row on the unit or on its
--     parent, e.g. a hostel's warden for its blocks) may put staff and view-only people on the unit and take them off.
--     Never themselves, never the "in charge" role, never a row of someone who is in charge of that unit. Office,
--     principal, ERP coordinator, Operations Head and area heads go through A's functions (0314) unchanged.
--     Audited (ops_audit; the table already has the change log). Demo logins are stopped by 0314's table guard.
--   * public.opsg_staff_options(p_unit): the staff picker for whoever may assign on that unit (A's ops_staff_options
--     returns nothing to a unit head).
--   * public.opsg_store_takers(p_store): the messes and zones of the campus with whether they draw from the store
--     (store staff cannot read other units' rows).
--   * University-level heads (0049 hierarchy): a university central admin (profile.university_id), or someone holding a
--     university-scope position whose access type is an Operations one (Operations Head, Chief Warden, Mess Manager,
--     Facilities Manager, Stores Officer, Librarian, transport head, Front Desk Officer, Warden). They keep working
--     campus by campus as before; public.opsg_university_overview() adds a read-only roll-up of every campus of the
--     university, limited to the areas they head. Nothing is widened for writes and no row rule changes.
begin;

-- ============================================================ unit heads
-- I am in charge of this unit through a unit row (on the unit or its parent), not through an area role
create or replace function app.opsg_unit_head(p_unit bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ops_unit u join public.ops_unit_staff s on s.unit_id in (u.id, u.parent_id)
     where u.id = p_unit and u.school_id = public.current_school_id() and u.active
       and s.staff_id = app.my_staff_id() and s.school_id = u.school_id and s.unit_role = 'head'
       and s.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (s.ends_on is null or s.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
$$;
revoke all on function app.opsg_unit_head(bigint) from public, anon, authenticated;

-- someone is in charge of the unit (or its parent) today or later
create or replace function app._opsg_is_unit_head(p_unit bigint, p_staff bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ops_unit u join public.ops_unit_staff s on s.unit_id in (u.id, u.parent_id)
     where u.id = p_unit and s.staff_id = p_staff and s.unit_role = 'head'
       and (s.ends_on is null or s.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
$$;
revoke all on function app._opsg_is_unit_head(bigint, bigint) from public, anon, authenticated;

create or replace function public.opsg_unit_staff_set(p_unit bigint, p_staff bigint, p_role text, p_starts date default null, p_ends date default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); u public.ops_unit; v bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into u from public.ops_unit where id = p_unit and school_id = v_school;
  if u.id is null then raise exception 'That unit was not found.' using errcode = 'P0001'; end if;
  if app.ops_admin() or app.ops_manages(app.ops_area(u.kind)) then
    return public.ops_unit_staff_set(p_unit, p_staff, p_role, p_starts, p_ends);
  end if;
  if not app.opsg_unit_head(p_unit) then
    raise exception 'Only the person in charge of this unit, the head of the area or an Operations administrator can assign staff here.' using errcode = 'P0001';
  end if;
  if p_staff = app.my_staff_id() then raise exception 'You cannot give yourself access. Ask another administrator.' using errcode = 'P0001'; end if;
  if p_role not in ('staff', 'viewer') then
    raise exception 'The person in charge of a unit adds staff or view-only people. The head of the area makes someone in charge.' using errcode = 'P0001';
  end if;
  if app._opsg_is_unit_head(p_unit, p_staff) then
    raise exception 'That person is in charge of this unit. Only the head of the area changes their access.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.staff s where s.id = p_staff and s.school_id = v_school and s.left_on is null) then
    raise exception 'That person is not on this campus''s current staff.' using errcode = 'P0001';
  end if;
  if p_ends is not null and p_ends < coalesce(p_starts, v_today) then raise exception 'The end date is before the start date.' using errcode = 'P0001'; end if;
  if coalesce(p_starts, v_today) > v_today + 366 then raise exception 'Start within a year.' using errcode = 'P0001'; end if;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role, starts_on, ends_on)
  values (v_school, p_unit, p_staff, p_role, coalesce(p_starts, v_today), p_ends)
  on conflict (unit_id, staff_id, unit_role) do update
     set starts_on = coalesce(p_starts, public.ops_unit_staff.starts_on), ends_on = excluded.ends_on
  returning id into v;
  perform app.ops_audit_write(app.ops_area(u.kind), p_unit, 'unit_staff_set_by_unit_head', 'ops_unit_staff', v::text,
    (select full_name from public.staff where id = p_staff) || ' (' || p_role || ') on ' || u.name, jsonb_build_object('staff', p_staff, 'role', p_role, 'ends', p_ends));
  return v;
end $$;

create or replace function public.opsg_unit_staff_end(p_id bigint, p_remove boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.ops_unit_staff; u public.ops_unit;
begin
  select * into r from public.ops_unit_staff where id = p_id and school_id = public.current_school_id();
  if r.id is null then raise exception 'That assignment was not found.' using errcode = 'P0001'; end if;
  select * into u from public.ops_unit where id = r.unit_id;
  if app.ops_admin() or app.ops_manages(app.ops_area(u.kind)) then
    perform public.ops_unit_staff_end(p_id, p_remove);
    return;
  end if;
  if not app.opsg_unit_head(r.unit_id) then
    raise exception 'Only the person in charge of this unit, the head of the area or an Operations administrator can change this.' using errcode = 'P0001';
  end if;
  if r.staff_id = app.my_staff_id() then raise exception 'You cannot change your own access. Ask another administrator.' using errcode = 'P0001'; end if;
  if r.unit_role = 'head' or app._opsg_is_unit_head(r.unit_id, r.staff_id) then
    raise exception 'That person is in charge of this unit. Only the head of the area changes their access.' using errcode = 'P0001';
  end if;
  if r.legacy then raise exception 'This is the hostel''s warden in CampusTwin. Change the warden on the hostel to move it.' using errcode = 'P0001'; end if;
  if p_remove or r.starts_on >= (now() at time zone 'Asia/Kolkata')::date then delete from public.ops_unit_staff where id = p_id;
  else update public.ops_unit_staff set ends_on = (now() at time zone 'Asia/Kolkata')::date - 1 where id = p_id; end if;
  perform app.ops_audit_write(app.ops_area(u.kind), r.unit_id, case when p_remove then 'unit_staff_removed_by_unit_head' else 'unit_staff_ended_by_unit_head' end,
    'ops_unit_staff', p_id::text, (select full_name from public.staff where id = r.staff_id) || ' off ' || u.name, jsonb_build_object('staff', r.staff_id, 'role', r.unit_role));
end $$;

create or replace function public.opsg_staff_options(p_unit bigint) returns table (id bigint, full_name text, role text, employee_code text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, s.role::text, s.employee_code from public.staff s
   where s.school_id = public.current_school_id() and s.left_on is null
     and exists (select 1 from public.ops_unit u where u.id = p_unit and u.school_id = s.school_id
                  and (app.ops_admin() or app.ops_manages(app.ops_area(u.kind)) or app.opsg_unit_head(u.id)))
   order by s.full_name
$$;

-- ============================================================ store side of 0420's links
create or replace function public.opsg_store_takers(p_store bigint) returns table (unit_id bigint, kind text, name text, linked boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, u.kind, u.name, exists (select 1 from public.ops_unit_store l where l.unit_id = u.id and l.store_unit_id = p_store)
    from public.ops_unit u
   where u.school_id = public.current_school_id() and u.kind in ('mess', 'facility_zone') and u.active
     and exists (select 1 from public.ops_unit s where s.id = p_store and s.kind = 'store' and s.school_id = u.school_id)
     and (app.ops_in_unit(p_store, 'viewer') or app.ops_admin())
   order by u.kind, u.name
$$;

-- ============================================================ university-level heads
-- Areas I head across my university (null university = none). Central admins: every area.
create or replace function app.opsg_uni_areas() returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare v_uni bigint; v_prof public.profile; g text[] := '{}'; r text;
begin
  if auth.uid() is null or app.second_step_pending() then return '{}'; end if;
  select * into v_prof from public.profile where id = auth.uid();
  select s.university_id into v_uni from public.school s where s.id = public.current_school_id();
  if v_uni is null then return '{}'; end if;
  if v_prof.university_id = v_uni and v_prof.staff_id is not null then return app.ops_areas(); end if;
  for r in
    select distinct t.access_type
      from public.staff_position p join public.position_title t on t.id = p.title_id join public.school ps on ps.id = p.school_id
     where t.scope_level = 'university' and coalesce(t.active, true) and ps.university_id = v_uni
       and p.staff_id in (select m.staff_id from public.person_membership m where m.user_id = auth.uid() and m.staff_id is not null
                          union select v_prof.staff_id where v_prof.staff_id is not null)
       and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
       and t.access_type in ('ops_head', 'hostel_head', 'warden', 'mess_head', 'front_desk', 'facilities_head', 'inventory_head', 'librarian', 'transport_head')
  loop
    g := g || case r when 'warden' then array['hostel'] when 'front_desk' then array['front_desk', 'gate'] else app._ops_role_areas(r) end;
  end loop;
  return coalesce((select array_agg(distinct a order by a) from unnest(g) a), '{}');
end $$;
revoke all on function app.opsg_uni_areas() from public, anon, authenticated;

-- One row per campus of my university, figures for the areas I head. Read only, one round trip, set-based.
create or replace function public.opsg_university_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_areas text[] := app.opsg_uni_areas(); v_uni bigint; v_today date := (now() at time zone 'Asia/Kolkata')::date;
        v_t0 timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
begin
  if cardinality(v_areas) = 0 then return null; end if;
  select s.university_id into v_uni from public.school s where s.id = public.current_school_id();
  return jsonb_build_object(
    'university', (select jsonb_build_object('id', u.id, 'name', u.name) from public.university u where u.id = v_uni),
    'areas', to_jsonb(v_areas),
    'campuses', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'name', c.name, 'slug', c.slug,
        'units', (select count(*) from public.ops_unit u where u.school_id = c.id and u.active and app.ops_area(u.kind) = any(v_areas)),
        'hostel_residents', case when 'hostel' = any(v_areas) then (select count(*) from public.hostel_allocation a where a.school_id = c.id
                              and a.from_date <= v_today and (a.to_date is null or a.to_date >= v_today)) end,
        'mess_units', case when 'mess' = any(v_areas) then (select count(*) from public.ops_unit u where u.school_id = c.id and u.kind = 'mess' and u.active) end,
        'buses_running', case when 'transport' = any(v_areas) then (select count(*) from public.bus_live b where b.school_id = c.id and b.is_running) end,
        'library_overdue', case when 'library' = any(v_areas) then (select count(*) from public.library_issue i where i.school_id = c.id
                              and i.returned_on is null and i.due_on < v_today) end,
        'visitors_today', case when 'front_desk' = any(v_areas) or 'gate' = any(v_areas) then (select count(*) from public.visitor v where v.school_id = c.id and v.in_at >= v_t0) end,
        'items_low', case when 'inventory' = any(v_areas) then (select count(*) from public.inventory_item i where i.school_id = c.id
                              and coalesce(i.active, true) and coalesce(i.min_stock, 0) > 0 and coalesce(i.stock, 0) < i.min_stock) end,
        'maintenance_open', case when 'facilities' = any(v_areas) then (select count(*) from public.maintenance_request r where r.school_id = c.id
                              and r.status in ('new', 'assigned', 'in_progress', 'on_hold')) end,
        'maintenance_late', case when 'facilities' = any(v_areas) then (select count(*) from public.maintenance_request r where r.school_id = c.id
                              and r.status in ('new', 'assigned', 'in_progress', 'on_hold') and r.sla_due_at < now()) end,
        'assets', case when 'assets' = any(v_areas) then (select count(*) from public.asset a where a.school_id = c.id and a.status in ('in_use', 'in_store', 'under_repair')) end)
      order by c.name), '[]'::jsonb)
      from public.school c where c.university_id = v_uni and coalesce(c.status, 'active') <> 'deleted'));
end $$;

-- ============================================================ grants
revoke all on function public.opsg_unit_staff_set(bigint, bigint, text, date, date), public.opsg_unit_staff_end(bigint, boolean),
  public.opsg_staff_options(bigint), public.opsg_store_takers(bigint), public.opsg_university_overview() from public, anon;
grant execute on function public.opsg_unit_staff_set(bigint, bigint, text, date, date), public.opsg_unit_staff_end(bigint, boolean),
  public.opsg_staff_options(bigint), public.opsg_store_takers(bigint), public.opsg_university_overview() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
