-- 0319 Eternity Operations, package D (2 of 2): front desk and gates per gate unit, stores per store unit.
-- Front desk / gate (ops_unit kind 'gate'; a front desk is a gate unit too):
--   * visitor.ops_unit_id, gate_pass.ops_unit_id, gate_scan_log.ops_unit_id (old rows and CampusTwin inserts -> the
--     campus "Main Gate"). Unit staff read and work only their gate's visitors and passes; front desk / gate heads,
--     the office and the principal see every gate (management reads).
--   * gate passes: CampusTwin's trigger function only let the office / principal decide. The trigger now runs
--     public.opsd_gate_pass_rules(): the same rules, and staff of the pass's gate count as the office; any gate's staff
--     may record "left" on an approved pass at the gate (the scan). Parents' rights are unchanged.
--   * front_desk_log: enquiries, phone calls, couriers in / out, keys handed out and back.
--   * gate_log: every movement at a gate (students, staff, visitors, vehicles), by scan or by hand, flagged when a
--     student leaves without an approved pass. public.ops_gate_scan() does the card scan (student ID card QR or
--     admission number, staff employee code, visitor badge).
-- Stores (ops_unit kind 'store'):
--   * inventory_item.store_unit_id (+ code, reorder_qty); the same item name may now exist in two stores
--     (unique per store instead of per campus). inventory_move.store_unit_id / dept / to_unit_id / request_id.
--   * inventory_purchase_request: raised by store staff, approved by the store head / inventory head, received
--     into stock (a 'received' movement).
--   * inventory_count: stock verification lines; a difference becomes an 'adjusted' movement (write-offs audited).
--   * transfers between stores, file import of items with opening stock, reorder list, figures.
-- Nothing of CampusTwin is narrowed: only permissive policies are added, and the gate pass rules are a superset.
begin;

-- ============================================================ columns
alter table public.visitor        add column if not exists ops_unit_id bigint references public.ops_unit(id) on delete set null;
alter table public.visitor        add column if not exists host_staff_id bigint references public.staff(id) on delete set null;
alter table public.gate_pass      add column if not exists ops_unit_id bigint references public.ops_unit(id) on delete set null;
alter table public.gate_scan_log  add column if not exists ops_unit_id bigint references public.ops_unit(id) on delete set null;
alter table public.inventory_item add column if not exists store_unit_id bigint references public.ops_unit(id) on delete set null;
alter table public.inventory_item add column if not exists code text check (code is null or char_length(code) between 1 and 40);
alter table public.inventory_item add column if not exists reorder_qty numeric(12,2) not null default 0 check (reorder_qty >= 0);
alter table public.inventory_item add column if not exists active boolean not null default true;
alter table public.inventory_move add column if not exists store_unit_id bigint references public.ops_unit(id) on delete set null;
alter table public.inventory_move add column if not exists dept text check (dept is null or char_length(dept) <= 80);
alter table public.inventory_move add column if not exists to_unit_id bigint references public.ops_unit(id) on delete set null;
create index if not exists idx_visitor_unit       on public.visitor (school_id, ops_unit_id, in_at desc);
create index if not exists idx_gate_pass_unit     on public.gate_pass (school_id, ops_unit_id, leave_at desc);
create index if not exists idx_inventory_item_store on public.inventory_item (school_id, store_unit_id);
create index if not exists idx_inventory_move_store on public.inventory_move (school_id, store_unit_id, at desc);

-- the same item name may be kept in two stores
alter table public.inventory_item drop constraint if exists inventory_item_school_id_name_key;
create unique index if not exists uq_inventory_item_store_name on public.inventory_item (school_id, store_unit_id, name);
create unique index if not exists uq_inventory_item_store_code on public.inventory_item (school_id, store_unit_id, code) where code is not null;

-- column grants (inventory_item uses column-level grants; stock only ever changes through movements)
grant insert (store_unit_id, code, reorder_qty, active), update (code, reorder_qty, active) on public.inventory_item to authenticated;
grant select (store_unit_id, code, reorder_qty, active) on public.inventory_item to authenticated;

-- ============================================================ new tables
create table if not exists public.front_desk_log (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  ops_unit_id  bigint not null references public.ops_unit(id) on delete cascade,
  kind         text not null check (kind in ('enquiry', 'call', 'courier_in', 'courier_out', 'key')),
  name         text not null check (char_length(name) between 1 and 80),         -- caller, enquirer, courier firm, key holder
  phone        text check (phone is null or char_length(phone) <= 16),
  subject      text check (subject is null or char_length(subject) <= 160),      -- what about / key name / parcel
  for_person   text check (for_person is null or char_length(for_person) <= 80), -- whom it is for / to whom it was passed
  ref_no       text check (ref_no is null or char_length(ref_no) <= 40),         -- docket number, key number
  detail       text check (detail is null or char_length(detail) <= 500),
  status       text not null default 'open' check (status in ('open', 'closed')),
  closed_at    timestamptz,
  closed_by    bigint references public.staff(id) on delete set null,
  close_note   text check (close_note is null or char_length(close_note) <= 200),
  by_staff     bigint references public.staff(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists idx_front_desk_log_unit on public.front_desk_log (school_id, ops_unit_id, created_at desc);
create index if not exists idx_front_desk_log_open on public.front_desk_log (ops_unit_id, kind) where status = 'open';

create table if not exists public.gate_log (
  id           bigint generated always as identity primary key,
  school_id    bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  ops_unit_id  bigint not null references public.ops_unit(id) on delete cascade,
  at           timestamptz not null default now(),
  direction    text not null check (direction in ('in', 'out')),
  subject      text not null check (subject in ('student', 'staff', 'visitor', 'vehicle', 'other')),
  student_id   bigint references public.student(id) on delete set null,
  staff_id     bigint references public.staff(id) on delete set null,
  visitor_id   bigint references public.visitor(id) on delete set null,
  gate_pass_id bigint references public.gate_pass(id) on delete set null,
  label        text not null check (char_length(label) between 1 and 120),
  vehicle_no   text check (vehicle_no is null or char_length(vehicle_no) <= 20),
  result       text not null default 'ok' check (result in ('ok', 'flagged')),
  note         text check (note is null or char_length(note) <= 200),
  source       text not null default 'manual' check (source in ('scan', 'manual')),
  by_staff     bigint references public.staff(id) on delete set null
);
create index if not exists idx_gate_log_unit on public.gate_log (school_id, ops_unit_id, at desc);
create index if not exists idx_gate_log_flagged on public.gate_log (school_id, at desc) where result = 'flagged';

create table if not exists public.inventory_purchase_request (
  id             bigint generated always as identity primary key,
  school_id      bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  store_unit_id  bigint not null references public.ops_unit(id) on delete cascade,
  item_id        bigint references public.inventory_item(id) on delete set null,
  item_name      text not null check (char_length(item_name) between 1 and 80),
  qty            numeric(12,2) not null check (qty > 0),
  unit           text not null default 'piece' check (char_length(unit) between 1 and 20),
  est_cost       numeric(14,2) check (est_cost is null or est_cost >= 0),
  needed_by      date,
  reason         text check (reason is null or char_length(reason) <= 300),
  vendor         text check (vendor is null or char_length(vendor) <= 120),
  status         text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'ordered', 'received', 'cancelled')),
  requested_by   bigint references public.staff(id) on delete set null,
  decided_by     bigint references public.staff(id) on delete set null,
  decided_at     timestamptz,
  decision_note  text check (decision_note is null or char_length(decision_note) <= 200),
  received_qty   numeric(12,2),
  received_at    timestamptz,
  created_at     timestamptz not null default now()
);
create index if not exists idx_inventory_pr_store on public.inventory_purchase_request (school_id, store_unit_id, created_at desc);
alter table public.inventory_move add column if not exists request_id bigint references public.inventory_purchase_request(id) on delete set null;

