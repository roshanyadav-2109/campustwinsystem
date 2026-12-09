-- 0891 Campus-limited roles (owner, 9 Dec), part 1: the limit itself, and HR.
--
-- When one HR / Finance / Desk organisation serves several campuses (a central office), an admin can limit a person's role to
-- some of those campuses. hr.role_grant, fin.role_grant and desk.role_grant get `campuses bigint[]` (CampusTwin school ids,
-- picked from the campuses linked to the organisation; never typed). Empty = every campus (today's behaviour, all live rows).
--
-- Who is limited in an organisation (<schema>.campus_limit(org) -> the allowed campuses, or null = no limit):
--   someone whose every role grant there carries campuses. Not limited: the owner or an admin member, the old team rows
--   (Finance / Desk), the platform owner, a head-office group head (0890), or anyone holding one grant with no campuses.
--   The allowed campuses are all the campuses on their grants together.
-- A limited person cannot widen their own reach: a grant they give or change carries their own campuses at most (trigger).
--
-- Cheap by design: every rule starts with `org_id <> all (<the few organisations where I am limited>)`, worked out once per
-- query (initplan); for everybody else that is the whole cost. Only rows of an organisation where the caller is limited pay
-- for the campus check.
--
-- HR here: hr.location gets campus_id (the campus a work location is at). An employee is on a campus through their location
-- or a CampusTwin staff link (core.link_staff, 0677). A limited person sees employees, attendance and leave of their campuses
-- (and always their own record and their direct reports); the pay / payroll / attendance lists (pay_people, payroll_people,
-- payroll_register, attendance_summary, team_leave) are filtered the same way.
begin;

-- ---------------------------------------------------------------- the column
alter table hr.role_grant add column if not exists campuses bigint[] not null default '{}';
alter table fin.role_grant add column if not exists campuses bigint[] not null default '{}';
alter table desk.role_grant add column if not exists campuses bigint[] not null default '{}';
alter table hr.role_grant drop constraint if exists role_grant_campuses_size;
alter table hr.role_grant add constraint role_grant_campuses_size check (cardinality(campuses) <= 500);
alter table fin.role_grant drop constraint if exists role_grant_campuses_size;
alter table fin.role_grant add constraint role_grant_campuses_size check (cardinality(campuses) <= 500);
alter table desk.role_grant drop constraint if exists role_grant_campuses_size;
alter table desk.role_grant add constraint role_grant_campuses_size check (cardinality(campuses) <= 500);

-- ---------------------------------------------------------------- the campuses an organisation serves
-- Finance: the campuses whose fees these books keep (fin._link_my_schools). HR / Desk: the confirmed campus links to this
-- organisation (0881), else its own single campus. Server only.
create or replace function core.org_served_campuses(p_org uuid, p_product text) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case when p_product = 'finance' then coalesce(fin._link_my_schools(p_org), '{}')
    else coalesce(
      (select array_agg(distinct l.school_id) from core.campus_link l where l.target_org = p_org and l.product = p_product and l.confirmed),
      (select array[c] from (select core.org_campus(o.account_id, o.id) c from core.organisation o where o.id = p_org and o.account_id is not null) y
        where c is not null),
      '{}') end
$$;

-- [{id, name}] of those campuses, by name. Server only (the product functions check the caller).
create or replace function core.org_campus_choices(p_org uuid, p_product text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name, s.id), '[]'::jsonb)
    from public.school s where s.id = any (core.org_served_campuses(p_org, p_product)) and coalesce(s.status, 'active') <> 'deleted'
$$;

revoke all on function core.org_served_campuses(uuid, text), core.org_campus_choices(uuid, text) from public, anon, authenticated;
grant execute on function core.org_served_campuses(uuid, text), core.org_campus_choices(uuid, text) to service_role;

-- ================================================================ HR
create or replace function hr.campus_limit(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when not exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and cardinality(g.campuses) > 0) then null
    when exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and cardinality(g.campuses) = 0) then null
    when exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')) then null
    when hr.is_platform_owner() or core.group_head_of(p_org, 'hr') then null
    else (select array_agg(distinct c) from hr.role_grant g cross join lateral unnest(g.campuses) c where g.org_id = p_org and g.user_id = auth.uid())
  end
