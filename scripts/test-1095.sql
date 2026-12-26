-- Self-test for 1095 (appraisal forms). Rolled back by the runner; raises on failure.
do $$
declare h uuid := gen_random_uuid(); e uuid := gen_random_uuid(); m uuid := gen_random_uuid(); x uuid := gen_random_uuid();
  o uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); eh bigint; em bigint; ee bigint; f bigint; c bigint; g bigint; n int;
begin
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'u' || left(u::text, 8) || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[h, e, m, x]) u;
  insert into core.organisation (id, name) values (o, 'Sample - 1095'), (o2, 'Sample - 1095 other');
  insert into core.subscription (org_id, product_code, status, trial_ends_at) values (o, 'hr', 'trial', now() + interval '10 days'), (o2, 'hr', 'trial', now() + interval '10 days');
  insert into core.membership (org_id, user_id, role, status) values (o, h, 'owner', 'active'), (o2, x, 'owner', 'active');
  insert into hr.role_grant (org_id, user_id, role) values (o, h, 'hr_head'), (o2, x, 'hr_head') on conflict do nothing;
  insert into hr.employee (org_id, code, full_name, user_id) values (o, 'H1', 'Sample HR', h) returning id into eh;
  insert into hr.employee (org_id, code, full_name, user_id) values (o, 'M1', 'Sample Head', m) returning id into em;
  insert into hr.employee (org_id, code, full_name, user_id, manager_id) values (o, 'E1', 'Sample Teacher', e, em) returning id into ee;

  perform set_config('request.jwt.claims', jsonb_build_object('sub', h, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  f := hr.save_appraisal_form(o, null, 'Teaching', '[{"title":"Teaching","weight":60},{"title":"Research","weight":40}]');
  begin perform hr.save_appraisal_form(o, null, 'Too much', '[{"title":"A","weight":60},{"title":"B","weight":60}]'); raise exception 'FAIL weights over 100';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into hr.review_cycle (org_id, name, period_start, period_end, form_id) values (o, 'Cycle', current_date - 300, current_date, f) returning id into c;
  perform hr.start_cycle_reviews(c);
  select count(*) into n from hr.goal where cycle_id = c and employee_id = ee;
  assert n = 2, 'form items not copied: ' || n;
  select id into g from hr.goal where cycle_id = c and employee_id = ee order by id limit 1;

  -- the person cannot remove or change a standard item, but can score it
  perform set_config('request.jwt.claims', jsonb_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  begin perform hr.delete_goal(g); raise exception 'FAIL person removed a standard item';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.save_goal(c, ee, g, 'Mine now', null, null, 10); raise exception 'FAIL person changed a standard item';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.save_appraisal_form(o, null, 'By a teacher', '[{"title":"A","weight":10}]'); raise exception 'FAIL teacher made a form';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  execute 'set local role authenticated';
  assert (select count(*) from hr.appraisal_form) = 0, 'a teacher can read forms';
  assert (select count(*) from hr.goal where cycle_id = c) = 2, 'a teacher cannot see own items';
  execute 'reset role';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', h, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  perform hr.set_cycle_stage(c, 'self');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', e, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  perform hr.save_self_review(c, jsonb_build_object(g::text, jsonb_build_object('score', 4, 'comment', 'ok')), 4, 'done', true);
  assert (select self_score from hr.goal where id = g) = 4, 'self score not saved';

  -- another institution
  perform set_config('request.jwt.claims', jsonb_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
  begin perform hr.save_appraisal_form(o, f, 'Taken', '[{"title":"A","weight":10}]'); raise exception 'FAIL other institution edited the form';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into hr.review_cycle (org_id, name, period_start, period_end, form_id) values (o2, 'Theirs', current_date - 300, current_date, f); raise exception 'FAIL borrowed a form';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  execute 'set local role authenticated';
  assert (select count(*) from hr.appraisal_form) = 0, 'another institution reads the form';
  execute 'reset role';
  assert not has_table_privilege('authenticated', 'hr.appraisal_form', 'insert'), 'forms open to direct writes';
end $$;
