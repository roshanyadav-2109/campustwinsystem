-- Eternity Operations, package E (0320): facilities, room and hall booking, maintenance requests and work orders
-- (assignment, technician, SLA, parts from stores, preventive schedules), the asset register with AMC and warranty.
--
-- Rooms: there is no general room table in CampusTwin (exam_room is exam seating only, timetable rooms are free text),
-- so `facility` is new; it can point at an exam_room (exam_room_id) when the same room is used for exams.
--
-- Scope (package A's contract, 0314): every row carries a unit (ops_unit kind facility_zone, or asset_store for assets in a
-- store). Unit staff read and work their unit's rows; heads of facilities (app.ops_head('facilities')) see all of them.
-- Rows with no zone go to the campus "Main" facility zone. Bookings, requests and work orders are written only through the
-- functions below (no insert/update rules), so the checks cannot be skipped. Facilities, assets, asset events, SLA rules and
-- preventive schedules are written directly under row rules.
--
-- CampusTwin: any staff member (teacher, office...) reads the facility list, books through book_facility, sees and cancels
-- their own bookings, sees busy times (never other people's purposes) through facility_busy, and reports problems through
-- raise_maintenance. A student reports problems only for the hostel room they are allocated to. Nobody approves their own
-- request from CampusTwin: approval needs facilities unit staff.
--
-- Booking approval: rooms with needs_approval = false are approved at once when free; halls (needs_approval = true by
-- default for hall, auditorium, sports) wait for facilities staff. Two approved bookings of one facility can never overlap
-- (exclusion constraint). Weekly repeats are stored as one row per date under one series id.
begin;

create extension if not exists btree_gist with schema extensions;

-- ============================================================ 1. tables
create table if not exists public.facility (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  zone_unit_id  bigint not null references public.ops_unit(id),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  code          text check (code is null or char_length(code) <= 30),
  kind          text not null default 'classroom' check (kind in ('classroom', 'lab', 'hall', 'auditorium', 'seminar', 'meeting', 'sports', 'library', 'office', 'hostel', 'other')),
  building      text check (building is null or char_length(building) <= 120),
  floor         text check (floor is null or char_length(floor) <= 30),
  capacity      integer check (capacity is null or capacity between 0 and 100000),
  bookable      boolean not null default true,
  needs_approval boolean not null default false,
  exam_room_id  bigint references public.exam_room(id) on delete set null,
  features      text check (features is null or char_length(features) <= 500),
  active        boolean not null default true,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (school_id, name)
);
create index if not exists facility_unit on public.facility (school_id, zone_unit_id);

create table if not exists public.facility_booking (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  unit_id       bigint not null references public.ops_unit(id),
  facility_id   bigint not null references public.facility(id) on delete cascade,
  series_id     uuid not null default gen_random_uuid(),
  by_staff_id   bigint not null references public.staff(id) on delete cascade,
  booked_by     uuid default auth.uid(),
  purpose       text not null check (char_length(btrim(purpose)) between 2 and 300),
  attendees     integer check (attendees is null or attendees between 1 and 100000),
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  status        text not null default 'requested' check (status in ('requested', 'approved', 'declined', 'cancelled')),
  decided_by    bigint references public.staff(id) on delete set null,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  created_at    timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '14 hours'),
  constraint facility_booking_no_overlap exclude using gist (facility_id with =, tstzrange(starts_at, ends_at, '[)') with &&) where (status = 'approved')
);
create index if not exists facility_booking_unit on public.facility_booking (school_id, unit_id, starts_at);
create index if not exists facility_booking_fac on public.facility_booking (facility_id, starts_at);
create index if not exists facility_booking_by on public.facility_booking (by_staff_id, starts_at desc);
create index if not exists facility_booking_series on public.facility_booking (series_id);

create table if not exists public.sla_policy (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  category      text not null default 'any',
  priority      text not null check (priority in ('low', 'normal', 'high', 'urgent')),
  respond_hours numeric(6,1) check (respond_hours is null or respond_hours > 0),
  resolve_hours numeric(7,1) not null check (resolve_hours > 0 and resolve_hours <= 8760),
  unique (school_id, category, priority)
);

create table if not exists public.asset (
  id              bigint generated always as identity primary key,
  school_id       bigint not null references public.school(id) on delete cascade,
  unit_id         bigint not null references public.ops_unit(id),
  facility_id     bigint references public.facility(id) on delete set null,
  code            text not null check (char_length(btrim(code)) between 1 and 40),
  name            text not null check (char_length(btrim(name)) between 1 and 160),
  category        text check (category is null or char_length(category) <= 60),
  make            text check (make is null or char_length(make) <= 80),
  model           text check (model is null or char_length(model) <= 80),
  serial_no       text check (serial_no is null or char_length(serial_no) <= 80),
  purchase_date   date,
  purchase_value  numeric(14,2) check (purchase_value is null or purchase_value >= 0),
  supplier        text check (supplier is null or char_length(supplier) <= 160),
  invoice_no      text check (invoice_no is null or char_length(invoice_no) <= 60),
  warranty_to     date,
  amc_vendor      text check (amc_vendor is null or char_length(amc_vendor) <= 160),
  amc_contact     text check (amc_contact is null or char_length(amc_contact) <= 160),
  amc_from        date,
  amc_to          date,
  amc_cost        numeric(14,2) check (amc_cost is null or amc_cost >= 0),
  amc_visits_per_year smallint check (amc_visits_per_year is null or amc_visits_per_year between 0 and 52),
  status          text not null default 'in_use' check (status in ('in_use', 'in_store', 'under_repair', 'written_off', 'disposed', 'lost')),
  assigned_staff_id bigint references public.staff(id) on delete set null,
  notes           text check (notes is null or char_length(notes) <= 1000),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  check (amc_to is null or amc_from is null or amc_to >= amc_from),
  unique (school_id, code)
);
create index if not exists asset_unit on public.asset (school_id, unit_id);
create index if not exists asset_warranty on public.asset (school_id, warranty_to) where warranty_to is not null;
create index if not exists asset_amc on public.asset (school_id, amc_to) where amc_to is not null;

create table if not exists public.pm_schedule (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  unit_id       bigint not null references public.ops_unit(id),
  asset_id      bigint references public.asset(id) on delete cascade,
  facility_id   bigint references public.facility(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 2 and 160),
  category      text not null default 'other',
  every_n       smallint not null default 1 check (every_n between 1 and 365),
  every_unit    text not null default 'month' check (every_unit in ('day', 'week', 'month', 'year')),
  next_due      date not null,
  lead_days     smallint not null default 0 check (lead_days between 0 and 60),
  assignee_staff_id bigint references public.staff(id) on delete set null,
  vendor        text check (vendor is null or char_length(vendor) <= 160),
  active        boolean not null default true,
  last_generated_on date,
  created_at    timestamptz not null default now()
);
create index if not exists pm_schedule_due on public.pm_schedule (next_due) where active;
create index if not exists pm_schedule_unit on public.pm_schedule (school_id, unit_id);

