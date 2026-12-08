-- Self-test for 0869: a password session marked demo, without the second step, is now pending; aal2 and a non-password session are not.
do $t$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal1', 'session_id', gen_random_uuid(),
    'app_metadata', jsonb_build_object('demo', 'true'), 'amr', jsonb_build_array(jsonb_build_object('method', 'password')))::text, true);
  perform set_config('app.m_ssp', '', true);
  if not app.second_step_pending() then raise exception '0869: demo-marked password session still skips the second step'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'password')))::text, true);
  perform set_config('app.m_ssp', '', true);
  if app.second_step_pending() then raise exception '0869: aal2 session asked for the second step'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'aal', 'aal1', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'oauth')))::text, true);
  perform set_config('app.m_ssp', '', true);
  if app.second_step_pending() then raise exception '0869: Google/Microsoft session asked for the second step'; end if;
  if exists (select 1 from auth.users where raw_app_meta_data ? 'demo') then raise exception '0869: a login still carries the demo mark'; end if;
  raise notice '0869: ok';
end $t$;
