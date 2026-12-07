-- 0850: Store and purchase workflow (build-later #22). Plan and competitor comparison: eternity-plans/store-purchase.md.
--   - Vendors (GSTIN, PAN, contact, categories, active / blacklisted).
--   - Purchase request (indent) by any staff member: lines (an inventory item or free text), quantity, estimated cost, purpose, needed by.
--     Approval chain by amount slabs the institution sets (HoD, registrar / office, finance head, principal, management); a slab's chain is
--     copied onto the request when it is submitted, so changing slabs later never changes a request already in flight.
--   - Quotations: one or more vendor quotes per approved request (a rate per line, GST, terms, an external document link), a comparison,
--     and a choice: the lowest (L1) or another with a reason; fewer quotes than the institution's rule also needs a reason.
--   - Purchase order from the approved request and the chosen quote: numbered per institution and financial year, GST per line,
--     delivery terms; draft, issued, partly received, received, cancelled.
--   - Goods receipt (GRN) against a PO, partial allowed, accepted and rejected quantities with remarks; the accepted quantity is added to the
--     existing inventory (ops.inventory_item / ops.inventory_move: the same trigger that refuses stock below zero).
--   - Store issue to a department or a person with acknowledgement, and returns; low-stock reorder suggestions that make a draft request.
--   - A vendor bill reference with paid / unpaid and a payment reference. NO ledger: accounting is Eternity Finance.
-- Every table has school_id and a restrictive school rule; every write goes through a function below (no direct write grant).
-- Store keeper / purchase officer = the existing access type 'inventory_head' (Stores Officer), the office, or staff of a store unit.
-- scripts/test-0850.sql: the flow end to end, the refusals, who sees what, and that one school never sees another's rows.
-- Undo: drop the tables ops.pur_* and ops.store_*, the functions public.pur_* / app.pur_* / ops._pur_* (nothing else uses them).

-- ---------------------------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------------------------
-- the store keeper / purchase officer: the office, a Stores Officer (access type inventory_head or the Operations grant), staff of a store unit
create or replace function app.is_store_desk() returns boolean
language sql stable security definer set search_path = '' as $$
  select app.my_staff_id() is not null and (
    coalesce(app.is_office(), false)
    or 'inventory_head' = any(app.ops_roles())
    or exists (select 1 from ops.ops_unit_staff s join ops.ops_unit u on u.id = s.unit_id
                where s.staff_id = app.my_staff_id() and s.school_id = public.current_school_id() and u.kind = 'store' and s.unit_role in ('head', 'staff')
                  and s.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (s.ends_on is null or s.ends_on >= (now() at time zone 'Asia/Kolkata')::date)));
$$;
-- who reads vendors, quotes, orders, receipts and bills: the store desk, the office or finance head, the principal, Management
create or replace function app.pur_reader() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_store_desk(), false) or coalesce(app.is_finance(), false) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false);
$$;
-- does the signed-in person hold this approval level (for a request of this department)?
create or replace function app.pur_can_level(p_level text, p_dept bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_level
    when 'dept_head' then p_dept is not null and exists (
      select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
       where p.staff_id = app.my_staff_id() and p.school_id = public.current_school_id() and t.access_type = 'dept_head' and p.department_id = p_dept
         and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date))
    when 'registrar' then coalesce(app.is_office(), false)
    when 'finance_head' then coalesce(app.is_finance(), false)
    when 'head' then coalesce(app.is_head(), false)
    when 'management' then coalesce(app.is_management(), false)
    else false end;
$$;
create or replace function ops._pur_fy(p_day date) returns text
language sql immutable set search_path = '' as $$
  select case when extract(month from p_day) >= 4 then extract(year from p_day)::int || '-' || right((extract(year from p_day)::int + 1)::text, 2)
              else (extract(year from p_day)::int - 1) || '-' || right(extract(year from p_day)::int::text, 2) end;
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
  chain text[] not null check (cardinality(chain) between 1 and 5 and chain <@ array['dept_head', 'registrar', 'finance_head', 'head', 'management']),
  created_at timestamptz not null default now()
);
create unique index if not exists pur_slab_upto on ops.pur_slab (school_id, coalesce(up_to, -1));

