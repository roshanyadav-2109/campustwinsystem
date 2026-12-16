-- Self-test for 1041 (Eternity Admissions enquiries CRM). Run rolled back by migrate.sh (--tests test-1041.sql).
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
  uown uuid := gen_random_uuid(); uc1 uuid := gen_random_uuid(); uc2 uuid := gen_random_uuid(); ucs uuid := gen_random_uuid(); uout uuid := gen_random_uuid();
  o uuid; o2 uuid; code text; pb bigint; pm bigint; r jsonb; l1 bigint; l2 bigint; l3 bigint; l4 bigint; n int; k text; src bigint; v_owner uuid; v_owner2 uuid;
begin
  insert into auth.users (id, email, aud, role) values
    (uown, 'admissions@qa1041.example.org', 'authenticated', 'authenticated'),
    (uc1, 'counsellor1@qa1041.example.org', 'authenticated', 'authenticated'),
    (uc2, 'counsellor2@qa1041.example.org', 'authenticated', 'authenticated'),
    (ucs, 'counsellor.mba@qa1041.example.org', 'authenticated', 'authenticated'),
    (uout, 'admissions@qa1041b.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1041 College', 'college', 'admissions@qa1041.example.org');
  o2 := adm.signup_organisation('QA 1041 Other', 'college', 'admissions@qa1041b.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1041.example.org');
  select public_code into code from adm.settings where org_id = o;

  perform pg_temp.as_user(uown);
  if (select count(*) from adm.source where org_id = o) <> 0 then null; end if;
  pb := adm.save_programme(o, '{"code":"BTECH","name":"B.Tech","level":"ug"}');
  pm := adm.save_programme(o, '{"code":"MBA","name":"MBA","level":"pg"}');
  perform adm.grant_role(o, 'counsellor1@qa1041.example.org', 'counsellor', '{}');
  perform adm.grant_role(o, 'counsellor2@qa1041.example.org', 'counsellor', '{}');
  perform adm.grant_role(o, 'counsellor.mba@qa1041.example.org', 'counsellor', '{"programmes":["MBA"]}');
  perform adm.save_assign_rule(o, jsonb_build_object('name', 'B.Tech round robin', 'programme_id', pb, 'counsellors', jsonb_build_array(uc1, uc2)));

  -- A. the public form: consent required, round robin, repeat on the same phone, nothing private taken from the visitor
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.public_enquiry(%L, %L)', code, '{"full_name":"Riya Sharma","phone":"9876500001"}'), 'consent') then raise exception 'FAIL A1: no consent accepted'; end if;
  r := adm.public_enquiry(code, jsonb_build_object('full_name', 'Riya Sharma', 'phone', '+91 98765 00001', 'programme_id', pb, 'consent', true,
                                                   'owner_id', uout, 'utm', jsonb_build_object('utm_source', 'google', 'utm_campaign', 'btech27', 'evil', 'x')));
  select id, owner_id into l1, v_owner from adm.lead where org_id = o and lead_no = r ->> 'lead_no';
  if v_owner is distinct from uc1 then raise exception 'FAIL A2: round robin gave % (wanted counsellor1)', v_owner; end if;
  if (select phone from adm.lead where id = l1) <> '9876500001' then raise exception 'FAIL A3: phone not normalised'; end if;
  if (select utm ? 'evil' or consent_channel <> 'web_form' or consent_at is null from adm.lead where id = l1) then raise exception 'FAIL A4: utm/consent'; end if;
  r := adm.public_enquiry(code, jsonb_build_object('full_name', 'Aman Gupta', 'phone', '9876500002', 'programme_id', pb, 'consent', true));
  select owner_id into v_owner2 from adm.lead where org_id = o and lead_no = r ->> 'lead_no';
  if v_owner2 is distinct from uc2 then raise exception 'FAIL A5: round robin did not move on'; end if;
  r := adm.public_enquiry(code, jsonb_build_object('full_name', 'Riya S', 'phone', '09876500001', 'programme_id', pm, 'consent', true));
  if not (r ->> 'lead_no') = (select lead_no from adm.lead where id = l1) then raise exception 'FAIL A6: repeat made a new enquiry'; end if;
  if (select programme2_id from adm.lead where id = l1) is distinct from pm then raise exception 'FAIL A7: second programme not kept'; end if;
  if (select count(*) from adm.intake_log where org_id = o) <> 3 then raise exception 'FAIL A8: intake log %', (select count(*) from adm.intake_log where org_id = o); end if;
  if not pg_temp.refused(format('select adm.public_enquiry(%L, %L)', 'nosuchcode', '{"full_name":"X Y","phone":"9876500009","consent":true}'), 'not open') then raise exception 'FAIL A9: unknown code'; end if;

  -- B. the office: duplicate refused, force keeps a link, consent by who typed it, scoped counsellor
  perform pg_temp.as_user(uc1);
  if not pg_temp.refused(format('select adm.add_lead(%L, %L)', o, '{"full_name":"Riya","phone":"9876500001","consent":true}'), 'DUPLICATE:E') then raise exception 'FAIL B1: duplicate not caught'; end if;
  if not pg_temp.refused(format('select adm.add_lead(%L, %L)', o, '{"full_name":"Neha","phone":"9876500003"}'), 'consent') then raise exception 'FAIL B2: no consent tick accepted'; end if;
  r := adm.add_lead(o, '{"full_name":"Riya Sharma (mother called)","phone":"9876500001","consent":true,"force":true}');
  l2 := (r ->> 'id')::bigint;
  if (select duplicate_of from adm.lead where id = l2) is distinct from l1 then raise exception 'FAIL B3: forced lead not linked'; end if;
  if (select owner_id from adm.lead where id = l2) is distinct from uc1 then raise exception 'FAIL B4: counsellor did not take own enquiry'; end if;
  if (select consent_by from adm.lead where id = l2) !~ 'typed by' then raise exception 'FAIL B5: consent proof'; end if;
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.add_lead(%L, %L)', o, jsonb_build_object('full_name', 'Kabir', 'phone', '9876500004', 'programme_id', pb, 'consent', true)), 'outside your scope') then
    raise exception 'FAIL B6: scoped counsellor added outside scope';
  end if;
  r := adm.add_lead(o, jsonb_build_object('full_name', 'Kabir', 'phone', '9876500004', 'programme_id', pm, 'consent', true));
  l3 := (r ->> 'id')::bigint;
  set local role authenticated;
  select count(*) into n from adm.lead where org_id = o;
  reset role;
  if n <> 1 then raise exception 'FAIL B7: scoped counsellor sees % enquiries (wanted 1)', n; end if;
  if not pg_temp.refused(format('select adm.log_activity(%L, %s, %L)', o, l1, '{"kind":"note","note":"x"}'), 'cannot work on this enquiry') then raise exception 'FAIL B8: worked outside scope'; end if;

  -- C. working an enquiry: a call moves new -> contacted; lost needs a reason; heads only for applied; timeline append-only
  perform pg_temp.as_user(uc1);
  if not pg_temp.refused(format('select adm.log_activity(%L, %s, %L)', o, l1, '{"kind":"call"}'), 'how the call went') then raise exception 'FAIL C1'; end if;
  perform adm.log_activity(o, l1, '{"kind":"call","outcome":"no_answer"}');
  if (select stage from adm.lead where id = l1) <> 'new' then raise exception 'FAIL C2: no answer moved the stage'; end if;
  perform adm.log_activity(o, l1, jsonb_build_object('kind', 'call', 'outcome', 'connected', 'note', 'Wants hostel', 'next_follow_up_at', now() + interval '2 days', 'temperature', 'hot'));
  if (select stage <> 'contacted' or attempts <> 2 or temperature <> 'hot' or score < 30 from adm.lead where id = l1) then raise exception 'FAIL C3: % ', (select row(stage, attempts, temperature, score) from adm.lead where id = l1); end if;
  if not pg_temp.refused(format('select adm.set_stage(%L, %s, %L)', o, l1, 'lost'), 'why the enquiry was lost') then raise exception 'FAIL C4'; end if;
  if not pg_temp.refused(format('select adm.set_stage(%L, %s, %L)', o, l1, 'applied'), 'Only an admissions head') then raise exception 'FAIL C5'; end if;
  perform adm.set_stage(o, l1, 'interested');
  if not pg_temp.refused(format('update adm.activity set note = %L where lead_id = %s', 'changed', l1), 'cannot be edited') then raise exception 'FAIL C6: timeline edited'; end if;
  if (select count(*) from adm.queue(o) q where q.id = l1) <> 1 then raise exception 'FAIL C7: not in the queue'; end if;
  perform pg_temp.as_user(uc2);
  if not pg_temp.refused(format('select adm.assign_leads(%L, array[%s]::bigint[], %L)', o, l1, uc1), 'only take enquiries themselves') then raise exception 'FAIL C8'; end if;
  if adm.assign_leads(o, array[l1], uc2) <> 0 then raise exception 'FAIL C9: took an assigned enquiry'; end if;

  -- D. head: merge, duplicates, import, webhook, legacy copy, funnel
  perform pg_temp.as_user(uown);
  if (select count(*) from adm.duplicates(o)) < 1 then raise exception 'FAIL D1: duplicate pair not listed'; end if;
  perform adm.merge_leads(o, l1, l2);
  if (select merged_into from adm.lead where id = l2) is distinct from l1 or (select count(*) from adm.activity where lead_id = l2) <> 0 then raise exception 'FAIL D2: merge'; end if;
  r := adm.import_leads(o, '[{"full_name":"Imran Khan","phone":"9876500010","programme_code":"btech"},{"full_name":"Aman Again","phone":"9876500002"},{"full_name":"X","phone":"12"}]', 'fair-list.csv');
  if (r ->> 'added')::int <> 1 or (r ->> 'repeat')::int <> 1 or jsonb_array_length(r -> 'errors') <> 1 then raise exception 'FAIL D3: import %', r; end if;
  if (select consent_channel <> 'import' or consent_by !~ 'fair-list.csv' from adm.lead where org_id = o and phone = '9876500010') then raise exception 'FAIL D4: import consent'; end if;
  src := adm.save_source(o, '{"kind":"ad_meta","name":"Meta lead form","campaign":"MBA 2027","cost":25000}');
  select intake_key into k from adm.source where id = src;
  perform pg_temp.as_user(null);
  r := adm.webhook_lead(k, '{"full_name":"Zara","email":"Zara@Example.com","programme_code":"MBA","consent":true}');
  if (select source_id <> src or email <> 'zara@example.com' from adm.lead where org_id = o and lead_no = r ->> 'lead_no') then raise exception 'FAIL D5: webhook'; end if;
  if not pg_temp.refused(format('select adm.webhook_lead(%L, %L)', 'wrongkey', '{"full_name":"Q","phone":"9876500011","consent":true}'), 'Unknown or closed') then raise exception 'FAIL D6'; end if;
  perform pg_temp.as_user(uown);
  if adm.import_legacy(o) < 0 then raise exception 'FAIL D7'; end if;
  r := adm.funnel(o);
  if (r ->> 'total')::int < 5 or jsonb_array_length(r -> 'sources') < 2 then raise exception 'FAIL D8: funnel %', r; end if;
  perform pg_temp.as_user(uc1);
  if not pg_temp.refused(format('select adm.merge_leads(%L, %s, %s)', o, l1, l3), 'Only an admissions head') then raise exception 'FAIL D9'; end if;
  if (select count(*) from adm.source_keys(o)) <> 0 then raise exception 'FAIL D10: counsellor read source keys'; end if;

  -- E. another institution sees nothing; after the plan the form is closed
  perform pg_temp.as_user(uout);
  set local role authenticated;
  select count(*) into n from adm.lead where org_id = o;
  reset role;
  if n <> 0 then raise exception 'FAIL E1: other institution sees enquiries'; end if;
  perform pg_temp.as_user(null);
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o and product_code = 'admissions';
  if not pg_temp.refused(format('select adm.public_enquiry(%L, %L)', code, '{"full_name":"Late","phone":"9876500020","consent":true}'), 'not open') then raise exception 'FAIL E2'; end if;
  raise notice 'test-1041: all passed';
end $$;
