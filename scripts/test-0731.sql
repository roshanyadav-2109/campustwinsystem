-- Self-test for 0731 (Desk demo canned replies). Rolled-back dry run.
do $$
declare v_org uuid; v_agent uuid; v_ok boolean := false; v_n int;
begin
  select org_id into v_org from desk.demo_site limit 1;
  if v_org is null then raise exception 'FAIL setup: no demo site'; end if;
  if (select count(*) from desk.canned where org_id = v_org and scope = 'org' and active) < 3 then raise exception 'FAIL demo canned replies missing'; end if;
  -- running it again adds nothing
  perform desk.demo_extend_zz_canned(v_org, '{}'::jsonb);
  if (select count(*) from desk.canned where org_id = v_org) <> 3 then raise exception 'FAIL not idempotent'; end if;
  -- refused for an organisation that is not the demo
  begin perform desk.demo_extend_zz_canned(gen_random_uuid(), '{}'::jsonb); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL ran outside the demo'; end if;
  -- the demo agent sees them (row security)
  select user_id into v_agent from desk.role_grant where org_id = v_org and role = 'agent' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_agent, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into v_n from desk.canned where org_id = v_org and active;
  reset role;
  if v_n < 3 then raise exception 'FAIL agent cannot see the demo canned replies (%)', v_n; end if;
  if has_function_privilege('authenticated', 'desk.demo_extend_zz_canned(uuid, jsonb)', 'execute') then raise exception 'FAIL signed-in users can run the demo extension'; end if;
end $$;
