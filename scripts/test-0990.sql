-- Self-test for 0990: the campus banner answers for the signed-in office login on a personal address, and not for an official one.
do $$
declare ua uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); sc bigint; oc uuid; acc uuid; st bigint; j jsonb;
begin
  insert into auth.users (id, email, aud, role) values (ua, 'office@qa990.example.org', 'authenticated', 'authenticated'), (ug, 'qa990@gmail.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 990', 'qa-990-' || substr(md5(random()::text), 1, 8), true, 'college') returning id, org_id into sc, oc;
  acc := core.account_of_org(oc);
  insert into core.official_domain (account_id, domain) values (acc, 'qa990.example.org');
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 990 Office', 'qa990@gmail.com', 'office') returning id into st;   -- service role: exempt
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ug, 'staff', 'QA 990', sc, st);
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.office_email_check(oc);
  if not (j ->> 'warn')::boolean then raise exception 'FAIL 1: office login on gmail not warned %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if (public.office_email_check(oc) ->> 'warn')::boolean then raise exception 'FAIL 2: warned an official login'; end if;
  perform set_config('request.jwt.claims', '', true);
  if has_function_privilege('anon', 'public.office_email_check_me()', 'execute') then raise exception 'FAIL 3: anon can call it'; end if;
end $$;
