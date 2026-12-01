-- Self-test for 0513: a code-made password login whose email gets proven (core.neutralise_login, as a Google sign-in does)
-- loses the code-made child link, so whoever proved the email never inherits the child. A provider-made link is untouched.
begin;
do $$ declare s1 bigint; c text; u uuid := gen_random_uuid(); j jsonb;
begin
  perform set_config('role', 'postgres', true);
  select id into s1 from public.student where school_id = 1 and status = 'active' order by id limit 1;
  insert into public.parent_code (school_id, student_id, code_hash, hint, expires_at) values (1, s1, public._pc_hash('TEST-UNBD-0513'), '0513', now() + interval '1 day');
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (u, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ct-e-unbind@example.test', '', now(), '{"pw_signup":true}', '{}', now(), now());
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  perform set_config('role', 'service_role', true);
  j := public.parent_code_redeem('TEST-UNBD-0513', '10.9.9.9', u, 'password', 'P', 'Mother', null);
  perform set_config('role', 'postgres', true);
  if not (j ->> 'ok')::boolean then raise exception 'FAIL redeem %', j; end if;
  if not exists (select 1 from public.person_membership where user_id = u) then raise exception 'FAIL no membership'; end if;
  perform core.neutralise_login(u);   -- what a Google / Microsoft sign-in with this email does
  if exists (select 1 from public.person_membership where user_id = u) or exists (select 1 from public.profile where id = u) then
    raise exception 'FAIL the proven login kept the code-made child link'; end if;
  if (select revoked_at from public.parent_code where code_hash = public._pc_hash('TEST-UNBD-0513')) is null then raise exception 'FAIL code not marked'; end if;
  if exists (select 1 from public.guardian_student gs join public.parent_code p on p.guardian_id = gs.guardian_id and gs.student_id = p.student_id where p.code_hash = public._pc_hash('TEST-UNBD-0513')) then
    raise exception 'FAIL the child is still linked to the code-made guardian'; end if;
  raise notice 'test-0513 OK';
end $$;
rollback;