create table if not exists public.maintenance_request (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  unit_id       bigint not null references public.ops_unit(id),
  hostel_unit_id bigint references public.ops_unit(id),
  facility_id   bigint references public.facility(id) on delete set null,
  hostel_room_id bigint references public.hostel_room(id) on delete set null,
  asset_id      bigint references public.asset(id) on delete set null,
  location      text check (location is null or char_length(location) <= 200),
  category      text not null check (category in ('electrical', 'plumbing', 'carpentry', 'civil', 'cleaning', 'it', 'ac', 'furniture', 'pest', 'security', 'other')),
  priority      text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  title         text not null check (char_length(btrim(title)) between 3 and 160),
  description   text check (description is null or char_length(description) <= 2000),
  photo_path    text check (photo_path is null or char_length(photo_path) <= 300),
  status        text not null default 'new' check (status in ('new', 'assigned', 'in_progress', 'on_hold', 'done', 'closed', 'cancelled')),
  raised_by     uuid default auth.uid(),
  raised_staff_id   bigint references public.staff(id) on delete set null,
  raised_student_id bigint references public.student(id) on delete set null,
  sla_due_at    timestamptz,
  done_at       timestamptz,
  closed_at     timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists maintenance_request_unit on public.maintenance_request (school_id, unit_id, status);
create index if not exists maintenance_request_hostel on public.maintenance_request (hostel_unit_id) where hostel_unit_id is not null;
create index if not exists maintenance_request_by on public.maintenance_request (raised_by, created_at desc);
create index if not exists maintenance_request_open_sla on public.maintenance_request (school_id, sla_due_at) where status in ('new', 'assigned', 'in_progress', 'on_hold');

create table if not exists public.work_order (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  unit_id       bigint not null references public.ops_unit(id),
  request_id    bigint references public.maintenance_request(id) on delete cascade,
  pm_schedule_id bigint references public.pm_schedule(id) on delete set null,
  pm_due_on     date,
  asset_id      bigint references public.asset(id) on delete set null,
  facility_id   bigint references public.facility(id) on delete set null,
  title         text not null check (char_length(title) <= 200),
  category      text not null default 'other',
  priority      text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status        text not null default 'open' check (status in ('open', 'assigned', 'in_progress', 'on_hold', 'done', 'cancelled')),
  assignee_staff_id bigint references public.staff(id) on delete set null,
  vendor        text check (vendor is null or char_length(vendor) <= 160),
  due_at        timestamptz,
  started_at    timestamptz,
  finished_at   timestamptz,
  labour_cost   numeric(12,2) check (labour_cost is null or labour_cost >= 0),
  vendor_cost   numeric(12,2) check (vendor_cost is null or vendor_cost >= 0),
  notes         text check (notes is null or char_length(notes) <= 2000),
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (pm_schedule_id, pm_due_on)
);
create unique index if not exists work_order_one_live on public.work_order (request_id) where request_id is not null and status <> 'cancelled';
create index if not exists work_order_unit on public.work_order (school_id, unit_id, status);
create index if not exists work_order_assignee on public.work_order (assignee_staff_id, status);

create table if not exists public.work_order_part (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  work_order_id bigint not null references public.work_order(id) on delete cascade,
  item_id       bigint not null references public.inventory_item(id),
  qty           numeric(12,3) not null check (qty > 0),
  move_id       bigint references public.inventory_move(id) on delete set null,
  issued_by     bigint references public.staff(id) on delete set null,
  at            timestamptz not null default now()
);
create index if not exists work_order_part_wo on public.work_order_part (work_order_id);

-- the request's story, shown to the person who raised it and to staff (append-only, written by the functions)
create table if not exists public.maintenance_log (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  request_id    bigint references public.maintenance_request(id) on delete cascade,
  work_order_id bigint references public.work_order(id) on delete cascade,
  at            timestamptz not null default now(),
  by_user       uuid default auth.uid(),
  by_name       text,
  action        text not null,
  note          text check (note is null or char_length(note) <= 1000),
  check (request_id is not null or work_order_id is not null)
);
create index if not exists maintenance_log_req on public.maintenance_log (request_id, at);
create index if not exists maintenance_log_wo on public.maintenance_log (work_order_id, at);

create table if not exists public.asset_event (
  id            bigint generated always as identity primary key,
  school_id     bigint not null references public.school(id) on delete cascade,
  asset_id      bigint not null references public.asset(id) on delete cascade,
  kind          text not null check (kind in ('service', 'repair', 'amc_visit', 'move', 'assign', 'return', 'status', 'write_off', 'note')),
  on_date       date not null default current_date,
  from_unit_id  bigint references public.ops_unit(id),
  to_unit_id    bigint references public.ops_unit(id),
  cost          numeric(12,2) check (cost is null or cost >= 0),
  work_order_id bigint references public.work_order(id) on delete set null,
  note          text check (note is null or char_length(note) <= 1000),
  by_staff_id   bigint references public.staff(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists asset_event_asset on public.asset_event (asset_id, on_date desc);

-- ============================================================ 2. helpers (internal)
-- the campus "Main" facility zone (package A's ops_main_unit, code MAIN); for rows that name no zone
create or replace function app._fac_main_zone(p_school bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  return app.ops_main_unit(p_school, 'facility_zone');
end $$;

-- the hostel's operations unit (package A backfills one per hostel, legacy_ref = hostel.id)
create or replace function app._fac_hostel_unit(p_hostel bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select u.id from public.ops_unit u join public.hostel h on h.id = p_hostel and h.school_id = u.school_id
  where u.kind = 'hostel' and u.legacy_ref = p_hostel order by u.id limit 1;
$$;

-- hours to fix: the institution's rule for the category (else 'any'), else the default by priority
create or replace function app._fac_sla_hours(p_school bigint, p_category text, p_priority text) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.resolve_hours from public.sla_policy s where s.school_id = p_school and s.priority = p_priority and s.category in (p_category, 'any')
      order by (s.category = p_category) desc limit 1),
    case p_priority when 'urgent' then 4 when 'high' then 24 when 'normal' then 72 else 168 end);
$$;

create or replace function app._fac_name() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select st.full_name from public.staff st where st.id = app.my_staff_id()),
                  (select s.full_name from public.student s where s.id = app.me_student()), 'Someone');
$$;

-- tell the unit's heads (and staff when p_staff_too), at most 10 people; never fails the caller
create or replace function app._fac_tell_unit(p_unit bigint, p_staff_too boolean, p_event text, p_dedupe text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  -- the unit's heads (and staff), and the campus's heads of facilities (facilities_head / ops_head grants)
  for r in select distinct x.staff_id, x.school_id from (
             select s.staff_id, s.school_id from public.ops_unit_staff s
              where s.unit_id = p_unit and (s.unit_role = 'head' or (p_staff_too and s.unit_role = 'staff'))
                and s.starts_on <= current_date and (s.ends_on is null or s.ends_on >= current_date)
             union
             select g.staff_id, g.school_id from public.ops_role_grant g join public.ops_unit u on u.id = p_unit and u.school_id = g.school_id
              where g.role in ('facilities_head', 'ops_head') and g.starts_on <= current_date and (g.ends_on is null or g.ends_on >= current_date)) x
           join public.staff st on st.id = x.staff_id and st.left_on is null
           where x.staff_id is distinct from app.my_staff_id()
           limit 10 loop
    perform public.notify_safe(r.school_id, p_event, p_dedupe || ':' || r.staff_id, null, r.staff_id, null, '{}'::jsonb, p_title, p_body, p_link);
  end loop;
end $$;

create or replace function app._fac_log(p_school bigint, p_request bigint, p_wo bigint, p_action text, p_note text)
returns void language sql security definer set search_path = '' as $$
  insert into public.maintenance_log (school_id, request_id, work_order_id, by_name, action, note)
  values (p_school, p_request, p_wo, app._fac_name(), p_action, nullif(btrim(coalesce(p_note, '')), ''));
$$;

-- may read a request: who raised it, its unit, the hostel's unit (wardens), or the technician on its work order
create or replace function app.fac_sees_request(p_request bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.maintenance_request r where r.id = p_request and r.school_id = public.current_school_id()
    and (r.raised_by = auth.uid() or app.ops_in_unit(r.unit_id, 'viewer')
         or (r.hostel_unit_id is not null and app.ops_in_unit(r.hostel_unit_id, 'viewer'))
         or exists (select 1 from public.work_order w where w.request_id = r.id and w.assignee_staff_id = app.my_staff_id() and w.status <> 'cancelled')));
$$;

create or replace function app.fac_sees_work_order(p_wo bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.work_order w where w.id = p_wo and w.school_id = public.current_school_id()
    and ((w.assignee_staff_id = app.my_staff_id() and app.my_staff_id() is not null) or app.ops_in_unit(w.unit_id, 'viewer')));
$$;

create or replace function app.fac_sees_asset(p_asset bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.asset a where a.id = p_asset and a.school_id = public.current_school_id()
    and (app.ops_in_unit(a.unit_id, 'viewer') or (a.assigned_staff_id = app.my_staff_id() and app.my_staff_id() is not null)));
$$;

-- ============================================================ 3. row rules
alter table public.facility enable row level security;
alter table public.facility_booking enable row level security;
alter table public.sla_policy enable row level security;
alter table public.asset enable row level security;
alter table public.pm_schedule enable row level security;
alter table public.maintenance_request enable row level security;
alter table public.work_order enable row level security;
alter table public.work_order_part enable row level security;
alter table public.maintenance_log enable row level security;
alter table public.asset_event enable row level security;

do $$ declare t text;
begin
  foreach t in array array['facility', 'facility_booking', 'sla_policy', 'asset', 'pm_schedule', 'maintenance_request', 'work_order', 'work_order_part', 'maintenance_log', 'asset_event'] loop
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- facilities: every staff member here reads the list (to book and report); zone heads and facilities heads keep it
drop policy if exists fac_read on public.facility;
create policy fac_read on public.facility for select to authenticated using ((select app.my_staff_id()) is not null or zone_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists fac_write on public.facility;
create policy fac_write on public.facility for all to authenticated using (zone_unit_id = any ((select app.my_ops_unit_ids('head'))::bigint[])) with check (zone_unit_id = any ((select app.my_ops_unit_ids('head'))::bigint[]));

-- bookings: one's own, and the zone's staff; written only by the functions
drop policy if exists fb_read on public.facility_booking;
create policy fb_read on public.facility_booking for select to authenticated
  using ((by_staff_id = (select app.my_staff_id())) or unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));

-- SLA rules: staff read; facilities heads write
drop policy if exists sla_read on public.sla_policy;
create policy sla_read on public.sla_policy for select to authenticated using ((select app.my_staff_id()) is not null);
drop policy if exists sla_write on public.sla_policy;
create policy sla_write on public.sla_policy for all to authenticated using ((select app.ops_manages('facilities'))) with check ((select app.ops_manages('facilities')));

-- assets: the unit's staff write; viewers and the person it is issued to read
drop policy if exists asset_read on public.asset;
create policy asset_read on public.asset for select to authenticated
  using (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]) or (assigned_staff_id is not null and assigned_staff_id = (select app.my_staff_id())));
drop policy if exists asset_write on public.asset;
create policy asset_write on public.asset for all to authenticated using (unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));

