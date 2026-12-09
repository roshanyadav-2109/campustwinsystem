-- Self-test for 0877 (HR group view). Rolled-back dry run; raises on failure.
-- Clients can call only the two screen functions; a stranger gets nothing; on the QA group (when this copy has it) the
-- group's head sees every campus, and a joiner plus a leave added here show up in the right campus and in no other.
do $t$
declare g bigint; u uuid; ho_hr uuid; camp record; e bigint; lt bigint; before jsonb; after jsonb; b record; a record; n int;
begin
  if has_function_privilege('authenticated', 'hr._group_data(bigint, uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'hr._group_access(bigint)', 'EXECUTE') then
    raise exception '0877: internal functions open to clients'; end if;
  if not has_function_privilege('authenticated', 'hr.group_overview(bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'hr.group_overview(bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'hr.group_mine(uuid)', 'EXECUTE') then
    raise exception '0877: screen function grants wrong'; end if;

  select eg.id into g from fin.entity_group eg join core.organisation o on o.id = eg.org_id
   where o.name = 'Vidyanidhi Education Group (QA)' limit 1;

  perform set_config('request.jwt.claims', '{}', true);
  if g is not null and hr.group_overview(g) is not null then raise exception '0877: stranger sees the group'; end if;
  if g is null then raise notice '0877: no QA group on this copy; grant checks only'; return; end if;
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

  select r.user_id into u from fin.group_role r where r.group_id = g and r.role = 'head' limit 1;
  select x.org_id into ho_hr from core.group_product_orgs(g, 'hr') x where x.head_office;
  if u is null or ho_hr is null then raise exception '0877: QA group has no head or no head-office HR organisation'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);

  if not exists (select 1 from jsonb_array_elements(hr.group_mine(ho_hr)) x where (x ->> 'id')::bigint = g) then
    raise exception '0877: group head does not see the group in the menu'; end if;
  before := hr.group_overview(g);
  if before is null then raise exception '0877: group head refused'; end if;
  select count(*) into n from jsonb_array_elements(before -> 'campuses');
  if n <> (select count(*) from core.group_product_orgs(g, 'hr')) then raise exception '0877: % campus rows', n; end if;

  -- a joiner today (contract) at one campus, on leave today
  select x.org_id, x.member_org into camp from core.group_product_orgs(g, 'hr') x where not x.head_office and x.org_id is not null order by x.label limit 1;
  insert into hr.employee (org_id, code, full_name, employment_type, staff_category, date_of_joining)
  values (camp.org_id, 'QZ0877', 'QZ Joiner', 'contract', 'support', (now() at time zone 'Asia/Kolkata')::date) returning id into e;
  select id into lt from hr.leave_type where org_id = camp.org_id order by id limit 1;
  if lt is not null then
    insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, days, reason, status)
    values (camp.org_id, e, lt, (now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, 1, 'QZ test', 'approved');
    -- a new request always starts pending (hr.leave_request_check, 0276): approve it as the approver would
    update hr.leave_request set status = 'approved' where employee_id = e;
  end if;
  after := hr.group_overview(g);

  select (x ->> 'headcount')::int hc, (x ->> 'joiners')::int j, (x ->> 'on_leave_today')::int l, coalesce((x -> 'by_type' ->> 'contract')::int, 0) ct
    into b from jsonb_array_elements(before -> 'campuses') x where (x ->> 'org_id')::uuid = camp.org_id;
  select (x ->> 'headcount')::int hc, (x ->> 'joiners')::int j, (x ->> 'on_leave_today')::int l, coalesce((x -> 'by_type' ->> 'contract')::int, 0) ct
    into a from jsonb_array_elements(after -> 'campuses') x where (x ->> 'org_id')::uuid = camp.org_id;
  if a.hc <> b.hc + 1 or a.j <> b.j + 1 or a.ct <> b.ct + 1 then raise exception '0877: joiner not counted (% -> %)', row_to_json(b), row_to_json(a); end if;
  if lt is not null and a.l <> b.l + 1 then raise exception '0877: leave today not counted'; end if;
  if (select sum((x ->> 'headcount')::int) from jsonb_array_elements(after -> 'campuses') x)
     <> (select sum((x ->> 'headcount')::int) from jsonb_array_elements(before -> 'campuses') x) + 1 then
    raise exception '0877: joiner counted in another campus too'; end if;
  if not exists (select 1 from jsonb_array_elements(after -> 'campuses') x where (x ->> 'org_id')::uuid = ho_hr and (x ->> 'can_open')::boolean) then
    raise exception '0877: head office HR not marked as openable for its HR head'; end if;
  raise notice '0877: ok';
end $t$;
