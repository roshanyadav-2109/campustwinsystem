-- Self-test for 0412 (Placement E: notifications, open API, webhooks, privacy, alumni referrals). Rolled back by the dry run:
--   python scripts/dry-run.py supabase/migrations/0412_plc_notify_api_webhooks.sql scripts/test-0412.sql
do $$
declare
  uo uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  c1 bigint; d1 bigint; j1 bigint; s1 bigint; s2 bigint; a1 bigint; rd bigint; r jsonb; key1 text; key2 text; kid bigint; wh bigint; n int; v bigint; missing text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-plce3-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[uo, uc, us1, us2, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — plc E3'), (o2, 'Sample — plc E3 b');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id, display_name) values (o1, 'Sample E3'), (o2, 'Sample E3 b');
  insert into core.membership (org_id, user_id, role) values (o1, uo, 'owner'), (o2, ux, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{}');
  insert into plc.company (org_id, name, status) values (o1, 'Acme E3', 'active') returning id into c1;
  insert into plc.student (org_id, roll_number, full_name, email, phone, dob, gender, programme, batch_year, cgpa, user_id)
  values (o1, 'E31', 'Ess One', 'e31@example.com', '9000000031', '2003-02-02', 'male', 'BTech', 2026, 8.0, us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'E32', 'Ess Two', 'BTech', 2026, us2) returning id into s2;

  -- 0. audit on the new office tables; system tables without
  select string_agg(t, ', ') into missing from unnest(array['api_key', 'webhook_endpoint', 'data_request', 'referral', 'template', 'mail_setting']) t
   where not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 0: no audit on %', missing; end if;

  -- 1. keys and webhooks: TPO head only, key hashed
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.api_key_create(o1, 'Nope', array['students:read'], null, null); raise exception 'FAIL 1: coordinator made a key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.api_key_create(o1, 'ERP', array['students:read', 'drives:read', 'applications:read', 'offers:read', 'reports:read', 'companies:read'], null, null, 300);
  key1 := r ->> 'key'; kid := (r ->> 'id')::bigint;
  key2 := plc.api_key_create(o1, 'Companies only', array['companies:read'], null, null, 10) ->> 'key';
  begin perform plc.api_key_create(o1, 'Bad', array['students:write'], null, null); raise exception 'FAIL 1: bad scope'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.webhook_endpoint_add(o1, 'https://10.0.0.1/x', array['drive.created'], null); raise exception 'FAIL 1: ip endpoint'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  wh := (plc.webhook_endpoint_add(o1, 'https://hooks.example.com/placement', array['drive.created', 'application.status_changed', 'student.placed', 'offer.accepted'], 'QA') ->> 'id')::bigint;
  reset role;
  if exists (select 1 from plc.api_key where key_hash = key1) or key1 !~ '^epk_[0-9a-f]{48}$' then raise exception 'FAIL 1: key stored in clear'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.api_key; if n <> 0 then raise exception 'FAIL 1: other org sees keys'; end if;
  reset role;

  -- 2. webhooks queue on real events
  insert into plc.drive (org_id, company_id, title, status) values (o1, c1, 'E3 drive', 'registration_open') returning id into d1;
  insert into plc.job (org_id, company_id, drive_id, title, status) values (o1, c1, d1, 'Dev', 'open') returning id into j1;
  insert into plc.application (org_id, job_id, student_id) values (o1, j1, s1) returning id into a1;
  update plc.application set status = 'shortlisted' where id = a1;
  update plc.student set status = 'placed', status_reason = 'qa' where id = s1;
  select count(*) into n from plc.webhook_delivery where org_id = o1 and event in ('drive.created', 'application.status_changed', 'student.placed');
  if n <> 3 then raise exception 'FAIL 2: webhook events queued %', n; end if;
  if exists (select 1 from plc.webhook_delivery where org_id = o1 and (payload::text ilike '%e31@example.com%' or payload::text ilike '%9000000031%' or payload::text ilike '%2003-02-02%')) then
    raise exception 'FAIL 2: personal data in webhook'; end if;

  -- 3. the API: scopes, no personal fields, rate limit, read-only, revoke, cross-org
  r := plc.api_call('epk_' || repeat('0', 48), '203.0.113.1', 'GET', array['students'], '{}', null, null);
  if (r ->> 'status')::int <> 401 then raise exception 'FAIL 3: bad key %', r; end if;
  r := plc.api_call(key1, '203.0.113.1', 'GET', array['students'], '{}', null, null);
  if (r ->> 'status')::int <> 200 or jsonb_array_length(r -> 'body' -> 'data') <> 2 then raise exception 'FAIL 3: students %', r; end if;
  if (r -> 'body' -> 'data' -> 0) ?| array['email', 'phone', 'dob', 'gender', 'cgpa'] then raise exception 'FAIL 3: personal fields in API'; end if;
  r := plc.api_call(key1, '203.0.113.1', 'GET', array['students', s1::text], '{}', null, null);
  if (r -> 'body' -> 'data' ->> 'id')::bigint <> s1 then raise exception 'FAIL 3: one student %', r; end if;
  r := plc.api_call(key1, '203.0.113.1', 'GET', array['applications'], jsonb_build_object('drive_id', d1::text), null, null);
  if jsonb_array_length(r -> 'body' -> 'data') <> 1 then raise exception 'FAIL 3: applications %', r; end if;
  r := plc.api_call(key1, '203.0.113.1', 'GET', array['drives'], '{}', null, null);
  if jsonb_array_length(r -> 'body' -> 'data') <> 1 then raise exception 'FAIL 3: drives %', r; end if;
  r := plc.api_call(key1, '203.0.113.1', 'GET', array['offers'], '{}', null, null);
  if (r ->> 'status')::int <> 200 then raise exception 'FAIL 3: offers %', r; end if;
  r := plc.api_call(key1, '203.0.113.1', 'GET', array['reports', 'summary'], '{}', null, null);
  if (r ->> 'status')::int <> 200 then raise exception 'FAIL 3: reports %', r; end if;
  r := plc.api_call(key2, '203.0.113.1', 'GET', array['students'], '{}', null, null);
  if (r ->> 'status')::int <> 403 then raise exception 'FAIL 3: scope %', r; end if;
  r := plc.api_call(key1, '203.0.113.1', 'POST', array['students'], '{}', '{}', null);
  if (r ->> 'status')::int <> 405 then raise exception 'FAIL 3: write allowed'; end if;
  for n in 1..11 loop r := plc.api_call(key2, '203.0.113.1', 'GET', array['companies'], '{}', null, null); end loop;
  if (r ->> 'status')::int <> 429 then raise exception 'FAIL 3: rate limit %', r ->> 'status'; end if;
  select count(*) into n from plc.access_event where org_id = o1 and entity like 'api_%'; if n < 3 then raise exception 'FAIL 3: API reads not logged'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.api_key_revoke(o1, kid);
  reset role;
  if (plc.api_call(key1, '203.0.113.1', 'GET', array['whoami'], '{}', null, null) ->> 'status')::int <> 401 then raise exception 'FAIL 3: revoked key works'; end if;

  -- 4. notifications: the bell is per person; duplicates within 10 minutes once
  perform plc.notify(o1, us1, 'offer_issued', 'offer:1'); perform plc.notify(o1, us1, 'offer_issued', 'offer:1');
  perform plc.notify_office(o1, 'job_pending', 'job:' || j1);
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.notification where kind = 'offer_issued'; if n <> 1 then raise exception 'FAIL 4: duplicate notices %', n; end if;
  select count(*) into n from plc.notification where kind = 'job_pending'; if n <> 0 then raise exception 'FAIL 4: student sees office notices'; end if;
  if plc.notification_unread(o1) < 1 then raise exception 'FAIL 4: unread'; end if;
  perform plc.notification_read(o1, null);
  if plc.notification_unread(o1) <> 0 then raise exception 'FAIL 4: read all'; end if;
  begin perform plc.notify(o1, us2, 'x', null); raise exception 'FAIL 4: user called notify'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.notification where kind = 'job_pending'; if n <> 1 then raise exception 'FAIL 4: office notice %', n; end if;
  reset role;
  if exists (select 1 from plc.outbox where org_id = o1) then raise exception 'FAIL 4: email queued while off'; end if;

  -- 5. reminders once
  insert into plc.round (org_id, drive_id, seq, name, starts_at) values (o1, d1, 1, 'Aptitude', now() + interval '3 hours') returning id into rd;
  perform plc.reminder_sweep(); perform plc.reminder_sweep();
  if (select count(*) from plc.notification where kind = 'reminder_round' and org_id = o1) <> 0 then
    -- s1 is placed but the application is live, so a reminder is due exactly once
    if (select count(*) from plc.notification where kind = 'reminder_round' and org_id = o1) <> 1 then raise exception 'FAIL 5: reminder repeated'; end if;
  else raise exception 'FAIL 5: no reminder'; end if;

  -- 6. privacy: export, erase keeps counts, other org cannot decide
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.my_data_export(o1);
  if r -> 'record' ->> 'full_name' <> 'Ess One' or not (r ? 'consent_log') then raise exception 'FAIL 6: export %', r; end if;
  v := plc.data_request_create(o1, 'erase', 'Leaving');
  begin perform plc.data_request_create(o1, 'erase', 'again'); raise exception 'FAIL 6: duplicate request'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.data_request_decide(o1, v, true); raise exception 'FAIL 6: other org decided'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.data_request_decide(o1, v, true); raise exception 'FAIL 6: coordinator decided'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.data_request_decide(o1, v, true, 'Done');
  reset role;
  if (select full_name from plc.student where id = s1) <> 'Erased student' or (select email from plc.student where id = s1) is not null
     or (select user_id from plc.student where id = s1) is not null or (select status from plc.student where id = s1) <> 'placed' or (select programme from plc.student where id = s1) <> 'BTech' then
    raise exception 'FAIL 6: erasure'; end if;
  if (select count(*) from plc.application where student_id = s1) <> 1 then raise exception 'FAIL 6: counts lost'; end if;

  -- 7. alumni referral hook: idempotent, rejects by row, office only
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.import_alumni_referrals(o1, '[]'); raise exception 'FAIL 7: student imported'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  r := plc.import_alumni_referrals(o1, jsonb_build_array(jsonb_build_object('source_ref', 'm1', 'job_id', j1, 'alumnus', jsonb_build_object('name', 'Alum A', 'batch_year', 2015), 'note', 'Strong team'),
                                                       jsonb_build_object('source_ref', 'm2', 'job_id', 999999999)));
  if (r ->> 'saved')::int <> 1 or jsonb_array_length(r -> 'rejected') <> 1 then raise exception 'FAIL 7: import %', r; end if;
  r := plc.import_alumni_referrals(o1, jsonb_build_array(jsonb_build_object('source_ref', 'm1', 'job_id', j1, 'note', 'Updated')));
  if (select count(*) from plc.referral where org_id = o1) <> 1 or (select note from plc.referral where org_id = o1) <> 'Updated' then raise exception 'FAIL 7: not idempotent'; end if;
  if jsonb_array_length(plc.job_referrals(o1, j1)) <> 1 then raise exception 'FAIL 7: job_referrals'; end if;
  reset role;

  -- 8. internal helpers closed to users
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.api_call(key2, null, 'GET', array['whoami'], '{}', null, null); raise exception 'FAIL 8: api_call open to users'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc._erase_student(o1, s2); raise exception 'FAIL 8: erase open to users'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  raise notice 'test-0412 passed';
end $$;