create table if not exists ops.pur_setting (
  school_id bigint primary key references public.school(id) on delete cascade,
  quote_above numeric(14,2) not null default 25000 check (quote_above >= 0),
  quote_min integer not null default 3 check (quote_min between 1 and 10),
  overrun_pct numeric(5,2) not null default 10 check (overrun_pct between 0 and 100),
  updated_at timestamptz not null default now()
);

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
create index if not exists pur_request_status on ops.pur_request (school_id, status, created_at desc);
create index if not exists pur_request_by on ops.pur_request (requested_by);
create index if not exists pur_request_dept on ops.pur_request (department_id);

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
  level text not null check (level in ('dept_head', 'registrar', 'finance_head', 'head', 'management')),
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

-- vendor bill reference and whether it is paid: no ledger, no vouchers (that is Eternity Finance)
create table if not exists ops.pur_bill (
  id bigint generated always as identity primary key,
  school_id bigint not null references public.school(id) on delete cascade,
  po_id bigint not null references ops.pur_po(id) on delete restrict,
  vendor_id bigint not null references ops.pur_vendor(id) on delete restrict,
  bill_no text not null check (char_length(btrim(bill_no)) between 1 and 60),
  bill_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'unpaid' check (status in ('unpaid', 'paid')),
  paid_on date,
  pay_ref text check (pay_ref is null or char_length(pay_ref) <= 80),
  note text check (note is null or char_length(note) <= 300),
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now(),
  check (status <> 'paid' or (paid_on is not null and pay_ref is not null))
);
create unique index if not exists pur_bill_no on ops.pur_bill (school_id, vendor_id, lower(btrim(bill_no)));
create index if not exists pur_bill_po on ops.pur_bill (po_id);
create index if not exists pur_bill_vendor on ops.pur_bill (vendor_id);
create index if not exists pur_bill_by on ops.pur_bill (created_by);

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
-- a request is seen by the person who raised it, by whoever holds one of its approval levels, and by the readers; its lines and steps follow it.
-- (a definer function, so the rules of the tables do not call each other)
create or replace function app.pur_sees_request(p_id bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from ops.pur_request r
                  where r.id = p_id and r.school_id = public.current_school_id()
                    and (coalesce(app.pur_reader(), false) or r.requested_by = app.my_staff_id()
                         or exists (select 1 from ops.pur_step s where s.request_id = r.id and coalesce(app.pur_can_level(s.level, r.department_id), false))));
$$;
revoke all on function app.is_store_desk(), app.pur_reader(), app.pur_can_level(text, bigint), app.pur_sees_request(bigint), ops._pur_fy(date) from public, anon;
grant execute on function app.is_store_desk(), app.pur_reader(), app.pur_can_level(text, bigint), app.pur_sees_request(bigint), ops._pur_fy(date) to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['pur_vendor', 'pur_slab', 'pur_setting', 'pur_counter', 'pur_request', 'pur_request_line', 'pur_step', 'pur_quote', 'pur_quote_line',
                           'pur_po', 'pur_po_line', 'pur_grn', 'pur_grn_line', 'pur_bill', 'store_issue', 'store_return'] loop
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
  foreach t in array array['pur_vendor', 'pur_quote', 'pur_quote_line', 'pur_po', 'pur_po_line', 'pur_grn', 'pur_grn_line', 'pur_bill'] loop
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
                                 ('pur_quote', 'Vendor quotation'), ('pur_po', 'Purchase order'), ('pur_grn', 'Goods receipt'), ('pur_bill', 'Vendor bill'),
                                 ('store_issue', 'Store issue')) x(tbl, words) loop
    execute format('drop trigger if exists trg_log_change on ops.%I', r.tbl);
    execute format('create trigger trg_log_change after insert or update or delete on ops.%I for each row execute function public.log_change(%L)', r.tbl, r.words);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Numbering: PR/2026-27/0001, PO/..., GRN/..., ISS/... per institution and financial year (April to March)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function ops._pur_next(p_kind text, p_day date default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_fy text := ops._pur_fy(coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date)); n integer;
begin
  insert into ops.pur_counter as c (school_id, kind, fy, last) values (v_school, p_kind, v_fy, 1)
  on conflict (school_id, kind, fy) do update set last = c.last + 1 returning last into n;
  return upper(p_kind) || '/' || v_fy || '/' || lpad(n::text, 4, '0');
