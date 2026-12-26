-- Self-test for 1100 (interview experiences). Run after the migration, inside a transaction that is rolled back.
do $$
declare
  uh uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ur uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); c1 bigint; c2 bigint; d1 bigint; j1 bigint; sa bigint; sb bigint; x bigint; r jsonb; n int;
begin
  insert into auth.users (id, email, aud, role) select u, 'qa-plc1100-' || substr(u::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, uv, us, ur, uo, ux]) u;
  insert into core.organisation (id, name) values (o1, 'Sample 1100'), (o2, 'Sample 1100 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, uo, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'SA', 'Writer', 'BTech', 2027, us) returning id into sa;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'SB', 'Reader', 'BTech', 2028, ur) returning id into sb;
  insert into plc.company (org_id, name) values (o1, 'C1') returning id into c1;
  insert into plc.company (org_id, name) values (o1, 'C2') returning id into c2;
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'D1', 'in_progress') returning id into d1;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c1, d1, 'J1', 'open') returning id into j1;
  insert into plc.application (org_id, job_id, student_id, status) values (o1, j1, sa, 'shortlisted');

  -- the student writes about a company they applied to, and not about another
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(plc.experience_companies(o1)) <> 1 then raise exception 'FAIL 1: companies'; end if;
  x := plc.experience_save(o1, c1, 'Developer', 'Test, then two interviews', 'Arrays', null, 2, true, false);
  begin perform plc.experience_save(o1, c2, 'Developer', 'x', null, null, 2, true, false); raise exception 'FAIL 2: wrote about another company';
  exception when insufficient_privilege then null; end;
  begin perform plc.experience_decide(o1, x, true, null); raise exception 'FAIL 3: student approved';
  exception when insufficient_privilege then null; end;
  begin select count(*) into n from plc.experience; raise exception 'FAIL 4: direct table read';
  exception when insufficient_privilege then null; end;
  reset role;

  -- nobody else sees it while it waits; a viewer cannot decide
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(plc.experiences(o1)) <> 0 then raise exception 'FAIL 5: waiting one visible to another student'; end if;
  begin perform plc.experience_remove(o1, x); raise exception 'FAIL 5b: removed another''s';
  exception when no_data_found then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  if jsonb_array_length(plc.experiences(o1)) <> 0 then raise exception 'FAIL 6: viewer sees waiting'; end if;
  begin perform plc.experience_decide(o1, x, true, null); raise exception 'FAIL 6b: viewer approved';
  exception when insufficient_privilege then null; end;
  reset role;

  -- other institution and a stranger are refused
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.experiences(o1); raise exception 'FAIL 7: other institution read';
  exception when insufficient_privilege then null; end;
  begin perform plc.experience_decide(o1, x, true, null); raise exception 'FAIL 7b: other institution approved';
  exception when insufficient_privilege then null; end;
  begin perform plc.experience_decide(o2, x, true, null); raise exception 'FAIL 7c: approved through own institution';
  exception when insufficient_privilege then null; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.experiences(o1); raise exception 'FAIL 8: stranger read';
  exception when insufficient_privilege then null; end;
  reset role;

  -- the head approves; the other student reads it without the name
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.experience_decide(o1, x, false, ''); raise exception 'FAIL 9: declined without a reason';
  exception when invalid_parameter_value then null; end;
  perform plc.experience_decide(o1, x, true, null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.experiences(o1);
  if jsonb_array_length(r) <> 1 or r->0->>'name' is not null or (r->0->>'mine')::boolean then raise exception 'FAIL 10: reader %', r; end if;
  reset role;
  if not exists (select 1 from plc.notification where user_id = us and kind = 'experience_approved' and href = '/s/experiences') then raise exception 'FAIL 11: not told'; end if;

  -- a rewrite goes back to waiting
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.experience_save(o1, c1, 'Developer', 'Changed', null, null, 3, null, true);
  if plc.experiences(o1)->0->>'status' <> 'pending' then raise exception 'FAIL 12: rewrite not rechecked'; end if;
  reset role;

  if has_function_privilege('anon', 'plc.experiences(uuid,text,bigint)', 'execute') or has_function_privilege('anon', 'plc.experience_save(uuid,bigint,text,text,text,text,integer,boolean,boolean)', 'execute') then
    raise exception 'FAIL 13: anon can execute'; end if;
  raise notice 'test-1100 OK';
end $$;
