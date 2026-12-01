-- =============================================================================
-- 0314: Eternity Operations (ops.campustwin.org), package A: the unit and scope model every Ops area uses.
--
-- CONTRACT for packages B-E (frozen; add, never change):
--   public.ops_unit (id, school_id, kind, name, code, parent_id, legacy_ref, active, created_at)
--     kind: hostel | block | mess | library | route_group | gate | store | facility_zone | asset_store
--     parent_id: ONE level only (block -> hostel, reading room -> library); a unit and its parent share an area.
--     legacy_ref: public.hostel.id for kind hostel (kept in step by triggers on public.hostel).
--     code 'MAIN': the per-campus "Main" unit of a kind, made by app.ops_main_unit(school, kind) (use it to backfill columns).
--   public.ops_unit_staff (unit_id, staff_id, unit_role head|staff|viewer, starts_on, ends_on): staff of ONE unit
--     (and of its child units). legacy = true marks the mirror of public.hostel.warden_staff_id.
--   public.ops_role_grant (staff_id, role, starts_on, ends_on): area heads, who see every unit of their area.
--     roles: ops_head (all areas) | hostel_head | mess_head | transport_head | library_head | front_desk_head (front_desk + gate)
--            | facilities_head (facilities + assets) | inventory_head (inventory + assets)
--   Areas: hostel, mess, transport, library, front_desk, gate, inventory, facilities, assets.
--     app.ops_area(kind) -> area: hostel/block -> hostel, mess, library, route_group -> transport, gate, store -> inventory,
--     facility_zone -> facilities, asset_store -> assets.
--   Read and write are DIFFERENT predicates (management and the principal read more than they may change):
--     app.ops_head(area)            read-level head: principal, office, management, grant/position holders, legacy heads
--                                   (transport head flag/position, librarian position).
--     app.ops_manages(area)         write-level head: office; principal except transport and library (today's rules);
--                                   grant/position holders; legacy heads. NEVER management.
--     app.ops_head_areas(p_write)   both of the above as text[] in one call (use this inside set-based SQL).
--     app.my_ops_unit_ids(p_min)    bigint[] of unit ids I may use at level p_min ('viewer' = read, 'staff' = write,
--                                   'head' = run the unit): area heads get every unit of their area, others the units
--                                   (and child units) they are assigned to. Write levels only count active units.
--     app.ops_in_unit(unit, p_min default 'viewer')  one-unit check for RPCs.
--     app.my_ops_units(kind)        setof bigint, for list filtering.
--     app.ops_admin()               manages units, unit staff and grants: office, ERP coordinator, principal, ops_head.
--   RLS TEMPLATE for every new Ops table with a unit_id column (argument-free, so it is evaluated once per statement):
--     create policy tenant_isolation on public.X as restrictive for all to authenticated
--       using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
--     create policy ops_unit_read  on public.X for select to authenticated using (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
--     create policy ops_unit_write on public.X for all to authenticated
--       using (unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
--     index (school_id, unit_id). Area-wide tables with no unit: using ((select app.ops_head('<area>'))) /
--     ((select app.ops_manages('<area>'))).
--   AUDIT: select app.ops_audit_attach('public.X'); (CampusTwin's access log, public.log_change) on every new table;
--     sensitive actions inside SECURITY DEFINER RPCs also call app.ops_audit_write(area, unit, action, entity, id, label, detail).
--   Shell: public.ops_nav() (one call: roles, areas, units, school, modules); public.ops_my_institutions() (picker).
--   Files: keys ops/<campus>/<area>/<unit or 0>/... (apps/ops lib/r2.ts); failed deletes and upload links go in
--     public.ops_file_purge via ops_file_note (lib/r2-queue.ts); a saved row's RPC calls app.ops_file_used(key)
--     (or the server action calls public.ops_file_used(key) after the save), else the file is deleted after 24 hours.
-- Institution: Ops sends the x-campustwin-school header (public.requested_school_id, 0273-era), so current_school_id()
-- is the chosen membership; university central admins keep their profile.active_campus_id switch.
-- =============================================================================
begin;

-- ---------------------------------------------------------------- 1. access types and position titles
alter table public.position_title drop constraint if exists position_title_access_type_check;
alter table public.position_title add constraint position_title_access_type_check check (access_type in (
  'governing', 'head', 'deputy_head', 'registrar', 'finance_head', 'student_affairs', 'exams_head', 'exams_deputy', 'exams_staff',
  'confidential', 'evaluator', 'moderator', 'exam_centre', 'revaluation', 'dean', 'dept_head', 'programme_coord', 'faculty',
  'advisor', 'office_staff', 'service', 'transport_head', 'erp_coordinator', 'librarian', 'accreditation',
  -- 0314 Operations
  'warden', 'hostel_head', 'mess_head', 'front_desk', 'facilities_head', 'inventory_head', 'ops_head'));

-- The Operations titles for a campus that uses positions (colleges and universities). Never touches existing titles.
create or replace function app._ops_seed_titles(p_school bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.position_title (school_id, name, access_type, scope_level, sort)
  select p_school, x.name, x.t, 'campus', x.s from (values
    ('Operations Head', 'ops_head', 84), ('Chief Warden', 'hostel_head', 85), ('Hostel Warden', 'warden', 86),
    ('Mess Manager', 'mess_head', 87), ('Front Desk Officer', 'front_desk', 88), ('Facilities Manager', 'facilities_head', 89),
    ('Stores Officer', 'inventory_head', 90)) x(name, t, s)
  where not exists (select 1 from public.position_title p where p.school_id = p_school and p.name = x.name);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app._ops_seed_titles(bigint) from public, anon, authenticated;

do $$ declare s bigint;
begin
  for s in select distinct school_id from public.position_title loop perform app._ops_seed_titles(s); end loop;
end $$;

-- the product's own address can never become an institution's address
insert into core.reserved_name (name) values ('ops'), ('operations') on conflict do nothing;

-- ---------------------------------------------------------------- 2. tables
create table if not exists public.ops_unit (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  kind       text not null check (kind in ('hostel', 'block', 'mess', 'library', 'route_group', 'gate', 'store', 'facility_zone', 'asset_store')),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  code       text check (code is null or char_length(code) between 1 and 20),
  parent_id  bigint references public.ops_unit(id) on delete restrict,
  legacy_ref bigint,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_id, kind, name)
);
create unique index if not exists ops_unit_legacy on public.ops_unit (school_id, kind, legacy_ref) where legacy_ref is not null;
create unique index if not exists ops_unit_main on public.ops_unit (school_id, kind) where code = 'MAIN';
create index if not exists ops_unit_parent on public.ops_unit (parent_id) where parent_id is not null;

create table if not exists public.ops_unit_staff (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  unit_id    bigint not null references public.ops_unit(id) on delete cascade,
  staff_id   bigint not null references public.staff(id) on delete cascade,
  unit_role  text not null check (unit_role in ('head', 'staff', 'viewer')),
  starts_on  date not null default ((now() at time zone 'Asia/Kolkata')::date),
  ends_on    date,
  legacy     boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  unique (unit_id, staff_id, unit_role)
);
create index if not exists ops_unit_staff_staff on public.ops_unit_staff (school_id, staff_id);
create index if not exists ops_unit_staff_unit on public.ops_unit_staff (school_id, unit_id);

create table if not exists public.ops_role_grant (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  staff_id   bigint not null references public.staff(id) on delete cascade,
  role       text not null check (role in ('ops_head', 'hostel_head', 'mess_head', 'transport_head', 'library_head',
                                           'front_desk_head', 'facilities_head', 'inventory_head')),
  starts_on  date not null default ((now() at time zone 'Asia/Kolkata')::date),
  ends_on    date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  unique (school_id, staff_id, role)
);
create index if not exists ops_role_grant_staff on public.ops_role_grant (school_id, staff_id);

-- Sensitive Ops actions (pass approvals, fee posts, stock write-offs ...), written only by SECURITY DEFINER RPCs.
create table if not exists public.ops_audit (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  area       text,
  unit_id    bigint,
  action     text not null,
  entity     text,
  entity_id  text,
  label      text,
  detail     jsonb,
  ip         text,
  ua         text
);
create index if not exists ops_audit_school_at on public.ops_audit (school_id, at desc);
create index if not exists ops_audit_unit on public.ops_audit (school_id, unit_id, at desc) where unit_id is not null;

-- ---------------------------------------------------------------- 3. scope helpers
create or replace function app.ops_areas() returns text[]
language sql immutable set search_path = '' as $$
  select array['hostel', 'mess', 'transport', 'library', 'front_desk', 'gate', 'inventory', 'facilities', 'assets']
$$;

create or replace function app.ops_area(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case p_kind when 'hostel' then 'hostel' when 'block' then 'hostel' when 'mess' then 'mess' when 'library' then 'library'
    when 'route_group' then 'transport' when 'gate' then 'gate' when 'store' then 'inventory' when 'facility_zone' then 'facilities'
    when 'asset_store' then 'assets' end
$$;

create or replace function app._ops_level(p_role text) returns int
language sql immutable set search_path = '' as $$
  select case p_role when 'viewer' then 1 when 'staff' then 2 when 'head' then 3 else 99 end
$$;

-- areas a grant role or a position access type heads
create or replace function app._ops_role_areas(p_role text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_role
    when 'ops_head' then app.ops_areas()
    when 'hostel_head' then array['hostel'] when 'mess_head' then array['mess']
    when 'transport_head' then array['transport'] when 'library_head' then array['library'] when 'librarian' then array['library']
    when 'front_desk_head' then array['front_desk', 'gate']
    when 'facilities_head' then array['facilities', 'assets'] when 'inventory_head' then array['inventory', 'assets']
    else '{}'::text[] end
$$;

-- active grants and positions of the signed-in staff member in the current campus
create or replace function app._ops_my_grants() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct g.role), '{}') from public.ops_role_grant g
   where g.staff_id = app.my_staff_id() and g.school_id = public.current_school_id()
     and g.starts_on <= (now() at time zone 'Asia/Kolkata')::date
     and (g.ends_on is null or g.ends_on >= (now() at time zone 'Asia/Kolkata')::date)
$$;

-- Areas the signed-in person heads: p_write = false -> may read every unit of the area, true -> may change them.
create or replace function app.ops_head_areas(p_write boolean default false) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare v_all text[] := app.ops_areas(); g text[] := '{}'; r text;
begin
  if app.my_staff_id() is null then return '{}'; end if;
  if p_write then
    if coalesce(app.is_office(), false) then return v_all; end if;
    if coalesce(app.is_principal(), false) then
      g := array['hostel', 'mess', 'front_desk', 'gate', 'inventory', 'facilities', 'assets'];
    end if;
  elsif coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) then
    return v_all;
  end if;
  foreach r in array (app._ops_my_grants() || app.my_access_types()) loop g := g || app._ops_role_areas(r); end loop;
  if coalesce(app.is_transport_head(), false) then g := g || array['transport']; end if;
  return coalesce((select array_agg(distinct a order by a) from unnest(g) a where a = any(v_all)), '{}');
end $$;

create or replace function app.ops_head(p_area text) returns boolean
language sql stable security definer set search_path = '' as $$ select p_area = any(app.ops_head_areas(false)) $$;

create or replace function app.ops_manages(p_area text) returns boolean
language sql stable security definer set search_path = '' as $$ select p_area = any(app.ops_head_areas(true)) $$;

-- Units the signed-in person may use at level p_min (viewer = read, staff = write, head = run the unit).
create or replace function app.my_ops_unit_ids(p_min text default 'viewer') returns bigint[]
language sql stable security definer set search_path = '' as $$
  with me as (select app.my_staff_id() as staff, public.current_school_id() as school,
                     app.ops_head_areas(p_min <> 'viewer') as areas, (now() at time zone 'Asia/Kolkata')::date as today),
       mine as (select s.unit_id from public.ops_unit_staff s, me
                 where s.staff_id = me.staff and s.school_id = me.school and s.starts_on <= me.today
                   and (s.ends_on is null or s.ends_on >= me.today) and app._ops_level(s.unit_role) >= app._ops_level(p_min))
  select coalesce(array_agg(u.id order by u.id), '{}') from public.ops_unit u, me
   where me.staff is not null and u.school_id = me.school and (p_min = 'viewer' or u.active)
     and (app.ops_area(u.kind) = any(me.areas) or u.id in (select unit_id from mine) or u.parent_id in (select unit_id from mine))
$$;

create or replace function app.ops_in_unit(p_unit bigint, p_min text default 'viewer') returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(p_unit = any(app.my_ops_unit_ids(p_min)), false) $$;

create or replace function app.my_ops_units(p_kind text) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select u.id from public.ops_unit u where u.id = any(app.my_ops_unit_ids('viewer')) and u.kind = p_kind order by u.name
$$;

-- Manages units, unit staff and head grants: office, ERP coordinator, principal, Operations Head.
create or replace function app.ops_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.my_staff_id() is not null and (coalesce(app.is_office(), false) or coalesce(app.is_principal(), false)
    or coalesce(app.is_erp_coordinator(), false) or 'ops_head' = any(app._ops_my_grants()) or coalesce(app.has_access('ops_head'), false))
$$;

-- Operations roles of the signed-in person in the current campus. Empty = Operations is not for them.
create or replace function app.ops_roles() returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare v_staff bigint := app.my_staff_id(); r text[] := '{}';
begin
  if v_staff is null then return r; end if;
  r := app._ops_my_grants()
    || coalesce((select array_agg(t) from unnest(app.my_access_types()) t
                  where t in ('warden', 'hostel_head', 'mess_head', 'front_desk', 'facilities_head', 'inventory_head', 'ops_head', 'librarian', 'transport_head')), '{}');
  if coalesce(app.is_transport_head(), false) then r := r || 'transport_head'::text; end if;
  if coalesce(app.is_office(), false) then r := r || 'office'::text; end if;
  if coalesce(app.is_principal(), false) then r := r || 'principal'::text; end if;
  if coalesce(app.is_management(), false) then r := r || 'management'::text; end if;
  if coalesce(app.is_erp_coordinator(), false) then r := r || 'erp'::text; end if;
  if app.my_staff_role()::text = 'transport' then r := r || 'crew'::text; end if;
  if exists (select 1 from public.ops_unit_staff s where s.staff_id = v_staff and s.school_id = public.current_school_id()
              and s.starts_on <= (now() at time zone 'Asia/Kolkata')::date
              and (s.ends_on is null or s.ends_on >= (now() at time zone 'Asia/Kolkata')::date)) then
    r := r || 'unit_staff'::text;
  end if;
  return coalesce((select array_agg(distinct x order by x) from unnest(r) x), '{}');
end $$;

-- Module switches for Ops areas: hostel, transport and library follow CampusTwin's own flags (off unless on); the
-- areas only Operations has (mess, front desk, gate, inventory, facilities, assets) are on unless switched off.
create or replace function app.ops_modules(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(a, case when a in ('hostel', 'transport', 'library') then coalesce((m ->> a)::boolean, false)
                                  else coalesce((m ->> a)::boolean, true) end)
  from (select coalesce(s.modules, '{}'::jsonb) m from public.school s where s.id = p_school) x, unnest(app.ops_areas()) a
$$;

-- The per-campus "Main" unit of a kind (made if missing): what B-E backfill their new unit columns to.
create or replace function app.ops_main_unit(p_school bigint, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if app.ops_area(p_kind) is null then raise exception 'Unknown unit kind %', p_kind; end if;
  select id into v from public.ops_unit where school_id = p_school and kind = p_kind and code = 'MAIN';
  if v is not null then return v; end if;
  insert into public.ops_unit (school_id, kind, name, code)
  values (p_school, p_kind, case p_kind when 'library' then 'Main Library' when 'route_group' then 'All routes' when 'gate' then 'Main Gate'
            when 'store' then 'Main Store' when 'mess' then 'Main Mess' when 'facility_zone' then 'Whole campus'
            when 'asset_store' then 'Main asset register' when 'hostel' then 'Main Hostel' else 'Main Block' end, 'MAIN')
  on conflict (school_id, kind, name) do update set code = 'MAIN' where public.ops_unit.code is null
  returning id into v;
  if v is null then select id into v from public.ops_unit where school_id = p_school and kind = p_kind and code = 'MAIN'; end if;
  return v;
end $$;

-- ---------------------------------------------------------------- 4. audit
-- The one writer of public.ops_audit (called from SECURITY DEFINER RPCs of B-E; not callable by users directly).
create or replace function app.ops_audit_write(p_area text, p_unit bigint, p_action text, p_entity text, p_entity_id text,
                                               p_label text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_school bigint := public.current_school_id(); v_name text;
begin
  if v_school is null then
    select u.school_id into v_school from public.ops_unit u where u.id = p_unit;
  end if;
  if v_school is null then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  select p.full_name into v_name from public.profile p where p.id = auth.uid();
  insert into public.ops_audit (school_id, actor_id, actor_name, area, unit_id, action, entity, entity_id, label, detail, ip, ua)
  values (v_school, auth.uid(), coalesce(v_name, case when auth.uid() is null then 'Eternity or system' else 'Unknown user' end),
          p_area, p_unit, left(p_action, 60), left(p_entity, 60), left(p_entity_id, 80), left(p_label, 160), p_detail,
          left(coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1)), 64), left(h ->> 'user-agent', 200));
end $$;

create or replace function app._ops_audit_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;  -- the school cascade
  raise exception 'The operations audit trail cannot be edited';
end $$;
drop trigger if exists ops_audit_no_change on public.ops_audit;
create trigger ops_audit_no_change before update or delete on public.ops_audit for each row execute function app._ops_audit_append_only();

-- Attaches CampusTwin's change log (public.log_change: audit_log + access_event) to an Ops table.
create or replace function app.ops_audit_attach(p_table regclass) returns void
language plpgsql set search_path = '' as $$
declare v_name text := (select c.relname from pg_class c where c.oid = p_table);
begin
  execute format('drop trigger if exists trg_log_change on %s', p_table);
  execute format('create trigger trg_log_change after insert or update or delete on %s for each row execute function public.log_change(%L)', p_table, v_name);
end $$;
revoke all on function app.ops_audit_attach(regclass) from public, anon, authenticated;
select app.ops_audit_attach('public.ops_unit'), app.ops_audit_attach('public.ops_unit_staff'), app.ops_audit_attach('public.ops_role_grant');

-- Demo logins (kv.demo) may not change who has access (like positions, 0255). Writes made by a trigger on another table
-- (a CampusTwin hostel's warden changing) still go through, so CampusTwin demos keep working.
create or replace function app._ops_demo_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if app.is_demo() and pg_trigger_depth() <= 1 then
    raise exception 'This is a demo account, so this change is switched off.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
do $$ declare t text;
begin
  foreach t in array array['ops_unit', 'ops_unit_staff', 'ops_role_grant'] loop
    execute format('drop trigger if exists ops_demo_guard on public.%I', t);
    execute format('create trigger ops_demo_guard before insert or update or delete on public.%I for each row execute function app._ops_demo_guard()', t);
  end loop;
end $$;

-- Rows hang together: a unit's parent is in the same campus and area, one level deep; staff and grants are of that campus.
create or replace function app._ops_unit_check() returns trigger language plpgsql set search_path = '' as $$
declare p public.ops_unit;
begin
  new.name := btrim(new.name);
  if new.parent_id is not null then
    select * into p from public.ops_unit where id = new.parent_id;
    if p.id is null or p.school_id <> new.school_id then raise exception 'The parent unit is not in this campus'; end if;
    if p.id = new.id then raise exception 'A unit cannot be its own parent'; end if;
    if app.ops_area(p.kind) <> app.ops_area(new.kind) then raise exception 'The parent unit must be of the same area'; end if;
    if p.parent_id is not null then raise exception 'Units go one level deep: choose a top-level unit as the parent'; end if;
    if tg_op = 'UPDATE' and exists (select 1 from public.ops_unit c where c.parent_id = new.id) then
      raise exception 'This unit has units under it, so it cannot go under another unit';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.school_id <> old.school_id then raise exception 'A unit cannot move to another campus'; end if;
  return new;
end $$;
drop trigger if exists ops_unit_check on public.ops_unit;
create trigger ops_unit_check before insert or update on public.ops_unit for each row execute function app._ops_unit_check();

create or replace function app._ops_staff_check() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'ops_unit_staff' then
    select u.school_id into new.school_id from public.ops_unit u where u.id = new.unit_id;
  end if;
  if not exists (select 1 from public.staff s where s.id = new.staff_id and s.school_id = new.school_id) then
    raise exception 'That staff member is not on this campus''s staff';
  end if;
  return new;
end $$;
drop trigger if exists ops_unit_staff_check on public.ops_unit_staff;
create trigger ops_unit_staff_check before insert or update on public.ops_unit_staff for each row execute function app._ops_staff_check();
drop trigger if exists ops_role_grant_check on public.ops_role_grant;
create trigger ops_role_grant_check before insert or update on public.ops_role_grant for each row execute function app._ops_staff_check();

-- ---------------------------------------------------------------- 5. CampusTwin hostels <-> hostel units
-- Every public.hostel has an ops_unit (kind hostel, legacy_ref = hostel.id); its warden_staff_id is mirrored as a legacy
-- head row (ops_unit_staff is the source of truth for Ops; the column stays the "primary warden" for old screens).
create or replace function app._ops_hostel_sync() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_unit bigint;
begin
  if tg_op = 'DELETE' then
    update public.ops_unit set active = false where school_id = old.school_id and kind = 'hostel' and legacy_ref = old.id;
    return old;
  end if;
  select id into v_unit from public.ops_unit where school_id = new.school_id and kind = 'hostel' and legacy_ref = new.id;
  if v_unit is null then
    insert into public.ops_unit (school_id, kind, name, legacy_ref) values (new.school_id, 'hostel', new.name, new.id)
    on conflict (school_id, kind, name) do update set legacy_ref = excluded.legacy_ref where public.ops_unit.legacy_ref is null
    returning id into v_unit;
    if v_unit is null then return new; end if;  -- a same-named hostel unit already tied to another hostel: leave it
  elsif tg_op = 'UPDATE' and new.name is distinct from old.name
        and not exists (select 1 from public.ops_unit x where x.school_id = new.school_id and x.kind = 'hostel' and x.name = new.name) then
    update public.ops_unit set name = new.name where id = v_unit;
  end if;
  if tg_op = 'INSERT' or new.warden_staff_id is distinct from old.warden_staff_id then
    delete from public.ops_unit_staff where unit_id = v_unit and legacy and staff_id is distinct from new.warden_staff_id;
    if new.warden_staff_id is not null then
      insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role, legacy, created_by)
      values (new.school_id, v_unit, new.warden_staff_id, 'head', true, null)
      on conflict (unit_id, staff_id, unit_role) do nothing;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists ops_hostel_sync on public.hostel;
create trigger ops_hostel_sync after insert or update of name, warden_staff_id or delete on public.hostel
  for each row execute function app._ops_hostel_sync();

-- ---------------------------------------------------------------- 6. backfill
-- one unit per existing hostel, its warden as the head
insert into public.ops_unit (school_id, kind, name, legacy_ref)
select h.school_id, 'hostel', h.name, h.id from public.hostel h
on conflict (school_id, kind, name) do nothing;
insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role, legacy, created_by)
select h.school_id, u.id, h.warden_staff_id, 'head', true, null
  from public.hostel h join public.ops_unit u on u.school_id = h.school_id and u.kind = 'hostel' and u.legacy_ref = h.id
 where h.warden_staff_id is not null
on conflict (unit_id, staff_id, unit_role) do nothing;
-- "Main" units where a campus already keeps records of that area, so old rows have a home once B-E add their columns
select app.ops_main_unit(x.school_id, 'library') from (select distinct school_id from public.library_book) x;
select app.ops_main_unit(x.school_id, 'route_group') from (select distinct school_id from public.route) x;
select app.ops_main_unit(x.school_id, 'gate') from (select school_id from public.visitor union select school_id from public.gate_pass) x;
select app.ops_main_unit(x.school_id, 'store') from (select distinct school_id from public.inventory_item) x;

-- ---------------------------------------------------------------- 7. row security
alter table public.ops_unit enable row level security;
alter table public.ops_unit_staff enable row level security;
alter table public.ops_role_grant enable row level security;
alter table public.ops_audit enable row level security;
do $$ declare t text;
begin
  foreach t in array array['ops_unit', 'ops_unit_staff', 'ops_role_grant', 'ops_audit'] loop
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    -- every change goes through the RPCs below (they check who may do it); the tables are read-only to sessions
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
drop policy if exists ops_unit_read on public.ops_unit;
create policy ops_unit_read on public.ops_unit for select to authenticated
  using (id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or (select app.ops_admin()));
drop policy if exists ops_unit_staff_read on public.ops_unit_staff;
create policy ops_unit_staff_read on public.ops_unit_staff for select to authenticated
  using (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or staff_id = (select app.my_staff_id()) or (select app.ops_admin()));
drop policy if exists ops_role_grant_read on public.ops_role_grant;
create policy ops_role_grant_read on public.ops_role_grant for select to authenticated
  using ((select app.ops_admin()) or (select app.is_management()) or staff_id = (select app.my_staff_id()));
drop policy if exists ops_audit_read on public.ops_audit;
create policy ops_audit_read on public.ops_audit for select to authenticated
  using ((select app.ops_admin()) or area = any ((select app.ops_head_areas(false))::text[]));

-- ---------------------------------------------------------------- 8. RPCs (shell and admin)
-- The shell in one call: who, which campus, roles, head areas, units, modules.
create or replace function public.ops_nav() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_staff bigint := app.my_staff_id(); v_school bigint := public.current_school_id(); v_roles text[]; v_read text[]; v_write text[];
        v_admin boolean; v_units jsonb; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_uni bigint; v_prof public.profile;
begin
  if v_staff is null or v_school is null then return null; end if;
  v_roles := app.ops_roles();
  if cardinality(v_roles) = 0 then return jsonb_build_object('roles', '[]'::jsonb); end if;
  v_read := app.ops_head_areas(false);
  v_write := app.ops_head_areas(true);
  v_admin := app.ops_admin();
  select * into v_prof from public.profile where id = auth.uid();
  with mine as (
    select s.unit_id, max(app._ops_level(s.unit_role)) lvl from public.ops_unit_staff s
     where s.staff_id = v_staff and s.school_id = v_school and s.starts_on <= v_today and (s.ends_on is null or s.ends_on >= v_today)
     group by s.unit_id)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'area', app.ops_area(u.kind), 'name', u.name, 'code', u.code,
           'parent_id', u.parent_id, 'active', u.active,
           'my_role', case when app.ops_area(u.kind) = any(v_write) then 'head'
                           else case greatest(coalesce(m.lvl, 0), coalesce(mp.lvl, 0), case when app.ops_area(u.kind) = any(v_read) then 1 else 0 end)
                                  when 3 then 'head' when 2 then 'staff' when 1 then 'viewer' end end)
           order by u.kind, u.parent_id nulls first, u.name), '[]'::jsonb)
    into v_units
    from public.ops_unit u left join mine m on m.unit_id = u.id left join mine mp on mp.unit_id = u.parent_id
   where u.id = any(app.my_ops_unit_ids('viewer'));
  select s.university_id into v_uni from public.school s where s.id = v_school;
  return jsonb_build_object(
    'roles', to_jsonb(v_roles), 'admin', v_admin, 'read_areas', to_jsonb(v_read), 'write_areas', to_jsonb(v_write),
    'read_only', not v_admin and cardinality(v_write) = 0
                 and not exists (select 1 from public.ops_unit_staff s where s.staff_id = v_staff and s.school_id = v_school
                                  and s.unit_role in ('head', 'staff') and s.starts_on <= v_today and (s.ends_on is null or s.ends_on >= v_today))
                 and not ('crew' = any(v_roles)),
    'units', v_units,
    'staff', (select jsonb_build_object('id', st.id, 'name', st.full_name, 'role', st.role) from public.staff st where st.id = v_staff),
    'school', (select jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'short_name', s.short_name, 'monogram', s.monogram,
                 'logo_url', s.logo_url, 'primary_color', s.primary_color, 'institution_type', s.institution_type, 'university_id', s.university_id,
                 'status', s.status) from public.school s where s.id = v_school),
    'modules', app.ops_modules(v_school),
    'university_admin', v_prof.university_id is not null,
    'campuses', case when v_prof.university_id is not null then
                  (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug) order by s.name), '[]'::jsonb)
                     from public.school s where s.university_id = v_prof.university_id) end);
