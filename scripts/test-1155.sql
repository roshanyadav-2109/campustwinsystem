-- Self-test for 1155 (Alumni keeps every column of an earlier list). Rolled back. Any failure raises 'FAIL ...'.
-- Two organisations, role visibility, Aadhaar and password, the same file twice, nothing lost.
begin;
do $$
declare
  ua uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  o1 uuid; o2 uuid; f1 bigint; f2 bigint; m1 bigint; m2 bigint; d bigint; r jsonb; n int; rows jsonb;
  heads jsonb := '["Name","Email","Remarks","Adhar Number","Caste","Password"]';
  match jsonb := '["full_name","email","extra","extra","extra","out"]';
begin
  insert into auth.users (id, email, aud, role)
  select u, 'qa-1155-' || i || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, uf, ux, us]) with ordinality t(u, i);
  insert into core.organisation (name, kind) values ('Sample — Keep alum one', 'college') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — Keep alum two', 'college') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, ua, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into alum.role_grant (org_id, user_id, role) values (o1, ua, 'office_admin'), (o1, uf, 'finance'), (o2, ux, 'office_admin')
    on conflict do nothing;
  insert into alum.member (org_id, full_name, email, status, source) values (o1, 'Sample Ravi', 'ravi-1155@example.com', 'verified', 'admin') returning id into m2;

  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'raw', '["Sample Asha","asha-1155@example.com","Loved hostel","1234 5678 9012","Sample","abc123"]'::jsonb,
      'v', '{"full_name":"Sample Asha","email":"asha-1155@example.com"}'::jsonb,
      'extras', '[{"heading":"Remarks","value":"Loved hostel"},{"heading":"Adhar Number","value":"1234 5678 9012"},{"heading":"Caste","value":"Sample"},{"heading":"Password","value":"abc123"}]'::jsonb),
    -- no email and no roll number: only the received row can recognise it next time
    jsonb_build_object('line', 3, 'raw', '["Sample Name Only","","Quiet","","",""]'::jsonb,
      'v', '{"full_name":"Sample Name Only"}'::jsonb, 'extras', '[{"heading":"Remarks","value":"Quiet"}]'::jsonb),
    -- the email is Ravi's but the name is not
    jsonb_build_object('line', 4, 'raw', '["Other Person","ravi-1155@example.com","Not Ravi","","",""]'::jsonb,
      'v', '{"full_name":"Other Person","email":"ravi-1155@example.com"}'::jsonb, 'extras', '[{"heading":"Remarks","value":"Not Ravi"}]'::jsonb),
    jsonb_build_object('line', 5, 'raw', '["","","No name","","",""]'::jsonb, 'v', '{}'::jsonb, 'extras', '[{"heading":"Remarks","value":"No name"}]'::jsonb));

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  f1 := alum.import_file_open(o1, 'old-alumni.csv', heads, match);
  r := alum.import_keep(f1, rows);
  if (r ->> 'inserted')::int <> 2 or (r ->> 'error_count')::int <> 1 or (r ->> 'details')::int <> 4 then raise exception 'FAIL 1: %', r; end if;
  if (select count(*) from alum.kept_row where file_id = f1) <> 4 then raise exception 'FAIL 1: rows not all kept'; end if;
  if (select raw ->> 3 from alum.kept_row where file_id = f1 and line = 2) <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the row'; end if;
  if (select raw ->> 5 from alum.kept_row where file_id = f1 and line = 2) <> '' then raise exception 'FAIL 2: password kept'; end if;
  select id into m1 from alum.member where org_id = o1 and email = 'asha-1155@example.com';
  if (select value from alum.member_detail where member_id = m1 and heading = 'Adhar Number') <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the detail'; end if;
  if exists (select 1 from alum.member_detail where heading ilike 'password') then raise exception 'FAIL 2: password detail'; end if;
  if exists (select 1 from alum.member_detail where member_id = m2) then raise exception 'FAIL 3: details on another person'; end if;
  if (select d2.value from alum.member_detail d2 join alum.member m on m.id = d2.member_id where m.org_id = o1 and m.full_name = 'Sample Name Only') <> 'Quiet' then
    raise exception 'FAIL 3: name-only row lost its column'; end if;

  -- the same file again
  f2 := alum.import_file_open(o1, 'old-alumni.csv', heads, match);
  r := alum.import_keep(f2, rows);
  if (r ->> 'inserted')::int <> 0 or (r ->> 'details')::int <> 0 then raise exception 'FAIL 4: same file twice %', r; end if;
  if (select count(*) from alum.member where org_id = o1) <> 3 then raise exception 'FAIL 4: duplicated'; end if;
  perform alum.import_map_save(o1, '{"remarks":"extra"}');

  -- finance: ordinary details only, no files, no changes
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (select count(*) from alum.member_detail) <> 2 then raise exception 'FAIL 5: finance sees %', (select count(*) from alum.member_detail); end if;
  if exists (select 1 from alum.kept_file) or exists (select 1 from alum.kept_row) or exists (select 1 from alum.import_map) then raise exception 'FAIL 5: finance sees files'; end if;
  begin perform alum.member_detail_save(o1, m1, '{}'); raise exception 'FAIL 5: finance saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.import_file_open(o1, 'x', '[]', '[]'); raise exception 'FAIL 5: finance imports'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.import_keep(f1, rows); raise exception 'FAIL 5: finance adds rows'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- someone with no office role, and the other organisation
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from alum.member_detail) or exists (select 1 from alum.kept_row) then raise exception 'FAIL 6: outsider sees'; end if;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from alum.member_detail) or exists (select 1 from alum.kept_file) or exists (select 1 from alum.kept_row) or exists (select 1 from alum.import_map) then
    raise exception 'FAIL 7: another organisation sees them'; end if;
  begin perform alum.member_detail_save(o1, m1, '{}'); raise exception 'FAIL 7: saved another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.import_file_open(o1, 'x', '[]', '[]'); raise exception 'FAIL 7: opened in another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.import_keep(f1, rows); raise exception 'FAIL 7: wrote into another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  select id into d from alum.member_detail where member_id = m1 and heading = 'Remarks';
  n := alum.member_detail_save(o1, m1, jsonb_build_object(d::text, ''));
  if n <> 1 or exists (select 1 from alum.member_detail where id = d) then raise exception 'FAIL 8: remove'; end if;
  f2 := alum.import_file_open(o1, 'old-alumni.csv', heads, match);
  perform alum.import_keep(f2, rows);
  if exists (select 1 from alum.member_detail where id = d) then raise exception 'FAIL 8: removed detail came back'; end if;

  reset role;
  update alum.member set erased_at = now() where id = m1;
  if exists (select 1 from alum.member_detail where member_id = m1) or exists (select 1 from alum.kept_row where member_id = m1 and raw <> '[]'::jsonb) then
    raise exception 'FAIL 9: erased person still held'; end if;
  if has_function_privilege('anon', 'alum.import_keep(bigint,jsonb,text)', 'execute')
     or has_table_privilege('authenticated', 'alum.member_detail', 'insert') then raise exception 'FAIL 10: grants'; end if;
  raise notice 'test-1155 OK';
end $$;
rollback;
