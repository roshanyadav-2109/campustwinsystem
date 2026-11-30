-- 0281: an outsider (signed in, no employee row in the org) cannot edit personal details;
-- stat_post / stat_unpost are not callable by signed-in users; hr.team is not writable.
do $$
declare v_org uuid; v_emp bigint; v_out uuid := gen_random_uuid(); ok boolean := false;
begin
  select org_id, id into v_org, v_emp from hr.employee limit 1;
  if v_emp is null then raise notice 'no employee to probe; skipped'; return; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_out, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform hr.save_personal(v_emp, '{"personal_email":"x@example.test"}'::jsonb);
  exception when others then ok := true;
  end;
  perform set_config('role', 'postgres', true);
  if not ok then raise exception 'FAIL: outsider changed personal details'; end if;
  if has_function_privilege('authenticated', 'hr.stat_post(uuid, date, bigint, jsonb, numeric, numeric)', 'execute') then raise exception 'FAIL: stat_post open'; end if;
  if has_function_privilege('authenticated', 'hr.stat_unpost(uuid, date)', 'execute') then raise exception 'FAIL: stat_unpost open'; end if;
  if has_table_privilege('authenticated', 'hr.team', 'insert') then raise exception 'FAIL: hr.team writable'; end if;
  raise notice 'test-0281 OK';
end $$;
