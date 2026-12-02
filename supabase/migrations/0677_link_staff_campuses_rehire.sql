-- 0677 Links (campustwin_hr_staff), owner's recommended defaults:
--   * One HR employee may be linked to several CampusTwin staff records, one per campus (a teacher at two separate campuses).
--     core.link_staff is unique per (HR org, employee, campus) instead of per employee. Matching by employee code now needs the
--     code to be unique at that campus (not across the account), and an employee already linked at another campus can be
--     matched again. HR changes (name, phone, leaving) reach every linked campus record.
--   * Rehire as a new HR record (HR 0662 sets employee.previous_employee_id): the new record is offered to CampusTwin with
--     "Possible rehire of <name>" and, when the office (or automatic matching) pairs it with the staff record the earlier HR
--     record was linked to, that link MOVES to the new record (no second staff record, leaving date cleared from HR).
-- Rebased on the LIVE definitions (0570/0571/0576: link_staff_pair, link_employee_find, link_staff_automatch, link_hr_employee,
-- hr.link_employee_snapshot).

begin;

alter table core.link_staff drop constraint if exists link_staff_hr_org_employee_id_key;
create unique index if not exists link_staff_employee_campus on core.link_staff (hr_org, employee_id, school_id);
create index if not exists link_staff_employee on core.link_staff (hr_org, employee_id);

create or replace function hr.link_employee_snapshot(p_org uuid, p_employee bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'org', e.org_id, 'code', e.code, 'name', e.full_name, 'phone', e.phone, 'user_id', e.user_id,
           'status', e.status, 'date_of_joining', e.date_of_joining, 'date_of_leaving', e.date_of_leaving, 'gender', e.gender,
           'category', e.staff_category, 'designation', g.name, 'department', d.name, 'previous_employee_id', e.previous_employee_id)
  from hr.employee e left join hr.designation g on g.id = e.designation_id left join hr.department d on d.id = e.department_id
  where e.org_id = p_org and e.id = p_employee
$$;

