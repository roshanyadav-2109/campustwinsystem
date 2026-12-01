-- Self-test for 0408 (Placement D: offers, letters, acceptance, verification, internships, PPO). Run (0400-0407 live):
--   python scripts/dry-run.py supabase/migrations/0408_plc_offers_ppo_internships.sql scripts/test-0408.sql
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid();
  ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; s3 bigint; c1 bigint; c2 bigint; c3 bigint; c9 bigint; p1 bigint;
  f1 bigint; f2 bigint; f3 bigint; f4 bigint; f5 bigint; ppo bigint; it bigint; j jsonb; n int; tok text; k text; missing text;
  rules jsonb := '{"max_offers":1,"dream_min_ctc":800000,"super_dream_min_ctc":1500000,"dream_attempts":1,"hike_multiple":1.5,"hike_min_gap":150000,"ppo_max":1}';
begin
  insert into auth.users (id, email, aud, role) select x2, 'qa-plcd8-' || substr(x2::text, 1, 8) || '@example.com', 'authenticated', 'authenticated'
    from unnest(array[uh, uc, uv, us1, us2, ux]) x2;
  insert into core.organisation (id, name) values (o1, 'Sample — plc D offers'), (o2, 'Sample — plc D offers 2');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, uh, 'owner'), (o2, ux, 'owner');
  insert into plc.role_grant (org_id, user_id, role, scope) values (o1, uc, 'coordinator', '{"programmes":["MBA"]}'), (o1, uv, 'viewer', '{}');
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'R1', 'Stu One', 'BTech', 2027, us1) returning id into s1;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year, user_id) values (o1, 'R2', 'Stu Two', 'MBA', 2027, us2) returning id into s2;
  insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o2, 'X1', 'Other Org', 'MBA', 2027) returning id into s3;
  insert into plc.company (org_id, name) values (o1, 'Regular Co') returning id into c1;
  insert into plc.company (org_id, name) values (o1, 'Dream Co') returning id into c2;
  insert into plc.company (org_id, name) values (o1, 'Super Co') returning id into c3;
  insert into plc.company (org_id, name) values (o2, 'Elsewhere') returning id into c9;

  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  p1 := plc.save_policy(o1, null, 'P', 2026, rules); perform plc.activate_policy(p1);

  -- 1. recording: note needed without an application; other org's company refused; breakup keys checked
  begin perform plc.record_offer(o1, null, s1, c1, 'offer', 'Analyst', 600000); raise exception 'FAIL 1a: no note'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.record_offer(o1, null, s1, c9, 'offer', 'Analyst', 600000, '{}', null, null, null, null, 'off campus'); raise exception 'FAIL 1b: other org company'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.record_offer(o1, null, s1, c1, 'offer', 'Analyst', 600000, '{"salary_hidden":1}', null, null, null, null, 'off campus'); raise exception 'FAIL 1c: bad breakup key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  f1 := plc.record_offer(o1, null, s1, c1, 'offer', 'Analyst', 600000, '{"fixed":500000,"variable":100000}', 'Pune', current_date + 60, null, current_date + 7, 'Pool drive, recorded by office');
  f2 := plc.record_offer(o1, null, s1, c1, 'offer', 'Analyst II', 700000, '{}', null, null, null, current_date + 7, 'Second regular offer');
  f3 := plc.record_offer(o1, null, s1, c2, 'offer', 'Dream role', 850000, '{}', null, null, null, current_date + 7, 'Dream below hike');
  f4 := plc.record_offer(o1, null, s1, c2, 'offer', 'Dream role 2', 950000, '{}', null, null, null, current_date + 7, 'Dream above hike');
  f5 := plc.record_offer(o1, null, s1, c3, 'offer', 'Super role', 2000000, '{}', null, null, null, current_date + 7, 'Super dream');
  if (select policy_id from plc.offer where id = f1) <> p1 or (select policy_check ->> 'allowed' from plc.offer where id = f1) <> 'true' then raise exception 'FAIL 1d: snapshot'; end if;
  reset role;

  -- 2. student decides: first accepted (placed), second regular blocked, dream below hike blocked, dream above hike allowed (upgrade),
  --    then attempts used up; idempotent repeat
  perform set_config('request.jwt.claims', json_build_object('sub', us1, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.accept_offer(f1, 'Chrome on Windows');
  if j ->> 'status' <> 'accepted' then raise exception 'FAIL 2a: accept %', j; end if;
  j := plc.decide_offer(f1, true, null, null);
  if not coalesce((j ->> 'unchanged')::boolean, false) then raise exception 'FAIL 2b: not idempotent %', j; end if;
  begin perform plc.decide_offer(f2, true, null, null); raise exception 'FAIL 2c: second regular offer accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.decide_offer(f3, true, null, null); raise exception 'FAIL 2d: dream below hike accepted'; exception when others then if sqlerrm not like '%1.5 times%' then raise exception 'FAIL 2d: %', sqlerrm; end if; end;
  j := plc.decide_offer(f4, true, 'phone', null);
  if j ->> 'path' <> 'upgrade' then raise exception 'FAIL 2e: dream upgrade %', j; end if;
  begin perform plc.decide_offer(f5, true, null, null); raise exception 'FAIL 2f: attempts not used up'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.decide_offer(f2, false, null, null);
  begin perform plc.decide_offer(f2, true, null, null); raise exception 'FAIL 2g: declined then accepted'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- the student sees own offers, not the token column through the table
  select count(*) into n from plc.offer; if n <> 5 then raise exception 'FAIL 2h: own offers %', n; end if;
  begin select verify_token into tok from plc.offer limit 1; raise exception 'FAIL 2i: token column readable'; exception when insufficient_privilege then null; end;
  tok := plc.offer_verify_token(f1); if tok is null then raise exception 'FAIL 2j: student cannot get own token'; end if;
  reset role;
  if (select status from plc.student where id = s1) <> 'placed' then raise exception 'FAIL 2k: not placed'; end if;
  if (select accept_check ->> 'path' from plc.offer where id = f4) <> 'upgrade' or (select decided_device from plc.offer where id = f4) <> 'phone' then raise exception 'FAIL 2l: accept record'; end if;

  -- 3. super dream final: a student holding a super dream offer is blocked from everything
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
  f5 := plc.record_offer(o1, null, s2, c3, 'offer', 'Super role', 2000000, '{}', null, null, null, null, 'Super dream for s2');
  begin perform plc.decide_offer(f5, true, null, ''); raise exception 'FAIL 3a: office on behalf without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.decide_offer(f5, true, null, 'Student accepted by email, letter attached');
  if (select on_behalf_reason from plc.offer where id = f5) is null then raise exception 'FAIL 3b: on behalf reason'; end if;
  f2 := plc.record_offer(o1, null, s2, c2, 'offer', 'More', 5000000, '{}', null, null, null, null, 'After super dream');
  begin perform plc.decide_offer(f2, true, null, 'try'); raise exception 'FAIL 3c: super dream not final'; exception when others then if sqlerrm not like '%super dream%' then raise exception 'FAIL 3c: %', sqlerrm; end if; end;

  -- 4. internships: accept creates the internship; feedback; PPO conversion through the policy (one PPO per session)
  f3 := plc.record_offer(o1, null, s2, c1, 'internship', 'Summer intern', 30000, '{}', null, current_date, null, null, 'Summer internship');
  perform plc.decide_offer(f3, true, null, 'Recorded from the signed letter');
  select id into it from plc.internship where offer_id = f3;
  if it is null then raise exception 'FAIL 4a: internship not created'; end if;
  begin perform plc.internship_feedback(it, '{"overall":9}'); raise exception 'FAIL 4b: rating out of range'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.internship_feedback(it, '{"overall":4,"technical":5,"strengths":"Fast learner","would_hire":true}');
  perform plc.internship_set_status(it, 'completed');
  ppo := plc.convert_ppo(it, 'Analyst', 900000);
  begin perform plc.convert_ppo(it, 'Again', 900000); raise exception 'FAIL 4c: two PPOs from one internship'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select kind from plc.offer where id = ppo) <> 'ppo' or (select internship_id from plc.offer where id = ppo) <> it then raise exception 'FAIL 4d: ppo offer'; end if;
  select * into j from (select to_jsonb(c) from plc.policy_check(s2, 900000, 'ppo') c) z;
  if (j ->> 'allowed')::boolean then raise exception 'FAIL 4e: second PPO in session allowed %', j; end if;
  begin perform plc.set_internship_letter(it, 'placement/' || o2 || '/internship/' || it || '/x.pdf'); raise exception 'FAIL 4f: wrong org key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.set_internship_letter(it, 'placement/' || o1 || '/internship/' || it || '/done.pdf');

  -- 5. letters, verify, joined, reneged, revoke
  begin perform plc.set_offer_letter(f1, 'placement/' || o1 || '/offer/' || f1 || '/../x.pdf', 'x'); raise exception 'FAIL 5a: dotdot key'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.set_offer_letter(f1, 'placement/' || o1 || '/offer/' || f1 || '/letter.pdf', 'letter.pdf');
  perform plc.offer_verify(f1, true);
  perform plc.offer_set_status(f4, 'joined', null, current_date);
  begin perform plc.offer_set_status(f1, 'reneged', ''); raise exception 'FAIL 5b: reneged without reason'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.offer_set_status(f1, 'revoked', 'Company withdrew the role');
  if (select status from plc.student where id = s1) <> 'placed' then raise exception 'FAIL 5c: still placed via joined offer'; end if;
  reset role;

  -- 6. coordinator scoped to MBA: sees s2's offers only; cannot record for s1
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.offer where student_id = s1; if n <> 0 then raise exception 'FAIL 6a: coordinator sees out-of-scope offers'; end if;
  select count(*) into n from plc.offer_list(o1); if n <> (select count(*) from plc.offer where student_id = s2) then raise exception 'FAIL 6b: list scope'; end if;
  begin perform plc.record_offer(o1, null, s1, c1, 'offer', 'x', 1, '{}', null, null, null, null, 'note here'); raise exception 'FAIL 6c: out-of-scope record'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- viewer: no offer rows, cannot write
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.offer; if n <> 0 then raise exception 'FAIL 6d: viewer reads offers'; end if;
  begin perform plc.offer_verify(f5, true); raise exception 'FAIL 6e: viewer verified'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- other org and the other student
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from plc.offer; if n <> 0 then raise exception 'FAIL 6f: other org reads offers'; end if;
  select count(*) into n from plc.internship; if n <> 0 then raise exception 'FAIL 6g: other org reads internships'; end if;
  if plc.offer_letter_key(o1, f1) is not null then raise exception 'FAIL 6h: other org letter key'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', us2, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.accept_offer(f1); raise exception 'FAIL 6i: other student decided'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.offer_letter_key(o1, f1) is not null then raise exception 'FAIL 6j: other student letter key'; end if;
  reset role;

  -- 7. public verification (the /v page calls it with the service role; anon has no access to the plc schema): minimal fields, unknown token
  set local role service_role;
  j := plc.verify_offer_public(tok);
  if not (j ->> 'found')::boolean or j ->> 'company' <> 'Regular Co' or (j ->> 'valid')::boolean or j ? 'ctc_total' or j ? 'email' then raise exception 'FAIL 7a: verify %', j; end if;
  j := plc.verify_offer_public('AAAAAAAAAAAAAAAAAAAAAAAA');
  if (j ->> 'found')::boolean then raise exception 'FAIL 7b: unknown token found'; end if;
  reset role;
  if has_function_privilege('anon', 'plc.record_offer(uuid, bigint, bigint, bigint, text, text, numeric, jsonb, text, date, date, date, text)', 'execute') then raise exception 'FAIL 7c: anon may record'; end if;

  -- 8. expiry
  update plc.offer set accept_by = current_date - 1, offered_on = current_date - 10 where id = f2;
  perform plc.expire_offers();
  if (select status from plc.offer where id = f2) <> 'expired' then raise exception 'FAIL 8: not expired'; end if;

  -- 9. audit, guard, anon helpers
  select string_agg(t, ', ') into missing from unnest(array['offer', 'internship']) t
   where not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname = 'audit_change')
      or not exists (select 1 from pg_trigger g where g.tgrelid = ('plc.' || t)::regclass and g.tgname = 'write_guard');
  if missing is not null then raise exception 'FAIL 9a: no audit/write guard on %', missing; end if;
  select string_agg(p.proname, ', ') into missing from pg_proc p where p.pronamespace = 'plc'::regnamespace and p.proname like '\_d\_%'
     and (has_function_privilege('anon', p.oid, 'execute'));
  if missing is not null then raise exception 'FAIL 9b: anon may run %', missing; end if;
  -- 10. through a drive application (package C): job details flow in, application becomes offered, then joined; one live offer per application
  declare jb bigint; ap bigint; fo bigint; s4 bigint; begin
    insert into plc.student (org_id, roll_number, full_name, programme, batch_year) values (o1, 'R4', 'Stu Four', 'MBA', 2027) returning id into s4;
    insert into plc.job (org_id, company_id, kind, title, ctc_min, ctc_max, status) values (o1, c1, 'job', 'Graduate trainee', 500000, 600000, 'open') returning id into jb;
    insert into plc.application (org_id, job_id, student_id) values (o1, jb, s4) returning id into ap;
    perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true); set local role authenticated;
    fo := plc.record_offer(o1, ap, null, null, null, null, 600000);
    if (select title from plc.offer where id = fo) <> 'Graduate trainee' or (select kind from plc.offer where id = fo) <> 'offer' then raise exception 'FAIL 10a: job details'; end if;
    begin perform plc.record_offer(o1, ap, null, null, null, null, 650000); raise exception 'FAIL 10b: two live offers on one application'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
    perform plc.decide_offer(fo, true, null, 'Signed acceptance on file');
    perform plc.offer_set_status(fo, 'joined');
    reset role;
    if (select status from plc.application where id = ap) <> 'joined' then raise exception 'FAIL 10c: application status %', (select status from plc.application where id = ap); end if;
  end;
  raise notice 'test-0408 OK';
end $$;