end $$;

-- The institutions the signed-in person is staff of (the Ops institution picker). University central admins also get
-- their university's campuses (they switch with profile.active_campus_id, as in CampusTwin).
create or replace function public.ops_my_institutions() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('school_id', x.id, 'slug', x.slug, 'name', x.name, 'via', x.via) order by x.name), '[]'::jsonb)
  from (
    select distinct on (s.id) s.id, s.slug, s.name, y.via from (
      select m.school_id, 'membership'::text via from public.person_membership m
       where m.user_id = auth.uid() and m.role = 'staff' and m.staff_id is not null
      union all
      select c.id, 'university' from public.profile p join public.school c on c.university_id = p.university_id
       where p.id = auth.uid() and p.university_id is not null and p.staff_id is not null
    ) y join public.school s on s.id = y.school_id
    where auth.uid() is not null and not app.second_step_pending() and coalesce(s.status, 'active') <> 'deleted'
    order by s.id, y.via
  ) x
$$;

-- Create, rename, move or archive a unit. Area heads may manage units of their own area; admins any.
create or replace function public.ops_unit_save(p_id bigint, p_kind text, p_name text, p_code text default null,
                                                p_parent bigint default null, p_active boolean default true) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); u public.ops_unit; v bigint;
begin
  if v_school is null or app.my_staff_id() is null then raise exception 'Please sign in again.' using errcode = 'P0001'; end if;
  if p_id is not null then
    select * into u from public.ops_unit where id = p_id and school_id = v_school;
    if u.id is null then raise exception 'That unit was not found.' using errcode = 'P0001'; end if;
    p_kind := u.kind;  -- the kind of a unit never changes
  end if;
  if app.ops_area(p_kind) is null then raise exception 'Choose what kind of unit this is.' using errcode = 'P0001'; end if;
  if not (app.ops_admin() or app.ops_manages(app.ops_area(p_kind))) then
    raise exception 'Only the office, the principal, the ERP coordinator or the head of this area can manage its units.' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Give the unit a name.' using errcode = 'P0001'; end if;
  if u.legacy_ref is not null and btrim(p_name) <> u.name then
    raise exception 'This hostel''s name comes from CampusTwin''s hostel list; rename it there.' using errcode = 'P0001';
  end if;
  if p_code is not null and upper(btrim(p_code)) = 'MAIN' and coalesce(u.code, '') <> 'MAIN' then
    raise exception 'The code MAIN is kept for the campus''s main unit.' using errcode = 'P0001';
  end if;
  begin
    if p_id is null then
      insert into public.ops_unit (school_id, kind, name, code, parent_id, active)
      values (v_school, p_kind, btrim(p_name), nullif(btrim(coalesce(p_code, '')), ''), p_parent, coalesce(p_active, true)) returning id into v;
    else
      update public.ops_unit set name = btrim(p_name), code = case when u.code = 'MAIN' then 'MAIN' else nullif(btrim(coalesce(p_code, '')), '') end,
             parent_id = p_parent, active = coalesce(p_active, true)
       where id = p_id returning id into v;
    end if;
  exception when unique_violation then
    raise exception 'There is already a unit of this kind with that name.' using errcode = 'P0001';
  end;
  return v;
