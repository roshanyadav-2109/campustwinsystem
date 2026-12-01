-- Self-test for 0317 (Operations transport) on Greenfield (8): two route groups, rolled back.
--  * staff of group A see and run only A's routes, riders, crew, trips and breadcrumbs; group B is invisible / read-only
--  * a viewer of group B reads B but cannot change it; a transport_head grant changes everything
--  * documents / fuel / roster follow the bus's group; devices only by a head of the group or of transport
--  * a rostered substitute gets the console, may start today's run and send positions
--  * GPS ingest (service role): unknown secret, no trip, auto trip, live position with school filled in, rate limit
--  * bus passes: issue, verify ok / wrong route / revoked / unknown
--  * stop ETAs, overview
begin;
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uh uuid := gen_random_uuid();
  sa bigint; sb bigint; sc bigint; sh bigint;
  ga bigint; gb bigint; r1 bigint; r2 bigint; b1 bigint; b2 bigint; a1 bigint; a2 bigint; t2 bigint; t1 bigint;
  n int; j jsonb; v_tok text; v_dev bigint; v_code text; v_pass bigint; ok boolean; v_st bigint;
begin
  -- people: A = staff of group A, B = viewer of group B, C = substitute conductor, H = a plain teacher made transport head later
  insert into auth.users (id, email, aud, role) values
    (ua, 'qa-0317-a@example.com', 'authenticated', 'authenticated'), (ub, 'qa-0317-b@example.com', 'authenticated', 'authenticated'),
    (uc, 'qa-0317-c@example.com', 'authenticated', 'authenticated'), (uh, 'qa-0317-h@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Desk A', 'qa-0317-a@example.com', 'support') returning id into sa;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Desk B', 'qa-0317-b@example.com', 'support') returning id into sb;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Relief Conductor', 'qa-0317-c@example.com', 'support') returning id into sc;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Teacher', 'qa-0317-h@example.com', 'subject_teacher') returning id into sh;
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (ua, 'staff', 'QA Desk A', 8, sa), (ub, 'staff', 'QA Desk B', 8, sb), (uc, 'staff', 'QA Relief Conductor', 8, sc), (uh, 'staff', 'QA Teacher', 8, sh);

  -- two route groups; route 1 + its bus in A, route 2 + its bus in B
  select a.id, a.route_id, a.bus_id into a1, r1, b1 from public.bus_assignment a join public.academic_year y on y.id = a.academic_year_id and y.is_current
   where a.school_id = 8 and a.is_active order by a.id limit 1;
  select a.id, a.route_id, a.bus_id into a2, r2, b2 from public.bus_assignment a join public.academic_year y on y.id = a.academic_year_id and y.is_current
   where a.school_id = 8 and a.is_active and a.id <> a1 order by a.id limit 1;
  if a2 is null then raise exception 'FAIL setup: Greenfield needs two runs'; end if;
  -- the backfill put both in the Main group
  if (select ops_unit_id from public.route where id = r1) is distinct from (select id from public.ops_unit where school_id = 8 and kind = 'route_group' and code = 'MAIN') then
    raise exception 'FAIL backfill: route not in the Main route group'; end if;
  insert into public.ops_unit (school_id, kind, name) values (8, 'route_group', 'QA North') returning id into ga;
  insert into public.ops_unit (school_id, kind, name) values (8, 'route_group', 'QA South') returning id into gb;
  update public.route set ops_unit_id = ga where id = r1;
  update public.route set ops_unit_id = gb where id = r2;
  update public.bus set ops_unit_id = ga where id = b1;
  update public.bus set ops_unit_id = gb where id = b2;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (8, ga, sa, 'staff'), (8, gb, sb, 'viewer');
  -- a group must be a route group of the campus
  begin
    update public.route set ops_unit_id = (select id from public.ops_unit where school_id = 8 and kind <> 'route_group' limit 1) where id = r1;
    if found then raise exception 'FAIL a route went into a non-route-group unit'; end if;
  exception when sqlstate 'P0001' then null; end;
  -- a trip with a breadcrumb on route 2 (B)
  insert into public.trip (bus_assignment_id, service_date, shift, school_id, status) values (a2, app.school_today() - 1, 'morning', 8, 'completed') returning id into t2;
  insert into public.trip_ping (trip_id, school_id, lat, lng, captured_at) values (t2, 8, 19.1, 72.9, now() - interval '1 day');

  -- ---------------------------------------------------------------- desk A (staff of group A)
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"greenfield"}', true);
  set local role authenticated;
  if public.current_school_id() is distinct from 8 then raise exception 'FAIL A: campus %', public.current_school_id(); end if;
  if app.ops_transport_admin() or app.ops_transport_reader() then raise exception 'FAIL A counts as a transport head'; end if;
  select count(*) into n from public.student_transport where route_id = r2;
  if n <> 0 then raise exception 'FAIL A reads % riders of group B', n; end if;
  select count(*) into n from public.student_transport where route_id = r1;
  if n = 0 and exists (select 1 from public.student_transport x where x.route_id = r1 and x.is_active) then raise exception 'FAIL A cannot read own riders'; end if;
  select count(*) into n from public.trip_ping where trip_id = t2;
  if n <> 0 then raise exception 'FAIL A reads group B breadcrumbs'; end if;
  select count(*) into n from public.trip where id = t2;
  if n <> 0 then raise exception 'FAIL A reads group B trips'; end if;
  select count(*) into n from public.ops_transport_riders(r2, null, 50, 0);
  if n <> 0 then raise exception 'FAIL A lists group B riders'; end if;
  select count(*) into n from public.ops_transport_riders(null, null, 200, 0) x where x.route_id <> r1;
  if n <> 0 then raise exception 'FAIL A rider list leaks other routes'; end if;
  update public.route set notes = 'qa' where id = r2;
  get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL A changed a group B route'; end if;
  update public.route set notes = 'qa' where id = r1;
  get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL A cannot change own route'; end if;
  begin
    insert into public.route_stop (route_id, seq, name, lat, lng) values (r2, 99, 'QA stop', 19.0, 72.8);
    raise exception 'FAIL A added a stop to a group B route';
  exception when insufficient_privilege then null; end;
  insert into public.route_stop (route_id, seq, name, lat, lng, school_id) values (r1, 99, 'QA stop', 19.0, 72.8, 8);
  begin
    insert into public.bus_document (bus_id, kind, doc_no, expires_on) values (b2, 'insurance', 'X', app.school_today() + 10);
    raise exception 'FAIL A added a document to a group B bus';
  exception when insufficient_privilege then null; end;
  insert into public.bus_document (bus_id, kind, doc_no, expires_on) values (b1, 'insurance', 'QA-1', app.school_today() + 10);
  insert into public.bus_fuel_log (bus_id, filled_on, litres, amount, odometer_km) values (b1, app.school_today() - 3, 40, 3800, 10000), (b1, app.school_today(), 35, 3300, 10300);
  select km_per_litre into j from (select to_jsonb(x.km_per_litre) km_per_litre from public.ops_fuel_summary(app.school_today() - 30, app.school_today()) x where x.bus_id = b1) z;
  if j is null or (j #>> '{}')::numeric <> round(300 / 35.0, 2) then raise exception 'FAIL fuel km/l %', j; end if;
  begin
    perform public.ops_bus_device_add(b1, 'QA tracker', false);
    raise exception 'FAIL group staff (not head) added a tracker';
  exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := public.ops_transport_overview();
  if (j ->> 'all')::boolean or (j ->> 'routes')::int <> 1 then raise exception 'FAIL A overview %', j; end if;
  -- roster: relief conductor C on A's run today (morning and afternoon)
  insert into public.transport_duty (bus_assignment_id, on_date, shift, driver_staff_id, conductor_staff_id)
  values (a1, app.school_today(), 'morning', (select driver_staff_id from public.bus_assignment where id = a1), sc),
         (a1, app.school_today(), 'afternoon', (select driver_staff_id from public.bus_assignment where id = a1), sc);
  begin
    insert into public.transport_duty (bus_assignment_id, on_date, shift, conductor_staff_id) values (a2, app.school_today(), 'morning', sc);
    raise exception 'FAIL A rostered a group B run';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.ops_duty_roster(app.school_today(), app.school_today() + 6) x where x.route_id = r2;
  if n <> 0 then raise exception 'FAIL A roster shows group B'; end if;
  select count(*) into n from public.ops_duty_roster(app.school_today(), app.school_today()) x where x.conductor_staff_id = sc;
  if n <> 2 then raise exception 'FAIL roster substitution not shown (%)', n; end if;
  -- passes
  n := public.ops_bus_pass_issue(r1, null, null);
  if n = 0 and exists (select 1 from public.student_transport x where x.route_id = r1 and x.is_active) then raise exception 'FAIL A issued no passes'; end if;
  begin
    perform public.ops_bus_pass_issue(r2, null, null);
    if exists (select 1 from public.bus_pass p join public.student_transport x on x.id = p.student_transport_id where x.route_id = r2) then
      raise exception 'FAIL A issued passes on group B'; end if;
  exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- a rider on route 1 with a pass (made here if Greenfield's route has none)
  select x.id into v_st from public.student_transport x where x.route_id = r1 and x.is_active limit 1;
  if v_st is null then raise exception 'FAIL setup: route 1 has no riders'; end if;
  select p.code, p.id into v_code, v_pass from public.bus_pass p where p.student_transport_id = v_st;
  if v_code is null then raise exception 'FAIL pass not issued for rider %', v_st; end if;

  set local role authenticated;
  j := public.ops_verify_bus_pass(v_code, b1);
  if j ->> 'result' <> 'ok' or j ->> 'student' is null then raise exception 'FAIL verify ok: %', j; end if;
  j := public.ops_verify_bus_pass(lower(substr(v_code, 1, 4)) || '-' || substr(v_code, 5), b2);
  if j ->> 'result' <> 'wrong_route' then raise exception 'FAIL verify wrong route: %', j; end if;
  j := public.ops_verify_bus_pass('000000000000', b1);
  if j ->> 'result' <> 'unknown' then raise exception 'FAIL verify unknown: %', j; end if;
  perform public.ops_bus_pass_revoke(v_pass);
  j := public.ops_verify_bus_pass(v_code, b1);
  if j ->> 'result' <> 'revoked' then raise exception 'FAIL verify revoked: %', j; end if;
  select count(*) into n from public.bus_pass_scan where pass_id = v_pass;
  if n <> 3 then raise exception 'FAIL scans not logged (%)', n; end if;
  begin
    update public.bus_pass set status = 'active' where id = v_pass;
    raise exception 'FAIL a session wrote a pass directly';
  exception when insufficient_privilege then null; end;
  reset role;

  -- ---------------------------------------------------------------- viewer B
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into n from public.trip_ping where trip_id = t2;
  if n <> 1 then raise exception 'FAIL viewer B cannot read own group breadcrumbs (%)', n; end if;
  select count(*) into n from public.student_transport where route_id = r1;
  if n <> 0 then raise exception 'FAIL viewer B reads group A riders'; end if;
  update public.route set notes = 'qa-b' where id = r2;
  get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL viewer B changed a route'; end if;
  begin
    insert into public.bus_service (bus_id, kind, done_on) values (b2, 'service', app.school_today());
    raise exception 'FAIL viewer B added a service record';
  exception when insufficient_privilege then null; end;
  select count(*) into n from public.bus_document where bus_id = b1;
  if n <> 0 then raise exception 'FAIL viewer B reads group A documents'; end if;
  reset role;

  -- ---------------------------------------------------------------- relief conductor C (rostered today on A's run)
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  j := public.ops_crew_console(null);
  if j is null or (j ->> 'assignment_id')::bigint <> a1 or not (j ->> 'substitute')::boolean then raise exception 'FAIL substitute console %', j; end if;
  t1 := public.ops_start_trip(a1, case when (now() at time zone 'Asia/Kolkata')::time < time '12:00' then 'morning' else 'afternoon' end);
  if t1 is null then raise exception 'FAIL substitute could not start the trip'; end if;
  if public.ops_start_trip(a1, case when (now() at time zone 'Asia/Kolkata')::time < time '12:00' then 'morning' else 'afternoon' end) <> t1 then
    raise exception 'FAIL start trip not idempotent'; end if;
  insert into public.trip_ping (trip_id, lat, lng, speed_kmh)
  select t1, s.lat + 0.01, s.lng, 20 from public.route_stop s where s.route_id = r1 order by s.seq limit 1;
  select count(*) into n from public.bus_live where bus_id = b1 and trip_id = t1 and is_running;
  if n <> 1 then raise exception 'FAIL substitute ping did not reach the live position'; end if;
  select count(*) into n from public.ops_stop_etas(b1) x where x.eta_seconds is not null;
  if n = 0 then raise exception 'FAIL no stop ETAs'; end if;
  begin
    perform public.ops_start_trip(a2, 'morning');
    raise exception 'FAIL substitute started another run';
  exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform public.ops_end_trip(t1);
  reset role;
  -- the regular crew is untouched by the roster for CampusTwin: app.my_crew_assignments still lists them (not tested here)

  -- ---------------------------------------------------------------- plain teacher H: nothing; then a transport_head grant: everything
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into n from public.trip_ping where trip_id = t2;
  if n <> 0 then raise exception 'FAIL teacher reads breadcrumbs'; end if;
  begin
    perform public.ops_transport_overview();
    raise exception 'FAIL teacher opened the overview';
  exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  insert into public.ops_role_grant (school_id, staff_id, role) values (8, sh, 'transport_head');
  set local role authenticated;
  if not app.ops_transport_admin() then raise exception 'FAIL grant: not transport admin'; end if;
  update public.route set notes = 'qa-h' where id in (r1, r2);
  get diagnostics n = row_count; if n <> 2 then raise exception 'FAIL head changed % routes', n; end if;
  select count(*) into n from public.trip_ping where trip_id = t2;
  if n <> 1 then raise exception 'FAIL head cannot read breadcrumbs'; end if;
  j := public.ops_bus_device_add(b1, 'QA tracker', false);
  v_tok := j ->> 'token'; v_dev := (j ->> 'id')::bigint;
  if v_tok !~ '^[0-9a-f]{64}$' then raise exception 'FAIL tracker secret %', v_tok; end if;
  begin
    perform token_hash from public.bus_device where id = v_dev;
    raise exception 'FAIL the tracker secret hash is readable';
  exception when insufficient_privilege then null; end;
  if not (public.ops_transport_overview() ->> 'all')::boolean then raise exception 'FAIL head overview not all'; end if;
  reset role;

  -- ---------------------------------------------------------------- GPS ingest (service role, no campus in the session)
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.headers', '{"cf-connecting-ip":"1.2.3.4"}', true);
  set local role service_role;
  j := public.ingest_bus_ping(repeat('a', 64), '[{"lat":19,"lng":72}]'::jsonb, '1.2.3.4');
  if j ->> 'status' <> 'unknown' then raise exception 'FAIL ingest unknown %', j; end if;
  -- the run's trip for this half-day was ended above: no trip, nothing written
  j := public.ingest_bus_ping(v_tok, '[{"lat":19.05,"lng":72.85}]'::jsonb, '1.2.3.4');
  if j ->> 'status' <> 'ok' or (j ->> 'rows')::int <> 0 then raise exception 'FAIL ingest without a trip %', j; end if;
  reset role;
  delete from public.trip where id = t1;
  update public.bus_device set auto_trip = true where id = v_dev;
  set local role service_role;
  j := public.ingest_bus_ping(v_tok, (select jsonb_agg(jsonb_build_object('lat', s.lat + 0.005, 'lng', s.lng, 'speed', 25, 't', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
                                         from (select * from public.route_stop where route_id = r1 order by seq limit 1) s), '1.2.3.4');
  if j ->> 'status' <> 'ok' or (j ->> 'rows')::int <> 1 or j ->> 'trip' is null then raise exception 'FAIL ingest auto trip %', j; end if;
  reset role;
  select count(*) into n from public.bus_live where bus_id = b1 and is_running and school_id = 8 and trip_id = (j ->> 'trip')::bigint;
  if n <> 1 then raise exception 'FAIL ingest did not update the live position'; end if;
  if (select school_id from public.trip_ping where trip_id = (j ->> 'trip')::bigint limit 1) is distinct from 8 then raise exception 'FAIL ping school'; end if;
  set local role service_role;
  j := public.ingest_bus_ping(v_tok, '[{"lat":"x"}]'::jsonb, '1.2.3.4');
  if j ->> 'status' <> 'bad' then raise exception 'FAIL ingest bad data %', j; end if;
  for n in 1..30 loop j := public.ingest_bus_ping(v_tok, '[]'::jsonb, '1.2.3.4'); end loop;
  if j ->> 'status' <> 'rate' then raise exception 'FAIL ingest rate limit %', j; end if;
  reset role;
  if (select total_pings from public.bus_device where id = v_dev) <> 1 then raise exception 'FAIL tracker ping count'; end if;
  -- ingest is not callable by a session
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  begin
    perform public.ingest_bus_ping(v_tok, '[]'::jsonb, null);
    raise exception 'FAIL a session called the ingest';
  exception when insufficient_privilege then null; end;
  reset role;

  -- audit: documents and devices are in the change log
  if not exists (select 1 from public.audit_log where school_id = 8 and entity = 'bus_document' and at > now() - interval '1 minute') then
    raise exception 'FAIL documents not audited'; end if;
  if not exists (select 1 from public.ops_audit where school_id = 8 and action = 'tracker_added') then raise exception 'FAIL tracker add not in ops_audit'; end if;
  raise notice '0317 self-test passed';
end $$;
rollback;
