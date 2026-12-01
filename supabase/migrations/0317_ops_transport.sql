-- 0317: Eternity Operations, transport (package C).
-- Builds on the 0314 unit model (ops_unit kind 'route_group', ops_unit_staff, ops_role_grant, app.ops_in_unit/ops_head).
-- Nothing here narrows an existing CampusTwin rule: every policy below is an extra PERMISSIVE policy, so office,
-- the transport in-charge (0257), crew, parents and students keep exactly what they had.
--
--   route.ops_unit_id / bus.ops_unit_id   route group (depot / transport desk). Group staff see and run only their group's
--                                         routes, stops, riders, crew, trips and live positions; area heads see all.
--   transport_duty      day roster: who drives / conducts a run on a date and shift when it is not the regular crew
--                       (a substitute gets the console and may log that run for that day only)
--   bus_document        RC, insurance, fitness, permit, PUC, road tax (per bus) and driving licence / badge (per crew member)
--   bus_service         service and repair history with the next due date / km
--   bus_fuel_log        fuel fills (litres, amount, odometer) -> km per litre
--   bus_device          optional GPS trackers: a secret stored only as a hash; public.ingest_bus_ping (service role only)
--                       writes trip_ping for the bus's running trip, so the 0025/0030 live engine (bus_live, stop events,
--                       parent alerts) works exactly as with the conductor's phone
--   bus_pass / bus_pass_scan   a pass per rider per year with a random code; crew or desk verify it (logged)
--   ops_stop_etas(bus)  ETA for every remaining stop of a running bus
-- Also: a BEFORE INSERT trigger fills school_id from the trip/bus on trip_ping, bus_live, trip_stop_event and
-- transport_alert when the inserting session has no campus (device ingest, pg_cron), instead of failing NOT NULL.
begin;

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Route groups on routes and buses
-- ---------------------------------------------------------------------------------------------------------------
alter table public.route add column if not exists ops_unit_id bigint references public.ops_unit(id) on delete set null;
alter table public.bus   add column if not exists ops_unit_id bigint references public.ops_unit(id) on delete set null;
create index if not exists idx_route_ops_unit on public.route(school_id, ops_unit_id);
create index if not exists idx_bus_ops_unit on public.bus(school_id, ops_unit_id);

-- every campus that runs transport has its "Main" route group (0314 made it for campuses with routes; buses too here);
-- routes and buses without a group are put in it, so the old rows have a home
select app.ops_main_unit(x.school_id, 'route_group') from (select school_id from public.route union select school_id from public.bus) x;
select set_config('audit.quiet', 'on', true);  -- a backfill, not a person's change
update public.route r set ops_unit_id = u.id from public.ops_unit u
 where r.ops_unit_id is null and u.school_id = r.school_id and u.kind = 'route_group' and u.code = 'MAIN';
update public.bus b set ops_unit_id = u.id from public.ops_unit u
 where b.ops_unit_id is null and u.school_id = b.school_id and u.kind = 'route_group' and u.code = 'MAIN';
select set_config('audit.quiet', 'off', true);

-- a group must be a route group of the same campus; a new route or bus (CampusTwin settings page included) lands in
-- the campus's only route group, else its Main group
create or replace function app.ops_tr_transport_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ops_unit_id is null then
        select case when count(*) = 1 then min(u.id) end into new.ops_unit_id from public.ops_unit u
     where u.school_id = new.school_id and u.kind = 'route_group' and u.active;
    if new.ops_unit_id is null then
      select u.id into new.ops_unit_id from public.ops_unit u
       where u.school_id = new.school_id and u.kind = 'route_group' and u.code = 'MAIN' and u.active;
    end if;
  elsif tg_op = 'INSERT' or new.ops_unit_id is distinct from old.ops_unit_id then
    if not exists (select 1 from public.ops_unit u where u.id = new.ops_unit_id and u.school_id = new.school_id and u.kind = 'route_group') then
      raise exception 'Choose a route group of this campus.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
revoke all on function app.ops_tr_transport_unit() from public, anon, authenticated;
drop trigger if exists trg_ops_route_unit on public.route;
create trigger trg_ops_route_unit before insert or update of ops_unit_id on public.route
  for each row execute function app.ops_tr_transport_unit();
drop trigger if exists trg_ops_bus_unit on public.bus;
create trigger trg_ops_bus_unit before insert or update of ops_unit_id on public.bus
  for each row execute function app.ops_tr_transport_unit();

-- school_id from the row's trip or bus when the session has no campus (device ingest, pg_cron jobs)
create or replace function app.ops_tr_transport_school() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.school_id is null then
    if tg_table_name = 'bus_live' then
      select b.school_id into new.school_id from public.bus b where b.id = new.bus_id;
    else
      select t.school_id into new.school_id from public.trip t where t.id = new.trip_id;
    end if;
  end if;
  return new;