end $$;

-- Put a staff member on a unit (or change their role or dates there). Never oneself.
create or replace function public.ops_unit_staff_set(p_unit bigint, p_staff bigint, p_role text, p_starts date default null, p_ends date default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); u public.ops_unit; v bigint;
begin
  select * into u from public.ops_unit where id = p_unit and school_id = v_school;
  if u.id is null then raise exception 'That unit was not found.' using errcode = 'P0001'; end if;
  if not (app.ops_admin() or app.ops_manages(app.ops_area(u.kind))) then
    raise exception 'Only the office, the principal, the ERP coordinator or the head of this area can assign staff here.' using errcode = 'P0001';
  end if;
  if p_staff = app.my_staff_id() then raise exception 'You cannot give yourself access. Ask another administrator.' using errcode = 'P0001'; end if;
  if p_role not in ('head', 'staff', 'viewer') then raise exception 'Choose head, staff or viewer.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.staff s where s.id = p_staff and s.school_id = v_school and s.left_on is null) then
    raise exception 'That person is not on this campus''s current staff.' using errcode = 'P0001';
  end if;
  if p_ends is not null and p_ends < coalesce(p_starts, (now() at time zone 'Asia/Kolkata')::date) then
    raise exception 'The end date is before the start date.' using errcode = 'P0001';
  end if;
  insert into public.ops_unit_staff (school_id, unit_id, staff_id, unit_role, starts_on, ends_on)
  values (v_school, p_unit, p_staff, p_role, coalesce(p_starts, (now() at time zone 'Asia/Kolkata')::date), p_ends)
  on conflict (unit_id, staff_id, unit_role) do update
     set starts_on = coalesce(p_starts, public.ops_unit_staff.starts_on), ends_on = excluded.ends_on
  returning id into v;
  return v;