$$;

create or replace function hr._campus_limited() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.o), '{}') from (select distinct g.org_id o from hr.role_grant g where g.user_id = auth.uid() and cardinality(g.campuses) > 0) x
   where hr.campus_limit(x.o) is not null
$$;

create or replace function hr._campus_keys() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.o::text || ':' || c), '{}')
    from (select distinct g.org_id o from hr.role_grant g where g.user_id = auth.uid() and cardinality(g.campuses) > 0) x
    cross join lateral unnest(hr.campus_limit(x.o)) c
$$;

-- ---------------------------------------------------------------- Finance
create or replace function fin.campus_limit(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when not exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and cardinality(g.campuses) > 0) then null
    when exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and cardinality(g.campuses) = 0) then null
    when exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')) then null
    when exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid()) then null
    when fin.is_platform_owner() or core.group_head_of(p_org, 'finance') then null
    else (select array_agg(distinct c) from fin.role_grant g cross join lateral unnest(g.campuses) c where g.org_id = p_org and g.user_id = auth.uid())
  end
$$;

create or replace function fin._campus_limited() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.o), '{}') from (select distinct g.org_id o from fin.role_grant g where g.user_id = auth.uid() and cardinality(g.campuses) > 0) x
   where fin.campus_limit(x.o) is not null
$$;

create or replace function fin._campus_keys() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.o::text || ':' || c), '{}')
    from (select distinct g.org_id o from fin.role_grant g where g.user_id = auth.uid() and cardinality(g.campuses) > 0) x
    cross join lateral unnest(fin.campus_limit(x.o)) c
$$;

-- ---------------------------------------------------------------- Desk
create or replace function desk.campus_limit(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null then null
    when not exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and cardinality(g.campuses) > 0) then null
    when exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and cardinality(g.campuses) = 0) then null
    when exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')) then null
    when exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = auth.uid()) then null
    when desk.is_platform_owner() or core.group_head_of(p_org, 'desk') then null
    else (select array_agg(distinct c) from desk.role_grant g cross join lateral unnest(g.campuses) c where g.org_id = p_org and g.user_id = auth.uid())
  end
$$;

create or replace function desk._campus_limited() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.o), '{}') from (select distinct g.org_id o from desk.role_grant g where g.user_id = auth.uid() and cardinality(g.campuses) > 0) x
   where desk.campus_limit(x.o) is not null
$$;

create or replace function desk._campus_keys() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(x.o::text || ':' || c), '{}')
    from (select distinct g.org_id o from desk.role_grant g where g.user_id = auth.uid() and cardinality(g.campuses) > 0) x
    cross join lateral unnest(desk.campus_limit(x.o)) c
$$;

-- ---------------------------------------------------------------- a limited person cannot widen their reach
-- New or changed grants given by a limited person carry their campuses at most (none chosen = all of theirs).
create or replace function core._role_grant_campus_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_lim bigint[]; v_all bigint[]; v_product text := case tg_table_schema when 'fin' then 'finance' else tg_table_schema end;
begin
  if tg_op = 'UPDATE' and new.campuses is not distinct from old.campuses then return new; end if;
  new.campuses := coalesce((select array_agg(distinct c order by c) from unnest(new.campuses) c where c is not null), '{}');
  if cardinality(new.campuses) > 0 then
    v_all := core.org_served_campuses(new.org_id, v_product);
    if exists (select 1 from unnest(new.campuses) c where not (c = any (v_all))) then
      raise exception 'Choose campuses this organisation serves';
    end if;
  end if;
  if auth.uid() is null then return new; end if;
  v_lim := case tg_table_schema when 'hr' then hr.campus_limit(new.org_id) when 'fin' then fin.campus_limit(new.org_id)
                                when 'desk' then desk.campus_limit(new.org_id) end;
  if v_lim is null then return new; end if;
  if cardinality(new.campuses) = 0 then new.campuses := (select array_agg(c order by c) from unnest(v_lim) c); return new; end if;
  if exists (select 1 from unnest(new.campuses) c where not (c = any (v_lim))) then
    raise exception 'You can only give access to your own campuses';
  end if;
  return new;
