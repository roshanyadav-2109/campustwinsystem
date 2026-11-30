-- Self-test for migration 0311: application forms and video interview links. Run via scripts/dry-run.py (rolls back).
do $$
declare
  o uuid; ua uuid; ub uuid; boss bigint; e1 bigint; op bigint; r jsonb; qid1 bigint; qid2 bigint; qid3 bigint; qid4 bigint; code text; app bigint; iv bigint; s jsonb; v_n int;
begin
  select id into ua from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - Forms and meetings', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.settings (org_id, brand_name, default_state, sub_address) values (o, 'Sample Forms', 'Karnataka', 'sample-forms-0311');
  insert into hr.employee (org_id, code, full_name, email, user_id, date_of_joining) values (o, 'B1', 'Boss One', 'boss@x.test', ua, '2020-01-01') returning id into boss;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o, 'E1', 'Asha K', 'a@x.test', '2021-01-01') returning id into e1;
  insert into hr.role_grant (org_id, user_id, role) values (o, ua, 'hr_head') on conflict do nothing;
  insert into hr.opening (org_id, title, status, is_public) values (o, 'Maths teacher', 'open', true) returning id into op;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);

  -- forms
  code := hr.save_form(op, '{"phone":"required","employer":"hidden"}', 'Welcome', jsonb_build_array(
    jsonb_build_object('label', 'Do you hold a B.Ed?', 'kind', 'yes_no', 'required', true, 'on_fail', 'reject', 'ok_values', jsonb_build_array('Yes')),
    jsonb_build_object('label', 'Notice period', 'kind', 'single', 'options', jsonb_build_array('Immediate', '1 month', '3 months'), 'on_fail', 'flag', 'ok_values', jsonb_build_array('Immediate', '1 month')),
    jsonb_build_object('label', 'Expected salary', 'kind', 'number', 'required', true),
    jsonb_build_object('label', 'Certificate', 'kind', 'file')));
  if code !~ '^[a-z2-9]{8}$' then raise exception 'FAIL short code %', code; end if;
  select id into qid1 from hr.apply_question where opening_id = op and label = 'Do you hold a B.Ed?';
  select id into qid2 from hr.apply_question where opening_id = op and label = 'Notice period';
  select id into qid3 from hr.apply_question where opening_id = op and label = 'Expected salary';
  select id into qid4 from hr.apply_question where opening_id = op and label = 'Certificate';
  begin perform hr.save_form(op, '{}', null, '[{"label":"x","kind":"short_text","on_fail":"reject"}]'); raise exception 'FAIL rule on text';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.save_form(op, '{"bogus":"required"}', null, '[]'); raise exception 'FAIL bad builtin';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform hr.save_form(op, '{"phone":"required","employer":"hidden"}', 'Welcome', (select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'kind', kind, 'required', required, 'options', options, 'on_fail', on_fail, 'ok_values', to_jsonb(ok_values)) order by position) from hr.apply_question where opening_id = op));
  if (select count(*) from hr.apply_question where opening_id = op) <> 4 or not exists (select 1 from hr.apply_question where id = qid1) then raise exception 'FAIL resave'; end if;

  if (hr.public_form('sample-forms-0311', op) ->> 'published')::boolean then raise exception 'FAIL draft shown'; end if;
  perform hr.publish_form(op, true);
  r := hr.public_form('sample-forms-0311', op);
  if (r ->> 'published')::boolean is not true or jsonb_array_length(r -> 'questions') <> 4 then raise exception 'FAIL public form %', r; end if;
  if r::text like '%ok_values%' or r::text like '%on_fail%' then raise exception 'FAIL rules leaked to the public'; end if;
  if hr.public_short(code) ->> 'sub' <> 'sample-forms-0311' then raise exception 'FAIL short link'; end if;
  if hr.public_short('nonexist') is not null or hr.public_short('bad') is not null then raise exception 'FAIL short junk'; end if;

  -- applying
  r := hr.public_apply('sample-forms-0311', op, 'Cand One', 'c1@x.test', null, null, null, null, null, true, '1.1.1.1', null, null, null, null, 'naukri', '[]');
  if r ->> 'error' not like 'Please enter your phone%' then raise exception 'FAIL phone required %', r; end if;
  r := hr.public_apply('sample-forms-0311', op, 'Cand One', 'c1@x.test', '999', null, null, null, null, true, '1.1.1.2', null, null, null, null, 'naukri', '[]');
  if r ->> 'error' not like 'Please answer%' then raise exception 'FAIL required q %', r; end if;
  r := hr.public_apply('sample-forms-0311', op, 'Cand One', 'c1@x.test', '999', 'Hidden Co', null, null, null, true, '1.1.1.3', null, null, null, null, 'NauKri!!',
    jsonb_build_array(jsonb_build_object('q', qid1, 'v', 'Yes'), jsonb_build_object('q', qid2, 'v', '3 months'), jsonb_build_object('q', qid3, 'v', 45000.5),
      jsonb_build_object('q', qid4, 'fk', 'hr/' || o || '/recruit/abc.pdf', 'ft', 'application/pdf', 'fs', 1000)));
  if r ->> 'application_id' is null then raise exception 'FAIL apply %', r; end if;
  app := (r ->> 'application_id')::bigint;
  if (select source_tag from hr.application where id = app) <> 'naukri' then raise exception 'FAIL source tag'; end if;
  if (select screen_flag from hr.application where id = app) <> 'Notice period' then raise exception 'FAIL flag'; end if;
  if (select stage from hr.application where id = app) <> 'applied' then raise exception 'FAIL flagged must stay applied'; end if;
  if (select current_employer from hr.applicant where org_id = o and email = 'c1@x.test') is not null then raise exception 'FAIL hidden employer stored'; end if;
  if (select count(*) from hr.application_answer where application_id = app) <> 4 then raise exception 'FAIL answers stored'; end if;
  if not hr._key_in_use(o, 'hr/' || o || '/recruit/abc.pdf') then raise exception 'FAIL answer file not in use'; end if;
  r := hr.public_apply('sample-forms-0311', op, 'Cand Two', 'c2@x.test', '998', null, null, null, null, true, '1.1.1.4', null, null, null, null, null,
    jsonb_build_array(jsonb_build_object('q', qid1, 'v', 'No'), jsonb_build_object('q', qid3, 'v', '1000')));
  if r ->> 'ok' is null or (select stage from hr.application where id = (r ->> 'application_id')::bigint) <> 'rejected' then raise exception 'FAIL knockout %', r; end if;
  r := hr.public_apply('sample-forms-0311', op, 'Cand Three', 'c3@x.test', '998', null, null, null, null, true, '1.1.1.5', null, null, null, null, null,
    jsonb_build_array(jsonb_build_object('q', qid1, 'v', 'Maybe'), jsonb_build_object('q', qid3, 'v', 5)));
  if r ->> 'error' is null then raise exception 'FAIL bad yes/no accepted'; end if;
  r := hr.public_apply('sample-forms-0311', op, 'Cand Three', 'c3@x.test', '998', null, null, null, null, true, '1.1.1.6', null, null, null, null, null,
    jsonb_build_array(jsonb_build_object('q', qid1, 'v', 'Yes'), jsonb_build_object('q', qid3, 'v', 'abc')));
  if r ->> 'error' is null then raise exception 'FAIL bad number accepted'; end if;
  r := hr.public_apply('sample-forms-0311', op, 'Cand Three', 'c3@x.test', '998', null, null, null, null, true, '1.1.1.7', null, null, null, null, null,
    jsonb_build_array(jsonb_build_object('q', qid1, 'v', 'Yes'), jsonb_build_object('q', qid3, 'v', 5), jsonb_build_object('q', qid4, 'fk', 'hr/other-org/recruit/x.pdf', 'ft', 'application/pdf', 'fs', 10)));
  if r ->> 'error' is null then raise exception 'FAIL foreign file key accepted'; end if;
  r := hr.public_apply('sample-forms-0311', op, 'Bot', 'bot@x.test', '998', null, null, null, null, true, '1.1.1.8', null, null, null, 'iamarobot', null, '[]');
  if r ->> 'trap' is null then raise exception 'FAIL trap'; end if;
  r := hr.public_apply('sample-forms-0311', op, 'No Consent', 'nc@x.test', '998', null, null, null, null, false, '2.2.2.2', null, null, null, null, null, '[]');
  if r ->> 'error' is null then raise exception 'FAIL consent'; end if;
  for v_n in 1..6 loop r := hr.public_apply('sample-forms-0311', op, 'Spam', 'sp@x.test', '1', null, null, null, null, true, '3.3.3.3', null, null, null, null, null, '[]'); end loop;
  if r ->> 'error' not like 'Too many%' then raise exception 'FAIL rate limit %', r; end if;

  -- erase queues the answer file
  perform hr.erase_applicant((select applicant_id from hr.application where id = app));
  if exists (select 1 from hr.application_answer where application_id = app) then raise exception 'FAIL answers survive erase'; end if;
  if not exists (select 1 from hr.storage_purge where org_id = o and storage_key = 'hr/' || o || '/recruit/abc.pdf') then raise exception 'FAIL answer file not queued for deletion'; end if;

  -- interviews with video links
  insert into hr.applicant (org_id, full_name, email, consent_at, consent_text) values (o, 'Iv Cand', 'iv@x.test', now(), 'x');
  insert into hr.application (org_id, opening_id, applicant_id) values (o, op, (select id from hr.applicant where org_id = o and email = 'iv@x.test')) returning id into app;
  begin perform hr.schedule_interview(app, 'interview', null, now() + interval '2 days', 30, 'online', null, array[e1], 'google'); raise exception 'FAIL meet without connection';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.schedule_interview(app, 'interview', null, now() + interval '2 days', 30, 'online', null, array[e1], 'own', 'http://x.test/m'); raise exception 'FAIL own link without https';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  iv := hr.schedule_interview(app, 'interview', 'R1', now() + interval '2 days', 30, 'in_person', null, array[e1], 'own', 'https://meet.jit.si/abc', false);
  if (select meet_url from hr.interview where id = iv) <> 'https://meet.jit.si/abc' or (select mode from hr.interview where id = iv) <> 'online' then raise exception 'FAIL own link'; end if;
  perform hr.meeting_connect(o, 'google', 'admin@x.test', 'refresh-xyz');
  if hr._meeting_secret(o, 'google') <> 'refresh-xyz' then raise exception 'FAIL vault round trip'; end if;
  if has_function_privilege('authenticated', 'hr._meeting_secret(uuid,text)', 'execute') then raise exception 'FAIL secret reader exposed'; end if;
  iv := hr.schedule_interview(app, 'interview', 'R2', now() + interval '3 days', 45, 'online', null, array[e1], 'google', null, true);
  perform hr.interview_set_meeting(iv, 'https://meet.google.com/abc-defg-hij', 'evt1', null);
  s := hr.interview_invite_info(iv);
  if s ->> 'candidate_email' <> 'iv@x.test' or s -> 'panel_emails' <> '["a@x.test"]'::jsonb or (s ->> 'invite')::boolean is not true then raise exception 'FAIL invite info %', s; end if;
  perform hr.reschedule_interview(iv, now() + interval '4 days', 60);
  if (select duration_min from hr.interview where id = iv) <> 60 then raise exception 'FAIL reschedule'; end if;
  begin perform hr.meeting_connect(o, 'google', 'x', ''); raise exception 'FAIL empty secret'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  s := hr.public_status('sample-forms-0311', 'iv@x.test', (select status_ref from hr.application where id = app), '9.9.9.9');
  if jsonb_array_length(s -> 'interviews') <> 2 or s::text not like '%meet.google.com%' then raise exception 'FAIL status interviews %', s; end if;
  perform hr.cancel_interview(iv);
  begin perform hr.reschedule_interview(iv, now() + interval '5 days'); raise exception 'FAIL moved cancelled';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform hr.meeting_disconnect(o, 'google');
  if hr._meeting_secret(o, 'google') is not null then raise exception 'FAIL token kept'; end if;
  if exists (select 1 from vault.secrets where name like 'hrmeet:' || o || ':%') then raise exception 'FAIL vault secret kept'; end if;

  select id into ub from auth.users where id <> ua order by created_at limit 1;
  if ub is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);
    begin perform hr.save_form(op, '{}', null, '[]'); raise exception 'FAIL foreign save_form'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  end if;
end $$;
