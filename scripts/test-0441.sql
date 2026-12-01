-- Self-test for 0441 (Placement G: C1 set-password links unproven and bound, H3 sign-up start, M5, L8, L10, L13).
--   python scripts/dry-run.py supabase/migrations/0441_plc_g_signin_fixes.sql scripts/test-0441.sql
do $$
declare
  ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); us uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); ur uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); uadm uuid := gen_random_uuid();
  oa uuid := gen_random_uuid(); ob uuid := gen_random_uuid();
  sa bigint; sb bigint; co bigint; mid uuid; j jsonb; i int; tag text := substr(gen_random_uuid()::text, 1, 8);
  e_stu text; e_team text; e_rec text; e_both text;
begin
  e_stu := 'qa-g1-stu-' || tag || '@example.com'; e_team := 'qa-g1-team-' || tag || '@example.com';
  e_rec := 'qa-g1-rec-' || tag || '@example.com'; e_both := 'qa-g1-both-' || tag || '@example.com';
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data) values
    (ua, 'qa-g1-a-' || tag || '@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (ub, 'qa-g1-b-' || tag || '@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (us, e_stu, 'authenticated', 'authenticated', now(), '{"plc_gate": true}'),
    (ut, e_team, 'authenticated', 'authenticated', now(), '{}'),
    (ur, e_rec, 'authenticated', 'authenticated', now(), '{"plc_gate": true}'),
    (ux, e_both, 'authenticated', 'authenticated', now(), '{"plc_gate": true}'),
    (uadm, 'qa-g1-adm-' || tag || '@example.com', 'authenticated', 'authenticated', now(), '{}');
  insert into core.organisation (id, name) values (oa, 'Sample — plc G sign-in A'), (ob, 'Sample — plc G sign-in B');
  insert into core.subscription (org_id, product_code, status) values (oa, 'placement', 'active'), (ob, 'placement', 'active');
  insert into core.membership (org_id, user_id, role) values (oa, ua, 'owner'), (ob, ub, 'owner');
  insert into plc.student (org_id, roll_number, full_name, email, batch_year) values (oa, 'GA1', 'Stu A', e_stu, 2027) returning id into sa;
  insert into plc.student (org_id, roll_number, full_name, email, batch_year) values (oa, 'GA2', 'Both A', e_both, 2027);
  insert into plc.student (org_id, roll_number, full_name, email, batch_year) values (ob, 'GB2', 'Both B', e_both, 2027) returning id into sb;
  insert into plc.claim_code (org_id, student_id, code_hash, expires_at) values (oa, sa, encode(sha256(convert_to(oa::text || ':' || 'CODE1234', 'UTF8')), 'hex'), now() + interval '1 day');
  insert into plc.company (org_id, name) values (oa, 'Rec Co') returning id into co;
  insert into plc.recruiter_invite (org_id, company_id, email, token_hash, expires_at)
    values (oa, co, e_rec, encode(sha256(convert_to('rinv_' || repeat('a', 48), 'utf8')), 'hex'), now() + interval '7 days');

  -- ---------------------------------------------------------------- C1
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); set local role service_role;
  j := plc.pw_link_prepare(oa, e_stu, 'claim');
  if j ->> 'user_id' is distinct from us::text then raise exception 'FAIL C1a: claim prepare %', j; end if;
  j := plc.pw_link_prepare(oa, e_both, 'claim');
  if j ->> 'error' is distinct from 'elsewhere' then raise exception 'FAIL C1b: email on another institution record %', j; end if;
  j := plc.pw_link_prepare(oa, e_team, 'claim');
  if j ->> 'error' is null then raise exception 'FAIL C1c: login not made by the gate %', j; end if;
  j := plc.pw_link_prepare(oa, e_rec, 'invite');
  if j ->> 'user_id' is distinct from ur::text then raise exception 'FAIL C1d: invite prepare %', j; end if;
  reset role;
  if not core.login_unproven((select raw_app_meta_data from auth.users where id = us)) then raise exception 'FAIL C1e: claim login still proven'; end if;
  if core.login_for_email(e_stu) is not null then raise exception 'FAIL C1f: core.login_for_email resolves an unproven login'; end if;
  if not exists (select 1 from core.membership where org_id = oa and user_id = us) then raise exception 'FAIL C1g: no member of its own institution'; end if;
  -- the student claims the record in the bound institution
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.claim_my_record('GA1', 'CODE1234');
  if not coalesce((j ->> 'ok')::boolean, false) then raise exception 'FAIL C1h: bound claim refused %', j; end if;
  reset role;
  -- the recruiter accepts the invitation in the bound institution
  perform set_config('request.jwt.claims', json_build_object('sub', ur, 'role', 'authenticated')::text, true); set local role authenticated;
  j := plc.recruiter_invite_accept('rinv_' || repeat('a', 48));
  if j ->> 'recruiter_id' is null then raise exception 'FAIL C1i: bound invite refused %', j; end if;
  reset role;
  -- another institution can never give the unproven login a role by its email
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.grant_role(ob, e_stu, 'viewer'); raise exception 'FAIL C1j: other institution linked an unproven login';
  exception when others then if sqlerrm <> 'NO_LOGIN' then raise exception 'FAIL C1j: %', sqlerrm; end if; end;
  reset role;
  -- team: the head gives a role (proven passwordless login), then a set-password link binds it here only
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  perform plc.grant_role(oa, e_team, 'viewer');
  reset role;
  perform set_config('request.jwt.claims', '{"role": "service_role"}', true); set local role service_role;
  j := plc.pw_link_prepare(oa, null, 'team', ut);
  if j ->> 'user_id' is distinct from ut::text then raise exception 'FAIL C1k: team prepare %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.person_access(oa, ut, 'set_password_link') is not null then raise exception 'FAIL C1l: bound team login refused a new link'; end if;
  perform plc.grant_role(oa, e_team, 'coordinator');   -- same institution: still allowed
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.grant_role(ob, e_team, 'viewer'); raise exception 'FAIL C1m: team login linked elsewhere';
  exception when others then if sqlerrm <> 'NO_LOGIN' then raise exception 'FAIL C1m: %', sqlerrm; end if; end;
  reset role;
  -- not callable by signed-in people
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.pw_link_prepare(oa, e_team, 'team'); raise exception 'FAIL C1n: prepare open to authenticated';
  exception when insufficient_privilege then null; end;
  reset role;

  -- ---------------------------------------------------------------- L13: one login, one side
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true); set local role authenticated;
  begin perform plc.grant_role(oa, e_stu, 'viewer'); raise exception 'FAIL L13a: student given an office role';
  exception when others then if sqlerrm not like '%student here%' then raise exception 'FAIL L13a: %', sqlerrm; end if; end;
  begin perform plc.grant_role(oa, e_rec, 'viewer'); raise exception 'FAIL L13b: recruiter given an office role';
  exception when others then if sqlerrm not like '%recruiter here%' then raise exception 'FAIL L13b: %', sqlerrm; end if; end;
  reset role;

  -- ---------------------------------------------------------------- H3
  perform plc.signup_begin('qa-g1-su-' || tag || '@example.com', 'Sample college', 'college');
  begin perform plc.signup_begin('qa-g1-su-' || tag || '@example.com', 'Sample college', 'college'); raise exception 'FAIL H3a: repeated start';
  exception when others then if sqlerrm not like '%wait two minutes%' then raise exception 'FAIL H3a: %', sqlerrm; end if; end;
  insert into auth.users (id, email, aud, role, created_at, raw_app_meta_data) values
    (gen_random_uuid(), 'qa-g1-old-' || tag || '@example.com', 'authenticated', 'authenticated', now() - interval '2 hours', '{"plc_signup_start": true}');
  i := plc.signup_cleanup();
  if i < 1 or exists (select 1 from auth.users where email = 'qa-g1-old-' || tag || '@example.com') then raise exception 'FAIL H3b: stale login kept'; end if;

  -- ---------------------------------------------------------------- M5
  insert into core.membership (org_id, user_id, role) values (oa, uadm, 'admin') returning id into mid;
  perform set_config('request.jwt.claims', json_build_object('sub', uadm, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.has_role(oa, 'tpo_head') then raise exception 'FAIL M5a: admin without Placement access is TPO head'; end if;
  reset role;
  insert into core.product_access (membership_id, product_code) values (mid, 'placement');
  perform set_config('request.jwt.claims', json_build_object('sub', uadm, 'role', 'authenticated')::text, true); set local role authenticated;
  if not plc.has_role(oa, 'tpo_head') then raise exception 'FAIL M5b: admin with Placement access'; end if;
  if plc.has_role(oa, 'owner') then raise exception 'FAIL M5c: admin is owner'; end if;
  reset role;

  -- ---------------------------------------------------------------- L8: the lock lasts an hour
  insert into plc.student (org_id, roll_number, full_name, email, batch_year) values (oa, 'GA9', 'Locked', 'qa-g1-lock-' || tag || '@example.com', 2027) returning id into sa;
  insert into plc.claim_code (org_id, student_id, code_hash, expires_at) values (oa, sa, encode(sha256(convert_to(oa::text || ':' || 'GOODCODE', 'UTF8')), 'hex'), now() + interval '1 day');
  for i in 1 .. 5 loop perform plc.claim_gate('qa-g1-lock-' || tag || '@example.com', 'GA9', 'WRONG' || i); end loop;
  if coalesce((plc.claim_gate('qa-g1-lock-' || tag || '@example.com', 'GA9', 'GOODCODE') ->> 'ok')::boolean, false) then raise exception 'FAIL L8a: not locked'; end if;
  update plc.claim_code set attempt_at = now() - interval '61 minutes' where student_id = sa;
  if not coalesce((plc.claim_gate('qa-g1-lock-' || tag || '@example.com', 'GA9', 'GOODCODE') ->> 'ok')::boolean, false) then raise exception 'FAIL L8b: lock did not lift'; end if;

  -- ---------------------------------------------------------------- L10
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.my_student(oa) is null then raise exception 'FAIL L10a: linked student'; end if;
  reset role;
  update core.subscription set status = 'cancelled' where org_id = oa and product_code = 'placement';
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true); set local role authenticated;
  if plc.my_student(oa) is not null then raise exception 'FAIL L10b: student without a subscription'; end if;
  reset role;
  raise notice 'test-0441 passed';
end $$;
