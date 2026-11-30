-- Timing for the device import with 1,600 staff and a full month (migration 0286).
-- Not a pass/fail test: it ends with an error that carries the timings, so it always
-- rolls back. Run: python scripts/dry-run.py supabase/migrations/0286_hr_attendance_leftovers.sql scripts/test-0286-perf.sql
begin;
do $$
declare ua uuid; o uuid; imp bigint; j jsonb; t timestamptz; r text := ''; steps int := 0; mx numeric := 0; ms numeric; n int;
begin
  select id into ua from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample — HR leftovers perf', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o, ua, 'hr_head');
  insert into hr.shift (org_id, name, is_default) values (o, 'General', true);
  insert into hr.employee (org_id, code, full_name, date_of_joining)
    select o, 'P' || g, 'Perf ' || g, '2024-01-01' from generate_series(1, 1600) g;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  imp := hr.start_import(o, 'perf.csv', null, '{}');
  -- one chunk of 1000 rows through the real function
  t := clock_timestamp();
  j := hr.import_punches(o, imp, (select jsonb_agg(jsonb_build_object('code', 'P' || g, 'at', '2026-10-01T09:05:00+05:30')) from generate_series(1, 1000) g));
  r := r || format('1000-row chunk: %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  reset role;
  -- the rest of the month's punches straight in (2 a day for everyone), then the import's range is the month
  insert into hr.punch (org_id, employee_id, punched_at, source, import_id)
    select o, e.id, (d::date + time '09:00' + (random() * interval '20 minutes'))::timestamp at time zone 'Asia/Kolkata', 'import', imp
      from hr.employee e cross join generate_series('2026-10-02'::date, '2026-10-31', '1 day') d where e.org_id = o
    union all
    select o, e.id, (d::date + time '18:00' + (random() * interval '20 minutes'))::timestamp at time zone 'Asia/Kolkata', 'import', imp
      from hr.employee e cross join generate_series('2026-10-01'::date, '2026-10-31', '1 day') d where e.org_id = o;
  update hr.device_import set date_from = '2026-10-01', date_to = '2026-10-31' where id = imp;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  loop
    t := clock_timestamp();
    j := hr.finish_import_step(o, imp);
    ms := extract(epoch from clock_timestamp() - t) * 1000;
    mx := greatest(mx, ms); steps := steps + 1;
    exit when (j ->> 'done')::boolean or steps > 40;
  end loop;
  reset role;
  select count(*) into n from hr.attendance where org_id = o;
  raise exception 'PERF % % steps, slowest step % ms, % attendance rows', r, steps, round(mx), n;
end $$;
rollback;
