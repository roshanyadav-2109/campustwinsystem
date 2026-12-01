-- 0571 People links, part 2 (LINK-B): departments. With campustwin_hr_staff on, CampusTwin is the department master:
-- every CampusTwin department (any campus of the account) becomes an HR department of the same name in each HR org of
-- the account, through core.link_department. Renames follow; a department removed in CampusTwin is only unlinked in HR
-- (employees may still point at it). Linked HR departments cannot be renamed or removed in HR while the link is on.
-- Several campuses with the same department name share one HR department (HR names are unique per org).

begin;

create table if not exists core.link_department (
  id                 bigint generated always as identity primary key,
  account_id         uuid not null references core.institution_account(id) on delete cascade,
  school_id          bigint not null,
  ct_department_id   bigint not null references public.department(id) on delete cascade,
  hr_org             uuid not null,
  hr_department_id   bigint not null,
  hr_department_name text not null,
  created_at         timestamptz not null default now(),
  unique (ct_department_id, hr_org)
);
create index if not exists link_department_hr on core.link_department (hr_org, hr_department_id);
create index if not exists link_department_account on core.link_department (account_id);
alter table core.link_department enable row level security;
revoke all on core.link_department from public, anon, authenticated;
grant select on core.link_department to service_role;

create or replace function public.link_department_snapshot(p_department bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', d.id, 'school_id', d.school_id, 'code', d.code, 'name', d.name) from public.department d where d.id = p_department
$$;

create or replace function public.link_department_roster(p_school bigint) returns table (id bigint, name text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.name from public.department d where d.school_id = p_school
$$;

-- source: any department change at a campus
create or replace function public.link_people_department_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := case when tg_op = 'DELETE' then old.id else new.id end;
        v_school bigint := case when tg_op = 'DELETE' then old.school_id else new.school_id end;
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name then return null; end if;
  perform core.emit_link_event_school(v_school, 'campustwin', 'department.changed', jsonb_build_object('department_id', v_id),
                                      'department.changed:' || v_id || ':' || txid_current() || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  return null;
exception when others then
  raise warning 'link event for department % not stored: %', v_id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_people on public.department;
create trigger zz_link_people after insert or update or delete on public.department for each row execute function public.link_people_department_emit();

-- HR side: find or make the HR department for one CampusTwin department in one HR org (state-based, idempotent).
create or replace function hr.link_department_put(p_account uuid, p_org uuid, p_snap jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l core.link_department; v_name text := left(btrim(p_snap ->> 'name'), 120); v_cur text; v_id bigint;
begin
  select * into l from core.link_department where ct_department_id = (p_snap ->> 'id')::bigint and hr_org = p_org;
  if found then
    select d.name into v_cur from hr.department d where d.id = l.hr_department_id and d.org_id = p_org;
    if v_cur = v_name then return l.hr_department_id; end if;
    if v_cur is not null
       and not exists (select 1 from core.link_department x where x.hr_org = p_org and x.hr_department_id = l.hr_department_id and x.id <> l.id)
       and not exists (select 1 from hr.department d where d.org_id = p_org and lower(d.name) = lower(v_name) and d.id <> l.hr_department_id) then
      perform set_config('link.applying', 'on', true);
      update hr.department set name = v_name where id = l.hr_department_id and org_id = p_org;
      perform set_config('link.applying', 'off', true);
      update core.link_department set hr_department_name = v_name where id = l.id;
      return l.hr_department_id;
    end if;
  end if;
  select d.id into v_id from hr.department d where d.org_id = p_org and lower(d.name) = lower(v_name) order by d.id limit 1;
  if v_id is null then
    insert into hr.department (org_id, name) values (p_org, v_name) returning id into v_id;
  end if;
  insert into core.link_department (account_id, school_id, ct_department_id, hr_org, hr_department_id, hr_department_name)
  values (p_account, (p_snap ->> 'school_id')::bigint, (p_snap ->> 'id')::bigint, p_org, v_id, v_name)
  on conflict (ct_department_id, hr_org) do update set hr_department_id = excluded.hr_department_id, hr_department_name = excluded.hr_department_name,
    account_id = excluded.account_id;
  return v_id;
end $$;

create or replace function hr.link_ct_department(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_dep bigint := (p_event.payload ->> 'department_id')::bigint; v_snap jsonb; v_org uuid; n int := 0;
begin
  v_snap := public.link_department_snapshot(v_dep);
  if v_snap is null then
    delete from core.link_department where ct_department_id = v_dep;
    return jsonb_build_object('unlinked', v_dep);
  end if;
  if (v_snap ->> 'school_id')::bigint not in (select core.account_schools(p_event.account_id)) then return jsonb_build_object('skipped', 'campus not in this account'); end if;
  for v_org in select o from core.account_orgs(p_event.account_id, 'hr') o loop
    perform hr.link_department_put(p_event.account_id, v_org, v_snap);
    n := n + 1;
  end loop;
  return jsonb_build_object('department', v_dep, 'hr_orgs', n);
end $$;

-- Backfill (switch-on, "Sync now", nightly): one event per CampusTwin department of the account.
create or replace function core.link_departments_send(p_account uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not core.link_on(p_account, 'campustwin_hr_staff') then return 0; end if;
  for r in select s, d.id from core.account_schools(p_account) s cross join lateral public.link_department_roster(s) d limit 2000 loop
    if core.emit_link_event_school(r.s, 'campustwin', 'department.changed', jsonb_build_object('department_id', r.id),
                                   'department.changed:' || r.id || ':' || txid_current() || ':sync:' || (extract(epoch from clock_timestamp()) * 1000000)::bigint) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- HR: linked departments are read-only while the link is on
create or replace function hr.link_department_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('link.applying', true), '') = 'on' or (tg_op = 'UPDATE' and new.name is not distinct from old.name) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if exists (select 1 from core.link_department l where l.hr_org = old.org_id and l.hr_department_id = old.id)
     and core.link_on_org(old.org_id, 'campustwin_hr_staff') then
    raise exception 'This department comes from CampusTwin. Rename or remove it there.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists zz_link_guard on hr.department;
create trigger zz_link_guard before update or delete on hr.department for each row execute function hr.link_department_guard();

-- HR screens: which departments carry the "from CampusTwin" badge (HR members of the org only).
create or replace function public.link_hr_department_badges(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or not exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active')
                or not core.link_on_org(p_org, 'campustwin_hr_staff') then '[]'::jsonb
         else coalesce((select jsonb_agg(distinct l.hr_department_id) from core.link_department l where l.hr_org = p_org), '[]'::jsonb) end
$$;

revoke all on function public.link_department_snapshot(bigint), public.link_department_roster(bigint), public.link_people_department_emit(),
  hr.link_department_put(uuid, uuid, jsonb), hr.link_ct_department(core.link_event), core.link_departments_send(uuid),
  hr.link_department_guard() from public, anon, authenticated, service_role;
revoke all on function public.link_hr_department_badges(uuid) from public, anon;
grant execute on function public.link_hr_department_badges(uuid) to authenticated;

select core.link_register_handler('department.changed', 'campustwin_hr_staff', 'hr', 'hr.link_ct_department');

commit;
notify pgrst, 'reload schema';
