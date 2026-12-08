-- Self-test for 0878 (Desk group view). Rolled-back dry run; raises on failure.
-- Clients can call only the two screen functions; a stranger gets nothing; on the QA group (when this copy has it) the
-- group's head sees every campus and each campus's open / overdue counts match a direct count (no tickets are written:
-- ticket inserts queue mail).
do $t$
declare g bigint; u uuid; ho uuid; o jsonb; n int; bad int;
begin
  if has_function_privilege('authenticated', 'desk._group_data(bigint, uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'desk._group_access(bigint)', 'EXECUTE') then
    raise exception '0878: internal functions open to clients'; end if;
  if not has_function_privilege('authenticated', 'desk.group_overview(bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'desk.group_overview(bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'desk.group_mine(uuid)', 'EXECUTE') then
    raise exception '0878: screen function grants wrong'; end if;

  select eg.id into g from fin.entity_group eg join core.organisation og on og.id = eg.org_id
   where og.name = 'Vidyanidhi Education Group (QA)' limit 1;
  perform set_config('request.jwt.claims', '{}', true);
  if g is not null and desk.group_overview(g) is not null then raise exception '0878: stranger sees the group'; end if;
  if g is null then raise notice '0878: no QA group on this copy; grant checks only'; return; end if;

  select r.user_id into u from fin.group_role r where r.group_id = g and r.role = 'head' limit 1;
  select x.org_id into ho from core.group_product_orgs(g, 'desk') x where x.head_office;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if ho is not null and not exists (select 1 from jsonb_array_elements(desk.group_mine(ho)) x where (x ->> 'id')::bigint = g) then
    raise exception '0878: group head does not see the group in the menu'; end if;
  o := desk.group_overview(g);
  if o is null then raise exception '0878: group head refused'; end if;
  select count(*) into n from jsonb_array_elements(o -> 'campuses');
  if n <> (select count(*) from core.group_product_orgs(g, 'desk')) then raise exception '0878: % campus rows', n; end if;
  if jsonb_typeof(o -> 'categories') <> 'array' then raise exception '0878: categories missing'; end if;

  select count(*) into bad from jsonb_array_elements(o -> 'campuses') x
   where (x ->> 'org_id') is not null and (
     (x ->> 'open')::int <> (select count(*) from desk.ticket t where t.org_id = (x ->> 'org_id')::uuid and t.merged_into is null
                               and t.status not in ('resolved', 'closed'))
     or (x ->> 'overdue')::int <> (select count(*) from desk.ticket t where t.org_id = (x ->> 'org_id')::uuid and t.merged_into is null
                               and t.status not in ('resolved', 'closed') and (t.resolve_by < now() or (t.first_response_at is null and t.respond_by < now())))
     or (x ->> 'created_week')::int <> (select count(*) from desk.ticket t where t.org_id = (x ->> 'org_id')::uuid and t.merged_into is null
                               and t.created_at >= (date_trunc('week', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')));
  if bad > 0 then raise exception '0878: % campuses with counts that do not match', bad; end if;
  raise notice '0878: ok';
end $t$;
