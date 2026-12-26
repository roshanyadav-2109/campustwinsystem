-- Self-test for 1097 (staff policies). Rolled back by the runner; raises on failure.
do $$
declare h uuid := gen_random_uuid(); e uuid := gen_random_uuid(); n uuid := gen_random_uuid(); x uuid := gen_random_uuid();
  o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); ee bigint; p bigint; j jsonb;
  claim jsonb := jsonb_build_object('role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')));
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'u' || left(u::text, 8) || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[h, e, n, x]) u;
  insert into core.organisation (id, name) values (o, 'Sample - 1097'), (o2, 'Sample - 1097 other');
  insert into core.subscription (org_id, product_code, status, trial_ends_at) values (o, 'hr', 'trial', now() + interval '10 days'), (o2, 'hr', 'trial', now() + interval '10 days');
  insert into core.membership (org_id, user_id, role, status) values (o, h, 'owner', 'active'), (o2, x, 'owner', 'active');
  insert into hr.role_grant (org_id, user_id, role) values (o, h, 'hr_head'), (o2, x, 'hr_head') on conflict do nothing;
  insert into hr.employee (org_id, code, full_name, user_id, staff_category) values (o, 'E1', 'Sample Teacher', e, 'teaching') returning id into ee;
  insert into hr.employee (org_id, code, full_name, user_id, staff_category) values (o, 'N1', 'Sample Clerk', n, 'admin');

  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', h))::text, true);
  p := hr.save_staff_policy(o, null, 'Code of conduct', 'First text', null, 'teaching');
  begin perform hr.save_staff_policy(o, null, 'Bad link', null, 'javascript:alert(1)', null); raise exception 'FAIL bad link';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- a draft is HR's alone
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', e))::text, true);
  execute 'set local role authenticated';
  assert (select count(*) from hr.staff_policy) = 0, 'a draft is visible';
  execute 'reset role';
  begin perform hr.ack_staff_policy(p, 1); raise exception 'FAIL confirmed a draft';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.set_staff_policy(p, 'published'); raise exception 'FAIL teacher published';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.policy_progress(o); raise exception 'FAIL teacher saw progress';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', h))::text, true);
  perform hr.set_staff_policy(p, 'published');
  assert exists (select 1 from hr.notification where org_id = o and user_id = e and kind = 'policy'), 'teacher not told';
  assert not exists (select 1 from hr.notification where org_id = o and user_id = n and kind = 'policy'), 'wrong category told';

  -- not for the clerk
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', n))::text, true);
  execute 'set local role authenticated';
  assert (select count(*) from hr.staff_policy) = 0, 'clerk reads a teaching policy';
  execute 'reset role';
  begin perform hr.ack_staff_policy(p, 1); raise exception 'FAIL clerk confirmed';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', e))::text, true);
  execute 'set local role authenticated';
  assert (select count(*) from hr.staff_policy) = 1, 'teacher cannot read';
  execute 'reset role';
  perform hr.ack_staff_policy(p, 1);
  assert (select count(*) from hr.staff_policy_ack where policy_id = p and employee_id = ee) = 1, 'not recorded';

  -- a changed text is read again
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', h))::text, true);
  j := hr.policy_progress(o);
  assert (j -> 0 ->> 'total')::int = 1 and (j -> 0 ->> 'read')::int = 1, 'progress wrong ' || j;
  perform hr.save_staff_policy(o, p, 'Code of conduct', 'Second text', null, 'teaching');
  assert (hr.policy_progress(o) -> 0 ->> 'read')::int = 0, 'new version counted as read';
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', e))::text, true);
  begin perform hr.ack_staff_policy(p, 1); raise exception 'FAIL old version confirmed';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform hr.ack_staff_policy(p, 2);

  -- another institution
  perform set_config('request.jwt.claims', (claim || jsonb_build_object('sub', x))::text, true);
  execute 'set local role authenticated';
  assert (select count(*) from hr.staff_policy) = 0 and (select count(*) from hr.staff_policy_ack) = 0, 'other institution reads';
  execute 'reset role';
  begin perform hr.set_staff_policy(p, 'withdrawn'); raise exception 'FAIL other institution withdrew';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.save_staff_policy(o2, p, 'Taken', 'x', null, null); raise exception 'FAIL other institution edited';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  assert not has_table_privilege('authenticated', 'hr.staff_policy_ack', 'insert'), 'open to direct writes';
end $$;
