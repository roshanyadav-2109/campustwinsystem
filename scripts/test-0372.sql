-- Self-test for 0372 (Alumni E: open API, webhooks, privacy). Run (0370, 0371 live):
--   SUPABASE_REF=uiakimzaixtfcklqlwqz python scripts/dry-run.py supabase/migrations/0372_alum_api_privacy.sql scripts/test-0372.sql
do $$
declare
  ua uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; m3 bigint; ev bigint; camp bigint; j jsonb; n int; key1 text; key2 text; kid bigint; wh bigint; req bigint; r jsonb; missing text;
begin
  insert into auth.users (id, email, aud, role) select x, 'qa-e3-' || substr(x::text, 1, 8) || '@example.com', 'authenticated', 'authenticated' from unnest(array[ua, uv, u1, u2, ux]) x;
  insert into core.organisation (id, name) values (o1, 'Sample — alum E api'), (o2, 'Sample — alum E api 2');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'x'), (o2, 'y');
  insert into alum.member (org_id, full_name, email, phone, batch_year, programme, status, user_id, show_in_directory) values
    (o1, 'A One', 'a1@example.com', '9999999991', 2010, 'MBA', 'verified', u1, true), (o1, 'A Two', 'a2@example.com', '9999999992', 2011, 'MBA', 'verified', u2, false);
  select id into m1 from alum.member where org_id = o1 and email = 'a1@example.com'; select id into m2 from alum.member where org_id = o1 and email = 'a2@example.com';
  insert into alum.role_grant (org_id, user_id, role, scope) values (o1, ua, 'office_admin', '{}'), (o1, uv, 'viewer', '{}');
  insert into core.membership (org_id, user_id, role) values (o2, ux, 'owner');
  insert into alum.event (org_id, title, starts_at, kind, status, visibility) values (o1, 'Public meet', now() + interval '5 days', 'meetup', 'published', 'public') returning id into ev;
  insert into alum.event (org_id, title, starts_at, kind, status, visibility) values (o1, 'Members only', now() + interval '6 days', 'meetup', 'published', 'members');
  insert into alum.campaign (org_id, title, fund_type) values (o1, 'Fund', 'corpus') returning id into camp;

  -- 1. keys and webhooks: office only, key shown once, hash stored
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.api_key_create(o1, 'Nope', array['members:read'], null, null); raise exception 'FAIL 1: viewer made a key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.api_key_create(o1, 'Website', array['members:read', 'events:read', 'giving:read'], null, null, 300);
  key1 := j ->> 'key'; kid := (j ->> 'id')::bigint;
  j := alum.api_key_create(o1, 'Events only', array['events:read'], null, null, 10); key2 := j ->> 'key';
  begin perform alum.api_key_create(o1, 'Bad', array['members:write'], null, null); raise exception 'FAIL 1: bad scope'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.webhook_endpoint_add(o1, 'http://example.com/x', array['member.verified'], null); raise exception 'FAIL 1: http endpoint'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.webhook_endpoint_add(o1, 'https://127.0.0.1/x', array['member.verified'], null); raise exception 'FAIL 1: ip endpoint'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := alum.webhook_endpoint_add(o1, 'https://hooks.example.com/alumni', array['member.verified', 'donation.recorded', 'event.registered'], 'Sample');
  wh := (j ->> 'id')::bigint;
  if (j ->> 'secret') !~ '^whsec_' then raise exception 'FAIL 1: secret'; end if;
  reset role;
  if (select count(*) from alum.api_key where key_hash = key1) <> 0 then raise exception 'FAIL 1: key stored in clear'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from alum.api_key; if n <> 0 then raise exception 'FAIL 1: other organisation sees keys'; end if;
  reset role;

  -- 2. the API
  r := alum.api_call('eak_' || repeat('0', 48), '203.0.113.1', 'GET', array['members'], '{}', null, null);
  if (r ->> 'status')::int <> 401 then raise exception 'FAIL 2: bad key %', r; end if;
  r := alum.api_call(key1, '203.0.113.1', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status')::int <> 200 then raise exception 'FAIL 2: whoami %', r; end if;
  r := alum.api_call(key1, '203.0.113.1', 'GET', array['members'], '{}', null, null);
  if (r ->> 'status')::int <> 200 or jsonb_array_length(r -> 'body' -> 'data') <> 1 then raise exception 'FAIL 2: members %', r; end if;
  if (r -> 'body' -> 'data' -> 0) ? 'email' or (r -> 'body' -> 'data' -> 0) ? 'phone' then raise exception 'FAIL 2: contact in members'; end if;
  r := alum.api_call(key1, '203.0.113.1', 'GET', array['members', m2::text], '{}', null, null);
  if (r ->> 'status')::int <> 404 then raise exception 'FAIL 2: unlisted member readable %', r; end if;
  r := alum.api_call(key2, '203.0.113.1', 'GET', array['members'], '{}', null, null);
  if (r ->> 'status')::int <> 403 then raise exception 'FAIL 2: scope %', r; end if;
  r := alum.api_call(key2, '203.0.113.1', 'GET', array['events'], '{}', null, null);
  if jsonb_array_length(r -> 'body' -> 'data') <> 1 then raise exception 'FAIL 2: events %', r; end if;
  r := alum.api_call(key1, '203.0.113.1', 'POST', array['members'], '{}', '{}', null);
  if (r ->> 'status')::int <> 405 then raise exception 'FAIL 2: write allowed %', r; end if;
  r := alum.api_call(key1, '203.0.113.1', 'GET', array['giving', 'summary'], '{}', null, null);
  if (r ->> 'status')::int <> 200 then raise exception 'FAIL 2: giving %', r; end if;
  for n in 1..12 loop r := alum.api_call(key2, '203.0.113.1', 'GET', array['events'], '{}', null, null); end loop;
  if (r ->> 'status')::int <> 429 then raise exception 'FAIL 2: rate limit %', r ->> 'status'; end if;
  select count(*) into n from alum.access_event where org_id = o1 and entity in ('api_members', 'api_giving'); if n < 2 then raise exception 'FAIL 2: API reads not logged'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.api_key_revoke(o1, kid);
  reset role;
  r := alum.api_call(key1, '203.0.113.1', 'GET', array['whoami'], '{}', null, null);
  if (r ->> 'status')::int <> 401 then raise exception 'FAIL 2: revoked key works'; end if;

  -- 3. webhooks queue on the real events, without donor details
  insert into alum.member (org_id, full_name, email, batch_year, status, kind) values (o1, 'New Verified', 'nv@example.com', 2020, 'pending', 'alumnus') returning id into m3;
  update alum.member set status = 'verified', verified_at = now() where id = m3;
  insert into alum.donation (org_id, campaign_id, member_id, donor_name, donor_citizenship, amount, mode, donated_on, eligible_80g, status)
  values (o1, camp, m1, 'A One', 'indian', 1000, 'upi', current_date, false, 'recorded');
  select count(*) into n from alum.webhook_delivery where org_id = o1 and event = 'member.verified'; if n <> 1 then raise exception 'FAIL 3: member.verified queued %', n; end if;
  select count(*) into n from alum.webhook_delivery where org_id = o1 and event = 'donation.recorded'; if n <> 1 then raise exception 'FAIL 3: donation.recorded queued %', n; end if;
  if exists (select 1 from alum.webhook_delivery where event = 'donation.recorded' and org_id = o1 and (payload::text ilike '%A One%' or payload::text ilike '%pan%')) then raise exception 'FAIL 3: donor details in payload'; end if;

  -- 4. consent: withdrawal acts at once
  insert into alum.privacy (org_id, member_id, field, visible_to) values (o1, m1, 'email', 'public');
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  perform alum.consent_set(o1, 'directory', true);
  perform alum.consent_set(o1, 'directory', false);
  perform alum.consent_set(o1, 'contact_sharing', false);
  j := alum.consent_state(o1);
  if (j -> 'directory' ->> 'granted')::boolean then raise exception 'FAIL 4: directory still granted'; end if;
  begin perform alum.consent_set(o1, 'selling', true); raise exception 'FAIL 4: unknown purpose'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  if (select show_in_directory from alum.member where id = m1) then raise exception 'FAIL 4: still listed'; end if;
  if (select visible_to from alum.privacy where member_id = m1 and field = 'email') <> 'none' then raise exception 'FAIL 4: email still shared'; end if;

  -- 5. data export and erasure
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.my_data_export(o1);
  if (j -> 'profile' ->> 'full_name') <> 'A One' or jsonb_array_length(j -> 'donations') <> 1 then raise exception 'FAIL 5: export %', j; end if;
  req := alum.data_request_create(o1, 'erase', 'leaving');
  begin perform alum.data_request_create(o1, 'erase'); raise exception 'FAIL 5: second open request'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform alum.data_request_decide(o1, req, true); raise exception 'FAIL 5: alumnus decided own request'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform alum.data_request_decide(o1, req, false); raise exception 'FAIL 5: refused without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.data_request_decide(o1, req, true, 'done');
  reset role;
  select * into r from (select to_jsonb(m) x from alum.member m where m.id = m1) z;
  if (select full_name from alum.member where id = m1) <> 'Former alumnus' or (select email from alum.member where id = m1) is not null or (select erased_at from alum.member where id = m1) is null then
    raise exception 'FAIL 5: not anonymised'; end if;
  if (select donor_name from alum.donation where member_id = m1 limit 1) <> 'A One' then raise exception 'FAIL 5: donor name lost from donation'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true); set local role authenticated;
  if alum.my_member(o1) is not null then raise exception 'FAIL 5: erased alumnus still signed in'; end if;
  reset role;

  -- 6. whole-organisation export and the sweep
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  j := alum.export_table(o1, 'member');
  if jsonb_array_length(j) <> 3 then raise exception 'FAIL 6: export rows %', jsonb_array_length(j); end if;
  begin perform alum.export_table(o1, 'api_key'); raise exception 'FAIL 6: exported keys'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform alum.privacy_sweep();

  -- 7. every table of this migration is audited (except the system-written ones)
  select string_agg(c.relname, ', ') into missing from pg_class c
   where c.relnamespace = 'alum'::regnamespace and c.relname in ('api_key', 'webhook_endpoint', 'privacy_setting', 'data_request')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal and g.tgname = 'audit_change');
  if missing is not null then raise exception 'FAIL 7: no audit trigger on %', missing; end if;
end $$;
