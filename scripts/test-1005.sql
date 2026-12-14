-- Self-test for 1005 (set-up by the office, the main admin or the IT coordinator; the go-live checklist with its domains step).
-- Run rolled back (migrate.sh's sandbox). Any failure raises 'FAIL ...'.
do $$
declare
  um uuid := gen_random_uuid(); ut uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  sc bigint; acc uuid; st_m bigint; st_t bigint; st_o bigint; v_prog bigint; j jsonb; ok boolean;
begin
  insert into auth.users (id, email, aud, role) values
    (um, 'qa1005-main@example.com', 'authenticated', 'authenticated'),
    (ut, 'qa1005-teacher@example.com', 'authenticated', 'authenticated'),
    (uo, 'office@qa1005.example.org', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1005 College', 'qa-1005-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id into sc;
  acc := core.account_of_school(sc);
  if acc is null then raise exception 'FAIL setup: the new college has no account'; end if;
  update core.institution_account set main_admin_user_id = um where id = acc;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 1005 Main', 'qa1005-main@example.com', 'principal') returning id into st_m;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 1005 Teacher', 'qa1005-teacher@example.com', 'subject_teacher') returning id into st_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (um, 'staff', 'QA 1005 Main', sc, st_m), (ut, 'staff', 'QA 1005 Teacher', sc, st_t);

  -- 1. the main admin (a principal, not the office) can set up programmes in a college, and the checklist says so
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  if not public.am_main_admin() then raise exception 'FAIL 1a: am_main_admin() is false for the main admin'; end if;
  if not app.can_set_up() then raise exception 'FAIL 1b: can_set_up() is false for the main admin'; end if;
  insert into public.programme (school_id, code, name, years, semesters) values (sc, 'Q1005', 'QA 1005 Programme', 3, 6) returning id into v_prog;
  if v_prog is null then raise exception 'FAIL 1c: the main admin could not add a programme'; end if;
  insert into public.department (school_id, code, name) values (sc, 'Q1005D', 'QA 1005 Department');
  j := public.golive_checklist();
  if j is null then raise exception 'FAIL 1d: no checklist for the main admin'; end if;
  if (j->'domains'->>'done')::boolean is not false or (j->>'can_set_up')::boolean is not true or (j->>'main_admin')::boolean is not true then
    raise exception 'FAIL 1e: checklist flags wrong: %', j;
  end if;
  if (j->'classes'->>'programmes')::int <> 1 then raise exception 'FAIL 1f: checklist does not count the programme: %', j->'classes'; end if;
  perform public.golive_dismiss(false);
  perform public.golive_dismiss(true);
  -- the service-role checklist is closed to logins
  begin
    perform core.golive_checklist_for(sc);
    raise exception 'FAIL 1g: a login could call core.golive_checklist_for';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- 2. a plain teacher cannot
  perform set_config('request.jwt.claims', json_build_object('sub', ut, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  if app.can_set_up() or public.am_main_admin() then raise exception 'FAIL 2a: a teacher counts as set-up'; end if;
  ok := false;
  begin
    insert into public.programme (school_id, code, name, years, semesters) values (sc, 'Q1005T', 'QA 1005 Teacher', 3, 6);
  exception when insufficient_privilege then ok := true;
  end;
  if not ok then raise exception 'FAIL 2b: a teacher added a programme'; end if;
  if public.golive_checklist() is not null then raise exception 'FAIL 2c: a teacher sees the checklist'; end if;
  reset role;

  -- 3. the domains step turns done once the account has an official domain (service role, as the console does)
  perform set_config('request.jwt.claims', '', true);
  insert into core.official_domain (account_id, domain) values (acc, 'qa1005.example.org') on conflict do nothing;
  j := core.golive_checklist_for(sc);
  if (j->'domains'->>'done')::boolean is not true or (j->'domains'->>'count')::int < 1 then raise exception 'FAIL 3: domains step not done: %', j->'domains'; end if;
end $$;
