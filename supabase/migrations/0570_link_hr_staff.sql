-- 0570 People links, part 1 (LINK-B): CampusTwin staff <-> Eternity HR employee (link campustwin_hr_staff).
--
-- When an institution has both products and switches the link on, HR is the staff master:
--   core.link_staff        one CampusTwin staff record <-> one HR employee. Made only by (a) the same employee code,
--                          unique on both sides of the account, (b) the same login (a CampusTwin staff membership and the
--                          HR employee point at the same auth user, which HR links only for proven logins), or (c) the
--                          office's confirmation on the staff matching screen. Never by email.
--   core.link_staff_offer  a new HR employee offered to CampusTwin (office adds or links them), or a new CampusTwin
--                          staff member offered to HR (HR adds or links them). Ignored offers stay ignored.
--   HR -> CampusTwin       on every relevant HR change (event employee.changed, thin: the handler reads the current HR
--                          values through hr.link_employee_snapshot): name, phone and exit (left -> CampusTwin left_on,
--                          the staff record is kept, never deleted); designation and department are shown in CampusTwin
--                          with a "from HR" badge. Email is NOT copied: in CampusTwin it grants sign-in.
--   Read-only              while linked and on, CampusTwin refuses changes to name, phone and leaving date.
-- Parts 2-3 (0571, 0572) add departments (CampusTwin master) and leave (HR master).
-- Columns that hold an HR organisation are called hr_org (not org_id) on purpose: the HR demo wipe clears every core
-- table that has org_id; the nightly tidy (0572) re-finds employees by code after a rebuild.

begin;

select core.link_register('campustwin_hr_staff', 'campustwin', 'hr', 'Staff from HR',
  'HR is the staff master. CampusTwin staff are linked to HR employees by employee code, the same sign-in, or the office''s confirmation. Name, phone, designation, department and exits come from HR; approved HR leave marks a teacher away for substitutions; CampusTwin departments become HR''s department list.',
  '{}'::jsonb, 10::smallint);

create table if not exists core.link_staff (
  id              bigint generated always as identity primary key,
  account_id      uuid not null references core.institution_account(id) on delete cascade,
  school_id       bigint not null,
  staff_id        bigint not null unique references public.staff(id) on delete cascade,
  hr_org          uuid not null,
  employee_id     bigint not null,
  employee_code   text not null,
  matched_by      text not null check (matched_by in ('code', 'login', 'office')),
  hr_name         text,
  hr_designation  text,
  hr_department   text,
  hr_status       text,
  exited          boolean not null default false,
  prior           jsonb not null default '{}'::jsonb,
  linked_by_email text,
  created_at      timestamptz not null default now(),
  synced_at       timestamptz,
  unique (hr_org, employee_id)
);
create index if not exists link_staff_account on core.link_staff (account_id);
create index if not exists link_staff_school on core.link_staff (school_id);
alter table core.link_staff enable row level security;
revoke all on core.link_staff from public, anon, authenticated;
grant select on core.link_staff to service_role;

create table if not exists core.link_staff_offer (
  id               bigint generated always as identity primary key,
  account_id       uuid not null references core.institution_account(id) on delete cascade,
  direction        text not null check (direction in ('to_campustwin', 'to_hr')),
  school_id        bigint,
  staff_id         bigint references public.staff(id) on delete cascade,
  hr_org           uuid,
  employee_id      bigint,
  name             text not null check (char_length(name) between 1 and 200),
  code             text,
  detail           text,
  status           text not null default 'pending' check (status in ('pending', 'ignored', 'done')),
  created_at       timestamptz not null default now(),
  decided_at       timestamptz,
  decided_by_email text,
  check ((direction = 'to_campustwin' and hr_org is not null and employee_id is not null)
      or (direction = 'to_hr' and staff_id is not null and school_id is not null))
);
create unique index if not exists link_staff_offer_emp on core.link_staff_offer (hr_org, employee_id) where direction = 'to_campustwin';
create unique index if not exists link_staff_offer_staff on core.link_staff_offer (staff_id) where direction = 'to_hr';
create index if not exists link_staff_offer_pending on core.link_staff_offer (account_id, direction) where status = 'pending';
alter table core.link_staff_offer enable row level security;
revoke all on core.link_staff_offer from public, anon, authenticated;
grant select on core.link_staff_offer to service_role;

