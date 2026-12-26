-- Self-test for 1102 (remind eligible students). Run after 1100 and 1102, inside a transaction that is rolled back.
do $$
declare
  uh uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); c1 bigint; d1 bigint; j1 bigint; s1 bigint; s2 bigint; r jsonb; n int;
begin
  insert into auth.users (id, email, aud, role) select u, 'qa-plc1102-' || substr(u::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uv, u1, u2, uo]) u;
  insert into core.organisation (id, name) values (o1, 'Sample 1102'), (o2, 'Sample 1102 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, uo, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'S1', 'Applied', 'BTech', 2027, u1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'S2', 'Waiting', 'BTech', 2027, u2) returning id into s2;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'S3', 'No login', 'BTech', 2027);
  insert into plc.company (org_id, name) values (o1, 'C1') returning id into c1;
  insert into plc.drive (org_id, company_id, title, status, registration_deadline) values (o1, c1, 'D1', 'registration_open', now() + interval '2 days') returning id into d1;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c1, d1, 'J1', 'open') returning id into j1;
  insert into plc.application (org_id, job_id, student_id, status) values (o1, j1, s1, 'registered');

  -- a viewer, a student and another institution are refused
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.job_remind(o1, j1); raise exception 'FAIL 1: viewer reminded'; exception when insufficient_privilege then null; end;
  begin perform plc.job_waiting(o1, j1); raise exception 'FAIL 1b: viewer counted'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.job_remind(o1, j1); raise exception 'FAIL 2: student reminded'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.job_remind(o1, j1); raise exception 'FAIL 3: other institution'; exception when insufficient_privilege then null; end;
  begin perform plc.job_remind(o2, j1); raise exception 'FAIL 3b: through own institution'; exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.job_waiting(o1, j1);
  if (r->>'eligible')::int <> 3 or (r->>'applied')::int <> 1 or (r->>'waiting')::int <> 1 or (r->>'no_login')::int <> 1 or r->>'last_at' is not null then raise exception 'FAIL 4: %', r; end if;
  n := plc.job_remind(o1, j1);
  if n <> 1 then raise exception 'FAIL 5: reminded %', n; end if;
  begin perform plc.job_remind(o1, j1); raise exception 'FAIL 6: twice in a day'; exception when invalid_parameter_value then null; end;
  reset role;
  if (select count(*) from plc.notification where org_id = o1 and kind = 'apply_reminder' and user_id = u2 and href = '/s/drives') <> 1
     or exists (select 1 from plc.notification where org_id = o1 and kind = 'apply_reminder' and user_id <> u2) then raise exception 'FAIL 7: wrong people'; end if;

  update plc.drive set status = 'in_progress' where id = d1;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.job_remind(o1, j1); raise exception 'FAIL 8: closed job'; exception when invalid_parameter_value then null; end;
  reset role;
  if has_function_privilege('anon', 'plc.job_remind(uuid,bigint)', 'execute') or has_function_privilege('authenticated', 'plc._c_job_waiting(uuid,bigint)', 'execute') then raise exception 'FAIL 9: rights'; end if;
  raise notice 'test-1102 OK';
end $$;
