-- Self-test for 1154 (Finance keeps every column of an earlier file). Rolled back. Any failure raises 'FAIL ...'.
-- Two organisations, role visibility, Aadhaar and password, the same file twice, nothing lost.
begin;
do $$
declare
  uo uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uu uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid; o2 uuid; f1 bigint; f2 bigint; f3 bigint; p1 bigint; d bigint; r jsonb; n int;
  heads jsonb := '["admission_no","name","phone","Remarks","Adhar Number","Caste","Password"]';
  match jsonb := '["admission_no","name","phone","extra","extra","extra","out"]';
  rows jsonb;
begin
  insert into auth.users (id, email, aud, role)
  select u, 'qa-1154-' || i || '@example.com', 'authenticated', 'authenticated' from unnest(array[uo, ua, uc, uu, ux]) with ordinality t(u, i);
  insert into core.organisation (name, kind) values ('Sample — Keep fin one', 'school') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — Keep fin two', 'school') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'finance', 'active'), (o2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, uo, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (o1, ua, 'accountant'), (o1, uc, 'cashier'), (o1, uu, 'auditor');

  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'admission_no', 'A1', 'name', 'Sample Meena', 'phone', '9000000000',
      'raw', '["A1","Sample Meena","9000000000","Bus stop 4","1234-5678-9012","Sample","abc123"]'::jsonb,
      'extras', '[{"heading":"Remarks","value":"Bus stop 4"},{"heading":"Adhar Number","value":"1234-5678-9012"},{"heading":"Caste","value":"Sample"},{"heading":"Password","value":"abc123"}]'::jsonb),
    jsonb_build_object('line', 3, 'admission_no', '', 'name', 'No Number', 'raw', '["","No Number","","","","",""]'::jsonb),
    jsonb_build_object('line', 4, 'admission_no', 'A1', 'name', 'Sample Meena', 'raw', '["A1","Sample Meena","","","","",""]'::jsonb));

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  f1 := fin.kept_open(o1, 'payers', 'old-students.csv', heads, match);
  r := fin.import_payers(f1, rows);
  if (r ->> 'added')::int <> 1 or (r ->> 'failed')::int <> 2 or (r ->> 'details')::int <> 3 then raise exception 'FAIL 1: %', r; end if;
  if (select count(*) from fin.kept_row where file_id = f1) <> 3 then raise exception 'FAIL 1: rows not all kept'; end if;
  if (select raw ->> 4 from fin.kept_row where file_id = f1 and line = 2) <> 'XXXX-XXXX-9012' then raise exception 'FAIL 2: Aadhaar kept in the row'; end if;
  if (select raw ->> 6 from fin.kept_row where file_id = f1 and line = 2) <> '' then raise exception 'FAIL 2: password kept'; end if;
  select id into p1 from fin.payer where org_id = o1 and admission_no = 'A1';
  if (select value from fin.payer_detail where payer_id = p1 and heading = 'Adhar Number') <> 'XXXX-XXXX-9012' then raise exception 'FAIL 2: Aadhaar kept in the detail'; end if;
  if exists (select 1 from fin.payer_detail where heading ilike 'password') then raise exception 'FAIL 2: password detail'; end if;

  -- the same file again, then another student under the same number with another phone
  f2 := fin.kept_open(o1, 'payers', 'old-students.csv', heads, match);
  r := fin.import_payers(f2, rows);
  if (r ->> 'added')::int <> 0 or (r ->> 'there')::int <> 1 or (r ->> 'details')::int <> 0 then raise exception 'FAIL 3: same file twice %', r; end if;
  f3 := fin.kept_open(o1, 'payers', 'other.csv', heads, match);
  r := fin.import_payers(f3, '[{"line":2,"admission_no":"A1","name":"Someone Else","phone":"9111111111","raw":["A1","Someone Else","9111111111"],"extras":[{"heading":"Remarks","value":"not hers"}]}]');
  if (r ->> 'failed')::int <> 1 or (select phone from fin.payer where id = p1) <> '9000000000'
     or (select value from fin.payer_detail where payer_id = p1 and heading = 'Remarks') <> 'Bus stop 4' then raise exception 'FAIL 3: another student overwrote'; end if;
  perform fin.import_map_save(o1, 'payers', '{"remarks":"extra"}');

  -- a list of the books
  f3 := fin.kept_open(o1, 'parties', 'vendors.csv', '["name","Vendor UID no"]', '["name","extra"]');
  perform fin.kept_rows(f3, '[{"line":2,"raw":["Sample Vendor","1234 5678 9012"]}]');
  if (select raw ->> 1 from fin.kept_row where file_id = f3) <> 'XXXX XXXX 9012' then raise exception 'FAIL 4: list row'; end if;

  -- the cashier: ordinary details only, no files, no changes
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (select count(*) from fin.payer_detail) <> 1 then raise exception 'FAIL 5: cashier sees %', (select count(*) from fin.payer_detail); end if;
  if exists (select 1 from fin.kept_file) or exists (select 1 from fin.kept_row) or exists (select 1 from fin.import_map) then raise exception 'FAIL 5: cashier sees files'; end if;
  begin perform fin.payer_detail_save(o1, p1, '{}'); raise exception 'FAIL 5: cashier saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.kept_open(o1, 'payers', 'x', '[]', '[]'); raise exception 'FAIL 5: cashier imports'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- the auditor reads and never changes
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uu, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (select count(*) from fin.payer_detail) <> 3 then raise exception 'FAIL 6: auditor details'; end if;
  select id into d from fin.payer_detail where heading = 'Remarks';
  begin perform fin.payer_detail_save(o1, p1, jsonb_build_object(d::text, 'x')); raise exception 'FAIL 6: auditor saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.import_payers(f1, rows); raise exception 'FAIL 6: auditor imports'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- the other organisation
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from fin.payer_detail) or exists (select 1 from fin.kept_file) or exists (select 1 from fin.kept_row) or exists (select 1 from fin.import_map) then
    raise exception 'FAIL 7: another organisation sees them'; end if;
  begin perform fin.kept_rows(f3, '[]'); raise exception 'FAIL 7: wrote into another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.payer_detail_save(o1, p1, '{}'); raise exception 'FAIL 7: saved another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform fin.kept_open(o1, 'payers', 'x', '[]', '[]'); raise exception 'FAIL 7: opened in another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  n := fin.payer_detail_save(o1, p1, jsonb_build_object(d::text, ''));
  if n <> 1 or exists (select 1 from fin.payer_detail where id = d) then raise exception 'FAIL 8: remove'; end if;
  f2 := fin.kept_open(o1, 'payers', 'old-students.csv', heads, match);
  perform fin.import_payers(f2, rows);
  if exists (select 1 from fin.payer_detail where id = d) then raise exception 'FAIL 8: removed detail came back'; end if;
  reset role;
  if has_function_privilege('anon', 'fin.import_payers(bigint,jsonb)', 'execute')
     or has_table_privilege('authenticated', 'fin.payer_detail', 'insert') then raise exception 'FAIL 9: grants'; end if;
  raise notice 'test-1154 OK';
end $$;
rollback;