-- ------------------------------------------------------------ read functions each product offers (no cross-table reads)
create or replace function hr.link_employee_snapshot(p_org uuid, p_employee bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', e.id, 'org', e.org_id, 'code', e.code, 'name', e.full_name, 'phone', e.phone, 'user_id', e.user_id,
           'status', e.status, 'date_of_joining', e.date_of_joining, 'date_of_leaving', e.date_of_leaving, 'gender', e.gender,
           'category', e.staff_category, 'designation', g.name, 'department', d.name)
  from hr.employee e left join hr.designation g on g.id = e.designation_id left join hr.department d on d.id = e.department_id
  where e.org_id = p_org and e.id = p_employee
$$;

create or replace function hr.link_roster(p_org uuid)
returns table (id bigint, code text, name text, user_id uuid, status text, designation text, department text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.code, e.full_name, e.user_id, e.status, g.name, d.name
  from hr.employee e left join hr.designation g on g.id = e.designation_id left join hr.department d on d.id = e.department_id
  where e.org_id = p_org
$$;

create or replace function public.link_staff_snapshot(p_staff bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'school_id', s.school_id, 'code', s.employee_code, 'name', s.full_name, 'phone', s.phone,
           'email', s.email, 'role', s.role, 'gender', s.gender, 'joined_on', s.joined_on, 'left_on', s.left_on,
           'campus', (select sc.name from public.school sc where sc.id = s.school_id),
           'user_id', (select m.user_id from public.person_membership m where m.staff_id = s.id and m.school_id = s.school_id and m.user_id is not null order by m.id limit 1))
  from public.staff s where s.id = p_staff
$$;

create or replace function public.link_staff_roster(p_school bigint)
returns table (id bigint, code text, name text, user_id uuid, role text, left_on date, phone text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.employee_code, s.full_name,
         (select m.user_id from public.person_membership m where m.staff_id = s.id and m.school_id = s.school_id and m.user_id is not null order by m.id limit 1),
         s.role::text, s.left_on, s.phone
  from public.staff s where s.school_id = p_school
$$;

-- ------------------------------------------------------------ applying HR values to a CampusTwin staff record
-- Name, phone (when HR has one) and exit. Designation and department are kept on the link row for display.
create or replace function public.link_hr_staff_apply(p_staff bigint, p_snap jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare l core.link_staff; v_left boolean := (p_snap ->> 'status') = 'left'; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into l from core.link_staff where staff_id = p_staff;
  if not found or p_snap is null then return; end if;
  perform set_config('link.applying', 'on', true);
  update public.staff s set
    full_name = coalesce(nullif(left(btrim(p_snap ->> 'name'), 150), ''), s.full_name),
    phone = coalesce(nullif(left(btrim(p_snap ->> 'phone'), 20), ''), s.phone),
    left_on = case when v_left then coalesce(s.left_on, (p_snap ->> 'date_of_leaving')::date, v_today)
                   when l.exited then null else s.left_on end
  where s.id = p_staff
    and (s.full_name, s.phone, s.left_on) is distinct from (
         coalesce(nullif(left(btrim(p_snap ->> 'name'), 150), ''), s.full_name),
         coalesce(nullif(left(btrim(p_snap ->> 'phone'), 20), ''), s.phone),
         case when v_left then coalesce(s.left_on, (p_snap ->> 'date_of_leaving')::date, v_today) when l.exited then null else s.left_on end);
  perform set_config('link.applying', 'off', true);
  update core.link_staff set employee_code = coalesce(p_snap ->> 'code', employee_code), hr_name = p_snap ->> 'name',
         hr_designation = p_snap ->> 'designation', hr_department = p_snap ->> 'department', hr_status = p_snap ->> 'status',
         exited = v_left, synced_at = now()
   where id = l.id;
end $$;

-- ------------------------------------------------------------ pairing (the only way a link row is made)
create or replace function core.link_staff_pair(p_account uuid, p_staff bigint, p_hr_org uuid, p_employee bigint, p_by text,
                                                p_actor_email text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_s jsonb := public.link_staff_snapshot(p_staff); v_e jsonb := hr.link_employee_snapshot(p_hr_org, p_employee); v_id bigint;
begin
  if v_s is null or v_e is null then raise exception 'That staff member or employee no longer exists'; end if;
  if (v_s ->> 'school_id')::bigint not in (select core.account_schools(p_account)) or p_hr_org not in (select core.account_orgs(p_account, 'hr')) then
    raise exception 'Both records must belong to this institution';
  end if;
  if exists (select 1 from core.link_staff where staff_id = p_staff) then raise exception 'That staff member is already linked'; end if;
  if exists (select 1 from core.link_staff where hr_org = p_hr_org and employee_id = p_employee) then raise exception 'That employee is already linked'; end if;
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

-- A CampusTwin staff member for this HR employee: same code (unique in the account on both sides) or the same login.
create or replace function core.link_staff_find(p_account uuid, p_hr_org uuid, p_emp jsonb, out staff_id bigint, out matched_by text)
language plpgsql stable security definer set search_path = '' as $$
declare v_code text := lower(btrim(p_emp ->> 'code')); v_user uuid := (p_emp ->> 'user_id')::uuid; v_n int;
begin
  if v_code is not null and v_code <> ''
     and (select count(*) from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_roster(o) r where lower(btrim(r.code)) = v_code) = 1 then
    select count(*), min(r.id) into v_n, staff_id
      from core.account_schools(p_account) s cross join lateral public.link_staff_roster(s) r
     where lower(btrim(r.code)) = v_code and (r.left_on is null or r.left_on > current_date)
       and not exists (select 1 from core.link_staff l where l.staff_id = r.id);
    if v_n = 1 then matched_by := 'code'; return; end if;
  end if;
  staff_id := null;
  if v_user is not null then
    select count(distinct r.id), min(r.id) into v_n, staff_id
      from core.account_schools(p_account) s cross join lateral public.link_staff_roster(s) r
     where r.user_id = v_user and (r.left_on is null or r.left_on > current_date)
       and not exists (select 1 from core.link_staff l where l.staff_id = r.id);
    if v_n = 1 then matched_by := 'login'; return; end if;
  end if;
  staff_id := null; matched_by := null;
end $$;

-- An HR employee for this CampusTwin staff member (same rules, the other way).
create or replace function core.link_employee_find(p_account uuid, p_staff jsonb, out hr_org uuid, out employee_id bigint, out matched_by text)
language plpgsql stable security definer set search_path = '' as $$
declare v_code text := lower(btrim(p_staff ->> 'code')); v_user uuid := (p_staff ->> 'user_id')::uuid; v_n int;
begin
  if v_code is not null and v_code <> ''
     and (select count(*) from core.account_schools(p_account) s cross join lateral public.link_staff_roster(s) r where lower(btrim(r.code)) = v_code) = 1 then
    select count(*), (array_agg(o))[1], min(r.id) into v_n, hr_org, employee_id
      from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_roster(o) r
     where lower(btrim(r.code)) = v_code and r.status <> 'left'
       and not exists (select 1 from core.link_staff l where l.hr_org = o and l.employee_id = r.id);
    if v_n = 1 then matched_by := 'code'; return; end if;
  end if;
  hr_org := null; employee_id := null;
  if v_user is not null then
    select count(*), (array_agg(o))[1], min(r.id) into v_n, hr_org, employee_id
      from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_roster(o) r
     where r.user_id = v_user and r.status <> 'left'
       and not exists (select 1 from core.link_staff l where l.hr_org = o and l.employee_id = r.id);
    if v_n = 1 then matched_by := 'login'; return; end if;
  end if;
  hr_org := null; employee_id := null; matched_by := null;
end $$;

-- Set-based matching for a whole account (the "Find matches" button, switch-on, nightly): code first, then login.
create or replace function core.link_staff_automatch(p_account uuid, p_actor_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m record; n_code int := 0; n_login int := 0;
begin
  if not core.link_on(p_account, 'campustwin_hr_staff') then return jsonb_build_object('skipped', 'link off'); end if;
  drop table if exists pg_temp._ls_ct; drop table if exists pg_temp._ls_hr;
  create temp table _ls_ct on commit drop as
    select r.id, lower(btrim(r.code)) code, r.user_id from core.account_schools(p_account) s cross join lateral public.link_staff_roster(s) r
     where (r.left_on is null or r.left_on > current_date) and not exists (select 1 from core.link_staff l where l.staff_id = r.id);
  create temp table _ls_hr on commit drop as
    select o as org, r.id, lower(btrim(r.code)) code, r.user_id from core.account_orgs(p_account, 'hr') o cross join lateral hr.link_roster(o) r
     where r.status <> 'left' and not exists (select 1 from core.link_staff l where l.hr_org = o and l.employee_id = r.id);
  for m in
    select c.id staff_id, h.org, h.id emp_id, 'code'::text mby from _ls_ct c join _ls_hr h on h.code = c.code
     where c.code <> '' and (select count(*) from _ls_ct c2 where c2.code = c.code) = 1 and (select count(*) from _ls_hr h2 where h2.code = c.code) = 1
    union all
    select c.id, h.org, h.id, 'login' from _ls_ct c join _ls_hr h on h.user_id = c.user_id
     where (c.code is null or c.code = '' or c.code not in (select code from _ls_hr where code is not null))
       and (select count(*) from _ls_ct c2 where c2.user_id = c.user_id) = 1 and (select count(*) from _ls_hr h2 where h2.user_id = c.user_id) = 1
  loop
    begin
      perform core.link_staff_pair(p_account, m.staff_id, m.org, m.emp_id, m.mby, p_actor_email);
      if m.mby = 'code' then n_code := n_code + 1; else n_login := n_login + 1; end if;
    exception when others then null;  -- already linked by the other rule in this run
    end;
  end loop;
  return jsonb_build_object('code', n_code, 'login', n_login);
end $$;

-- ------------------------------------------------------------ sources
-- HR: one thin event per employee and transaction; the handler reads the current values (order-safe, retry-safe).
create or replace function hr.link_people_employee_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r hr.employee := case when tg_op = 'DELETE' then old else new end;
begin
  if tg_op = 'UPDATE' and (new.code, new.full_name, new.phone, new.user_id, new.status, new.date_of_leaving, new.designation_id, new.department_id)
                          is not distinct from (old.code, old.full_name, old.phone, old.user_id, old.status, old.date_of_leaving, old.designation_id, old.department_id) then
    return null;
  end if;
  perform core.emit_link_event(r.org_id, 'hr', 'employee.changed', jsonb_build_object('employee_id', r.id),
                               'employee.changed:' || r.id || ':' || txid_current() || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  return null;
exception when others then
  raise warning 'link event for employee % not stored: %', r.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_people on hr.employee;
create trigger zz_link_people after insert or update or delete on hr.employee for each row execute function hr.link_people_employee_emit();

-- CampusTwin: a new staff member is offered to HR.
create or replace function public.link_people_staff_emit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform core.emit_link_event_school(new.school_id, 'campustwin', 'staff.added', jsonb_build_object('staff_id', new.id),
                                      'staff.added:' || new.id);
  return null;
exception when others then
  raise warning 'link event for staff % not stored: %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_people on public.staff;
create trigger zz_link_people after insert on public.staff for each row execute function public.link_people_staff_emit();

-- ------------------------------------------------------------ handlers
-- CampusTwin receives HR employee changes.
create or replace function public.link_hr_employee(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := p_event.org_id; v_emp bigint := (p_event.payload ->> 'employee_id')::bigint; v_snap jsonb; l core.link_staff; f record;
begin
  if v_org is null or v_org not in (select core.account_orgs(p_event.account_id, 'hr')) then return jsonb_build_object('skipped', 'not an HR org of this account'); end if;
  v_snap := hr.link_employee_snapshot(v_org, v_emp);
  if v_snap is null then
    delete from core.link_staff where hr_org = v_org and employee_id = v_emp;
    delete from core.link_staff_offer where direction = 'to_campustwin' and hr_org = v_org and employee_id = v_emp and status = 'pending';
    return jsonb_build_object('removed', v_emp);
  end if;
  select * into l from core.link_staff where hr_org = v_org and employee_id = v_emp;
  if found then
    if l.school_id not in (select core.account_schools(p_event.account_id)) then return jsonb_build_object('skipped', 'campus not in this account'); end if;
    perform public.link_hr_staff_apply(l.staff_id, v_snap);
    return jsonb_build_object('updated', l.staff_id);
  end if;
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
  insert into core.link_staff_offer (account_id, direction, hr_org, employee_id, name, code, detail)
  values (p_event.account_id, 'to_campustwin', v_org, v_emp, left(v_snap ->> 'name', 200), v_snap ->> 'code',
          left(concat_ws(' · ', v_snap ->> 'designation', v_snap ->> 'department'), 300))
  on conflict (hr_org, employee_id) where direction = 'to_campustwin'
  do update set name = excluded.name, code = excluded.code, detail = excluded.detail, account_id = excluded.account_id;
  return jsonb_build_object('offered', v_emp);
end $$;

-- HR receives new CampusTwin staff.
create or replace function hr.link_ct_staff(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_staff bigint := (p_event.payload ->> 'staff_id')::bigint; v_snap jsonb; f record; v_org uuid;
begin
  v_snap := public.link_staff_snapshot(v_staff);
  if v_snap is null then return jsonb_build_object('skipped', 'staff removed'); end if;
  if (v_snap ->> 'school_id')::bigint not in (select core.account_schools(p_event.account_id)) then return jsonb_build_object('skipped', 'campus not in this account'); end if;
  if exists (select 1 from core.link_staff where staff_id = v_staff) then return jsonb_build_object('skipped', 'already linked'); end if;
  if (v_snap ->> 'left_on') is not null and (v_snap ->> 'left_on')::date <= current_date then return jsonb_build_object('skipped', 'has left'); end if;
  select * into f from core.link_employee_find(p_event.account_id, v_snap);
  if f.employee_id is not null then
    perform core.link_staff_pair(p_event.account_id, v_staff, f.hr_org, f.employee_id, f.matched_by, null);
    return jsonb_build_object('linked', f.employee_id, 'by', f.matched_by);
  end if;
  select o into v_org from core.account_orgs(p_event.account_id, 'hr') o order by o limit 1;
  if v_org is null then return jsonb_build_object('skipped', 'no HR org'); end if;
  insert into core.link_staff_offer (account_id, direction, school_id, staff_id, hr_org, name, code, detail)
  values (p_event.account_id, 'to_hr', (v_snap ->> 'school_id')::bigint, v_staff, v_org, left(v_snap ->> 'name', 200), v_snap ->> 'code',
          left(concat_ws(' · ', replace(v_snap ->> 'role', '_', ' '), v_snap ->> 'campus'), 300))
  on conflict (staff_id) where direction = 'to_hr' do nothing;
  return jsonb_build_object('offered', v_staff);
end $$;

revoke all on function hr.link_employee_snapshot(uuid, bigint), hr.link_roster(uuid), public.link_staff_snapshot(bigint),
  public.link_staff_roster(bigint), public.link_hr_staff_apply(bigint, jsonb),
  core.link_staff_pair(uuid, bigint, uuid, bigint, text, text), core.link_staff_find(uuid, uuid, jsonb),
  core.link_employee_find(uuid, jsonb), core.link_staff_automatch(uuid, text),
  hr.link_people_employee_emit(), public.link_people_staff_emit(),
  public.link_hr_employee(core.link_event), hr.link_ct_staff(core.link_event) from public, anon, authenticated, service_role;

select core.link_register_handler('employee.changed', 'campustwin_hr_staff', 'campustwin', 'public.link_hr_employee');
select core.link_register_handler('staff.added', 'campustwin_hr_staff', 'hr', 'hr.link_ct_staff');

-- ------------------------------------------------------------ CampusTwin: HR-owned fields are read-only while linked
create or replace function public.link_hr_staff_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('link.applying', true), '') = 'on'
     or (new.full_name, new.phone, new.left_on) is not distinct from (old.full_name, old.phone, old.left_on) then
    return new;
  end if;
  if exists (select 1 from core.link_staff l where l.staff_id = old.id) and core.link_on_school(old.school_id, 'campustwin_hr_staff') then
    raise exception 'Name, phone and leaving date of this staff member come from Eternity HR. Change them there.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.link_hr_staff_guard() from public, anon, authenticated, service_role;
drop trigger if exists zz_link_hr_guard on public.staff;
create trigger zz_link_hr_guard before update on public.staff for each row execute function public.link_hr_staff_guard();

-- ------------------------------------------------------------ screens: the staff matching page (CampusTwin and HR)
-- CampusTwin: head, ERP coordinator or the office of the current campus. HR: HR admins of the org (not the Eternity operator).
create or replace function core.link_staff_ctx(p_product text, p_org uuid, out account_id uuid, out school_id bigint, out hr_org uuid, out email text)
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  if auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return; end if;
  select u.email into email from auth.users u where u.id = auth.uid();
  if p_product = 'campustwin' then
    school_id := public.current_school_id();
    select s.org_id into v_org from public.school s where s.id = school_id;
    if v_org is null or not (core.link_can_manage('campustwin', v_org) or coalesce(app.is_admin_scope(), false)) then school_id := null; return; end if;
    account_id := core.account_of_org(v_org);
  elsif p_product = 'hr' then
    if p_org is null or not coalesce(hr.is_admin(p_org), false) then return; end if;
    hr_org := p_org; account_id := core.account_of_org(p_org);
  end if;
end $$;
revoke all on function core.link_staff_ctx(text, uuid) from public, anon, authenticated, service_role;

create or replace function public.link_staff_panel(p_product text, p_org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
      'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'code', o.code, 'detail', o.detail, 'created_at', o.created_at) order by o.created_at desc, o.id)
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
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'code', o.code, 'detail', o.detail, 'created_at', o.created_at) order by o.created_at desc, o.id)
               from (select * from core.link_staff_offer where hr_org = c.hr_org and direction = 'to_hr' and status = 'pending' order by created_at desc limit 500) o), '[]'::jsonb),
    'free', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code) order by r.name)
               from hr.link_roster(c.hr_org) r
              where r.status <> 'left' and not exists (select 1 from core.link_staff l where l.hr_org = c.hr_org and l.employee_id = r.id)), '[]'::jsonb),
    'waiting_other', (select count(*) from core.link_staff_offer where account_id = c.account_id and direction = 'to_campustwin' and status = 'pending'));