end $$;
revoke all on function ops._pur_next(text, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Vendors, slabs, rules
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

-- p: [{up_to, chain:[...]}]; replaces all slabs. The last slab has no limit. Chains run in the order given.
create or replace function public.pur_slabs_save(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); x jsonb; v_prev numeric := 0; v_n int; v_up numeric; v_chain text[]; v_i int := 0;
begin
  if v_school is null or not coalesce(app.owns_settings(), false) then raise exception 'Only the head of the institution or Management sets the approval slabs'; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 8 then raise exception 'Up to 8 slabs'; end if;
  v_n := jsonb_array_length(p);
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
exception when check_violation then raise exception 'Check the slabs: approvers are HoD, registrar, finance head, principal or management, each once';
end $$;

create or replace function public.pur_setting_save(p_quote_above numeric, p_quote_min integer, p_overrun numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.owns_settings(), false) then raise exception 'Only the head of the institution or Management sets the purchase rules'; end if;
  if p_quote_above is null or p_quote_above < 0 or p_quote_min is null or p_quote_min not between 1 and 10 or p_overrun is null or p_overrun not between 0 and 100 then
    raise exception 'Check the amounts';
  end if;
  insert into ops.pur_setting (school_id, quote_above, quote_min, overrun_pct) values (public.current_school_id(), p_quote_above, p_quote_min, p_overrun)
  on conflict (school_id) do update set quote_above = excluded.quote_above, quote_min = excluded.quote_min, overrun_pct = excluded.overrun_pct, updated_at = now();
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Purchase request and approval
-- ---------------------------------------------------------------------------------------------------------------------
-- p: {id?, department_id?, dept_name?, purpose, needed_by?, lines:[{item_id?, description?, unit?, qty, est_rate, category?}]}; a draft of the signed-in staff member
create or replace function public.pur_request_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); v_id bigint := nullif(p ->> 'id', '')::bigint;
  v_dept bigint := nullif(p ->> 'department_id', '')::bigint; v_dname text := left(btrim(coalesce(p ->> 'dept_name', '')), 80);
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
  if char_length(v_dname) < 1 then raise exception 'Say which department or section it is for'; end if;
  if v_id is not null then
    select * into o from ops.pur_request where id = v_id and school_id = v_school for update;
    if o.id is null or o.requested_by <> v_me then raise exception 'That request could not be found'; end if;
    if o.status <> 'draft' then raise exception 'Only a draft can be changed'; end if;
    delete from ops.pur_request_line where request_id = v_id;
  else
    insert into ops.pur_request (school_id, department_id, dept_name, purpose, needed_by, requested_by) values (v_school, v_dept, v_dname, v_purpose, v_need, v_me) returning id into v_id;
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
    end if;
    v_desc := left(btrim(coalesce(nullif(btrim(coalesce(x ->> 'description', '')), ''), v_item.name, '')), 120);
    if char_length(v_desc) < 1 then raise exception 'Item %: say what is needed', i; end if;
    v_unit := left(btrim(coalesce(nullif(btrim(coalesce(x ->> 'unit', '')), ''), v_item.unit, 'piece')), 20);
    v_cat := left(nullif(btrim(coalesce(nullif(btrim(coalesce(x ->> 'category', '')), ''), v_item.category, '')), ''), 40);
    insert into ops.pur_request_line (school_id, request_id, line_no, item_id, description, category, unit, qty, est_rate, est_amount)
    values (v_school, v_id, i, v_item.id, v_desc, v_cat, v_unit, round(v_qty, 2), round(v_rate, 2), round(v_qty * v_rate, 2));
    v_total := v_total + round(v_qty * v_rate, 2);
  end loop;
  update ops.pur_request set department_id = v_dept, dept_name = v_dname, purpose = v_purpose, needed_by = v_need, est_total = v_total where id = v_id;
  return v_id;
end $$;

