-- 0850: Store and purchase workflow (build-later #22). Plan and competitor comparison: eternity-plans/store-purchase.md.
--
-- WHERE IT LIVES (owner rule 7 Dec, "Option B"). CampusTwin is only for academic people; office work is in the Eternity products.
--   * Eternity Operations (inventory area) runs the store side: vendors, purchase requests and their approval by amount slabs,
--     quotations with L1, numbered purchase orders, goods receipt into the existing inventory, store issue and returns with
--     acknowledgement, reorder suggestions and reports. Access follows Operations (0314): app.ops_manages('inventory') = office,
--     principal, Operations Head, Stores Officer (access type inventory_head); app.ops_head('inventory') also reads (management,
--     admin scope); staff of a store unit work with their store.
--   * Eternity Finance holds the vendor bill against a PO and whether it is paid (fin.po_bill, fin.po_vendor_link, end of this file).
--     With the books set up the bill is Finance's own purchase bill (a posted fin.voucher linked to the PO); without books (Finance
--     Basic) it is the bill number, date, amount and paid status with a payment reference, as scholarships (0846) do.
--   * CampusTwin keeps only: any staff member raises a purchase request for their department and sees "my requests", and
--     acknowledges items issued to them (the same public.pur_* functions, no table access).
--
-- ONE REQUEST FLOW. The per-store request of 0319 (ops.inventory_purchase_request: one item, store head approves, mark ordered,
-- receive) is replaced by this flow: a store request is a pur_request with store_unit_id set (one line per item, same store check, same
-- approver rule: the store head up to the first limit, the stores head, then the principal). Old rows are copied once (legacy_id)
-- and the old table is kept as a read-only archive; its write functions are revoked. ops_inv_summary, ops_inv_reorder and
-- ops_my_today now read pur_request. In-flight old requests: requested -> pending (with a chain), approved or ordered -> approved
-- (to be quoted and ordered), received -> ordered (history), rejected / cancelled as they were.
--
-- EDITION AWARE (owner rule 7 Dec). The approval chain, the default slabs, the quotation rule and the labels depend on the
-- institution: school (requester -> principal -> management or trust; no HoD / registrar / dean steps), college (HoD -> principal or
-- director -> management; finance officer where present), university (HoD -> dean or director of the campus -> registrar ->
-- finance officer -> Vice-Chancellor; each campus is its own school row, so the scope is the campus). A level nobody holds is
-- skipped. ops._pur_default_slabs gives the pre-filled slabs (used until the institution saves its own), public.pur_levels the
-- institution's own titles (from position_title) for every level.
--
-- Every table has school_id and a restrictive school rule; every write goes through a function below (no direct write grant).
-- scripts/test-0850.sql: the flow end to end, the refusals, who sees what, editions, and isolation.
-- Undo: drop the tables ops.pur_* and ops.store_*, fin.po_*, the functions public.pur_* / app.pur_* / ops._pur_* / fin.po_* (restore
-- ops_inv_summary, ops_inv_reorder, ops_my_today from 0534 / 0761 and re-grant the 0319 functions).

-- ---------------------------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------------------------
-- the store desk: manages the inventory area (office, principal, Operations Head, Stores Officer) or works in a store unit
create or replace function app.is_store_desk() returns boolean
language sql stable security definer set search_path = '' as $$
  -- owner, 7 Dec: the principal is not the store desk (a school principal only reads purchases, a college principal has none).
  -- Both ways in are closed to the principal: heading every Operations area also makes the principal staff of every store unit.
  select app.my_staff_id() is not null and not coalesce(app.is_principal(), false) and (
    coalesce(app.ops_manages('inventory'), false)
    or exists (select 1 from ops.ops_unit u where u.kind = 'store' and u.id = any (app.my_ops_unit_ids('staff'))));
$$;
-- may work on a request of this store (or, for a department request, anywhere at the store desk)
create or replace function app.pur_desk_for(p_store bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_store is null then coalesce(app.is_store_desk(), false) else coalesce(app.ops_in_unit(p_store, 'staff'), false) end;
$$;
-- who reads vendors, quotes, orders, receipts: the store desk, Operations readers (principal, management, admin scope, heads of inventory), finance
create or replace function app.pur_reader() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_store_desk(), false)
      or (coalesce(app.ops_head('inventory'), false) and not coalesce(app.is_principal(), false))
      or coalesce(app.is_finance(), false)
      -- a school principal sees what is bought; a college or university principal does not (owner, 7 Dec)
      or (coalesce(app.is_principal(), false) and exists (select 1 from public.school s where s.id = public.current_school_id()
            and s.university_id is null and coalesce(s.institution_type, 'school') not in ('college', 'university')));
$$;
-- institution kind: school, college or university
create or replace function ops._pur_edition(p_school bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case when s.university_id is not null or s.institution_type = 'university' then 'university'
              when s.institution_type = 'college' then 'college' else 'school' end
    from public.school s where s.id = p_school;
$$;
-- the institution's own title for an approval level (its position title of that access type), else a plain name for the edition
create or replace function ops._pur_title(p_school bigint, p_level text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select t.name from public.position_title t
      where t.school_id = p_school and t.active
        and t.access_type = case p_level when 'dept_head' then 'dept_head' when 'dean' then 'dean' when 'registrar' then 'registrar'
                                         when 'finance_head' then 'finance_head' when 'head' then 'head' when 'management' then 'governing' end
      order by t.sort, t.id limit 1),
    case p_level
      when 'dept_head' then case ops._pur_edition(p_school) when 'school' then 'Head of section' else 'Head of department' end
      when 'dean' then case ops._pur_edition(p_school) when 'university' then 'Dean or director' else 'Director' end
      when 'store_head' then 'Store head' when 'stores_head' then 'Stores officer' when 'registrar' then 'Registrar'
      when 'finance_head' then 'Finance officer'
      when 'head' then case ops._pur_edition(p_school) when 'university' then 'Vice-Chancellor' else 'Principal' end
      when 'management' then case ops._pur_edition(p_school) when 'school' then 'Management or trust' else 'Management' end
      else p_level end);
