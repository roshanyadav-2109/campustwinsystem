-- Self-test for 1153 (HR keeps every column of an earlier file). Rolled back. Any failure raises 'FAIL ...'.
-- Two organisations, role visibility, Aadhaar and password, the same file twice, nothing lost.
begin;
do $$
declare
  uh uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); up uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  o1 uuid; o2 uuid; e1 bigint; e2 bigint; j1 bigint; j2 bigint; jo bigint; r jsonb; n int; d bigint; dpay bigint;
  heads jsonb := '["Employee number","Full name","Remarks","Adhar No","Caste","Old bank account","Basic salary","Login password","PAN"]';
  match jsonb := '["code","full_name","extra","extra","extra","extra","extra","out","pan"]';
  rows jsonb;
begin
  insert into auth.users (id, email, aud, role)
  select u, 'qa-1153-' || i || '@example.com', 'authenticated', 'authenticated' from unnest(array[uh, ue, up, us, ux, uo]) with ordinality t(u, i);
  insert into core.organisation (name, kind) values ('Sample — Keep HR one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — Keep HR two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uh, 'owner', 'active'), (o2, uo, 'owner', 'active');
  insert into hr.role_grant (org_id, user_id, role) values (o1, uh, 'hr_head'), (o1, ue, 'hr_exec'), (o1, up, 'payroll'), (o2, uo, 'hr_head');
  insert into hr.employee (org_id, code, full_name, user_id) values (o1, 'E1', 'Sample Asha', us) returning id into e1;
  insert into hr.employee (org_id, code, full_name, user_id) values (o1, 'E2', 'Sample Ravi', ux) returning id into e2;
  insert into hr.employee (org_id, code, full_name) values (o2, 'E1', 'Sample Asha');

  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'outcome', 'saved', 'code', 'E1', 'name', 'Sample Asha',
      'raw', '["E1","Sample Asha","Good with labs","1234 5678 9012","Sample","00112233445566","45000","secret123","ABCDE1234F"]'::jsonb,
      'extras', '[{"heading":"Remarks","value":"Good with labs"},{"heading":"Adhar No","value":"1234 5678 9012"},{"heading":"Caste","value":"Sample"},
                  {"heading":"Old bank account","value":"00112233445566"},{"heading":"Basic salary","value":"45000"},{"heading":"Login password","value":"secret123"}]'::jsonb),
    -- the number is someone else's: nothing may land on Ravi
    jsonb_build_object('line', 3, 'outcome', 'error', 'note', 'Employee number already exists', 'code', 'E2', 'name', 'Another Person',
      'raw', '["E2","Another Person","Not Ravi","","","","","",""]'::jsonb, 'extras', '[{"heading":"Remarks","value":"Not Ravi"}]'::jsonb));

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  j1 := hr.import_start(o1, 'old-staff.csv', 2);
  r := hr.import_keep(j1, 'employees', heads, match, rows);
  if (r ->> 'details')::int <> 5 then raise exception 'FAIL 1: details %', r; end if;
  if (select count(*) from hr.import_file where job_id = j1) <> 2 then raise exception 'FAIL 1: rows not all kept'; end if;
  if (select raw ->> 3 from hr.import_file where job_id = j1 and line = 2) <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the row'; end if;
  if (select raw ->> 7 from hr.import_file where job_id = j1 and line = 2) <> '' then raise exception 'FAIL 2: password kept'; end if;
  if (select raw ->> 8 from hr.import_file where job_id = j1 and line = 2) <> 'XXXXXX234F' then raise exception 'FAIL 2: PAN kept in full'; end if;
  if (select value from hr.employee_detail where employee_id = e1 and heading = 'Adhar No') <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the detail'; end if;
  if exists (select 1 from hr.employee_detail where heading ilike '%password%') then raise exception 'FAIL 2: password detail'; end if;
  if exists (select 1 from hr.employee_detail where employee_id = e2) then raise exception 'FAIL 3: details on the wrong person'; end if;

  -- the same file again
  j2 := hr.import_start(o1, 'old-staff.csv', 0);
  r := hr.import_keep(j2, 'employees', heads, match, rows);
  r := hr.import_keep(j2, 'employees', heads, match, rows);
  if (r ->> 'details')::int <> 0 or (select count(*) from hr.employee_detail where org_id = o1) <> 5 then raise exception 'FAIL 4: same file twice'; end if;
  if (select count(*) from hr.import_file where job_id = j2) <> 2 then raise exception 'FAIL 4: same part twice'; end if;
  perform hr.import_map_save(o1, 'employees', '{"remarks":"extra"}');

  -- the HR executive: everything but pay; may not change pay
  select id into dpay from hr.employee_detail where employee_id = e1 and heading = 'Basic salary';
  select id into d from hr.employee_detail where employee_id = e1 and heading = 'Remarks';
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from hr.employee_detail where level = 'pay') then raise exception 'FAIL 5: exec sees pay'; end if;
  if (select count(*) from hr.employee_detail where employee_id = e1) <> 4 then raise exception 'FAIL 5: exec details'; end if;
  if exists (select 1 from hr.import_file where job_id = j1) then raise exception 'FAIL 5: exec reads a file they did not bring'; end if;
  n := hr.detail_save(e1, jsonb_build_object(dpay::text, '1', d::text, ''));
  if n <> 1 then raise exception 'FAIL 5: exec saved %', n; end if;

  -- payroll sees pay
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not exists (select 1 from hr.employee_detail where id = dpay) then raise exception 'FAIL 6: payroll does not see pay'; end if;

  -- the person sees their own; another staff member sees nothing of it
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  if (select count(*) from hr.employee_detail where employee_id = e1) <> 4 then raise exception 'FAIL 7: own details'; end if;
  if exists (select 1 from hr.import_file) or exists (select 1 from hr.import_map) then raise exception 'FAIL 7: staff sees files'; end if;
  begin perform hr.detail_save(e1, '{}'); raise exception 'FAIL 7: staff saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from hr.employee_detail) then raise exception 'FAIL 7: another staff member sees kept details'; end if;

  -- the other organisation
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from hr.employee_detail) or exists (select 1 from hr.import_file) or exists (select 1 from hr.import_map) then
    raise exception 'FAIL 8: another organisation sees them'; end if;
  begin perform hr.import_keep(j1, 'employees', heads, match, rows); raise exception 'FAIL 8: wrote into another organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.detail_save(e1, '{}'); raise exception 'FAIL 8: saved another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.import_map_save(o1, 'employees', '{"a":"out"}'); raise exception 'FAIL 8: matching of another organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- a removed detail stays removed when the same file comes again
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  perform hr.import_keep(j2, 'employees', heads, match, rows);
  if exists (select 1 from hr.employee_detail where id = d) then raise exception 'FAIL 9: removed detail came back'; end if;

  -- opening balances: every unknown column there is a pay figure; only saved rows
  jo := hr.opening_start(o1, 'old-balances.csv', 1);
  r := hr.import_keep(jo, 'opening', '["Employee number","Old gratuity note"]', '["code","extra"]',
    '[{"line":2,"outcome":"saved","code":"E2","raw":["E2","due"],"extras":[{"heading":"Old note","value":"due"}]},
      {"line":3,"outcome":"error","code":"E1","raw":["E1","x"],"extras":[{"heading":"Refused","value":"x"}]}]');
  if (select level from hr.employee_detail where employee_id = e2 and heading = 'Old note') <> 'pay' then raise exception 'FAIL 10: opening level'; end if;
  if exists (select 1 from hr.employee_detail where heading = 'Refused') then raise exception 'FAIL 10: refused row attached'; end if;
  reset role;
  if has_function_privilege('anon', 'hr.import_keep(bigint,text,jsonb,jsonb,jsonb)', 'execute')
     or has_table_privilege('authenticated', 'hr.employee_detail', 'insert') then raise exception 'FAIL 11: grants'; end if;
  raise notice 'test-1153 OK';
end $$;
rollback;
