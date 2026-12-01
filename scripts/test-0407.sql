-- Self-test for 0407 (Placement D: policy engine). Run (0400, 0402, 0404 live):
--   python scripts/dry-run.py supabase/migrations/0407_plc_policy_engine.sql scripts/test-0407.sql
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); uf uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; s3 bigint; p1 bigint; p2 bigint; x bigint; rq bigint; r record; j jsonb; n int; missing text;
  rules jsonb := '{"max_offers":1,"dream_min_ctc":800000,"super_dream_min_ctc":1500000,"dream_attempts":1,"hike_multiple":1.5,"hike_min_gap":150000,"ppo_max":1}';
begin
  -- 0. rules validation
  if not plc._d_rules_ok('{}') or not plc._d_rules_ok(rules) then raise exception 'FAIL 0: valid rules refused'; end if;
  if plc._d_rules_ok('{"gender":"female"}') then raise exception 'FAIL 0: unknown key (gender) accepted'; end if;
  if plc._d_rules_ok('{"max_offers":-1}') or plc._d_rules_ok('{"max_offers":1.5}') or plc._d_rules_ok('{"hike_multiple":0.5}') then raise exception 'FAIL 0: bad numbers accepted'; end if;
  if plc._d_rules_ok('{"dream_min_ctc":900000,"super_dream_min_ctc":800000}') then raise exception 'FAIL 0: super dream below dream accepted'; end if;
  if plc._d_rules_ok('{"opt_out_deadline":"31-12-2026"}') then raise exception 'FAIL 0: bad date accepted'; end if;
  if plc.policy_tier(rules, 700000) <> 'regular' or plc.policy_tier(rules, 800000) <> 'dream' or plc.policy_tier(rules, 1500000) <> 'super_dream' then raise exception 'FAIL 0: tiers'; end if;

  -- 1. the evaluator (pure): status, first offer, limit, upgrade with hike multiple and gap, super dream final, PPO, internship, exceptions
  select * into r from plc._d_eval(rules, 'active', 'offer', 500000, 0, null, false, 0, 0, 0, 0, false);
  if not r.allowed or r.path <> 'first' then raise exception 'FAIL 1a: first offer %', r; end if;
  select * into r from plc._d_eval(rules, 'debarred', 'offer', 500000, 0, null, false, 0, 0, 0, 0, false);
  if r.allowed then raise exception 'FAIL 1b: debarred allowed'; end if;
  select * into r from plc._d_eval(rules, 'opted_out', 'offer', 500000, 0, null, false, 0, 0, 0, 0, false);
  if r.allowed then raise exception 'FAIL 1c: opted out allowed'; end if;
  -- holds a regular 6 LPA offer: another regular offer blocked (second offer)
  select * into r from plc._d_eval(rules, 'placed', 'offer', 700000, 1, 600000, false, 0, 0, 0, 0, false, 'Acme');
  if r.allowed or r.reason not like '%higher tier%' then raise exception 'FAIL 1d: second regular offer %', r; end if;
  -- dream 8.5 LPA: tier higher but 1.5x of 6 = 9 LPA not met
  select * into r from plc._d_eval(rules, 'placed', 'offer', 850000, 1, 600000, false, 0, 0, 0, 0, false);
  if r.allowed or r.reason not like '%1.5 times%' then raise exception 'FAIL 1e: hike multiple %', r; end if;
  -- dream 9 LPA: allowed as upgrade (gap 3 LPA >= 1.5 LPA)
  select * into r from plc._d_eval(rules, 'placed', 'offer', 900000, 1, 600000, false, 0, 0, 0, 0, false);
  if not r.allowed or r.path <> 'upgrade' or r.tier <> 'dream' then raise exception 'FAIL 1f: dream upgrade %', r; end if;
  -- gap rule alone
  select * into r from plc._d_eval('{"max_offers":1,"dream_attempts":1,"upgrade_requires_higher_tier":false,"hike_min_gap":150000}', 'placed', 'offer', 700000, 1, 600000, false, 0, 0, 0, 0, false);
  if r.allowed or r.reason not like '%more than your current%' then raise exception 'FAIL 1g: min gap %', r; end if;
  -- upgrade attempts used up (holds 2 with max 1 + 1 attempt)
  select * into r from plc._d_eval(rules, 'placed', 'offer', 2000000, 2, 900000, false, 0, 0, 0, 0, false);
  if r.allowed or r.reason not like '%upgrade attempt%' then raise exception 'FAIL 1h: attempts %', r; end if;
  -- super dream is final
  select * into r from plc._d_eval(rules, 'placed', 'offer', 3000000, 1, 1600000, true, 0, 0, 0, 0, false);
  if r.allowed or r.reason not like '%super dream%' then raise exception 'FAIL 1i: super dream final %', r; end if;
  select * into r from plc._d_eval(rules || '{"super_dream_final":false,"upgrade_requires_higher_tier":false}', 'placed', 'offer', 3000000, 1, 1600000, true, 0, 0, 0, 0, false);
  if not r.allowed then raise exception 'FAIL 1j: super dream not final when off %', r; end if;
  -- PPO: one per session; does not count when switched off
  select * into r from plc._d_eval(rules, 'active', 'ppo', 900000, 0, null, false, 1, 0, 0, 0, false);
  if r.allowed then raise exception 'FAIL 1k: second PPO allowed'; end if;
  select * into r from plc._d_eval(rules || '{"ppo_counts_as_offer":false}', 'placed', 'ppo', 500000, 1, 600000, false, 0, 0, 0, 0, false);
  if not r.allowed then raise exception 'FAIL 1l: PPO outside the limit %', r; end if;
  -- internships do not count; max_internships applies
  select * into r from plc._d_eval(rules, 'placed', 'internship', null, 1, 600000, false, 0, 0, 0, 0, false);
  if not r.allowed or r.path <> 'internship' then raise exception 'FAIL 1m: internship %', r; end if;
  select * into r from plc._d_eval(rules || '{"max_internships":1}', 'active', 'internship', null, 0, null, false, 0, 1, 0, 0, false);
  if r.allowed then raise exception 'FAIL 1n: max internships'; end if;
  -- exceptions: one extra offer; bypass
  select * into r from plc._d_eval(rules, 'placed', 'offer', 610000, 1, 600000, false, 0, 0, 0, 1, false);
  if not r.allowed or r.path <> 'exception' then raise exception 'FAIL 1o: extra offer exception %', r; end if;
  select * into r from plc._d_eval(rules, 'placed', 'offer', 610000, 1, 1600000, true, 0, 0, 0, 0, true);
  if not r.allowed then raise exception 'FAIL 1p: bypass'; end if;
  -- reneging block
  select * into r from plc._d_eval(rules || '{"block_after_reneging":true}', 'active', 'offer', 610000, 0, null, false, 0, 0, 1, 0, false);
  if r.allowed then raise exception 'FAIL 1q: reneging block'; end if;
  -- no CTC cannot be an upgrade
  select * into r from plc._d_eval(rules, 'placed', 'offer', null, 1, 600000, false, 0, 0, 0, 0, false);
  if r.allowed then raise exception 'FAIL 1r: null CTC upgrade'; end if;

  -- 2. setup: two orgs, head, coordinator scoped to MBA, viewer, students
  insert into auth.users (id, email, aud, role) select x2, 'qa-plcd7-' || substr(x2::text, 1, 8) || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[uh, uc, uv, us1, us2, ux, uf]) x2;
  insert into core.organisation (id, name) values (o1, 'Sample — plc D policy'), (o2, 'Sample — plc D policy 2');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, ux, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{"programmes":["MBA"]}'), (o1, uv, 'viewer', '{}'),
    (o1, uf, 'faculty_coordinator', '{"programmes":["MBA"]}');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'R1', 'Stu One', 'BTech', 2027, us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'R2', 'Stu Two', 'MBA', 2027, us2) returning id into s2;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o2, 'X1', 'Other Org', 'MBA', 2027) returning id into s3;

  -- 3. policy versions: only the TPO head writes; draft edits; activation archives the previous active version
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.save_policy(o1, null, 'Nope', 2026, '{}'); raise exception 'FAIL 3a: coordinator wrote a policy'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.save_policy(o1, null, 'Bad', 2026, '{"gender":"x"}'); raise exception 'FAIL 3b: bad rules saved'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  p1 := plc.save_policy(o1, null, 'Policy 2026', 2026, rules);
  perform plc.save_policy(o1, p1, 'Policy 2026-27', 2026, rules);
  perform plc.activate_policy(p1, (now() at time zone 'Asia/Kolkata')::date);
  begin perform plc.save_policy(o1, p1, 'Edit active', 2026, '{}'); raise exception 'FAIL 3c: active policy edited'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  p2 := plc.copy_policy(p1);
  perform plc.save_policy(o1, p2, 'Policy v2', 2026, rules || '{"max_offers":2}');
  begin perform plc.activate_policy(p2, (now() at time zone 'Asia/Kolkata')::date + 5); raise exception 'FAIL 3f: future activation'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.activate_policy(p2);
  if (select status from plc.policy where id = p1) <> 'archived' or (select status from plc.policy where id = p2) <> 'active' then raise exception 'FAIL 3d: versions'; end if;
  if (select id from plc.policy where org_id = o1 and status = 'active') <> p2 then raise exception 'FAIL 3e: active policy'; end if;

  -- 4. checks through the table path (no offer table yet in this test, or real offers when 0408 is live)
  select * into r from plc.policy_check(s1, 900000, 'offer');
  if not r.allowed or r.policy_id <> p2 then raise exception 'FAIL 4a: policy_check %', r; end if;
  j := plc.policy_simulate(o1, rules, 900000, 'offer');
  if (j ->> 'students')::int <> 2 or (j ->> 'allowed')::int <> 2 then raise exception 'FAIL 4b: simulate %', j; end if;
  select count(*) into n from plc.policy_block_set(o1, 900000, 'offer'); if n <> 2 then raise exception 'FAIL 4c: block set %', n; end if;
  begin perform plc.policy_check(s3, 900000, 'offer'); raise exception 'FAIL 4d: other org student checked'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.policy_simulate(o2, rules, 1, 'offer'); raise exception 'FAIL 4e: other org simulated'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- 5. exceptions (head only, reason required)
  x := plc.grant_policy_exception(s1, 'extra_offer', 1, 'Medical re-attempt approved by committee');
  begin perform plc.grant_policy_exception(s1, 'bypass', 0, ''); raise exception 'FAIL 5a: no reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.grant_policy_exception(s2, 'bypass', 0, 'try it'); raise exception 'FAIL 5b: coordinator exception'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- coordinator scoped to MBA: sees s2 only in simulation; sees no exception row for s1 (BTech)
  j := plc.policy_simulate(o1, rules, 900000, 'offer');
  if (j ->> 'students')::int <> 1 then raise exception 'FAIL 5c: coordinator scope in simulation %', j; end if;
  select count(*) into n from plc.policy_exception; if n <> 0 then raise exception 'FAIL 5d: coordinator sees out-of-scope exception'; end if;
  reset role;

  -- 6. opt-out: student asks, coordinator in scope decides, status opted_out with the log; then the policy blocks
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  rq := plc.request_opt_out(o1, 'Going for higher studies');
  begin perform plc.request_opt_out(o1, 'again'); raise exception 'FAIL 6a: two pending requests'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from plc.opt_out_request; if n <> 1 then raise exception 'FAIL 6b: student sees own request %', n; end if;
  select count(*) into n from plc.policy where status = 'active'; if n <> 1 then raise exception 'FAIL 6c: student sees the active policy'; end if;
  select count(*) into n from plc.policy where status <> 'active'; if n <> 0 then raise exception 'FAIL 6d: student sees drafts/archive'; end if;
  begin perform plc.decide_opt_out(rq, true, null); raise exception 'FAIL 6e: student decided own request'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.policy_check(s1, 1, 'offer'); raise exception 'FAIL 6f: student checked another student'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.decide_opt_out(rq, true, null); raise exception 'FAIL 6g: viewer decided'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.decide_opt_out(rq, true, 'ok');
  reset role;
  if (select status from plc.student where id = s2) <> 'opted_out' then raise exception 'FAIL 6h: status not opted_out'; end if;
  if not exists (select 1 from plc.student_status_log where student_id = s2 and to_status = 'opted_out') then raise exception 'FAIL 6i: no status log'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  select * into r from plc.policy_check(s2, 900000, 'offer');
  if r.allowed then raise exception 'FAIL 6j: opted-out student allowed'; end if;
  reset role;
  -- opt-out deadline passed
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  x := plc.copy_policy(p2); perform plc.save_policy(o1, x, 'Deadline', 2026, rules || '{"opt_out_deadline":"2020-01-01"}'); perform plc.activate_policy(x);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.request_opt_out(o1, 'too late'); raise exception 'FAIL 6k: deadline ignored'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 7. other org sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.policy; if n <> 0 then raise exception 'FAIL 7a: other org sees policies'; end if;
  select count(*) into n from plc.opt_out_request; if n <> 0 then raise exception 'FAIL 7b: other org sees requests'; end if;
  reset role;
  -- anon cannot call
  set local role anon;
  begin perform plc.policy_check(s1, 1, 'offer'); raise exception 'FAIL 7c: anon policy_check'; exception when insufficient_privilege then null; end;
  reset role;

  -- 8. every new table has the audit trail and the write guard
  select string_agg(t, ', ') into missing from unnest(array['policy', 'policy_exception', 'opt_out_request']) t
   where not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname like '%audit%')
      or not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname = 'write_guard');
  if missing is not null then raise exception 'FAIL 8: no audit/write guard on %', missing; end if;
  -- no internal helper callable by anon
  select string_agg(p.proname, ', ') into missing from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.proname like '\_d\_%'
     and has_function_privilege('anon', p.oid, 'execute');
  if missing is not null then raise exception 'FAIL 8b: anon may run %', missing; end if;

  raise notice 'test-0407 OK';
end $$;