$$;
-- does the signed-in person hold this approval level (for a request of this department and store)?
create or replace function app.pur_can_level(p_level text, p_dept bigint, p_store bigint default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_level
    when 'dept_head' then p_dept is not null and exists (
      select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
       where p.staff_id = app.my_staff_id() and p.school_id = public.current_school_id() and t.access_type = 'dept_head' and p.department_id = p_dept
         and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
    when 'dean' then p_dept is not null and exists (
      select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
       where p.staff_id = app.my_staff_id() and p.school_id = public.current_school_id() and t.access_type = 'dean'
         and (p.unit_id is null or p.unit_id = (select d.unit_id from public.department d where d.id = p_dept))
         and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
    when 'store_head' then p_store is not null and coalesce(app.ops_in_unit(p_store, 'head'), false)
    when 'stores_head' then coalesce(app.ops_manages('inventory'), false)
    when 'registrar' then coalesce(app.is_office(), false)
    when 'finance_head' then coalesce(app.is_finance(), false)
    when 'head' then coalesce(app.is_head(), false)
    when 'management' then coalesce(app.is_management(), false)
    else false end;
$$;
-- is the level held by anybody at all (other than the requester)? A level nobody holds is skipped when the request is sent.
create or replace function ops._pur_level_filled(p_school bigint, p_level text, p_dept bigint, p_store bigint, p_requester bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_level
    when 'dept_head' then p_dept is not null and exists (
      select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
       where p.school_id = p_school and t.access_type = 'dept_head' and p.department_id = p_dept and p.staff_id <> p_requester
         and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
    when 'dean' then p_dept is not null and exists (
      select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
       where p.school_id = p_school and t.access_type = 'dean' and p.staff_id <> p_requester
         and (p.unit_id is null or p.unit_id = (select d.unit_id from public.department d where d.id = p_dept))
         and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
    when 'store_head' then p_store is not null and exists (
      select 1 from ops.ops_unit_staff s where s.school_id = p_school and s.unit_id = p_store and s.unit_role = 'head' and s.staff_id <> p_requester
         and s.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (s.ends_on is null or s.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
    when 'stores_head' then true
    when 'registrar' then exists (
      select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
       where p.school_id = p_school and t.access_type = 'registrar' and p.staff_id <> p_requester
         and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
      or exists (select 1 from public.staff s where s.school_id = p_school and s.role = 'office' and s.left_on is null and s.id <> p_requester)
    when 'finance_head' then exists (
      select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
       where p.school_id = p_school and t.access_type = 'finance_head' and p.staff_id <> p_requester
         and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
      or exists (select 1 from public.staff s where s.school_id = p_school and s.role = 'office' and s.left_on is null and s.id <> p_requester)
    when 'head' then true
    when 'management' then exists (select 1 from public.staff s where s.school_id = p_school and s.role = 'management' and s.left_on is null and s.id <> p_requester)
      or exists (select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
                  where p.school_id = p_school and t.access_type = 'governing' and p.staff_id <> p_requester)
    else false end;
$$;
create or replace function ops._pur_fy(p_day date) returns text
language sql immutable set search_path = '' as $$
  select case when extract(month from p_day) >= 4 then extract(year from p_day)::int || '-' || right((extract(year from p_day)::int + 1)::text, 2)
              else (extract(year from p_day)::int - 1) || '-' || right(extract(year from p_day)::int::text, 2) end;
$$;
-- pre-filled slabs for the edition: [{up_to, chain}], the last has no limit. Purchases are office work (owner, 7 Dec): academic heads
-- (HoD, dean) only RAISE requests for their department; they are not in the default approval chains (an institution may still add them).
create or replace function ops._pur_default_slabs(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case ops._pur_edition(p_school)
    when 'university' then jsonb_build_array(
      jsonb_build_object('up_to', 25000,   'chain', jsonb_build_array('store_head', 'registrar')),
      jsonb_build_object('up_to', 1000000, 'chain', jsonb_build_array('store_head', 'registrar', 'finance_head')),
      jsonb_build_object('up_to', null,    'chain', jsonb_build_array('store_head', 'registrar', 'finance_head', 'head')))
    when 'college' then jsonb_build_array(
      jsonb_build_object('up_to', 25000,   'chain', jsonb_build_array('store_head')),
      jsonb_build_object('up_to', 200000,  'chain', jsonb_build_array('store_head', 'finance_head')),
      jsonb_build_object('up_to', null,    'chain', jsonb_build_array('store_head', 'finance_head', 'management')))
    else jsonb_build_array(
      jsonb_build_object('up_to', 50000,   'chain', jsonb_build_array('store_head', 'head')),
      jsonb_build_object('up_to', null,    'chain', jsonb_build_array('store_head', 'head', 'management'))) end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------------
create table if not exists ops.pur_vendor (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  contact_name text check (contact_name is null or char_length(contact_name) <= 80),
  phone text check (phone is null or char_length(phone) <= 30),
  email text check (email is null or char_length(email) <= 120),
  address text check (address is null or char_length(address) <= 300),
  categories text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'blacklisted', 'inactive')),
  status_reason text check (status_reason is null or char_length(status_reason) <= 300),
  created_at timestamptz not null default now()
);
create unique index if not exists pur_vendor_name on ops.pur_vendor (school_id, lower(btrim(name)));
create unique index if not exists pur_vendor_gstin on ops.pur_vendor (school_id, gstin) where gstin is not null;


-- approval slabs: a request up to up_to (null: any amount above the others) goes through the chain, in this order
create table if not exists ops.pur_slab (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  up_to numeric(14,2) check (up_to is null or up_to > 0),
  chain text[] not null check (cardinality(chain) between 1 and 7
    and chain <@ array['dept_head', 'dean', 'store_head', 'stores_head', 'registrar', 'finance_head', 'head', 'management']),
  created_at timestamptz not null default now()
);
create unique index if not exists pur_slab_upto on ops.pur_slab (school_id, coalesce(up_to, -1));

create table if not exists ops.pur_setting (
  school_id bigint primary key references public.school(id) on delete cascade,
  quote_above numeric(14,2) not null default 25000 check (quote_above >= 0),
  quote_min integer not null default 3 check (quote_min between 1 and 10),
  overrun_pct numeric(5,2) not null default 10 check (overrun_pct between 0 and 100),
  -- owner, 7 Dec: approval is OFF by default; the institution switches it on and decides how many approvers (its slabs)
  approvals_on boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table ops.pur_setting add column if not exists approvals_on boolean not null default false;

create table if not exists ops.pur_counter (
  school_id bigint not null references public.school(id) on delete cascade,
  kind text not null,
  fy text not null,
  last integer not null default 0,
  primary key (school_id, kind, fy)
);

create table if not exists ops.pur_request (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  req_no text,
  department_id bigint references public.department(id) on delete set null,
  dept_name text not null check (char_length(btrim(dept_name)) between 1 and 80),
  store_unit_id bigint references ops.ops_unit(id) on delete set null,
  legacy_id bigint,
  purpose text not null check (char_length(btrim(purpose)) between 3 and 500),
  needed_by date,
  est_total numeric(14,2) not null default 0 check (est_total >= 0),
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected', 'cancelled', 'ordered')),
  reorder boolean not null default false,
  requested_by bigint not null references public.staff(id) on delete restrict,
  submitted_at timestamptz,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 300),
  chosen_quote_id bigint,
  choice_reason text check (choice_reason is null or char_length(choice_reason) <= 400),
  chosen_by bigint references public.staff(id) on delete set null,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  created_at timestamptz not null default now()
);
create unique index if not exists pur_request_no on ops.pur_request (school_id, req_no) where req_no is not null;
create unique index if not exists pur_request_legacy on ops.pur_request (legacy_id) where legacy_id is not null;
create index if not exists pur_request_status on ops.pur_request (school_id, status, created_at desc);
create index if not exists pur_request_by on ops.pur_request (requested_by);
create index if not exists pur_request_dept on ops.pur_request (department_id);
create index if not exists pur_request_store on ops.pur_request (store_unit_id);

create table if not exists ops.pur_request_line (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  request_id bigint not null references ops.pur_request(id) on delete cascade,
  line_no integer not null,
  item_id bigint references ops.inventory_item(id) on delete set null,
  description text not null check (char_length(btrim(description)) between 1 and 120),
  category text check (category is null or char_length(category) <= 40),
  unit text not null default 'piece' check (char_length(unit) between 1 and 20),
  qty numeric(12,2) not null check (qty > 0),
  est_rate numeric(14,2) not null default 0 check (est_rate >= 0),
  est_amount numeric(14,2) not null default 0,
  unique (request_id, line_no)
);
create index if not exists pur_request_line_item on ops.pur_request_line (item_id);
create index if not exists pur_request_line_school on ops.pur_request_line (school_id);


create table if not exists ops.pur_step (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  request_id bigint not null references ops.pur_request(id) on delete cascade,
  seq integer not null,
  level text not null check (level in ('dept_head', 'dean', 'store_head', 'stores_head', 'registrar', 'finance_head', 'head', 'management')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'skipped')),
  decided_by bigint references public.staff(id) on delete set null,
  decided_name text,
  decided_at timestamptz,
  note text check (note is null or char_length(note) <= 300),
  unique (request_id, seq)
);
create index if not exists pur_step_school on ops.pur_step (school_id);
create index if not exists pur_step_decider on ops.pur_step (decided_by);

create table if not exists ops.pur_quote (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  request_id bigint not null references ops.pur_request(id) on delete cascade,
  vendor_id bigint not null references ops.pur_vendor(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0),
  gst_percent numeric(5,2) not null default 0 check (gst_percent between 0 and 40),
  terms text check (terms is null or char_length(terms) <= 500),
  delivery_days integer check (delivery_days is null or delivery_days between 0 and 365),
  valid_until date,
  doc_url text check (doc_url is null or (doc_url ~ '^https://' and char_length(doc_url) <= 500)),
  note text check (note is null or char_length(note) <= 300),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (request_id, vendor_id)
);
create index if not exists pur_quote_vendor on ops.pur_quote (vendor_id);
create index if not exists pur_quote_school on ops.pur_quote (school_id);
create index if not exists pur_quote_by on ops.pur_quote (created_by);
alter table ops.pur_request drop constraint if exists pur_request_chosen_quote_fk;
alter table ops.pur_request add constraint pur_request_chosen_quote_fk foreign key (chosen_quote_id) references ops.pur_quote(id) on delete set null;
create index if not exists pur_request_chosen on ops.pur_request (chosen_quote_id);
create index if not exists pur_request_chosen_by on ops.pur_request (chosen_by);

create table if not exists ops.pur_quote_line (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  quote_id bigint not null references ops.pur_quote(id) on delete cascade,
  request_line_id bigint not null references ops.pur_request_line(id) on delete cascade,
  rate numeric(14,2) not null check (rate > 0),
  unique (quote_id, request_line_id)
);
create index if not exists pur_quote_line_rl on ops.pur_quote_line (request_line_id);
create index if not exists pur_quote_line_school on ops.pur_quote_line (school_id);

create table if not exists ops.pur_po (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  po_no text not null,
  request_id bigint not null references ops.pur_request(id) on delete restrict,
  vendor_id bigint not null references ops.pur_vendor(id) on delete restrict,
  quote_id bigint references ops.pur_quote(id) on delete set null,
  po_date date not null default (now() at time zone 'Asia/Kolkata')::date,
  delivery_date date,
  delivery_terms text check (delivery_terms is null or char_length(delivery_terms) <= 400),
  payment_terms text check (payment_terms is null or char_length(payment_terms) <= 300),
  ship_to text check (ship_to is null or char_length(ship_to) <= 200),
  note text check (note is null or char_length(note) <= 400),
  status text not null default 'draft' check (status in ('draft', 'issued', 'partly_received', 'received', 'cancelled')),
  closed_short boolean not null default false,
  subtotal numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  issued_at timestamptz,
  issued_by bigint references public.staff(id) on delete set null,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 300),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, po_no)
);
create unique index if not exists pur_po_live on ops.pur_po (request_id) where status <> 'cancelled';
create index if not exists pur_po_status on ops.pur_po (school_id, status);
create index if not exists pur_po_vendor on ops.pur_po (vendor_id);
create index if not exists pur_po_quote on ops.pur_po (quote_id);
create index if not exists pur_po_issuer on ops.pur_po (issued_by);
create index if not exists pur_po_creator on ops.pur_po (created_by);

create table if not exists ops.pur_po_line (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  po_id bigint not null references ops.pur_po(id) on delete cascade,
  line_no integer not null,
  request_line_id bigint references ops.pur_request_line(id) on delete set null,
  item_id bigint references ops.inventory_item(id) on delete set null,
  description text not null,
  category text,
  unit text not null,
  qty numeric(12,2) not null check (qty > 0),
  rate numeric(14,2) not null check (rate > 0),
  gst_percent numeric(5,2) not null default 0 check (gst_percent between 0 and 40),
  amount numeric(14,2) not null,
  tax numeric(14,2) not null,
  received_qty numeric(12,2) not null default 0 check (received_qty >= 0),
  rejected_qty numeric(12,2) not null default 0 check (rejected_qty >= 0),
  unique (po_id, line_no),
  check (received_qty <= qty)
);
create index if not exists pur_po_line_item on ops.pur_po_line (item_id);
create index if not exists pur_po_line_rl on ops.pur_po_line (request_line_id);
create index if not exists pur_po_line_school on ops.pur_po_line (school_id);

create table if not exists ops.pur_grn (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  grn_no text not null,
  po_id bigint not null references ops.pur_po(id) on delete restrict,
  received_on date not null default (now() at time zone 'Asia/Kolkata')::date,
  challan_no text check (challan_no is null or char_length(challan_no) <= 60),
  remarks text check (remarks is null or char_length(remarks) <= 400),
  received_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, grn_no)
);
create index if not exists pur_grn_po on ops.pur_grn (po_id);
create index if not exists pur_grn_by on ops.pur_grn (received_by);

create table if not exists ops.pur_grn_line (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  grn_id bigint not null references ops.pur_grn(id) on delete cascade,
  po_line_id bigint not null references ops.pur_po_line(id) on delete restrict,
  item_id bigint references ops.inventory_item(id) on delete set null,
  accepted_qty numeric(12,2) not null default 0 check (accepted_qty >= 0),
  rejected_qty numeric(12,2) not null default 0 check (rejected_qty >= 0),
  remarks text check (remarks is null or char_length(remarks) <= 300),
  move_id bigint references ops.inventory_move(id) on delete set null,
  check (accepted_qty + rejected_qty > 0)
);
create index if not exists pur_grn_line_grn on ops.pur_grn_line (grn_id);
create index if not exists pur_grn_line_pol on ops.pur_grn_line (po_line_id);
create index if not exists pur_grn_line_item on ops.pur_grn_line (item_id);
create index if not exists pur_grn_line_move on ops.pur_grn_line (move_id);
create index if not exists pur_grn_line_school on ops.pur_grn_line (school_id);

create table if not exists ops.store_issue (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  issue_no text not null,
  item_id bigint not null references ops.inventory_item(id) on delete restrict,
  qty numeric(12,2) not null check (qty > 0),
  department_id bigint references public.department(id) on delete set null,
  dept_name text not null check (char_length(btrim(dept_name)) between 1 and 80),
  to_staff_id bigint references public.staff(id) on delete set null,
  to_name text not null check (char_length(btrim(to_name)) between 1 and 80),
  purpose text check (purpose is null or char_length(purpose) <= 200),
  status text not null default 'issued' check (status in ('issued', 'acknowledged', 'returned')),
  returned_qty numeric(12,2) not null default 0 check (returned_qty >= 0),
  issued_by bigint references public.staff(id) on delete set null,
  issued_at timestamptz not null default now(),
  ack_at timestamptz,
  ack_note text check (ack_note is null or char_length(ack_note) <= 200),
  move_id bigint references ops.inventory_move(id) on delete set null,
  check (returned_qty <= qty),
  unique (school_id, issue_no)
);
create index if not exists store_issue_item on ops.store_issue (item_id);
create index if not exists store_issue_to on ops.store_issue (to_staff_id);
create index if not exists store_issue_by on ops.store_issue (issued_by);
create index if not exists store_issue_dept on ops.store_issue (department_id);
create index if not exists store_issue_move on ops.store_issue (move_id);

create table if not exists ops.store_return (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  issue_id bigint not null references ops.store_issue(id) on delete cascade,
  qty numeric(12,2) not null check (qty > 0),
  condition text not null check (condition in ('good', 'damaged')),
  note text check (note is null or char_length(note) <= 200),
  move_id bigint references ops.inventory_move(id) on delete set null,
  by_staff bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists store_return_issue on ops.store_return (issue_id);
create index if not exists store_return_move on ops.store_return (move_id);
create index if not exists store_return_by on ops.store_return (by_staff);
create index if not exists store_return_school on ops.store_return (school_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------------------------------------------------
-- the chain for an estimate: the institution's own slabs, else the edition's
create or replace function ops._pur_chain(p_school bigint, p_est numeric) returns text[]
language sql stable security definer set search_path = '' as $$
  select case when not coalesce((select approvals_on from ops.pur_setting where school_id = p_school), false) then '{}'::text[] else coalesce(
    (select s.chain from ops.pur_slab s where s.school_id = p_school and (s.up_to is null or p_est <= s.up_to) order by s.up_to nulls last limit 1)
      -- only when the institution saved no slab at all
      , case when exists (select 1 from ops.pur_slab where school_id = p_school) then array['head']
        else (select array_agg(l) from jsonb_array_elements_text(
                (select x -> 'chain' from jsonb_array_elements(ops._pur_default_slabs(p_school)) x
                  where x ->> 'up_to' is null or p_est <= (x ->> 'up_to')::numeric
                  order by (x ->> 'up_to')::numeric nulls last limit 1)) l) end) end;
$$;

-- the quotation rules in force: the institution's own, else the edition's (a school asks for two quotations, others three)
create or replace function ops._pur_rules(p_school bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'quote_above', coalesce(s.quote_above, 25000),
    'quote_min', coalesce(s.quote_min, case ops._pur_edition(p_school) when 'school' then 2 else 3 end),
    'overrun_pct', coalesce(s.overrun_pct, 10))
  from (select 1) x left join ops.pur_setting s on s.school_id = p_school;
$$;

-- a request is seen by the person who raised it, by whoever holds one of its approval levels, by the people of its store, and by the readers;
-- its lines and steps follow it. (a definer function, so the rules of the tables do not call each other)
create or replace function app.pur_sees_request(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ops.pur_request r
                  where r.id = p_id and r.school_id = public.current_school_id()
                    and (coalesce(app.pur_reader(), false) or r.requested_by = app.my_staff_id()
                         or (r.store_unit_id is not null and coalesce(app.ops_in_unit(r.store_unit_id, 'viewer'), false))
                         or exists (select 1 from ops.pur_step s where s.request_id = r.id and coalesce(app.pur_can_level(s.level, r.department_id, r.store_unit_id), false))));
$$;
revoke all on function app.is_store_desk(), app.pur_desk_for(bigint), app.pur_reader(), app.pur_can_level(text, bigint, bigint), app.pur_sees_request(bigint),
  ops._pur_fy(date), ops._pur_edition(bigint), ops._pur_title(bigint, text), ops._pur_level_filled(bigint, text, bigint, bigint, bigint),
  ops._pur_default_slabs(bigint), ops._pur_chain(bigint, numeric), ops._pur_rules(bigint) from public, anon;
grant execute on function app.is_store_desk(), app.pur_desk_for(bigint), app.pur_reader(), app.pur_can_level(text, bigint, bigint), app.pur_sees_request(bigint),
  ops._pur_fy(date), ops._pur_edition(bigint), ops._pur_title(bigint, text), ops._pur_level_filled(bigint, text, bigint, bigint, bigint),
  ops._pur_default_slabs(bigint), ops._pur_chain(bigint, numeric), ops._pur_rules(bigint) to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['pur_vendor', 'pur_slab', 'pur_setting', 'pur_counter', 'pur_request', 'pur_request_line', 'pur_step', 'pur_quote', 'pur_quote_line',
                           'pur_po', 'pur_po_line', 'pur_grn', 'pur_grn_line', 'store_issue', 'store_return'] loop
    execute format('alter table ops.%I enable row level security', t);
    execute format('drop policy if exists %1$s_tenant on ops.%1$s', t);
    execute format('create policy %1$s_tenant on ops.%1$s as restrictive for all to authenticated using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()))', t);
    execute format('revoke all on ops.%I from anon, authenticated', t);
    if t <> 'pur_counter' then execute format('grant select on ops.%I to authenticated', t); end if;
    execute format('grant all on ops.%I to service_role', t);
  end loop;
end $$;
do $$
declare t text;
begin
  foreach t in array array['pur_vendor', 'pur_quote', 'pur_quote_line', 'pur_po', 'pur_po_line', 'pur_grn', 'pur_grn_line'] loop
    execute format('drop policy if exists %1$s_read on ops.%1$s', t);
    execute format('create policy %1$s_read on ops.%1$s for select to authenticated using ((select app.pur_reader()))', t);
  end loop;
end $$;
-- the approval slabs and rules are no secret: any staff member sees who will approve
drop policy if exists pur_slab_read on ops.pur_slab;
create policy pur_slab_read on ops.pur_slab for select to authenticated using ((select app.my_staff_id()) is not null);
drop policy if exists pur_setting_read on ops.pur_setting;
create policy pur_setting_read on ops.pur_setting for select to authenticated using ((select app.my_staff_id()) is not null);
drop policy if exists pur_request_read on ops.pur_request;
create policy pur_request_read on ops.pur_request for select to authenticated using (app.pur_sees_request(id));
drop policy if exists pur_request_line_read on ops.pur_request_line;
create policy pur_request_line_read on ops.pur_request_line for select to authenticated using (app.pur_sees_request(request_id));
drop policy if exists pur_step_read on ops.pur_step;
create policy pur_step_read on ops.pur_step for select to authenticated using (app.pur_sees_request(request_id));
drop policy if exists store_issue_read on ops.store_issue;
create policy store_issue_read on ops.store_issue for select to authenticated
  using ((select app.pur_reader()) or to_staff_id = (select app.my_staff_id()) or issued_by = (select app.my_staff_id()));
drop policy if exists store_return_read on ops.store_return;
create policy store_return_read on ops.store_return for select to authenticated
  using ((select app.pur_reader()) or exists (select 1 from ops.store_issue i where i.id = issue_id));

do $$
declare r record;
begin
  for r in select * from (values ('pur_vendor', 'Vendor'), ('pur_slab', 'Purchase approval slab'), ('pur_request', 'Purchase request'),
                                 ('pur_quote', 'Vendor quotation'), ('pur_po', 'Purchase order'), ('pur_grn', 'Goods receipt'),
                                 ('store_issue', 'Store issue')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on ops.%I', r.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on ops.%I for each row execute function public.log_change(%L)', r.tbl, r.words);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Numbering: PR/2026-27/0001, PO/..., GRN/..., ISS/... per institution and financial year (April to March)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function ops._pur_next(p_kind text, p_day date default null, p_school bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := coalesce(p_school, public.current_school_id()); v_fy text := ops._pur_fy(coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date)); n integer;
begin
  insert into ops.pur_counter as c (school_id, kind, fy, last) values (v_school, p_kind, v_fy, 1)
  on conflict (school_id, kind, fy) do update set last = c.last + 1 returning last into n;
  return upper(p_kind) || '/' || v_fy || '/' || lpad(n::text, 4, '0');
end $$;
revoke all on function ops._pur_next(text, date, bigint) from public, anon, authenticated;

-- the approval chain of a sent request: a step for every level; a level nobody holds, or one the requester holds, is skipped with the reason
create or replace function ops._pur_make_steps(p_request bigint, p_by_requester boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare r ops.pur_request; v_chain text[]; l text; v_seq int := 0; v_skip text; v_pending int := 0;
begin
  select * into r from ops.pur_request where id = p_request;
  v_chain := ops._pur_chain(r.school_id, r.est_total);
  delete from ops.pur_step where request_id = r.id;
  foreach l in array v_chain loop
    v_seq := v_seq + 1; v_skip := null;
    if not ops._pur_level_filled(r.school_id, l, r.department_id, r.store_unit_id, r.requested_by) then
      v_skip := 'Nobody holds this level here';
    elsif p_by_requester and coalesce(app.pur_can_level(l, r.department_id, r.store_unit_id), false) then
      v_skip := 'Raised by a person who holds this level';
    end if;
    insert into ops.pur_step (school_id, request_id, seq, level, status, note) values (r.school_id, r.id, v_seq, l, case when v_skip is null then 'pending' else 'skipped' end, v_skip);
    if v_skip is null then v_pending := v_pending + 1; end if;
  end loop;
  return v_pending;
end $$;
revoke all on function ops._pur_make_steps(bigint, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Vendors
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.pur_vendor_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; v_name text := btrim(coalesce(p ->> 'name', ''));
  v_gst text := nullif(upper(btrim(coalesce(p ->> 'gstin', ''))), ''); v_pan text := nullif(upper(btrim(coalesce(p ->> 'pan', ''))), '');
  v_cat text[] := coalesce((select array_agg(distinct left(btrim(x), 40)) from jsonb_array_elements_text(coalesce(p -> 'categories', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
begin
  if v_school is null or not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk can change vendors'; end if;
  if char_length(v_name) < 2 then raise exception 'Enter the vendor''s name'; end if;
  if v_gst is not null and v_gst !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then raise exception 'The GSTIN is not in the right format (15 characters)'; end if;
  if v_pan is not null and v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then raise exception 'The PAN is not in the right format (for example ABCDE1234F)'; end if;
  if v_id is null then
    insert into ops.pur_vendor (school_id, name, gstin, pan, contact_name, phone, email, address, categories)
    values (v_school, v_name, v_gst, v_pan, nullif(btrim(coalesce(p ->> 'contact_name', '')), ''), nullif(btrim(coalesce(p ->> 'phone', '')), ''),
            nullif(btrim(coalesce(p ->> 'email', '')), ''), nullif(btrim(coalesce(p ->> 'address', '')), ''), v_cat)
    returning id into v_id;
  else
    update ops.pur_vendor set name = v_name, gstin = v_gst, pan = v_pan, contact_name = nullif(btrim(coalesce(p ->> 'contact_name', '')), ''),
           phone = nullif(btrim(coalesce(p ->> 'phone', '')), ''), email = nullif(btrim(coalesce(p ->> 'email', '')), ''),
           address = nullif(btrim(coalesce(p ->> 'address', '')), ''), categories = v_cat
     where id = v_id and school_id = v_school;
    if not found then raise exception 'That vendor could not be found'; end if;
  end if;
  return v_id;
exception
  when unique_violation then raise exception 'A vendor with this name or GSTIN already exists';
  when check_violation then raise exception 'Check the vendor''s details';
end $$;

create or replace function public.pur_vendor_status(p_id bigint, p_status text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk can change a vendor''s standing'; end if;
  if p_status not in ('active', 'blacklisted', 'inactive') then raise exception 'Unknown status'; end if;
  if p_status = 'blacklisted' and char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why the vendor is blacklisted'; end if;
  update ops.pur_vendor set status = p_status, status_reason = case when p_status = 'active' then null else nullif(btrim(coalesce(p_reason, '')), '') end
   where id = p_id and school_id = public.current_school_id();
  if not found then raise exception 'That vendor could not be found'; end if;
end $$;


-- ---------------------------------------------------------------------------------------------------------------------
-- Slabs, rules and the institution's own titles
-- ---------------------------------------------------------------------------------------------------------------------
-- who sets the approval slabs and the quotation rule: the Operations head, the office, the principal or Management
create or replace function app.pur_settings_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.ops_admin(), false) or coalesce(app.is_management(), false);
$$;
revoke all on function app.pur_settings_owner() from public, anon;
grant execute on function app.pur_settings_owner() to authenticated, service_role;

-- p: [{up_to, chain:[...]}]; replaces all slabs. The last slab has no limit. Chains run in the order given.
create or replace function public.pur_slabs_save(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); x jsonb; v_prev numeric := 0; v_n int; v_up numeric; v_chain text[]; v_i int := 0;
begin
  if v_school is null or not coalesce(app.pur_settings_owner(), false) then raise exception 'Only the Operations head, the office, the principal or Management sets the approval slabs'; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 8 then raise exception 'Up to 8 slabs'; end if;
  v_n := jsonb_array_length(p);
  if v_n = 0 then raise exception 'Add at least one slab'; end if;
  delete from ops.pur_slab where school_id = v_school;
  for x in select e from jsonb_array_elements(p) e loop
    v_i := v_i + 1;
    v_up := nullif(x ->> 'up_to', '')::numeric;
    v_chain := coalesce((select array_agg(l) from jsonb_array_elements_text(coalesce(x -> 'chain', '[]'::jsonb)) l), '{}');
    if cardinality(v_chain) = 0 then raise exception 'Every slab needs at least one approver'; end if;
    if cardinality(v_chain) <> (select count(distinct a) from unnest(v_chain) a) then raise exception 'An approver can be in a slab only once'; end if;
    if v_i < v_n and (v_up is null or v_up <= v_prev) then raise exception 'Each slab limit must be higher than the one before'; end if;
    if v_i = v_n and v_up is not null then raise exception 'The last slab is for any amount above the others: leave its limit empty'; end if;
    insert into ops.pur_slab (school_id, up_to, chain) values (v_school, v_up, v_chain);
    v_prev := coalesce(v_up, v_prev);
  end loop;
  insert into ops.pur_setting (school_id, approvals_on) values (v_school, true)
  on conflict (school_id) do update set approvals_on = true, updated_at = now();
exception when check_violation then raise exception 'Check the slabs: each approver level is used once and the levels must be known';
end $$;

-- approval on or off for the institution (off by default: a sent request is approved at once and goes to the store)
create or replace function public.pur_approvals_set(p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.current_school_id() is null or not coalesce(app.pur_settings_owner(), false) then raise exception 'Only the Operations head, the office, the principal or Management changes purchase approval'; end if;
  insert into ops.pur_setting (school_id, approvals_on) values (public.current_school_id(), coalesce(p_on, false))
  on conflict (school_id) do update set approvals_on = coalesce(p_on, false), updated_at = now();
end $$;
revoke all on function public.pur_approvals_set(boolean) from public, anon;
grant execute on function public.pur_approvals_set(boolean) to authenticated;

create or replace function public.pur_setting_save(p_quote_above numeric, p_quote_min integer, p_overrun numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.pur_settings_owner(), false) then raise exception 'Only the Operations head, the office, the principal or Management sets the purchase rules'; end if;
  if p_quote_above is null or p_quote_above < 0 or p_quote_min is null or p_quote_min not between 1 and 10 or p_overrun is null or p_overrun not between 0 and 100 then
    raise exception 'Check the amounts';
  end if;
  insert into ops.pur_setting (school_id, quote_above, quote_min, overrun_pct) values (public.current_school_id(), p_quote_above, p_quote_min, p_overrun)
  on conflict (school_id) do update set quote_above = excluded.quote_above, quote_min = excluded.quote_min, overrun_pct = excluded.overrun_pct, updated_at = now();
end $$;

-- the edition, the institution's own title for each level, the slabs in force (own or the edition's) and the rules, in one read for the screens
create or replace function public.pur_levels() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when app.my_staff_id() is null then '{}'::jsonb else jsonb_build_object(
    'edition', ops._pur_edition(public.current_school_id()),
    'titles', (select jsonb_object_agg(l, ops._pur_title(public.current_school_id(), l))
                 from unnest(array['dept_head', 'dean', 'store_head', 'stores_head', 'registrar', 'finance_head', 'head', 'management']) l),
    'own_slabs', exists (select 1 from ops.pur_slab where school_id = public.current_school_id()),
    'approvals_on', coalesce((select approvals_on from ops.pur_setting where school_id = public.current_school_id()), false),
    'slabs', case when exists (select 1 from ops.pur_slab where school_id = public.current_school_id())
                  then (select coalesce(jsonb_agg(jsonb_build_object('up_to', up_to, 'chain', to_jsonb(chain)) order by up_to nulls last), '[]'::jsonb) from ops.pur_slab where school_id = public.current_school_id())
                  else ops._pur_default_slabs(public.current_school_id()) end,
    'rules', ops._pur_rules(public.current_school_id())) end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Purchase request and approval
-- ---------------------------------------------------------------------------------------------------------------------
-- p: {id?, department_id?, dept_name?, store_unit_id?, purpose, needed_by?, lines:[{item_id?, description?, unit?, qty, est_rate, category?}]}; a draft of the signed-in staff member
create or replace function public.pur_request_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); v_id bigint := nullif(p ->> 'id', '')::bigint;
  v_dept bigint := nullif(p ->> 'department_id', '')::bigint; v_dname text := left(btrim(coalesce(p ->> 'dept_name', '')), 80);
  v_store bigint := nullif(p ->> 'store_unit_id', '')::bigint;
  v_purpose text := btrim(coalesce(p ->> 'purpose', '')); v_need date := nullif(p ->> 'needed_by', '')::date;
  x jsonb; i int := 0; v_item ops.inventory_item; v_desc text; v_unit text; v_cat text; v_qty numeric; v_rate numeric; v_total numeric := 0; o ops.pur_request;
begin
  if v_school is null or v_me is null then raise exception 'Only staff raise purchase requests'; end if;
  if jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') = 0 then raise exception 'Add at least one item'; end if;
  if jsonb_array_length(p -> 'lines') > 60 then raise exception 'Up to 60 items in one request'; end if;
  if char_length(v_purpose) < 3 then raise exception 'Say what it is needed for'; end if;
  if v_need is not null and v_need < (now() at time zone 'Asia/Kolkata')::date then raise exception 'The needed-by date is in the past'; end if;
  if v_dept is not null then
    select d.name into v_dname from public.department d where d.id = v_dept and d.school_id = v_school;
    if v_dname is null then raise exception 'Choose a department from the list'; end if;
  end if;
  if v_store is not null then
    if not exists (select 1 from ops.ops_unit u where u.id = v_store and u.school_id = v_school and u.kind = 'store') then raise exception 'Choose a store from the list'; end if;
    if not coalesce(app.ops_in_unit(v_store, 'staff'), false) then raise exception 'You do not work at this store'; end if;
    if char_length(v_dname) < 1 then select u.name into v_dname from ops.ops_unit u where u.id = v_store; end if;
  end if;
  if char_length(v_dname) < 1 then raise exception 'Say which department or section it is for'; end if;
  if v_id is not null then
    select * into o from ops.pur_request where id = v_id and school_id = v_school for update;
    if o.id is null or o.requested_by <> v_me then raise exception 'That request could not be found'; end if;
    if o.status <> 'draft' then raise exception 'Only a draft can be changed'; end if;
    delete from ops.pur_request_line where request_id = v_id;
  else
    insert into ops.pur_request (school_id, department_id, dept_name, store_unit_id, purpose, needed_by, requested_by)
    values (v_school, v_dept, v_dname, v_store, v_purpose, v_need, v_me) returning id into v_id;
  end if;
  for x in select e from jsonb_array_elements(p -> 'lines') e loop
    i := i + 1;
    v_qty := nullif(x ->> 'qty', '')::numeric; v_rate := coalesce(nullif(x ->> 'est_rate', '')::numeric, 0);
    if v_qty is null or v_qty <= 0 or v_qty > 10000000 then raise exception 'Item %: enter the quantity', i; end if;
    if v_rate < 0 or v_rate > 100000000 then raise exception 'Item %: check the estimated rate', i; end if;
    v_item := null;
    if nullif(x ->> 'item_id', '') is not null then
      select * into v_item from ops.inventory_item where id = (x ->> 'item_id')::bigint and school_id = v_school;
      if v_item.id is null then raise exception 'Item %: choose an item from the stock list', i; end if;
      if v_store is not null and v_item.store_unit_id is distinct from v_store then raise exception 'Item %: this item is not kept in the store you chose', i; end if;
    end if;
    v_desc := left(btrim(coalesce(nullif(btrim(coalesce(x ->> 'description', '')), ''), v_item.name, '')), 120);
    if char_length(v_desc) < 1 then raise exception 'Item %: say what is needed', i; end if;
    v_unit := left(btrim(coalesce(nullif(btrim(coalesce(x ->> 'unit', '')), ''), v_item.unit, 'piece')), 20);
    v_cat := left(nullif(btrim(coalesce(nullif(btrim(coalesce(x ->> 'category', '')), ''), v_item.category, '')), ''), 40);
    insert into ops.pur_request_line (school_id, request_id, line_no, item_id, description, category, unit, qty, est_rate, est_amount)
    values (v_school, v_id, i, v_item.id, v_desc, v_cat, v_unit, round(v_qty, 2), round(v_rate, 2), round(v_qty * v_rate, 2));
    v_total := v_total + round(v_qty * v_rate, 2);
  end loop;
  update ops.pur_request set department_id = v_dept, dept_name = v_dname, store_unit_id = v_store, purpose = v_purpose, needed_by = v_need, est_total = v_total where id = v_id;
  return v_id;
end $$;

create or replace function public.pur_request_submit(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); r ops.pur_request; v_pending int;
begin
  select * into r from ops.pur_request where id = p_id and school_id = v_school for update;
  if r.id is null or r.requested_by <> v_me then raise exception 'That request could not be found'; end if;
  if r.status <> 'draft' then raise exception 'This request has already been sent'; end if;
  if not exists (select 1 from ops.pur_request_line where request_id = r.id) then raise exception 'Add at least one item'; end if;
  v_pending := ops._pur_make_steps(r.id, true);
  update ops.pur_request set req_no = ops._pur_next('pr'), submitted_at = now(), status = case when v_pending = 0 then 'approved' else 'pending' end,
         decided_at = case when v_pending = 0 then now() end where id = r.id;
exception when unique_violation then raise exception 'This request has already been sent';
end $$;

create or replace function public.pur_request_decide(p_id bigint, p_decision text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); r ops.pur_request; s ops.pur_step; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_me is null then raise exception 'Only staff approve purchase requests'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'Unknown decision'; end if;
  select * into r from ops.pur_request where id = p_id and school_id = v_school for update;
  if r.id is null or r.status <> 'pending' then raise exception 'This request is not waiting for approval'; end if;
  if r.requested_by = v_me then raise exception 'You cannot approve your own request'; end if;
  select * into s from ops.pur_step where request_id = r.id and status = 'pending' order by seq limit 1 for update;
  if s.id is null then raise exception 'This request is not waiting for approval'; end if;
  if not coalesce(app.pur_can_level(s.level, r.department_id, r.store_unit_id), false) then
    raise exception 'This step is for the %, not for you', ops._pur_title(v_school, s.level);
  end if;
  if p_decision = 'reject' and char_length(coalesce(v_note, '')) < 3 then raise exception 'Say why it is rejected, so the requester knows what to do'; end if;
  update ops.pur_step set status = case p_decision when 'approve' then 'approved' else 'rejected' end, decided_by = v_me,
         decided_name = (select full_name from public.staff where id = v_me), decided_at = now(), note = v_note where id = s.id;
  if p_decision = 'reject' then
    update ops.pur_request set status = 'rejected', decided_at = now(), decision_note = v_note where id = r.id;
  elsif not exists (select 1 from ops.pur_step where request_id = r.id and status = 'pending') then
    update ops.pur_request set status = 'approved', decided_at = now(), decision_note = v_note where id = r.id;
  end if;
end $$;

create or replace function public.pur_request_cancel(p_id bigint, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r ops.pur_request;
begin
  select * into r from ops.pur_request where id = p_id and school_id = public.current_school_id() for update;
  if r.id is null or not (r.requested_by is not distinct from app.my_staff_id() or coalesce(app.pur_desk_for(r.store_unit_id), false) and coalesce(app.ops_manages('inventory'), false)) then
    raise exception 'That request could not be found';
  end if;
  if r.status not in ('draft', 'pending', 'approved') then raise exception 'This request can no longer be cancelled'; end if;
  update ops.pur_request set status = 'cancelled', cancel_reason = left(nullif(btrim(coalesce(p_reason, '')), ''), 300) where id = r.id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Quotations
-- ---------------------------------------------------------------------------------------------------------------------
-- p: {id?, request_id, vendor_id, gst_percent, terms, delivery_days, valid_until, doc_url, note, rates:[{line_id, rate}]}
create or replace function public.pur_quote_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; v_req bigint := nullif(p ->> 'request_id', '')::bigint; v_vendor bigint := nullif(p ->> 'vendor_id', '')::bigint;
  r ops.pur_request; v ops.pur_vendor; l ops.pur_request_line; v_rate numeric; v_total numeric := 0; v_gst numeric := coalesce(nullif(p ->> 'gst_percent', '')::numeric, 0);
  v_url text := nullif(btrim(coalesce(p ->> 'doc_url', '')), '');
begin
  if v_school is null or not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk records quotations'; end if;
  if v_id is not null then select request_id, vendor_id into v_req, v_vendor from ops.pur_quote where id = v_id and school_id = v_school; end if;
  select * into r from ops.pur_request where id = v_req and school_id = v_school for update;
  if r.id is not null and not coalesce(app.pur_desk_for(r.store_unit_id), false) then raise exception 'You do not work at the store of this request'; end if;
  if r.id is null then raise exception 'That request could not be found'; end if;
  if r.status <> 'approved' then raise exception 'Quotations are taken for an approved request that has no order yet'; end if;
  select * into v from ops.pur_vendor where id = v_vendor and school_id = v_school;
  if v.id is null then raise exception 'Choose a vendor from the list'; end if;
  if v.status <> 'active' then raise exception 'This vendor is % and cannot quote', v.status; end if;
  if v_gst < 0 or v_gst > 40 then raise exception 'GST is between 0 and 40 percent'; end if;
  if v_url is not null and (v_url !~ '^https://' or char_length(v_url) > 500) then raise exception 'The document link must start with https://'; end if;
  if v_id is null then
    insert into ops.pur_quote (school_id, request_id, vendor_id, amount, gst_percent, terms, delivery_days, valid_until, doc_url, note, created_by)
    values (v_school, r.id, v.id, 1, v_gst, nullif(btrim(coalesce(p ->> 'terms', '')), ''), nullif(p ->> 'delivery_days', '')::int, nullif(p ->> 'valid_until', '')::date, v_url,
            nullif(btrim(coalesce(p ->> 'note', '')), ''), app.my_staff_id()) returning id into v_id;
  else
    delete from ops.pur_quote_line where quote_id = v_id;
    update ops.pur_quote set gst_percent = v_gst, terms = nullif(btrim(coalesce(p ->> 'terms', '')), ''), delivery_days = nullif(p ->> 'delivery_days', '')::int,
           valid_until = nullif(p ->> 'valid_until', '')::date, doc_url = v_url, note = nullif(btrim(coalesce(p ->> 'note', '')), '') where id = v_id;
    if r.chosen_quote_id = v_id then update ops.pur_request set chosen_quote_id = null, choice_reason = null, chosen_by = null where id = r.id; end if;
  end if;
  for l in select * from ops.pur_request_line where request_id = r.id order by line_no loop
    select nullif(e ->> 'rate', '')::numeric into v_rate from jsonb_array_elements(coalesce(p -> 'rates', '[]'::jsonb)) e where (e ->> 'line_id')::bigint = l.id limit 1;
    if v_rate is null or v_rate <= 0 or v_rate > 100000000 then raise exception 'Enter the rate for item %: %', l.line_no, l.description; end if;
    insert into ops.pur_quote_line (school_id, quote_id, request_line_id, rate) values (v_school, v_id, l.id, round(v_rate, 2));
    v_total := v_total + round(l.qty * v_rate, 2);
    v_rate := null;
  end loop;
  update ops.pur_quote set amount = v_total where id = v_id;
  return v_id;
exception
  when unique_violation then raise exception 'This vendor has already quoted for this request: edit that quotation';
  when check_violation then raise exception 'Check the quotation''s details';
end $$;

create or replace function public.pur_quote_delete(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare q ops.pur_quote; r ops.pur_request;
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk removes quotations'; end if;
  select * into q from ops.pur_quote where id = p_id and school_id = public.current_school_id();
  if q.id is null then raise exception 'That quotation could not be found'; end if;
  select * into r from ops.pur_request where id = q.request_id for update;
  if not coalesce(app.pur_desk_for(r.store_unit_id), false) then raise exception 'You do not work at the store of this request'; end if;
  if r.status <> 'approved' then raise exception 'The request already has an order'; end if;
  if r.chosen_quote_id = q.id then update ops.pur_request set chosen_quote_id = null, choice_reason = null, chosen_by = null where id = r.id; end if;
  delete from ops.pur_quote where id = q.id;
end $$;

create or replace function public.pur_quote_choose(p_request bigint, p_quote bigint, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); r ops.pur_request; q ops.pur_quote; v_low numeric; v_n int; v_above numeric; v_min int; v_mine numeric; v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk chooses the quotation'; end if;
  select * into r from ops.pur_request where id = p_request and school_id = v_school for update;
  if r.id is null or r.status <> 'approved' then raise exception 'Choose a quotation for an approved request that has no order yet'; end if;
  if not coalesce(app.pur_desk_for(r.store_unit_id), false) then raise exception 'You do not work at the store of this request'; end if;
  select * into q from ops.pur_quote where id = p_quote and request_id = r.id;
  if q.id is null then raise exception 'That quotation could not be found'; end if;
  if not exists (select 1 from ops.pur_vendor v where v.id = q.vendor_id and v.status = 'active') then raise exception 'This vendor is not active'; end if;
  select (ops._pur_rules(v_school) ->> 'quote_above')::numeric, (ops._pur_rules(v_school) ->> 'quote_min')::int into v_above, v_min;
  select count(*), min(amount * (1 + gst_percent / 100)) into v_n, v_low from ops.pur_quote where request_id = r.id;
  v_mine := q.amount * (1 + q.gst_percent / 100);
  if v_mine > v_low + 0.005 and char_length(coalesce(v_reason, '')) < 10 then raise exception 'This is not the lowest quotation (including GST): say why you chose it'; end if;
  if r.est_total > v_above and v_n < v_min and char_length(coalesce(v_reason, '')) < 10 then
    raise exception 'For purchases above Rs % the rule is % quotations (there are %): say why it is going ahead', to_char(v_above, 'FM99,99,99,990'), v_min, v_n;
  end if;
  update ops.pur_request set chosen_quote_id = q.id, choice_reason = v_reason, chosen_by = app.my_staff_id() where id = r.id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Purchase order
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.pur_po_create(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); r ops.pur_request; q ops.pur_quote; v_id bigint; l record; v_amt numeric; v_tax numeric; v_sub numeric := 0; v_taxt numeric := 0; v_over numeric;
  v_deliv date := nullif(p ->> 'delivery_date', '')::date; v_n int := 0;
begin
  if v_school is null or not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk makes purchase orders'; end if;
  select * into r from ops.pur_request where id = nullif(p ->> 'request_id', '')::bigint and school_id = v_school for update;
  if r.id is null then raise exception 'That request could not be found'; end if;
  if r.status <> 'approved' then raise exception 'An order is made from an approved request that has no order yet'; end if;
  if not coalesce(app.pur_desk_for(r.store_unit_id), false) then raise exception 'You do not work at the store of this request'; end if;
  if r.chosen_quote_id is null then raise exception 'Choose a quotation first'; end if;
  select * into q from ops.pur_quote where id = r.chosen_quote_id;
  if not exists (select 1 from ops.pur_vendor v where v.id = q.vendor_id and v.status = 'active') then raise exception 'The chosen vendor is no longer active'; end if;
  if v_deliv is not null and v_deliv < (now() at time zone 'Asia/Kolkata')::date then raise exception 'The delivery date is in the past'; end if;
  v_over := (ops._pur_rules(v_school) ->> 'overrun_pct')::numeric;
  if q.amount * (1 + q.gst_percent / 100) > r.est_total * (1 + v_over / 100) + 0.005 then
    raise exception 'The quotation (Rs % with GST) is more than % percent above the approved estimate of Rs %: raise a new request for the higher amount',
      to_char(q.amount * (1 + q.gst_percent / 100), 'FM99,99,99,990.00'), v_over, to_char(r.est_total, 'FM99,99,99,990.00');
  end if;
  insert into ops.pur_po (school_id, po_no, request_id, vendor_id, quote_id, delivery_date, delivery_terms, payment_terms, ship_to, note, created_by)
  values (v_school, ops._pur_next('po'), r.id, q.vendor_id, q.id, v_deliv, left(nullif(btrim(coalesce(p ->> 'delivery_terms', '')), ''), 400),
          left(nullif(btrim(coalesce(p ->> 'payment_terms', '')), ''), 300), left(nullif(btrim(coalesce(p ->> 'ship_to', '')), ''), 200),
          left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 400), app.my_staff_id()) returning id into v_id;
  for l in select rl.*, ql.rate from ops.pur_request_line rl join ops.pur_quote_line ql on ql.request_line_id = rl.id and ql.quote_id = q.id where rl.request_id = r.id order by rl.line_no loop
    v_n := v_n + 1;
    v_amt := round(l.qty * l.rate, 2); v_tax := round(v_amt * q.gst_percent / 100, 2);
    insert into ops.pur_po_line (school_id, po_id, line_no, request_line_id, item_id, description, category, unit, qty, rate, gst_percent, amount, tax)
    values (v_school, v_id, v_n, l.id, l.item_id, l.description, l.category, l.unit, l.qty, l.rate, q.gst_percent, v_amt, v_tax);
    v_sub := v_sub + v_amt; v_taxt := v_taxt + v_tax;
  end loop;
  if v_n = 0 then raise exception 'The quotation has no rates'; end if;
  update ops.pur_po set subtotal = v_sub, tax_total = v_taxt, total = v_sub + v_taxt where id = v_id;
  update ops.pur_request set status = 'ordered' where id = r.id;
  return v_id;
end $$;

create or replace function public.pur_po_issue(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare o ops.pur_po;
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk issues purchase orders'; end if;
  select * into o from ops.pur_po where id = p_id and school_id = public.current_school_id() for update;
  if o.id is not null and not coalesce(app.pur_desk_for((select r.store_unit_id from ops.pur_request r where r.id = o.request_id)), false) then raise exception 'You do not work at the store of this order'; end if;
  if o.id is null then raise exception 'That order could not be found'; end if;
  if o.status <> 'draft' then raise exception 'This order has already been issued'; end if;
  if not exists (select 1 from ops.pur_vendor v where v.id = o.vendor_id and v.status = 'active') then raise exception 'The vendor is no longer active'; end if;
  update ops.pur_po set status = 'issued', issued_at = now(), issued_by = app.my_staff_id() where id = o.id;
end $$;

create or replace function public.pur_po_cancel(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare o ops.pur_po;
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk cancels purchase orders'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the order is cancelled'; end if;
  select * into o from ops.pur_po where id = p_id and school_id = public.current_school_id() for update;
  if o.id is not null and not coalesce(app.pur_desk_for((select r.store_unit_id from ops.pur_request r where r.id = o.request_id)), false) then raise exception 'You do not work at the store of this order'; end if;
  if o.id is null then raise exception 'That order could not be found'; end if;
  if o.status not in ('draft', 'issued') or exists (select 1 from ops.pur_grn g where g.po_id = o.id) then raise exception 'Goods have been received against this order: close it short instead'; end if;
  if exists (select 1 from fin.po_bill b where b.po_id = o.id) then raise exception 'A bill is recorded against this order in Finance'; end if;
  update ops.pur_po set status = 'cancelled', cancel_reason = left(btrim(p_reason), 300) where id = o.id;
  update ops.pur_request set status = 'approved' where id = o.request_id and status = 'ordered';
end $$;

-- the rest will not come: the order is closed with what was received
create or replace function public.pur_po_close_short(p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare o ops.pur_po;
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk closes orders'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the order is closed with goods still due'; end if;
  select * into o from ops.pur_po where id = p_id and school_id = public.current_school_id() for update;
  if o.id is not null and not coalesce(app.pur_desk_for((select r.store_unit_id from ops.pur_request r where r.id = o.request_id)), false) then raise exception 'You do not work at the store of this order'; end if;
  if o.id is null or o.status <> 'partly_received' then raise exception 'Only an order that is partly received can be closed short'; end if;
  update ops.pur_po set status = 'received', closed_short = true, note = left(coalesce(note || ' | ', '') || 'Closed short: ' || btrim(p_reason), 400) where id = o.id;
end $$;
-- ---------------------------------------------------------------------------------------------------------------------
-- Goods receipt: p {po_id, received_on, challan_no, remarks, lines:[{po_line_id, accepted, rejected, remarks, item_id?, new_item_name?}]}
-- The accepted quantity goes into the store as a 'received' movement of the existing inventory (stock is kept by the database).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.pur_grn_create(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); o ops.pur_po; v_id bigint; x jsonb; pl ops.pur_po_line; v_acc numeric; v_rej numeric; v_item bigint; v_move bigint;
  v_no text; v_vendor text; v_n int := 0; v_day date := coalesce(nullif(p ->> 'received_on', '')::date, (now() at time zone 'Asia/Kolkata')::date); v_new text; v_it ops.inventory_item; v_store bigint;
begin
  if v_school is null or not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk receives goods'; end if;
  select * into o from ops.pur_po where id = nullif(p ->> 'po_id', '')::bigint and school_id = v_school for update;
  if o.id is null then raise exception 'That order could not be found'; end if;
  if o.status not in ('issued', 'partly_received') then raise exception 'Goods are received against an issued order (this one is %)', replace(o.status, '_', ' '); end if;
  if v_day > (now() at time zone 'Asia/Kolkata')::date then raise exception 'The receipt date is in the future'; end if;
  if jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') = 0 then raise exception 'Enter what was received'; end if;
  select name into v_vendor from ops.pur_vendor where id = o.vendor_id;
  select r.store_unit_id into v_store from ops.pur_request r where r.id = o.request_id;
  v_store := coalesce(v_store, app.ops_main_unit(v_school, 'store'));
  if not coalesce(app.pur_desk_for(v_store), false) then raise exception 'You do not work at the store that receives these goods'; end if;
  v_no := ops._pur_next('grn', v_day);
  insert into ops.pur_grn (school_id, grn_no, po_id, received_on, challan_no, remarks, received_by)
  values (v_school, v_no, o.id, v_day, left(nullif(btrim(coalesce(p ->> 'challan_no', '')), ''), 60), left(nullif(btrim(coalesce(p ->> 'remarks', '')), ''), 400), v_me) returning id into v_id;
  for x in select e from jsonb_array_elements(p -> 'lines') e loop
    v_acc := coalesce(nullif(x ->> 'accepted', '')::numeric, 0); v_rej := coalesce(nullif(x ->> 'rejected', '')::numeric, 0);
    if v_acc = 0 and v_rej = 0 then continue; end if;
    if v_acc < 0 or v_rej < 0 or v_acc > 10000000 or v_rej > 10000000 then raise exception 'Check the quantities'; end if;
    select * into pl from ops.pur_po_line where id = (x ->> 'po_line_id')::bigint and po_id = o.id for update;
    if pl.id is null then raise exception 'That item is not on this order'; end if;
    if pl.received_qty + v_acc > pl.qty then raise exception '%: only % more is due on this order', pl.description, (pl.qty - pl.received_qty); end if;
    v_n := v_n + 1; v_item := pl.item_id; v_move := null;
    if v_acc > 0 then
      if v_item is null and nullif(x ->> 'item_id', '') is not null then
        select * into v_it from ops.inventory_item where id = (x ->> 'item_id')::bigint and school_id = v_school;
        if v_it.id is null then raise exception '%: choose an item from the stock list', pl.description; end if;
        v_item := v_it.id;
      end if;
      if v_item is null then
        v_new := left(btrim(coalesce(nullif(btrim(coalesce(x ->> 'new_item_name', '')), ''), pl.description)), 80);
        select id into v_item from ops.inventory_item where school_id = v_school and store_unit_id = v_store and lower(name) = lower(v_new) order by id limit 1;
        if v_item is null then
          insert into ops.inventory_item (school_id, store_unit_id, name, category, unit) values (v_school, v_store, v_new, pl.category, left(pl.unit, 20)) returning id into v_item;
        end if;
      end if;
      if not coalesce(app.ops_in_unit((select i.store_unit_id from ops.inventory_item i where i.id = v_item), 'staff'), false) then raise exception '%: you do not work at the store that keeps this item', pl.description; end if;
      insert into ops.inventory_move (school_id, item_id, kind, qty, person, note, by_staff)
      values (v_school, v_item, 'received', v_acc, left(v_vendor, 80), left('GRN ' || v_no || ', PO ' || o.po_no, 200), v_me) returning id into v_move;
      update ops.pur_po_line set item_id = v_item where id = pl.id and item_id is null;
    end if;
    insert into ops.pur_grn_line (school_id, grn_id, po_line_id, item_id, accepted_qty, rejected_qty, remarks, move_id)
    values (v_school, v_id, pl.id, v_item, v_acc, v_rej, left(nullif(btrim(coalesce(x ->> 'remarks', '')), ''), 300), v_move);
    update ops.pur_po_line set received_qty = received_qty + v_acc, rejected_qty = rejected_qty + v_rej where id = pl.id;
  end loop;
  if v_n = 0 then raise exception 'Enter what was received'; end if;
  update ops.pur_po set status = case when exists (select 1 from ops.pur_po_line where po_id = o.id and received_qty < qty) then 'partly_received' else 'received' end where id = o.id;
  return v_id;
end $$;
-- ---------------------------------------------------------------------------------------------------------------------
-- Store issue and return
-- ---------------------------------------------------------------------------------------------------------------------
-- p: {item_id, qty, department_id?, dept_name?, to_staff_id?, to_name?, purpose}
create or replace function public.pur_issue_create(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); it ops.inventory_item; v_qty numeric := coalesce(nullif(p ->> 'qty', '')::numeric, 0);
  v_dept bigint := nullif(p ->> 'department_id', '')::bigint; v_dname text := left(btrim(coalesce(p ->> 'dept_name', '')), 80);
  v_to bigint := nullif(p ->> 'to_staff_id', '')::bigint; v_toname text := left(btrim(coalesce(p ->> 'to_name', '')), 80); v_move bigint; v_id bigint; v_no text;
begin
  if v_school is null or not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk issues stock'; end if;
  select * into it from ops.inventory_item where id = nullif(p ->> 'item_id', '')::bigint and school_id = v_school;
  if it.id is null then raise exception 'Choose an item from the stock list'; end if;
  if not coalesce(app.ops_in_unit(it.store_unit_id, 'staff'), false) then raise exception 'You do not work at the store that holds this item'; end if;
  if v_qty <= 0 or v_qty > 10000000 then raise exception 'Enter the quantity'; end if;
  if v_dept is not null then
    select name into v_dname from public.department where id = v_dept and school_id = v_school;
    if v_dname is null then raise exception 'Choose a department from the list'; end if;
  end if;
  if char_length(v_dname) < 1 then raise exception 'Say which department or section it goes to'; end if;
  if v_to is not null then
    select full_name into v_toname from public.staff where id = v_to and school_id = v_school and left_on is null;
    if v_toname is null then raise exception 'Choose the person from the staff list'; end if;
  end if;
  if char_length(v_toname) < 1 then raise exception 'Say who receives it'; end if;
  v_no := ops._pur_next('iss');
  insert into ops.inventory_move (school_id, item_id, kind, qty, person, dept, note, by_staff)
  values (v_school, it.id, 'issued', round(v_qty, 2), v_toname, v_dname, left('Issue ' || v_no || coalesce(': ' || nullif(btrim(coalesce(p ->> 'purpose', '')), ''), ''), 200), v_me) returning id into v_move;
  insert into ops.store_issue (school_id, issue_no, item_id, qty, department_id, dept_name, to_staff_id, to_name, purpose, issued_by, move_id)
  values (v_school, v_no, it.id, round(v_qty, 2), v_dept, v_dname, v_to, v_toname, left(nullif(btrim(coalesce(p ->> 'purpose', '')), ''), 200), v_me, v_move) returning id into v_id;
  return v_id;
end $$;

-- the receiving person acknowledges; for someone with no login the store desk records that it was signed for on paper
create or replace function public.pur_issue_ack(p_id bigint, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare i ops.store_issue; v_me bigint := app.my_staff_id();
begin
  select * into i from ops.store_issue where id = p_id and school_id = public.current_school_id() for update;
  if i.id is null then raise exception 'That issue could not be found'; end if;
  if not (i.to_staff_id = v_me or (i.to_staff_id is null and coalesce(app.is_store_desk(), false))) then raise exception 'Only the person who received it acknowledges an issue'; end if;
  if i.status <> 'issued' then raise exception 'This issue is already acknowledged'; end if;
  update ops.store_issue set status = 'acknowledged', ack_at = now(), ack_note = left(nullif(btrim(coalesce(p_note, '')), ''), 200) where id = i.id;
end $$;

create or replace function public.pur_issue_return(p_id bigint, p_qty numeric, p_condition text, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); i ops.store_issue; v_move bigint; v_id bigint; v_qty numeric := round(coalesce(p_qty, 0), 2);
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk takes returns'; end if;
  if p_condition not in ('good', 'damaged') then raise exception 'Say whether it came back good or damaged'; end if;
  select * into i from ops.store_issue where id = p_id and school_id = v_school for update;
  if i.id is null then raise exception 'That issue could not be found'; end if;
  if not coalesce(app.ops_in_unit((select x.store_unit_id from ops.inventory_item x where x.id = i.item_id), 'staff'), false) then raise exception 'You do not work at the store that keeps this item'; end if;
  if v_qty <= 0 or v_qty > i.qty - i.returned_qty then raise exception 'Only % of this issue is still out', (i.qty - i.returned_qty); end if;
  if p_condition = 'damaged' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say what is wrong with the damaged items'; end if;
  if p_condition = 'good' then
    insert into ops.inventory_move (school_id, item_id, kind, qty, person, dept, note, by_staff)
    values (v_school, i.item_id, 'returned', v_qty, i.to_name, i.dept_name, left('Return of ' || i.issue_no, 200), app.my_staff_id()) returning id into v_move;
  end if;
  insert into ops.store_return (school_id, issue_id, qty, condition, note, move_id, by_staff)
  values (v_school, i.id, v_qty, p_condition, left(nullif(btrim(coalesce(p_note, '')), ''), 200), v_move, app.my_staff_id()) returning id into v_id;
  update ops.store_issue set returned_qty = returned_qty + v_qty, status = case when returned_qty + v_qty >= qty then 'returned' else status end where id = i.id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Low stock: items at or below their reorder level, less what is already on order or in a request, and a draft request from them
-- ---------------------------------------------------------------------------------------------------------------------
drop function if exists public.pur_reorder_list();
create or replace function public.pur_reorder_list()
returns table (item_id bigint, store_unit_id bigint, store text, name text, unit text, category text, stock numeric, min_stock numeric, reorder_qty numeric, on_order numeric, suggested numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk sees reorder suggestions'; end if;
  return query
  select i.id, i.store_unit_id, u.name, i.name, i.unit, i.category, i.stock, i.min_stock, i.reorder_qty, o.qty,
         greatest(coalesce(nullif(i.reorder_qty, 0), i.min_stock * 2 - i.stock) - o.qty, 0)::numeric
    from ops.inventory_item i
    join ops.ops_unit u on u.id = i.store_unit_id
    cross join lateral (
      select coalesce((select sum(l.qty - l.received_qty) from ops.pur_po_line l join ops.pur_po po on po.id = l.po_id
                        where l.item_id = i.id and po.status in ('draft', 'issued', 'partly_received')), 0)
           + coalesce((select sum(l.qty) from ops.pur_request_line l join ops.pur_request r on r.id = l.request_id
                        where l.item_id = i.id and r.status in ('draft', 'pending', 'approved')), 0) as qty) o
   where i.school_id = public.current_school_id() and i.active and i.min_stock > 0 and i.stock <= i.min_stock
     and i.store_unit_id = any (app.my_ops_unit_ids('staff'))
   order by u.name, i.name;
end $$;

-- one request from items of one store
create or replace function public.pur_reorder_draft(p_items bigint[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); v_id bigint; v_n int := 0; v_store bigint; v_sname text; x record;
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk makes reorder requests'; end if;
  if p_items is null or cardinality(p_items) = 0 or cardinality(p_items) > 60 then raise exception 'Choose the items to reorder (up to 60)'; end if;
  select count(distinct i.store_unit_id), min(i.store_unit_id) into v_n, v_store from ops.inventory_item i where i.id = any (p_items) and i.school_id = v_school;
  if v_n <> 1 then raise exception 'Choose items of one store for one request'; end if;
  if not coalesce(app.ops_in_unit(v_store, 'staff'), false) then raise exception 'You do not work at this store'; end if;
  select name into v_sname from ops.ops_unit where id = v_store;
  v_n := 0;
  insert into ops.pur_request (school_id, dept_name, store_unit_id, purpose, requested_by, reorder)
  values (v_school, left(v_sname, 80), v_store, 'Reorder: stock at or below the reorder level', v_me, true) returning id into v_id;
  for x in select * from public.pur_reorder_list() r where r.item_id = any (p_items) and r.suggested > 0 loop
    v_n := v_n + 1;
    insert into ops.pur_request_line (school_id, request_id, line_no, item_id, description, category, unit, qty, est_rate, est_amount)
    values (v_school, v_id, v_n, x.item_id, left(x.name, 120), x.category, x.unit, x.suggested, 0, 0);
  end loop;
  if v_n = 0 then raise exception 'Nothing to reorder: these items are already on order'; end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- For the screens: what I may do here, and the requests waiting for my decision (the next step is mine)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.pur_my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('staff', app.my_staff_id() is not null, 'desk', coalesce(app.is_store_desk(), false), 'reader', coalesce(app.pur_reader(), false),
                            'manage', coalesce(app.ops_manages('inventory'), false), 'settings', coalesce(app.pur_settings_owner(), false));
$$;
create or replace function public.pur_my_queue() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select r.id from ops.pur_request r
   where r.school_id = public.current_school_id() and r.status = 'pending' and r.requested_by is distinct from app.my_staff_id()
     and exists (select 1 from ops.pur_step s
                  where s.request_id = r.id and s.status = 'pending'
                    and s.seq = (select min(x.seq) from ops.pur_step x where x.request_id = r.id and x.status = 'pending')
                    and coalesce(app.pur_can_level(s.level, r.department_id, r.store_unit_id), false));
$$;

-- the stock list for the request form: every staff member picks what they need by name; stock figures only for the store desk and readers
drop function if exists public.pur_item_list();
create or replace function public.pur_item_list()
returns table (id bigint, store_unit_id bigint, name text, unit text, category text, stock numeric, min_stock numeric, reorder_qty numeric)
language sql stable security definer set search_path = '' as $$
  select i.id, i.store_unit_id, i.name, i.unit, i.category,
         case when app.pur_reader() then i.stock end, case when app.pur_reader() then i.min_stock end, case when app.pur_reader() then i.reorder_qty end
    from ops.inventory_item i
   where app.my_staff_id() is not null and i.school_id = public.current_school_id() and i.active
   order by i.name limit 2000;
$$;

-- departments and the stores the person works at, for the request form (a department is a section or an office in a school)
create or replace function public.pur_my_stores() returns table (id bigint, name text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.name from ops.ops_unit u
   where u.school_id = public.current_school_id() and u.kind = 'store' and u.active and u.id = any (app.my_ops_unit_ids('staff')) order by u.name;
$$;


revoke all on function public.pur_my_access(), public.pur_my_queue(), public.pur_item_list(), public.pur_my_stores(), public.pur_levels() from public, anon;
grant execute on function public.pur_my_access(), public.pur_my_queue(), public.pur_item_list(), public.pur_my_stores(), public.pur_levels() to authenticated;

revoke all on function public.pur_vendor_save(jsonb), public.pur_vendor_status(bigint, text, text), public.pur_slabs_save(jsonb), public.pur_setting_save(numeric, integer, numeric),
  public.pur_request_save(jsonb), public.pur_request_submit(bigint), public.pur_request_decide(bigint, text, text), public.pur_request_cancel(bigint, text),
  public.pur_quote_save(jsonb), public.pur_quote_delete(bigint), public.pur_quote_choose(bigint, bigint, text), public.pur_po_create(jsonb), public.pur_po_issue(bigint),
  public.pur_po_cancel(bigint, text), public.pur_po_close_short(bigint, text), public.pur_grn_create(jsonb),
  public.pur_issue_create(jsonb), public.pur_issue_ack(bigint, text), public.pur_issue_return(bigint, numeric, text, text), public.pur_reorder_list(), public.pur_reorder_draft(bigint[])
  from public, anon;
grant execute on function public.pur_vendor_save(jsonb), public.pur_vendor_status(bigint, text, text), public.pur_slabs_save(jsonb), public.pur_setting_save(numeric, integer, numeric),
  public.pur_request_save(jsonb), public.pur_request_submit(bigint), public.pur_request_decide(bigint, text, text), public.pur_request_cancel(bigint, text),
  public.pur_quote_save(jsonb), public.pur_quote_delete(bigint), public.pur_quote_choose(bigint, bigint, text), public.pur_po_create(jsonb), public.pur_po_issue(bigint),
  public.pur_po_cancel(bigint, text), public.pur_po_close_short(bigint, text), public.pur_grn_create(jsonb),
  public.pur_issue_create(jsonb), public.pur_issue_ack(bigint, text), public.pur_issue_return(bigint, numeric, text, text), public.pur_reorder_list(), public.pur_reorder_draft(bigint[])
  to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Merge with the per-store request of 0319 (one flow). Old rows are copied once; the old table stays as a read-only archive.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function ops._pur_backfill_legacy() returns integer
language plpgsql security definer set search_path = '' as $$
declare o record; v_id bigint; v_pending int; v_status text; n int := 0;
begin
  -- an institution that set its own limits in Operations (0655) keeps them as its slabs
  insert into ops.pur_slab (school_id, up_to, chain)
  select r.school_id, r.store_head_max, array['store_head'] from ops.purchase_rule r
   where not exists (select 1 from ops.pur_slab s where s.school_id = r.school_id) and r.store_head_max > 0 and r.stores_head_max > r.store_head_max
  union all
  select r.school_id, r.stores_head_max, array['stores_head'] from ops.purchase_rule r
   where not exists (select 1 from ops.pur_slab s where s.school_id = r.school_id) and r.store_head_max > 0 and r.stores_head_max > r.store_head_max
  union all
  select r.school_id, null, array['head', 'management'] from ops.purchase_rule r
   where not exists (select 1 from ops.pur_slab s where s.school_id = r.school_id) and r.store_head_max > 0 and r.stores_head_max > r.store_head_max;
  -- those institutions already used approval, so it stays on for them; everyone else starts with it off
  insert into ops.pur_setting (school_id, approvals_on)
  select distinct school_id, true from ops.pur_slab
  on conflict (school_id) do update set approvals_on = true;

  for o in select p.*, u.name as store_name from ops.inventory_purchase_request p left join ops.ops_unit u on u.id = p.store_unit_id
            where p.requested_by is not null and not exists (select 1 from ops.pur_request x where x.legacy_id = p.id) order by p.id loop
    v_status := case o.status when 'requested' then 'pending' when 'approved' then 'approved' when 'ordered' then 'approved' when 'received' then 'ordered'
                              when 'rejected' then 'rejected' else 'cancelled' end;
    insert into ops.pur_request (school_id, dept_name, store_unit_id, legacy_id, purpose, needed_by, est_total, status, requested_by, submitted_at, decided_at, decision_note, created_at)
    values (o.school_id, left(coalesce(o.store_name, 'Store'), 80), o.store_unit_id, o.id, coalesce(nullif(btrim(o.reason), ''), 'Store purchase request'), o.needed_by,
            coalesce(o.est_cost, 0), 'draft', o.requested_by, o.created_at, o.decided_at,
            left(coalesce(o.decision_note, '') || case when o.status = 'ordered' then ' (ordered' || coalesce(' from ' || nullif(btrim(o.vendor), ''), '') || ' before the new flow)' else '' end, 300), o.created_at)
    returning id into v_id;
    insert into ops.pur_request_line (school_id, request_id, line_no, item_id, description, unit, qty, est_rate, est_amount)
    values (o.school_id, v_id, 1, o.item_id, left(o.item_name, 120), o.unit, o.qty, round(coalesce(o.est_cost, 0) / o.qty, 2), coalesce(o.est_cost, 0));
    update ops.pur_request set req_no = ops._pur_next('pr', o.created_at::date, o.school_id) where id = v_id;
    if v_status = 'pending' then
      v_pending := ops._pur_make_steps(v_id, false);
      update ops.pur_request set status = case when v_pending = 0 then 'approved' else 'pending' end where id = v_id;
    else
      if v_status in ('approved', 'ordered', 'rejected') then
        insert into ops.pur_step (school_id, request_id, seq, level, status, decided_by, decided_at, note)
        values (o.school_id, v_id, 1, 'store_head', case when v_status = 'rejected' then 'rejected' else 'approved' end, o.decided_by, o.decided_at, 'Decided in the old store request');
      end if;
      update ops.pur_request set status = v_status where id = v_id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function ops._pur_backfill_legacy() from public, anon, authenticated;
select ops._pur_backfill_legacy();
-- the old table and its write functions are retired (the old rows stay readable)
revoke insert, update, delete on ops.inventory_purchase_request from authenticated;
revoke execute on function public.ops_inv_pr_decide(bigint, text, text, text), public.ops_inv_pr_receive(bigint, numeric, text) from authenticated;
drop trigger if exists zz_link_fin on ops.inventory_purchase_request;

-- the three readers of the old table now read the new flow (same shapes)
create or replace function public.ops_inv_summary(p_store bigint default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select x.id u from ops.ops_unit x where x.kind = 'store' and x.school_id = public.current_school_id()
               and x.id = any(app.my_ops_unit_ids('viewer')) and (p_store is null or x.id = p_store)),
       d as (select ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata' t0)
  select jsonb_build_object(
    'items', (select count(*) from ops.inventory_item i where i.store_unit_id in (select u from s) and i.active),
    'low', (select count(*) from ops.inventory_item i where i.store_unit_id in (select u from s) and i.active and i.min_stock > 0 and i.stock <= i.min_stock),
    'out_of_stock', (select count(*) from ops.inventory_item i where i.store_unit_id in (select u from s) and i.active and i.stock = 0),
    'requests_open', (select count(*) from ops.pur_request p where p.store_unit_id in (select u from s) and p.status in ('pending', 'approved')),
    'requests_waiting', (select count(*) from ops.pur_request p where p.store_unit_id in (select u from s) and p.status = 'pending'),
    'moves_today', (select count(*) from ops.inventory_move m, d where m.store_unit_id in (select u from s) and m.at >= d.t0))
  where public.current_school_id() is not null;
$$;
create or replace function public.ops_inv_reorder(p_store bigint default null)
returns table (item_id bigint, store_unit_id bigint, store text, name text, unit text, stock numeric, min_stock numeric, reorder_qty numeric, open_request bigint)
language sql stable security definer set search_path = '' as $$
  select i.id, i.store_unit_id, u.name, i.name, i.unit, i.stock, i.min_stock, i.reorder_qty,
         (select max(r.id) from ops.pur_request_line l join ops.pur_request r on r.id = l.request_id where l.item_id = i.id and r.status in ('draft', 'pending', 'approved'))
    from ops.inventory_item i join ops.ops_unit u on u.id = i.store_unit_id
   where i.school_id = public.current_school_id() and i.active and i.stock <= i.min_stock and i.min_stock > 0
     and i.store_unit_id = any(app.my_ops_unit_ids('viewer')) and (p_store is null or i.store_unit_id = p_store)
   order by u.name, i.name limit 500;
$$;
create or replace function public.ops_my_today()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select app.my_staff_id() as staff, public.current_school_id() as school, app.my_ops_unit_ids('staff') as units)
  select case when me.staff is null or me.school is null then '{}'::jsonb else jsonb_build_object(
    'hostel_passes', (select count(*) from (select 1 from ops.hostel_pass p where p.school_id = me.school and p.status = 'pending' and app.runs_hostel(p.hostel_id) limit 100) x),
    'hostel_late', (select count(*) from (select 1 from ops.hostel_pass p where p.school_id = me.school and p.status = 'out' and p.back_by < now() and app.runs_hostel(p.hostel_id) limit 100) x),
    'gate_passes', (select count(*) from (select 1 from ops.gate_pass g where g.school_id = me.school and g.status = 'requested' and g.ops_unit_id = any (me.units) limit 100) x),
    'visitors_inside', (select count(*) from (select 1 from ops.visitor v where v.school_id = me.school and v.out_at is null and v.in_at > now() - interval '2 days' and v.ops_unit_id = any (me.units) limit 100) x),
    'maintenance_new', (select count(*) from (select 1 from ops.maintenance_request r where r.school_id = me.school and r.status = 'new' and (r.unit_id = any (me.units) or r.hostel_unit_id = any (me.units)) limit 100) x),
    'my_work', (select count(*) from (select 1 from ops.work_order w where w.school_id = me.school and w.assignee_staff_id = me.staff and w.status in ('open', 'assigned', 'in_progress', 'on_hold') limit 100) x),
    'sick_meals', (select count(*) from (select 1 from ops.mess_sick_meal m where m.school_id = me.school and m.status = 'requested' and m.mess_id = any (me.units) limit 100) x),
    'purchase_requests', (select count(*) from (select 1 from ops.pur_request q where q.school_id = me.school and q.status = 'pending' and q.store_unit_id = any (me.units) limit 100) x)
  ) end
  from me;
$$;
revoke all on function public.ops_inv_summary(bigint), public.ops_inv_reorder(bigint), public.ops_my_today() from public, anon;
grant execute on function public.ops_inv_summary(bigint), public.ops_inv_reorder(bigint), public.ops_my_today() to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Eternity Finance: the vendor bill against a PO, and whether it is paid
-- ---------------------------------------------------------------------------------------------------------------------
-- Finance reads the orders of the campuses whose books are this organisation (the same routing the money links use) and holds the
-- bill. Books ON (fin.settings exists): the bill is Finance's own purchase bill (a posted fin.voucher of kind purchase_bill, made in
-- Bills as always) linked to the PO; its amount is the voucher total and it is paid when the voucher has nothing outstanding (paid in
-- Payments as always). Books OFF (Finance Basic): bill number, date, amount, and paid with a payment reference, typed here.
create table if not exists fin.po_vendor_link (
  org_id    uuid not null references core.organisation(id) on delete cascade,
  vendor_id bigint not null references ops.pur_vendor(id) on delete cascade,
  party_id  bigint not null,
  created_at timestamptz not null default now(),
  primary key (org_id, vendor_id),
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred
);
create index if not exists po_vendor_link_party on fin.po_vendor_link (org_id, party_id);

create table if not exists fin.po_bill (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  po_id      bigint not null references ops.pur_po(id) on delete restrict,
  vendor_id  bigint not null references ops.pur_vendor(id) on delete restrict,
  bill_no    text not null check (char_length(btrim(bill_no)) between 1 and 60),
  bill_date  date not null,
  amount     numeric(14,2) not null check (amount > 0),
  voucher_id bigint,
  status     text not null default 'unpaid' check (status in ('unpaid', 'paid')),
  paid_on    date,
  pay_ref    text check (pay_ref is null or char_length(pay_ref) <= 80),
  note       text check (note is null or char_length(note) <= 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  check (voucher_id is null or status = 'unpaid'),
  check (status <> 'paid' or (paid_on is not null and pay_ref is not null)),
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id) deferrable initially deferred
);
create unique index if not exists po_bill_voucher on fin.po_bill (voucher_id) where voucher_id is not null;
create unique index if not exists po_bill_no on fin.po_bill (org_id, vendor_id, lower(btrim(bill_no))) where voucher_id is null;
create index if not exists po_bill_po on fin.po_bill (po_id);
create index if not exists po_bill_vendor on fin.po_bill (vendor_id);
create index if not exists po_bill_org on fin.po_bill (org_id);

do $$
declare t text;
begin
  foreach t in array array['po_vendor_link', 'po_bill'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (org_id = any ((select fin._orgs(%2$L))::uuid[]))', t, '_fee_all');
    execute format('revoke all on fin.%I from public, anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    perform fin.attach_write_guard(('fin.' || t)::regclass);
  end loop;
end $$;

-- the campuses whose Finance books are this organisation
create or replace function fin._po_schools(p_org uuid) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select s from core.account_schools(core.account_of_org(p_org)) s where core.link_fin_org(core.account_of_school(s), 'school:' || s) = p_org
$$;
-- books set up here, and on (Finance Basic keeps none: 0861 fin.books_on, asked when it exists so either migration may run first)
create or replace function fin.po_books_on(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from fin.settings s where s.org_id = p_org) then return false; end if;
  if to_regprocedure('fin.books_on(uuid)') is not null then return fin.books_on(p_org); end if;
  return true;
end $$;
-- a bill's amount and whether it is paid (a linked bill follows its voucher)
create or replace function fin._po_bill_amount(p_id bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select v.total from fin.voucher v where v.id = b.voucher_id and v.org_id = b.org_id), b.amount) from fin.po_bill b where b.id = p_id
$$;
create or replace function fin._po_bill_paid(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when b.voucher_id is null then b.status = 'paid' else coalesce(fin.outstanding(b.voucher_id) <= 0, false) end from fin.po_bill b where b.id = p_id
$$;

-- orders to bill: issued, partly or fully received, with the value received, billed and paid
create or replace function fin.po_list(p_org uuid)
returns table (po_id bigint, school_id bigint, po_no text, po_date date, vendor_id bigint, vendor text, gstin text, party_id bigint, status text, total numeric,
               received numeric, bills integer, billed numeric, paid numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot read purchase orders here'; end if;
  return query
  select po.id, po.school_id, po.po_no, po.po_date, po.vendor_id, v.name, v.gstin, l.party_id, po.status, po.total,
         coalesce((select sum(round(pl.received_qty * pl.rate * (1 + pl.gst_percent / 100), 2)) from ops.pur_po_line pl where pl.po_id = po.id), 0),
         coalesce(b.n, 0)::int, coalesce(b.billed, 0), coalesce(b.paid, 0)
    from ops.pur_po po
    join ops.pur_vendor v on v.id = po.vendor_id
    left join fin.po_vendor_link l on l.org_id = p_org and l.vendor_id = po.vendor_id
    left join lateral (select count(*) n, sum(fin._po_bill_amount(x.id)) billed, sum(case when fin._po_bill_paid(x.id) then fin._po_bill_amount(x.id) else 0 end) paid
                         from fin.po_bill x where x.po_id = po.id and x.org_id = p_org) b on true
   where po.school_id in (select fin._po_schools(p_org)) and po.status in ('issued', 'partly_received', 'received')
   order by po.po_date desc, po.id desc limit 1000;
end $$;

-- bills recorded here
create or replace function fin.po_bill_list(p_org uuid)
returns table (id bigint, po_id bigint, po_no text, vendor_id bigint, vendor text, bill_no text, bill_date date, amount numeric, voucher_id bigint, voucher_number text,
               paid boolean, paid_on date, pay_ref text, note text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot read vendor bills here'; end if;
  return query
  select b.id, b.po_id, po.po_no, b.vendor_id, v.name, b.bill_no, b.bill_date, fin._po_bill_amount(b.id), b.voucher_id, vo.number, fin._po_bill_paid(b.id), b.paid_on, b.pay_ref, b.note, b.created_at
    from fin.po_bill b join ops.pur_po po on po.id = b.po_id join ops.pur_vendor v on v.id = b.vendor_id
    left join fin.voucher vo on vo.id = b.voucher_id and vo.org_id = b.org_id
   where b.org_id = p_org order by b.created_at desc, b.id desc limit 1000;
end $$;

-- vendors of these orders and the Finance vendor each is linked to
create or replace function fin.po_vendors(p_org uuid)
returns table (vendor_id bigint, name text, gstin text, pan text, phone text, email text, address text, party_id bigint, party_name text, orders integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not fin._fee_all(p_org) then raise exception 'You cannot read vendors here'; end if;
  return query
  select v.id, v.name, v.gstin, v.pan, v.phone, v.email, v.address, l.party_id, p.name, count(po.id)::int
    from ops.pur_vendor v
    join ops.pur_po po on po.vendor_id = v.id and po.status <> 'draft' and po.school_id in (select fin._po_schools(p_org))
    left join fin.po_vendor_link l on l.org_id = p_org and l.vendor_id = v.id
    left join fin.party p on p.id = l.party_id and p.org_id = p_org
   group by v.id, l.party_id, p.name order by v.name;
end $$;

-- link the order's vendor to a Finance vendor (party), or make the party from the vendor's details
create or replace function fin.po_vendor_link_save(p_org uuid, p_vendor bigint, p_party bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v ops.pur_vendor; v_party bigint := p_party;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot link vendors'; end if;
  select * into v from ops.pur_vendor x where x.id = p_vendor
     and exists (select 1 from ops.pur_po po where po.vendor_id = x.id and po.school_id in (select fin._po_schools(p_org)));
  if v.id is null then raise exception 'That vendor has no order with these books'; end if;
  if v_party is null then
    select id into v_party from fin.party where org_id = p_org and lower(btrim(name)) = lower(btrim(v.name)) and kind in ('vendor', 'both') order by id limit 1;
    if v_party is null then
      insert into fin.party (org_id, kind, name, gstin, state_code, email, phone, address)
      values (p_org, 'vendor', v.name, v.gstin, case when v.gstin is not null then left(v.gstin, 2) end, v.email, v.phone, v.address) returning id into v_party;
    end if;
  elsif not exists (select 1 from fin.party where id = v_party and org_id = p_org and kind in ('vendor', 'both')) then
    raise exception 'Choose a vendor from the Finance list';
  end if;
  insert into fin.po_vendor_link (org_id, vendor_id, party_id) values (p_org, v.id, v_party)
  on conflict (org_id, vendor_id) do update set party_id = excluded.party_id;
  return v_party;
exception when check_violation then raise exception 'Check the vendor''s details (GSTIN or state)';
end $$;

-- record a bill against an order. p: {po_id, bill_no, bill_date, amount, note, voucher_id}
-- Books on: voucher_id is required (a posted purchase bill of the linked vendor); number, date and amount come from the voucher.
create or replace function fin.po_bill_save(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  o ops.pur_po; v_on boolean := fin.po_books_on(p_org); v_vch bigint := nullif(p ->> 'voucher_id', '')::bigint; vo fin.voucher; v_party bigint; v_id bigint;
  v_no text := btrim(coalesce(p ->> 'bill_no', '')); v_date date := nullif(p ->> 'bill_date', '')::date; v_amt numeric := round(coalesce(nullif(p ->> 'amount', '')::numeric, 0), 2);
  v_billed numeric; v_over numeric;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot record vendor bills'; end if;
  select * into o from ops.pur_po where id = nullif(p ->> 'po_id', '')::bigint and school_id in (select fin._po_schools(p_org));
  if o.id is null or o.status not in ('issued', 'partly_received', 'received') then raise exception 'A bill is recorded against an issued order'; end if;
  if v_on then
    select l.party_id into v_party from fin.po_vendor_link l where l.org_id = p_org and l.vendor_id = o.vendor_id;
    if v_party is null then raise exception 'Link the order''s vendor to a Finance vendor first'; end if;
    if v_vch is null then raise exception 'Make the bill in Bills first, post it, then link it to this order'; end if;
    select * into vo from fin.voucher where id = v_vch and org_id = p_org;
    if vo.id is null or vo.kind <> 'purchase_bill' or vo.status <> 'posted' then raise exception 'Link a posted purchase bill'; end if;
    if vo.party_id is distinct from v_party then raise exception 'This bill is of another vendor than the order''s'; end if;
    v_no := coalesce(nullif(btrim(vo.reference), ''), vo.number); v_date := vo.date; v_amt := vo.total;
    -- the same bill twice says so (before the over-the-order check would give a misleading reason)
    if exists (select 1 from fin.po_bill x where x.org_id = p_org and x.voucher_id = v_vch) then raise exception 'This bill is already recorded'; end if;
  else
    if v_vch is not null then raise exception 'These books are not set up: record the bill number and amount'; end if;
    if char_length(v_no) < 1 then raise exception 'Enter the bill number'; end if;
    if v_date is null or v_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Enter the bill date (not in the future)'; end if;
    if v_amt <= 0 or v_amt > 1000000000 then raise exception 'Enter the bill amount'; end if;
  end if;
  v_over := (ops._pur_rules(o.school_id) ->> 'overrun_pct')::numeric;
  select coalesce(sum(fin._po_bill_amount(x.id)), 0) into v_billed from fin.po_bill x where x.po_id = o.id and x.org_id = p_org;
  if v_billed + v_amt > o.total * (1 + v_over / 100) + 0.005 then
    raise exception 'The bills would be more than % percent above the order value (Rs %)', v_over, to_char(o.total, 'FM99,99,99,990.00');
  end if;
  insert into fin.po_bill (org_id, po_id, vendor_id, bill_no, bill_date, amount, voucher_id, note)
  values (p_org, o.id, o.vendor_id, v_no, v_date, v_amt, v_vch, left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 300)) returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'This bill is already recorded';
end $$;

-- books off: mark a bill paid with the payment reference. Books on: the bill follows its voucher (pay it in Payments).
create or replace function fin.po_bill_pay(p_org uuid, p_id bigint, p_reference text, p_paid_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.po_bill;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot mark vendor bills paid'; end if;
  if char_length(btrim(coalesce(p_reference, ''))) < 3 then raise exception 'Enter the payment reference (cheque, UTR or voucher number)'; end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Enter the date it was paid (not in the future)'; end if;
  select * into b from fin.po_bill where id = p_id and org_id = p_org for update;
  if b.id is null then raise exception 'That bill could not be found'; end if;
  if b.voucher_id is not null then raise exception 'This bill is a Finance bill: pay it in Payments and its status follows'; end if;
  if b.status = 'paid' then raise exception 'This bill is already marked paid'; end if;
  update fin.po_bill set status = 'paid', paid_on = p_paid_on, pay_ref = left(btrim(p_reference), 80) where id = b.id;
end $$;

create or replace function fin.po_bill_delete(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot remove vendor bills'; end if;
  delete from fin.po_bill where id = p_id and org_id = p_org and status = 'unpaid';
  if not found then raise exception 'Only an unpaid bill can be removed'; end if;
end $$;

-- what Finance holds against my orders: bills recorded, their value and what is paid (read only; Finance owns the bills)
create or replace function public.pur_bill_status(p_po_ids bigint[])
returns table (po_id bigint, bills integer, billed numeric, paid numeric)
language sql stable security definer set search_path = '' as $$
  select b.po_id, count(*)::int, sum(fin._po_bill_amount(b.id)), sum(case when fin._po_bill_paid(b.id) then fin._po_bill_amount(b.id) else 0 end)
    from fin.po_bill b join ops.pur_po po on po.id = b.po_id
   where app.pur_reader() and po.school_id = public.current_school_id() and b.po_id = any (p_po_ids)
   group by b.po_id;
$$;

revoke all on function fin._po_schools(uuid), fin._po_bill_amount(bigint), fin._po_bill_paid(bigint) from public, anon, authenticated;
grant execute on function fin._po_schools(uuid), fin._po_bill_amount(bigint), fin._po_bill_paid(bigint) to service_role;
revoke all on function public.pur_bill_status(bigint[]) from public, anon;
grant execute on function public.pur_bill_status(bigint[]) to authenticated;
revoke all on function fin.po_books_on(uuid), fin.po_list(uuid), fin.po_bill_list(uuid), fin.po_vendors(uuid), fin.po_vendor_link_save(uuid, bigint, bigint),
  fin.po_bill_save(uuid, jsonb), fin.po_bill_pay(uuid, bigint, text, date), fin.po_bill_delete(uuid, bigint) from public, anon;
grant execute on function fin.po_books_on(uuid), fin.po_list(uuid), fin.po_bill_list(uuid), fin.po_vendors(uuid), fin.po_vendor_link_save(uuid, bigint, bigint),
  fin.po_bill_save(uuid, jsonb), fin.po_bill_pay(uuid, bigint, text, date), fin.po_bill_delete(uuid, bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
