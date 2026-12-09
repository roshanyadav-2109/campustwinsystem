-- Self-test for 0405 (jobs, eligibility engine). Run: python scripts/dry-run.py supabase/migrations/0405_plc_jobs_eligibility.sql scripts/test-0405.sql
-- Needs 0400, 0402, 0404 live. Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); us uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  c1 bigint; cb bigint; j1 bigint; j2 bigint; s_ok bigint; s_low bigint; s_edge bigint; s_back bigint; s_br bigint; s_batch bigint; s_deb bigint; s_pl bigint; s_dip bigint;
  n int; v jsonb; r record;
begin
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data) values
    (uh, 'qa-plcc5-head@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uc, 'qa-plcc5-coord@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uv, 'qa-plcc5-viewer@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (ux, 'qa-plcc5-other@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (us, 'qa-plcc5-stu@example.com', 'authenticated', 'authenticated', now(), '{}');
  insert into core.organisation (id, name) values (o1, 'Sample — placement C5'), (o2, 'Sample — placement C5 other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id) values (o1), (o2);
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uh, 'tpo_head', '{}'), (o1, uc, 'coordinator', '{}'), (o1, uv, 'viewer', '{}'), (o2, ux, 'tpo_head', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, diploma_pct, active_backlogs, history_backlogs, gap_months, status, user_id, gender) values
    (o1, 'R01', 'Ok Student', 'B.Tech', 'CSE', 2026, 8.00, 85, 80, null, 0, 0, 0, 'active', us, 'female') returning id into s_ok;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, active_backlogs, history_backlogs, status, gender)
    values (o1, 'R02', 'Low CGPA', 'B.Tech', 'CSE', 2026, 6.99, 85, 80, 0, 0, 'active', 'male') returning id into s_low;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, active_backlogs, history_backlogs, status)
    values (o1, 'R03', 'Edge CGPA', 'B.Tech', 'CSE', 2026, 7.00, 60, 60, 0, 0, 'active') returning id into s_edge;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, active_backlogs, history_backlogs, status)
    values (o1, 'R04', 'Backlogs', 'B.Tech', 'CSE', 2026, 9.00, 85, 80, 1, 3, 'active') returning id into s_back;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, active_backlogs, history_backlogs, status)
    values (o1, 'R05', 'Mech Branch', 'B.Tech', 'MECH', 2026, 9.00, 85, 80, 0, 0, 'active') returning id into s_br;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, active_backlogs, history_backlogs, status)
    values (o1, 'R06', 'Old Batch', 'B.Tech', 'CSE', 2025, 9.00, 85, 80, 0, 0, 'active') returning id into s_batch;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, active_backlogs, history_backlogs, status)
    values (o1, 'R07', 'Debarred', 'B.Tech', 'CSE', 2026, 9.00, 85, 80, 0, 0, 'debarred') returning id into s_deb;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, active_backlogs, history_backlogs, status)
    values (o1, 'R08', 'Placed', 'B.Tech', 'CSE', 2026, 9.00, 85, 80, 0, 0, 'placed') returning id into s_pl;
  insert into plc.student (org_id, roll_number, full_name, programme, branch, batch_year, cgpa, tenth_pct, twelfth_pct, diploma_pct, active_backlogs, history_backlogs, status)
    values (o1, 'R09', 'Diploma Entry', 'B.Tech', 'CSE', 2026, 8.00, 85, null, 75, 0, 0, 'active') returning id into s_dip;

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  c1 := plc.company_save(o1, null, '{"name":"Elig Co"}');
  cb := plc.company_save(o1, null, '{"name":"Bad Co"}');
  j1 := plc.job_save(o1, null, c1, '{"title":"SDE","ctc_min":"600000","ctc_max":"900000"}');
  if not exists (select 1 from plc.eligibility where job_id = j1) then raise exception 'FAIL 1: rules row missing'; end if;
  begin perform plc.job_save(o1, null, c1, '{"title":"Bad","ctc_min":"9","ctc_max":"1"}'); raise exception 'FAIL 1: ctc min > max';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.company_blacklist(cb, true, 'Blacklisted for the test');
  begin perform plc.job_save(o1, null, cb, '{"title":"Nope"}'); raise exception 'FAIL 1: job for blacklisted company';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 2. rule validation: no gender or unknown keys
  begin perform plc.eligibility_save(j1, '{"gender":"female"}'); raise exception 'FAIL 2: gender rule accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.eligibility_save(j1, '{"min_cgpa":11}'); raise exception 'FAIL 2: cgpa 11 accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.eligibility_save(j1, '{"max_active_backlogs":1.5}'); raise exception 'FAIL 2: fractional backlogs accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.eligibility_preview(j1, '{"category":["GEN"]}', 10); raise exception 'FAIL 2: preview accepted unknown key';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 3. the rules
  perform plc.eligibility_save(j1, '{"min_cgpa":7,"max_active_backlogs":0,"max_history_backlogs":2,"branches":["CSE"],"batch_years":[2026],"min_twelfth":70,"twelfth_or_diploma":true}');
  select * into r from plc.eligible(j1) where student_id = s_ok;   if not r.ok then raise exception 'FAIL 3: ok student excluded %', r.failed_rules; end if;
  select * into r from plc.eligible(j1) where student_id = s_edge; if 'min_cgpa' = any (r.failed_rules) then raise exception 'FAIL 3: CGPA boundary (7.00) excluded'; end if;
  if not 'min_twelfth' = any (r.failed_rules) then raise exception 'FAIL 3: 12th 60 < 70 passed'; end if;
  select * into r from plc.eligible(j1) where student_id = s_low;  if r.ok or not 'min_cgpa' = any (r.failed_rules) then raise exception 'FAIL 3: 6.99 passed'; end if;
  select * into r from plc.eligible(j1) where student_id = s_back; if r.ok or not ('max_active_backlogs' = any (r.failed_rules) and 'max_history_backlogs' = any (r.failed_rules)) then raise exception 'FAIL 3: backlogs %', r.failed_rules; end if;
  select * into r from plc.eligible(j1) where student_id = s_br;   if r.ok or r.failed_rules <> array['branches'] then raise exception 'FAIL 3: branch %', r.failed_rules; end if;
  select * into r from plc.eligible(j1) where student_id = s_batch; if r.ok or r.failed_rules <> array['batch_years'] then raise exception 'FAIL 3: batch %', r.failed_rules; end if;
  select * into r from plc.eligible(j1) where student_id = s_deb;  if r.ok or not 'status' = any (r.failed_rules) then raise exception 'FAIL 3: debarred passed'; end if;
  -- 0664: a placed student (no policy) now fails the separate rule 'placed', which an office allow override can lift
  select * into r from plc.eligible(j1) where student_id = s_pl;   if r.ok or not 'placed' = any (r.failed_rules) then raise exception 'FAIL 3: placed passed without policy'; end if;
  select * into r from plc.eligible(j1) where student_id = s_dip;  if not r.ok then raise exception 'FAIL 3: diploma route excluded %', r.failed_rules; end if;
  -- flags
  perform plc.flag_def_save(o1, 'undertaking', 'Signed placement undertaking');
  perform plc.eligibility_save(j1, '{"flags":["undertaking"]}');
  select * into r from plc.eligible(j1) where student_id = s_ok;   if r.ok then raise exception 'FAIL 3: flag missing but ok'; end if;
  n := plc.student_flag_set(o1, 'undertaking', array[s_ok], true);
  if n <> 1 then raise exception 'FAIL 3: flag set %', n; end if;
  select * into r from plc.eligible(j1) where student_id = s_ok;   if not r.ok then raise exception 'FAIL 3: flag set but excluded'; end if;
  -- blocked / allowed overrides: head only, reason required
  begin perform plc.eligibility_override_set(j1, s_ok, 'block', 'no'); raise exception 'FAIL 3: override without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.eligibility_override_set(j1, s_ok, 'block', 'Misconduct at last drive');
  select * into r from plc.eligible(j1) where student_id = s_ok;   if r.ok or not 'blocked' = any (r.failed_rules) then raise exception 'FAIL 3: block ignored'; end if;
  perform plc.eligibility_override_set(j1, s_low, 'allow', 'Company agreed to 6.99 in writing');
  select * into r from plc.eligible(j1) where student_id = s_low;  if not r.ok then raise exception 'FAIL 3: allow ignored'; end if;
  perform plc.eligibility_override_set(j1, s_ok, null, null);
  -- preview
  v := plc.eligibility_preview(j1, '{"min_cgpa":8}', 50);
  if (v ->> 'total')::int <> 9 or (v -> 'by_rule' ->> 'min_cgpa')::int is null then raise exception 'FAIL 3: preview %', v; end if;
  -- gender is never consulted: female and male students with identical marks are treated alike
  perform plc.eligibility_save(j1, '{}');
  if (select count(*) from plc.eligible(j1) where student_id in (s_ok, s_edge) and ok) <> 2 then raise exception 'FAIL 3: empty rules'; end if;
  reset role;
  begin update plc.eligibility set rules = '{"gender":"m"}' where job_id = j1; raise exception 'FAIL 2: table check missing';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 3a. the office reads flags and exceptions straight from the tables (row policies call _c_office_read / _c_office_write)
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.flag_def where org_id = o1;
  if n <> 1 then raise exception 'FAIL 3a: head cannot read flags directly (%)', n; end if;
  select count(*) into n from plc.eligibility_override where org_id = o1;
  if n <> 1 then raise exception 'FAIL 3a: head cannot read exceptions directly (%)', n; end if;
  reset role;

  -- 3b. the placement policy hook (package D): placed students pass only with apply_policy, and a held accepted offer blocks
  if to_regprocedure('plc.policy_check(bigint,numeric,text,bigint,bigint)') is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform plc.eligibility_save(j1, '{"apply_policy":true}');
    select * into r from plc.eligible(j1) where student_id = s_pl;
    if not r.ok then raise exception 'FAIL 3b: placed student without offers blocked under policy %', r.failed_rules; end if;
    reset role;
    insert into plc.offer (org_id, student_id, company_id, title, ctc_total, status) values (o1, s_pl, c1, 'Held offer', 500000, 'accepted');
    insert into plc.offer (org_id, student_id, company_id, title, ctc_total, status) values (o1, s_ok, c1, 'Held offer', 500000, 'accepted');
    perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select * into r from plc.eligible(j1) where student_id = s_pl;
    if r.ok or not 'policy' = any (r.failed_rules) then raise exception 'FAIL 3b: second offer not blocked by policy %', r.failed_rules; end if;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select * into r from plc.eligible_one(j1, s_ok);
    if r.ok or not 'policy' = any (r.failed_rules) then raise exception 'FAIL 3b: student path ignores policy %', r.failed_rules; end if;
    reset role;
    perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
    set local role authenticated;
    perform plc.eligibility_save(j1, '{}');
    reset role;
  end if;

  -- 4. role matrix
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.eligibility_save(j1, '{"min_cgpa":6}');
  begin perform plc.eligibility_override_set(j1, s_ok, 'allow', 'Coordinator tries'); raise exception 'FAIL 4: coordinator override';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.eligibility_save(j1, '{}'); raise exception 'FAIL 4: viewer saved rules';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.eligible(j1); raise exception 'FAIL 4: viewer saw eligibility list';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.job where org_id = o1;
  if n <> 0 then raise exception 'FAIL 4: other org reads jobs'; end if;
  begin perform plc.eligible(j1); raise exception 'FAIL 4: other org eligibility';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.job_save(o1, j1, null, '{"title":"Hijack"}'); raise exception 'FAIL 4: other org edited job';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- 5. student: sees open jobs only, own eligibility only
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.job where org_id = o1;
  if n <> 0 then raise exception 'FAIL 5: student sees draft job'; end if;
  begin perform plc.eligible_one(j1, s_low); raise exception 'FAIL 5: student read another student';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select * into r from plc.eligible_one(j1, s_ok);
  if r.ok is null then raise exception 'FAIL 5: own eligibility'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform plc.job_set_status(j1, 'open');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.job where org_id = o1;
  if n <> 1 then raise exception 'FAIL 5: student cannot see open job'; end if;
  reset role;
  if has_function_privilege('authenticated', 'plc._c_eval(uuid,jsonb,bigint,bigint)', 'execute') or has_function_privilege('anon', 'plc.eligible(bigint)', 'execute') then
    raise exception 'FAIL 6: grants too wide';
  end if;
  raise notice 'test-0405 OK';
end $$;
