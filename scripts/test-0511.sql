-- Self-test for 0511 (parent sign-up codes). Rolled back. KV demo school (snm) and Meridian demo logins.
--  * only the head / office / ERP coordinator make, list and revoke codes; teachers, parents, other institutions cannot
--  * the code is kept only as a hash; check and redeem are service-role only (anon / authenticated refused)
--  * one-time use, expiry, revocation; 10 wrong tries an hour from one address blocks that address (others still work)
--  * password path: the login must be unproven (pw_signup) and new; the guardian record never carries its email, and
--    auth_user_for_email / login_for_email never return it (no email-based link to an unproven login)
--  * provider path: refused for an unproven login; a proven login gets a guardian record with its email
--  * a signed-in parent adding a second child keeps one guardian record
begin;
create function pg_temp.act(p_email text, p_slug text) returns void language plpgsql as $$
declare u uuid;
begin
  perform set_config('role', 'postgres', true);
  u := (select id from auth.users where lower(email) = lower(p_email));
  if u is null then raise exception 'FAIL demo login % missing', p_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2', 'app_metadata', json_build_object('demo', true))::text, true);
  perform set_config('request.headers', json_build_object('x-campustwin-school', p_slug)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function pg_temp.act(text, text) to authenticated;
create function pg_temp.svc() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform set_config('role', 'service_role', true);
end $$;
create function pg_temp.mk_user(p_email text, p_pw boolean) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  perform set_config('role', 'postgres', true);
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '', now(),
          case when p_pw then '{"provider":"email","pw_signup":true,"ct_parent":true}'::jsonb else '{"provider":"google"}'::jsonb end, '{"full_name":"Test Parent"}'::jsonb, now(), now());
  return v;
end $$;

do $$ declare
  s1 bigint; s2 bigint; s3 bigint; c1 text; c2 text; c3 text; c4 text; j jsonb; u1 uuid; u2 uuid; g bigint; n int; i int;
