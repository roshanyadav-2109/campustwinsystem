-- Self-test for 1104 (company feedback on a drive). Run after the migration, inside a transaction that is rolled back.
do $$
declare
  uh uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); ur2 uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); c1 bigint; c2 bigint; d1 bigint; n int;
begin
  insert into auth.users (id, email, aud, role) select u, 'qa-plc1104-' || substr(u::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uv, us, ur, ur2, uo]) u;
  insert into core.organisation (id, name) values (o1, 'Sample 1104'), (o2, 'Sample 1104 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, uo, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, user_id) values (o1, 'S1', 'S', us);
  insert into plc.company (org_id, name) values (o1, 'C1') returning id into c1;
  insert into plc.company (org_id, name) values (o1, 'C2') returning id into c2;
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'D1', 'completed') returning id into d1;
  insert into plc.drive_share (org_id, drive_id, open) values (o1, d1, true);
  insert into plc.recruiter_user (org_id, company_id, user_id, role, active) values (o1, c1, ur, 'company_admin', true), (o1, c2, ur2, 'company_admin', true);

  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.drive_feedback_get(o1, d1); raise exception 'FAIL 1: student read'; exception when insufficient_privilege then null; end;
  begin perform plc.drive_feedback_save(o1, d1, 5, null, null); raise exception 'FAIL 1b: student wrote'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur2, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.drive_feedback_get(o1, d1); raise exception 'FAIL 2: another company read'; exception when insufficient_privilege then null; end;
  begin perform plc.drive_feedback_save(o1, d1, 1, null, null); raise exception 'FAIL 2b: another company wrote'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.drive_feedback_get(o1, d1); raise exception 'FAIL 3: other institution'; exception when insufficient_privilege then null; end;
  begin perform plc.drive_feedback_save(o2, d1, 1, null, null); raise exception 'FAIL 3b: through own institution'; exception when insufficient_privilege then null; end;
  reset role;

  -- the cell types it in; a viewer reads but cannot write
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.drive_feedback_save(o1, d1, 3, 'Basics', 'SQL');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  if (plc.drive_feedback_get(o1, d1)->>'rating')::int <> 3 then raise exception 'FAIL 4: viewer read'; end if;
  begin perform plc.drive_feedback_save(o1, d1, 5, null, null); raise exception 'FAIL 4b: viewer wrote'; exception when insufficient_privilege then null; end;
  reset role;

  -- the company writes its own, which the cell can then not change
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.drive_feedback_save(o1, d1, 9, null, null); raise exception 'FAIL 5: rating 9'; exception when invalid_parameter_value then null; end;
  perform plc.drive_feedback_save(o1, d1, 4, 'Good projects', 'Communication');
  if not (plc.drive_feedback_get(o1, d1)->>'from_company')::boolean then raise exception 'FAIL 6: not marked'; end if;
  begin select count(*) into n from plc.drive_feedback; raise exception 'FAIL 7: direct read'; exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.drive_feedback_save(o1, d1, 1, null, null); raise exception 'FAIL 8: cell rewrote the company'; exception when invalid_parameter_value then null; end;
  reset role;
  if has_function_privilege('anon', 'plc.drive_feedback_get(uuid,bigint)', 'execute') or has_function_privilege('anon', 'plc.drive_feedback_save(uuid,bigint,integer,text,text)', 'execute') then raise exception 'FAIL 9: anon'; end if;
  raise notice 'test-1104 OK';
end $$;
