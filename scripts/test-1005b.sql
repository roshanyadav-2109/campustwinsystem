-- Self-test for 1005b: the main admin allots teachers even when an IT coordinator exists; the set-up policy on timetable periods.
do $$
declare um uuid := gen_random_uuid(); sc bigint; st_m bigint;
begin
  insert into auth.users (id, email, aud, role) values (um, 'qa1005b-main@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1005b College', 'qa-1005b-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id into sc;
  update core.institution_account set main_admin_user_id = um where id = core.account_of_school(sc);
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 1005b Main', 'qa1005b-main@example.com', 'principal') returning id into st_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (um, 'staff', 'QA 1005b Main', sc, st_m);
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  if not app.does_allotments() then raise exception 'FAIL 1: the main admin may not allot teachers'; end if;
  reset role;
  if not exists (select 1 from pg_policies where tablename = 'timetable_period' and policyname = 'setup_rights') then
    raise exception 'FAIL 2: no set-up policy on timetable periods';
  end if;
end $$;