create or replace function public.pur_request_submit(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); r ops.pur_request; v_chain text[]; l text; v_seq int := 0; v_skip text; v_pending int := 0;
begin
  select * into r from ops.pur_request where id = p_id and school_id = v_school for update;
  if r.id is null or r.requested_by <> v_me then raise exception 'That request could not be found'; end if;
  if r.status <> 'draft' then raise exception 'This request has already been sent'; end if;
  if not exists (select 1 from ops.pur_request_line where request_id = r.id) then raise exception 'Add at least one item'; end if;
  select s.chain into v_chain from ops.pur_slab s where s.school_id = v_school and (s.up_to is null or r.est_total <= s.up_to) order by s.up_to nulls last limit 1;
  v_chain := coalesce(v_chain, array['head']);
  foreach l in array v_chain loop
    v_seq := v_seq + 1; v_skip := null;
    if l = 'dept_head' and not exists (
         select 1 from public.staff_position p join public.position_title t on t.id = p.title_id
          where p.school_id = v_school and t.access_type = 'dept_head' and p.department_id = r.department_id and r.department_id is not null and p.staff_id <> v_me
            and p.starts_on <= (now() at time zone 'Asia/Kolkata')::date and (p.ends_on is null or p.ends_on >= (now() at time zone 'Asia/Kolkata')::date)) then
      v_skip := 'No head of department for this department';
    elsif l = 'management' and not coalesce(app.has_management(), false) then
      v_skip := 'The institution has no Management person';
    elsif coalesce(app.pur_can_level(l, r.department_id), false) then
      v_skip := 'Raised by a person who holds this level';
    end if;
    insert into ops.pur_step (school_id, request_id, seq, level, status, note) values (v_school, r.id, v_seq, l, case when v_skip is null then 'pending' else 'skipped' end, v_skip);
    if v_skip is null then v_pending := v_pending + 1; end if;
  end loop;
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
  if not coalesce(app.pur_can_level(s.level, r.department_id), false) then raise exception 'This step is for the %, not for you',
    case s.level when 'dept_head' then 'head of department' when 'registrar' then 'registrar or office' when 'finance_head' then 'finance head' when 'head' then 'principal' else 'management' end; end if;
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
  if r.id is null or r.requested_by is distinct from app.my_staff_id() then raise exception 'That request could not be found'; end if;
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
  select * into q from ops.pur_quote where id = p_quote and request_id = r.id;
  if q.id is null then raise exception 'That quotation could not be found'; end if;
  if not exists (select 1 from ops.pur_vendor v where v.id = q.vendor_id and v.status = 'active') then raise exception 'This vendor is not active'; end if;
  select coalesce((select quote_above from ops.pur_setting where school_id = v_school), 25000), coalesce((select quote_min from ops.pur_setting where school_id = v_school), 3) into v_above, v_min;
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
  if r.chosen_quote_id is null then raise exception 'Choose a quotation first'; end if;
  select * into q from ops.pur_quote where id = r.chosen_quote_id;
  if not exists (select 1 from ops.pur_vendor v where v.id = q.vendor_id and v.status = 'active') then raise exception 'The chosen vendor is no longer active'; end if;
  if v_deliv is not null and v_deliv < (now() at time zone 'Asia/Kolkata')::date then raise exception 'The delivery date is in the past'; end if;
  select coalesce((select overrun_pct from ops.pur_setting where school_id = v_school), 10) into v_over;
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
  if o.id is null then raise exception 'That order could not be found'; end if;
  if o.status not in ('draft', 'issued') or exists (select 1 from ops.pur_grn g where g.po_id = o.id) then raise exception 'Goods have been received against this order: close it short instead'; end if;
  if exists (select 1 from ops.pur_bill b where b.po_id = o.id) then raise exception 'A bill is recorded against this order'; end if;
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
  v_no text; v_vendor text; v_n int := 0; v_day date := coalesce(nullif(p ->> 'received_on', '')::date, (now() at time zone 'Asia/Kolkata')::date); v_new text; v_it ops.inventory_item;