end $$;

-- Actions: match | offer_all | pair (offer + staff/employee) | add (offer, CampusTwin: role) | ignore (offer) | unpair (link)
-- Returns null when done, or a message to show.
create or replace function public.link_staff_act(p_product text, p_org uuid, p_action text, p_args jsonb default '{}'::jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare c record; o core.link_staff_offer; l core.link_staff; v_snap jsonb; v_id bigint; v_code text; v_res jsonb; v_n int;
  v_offer bigint := nullif(p_args ->> 'offer', '')::bigint; v_role text := coalesce(nullif(p_args ->> 'role', ''), 'subject_teacher');
begin
  select * into c from core.link_staff_ctx(p_product, p_org);
  if c.account_id is null then return 'Only the office, the head or the ERP coordinator (CampusTwin) or HR admins can do this.'; end if;
  if not core.link_on(c.account_id, 'campustwin_hr_staff') then return 'Switch the link on first, in Settings > Linked products.'; end if;

  if p_action = 'match' then
    v_res := core.link_staff_automatch(c.account_id, c.email);
    insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
    values (coalesce(c.hr_org, (select s.org_id from public.school s where s.id = c.school_id)), p_product, auth.uid(), c.email, 'link.staff_matched', 'link', 'campustwin_hr_staff', v_res);
    return 'Linked ' || coalesce((v_res ->> 'code')::int, 0) || ' by employee code and ' || coalesce((v_res ->> 'login')::int, 0) || ' by sign-in.';
  end if;

  if p_action = 'offer_all' then
    if p_product = 'campustwin' then
      insert into core.link_staff_offer (account_id, direction, hr_org, employee_id, name, code, detail)
      select c.account_id, 'to_campustwin', ho, r.id, left(r.name, 200), r.code, left(concat_ws(' · ', r.designation, r.department), 300)
        from core.account_orgs(c.account_id, 'hr') ho cross join lateral hr.link_roster(ho) r
       where r.status <> 'left' and not exists (select 1 from core.link_staff x where x.hr_org = ho and x.employee_id = r.id)
       limit 2000
      on conflict (hr_org, employee_id) where direction = 'to_campustwin' do nothing;
    else
      insert into core.link_staff_offer (account_id, direction, school_id, staff_id, hr_org, name, code, detail)
      select c.account_id, 'to_hr', s, r.id, c.hr_org, left(r.name, 200), r.code,
             left(concat_ws(' · ', replace(r.role, '_', ' '), (select sc.name from public.school sc where sc.id = s)), 300)
        from core.account_schools(c.account_id) s cross join lateral public.link_staff_roster(s) r
       where (r.left_on is null or r.left_on > current_date) and not exists (select 1 from core.link_staff x where x.staff_id = r.id)
       limit 2000
      on conflict (staff_id) where direction = 'to_hr' do nothing;
    end if;
    get diagnostics v_n = row_count;
    return v_n || ' new to review.';
  end if;

  if p_action = 'unpair' then
    select * into l from core.link_staff where id = nullif(p_args ->> 'link', '')::bigint and account_id = c.account_id
       and ((p_product = 'campustwin' and school_id = c.school_id) or (p_product = 'hr' and hr_org = c.hr_org));
    if not found then return 'That link was not found.'; end if;
    delete from core.link_staff where id = l.id;
    insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
    values (coalesce(c.hr_org, (select s.org_id from public.school s where s.id = c.school_id)), p_product, auth.uid(), c.email, 'link.staff_unpaired', 'link_staff', l.id::text,
            jsonb_build_object('staff', l.staff_id, 'employee', l.employee_id));
    return null;
  end if;

  -- the rest act on an offer addressed to this product
  select * into o from core.link_staff_offer where id = v_offer and account_id = c.account_id and status = 'pending'
     and ((p_product = 'campustwin' and direction = 'to_campustwin') or (p_product = 'hr' and direction = 'to_hr' and hr_org = c.hr_org));
  if not found then return 'That suggestion was not found or was already handled.'; end if;

  if p_action = 'ignore' then
    update core.link_staff_offer set status = 'ignored', decided_at = now(), decided_by_email = c.email where id = o.id;
    return null;
  end if;

  begin
    if p_action = 'pair' and p_product = 'campustwin' then
      v_id := nullif(p_args ->> 'staff', '')::bigint;
      if not exists (select 1 from public.staff s where s.id = v_id and s.school_id = c.school_id) then return 'Choose a staff member of this campus.'; end if;
      perform core.link_staff_pair(c.account_id, v_id, o.hr_org, o.employee_id, 'office', c.email);
    elsif p_action = 'pair' and p_product = 'hr' then
      v_id := nullif(p_args ->> 'employee', '')::bigint;
      perform core.link_staff_pair(c.account_id, o.staff_id, c.hr_org, v_id, 'office', c.email);
    elsif p_action = 'add' and p_product = 'campustwin' then
      if v_role not in ('subject_teacher', 'class_teacher', 'office', 'transport', 'support') then return 'Choose a role.'; end if;
      v_snap := hr.link_employee_snapshot(o.hr_org, o.employee_id);
      if v_snap is null then return 'That employee is no longer in HR.'; end if;
      v_code := nullif(btrim(v_snap ->> 'code'), '');
      if exists (select 1 from public.staff s where s.school_id = c.school_id and s.employee_code = v_code) then v_code := null; end if;
      insert into public.staff (school_id, full_name, employee_code, phone, role, gender, joined_on)
      values (c.school_id, left(v_snap ->> 'name', 150), v_code, nullif(left(v_snap ->> 'phone', 20), ''), v_role::public.staff_role,
              case when v_snap ->> 'gender' in ('male', 'female', 'other') then v_snap ->> 'gender' end, (v_snap ->> 'date_of_joining')::date)
      returning id into v_id;
      perform core.link_staff_pair(c.account_id, v_id, o.hr_org, o.employee_id, 'office', c.email);
    elsif p_action = 'add' and p_product = 'hr' then
      v_snap := public.link_staff_snapshot(o.staff_id);
      if v_snap is null then return 'That staff member is no longer in CampusTwin.'; end if;
      v_code := coalesce(nullif(btrim(v_snap ->> 'code'), ''), 'CT' || o.staff_id);
      if exists (select 1 from hr.employee e where e.org_id = c.hr_org and lower(e.code) = lower(v_code)) then v_code := 'CT' || o.staff_id; end if;
      if exists (select 1 from hr.employee e where e.org_id = c.hr_org and lower(e.code) = lower(v_code)) then return 'Employee code ' || v_code || ' is already used in HR. Link to that employee instead.'; end if;
      insert into hr.employee (org_id, code, full_name, phone, gender, date_of_joining, staff_category)
      values (c.hr_org, left(v_code, 30), left(v_snap ->> 'name', 150), nullif(left(v_snap ->> 'phone', 20), ''),
              case when v_snap ->> 'gender' in ('male', 'female', 'other') then v_snap ->> 'gender' end, (v_snap ->> 'joined_on')::date,
              case when v_snap ->> 'role' in ('subject_teacher', 'class_teacher', 'principal') then 'teaching' else 'non_teaching' end)
      returning id into v_id;
      perform core.link_staff_pair(c.account_id, o.staff_id, c.hr_org, v_id, 'office', c.email);
    else
      return 'Unknown action.';
    end if;
  exception when others then
    return sqlerrm;
  end;
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (coalesce(c.hr_org, (select s.org_id from public.school s where s.id = c.school_id)), p_product, auth.uid(), c.email,
          'link.staff_' || p_action, 'link_staff_offer', o.id::text, jsonb_build_object('offer', o.id, 'record', v_id));
  return null;
end $$;

-- "from HR" badges: linked staff of the signed-in person's campus (any staff may see the badge; data is display-only).
create or replace function public.link_staff_badges() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or app.my_staff_id() is null
                or not core.link_on_school(public.current_school_id(), 'campustwin_hr_staff') then '[]'::jsonb
         else coalesce((select jsonb_agg(jsonb_build_object('staff_id', l.staff_id, 'designation', l.hr_designation, 'department', l.hr_department,
                         'code', l.employee_code, 'exited', l.exited))
                         from core.link_staff l where l.school_id = public.current_school_id()), '[]'::jsonb) end
$$;

revoke all on function public.link_staff_panel(text, uuid), public.link_staff_act(text, uuid, text, jsonb), public.link_staff_badges() from public, anon;
grant execute on function public.link_staff_panel(text, uuid), public.link_staff_act(text, uuid, text, jsonb), public.link_staff_badges() to authenticated;

commit;
notify pgrst, 'reload schema';
