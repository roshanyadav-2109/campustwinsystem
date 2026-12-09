-- Eternity HR self-test. Acts as three real logins (an HR admin, an employee,
-- and the admin of another organisation) inside one transaction that always
-- ends with an exception, so nothing is kept. Success: 'HR_TEST_PASSED'.
-- Run: SUPABASE_REF=<ref> SUPABASE_ACCESS_TOKEN=<token> node scripts/apply-sql.mjs scripts/test-hr.sql
do $$
declare
  ua uuid; ub uuid; uc uuid; eb text;
  o1 uuid; o2 uuid; o3 uuid;
  d1 bigint; d2 bigint; ea bigint; e2 bigint; cl bigint; sl bigint; r1 bigint; r2 bigint;
  n int; v numeric; t timestamptz;
  -- leave dates: a Monday 10 to 16 days ahead, so a 3-day request never spans the weekly off (it used to depend on today's weekday)
  d0 date := hr.today() + 10 + ((8 - extract(isodow from hr.today() + 10)::int) % 7);
begin
  -- its own three logins (the oldest real logins may hold campus-limited HR roles elsewhere, 0890+, that change the answers)
  ua := gen_random_uuid(); ub := gen_random_uuid(); uc := gen_random_uuid(); eb := 'qa-hr-' || left(ub::text, 8) || '@example.com';
  insert into auth.users (id, email, instance_id, aud, role) values
    (ua, 'qa-hr-' || left(ua::text, 8) || '@example.com', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ub, eb, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uc, 'qa-hr-' || left(uc::text, 8) || '@example.com', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');

  -- organisations: o1 and o2 have HR, o3 does not
  insert into core.organisation (name, kind) values ('HR Test One', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('HR Test Two', 'business') returning id into o2;
  insert into core.organisation (name, kind) values ('HR Test Three', 'business') returning id into o3;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, uc, 'owner'), (o3, uc, 'owner');
  -- 0274/0275: HR sign-up gives the owner the HR Head role; records are kept by HR Head / HR Exec, not by membership alone
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head'), (o2, uc, 'hr_head');
  insert into hr.department (org_id, name) values (o2, 'Other Org Dept') returning id into d2;

  -- ------------------------------------------------------------ as A (owner of o1)
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  if not hr.is_admin(o1) then raise exception 'FAIL 1: owner is not HR admin'; end if;
  perform hr.seed_defaults(o1);
  select count(*) into n from hr.leave_type where org_id = o1;
  if n <> 4 then raise exception 'FAIL 1: % default leave types', n; end if;
  select id into cl from hr.leave_type where org_id = o1 and code = 'CL';
  select id into sl from hr.leave_type where org_id = o1 and code = 'SL';

  insert into hr.department (org_id, name) values (o1, 'Administration') returning id into d1;
  insert into hr.employee (org_id, code, full_name, user_id, department_id) values (o1, 'E1', 'Admin Person', ua, d1) returning id into ea;
  insert into hr.employee (org_id, code, full_name, email, department_id, manager_id)
    values (o1, 'E2', 'Staff Person', upper(eb), d1, ea) returning id into e2;
  select count(*) into n from hr.employee where id = e2 and user_id = ub and email = lower(eb);
  if n <> 1 then raise exception 'FAIL 2: employee not linked to login by email'; end if;

  -- 3. composite keys stop a department of another organisation
  begin
    insert into hr.employee (org_id, code, full_name, department_id) values (o1, 'E9', 'Wrong Dept', d2);
    raise exception 'FAIL 3: department of another organisation accepted';
  exception when foreign_key_violation then null;
  end;

  select hr.allocate_year(o1, extract(year from d0)::int) into n;
  if n <> 6 then raise exception 'FAIL 4: % allocations, expected 6', n; end if;
  select hr.allocate_year(o1, extract(year from d0)::int) into n;
  if n <> 0 then raise exception 'FAIL 4: allocation ran twice (% rows)', n; end if;
  reset role;

  -- ------------------------------------------------------------ as B (employee of o1)
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;

  if hr.is_admin(o1) then raise exception 'FAIL 5: employee is HR admin'; end if;
  -- (the same login may administer other organisations, so count within o1 only)
  select count(*) into n from hr.employee where org_id = o1;
  if n <> 1 then raise exception 'FAIL 5: employee sees % employee rows', n; end if;
  select count(*) into n from (select hr.my_orgs()) x where x.my_orgs = o1;
  if n <> 1 then raise exception 'FAIL 5: employee cannot open their HR organisation'; end if;

  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
    values (o1, e2, cl, d0, d0 + 2, 'Family function') returning id, days into r1, v;
  if v <> 3 then raise exception 'FAIL 6: leave days %', v; end if;

  begin
    insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
      values (o1, e2, sl, d0 + 2, d0 + 3, 'Overlap');
    raise exception 'FAIL 7: overlapping leave accepted';
  exception when raise_exception then
    if sqlerrm not like '%overlap%' then raise; end if;
  end;

  begin
    insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
      values (o1, ea, cl, d0 + 10, d0 + 10, 'For my manager');
    raise exception 'FAIL 8: employee applied leave for someone else';
  exception when insufficient_privilege then null;
  end;

  begin
    perform hr.decide_leave(r1, true, null);
    raise exception 'FAIL 9: employee decided a request';
  exception when raise_exception then
    if sqlerrm not like '%cannot decide%' then raise; end if;
  end;

  begin
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind) values (o1, e2, cl, 2030, 50, 'adjustment');
    raise exception 'FAIL 10: employee added leave to their own balance';
  exception when insufficient_privilege then null;
    -- 0282a: refused by the no-self-write guard (HR people other than the employee keep the balance)
    when raise_exception then if sqlerrm not like 'You cannot change your own attendance or leave balance%' then raise; end if;
  end;

  perform hr.check_in(o1);
  select check_in into t from hr.attendance where employee_id = e2 and day = hr.today();
  perform hr.check_in(o1);
  select count(*) into n from hr.attendance where employee_id = e2 and day = hr.today() and check_in = t;
  if n <> 1 then raise exception 'FAIL 11: second check-in changed the first time'; end if;
  perform hr.check_out(o1);
  select count(*) into n from hr.attendance where employee_id = e2 and check_out is not null;
  if n <> 1 then raise exception 'FAIL 11: check-out not recorded'; end if;

  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
    values (o1, e2, sl, d0 + 20, d0 + 39, 'Long sick leave') returning id into r2;
  reset role;

  -- ------------------------------------------------------------ as A again: decisions
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  perform hr.decide_leave(r1, true, 'Enjoy');
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = cl;
  if v <> 9 then raise exception 'FAIL 12: CL balance after approval is %', v; end if;

  begin
    perform hr.decide_leave(r2, true, null);
    raise exception 'FAIL 13: approved more sick leave than the balance';
  exception when raise_exception then
    if sqlerrm not like 'Not enough%' then raise; end if;
  end;
  perform hr.decide_leave(r2, false, 'Please apply in parts');
  begin
    perform hr.decide_leave(r2, true, null);
    raise exception 'FAIL 13: a decided request was decided again';
  exception when raise_exception then
    if sqlerrm not like '%already been decided%' then raise; end if;
  end;
  reset role;

  -- B cancels the approved future leave; the days come back
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.cancel_leave(r1);
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = cl;
  if v <> 12 then raise exception 'FAIL 14: CL balance after cancelling is %', v; end if;
  begin
    update hr.leave_request set status = 'approved' where id = r2;
    raise exception 'FAIL 15: employee changed a request directly';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- ------------------------------------------------------------ as C (admin of another organisation)
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.employee where org_id = o1;
  if n <> 0 then raise exception 'FAIL 16: other organisation sees % employees', n; end if;
  select count(*) into n from hr.leave_request where org_id = o1;
  if n <> 0 then raise exception 'FAIL 16: other organisation sees leave requests'; end if;
  begin
    insert into hr.employee (org_id, code, full_name) values (o1, 'X1', 'Intruder');
    raise exception 'FAIL 17: other organisation added an employee';
  exception when insufficient_privilege then null;
  end;
  begin
    perform hr.decide_leave(r2, true, null);
    raise exception 'FAIL 17: other organisation decided leave';
  exception when raise_exception then
    if sqlerrm not like '%cannot decide%' then raise; end if;
  end;
  if hr.is_admin(o3) then raise exception 'FAIL 18: HR admin without an HR subscription'; end if;
  reset role;

  -- ------------------------------------------------------------ the public
  begin
    set local role anon;
    perform 1 from hr.employee limit 1;
    raise exception 'FAIL 19: anon can read HR';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- 20. the ledger refuses edits but an organisation can still be removed
  begin
    update hr.leave_ledger set days = 99 where employee_id = e2;
    raise exception 'FAIL 20: ledger row edited';
  exception when raise_exception then
    if sqlerrm not like '%cannot be changed%' then raise; end if;
  end;
  delete from core.organisation where id = o1;
  select count(*) into n from hr.leave_ledger where org_id = o1;
  if n <> 0 then raise exception 'FAIL 20: ledger left after organisation removed'; end if;

  -- 21. a platform owner administers HR in every organisation that has HR, and only those
  declare o4 uuid; ec text;
  begin
    insert into core.organisation (name, kind) values ('HR Test Four', 'business') returning id into o4;
    insert into core.subscription (org_id, product_code, status) values (o4, 'hr', 'active');
    select email into ec from auth.users where id = uc;
    insert into public.platform_owner (email) values (lower(ec)) on conflict do nothing;
    perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
    set local role authenticated;
    if not hr.is_admin(o4) then raise exception 'FAIL 21: platform owner is not admin of an HR organisation'; end if;
    if hr.is_admin(o3) then raise exception 'FAIL 21: platform owner is admin where there is no HR'; end if;
    select count(*) into n from (select hr.my_orgs()) x where x.my_orgs = o4;
    if n <> 1 then raise exception 'FAIL 21: platform owner cannot open the HR organisation'; end if;
    reset role;
  end;

  raise exception 'HR_TEST_PASSED';
end $$;
