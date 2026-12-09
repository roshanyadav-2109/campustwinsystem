-- Self-test for 0879 (Operations group view). Rolled-back dry run; raises on failure.
-- Clients can call only the two screen functions; a stranger gets nothing; on the QA group (when this copy has it) the
-- figures cover every campus, skip switched-off areas, and today's visitors match a direct count.
do $t$
declare g bigint; o jsonb; n int; bad int;
begin
  if has_function_privilege('authenticated', 'ops._group_data(bigint, bigint[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'ops._group_access(bigint)', 'EXECUTE') then
    raise exception '0879: internal functions open to clients'; end if;
  if not has_function_privilege('authenticated', 'public.ops_group_overview(bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'public.ops_group_overview(bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'public.ops_group_mine()', 'EXECUTE') then
    raise exception '0879: screen function grants wrong'; end if;

  select eg.id into g from fin.entity_group eg join core.organisation og on og.id = eg.org_id
   where og.name = 'Vidyanidhi Education Group (QA)' limit 1;
  perform set_config('request.jwt.claims', '{}', true);
  if g is not null and public.ops_group_overview(g) is not null then raise exception '0879: stranger sees the group'; end if;
  if public.ops_group_mine() <> '[]'::jsonb then raise exception '0879: stranger has groups'; end if;
  if g is null then raise notice '0879: no QA group on this copy; grant checks only'; return; end if;
  -- since 0880 only saved links count: link the QA group here by name (rolled back with the test)
  insert into core.group_member_link (group_id, member_org_id, product, target_org, target_school)
  select z.g, z.m, z.p, z.t, z.s from (
    select g g, y.member_org m, p.p,
           case when p.p <> 'ops' then (select o.id from core.organisation o join core.organisation mo on mo.id = y.member_org
                   where o.account_id = mo.account_id and lower(btrim(o.name)) = lower(btrim(mo.name)) and o.status = 'active'
                     and exists (select 1 from core.subscription s where s.org_id = o.id and s.product_code = p.p and s.status in ('trial', 'active', 'past_due'))
                   order by o.created_at, o.id limit 1) end t,
           case when p.p = 'ops' then (select s.id from public.school s join core.organisation so on so.id = s.org_id join core.organisation mo on mo.id = y.member_org
                   where so.account_id = mo.account_id and lower(btrim(s.name)) = lower(btrim(mo.name)) order by s.id limit 1) end s
      from (values ('hr'), ('desk'), ('ops')) p(p) cross join lateral core.group_product_orgs(g, p.p) y
     where y.org_id is null and y.school_id is null) z
   where (z.p = 'ops' and z.s is not null) or (z.p <> 'ops' and z.t is not null)
  on conflict do nothing;

  o := ops._group_data(g, '{}');
  select count(*) into n from jsonb_array_elements(o -> 'campuses');
  if n <> (select count(*) from core.group_product_orgs(g, 'ops') x where x.school_id is not null) then raise exception '0879: % campus rows', n; end if;
  select count(*) into bad from jsonb_array_elements(o -> 'campuses') x
   where ((x -> 'visitors') is not null and jsonb_typeof(x -> 'visitors') <> 'null'
          and (x -> 'visitors' ->> 'today')::int <> (select count(*) from ops.visitor v where v.school_id = (x ->> 'school_id')::bigint
                 and v.in_at >= ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata'))
      or (not (x -> 'areas') ? 'hostel' and jsonb_typeof(x -> 'hostel') <> 'null')
      or (not (x -> 'areas') ? 'transport' and jsonb_typeof(x -> 'transport') <> 'null');
  if bad > 0 then raise exception '0879: % campuses with wrong figures', bad; end if;
  raise notice '0879: ok';
end $t$;