end $$;
revoke all on function core._role_grant_campus_guard() from public, anon, authenticated;

drop trigger if exists campus_guard on hr.role_grant;
create trigger campus_guard before insert or update on hr.role_grant for each row execute function core._role_grant_campus_guard();
drop trigger if exists campus_guard on fin.role_grant;
create trigger campus_guard before insert or update on fin.role_grant for each row execute function core._role_grant_campus_guard();
drop trigger if exists campus_guard on desk.role_grant;
create trigger campus_guard before insert or update on desk.role_grant for each row execute function core._role_grant_campus_guard();

-- ---------------------------------------------------------------- the screens: read and set
-- {campuses: [{id, name}], grants: [{user_id, role, campuses}], mine: [..] | null}; null for people who may not see roles.
create or replace function hr.role_campus_info(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when hr.is_hr_admin(p_org) or hr.has_role(p_org, 'owner') then jsonb_build_object(
    'campuses', core.org_campus_choices(p_org, 'hr'),
    'grants', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'role', g.role, 'campuses', to_jsonb(g.campuses)))
                          from hr.role_grant g where g.org_id = p_org), '[]'::jsonb),
    'mine', to_jsonb(hr.campus_limit(p_org))) end
$$;

create or replace function fin.role_campus_info(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when fin.has_role(p_org, 'finance_head') or fin.has_role(p_org, 'owner') then jsonb_build_object(
    'campuses', core.org_campus_choices(p_org, 'finance'),
    'grants', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'role', g.role, 'campuses', to_jsonb(g.campuses)))
                          from fin.role_grant g where g.org_id = p_org), '[]'::jsonb),
    'mine', to_jsonb(fin.campus_limit(p_org))) end
$$;

create or replace function desk.role_campus_info(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when desk.has_role(p_org, 'desk_admin') or desk.has_role(p_org, 'owner') then jsonb_build_object(
    'campuses', core.org_campus_choices(p_org, 'desk'),
    'grants', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'role', g.role, 'campuses', to_jsonb(g.campuses)))
                          from desk.role_grant g where g.org_id = p_org), '[]'::jsonb),
    'mine', to_jsonb(desk.campus_limit(p_org))) end
$$;