end $$;
revoke all on function app.ops_tr_transport_school() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['trip_ping', 'bus_live', 'trip_stop_event', 'transport_alert'] loop
    execute format('drop trigger if exists trg_ops_fill_school on public.%I', t);
    execute format('create trigger trg_ops_fill_school before insert on public.%I for each row execute function app.ops_tr_transport_school()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Who may do what
-- ---------------------------------------------------------------------------------------------------------------
-- runs all transport of the campus (0314 write-level head: office, transport in-charge flag or position, transport_head
-- or ops_head grant; never the principal or management, as 0257)
create or replace function app.ops_transport_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(app.ops_manages('transport'), false) $$;

-- reads all transport of the campus (0314 read-level head: adds principal and management)
create or replace function app.ops_transport_reader() returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(app.ops_head('transport'), false) $$;

-- route groups I may use at level p_min ('viewer' read, 'staff' write, 'head' run the group); heads get every group
create or replace function app.ops_my_route_groups(p_min text default 'staff') returns setof bigint
language sql stable security definer set search_path = '' as $$
  select u.id from public.ops_unit u
   where u.id = any(app.my_ops_unit_ids(p_min)) and u.kind = 'route_group';
$$;

create or replace function app.ops_my_routes(p_min text default 'staff') returns setof bigint
language sql stable security definer set search_path = '' as $$
  select r.id from public.route r
   where r.school_id = public.current_school_id() and r.ops_unit_id = any(app.my_ops_unit_ids(p_min));
$$;

-- buses of my groups, plus buses running one of my routes this year
create or replace function app.ops_my_buses(p_min text default 'staff') returns setof bigint
language sql stable security definer set search_path = '' as $$
  with g as (select app.my_ops_unit_ids(p_min) ids)
  select b.id from public.bus b, g
   where b.school_id = public.current_school_id() and b.ops_unit_id = any(g.ids)
  union
  select a.bus_id from public.bus_assignment a join public.route r on r.id = a.route_id, g
   where a.school_id = public.current_school_id() and a.is_active and a.academic_year_id = app.current_year_id()
     and r.ops_unit_id = any(g.ids);
$$;

create or replace function app.ops_my_assignments(p_min text default 'staff') returns setof bigint
language sql stable security definer set search_path = '' as $$
  select a.id from public.bus_assignment a join public.route r on r.id = a.route_id
   where a.school_id = public.current_school_id() and r.ops_unit_id = any(app.my_ops_unit_ids(p_min));
$$;

create or replace function app.ops_my_trips(p_min text default 'staff') returns setof bigint
language sql stable security definer set search_path = '' as $$
  select t.id from public.trip t where t.bus_assignment_id in (select app.ops_my_assignments(p_min));
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Day roster (substitute crew)
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.transport_duty (
  id                 bigint generated always as identity primary key,
  school_id          bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  bus_assignment_id  bigint not null references public.bus_assignment(id) on delete cascade,
  on_date            date not null,
  shift              public.trip_shift not null,
  driver_staff_id    bigint references public.staff(id) on delete set null,
  conductor_staff_id bigint references public.staff(id) on delete set null,
  status             text not null default 'planned' check (status in ('planned', 'cancelled')),
  note               text check (note is null or char_length(note) <= 300),
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (bus_assignment_id, on_date, shift),
  check (driver_staff_id is null or driver_staff_id is distinct from conductor_staff_id)
);
create index if not exists idx_tduty_day on public.transport_duty(school_id, on_date);
create index if not exists idx_tduty_driver on public.transport_duty(driver_staff_id, on_date);
create index if not exists idx_tduty_conductor on public.transport_duty(conductor_staff_id, on_date);
drop trigger if exists trg_tduty_updated on public.transport_duty;
create trigger trg_tduty_updated before update on public.transport_duty for each row execute function public.set_updated_at();

-- the run, the crew and the campus hang together
create or replace function app.ops_tr_duty_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select a.school_id into new.school_id from public.bus_assignment a where a.id = new.bus_assignment_id;
  if exists (select 1 from public.staff s where s.id in (new.driver_staff_id, new.conductor_staff_id) and s.school_id <> new.school_id) then
    raise exception 'The crew must be staff of this campus.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function app.ops_tr_duty_check() from public, anon, authenticated;
drop trigger if exists trg_ops_duty_check on public.transport_duty;
create trigger trg_ops_duty_check before insert or update on public.transport_duty for each row execute function app.ops_tr_duty_check();

-- crew members (regular or rostered) of my routes, for their licence / badge records
create or replace function app.ops_my_crew_staff(p_min text default 'staff') returns setof bigint
language sql stable security definer set search_path = '' as $$
  select x.sid from (
    select a.driver_staff_id as sid from public.bus_assignment a where a.id in (select app.ops_my_assignments(p_min))
    union select a.conductor_staff_id from public.bus_assignment a where a.id in (select app.ops_my_assignments(p_min))
    union select d.driver_staff_id from public.transport_duty d where d.bus_assignment_id in (select app.ops_my_assignments(p_min))
    union select d.conductor_staff_id from public.transport_duty d where d.bus_assignment_id in (select app.ops_my_assignments(p_min))
  ) x where x.sid is not null;
$$;

-- runs I am rostered on today (substitute crew)
create or replace function app.ops_my_duty_assignments() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select d.bus_assignment_id from public.transport_duty d, (select app.my_staff_id() as sid) me
   where me.sid is not null and d.school_id = public.current_school_id()
     and d.on_date = app.school_today() and d.status = 'planned'
     and (d.driver_staff_id = me.sid or d.conductor_staff_id = me.sid);
$$;

-- a rostered substitute may log today's running trip of that run (same rule as app.can_log_trip for regular crew)
create or replace function app.ops_duty_can_log(p_trip bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.trip t
                  where t.id = p_trip and t.status = 'running' and t.service_date = app.school_today()
                    and t.bus_assignment_id in (select app.ops_my_duty_assignments()));
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Vehicle records
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.bus_document (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  bus_id      bigint references public.bus(id) on delete cascade,
  staff_id    bigint references public.staff(id) on delete cascade,
  kind        text not null check (kind in ('registration', 'insurance', 'fitness', 'permit', 'pollution', 'road_tax',
                                            'driving_licence', 'badge', 'police_verification', 'other')),
  doc_no      text check (doc_no is null or char_length(doc_no) <= 60),
  issued_on   date,
  expires_on  date,
  notes       text check (notes is null or char_length(notes) <= 300),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((bus_id is not null) <> (staff_id is not null)),
  check (expires_on is null or issued_on is null or expires_on >= issued_on)
);
create index if not exists idx_busdoc_bus on public.bus_document(bus_id);
create index if not exists idx_busdoc_staff on public.bus_document(staff_id);
create index if not exists idx_busdoc_expiry on public.bus_document(school_id, expires_on);
drop trigger if exists trg_busdoc_updated on public.bus_document;
create trigger trg_busdoc_updated before update on public.bus_document for each row execute function public.set_updated_at();

create table if not exists public.bus_service (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  bus_id       bigint not null references public.bus(id) on delete cascade,
  kind         text not null check (kind in ('service', 'repair', 'tyres', 'battery', 'inspection', 'other')),
  done_on      date not null,
  odometer_km  integer check (odometer_km is null or odometer_km between 0 and 5000000),
  cost         numeric(12, 2) check (cost is null or cost >= 0),
  vendor       text check (vendor is null or char_length(vendor) <= 120),
  notes        text check (notes is null or char_length(notes) <= 500),
  next_due_on  date,
  next_due_km  integer check (next_due_km is null or next_due_km between 0 and 5000000),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists idx_bussvc_bus on public.bus_service(bus_id, done_on desc);
create index if not exists idx_bussvc_school on public.bus_service(school_id, done_on desc);

create table if not exists public.bus_fuel_log (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  bus_id       bigint not null references public.bus(id) on delete cascade,
  filled_on    date not null,
  litres       numeric(8, 2) not null check (litres > 0 and litres <= 1000),
  amount       numeric(12, 2) check (amount is null or amount >= 0),
  odometer_km  integer check (odometer_km is null or odometer_km between 0 and 5000000),
  full_tank    boolean not null default true,
  station      text check (station is null or char_length(station) <= 120),
  notes        text check (notes is null or char_length(notes) <= 300),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists idx_busfuel_bus on public.bus_fuel_log(bus_id, filled_on desc);
create index if not exists idx_busfuel_school on public.bus_fuel_log(school_id, filled_on desc);

-- ---------------------------------------------------------------------------------------------------------------
-- 5. GPS devices
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.bus_device (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  bus_id        bigint not null references public.bus(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  kind          text not null default 'gps' check (kind in ('gps')),
  token_hash    text not null unique,
  token_hint    text not null,
  active        boolean not null default true,
  auto_trip     boolean not null default false,   -- start the run's trip on the first fix when the crew has not
  last_seen_at  timestamptz,
  last_ping_at  timestamptz,
  last_ip       text,
  last_lat      double precision,
  last_lng      double precision,
  total_pings   bigint not null default 0,
  win_start     timestamptz,
  win_count     integer not null default 0,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists idx_busdevice_bus on public.bus_device(bus_id);
create index if not exists idx_busdevice_school on public.bus_device(school_id);

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Bus passes
-- ---------------------------------------------------------------------------------------------------------------
create table if not exists public.bus_pass (
  id                    bigint generated always as identity primary key,
  school_id             bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  student_transport_id  bigint not null references public.student_transport(id) on delete cascade,
  student_id            bigint not null references public.student(id) on delete cascade,
  academic_year_id      bigint not null references public.academic_year(id) on delete cascade,
  code                  text not null unique check (code ~ '^[0-9A-F]{12}$'),
  valid_to              date,
  status                text not null default 'active' check (status in ('active', 'revoked')),
  issued_by             uuid default auth.uid(),
  issued_at             timestamptz not null default now(),
  revoked_at            timestamptz,
  unique (student_id, academic_year_id)
);
create index if not exists idx_buspass_st on public.bus_pass(student_transport_id);
create index if not exists idx_buspass_school on public.bus_pass(school_id, academic_year_id);

create table if not exists public.bus_pass_scan (
  id          bigint generated always as identity primary key,
  school_id   bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  pass_id     bigint references public.bus_pass(id) on delete set null,
  bus_id      bigint references public.bus(id) on delete set null,
  result      text not null check (result in ('ok', 'wrong_route', 'revoked', 'expired', 'inactive', 'unknown')),
  scanned_by  uuid default auth.uid(),
  at          timestamptz not null default now()
);
create index if not exists idx_passscan_school on public.bus_pass_scan(school_id, at desc);
create index if not exists idx_passscan_pass on public.bus_pass_scan(pass_id, at desc);
create index if not exists idx_passscan_by on public.bus_pass_scan(scanned_by, at desc);

-- ---------------------------------------------------------------------------------------------------------------
-- 7. Row security: new tables
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['transport_duty', 'bus_document', 'bus_service', 'bus_fuel_log', 'bus_device', 'bus_pass', 'bus_pass_scan'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from public, anon', t);
  end loop;
end $$;

-- roster
drop policy if exists tduty_read on public.transport_duty;
create policy tduty_read on public.transport_duty for select to authenticated using (
  (select app.ops_transport_reader()) or bus_assignment_id in (select app.ops_my_assignments('viewer'))
  or driver_staff_id = (select app.my_staff_id()) or conductor_staff_id = (select app.my_staff_id()));
drop policy if exists tduty_write on public.transport_duty;
create policy tduty_write on public.transport_duty for all to authenticated
  using ((select app.ops_transport_admin()) or bus_assignment_id in (select app.ops_my_assignments('staff')))
  with check ((select app.ops_transport_admin()) or bus_assignment_id in (select app.ops_my_assignments('staff')));

-- documents: a bus's papers with the bus; a crew member's licence with the routes they crew
drop policy if exists busdoc_read on public.bus_document;
create policy busdoc_read on public.bus_document for select to authenticated using (
  (select app.ops_transport_reader()) or bus_id in (select app.ops_my_buses('viewer'))
  or staff_id in (select app.ops_my_crew_staff('viewer')) or staff_id = (select app.my_staff_id()));
drop policy if exists busdoc_write on public.bus_document;
create policy busdoc_write on public.bus_document for all to authenticated
  using ((select app.ops_transport_admin()) or bus_id in (select app.ops_my_buses('staff')) or staff_id in (select app.ops_my_crew_staff('staff')))
  with check ((select app.ops_transport_admin()) or bus_id in (select app.ops_my_buses('staff')) or staff_id in (select app.ops_my_crew_staff('staff')));

-- service and fuel: with the bus; crew of the bus (regular or rostered today) may add a fuel fill
drop policy if exists bussvc_read on public.bus_service;
create policy bussvc_read on public.bus_service for select to authenticated using (
  (select app.ops_transport_reader()) or bus_id in (select app.ops_my_buses('viewer')));
drop policy if exists bussvc_write on public.bus_service;
create policy bussvc_write on public.bus_service for all to authenticated
  using ((select app.ops_transport_admin()) or bus_id in (select app.ops_my_buses('staff')))
  with check ((select app.ops_transport_admin()) or bus_id in (select app.ops_my_buses('staff')));

drop policy if exists busfuel_read on public.bus_fuel_log;
create policy busfuel_read on public.bus_fuel_log for select to authenticated using (
  (select app.ops_transport_reader()) or bus_id in (select app.ops_my_buses('viewer'))
  or created_by = (select auth.uid()));
drop policy if exists busfuel_write on public.bus_fuel_log;
create policy busfuel_write on public.bus_fuel_log for all to authenticated
  using ((select app.ops_transport_admin()) or bus_id in (select app.ops_my_buses('staff')))
  with check ((select app.ops_transport_admin()) or bus_id in (select app.ops_my_buses('staff')));
drop policy if exists busfuel_crew_add on public.bus_fuel_log;
create policy busfuel_crew_add on public.bus_fuel_log for insert to authenticated with check (
  created_by = (select auth.uid())
  and bus_id in (select a.bus_id from public.bus_assignment a
                  where a.id in (select app.my_crew_assignments()) or a.id in (select app.ops_my_duty_assignments())));

-- devices: read with the bus; every change goes through the functions below (the secret is never readable)
drop policy if exists busdevice_read on public.bus_device;
create policy busdevice_read on public.bus_device for select to authenticated using (
  (select app.ops_transport_reader()) or bus_id in (select app.ops_my_buses('viewer')));
revoke all on public.bus_device from authenticated;
grant select (id, school_id, bus_id, name, kind, token_hint, active, auto_trip, last_seen_at, last_ping_at, last_ip,
              last_lat, last_lng, total_pings, created_at) on public.bus_device to authenticated;

-- passes: the desk of the rider's route, heads, and the family (for CampusTwin); writes through functions only
drop policy if exists buspass_read on public.bus_pass;
create policy buspass_read on public.bus_pass for select to authenticated using (
  (select app.ops_transport_reader())
  or student_transport_id in (select st.id from public.student_transport st where st.route_id in (select app.ops_my_routes('viewer')))
  or student_id in (select app.my_owned_students()));
revoke insert, update, delete on public.bus_pass from authenticated;

drop policy if exists passscan_read on public.bus_pass_scan;
create policy passscan_read on public.bus_pass_scan for select to authenticated using (
  (select app.ops_transport_reader()) or scanned_by = (select auth.uid())
  or bus_id in (select app.ops_my_buses('viewer')));
revoke insert, update, delete on public.bus_pass_scan from authenticated;

grant select, insert, update, delete on public.transport_duty, public.bus_document, public.bus_service, public.bus_fuel_log to authenticated;
grant select on public.bus_pass, public.bus_pass_scan to authenticated;
grant all on public.transport_duty, public.bus_document, public.bus_service, public.bus_fuel_log, public.bus_device,
             public.bus_pass, public.bus_pass_scan to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 8. Row security: route-group staff, Operations heads and rostered substitutes on the existing transport tables
--    (all additive; the 0024/0257 policies are untouched)
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['bus', 'bus_assignment', 'bus_live', 'route', 'route_stop', 'student_transport',
                           'transport_alert', 'trip', 'trip_ping', 'trip_stop_event'] loop
    execute format('drop policy if exists ops_head_all on public.%I', t);
    execute format('create policy ops_head_all on public.%I for all to authenticated using ((select app.ops_transport_admin())) with check ((select app.ops_transport_admin()))', t);
    execute format('drop policy if exists ops_reader_read on public.%I', t);
    execute format('create policy ops_reader_read on public.%I for select to authenticated using ((select app.ops_transport_reader()))', t);
  end loop;
end $$;

-- routes and stops (route and route_stop are readable by every member already)
drop policy if exists ops_group_insert on public.route;
create policy ops_group_insert on public.route for insert to authenticated
  with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists ops_group_update on public.route;
create policy ops_group_update on public.route for update to authenticated
  using (id in (select app.ops_my_routes('staff')))
  with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));

drop policy if exists ops_group_all on public.route_stop;
create policy ops_group_all on public.route_stop for all to authenticated
  using (route_id in (select app.ops_my_routes('staff')))
  with check (route_id in (select app.ops_my_routes('staff')));

-- buses of my group
drop policy if exists ops_group_insert on public.bus;
create policy ops_group_insert on public.bus for insert to authenticated
  with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists ops_group_update on public.bus;
create policy ops_group_update on public.bus for update to authenticated
  using (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]))
  with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));