-- asset history: read with the asset, added by the unit's staff, never changed
drop policy if exists ae_read on public.asset_event;
create policy ae_read on public.asset_event for select to authenticated using (app.fac_sees_asset(asset_id));
drop policy if exists ae_add on public.asset_event;
create policy ae_add on public.asset_event for insert to authenticated
  with check (exists (select 1 from public.asset a where a.id = asset_event.asset_id and a.school_id = asset_event.school_id and a.unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])));

-- preventive schedules: the unit's staff read, heads write
drop policy if exists pm_read on public.pm_schedule;
create policy pm_read on public.pm_schedule for select to authenticated using (unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists pm_write on public.pm_schedule;
create policy pm_write on public.pm_schedule for all to authenticated using (unit_id = any ((select app.my_ops_unit_ids('head'))::bigint[])) with check (unit_id = any ((select app.my_ops_unit_ids('head'))::bigint[]));

-- requests, work orders, parts, the log: read rules only (written by the functions)
drop policy if exists mr_read on public.maintenance_request;
create policy mr_read on public.maintenance_request for select to authenticated
  using (raised_by = (select auth.uid()) or unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[])
         or hostel_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[])
         or exists (select 1 from public.work_order w where w.request_id = maintenance_request.id and w.status <> 'cancelled' and w.assignee_staff_id = (select app.my_staff_id())));
