-- Self-test for 0364b. python scripts/dry-run.py supabase/migrations/0363_alum_profile_directory.sql supabase/migrations/0364_alum_verification_import.sql supabase/migrations/0364b_alum_profile_contact.sql scripts/test-0364b.sql
do $$
declare ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); us uuid := gen_random_uuid(); o1 uuid := gen_random_uuid(); ma bigint;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'qa-alumb4-a@example.com', 'authenticated', 'authenticated'), (ub, 'qa-alumb4-b@example.com', 'authenticated', 'authenticated'),
    (uc, 'qa-alumb4-c@example.com', 'authenticated', 'authenticated'), (us, 'qa-alumb4-s@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alumni B4');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, us, 'owner', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'x');
  insert into alum.member (org_id, full_name, email, phone, batch_year, status, user_id) values (o1, 'Asha', 'qa-alumb4-a@example.com', '9999900000', 2015, 'verified', ua) returning id into ma;
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'Bala', 'qa-alumb4-b@example.com', 2015, 'verified', ub), (o1, 'Chitra', 'qa-alumb4-c@example.com', 2018, 'verified', uc);
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into alum.privacy (org_id, member_id, field, visible_to) values (o1, ma, 'email', 'batch');
  if (alum.profile_view(o1, ma) ->> 'phone') <> '9999900000' then raise exception 'FAIL 1: own phone'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (alum.profile_view(o1, ma) ->> 'email') <> 'qa-alumb4-a@example.com' then raise exception 'FAIL 2: same batch does not get the shared email'; end if;
  if alum.profile_view(o1, ma) ? 'phone' then raise exception 'FAIL 2: phone shown by default'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.profile_view(o1, ma) ? 'email' then raise exception 'FAIL 3: other batch gets the email'; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if alum.profile_view(o1, ma) ? 'email' or alum.profile_view(o1, ma) ? 'phone' then raise exception 'FAIL 4: office reads contact through profile_view unlogged'; end if;
  reset role;
end $$;