-- crew on my routes, with a bus of my group
drop policy if exists ops_group_all on public.bus_assignment;
create policy ops_group_all on public.bus_assignment for all to authenticated
  using (route_id in (select app.ops_my_routes('staff')))
  with check (route_id in (select app.ops_my_routes('staff'))
              and bus_id in (select b.id from public.bus b where b.ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])));

-- riders of my routes
drop policy if exists ops_group_read on public.student_transport;
create policy ops_group_read on public.student_transport for select to authenticated
  using (route_id in (select app.ops_my_routes('viewer')));
drop policy if exists ops_group_write on public.student_transport;
create policy ops_group_write on public.student_transport for all to authenticated
  using (route_id in (select app.ops_my_routes('staff')))
  with check (route_id in (select app.ops_my_routes('staff')));

-- trips, breadcrumbs, live position, stop events and alerts of my routes
drop policy if exists ops_group_read on public.trip;
create policy ops_group_read on public.trip for select to authenticated
  using (bus_assignment_id in (select app.ops_my_assignments('viewer')) or bus_assignment_id in (select app.ops_my_duty_assignments()));
drop policy if exists ops_group_start on public.trip;
create policy ops_group_start on public.trip for insert to authenticated
  with check (bus_assignment_id in (select app.ops_my_assignments('staff')) or bus_assignment_id in (select app.ops_my_duty_assignments()));
