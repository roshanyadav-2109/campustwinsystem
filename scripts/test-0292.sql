do $t$
declare ok boolean; v_demo uuid; r text;
begin
  -- demo flag marks only the demo organisation's logins
  select hr.demo_flag('hrhead@hr-demo.example.test') into ok;
  if ok is not true then raise exception 'demo flag not set'; end if;
  if (select raw_app_meta_data ->> 'demo' from auth.users where email = 'hrhead@hr-demo.example.test') <> 'true' then raise exception 'demo mark missing'; end if;
  if hr.demo_flag('someone@example.com') then raise exception 'non demo flagged'; end if;
  -- untouchable rules
  select id into v_demo from auth.users where email = 'hrhead@hr-demo.example.test';
  r := hr._login_untouchable((select org_id from hr.demo_site), v_demo);
  if r is null then raise exception 'demo login must be untouchable'; end if;
  -- anonymous callers cannot make links or reset
  begin perform hr.setpw_link_check(1); raise exception 'should have refused'; exception when others then if sqlerrm <> 'You cannot do this' then raise; end if; end;
  begin perform hr.mfa_reset_check(1); raise exception 'should have refused'; exception when others then if sqlerrm <> 'You cannot do this' then raise; end if; end;
  -- gate: password session at aal1 sees nothing, aal2 and demo see the org
  perform set_config('request.jwt.claims', json_build_object('sub', v_demo, 'role', 'authenticated', 'email', 'hrhead@hr-demo.example.test', 'aal', 'aal1', 'app_metadata', json_build_object('demo', true),
     'session_id', gen_random_uuid(), 'amr', json_build_array(json_build_object('method', 'password')))::text, true);
  -- 0869: the old demo mark no longer skips the second step
  if hr.subscribed((select org_id from hr.demo_site)) is not false then raise exception 'demo mark must be blocked too (0869)'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_demo, 'role', 'authenticated', 'aal', 'aal1','session_id', gen_random_uuid(), 'amr', json_build_array(json_build_object('method', 'password')))::text, true);
  if hr.subscribed((select org_id from hr.demo_site)) is not false then raise exception 'password aal1 must be blocked'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_demo, 'role', 'authenticated', 'aal', 'aal2',
     'session_id', gen_random_uuid(), 'amr', json_build_array(json_build_object('method', 'password'), json_build_object('method', 'totp')))::text, true);
  if hr.subscribed((select org_id from hr.demo_site)) is not true then raise exception 'aal2 must pass'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_demo, 'role', 'authenticated', 'aal', 'aal1',
     'session_id', gen_random_uuid(), 'amr', json_build_array(json_build_object('method', 'oauth')))::text, true);
  if hr.subscribed((select org_id from hr.demo_site)) is not true then raise exception 'oauth must pass'; end if;
  -- a passkey proof row lets a password session through
  declare v_sess uuid;
  begin
    select id into v_sess from auth.sessions limit 1;
    if v_sess is not null then
      perform set_config('request.jwt.claims', json_build_object('sub', v_demo, 'role', 'authenticated', 'aal', 'aal1',
        'session_id', v_sess, 'amr', json_build_array(json_build_object('method', 'password')))::text, true);
      if hr.subscribed((select org_id from hr.demo_site)) is not false then raise exception 'no proof must block'; end if;
      insert into core.second_step_done (session_id, user_id, method) select id, user_id, 'passkey' from auth.sessions where id = v_sess;
      perform set_config('request.jwt.claims', json_build_object('sub', v_demo, 'role', 'authenticated', 'aal', 'aal1',
        'session_id', v_sess, 'amr', json_build_array(json_build_object('method', 'password')))::text, true);
      if hr.subscribed((select org_id from hr.demo_site)) is not true then raise exception 'proof row must pass'; end if;
    end if;
  end;
  -- TOTP insert guard: a login with an old passkey cannot add an authenticator app
  insert into core.passkey (user_id, credential_id, public_key, created_at) values (v_demo, 'test-cred', 'k', now() - interval '1 hour');
  begin
    insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at) values (gen_random_uuid(), v_demo, 'totp', 'unverified', now(), now());
    raise exception 'guard did not fire';
  exception when others then if sqlerrm not like 'A second step is already set up%' then raise; end if; end;
end $t$;