begin
  perform set_config('role', 'postgres', true);
  select s.id into s1 from public.student s where s.school_id = 1 and s.status = 'active' order by s.id limit 1;
  select s.id into s2 from public.student s where s.school_id = 1 and s.status = 'active' order by s.id offset 1 limit 1;
  select s.id into s3 from public.student s where s.school_id = 1 and s.status = 'active' order by s.id offset 2 limit 1;

  -- ---------------------------------------------------------------- who may make codes
  perform pg_temp.act('teacher@kv.demo', 'snm');
  begin perform public.parent_code_issue(array[s1]); raise exception 'FAIL teacher made a code'; exception when insufficient_privilege then null; end;
  perform pg_temp.act('parent@kv.demo', 'snm');
  begin perform public.parent_code_issue(array[s1]); raise exception 'FAIL parent made a code'; exception when insufficient_privilege then null; end;
  perform pg_temp.act('office@meridian.kv.demo', 'meridian');
  select count(*) into n from public.parent_code_issue(array[s1]);
  if n <> 0 then raise exception 'FAIL another institution made a code for a KV student'; end if;

  perform pg_temp.act('office@kv.demo', 'snm');
  select code into c1 from public.parent_code_issue(array[s1], 14) limit 1;
  select code into c2 from public.parent_code_issue(array[s2], 14) limit 1;
  select code into c3 from public.parent_code_issue(array[s3], 14) limit 1;
  select code into c4 from public.parent_code_issue(array[s3], 1) limit 1;
  if c1 !~ '^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$' then raise exception 'FAIL code format %', c1; end if;
  -- the demo office's codes never redeem (0514); these stand for a real office's codes
  perform set_config('role', 'postgres', true);
  update public.parent_code set created_by = null where code_hash in (public._pc_hash(c1), public._pc_hash(c2), public._pc_hash(c3), public._pc_hash(c4));
  perform pg_temp.act('office@kv.demo', 'snm');
  begin perform 1 from public.parent_code where code_hash is not null limit 1; raise exception 'FAIL office reads code hashes';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.parent_code_list() where student_id in (s1, s2, s3)) < 4 then raise exception 'FAIL office list'; end if;
  if not exists (select 1 from public.audit_log where entity = 'Parent sign-up code' and at > now() - interval '1 minute') then raise exception 'FAIL code not in change log'; end if;
  perform pg_temp.act('office@meridian.kv.demo', 'meridian');
  if exists (select 1 from public.parent_code_list() where student_id in (s1, s2, s3)) then raise exception 'FAIL other institution lists KV codes'; end if;

  -- ---------------------------------------------------------------- service role only
  perform pg_temp.act('parent@kv.demo', 'snm');
  begin perform public.parent_code_check(c1, '1.1.1.1'); raise exception 'FAIL authenticated can check codes'; exception when insufficient_privilege then null; end;
  perform set_config('role', 'anon', true);
  begin perform public.parent_code_redeem(c1, '1.1.1.1', null, 'password'); raise exception 'FAIL anon can redeem'; exception when insufficient_privilege then null; end;

  perform pg_temp.svc();
  j := public.parent_code_check(lower(replace(c1, '-', ' ')), '10.0.0.1');
  if not (j ->> 'ok')::boolean or (j ->> 'school_id')::bigint <> 1 then raise exception 'FAIL check (typed loosely) %', j; end if;

  -- ---------------------------------------------------------------- throttle
  for i in 1..30 loop perform public.parent_code_check('AAAA-BBBB-CC' || lpad(i::text, 2, '0'), '10.0.0.9'); end loop;
  j := public.parent_code_check(c1, '10.0.0.9');
  if j ->> 'reason' is distinct from 'throttled' then raise exception 'FAIL throttle %', j; end if;
  j := public.parent_code_redeem(c1, '10.0.0.9', null, 'password');
  if j ->> 'reason' is distinct from 'throttled' then raise exception 'FAIL redeem throttle %', j; end if;
  j := public.parent_code_check(c1, '10.0.0.2');
  if not (j ->> 'ok')::boolean then raise exception 'FAIL another address blocked %', j; end if;

  -- ---------------------------------------------------------------- password path: unproven login, linked by id only
  u1 := pg_temp.mk_user('ct-e-test-pw@example.test', true);
  if not core.login_unproven((select raw_app_meta_data from auth.users where id = u1)) then raise exception 'FAIL pw login is not unproven'; end if;
  perform pg_temp.svc();
  j := public.parent_code_redeem(c1, '10.0.0.3', u1, 'provider');
  if j ->> 'reason' is distinct from 'unproven' then raise exception 'FAIL provider path accepted an unproven login %', j; end if;
  j := public.parent_code_redeem(c1, '10.0.0.3', u1, 'password', 'Test Parent', 'Mother', '9876543210');
  if not (j ->> 'ok')::boolean then raise exception 'FAIL password redeem %', j; end if;
  g := (j ->> 'guardian_id')::bigint;
  perform set_config('role', 'postgres', true);
  if (select email from public.guardian where id = g) is not null then raise exception 'FAIL guardian carries the unproven email'; end if;
  if not exists (select 1 from public.guardian_student where guardian_id = g and student_id = s1) then raise exception 'FAIL child not linked'; end if;
  if not exists (select 1 from public.person_membership where user_id = u1 and guardian_id = g and school_id = 1) then raise exception 'FAIL membership'; end if;
  if not exists (select 1 from public.profile where id = u1 and guardian_id = g) then raise exception 'FAIL profile'; end if;
  if public.auth_user_for_email('ct-e-test-pw@example.test') is not null then raise exception 'FAIL email lookup returns the unproven login'; end if;
  if core.login_for_email('ct-e-test-pw@example.test') is not null then raise exception 'FAIL core.login_for_email returns the unproven login'; end if;
  if exists (select 1 from public.guardian where lower(email) = 'ct-e-test-pw@example.test') then raise exception 'FAIL a record carries the unproven email'; end if;
  -- one use
  perform pg_temp.svc();
  j := public.parent_code_redeem(c1, '10.0.0.3', pg_temp.mk_user('ct-e-test-pw2@example.test', true), 'password');
  if j ->> 'reason' is distinct from 'used' then raise exception 'FAIL code used twice %', j; end if;
  -- a password login that already has a record cannot use the password path again (only the signed-in path)
  perform pg_temp.svc();
  j := public.parent_code_redeem(c2, '10.0.0.3', u1, 'password');
  if j ->> 'reason' is distinct from 'not_new' then raise exception 'FAIL password path reused %', j; end if;

  -- ---------------------------------------------------------------- provider path + signed-in second child
  u2 := pg_temp.mk_user('ct-e-test-g@example.test', false);
  perform pg_temp.svc();
  j := public.parent_code_redeem(c2, '10.0.0.4', u2, 'password');
  if j ->> 'reason' is distinct from 'not_new' then raise exception 'FAIL password path took a proven login %', j; end if;
  j := public.parent_code_redeem(c2, '10.0.0.4', u2, 'provider', 'G Parent');
  if not (j ->> 'ok')::boolean then raise exception 'FAIL provider redeem %', j; end if;
  g := (j ->> 'guardian_id')::bigint;
  perform set_config('role', 'postgres', true);
  if (select email from public.guardian where id = g) is distinct from 'ct-e-test-g@example.test' then raise exception 'FAIL proven email not on the guardian'; end if;
  perform pg_temp.svc();
  j := public.parent_code_redeem(c3, '10.0.0.4', u2, 'signed_in');
  if not (j ->> 'ok')::boolean or (j ->> 'guardian_id')::bigint <> g then raise exception 'FAIL second child on a new guardian %', j; end if;
  perform set_config('role', 'postgres', true);
  if (select count(*) from public.guardian_student where guardian_id = g) <> 2 then raise exception 'FAIL two children'; end if;

  -- ---------------------------------------------------------------- expiry and revocation
  update public.parent_code set expires_at = now() - interval '1 minute' where code_hash = public._pc_hash(c4);
  perform pg_temp.svc();
  j := public.parent_code_redeem(c4, '10.0.0.5', pg_temp.mk_user('ct-e-test-pw3@example.test', true), 'password');
  if j ->> 'reason' is distinct from 'expired' then raise exception 'FAIL expired code %', j; end if;
  perform pg_temp.act('office@kv.demo', 'snm');
  select code into c4 from public.parent_code_issue(array[s3], 3) limit 1;
  perform public.parent_code_revoke((select id from public.parent_code_list() where student_id = s3 and used_at is null and revoked_at is null and expires_at > now() order by id desc limit 1));
  perform pg_temp.svc();
  j := public.parent_code_check(c4, '10.0.0.5');
  if j ->> 'reason' is distinct from 'revoked' then raise exception 'FAIL revoked code %', j; end if;

  -- a code made by a public demo login never redeems
  perform pg_temp.act('office@kv.demo', 'snm');

  select code into c4 from public.parent_code_issue(array[s2], 3) limit 1;
  perform pg_temp.svc();
  j := public.parent_code_redeem(c4, '10.0.0.6', pg_temp.mk_user('ct-e-test-pw4@example.test', true), 'password');
  if j ->> 'reason' is distinct from 'demo' then raise exception 'FAIL demo-made code redeemed %', j; end if;

  -- 0383 rule still holds: a pw sign-up for an email already on records is refused
  begin perform pg_temp.mk_user('ct-e-test-g@example.test', true); raise exception 'FAIL pw sign-up over a record';
  exception when others then if sqlerrm !~ 'already on someone|duplicate|unique' then raise; end if; end;

  perform set_config('role', 'postgres', true);
  raise notice 'test-0511 OK';
end $$;
rollback;
