-- Self-test for 0891 (campus-limited roles, HR). Rolled-back dry run; raises on failure.
-- One organisation (HR + Desk) serving two campuses of one account. An HR executive limited to campus one sees that campus's
-- employee (by location and by staff link), their own record, and not the other campus or the unplaced one; an unlimited
-- executive sees all; the payroll list function filters the same way; ticking every campus clears the limit; a limited HR head
-- cannot give wider access; campuses must be ones the organisation serves; nobody on live is limited.
do $t$
declare o uuid := gen_random_uuid(); l uuid := gen_random_uuid(); x uuid := gen_random_uuid();
        s1 bigint; s2 bigint; s3 bigint; a1 uuid; a2 uuid; so1 uuid; so2 uuid; d uuid; loc1 bigint; loc2 bigint;
        e1 bigint; e2 bigint; e3 bigint; e4 bigint; el bigint; n int; v bigint[]; j jsonb;
begin
  if exists (select 1 from hr.role_grant where cardinality(campuses) > 0 and granted_at < now() - interval '1 minute')
     or exists (select 1 from fin.role_grant where cardinality(campuses) > 0 and granted_at < now() - interval '1 minute')
     or exists (select 1 from desk.role_grant where cardinality(campuses) > 0 and granted_at < now() - interval '1 minute') then
    raise exception '0891: existing grants came out limited'; end if;
  if has_function_privilege('authenticated', 'core.org_served_campuses(uuid, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'hr._pay_people_all(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'hr.pay_people(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'hr.set_role_campuses(uuid, uuid, text, bigint[])', 'EXECUTE') then
    raise exception '0891: grants wrong'; end if;

  insert into auth.users (id, email, aud, role) values
    (o, 'qa-cl-891-o-' || o || '@example.com', 'authenticated', 'authenticated'),
    (l, 'qa-cl-891-l-' || l || '@example.com', 'authenticated', 'authenticated'),
    (x, 'qa-cl-891-x-' || x || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA Limit One', 'qa-cl-891-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, so1;
  insert into public.school (name, slug, is_sample) values ('QA Limit Two', 'qa-cl-891-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, so2;
  insert into public.school (name, slug, is_sample) values ('QA Limit Elsewhere', 'qa-cl-891-' || substr(md5(random()::text), 1, 8), true) returning id into s3;
  a1 := core.account_of_org(so1); a2 := core.account_of_org(so2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  d := desk.signup_organisation('QA Central 891', 'school', 'qa-cl-891-o-' || o || '@example.com');
  perform core.account_move_org(d, a1, 'qa@example.com');
  insert into core.subscription (org_id, product_code, status, trial_ends_at) values (d, 'hr', 'trial', now() + interval '10 days');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values
    (a1, s1, 'hr', d, true), (a1, s2, 'hr', d, true), (a1, s1, 'desk', d, true), (a1, s2, 'desk', d, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  v := core.org_served_campuses(d, 'hr');
  if not (v @> array[s1, s2] and cardinality(v) = 2) then raise exception '0891: served campuses wrong: %', v; end if;

  insert into hr.location (org_id, name, campus_id) values (d, 'QA Loc One', s1) returning id into loc1;
  insert into hr.location (org_id, name, campus_id) values (d, 'QA Loc Two', s2) returning id into loc2;
  begin
    update hr.location set campus_id = s3 where id = loc1;
    raise exception '0891: location took a campus the organisation does not serve';
  exception when raise_exception then
    if sqlerrm like '0891:%' then raise; end if;
  end;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining, location_id) values
    (d, 'QA1', 'QA One', 'permanent', 'teaching', current_date - 30, loc1) returning id into e1;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining, location_id) values
    (d, 'QA2', 'QA Two', 'permanent', 'teaching', current_date - 30, loc2) returning id into e2;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining) values
    (d, 'QA3', 'QA Unplaced', 'permanent', 'teaching', current_date - 30) returning id into e3;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining) values
    (d, 'QA4', 'QA Linked', 'permanent', 'teaching', current_date - 30) returning id into e4;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining, user_id, location_id) values
    (d, 'QAL', 'QA Limited Self', 'permanent', 'teaching', current_date - 30, l, loc2) returning id into el;
  insert into core.link_staff (account_id, school_id, staff_id, hr_org, employee_id, employee_code, matched_by)
  select a1, s1, st.id, d, e4, 'QA4', 'office' from public.staff st where st.school_id = s1 limit 1;
  if not found then
    insert into public.staff (school_id, full_name, role) values (s1, 'QA Staff 891', 'subject_teacher') returning id into n;
    insert into core.link_staff (account_id, school_id, staff_id, hr_org, employee_id, employee_code, matched_by) values (a1, s1, n, d, e4, 'QA4', 'office');
  end if;

  insert into hr.role_grant (org_id, user_id, role, campuses) values (d, l, 'hr_exec', array[s1]), (d, l, 'payroll', array[s1]), (d, x, 'hr_exec', '{}');
  insert into desk.role_grant (org_id, user_id, role, campuses) values (d, l, 'agent', array[s2]);

  -- limited executive
  perform set_config('request.jwt.claims', json_build_object('sub', l, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if hr.campus_limit(d) is distinct from array[s1] then raise exception '0891: limit wrong: %', hr.campus_limit(d); end if;
  if desk.campus_limit(d) is distinct from array[s2] then raise exception '0891: desk limit wrong'; end if;
  if not (d = any (hr._campus_limited())) or not ((d::text || ':' || s1) = any (hr._campus_keys())) then raise exception '0891: limited set wrong'; end if;
  execute 'set local role authenticated';
  select array_agg(id order by id) into v from hr.employee where org_id = d;
  execute 'reset role';
  if v is distinct from (select array_agg(z order by z) from unnest(array[e1, e4, el]) z) then
    raise exception '0891: limited executive sees % (want %, %, own %)', v, e1, e4, el; end if;
  select array_agg(distinct p.employee_id) into v from hr.pay_people(d) p;
  if coalesce(v, '{}') && array[e2, e3] then raise exception '0891: pay list shows other campuses'; end if;
  if hr.role_campus_info(d) is null or jsonb_array_length(hr.role_campus_info(d) -> 'campuses') <> 2 then raise exception '0891: info wrong for an executive'; end if;
  begin
    perform hr.set_role_campuses(d, x, 'hr_exec', array[s1]);
    raise exception '0891: executive limited someone';
  exception when raise_exception then
    if sqlerrm like '0891:%' then raise; end if;
  end;

  -- unlimited executive
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if hr.campus_limit(d) is not null or cardinality(hr._campus_limited()) <> 0 then raise exception '0891: unlimited person limited'; end if;
  execute 'set local role authenticated';
  select count(*) into n from hr.employee where org_id = d;
  execute 'reset role';
  if n <> 5 then raise exception '0891: unlimited executive sees % of 5', n; end if;

  -- the owner: every campus ticked = no limit; one campus = that one; strange campus refused
  perform set_config('request.jwt.claims', json_build_object('sub', o, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform hr.set_role_campuses(d, l, 'hr_exec', array[s1, s2]);
  if (select campuses from hr.role_grant where org_id = d and user_id = l and role = 'hr_exec') <> '{}' then raise exception '0891: all campuses not stored as no limit'; end if;
  perform hr.set_role_campuses(d, l, 'hr_exec', array[s2]);
  begin
    perform hr.set_role_campuses(d, l, 'hr_exec', array[s3]);
    raise exception '0891: strange campus taken';
  exception when raise_exception then
    if sqlerrm like '0891:%' then raise; end if;
  end;
  j := desk.role_campus_info(d);
  if j is null or jsonb_array_length(j -> 'grants') < 1 then raise exception '0891: desk info wrong for owner'; end if;

  delete from hr.role_grant where org_id = d and user_id = l and role = 'payroll';
  -- a limited HR head cannot give wider access
  insert into hr.role_grant (org_id, user_id, role, campuses) values (d, l, 'hr_head', array[s2]);
  perform set_config('request.jwt.claims', json_build_object('sub', l, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  insert into hr.role_grant (org_id, user_id, role) values (d, x, 'payroll');
  if (select campuses from hr.role_grant where org_id = d and user_id = x and role = 'payroll') is distinct from array[s2] then
    raise exception '0891: grant from a limited head was not limited'; end if;
  begin
    perform hr.set_role_campuses(d, x, 'payroll', array[s1]);
    raise exception '0891: limited head widened access';
  exception when raise_exception then
    if sqlerrm like '0891:%' then raise; end if;
  end;
  raise notice '0891 ok';
end $t$;
