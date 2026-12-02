-- Self-test for 0711 (register day plan, statutory details saved in one go).
-- Rolled-back dry run on the HR demo organisation only; raises on failure.
do $$
declare v_org uuid := '4cb5b2e4-deea-4063-80a2-fc9fe8baa6d6';
        v_head uuid; v_pay uuid; v_pay_emp bigint; v_teacher uuid; v_mgr uuid;
        a bigint; b bigint; n int; n_all int; r jsonb; ok boolean;
begin
  select g.user_id into v_head from hr.role_grant g where g.org_id = v_org and g.role = 'hr_head' limit 1;
  select g.user_id into v_pay from hr.role_grant g where g.org_id = v_org and g.role = 'payroll' limit 1;
  select id into v_pay_emp from hr.employee where org_id = v_org and user_id = v_pay;
  select user_id into v_teacher from hr.employee where org_id = v_org and code = 'E010';
  select user_id into v_mgr from hr.employee where org_id = v_org and code = 'E008';
  if v_head is null or v_pay is null or v_teacher is null or v_mgr is null then raise exception 'FAIL setup'; end if;

  -- ---------------------------------------------------------------- register_day_plan
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  select count(*) into n_all from hr.register_day_plan(v_org, date '2026-11-30');
  if n_all < 10 then raise exception 'FAIL HR sees only % people', n_all; end if;
  if exists (select 1 from hr.register_day_plan(v_org, date '2026-11-29') where plan = 'work')
     and not exists (select 1 from hr.register_day_plan(v_org, date '2026-11-29') where plan = 'week_off') then
    raise exception 'FAIL Sunday has no week-offs'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_mgr, 'role', 'authenticated')::text, true);
  select count(*) into n from hr.register_day_plan(v_org, date '2026-11-30');
  if n >= n_all then raise exception 'FAIL manager sees everyone (% of %)', n, n_all; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  select count(*) into n from hr.register_day_plan(v_org, date '2026-11-30');
  if n > 1 then raise exception 'FAIL employee sees % people', n; end if;
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from hr.register_day_plan(v_org, date '2026-11-30')) then raise exception 'FAIL signed-out call returned rows'; end if;

  -- ---------------------------------------------------------------- payroll_save_many
  select id into a from hr.employee where org_id = v_org and status <> 'left' and id is distinct from v_pay_emp order by id limit 1;
  select id into b from hr.employee where org_id = v_org and status <> 'left' and id is distinct from v_pay_emp and id <> a order by id offset 1 limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_pay, 'role', 'authenticated')::text, true);
  r := hr.payroll_save_many(jsonb_build_array(
    jsonb_build_object('employee', a, 'ids', jsonb_build_object('uan', '100200300400', 'esi_ip', '', 'pf_applicable', true, 'esi_applicable', false, 'pt_applicable', true, 'gratuity_applicable', true)),
    jsonb_build_object('employee', b, 'ids', jsonb_build_object('uan', 'not-a-uan', 'esi_ip', '', 'pf_applicable', true, 'esi_applicable', false, 'pt_applicable', true, 'gratuity_applicable', true)),
    jsonb_build_object('employee', 'x')));
  if (r ->> 'done')::int <> 1 or jsonb_array_length(r -> 'failed') <> 2 then raise exception 'FAIL mixed save: %', r; end if;
  if (select (r -> 'failed' -> 0 ->> 'employee')::bigint) <> b then raise exception 'FAIL failed row not named: %', r; end if;
  -- an employee cannot change anyone
  perform set_config('request.jwt.claims', json_build_object('sub', v_teacher, 'role', 'authenticated')::text, true);
  r := hr.payroll_save_many(jsonb_build_array(jsonb_build_object('employee', a, 'ids', jsonb_build_object('uan', '100200300401'))));
  if (r ->> 'done')::int <> 0 then raise exception 'FAIL employee saved statutory details'; end if;
  begin perform hr.payroll_save_many('[]'::jsonb); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL empty save accepted'; end if;
  perform set_config('request.jwt.claims', '', true);
  begin perform hr.payroll_save_many(jsonb_build_array(jsonb_build_object('employee', a))); ok := false; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL signed-out save accepted'; end if;
  if has_function_privilege('anon', 'hr.payroll_save_many(jsonb)', 'execute') or has_function_privilege('anon', 'hr.register_day_plan(uuid, date)', 'execute') then
    raise exception 'FAIL anon can run the new functions'; end if;
end $$;
