-- Self-test for 1084 (own service book). Rolled back.
begin;
do $$
declare u record; o bigint; n int := 0;
begin
  for u in select e.id, e.org_id, e.user_id from hr.employee e where e.user_id is not null and e.status <> 'left' loop
    perform set_config('request.jwt.claims', jsonb_build_object('sub', u.user_id, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid())::text, true);
    if not coalesce(hr.can_edit_records(u.org_id), false) then continue; end if;
    begin perform hr.add_service_event(u.id, 'note', hr.today(), 'Self-test'); raise exception 'FAIL: wrote in the own service book';
    exception when others then if sqlerrm not like 'You cannot add to your own service book%' then raise; end if; end;
    select e.id into o from hr.employee e where e.org_id = u.org_id and e.id <> u.id and e.status <> 'left' limit 1;
    if o is null then continue; end if;
    if hr.add_service_event(o, 'note', hr.today(), 'Self-test') is null then raise exception 'FAIL: no entry for another person'; end if;
    n := n + 1; exit when n >= 3;
  end loop;
  if n = 0 then raise exception 'SKIP: no HR person with a login'; end if;
  raise notice 'test-1084 OK: % HR people', n;
end $$;
rollback;
