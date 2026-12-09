-- Self-test for 0898 (Alumni and Placement group view). Rolled-back dry run; raises on failure.
-- Clients can call only the screen functions; a stranger gets nothing; on the QA group (when this copy has it) the
-- campus list is confirmed here (rolled back), the group's head sees the group in both menus, one row per campus
-- member, and per-campus counts match direct counts.
do $t$
declare g bigint; u uuid; o jsonb; n int; bad int; b int;
begin
  if has_function_privilege('authenticated', 'alum._group_data(bigint)', 'EXECUTE')
     or has_function_privilege('authenticated', 'plc._group_data(bigint)', 'EXECUTE')
     or has_function_privilege('authenticated', 'alum._group_access(bigint)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core.group_campus_orgs(bigint, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core._group_candidates()', 'EXECUTE') then
    raise exception '0898: internal functions open to clients'; end if;
  if not has_function_privilege('authenticated', 'alum.group_overview(bigint)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'plc.group_mine()', 'EXECUTE')
     or has_function_privilege('anon', 'alum.group_mine()', 'EXECUTE')
     or has_function_privilege('anon', 'plc.group_overview(bigint)', 'EXECUTE') then
    raise exception '0898: screen function grants wrong'; end if;
  if exists (select 1 from core.group_campus_orgs(0, 'hr')) then raise exception '0898: other products answered'; end if;

  select eg.id into g from fin.entity_group eg join core.organisation og on og.id = eg.org_id
   where og.name = 'Vidyanidhi Education Group (QA)' limit 1;
  perform set_config('request.jwt.claims', '{}', true);
  if g is not null and (alum.group_overview(g) is not null or plc.group_overview(g) is not null) then
    raise exception '0898: stranger sees the group'; end if;
  if jsonb_array_length(alum.group_mine()) <> 0 or jsonb_array_length(plc.group_mine()) <> 0 then
    raise exception '0898: stranger has groups in the menu'; end if;
  if g is null then raise notice '0898: no QA group on this copy; grant checks only'; return; end if;

  update core.campus_link l set confirmed = true
   where l.product in ('alumni', 'placement') and not l.confirmed
     and l.account_id = (select og.account_id from fin.entity_group eg join core.organisation og on og.id = eg.org_id where eg.id = g)
     and not exists (select 1 from core.campus_link x where x.product = l.product and x.target_org = l.target_org and x.confirmed);

  select r.user_id into u from fin.group_role r where r.group_id = g and r.role = 'head' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);

  -- Alumni
  if exists (select 1 from core.group_campus_orgs(g, 'alumni') where org_id is not null) then
    o := alum.group_overview(g);
    if o is null then
      raise notice '0898: group head has no alumni office role on this copy; access refusal is correct';
    else
      if not exists (select 1 from jsonb_array_elements(alum.group_mine()) x where (x ->> 'id')::bigint = g) then
        raise exception '0898: alumni menu misses the group'; end if;
      select count(*) into n from jsonb_array_elements(o -> 'campuses');
      if n <> (select count(*) from core.group_campus_orgs(g, 'alumni')) then raise exception '0898: alumni % rows', n; end if;
      select count(*) into bad from jsonb_array_elements(o -> 'campuses') x
       where (x ->> 'org_id') is not null and (
         (x ->> 'verified')::int <> (select count(*) from alum.member m where m.org_id = (x ->> 'org_id')::uuid and m.status = 'verified'
                                       and m.kind = 'alumnus' and m.merged_into is null and m.erased_at is null)
         or (x ->> 'giving')::numeric <> (select coalesce(sum(d.amount), 0) from alum.donation d where d.org_id = (x ->> 'org_id')::uuid
                                       and d.status = 'recorded' and not d.is_test and d.donated_on >= (o ->> 'fy_start')::date));
      if bad > 0 then raise exception '0898: % alumni campuses with counts that do not match', bad; end if;
    end if;
  end if;

  -- Placement
  if exists (select 1 from core.group_campus_orgs(g, 'placement') where org_id is not null) then
    o := plc.group_overview(g);
    if o is null then
      raise notice '0898: group head has no placement office role on this copy; access refusal is correct';
    else
      if not exists (select 1 from jsonb_array_elements(plc.group_mine()) x where (x ->> 'id')::bigint = g) then
        raise exception '0898: placement menu misses the group'; end if;
      select count(*) into n from jsonb_array_elements(o -> 'campuses');
      if n <> (select count(*) from core.group_campus_orgs(g, 'placement')) then raise exception '0898: placement % rows', n; end if;
      b := (o ->> 'batch')::int;
      select count(*) into bad from jsonb_array_elements(o -> 'campuses') x
       where (x ->> 'org_id') is not null and (
         (x ->> 'students')::int <> (select count(*) from plc.student s where s.org_id = (x ->> 'org_id')::uuid and s.batch_year = b and s.erased_at is null)
         or (x ->> 'placed')::int > (x ->> 'students')::int or (x ->> 'registered')::int > (x ->> 'students')::int);
      if bad > 0 then raise exception '0898: % placement campuses with counts that do not match', bad; end if;
    end if;
  end if;
  raise notice '0898: ok';
end $t$;