-- Same people who may give the role may limit it. Every campus ticked (or none) = no limit.
create or replace function hr.set_role_campuses(p_org uuid, p_user uuid, p_role text, p_campuses bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[] := core.org_served_campuses(p_org, 'hr'); v bigint[];
begin
  if not (hr.has_role(p_org, 'owner') or (hr.has_role(p_org, 'hr_head') and p_role <> 'hr_head')) then
    raise exception 'Only the account owner can limit an HR Head; HR Heads limit the other roles';
  end if;
  v := coalesce((select array_agg(distinct c order by c) from unnest(p_campuses) c where c is not null), '{}');
  if v_all <@ v then v := '{}'; end if;
  update hr.role_grant set campuses = v where org_id = p_org and user_id = p_user and role = p_role;
  if not found then raise exception 'Role not found'; end if;
end $$;

create or replace function fin.set_role_campuses(p_org uuid, p_user uuid, p_role text, p_campuses bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[] := core.org_served_campuses(p_org, 'finance'); v bigint[];
begin
  if not (fin.has_role(p_org, 'owner') or (fin.has_role(p_org, 'finance_head') and p_role not in ('finance_head', 'approver'))) then
    raise exception 'Only the account owner can limit a Finance Head or an Approver; Finance Heads limit the other roles';
  end if;
  v := coalesce((select array_agg(distinct c order by c) from unnest(p_campuses) c where c is not null), '{}');
  if v_all <@ v then v := '{}'; end if;
  update fin.role_grant set campuses = v where org_id = p_org and user_id = p_user and role = p_role;
  if not found then raise exception 'Role not found'; end if;
end $$;

create or replace function desk.set_role_campuses(p_org uuid, p_user uuid, p_role text, p_campuses bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_all bigint[] := core.org_served_campuses(p_org, 'desk'); v bigint[];
begin
  if not (desk.has_role(p_org, 'owner') or (desk.has_role(p_org, 'desk_admin') and p_role <> 'desk_admin')) then
    raise exception 'Only the account owner can limit a desk admin; desk admins limit the other roles';
  end if;
  v := coalesce((select array_agg(distinct c order by c) from unnest(p_campuses) c where c is not null), '{}');
  if v_all <@ v then v := '{}'; end if;
  update desk.role_grant set campuses = v where org_id = p_org and user_id = p_user and role = p_role;
  if not found then raise exception 'Role not found'; end if;
end $$;

revoke all on function hr.campus_limit(uuid), hr._campus_limited(), hr._campus_keys(), hr.role_campus_info(uuid), hr.set_role_campuses(uuid, uuid, text, bigint[]),
  fin.campus_limit(uuid), fin._campus_limited(), fin._campus_keys(), fin.role_campus_info(uuid), fin.set_role_campuses(uuid, uuid, text, bigint[]),
  desk.campus_limit(uuid), desk._campus_limited(), desk._campus_keys(), desk.role_campus_info(uuid), desk.set_role_campuses(uuid, uuid, text, bigint[])
  from public, anon;
grant execute on function hr.campus_limit(uuid), hr._campus_limited(), hr._campus_keys(), hr.role_campus_info(uuid), hr.set_role_campuses(uuid, uuid, text, bigint[]),
  fin.campus_limit(uuid), fin._campus_limited(), fin._campus_keys(), fin.role_campus_info(uuid), fin.set_role_campuses(uuid, uuid, text, bigint[]),
  desk.campus_limit(uuid), desk._campus_limited(), desk._campus_keys(), desk.role_campus_info(uuid), desk.set_role_campuses(uuid, uuid, text, bigint[])
  to authenticated, service_role;

-- ================================================================ HR enforcement
alter table hr.location add column if not exists campus_id bigint;

create or replace function hr._location_campus_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.campus_id is not null and (tg_op = 'INSERT' or new.campus_id is distinct from old.campus_id)
     and not (new.campus_id = any (core.org_served_campuses(new.org_id, 'hr'))) then
    raise exception 'Choose a campus this organisation serves';
  end if;
  return new;
end $$;
revoke all on function hr._location_campus_check() from public, anon, authenticated;
drop trigger if exists campus_check on hr.location;
create trigger campus_check before insert or update of campus_id on hr.location for each row execute function hr._location_campus_check();

-- one employee row, for a limited person (p_keys = hr._campus_keys(), worked out once per query)
create or replace function hr._emp_campus_ok(p_org uuid, p_emp bigint, p_loc bigint, p_user uuid, p_mgr bigint, p_keys text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_user = auth.uid(), false)
      or (p_mgr is not null and p_mgr = hr.my_employee(p_org))
      or exists (select 1 from hr.location l where l.id = p_loc and l.org_id = p_org and l.campus_id is not null
                   and (p_org::text || ':' || l.campus_id) = any (p_keys))
      or exists (select 1 from core.link_staff s where s.hr_org = p_org and s.employee_id = p_emp
                   and (p_org::text || ':' || s.school_id) = any (p_keys))
$$;

create or replace function hr._emp_id_campus_ok(p_org uuid, p_emp bigint, p_keys text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select hr._emp_campus_ok(e.org_id, e.id, e.location_id, e.user_id, e.manager_id, p_keys)
                     from hr.employee e where e.id = p_emp and e.org_id = p_org), false)
$$;

-- every employee a limited person may see in one organisation (for the list functions), in one pass
create or replace function hr._limit_emp_ids(p_org uuid) returns bigint[]
language sql stable security definer set search_path = '' as $$
  with lim as (select hr.campus_limit(p_org) a), me as (select hr.my_employee(p_org) id)
  select coalesce(array_agg(e.id), '{}') from hr.employee e cross join lim cross join me
   where e.org_id = p_org and (
         lim.a is null or e.id = me.id or e.manager_id = me.id
      or e.location_id in (select l.id from hr.location l where l.org_id = p_org and l.campus_id = any (lim.a))
      or e.id in (select s.employee_id from core.link_staff s where s.hr_org = p_org and s.school_id = any (lim.a)))
$$;

revoke all on function hr._emp_campus_ok(uuid, bigint, bigint, uuid, bigint, text[]), hr._emp_id_campus_ok(uuid, bigint, text[]), hr._limit_emp_ids(uuid)
  from public, anon;
grant execute on function hr._emp_campus_ok(uuid, bigint, bigint, uuid, bigint, text[]), hr._emp_id_campus_ok(uuid, bigint, text[]), hr._limit_emp_ids(uuid)
  to authenticated, service_role;

drop policy if exists campus_limit on hr.employee;
create policy campus_limit on hr.employee as restrictive for all to authenticated
  using (org_id <> all ((select hr._campus_limited())::uuid[])
         or hr._emp_campus_ok(org_id, id, location_id, user_id, manager_id, (select hr._campus_keys())));
drop policy if exists campus_limit on hr.attendance;
create policy campus_limit on hr.attendance as restrictive for all to authenticated
  using (org_id <> all ((select hr._campus_limited())::uuid[]) or hr._emp_id_campus_ok(org_id, employee_id, (select hr._campus_keys())));
drop policy if exists campus_limit on hr.leave_request;
create policy campus_limit on hr.leave_request as restrictive for all to authenticated
  using (org_id <> all ((select hr._campus_limited())::uuid[]) or hr._emp_id_campus_ok(org_id, employee_id, (select hr._campus_keys())));

-- The pay / payroll / attendance list functions: the original keeps its body under a new name (server only); the public name
-- answers everything for people with no limit, and only their campuses' employees for a limited person.
do $w$
declare r record; v_oid oid; v_args text; v_res text; v_vol text; v_all text;
begin
  for r in select * from (values
    ('pay_people', 'uuid', 'p_org', 'p_org'),
    ('payroll_people', 'uuid', 'p_org', 'p_org'),
    ('payroll_register', 'bigint, boolean', 'p_run, p_lines', '(select pr.org_id from hr.payroll_run pr where pr.id = p_run)'),
    ('attendance_summary', 'uuid, date', 'p_org, p_month', 'p_org'),
    ('team_leave', 'uuid, date, date', 'p_org, p_from, p_to', 'p_org')) t(fn, sig, call, org)
  loop
    v_all := '_' || r.fn || '_all';
    if to_regprocedure('hr.' || v_all || '(' || r.sig || ')') is null then
      execute format('alter function hr.%I(%s) rename to %I', r.fn, r.sig, v_all);
    end if;
    v_oid := to_regprocedure('hr.' || v_all || '(' || r.sig || ')');
    select pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
           case p.provolatile when 's' then 'stable' when 'i' then 'stable' else 'volatile' end
      into v_args, v_res, v_vol from pg_proc p where p.oid = v_oid;
    execute format($f$create or replace function hr.%I(%s) returns %s language plpgsql %s security definer set search_path = '' as $b$
declare v_lim bigint[] := hr.campus_limit(%s); v_ids bigint[];
begin
  if v_lim is null then return query select * from hr.%I(%s); return; end if;
  v_ids := hr._limit_emp_ids(%s);
  return query select x.* from hr.%I(%s) x where x.employee_id = any (v_ids);
end $b$$f$, r.fn, v_args, v_res, v_vol, r.org, v_all, r.call, r.org, v_all, r.call);
    execute format('revoke all on function hr.%I(%s) from public, anon, authenticated', v_all, r.sig);
    execute format('grant execute on function hr.%I(%s) to service_role', v_all, r.sig);
    execute format('revoke all on function hr.%I(%s) from public, anon', r.fn, r.sig);
    execute format('grant execute on function hr.%I(%s) to authenticated, service_role', r.fn, r.sig);
  end loop;
end $w$;

commit;
