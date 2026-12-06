-- Self-test for 0840 (current_school_id fast when signed out). The new function gives the old one's answer for 300 signed-in
-- people (staff, students, parents, by membership), for a service token without a user, and with no token at all; no support
-- officer can have a blank e-mail (what makes the shortcut exact); and a bus position costs less than before. Rolled back.
begin;
set local statement_timeout = 0;
do $$
declare r record; v_old bigint; v_new bigint; v_bad int := 0; v_n int := 0; v_trip bigint; t0 timestamptz; v_ms numeric;
begin
  create function pg_temp.old_school() returns bigint language sql stable security definer set search_path to 'public' as $f$
    select coalesce(
      (select case when p.university_id is not null then coalesce(p.active_campus_id, p.school_id)
              else coalesce((select m.school_id from public.current_membership() m), coalesce(p.active_campus_id, p.school_id)) end
       from public.profile p where p.id = auth.uid()),
      (select app.support_school_id() where not exists (select 1 from public.profile p2 where p2.id = auth.uid())))
    where not app.second_step_pending(); $f$;

  if exists (select 1 from public.support_officer where coalesce(btrim(email), '') = '') then raise exception 'FAIL a support officer without an e-mail'; end if;

  for r in (select distinct on (role) user_id, role from public.person_membership order by role, random())
           union all (select user_id, role from public.person_membership order by random() limit 300) loop
    perform set_config('request.jwt.claims', json_build_object('sub', r.user_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    v_old := pg_temp.old_school(); v_new := public.current_school_id();
    v_n := v_n + 1;
    if v_old is distinct from v_new then v_bad := v_bad + 1; end if;
  end loop;
  -- a service token (no user), and no token
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  if pg_temp.old_school() is distinct from public.current_school_id() or public.current_school_id() is not null then v_bad := v_bad + 1; end if;
  perform set_config('request.jwt.claims', '', true);
  if pg_temp.old_school() is distinct from public.current_school_id() or public.current_school_id() is not null then v_bad := v_bad + 1; end if;
  if v_bad > 0 or v_n < 100 then raise exception 'FAIL % of % answers differ', v_bad, v_n + 2; end if;

  -- a bus position, signed out: was 9.6 ms on this copy
  select trip_id into v_trip from ops.trip_ping group by trip_id order by count(*) desc limit 1;
  if v_trip is not null then
    update ops.trip set status = 'running' where id = v_trip;
    t0 := clock_timestamp();
    insert into ops.trip_ping (trip_id, school_id, device_at, lat, lng, speed_kmh, heading, accuracy_m, battery_pct)
    select trip_id, school_id, now(), lat, lng, speed_kmh, heading, accuracy_m, battery_pct from ops.trip_ping where trip_id = v_trip order by device_at limit 100;
    v_ms := extract(epoch from clock_timestamp() - t0) * 1000 / 100;
    if v_ms > 5 then raise exception 'FAIL a bus position still costs % ms', round(v_ms, 2); end if;
    raise notice 'test-0840: a bus position now costs % ms', round(v_ms, 2);
  end if;
  raise notice 'test-0840 OK: % signed-in people, a service token and no token answered as before', v_n;
end $$;
rollback;
