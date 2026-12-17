-- Self-test for 1047 (Eternity Admissions reports, scoring rules, tasks, automation, messages, calls, lead feeds, links). Rolled back by migrate.sh.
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
  o uuid; pb bigint; cyc bigint; l1 bigint; l2 bigint; l3 bigint; s0 int; tpl bigint; tev bigint; r jsonb; n int; fdk text; fdm bigint; fdt bigint; k text; tk bigint; au bigint;
  ap bigint; a bigint; fid bigint;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (uown, 'admissions@qa1047.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}'),
    (ucs, 'counsellor@qa1047.example.org', 'authenticated', 'authenticated', '{"full_name":"Neha"}');
  o := adm.signup_organisation('QA 1047 College', 'college', 'admissions@qa1047.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1047.example.org');
  cyc := adm._current_cycle(o);
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BBA","name":"BBA"}');
  perform adm.grant_role(o, 'counsellor@qa1047.example.org', 'counsellor', '{}');

  -- A. scoring rules add to the stage score; rescore applies them to old enquiries
  l1 := (adm.add_lead(o, jsonb_build_object('full_name', 'Riya', 'phone', '9811100001', 'email', 'riya@example.com', 'city', 'Jaipur', 'consent', true, 'owner_id', ucs,
           'utm', '{"utm_source":"google","utm_campaign":"bba-27"}'::jsonb)) ->> 'id')::bigint;
  s0 := (select score from adm.lead where id = l1);
  perform adm.save_score_rule(o, '{"label":"Home city","field":"city","op":"is","value":"jaipur","points":20}');
  perform adm.save_score_rule(o, '{"label":"Has email","field":"has_email","op":"yes","points":3}');
  n := adm.rescore(o);
  if n < 1 or (select score from adm.lead where id = l1) <> s0 + 23 then raise exception 'FAIL A1 % -> %', s0, (select score from adm.lead where id = l1); end if;
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.save_score_rule(%L, %L)', o, '{"label":"x","field":"city","op":"is","value":"x","points":1}'), 'Only an admissions head') then raise exception 'FAIL A2'; end if;

  -- B. calls with duration, tasks, the leaderboard and targets
  perform adm.log_call(o, l1, '{"outcome":"connected","duration_sec":185,"direction":"out","note":"Interested in BBA"}');
  if (select duration_sec from adm.activity where lead_id = l1 and kind = 'call') <> 185 then raise exception 'FAIL B1'; end if;
  tk := adm.save_task(o, l1, jsonb_build_object('title', 'Send fee structure', 'due_at', now() + interval '1 day'));
  if (select count(*) from adm.my_tasks(o)) <> 1 then raise exception 'FAIL B2'; end if;
  perform adm.done_task(o, tk);
  if (select count(*) from adm.my_tasks(o)) <> 0 then raise exception 'FAIL B3'; end if;
  perform pg_temp.as_user(uown);
  perform adm.save_target(o, jsonb_build_object('user_id', ucs, 'month', to_char(adm.today(), 'YYYY-MM-01'), 'calls', 100, 'admissions', 10));
  select to_jsonb(x) into r from adm.leaderboard(o) x where x.user_id = ucs;
  if (r ->> 'calls')::int <> 1 or (r ->> 'connected')::int <> 1 or (r ->> 'talk_minutes')::int <> 3 or (r ->> 't_calls')::int <> 100 then raise exception 'FAIL B4 %', r; end if;

  -- C. reports: by source, by UTM campaign, cohorts
  l2 := (adm.add_lead(o, jsonb_build_object('full_name', 'Aman', 'phone', '9811100002', 'consent', true)) ->> 'id')::bigint;
  if (select sum(leads) from adm.funnel_by(o, 'source')) <> 2 then raise exception 'FAIL C1'; end if;
  if not exists (select 1 from adm.funnel_by(o, 'utm_campaign') where key = 'bba-27' and leads = 1) then raise exception 'FAIL C2'; end if;
  if (select sum(leads) from adm.cohorts(o)) <> 2 then raise exception 'FAIL C3'; end if;
  if not pg_temp.refused(format('select * from adm.funnel_by(%L, %L)', o, 'nonsense'), 'Unknown grouping') then raise exception 'FAIL C4'; end if;

  -- D. templates, bulk and single messages into the outbox; opt-out is respected
  tpl := adm.save_template(o, '{"channel":"sms","name":"Open day","body":"Hi {{first_name}}, open day at {{institution}} on Sat. {{link}}"}');
  perform adm.opt_out(o, l2, 'Asked on the phone not to be messaged');
  r := adm.send_bulk(o, tpl, '{}'::jsonb);
  if (r ->> 'queued')::int <> 1 then raise exception 'FAIL D1 %', r; end if;
  if (select body from adm.outbox where lead_id = l1) not like 'Hi Riya, open day at QA 1047 College%' then raise exception 'FAIL D2 %', (select body from adm.outbox where lead_id = l1); end if;
  if (select status from adm.outbox where lead_id = l1) <> adm._sender_state() then raise exception 'FAIL D3'; end if;
  if not pg_temp.refused(format('select adm.send_one(%L, %s, null, %L, null, %L)', o, l2, 'sms', 'hello'), 'opted out') then raise exception 'FAIL D4'; end if;
  perform adm.send_one(o, l1, null, 'email', 'Fees', 'Dear {{name}}, the fee list is attached.');
  if (select count(*) from adm.outbox where lead_id = l1) <> 2 then raise exception 'FAIL D5'; end if;
  if adm.audience_count(o, '{"stage":["new","contacted"]}') <> 1 then raise exception 'FAIL D6'; end if;

  -- E. automation fires once per occasion
  au := adm.save_automation(o, '{"name":"Untouched for 2h","trigger":"new_untouched","after_hours":2,"action":"task","task_title":"Call the new enquiry"}');
  l3 := (adm.add_lead(o, jsonb_build_object('full_name', 'Kabir', 'phone', '9811100003', 'consent', true, 'owner_id', ucs)) ->> 'id')::bigint;
  update adm.lead set created_at = now() - interval '3 hours' where id = l3;
  n := adm.run_automations(o);
  if n < 1 or not exists (select 1 from adm.task where lead_id = l3 and made_by_kind = 'rule') then raise exception 'FAIL E1'; end if;
  if adm.run_automations(o) <> 0 then raise exception 'FAIL E2: fired twice'; end if;

  -- F. telephony feed: a missed call from a new number makes an enquiry; the same call twice is one
  fdt := adm.save_feed(o, '{"name":"Exotel","kind":"telephony"}');
  select intake_key into fdk from adm.feed_keys(o) where id = fdt;
  perform pg_temp.as_user(null);
  r := adm.call_event(fdk, '{"from":"+91 98111 00009","to":"08040000000","direction":"missed","ref":"call-1"}');
  if (r ->> 'lead_no') is null then raise exception 'FAIL F1 %', r; end if;
  if not (adm.call_event(fdk, '{"from":"+91 98111 00009","direction":"missed","ref":"call-1"}') ? 'repeat') then raise exception 'FAIL F2'; end if;
  if (select count(*) from adm.lead where org_id = o and phone = '9811100009') <> 1 then raise exception 'FAIL F3'; end if;

  -- G. a Meritto-style feed: secret header, confirmed events only, mapping, review queue
  perform pg_temp.as_user(uown);
  fdm := adm.save_feed(o, jsonb_build_object('name', 'Meritto', 'kind', 'meritto', 'header_name', 'X-Token', 'header_secret', 's3cret',
           'mapping', '{"full_name":"lead.name","phone":"lead.mobile","email":"lead.email","programme_code":"lead.course","external_id":"lead.id"}'::jsonb,
           'confirm_field', 'event', 'confirm_values', '["application_submitted"]'::jsonb));
  select intake_key into k from adm.feed_keys(o) where id = fdm;
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.feed_ingest(%L, %L, %L)', k, '{"x-token":"nope"}', '{"event":"application_submitted"}'), 'Wrong secret') then raise exception 'FAIL G1'; end if;
  if adm.feed_ingest(k, '{"x-token":"s3cret"}', '{"event":"lead_created","lead":{"id":"M1","name":"Tara","mobile":"9811100010"}}') ->> 'status' <> 'ignored' then raise exception 'FAIL G2'; end if;
  r := adm.feed_ingest(k, '{"x-token":"s3cret"}', '{"event":"application_submitted","lead":{"id":"M2","name":"Tara Singh","mobile":"9811100010","course":"bba"}}');
  if r ->> 'status' <> 'imported' or not exists (select 1 from adm.lead where org_id = o and phone = '9811100010' and programme_id = pb) then raise exception 'FAIL G3 %', r; end if;
  r := adm.feed_ingest(k, '{"x-token":"s3cret"}', '{"event":"application_submitted","lead":{"id":"M3","name":"No Contact"}}');
  if r ->> 'status' <> 'queued' then raise exception 'FAIL G4 %', r; end if;
  if (select payload -> 'lead' from adm.feed_intake where external_id = 'M2' and feed_id = fdm) is null then raise exception 'FAIL G5'; end if;
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.feed_decide(%L, %s, %L, %L)', o, (select id from adm.feed_intake where external_id = 'M3' and feed_id = fdm), 'reject', '{}'), 'Say why') then raise exception 'FAIL G6'; end if;
  perform adm.feed_decide(o, (select id from adm.feed_intake where external_id = 'M3' and feed_id = fdm), 'reject', '{"reason":"No phone or email"}');
  if (select status from adm.feed_intake where external_id = 'M3' and feed_id = fdm) <> 'rejected' then raise exception 'FAIL G7'; end if;

  -- H. a message to the applicant when an offer is made (event template)
  perform pg_temp.as_user(uown);
  tev := adm.save_template(o, '{"channel":"email","name":"Offer made","subject":"Your offer from {{institution}}","body":"Dear {{name}}, offer {{offer_no}}.","event":"offer"}');
  fid := adm.save_form(o, jsonb_build_object('name', 'UG', 'is_open', true));
  insert into adm.applicant (org_id, email) values (o, 'riya@example.com') returning id into ap;
  insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, programme1_id, lead_id, submitted_at)
  values (o, cyc, fid, ap, 'A27-00001', 'verified', 'Riya Sharma', pb, l1, now()) returning id into a;
  insert into adm.offer (org_id, cycle_id, application_id, programme_id, quota, seat_category, offer_no, expires_on)
  values (o, cyc, a, pb, 'institute', 'open', 'OF27-00001', adm.today() + 7);
  if (select subject from adm.outbox where application_id = a and why = 'event') <> 'Your offer from QA 1047 College' then raise exception 'FAIL H1'; end if;

  -- I. links registered; console summary only for the platform owner
  if (select count(*) from core.link_def where key in ('admissions_finance_fees', 'admissions_campustwin_admit')) <> 2 then raise exception 'FAIL I1'; end if;
  if adm.console_summary(o) is not null and not adm.is_platform_owner() then raise exception 'FAIL I2'; end if;
  if has_column_privilege('authenticated', 'adm.feed', 'intake_key', 'select') or has_column_privilege('authenticated', 'adm.feed', 'header_hash', 'select') then raise exception 'FAIL I3'; end if;
  raise notice 'test-1047: all passed';
end $$;
