-- Self-test for 1049 (Eternity Admissions messaging connectors: encrypted keys, switching on, the sender's claim / settle, delivery notices,
-- STOP replies, the demo never sending). Rolled back by migrate.sh.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); ucs uuid := gen_random_uuid();
  o uuid; l1 bigint; l2 bigint; tpl bigint; tpw bigint; csms bigint; cmail bigint; r jsonb; n int; tk text; ob bigint; att int; skey text; rec record;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (uown, 'admissions@qa1049.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}'),
    (ucs, 'counsellor@qa1049.example.org', 'authenticated', 'authenticated', '{"full_name":"Neha"}');
  o := adm.signup_organisation('QA 1049 College', 'college', 'admissions@qa1049.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1049.example.org');
  perform pg_temp.as_user(uown);
  perform adm.grant_role(o, 'counsellor@qa1049.example.org', 'counsellor', '{}');
  l1 := (adm.add_lead(o, jsonb_build_object('full_name', 'Riya Sharma', 'phone', '9811200001', 'email', 'riya@example.com', 'consent', true)) ->> 'id')::bigint;
  l2 := (adm.add_lead(o, jsonb_build_object('full_name', 'Aman Rao', 'phone', '9811200002', 'consent', true)) ->> 'id')::bigint;
  tpl := adm.save_template(o, '{"channel":"sms","name":"Open day","body":"Hi {{first_name}}, open day on Sat.","dlt_id":"1107160000000012345"}');

  -- A. without a provider, messages wait; a counsellor cannot connect providers
  r := adm.send_bulk(o, tpl, '{}'::jsonb);
  if r ->> 'status' <> 'waiting_sender' or (select count(*) from adm.outbox where org_id = o and status = 'waiting_sender') <> 2 then raise exception 'FAIL A1 %', r; end if;
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.connector_save(%L, %L)', o, '{"provider":"msg91"}'), 'Only an admissions head or the IT coordinator') then raise exception 'FAIL A2'; end if;

  -- B. keys are stored only in the vault (hints keep the last 4); checks in words; needed fields before switching on
  perform pg_temp.as_user(uown);
  if not pg_temp.refused(format('select adm.connector_save(%L, %L)', o, '{"provider":"msg91","config":{"sender_id":"TOOLONG1"}}'), 'sender id') then raise exception 'FAIL B1'; end if;
  csms := adm.connector_save(o, '{"provider":"msg91","label":"MSG91","config":{"sender_id":"QACOLL"},"secret":{"authkey":"abcd1234SECRETKEY9876"}}');
  if (select hints ->> 'authkey' from adm.connector where id = csms) <> '...9876' then raise exception 'FAIL B2'; end if;
  if (select config::text from adm.connector where id = csms) like '%SECRETKEY%' then raise exception 'FAIL B3: secret in plain settings'; end if;
  if (select adm._conn_secret(c) ->> 'authkey' from adm.connector c where c.id = csms) <> 'abcd1234SECRETKEY9876' then raise exception 'FAIL B4: not in the vault'; end if;
  if (select count(*) from vault.secrets s join adm.connector c on c.secret_id = s.id where c.id = csms and s.secret like '%SECRETKEY%') <> 0 then raise exception 'FAIL B5: vault not encrypted'; end if;
  if not pg_temp.refused(format('select adm.connector_activate(%L, %s, true)', o, csms), 'Fill in every needed field') then raise exception 'FAIL B6'; end if;
  perform adm.connector_save(o, jsonb_build_object('id', csms, 'config', '{"sender_id":"QACOLL","pe_id":"1201160000000012345"}'::jsonb, 'secret', '{"authkey":""}'::jsonb));
  if (select adm._conn_secret(c) ->> 'authkey' from adm.connector c where c.id = csms) <> 'abcd1234SECRETKEY9876' then raise exception 'FAIL B7: blank secret did not keep'; end if;
  if has_column_privilege('authenticated', 'adm.connector', 'secret_id', 'select') or has_column_privilege('authenticated', 'adm.connector', 'status_key', 'select') then raise exception 'FAIL B8'; end if;

  -- C. switching on releases recent waiting messages; the sender gets them with the keys; settle sent / retry / failed
  n := adm.connector_activate(o, csms, true);
  if n <> 2 or (select count(*) from adm.outbox where org_id = o and status = 'queued') <> 2 then raise exception 'FAIL C1 %', n; end if;
  update adm.connector set rate_per_min = 1 where id = csms;
  perform pg_temp.as_user(null);
  select count(*), min(x.id), min(x.attempt), min(x.secret) into n, ob, att, tk from adm.sender_claim(50) x where x.org_id = o;
  if n <> 1 then raise exception 'FAIL C2: rate per minute not kept (%)', n; end if;
  if tk not like '%SECRETKEY%' or (select template_ref from adm.outbox where id = ob) <> '1107160000000012345' then raise exception 'FAIL C3'; end if;
  perform adm.sender_settle(ob, att, true, 'msg91-req-1', null);
  if (select status from adm.outbox where id = ob) <> 'sent' then raise exception 'FAIL C4'; end if;
  perform adm.sender_settle(ob, att, false, null, 'late answer');      -- an old try changes nothing
  if (select status from adm.outbox where id = ob) <> 'sent' then raise exception 'FAIL C5'; end if;
  update adm.connector set rate_per_min = 60 where id = csms;
  update adm.outbox set claimed_at = now() - interval '2 minutes' where id = ob;
  select x.id, x.attempt into ob, att from adm.sender_claim(50) x where x.org_id = o;
  perform adm.sender_settle(ob, att, false, null, 'MSG91: timeout', true);
  if (select status from adm.outbox where id = ob) <> 'queued' or (select next_try_at from adm.outbox where id = ob) <= now() then raise exception 'FAIL C6'; end if;
  update adm.outbox set attempts = 2, next_try_at = now() - interval '1 second' where id = ob;
  select x.id, x.attempt into ob, att from adm.sender_claim(50) x where x.org_id = o;
  perform adm.sender_settle(ob, att, false, null, 'MSG91: Invalid template', true);
  if (select status from adm.outbox where id = ob) <> 'failed' or (select error from adm.outbox where id = ob) <> 'MSG91: Invalid template' then raise exception 'FAIL C7'; end if;
  if not exists (select 1 from adm.activity where lead_id = (select lead_id from adm.outbox where id = ob) and note like 'Sms not sent: MSG91: Invalid template%') then raise exception 'FAIL C8'; end if;

  -- D. delivery notices and a STOP reply (opt-out cancels what is queued)
  select status_key into skey from adm.connector where id = csms;
  r := adm.sender_status(skey, '[{"ref":"msg91-req-1","status":"delivered"}]');
  if (r ->> 'updated')::int <> 1 or (select status from adm.outbox where provider_ref = 'msg91-req-1') <> 'delivered' then raise exception 'FAIL D1 %', r; end if;
  perform pg_temp.as_user(uown);
  perform adm.send_one(o, l2, tpl);
  if (select status from adm.outbox where lead_id = l2 order by id desc limit 1) <> 'queued' then raise exception 'FAIL D2'; end if;
  perform pg_temp.as_user(null);
  r := adm.sender_status(skey, '[{"stop_phone":"+91 98112 00002"}]');
  if (r ->> 'opted_out')::int <> 1 or (select opted_out_at from adm.lead where id = l2) is null then raise exception 'FAIL D3 %', r; end if;
  if (select status from adm.outbox where lead_id = l2 order by id desc limit 1) <> 'cancelled' then raise exception 'FAIL D4'; end if;
  if not pg_temp.refused(format('select adm.sender_status(%L, %L)', 'nope', '[]'), 'Unknown connector') then raise exception 'FAIL D5'; end if;

  -- E. one active connector per channel; test tickets are one-time; removal deletes the vault secret
  perform pg_temp.as_user(uown);
  cmail := adm.connector_save(o, '{"provider":"resend","config":{"from_email":"admissions@qa1049.example.org"},"secret":{"api_key":"re_test_123456789"}}');
  perform adm.connector_activate(o, cmail, true);
  tk := adm.connector_ticket(o, cmail);
  perform pg_temp.as_user(null);
  r := adm.connector_load(tk);
  if r ->> 'provider' <> 'resend' or (r ->> 'secret') not like '%re_test_123456789%' then raise exception 'FAIL E1'; end if;
  if adm.connector_load(tk) is not null then raise exception 'FAIL E2: ticket used twice'; end if;
  perform adm.connector_tested(cmail, true, 'Sent to the test address');
  perform pg_temp.as_user(uown);
  if not (select tested_ok from adm.connector where id = cmail) then raise exception 'FAIL E3'; end if;
  tk := (select secret_id::text from adm.connector where id = cmail);
  perform adm.connector_remove(o, cmail);
  if exists (select 1 from vault.secrets where id = tk::uuid) then raise exception 'FAIL E4'; end if;
  if jsonb_array_length(adm.connectors(o)) <> 1 then raise exception 'FAIL E5'; end if;

  -- F. promotional SMS wait outside 10:00-21:00 India time
  tpw := adm.save_template(o, '{"channel":"sms","name":"Promo","body":"Admissions open","dlt_id":"1107160000000099999","category":"promo"}');
  perform adm.send_one(o, l1, tpw);
  perform pg_temp.as_user(null);
  select count(*) into n from adm.sender_claim(50) x where x.org_id = o and x.template_ref = '1107160000000099999';
  if extract(hour from now() at time zone 'Asia/Kolkata') between 10 and 20 then
    if n <> 1 then raise exception 'FAIL F1 (day)'; end if;
  elsif n <> 0 then raise exception 'FAIL F1 (night): promotional SMS handed out at night'; end if;

  -- G. the demo never sends: messages are kept, the sender gets nothing
  if to_regclass('sandbox.marker') is null then
    create schema if not exists sandbox;
    create table sandbox.marker (x int);
    insert into sandbox.marker values (1);
    perform pg_temp.as_user(uown);
    perform adm.send_one(o, l1, tpl);
    if (select status from adm.outbox where lead_id = l1 order by id desc limit 1) <> 'demo_not_sent' then raise exception 'FAIL G1'; end if;
    update adm.outbox set status = 'queued', next_try_at = now() where org_id = o and status = 'demo_not_sent';
    perform pg_temp.as_user(null);
    if exists (select 1 from adm.sender_claim(50)) then raise exception 'FAIL G2: the demo handed out a message'; end if;
    drop table sandbox.marker;
  end if;
  raise notice 'test-1049: all passed';
end $$;
