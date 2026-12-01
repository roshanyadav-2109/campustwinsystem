-- Timing probe for review H2 / gap item 11 (rolled back; prints timings in the error text). Run:
--   python scripts/dry-run.py [migration.sql] scripts/test-0445-perf.sql
-- 30,000 students (5 programmes x 2 campuses), one job with 5,000 applications, a policy that applies on eligibility.
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); c1 bigint; d1 bigint; j1 bigint; p1 bigint; t timestamptz; out text := ''; n bigint; x jsonb;
begin
  insert into auth.users (id, email, aud, role) select u, 'qa-perf-' || substr(u::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uc, uv]) u;
  insert into core.organisation (id, name) values (o1, 'Sample — plc perf');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{"programmes":["P1","P2"]}'), (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, branch, campus, department, batch_year, cgpa, status, email)
  select o1, 'PF' || g, 'Student ' || g, 'P' || (g % 5), 'B' || (g % 7), 'C' || (g % 2), 'D' || (g % 4), 2026 + (g % 2), 5 + (g % 50) / 10.0,
         case when g % 20 = 0 then 'placed' when g % 97 = 0 then 'opted_out' else 'active' end, 'pf' || g || '@perf.example'
    from generate_series(1, 30000) g;
  insert into plc.company (org_id, name) values (o1, 'Perf Co') returning id into c1;
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'Perf drive', 'in_progress') returning id into d1;
  insert into plc.job (org_id, company_id, drive_id, title, status, ctc_max) values (o1, c1, d1, 'Perf job', 'open', 900000) returning id into j1;
  insert into plc.eligibility (org_id, job_id, rules) values (o1, j1, '{"min_cgpa": 6, "apply_policy": true, "batch_years": [2026]}');
  insert into plc.application (org_id, job_id, student_id) select o1, j1, s.id from plc.student s where s.org_id = o1 and s.batch_year = 2026 order by s.id limit 5000;
  insert into plc.offer (org_id, student_id, company_id, kind, title, ctc_total, status, source)
  select o1, s.id, c1, 'offer', 'Perf', 600000 + (s.id % 10) * 50000, 'accepted', 'office' from plc.student s where s.org_id = o1 and s.status = 'placed';
  analyze plc.student; analyze plc.application; analyze plc.offer;

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  p1 := plc.save_policy(o1, null, 'Perf', 2026, '{"max_offers":1}'); perform plc.activate_policy(p1);
  t := clock_timestamp(); select count(*) into n from plc.student_list(o1, null, null, null, null, null, 50, 0); out := out || format('head student_list %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.student_list(o1, 'Student 29', null, null, null, null, 50, 0); out := out || format('head student_list search %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.eligible(j1); out := out || format('head eligible %s ms (%s rows); ', round(extract(epoch from clock_timestamp() - t) * 1000), n);
  t := clock_timestamp(); x := plc.eligibility_preview(j1, '{"min_cgpa": 6, "apply_policy": true}', 100); out := out || format('head eligibility_preview %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.applications_list(o1, null, null, d1, null, 500, 0); out := out || format('head applications_list(drive,500) %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.job_applications(j1, null, 200, 0); out := out || format('head job_applications %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.student; out := out || format('head count via RLS %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); x := plc.report_placement(o1, 2026); out := out || format('head report_placement %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.policy_block_set(o1, 900000, 'offer'); out := out || format('head policy_block_set %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  t := clock_timestamp(); select count(*) into n from plc.student_list(o1, null, null, null, null, null, 50, 0); out := out || format('coord student_list %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.eligible(j1); out := out || format('coord eligible %s ms (%s rows); ', round(extract(epoch from clock_timestamp() - t) * 1000), n);
  t := clock_timestamp(); x := plc.eligibility_preview(j1, '{"min_cgpa": 6, "apply_policy": true}', 100); out := out || format('coord eligibility_preview %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.applications_list(o1, null, null, d1, null, 500, 0); out := out || format('coord applications_list %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.job_applications(j1, null, 200, 0); out := out || format('coord job_applications %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  t := clock_timestamp(); select count(*) into n from plc.student; out := out || format('coord count via RLS %s ms (%s); ', round(extract(epoch from clock_timestamp() - t) * 1000), n);
  t := clock_timestamp(); x := plc.report_placement(o1, 2026); out := out || format('coord report_placement %s ms; ', round(extract(epoch from clock_timestamp() - t) * 1000));
  reset role;
  raise exception 'TIMINGS %', out;
end $$;