begin
  if v_school is null or not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk receives goods'; end if;
  select * into o from ops.pur_po where id = nullif(p ->> 'po_id', '')::bigint and school_id = v_school for update;
  if o.id is null then raise exception 'That order could not be found'; end if;
  if o.status not in ('issued', 'partly_received') then raise exception 'Goods are received against an issued order (this one is %)', replace(o.status, '_', ' '); end if;
  if v_day > (now() at time zone 'Asia/Kolkata')::date then raise exception 'The receipt date is in the future'; end if;
  if jsonb_typeof(p -> 'lines') <> 'array' or jsonb_array_length(p -> 'lines') = 0 then raise exception 'Enter what was received'; end if;
  select name into v_vendor from ops.pur_vendor where id = o.vendor_id;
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
        select id into v_item from ops.inventory_item where school_id = v_school and lower(name) = lower(v_new) order by id limit 1;
        if v_item is null then
          insert into ops.inventory_item (school_id, name, category, unit) values (v_school, v_new, pl.category, left(pl.unit, 20)) returning id into v_item;
        end if;
      end if;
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
-- Vendor bill reference and payment status (no ledger)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.pur_bill_save(p jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_id bigint := nullif(p ->> 'id', '')::bigint; o ops.pur_po; b ops.pur_bill; v_amt numeric := round(coalesce(nullif(p ->> 'amount', '')::numeric, 0), 2);
  v_date date := nullif(p ->> 'bill_date', '')::date; v_no text := btrim(coalesce(p ->> 'bill_no', ''));
begin
  if v_school is null or not (coalesce(app.is_store_desk(), false) or coalesce(app.is_finance(), false)) then raise exception 'Only the store desk or finance records vendor bills'; end if;
  if char_length(v_no) < 1 then raise exception 'Enter the bill number'; end if;
  if v_date is null or v_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Enter the bill date (not in the future)'; end if;
  if v_amt <= 0 or v_amt > 1000000000 then raise exception 'Enter the bill amount'; end if;
  if v_id is null then
    select * into o from ops.pur_po where id = nullif(p ->> 'po_id', '')::bigint and school_id = v_school;
    if o.id is null or o.status in ('draft', 'cancelled') then raise exception 'A bill is recorded against an issued order'; end if;
    insert into ops.pur_bill (school_id, po_id, vendor_id, bill_no, bill_date, amount, note, created_by)
    values (v_school, o.id, o.vendor_id, v_no, v_date, v_amt, left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 300), app.my_staff_id()) returning id into v_id;
  else
    select * into b from ops.pur_bill where id = v_id and school_id = v_school for update;
    if b.id is null then raise exception 'That bill could not be found'; end if;
    if b.status = 'paid' then raise exception 'A paid bill cannot be changed'; end if;
    update ops.pur_bill set bill_no = v_no, bill_date = v_date, amount = v_amt, note = left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 300) where id = v_id;
  end if;
  return v_id;
exception when unique_violation then raise exception 'This vendor''s bill number is already recorded';
end $$;

