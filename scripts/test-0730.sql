-- Self-test for 0730 (Desk bulk actions). Rolled-back dry run on the Desk demo, signed in as the demo agent.
do $$
declare v_org uuid := '3b454790-50e1-4091-9e4c-3c7e9a2606a9'; v_agent uuid; v_viewer uuid; v_a bigint; v_b bigint; v_other bigint; r jsonb; v_ok boolean;
begin
  select user_id into v_agent from desk.role_grant where org_id = v_org and role = 'agent' limit 1;
  select user_id into v_viewer from desk.role_grant g where org_id = v_org and role = 'viewer'
    and not exists (select 1 from desk.role_grant h where h.org_id = v_org and h.user_id = g.user_id and h.role <> 'viewer') limit 1;
  select id into v_a from desk.ticket x where x.org_id = v_org and x.assignee_id is null and not x.confidential
     and x.merged_into is null and x.status not in ('resolved', 'closed') and x.team_id in (select team_id from desk.team_member where user_id = v_agent) order by id limit 1;
  select id into v_b from desk.ticket x where x.org_id = v_org and x.assignee_id = v_agent and not x.confidential and x.merged_into is null and x.status not in ('resolved', 'closed') limit 1;
  select id into v_other from desk.ticket x where x.org_id <> v_org limit 1;
  if v_agent is null or v_a is null or v_b is null then raise exception 'FAIL setup: demo agent or tickets missing'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_agent, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;

  -- take an unassigned request from my team; a request of another institution is skipped, not an error for the rest
  r := desk.bulk_tickets(v_org, array[v_a, coalesce(v_other, -1)], 'claim');
  if (r->>'done')::int <> 1 or jsonb_array_length(r->'failed') <> 1 then raise exception 'FAIL claim: %', r; end if;
  if (select assignee_id from desk.ticket where id = v_a) <> v_agent then raise exception 'FAIL claim did not assign'; end if;

  -- status and priority for two at once
  r := desk.bulk_tickets(v_org, array[v_a, v_b], 'priority', 'high');
  if (r->>'done')::int <> 2 then raise exception 'FAIL priority: %', r; end if;
  r := desk.bulk_tickets(v_org, array[v_a, v_b], 'status', 'resolved');
  if (r->>'done')::int <> 2 or (select count(*) from desk.ticket where id in (v_a, v_b) and status = 'resolved') <> 2 then raise exception 'FAIL status: %', r; end if;
  if not exists (select 1 from desk.ticket_event where ticket_id = v_a and kind = 'status') then raise exception 'FAIL no status event'; end if;

  -- bad input is refused
  v_ok := false; begin perform desk.bulk_tickets(v_org, array[v_a], 'status', 'gone'); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL bad status accepted'; end if;
  v_ok := false; begin perform desk.bulk_tickets(v_org, array[]::bigint[], 'claim'); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL empty list accepted'; end if;

  -- a viewer changes nothing
  if v_viewer is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_viewer, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    r := desk.bulk_tickets(v_org, array[v_b], 'priority', 'low');
    if (r->>'done')::int <> 0 then raise exception 'FAIL viewer changed a request: %', r; end if;
  end if;

  -- anon cannot call it
  reset role;
  if has_function_privilege('anon', 'desk.bulk_tickets(uuid, bigint[], text, text, text)', 'execute') then raise exception 'FAIL anon can run bulk_tickets'; end if;
  raise notice 'test-0730 ok';
end $$;
