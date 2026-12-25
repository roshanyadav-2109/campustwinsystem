-- Self-test for 1070 (Eternity Alumni developer console). Rolled back by the runner; raises on failure.
do $$
declare u uuid := gen_random_uuid(); x uuid := gen_random_uuid(); o uuid := gen_random_uuid(); j jsonb; r jsonb; k text; k2 text; tid bigint;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-1070@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (x, 'out-1070@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o, 'Sample - 1070');
  insert into core.subscription (org_id, product_code, status) values (o, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o, u, 'owner', 'active');
  insert into alum.role_grant (org_id, user_id, role) values (o, u, 'office_admin') on conflict do nothing;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  j := alum.api_token_create(o, 'console test', array['members:read', 'events:read'], null, null, now() + interval '90 days', 300);
  k := j ->> 'key'; tid := (j ->> 'id')::bigint;
  r := alum.api_call_logged(k, '1.2.3.4', 'GET', array['members'], '{}', null, null);
  assert r ->> 'status' = '200', 'first call failed ' || r;
  r := alum.api_call_logged(k, '1.2.3.4', 'GET', array['giving', 'summary'], '{}', null, null);
  assert r ->> 'status' = '403', 'second call ' || r;
  assert (select count(*) from alum.api_key_log l where l.key_id = tid) = 2, 'requests not logged';
  j := alum.api_console(o);
  assert exists (select 1 from jsonb_array_elements(j -> 'keys') e where (e ->> 'id')::bigint = tid and (e ->> 'requests_7d')::int = 2 and jsonb_array_length(e -> 'used') = 1), 'console counts wrong ' || (j -> 'keys');
  assert jsonb_array_length(j -> 'requests') = 2, 'request log missing';
  perform alum.api_key_narrow(o, tid, array['members:read']);
  assert (select scopes from alum.api_key t where t.id = tid) = array['members:read'], 'not narrowed';
  begin perform alum.api_key_narrow(o, tid, array['members:read', 'events:read']); raise exception 'FAIL widened';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  k2 := alum.api_key_roll(o, tid) ->> 'key';
  assert k2 <> k and left(k2, 4) = left(k, 4) and length(k2) = length(k), 'rolled key shape';
  assert alum.api_call_logged(k, '1.2.3.4', 'GET', array['members'], '{}', null, null) ->> 'status' = '401', 'old secret still works';
  assert alum.api_call_logged(k2, '1.2.3.4', 'GET', array['members'], '{}', null, null) ->> 'status' = '200', 'new secret fails';
  j := alum.api_token_create(o, 'later', array['members:read'], null, now() + interval '2 days', now() + interval '90 days', 300);
  r := alum.api_call_logged(j ->> 'key', '1.2.3.4', 'GET', array['members'], '{}', null, null);
  assert r ->> 'status' = '401' and r -> 'body' -> 'error' ->> 'code' = 'token_not_active', 'start date ignored';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', x, 'role', 'authenticated')::text, true);
  begin perform alum.api_console(o); raise exception 'FAIL stranger read the console';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.api_key_roll(o, tid); raise exception 'FAIL stranger rolled a token';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  assert not has_function_privilege('authenticated', 'alum.api_call_logged(text, text, text, text[], jsonb, jsonb, text)', 'execute'), 'log call open to people';
  assert not has_table_privilege('authenticated', 'alum.api_key_log', 'select'), 'log open to people';
end $$;