create or replace function public.pur_bill_pay(p_id bigint, p_reference text, p_paid_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare b ops.pur_bill;
begin
  if not coalesce(app.is_finance(), false) then raise exception 'Only the office or the finance head marks a bill paid'; end if;
  if char_length(btrim(coalesce(p_reference, ''))) < 3 then raise exception 'Enter the payment reference (cheque, UTR or voucher number)'; end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Kolkata')::date then raise exception 'Enter the date it was paid (not in the future)'; end if;
  select * into b from ops.pur_bill where id = p_id and school_id = public.current_school_id() for update;
  if b.id is null then raise exception 'That bill could not be found'; end if;
  if b.status = 'paid' then raise exception 'This bill is already marked paid'; end if;
  update ops.pur_bill set status = 'paid', paid_on = p_paid_on, pay_ref = left(btrim(p_reference), 80) where id = b.id;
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
  if not (coalesce(app.is_office(), false) or coalesce(app.has_access('inventory_head'), false) or app.ops_in_unit(it.store_unit_id, 'staff')) then raise exception 'You do not work at the store that holds this item'; end if;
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
create or replace function public.pur_reorder_list()
returns table (item_id bigint, name text, unit text, category text, stock numeric, min_stock numeric, reorder_qty numeric, on_order numeric, suggested numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk sees reorder suggestions'; end if;
  return query
  select i.id, i.name, i.unit, i.category, i.stock, i.min_stock, i.reorder_qty, o.qty,
         greatest(coalesce(nullif(i.reorder_qty, 0), i.min_stock * 2 - i.stock) - o.qty, 0)::numeric
    from ops.inventory_item i
    cross join lateral (
      select coalesce((select sum(l.qty - l.received_qty) from ops.pur_po_line l join ops.pur_po po on po.id = l.po_id
                        where l.item_id = i.id and po.status in ('draft', 'issued', 'partly_received')), 0)
           + coalesce((select sum(l.qty) from ops.pur_request_line l join ops.pur_request r on r.id = l.request_id
                        where l.item_id = i.id and r.status in ('draft', 'pending', 'approved')), 0) as qty) o
   where i.school_id = public.current_school_id() and i.active and i.min_stock > 0 and i.stock <= i.min_stock
   order by i.name;
end $$;

create or replace function public.pur_reorder_draft(p_items bigint[])
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_me bigint := app.my_staff_id(); v_id bigint; v_n int := 0; v_total numeric := 0; x record;
begin
  if not coalesce(app.is_store_desk(), false) then raise exception 'Only the store desk makes reorder requests'; end if;
  if p_items is null or cardinality(p_items) = 0 or cardinality(p_items) > 60 then raise exception 'Choose the items to reorder (up to 60)'; end if;
  insert into ops.pur_request (school_id, dept_name, purpose, requested_by, reorder) values (v_school, 'Store', 'Reorder: stock at or below the reorder level', v_me, true) returning id into v_id;
  for x in select * from public.pur_reorder_list() r where r.item_id = any(p_items) and r.suggested > 0 loop
    v_n := v_n + 1;
    insert into ops.pur_request_line (school_id, request_id, line_no, item_id, description, category, unit, qty, est_rate, est_amount)
    values (v_school, v_id, v_n, x.item_id, left(x.name, 120), x.category, x.unit, x.suggested, 0, 0);
  end loop;
  if v_n = 0 then raise exception 'Nothing to reorder: these items are already on order'; end if;
  update ops.pur_request set est_total = v_total where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- For the screens: what I may do here, and the requests waiting for my decision (the next step is mine)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.pur_my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('staff', app.my_staff_id() is not null, 'desk', coalesce(app.is_store_desk(), false), 'reader', coalesce(app.pur_reader(), false),
                            'finance', coalesce(app.is_finance(), false), 'settings', coalesce(app.owns_settings(), false));
$$;
create or replace function public.pur_my_queue() returns setof bigint
language sql stable security definer set search_path = '' as $$
  select r.id from ops.pur_request r
   where r.school_id = public.current_school_id() and r.status = 'pending' and r.requested_by is distinct from app.my_staff_id()
     and exists (select 1 from ops.pur_step s
                  where s.request_id = r.id and s.status = 'pending'
                    and s.seq = (select min(x.seq) from ops.pur_step x where x.request_id = r.id and x.status = 'pending')
                    and coalesce(app.pur_can_level(s.level, r.department_id), false));
$$;

-- the stock list for the request form: every staff member picks what they need by name; stock figures only for the store desk and readers
create or replace function public.pur_item_list()
returns table (id bigint, name text, unit text, category text, stock numeric, min_stock numeric, reorder_qty numeric)
language sql stable security definer set search_path = '' as $$
  select i.id, i.name, i.unit, i.category,
         case when app.pur_reader() then i.stock end, case when app.pur_reader() then i.min_stock end, case when app.pur_reader() then i.reorder_qty end
    from ops.inventory_item i
   where app.my_staff_id() is not null and i.school_id = public.current_school_id() and i.active
   order by i.name limit 2000;
$$;

revoke all on function public.pur_my_access(), public.pur_my_queue(), public.pur_item_list() from public, anon;
grant execute on function public.pur_my_access(), public.pur_my_queue(), public.pur_item_list() to authenticated;

revoke all on function public.pur_vendor_save(jsonb), public.pur_vendor_status(bigint, text, text), public.pur_slabs_save(jsonb), public.pur_setting_save(numeric, integer, numeric),
  public.pur_request_save(jsonb), public.pur_request_submit(bigint), public.pur_request_decide(bigint, text, text), public.pur_request_cancel(bigint, text),
  public.pur_quote_save(jsonb), public.pur_quote_delete(bigint), public.pur_quote_choose(bigint, bigint, text), public.pur_po_create(jsonb), public.pur_po_issue(bigint),
  public.pur_po_cancel(bigint, text), public.pur_po_close_short(bigint, text), public.pur_grn_create(jsonb), public.pur_bill_save(jsonb), public.pur_bill_pay(bigint, text, date),
  public.pur_issue_create(jsonb), public.pur_issue_ack(bigint, text), public.pur_issue_return(bigint, numeric, text, text), public.pur_reorder_list(), public.pur_reorder_draft(bigint[])
  from public, anon;
grant execute on function public.pur_vendor_save(jsonb), public.pur_vendor_status(bigint, text, text), public.pur_slabs_save(jsonb), public.pur_setting_save(numeric, integer, numeric),
  public.pur_request_save(jsonb), public.pur_request_submit(bigint), public.pur_request_decide(bigint, text, text), public.pur_request_cancel(bigint, text),
  public.pur_quote_save(jsonb), public.pur_quote_delete(bigint), public.pur_quote_choose(bigint, bigint, text), public.pur_po_create(jsonb), public.pur_po_issue(bigint),
  public.pur_po_cancel(bigint, text), public.pur_po_close_short(bigint, text), public.pur_grn_create(jsonb), public.pur_bill_save(jsonb), public.pur_bill_pay(bigint, text, date),
  public.pur_issue_create(jsonb), public.pur_issue_ack(bigint, text), public.pur_issue_return(bigint, numeric, text, text), public.pur_reorder_list(), public.pur_reorder_draft(bigint[])
  to authenticated;

notify pgrst, 'reload schema';
