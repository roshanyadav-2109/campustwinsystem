-- Self-test for 0842: the service role carries a 60 s statement limit, and signed-in people and anon keep theirs.
do $$
begin
  if (select array_to_string(rolconfig, ',') from pg_roles where rolname = 'service_role') not like '%statement_timeout=60s%' then
    raise exception 'FAIL service_role has no 60 s limit'; end if;
  if (select array_to_string(rolconfig, ',') from pg_roles where rolname = 'authenticated') not like '%statement_timeout=8s%'
     or (select array_to_string(rolconfig, ',') from pg_roles where rolname = 'anon') not like '%statement_timeout=3s%' then
    raise exception 'FAIL the signed-in or anon limits changed'; end if;
  raise notice 'test-0842 OK: service role 60 s; signed-in 8 s and anon 3 s kept';
end $$;
