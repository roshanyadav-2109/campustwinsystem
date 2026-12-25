-- Self-test for 1074 (Eternity Admissions open API and developer console). Rolled back by the runner; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); x uuid := gen_random_uuid(); o uuid; j jsonb; r jsonb; k text; k2 text; w text; tid bigint; lid bigint; taskid bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (u, 'admissions@qa1074.example.org', 'authenticated', 'authenticated'), (x, 'out@qa1074.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1074 College', 'college', 'admissions@qa1074.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1074.example.org');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform adm.save_programme(o, '{"code":"BCA","name":"BCA","level":"ug"}');

  j := adm.api_token_create(o, 'website form', array['leads:write'], null, null, now() + interval '90 days', 300);
  w := j ->> 'key';
  assert w ~ '^adm_[0-9a-f]{48}$', 'token shape';
  j := adm.api_token_create(o, 'console test', array['leads:read', 'leads:write', 'tasks:read', 'tasks:write', 'sources:read', 'counsellors:read', 'applications:read'], null, null, now() + interval '90 days', 300);
  k := j ->> 'key'; tid := (j ->> 'id')::bigint;

  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  r := adm.api_call_logged(w, '198.51.100.7', 'POST', array['leads'], '{}', '{"full_name":"Asha Rao","phone":"9876501074","programme_code":"BCA"}', null);
  assert r ->> 'status' = '422', 'lead without consent ' || r::text;
  r := adm.api_call_logged(w, '198.51.100.7', 'POST', array['leads'], '{}', '{"full_name":"Asha Rao","phone":"9876501074","programme_code":"BCA","consent":true}', 'idem-1');
  assert r ->> 'status' = '201', 'lead create ' || r::text;
  lid := (r -> 'body' -> 'data' ->> 'id')::bigint;
  r := adm.api_call_logged(w, '198.51.100.7', 'POST', array['leads'], '{}', '{"full_name":"Asha Rao","phone":"9876501074","programme_code":"BCA","consent":true}', 'idem-1');
  assert r ->> 'status' = '201' and (r ->> 'replay')::boolean, 'idempotency ' || r::text;
  r := adm.api_call_logged(w, '198.51.100.7', 'GET', array['leads'], '{}', null, null);
  assert r ->> 'status' = '403', 'write-only token read leads ' || r::text;

  r := adm.api_call_logged(k, '198.51.100.7', 'GET', array['leads'], '{}', null, null);
  assert r ->> 'status' = '200' and jsonb_array_length(r -> 'body' -> 'data') = 1, 'list leads ' || r::text;
  r := adm.api_call_logged(k, '198.51.100.7', 'PATCH', array['leads', lid::text], '{}', '{"stage":"interested","temperature":"hot"}', null);
  assert r ->> 'status' = '200', 'patch ' || r::text;
  r := adm.api_call_logged(k, '198.51.100.7', 'PATCH', array['leads', lid::text], '{}', '{"stage":"admitted"}', null);
  assert r ->> 'status' = '422', 'admitted by API ' || r::text;
  r := adm.api_call_logged(k, '198.51.100.7', 'POST', array['leads', lid::text, 'activities'], '{}', '{"kind":"note","note":"asked about hostel"}', null);
  assert r ->> 'status' = '201', 'activity ' || r::text;
  r := adm.api_call_logged(k, '198.51.100.7', 'GET', array['leads', lid::text], '{}', null, null);
  assert r ->> 'status' = '200' and jsonb_array_length(r -> 'body' -> 'data' -> 'activities') >= 3, 'lead with timeline ' || r::text;
  r := adm.api_call_logged(k, '198.51.100.7', 'POST', array['tasks'], '{}', jsonb_build_object('lead_id', lid, 'title', 'Call back', 'due_at', now() + interval '1 day'), null);
  assert r ->> 'status' = '201', 'task ' || r::text;
  taskid := (r -> 'body' -> 'data' ->> 'id')::bigint;
  r := adm.api_call_logged(k, '198.51.100.7', 'PATCH', array['tasks', taskid::text], '{}', '{"done":true}', null);
  assert r ->> 'status' = '200', 'task done ' || r::text;
  r := adm.api_call_logged(k, '198.51.100.7', 'GET', array['tasks'], '{"done":"true"}', null, null);
  assert jsonb_array_length(r -> 'body' -> 'data') = 1, 'tasks ' || r::text;
  assert adm.api_call_logged(k, '198.51.100.7', 'GET', array['sources'], '{}', null, null) ->> 'status' = '200', 'sources';
  assert adm.api_call_logged(k, '198.51.100.7', 'GET', array['programmes'], '{}', null, null) ->> 'status' = '200', 'programmes';
  assert adm.api_call_logged(k, '198.51.100.7', 'GET', array['counsellors'], '{}', null, null) ->> 'status' = '200', 'counsellors';
  assert adm.api_call_logged(k, '198.51.100.7', 'GET', array['applications'], '{}', null, null) ->> 'status' = '200', 'applications';
  assert adm.api_call_logged(k, '198.51.100.7', 'GET', array['whoami'], '{}', null, null) ->> 'status' = '200', 'whoami';
  assert (select count(*) from adm.api_key_log l where l.key_id = tid) >= 10, 'requests not logged';

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := adm.api_console(o);
  assert jsonb_array_length(j -> 'keys') = 2 and jsonb_array_length(j -> 'requests') > 5, 'console ' || (j -> 'keys')::text;
  perform adm.api_key_narrow(o, tid, array['leads:read']);
  begin perform adm.api_key_narrow(o, tid, array['leads:read', 'leads:write']); raise exception 'FAIL widened';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  k2 := adm.api_key_roll(o, tid) ->> 'key';
  assert k2 ~ '^adm_[0-9a-f]{48}$' and k2 <> k, 'rolled key';
  perform adm.webhook_endpoint_add(o, 'https://example.com/hook', array['lead.created'], 'test');
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  assert adm.api_call_logged(k, '1.2.3.4', 'GET', array['leads'], '{}', null, null) ->> 'status' = '401', 'old secret still works';
  perform adm.api_call_logged(w, '1.2.3.4', 'POST', array['leads'], '{}', '{"full_name":"Ravi K","phone":"9876501075","consent":true}', null);
  assert exists (select 1 from adm.webhook_delivery d where d.org_id = o and d.event = 'lead.created'), 'no webhook queued';
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin perform adm.api_console(o); raise exception 'FAIL stranger read the console';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  assert not has_function_privilege('authenticated', 'adm.api_call_logged(text, text, text, text[], jsonb, jsonb, text)', 'execute'), 'log call open to people';
  assert not has_function_privilege('authenticated', 'adm.webhook_emit(uuid, text, jsonb)', 'execute'), 'emit open to people';
  assert not has_table_privilege('authenticated', 'adm.api_key', 'select'), 'keys open to people';
end $$;
