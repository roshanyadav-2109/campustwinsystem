-- Self-test for 1096 (probation review). Rolled back by the runner; raises on failure.
do $$
declare h uuid := gen_random_uuid(); e uuid := gen_random_uuid(); m uuid := gen_random_uuid(); x uuid := gen_random_uuid(); z uuid := gen_random_uuid();
  o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); em bigint; ee bigint; e2 bigint; eh bigint; j jsonb;
  claim jsonb := jsonb_build_object('role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')));
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'u' || left(u::text, 8) || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[h, e, m, x, z]) u;
  insert into core.organisation (id, name) values (o, 'Sample - 1096'), (o2, 'Sample - 1096 other');
  insert into core.subscription (org_id, product_code, status, trial_ends_at) values (o, 'hr', 'trial', now() + interval '10 days'), (o2, 'hr', 'trial', now() + interval '10 days');
  insert into core.membership (org_id, user_id, role, status) values (o, h, 'owner', 'active'), (o2, x, 'owner', 'active');
  insert into hr.role_grant (org_id, user_id, role) values (o, h, 'hr_head'), (o2, x, 'hr_head') on conflict do nothing;
  insert into hr.employee (org_id, code, full_name, user_id, employment_type, probation_end) values (o, 'H1', 'Sample HR', h, 'probation', current_date + 10) returning id into eh;
  insert into hr.employee (org_id, code, full_name, user_id) values (o, 'M1', 'Sample Head', m) returning id into em;
  insert into hr.employee (org_id, code, full_name, user_id, manager_id, employment_type, probation_end)
    values (o, 'E1', 'Sample Teacher', e, em, 'probation', current_date + 20) returning id into ee;
  insert into hr.employee (org_id, code, full_name, user_id) values (o, 'Z1', 'Sample Colleague', z) returning id into e2;

  -- only the head recommends
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', z))::text, true);
  begin perform hr.recommend_probation(ee, 'confirm', null, null); raise exception 'FAIL a colleague recommended';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  assert jsonb_array_length(hr.probation_list(o) -> 'due') = 0, 'a colleague sees people on probation';
  begin perform hr.decide_probation(ee, 'confirmed', current_date, null, null); raise exception 'FAIL a colleague decided';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', m))::text, true);
  j := hr.probation_list(o);
  assert jsonb_array_length(j -> 'due') = 1 and (j -> 'due' -> 0 ->> 'employee_id')::bigint = ee, 'head list wrong ' || j;
  begin perform hr.recommend_probation(ee, 'extend', 3, ''); raise exception 'FAIL extend without reason';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform hr.recommend_probation(ee, 'extend', 3, 'Needs more time');
  begin perform hr.decide_probation(ee, 'confirmed', current_date, null, null); raise exception 'FAIL head decided';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  execute 'set local role authenticated';
  assert (select count(*) from hr.probation_review) = 1, 'head cannot see own recommendation';
  execute 'reset role';

  -- the person sees nothing
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', e))::text, true);
  execute 'set local role authenticated';
  assert (select count(*) from hr.probation_review) = 0, 'the person reads the recommendation';
  execute 'reset role';
  assert jsonb_array_length(hr.probation_list(o) -> 'due') = 0, 'the person sees the list';

  -- HR decides, but not their own
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', h))::text, true);
  j := hr.probation_list(o);
  assert not exists (select 1 from jsonb_array_elements(j -> 'due') d where (d ->> 'employee_id')::bigint = eh), 'HR sees own row';
  begin perform hr.decide_probation(eh, 'confirmed', current_date, null, null); raise exception 'FAIL own probation decided';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform hr.decide_probation(ee, 'extended', null, current_date + 110, 'Three more months');
  assert (select probation_end from hr.employee where id = ee) = current_date + 110, 'not extended';
  assert exists (select 1 from hr.service_event where employee_id = ee and kind = 'probation_extended'), 'no service entry';
  assert (select decision from hr.probation_review where employee_id = ee and probation_end = current_date + 20) = 'extended', 'decision not kept';
  perform hr.decide_probation(ee, 'confirmed', current_date, null, null);
  assert (select confirmation_date from hr.employee where id = ee) = current_date, 'not confirmed';

  -- another institution
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', x))::text, true);
  begin perform hr.probation_list(o); raise exception 'FAIL other institution read the list';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.decide_probation(eh, 'confirmed', current_date, null, null); raise exception 'FAIL other institution decided';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  execute 'set local role authenticated';
  assert (select count(*) from hr.probation_review) = 0, 'other institution reads reviews';
  execute 'reset role';
  assert not has_table_privilege('authenticated', 'hr.probation_review', 'insert'), 'open to direct writes';
  perform set_config('request.jwt.claims', '', true);
  perform hr.notify_scan();
end $$;
