-- Self-test for migration 0312: API keys, /api/v1 call, webhooks. Run via scripts/dry-run.py (rolls back); also cleans up after itself.
do $$
declare
  o uuid; o2 uuid; ua uuid; e1 bigint; e2 bigint; x2 bigint; lt bigint; k1 jsonb; k2 jsonb; k3 jsonb; t1 text; t2 text; t3 text; r jsonb; w jsonb; v_n int; d bigint; v_cur text;
begin
  select id into ua from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - Open API', 'business') returning id into o;
  insert into core.organisation (name, kind) values ('Sample - Open API other', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample API', 'Karnataka'), (o2, 'Sample API 2', 'Karnataka');
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o, 'A1', 'Asha K', 'a@x.test', '2021-01-01') returning id into e1;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o, 'A2', 'Ravi P', 'r@x.test', '2021-01-01') returning id into e2;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o2, 'Z1', 'Other Org', 'z@x.test', '2021-01-01') returning id into x2;
  insert into hr.leave_type (org_id, code, name, annual_quota) values (o, 'CL', 'Casual', 12) returning id into lt;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);

  -- owner without a pay role cannot make a payroll key; bad scope and bad address refused
  begin perform hr.api_key_create(o, 'bad', array['payroll:read'], null, null); raise exception 'FAIL owner got payroll scope'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.api_key_create(o, 'bad', array['nonsense:read'], null, null); raise exception 'FAIL bad scope accepted'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.api_key_create(o, 'bad', array['employees:read'], array['not-an-ip'], null); raise exception 'FAIL bad ip accepted'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  k1 := hr.api_key_create(o, 'Reader', array['employees:read', 'departments:read', 'holidays:read', 'leave:read'], null, null);
  t1 := k1 ->> 'key';
  if t1 !~ '^ehr_[0-9a-f]{48}$' then raise exception 'FAIL key shape %', t1; end if;
  if (select string_agg(to_jsonb(a)::text, '') from hr.api_key a) like '%' || t1 || '%' then raise exception 'FAIL key stored in clear'; end if;

  -- whoami, list, pagination, isolation
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '200' then raise exception 'FAIL whoami %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['employees'], '{"limit":"1"}', null, null);
  if jsonb_array_length(r -> 'body' -> 'data') <> 1 or (r -> 'body' ->> 'next_cursor') is null then raise exception 'FAIL page 1 %', r; end if;
  v_cur := r -> 'body' ->> 'next_cursor';
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['employees'], jsonb_build_object('limit', '1', 'cursor', v_cur), null, null);
  if jsonb_array_length(r -> 'body' -> 'data') <> 1 or (r -> 'body' ->> 'next_cursor') is not null or (r -> 'body' -> 'data' -> 0 ->> 'code') <> 'A2' then raise exception 'FAIL page 2 %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['employees'], '{}', null, null);
  if r::text like '%Other Org%' or jsonb_array_length(r -> 'body' -> 'data') <> 2 then raise exception 'FAIL org isolation list %', r; end if;
  if r::text ~* '(date_of_birth|aadhaar|bank|salary|personal_email)' then raise exception 'FAIL sensitive field in employee json %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['employees', x2::text], '{}', null, null);
  if (r ->> 'status') <> '404' then raise exception 'FAIL other org employee reachable %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['employees'], '{"updated_since":"2999-01-01T00:00:00Z"}', null, null);
  if jsonb_array_length(r -> 'body' -> 'data') <> 0 then raise exception 'FAIL updated_since %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['employees'], '{"updated_since":"junk"}', null, null);
  if (r ->> 'status') <> '400' then raise exception 'FAIL bad param %', r; end if;

  -- scopes: reader cannot write, cannot read attendance or payroll
  r := hr.api_call(t1, '1.2.3.4', 'POST', array['employees'], '{}', '{"code":"N1","full_name":"New"}', null);
  if (r ->> 'status') <> '403' then raise exception 'FAIL write without scope %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['attendance'], '{}', null, null);
  if (r ->> 'status') <> '403' then raise exception 'FAIL attendance without scope %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['payroll', 'runs'], '{}', null, null);
  if (r ->> 'status') <> '403' then raise exception 'FAIL payroll without scope %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['nothing'], '{}', null, null);
  if (r ->> 'status') <> '404' then raise exception 'FAIL unknown endpoint %', r; end if;
  r := hr.api_call('ehr_' || repeat('0', 48), '1.2.3.4', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '401' then raise exception 'FAIL unknown key %', r; end if;
  r := hr.api_call(null, null, 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '401' then raise exception 'FAIL no key %', r; end if;

  -- writer with an IP allow-list
  k2 := hr.api_key_create(o, 'Writer', array['employees:write', 'employees:read', 'leave:write', 'leave:read', 'attendance:write', 'attendance:read'], array['10.0.0.0/8'], now() + interval '30 days');
  t2 := k2 ->> 'key';
  r := hr.api_call(t2, '1.2.3.4', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '403' or r -> 'body' -> 'error' ->> 'code' <> 'ip_not_allowed' then raise exception 'FAIL ip allow-list %', r; end if;
  r := hr.api_call(t2, '10.9.9.9', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '200' then raise exception 'FAIL ip allowed %', r; end if;

  -- webhook addresses: only public https host names
  begin perform hr.webhook_endpoint_add(o, 'http://example.com/hook', array['employee.created'], null); raise exception 'FAIL http accepted'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.webhook_endpoint_add(o, 'https://127.0.0.1/hook', array['employee.created'], null); raise exception 'FAIL ip url accepted'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.webhook_endpoint_add(o, 'https://localhost/hook', array['employee.created'], null); raise exception 'FAIL localhost accepted'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.webhook_endpoint_add(o, 'https://db.internal/hook', array['employee.created'], null); raise exception 'FAIL internal accepted'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.webhook_endpoint_add(o, 'https://hooks.example.test/x', array['bogus.event'], null); raise exception 'FAIL bogus event'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  w := hr.webhook_endpoint_add(o, 'https://hooks.example.test/x', array['employee.created', 'employee.updated', 'employee.left', 'leave.requested', 'attendance.recorded'], 'test');
  if (w ->> 'secret') !~ '^whsec_[0-9a-f]{64}$' then raise exception 'FAIL secret shape'; end if;
  if not exists (select 1 from vault.decrypted_secrets ds where ds.decrypted_secret = (w ->> 'secret')) then raise exception 'FAIL secret not in vault'; end if;
  if (select to_jsonb(e)::text from hr.webhook_endpoint e where id = (w ->> 'id')::bigint) like '%' || (w ->> 'secret') || '%' then raise exception 'FAIL secret in table'; end if;

  -- writes (queue events for the endpoint)
  r := hr.api_call(t2, '10.9.9.9', 'POST', array['employees'], '{}', '{"code":"N1","full_name":"New Person","email":"n@x.test"}', 'idem-1');
  if (r ->> 'status') <> '201' then raise exception 'FAIL create %', r; end if;
  d := (r -> 'body' -> 'data' ->> 'id')::bigint;
  r := hr.api_call(t2, '10.9.9.9', 'POST', array['employees'], '{}', '{"code":"N1","full_name":"New Person","email":"n@x.test"}', 'idem-1');
  if (r ->> 'status') <> '201' or (r -> 'body' -> 'data' ->> 'id')::bigint <> d or (r ->> 'replay') is distinct from 'true' then raise exception 'FAIL idempotent replay %', r; end if;
  if (select count(*) from hr.employee where org_id = o and code = 'N1') <> 1 then raise exception 'FAIL duplicate employee created'; end if;
  r := hr.api_call(t2, '10.9.9.9', 'POST', array['employees'], '{}', '{"code":"N2","full_name":"Other"}', 'idem-1');
  if (r ->> 'status') <> '422' then raise exception 'FAIL idem conflict %', r; end if;
  r := hr.api_call(t2, '10.9.9.9', 'POST', array['employees'], '{}', '{"code":"N1","full_name":"Dup"}', null);
  if (r ->> 'status') not in ('409', '422') then raise exception 'FAIL duplicate code %', r; end if;
  r := hr.api_call(t2, '10.9.9.9', 'POST', array['employees'], '{}', '{"code":"N3","full_name":"Bad dept","department_id":999999999}', null);
  if (r ->> 'status') <> '422' then raise exception 'FAIL foreign department %', r; end if;
  r := hr.api_call(t2, '10.9.9.9', 'PATCH', array['employees', d::text], '{}', '{"phone":"99999 00000","full_name":"New Person Two"}', null);
  if (r ->> 'status') <> '200' or (select full_name from hr.employee where id = d) <> 'New Person Two' then raise exception 'FAIL patch %', r; end if;
  r := hr.api_call(t2, '10.9.9.9', 'PATCH', array['employees', x2::text], '{}', '{"full_name":"Hacked"}', null);
  if (r ->> 'status') <> '404' or (select full_name from hr.employee where id = x2) <> 'Other Org' then raise exception 'FAIL patch other org %', r; end if;

  r := hr.api_call(t2, '10.9.9.9', 'POST', array['leave-requests'], '{}', jsonb_build_object('employee_code', 'A1', 'leave_type_code', 'CL', 'from_date', (current_date + 14)::text, 'reason', 'x'), null);
  if (r ->> 'status') <> '201' then raise exception 'FAIL leave request %', r; end if;
  r := hr.api_call(t2, '10.9.9.9', 'GET', array['leave-requests'], '{}', null, null);
  if jsonb_array_length(r -> 'body' -> 'data') < 1 or r::text like '%"reason"%' then raise exception 'FAIL leave list %', r; end if;

  r := hr.api_call(t2, '10.9.9.9', 'POST', array['attendance', 'punches'], '{}', jsonb_build_object('punches', jsonb_build_array(
        jsonb_build_object('employee_code', 'A1', 'at', to_char(now() at time zone 'utc' - interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SS') || 'Z'),
        jsonb_build_object('employee_code', 'NOPE', 'at', '2024-01-01T10:00:00+05:30'))), null);
  if (r -> 'body' -> 'data' ->> 'accepted') <> '1' or (r -> 'body' -> 'data' -> 'rejected_indexes') <> '[1]'::jsonb then raise exception 'FAIL punches %', r; end if;
  if not exists (select 1 from hr.punch where org_id = o and source = 'api' and employee_id = e1) then raise exception 'FAIL punch not stored'; end if;

  -- events queued for the endpoint, none for others
  if not exists (select 1 from hr.webhook_delivery where org_id = o and event = 'employee.created' and status = 'pending') then raise exception 'FAIL employee.created not queued'; end if;
  if not exists (select 1 from hr.webhook_delivery where org_id = o and event = 'employee.updated') then raise exception 'FAIL employee.updated not queued'; end if;
  if not exists (select 1 from hr.webhook_delivery where org_id = o and event = 'leave.requested') then raise exception 'FAIL leave.requested not queued'; end if;
  if not exists (select 1 from hr.webhook_delivery where org_id = o and event = 'attendance.recorded') then raise exception 'FAIL attendance.recorded not queued'; end if;
  if exists (select 1 from hr.webhook_delivery where org_id = o2) then raise exception 'FAIL event leaked to another org'; end if;
  if exists (select 1 from hr.webhook_delivery where org_id = o and event = 'leave.approved') then raise exception 'FAIL unsubscribed event queued'; end if;

  -- dispatch sends them (marks sending, one attempt) and the test event works
  v_n := hr.webhook_sweep(o);
  if v_n < 4 or exists (select 1 from hr.webhook_delivery where org_id = o and status = 'pending') then raise exception 'FAIL dispatch %', v_n; end if;
  if (select min(attempts) from hr.webhook_delivery where org_id = o) <> 1 then raise exception 'FAIL attempts'; end if;
  d := hr.webhook_test(o, (w ->> 'id')::bigint);
  if (select event from hr.webhook_delivery where id = d) <> 'test.ping' then raise exception 'FAIL test event'; end if;
  -- no answer in 10 minutes = failed: backs off, dies after 8 tries; endpoint switched off after a streak of failures
  update hr.webhook_delivery set status = 'sending', request_id = -5, sent_at = now() - interval '11 minutes', attempts = 1 where id = d;
  perform hr.webhook_dispatch(o);
  if (select status from hr.webhook_delivery where id = d) <> 'pending' or (select next_attempt_at from hr.webhook_delivery where id = d) < now() + interval '50 seconds' then raise exception 'FAIL backoff'; end if;
  update hr.webhook_delivery set status = 'sending', request_id = -5, sent_at = now() - interval '11 minutes', attempts = 8 where id = d;
  perform hr.webhook_dispatch(o);
  if (select status from hr.webhook_delivery where id = d) <> 'dead' then raise exception 'FAIL dead after 8'; end if;
  update hr.webhook_endpoint set fail_streak = 10 where id = (w ->> 'id')::bigint;
  perform hr.webhook_dispatch(o);
  if (select active from hr.webhook_endpoint where id = (w ->> 'id')::bigint) then raise exception 'FAIL not switched off'; end if;
  perform hr.webhook_endpoint_update(o, (w ->> 'id')::bigint, null, true);
  if not (select active from hr.webhook_endpoint where id = (w ->> 'id')::bigint) then raise exception 'FAIL not switched on'; end if;

  -- pay visibility: needs a pay role now and while the key lives
  insert into hr.role_grant (org_id, user_id, role) values (o, ua, 'hr_head');
  k3 := hr.api_key_create(o, 'Payroll reader', array['payroll:read'], null, null);
  t3 := k3 ->> 'key';
  r := hr.api_call(t3, '1.2.3.4', 'GET', array['payroll', 'runs'], '{}', null, null);
  if (r ->> 'status') <> '200' then raise exception 'FAIL payroll with pay role %', r; end if;
  if not exists (select 1 from hr.access_event where org_id = o and kind = 'salary_view' and actor_name = 'API key: Payroll reader') then raise exception 'FAIL payroll read not logged as salary view'; end if;
  delete from hr.role_grant where org_id = o and user_id = ua and role = 'hr_head';
  r := hr.api_call(t3, '1.2.3.4', 'GET', array['payroll', 'runs'], '{}', null, null);
  if (r ->> 'status') <> '403' then raise exception 'FAIL payroll after pay role removed %', r; end if;
  r := hr.api_call(t3, '1.2.3.4', 'GET', array['employees'], '{}', null, null);
  if (r ->> 'status') <> '403' then raise exception 'FAIL payroll key read employees %', r; end if;

  -- logging: calls have a line with the key name
  if (select count(*) from hr.access_event where org_id = o and actor_name = 'API key: Writer') < 8 then raise exception 'FAIL api calls not logged'; end if;

  -- rate limit
  update hr.api_key_use set win_start = now(), win_count = 299 where key_id = (k1 ->> 'id')::bigint;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '200' or (r ->> 'remaining') <> '0' then raise exception 'FAIL 300th call %', r; end if;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '429' or (r ->> 'retry_after') is null then raise exception 'FAIL rate limit %', r; end if;

  -- revoke and expiry
  perform hr.api_key_revoke(o, (k1 ->> 'id')::bigint);
  update hr.api_key_use set win_count = 0 where key_id = (k1 ->> 'id')::bigint;
  r := hr.api_call(t1, '1.2.3.4', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '401' then raise exception 'FAIL revoked key works %', r; end if;
  update hr.api_key set expires_at = now() - interval '1 minute' where id = (k2 ->> 'id')::bigint;
  r := hr.api_call(t2, '10.9.9.9', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status') <> '401' then raise exception 'FAIL expired key works %', r; end if;

  -- a stranger cannot create keys or webhooks
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  begin perform hr.api_key_create(o, 'x', array['employees:read'], null, null); raise exception 'FAIL stranger made key'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.webhook_endpoint_add(o, 'https://hooks.example.test/y', array['employee.created'], null); raise exception 'FAIL stranger made webhook'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- clean up
  delete from vault.secrets where name like 'hrwh:' || o || ':%';
  delete from core.organisation where id in (o, o2);
end $$;