create table if not exists public.inventory_count (
  id            bigint generated always as identity primary key,
  school_id     bigint not null default public.current_school_id() references public.school(id) on delete cascade,
  store_unit_id bigint not null references public.ops_unit(id) on delete cascade,
  item_id       bigint not null references public.inventory_item(id) on delete cascade,
  system_qty    numeric(12,2) not null,
  counted_qty   numeric(12,2) not null check (counted_qty >= 0),
  variance      numeric(12,2) generated always as (counted_qty - system_qty) stored,
  note          text check (note is null or char_length(note) <= 200),
  move_id       bigint references public.inventory_move(id) on delete set null,
  by_staff      bigint references public.staff(id) on delete set null,
  at            timestamptz not null default now()
);
create index if not exists idx_inventory_count_store on public.inventory_count (school_id, store_unit_id, at desc);

-- ============================================================ unit defaults and checks (triggers)
-- a unit column must hold a unit of the right kind at the same campus; empty -> the campus Main unit
create or replace function app._opsd_unit_of(p_school bigint, p_unit bigint, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
begin
  if p_unit is null then return app.ops_main_unit(p_school, p_kind); end if;
  if not exists (select 1 from public.ops_unit u where u.id = p_unit and u.school_id = p_school and u.kind = p_kind) then
    raise exception 'That % is not at this campus', case p_kind when 'gate' then 'gate or desk' when 'store' then 'store' else p_kind end;
  end if;
  return p_unit;
end $$;
revoke all on function app._opsd_unit_of(bigint, bigint, text) from public, anon, authenticated;

create or replace function public.opsd_visitor_unit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.ops_unit_id is distinct from old.ops_unit_id then
    new.ops_unit_id := app._opsd_unit_of(new.school_id, new.ops_unit_id, 'gate');
  end if;
  return new;
end $$;
drop trigger if exists trg_opsd_visitor_unit on public.visitor;
create trigger trg_opsd_visitor_unit before insert or update of ops_unit_id on public.visitor for each row execute function public.opsd_visitor_unit();

create or replace function public.opsd_item_store() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.store_unit_id is distinct from old.store_unit_id then
    new.store_unit_id := app._opsd_unit_of(new.school_id, new.store_unit_id, 'store');
  end if;
  return new;
end $$;
drop trigger if exists trg_opsd_item_store on public.inventory_item;
create trigger trg_opsd_item_store before insert or update of store_unit_id on public.inventory_item for each row execute function public.opsd_item_store();

-- a movement belongs to its item's store; a consuming unit (mess, hostel, facility zone ...) must be of this campus
create or replace function public.opsd_move_store() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select i.store_unit_id into new.store_unit_id from public.inventory_item i where i.id = new.item_id;
  if new.to_unit_id is not null and not exists (select 1 from public.ops_unit u where u.id = new.to_unit_id and u.school_id = new.school_id) then
    raise exception 'That unit is not at this campus';
  end if;
  return new;
end $$;
drop trigger if exists trg_opsd_move_store on public.inventory_move;
create trigger trg_opsd_move_store before insert on public.inventory_move for each row execute function public.opsd_move_store();

-- Gate pass rules (CampusTwin 0118's public.gate_pass_rules, taken from LIVE, extended): staff of the pass's gate
-- count as the office; staff of any gate may only record "left" on an approved pass (the gate scan).
create or replace function public.opsd_gate_pass_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_admin boolean := coalesce(app.is_admin_scope(), false);
        v_gate boolean := false;
begin
  if tg_op = 'INSERT' then
    new.ops_unit_id := app._opsd_unit_of(new.school_id, new.ops_unit_id, 'gate');
    new.status := 'requested'; new.decided_by := null; new.decision_note := null; new.left_at := null; new.created_at := now();
    if new.leave_at < now() - interval '1 hour' then raise exception 'The pick-up time is in the past'; end if;
    return new;
  end if;
  if new.student_id <> old.student_id or new.requested_by <> old.requested_by or new.created_at <> old.created_at then
    raise exception 'A gate pass cannot move to another student';
  end if;
  v_admin := v_admin or coalesce(app.ops_in_unit(old.ops_unit_id, 'staff'), false);
  if new.ops_unit_id is distinct from old.ops_unit_id then
    if not v_admin then raise exception 'Only the desk that holds the pass can hand it to another gate'; end if;
    new.ops_unit_id := app._opsd_unit_of(new.school_id, new.ops_unit_id, 'gate');
  end if;
  if not v_admin then
    v_gate := old.status = 'approved' and new.status = 'left'
              and exists (select 1 from public.ops_unit u where u.kind = 'gate' and u.school_id = old.school_id and u.id = any(app.my_ops_unit_ids('staff')));
    if v_gate then
      new.reason := old.reason; new.pickup_name := old.pickup_name; new.pickup_relation := old.pickup_relation; new.pickup_phone := old.pickup_phone;
      new.leave_at := old.leave_at; new.decided_by := old.decided_by; new.decision_note := old.decision_note; new.left_at := coalesce(new.left_at, now());
      return new;
    end if;
    if not (old.status = 'requested' and new.status = 'cancelled') then raise exception 'You can only cancel your request'; end if;
    new.reason := old.reason; new.pickup_name := old.pickup_name; new.pickup_relation := old.pickup_relation; new.pickup_phone := old.pickup_phone;
    new.leave_at := old.leave_at; new.decided_by := old.decided_by; new.decision_note := old.decision_note; new.left_at := old.left_at;
    return new;
  end if;
  if new.status <> old.status and not (
       (old.status = 'requested' and new.status in ('approved', 'rejected', 'cancelled'))
    or (old.status = 'approved' and new.status in ('left', 'cancelled'))) then
    raise exception 'A gate pass cannot go from % to %', old.status, new.status;
  end if;
  if old.status <> 'requested' and (new.pickup_name <> old.pickup_name or new.leave_at <> old.leave_at
       or new.pickup_phone is distinct from old.pickup_phone or new.pickup_relation is distinct from old.pickup_relation) then
    raise exception 'Who picks up and when cannot change after the decision. Cancel and raise a new one.';
  end if;
  return new;
end $$;
drop trigger if exists trg_gate_pass_rules on public.gate_pass;
create trigger trg_gate_pass_rules before insert or update on public.gate_pass for each row execute function public.opsd_gate_pass_rules();

create or replace function public.opsd_unit_rows_fill() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.ops_unit u where u.id = new.ops_unit_id and u.school_id = new.school_id and u.kind = 'gate') then
    raise exception 'That gate or desk is not at this campus';
  end if;
  if tg_op = 'INSERT' then new.by_staff := coalesce(app.my_staff_id(), new.by_staff); end if;
  return new;
end $$;
drop trigger if exists trg_opsd_fill on public.front_desk_log;
create trigger trg_opsd_fill before insert or update of ops_unit_id on public.front_desk_log for each row execute function public.opsd_unit_rows_fill();
drop trigger if exists trg_opsd_fill on public.gate_log;
create trigger trg_opsd_fill before insert on public.gate_log for each row execute function public.opsd_unit_rows_fill();

-- purchase requests: store check, the requester is the signed-in staff, fields fixed once decided (decisions go
-- through ops_inv_pr_decide / ops_inv_pr_receive)
create or replace function public.opsd_pr_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform app._opsd_unit_of(new.school_id, new.store_unit_id, 'store');
    if new.item_id is not null and not exists (select 1 from public.inventory_item i where i.id = new.item_id and i.store_unit_id = new.store_unit_id) then
      raise exception 'That item is not kept in this store';
    end if;
    new.status := 'requested'; new.requested_by := app.my_staff_id(); new.decided_by := null; new.decided_at := null; new.decision_note := null;
    new.received_qty := null; new.received_at := null; new.created_at := now();
    return new;
  end if;
  if current_setting('opsd.pr_ok', true) is distinct from 'on' then
    if old.status <> 'requested' then raise exception 'This request is decided; it cannot be edited'; end if;
    if new.status not in ('requested', 'cancelled') or new.store_unit_id <> old.store_unit_id or new.requested_by is distinct from old.requested_by
       or new.decided_by is distinct from old.decided_by or new.received_qty is distinct from old.received_qty then
      raise exception 'Use approve / receive to move a request on';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_opsd_pr_guard on public.inventory_purchase_request;
create trigger trg_opsd_pr_guard before insert or update on public.inventory_purchase_request for each row execute function public.opsd_pr_guard();

-- ============================================================ backfill old rows to the campus Main units
select set_config('audit.quiet', 'on', true);
alter table public.gate_pass disable trigger trg_gate_pass_rules;
alter table public.gate_pass disable trigger trg_gate_pass_notify;
update public.visitor v set ops_unit_id = app.ops_main_unit(v.school_id, 'gate') where v.ops_unit_id is null;
update public.gate_pass g set ops_unit_id = app.ops_main_unit(g.school_id, 'gate') where g.ops_unit_id is null;
alter table public.gate_pass enable trigger trg_gate_pass_rules;
alter table public.gate_pass enable trigger trg_gate_pass_notify;
update public.inventory_item i set store_unit_id = app.ops_main_unit(i.school_id, 'store') where i.store_unit_id is null;
update public.inventory_move m set store_unit_id = i.store_unit_id from public.inventory_item i where i.id = m.item_id and m.store_unit_id is null;
select set_config('audit.quiet', 'off', true);

-- ============================================================ row security
do $$ declare t text; begin
  foreach t in array array['front_desk_log', 'gate_log', 'inventory_purchase_request', 'inventory_count'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('create policy tenant_isolation on public.%I as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on public.%I from anon, public, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
grant insert (ops_unit_id, kind, name, phone, subject, for_person, ref_no, detail),
      update (status, closed_at, closed_by, close_note, detail, for_person) on public.front_desk_log to authenticated;
grant insert (ops_unit_id, direction, subject, label, vehicle_no, note) on public.gate_log to authenticated;
grant insert (store_unit_id, item_id, item_name, qty, unit, est_cost, needed_by, reason, vendor), update (status, qty, est_cost, needed_by, reason, vendor)
  on public.inventory_purchase_request to authenticated;

-- new tables: unit staff read and write their unit; heads all units; management reads
drop policy if exists opsd_read on public.front_desk_log;
create policy opsd_read on public.front_desk_log for select to authenticated using (ops_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_insert on public.front_desk_log;
create policy opsd_insert on public.front_desk_log for insert to authenticated with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_update on public.front_desk_log;
create policy opsd_update on public.front_desk_log for update to authenticated
  using (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_read on public.gate_log;
create policy opsd_read on public.gate_log for select to authenticated using (ops_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_insert on public.gate_log;
create policy opsd_insert on public.gate_log for insert to authenticated with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]) and source = 'manual');
drop policy if exists opsd_read on public.inventory_purchase_request;
create policy opsd_read on public.inventory_purchase_request for select to authenticated using (store_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_insert on public.inventory_purchase_request;
create policy opsd_insert on public.inventory_purchase_request for insert to authenticated with check (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_update on public.inventory_purchase_request;
create policy opsd_update on public.inventory_purchase_request for update to authenticated
  using (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_read on public.inventory_count;
create policy opsd_read on public.inventory_count for select to authenticated using (store_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));

-- CampusTwin tables (added, permissive)
drop policy if exists opsd_unit_read on public.visitor;
create policy opsd_unit_read on public.visitor for select to authenticated using (ops_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_unit_insert on public.visitor;
create policy opsd_unit_insert on public.visitor for insert to authenticated with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_unit_update on public.visitor;
create policy opsd_unit_update on public.visitor for update to authenticated
  using (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_unit_read on public.gate_pass;
create policy opsd_unit_read on public.gate_pass for select to authenticated using (ops_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_unit_insert on public.gate_pass;
create policy opsd_unit_insert on public.gate_pass for insert to authenticated
  with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]) and status = 'requested' and requested_by = auth.uid());
drop policy if exists opsd_unit_update on public.gate_pass;
create policy opsd_unit_update on public.gate_pass for update to authenticated
  using (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (ops_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_unit_read on public.gate_scan_log;
create policy opsd_unit_read on public.gate_scan_log for select to authenticated using (ops_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_store_read on public.inventory_item;
create policy opsd_store_read on public.inventory_item for select to authenticated using (store_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_store_insert on public.inventory_item;
create policy opsd_store_insert on public.inventory_item for insert to authenticated with check (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_store_update on public.inventory_item;
create policy opsd_store_update on public.inventory_item for update to authenticated
  using (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[])) with check (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));
drop policy if exists opsd_store_read on public.inventory_move;
create policy opsd_store_read on public.inventory_move for select to authenticated using (store_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));
drop policy if exists opsd_store_insert on public.inventory_move;
create policy opsd_store_insert on public.inventory_move for insert to authenticated with check (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]));

-- audit trail on every new table, and on the CampusTwin tables of this area that had none
select app.ops_audit_attach('public.front_desk_log'), app.ops_audit_attach('public.gate_log'),
       app.ops_audit_attach('public.inventory_purchase_request'), app.ops_audit_attach('public.inventory_count'),
       app.ops_audit_attach('public.visitor'), app.ops_audit_attach('public.gate_pass'),
       app.ops_audit_attach('public.inventory_item'), app.ops_audit_attach('public.inventory_move');

-- retention: phone numbers on the front desk log cleared after 180 days (like visitors); gate movements kept two years
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'opsd-retention';
  perform cron.schedule('opsd-retention', '25 22 * * *', $q$
    update public.front_desk_log set phone = null where created_at < now() - interval '180 days' and phone is not null;
    delete from public.gate_log where at < now() - interval '730 days';$q$);
end $$;

-- ============================================================ functions: gate
-- Scan at a gate. p_code: a student ID card QR (or its link) or admission number, a staff employee code, or a
-- visitor badge number. Students coming IN are marked present (late after the campus's late time) the same way as
-- CampusTwin's gate scan; students going OUT need an approved gate pass for today at a school (the pass is marked
-- left and the parents are told by CampusTwin's trigger); without one the movement is logged as flagged. Colleges
-- and universities: students come and go, so it is only logged. Staff: logged (staff attendance is Eternity HR's).
create or replace function public.ops_gate_scan(p_unit bigint, p_code text, p_direction text, p_mark_attendance boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint; c text := trim(coalesce(p_code, '')); v_tok text; k record; s record; vis record;
  gp record; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_msg text; v_result text := 'ok'; v_rec record; v_new text; v_late time;
  v_holiday text; v_higher boolean; v_label text;
begin
  if p_direction not in ('in', 'out') then raise exception 'Choose in or out'; end if;
  if not exists (select 1 from public.ops_unit u where u.id = p_unit and u.kind = 'gate' and u.school_id = v_school) then raise exception 'Choose a gate'; end if;
  if not app.ops_in_unit(p_unit, 'staff') then raise exception 'You do not work at this gate'; end if;
  v_me := app.my_staff_id();
  if c = '' or char_length(c) > 300 then return jsonb_build_object('ok', false, 'message', 'Nothing scanned'); end if;
  select coalesce(sc.institution_type, 'school') in ('college', 'university') or sc.university_id is not null, sc.late_after into v_higher, v_late from public.school sc where sc.id = v_school;
  v_tok := lower(regexp_replace(c, '^.*/verify/', ''));

  -- a student (card or admission number)
  select st.id sid, st.full_name, st.status sstatus, st.photo_path, cd.status cstatus, e.section_id, e.academic_year_id, cl.name || '-' || sec.name cls
    into k
    from public.student st
    left join public.id_card cd on cd.student_id = st.id and cd.verify_token = v_tok
    left join public.student_enrollment e on e.student_id = st.id and e.status = 'active'
      and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = st.school_id and y.is_current limit 1)
    left join public.section sec on sec.id = e.section_id left join public.class cl on cl.id = sec.class_id
   where st.school_id = v_school
     and ((v_tok ~ '^[a-f0-9]{32,64}$' and st.id = (select x.student_id from public.id_card x where x.verify_token = v_tok and x.school_id = v_school))
          or st.admission_no = c)
   limit 1;
  if k.sid is not null then
    v_label := left(k.full_name || coalesce(' (' || k.cls || ')', ''), 120);
    if k.cstatus is not null and k.cstatus <> 'active' then
      return jsonb_build_object('ok', false, 'message', 'This card was cancelled (lost or replaced)', 'name', k.full_name, 'detail', k.cls);
    end if;
    if k.sstatus <> 'active' then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, p_direction, 'student', k.sid, v_label, 'flagged', 'Not an active student', 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'This student is no longer enrolled', 'name', k.full_name, 'detail', k.cls);
    end if;
    if p_direction = 'in' then
      v_msg := 'In';
      if p_mark_attendance and not v_higher and k.section_id is not null then
        if extract(isodow from v_today) = 7 then v_msg := 'In (Sunday: attendance not marked)';
        else
          select e.title into v_holiday from public.event e where e.school_id = v_school and e.event_type = 'holiday'
             and v_today between e.start_date and coalesce(e.end_date, e.start_date) and e.class_id is null limit 1;
          if v_holiday is not null then v_msg := 'In (holiday: attendance not marked)';
          else
            select a.id, a.status::text st into v_rec from public.attendance_record a where a.student_id = k.sid and a.on_date = v_today and a.period is null order by a.id limit 1;
            if v_rec.id is null then
              v_new := case when v_late is not null and (now() at time zone 'Asia/Kolkata')::time > v_late then 'late' else 'present' end;
              insert into public.attendance_record (student_id, section_id, academic_year_id, on_date, status, marked_by, school_id, source)
              values (k.sid, k.section_id, k.academic_year_id, v_today, v_new::public.attendance_status, v_me, v_school, 'gate');
              v_msg := 'Marked ' || v_new;
            elsif v_rec.st = 'absent' then
              update public.attendance_record set status = 'late', marked_by = v_me where id = v_rec.id;
              v_msg := 'Was absent: now marked late';
            else
              v_msg := 'Already marked ' || v_rec.st;
            end if;
          end if;
        end if;
        insert into public.gate_scan_log (school_id, student_id, scanned_by, result, ops_unit_id) values (v_school, k.sid, v_me, v_msg, p_unit);
      end if;
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, 'in', 'student', k.sid, v_label, 'ok', left(v_msg, 200), 'scan', v_me);
      return jsonb_build_object('ok', true, 'message', v_msg, 'name', k.full_name, 'detail', k.cls);
    end if;
    -- going out
    if v_higher then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, source, by_staff)
      values (v_school, p_unit, 'out', 'student', k.sid, v_label, 'scan', v_me);
      return jsonb_build_object('ok', true, 'message', 'Out', 'name', k.full_name, 'detail', k.cls);
    end if;
    select g.* into gp from public.gate_pass g
     where g.student_id = k.sid and g.school_id = v_school and g.status = 'approved'
       and (g.leave_at at time zone 'Asia/Kolkata')::date = v_today
     order by g.leave_at limit 1 for update;
    if gp.id is null then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, label, result, note, source, by_staff)
      values (v_school, p_unit, 'out', 'student', k.sid, v_label, 'flagged', 'No approved gate pass today', 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'No approved gate pass today: stop the student and call the front desk', 'name', k.full_name, 'detail', k.cls);
    end if;
    update public.gate_pass set status = 'left', left_at = now() where id = gp.id;
    insert into public.gate_log (school_id, ops_unit_id, direction, subject, student_id, gate_pass_id, label, note, source, by_staff)
    values (v_school, p_unit, 'out', 'student', k.sid, gp.id, v_label, left('With ' || gp.pickup_name || coalesce(' (' || gp.pickup_relation || ')', ''), 200), 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', 'Gate pass: leaves with ' || gp.pickup_name || coalesce(' (' || gp.pickup_relation || ')', '') || '. Parents are told.',
      'name', k.full_name, 'detail', k.cls);
  end if;

  -- a staff member
  select st.id, st.full_name, st.role::text role, st.left_on into s from public.staff st where st.school_id = v_school and st.employee_code = c limit 1;
  if s.id is not null then
    if s.left_on is not null and s.left_on <= v_today then
      insert into public.gate_log (school_id, ops_unit_id, direction, subject, staff_id, label, result, note, source, by_staff)
      values (v_school, p_unit, p_direction, 'staff', s.id, left(s.full_name, 120), 'flagged', 'Has left the institution', 'scan', v_me);
      return jsonb_build_object('ok', false, 'flagged', true, 'message', 'This person has left the institution', 'name', s.full_name);
    end if;
    insert into public.gate_log (school_id, ops_unit_id, direction, subject, staff_id, label, source, by_staff)
    values (v_school, p_unit, p_direction, 'staff', s.id, left(s.full_name, 120), 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', case p_direction when 'in' then 'Staff in' else 'Staff out' end, 'name', s.full_name, 'detail', 'Staff ' || c);
  end if;

  -- a visitor badge (signed in today, not yet out)
  select v.* into vis from public.visitor v where v.school_id = v_school and v.badge_no = c and v.out_at is null
     and v.in_at > now() - interval '20 hours' order by v.in_at desc limit 1 for update;
  if vis.id is not null then
    if p_direction = 'out' then update public.visitor set out_at = now() where id = vis.id; end if;
    insert into public.gate_log (school_id, ops_unit_id, direction, subject, visitor_id, label, vehicle_no, source, by_staff)
    values (v_school, p_unit, p_direction, 'visitor', vis.id, left('Visitor ' || vis.name, 120), vis.vehicle, 'scan', v_me);
    return jsonb_build_object('ok', true, 'message', case p_direction when 'out' then 'Visitor signed out' else 'Visitor in' end, 'name', vis.name,
      'detail', coalesce('To meet ' || vis.meeting, vis.purpose));
  end if;
  return jsonb_build_object('ok', false, 'message', 'Not a student card, staff code or visitor badge of this campus');
end $$;

-- Figures for the front desk / gate home (one unit, or all the caller sees).
create or replace function public.ops_fd_summary(p_unit bigint default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with g as (select x.id u from public.ops_unit x where x.kind = 'gate' and x.school_id = public.current_school_id()
               and x.id = any(app.my_ops_unit_ids('viewer')) and (p_unit is null or x.id = p_unit)),
       d as (select ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata' t0)
  select jsonb_build_object(
    'visitors_today', (select count(*) from public.visitor v, d where v.ops_unit_id in (select u from g) and v.in_at >= d.t0),
    'visitors_inside', (select count(*) from public.visitor v where v.ops_unit_id in (select u from g) and v.out_at is null and v.in_at > now() - interval '20 hours'),
    'passes_waiting', (select count(*) from public.gate_pass p where p.ops_unit_id in (select u from g) and p.status = 'requested'),
    'passes_today', (select count(*) from public.gate_pass p, d where p.ops_unit_id in (select u from g) and p.status in ('approved', 'left') and p.leave_at >= d.t0 and p.leave_at < d.t0 + interval '1 day'),
    'open_items', (select count(*) from public.front_desk_log f where f.ops_unit_id in (select u from g) and f.status = 'open'),
    'keys_out', (select count(*) from public.front_desk_log f where f.ops_unit_id in (select u from g) and f.status = 'open' and f.kind = 'key'),
    'moves_today', (select count(*) from public.gate_log l, d where l.ops_unit_id in (select u from g) and l.at >= d.t0),
    'flagged_today', (select count(*) from public.gate_log l, d where l.ops_unit_id in (select u from g) and l.at >= d.t0 and l.result = 'flagged'))
  where public.current_school_id() is not null;
$$;

-- ============================================================ functions: stores
-- Move stock: received / issued (to a department or a unit) / returned / adjusted. The CampusTwin trigger keeps the
-- stock and refuses to go below zero.
create or replace function public.ops_inv_move(p_item bigint, p_kind text, p_qty numeric, p_person text default null, p_dept text default null,
  p_to_unit bigint default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare i record; v bigint;
begin
  select * into i from public.inventory_item where id = p_item and school_id = public.current_school_id();
  if i.id is null then raise exception 'Unknown item'; end if;
  if not app.ops_in_unit(i.store_unit_id, 'staff') then raise exception 'You do not work at this store'; end if;
  if p_kind not in ('received', 'issued', 'returned', 'adjusted') then raise exception 'Unknown movement'; end if;
  if p_qty is null or p_qty = 0 or abs(p_qty) > 1e9 then raise exception 'Enter a quantity'; end if;
  if p_kind = 'adjusted' and not app.ops_in_unit(i.store_unit_id, 'head') then raise exception 'Only the store head or the stores head adjusts stock (use a stock check)'; end if;
  insert into public.inventory_move (school_id, item_id, kind, qty, person, dept, to_unit_id, note, by_staff)
  values (i.school_id, i.id, p_kind, case when p_kind = 'adjusted' then p_qty else abs(p_qty) end,
          left(nullif(trim(coalesce(p_person, '')), ''), 80), left(nullif(trim(coalesce(p_dept, '')), ''), 80), p_to_unit,
          left(nullif(trim(coalesce(p_note, '')), ''), 200), app.my_staff_id())
  returning id into v;
  if p_kind = 'adjusted' and p_qty < 0 then
    perform app.ops_audit_write('inventory', i.store_unit_id, 'stock_written_off', 'inventory_item', i.id::text, i.name, jsonb_build_object('qty', p_qty, 'note', p_note));
  end if;
  return v;
end $$;

-- Transfer to another store: issued here, received there (an item of the same name is made there if missing).
create or replace function public.ops_inv_transfer(p_item bigint, p_to_store bigint, p_qty numeric, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i record; v_to bigint; v_note text;
begin
  select * into i from public.inventory_item where id = p_item and school_id = public.current_school_id();
  if i.id is null then raise exception 'Unknown item'; end if;
  if not app.ops_in_unit(i.store_unit_id, 'staff') then raise exception 'You do not work at this store'; end if;
  if not exists (select 1 from public.ops_unit u where u.id = p_to_store and u.kind = 'store' and u.school_id = i.school_id and u.active) then raise exception 'Choose a store'; end if;
  if p_to_store = i.store_unit_id then raise exception 'Choose another store'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter a quantity'; end if;
  select id into v_to from public.inventory_item where school_id = i.school_id and store_unit_id = p_to_store and name = i.name;
  if v_to is null then
    insert into public.inventory_item (school_id, store_unit_id, name, category, unit, min_stock, code)
    values (i.school_id, p_to_store, i.name, i.category, i.unit, 0, null) returning id into v_to;
  end if;
  v_note := left('Transfer ' || (select name from public.ops_unit where id = i.store_unit_id) || ' -> ' || (select name from public.ops_unit where id = p_to_store)
                 || coalesce(': ' || nullif(trim(coalesce(p_note, '')), ''), ''), 200);
  insert into public.inventory_move (school_id, item_id, kind, qty, to_unit_id, note, by_staff) values (i.school_id, i.id, 'issued', p_qty, p_to_store, v_note, app.my_staff_id());
  insert into public.inventory_move (school_id, item_id, kind, qty, note, by_staff) values (i.school_id, v_to, 'received', p_qty, v_note, app.my_staff_id());
end $$;

-- Stock check: p_rows [{item_id, counted, note}] for one store. Each line is kept; a difference becomes an
-- 'adjusted' movement. Store staff count; only the store head / stores head can post a shortfall (write-off).
create or replace function public.ops_inv_count(p_store bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); r record; v_move bigint; v_lines int := 0; v_changed int := 0; v_head boolean; v_me bigint;
begin
  if not app.ops_in_unit(p_store, 'staff') then raise exception 'You do not work at this store'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Nothing counted'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Up to 2000 items at a time'; end if;
  v_head := app.ops_in_unit(p_store, 'head'); v_me := app.my_staff_id();
  for r in select i.id, i.name, i.stock, (x ->> 'counted')::numeric counted, left(nullif(trim(coalesce(x ->> 'note', '')), ''), 200) note
             from jsonb_array_elements(p_rows) x join public.inventory_item i on i.id = (x ->> 'item_id')::bigint
            where i.school_id = v_school and i.store_unit_id = p_store and coalesce(x ->> 'counted', '') ~ '^\d+(\.\d{1,2})?$'
            for update of i loop
    v_move := null;
    if r.counted < r.stock and not v_head then raise exception 'A shortfall on % needs the store head to post it', r.name; end if;
    if r.counted <> r.stock then
      insert into public.inventory_move (school_id, item_id, kind, qty, note, by_staff)
      values (v_school, r.id, 'adjusted', r.counted - r.stock, left('Stock check' || coalesce(': ' || r.note, ''), 200), v_me) returning id into v_move;
      v_changed := v_changed + 1;
    end if;
    insert into public.inventory_count (school_id, store_unit_id, item_id, system_qty, counted_qty, note, move_id, by_staff)
    values (v_school, p_store, r.id, r.stock, r.counted, r.note, v_move, v_me);
    v_lines := v_lines + 1;
  end loop;
  if v_lines = 0 then raise exception 'No valid lines (check the counted quantities)'; end if;
  if v_changed > 0 then perform app.ops_audit_write('inventory', p_store, 'stock_check_posted', 'ops_unit', p_store::text, 'Stock check', jsonb_build_object('lines', v_lines, 'changed', v_changed)); end if;
  return jsonb_build_object('lines', v_lines, 'changed', v_changed);
end $$;

-- File import of items: [{name, category, unit, min_stock, reorder_qty, code, opening}]. New names are added with the
-- opening stock received; names already in the store get their details updated (stock is left alone).
create or replace function public.ops_inv_import(p_store bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_added int; v_updated int; v_bad int; v_err jsonb;
begin
  if not app.ops_in_unit(p_store, 'staff') then raise exception 'You do not work at this store'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'The file has no rows'; end if;
  if jsonb_array_length(p_rows) > 3000 then raise exception 'Up to 3000 rows per file'; end if;
  create temp table if not exists opsd_item_rows (n int, name text, category text, unit text, min_stock numeric, reorder_qty numeric, code text, opening numeric, item_id bigint, err text) on commit drop;
  delete from opsd_item_rows where true;
  insert into opsd_item_rows (n, name, category, unit, min_stock, reorder_qty, code, opening)
  select o::int, left(trim(coalesce(x ->> 'name', '')), 80), left(nullif(trim(coalesce(x ->> 'category', '')), ''), 40),
         coalesce(left(nullif(trim(coalesce(x ->> 'unit', '')), ''), 20), 'piece'),
         case when coalesce(x ->> 'min_stock', '') ~ '^\d+(\.\d+)?$' then (x ->> 'min_stock')::numeric else 0 end,
         case when coalesce(x ->> 'reorder_qty', '') ~ '^\d+(\.\d+)?$' then (x ->> 'reorder_qty')::numeric else 0 end,
         left(nullif(trim(coalesce(x ->> 'code', '')), ''), 40),
         case when coalesce(x ->> 'opening', '') ~ '^\d+(\.\d+)?$' then (x ->> 'opening')::numeric else 0 end
    from jsonb_array_elements(p_rows) with ordinality t(x, o);
  update opsd_item_rows set err = 'No item name' where name = '';
  update opsd_item_rows r set err = 'Name appears twice in the file' where err is null and exists (select 1 from opsd_item_rows z where lower(z.name) = lower(r.name) and z.n < r.n);
  update opsd_item_rows r set err = 'Code appears twice in the file' where err is null and r.code is not null and exists (select 1 from opsd_item_rows z where z.code = r.code and z.n < r.n);
  update opsd_item_rows r set item_id = i.id from public.inventory_item i where r.err is null and i.school_id = v_school and i.store_unit_id = p_store and lower(i.name) = lower(r.name);
  update opsd_item_rows r set err = 'Code is used by another item' where err is null and r.code is not null
     and exists (select 1 from public.inventory_item i where i.school_id = v_school and i.store_unit_id = p_store and i.code = r.code and i.id is distinct from r.item_id);
  update public.inventory_item i set category = coalesce(r.category, i.category), unit = r.unit, min_stock = r.min_stock, reorder_qty = r.reorder_qty, code = coalesce(r.code, i.code)
    from opsd_item_rows r where r.err is null and r.item_id = i.id;
  get diagnostics v_updated = row_count;
  with ins as (
    insert into public.inventory_item (school_id, store_unit_id, name, category, unit, min_stock, reorder_qty, code)
    select v_school, p_store, r.name, r.category, r.unit, r.min_stock, r.reorder_qty, r.code from opsd_item_rows r where r.err is null and r.item_id is null
    returning id, name)
  update opsd_item_rows r set item_id = ins.id from ins where r.err is null and r.item_id is null and ins.name = r.name;
  get diagnostics v_added = row_count;
  insert into public.inventory_move (school_id, item_id, kind, qty, note, by_staff)
  select v_school, r.item_id, 'received', r.opening, 'Opening stock (file import)', app.my_staff_id()
    from opsd_item_rows r where r.err is null and r.opening > 0
     and not exists (select 1 from public.inventory_move m where m.item_id = r.item_id);
  select count(*) filter (where err is not null),
         coalesce(jsonb_agg(jsonb_build_object('row', n, 'name', name, 'error', err) order by n) filter (where err is not null), '[]'::jsonb)
    into v_bad, v_err from opsd_item_rows;
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'failed', v_bad, 'errors', v_err);
end $$;

-- Purchase requests: approve / reject (store head or stores head), mark ordered, cancel (the requester or a head).
create or replace function public.ops_inv_pr_decide(p_id bigint, p_action text, p_note text default null, p_vendor text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_head boolean;
begin
  select * into r from public.inventory_purchase_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null then raise exception 'Unknown request'; end if;
  if not app.ops_in_unit(r.store_unit_id, 'staff') then raise exception 'You do not work at this store'; end if;
  v_head := app.ops_in_unit(r.store_unit_id, 'head');
  if p_action in ('approved', 'rejected') then
    if not v_head then raise exception 'Only the store head or the stores head decides purchase requests'; end if;
    if r.status <> 'requested' then raise exception 'This request is already %', r.status; end if;
    if r.requested_by = app.my_staff_id() and not app.ops_manages('inventory') then raise exception 'Someone else must approve your own request'; end if;
  elsif p_action = 'ordered' then
    if r.status <> 'approved' then raise exception 'Only an approved request can be ordered'; end if;
  elsif p_action = 'cancelled' then
    if r.status not in ('requested', 'approved', 'ordered') then raise exception 'This request is closed'; end if;
    if not (v_head or r.requested_by = app.my_staff_id()) then raise exception 'Only the requester or the store head can cancel'; end if;
  else raise exception 'Unknown action'; end if;
  perform set_config('opsd.pr_ok', 'on', true);
  update public.inventory_purchase_request
     set status = p_action,
         decided_by = case when p_action in ('approved', 'rejected') then app.my_staff_id() else decided_by end,
         decided_at = case when p_action in ('approved', 'rejected') then now() else decided_at end,
         decision_note = coalesce(left(nullif(trim(coalesce(p_note, '')), ''), 200), decision_note),
         vendor = coalesce(left(nullif(trim(coalesce(p_vendor, '')), ''), 120), vendor)
   where id = r.id;
  perform set_config('opsd.pr_ok', 'off', true);
  if p_action in ('approved', 'rejected') then
    perform app.ops_audit_write('inventory', r.store_unit_id, 'purchase_' || p_action, 'inventory_purchase_request', r.id::text, r.item_name,
      jsonb_build_object('qty', r.qty, 'est_cost', r.est_cost));
  end if;
end $$;

-- Receive an approved / ordered request into stock (makes the item in the store if it was a new item).
create or replace function public.ops_inv_pr_receive(p_id bigint, p_qty numeric, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_item bigint;
begin
  select * into r from public.inventory_purchase_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null then raise exception 'Unknown request'; end if;
  if not app.ops_in_unit(r.store_unit_id, 'staff') then raise exception 'You do not work at this store'; end if;
  if r.status not in ('approved', 'ordered') then raise exception 'Only an approved or ordered request can be received'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Enter the quantity received'; end if;
  v_item := r.item_id;
  if v_item is null then
    select id into v_item from public.inventory_item where school_id = r.school_id and store_unit_id = r.store_unit_id and lower(name) = lower(r.item_name);
    if v_item is null then
      insert into public.inventory_item (school_id, store_unit_id, name, unit) values (r.school_id, r.store_unit_id, r.item_name, r.unit) returning id into v_item;
    end if;
  end if;
  insert into public.inventory_move (school_id, item_id, kind, qty, note, request_id, by_staff)
  values (r.school_id, v_item, 'received', p_qty, left('Purchase request #' || r.id || coalesce(': ' || nullif(trim(coalesce(p_note, '')), ''), ''), 200), r.id, app.my_staff_id());
  perform set_config('opsd.pr_ok', 'on', true);
  update public.inventory_purchase_request set status = 'received', item_id = v_item, received_qty = p_qty, received_at = now() where id = r.id;
  perform set_config('opsd.pr_ok', 'off', true);
end $$;

-- Items at or below their minimum (the reorder list), for one store or all the caller sees.
create or replace function public.ops_inv_reorder(p_store bigint default null)
returns table (item_id bigint, store_unit_id bigint, store text, name text, unit text, stock numeric, min_stock numeric, reorder_qty numeric, open_request bigint)
language sql stable security definer set search_path = '' as $$
  select i.id, i.store_unit_id, u.name, i.name, i.unit, i.stock, i.min_stock, i.reorder_qty,
         (select max(p.id) from public.inventory_purchase_request p where p.item_id = i.id and p.status in ('requested', 'approved', 'ordered'))
    from public.inventory_item i join public.ops_unit u on u.id = i.store_unit_id
   where i.school_id = public.current_school_id() and i.active and i.stock <= i.min_stock and i.min_stock > 0
     and i.store_unit_id = any(app.my_ops_unit_ids('viewer')) and (p_store is null or i.store_unit_id = p_store)
   order by u.name, i.name limit 500;
$$;

create or replace function public.ops_inv_summary(p_store bigint default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select x.id u from public.ops_unit x where x.kind = 'store' and x.school_id = public.current_school_id()
               and x.id = any(app.my_ops_unit_ids('viewer')) and (p_store is null or x.id = p_store)),
       d as (select ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata' t0)
  select jsonb_build_object(
    'items', (select count(*) from public.inventory_item i where i.store_unit_id in (select u from s) and i.active),
    'low', (select count(*) from public.inventory_item i where i.store_unit_id in (select u from s) and i.active and i.min_stock > 0 and i.stock <= i.min_stock),
    'out_of_stock', (select count(*) from public.inventory_item i where i.store_unit_id in (select u from s) and i.active and i.stock = 0),
    'requests_open', (select count(*) from public.inventory_purchase_request p where p.store_unit_id in (select u from s) and p.status in ('requested', 'approved', 'ordered')),
    'requests_waiting', (select count(*) from public.inventory_purchase_request p where p.store_unit_id in (select u from s) and p.status = 'requested'),
    'moves_today', (select count(*) from public.inventory_move m, d where m.store_unit_id in (select u from s) and m.at >= d.t0))
  where public.current_school_id() is not null;
$$;

do $$ declare f text; begin
  foreach f in array array[
    'public.ops_gate_scan(bigint, text, text, boolean)', 'public.ops_fd_summary(bigint)',
    'public.ops_inv_move(bigint, text, numeric, text, text, bigint, text)', 'public.ops_inv_transfer(bigint, bigint, numeric, text)',
    'public.ops_inv_count(bigint, jsonb)', 'public.ops_inv_import(bigint, jsonb)', 'public.ops_inv_pr_decide(bigint, text, text, text)',
    'public.ops_inv_pr_receive(bigint, numeric, text)', 'public.ops_inv_reorder(bigint)', 'public.ops_inv_summary(bigint)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.opsd_visitor_unit()', 'public.opsd_item_store()', 'public.opsd_move_store()', 'public.opsd_gate_pass_rules()',
                           'public.opsd_unit_rows_fill()', 'public.opsd_pr_guard()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ============================================================ lists with names (gate staff cannot read student rows directly)
-- Gate passes of a gate / desk (or every one the caller sees): waiting for a decision, today's, or the last 7 days.
create or replace function public.ops_fd_passes(p_unit bigint, p_view text default 'today')
returns table (id bigint, student_id bigint, student_name text, admission_no text, class_label text, reason text, pickup_name text, pickup_relation text,
               pickup_phone text, leave_at timestamptz, status text, decision_note text, left_at timestamptz, decided_by_name text, unit_id bigint, unit_name text)
language sql stable security definer set search_path = '' as $$
  with d as (select ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata' t0)
  select g.id, g.student_id, s.full_name, s.admission_no,
         (select cl.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
           where e.student_id = s.id and e.status = 'active' order by e.id desc limit 1),
         g.reason, g.pickup_name, g.pickup_relation, g.pickup_phone, g.leave_at, g.status, g.decision_note, g.left_at, sf.full_name, g.ops_unit_id, u.name
    from public.gate_pass g cross join d
    join public.student s on s.id = g.student_id
    left join public.staff sf on sf.id = g.decided_by
    left join public.ops_unit u on u.id = g.ops_unit_id
   where g.school_id = public.current_school_id() and g.ops_unit_id = any(app.my_ops_unit_ids('viewer'))
     and (p_unit is null or g.ops_unit_id = p_unit)
     and case coalesce(p_view, 'today')
           when 'waiting' then g.status = 'requested'
           when 'today' then g.leave_at >= d.t0 and g.leave_at < d.t0 + interval '1 day'
           when 'recent' then g.leave_at >= d.t0 - interval '7 days'
           else false end
   order by case when g.status = 'requested' then 0 else 1 end, g.leave_at desc limit 500;
$$;
revoke all on function public.ops_fd_passes(bigint, text) from public, anon;
grant execute on function public.ops_fd_passes(bigint, text) to authenticated;

-- ============================================================ follow-up (review)
-- Corrections (adjusted movements) only through ops_inv_move / ops_inv_count, which check the store head and write the
-- audit trail; staff may still record received / issued / returned directly.
drop policy if exists opsd_store_insert on public.inventory_move;
create policy opsd_store_insert on public.inventory_move for insert to authenticated
  with check (store_unit_id = any ((select app.my_ops_unit_ids('staff'))::bigint[]) and kind <> 'adjusted');

-- The visitor log keeps CampusTwin's own history: its 180-day clearing of phone and ID details must not copy the old
-- values into the change log, so the change log is not attached to it.
drop trigger if exists trg_log_change on public.visitor;

-- Units a store may issue to or transfer to (store staff only see their own store in the menu): the campus's active
-- messes, hostels, blocks, facility zones, libraries, gates and stores, by name.
create or replace function public.ops_inv_targets()
returns table (id bigint, kind text, name text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.kind, u.name from public.ops_unit u
   where u.school_id = public.current_school_id() and u.active
     and u.kind in ('mess', 'hostel', 'block', 'facility_zone', 'library', 'gate', 'store', 'asset_store')
     and exists (select 1 from public.ops_unit s where s.kind = 'store' and s.school_id = u.school_id and s.id = any(app.my_ops_unit_ids('staff')))
   order by u.kind, u.name;
$$;
revoke all on function public.ops_inv_targets() from public, anon;
grant execute on function public.ops_inv_targets() to authenticated;

-- What a store issued, by department / receiving unit and item, for a period (consumption report).
create or replace function public.ops_inv_consumption(p_store bigint, p_from date, p_to date)
returns table (item_id bigint, item text, unit text, dept text, to_unit text, qty numeric, moves bigint)
language sql stable security definer set search_path = '' as $$
  select i.id, i.name, i.unit, coalesce(m.dept, ''), coalesce(u.name, ''), sum(m.qty), count(*)
    from public.inventory_move m join public.inventory_item i on i.id = m.item_id left join public.ops_unit u on u.id = m.to_unit_id
   where m.school_id = public.current_school_id() and m.kind = 'issued'
     and m.store_unit_id = any(app.my_ops_unit_ids('viewer')) and (p_store is null or m.store_unit_id = p_store)
     and m.at >= (p_from::timestamp at time zone 'Asia/Kolkata') and m.at < ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
     and p_to - p_from between 0 and 400
   group by i.id, i.name, i.unit, coalesce(m.dept, ''), coalesce(u.name, '')
   order by coalesce(u.name, ''), coalesce(m.dept, ''), i.name
   limit 5000;
$$;
revoke all on function public.ops_inv_consumption(bigint, date, date) from public, anon;
grant execute on function public.ops_inv_consumption(bigint, date, date) to authenticated;

notify pgrst, 'reload schema';
commit;