drop policy if exists ops_group_update on public.trip;
create policy ops_group_update on public.trip for update to authenticated
  using (bus_assignment_id in (select app.ops_my_assignments('staff')) or bus_assignment_id in (select app.ops_my_duty_assignments()))
  with check (bus_assignment_id in (select app.ops_my_assignments('staff')) or bus_assignment_id in (select app.ops_my_duty_assignments()));

drop policy if exists ops_group_read on public.trip_ping;
create policy ops_group_read on public.trip_ping for select to authenticated
  using (trip_id in (select app.ops_my_trips('viewer')));
drop policy if exists ops_duty_insert on public.trip_ping;
create policy ops_duty_insert on public.trip_ping for insert to authenticated with check (app.ops_duty_can_log(trip_id));

drop policy if exists ops_group_read on public.bus_live;
create policy ops_group_read on public.bus_live for select to authenticated
  using (route_id in (select app.ops_my_routes('viewer')) or bus_id in (select app.ops_my_buses('viewer'))
         or bus_id in (select a.bus_id from public.bus_assignment a where a.id in (select app.ops_my_duty_assignments())));

drop policy if exists ops_group_read on public.trip_stop_event;
create policy ops_group_read on public.trip_stop_event for select to authenticated
  using (trip_id in (select app.ops_my_trips('viewer'))
         or trip_id in (select t.id from public.trip t where t.bus_assignment_id in (select app.ops_my_duty_assignments())));
drop policy if exists ops_group_insert on public.trip_stop_event;
create policy ops_group_insert on public.trip_stop_event for insert to authenticated
  with check (trip_id in (select app.ops_my_trips('staff')) or app.ops_duty_can_log(trip_id));

drop policy if exists ops_group_read on public.transport_alert;
create policy ops_group_read on public.transport_alert for select to authenticated
  using (trip_id in (select app.ops_my_trips('viewer')));

-- ---------------------------------------------------------------------------------------------------------------
-- 9. Audit: the CampusTwin change log (public.log_change) on every new table except the scan log (itself a log);
--    device rows only on changes a person makes (not on every ping)
-- ---------------------------------------------------------------------------------------------------------------
select app.ops_audit_attach('public.transport_duty'), app.ops_audit_attach('public.bus_document'), app.ops_audit_attach('public.bus_service'),
       app.ops_audit_attach('public.bus_fuel_log'), app.ops_audit_attach('public.bus_pass');
drop trigger if exists trg_log_change on public.bus_device;
create trigger trg_log_change after insert or delete or update of name, bus_id, active, auto_trip, token_hint on public.bus_device
  for each row execute function public.log_change('bus_device');

-- ---------------------------------------------------------------------------------------------------------------
-- 10. Functions for the Operations screens
-- ---------------------------------------------------------------------------------------------------------------
-- may the caller see this bus at all (heads, its group, its crew or substitute)
create or replace function app.ops_can_see_bus(p_bus bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bus b where b.id = p_bus and b.school_id = public.current_school_id())
     and (app.ops_transport_reader()
          or p_bus in (select app.ops_my_buses('viewer'))
          or p_bus in (select a.bus_id from public.bus_assignment a
                        where a.id in (select app.my_crew_assignments()) or a.id in (select app.ops_my_duty_assignments()))
          or p_bus in (select app.my_transport_buses()));
$$;

