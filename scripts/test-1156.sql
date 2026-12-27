-- Self-test for 1156 (Placement keeps every column of an earlier list). Rolled back. Any failure raises 'FAIL ...'.
-- Two organisations, role visibility and a coordinator's scope, Aadhaar and password, the same file twice, nothing lost.
begin;
do $$
declare
  ua uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  o1 uuid; o2 uuid; f1 bigint; f2 bigint; q1 bigint; s1 bigint; s2 bigint; d bigint; qid bigint; r jsonb; n int; rows jsonb; qrows jsonb;
  heads jsonb := '["Roll","Name","Remarks","Adhar Number","Caste","Password"]';
  match jsonb := '["roll_number","full_name","extra","extra","extra","out"]';
begin
  insert into auth.users (id, email, aud, role)
  select u, 'qa-1156-' || i || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, uc, uv, ux, us]) with ordinality t(u, i);
  insert into core.organisation (name, kind) values ('Sample — Keep plc one', 'college') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — Keep plc two', 'college') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, ua, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{"programmes":["B.Tech"]}'), (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme) values (o1, 'R2', 'Sample Ravi', 'B.Tech') returning id into s2;

  rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'raw', '["R1","Sample Asha","Plays chess","1234 5678 9012","Sample","abc123"]'::jsonb,
      'v', '{"roll_number":"R1","full_name":"Sample Asha","programme":"B.Tech"}'::jsonb,
      'extras', '[{"heading":"Remarks","value":"Plays chess"},{"heading":"Adhar Number","value":"1234 5678 9012"},{"heading":"Caste","value":"Sample"},{"heading":"Password","value":"abc123"}]'::jsonb),
    -- the roll number is Ravi's but the name is not
    jsonb_build_object('line', 3, 'raw', '["R2","Other Person","Not Ravi","","",""]'::jsonb,
      'v', '{"roll_number":"R2","full_name":"Other Person"}'::jsonb, 'extras', '[{"heading":"Remarks","value":"Not Ravi"}]'::jsonb),
    jsonb_build_object('line', 4, 'raw', '["","No Roll","x","","",""]'::jsonb, 'v', '{"full_name":"No Roll"}'::jsonb, 'extras', '[{"heading":"Remarks","value":"x"}]'::jsonb));

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  f1 := plc.import_file_open(o1, 'students', 'old-students.csv', heads, match);
  r := plc.import_keep(f1, rows);
  if (r ->> 'inserted')::int <> 1 or (r ->> 'error_count')::int <> 1 or (r ->> 'details')::int <> 3 then raise exception 'FAIL 1: %', r; end if;
  if (select count(*) from plc.kept_row where file_id = f1) <> 3 then raise exception 'FAIL 1: rows not all kept'; end if;
  if (select raw ->> 3 from plc.kept_row where file_id = f1 and line = 2) <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the row'; end if;
  if (select raw ->> 5 from plc.kept_row where file_id = f1 and line = 2) <> '' then raise exception 'FAIL 2: password kept'; end if;
  select id into s1 from plc.student where org_id = o1 and roll_number = 'R1';
  if (select value from plc.student_detail where student_id = s1 and heading = 'Adhar Number') <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the detail'; end if;
  if exists (select 1 from plc.student_detail where heading ilike 'password') then raise exception 'FAIL 2: password detail'; end if;
  if exists (select 1 from plc.student_detail where student_id = s2) then raise exception 'FAIL 3: details on another student'; end if;

  f2 := plc.import_file_open(o1, 'students', 'old-students.csv', heads, match);
  r := plc.import_keep(f2, jsonb_build_array(rows -> 0));
  if (r ->> 'inserted')::int <> 0 or (r ->> 'details')::int <> 0 then raise exception 'FAIL 4: same file twice %', r; end if;
  perform plc.import_map_save(o1, 'students', '{"remarks":"extra"}');

  -- questions: the same rows twice add once
  qrows := jsonb_build_array(
    jsonb_build_object('line', 2, 'raw', '["Sums","2+2","CO1"]'::jsonb,
      'v', '{"topic":"Sums","kind":"single","body":"2+2","options":["3","4"],"answer":[1]}'::jsonb, 'extras', '[{"heading":"Outcome","value":"CO1"}]'::jsonb),
    jsonb_build_object('line', 3, 'raw', '["","broken",""]'::jsonb, 'v', '{"body":"broken"}'::jsonb, 'extras', '[]'::jsonb));
  q1 := plc.import_file_open(o1, 'questions', 'bank.csv', '["topic","question","Outcome"]', '["topic","body","extra"]');
  r := plc.question_keep(q1, qrows);
  if (r ->> 'inserted')::int <> 1 or (r ->> 'error_count')::int <> 1 or (r ->> 'details')::int <> 1 then raise exception 'FAIL 5: %', r; end if;
  select question_id into qid from plc.question_detail where org_id = o1;
  q1 := plc.import_file_open(o1, 'questions', 'bank.csv', '["topic","question","Outcome"]', '["topic","body","extra"]');
  r := plc.question_keep(q1, qrows);
  if (r ->> 'inserted')::int <> 0 or (select count(*) from plc.question_bank where org_id = o1) <> 1 then raise exception 'FAIL 5: questions twice %', r; end if;
  if plc.question_detail_save(o1, qid, jsonb_build_object((select id from plc.question_detail where question_id = qid)::text, 'CO2')) <> 1 then raise exception 'FAIL 5: save'; end if;

  -- the coordinator: own programme, no restricted details, only own files
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (select count(*) from plc.student_detail) <> 1 then raise exception 'FAIL 6: coordinator sees %', (select count(*) from plc.student_detail); end if;
  if exists (select 1 from plc.kept_file) or exists (select 1 from plc.kept_row) then raise exception 'FAIL 6: sees the head''s files'; end if;
  begin perform plc.import_keep(f1, rows); raise exception 'FAIL 6: wrote into another person''s file'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- the viewer reads ordinary details and never changes
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from plc.student_detail where restricted) or exists (select 1 from plc.question_detail) or exists (select 1 from plc.kept_row) then raise exception 'FAIL 7: viewer sees too much'; end if;
  begin perform plc.student_detail_save(o1, s1, '{}'); raise exception 'FAIL 7: viewer saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.import_file_open(o1, 'students', 'x', '[]', '[]'); raise exception 'FAIL 7: viewer imports'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  reset role; perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from plc.student_detail) or exists (select 1 from plc.kept_row) then raise exception 'FAIL 8: outsider sees'; end if;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from plc.student_detail) or exists (select 1 from plc.question_detail) or exists (select 1 from plc.kept_file) or exists (select 1 from plc.import_map) then
    raise exception 'FAIL 9: another organisation sees them'; end if;
  begin perform plc.student_detail_save(o1, s1, '{}'); raise exception 'FAIL 9: saved another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.import_file_open(o1, 'students', 'x', '[]', '[]'); raise exception 'FAIL 9: opened in another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.import_keep(f1, rows); raise exception 'FAIL 9: wrote into another organisation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  select id into d from plc.student_detail where student_id = s1 and heading = 'Remarks';
  n := plc.student_detail_save(o1, s1, jsonb_build_object(d::text, ''));
  if n <> 1 or exists (select 1 from plc.student_detail where id = d) then raise exception 'FAIL 10: remove'; end if;
  f2 := plc.import_file_open(o1, 'students', 'old-students.csv', heads, match);
  perform plc.import_keep(f2, rows);
  if exists (select 1 from plc.student_detail where id = d) then raise exception 'FAIL 10: removed detail came back'; end if;

  reset role;
  update plc.student set erased_at = now() where id = s1;
  if exists (select 1 from plc.student_detail where student_id = s1) or exists (select 1 from plc.kept_row where student_id = s1 and raw <> '[]'::jsonb) then
    raise exception 'FAIL 11: erased student still held'; end if;
  if has_function_privilege('anon', 'plc.import_keep(bigint,jsonb,text)', 'execute')
     or has_table_privilege('authenticated', 'plc.student_detail', 'insert') then raise exception 'FAIL 12: grants'; end if;
  raise notice 'test-1156 OK';
end $$;
rollback;
