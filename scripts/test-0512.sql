-- Self-test for 0512 (CampusTwin open API + signed webhooks). Rolled back. KV demo school (snm) and Meridian.
--  * keys: only the head / ERP coordinator; shown once, stored as a hash; scopes, IP allow-list, revocation, expiry, rate limit
--  * field filtering: students never carry DOB, gender, email, phone, photo or ID numbers; fees never carry payment modes/references
--  * results: released only (an unreleased assessment's marks never appear)
--  * isolation: a key reads only its own institution; another institution cannot manage this one's keys or webhooks
--  * webhooks: https public hosts only; student.admitted / result.published queued; signature = v1=HMAC-SHA256(ts.body)
begin;
create function pg_temp.act(p_email text, p_slug text) returns void language plpgsql as $$
declare u uuid;
begin
  perform set_config('role', 'postgres', true);
  u := (select id from auth.users where lower(email) = lower(p_email));
  if u is null then raise exception 'FAIL demo login % missing', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function pg_temp.act(text, text) to authenticated;
create function pg_temp.svc() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform set_config('role', 'service_role', true);
end $$;
create function pg_temp.call(p_key text, p_path text[], p_q jsonb default '{}', p_ip text default '198.51.100.7') returns jsonb language plpgsql as $$
begin
  perform pg_temp.svc();
  return public.ct_api_call(p_key, p_ip, 'GET', p_path, p_q);
end $$;

do $$ declare
  j jsonb; k1 text; k2 text; k3 text; k1id bigint; w jsonb; n int; i int; mit bigint; kv bigint; a_id bigint; keys text[];
begin
  perform set_config('role', 'postgres', true);
  select id into mit from public.student where school_id = 11 order by id limit 1;
  select id into kv from public.student where school_id = 1 and status = 'active' order by id limit 1;

  -- ---------------------------------------------------------------- who may make keys
  perform pg_temp.act('teacher@kv.demo', 'snm');
  begin perform public.ct_api_key_create('x', array['students:read']); raise exception 'FAIL teacher made a key'; exception when insufficient_privilege then null; end;
  perform pg_temp.act('parent@kv.demo', 'snm');
  begin perform public.ct_api_key_create('x', array['students:read']); raise exception 'FAIL parent made a key'; exception when insufficient_privilege then null; end;
  perform pg_temp.act('office@kv.demo', 'snm');
  begin perform public.ct_api_key_create('x', array['students:read']); raise exception 'FAIL office (not head / ERP) made a key'; exception when insufficient_privilege then null; end;

  perform pg_temp.act('principal@kv.demo', 'snm');
  begin perform public.ct_api_key_create('x', array['students:write']); raise exception 'FAIL unknown scope accepted'; exception when others then if sqlerrm !~ 'valid access' then raise; end if; end;
  j := public.ct_api_key_create('ERP link', array['students:read', 'classes:read', 'results:read', 'attendance:read']);
  k1 := j ->> 'key'; k1id := (j ->> 'id')::bigint;
  if k1 !~ '^ctk_[0-9a-f]{48}$' then raise exception 'FAIL key format'; end if;
  k2 := public.ct_api_key_create('Slow', array['fees:read'], null, null, 10) ->> 'key';
  k3 := public.ct_api_key_create('Office only', array['students:read'], array['203.0.113.0/24']) ->> 'key';
  begin perform key_hash from public.ct_api_key limit 1; raise exception 'FAIL key hash readable'; exception when insufficient_privilege then null; end;
  if (select count(*) from public.ct_api_key where school_id = 1) < 3 then raise exception 'FAIL head cannot list keys'; end if;
  perform set_config('role', 'postgres', true);
  if exists (select 1 from public.ct_api_key where key_hash = k1 or key_hint = k1) then raise exception 'FAIL plain key stored'; end if;
  if not exists (select 1 from public.audit_log where entity = 'API key' and at > now() - interval '1 minute') then raise exception 'FAIL key not in change log'; end if;

  -- ---------------------------------------------------------------- calls
  perform pg_temp.act('principal@kv.demo', 'snm');
  begin perform public.ct_api_call(k1, '1.1.1.1', 'GET', array['whoami'], '{}'); raise exception 'FAIL authenticated can call ct_api_call'; exception when insufficient_privilege then null; end;
  j := pg_temp.call(k1, array['whoami']);
  if (j ->> 'status')::int <> 200 or j #>> '{body,institution,slug}' <> 'snm' then raise exception 'FAIL whoami %', j; end if;
  j := pg_temp.call('ctk_' || repeat('0', 48), array['whoami']);
  if (j ->> 'status')::int <> 401 then raise exception 'FAIL bad key %', j; end if;
  j := pg_temp.call(k1, array['students'], '{"limit":"5"}');
  if (j ->> 'status')::int <> 200 or jsonb_array_length(j #> '{body,data}') = 0 then raise exception 'FAIL students %', j; end if;
  select array_agg(distinct x) into keys from jsonb_array_elements(j #> '{body,data}') e, jsonb_object_keys(e) x;
  if keys && array['dob', 'gender', 'email', 'phone', 'photo_path', 'university_reg_no', 'aadhaar', 'apaar_id', 'exit_remark'] then raise exception 'FAIL sensitive student fields %', keys; end if;
  if j #>> '{body,next_cursor}' is null then raise exception 'FAIL paging cursor %', j; end if;
  j := pg_temp.call(k1, array['students', mit::text]);
  if (j ->> 'status')::int <> 404 then raise exception 'FAIL key read another institution''s student %', j; end if;
  j := pg_temp.call(k1, array['students', kv::text]);
  if (j ->> 'status')::int <> 200 then raise exception 'FAIL own student by id %', j; end if;
  j := pg_temp.call(k1, array['fees']);
  if (j ->> 'status')::int <> 403 or j #>> '{body,error,code}' <> 'missing_scope' then raise exception 'FAIL scope %', j; end if;
  j := pg_temp.call(k1, array['classes']);
  if (j ->> 'status')::int <> 200 then raise exception 'FAIL classes %', j; end if;
  j := pg_temp.call(k1, array['attendance'], '{"from":"2026-01-01","to":"2026-12-31"}');
  if (j ->> 'status')::int <> 400 then raise exception 'FAIL attendance range over 92 days %', j; end if;
  j := pg_temp.call(k1, array['attendance'], '{"limit":"3"}');
  if (j ->> 'status')::int <> 200 then raise exception 'FAIL attendance %', j; end if;
  j := pg_temp.call(k1, array['students'], '{}', '198.51.100.7');
  j := pg_temp.call(k3, array['students'], '{}', '198.51.100.7');
  if (j ->> 'status')::int <> 403 then raise exception 'FAIL ip allow-list %', j; end if;
  j := pg_temp.call(k3, array['students'], '{}', '203.0.113.9');
  if (j ->> 'status')::int <> 200 then raise exception 'FAIL allowed ip %', j; end if;
  j := pg_temp.call(k1, array['students'], '{}');
  perform set_config('role', 'postgres', true);
  if not exists (select 1 from public.access_event where school_id = 1 and actor_name = 'API key: ERP link' and entity = 'api_students') then raise exception 'FAIL API read not in access log'; end if;

  -- fees: no payment mode / reference / receipt fields
  j := pg_temp.call(k2, array['fees'], '{"limit":"5"}');
  if (j ->> 'status')::int <> 200 then raise exception 'FAIL fees %', j; end if;
  select array_agg(distinct x) into keys from jsonb_array_elements(j #> '{body,data}') e, jsonb_object_keys(e) x;
  if keys && array['mode', 'reference', 'receipt_no', 'card', 'bank', 'fin_voucher_id'] then raise exception 'FAIL fee fields %', keys; end if;

  -- rate limit: 10 a minute on k2 (one call made above)
  for i in 1..9 loop j := pg_temp.call(k2, array['fees']); end loop;
  if (j ->> 'status')::int <> 200 then raise exception 'FAIL 10th call refused %', j; end if;
  j := pg_temp.call(k2, array['fees']);
  if (j ->> 'status')::int <> 429 or (j ->> 'retry_after') is null then raise exception 'FAIL rate limit %', j; end if;

  -- released results only
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  insert into public.assessment (school_id, assessment_type_id, subject_id, section_id, academic_year_id, name, assessed_on, max_marks, is_published)
  select 1, (select id from public.assessment_type where school_id = 1 order by id limit 1), (select id from public.subject where school_id = 1 order by id limit 1),
         e.section_id, e.academic_year_id, 'CT-E unreleased', current_date, 10, false
    from public.student_enrollment e where e.student_id = kv and e.academic_year_id = (select id from public.academic_year where school_id = 1 and is_current)
  returning id into a_id;
  insert into public.mark (school_id, assessment_id, student_id, marks_obtained) values (1, a_id, kv, 7);
  j := pg_temp.call(k1, array['results'], jsonb_build_object('student_id', kv::text, 'limit', '200'));
  if (j ->> 'status')::int <> 200 or exists (select 1 from jsonb_array_elements(j #> '{body,data}') x where (x ->> 'assessment_id')::bigint = a_id) then
    raise exception 'FAIL unreleased marks served %', j; end if;

  -- revoke
  perform pg_temp.act('principal@kv.demo', 'snm');
  perform public.ct_api_key_revoke(k1id);
  j := pg_temp.call(k1, array['whoami']);
  if (j ->> 'status')::int <> 401 then raise exception 'FAIL revoked key works %', j; end if;

  -- ---------------------------------------------------------------- webhooks
  perform pg_temp.act('principal@kv.demo', 'snm');
  begin perform public.ct_webhook_add('http://example.com/h', array['fee.paid']); raise exception 'FAIL http accepted'; exception when others then if sqlerrm !~ 'https' then raise; end if; end;
  begin perform public.ct_webhook_add('https://10.0.0.1/h', array['fee.paid']); raise exception 'FAIL ip host accepted'; exception when others then if sqlerrm !~ 'https' then raise; end if; end;
  begin perform public.ct_webhook_add('https://erp.internal/h', array['fee.paid']); raise exception 'FAIL internal host accepted'; exception when others then if sqlerrm !~ 'https' then raise; end if; end;
  w := public.ct_webhook_add('https://erp.example.com/hooks/ct', array['student.admitted', 'result.published', 'attendance.marked', 'fee.paid'], 'ERP');
  if w ->> 'secret' !~ '^whsec_[0-9a-f]{48}$' then raise exception 'FAIL secret %', w; end if;
  perform set_config('role', 'postgres', true);
  if exists (select 1 from public.ct_webhook_endpoint where secret_hint = w ->> 'secret') then raise exception 'FAIL secret stored in the table'; end if;
  perform pg_temp.act('principal@meridian.kv.demo', 'meridian');
  begin perform public.ct_webhook_remove((w ->> 'id')::bigint); raise exception 'FAIL other institution removed the webhook';
  exception when others then if sqlerrm !~ 'not found' then raise; end if; end;

  -- student.admitted
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
  insert into public.student (school_id, admission_no, full_name, dob, email, phone) values (1, 'CTE-WH-1', 'Webhook Test', '2015-01-01', 'x@example.test', '9999999999');
  select count(*) into n from public.ct_webhook_delivery where school_id = 1 and event = 'student.admitted' and payload #>> '{data,student,admission_no}' = 'CTE-WH-1';
  if n <> 1 then raise exception 'FAIL student.admitted queued % times', n; end if;
  if exists (select 1 from public.ct_webhook_delivery where event = 'student.admitted' and (payload::text ~ '2015-01-01' or payload::text ~ '9999999999' or payload::text ~ 'x@example.test')) then
    raise exception 'FAIL webhook payload carries private fields'; end if;
  -- result.published: one event for the release
  update public.assessment set is_published = true, published_at = now() where id = a_id;
  select count(*) into n from public.ct_webhook_delivery where school_id = 1 and event = 'result.published' and (payload #>> '{data,assessment,id}')::bigint = a_id;
  if n <> 1 then raise exception 'FAIL result.published queued % times', n; end if;
  -- attendance summary
  perform public.ct_webhook_attendance_daily(current_date);
  if not exists (select 1 from public.ct_webhook_delivery where school_id = 1 and event = 'attendance.marked') then raise exception 'FAIL attendance summary'; end if;
  if exists (select 1 from public.ct_webhook_delivery where school_id <> 1 and payload #>> '{institution}' = 'snm') then raise exception 'FAIL delivery under another school'; end if;
  -- the signature receivers check
  if public.ct_webhook_sign('whsec_test', 1700000000, '{"a": 1}') <> 'v1=f9086839ba44ac933ad5d79a65f74e64811e534328d3bf3c278acf3329bf7ce5' then
    raise exception 'FAIL signature formula'; end if;
  -- a dispatch run queues the signed request (pg_net) and moves the delivery to "sending"
  perform public.ct_webhook_dispatch(1);
  if not exists (select 1 from public.ct_webhook_delivery where school_id = 1 and status = 'sending' and request_id is not null) then raise exception 'FAIL dispatch'; end if;

  -- anon / authenticated cannot emit or dispatch
  perform pg_temp.act('principal@kv.demo', 'snm');
  begin perform public.ct_webhook_emit(1, 'fee.paid', '{}'); raise exception 'FAIL authenticated can emit'; exception when insufficient_privilege then null; end;
  perform set_config('role', 'anon', true);
  begin perform public.ct_api_call(k2, '1.1.1.1', 'GET', array['fees'], '{}'); raise exception 'FAIL anon api call'; exception when insufficient_privilege then null; end;
  perform set_config('role', 'postgres', true);
  raise notice 'test-0512 OK';
end $$;
rollback;
