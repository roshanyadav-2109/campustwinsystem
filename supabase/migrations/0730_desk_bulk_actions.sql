-- Desk ease of use: one action for many requests from the queue (take, assign, move team, status, priority).
-- Runs as the signed-in agent (security invoker): each request goes through the same rules as doing it one by one
-- (desk.claim_ticket / desk.assign_ticket, and row security on a status or priority change). A request that is refused
-- is skipped with its reason; the others still go through.
create or replace function desk.bulk_tickets(p_org uuid, p_ids bigint[], p_action text, p_value text default null, p_reason text default null)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_id bigint; v_done int := 0; v_fail jsonb := '[]'::jsonb; v_n int;
  v_ref text; v_team bigint; v_user uuid; v_status text; v_priority text;
  v_to_user uuid; v_to_team bigint;
begin
  if p_action is null or p_action not in ('claim', 'assign', 'team', 'status', 'priority') then raise exception 'Choose what to do'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then raise exception 'Tick at least one request'; end if;
  if cardinality(p_ids) > 100 then raise exception 'Choose up to 100 requests at a time'; end if;
  if p_action = 'status' and coalesce(p_value, '') not in ('open', 'in_progress', 'waiting', 'on_hold', 'resolved', 'closed') then raise exception 'Choose a valid status'; end if;
  if p_action = 'priority' and coalesce(p_value, '') not in ('low', 'normal', 'high', 'urgent') then raise exception 'Choose a valid priority'; end if;
  if p_action = 'assign' then
    if nullif(p_value, '') is not null and p_value !~* '^[0-9a-f-]{36}$' then raise exception 'Choose who they go to'; end if;
    v_to_user := nullif(p_value, '')::uuid;
  end if;
  if p_action = 'team' then
    if nullif(p_value, '') is not null and p_value !~ '^\d+$' then raise exception 'Choose a team'; end if;
    v_to_team := nullif(p_value, '')::bigint;
  end if;

  foreach v_id in array (select array_agg(distinct x order by x) from unnest(p_ids) x where x is not null) loop
    -- read through row security: a request this person cannot see is simply not found
    select t.ref, t.team_id, t.assignee_id, t.status, t.priority into v_ref, v_team, v_user, v_status, v_priority
      from desk.ticket t where t.id = v_id and t.org_id = p_org and t.merged_into is null;
    if not found then
      v_fail := v_fail || jsonb_build_object('id', v_id, 'ref', null, 'why', 'Request not found');
      continue;
    end if;
    begin
      if p_action = 'claim' then
        if v_user is distinct from auth.uid() then perform desk.claim_ticket(v_id); end if;
      elsif p_action = 'assign' then
        if v_to_user is distinct from v_user then perform desk.assign_ticket(v_id, v_team, v_to_user, p_reason); end if;
      elsif p_action = 'team' then
        if v_to_team is distinct from v_team then perform desk.assign_ticket(v_id, v_to_team, v_user, p_reason); end if;
      elsif p_action = 'status' then
        if v_status is distinct from p_value then
          update desk.ticket set status = p_value where id = v_id and org_id = p_org;
          get diagnostics v_n = row_count;
          if v_n = 0 then raise exception 'You cannot change this request'; end if;
        end if;
      else
        if v_priority is distinct from p_value then
          update desk.ticket set priority = p_value where id = v_id and org_id = p_org;
          get diagnostics v_n = row_count;
          if v_n = 0 then raise exception 'You cannot change this request'; end if;
        end if;
      end if;
      v_done := v_done + 1;
    exception when others then
      v_fail := v_fail || jsonb_build_object('id', v_id, 'ref', v_ref, 'why', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'failed', v_fail);
end $$;

revoke all on function desk.bulk_tickets(uuid, bigint[], text, text, text) from public, anon;
grant execute on function desk.bulk_tickets(uuid, bigint[], text, text, text) to authenticated;

notify pgrst, 'reload schema';
