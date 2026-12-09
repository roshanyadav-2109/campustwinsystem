-- Self-test for 0902 (campus-limit helpers locked down; foreign-key indexes). Rolled-back dry run; raises on failure.
-- Setup as test-0891: one HR organisation serving two campuses; l is an HR executive limited to campus one, x an unlimited one.
-- hr._limit_emp_ids is closed to signed-in people (it listed every employee of any organisation); the row-rule helpers
-- hr._emp_campus_ok / hr._emp_id_campus_ok / fin._payer_campus_ok ignore campus keys that are not on the caller's own grant, so
-- made-up keys reveal nothing, while the limited executive still sees exactly what 0891 lets them see.
do $t$
declare o uuid := gen_random_uuid(); l uuid := gen_random_uuid(); x uuid := gen_random_uuid();
        s1 bigint; s2 bigint; a1 uuid; a2 uuid; so1 uuid; so2 uuid; d uuid; loc1 bigint; loc2 bigint;
        e1 bigint; e2 bigint; e4 bigint; el bigint; n bigint; v bigint[]; py bigint; po uuid;
begin
  if has_function_privilege('authenticated', 'hr._limit_emp_ids(uuid)', 'EXECUTE') or has_function_privilege('anon', 'hr._limit_emp_ids(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'hr._emp_campus_ok(uuid, bigint, bigint, uuid, bigint, text[])', 'EXECUTE')
     or not has_function_privilege('authenticated', 'fin._payer_campus_ok(uuid, bigint, text[])', 'EXECUTE')
     or has_function_privilege('anon', 'hr._emp_id_campus_ok(uuid, bigint, text[])', 'EXECUTE') then
    raise exception '0902: grants wrong'; end if;
  if to_regclass('core.link_event_source_product') is null or to_regclass('desk.sweep_run_org') is null
     or to_regclass('exam.slippage_flag_academic_year') is null or to_regclass('exam.slippage_flag_section') is null
     or to_regclass('exam.slippage_flag_subject') is null then raise exception '0902: an index is missing'; end if;

  insert into auth.users (id, email, aud, role) values
    (o, 'qa-cl-902-o-' || o || '@example.com', 'authenticated', 'authenticated'),
    (l, 'qa-cl-902-l-' || l || '@example.com', 'authenticated', 'authenticated'),
    (x, 'qa-cl-902-x-' || x || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA Lock One', 'qa-cl-902-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, so1;
  insert into public.school (name, slug, is_sample) values ('QA Lock Two', 'qa-cl-902-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, so2;
  a1 := core.account_of_org(so1); a2 := core.account_of_org(so2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  d := desk.signup_organisation('QA Central 902', 'school', 'qa-cl-902-o-' || o || '@example.com');
  perform core.account_move_org(d, a1, 'qa@example.com');
  insert into core.subscription (org_id, product_code, status, trial_ends_at) values (d, 'hr', 'trial', now() + interval '10 days');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values
    (a1, s1, 'hr', d, true), (a1, s2, 'hr', d, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  insert into hr.location (org_id, name, campus_id) values (d, 'QA Loc One', s1) returning id into loc1;
  insert into hr.location (org_id, name, campus_id) values (d, 'QA Loc Two', s2) returning id into loc2;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining, location_id) values
    (d, 'QA1', 'QA One', 'permanent', 'teaching', current_date - 30, loc1) returning id into e1;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining, location_id) values
    (d, 'QA2', 'QA Two', 'permanent', 'teaching', current_date - 30, loc2) returning id into e2;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining) values
    (d, 'QA4', 'QA Linked Two', 'permanent', 'teaching', current_date - 30) returning id into e4;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining, user_id, location_id) values
    (d, 'QAL', 'QA Limited Self', 'permanent', 'teaching', current_date - 30, l, loc1) returning id into el;
  insert into public.staff (school_id, full_name, role) values (s2, 'QA Staff 902', 'subject_teacher') returning id into n;
  insert into core.link_staff (account_id, school_id, staff_id, hr_org, employee_id, employee_code, matched_by) values (a1, s2, n, d, e4, 'QA4', 'office');
  insert into hr.role_grant (org_id, user_id, role, campuses) values (d, l, 'hr_exec', array[s1]), (d, l, 'payroll', array[s1]), (d, x, 'hr_exec', '{}');

  -- unlimited executive, made-up keys: nothing found through location or staff link
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if hr._emp_campus_ok(d, e2, loc2, null, null, array[d::text || ':' || s2]) then raise exception '0902: made-up key found a location campus'; end if;
  if hr._emp_id_campus_ok(d, e4, array[d::text || ':' || s2]) then raise exception '0902: made-up key found a staff link campus'; end if;
  execute 'set local role authenticated';
  select count(*) into n from hr.employee where org_id = d;
  execute 'reset role';
  if n <> 4 then raise exception '0902: unlimited executive sees % of 4', n; end if;

  -- limited executive: their campus counts, another campus key does not
  perform set_config('request.jwt.claims', json_build_object('sub', l, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not hr._emp_campus_ok(d, e1, loc1, null, null, hr._campus_keys()) then raise exception '0902: own campus not counted'; end if;
  if hr._emp_campus_ok(d, e2, loc2, null, null, array[d::text || ':' || s2]) then raise exception '0902: limited person widened with a made-up key'; end if;
  if hr._emp_id_campus_ok(d, e4, array[d::text || ':' || s2]) then raise exception '0902: limited person found a staff link with a made-up key'; end if;
  execute 'set local role authenticated';
  select array_agg(id order by id) into v from hr.employee where org_id = d;
  begin
    perform hr._limit_emp_ids(d);
    raise exception '0902: signed-in person ran _limit_emp_ids';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if v is distinct from (select array_agg(z order by z) from unnest(array[e1, el]) z) then
    raise exception '0902: limited executive sees % (want %, own %)', v, e1, el; end if;
  select array_agg(distinct p.employee_id) into v from hr.pay_people(d) p;
  if coalesce(v, '{}') && array[e2, e4] then raise exception '0902: pay list shows the other campus'; end if;

  -- Finance: a payer of some campus, asked about with a made-up key by someone with no grant there
  select p.id, p.org_id, p.campus_school_id into py, po, n from fin.payer p where p.campus_school_id is not null limit 1;
  if py is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    if fin._payer_campus_ok(po, py, array[po::text || ':' || n]) then raise exception '0902: made-up key found a payer campus'; end if;
  else
    raise notice '0902: no payer with a campus here; the Finance helper was checked for grants only';
  end if;
  raise notice '0902 ok';
end $t$;
