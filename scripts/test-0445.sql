-- Self-test for 0445 (Placement G: scope resolved once per transaction, H2; company-scoped applications, M3 part).
--   python scripts/dry-run.py supabase/migrations/0445_plc_g_scope_perf.sql scripts/test-0445.sql
--   Timings: python scripts/dry-run.py scripts/test-0445-perf.sql (30,000 students; prints TIMINGS)
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); uk uuid := gen_random_uuid(); uv uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); c1 bigint; c2 bigint; j1 bigint; j2 bigint; sa bigint; sb bigint; n int;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plcg5-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uc, uf, uk, uv]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc G scope');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner');
  insert into plc.student (org_id, roll_number, full_name, programme, department, campus, batch_year) values (o1, 'SA', 'A', 'BTech', 'CSE', 'North', 2027) returning id into sa;
  insert into plc.student (org_id, roll_number, full_name, programme, department, campus, batch_year) values (o1, 'SB', 'B', 'MBA', 'Mgmt', 'South', 2027) returning id into sb;
  insert into plc.company (org_id, name) values (o1, 'C1') returning id into c1;
  insert into plc.company (org_id, name) values (o1, 'C2') returning id into c2;
  insert into plc.job (org_id, company_id, title, status) values (o1, c1, 'J1', 'open') returning id into j1;
  insert into plc.job (org_id, company_id, title, status) values (o1, c2, 'J2', 'open') returning id into j2;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, sa), (o1, j1, sb), (o1, j2, sa), (o1, j2, sb);
  insert into plc.role_grant (org_id, user_id, role, scope) values
    (o1, uc, 'coordinator', '{"programmes":["BTech"]}'), (o1, uf, 'faculty_coordinator', '{"departments":["Mgmt"]}'),
    (o1, uk, 'coordinator', jsonb_build_object('companies', jsonb_build_array(c1))), (o1, uv, 'viewer', '{}');

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from plc.student where org_id = o1) <> 2 then raise exception 'FAIL 1a: head'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select array_agg(roll_number) from plc.student where org_id = o1) <> array['SA'] then raise exception 'FAIL 1b: programme coordinator'; end if;
  -- unchanged from 0406: a coordinator without companies in the grant runs every drive, so sees every application
  if (select count(*) from plc.application where org_id = o1) <> 4 then raise exception 'FAIL 1c: programme coordinator applications'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select array_agg(roll_number) from plc.student where org_id = o1) <> array['SB'] then raise exception 'FAIL 1d: faculty coordinator'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from plc.student where org_id = o1) then raise exception 'FAIL 1e: viewer reads students'; end if;
  reset role;
  -- M3: a company-scoped coordinator sees applications to its companies only
  perform set_config('request.jwt.claims', json_build_object('sub', uk, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.application where org_id = o1;
  if n <> 2 or exists (select 1 from plc.application where job_id = j2) then raise exception 'FAIL 2a: company-scoped coordinator sees % applications', n; end if;
  reset role;
  -- a grant changed in the same transaction is seen at once (cache generation)
  update plc.role_grant set scope = '{"programmes":["MBA"]}' where org_id = o1 and user_id = uc and role = 'coordinator';
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select array_agg(roll_number) from plc.student where org_id = o1) <> array['SB'] then raise exception 'FAIL 3a: stale scope after grant change'; end if;
  reset role;
  delete from plc.role_grant where org_id = o1 and user_id = uc;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from plc.student where org_id = o1) then raise exception 'FAIL 3b: scope kept after grant removed'; end if;
  reset role;
  raise notice 'test-0445 passed';
end $$;
