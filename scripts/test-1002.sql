-- Self-test for 1002 (IP and device on the console activity lines the database writes). Rolled back; raises on failure.
do $t$
begin
  perform set_config('request.headers', '{"x-console-ip":"203.0.113.7","x-console-agent":"QA agent","x-console-session":"not-a-uuid"}', true);
  perform console._log('qa-1002@example.com', 'team', 'qa line', 'x', null, true);
  if not exists (select 1 from console.activity where actor_email = 'qa-1002@example.com' and ip = '203.0.113.7' and user_agent = 'QA agent' and device is null) then
    raise exception '1002 A1 ip / agent not recorded'; end if;
  perform set_config('request.headers', '', true);
  perform console._log('qa-1002@example.com', 'team', 'qa line 2', 'x', null, true);
  if not exists (select 1 from console.activity where actor_email = 'qa-1002@example.com' and action = 'qa line 2' and ip is null) then
    raise exception '1002 A2 no headers must still log'; end if;
  if has_function_privilege('authenticated', 'console._log(text,text,text,text,jsonb,boolean)', 'execute') then raise exception '1002 A3 open'; end if;
  raise notice '1002 self-test passed';
end $t$;