drop policy if exists wo_read on public.work_order;
create policy wo_read on public.work_order for select to authenticated
  using ((assignee_staff_id is not null and assignee_staff_id = (select app.my_staff_id())) or unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists wop_read on public.work_order_part;
create policy wop_read on public.work_order_part for select to authenticated using (app.fac_sees_work_order(work_order_id));
drop policy if exists ml_read on public.maintenance_log;
create policy ml_read on public.maintenance_log for select to authenticated
  using ((request_id is not null and app.fac_sees_request(request_id)) or (work_order_id is not null and app.fac_sees_work_order(work_order_id)));

grant select on public.facility_booking, public.maintenance_request, public.work_order, public.work_order_part, public.maintenance_log to authenticated;
revoke insert, update, delete, truncate on public.facility_booking, public.maintenance_request, public.work_order, public.work_order_part, public.maintenance_log from authenticated;
grant select, insert, update, delete on public.facility, public.sla_policy, public.asset, public.pm_schedule to authenticated;
grant select, insert on public.asset_event to authenticated;
revoke update, delete, truncate on public.asset_event from authenticated;

-- stamp the campus on directly written rows, and keep a row's unit inside this campus
create or replace function app._fac_row_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_unit bigint; v_kind text; v_school bigint;
begin
  new.school_id := coalesce(new.school_id, public.current_school_id());
  if tg_table_name = 'facility' then v_unit := new.zone_unit_id; else v_unit := new.unit_id; end if;
  if v_unit is null then
    v_unit := app._fac_main_zone(new.school_id);
    if tg_table_name = 'facility' then new.zone_unit_id := v_unit; else new.unit_id := v_unit; end if;
  end if;
  select u.kind, u.school_id into v_kind, v_school from public.ops_unit u where u.id = v_unit;
  if v_school is distinct from new.school_id then raise exception 'That unit is not at this institution'; end if;
  if v_kind not in ('facility_zone', 'asset_store') or (tg_table_name <> 'asset' and v_kind <> 'facility_zone') then
    raise exception 'Choose a facilities zone%', case when tg_table_name = 'asset' then ' or an asset store' else '' end;
  end if;
  return new;
end $$;
do $$ declare t text;
begin
  foreach t in array array['facility', 'asset', 'pm_schedule'] loop
    execute format('drop trigger if exists fac_a_row_guard on public.%I', t);
    execute format('create trigger fac_a_row_guard before insert or update on public.%I for each row execute function app._fac_row_guard()', t);
  end loop;
end $$;

-- links inside a row must point at this campus (a facility, asset, staff or exam room of another institution is refused)
create or replace function app._fac_link_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb;
begin
  if tg_table_name = 'asset_event' then
    new.school_id := coalesce(new.school_id, (select a.school_id from public.asset a where a.id = new.asset_id));
    new.by_staff_id := app.my_staff_id();
  end if;
  j := to_jsonb(new);
  if (j ? 'facility_id') and (j->>'facility_id') is not null and not exists (select 1 from public.facility f where f.id = (j->>'facility_id')::bigint and f.school_id = new.school_id) then raise exception 'That facility is not here'; end if;
  if (j ? 'asset_id') and (j->>'asset_id') is not null and not exists (select 1 from public.asset a where a.id = (j->>'asset_id')::bigint and a.school_id = new.school_id) then raise exception 'That asset is not here'; end if;
  if (j ? 'assigned_staff_id') and (j->>'assigned_staff_id') is not null and not exists (select 1 from public.staff s where s.id = (j->>'assigned_staff_id')::bigint and s.school_id = new.school_id) then raise exception 'That person is not on the staff here'; end if;
  if (j ? 'assignee_staff_id') and (j->>'assignee_staff_id') is not null and not exists (select 1 from public.staff s where s.id = (j->>'assignee_staff_id')::bigint and s.school_id = new.school_id) then raise exception 'That person is not on the staff here'; end if;
  if (j ? 'exam_room_id') and (j->>'exam_room_id') is not null and not exists (select 1 from public.exam_room e where e.id = (j->>'exam_room_id')::bigint and e.school_id = new.school_id) then raise exception 'That exam room is not here'; end if;
  if tg_table_name = 'asset_event' then
    if (j->>'to_unit_id') is not null and not exists (select 1 from public.ops_unit u where u.id = (j->>'to_unit_id')::bigint and u.school_id = new.school_id) then raise exception 'That unit is not here'; end if;
    if (j->>'from_unit_id') is not null and not exists (select 1 from public.ops_unit u where u.id = (j->>'from_unit_id')::bigint and u.school_id = new.school_id) then raise exception 'That unit is not here'; end if;
  end if;
  return new;
end $$;
do $$ declare t text;
begin
  foreach t in array array['facility', 'asset', 'pm_schedule', 'asset_event'] loop
    execute format('drop trigger if exists fac_b_link_guard on public.%I', t);
    execute format('create trigger fac_b_link_guard before insert or update on public.%I for each row execute function app._fac_link_guard()', t);
  end loop;
end $$;

-- ============================================================ 4. booking
-- Book a facility (optionally every week for p_repeat_weeks more weeks). Any staff member books for themselves;
-- facilities staff of the zone may book for someone else (p_for_staff). Returns {series, count, status}.
create or replace function public.book_facility(p_facility bigint, p_starts timestamptz, p_ends timestamptz, p_purpose text,
  p_repeat_weeks integer default 0, p_attendees integer default null, p_for_staff bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; v_me bigint := app.my_staff_id(); v_for bigint; v_desk boolean; v_status text; v_series uuid := gen_random_uuid();
  i integer; v_s timestamptz; v_e timestamptz; v_clash timestamptz; n integer := 0;
begin
  if v_me is null then raise exception 'Only staff can book rooms'; end if;
  select * into f from public.facility where id = p_facility and school_id = public.current_school_id();
  if not found or not f.active then raise exception 'That facility is not available'; end if;
  if not f.bookable then raise exception '% cannot be booked', f.name; end if;
  v_desk := app.ops_in_unit(f.zone_unit_id, 'staff');
  v_for := coalesce(p_for_staff, v_me);
  if v_for <> v_me then
    if not v_desk then raise exception 'You can only book for yourself'; end if;
    if not exists (select 1 from public.staff s where s.id = v_for and s.school_id = f.school_id and s.left_on is null) then raise exception 'That person is not on the staff here'; end if;
  end if;
  if p_purpose is null or char_length(btrim(p_purpose)) < 2 then raise exception 'Say what the booking is for'; end if;
  if p_starts is null or p_ends is null or p_ends <= p_starts then raise exception 'The end must be after the start'; end if;
  if p_ends - p_starts > interval '14 hours' then raise exception 'A booking can be at most 14 hours'; end if;
  if p_starts < now() - interval '10 minutes' then raise exception 'That time has already passed'; end if;
  if p_starts > now() + interval '366 days' then raise exception 'Bookings open up to a year ahead'; end if;
  if coalesce(p_repeat_weeks, 0) not between 0 and 26 then raise exception 'Repeat for at most 26 weeks'; end if;
  if p_attendees is not null and f.capacity is not null and p_attendees > f.capacity then raise exception '% holds % people', f.name, f.capacity; end if;
  -- a person cannot flood the calendar
  if (select count(*) from public.facility_booking b where b.booked_by = auth.uid() and b.created_at > now() - interval '1 day') + coalesce(p_repeat_weeks, 0) >= 60 then
    raise exception 'Too many bookings today. Try again tomorrow or ask the facilities desk.';
  end if;
  v_status := case when f.needs_approval and not v_desk then 'requested' else 'approved' end;
  for i in 0 .. coalesce(p_repeat_weeks, 0) loop
    v_s := p_starts + make_interval(weeks => i); v_e := p_ends + make_interval(weeks => i);
    select b.starts_at into v_clash from public.facility_booking b
      where b.facility_id = f.id and b.status = 'approved' and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(v_s, v_e, '[)') limit 1;
    if found then
      raise exception '% is already booked on % (from %)', f.name, to_char(v_s at time zone 'Asia/Kolkata', 'DD Mon YYYY'), to_char(v_clash at time zone 'Asia/Kolkata', 'HH24:MI');
    end if;
    begin
      insert into public.facility_booking (school_id, unit_id, facility_id, series_id, by_staff_id, purpose, attendees, starts_at, ends_at, status, decided_by, decided_at)
      values (f.school_id, f.zone_unit_id, f.id, v_series, v_for, btrim(p_purpose), p_attendees, v_s, v_e, v_status,
              case when v_status = 'approved' then v_me end, case when v_status = 'approved' then now() end);
    exception when exclusion_violation then
      raise exception '% was just booked by someone else on %', f.name, to_char(v_s at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI');
    end;
    n := n + 1;
  end loop;
  if v_status = 'requested' then
    perform app._fac_tell_unit(f.zone_unit_id, true, 'facility_booking', 'fb-ask:' || v_series,
      'Booking request: ' || f.name, app._fac_name() || ' asks for ' || f.name || ' on ' || to_char(p_starts at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI')
        || case when n > 1 then ' (' || n || ' weeks)' else '' end || ': ' || left(btrim(p_purpose), 120), '/ops/facilities/approvals');
  end if;
  if v_for <> v_me then
    perform public.notify_safe(f.school_id, 'facility_booking', 'fb-for:' || v_series, null, v_for, null, '{}'::jsonb,
      f.name || ' booked for you', f.name || ' on ' || to_char(p_starts at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || ': ' || left(btrim(p_purpose), 120), '/dashboard/facilities');
  end if;
  return jsonb_build_object('series', v_series, 'count', n, 'status', v_status);
end $$;

-- Approve or decline a request (one booking, or every still-requested date of its series). Facilities staff of the zone.
create or replace function public.decide_booking(p_booking bigint, p_approve boolean, p_note text default null, p_series boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare b record; r record; n integer := 0; v_me bigint := app.my_staff_id(); v_name text;
begin
  select * into b from public.facility_booking where id = p_booking and school_id = public.current_school_id();
  if not found then raise exception 'Booking not found'; end if;
  if not app.ops_in_unit(b.unit_id, 'staff') then raise exception 'Only the facilities desk decides bookings'; end if;
  if b.by_staff_id = v_me and p_approve and not app.ops_manages('facilities') then raise exception 'Someone else must approve your own booking'; end if;
  select name into v_name from public.facility where id = b.facility_id;
  for r in select * from public.facility_booking x
           where x.status = 'requested' and (x.id = b.id or (p_series and x.series_id = b.series_id and x.ends_at > now()))
           order by x.starts_at for update loop
    begin
      update public.facility_booking set status = case when p_approve then 'approved' else 'declined' end,
             decided_by = v_me, decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
       where id = r.id;
    exception when exclusion_violation then
      raise exception '% is already booked on % (it clashes with an approved booking). Decline this one or move the other.', v_name,
        to_char(r.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI');
    end;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'This booking was already decided'; end if;
  perform app.ops_audit_write('facilities', b.unit_id, case when p_approve then 'booking_approved' else 'booking_declined' end, 'facility_booking', b.id::text, v_name, jsonb_build_object('count', n, 'note', p_note));
  perform public.notify_safe(b.school_id, 'facility_booking', 'fb-dec:' || b.id || ':' || p_approve::text, null, b.by_staff_id, null, '{}'::jsonb,
    v_name || case when p_approve then ' booking approved' else ' booking declined' end,
    v_name || ' on ' || to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || case when n > 1 then ' and ' || (n - 1) || ' more dates' else '' end
      || case when p_approve then ' is approved.' else ' was declined.' end || coalesce(' ' || nullif(btrim(coalesce(p_note, '')), ''), ''), '/dashboard/facilities');
  return n;
end $$;

-- Cancel a booking (or the rest of its series): the person it is for, who booked it, or the zone's staff.
create or replace function public.cancel_booking(p_booking bigint, p_series boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare b record; n integer; v_desk boolean;
begin
  select * into b from public.facility_booking where id = p_booking and school_id = public.current_school_id();
  if not found then raise exception 'Booking not found'; end if;
  v_desk := app.ops_in_unit(b.unit_id, 'staff');
  if not (v_desk or b.by_staff_id = app.my_staff_id() or b.booked_by = auth.uid()) then raise exception 'You cannot cancel this booking'; end if;
  update public.facility_booking set status = 'cancelled', decided_at = now(), decided_by = app.my_staff_id()
   where status in ('requested', 'approved') and ends_at > now()
     and (id = b.id or (p_series and series_id = b.series_id));
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Nothing left to cancel'; end if;
  if v_desk and b.by_staff_id is distinct from app.my_staff_id() then
    perform public.notify_safe(b.school_id, 'facility_booking', 'fb-cancel:' || b.id, null, b.by_staff_id, null, '{}'::jsonb,
      'Booking cancelled', 'Your booking on ' || to_char(b.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || ' was cancelled by the facilities desk.', '/dashboard/facilities');
  end if;
  return n;
end $$;

-- Busy times of a facility, for anyone on the staff: times only; purpose and name only for one's own or for the desk.
create or replace function public.facility_busy(p_facility bigint, p_from date, p_days integer default 7)
returns table (id bigint, starts_at timestamptz, ends_at timestamptz, status text, mine boolean, purpose text, booked_for text)
language plpgsql stable security definer set search_path = '' as $$
declare f record; v_desk boolean; v_me bigint := app.my_staff_id();
begin
  if v_me is null then raise exception 'Only staff can see room bookings'; end if;
  select * into f from public.facility x where x.id = p_facility and x.school_id = public.current_school_id();
  if not found then raise exception 'That facility is not available'; end if;
  v_desk := app.ops_in_unit(f.zone_unit_id, 'viewer');
  return query
    select b.id, b.starts_at, b.ends_at, b.status, b.by_staff_id = v_me,
           case when v_desk or b.by_staff_id = v_me then b.purpose end,
           case when v_desk or b.by_staff_id = v_me then st.full_name end
      from public.facility_booking b left join public.staff st on st.id = b.by_staff_id
     where b.facility_id = f.id and b.status in ('approved', 'requested')
       and b.ends_at > (p_from::timestamp at time zone 'Asia/Kolkata')
       and b.starts_at < ((p_from + least(greatest(coalesce(p_days, 7), 1), 62))::timestamp at time zone 'Asia/Kolkata')
     order by b.starts_at;
end $$;

-- ============================================================ 5. maintenance
-- Report a problem. Staff: anywhere (a facility, an asset, a hostel room or a place in words).
-- A student: only the hostel room they are allocated to now. Returns the request id.
create or replace function public.raise_maintenance(p_title text, p_category text, p_priority text default 'normal', p_description text default null,
  p_facility bigint default null, p_hostel_room bigint default null, p_location text default null, p_asset bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_staff bigint := app.my_staff_id(); v_student bigint := app.me_student();
  v_unit bigint; v_hunit bigint; v_hostel bigint; v_id bigint; v_room text; v_fac record; v_fac_name text; v_asset record; v_prio text := coalesce(p_priority, 'normal');
begin
  if v_school is null or (v_staff is null and v_student is null) then raise exception 'Only staff and students can report problems'; end if;
  if p_title is null or char_length(btrim(p_title)) < 3 then raise exception 'Say in a few words what is wrong'; end if;
  if p_category is null or p_category not in ('electrical', 'plumbing', 'carpentry', 'civil', 'cleaning', 'it', 'ac', 'furniture', 'pest', 'security', 'other') then raise exception 'Choose what kind of problem it is'; end if;
  if v_prio not in ('low', 'normal', 'high', 'urgent') then raise exception 'Choose how urgent it is'; end if;
  if (select count(*) from public.maintenance_request r where r.raised_by = auth.uid() and r.created_at > now() - interval '1 day') >= 15 then
    raise exception 'You have reported many problems today. Please wait, or call the facilities desk.';
  end if;
  if v_staff is null then
    -- a student: their own allocated hostel room only
    if p_hostel_room is null then raise exception 'Choose your hostel room'; end if;
    if not exists (select 1 from public.hostel_allocation a where a.student_id = v_student and a.room_id = p_hostel_room and a.school_id = v_school
                   and a.from_date <= (now() at time zone 'Asia/Kolkata')::date and (a.to_date is null or a.to_date >= (now() at time zone 'Asia/Kolkata')::date)) then
      raise exception 'You can only report problems in your own hostel room';
    end if;
    p_facility := null; p_asset := null;
  end if;
  if p_facility is not null then
    select * into v_fac from public.facility where id = p_facility and school_id = v_school;
    if not found then raise exception 'That facility is not here'; end if;
    v_unit := v_fac.zone_unit_id; v_fac_name := v_fac.name;
  end if;
  if p_asset is not null then
    select * into v_asset from public.asset where id = p_asset and school_id = v_school;
    if not found then raise exception 'That asset is not here'; end if;
    if v_unit is null and (select kind from public.ops_unit where id = v_asset.unit_id) = 'facility_zone' then v_unit := v_asset.unit_id; end if;
    if v_unit is null and v_asset.facility_id is not null then v_unit := (select zone_unit_id from public.facility where id = v_asset.facility_id); end if;
  end if;
  if p_hostel_room is not null then
    select r.hostel_id, h.name || ', room ' || r.name into v_hostel, v_room from public.hostel_room r join public.hostel h on h.id = r.hostel_id
     where r.id = p_hostel_room and r.school_id = v_school;
    if v_hostel is null then raise exception 'That hostel room is not here'; end if;
    v_hunit := app._fac_hostel_unit(v_hostel);
  end if;
  v_unit := coalesce(v_unit, app._fac_main_zone(v_school));
  insert into public.maintenance_request (school_id, unit_id, hostel_unit_id, facility_id, hostel_room_id, asset_id, location, category, priority, title, description,
                                          raised_staff_id, raised_student_id, sla_due_at)
  values (v_school, v_unit, v_hunit, p_facility, p_hostel_room, p_asset,
          left(coalesce(nullif(btrim(coalesce(p_location, '')), ''), v_room), 200), p_category, v_prio, left(btrim(p_title), 160),
          nullif(btrim(coalesce(p_description, '')), ''), v_staff, case when v_staff is null then v_student end,
          now() + make_interval(secs => (app._fac_sla_hours(v_school, p_category, v_prio) * 3600)::double precision))
  returning id into v_id;
  perform app._fac_log(v_school, v_id, null, 'Reported', null);
  perform app._fac_tell_unit(v_unit, v_prio in ('high', 'urgent'), 'maintenance', 'mr-new:' || v_id,
    case when v_prio = 'urgent' then 'URGENT: ' else '' end || 'Problem reported: ' || left(btrim(p_title), 80),
    app._fac_name() || ' reported ' || p_category || ' at ' || coalesce(nullif(btrim(coalesce(p_location, '')), ''), v_room, v_fac_name, 'the campus') || '.', '/ops/maintenance/' || v_id);
  return v_id;
end $$;

-- A student's hostel room now (CampusTwin's "report a problem in my room"); students cannot read allocations directly.
create or replace function public.my_hostel_room()
returns table (room_id bigint, room text, hostel text)
language sql stable security definer set search_path = '' as $$
  select a.room_id, r.name, h.name from public.hostel_allocation a
    join public.hostel_room r on r.id = a.room_id join public.hostel h on h.id = r.hostel_id
   where a.student_id = app.me_student() and a.school_id = public.current_school_id()
     and a.from_date <= (now() at time zone 'Asia/Kolkata')::date and (a.to_date is null or a.to_date >= (now() at time zone 'Asia/Kolkata')::date)
   order by a.from_date desc limit 1;
$$;

-- Assign (or re-assign) the work order of a request: a technician on the staff and/or an outside vendor.
create or replace function public.assign_work_order(p_request bigint, p_assignee bigint default null, p_vendor text default null,
  p_due timestamptz default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare r record; v_wo bigint; v_old bigint; v_name text;
begin
  select * into r from public.maintenance_request where id = p_request and school_id = public.current_school_id() for update;
  if not found then raise exception 'Request not found'; end if;
  if not app.ops_in_unit(r.unit_id, 'staff') then raise exception 'Only the facilities team assigns work'; end if;
  if r.status in ('closed', 'cancelled') then raise exception 'This request is closed'; end if;
  if p_assignee is null and nullif(btrim(coalesce(p_vendor, '')), '') is null then raise exception 'Choose a technician or name a vendor'; end if;
  if p_assignee is not null then
    select full_name into v_name from public.staff s where s.id = p_assignee and s.school_id = r.school_id and s.left_on is null;
    if v_name is null then raise exception 'That person is not on the staff here'; end if;
  end if;
  select id, assignee_staff_id into v_wo, v_old from public.work_order where request_id = r.id and status <> 'cancelled' for update;
  if v_wo is null then
    insert into public.work_order (school_id, unit_id, request_id, asset_id, facility_id, title, category, priority, status, assignee_staff_id, vendor, due_at, notes)
    values (r.school_id, r.unit_id, r.id, r.asset_id, r.facility_id, r.title, r.category, r.priority, 'assigned', p_assignee,
            nullif(btrim(coalesce(p_vendor, '')), ''), coalesce(p_due, r.sla_due_at), nullif(btrim(coalesce(p_note, '')), ''))
    returning id into v_wo;
  else
    update public.work_order set assignee_staff_id = p_assignee, vendor = nullif(btrim(coalesce(p_vendor, '')), ''),
           due_at = coalesce(p_due, due_at), status = case when status in ('open', 'done') then 'assigned' else status end,
           finished_at = case when status = 'done' then null else finished_at end
     where id = v_wo;
  end if;
  update public.maintenance_request set status = case when status in ('new', 'done') then 'assigned' else status end, done_at = null where id = r.id;
  perform app.ops_audit_write('facilities', r.unit_id, 'work_assigned', 'work_order', v_wo::text, left(r.title, 160), jsonb_build_object('assignee', p_assignee, 'vendor', p_vendor));
  perform app._fac_log(r.school_id, r.id, v_wo, 'Assigned to ' || coalesce(v_name, '') || case when v_name is not null and nullif(btrim(coalesce(p_vendor, '')), '') is not null then ' and ' else '' end
    || coalesce(nullif(btrim(coalesce(p_vendor, '')), ''), ''), p_note);
  if p_assignee is not null and p_assignee is distinct from v_old then
    perform public.notify_safe(r.school_id, 'maintenance', 'wo-assign:' || v_wo || ':' || p_assignee, null, p_assignee, null, '{}'::jsonb,
      'Work order #' || v_wo || ': ' || left(r.title, 80), 'You are assigned: ' || left(r.title, 120) || coalesce(' at ' || r.location, '') || '. Fix by '
        || to_char(coalesce(p_due, r.sla_due_at) at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || '.', '/ops/maintenance/work/' || v_wo);
  end if;
  return v_wo;
end $$;

-- (Re-)assign a work order by its id: preventive and desk-made work orders have no request. The zone's staff.
create or replace function public.work_order_assign(p_wo bigint, p_assignee bigint default null, p_vendor text default null,
  p_due timestamptz default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare w record; v_name text; v_vendor text := nullif(btrim(coalesce(p_vendor, '')), '');
begin
  select * into w from public.work_order where id = p_wo and school_id = public.current_school_id() for update;
  if not found then raise exception 'Work order not found'; end if;
  if w.request_id is not null then perform public.assign_work_order(w.request_id, p_assignee, p_vendor, p_due, p_note); return; end if;
  if not app.ops_in_unit(w.unit_id, 'staff') then raise exception 'Only the facilities team assigns work'; end if;
  if w.status in ('done', 'cancelled') then raise exception 'This work order is finished'; end if;
  if p_assignee is null and v_vendor is null then raise exception 'Choose a technician or name a vendor'; end if;
  if p_assignee is not null then
    select full_name into v_name from public.staff s where s.id = p_assignee and s.school_id = w.school_id and s.left_on is null;
    if v_name is null then raise exception 'That person is not on the staff here'; end if;
  end if;
  update public.work_order set assignee_staff_id = p_assignee, vendor = v_vendor, due_at = coalesce(p_due, due_at),
         status = case when status = 'open' then 'assigned' else status end
   where id = w.id;
  perform app._fac_log(w.school_id, null, w.id, 'Assigned to ' || concat_ws(' and ', v_name, v_vendor), p_note);
  perform app.ops_audit_write('facilities', w.unit_id, 'work_assigned', 'work_order', w.id::text, left(w.title, 160), jsonb_build_object('assignee', p_assignee, 'vendor', v_vendor));
  if p_assignee is not null and p_assignee is distinct from w.assignee_staff_id then
    perform public.notify_safe(w.school_id, 'maintenance', 'wo-assign:' || w.id || ':' || p_assignee, null, p_assignee, null, '{}'::jsonb,
      'Work order #' || w.id || ': ' || left(w.title, 80), 'You are assigned: ' || left(w.title, 160), '/ops/maintenance/work/' || w.id);
  end if;
end $$;

-- A work order on its own (no request), e.g. an inspection: the zone's staff.
create or replace function public.create_work_order(p_unit bigint, p_title text, p_category text default 'other', p_priority text default 'normal',
  p_assignee bigint default null, p_vendor text default null, p_due timestamptz default null, p_asset bigint default null, p_facility bigint default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_wo bigint; v_unit bigint := p_unit;
begin
  if v_unit is null then v_unit := app._fac_main_zone(v_school); end if;
  if not exists (select 1 from public.ops_unit u where u.id = v_unit and u.school_id = v_school and u.kind = 'facility_zone') then raise exception 'Choose a facilities zone'; end if;
  if not app.ops_in_unit(v_unit, 'staff') then raise exception 'Only the facilities team creates work orders'; end if;
  if p_title is null or char_length(btrim(p_title)) < 3 then raise exception 'Give the work order a title'; end if;
  if coalesce(p_priority, 'normal') not in ('low', 'normal', 'high', 'urgent') then raise exception 'Choose a priority'; end if;
  if p_assignee is not null and not exists (select 1 from public.staff s where s.id = p_assignee and s.school_id = v_school and s.left_on is null) then raise exception 'That person is not on the staff here'; end if;
  if p_asset is not null and not exists (select 1 from public.asset a where a.id = p_asset and a.school_id = v_school) then raise exception 'That asset is not here'; end if;
  if p_facility is not null and not exists (select 1 from public.facility f where f.id = p_facility and f.school_id = v_school) then raise exception 'That facility is not here'; end if;
  insert into public.work_order (school_id, unit_id, asset_id, facility_id, title, category, priority, status, assignee_staff_id, vendor, due_at, notes)
  values (v_school, v_unit, p_asset, p_facility, left(btrim(p_title), 200), coalesce(p_category, 'other'), coalesce(p_priority, 'normal'),
          case when p_assignee is not null or nullif(btrim(coalesce(p_vendor, '')), '') is not null then 'assigned' else 'open' end,
          p_assignee, nullif(btrim(coalesce(p_vendor, '')), ''), coalesce(p_due, now() + make_interval(secs => (app._fac_sla_hours(v_school, coalesce(p_category, 'other'), coalesce(p_priority, 'normal')) * 3600)::double precision)),
          nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_wo;
  perform app._fac_log(v_school, null, v_wo, 'Created', p_note);
  if p_assignee is not null then
    perform public.notify_safe(v_school, 'maintenance', 'wo-assign:' || v_wo || ':' || p_assignee, null, p_assignee, null, '{}'::jsonb,
      'Work order #' || v_wo || ': ' || left(btrim(p_title), 80), 'You are assigned: ' || left(btrim(p_title), 160), '/ops/maintenance/work/' || v_wo);
  end if;
  return v_wo;
end $$;

-- Progress on a work order: the technician on it, or the zone's staff. Status in_progress / on_hold / done / cancelled
-- (cancelled: staff only), a note, and costs. The request follows; whoever raised it is told when it is done.
create or replace function public.work_order_update(p_wo bigint, p_status text default null, p_note text default null,
  p_labour_cost numeric default null, p_vendor_cost numeric default null)
returns void language plpgsql security definer set search_path = '' as $$
declare w record; r record; v_desk boolean; v_tech boolean; v_status text;
begin
  select * into w from public.work_order where id = p_wo and school_id = public.current_school_id() for update;
  if not found then raise exception 'Work order not found'; end if;
  v_desk := app.ops_in_unit(w.unit_id, 'staff');
  v_tech := w.assignee_staff_id is not null and w.assignee_staff_id = app.my_staff_id();
  if not (v_desk or v_tech) then raise exception 'This work order is not yours'; end if;
  if w.status in ('done', 'cancelled') and p_status is not null and p_status <> w.status and not v_desk then raise exception 'This work order is finished'; end if;
  v_status := coalesce(p_status, w.status);
  if v_status not in ('open', 'assigned', 'in_progress', 'on_hold', 'done', 'cancelled') then raise exception 'Unknown status'; end if;
  if v_status = 'cancelled' and not v_desk then raise exception 'Only the facilities team cancels work'; end if;
  if (p_labour_cost is not null and p_labour_cost < 0) or (p_vendor_cost is not null and p_vendor_cost < 0) then raise exception 'Costs cannot be negative'; end if;
  update public.work_order set status = v_status,
         started_at = case when v_status in ('in_progress', 'done') then coalesce(started_at, now()) else started_at end,
         finished_at = case when v_status = 'done' then coalesce(finished_at, now()) when v_status <> 'done' then null end,
         labour_cost = coalesce(p_labour_cost, labour_cost), vendor_cost = coalesce(p_vendor_cost, vendor_cost),
         notes = case when nullif(btrim(coalesce(p_note, '')), '') is null then notes else left(coalesce(notes || E'\n', '') || btrim(p_note), 2000) end
   where id = w.id;
  if w.request_id is not null then
    select * into r from public.maintenance_request where id = w.request_id for update;
    update public.maintenance_request set
      status = case v_status when 'in_progress' then 'in_progress' when 'on_hold' then 'on_hold' when 'done' then 'done'
                             when 'cancelled' then 'new' when 'assigned' then 'assigned' else status end,
      done_at = case when v_status = 'done' then now() else null end
     where id = r.id and status not in ('closed', 'cancelled');
    if v_status = 'done' and w.status <> 'done' then
      if r.raised_staff_id is not null then
        perform public.notify_safe(r.school_id, 'maintenance', 'mr-done:' || r.id || ':' || w.id, null, r.raised_staff_id, null, '{}'::jsonb,
          'Fixed: ' || left(r.title, 80), 'The problem you reported (' || left(r.title, 100) || ') is marked done. If it is not fixed, reopen it in Facilities.', '/dashboard/facilities');
      elsif r.raised_student_id is not null then
        perform public.notify_safe(r.school_id, 'maintenance', 'mr-done:' || r.id || ':' || w.id, null, null, r.raised_student_id, '{}'::jsonb,
          'Fixed: ' || left(r.title, 80), 'The problem you reported (' || left(r.title, 100) || ') is marked done. If it is not fixed, reopen it in Facilities.', '/dashboard/facilities');
      end if;
    end if;
  end if;
  -- the asset's history records the repair or service
  if v_status = 'done' and w.status <> 'done' and w.asset_id is not null then
    insert into public.asset_event (school_id, asset_id, kind, cost, work_order_id, note, by_staff_id)
    values (w.school_id, w.asset_id, case when w.pm_schedule_id is not null then 'service' else 'repair' end,
            nullif(coalesce(coalesce(p_labour_cost, w.labour_cost), 0) + coalesce(coalesce(p_vendor_cost, w.vendor_cost), 0), 0), w.id, left(w.title, 1000), app.my_staff_id());
    update public.asset set status = 'in_use' where id = w.asset_id and status = 'under_repair';
  end if;
  if v_status = 'cancelled' and w.status <> 'cancelled' then perform app.ops_audit_write('facilities', w.unit_id, 'work_cancelled', 'work_order', w.id::text, left(w.title, 160), jsonb_build_object('note', p_note)); end if;
  perform app._fac_log(w.school_id, w.request_id, w.id,
    case v_status when 'in_progress' then 'Work started' when 'on_hold' then 'On hold' when 'done' then 'Done' when 'cancelled' then 'Work order cancelled'
                  when 'assigned' then 'Reopened' else 'Updated' end, p_note);
end $$;

-- The person who raised it confirms the fix (closed), reopens it, or withdraws it while new; the zone's staff may also
-- close it (a duplicate, or nothing to fix) with a note.
create or replace function public.close_maintenance(p_request bigint, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; v_desk boolean; v_mine boolean;
begin
  select * into r from public.maintenance_request where id = p_request and school_id = public.current_school_id() for update;
  if not found then raise exception 'Request not found'; end if;
  v_desk := app.ops_in_unit(r.unit_id, 'staff');
  v_mine := r.raised_by = auth.uid();
  if not (v_desk or v_mine) then raise exception 'This is not your request'; end if;
  if p_action = 'close' then
    if r.status in ('closed', 'cancelled') then raise exception 'Already closed'; end if;
    if not v_desk and r.status <> 'done' then raise exception 'You can confirm once the work is marked done'; end if;
    if v_desk and r.status <> 'done' and nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'Say why it is closed without the work being done'; end if;
    update public.maintenance_request set status = 'closed', closed_at = now() where id = r.id;
    update public.work_order set status = 'cancelled' where request_id = r.id and status in ('open', 'assigned', 'in_progress', 'on_hold');
    perform app._fac_log(r.school_id, r.id, null, case when v_mine and r.status = 'done' then 'Confirmed fixed' else 'Closed' end, p_note);
    if v_desk and r.status <> 'done' then perform app.ops_audit_write('facilities', r.unit_id, 'request_closed_unfixed', 'maintenance_request', r.id::text, left(r.title, 160), jsonb_build_object('note', p_note)); end if;
  elsif p_action = 'reopen' then
    if not v_mine and not v_desk then raise exception 'This is not your request'; end if;
    if r.status not in ('done', 'closed') then raise exception 'Only finished requests can be reopened'; end if;
    if coalesce(r.done_at, r.closed_at, now()) < now() - interval '30 days' then raise exception 'Report it again: this one finished over a month ago'; end if;
    update public.maintenance_request set status = case when exists (select 1 from public.work_order w where w.request_id = r.id and w.status <> 'cancelled') then 'assigned' else 'new' end,
           done_at = null, closed_at = null where id = r.id;
    update public.work_order set status = 'assigned', finished_at = null where request_id = r.id and status = 'done';
    perform app._fac_log(r.school_id, r.id, null, 'Reopened', p_note);
    perform app._fac_tell_unit(r.unit_id, true, 'maintenance', 'mr-reopen:' || r.id || ':' || extract(epoch from now())::bigint, 'Reopened: ' || left(r.title, 80),
      app._fac_name() || ' says it is not fixed' || coalesce(': ' || left(nullif(btrim(coalesce(p_note, '')), ''), 200), '.'), '/ops/maintenance/' || r.id);
  elsif p_action = 'withdraw' then
    if not v_mine then raise exception 'Only the person who reported it can withdraw it'; end if;
    if r.status <> 'new' then raise exception 'Work has started; ask the facilities desk to close it'; end if;
    update public.maintenance_request set status = 'cancelled', closed_at = now() where id = r.id;
    perform app._fac_log(r.school_id, r.id, null, 'Withdrawn', p_note);
  else
    raise exception 'Unknown action';
  end if;
end $$;

-- Change a request's priority or category (the SLA due time follows), or attach the photo key after the upload.
create or replace function public.maintenance_triage(p_request bigint, p_priority text default null, p_category text default null, p_unit bigint default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; v_prio text; v_cat text;
begin
  select * into r from public.maintenance_request where id = p_request and school_id = public.current_school_id() for update;
  if not found then raise exception 'Request not found'; end if;
  if not app.ops_in_unit(r.unit_id, 'staff') then raise exception 'Only the facilities team changes this'; end if;
  v_prio := coalesce(p_priority, r.priority); v_cat := coalesce(p_category, r.category);
  if v_prio not in ('low', 'normal', 'high', 'urgent') then raise exception 'Choose a priority'; end if;
  if v_cat not in ('electrical', 'plumbing', 'carpentry', 'civil', 'cleaning', 'it', 'ac', 'furniture', 'pest', 'security', 'other') then raise exception 'Choose a category'; end if;
  if p_unit is not null and p_unit <> r.unit_id then
    if not exists (select 1 from public.ops_unit u where u.id = p_unit and u.school_id = r.school_id and u.kind = 'facility_zone') then raise exception 'Choose a facilities zone'; end if;
    if not app.ops_in_unit(p_unit, 'staff') then raise exception 'You cannot move it to that zone'; end if;
  end if;
  update public.maintenance_request set priority = v_prio, category = v_cat, unit_id = coalesce(p_unit, unit_id),
         sla_due_at = case when v_prio <> r.priority or v_cat <> r.category
                           then created_at + make_interval(secs => (app._fac_sla_hours(r.school_id, v_cat, v_prio) * 3600)::double precision) else sla_due_at end
   where id = r.id;
  update public.work_order set priority = v_prio, category = v_cat, unit_id = coalesce(p_unit, unit_id) where request_id = r.id and status <> 'cancelled';
  perform app._fac_log(r.school_id, r.id, null, 'Changed to ' || v_prio || ', ' || v_cat, null);
end $$;

create or replace function public.maintenance_set_photo(p_request bigint, p_key text)
returns text language plpgsql security definer set search_path = '' as $$
declare r record; v_old text;
begin
  select * into r from public.maintenance_request where id = p_request and school_id = public.current_school_id() for update;
  if not found then raise exception 'Request not found'; end if;
  if not (r.raised_by = auth.uid() or app.ops_in_unit(r.unit_id, 'staff')) then raise exception 'You cannot add a photo here'; end if;
  -- keys come from the Ops app's opsKey(school, 'facilities', unit): ops/<campus>/facilities/<unit>/...
  if p_key is not null and (p_key not like 'ops/' || r.school_id || '/facilities/' || r.unit_id || '/%' or p_key ~ '\.\.') then raise exception 'That file does not belong here'; end if;
  v_old := r.photo_path;
  update public.maintenance_request set photo_path = p_key where id = r.id;
  -- the upload is in use, so package A's clean-up keeps it (0314 section 10)
  if p_key is not null then perform app.ops_file_used(p_key); end if;
  return v_old;
end $$;

-- Issue parts from the store to a work order (stock goes down through the inventory's own rule).
create or replace function public.work_order_issue_part(p_wo bigint, p_item bigint, p_qty numeric, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare w record; v_item record; v_move bigint; v_part bigint;
begin
  select * into w from public.work_order where id = p_wo and school_id = public.current_school_id() for update;
  if not found then raise exception 'Work order not found'; end if;
  if not (app.ops_in_unit(w.unit_id, 'staff') or (w.assignee_staff_id is not null and w.assignee_staff_id = app.my_staff_id())) then raise exception 'This work order is not yours'; end if;
  if w.status in ('done', 'cancelled') then raise exception 'This work order is finished'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'Enter a quantity'; end if;
  select * into v_item from public.inventory_item where id = p_item and school_id = w.school_id;
  if not found then raise exception 'That item is not in the store here'; end if;
  insert into public.inventory_move (school_id, item_id, kind, qty, person, note, by_staff)
  values (w.school_id, v_item.id, 'issued', p_qty, (select full_name from public.staff where id = w.assignee_staff_id),
          left('Work order #' || w.id || coalesce(': ' || nullif(btrim(coalesce(p_note, '')), ''), ''), 300), app.my_staff_id())
  returning id into v_move;
  insert into public.work_order_part (school_id, work_order_id, item_id, qty, move_id, issued_by)
  values (w.school_id, w.id, v_item.id, p_qty, v_move, app.my_staff_id()) returning id into v_part;
  perform app.ops_audit_write('facilities', w.unit_id, 'parts_issued', 'work_order', w.id::text, v_item.name, jsonb_build_object('item', v_item.id, 'qty', p_qty, 'move', v_move));
  perform app._fac_log(w.school_id, w.request_id, w.id, 'Parts issued: ' || p_qty || ' ' || v_item.unit || ' ' || v_item.name, p_note);
  return v_part;
end $$;

-- Open requests past their SLA, in the units this person sees (row rules apply).
create or replace function public.sla_overdue()
returns table (id bigint, title text, category text, priority text, status text, location text, unit_id bigint, sla_due_at timestamptz, hours_late numeric, assignee text)
language sql stable security invoker set search_path = '' as $$
  select r.id, r.title, r.category, r.priority, r.status, r.location, r.unit_id, r.sla_due_at,
         round((extract(epoch from now() - r.sla_due_at) / 3600)::numeric, 1),
         (select coalesce(st.full_name, w.vendor) from public.work_order w left join public.staff st on st.id = w.assignee_staff_id
           where w.request_id = r.id and w.status <> 'cancelled' limit 1)
    from public.maintenance_request r
   where r.status in ('new', 'assigned', 'in_progress', 'on_hold') and r.sla_due_at < now()
   order by r.sla_due_at limit 200;
$$;

-- Counts for the facilities home (one round trip; row rules apply).
create or replace function public.facilities_summary()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'open', (select count(*) from public.maintenance_request r where r.status in ('new', 'assigned', 'in_progress', 'on_hold')),
    'new', (select count(*) from public.maintenance_request r where r.status = 'new'),
    'overdue', (select count(*) from public.maintenance_request r where r.status in ('new', 'assigned', 'in_progress', 'on_hold') and r.sla_due_at < now()),
    'done_7d', (select count(*) from public.maintenance_request r where r.done_at > now() - interval '7 days'),
    'my_work', (select count(*) from public.work_order w where w.assignee_staff_id = app.my_staff_id() and w.status in ('open', 'assigned', 'in_progress', 'on_hold')),
    'pm_due', (select count(*) from public.work_order w where w.pm_schedule_id is not null and w.status in ('open', 'assigned', 'in_progress', 'on_hold')),
    'pending_bookings', (select count(*) from public.facility_booking b where b.status = 'requested' and b.ends_at > now() and b.unit_id = any (app.my_ops_unit_ids('staff'))),
    'bookings_today', (select count(*) from public.facility_booking b where b.status = 'approved' and b.unit_id = any (app.my_ops_unit_ids('viewer'))
                         and (b.starts_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date),
    'warranty_30d', (select count(*) from public.asset a where a.warranty_to between current_date and current_date + 30 and a.status not in ('written_off', 'disposed', 'lost')),
    'amc_30d', (select count(*) from public.asset a where a.amc_to between current_date and current_date + 30 and a.status not in ('written_off', 'disposed', 'lost')),
    'amc_lapsed', (select count(*) from public.asset a where a.amc_to < current_date and a.amc_to > current_date - 90 and a.status not in ('written_off', 'disposed', 'lost')),
    'assets', (select count(*) from public.asset a where a.status not in ('written_off', 'disposed', 'lost')));
$$;

-- People the facilities team can assign work to (zone staff who are not heads cannot use package A's staff list).
create or replace function public.fac_staff_options()
returns table (id bigint, full_name text, role text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.full_name, s.role::text from public.staff s
   where s.school_id = public.current_school_id() and s.left_on is null
     and exists (select 1 from public.ops_unit u where u.id = any(app.my_ops_unit_ids('staff')) and u.kind in ('facility_zone', 'asset_store'))
   order by s.full_name limit 2000;
$$;

-- Store items, to issue parts to a work order (the store's own read rules are for the office and stores staff).
create or replace function public.fac_store_items()
returns table (id bigint, name text, unit text, stock numeric, category text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.name, i.unit, i.stock, i.category from public.inventory_item i
   where i.school_id = public.current_school_id()
     and (exists (select 1 from public.ops_unit u where u.id = any(app.my_ops_unit_ids('staff')) and u.kind = 'facility_zone')
          or exists (select 1 from public.work_order w where w.school_id = i.school_id and w.assignee_staff_id = app.my_staff_id()
                      and w.status in ('open', 'assigned', 'in_progress', 'on_hold')))
   order by i.name limit 2000;
$$;

-- Add the exam rooms as facilities of a zone (name, capacity, link); rooms already added or named the same are skipped.
create or replace function public.fac_import_exam_rooms(p_unit bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); n integer;
begin
  if not exists (select 1 from public.ops_unit u where u.id = p_unit and u.school_id = v_school and u.kind = 'facility_zone') then raise exception 'Choose a facilities zone'; end if;
  if not app.ops_in_unit(p_unit, 'head') then raise exception 'Only the head of the zone adds rooms'; end if;
  insert into public.facility (school_id, zone_unit_id, name, kind, capacity, bookable, needs_approval, exam_room_id)
  select v_school, p_unit, left(e.name, 120), 'classroom', e.capacity, true, false, e.id
    from public.exam_room e
   where e.school_id = v_school and e.active
     and not exists (select 1 from public.facility f where f.school_id = v_school and (f.exam_room_id = e.id or lower(f.name) = lower(e.name)))
  on conflict (school_id, name) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================ 6. preventive maintenance
create or replace function app._fac_pm_step(p_unit text, p_n integer) returns interval
language sql immutable set search_path = '' as $$
  select case p_unit when 'day' then make_interval(days => p_n) when 'week' then make_interval(weeks => p_n)
                     when 'month' then make_interval(months => p_n) else make_interval(years => p_n) end;
$$;

-- Make the work orders that are due (set-based, safe to run twice: one work order per schedule and due date).
-- The nightly job runs it for every campus; a head runs it now for their own campus with pm_run_now().
create or replace function app.fac_pm_generate(p_school bigint, p_units bigint[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer; r record; v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  with due as (
    select p.* from public.pm_schedule p
     where p.active and p.next_due <= v_today + p.lead_days and (p_school is null or p.school_id = p_school) and (p_units is null or p.unit_id = any(p_units))
     for update skip locked),
  ins as (
    insert into public.work_order (school_id, unit_id, pm_schedule_id, pm_due_on, asset_id, facility_id, title, category, priority, status, assignee_staff_id, vendor, due_at, created_by)
    select d.school_id, d.unit_id, d.id, d.next_due, d.asset_id, d.facility_id, left('Preventive: ' || d.title, 200), d.category, 'normal',
           case when d.assignee_staff_id is not null or d.vendor is not null then 'assigned' else 'open' end, d.assignee_staff_id, d.vendor,
           ((d.next_due + 1)::timestamp at time zone 'Asia/Kolkata'), null
      from due d
    on conflict (pm_schedule_id, pm_due_on) do nothing
    returning id),
  adv as (
    update public.pm_schedule p set last_generated_on = v_today,
           next_due = greatest((p.next_due + app._fac_pm_step(p.every_unit, p.every_n))::date, v_today + 1)
      from due d where p.id = d.id
    returning p.id)
  select count(*) into n from ins;
  -- tell the technicians (work orders made in this transaction)
  for r in select w.id, w.school_id, w.assignee_staff_id, w.title from public.work_order w
            where w.pm_schedule_id is not null and w.created_at = now() and w.assignee_staff_id is not null and (p_school is null or w.school_id = p_school) loop
    perform public.notify_safe(r.school_id, 'maintenance', 'wo-assign:' || r.id || ':' || r.assignee_staff_id, null, r.assignee_staff_id, null, '{}'::jsonb,
      'Work order #' || r.id || ': ' || left(r.title, 80), 'Scheduled work is due: ' || left(r.title, 160), '/ops/maintenance/work/' || r.id);
  end loop;
  return n;
end $$;

create or replace function public.pm_run_now() returns integer
language plpgsql security definer set search_path = '' as $$
begin
  -- the head of facilities: the whole campus; a zone head: their zones
  if app.ops_manages('facilities') then return app.fac_pm_generate(public.current_school_id(), null); end if;
  if cardinality(app.my_ops_unit_ids('head')) = 0 then raise exception 'Only the head of facilities or of a zone runs this'; end if;
  return app.fac_pm_generate(public.current_school_id(), app.my_ops_unit_ids('head'));
end $$;

-- ============================================================ 7. change log, Main zones
select app.ops_audit_attach(t::regclass) from unnest(array['public.facility', 'public.facility_booking', 'public.sla_policy', 'public.asset', 'public.pm_schedule',
  'public.maintenance_request', 'public.work_order', 'public.work_order_part', 'public.asset_event']) t;
-- every campus gets its "Whole campus" facilities zone now (a demo login cannot make one later: units are guarded)
select app.ops_main_unit(s.id, 'facility_zone') from public.school s;

-- CampusTwin shows "Facilities" (book a room, report a problem) where modules.facilities is on: the sample institutions
-- and the demo school now; others when they switch it on.
update public.school set modules = coalesce(modules, '{}'::jsonb) || '{"facilities": true}'::jsonb
 where (is_sample or slug = 'snm') and not coalesce(modules ? 'facilities', false);

-- ============================================================ 8. grants
do $$ declare f text;
begin
  foreach f in array array[
    'app._fac_main_zone(bigint)', 'app._fac_hostel_unit(bigint)', 'app._fac_sla_hours(bigint, text, text)', 'app._fac_name()',
    'app._fac_tell_unit(bigint, boolean, text, text, text, text, text)', 'app._fac_log(bigint, bigint, bigint, text, text)',
    'app._fac_row_guard()', 'app._fac_link_guard()', 'app._fac_pm_step(text, integer)', 'app.fac_pm_generate(bigint, bigint[])'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  -- used inside row rules: callable by signed-in people, never by anon
  foreach f in array array['app.fac_sees_request(bigint)', 'app.fac_sees_work_order(bigint)', 'app.fac_sees_asset(bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.book_facility(bigint, timestamptz, timestamptz, text, integer, integer, bigint)', 'public.decide_booking(bigint, boolean, text, boolean)',
    'public.cancel_booking(bigint, boolean)', 'public.facility_busy(bigint, date, integer)',
    'public.raise_maintenance(text, text, text, text, bigint, bigint, text, bigint)', 'public.assign_work_order(bigint, bigint, text, timestamptz, text)',
    'public.create_work_order(bigint, text, text, text, bigint, text, timestamptz, bigint, bigint, text)',
    'public.work_order_update(bigint, text, text, numeric, numeric)', 'public.work_order_assign(bigint, bigint, text, timestamptz, text)', 'public.close_maintenance(bigint, text, text)',
    'public.maintenance_triage(bigint, text, text, bigint)', 'public.maintenance_set_photo(bigint, text)',
    'public.work_order_issue_part(bigint, bigint, numeric, text)', 'public.my_hostel_room()', 'public.fac_staff_options()', 'public.fac_store_items()', 'public.fac_import_exam_rooms(bigint)', 'public.sla_overdue()', 'public.facilities_summary()', 'public.pm_run_now()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ============================================================ 9. notifications and the nightly job
insert into public.notification_event_type (key, label, urgent, channels, sort) values
  ('facility_booking', 'Room and hall bookings', false, '{}', 430),
  ('maintenance', 'Maintenance requests and work orders', false, '{}', 431)
on conflict (key) do nothing;

select cron.unschedule(jobid) from cron.job where jobname = 'ops-pm-generate';
select cron.schedule('ops-pm-generate', '10 0 * * *', 'select app.fac_pm_generate(null, null)');

commit;
notify pgrst, 'reload schema';