-- ETA for every stop still ahead of a running bus. The next stop's ETA is the live engine's own (bus_live); later stops
-- add the road distance between stops at the bus's recent average speed (same 12..18 km/h floor as app.on_trip_ping).
create or replace function public.ops_stop_etas(p_bus bigint)
returns table(stop_id bigint, seq integer, name text, sched time, arrived_at timestamptz, eta_seconds integer, eta_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare l public.bus_live; v_trip public.trip; v_speed double precision; v_next_ord int; v_next_cum int;
begin
  if not coalesce(app.ops_can_see_bus(p_bus), false) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  select * into l from public.bus_live b where b.bus_id = p_bus;
  if l.bus_id is null or not l.is_running or l.trip_id is null then return; end if;
  select * into v_trip from public.trip t where t.id = l.trip_id;
  select greatest(coalesce(avg(p.speed_kmh) filter (where p.speed_kmh is not null), 18), 12) / 3.6 into v_speed
    from public.trip_ping p where p.trip_id = l.trip_id and p.captured_at > now() - interval '5 minutes';
  select o.ord, o.cum_distance_m into v_next_ord, v_next_cum from app.trip_stop_order(l.trip_id) o where o.stop_id = l.next_stop_id;
  return query
    select o.stop_id, o.ord, rs.name,
           case when v_trip.shift = 'morning' then rs.sched_am else rs.sched_pm end,
           ev.at,
           case when ev.at is not null or v_next_ord is null or o.ord < v_next_ord then null
                else (coalesce(l.eta_seconds, 0) + round(app.road_m(abs(o.cum_distance_m - v_next_cum)) / v_speed))::int end,
           case when ev.at is not null or v_next_ord is null or o.ord < v_next_ord then null
                else l.updated_at + make_interval(secs => coalesce(l.eta_seconds, 0) + round(app.road_m(abs(o.cum_distance_m - v_next_cum)) / v_speed)) end
      from app.trip_stop_order(l.trip_id) o
      join public.route_stop rs on rs.id = o.stop_id
      left join public.trip_stop_event ev on ev.trip_id = l.trip_id and ev.route_stop_id = o.stop_id and ev.event = 'arrived'
     order by o.ord;
end $$;

-- the transport desk's home panel, scoped to what the caller may see
create or replace function public.ops_transport_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id();
  v_year bigint := app.current_year_id();
  v_today date := app.school_today();
  v_all boolean := coalesce(app.ops_transport_reader(), false);
  v_routes bigint[]; v_buses bigint[];
begin
  if v_school is null then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  if v_all then
    select coalesce(array_agg(r.id), '{}') into v_routes from public.route r where r.school_id = v_school;
    select coalesce(array_agg(b.id), '{}') into v_buses from public.bus b where b.school_id = v_school;
  else
    select coalesce(array_agg(x), '{}') into v_routes from app.ops_my_routes('viewer') x;
    select coalesce(array_agg(x), '{}') into v_buses from app.ops_my_buses('viewer') x;
    if cardinality(v_routes) = 0 and cardinality(v_buses) = 0 then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  end if;
  return jsonb_build_object(
    'all', v_all,
    'routes', (select count(*) from public.route r where r.id = any(v_routes) and r.is_active),
    'buses', (select count(*) from public.bus b where b.id = any(v_buses) and b.is_active),
    'running', (select count(*) from public.bus_live l where l.bus_id = any(v_buses) and l.is_running),
    'silent', (select count(*) from public.bus_live l where l.bus_id = any(v_buses) and l.is_running and l.updated_at < now() - interval '5 minutes'),
    'riders', (select count(*) from public.student_transport st where st.route_id = any(v_routes) and st.academic_year_id = v_year and st.is_active),
    'trips_today', (select count(*) from public.trip t join public.bus_assignment a on a.id = t.bus_assignment_id
                     where a.route_id = any(v_routes) and t.service_date = v_today),
    'no_conductor', (select count(*) from public.bus_assignment a where a.route_id = any(v_routes) and a.academic_year_id = v_year
                       and a.is_active and a.conductor_staff_id is null),
    'no_driver', (select count(*) from public.bus_assignment a where a.route_id = any(v_routes) and a.academic_year_id = v_year
                       and a.is_active and a.driver_staff_id is null),
    'docs_expired', (select count(*) from public.bus_document d where d.school_id = v_school and d.expires_on < v_today
                       and (d.bus_id = any(v_buses) or (v_all and d.staff_id is not null))),
    'docs_due', (select count(*) from public.bus_document d where d.school_id = v_school and d.expires_on between v_today and v_today + 30
                   and (d.bus_id = any(v_buses) or (v_all and d.staff_id is not null))),
    'service_due', (select count(*) from (select distinct on (s.bus_id) s.next_due_on from public.bus_service s
                       where s.bus_id = any(v_buses) order by s.bus_id, s.done_on desc, s.id desc) z where z.next_due_on <= v_today + 7),
    'devices_silent', (select count(*) from public.bus_device d where d.bus_id = any(v_buses) and d.active
                         and (d.last_seen_at is null or d.last_seen_at < now() - interval '1 day')),
    'substitutes_today', (select count(*) from public.transport_duty d join public.bus_assignment a on a.id = d.bus_assignment_id
                            where a.route_id = any(v_routes) and d.on_date = v_today and d.status = 'planned')
  );
end $$;

-- riders (names come through here so route-group staff need no wide read on the student table)
create or replace function public.ops_transport_riders(p_route bigint default null, p_q text default null, p_limit integer default 50, p_offset integer default 0)
returns table(id bigint, student_id bigint, student_name text, admission_no text, class_label text, route_id bigint, route_code text,
              pickup_stop_id bigint, pickup_name text, drop_stop_id bigint, drop_name text, pass_code text, pass_status text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_all boolean := coalesce(app.ops_transport_reader(), false); v_year bigint := app.current_year_id(); v_q text := nullif(btrim(p_q), '');
begin
  if not v_all and not exists (select 1 from app.ops_my_routes('viewer')) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  return query
    with vis as (
      select st.* from public.student_transport st
       where st.school_id = public.current_school_id() and st.academic_year_id = v_year and st.is_active
         and (p_route is null or st.route_id = p_route)
         and (v_all or st.route_id in (select app.ops_my_routes('viewer')))),
    rows_ as (
      select v.id, v.student_id, s.full_name, s.admission_no,
             (select case when c.name is null then sec.name else c.name || '-' || sec.name end
                from public.student_enrollment e join public.section sec on sec.id = e.section_id
                left join public.class c on c.id = sec.class_id
               where e.student_id = v.student_id and e.academic_year_id = v_year limit 1) as class_label,
             v.route_id, r.code, v.pickup_stop_id, ps.name as pname, v.drop_stop_id, ds.name as dname, bp.code as pcode, bp.status as pstatus
        from vis v join public.student s on s.id = v.student_id
        join public.route r on r.id = v.route_id
        left join public.route_stop ps on ps.id = v.pickup_stop_id
        left join public.route_stop ds on ds.id = v.drop_stop_id
        left join public.bus_pass bp on bp.student_id = v.student_id and bp.academic_year_id = v_year
       where v_q is null or s.full_name ilike '%' || v_q || '%' or s.admission_no ilike '%' || v_q || '%')
    select x.*, count(*) over () from rows_ x
     order by x.full_name, x.id
     limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- pupils of the campus by name or admission number, for allotting (enrolled this year), with their current route
create or replace function public.ops_transport_student_search(p_q text)
returns table(student_id bigint, student_name text, admission_no text, class_label text, route_code text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_q text := nullif(btrim(p_q), ''); v_year bigint := app.current_year_id();
begin
  if not (coalesce(app.ops_transport_admin(), false) or exists (select 1 from app.ops_my_route_groups('staff'))) then
    raise exception 'Not allowed.' using errcode = 'P0001';
  end if;
  if v_q is null or char_length(v_q) < 2 then return; end if;
  return query
    select s.id, s.full_name, s.admission_no,
           case when c.name is null then sec.name else c.name || '-' || sec.name end,
           r.code
      from public.student_enrollment e
      join public.student s on s.id = e.student_id
      left join public.section sec on sec.id = e.section_id
      left join public.class c on c.id = sec.class_id
      left join public.student_transport st on st.student_id = s.id and st.academic_year_id = v_year and st.is_active
      left join public.route r on r.id = st.route_id
     where e.school_id = public.current_school_id() and e.academic_year_id = v_year and e.status = 'active'
       and (s.full_name ilike '%' || v_q || '%' or s.admission_no ilike '%' || v_q || '%')
     order by s.full_name
     limit 25;
end $$;

-- staff who can be crew (any current staff of the campus), for the crew and roster pickers
create or replace function public.ops_transport_staff_options()
returns table(staff_id bigint, full_name text, role text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not (coalesce(app.ops_transport_admin(), false) or exists (select 1 from app.ops_my_route_groups('staff'))) then
    raise exception 'Not allowed.' using errcode = 'P0001';
  end if;
  return query
    select s.id, s.full_name, s.role::text from public.staff s
     where s.school_id = public.current_school_id() and s.left_on is null
     order by (s.role::text = 'transport') desc, s.full_name
     limit 1000;
end $$;

-- the effective crew of every visible run for a range of days (max 14): the roster row when there is one, else the regular crew
create or replace function public.ops_duty_roster(p_from date, p_to date)
returns table(bus_assignment_id bigint, bus_id bigint, bus_code text, route_id bigint, route_code text, route_name text,
              on_date date, shift text, duty_id bigint, status text, note text,
              driver_staff_id bigint, driver_name text, conductor_staff_id bigint, conductor_name text,
              regular_driver_id bigint, regular_conductor_id bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_all boolean := coalesce(app.ops_transport_reader(), false); v_year bigint := app.current_year_id();
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 13 then
    raise exception 'Choose up to 14 days.' using errcode = 'P0001';
  end if;
  if not v_all and not exists (select 1 from app.ops_my_routes('viewer')) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  return query
    select a.id, a.bus_id, b.code, a.route_id, r.code, r.name, g.d::date, sh.s::text, d.id, coalesce(d.status, 'regular'), d.note,
           case when d.id is null or d.status = 'cancelled' then a.driver_staff_id else d.driver_staff_id end, ds.full_name,
           case when d.id is null or d.status = 'cancelled' then a.conductor_staff_id else d.conductor_staff_id end, cs.full_name,
           a.driver_staff_id, a.conductor_staff_id
      from public.bus_assignment a
      join public.bus b on b.id = a.bus_id
      join public.route r on r.id = a.route_id
      cross join generate_series(p_from, p_to, interval '1 day') g(d)
      cross join unnest(array['morning', 'afternoon']::public.trip_shift[]) sh(s)
      left join public.transport_duty d on d.bus_assignment_id = a.id and d.on_date = g.d::date and d.shift = sh.s
      left join public.staff ds on ds.id = case when d.id is null or d.status = 'cancelled' then a.driver_staff_id else d.driver_staff_id end
      left join public.staff cs on cs.id = case when d.id is null or d.status = 'cancelled' then a.conductor_staff_id else d.conductor_staff_id end
     where a.school_id = public.current_school_id() and a.academic_year_id = v_year and a.is_active
       and (v_all or a.route_id in (select app.ops_my_routes('viewer')))
     order by b.code, g.d, sh.s;
end $$;

-- the crew console in one call: my run today (a roster substitution first, else my regular run), its stops with rider
-- counts, the open trip and the stops already reached. p_assignment lets a desk person open a given run.
create or replace function public.ops_crew_console(p_assignment bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_a public.bus_assignment; v_trip public.trip; v_sub boolean := false; v_shift public.trip_shift;
begin
  v_shift := case when (now() at time zone 'Asia/Kolkata')::time < time '12:00' then 'morning' else 'afternoon' end;
  if p_assignment is not null then
    select * into v_a from public.bus_assignment a
     where a.id = p_assignment and a.school_id = public.current_school_id()
       and (app.ops_transport_admin() or a.id in (select app.ops_my_assignments('staff'))
            or a.id in (select app.my_crew_assignments()) or a.id in (select app.ops_my_duty_assignments()));
  else
    select a.* into v_a from public.bus_assignment a where a.id in (select app.ops_my_duty_assignments())
     order by (select 1 from public.transport_duty d where d.bus_assignment_id = a.id and d.on_date = app.school_today() and d.shift = v_shift) nulls last
     limit 1;
    v_sub := v_a.id is not null;
    if v_a.id is null then
      select a.* into v_a from public.bus_assignment a where a.id in (select app.my_crew_assignments()) order by a.id limit 1;
    end if;
  end if;
  if v_a.id is null then return null; end if;
  select * into v_trip from public.trip t where t.bus_assignment_id = v_a.id and t.service_date = app.school_today() and t.status = 'running'
   order by t.started_at desc limit 1;
  return jsonb_build_object(
    'assignment_id', v_a.id, 'substitute', v_sub,
    'bus', (select jsonb_build_object('id', b.id, 'code', b.code, 'registration', b.registration_no) from public.bus b where b.id = v_a.bus_id),
    'route', (select jsonb_build_object('id', r.id, 'code', r.code, 'name', r.name) from public.route r where r.id = v_a.route_id),
    'stops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'seq', s.seq, 'name', s.name, 'landmark', s.landmark,
                                         'lat', s.lat, 'lng', s.lng, 'sched_am', s.sched_am, 'sched_pm', s.sched_pm,
                                         'am', (select count(*) from public.student_transport st where st.route_id = v_a.route_id and st.is_active
                                                  and st.academic_year_id = v_a.academic_year_id and st.pickup_stop_id = s.id),
                                         'pm', (select count(*) from public.student_transport st where st.route_id = v_a.route_id and st.is_active
                                                  and st.academic_year_id = v_a.academic_year_id and st.drop_stop_id = s.id))
                                       order by s.seq)
                         from public.route_stop s where s.route_id = v_a.route_id), '[]'::jsonb),
    'trip', case when v_trip.id is null then null else jsonb_build_object('id', v_trip.id, 'shift', v_trip.shift, 'started_at', v_trip.started_at) end,
    'arrived', coalesce((select jsonb_agg(e.route_stop_id) from public.trip_stop_event e where e.trip_id = v_trip.id and e.event = 'arrived'), '[]'::jsonb),
    'done_today', coalesce((select jsonb_agg(t.shift) from public.trip t where t.bus_assignment_id = v_a.id and t.service_date = app.school_today()
                              and t.status <> 'running'), '[]'::jsonb)
  );
end $$;

-- start today's trip of a run (crew, substitute or desk). Idempotent: a second tap returns the same trip.
create or replace function public.ops_start_trip(p_assignment bigint, p_shift text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_a public.bus_assignment; v_id bigint; v_status text;
begin
  if p_shift not in ('morning', 'afternoon') then raise exception 'Choose morning or afternoon.' using errcode = 'P0001'; end if;
  select * into v_a from public.bus_assignment a
   where a.id = p_assignment and a.school_id = public.current_school_id() and a.is_active
     and (app.ops_transport_admin() or a.id in (select app.ops_my_assignments('staff'))
          or a.id in (select app.my_crew_assignments()) or a.id in (select app.ops_my_duty_assignments()));
  if v_a.id is null then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  select t.id, t.status::text into v_id, v_status from public.trip t
   where t.bus_assignment_id = v_a.id and t.service_date = app.school_today() and t.shift = p_shift::public.trip_shift;
  if v_id is not null then
    if v_status <> 'running' then raise exception 'This run has already finished today.' using errcode = 'P0001'; end if;
    return v_id;
  end if;
  insert into public.trip (bus_assignment_id, service_date, shift, school_id, started_by)
  values (v_a.id, app.school_today(), p_shift::public.trip_shift, v_a.school_id, auth.uid())
  on conflict (bus_assignment_id, service_date, shift) do nothing
  returning id into v_id;
  if v_id is null then
    select t.id into v_id from public.trip t where t.bus_assignment_id = v_a.id and t.service_date = app.school_today() and t.shift = p_shift::public.trip_shift;
  end if;
  return v_id;
end $$;

-- end a running trip (crew, substitute or desk)
create or replace function public.ops_end_trip(p_trip bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_t public.trip;
begin
  select t.* into v_t from public.trip t
    join public.bus_assignment a on a.id = t.bus_assignment_id
   where t.id = p_trip and a.school_id = public.current_school_id()
     and (app.ops_transport_admin() or a.id in (select app.ops_my_assignments('staff'))
          or a.id in (select app.my_crew_assignments()) or a.id in (select app.ops_my_duty_assignments()));
  if v_t.id is null then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  update public.trip set status = 'completed', ended_at = coalesce(ended_at, now()) where id = v_t.id and status = 'running';
end $$;

-- fuel summary per bus for a period: litres, money, km run (odometer spread) and km per litre
create or replace function public.ops_fuel_summary(p_from date, p_to date)
returns table(bus_id bigint, bus_code text, fills bigint, litres numeric, amount numeric, km integer, km_per_litre numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_all boolean := coalesce(app.ops_transport_reader(), false);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then raise exception 'Choose a period up to a year.' using errcode = 'P0001'; end if;
  return query
    select b.id, b.code, count(f.id), coalesce(sum(f.litres), 0), coalesce(sum(f.amount), 0),
           (max(f.odometer_km) - min(f.odometer_km))::int,
           case when count(f.odometer_km) >= 2 and sum(f.litres) filter (where f.odometer_km > (select min(f2.odometer_km) from public.bus_fuel_log f2
                                                                                            where f2.bus_id = b.id and f2.filled_on between p_from and p_to)) > 0
                then round((max(f.odometer_km) - min(f.odometer_km))::numeric
                           / sum(f.litres) filter (where f.odometer_km > (select min(f2.odometer_km) from public.bus_fuel_log f2
                                                                         where f2.bus_id = b.id and f2.filled_on between p_from and p_to)), 2) end
      from public.bus b
      join public.bus_fuel_log f on f.bus_id = b.id and f.filled_on between p_from and p_to
     where b.school_id = public.current_school_id()
       and (v_all or b.id in (select app.ops_my_buses('viewer')))
     group by b.id, b.code
     order by b.code;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 11. Devices: add (the secret is shown once), new secret, switch on/off, remove
-- ---------------------------------------------------------------------------------------------------------------
create or replace function app.ops_can_manage_bus(p_bus bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bus b where b.id = p_bus and b.school_id = public.current_school_id())
     and (app.ops_transport_admin()
          or exists (select 1 from public.bus b where b.id = p_bus and app.ops_in_unit(b.ops_unit_id, 'head')));
$$;

create or replace function public.ops_bus_device_add(p_bus bigint, p_name text, p_auto_trip boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_id bigint; v_school bigint;
begin
  if not coalesce(app.ops_can_manage_bus(p_bus), false) then raise exception 'Only the head of transport or of this route group can add trackers.' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Give the tracker a name.' using errcode = 'P0001'; end if;
  select b.school_id into v_school from public.bus b where b.id = p_bus;
  if (select count(*) from public.bus_device d where d.school_id = v_school) >= 500 then raise exception 'Too many trackers.' using errcode = 'P0001'; end if;
  insert into public.bus_device (school_id, bus_id, name, auto_trip, token_hash, token_hint)
  values (v_school, p_bus, left(btrim(p_name), 80), coalesce(p_auto_trip, false), encode(sha256(convert_to(v_tok, 'utf8')), 'hex'), right(v_tok, 4))
  returning id into v_id;
  perform app.ops_audit_write('transport', (select b.ops_unit_id from public.bus b where b.id = p_bus), 'tracker_added', 'bus_device', v_id::text, left(btrim(p_name), 80), null);
  return jsonb_build_object('id', v_id, 'token', v_tok);
end $$;

create or replace function public.ops_bus_device_rotate(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); v_bus bigint;
begin
  select d.bus_id into v_bus from public.bus_device d where d.id = p_id and d.school_id = public.current_school_id();
  if v_bus is null or not coalesce(app.ops_can_manage_bus(v_bus), false) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  update public.bus_device set token_hash = encode(sha256(convert_to(v_tok, 'utf8')), 'hex'), token_hint = right(v_tok, 4) where id = p_id;
  perform app.ops_audit_write('transport', (select b.ops_unit_id from public.bus b where b.id = v_bus), 'tracker_new_secret', 'bus_device', p_id::text, null, null);
  return v_tok;
end $$;

create or replace function public.ops_bus_device_set(p_id bigint, p_name text, p_active boolean, p_auto_trip boolean, p_bus bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_bus bigint;
begin
  select d.bus_id into v_bus from public.bus_device d where d.id = p_id and d.school_id = public.current_school_id();
  if v_bus is null or not coalesce(app.ops_can_manage_bus(v_bus), false) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  if p_bus is not null and p_bus <> v_bus and not coalesce(app.ops_can_manage_bus(p_bus), false) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  update public.bus_device
     set name = coalesce(nullif(left(btrim(p_name), 80), ''), name), active = coalesce(p_active, active),
         auto_trip = coalesce(p_auto_trip, auto_trip), bus_id = coalesce(p_bus, bus_id)
   where id = p_id;
end $$;

create or replace function public.ops_bus_device_remove(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_bus bigint;
begin
  select d.bus_id into v_bus from public.bus_device d where d.id = p_id and d.school_id = public.current_school_id();
  if v_bus is null or not coalesce(app.ops_can_manage_bus(v_bus), false) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  perform app.ops_audit_write('transport', (select b.ops_unit_id from public.bus b where b.id = v_bus), 'tracker_removed', 'bus_device', p_id::text,
                              (select d.name from public.bus_device d where d.id = p_id), null);
  delete from public.bus_device where id = p_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 12. GPS ingest (service role only). The campus always comes from the tracker's own row; nothing in the request
--     names it. Rate limit: 30 calls a minute per tracker (the Worker also limits per address before calling).
--     A fix is used only for the bus's running trip today; with auto_trip on, the first fix starts the trip of the
--     current half-day. Fixes older than 15 minutes or in the future are dropped (the live engine works on "now").
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.ingest_bus_ping(p_token text, p_rows jsonb, p_ip text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d public.bus_device; v_a public.bus_assignment; v_trip bigint; v_shift public.trip_shift; v_today date;
  v_n integer := 0; v_last record;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status', 'unknown'); end if;
  select * into d from public.bus_device x where x.token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex') and x.active;
  if d.id is null then return jsonb_build_object('status', 'unknown'); end if;
  update public.bus_device x set last_seen_at = now(), last_ip = left(p_ip, 45),
    win_count = case when x.win_start is null or x.win_start < now() - interval '1 minute' then 1 else x.win_count + 1 end,
    win_start = case when x.win_start is null or x.win_start < now() - interval '1 minute' then now() else x.win_start end
   where x.id = d.id returning * into d;
  if d.win_count > 30 then return jsonb_build_object('status', 'rate'); end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 120 then return jsonb_build_object('status', 'bad'); end if;
  if jsonb_array_length(p_rows) = 0 then return jsonb_build_object('status', 'ok', 'rows', 0); end if;

  create temporary table if not exists _ops_fix (lat double precision, lng double precision, at timestamptz, speed real, heading real, acc real, batt smallint) on commit drop;
  delete from pg_temp._ops_fix where true;
  begin
    insert into pg_temp._ops_fix
    select x.lat, x.lng,
           case when x.t is null then now()
                when x.t ~ '^[0-9]{9,13}$' then to_timestamp(case when length(x.t) > 10 then x.t::numeric / 1000 else x.t::numeric end)
                else x.t::timestamptz end,
           case when x.speed between 0 and 200 then x.speed end, case when x.heading between 0 and 360 then x.heading end,
           case when x.acc between 0 and 100000 then x.acc end, case when x.batt between 0 and 100 then x.batt::smallint end
      from jsonb_to_recordset(p_rows) as x(lat double precision, lng double precision, t text, speed real, heading real, acc real, batt numeric)
     where x.lat between -90 and 90 and x.lng between -180 and 180 and not (x.lat = 0 and x.lng = 0);
  exception when others then
    return jsonb_build_object('status', 'bad');
  end;
  delete from pg_temp._ops_fix where at < now() - interval '15 minutes' or at > now() + interval '2 minutes';
  select * into v_last from pg_temp._ops_fix order by at desc limit 1;
  if v_last.at is null then return jsonb_build_object('status', 'ok', 'rows', 0); end if;
  update public.bus_device set last_ping_at = now(), last_lat = v_last.lat, last_lng = v_last.lng where id = d.id;

  v_today := (now() at time zone 'Asia/Kolkata')::date;
  select a.* into v_a from public.bus_assignment a
    join public.academic_year y on y.id = a.academic_year_id and y.is_current and y.school_id = d.school_id
   where a.bus_id = d.bus_id and a.is_active limit 1;
  if v_a.id is null then return jsonb_build_object('status', 'ok', 'rows', 0, 'trip', null); end if;

  select t.id into v_trip from public.trip t
   where t.bus_assignment_id = v_a.id and t.service_date = v_today and t.status = 'running'
   order by t.started_at desc limit 1;
  if v_trip is null and d.auto_trip then
    v_shift := case when (now() at time zone 'Asia/Kolkata')::time < time '12:00' then 'morning' else 'afternoon' end;
    insert into public.trip (bus_assignment_id, service_date, shift, school_id, started_by)
    values (v_a.id, v_today, v_shift, v_a.school_id, null)
    on conflict (bus_assignment_id, service_date, shift) do nothing
    returning id into v_trip;
  end if;
  if v_trip is null then return jsonb_build_object('status', 'ok', 'rows', 0, 'trip', null); end if;

  insert into public.trip_ping (trip_id, school_id, device_at, lat, lng, speed_kmh, heading, accuracy_m, battery_pct)
  select v_trip, v_a.school_id, f.at, f.lat, f.lng, f.speed, f.heading, f.acc, f.batt from pg_temp._ops_fix f order by f.at;
  get diagnostics v_n = row_count;
  update public.bus_device set total_pings = total_pings + v_n where id = d.id;
  return jsonb_build_object('status', 'ok', 'rows', v_n, 'trip', v_trip);
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 13. Bus passes: issue for riders (one per rider per year; issuing again gives a new code), revoke, verify
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.ops_bus_pass_issue(p_route bigint default null, p_student_transport bigint default null, p_valid_to date default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare v_year bigint := app.current_year_id(); n integer;
begin
  if p_route is null and p_student_transport is null then raise exception 'Choose a route or a rider.' using errcode = 'P0001'; end if;
  insert into public.bus_pass (school_id, student_transport_id, student_id, academic_year_id, code, valid_to)
  select st.school_id, st.id, st.student_id, st.academic_year_id, upper(encode(extensions.gen_random_bytes(6), 'hex')), p_valid_to
    from public.student_transport st
   where st.school_id = public.current_school_id() and st.academic_year_id = v_year and st.is_active
     and (p_route is null or st.route_id = p_route)
     and (p_student_transport is null or st.id = p_student_transport)
     and (app.ops_transport_admin() or st.route_id in (select app.ops_my_routes('staff')))
     -- a route-wide issue only fills in riders without a live pass; a single rider always gets a fresh code
     and (p_student_transport is not null or not exists (select 1 from public.bus_pass bp where bp.student_id = st.student_id
                                                          and bp.academic_year_id = st.academic_year_id and bp.status = 'active'))
  on conflict (student_id, academic_year_id) do update
     set code = excluded.code, student_transport_id = excluded.student_transport_id, valid_to = excluded.valid_to,
         status = 'active', revoked_at = null, issued_at = now(), issued_by = auth.uid();
  get diagnostics n = row_count;
  if n = 0 and not (app.ops_transport_admin() or exists (select 1 from app.ops_my_routes('staff'))) then
    raise exception 'Not allowed.' using errcode = 'P0001';
  end if;
  if n > 0 then
    perform app.ops_audit_write('transport', (select r.ops_unit_id from public.route r where r.id = p_route), 'bus_passes_issued', 'bus_pass',
                                coalesce(p_student_transport, p_route)::text, n || ' pass(es)', jsonb_build_object('route', p_route, 'rider', p_student_transport));
  end if;
  return n;
end $$;

create or replace function public.ops_bus_pass_revoke(p_pass bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bus_pass bp set status = 'revoked', revoked_at = now()
   where bp.id = p_pass and bp.school_id = public.current_school_id()
     and (app.ops_transport_admin()
          or bp.student_transport_id in (select st.id from public.student_transport st where st.route_id in (select app.ops_my_routes('staff'))));
  if not found then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  perform app.ops_audit_write('transport', null, 'bus_pass_revoked', 'bus_pass', p_pass::text, null, null);
end $$;

-- verify a pass code: crew (regular or substitute), route-group staff and heads. Logged. p_bus = the bus checked
-- against (crew default: the bus they run today).
create or replace function public.ops_verify_bus_pass(p_code text, p_bus bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_school bigint := public.current_school_id();
  v_bus bigint := p_bus; v_pass public.bus_pass; v_st public.student_transport; v_route bigint; v_result text;
  v_crew boolean; v_desk boolean;
begin
  v_crew := exists (select 1 from app.my_crew_assignments()) or exists (select 1 from app.ops_my_duty_assignments());
  v_desk := coalesce(app.ops_transport_reader(), false) or exists (select 1 from app.ops_my_routes('viewer'));
  if v_school is null or not (v_crew or v_desk) then raise exception 'Not allowed.' using errcode = 'P0001'; end if;
  if (select count(*) from public.bus_pass_scan s where s.scanned_by = auth.uid() and s.at > now() - interval '1 minute') >= 120 then
    raise exception 'Too many checks in a minute. Wait a moment.' using errcode = 'P0001';
  end if;
  if v_bus is null and v_crew then
    select a.bus_id into v_bus from public.bus_assignment a
     where a.id in (select app.ops_my_duty_assignments()) or a.id in (select app.my_crew_assignments())
     order by (a.id in (select app.ops_my_duty_assignments())) desc limit 1;
  end if;
  select * into v_pass from public.bus_pass bp where bp.code = v_code and bp.school_id = v_school;
  if v_pass.id is null then
    insert into public.bus_pass_scan (school_id, pass_id, bus_id, result) values (v_school, null, v_bus, 'unknown');
    return jsonb_build_object('result', 'unknown');
  end if;
  select * into v_st from public.student_transport st where st.id = v_pass.student_transport_id;
  if v_bus is not null then
    select a.route_id into v_route from public.bus_assignment a
      join public.academic_year y on y.id = a.academic_year_id and y.is_current and y.school_id = v_school
     where a.bus_id = v_bus and a.is_active limit 1;
  end if;
  v_result := case
    when v_pass.status = 'revoked' then 'revoked'
    when v_pass.valid_to is not null and v_pass.valid_to < app.school_today() then 'expired'
    when v_st.id is null or not v_st.is_active or v_st.academic_year_id is distinct from app.current_year_id() then 'inactive'
    when v_route is not null and v_route <> v_st.route_id then 'wrong_route'
    else 'ok' end;
  insert into public.bus_pass_scan (school_id, pass_id, bus_id, result) values (v_school, v_pass.id, v_bus, v_result);
  return jsonb_build_object(
    'result', v_result,
    'student', (select s.full_name from public.student s where s.id = v_pass.student_id),
    'admission_no', (select s.admission_no from public.student s where s.id = v_pass.student_id),
    'class', (select case when c.name is null then sec.name else c.name || '-' || sec.name end
                from public.student_enrollment e join public.section sec on sec.id = e.section_id
                left join public.class c on c.id = sec.class_id
               where e.student_id = v_pass.student_id and e.academic_year_id = v_pass.academic_year_id limit 1),
    'route', (select r.code || ' ' || r.name from public.route r where r.id = v_st.route_id),
    'pickup', (select s.name from public.route_stop s where s.id = v_st.pickup_stop_id),
    'drop', (select s.name from public.route_stop s where s.id = v_st.drop_stop_id),
    'valid_to', v_pass.valid_to,
    'fee_overdue', exists (select 1 from public.fee_invoice i join public.fee_invoice_line li on li.invoice_id = i.id and li.kind = 'transport'
                            where i.student_id = v_pass.student_id and i.academic_year_id = v_pass.academic_year_id
                              and i.status <> 'paid' and coalesce(i.paid_amount, 0) < i.amount and i.due_date < app.school_today()));
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 14. Housekeeping: pass checks older than 400 days
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.ops_purge_pass_scans() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.bus_pass_scan where at < now() - interval '400 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.ops_purge_pass_scans() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from cron.job where jobname = 'ops-transport-purge') then perform cron.unschedule('ops-transport-purge'); end if;
  perform cron.schedule('ops-transport-purge', '50 2 * * 0', 'select public.ops_purge_pass_scans();');
end $$;

-- ---------------------------------------------------------------------------------------------------------------
-- 15. Grants
-- ---------------------------------------------------------------------------------------------------------------
-- helpers used inside row policies: callable by signed-in people (they only answer about the caller)
revoke all on function app.ops_transport_admin(), app.ops_transport_reader(), app.ops_my_route_groups(text), app.ops_my_routes(text),
  app.ops_my_buses(text), app.ops_my_assignments(text), app.ops_my_trips(text), app.ops_my_crew_staff(text),
  app.ops_my_duty_assignments(), app.ops_duty_can_log(bigint), app.ops_can_see_bus(bigint), app.ops_can_manage_bus(bigint) from public, anon;
grant execute on function app.ops_transport_admin(), app.ops_transport_reader(), app.ops_my_route_groups(text), app.ops_my_routes(text),
  app.ops_my_buses(text), app.ops_my_assignments(text), app.ops_my_trips(text), app.ops_my_crew_staff(text),
  app.ops_my_duty_assignments(), app.ops_duty_can_log(bigint), app.ops_can_see_bus(bigint), app.ops_can_manage_bus(bigint) to authenticated, service_role;

revoke all on function public.ops_stop_etas(bigint), public.ops_transport_overview(), public.ops_transport_riders(bigint, text, integer, integer),
  public.ops_transport_student_search(text), public.ops_transport_staff_options(), public.ops_duty_roster(date, date),
  public.ops_crew_console(bigint), public.ops_start_trip(bigint, text), public.ops_end_trip(bigint), public.ops_fuel_summary(date, date),
  public.ops_bus_device_add(bigint, text, boolean), public.ops_bus_device_rotate(bigint), public.ops_bus_device_set(bigint, text, boolean, boolean, bigint),
  public.ops_bus_device_remove(bigint), public.ops_bus_pass_issue(bigint, bigint, date), public.ops_bus_pass_revoke(bigint),
  public.ops_verify_bus_pass(text, bigint) from public, anon;
grant execute on function public.ops_stop_etas(bigint), public.ops_transport_overview(), public.ops_transport_riders(bigint, text, integer, integer),
  public.ops_transport_student_search(text), public.ops_transport_staff_options(), public.ops_duty_roster(date, date),
  public.ops_crew_console(bigint), public.ops_start_trip(bigint, text), public.ops_end_trip(bigint), public.ops_fuel_summary(date, date),
  public.ops_bus_device_add(bigint, text, boolean), public.ops_bus_device_rotate(bigint), public.ops_bus_device_set(bigint, text, boolean, boolean, bigint),
  public.ops_bus_device_remove(bigint), public.ops_bus_pass_issue(bigint, bigint, date), public.ops_bus_pass_revoke(bigint),
  public.ops_verify_bus_pass(text, bigint) to authenticated;

revoke all on function public.ingest_bus_ping(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.ingest_bus_ping(text, jsonb, text) to service_role;

notify pgrst, 'reload schema';
commit;