create or replace function core.link_staff_pair(p_account uuid, p_staff bigint, p_hr_org uuid, p_employee bigint, p_by text, p_actor_email text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_s jsonb := public.link_staff_snapshot(p_staff); v_e jsonb := hr.link_employee_snapshot(p_hr_org, p_employee); v_id bigint; l core.link_staff;
begin
  if v_s is null or v_e is null then raise exception 'That staff member or employee no longer exists'; end if;
  if (v_s ->> 'school_id')::bigint not in (select core.account_schools(p_account)) or p_hr_org not in (select core.account_orgs(p_account, 'hr')) then
    raise exception 'Both records must belong to this institution';
  end if;
  select * into l from core.link_staff where staff_id = p_staff;
  if l.id is not null then
    -- 0677: a rehire (new HR record pointing to the earlier one this staff member was linked to) moves the link
    if l.hr_org = p_hr_org and l.employee_id is distinct from p_employee and (v_e ->> 'previous_employee_id')::bigint = l.employee_id then
      update core.link_staff set employee_id = p_employee, employee_code = v_e ->> 'code', matched_by = case when p_by in ('code', 'login', 'office') then p_by else 'office' end,
             linked_by_email = coalesce(p_actor_email, linked_by_email)
       where id = l.id;
      update core.link_staff_offer set status = 'done', decided_at = now(), decided_by_email = coalesce(p_actor_email, 'automatic')
       where status = 'pending' and direction = 'to_campustwin' and hr_org = p_hr_org and employee_id = p_employee;
      perform public.link_hr_staff_apply(p_staff, v_e);
      return l.id;
    end if;
    raise exception 'That staff member is already linked';
  end if;
  if exists (select 1 from core.link_staff where hr_org = p_hr_org and employee_id = p_employee and school_id = (v_s ->> 'school_id')::bigint) then
    raise exception 'That employee is already linked at this campus';
  end if;
  insert into core.link_staff (account_id, school_id, staff_id, hr_org, employee_id, employee_code, matched_by, prior, linked_by_email)
  values (p_account, (v_s ->> 'school_id')::bigint, p_staff, p_hr_org, p_employee, v_e ->> 'code', p_by,
          jsonb_build_object('name', v_s ->> 'name', 'phone', v_s ->> 'phone', 'left_on', v_s ->> 'left_on'), p_actor_email)
  returning id into v_id;
  update core.link_staff_offer set status = 'done', decided_at = now(), decided_by_email = coalesce(p_actor_email, 'automatic')
   where status = 'pending' and ((direction = 'to_campustwin' and hr_org = p_hr_org and employee_id = p_employee)
                                  or (direction = 'to_hr' and staff_id = p_staff));
  perform public.link_hr_staff_apply(p_staff, v_e);
  return v_id;
end $$;

-- CampusTwin staff -> HR employee: the code must be unique at that campus; an employee linked at ANOTHER campus may match
create or replace function core.link_employee_find(p_account uuid, p_staff jsonb, out hr_org uuid, out employee_id bigint, out matched_by text)
returns record language plpgsql stable security definer set search_path = '' as $$
declare v_code text := lower(btrim(p_staff ->> 'code')); v_user uuid := (p_staff ->> 'user_id')::uuid; v_n int; v_school bigint := (p_staff ->> 'school_id')::bigint;
begin
  if v_code is not null and v_code <> ''
     and (select count(*) from public.link_staff_roster(v_school) r where lower(btrim(r.code)) = v_code) = 1 then
    select count(*), (array_agg(o))[1], min(r.id) into v_n, hr_org, employee_id
      from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_roster(o) r
     where lower(btrim(r.code)) = v_code and r.status <> 'left'
       and not exists (select 1 from core.link_staff l where l.hr_org = o and l.employee_id = r.id and l.school_id = v_school);
    if v_n = 1 then matched_by := 'code'; return; end if;
  end if;
  hr_org := null; employee_id := null;
  if v_user is not null then
    select count(*), (array_agg(o))[1], min(r.id) into v_n, hr_org, employee_id
      from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_roster(o) r
     where r.user_id = v_user and r.status <> 'left'
       and not exists (select 1 from core.link_staff l where l.hr_org = o and l.employee_id = r.id and l.school_id = v_school);
    if v_n = 1 then matched_by := 'login'; return; end if;
  end if;
  hr_org := null; employee_id := null; matched_by := null;
end $$;

create or replace function core.link_staff_automatch(p_account uuid, p_actor_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m record; n_code int := 0; n_login int := 0;
begin
  if not core.link_on(p_account, 'campustwin_hr_staff') then return jsonb_build_object('skipped', 'link off'); end if;
  drop table if exists pg_temp._ls_ct; drop table if exists pg_temp._ls_hr;
  create temp table _ls_ct on commit drop as
    select r.id, s as school_id, lower(btrim(r.code)) code, r.user_id from core.account_schools(p_account) s cross join lateral public.link_staff_roster(s) r
     where (r.left_on is null or r.left_on > current_date) and not exists (select 1 from core.link_staff l where l.staff_id = r.id);
  create temp table _ls_hr on commit drop as
    select o as org, r.id, lower(btrim(r.code)) code, r.user_id from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_roster(o) r
     where r.status <> 'left';
  for m in
    -- 0677: unique per campus on the CampusTwin side; the employee may already be linked at another campus
    select c.id staff_id, h.org, h.id emp_id, 'code'::text mby from _ls_ct c join _ls_hr h on h.code = c.code
     where c.code <> '' and (select count(*) from _ls_ct c2 where c2.code = c.code and c2.school_id = c.school_id) = 1
       and (select count(*) from _ls_hr h2 where h2.code = c.code) = 1
       and not exists (select 1 from core.link_staff l where l.hr_org = h.org and l.employee_id = h.id and l.school_id = c.school_id)
    union all
    select c.id, h.org, h.id, 'login' from _ls_ct c join _ls_hr h on h.user_id = c.user_id
     where (c.code is null or c.code = '' or c.code not in (select code from _ls_hr where code is not null))
       and (select count(*) from _ls_ct c2 where c2.user_id = c.user_id and c2.school_id = c.school_id) = 1 and (select count(*) from _ls_hr h2 where h2.user_id = c.user_id) = 1
       and not exists (select 1 from core.link_staff l where l.hr_org = h.org and l.employee_id = h.id and l.school_id = c.school_id)
  loop
    begin
      perform core.link_staff_pair(p_account, m.staff_id, m.org, m.emp_id, m.mby, p_actor_email);
      if m.mby = 'code' then n_code := n_code + 1; else n_login := n_login + 1; end if;
    exception when others then null;  -- already linked by the other rule in this run
    end;
  end loop;
  return jsonb_build_object('code', n_code, 'login', n_login);
end $$;

create or replace function public.link_hr_employee(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := p_event.org_id; v_emp bigint := (p_event.payload ->> 'employee_id')::bigint; v_snap jsonb; l core.link_staff; f record; n int := 0;
  v_prev core.link_staff; v_detail text;
begin
  if v_org is null or v_org not in (select core.account_orgs(p_event.account_id, 'hr')) then return jsonb_build_object('skipped', 'not an HR org of this account'); end if;
  v_snap := hr.link_employee_snapshot(v_org, v_emp);
  if v_snap is null then
    delete from core.link_staff where hr_org = v_org and employee_id = v_emp;
    delete from core.link_staff_offer where direction = 'to_campustwin' and hr_org = v_org and employee_id = v_emp and status = 'pending';
    return jsonb_build_object('removed', v_emp);
  end if;
  -- 0677: every campus record linked to this employee follows HR
  for l in select * from core.link_staff where hr_org = v_org and employee_id = v_emp loop
    if l.school_id in (select core.account_schools(p_event.account_id)) then
      perform public.link_hr_staff_apply(l.staff_id, v_snap);
      n := n + 1;
    end if;
  end loop;
  if n > 0 then return jsonb_build_object('updated', n); end if;
  if exists (select 1 from core.link_staff where hr_org = v_org and employee_id = v_emp) then return jsonb_build_object('skipped', 'campus not in this account'); end if;
  if v_snap ->> 'status' = 'left' then
    update core.link_staff_offer set status = 'ignored', decided_at = now(), decided_by_email = 'left in HR'
     where direction = 'to_campustwin' and hr_org = v_org and employee_id = v_emp and status = 'pending';
    return jsonb_build_object('skipped', 'employee has left');
  end if;
  select * into f from core.link_staff_find(p_event.account_id, v_org, v_snap);
  if f.staff_id is not null then
    perform core.link_staff_pair(p_event.account_id, f.staff_id, v_org, v_emp, f.matched_by, null);
    return jsonb_build_object('linked', f.staff_id, 'by', f.matched_by);
  end if;
  -- 0677: a rehire of someone whose earlier HR record was linked: say so on the offer (the office confirms; the link then moves)
  select * into v_prev from core.link_staff where hr_org = v_org and employee_id = (v_snap ->> 'previous_employee_id')::bigint order by id limit 1;
  v_detail := left(concat_ws(' · ', case when v_prev.id is not null then 'Possible rehire of ' || coalesce(v_prev.hr_name, 'staff #' || v_prev.staff_id)
                                                                         || coalesce(' (earlier code ' || v_prev.employee_code || ')', '') end,
                               v_snap ->> 'designation', v_snap ->> 'department'), 300);
  insert into core.link_staff_offer (account_id, direction, hr_org, employee_id, name, code, detail)
  values (p_event.account_id, 'to_campustwin', v_org, v_emp, left(v_snap ->> 'name', 200), v_snap ->> 'code', v_detail)
  on conflict (hr_org, employee_id) where direction = 'to_campustwin'
  do update set name = excluded.name, code = excluded.code, detail = excluded.detail, account_id = excluded.account_id;
  return jsonb_build_object('offered', v_emp, 'possible_rehire', v_prev.staff_id);
end $$;

-- the staff matching screen shows "rehire of" with a one-click link
CREATE OR REPLACE FUNCTION public.link_staff_panel(p_product text, p_org uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c record;
begin
  select * into c from core.link_staff_ctx(p_product, p_org);
  if c.account_id is null then return jsonb_build_object('can_manage', false); end if;
  if p_product = 'campustwin' then
    return jsonb_build_object('can_manage', true, 'on', core.link_on(c.account_id, 'campustwin_hr_staff'),
      'linked', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'staff_id', l.staff_id, 'name', r.name, 'code', l.employee_code,
                   'designation', l.hr_designation, 'department', l.hr_department, 'status', l.hr_status, 'by', l.matched_by,
                   'exited', l.exited, 'synced_at', l.synced_at) order by r.name)
                 from core.link_staff l join public.link_staff_roster(c.school_id) r on r.id = l.staff_id where l.school_id = c.school_id), '[]'::jsonb),
      'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'code', o.code, 'detail', o.detail, 'created_at', o.created_at,
                   -- 0677: the staff record at this campus whose earlier HR record this new one replaces (a rehire)
                   'rehire_staff_id', (select l.staff_id from core.link_staff l where l.school_id = c.school_id and l.hr_org = o.hr_org
                                          and l.employee_id = (hr.link_employee_snapshot(o.hr_org, o.employee_id) ->> 'previous_employee_id')::bigint limit 1),
                   'rehire_staff_name', (select l.hr_name from core.link_staff l where l.school_id = c.school_id and l.hr_org = o.hr_org
                                          and l.employee_id = (hr.link_employee_snapshot(o.hr_org, o.employee_id) ->> 'previous_employee_id')::bigint limit 1))
                   order by o.created_at desc, o.id)
                 from (select * from core.link_staff_offer where account_id = c.account_id and direction = 'to_campustwin' and status = 'pending' order by created_at desc limit 500) o), '[]'::jsonb),
      'free', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code) order by r.name)
                 from public.link_staff_roster(c.school_id) r
                where (r.left_on is null or r.left_on > current_date) and not exists (select 1 from core.link_staff l where l.staff_id = r.id)), '[]'::jsonb),
      'waiting_other', (select count(*) from core.link_staff_offer where account_id = c.account_id and direction = 'to_hr' and status = 'pending'));
  end if;
  return jsonb_build_object('can_manage', true, 'on', core.link_on(c.account_id, 'campustwin_hr_staff'),
    'linked', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'employee_id', l.employee_id, 'name', l.hr_name, 'code', l.employee_code,
                 'staff_name', (public.link_staff_snapshot(l.staff_id) ->> 'name'), 'campus', (public.link_staff_snapshot(l.staff_id) ->> 'campus'),
                 'by', l.matched_by, 'exited', l.exited) order by l.hr_name)
               from core.link_staff l where l.hr_org = c.hr_org), '[]'::jsonb),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'code', o.code, 'detail', o.detail, 'created_at', o.created_at,
                   -- 0677: the staff record at this campus whose earlier HR record this new one replaces (a rehire)
                   'rehire_staff_id', (select l.staff_id from core.link_staff l where l.school_id = c.school_id and l.hr_org = o.hr_org
                                          and l.employee_id = (hr.link_employee_snapshot(o.hr_org, o.employee_id) ->> 'previous_employee_id')::bigint limit 1),
                   'rehire_staff_name', (select l.hr_name from core.link_staff l where l.school_id = c.school_id and l.hr_org = o.hr_org
                                          and l.employee_id = (hr.link_employee_snapshot(o.hr_org, o.employee_id) ->> 'previous_employee_id')::bigint limit 1))
                   order by o.created_at desc, o.id)
               from (select * from core.link_staff_offer where hr_org = c.hr_org and direction = 'to_hr' and status = 'pending' order by created_at desc limit 500) o), '[]'::jsonb),
    'free', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code) order by r.name)
               from hr.link_roster(c.hr_org) r
              where r.status <> 'left' and not exists (select 1 from core.link_staff l where l.hr_org = c.hr_org and l.employee_id = r.id)), '[]'::jsonb),
    'waiting_other', (select count(*) from core.link_staff_offer where account_id = c.account_id and direction = 'to_campustwin' and status = 'pending'));
end $function$;

revoke all on function hr.link_employee_snapshot(uuid, bigint), core.link_staff_pair(uuid, bigint, uuid, bigint, text, text),
  core.link_employee_find(uuid, jsonb), core.link_staff_automatch(uuid, text), public.link_hr_employee(core.link_event)
  from public, anon, authenticated, service_role;

commit;
