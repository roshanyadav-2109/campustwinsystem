-- Self-test for 1158 (Desk keeps every column of an earlier file). Rolled back. Any failure raises 'FAIL ...'.
-- Two help desks, role visibility, Aadhaar and password, the same file twice, nothing lost.
begin;
do $$
declare
  u uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); sc bigint; oc uuid; dc uuid; stu bigint; b bigint; tk bigint; d bigint; v_cert bigint; r jsonb; n int;
  heads jsonb := '["subject","Ward","Adhar No","Caste","Password"]';
  match jsonb := '["subject","extra","extra","extra","out"]';
  keep jsonb; certs jsonb;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-1158-' || x || '@example.com', 'authenticated', 'authenticated' from unnest(array[u, ua, uv, ux]) x;
  insert into core.organisation (id, name) values (o, 'Sample - Keep desk one'), (o2, 'Sample - Keep desk two');
  insert into core.subscription (org_id, product_code, status) values (o, 'desk', 'active'), (o2, 'desk', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active'), (o2, ux, 'owner', 'active');
  insert into desk.role_grant (org_id, user_id, role) values (o, ua, 'agent');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform desk.setup(o);
  set local role authenticated;

  -- old requests
  keep := '[{"line":2,"row_no":1,"raw":["QA one","Block B","1234 5678 9012","Sample","abc123"],
      "extras":[{"heading":"Ward","value":"Block B"},{"heading":"Adhar No","value":"1234 5678 9012"},{"heading":"Caste","value":"Sample"},{"heading":"Password","value":"abc123"}]},
    {"line":3,"row_no":2,"raw":["","x","","",""],"extras":[{"heading":"Ward","value":"x"}]}]';
  b := desk.import_stage(o, 'oldsys', 'old.csv', '[{"subject":"QA one","source_ref":"O-1","status":"Completed"},{"subject":""}]');
  perform desk.import_keep_rows(b, 'old.csv', heads, match, keep);
  perform desk.import_commit(b, 100);
  r := desk.import_attach(b);
  if (r ->> 'details')::int <> 3 then raise exception 'FAIL 1: %', r; end if;
  if (select count(*) from desk.kept_row k join desk.kept_file f on f.id = k.file_id where f.batch_id = b) <> 2 then raise exception 'FAIL 1: rows not all kept'; end if;
  select id into tk from desk.ticket where org_id = o and source_ref = 'O-1';
  if (select raw ->> 2 from desk.kept_row where ticket_id = tk) <> 'XXXX XXXX 9012' or (select raw ->> 4 from desk.kept_row where ticket_id = tk) <> '' then raise exception 'FAIL 2: row'; end if;
  if (select value from desk.ticket_detail where ticket_id = tk and heading = 'Adhar No') <> 'XXXX XXXX 9012' then raise exception 'FAIL 2: Aadhaar kept in the detail'; end if;
  if exists (select 1 from desk.ticket_detail where heading ilike 'password') then raise exception 'FAIL 2: password detail'; end if;
  if not exists (select 1 from desk.kept_row where note is not null) then raise exception 'FAIL 2: no reason on the refused row'; end if;

  -- the same file again
  b := desk.import_stage(o, 'oldsys', 'old.csv', '[{"subject":"QA one","source_ref":"O-1"}]');
  perform desk.import_keep_rows(b, 'old.csv', heads, match, jsonb_build_array(keep -> 0));
  perform desk.import_commit(b, 100);
  r := desk.import_attach(b);
  if (r ->> 'details')::int <> 0 then raise exception 'FAIL 3: same file twice %', r; end if;
  -- the same request again with one more column gets it
  b := desk.import_stage(o, 'oldsys', 'more.csv', '[{"subject":"QA one","source_ref":"O-1"}]');
  perform desk.import_keep_rows(b, 'more.csv', '["subject","Floor"]', '["subject","extra"]', '[{"line":2,"row_no":1,"raw":["QA one","2"],"extras":[{"heading":"Floor","value":"2"}]}]');
  perform desk.import_commit(b, 100);
  r := desk.import_attach(b);
  if (r ->> 'details')::int <> 1 then raise exception 'FAIL 3b: %', r; end if;
  -- the same old number under another subject gets nothing
  b := desk.import_stage(o, 'oldsys', 'other.csv', '[{"subject":"Another","source_ref":"O-1"}]');
  perform desk.import_keep_rows(b, 'other.csv', heads, match, '[{"line":2,"row_no":1,"raw":["Another","Z"],"extras":[{"heading":"Ward","value":"Z"}]}]');
  perform desk.import_commit(b, 100);
  perform desk.import_attach(b);
  if (select value from desk.ticket_detail where ticket_id = tk and heading = 'Ward') <> 'Block B' then raise exception 'FAIL 4: another request overwrote'; end if;
  perform desk.import_map_save(o, 'tickets', '{"ward":"extra"}');

  -- an agent: ordinary details, no files, cannot import
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from desk.ticket_detail where restricted) or not exists (select 1 from desk.ticket_detail where heading = 'Ward') then raise exception 'FAIL 5: agent view'; end if;
  if exists (select 1 from desk.kept_file) or exists (select 1 from desk.kept_row) then raise exception 'FAIL 5: agent sees files'; end if;
  begin perform desk.import_keep_rows(b, 'x', '[]', '[]', '[]'); raise exception 'FAIL 5: agent imports'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.import_attach(b); raise exception 'FAIL 5: agent attaches'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- another help desk, and someone with no role
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from desk.ticket_detail) or exists (select 1 from desk.kept_file) or exists (select 1 from desk.import_map) then raise exception 'FAIL 6: another desk sees'; end if;
  begin perform desk.detail_save(o, 'ticket', tk, '{}'); raise exception 'FAIL 6: saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform desk.import_attach(b); raise exception 'FAIL 6: attached'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from desk.ticket_detail) or exists (select 1 from desk.kept_row) then raise exception 'FAIL 7: outsider sees'; end if;

  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  select id into d from desk.ticket_detail where ticket_id = tk and heading = 'Ward';
  n := desk.detail_save(o, 'ticket', tk, jsonb_build_object(d::text, ''));
  if n <> 1 or exists (select 1 from desk.ticket_detail where id = d) then raise exception 'FAIL 8: remove'; end if;

  -- the certificate register, with a linked campus
  reset role; perform set_config('request.jwt.claims', '', true);
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1158 College', 'qa-1158-' || substr(md5(random()::text), 1, 8), true, 'college') returning id, org_id into sc, oc;
  dc := desk.signup_organisation('QA 1158 Desk', 'college', 'qa-1158-' || u || '@example.com');
  perform core.account_move_org(dc, core.account_of_org(oc), 'qa@example.com');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (core.account_of_org(oc), sc, 'desk', dc, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into desk.role_grant (org_id, user_id, role) values (dc, ua, 'agent');
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA 1158 Student', 'QA1158') returning id into stu;
  certs := jsonb_build_array(
    jsonb_build_object('line', 2, 'raw', '["QA1158","bonafide","","2020-01-05","Ledger 4"]'::jsonb,
      'v', '{"admission_no":"QA1158","kind":"bonafide","number":"","issued_on":"2020-01-05"}'::jsonb, 'extras', '[{"heading":"Ledger","value":"Ledger 4"}]'::jsonb),
    jsonb_build_object('line', 3, 'raw', '["NOBODY","bonafide","","2020-01-05","x"]'::jsonb,
      'v', '{"admission_no":"NOBODY","kind":"bonafide","number":"","issued_on":"2020-01-05"}'::jsonb, 'extras', '[{"heading":"Ledger","value":"x"}]'::jsonb));
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  r := desk.cert_import_keep(dc, sc, 'register.csv', '["Admission","Kind","No","Date","Ledger"]', '["admission_no","kind","number","issued_on","extra"]', certs);
  if (r ->> 'added')::int <> 1 or (r ->> 'details')::int <> 1 then raise exception 'FAIL 9: %', r; end if;
  r := desk.cert_import_keep(dc, sc, 'register.csv', '["Admission","Kind","No","Date","Ledger"]', '["admission_no","kind","number","issued_on","extra"]', certs);
  if (r ->> 'added')::int <> 0 then raise exception 'FAIL 10: register twice %', r; end if;
  if (select count(*) from desk.kept_row where org_id = dc) <> 4 then raise exception 'FAIL 10: rows not all kept'; end if;
  select certificate_id into v_cert from desk.cert_detail where org_id = dc;
  if v_cert is null or desk.detail_save(dc, 'certificate', v_cert, jsonb_build_object((select id from desk.cert_detail where certificate_id = v_cert)::text, 'Ledger 5')) <> 1 then
    raise exception 'FAIL 11: certificate detail'; end if;
  begin perform desk.cert_import_keep(o, sc, 'x', '[]', '[]', certs); raise exception 'FAIL 12: another desk''s campus'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role; perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if exists (select 1 from desk.cert_detail) or exists (select 1 from desk.kept_file) then raise exception 'FAIL 12: another desk sees the register'; end if;
  begin perform desk.cert_import_keep(dc, sc, 'x', '[]', '[]', certs); raise exception 'FAIL 12: wrote'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if has_function_privilege('anon', 'desk.import_attach(bigint)', 'execute') or has_table_privilege('authenticated', 'desk.ticket_detail', 'insert') then raise exception 'FAIL 13: grants'; end if;
  raise notice 'test-1158 OK';
end $$;
rollback;
