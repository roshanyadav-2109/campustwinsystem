-- Self-test for 0406 (drives, rounds, slots, applications, results, calendar, public page).
-- Run: python scripts/dry-run.py supabase/migrations/0406_plc_drives_rounds_apps.sql scripts/test-0406.sql   (0400, 0402-0405 live)
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); us3 uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  c1 bigint; c2 bigint; d1 bigint; d2 bigint; j1 bigint; j2 bigint; jn bigint; s1 bigint; s2 bigint; s3 bigint; a1 bigint; a2 bigint; a3 bigint; ab bigint;
  r1 bigint; r2 bigint; rb bigint; z bigint; n int; v jsonb; code text; t0 timestamptz := date_trunc('day', now()) + interval '3 days 10 hours'; rf bigint;
begin
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data) values
    (uh, 'qa-plcc6-head@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uc, 'qa-plcc6-coord@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uv, 'qa-plcc6-viewer@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (ux, 'qa-plcc6-other@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (us1, 'qa-plcc6-s1@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (us2, 'qa-plcc6-s2@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (us3, 'qa-plcc6-s3@example.com', 'authenticated', 'authenticated', now(), '{}');
  insert into core.organisation (id, name) values (o1, 'Sample — placement C6'), (o2, 'Sample — placement C6 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id) values (o1), (o2);
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uh, 'tpo_head', '{}'), (o1, uc, 'coordinator', '{}'), (o1, uv, 'viewer', '{}'), (o2, ux, 'tpo_head', '{}');
  insert into plc.student (org_id, roll_number, full_name, email, programme, branch, batch_year, cgpa, status, user_id) values
    (o1, 'S01', 'Stu One', 'qa-plcc6-s1@example.com', 'B.Tech', 'CSE', 2026, 8.5, 'active', us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, email, programme, branch, batch_year, cgpa, status, user_id) values
    (o1, 'S02', 'Stu Two', 'qa-plcc6-s2@example.com', 'B.Tech', 'CSE', 2026, 7.5, 'active', us2) returning id into s2;
  insert into plc.student (org_id, roll_number, full_name, email, programme, branch, batch_year, cgpa, status, user_id) values
    (o1, 'S03', 'Stu Three', 'qa-plcc6-s3@example.com', 'B.Tech', 'CSE', 2026, 5.0, 'active', us3) returning id into s3;

  -- 1. office plans a drive
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  c1 := plc.company_save(o1, null, '{"name":"Drive Co"}');
  c2 := plc.company_save(o1, null, '{"name":"Second Co"}');
  d1 := plc.drive_save(o1, null, c1, jsonb_build_object('title', 'Drive Co 2026', 'kind', 'on_campus', 'starts_on', (t0)::date, 'venue', 'Hall A',
          'registration_deadline', now() + interval '2 days', 'public_mode', 'info'));
  begin perform plc.drive_save(o1, null, c1, '{"kind":"on_campus","public_mode":"open"}'); raise exception 'FAIL 1: open page on campus drive';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j1 := plc.job_save(o1, null, c1, jsonb_build_object('title', 'SDE', 'ctc_max', '800000', 'drive_id', d1));
  jn := plc.job_save(o1, null, c1, '{"title":"Not in drive"}');
  perform plc.eligibility_save(j1, '{"min_cgpa":7}');
  begin perform plc.drive_set_status(d1, 'registration_open'); raise exception 'FAIL 1: opened without an open job';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.job_set_status(j1, 'open');
  begin perform plc.job_save(o1, null, c2, jsonb_build_object('title', 'Wrong drive', 'drive_id', d1)); raise exception 'FAIL 1: job tied to another company''s drive';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 2. students cannot apply before registration opens
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.apply(j1); raise exception 'FAIL 2: applied before registration opened';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.drive_set_status(d1, 'registration_open');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  a1 := plc.apply(j1);
  begin perform plc.apply(j1); raise exception 'FAIL 2: applied twice';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.application where org_id = o1;
  if n <> 1 then raise exception 'FAIL 2: student sees % applications', n; end if;
  perform plc.withdraw_application(a1, 'Changed my mind');
  if (select status from plc.application where id = a1) <> 'withdrawn' then raise exception 'FAIL 2: withdraw'; end if;
  if plc.apply(j1) <> a1 then raise exception 'FAIL 2: re-apply made a new row'; end if;
  v := plc.my_jobs(o1);
  if jsonb_array_length(v) <> 1 or (v -> 0 ->> 'application_status') <> 'registered' then raise exception 'FAIL 2: my_jobs %', v; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us3, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.apply(j1); raise exception 'FAIL 2: ineligible (CGPA 5) applied';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.withdraw_application(a1); raise exception 'FAIL 2: withdrew another student''s application';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.application where org_id = o1;
  if n <> 0 then raise exception 'FAIL 2: student sees others'' applications'; end if;
  reset role;
  -- approved resume rule
  insert into plc.student_settings (org_id, require_resume_approval) values (o1, true) on conflict (org_id) do update set require_resume_approval = true;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.apply(j1); raise exception 'FAIL 2: applied without an approved resume';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  update plc.student_settings set require_resume_approval = false where org_id = o1;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  a2 := plc.apply(j1);
  reset role;
  -- deadline
  update plc.drive set registration_deadline = now() - interval '1 minute' where id = d1;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.withdraw_application(a1);
  begin perform plc.apply(j1); raise exception 'FAIL 2: applied after the deadline';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  update plc.application set status = 'registered' where id = a1;
  -- an organisation whose plan ended must not stop the run for everyone
  insert into plc.company (org_id, name) values (o2, 'Ended org co');
  insert into plc.drive (org_id, company_id, status, registration_deadline) select o2, id, 'registration_open', now() - interval '1 hour' from plc.company where org_id = o2;
  update core.subscription set status = 'trial', trial_ends_at = now() - interval '1 day' where org_id = o2;
  n := plc.drive_close_deadlines();
  if (select status from plc.drive where org_id = o2) <> 'registration_open' then raise exception 'FAIL 2: ended org changed'; end if;
  update core.subscription set status = 'active' where org_id = o2;
  if n < 1 or (select status from plc.drive where id = d1) <> 'in_progress' then raise exception 'FAIL 2: deadline close % % % %', n, (select status from plc.drive where id = d1), (select registration_deadline from plc.drive where id = d1), now(); end if;

  -- 3. office: register on behalf, shortlist sheet, rounds, results and advance
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v := plc.office_register(j1, array[s3], 'Late registration at desk');
  if (v ->> 'added')::int <> 0 or (v ->> 'not_eligible')::int <> 1 then raise exception 'FAIL 3: office registered ineligible %', v; end if;
  v := plc.shortlist_sheet(j1, '[{"key":"S01"},{"key":"qa-plcc6-s2@example.com"},{"key":"S03"},{"key":"NOPE"}]', 'shortlisted', false);
  if (v ->> 'matched')::int <> 2 or (v ->> 'not_applied')::int <> 1 or (v ->> 'unknown')::int <> 1 or (v ->> 'applied')::int <> 0 then raise exception 'FAIL 3: preview %', v; end if;
  if (select status from plc.application where id = a1) <> 'registered' then raise exception 'FAIL 3: preview changed data'; end if;
  v := plc.shortlist_sheet(j1, '[{"key":"S01"},{"key":"S02"}]', 'shortlisted', true);
  if (v ->> 'applied')::int <> 2 then raise exception 'FAIL 3: shortlist apply %', v; end if;
  r1 := plc.round_save(d1, null, jsonb_build_object('name', 'Aptitude', 'kind', 'aptitude', 'starts_at', t0, 'ends_at', t0 + interval '1 hour', 'venue', 'Hall A'));
  r2 := plc.round_save(d1, null, jsonb_build_object('name', 'Interview', 'kind', 'technical', 'mode', 'online', 'meet_provider', 'own', 'meet_url', 'https://meet.example.com/abc',
          'starts_at', t0 + interval '3 hours', 'ends_at', t0 + interval '6 hours'));
  perform plc.round_save(d1, r2, jsonb_build_object('name', 'Interview', 'kind', 'technical', 'mode', 'online', 'meet_provider', 'own', 'meet_url', '',
          'starts_at', t0 + interval '3 hours', 'ends_at', t0 + interval '6 hours'));
  begin perform plc.round_save(d1, null, '{"name":"Bad link","mode":"online","meet_provider":"own","meet_url":"http://x"}'); raise exception 'FAIL 3: http link accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.round_save(d1, null, '{"name":"Meet","mode":"online","meet_provider":"google"}'); raise exception 'FAIL 3: google without connection';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- check-in by code
  reset role;
  select checkin_code into code from plc.application where id = a1;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v := plc.round_checkin(r1, code);
  if not (v ->> 'ok')::boolean then raise exception 'FAIL 3: checkin %', v; end if;
  v := plc.round_checkin(r1, code);
  if not coalesce((v ->> 'already')::boolean, false) then raise exception 'FAIL 3: second checkin'; end if;
  v := plc.round_checkin(r1, 'zzzzzzzzzzzz');
  if (v ->> 'ok')::boolean then raise exception 'FAIL 3: bad code accepted'; end if;
  -- results preview then apply: S01 pass, S02 fail
  v := plc.round_results(r1, '[{"key":"s01","result":"pass","score":"78.5"},{"key":"S02","result":"fail"},{"key":"S09","result":"pass"},{"key":"S01","result":"maybe"}]', false);
  if (v ->> 'ok')::int <> 2 or jsonb_array_length(v -> 'problems') <> 2 or (v ->> 'saved')::int <> 0 then raise exception 'FAIL 3: results preview %', v; end if;
  v := plc.round_results(r1, '[{"key":"S01","result":"pass","score":"78.5"},{"key":"S02","result":"fail"}]', true);
  if (v ->> 'saved')::int <> 2 then raise exception 'FAIL 3: results apply %', v; end if;
  if (select status from plc.application where id = a2) <> 'rejected' then raise exception 'FAIL 3: fail on elimination round did not reject'; end if;
  if (select current_round from plc.application where id = a1) <> r1 or (select status from plc.application where id = a1) <> 'shortlisted' then raise exception 'FAIL 3: pass did not advance'; end if;
  -- slots: only live applications get one; move and cancel
  n := plc.slots_make(r2, array[a1, a2], t0 + interval '3 hours', 30, 5, 'Panel 1');
  if n <> 1 then raise exception 'FAIL 3: slots made %', n; end if;
  select id into z from plc.slot where round_id = r2 and application_id = a1;
  if (select meet_url from plc.slot where id = z) <> 'https://meet.example.com/abc' then raise exception 'FAIL 3: slot link not copied'; end if;
  perform plc.slot_move(z, t0 + interval '4 hours', 30, null);
  if (select starts_at from plc.slot where id = z) <> t0 + interval '4 hours' then raise exception 'FAIL 3: slot move'; end if;
  v := plc.meeting_info(r2, z);
  if v is null or (v ->> 'minutes')::int <> 30 then raise exception 'FAIL 3: meeting info %', v; end if;
  -- application_set_status: reasons needed; offers protected
  begin perform plc.application_set_status(array[a1], 'rejected', null); raise exception 'FAIL 3: reject without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.application_set_status(array[a1], 'offered', 'x'); raise exception 'FAIL 3: offered set here';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.job_applications(j1, null, 100, 0);
  if n <> 2 then raise exception 'FAIL 3: job_applications %', n; end if;
  select count(*) into n from plc.applications_list(o1, null, null, d1, 'stu', 50, 0);
  if n <> 2 then raise exception 'FAIL 3: applications_list %', n; end if;
  reset role;

  -- 4. calendar and clashes: a second drive at the same venue and time, with S01 in both
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  d2 := plc.drive_save(o1, null, c2, jsonb_build_object('title', 'Second', 'starts_on', (t0)::date, 'registration_deadline', now() + interval '1 day'));
  j2 := plc.job_save(o1, null, c2, jsonb_build_object('title', 'Analyst', 'drive_id', d2));
  perform plc.job_set_status(j2, 'open');
  perform plc.drive_set_status(d2, 'registration_open');
  rb := plc.round_save(d2, null, jsonb_build_object('name', 'Test', 'starts_at', t0 + interval '30 minutes', 'ends_at', t0 + interval '90 minutes', 'venue', 'hall a'));
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ab := plc.apply(j2);
  v := plc.my_applications(o1);
  if jsonb_array_length(v) <> 2 then raise exception 'FAIL 4: my_applications %', jsonb_array_length(v); end if;
  if not exists (select 1 from jsonb_array_elements(v) x, jsonb_array_elements(x -> 'rounds') r where r ->> 'link' = 'https://meet.example.com/abc') then raise exception 'FAIL 4: student link missing'; end if;
  v := plc.my_calendar(o1);
  if jsonb_array_length(v) < 3 then raise exception 'FAIL 4: my_calendar %', v; end if;
  select count(*) into n from plc.round where org_id = o1;
  if n <> 3 then raise exception 'FAIL 4: student sees % rounds', n; end if;
  begin perform plc.calendar(o1, current_date, current_date + 10); raise exception 'FAIL 4: student read office calendar';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform checkin_code from plc.application limit 1; raise exception 'FAIL 4: student read check-in code column';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v := plc.calendar_clashes(o1, current_date, current_date + 10);
  if jsonb_array_length(v -> 'venue') <> 1 then raise exception 'FAIL 4: venue clash %', v; end if;
  if jsonb_array_length(v -> 'students') < 1 then raise exception 'FAIL 4: student clash %', v; end if;
  v := plc.calendar(o1, current_date, current_date + 10, true);
  if jsonb_array_length(v -> 'rounds') <> 3 or jsonb_array_length(v -> 'drives') <> 2 then raise exception 'FAIL 4: calendar %', v; end if;
  begin perform plc.round_results(r1, '[]', true); raise exception 'FAIL 4: viewer saved results';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.drive_set_status(d1, 'completed'); raise exception 'FAIL 4: viewer changed drive';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.meeting_info(r2, null) is not null then raise exception 'FAIL 4: viewer got meeting info'; end if;
  reset role;

  -- 5. cross-org
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.drive where org_id = o1;
  if n <> 0 then raise exception 'FAIL 5: other org reads drives'; end if;
  select count(*) into n from plc.application where org_id = o1;
  if n <> 0 then raise exception 'FAIL 5: other org reads applications'; end if;
  select count(*) into n from plc.round_result where org_id = o1;
  if n <> 0 then raise exception 'FAIL 5: other org reads results'; end if;
  begin perform plc.job_applications(j1, null, 10, 0); raise exception 'FAIL 5: other org lists applicants';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.round_checkin(r1, code); raise exception 'FAIL 5: other org checked in';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.slots_make(r2, array[a1], now(), 30, 0, null); raise exception 'FAIL 5: other org made slots';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.applications_list(o1); raise exception 'FAIL 5: other org lists applications';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.calendar(o1, current_date, current_date + 1); raise exception 'FAIL 5: other org calendar';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 6. public page and outside registration; cancelling notifies and cancels rounds
  v := plc.public_drive((select public_code from plc.drive where id = d1));
  if v is null or (v ->> 'open_registration')::boolean then raise exception 'FAIL 6: public info page %', v; end if;
  if plc.public_drive((select public_code from plc.drive where id = d2)) is not null then raise exception 'FAIL 6: page shown while off'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.drive_save(o1, d2, null, jsonb_build_object('title', 'Second', 'kind', 'pool', 'starts_on', (t0)::date, 'registration_deadline', now() + interval '1 day', 'public_mode', 'open'));
  reset role;
  perform plc.public_register((select public_code from plc.drive where id = d2), '{"full_name":"Outside One","email":"Out@Example.com","college":"Other College"}', 'iphash1');
  perform plc.public_register((select public_code from plc.drive where id = d2), '{"full_name":"Outside One","email":"out@example.com","college":"Other College"}', 'iphash1');
  if (select count(*) from plc.external_registrant where drive_id = d2) <> 1 then raise exception 'FAIL 6: duplicate outside registration'; end if;
  begin perform plc.public_register((select public_code from plc.drive where id = d1), '{"full_name":"X","email":"x@example.com","college":"Y"}', 'iphash2'); raise exception 'FAIL 6: registered on info-only page';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if has_function_privilege('anon', 'plc.public_register(text,jsonb,text)', 'execute') or has_function_privilege('authenticated', 'plc._meeting_secret(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'plc._c_advance(bigint)', 'execute') then raise exception 'FAIL 6: grants too wide'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.drive_set_status(d1, 'cancelled', null); raise exception 'FAIL 6: cancel without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.drive_set_status(d1, 'cancelled', 'Company postponed hiring');
  reset role;
  if exists (select 1 from plc.round where drive_id = d1 and status = 'scheduled') or exists (select 1 from plc.slot where round_id = r2 and status = 'scheduled') then
    raise exception 'FAIL 6: rounds or slots left scheduled after cancel';
  end if;
  select count(*) into n from pg_class c where c.relnamespace = 'plc'::regnamespace
     and c.relname in ('drive', 'round', 'slot', 'application', 'round_result', 'round_checkin', 'external_registrant', 'meeting_conn', 'job', 'eligibility', 'flag_def', 'student_flag', 'eligibility_override')
     and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'audit_change');
  if n <> 0 then raise exception 'FAIL 6: % C tables without audit', n; end if;
  raise notice 'test-0406 OK';
end $$;
