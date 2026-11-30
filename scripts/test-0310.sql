-- Self-test for migration 0310: calendar feeds and directory sync. Run via scripts/dry-run.py (rolls back); also cleans up after itself.
do $$
declare
  o uuid; ua uuid; boss bigint; e1 bigint; e2 bigint; lt bigint; cal bigint; t1 text; t2 text; t3 text; r jsonb; j jsonb; run bigint; v_n int;
begin
  select id into ua from auth.users order by created_at limit 1;
  insert into core.organisation (name, kind) values ('Sample - Calendar and directory', 'business') returning id into o;
  insert into core.subscription (org_id, product_code, status) values (o, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o, ua, 'owner');
  insert into hr.settings (org_id, brand_name, default_state) values (o, 'Sample Cal', 'Karnataka');
  insert into hr.employee (org_id, code, full_name, email, user_id, date_of_joining) values (o, 'B1', 'Boss One', 'boss@x.test', ua, '2020-01-01') returning id into boss;
  insert into hr.employee (org_id, code, full_name, email, manager_id, date_of_joining) values (o, 'E1', 'Asha K', 'a@x.test', boss, '2021-01-01') returning id into e1;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o, 'E2', 'Ravi P', 'r@x.test', '2021-01-01') returning id into e2;
  insert into hr.leave_type (org_id, code, name, annual_quota) values (o, 'CASUALX', 'Casual Secret', 12) returning id into lt;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, days, reason)
    values (o, e1, lt, current_date + 3, current_date + 4, 2, 'x'), (o, e2, lt, current_date + 3, current_date + 3, 1, 'x');
  update hr.leave_request set status = 'approved' where org_id = o;
  select id into cal from hr.holiday_calendar where org_id = o and is_default;
  if cal is null then insert into hr.holiday_calendar (org_id, name, is_default) values (o, 'Default', true) returning id into cal; end if;
  insert into hr.holiday (org_id, day, name, calendar_id) values (o, current_date + 10, 'Test Day', cal);

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);

  r := hr.feed_create(o, 'me'); t1 := r ->> 'token';
  if t1 !~ '^[0-9a-f]{48}$' then raise exception 'FAIL token shape %', t1; end if;
  if exists (select 1 from hr.calendar_feed where token_hash = t1) then raise exception 'FAIL token stored in clear'; end if;
  j := hr.feed_data(t1);
  if j is null or j ->> 'kind' <> 'me' then raise exception 'FAIL me feed %', j; end if;
  if not exists (select 1 from jsonb_array_elements(j -> 'events') x where x ->> 'summary' = 'Holiday: Test Day') then raise exception 'FAIL holiday missing %', j; end if;

  begin perform hr.feed_create(o, 'team', null, true); raise exception 'FAIL all-team allowed'; exception when insufficient_privilege then null; end;
  insert into hr.role_grant (org_id, user_id, role) values (o, ua, 'hr_head');
  perform hr.calendar_setting_set(o, true);
  r := hr.feed_create(o, 'team'); t2 := r ->> 'token';
  j := hr.feed_data(t2);
  if not exists (select 1 from jsonb_array_elements(j -> 'events') x where x ->> 'summary' = 'Asha K - Casual Secret') then raise exception 'FAIL team leave with type %', j; end if;
  if j::text like '%Ravi P%' then raise exception 'FAIL team feed shows someone outside the team'; end if;
  perform hr.calendar_setting_set(o, false);
  j := hr.feed_data(t2);
  if j::text like '%Casual Secret%' or not exists (select 1 from jsonb_array_elements(j -> 'events') x where x ->> 'summary' = 'Asha K - on leave') then raise exception 'FAIL privacy switch %', j; end if;


  r := hr.feed_create(o, 'holidays', cal); t3 := r ->> 'token';
  j := hr.feed_data(t3);
  if jsonb_array_length(j -> 'events') <> 1 then raise exception 'FAIL holidays feed %', j; end if;
  begin perform hr.feed_create(o, 'holidays', 999999999); raise exception 'FAIL foreign calendar'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  r := hr.feed_create(o, 'me');
  if hr.feed_data(t1) is not null then raise exception 'FAIL old link still works'; end if;
  perform hr.feed_revoke((r ->> 'id')::bigint);
  if hr.feed_data(r ->> 'token') is not null then raise exception 'FAIL revoked link works'; end if;
  if hr.feed_data('nope') is not null or hr.feed_data(repeat('0', 48)) is not null then raise exception 'FAIL junk token'; end if;
  if has_function_privilege('authenticated', 'hr.feed_data(text)', 'execute') or has_function_privilege('anon', 'hr.feed_data(text)', 'execute') then raise exception 'FAIL feed_data exposed'; end if;

  perform hr.directory_connect(o, 'google', 'admin', 'refresh-token-1');
  if hr.directory_secret(o) <> 'refresh-token-1' then raise exception 'FAIL vault round trip'; end if;
  r := hr.directory_preview(o, 'google', jsonb_build_array(
    jsonb_build_object('ext_id', 'g1', 'email', 'A@x.test', 'name', 'Asha Kumar', 'department', 'Science', 'title', 'Teacher', 'manager_email', 'boss@x.test', 'active', true),
    jsonb_build_object('ext_id', 'g2', 'email', 'r@x.test', 'name', 'Ravi P', 'active', false),
    jsonb_build_object('ext_id', 'g3', 'email', 'new@x.test', 'name', 'Nina New', 'department', 'Admin', 'title', 'Clerk', 'active', true),
    jsonb_build_object('ext_id', 'g4', 'email', 'gone@x.test', 'name', 'Old', 'active', false),
    jsonb_build_object('ext_id', 'g5', 'email', 'boss@x.test', 'name', 'Boss One', 'manager_email', 'a@x.test', 'active', true),
    jsonb_build_object('ext_id', 'g6', 'email', 'not an email', 'active', true)));
  run := (r ->> 'run')::bigint;
  if (r -> 'summary' ->> 'new') <> '1' or (r -> 'summary' ->> 'update') <> '2' or (r -> 'summary' ->> 'check') <> '1' or (r -> 'summary' ->> 'skip') <> '1' then
    raise exception 'FAIL preview summary %', r;
  end if;
  select count(*) into v_n from hr.employee where org_id = o;
  if v_n <> 3 or exists (select 1 from hr.employee where id = e1 and full_name <> 'Asha K') then raise exception 'FAIL preview changed data'; end if;
  r := hr.directory_apply(run, array['name', 'department', 'title', 'manager'], true);
  if (r ->> 'added') <> '1' then raise exception 'FAIL apply %', r; end if;
  if not exists (select 1 from hr.employee where id = e1 and full_name = 'Asha Kumar' and manager_id = boss and department_id is not null and designation_id is not null) then raise exception 'FAIL fields not applied'; end if;
  if exists (select 1 from hr.employee where id = boss and manager_id is not null) then raise exception 'FAIL manager loop created'; end if;
  if not exists (select 1 from hr.employee n join hr.department d on d.id = n.department_id where n.org_id = o and n.email = 'new@x.test' and d.name = 'Admin') then raise exception 'FAIL new person'; end if;
  if not exists (select 1 from hr.directory_link where org_id = o and employee_id = e2 and needs_check) then raise exception 'FAIL not marked check'; end if;
  if (select status from hr.employee where id = e2) <> 'active' then raise exception 'FAIL leaver status touched'; end if;
  begin perform hr.directory_apply(run, array['name']); raise exception 'FAIL second apply'; exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  r := hr.directory_preview(o, 'google', '[]'::jsonb, true);
  if (r -> 'summary' ->> 'check') <> '4' then raise exception 'FAIL missing people not flagged %', r; end if;
  perform hr.directory_apply((r ->> 'run')::bigint, '{}');
  select count(*) into v_n from hr.employee where org_id = o;
  if v_n <> 4 then raise exception 'FAIL someone deleted'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);
  begin perform hr.directory_secret(o); raise exception 'FAIL stranger read the secret'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);
  perform hr.directory_disconnect(o);
  if exists (select 1 from vault.secrets where name like 'hrdir:' || o || ':%') then raise exception 'FAIL secret left in vault'; end if;

  delete from core.organisation where id = o;
  raise notice 'test-0310 OK';
end $$;
