-- Self-test for 0383 (Fable C1). python scripts/dry-run.py supabase/migrations/0383_email_proof_login_linking.sql scripts/test-0383.sql
do $$
declare
  o uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); sq uuid := gen_random_uuid(); sq2 uuid := gen_random_uuid(); gg uuid := gen_random_uuid();
  em bigint; mid bigint; mpend bigint; v uuid; code text;
begin
  -- the rule: an email already on a record cannot be self-registered
  insert into core.organisation (id, name) values (o, 'Sample — c1');
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active'), (o, 'finance', 'active'), (o, 'desk', 'active'), (o, 'alumni', 'active');
  insert into auth.users (id, email, aud, role) values (uo, 'qa-c1-owner@example.com', 'authenticated', 'authenticated');
  insert into core.membership (org_id, user_id, role, status) values (o, uo, 'owner', 'active');
  insert into hr.employee (org_id, code, full_name, email) values (o, 'C1', 'Existing Emp', 'qa-c1-known@example.com');
  begin
    insert into auth.users (id, email, aud, role, raw_app_meta_data) values (gen_random_uuid(), 'qa-c1-known@example.com', 'authenticated', 'authenticated', '{"pw_signup":true}');
    raise exception 'FAIL 1 pw sign-up on a recorded email allowed';
  exception when sqlstate 'P0001' then if sqlerrm like 'FAIL%' then raise; end if; end;
  if hr.user_id_for_email('QA-C1-known@example.com') is null then raise exception 'FAIL 2 sign-up check misses record'; end if;

  -- a fresh email may sign up with a password; it is unproven
  insert into auth.users (id, email, aud, role, raw_app_meta_data, encrypted_password, email_confirmed_at)
  values (sq, 'qa-c1-victim@example.com', 'authenticated', 'authenticated', '{"pw_signup":true,"pw_set":true,"email_proven":true}', 'x', now());
  if (select raw_app_meta_data ->> 'email_proven' from auth.users where id = sq) is distinct from 'false' then raise exception 'FAIL 3 email_proven not forced false'; end if;
  insert into core.mfa_backup_code (user_id, salt, code_hash) values (sq, 's', 'h');
  insert into core.passkey (user_id, credential_id, public_key) values (sq, 'cred1', 'pk');

  -- victim's records appear afterwards: nothing links to the squatter
  insert into hr.employee (org_id, code, full_name, email) values (o, 'C2', 'Victim Emp', 'qa-c1-victim@example.com') returning id into em;
  if (select user_id from hr.employee where id = em) is not null then raise exception 'FAIL 4 hr employee linked to squatter'; end if;
  insert into alum.member (org_id, full_name, email, batch_year, status) values (o, 'Victim Verified', 'qa-c1-victim@example.com', 2015, 'verified') returning id into mid;
  insert into alum.member (org_id, full_name, email, batch_year, status) values (o, 'Victim Pending', 'qa-c1-victim2@example.com', 2015, 'pending') returning id into mpend;
  if (select user_id from alum.member where id = mid) is not null then raise exception 'FAIL 5 alumnus linked to squatter'; end if;
  update auth.users set last_sign_in_at = now() where id = sq;
  if exists (select 1 from alum.member where id = mid and user_id is not null) then raise exception 'FAIL 6 alumnus linked on squatter sign-in'; end if;
  if public.auth_user_for_email('qa-c1-victim@example.com') is not null then raise exception 'FAIL 7 auth_user_for_email returns squatter'; end if;
  if core.login_for_email('qa-c1-victim@example.com') is not null then raise exception 'FAIL 8 login_for_email returns squatter'; end if;

  -- role invites resolve nobody
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.grant_role(o, 'qa-c1-victim@example.com', 'hr_exec');
  begin perform desk.grant_role(o, 'qa-c1-victim@example.com', 'agent'); raise exception 'FAIL 9 desk granted to squatter';
  exception when others then if sqlerrm not like '%NO_LOGIN%' then raise; end if; end;
  begin perform fin.grant_role(o, 'qa-c1-victim@example.com', 'cashier'); raise exception 'FAIL 10 fin granted to squatter';
  exception when others then if sqlerrm not like '%NO_LOGIN%' then raise; end if; end;
  begin perform alum.grant_role(o, 'qa-c1-victim@example.com', 'viewer'); raise exception 'FAIL 11 alum granted to squatter';
  exception when others then if sqlerrm not like '%NO_LOGIN%' then raise; end if; end;
  reset role;
  if exists (select 1 from hr.role_grant where user_id = sq) or exists (select 1 from core.membership where user_id = sq) then raise exception 'FAIL 12 squatter got access'; end if;

  -- the real person signs in with Google: squatter login neutralised, records link to the person
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
  values ('g-' || sq::text, sq, json_build_object('sub', 'g-' || sq::text, 'email', 'qa-c1-victim@example.com', 'email_verified', true)::jsonb, 'google', now());
  if core.login_unproven((select raw_app_meta_data from auth.users where id = sq)) then raise exception 'FAIL 13 not proven'; end if;
  if (select encrypted_password from auth.users where id = sq) <> '' then raise exception 'FAIL 14 password kept'; end if;
  if exists (select 1 from core.mfa_backup_code where user_id = sq) or exists (select 1 from core.passkey where user_id = sq) then raise exception 'FAIL 15 backup codes or passkeys kept'; end if;
  if (select user_id from alum.member where id = mid) is distinct from sq then raise exception 'FAIL 16 alumnus not linked to the real person'; end if;
  update hr.employee set email = 'qa-c1-victim@example.com' where id = em;
  if (select user_id from hr.employee where id = em) is distinct from sq then raise exception 'FAIL 17 employee not linked to the real person'; end if;
  if public.auth_user_for_email('qa-c1-victim@example.com') is distinct from sq then raise exception 'FAIL 18 proven login not found'; end if;

  -- an existing Google user is unaffected; roles resolve to them and to the proven login
  insert into auth.users (id, email, aud, role, email_confirmed_at) values (gg, 'qa-c1-google@example.com', 'authenticated', 'authenticated', now());
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at)
  values ('g-' || gg::text, gg, json_build_object('sub', 'g-' || gg::text, 'email', 'qa-c1-google@example.com')::jsonb, 'google', now());
  if public.auth_user_for_email('qa-c1-google@example.com') is distinct from gg then raise exception 'FAIL 19 google user lost'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform desk.grant_role(o, 'qa-c1-google@example.com', 'agent');
  perform desk.grant_role(o, 'qa-c1-victim@example.com', 'agent');
  reset role;
  if not exists (select 1 from desk.role_grant where user_id = gg) or not exists (select 1 from desk.role_grant where user_id = sq) then raise exception 'FAIL 20 grant to proven logins failed'; end if;

  -- CampusTwin callback path (provider proof without an identity row, e.g. Microsoft)
  insert into auth.users (id, email, aud, role, raw_app_meta_data, encrypted_password, email_confirmed_at)
  values (sq2, 'qa-c1-ms@example.com', 'authenticated', 'authenticated', '{"pw_signup":true}', 'x', now());
  if public.auth_user_for_email('qa-c1-ms@example.com') is not null then raise exception 'FAIL 21'; end if;
  if core.prove_login_email('qa-c1-ms@example.com') <> 1 then raise exception 'FAIL 22 prove_login_email'; end if;
  if public.auth_user_for_email('qa-c1-ms@example.com') is distinct from sq2 then raise exception 'FAIL 23'; end if;
  if not core.login_unproven('{"pw_signup":true}') or core.login_unproven('{}') or core.login_unproven('{"pw_signup":true,"email_proven":true}') then raise exception 'FAIL 24 login_unproven'; end if;

  -- email proof by code, behind the switch
  begin perform core.email_proof_issue(sq2); raise exception 'FAIL 25 switch off but issued';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update core.feature_switch set enabled = true where name = 'email_proof';
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values (gen_random_uuid(), 'qa-c1-code@example.com', 'authenticated', 'authenticated', '{"pw_signup":true}') returning id into v;
  code := core.email_proof_issue(v);
  if core.email_proof_confirm(v, '000000x') then raise exception 'FAIL 26 wrong code accepted'; end if;
  if not core.email_proof_confirm(v, code) then raise exception 'FAIL 27 right code refused'; end if;
  if core.login_unproven((select raw_app_meta_data from auth.users where id = v)) then raise exception 'FAIL 28 not proven after code'; end if;
  raise notice 'test-0383 OK';
end $$;
