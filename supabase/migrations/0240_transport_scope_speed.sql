-- =============================================================================
-- 0240: the buses a person may see, worked out once per query instead of once
-- per row. app.my_ridden_routes checked ownership for every active rider in
-- the year (about 1.2 s with 850 riders), and every bus_live / bus read on the
-- principal, office, student and parent dashboards paid for it. Same results.
-- =============================================================================

create or replace function app.my_ridden_routes()
 returns setof bigint
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select st.route_id from public.student_transport st
  where st.is_active
    and st.academic_year_id = app.current_year_id()
    and st.student_id in (select app.my_owned_students());
$function$;

create or replace function app.my_crew_assignments()
 returns setof bigint
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select a.id from public.bus_assignment a, (select app.my_staff_id() as sid) me
  where me.sid is not null
    and a.is_active
    and a.academic_year_id = app.current_year_id()
    and (a.driver_staff_id = me.sid or a.conductor_staff_id = me.sid);
$function$;

create or replace function app.my_transport_buses()
 returns setof bigint
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select b.id from public.bus b where (select app.is_admin_scope())
  union
  select a.bus_id from public.bus_assignment a
  where a.is_active
    and a.academic_year_id = (select app.current_year_id())
    and (a.id in (select * from app.my_crew_assignments())
         or a.route_id in (select * from app.my_ridden_routes()));
$function$;
