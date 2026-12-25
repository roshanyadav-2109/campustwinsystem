-- Self-test for 1072 (CampusTwin developer console). Rolled back by the runner; raises on failure.
do $$
declare u uuid; j jsonb; r jsonb; k text; k2 text; tid bigint;
begin
  select a.id into u from auth.users a where lower(a.email) = 'principal@kv.demo';
  if u is null then raise exception 'SKIP: no demo principal'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', 'snm')::text, true);
  j := public.ct_api_token_create('console test', array['students:read', 'classes:read'], null, null, now() + interval '90 days', 120);
  k := j ->> 'key'; tid := (j ->> 'id')::bigint;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  r := public.ct_api_call_logged(k, '198.51.100.7', 'GET', array['students'], '{}');
  assert r ->> 'status' = '200', 'students call failed ' || r;
  r := public.ct_api_call_logged(k, '198.51.100.7', 'GET', array['fees'], '{}');
  assert r ->> 'status' = '403', 'missing scope allowed';
  assert (select count(*) from app.ct_api_key_log l where l.key_id = tid) = 2, 'requests not logged';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.ct_api_console();
  assert exists (select 1 from jsonb_array_elements(j -> 'keys') x where (x ->> 'id')::bigint = tid and (x ->> 'requests_7d')::int = 2 and jsonb_array_length(x -> 'used') = 1), 'console counts wrong';
  assert jsonb_array_length(j -> 'requests') >= 2, 'no request log in console';
  perform public.ct_api_key_narrow(tid, array['students:read']);
  assert (select scopes from public.ct_api_key a where a.id = tid) = array['students:read'], 'not narrowed';
  begin perform public.ct_api_key_narrow(tid, array['students:read', 'fees:read']); raise exception 'FAIL widened';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  k2 := public.ct_api_key_roll(tid) ->> 'key';
  assert k2 ~ '^ctk_[0-9a-f]{48}$', 'rolled key shape';
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  r := public.ct_api_call_logged(k, '198.51.100.7', 'GET', array['whoami'], '{}');
  assert public.ct_api_call_logged(k, '198.51.100.7', 'GET', array['students'], '{}') ->> 'status' = '401', 'old secret still works';
  assert public.ct_api_call_logged(k2, '198.51.100.7', 'GET', array['students'], '{}') ->> 'status' = '200', 'new secret fails';
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.ct_api_token_create('later', array['students:read'], null, now() + interval '2 days', now() + interval '90 days', 120);
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  r := public.ct_api_call_logged(j ->> 'key', '198.51.100.7', 'GET', array['students'], '{}');
  assert r ->> 'status' = '401' and r -> 'body' -> 'error' ->> 'code' = 'token_not_active', 'start date ignored';
  assert not has_function_privilege('authenticated', 'public.ct_api_call_logged(text, text, text, text[], jsonb)', 'execute'), 'log call open to people';
  assert not has_table_privilege('authenticated', 'app.ct_api_key_log', 'select'), 'log open to people';
end $$;