end $$;

-- Take a staff member off a unit: ends today (the history stays); remove = delete a row made by mistake.
create or replace function public.ops_unit_staff_end(p_id bigint, p_remove boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.ops_unit_staff; u public.ops_unit;
begin
  select * into r from public.ops_unit_staff where id = p_id and school_id = public.current_school_id();
  if r.id is null then raise exception 'That assignment was not found.' using errcode = 'P0001'; end if;
  select * into u from public.ops_unit where id = r.unit_id;
  if not (app.ops_admin() or app.ops_manages(app.ops_area(u.kind))) then
    raise exception 'Only the office, the principal, the ERP coordinator or the head of this area can change this.' using errcode = 'P0001';
  end if;
  if r.staff_id = app.my_staff_id() then raise exception 'You cannot change your own access. Ask another administrator.' using errcode = 'P0001'; end if;
  if r.legacy then
    raise exception 'This is the hostel''s warden in CampusTwin. Change the warden on the hostel to move it.' using errcode = 'P0001';
  end if;
  -- ending takes effect today (ends yesterday); a row that only starts today or later is simply removed
  if p_remove or r.starts_on >= (now() at time zone 'Asia/Kolkata')::date then delete from public.ops_unit_staff where id = p_id;
  else update public.ops_unit_staff set ends_on = (now() at time zone 'Asia/Kolkata')::date - 1 where id = p_id; end if;
end $$;

-- Give or change an area head role. Only an Ops admin; Operations Head only by the principal or the office; never oneself.
create or replace function public.ops_grant_set(p_staff bigint, p_role text, p_starts date default null, p_ends date default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v bigint;
begin
  if not app.ops_admin() then raise exception 'Only the office, the principal, the ERP coordinator or the Operations Head can give head roles.' using errcode = 'P0001'; end if;
  if p_role = 'ops_head' and not (coalesce(app.is_principal(), false) or coalesce(app.is_office(), false)) then
    raise exception 'Only the principal or the office can make someone Operations Head.' using errcode = 'P0001';
  end if;
  if p_staff = app.my_staff_id() then raise exception 'You cannot give yourself access. Ask another administrator.' using errcode = 'P0001'; end if;
  if p_role not in ('ops_head', 'hostel_head', 'mess_head', 'transport_head', 'library_head', 'front_desk_head', 'facilities_head', 'inventory_head') then
    raise exception 'Unknown role.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.staff s where s.id = p_staff and s.school_id = v_school and s.left_on is null) then
    raise exception 'That person is not on this campus''s current staff.' using errcode = 'P0001';
  end if;
  if p_ends is not null and p_ends < coalesce(p_starts, (now() at time zone 'Asia/Kolkata')::date) then
    raise exception 'The end date is before the start date.' using errcode = 'P0001';
  end if;
  insert into public.ops_role_grant (school_id, staff_id, role, starts_on, ends_on)
  values (v_school, p_staff, p_role, coalesce(p_starts, (now() at time zone 'Asia/Kolkata')::date), p_ends)
  on conflict (school_id, staff_id, role) do update set starts_on = coalesce(p_starts, public.ops_role_grant.starts_on), ends_on = excluded.ends_on
  returning id into v;
  return v;
end $$;

create or replace function public.ops_grant_end(p_id bigint, p_remove boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare g public.ops_role_grant;
begin
  select * into g from public.ops_role_grant where id = p_id and school_id = public.current_school_id();
  if g.id is null then raise exception 'That role was not found.' using errcode = 'P0001'; end if;
  if not app.ops_admin() then raise exception 'Only the office, the principal, the ERP coordinator or the Operations Head can change head roles.' using errcode = 'P0001'; end if;
  if g.role = 'ops_head' and not (coalesce(app.is_principal(), false) or coalesce(app.is_office(), false)) then
    raise exception 'Only the principal or the office can change an Operations Head.' using errcode = 'P0001';
  end if;
  if g.staff_id = app.my_staff_id() then raise exception 'You cannot change your own access. Ask another administrator.' using errcode = 'P0001'; end if;
  if p_remove or g.starts_on >= (now() at time zone 'Asia/Kolkata')::date then delete from public.ops_role_grant where id = p_id;
  else update public.ops_role_grant set ends_on = (now() at time zone 'Asia/Kolkata')::date - 1 where id = p_id; end if;
end $$;

-- Staff of the current campus to pick from (admins and area heads only).
create or replace function public.ops_staff_options() returns table (id bigint, full_name text, role text, employee_code text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, s.role::text, s.employee_code from public.staff s
   where s.school_id = public.current_school_id() and s.left_on is null
     and (app.ops_admin() or cardinality(app.ops_head_areas(true)) > 0)
   order by s.full_name
$$;

-- Add the Operations position titles to this campus (colleges and universities; schools use head roles instead).
create or replace function public.ops_add_titles() returns int
language plpgsql security definer set search_path = '' as $$
begin
  if not app.ops_admin() then raise exception 'Only an Operations administrator can do this.' using errcode = 'P0001'; end if;
  if app.is_demo() then raise exception 'This is a demo account, so this change is switched off.' using errcode = 'P0001'; end if;
  return app._ops_seed_titles(public.current_school_id());
end $$;

-- ---------------------------------------------------------------- 9. grants
revoke all on function app.ops_areas(), app.ops_area(text), app._ops_level(text), app._ops_role_areas(text), app._ops_my_grants(),
  app.ops_head_areas(boolean), app.ops_head(text), app.ops_manages(text), app.my_ops_unit_ids(text), app.ops_in_unit(bigint, text),
  app.my_ops_units(text), app.ops_admin(), app.ops_roles(), app.ops_modules(bigint), app.ops_main_unit(bigint, text),
  app.ops_audit_write(text, bigint, text, text, text, text, jsonb), app._ops_audit_append_only(), app._ops_demo_guard(),
  app._ops_unit_check(), app._ops_staff_check(), app._ops_hostel_sync(),
  public.ops_nav(), public.ops_my_institutions(), public.ops_unit_save(bigint, text, text, text, bigint, boolean),
  public.ops_unit_staff_set(bigint, bigint, text, date, date), public.ops_unit_staff_end(bigint, boolean),
  public.ops_grant_set(bigint, text, date, date), public.ops_grant_end(bigint, boolean), public.ops_staff_options(), public.ops_add_titles()
  from public, anon;
-- used by row policies and by B-E's own checks
grant execute on function app.ops_areas(), app.ops_area(text), app.ops_head_areas(boolean), app.ops_head(text), app.ops_manages(text),
  app.my_ops_unit_ids(text), app.ops_in_unit(bigint, text), app.my_ops_units(text), app.ops_admin(), app.ops_roles()
  to authenticated, service_role;
-- internal: never called by a session directly
revoke all on function app._ops_level(text), app._ops_role_areas(text), app._ops_my_grants(), app.ops_modules(bigint),
  app.ops_main_unit(bigint, text), app.ops_audit_write(text, bigint, text, text, text, text, jsonb) from authenticated;
grant execute on function app.ops_main_unit(bigint, text), app.ops_modules(bigint) to service_role;
grant execute on function public.ops_nav(), public.ops_my_institutions(), public.ops_unit_save(bigint, text, text, text, bigint, boolean),
  public.ops_unit_staff_set(bigint, bigint, text, date, date), public.ops_unit_staff_end(bigint, boolean),
  public.ops_grant_set(bigint, text, date, date), public.ops_grant_end(bigint, boolean), public.ops_staff_options(), public.ops_add_titles()
  to authenticated, service_role;

-- ---------------------------------------------------------------- 10. stored-file clean-up (R2 delete-retry queue)
-- The database cannot call the file store: a delete that failed, and every upload link handed out, is noted here and the
-- app works through it (apps/ops/src/lib/r2-queue.ts). Keys are always ops/<campus>/... (lib/r2.ts opsKey).
create table if not exists public.ops_file_purge (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  key        text not null check (key ~ '^ops/[0-9]+/[a-z_]+/[0-9]+/[A-Za-z0-9._-]+$'),
  kind       text not null default 'delete' check (kind in ('delete', 'upload')),
  tries      int not null default 0,
  last_error text,
  next_at    timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (school_id, key)
);
create index if not exists ops_file_purge_due on public.ops_file_purge (school_id, next_at);
alter table public.ops_file_purge enable row level security;
revoke all on public.ops_file_purge from anon, authenticated;
grant all on public.ops_file_purge to service_role;

-- note a failed delete (or, kind 'upload', a key handed out for an upload): any Ops person, own campus's keys only
create or replace function public.ops_file_note(p_key text, p_kind text default 'delete', p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or cardinality(app.ops_roles()) = 0 then return; end if;
  if p_key is null or p_key !~ ('^ops/' || v_school || '/[a-z_]+/[0-9]+/[A-Za-z0-9._-]+$') then raise exception 'Unsafe storage key'; end if;
  insert into public.ops_file_purge (school_id, key, kind, last_error, next_at)
  values (v_school, p_key, case when p_kind = 'upload' then 'upload' else 'delete' end, left(p_error, 300),
          case when p_kind = 'upload' then now() + interval '24 hours' else now() end)
  on conflict (school_id, key) do update set kind = case when excluded.kind = 'delete' then 'delete' else public.ops_file_purge.kind end,
     last_error = coalesce(excluded.last_error, public.ops_file_purge.last_error), next_at = least(public.ops_file_purge.next_at, excluded.next_at);
end $$;

-- a key is now used by a saved row: no longer an orphan upload
create or replace function app.ops_file_used(p_key text) returns void
language sql security definer set search_path = '' as $$
  delete from public.ops_file_purge where key = p_key and kind = 'upload';
$$;

-- due keys of this campus (Ops admins and area heads sweep on page load)
create or replace function public.ops_file_due(p_limit int default 25) returns setof text
language sql security definer set search_path = '' as $$
  select f.key from public.ops_file_purge f
   where f.school_id = public.current_school_id() and f.next_at <= now() and f.tries < 8
     and (app.ops_admin() or cardinality(app.ops_head_areas(true)) > 0)
   order by f.next_at limit least(greatest(p_limit, 1), 100)
$$;

create or replace function public.ops_file_done(p_done text[], p_failed text[], p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not (app.ops_admin() or cardinality(app.ops_head_areas(true)) > 0) then return; end if;
  delete from public.ops_file_purge where school_id = v_school and key = any(coalesce(p_done, '{}'));
  update public.ops_file_purge set tries = tries + 1, last_error = left(p_error, 300),
         next_at = now() + make_interval(mins => (5 * power(2, least(tries, 8)))::int)
   where school_id = v_school and key = any(coalesce(p_failed, '{}'));
end $$;

revoke all on function public.ops_file_note(text, text, text), app.ops_file_used(text), public.ops_file_due(int),
  public.ops_file_done(text[], text[], text) from public, anon;
revoke all on function app.ops_file_used(text) from authenticated;
grant execute on function public.ops_file_note(text, text, text), public.ops_file_due(int), public.ops_file_done(text[], text[], text) to authenticated, service_role;
grant execute on function app.ops_file_used(text) to service_role;

-- a saved row now uses this key (call it from a server action after the save, or from an RPC): not an orphan upload
create or replace function public.ops_file_used(p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if v_school is null or cardinality(app.ops_roles()) = 0 then return; end if;
  delete from public.ops_file_purge where school_id = v_school and key = p_key and kind = 'upload';
end $$;
revoke all on function public.ops_file_used(text) from public, anon;
grant execute on function public.ops_file_used(text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
