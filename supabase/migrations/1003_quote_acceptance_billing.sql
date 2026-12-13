-- =============================================================================
-- 1003 Quote acceptance and billing (company console). Spec: eternity-plans/pricing-calculator.md section 5 + owner additions
-- (13 Dec 2026: cheque / DD / transfer, go-live before the money clears, latest allowed cheque date, money pending).
--
--   send        sales.quote_link      a secure link per sent quote, for the quote's contact email(s); expires at valid_until
--   prove       sales.quote_code / quote_proof   the contact proves the email (a one-time code, or Google) before seeing anything
--   respond     sales.quote_response  viewed / accepted / changes asked / declined: email, typed name and designation, IP, device
--   bill        billing.customer      one per accepted quote: billing details, go-live, latest allowed cheque/DD date, restriction
--               billing.invoice       GST tax invoice (proforma until our GSTIN and state are set), CT/2026-27/0001 series
--               billing.payment       online (Razorpay with our keys; the built-in test gateway in the demo), cheque, DD, transfer;
--                                     partial, with TDS; cheque/DD received -> deposited -> cleared / bounced; receipt on clearance
--               billing.po            purchase orders with payment terms
--   go-live     core.billing_golive   creates the school / college / university and campuses, plan, web address, main admin invite
-- New permissions in the 1001 matrix: money.view, money.manage (Owner, Admin, Billing), golive (Owner, Admin, Onboarding).
-- Everything is reached only by the console server (service role) through core.sales_* / core.billing_* functions, which check
-- the console person; the customer's own calls carry the link token and the proof secret instead.
-- Self-test: scripts/test-1003.sql. Idempotent.
-- =============================================================================
begin;

create schema if not exists billing;
revoke all on schema billing from public, anon, authenticated;
grant usage on schema billing to service_role;

-- ------------------------------------------------------------ permissions (1001 matrix)
insert into console.role_perm (role, perm) values
  ('owner', 'money.view'), ('owner', 'money.manage'), ('owner', 'golive'),
  ('admin', 'money.view'), ('admin', 'money.manage'), ('admin', 'golive'),
  ('billing', 'money.view'), ('billing', 'money.manage'),
  ('onboarding', 'golive')
on conflict do nothing;

-- ------------------------------------------------------------ quote: new statuses and the link
alter table sales.quote drop constraint if exists quote_status_check;
alter table sales.quote add constraint quote_status_check
  check (status in ('draft', 'awaiting_approval', 'sent', 'viewed', 'changes_requested', 'accepted', 'declined', 'expired', 'lost'));
alter table sales.quote add column if not exists golive_on text[] not null default array['online', 'instrument', 'transfer', 'po'];
alter table sales.quote add column if not exists responded_at timestamptz;

create table if not exists sales.quote_link (
  id          bigint generated always as identity primary key,
  quote_id    bigint not null references sales.quote(id) on delete cascade,
  token       text not null unique check (token ~ '^[a-f0-9]{48}$'),
  emails      text[] not null check (cardinality(emails) between 1 and 5),
  expires_at  timestamptz not null,
  status      text not null default 'active' check (status in ('active', 'revoked', 'replaced')),
  created_by  text not null,
  created_at  timestamptz not null default now(),
  views       integer not null default 0,
  last_view_at timestamptz
);
create index if not exists quote_link_quote on sales.quote_link (quote_id);

create table if not exists sales.quote_code (
  id         bigint generated always as identity primary key,
  link_id    bigint not null references sales.quote_link(id) on delete cascade,
  email      text not null,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   integer not null default 0,
  used_at    timestamptz,
  ip         text,
  created_at timestamptz not null default now()
);
create index if not exists quote_code_link on sales.quote_code (link_id, created_at desc);

create table if not exists sales.quote_proof (
  id          bigint generated always as identity primary key,
  link_id     bigint not null references sales.quote_link(id) on delete cascade,
  email       text not null,
  method      text not null check (method in ('code', 'google', 'microsoft')),
  secret_hash text not null unique,
  ip          text,
  user_agent  text,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);
create index if not exists quote_proof_link on sales.quote_proof (link_id);

create table if not exists sales.quote_response (
  id          bigint generated always as identity primary key,
  quote_id    bigint not null references sales.quote(id) on delete cascade,
  link_id     bigint references sales.quote_link(id) on delete set null,
  kind        text not null check (kind in ('sent', 'viewed', 'accepted', 'changes', 'declined', 'revoked')),
  email       text,
  name        text,
  designation text,
  note        text check (note is null or char_length(note) <= 4000),
  terms_hash  text,
  ip          text,
  user_agent  text,
  by_staff    text,                -- a console person recorded it (an acceptance signed on paper, a sent link)
  at          timestamptz not null default now()
);
create index if not exists quote_response_quote on sales.quote_response (quote_id, at);

-- ------------------------------------------------------------ billing tables
create table if not exists billing.setting (
  key        text primary key,
  value      jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into billing.setting (key, value, updated_by) values
  ('company', jsonb_build_object('legal_name', 'Anantya Overseas', 'trade_name', 'CampusTwin', 'sac', '998315', 'payment_days', 15, 'restrict_after_days', 15), 'migration 1003'),
  ('quote_terms', to_jsonb(
    'DRAFT TERMS (to be replaced by the owner after legal review).' || chr(10) ||
    '1. The subscription covers the products, students and years in this quote. SMS and WhatsApp credits are not included.' || chr(10) ||
    '2. GST is charged as shown. Prices are in Indian rupees.' || chr(10) ||
    '3. Payment is due as set out on the invoice. A cheque or demand draft must be dated on or before the latest date we agree with you.' || chr(10) ||
    '4. If payment is overdue or a cheque is returned, access may become read-only until it is settled. Your data is never deleted for non-payment.' || chr(10) ||
    '5. Your data remains yours. On request we provide a full export.'::text), 'migration 1003')
on conflict (key) do nothing;

create table if not exists billing.gst_state (code text primary key, name text not null, name_key text not null unique);
insert into billing.gst_state (code, name, name_key)
select c, n, regexp_replace(lower(n), '[^a-z]', '', 'g') from (values
  ('01', 'Jammu and Kashmir'), ('02', 'Himachal Pradesh'), ('03', 'Punjab'), ('04', 'Chandigarh'), ('05', 'Uttarakhand'), ('06', 'Haryana'),
  ('07', 'Delhi'), ('08', 'Rajasthan'), ('09', 'Uttar Pradesh'), ('10', 'Bihar'), ('11', 'Sikkim'), ('12', 'Arunachal Pradesh'), ('13', 'Nagaland'),
  ('14', 'Manipur'), ('15', 'Mizoram'), ('16', 'Tripura'), ('17', 'Meghalaya'), ('18', 'Assam'), ('19', 'West Bengal'), ('20', 'Jharkhand'),
  ('21', 'Odisha'), ('22', 'Chhattisgarh'), ('23', 'Madhya Pradesh'), ('24', 'Gujarat'), ('26', 'Dadra and Nagar Haveli and Daman and Diu'),
  ('27', 'Maharashtra'), ('29', 'Karnataka'), ('30', 'Goa'), ('31', 'Lakshadweep'), ('32', 'Kerala'), ('33', 'Tamil Nadu'), ('34', 'Puducherry'),
  ('35', 'Andaman and Nicobar Islands'), ('36', 'Telangana'), ('37', 'Andhra Pradesh'), ('38', 'Ladakh')) s(c, n)
on conflict (code) do nothing;

create table if not exists billing.counter (series text not null, fy text not null, n integer not null, primary key (series, fy));

create table if not exists billing.customer (
  id                     bigint generated always as identity primary key,
  lead_id                bigint not null references sales.lead(id),
  quote_id               bigint not null unique references sales.quote(id),
  name                   text not null,
  legal_name             text,
  gstin                  text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  address                text,
  state                  text,
  state_code             text references billing.gst_state(code),
  billing_email          text,
  contact_name           text,
  contact_designation    text,
  inst_type              text not null check (inst_type in ('school', 'college', 'university')),
  latest_instrument_date date,
  latest_set_by          text,
  latest_set_at          timestamptz,
  live_at                timestamptz,
  live_by                text,
  live_override          text,
  school_id              bigint,
  university_id          bigint,
  account_id             uuid,
  web_address            text,
  plan_code              text,
  main_admin_email       text,
  restricted             boolean not null default false,
  restricted_at          timestamptz,
  restricted_by          text,
  restricted_reason      text,
  created_at             timestamptz not null default now()
);

create table if not exists billing.invoice (
  id              bigint generated always as identity primary key,
  customer_id     bigint not null references billing.customer(id),
  quote_id        bigint not null references sales.quote(id),
  kind            text not null check (kind in ('proforma', 'tax')),
  number          text not null unique,
  proforma_number text,
  issue_date      date not null default current_date,
  due_date        date not null,
  lines           jsonb not null,
  taxable         numeric(16, 2) not null,
  gst_pct         numeric(5, 2) not null,
  intra           boolean,                -- null: a state is not known yet (proforma)
  cgst            numeric(16, 2) not null default 0,
  sgst            numeric(16, 2) not null default 0,
  igst            numeric(16, 2) not null default 0,
  gst             numeric(16, 2) not null,
  total           numeric(16, 2) not null,
  charges         numeric(16, 2) not null default 0,     -- bounce charges added later
  place_of_supply text,
  status          text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  company         jsonb not null,
  buyer           jsonb not null,
  po_number       text,
  created_by      text not null,
  created_at      timestamptz not null default now(),
  finalised_at    timestamptz,
  finalised_by    text
);
create index if not exists invoice_customer on billing.invoice (customer_id);

create table if not exists billing.payment (
  id                  bigint generated always as identity primary key,
  invoice_id          bigint not null references billing.invoice(id),
  method              text not null check (method in ('online', 'test', 'cheque', 'dd', 'transfer')),
  amount              numeric(16, 2) not null check (amount > 0),
  tds                 numeric(16, 2) not null default 0 check (tds >= 0),
  status              text not null check (status in ('received', 'deposited', 'cleared', 'bounced', 'submitted', 'rejected')),
  instrument_no       text,
  bank                text,
  instrument_date     date,
  received_by         text,
  received_on         date,
  deposit_date        date,
  cleared_on          date,
  bounced_on          date,
  bounce_reason       text,
  bounce_charge       numeric(16, 2),
  replaces_payment_id bigint references billing.payment(id),
  utr                 text,
  transfer_date       date,
  proof_key           text check (proof_key is null or proof_key ~ '^console/billing/[A-Za-z0-9._-]{1,120}$'),
  provider            text,
  provider_order_id   text,
  provider_payment_id text unique,
  receipt_no          text unique,
  receipt_at          timestamptz,
  note                text,
  recorded_by         text not null,
  recorded_at         timestamptz not null default now(),
  decided_by          text,
  decided_at          timestamptz
);
create index if not exists payment_invoice on billing.payment (invoice_id);

create table if not exists billing.po (
  id          bigint generated always as identity primary key,
  invoice_id  bigint not null references billing.invoice(id),
  po_number   text not null,
  po_date     date not null,
  amount      numeric(16, 2) not null check (amount > 0),
  file_key    text check (file_key is null or file_key ~ '^console/billing/[A-Za-z0-9._-]{1,120}$'),
  terms_days  integer not null check (terms_days between 0 and 365),
  due_date    date not null,
  status      text not null default 'received' check (status in ('received', 'accepted', 'rejected')),
  note        text,
  recorded_by text not null,
  recorded_at timestamptz not null default now(),
  decided_by  text,
  decided_at  timestamptz
);
create index if not exists po_invoice on billing.po (invoice_id);

create table if not exists billing.online_order (
  public_id           text primary key check (public_id ~ '^[a-f0-9]{24}$'),
  invoice_id          bigint not null references billing.invoice(id),
  link_id             bigint references sales.quote_link(id),
  amount              numeric(16, 2) not null check (amount > 0),
  provider            text not null check (provider in ('razorpay', 'test')),
  provider_order_id   text,
  status              text not null default 'created' check (status in ('created', 'paid', 'failed')),
  payment_id          bigint references billing.payment(id),
  fail_reason         text,
  email               text,
  created_at          timestamptz not null default now()
);

create table if not exists billing.reminder (
  id          bigint generated always as identity primary key,
  customer_id bigint not null references billing.customer(id),
  ref         text not null,         -- what the reminder was about: inv:<id>, pay:<id>, po:<id>
  note        text,
  by_email    text not null,
  at          timestamptz not null default now()
);
create index if not exists reminder_customer on billing.reminder (customer_id, at desc);

do $$ declare t text; begin
  foreach t in array array['quote_link', 'quote_code', 'quote_proof', 'quote_response'] loop
    execute format('alter table sales.%I enable row level security', t);
    execute format('revoke all on sales.%I from public, anon, authenticated', t);
    execute format('grant all on sales.%I to service_role', t);
  end loop;
  foreach t in array array['setting', 'gst_state', 'counter', 'customer', 'invoice', 'payment', 'po', 'online_order', 'reminder'] loop
    execute format('alter table billing.%I enable row level security', t);
    execute format('revoke all on billing.%I from public, anon, authenticated', t);
    execute format('grant all on billing.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema sales to service_role;
grant usage, select on all sequences in schema billing to service_role;

-- ------------------------------------------------------------ helpers
create or replace function billing._fy(d date) returns text language sql immutable set search_path = '' as $$
  select case when extract(month from d) >= 4 then extract(year from d)::int else extract(year from d)::int - 1 end || '-'
      || lpad(((case when extract(month from d) >= 4 then extract(year from d)::int else extract(year from d)::int - 1 end + 1) % 100)::text, 2, '0')
$$;

-- CT/2026-27/0001 (tax invoice), PI/... (proforma), RC/... (receipt): one consecutive series per financial year
create or replace function billing._next(p_series text, d date) returns text language plpgsql security definer set search_path = '' as $$
declare v_fy text := billing._fy(d); v_n int;
begin
  insert into billing.counter (series, fy, n) values (p_series, v_fy, 1)
  on conflict (series, fy) do update set n = billing.counter.n + 1 returning n into v_n;
  return p_series || '/' || v_fy || '/' || lpad(v_n::text, 4, '0');
end $$;

create or replace function billing._state_code(p text) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.code from billing.gst_state s where s.code = btrim(coalesce(p, ''))),
    (select s.code from billing.gst_state s where s.name_key = case regexp_replace(lower(coalesce(p, '')), '[^a-z]', '', 'g')
        when 'orissa' then 'odisha' when 'pondicherry' then 'puducherry' when 'nctofdelhi' then 'delhi' when 'newdelhi' then 'delhi'
        when 'jk' then 'jammuandkashmir' when 'uttaranchal' then 'uttarakhand' when 'andamanandnicobar' then 'andamanandnicobarislands'
        else regexp_replace(lower(coalesce(p, '')), '[^a-z]', '', 'g') end))
$$;

create or replace function billing._company() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select value from billing.setting where key = 'company'), '{}'::jsonb)
$$;
-- a tax invoice needs our GSTIN and our state; until both are set, invoices are proforma
create or replace function billing._company_ready() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(billing._company()->>'gstin', '') ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' and billing._state_code(billing._company()->>'state_code') is not null
$$;

-- what is paid, waiting to clear and still owed on an invoice
create or replace function billing._money(p_inv bigint) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('total', i.total, 'charges', i.charges, 'cleared', x.cleared, 'pending', x.pending,
    'due', i.total + i.charges - x.cleared, 'outstanding', greatest(0, i.total + i.charges - x.cleared - x.pending))
    from billing.invoice i,
         lateral (select coalesce(sum(p.amount + p.tds) filter (where p.status = 'cleared'), 0) cleared,
                         coalesce(sum(p.amount + p.tds) filter (where p.status in ('received', 'deposited', 'submitted')), 0) pending
                    from billing.payment p where p.invoice_id = i.id) x
   where i.id = p_inv
$$;

create or replace function billing._refresh(p_inv bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  update billing.invoice i set status = case when (billing._money(i.id)->>'due')::numeric <= 0 then 'paid' else 'open' end
   where i.id = p_inv and i.status <> 'cancelled';
end $$;

create or replace function billing._log(p_by text, p_action text, p_target text, p_detail jsonb default null) returns void
language sql security definer set search_path = '' as $$
  select console._log(p_by, 'billing', p_action, p_target, p_detail, true)
$$;

create or replace function billing._mask(p text) returns text language sql immutable set search_path = '' as $$
  select left(split_part(p, '@', 1), 1) || '***@' || split_part(p, '@', 2)
$$;

-- the buyer as the invoice prints it
create or replace function billing._buyer(c billing.customer) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', coalesce(nullif(c.legal_name, ''), c.name), 'gstin', c.gstin, 'address', c.address, 'state', c.state,
    'state_code', coalesce(c.state_code, left(c.gstin, 2)), 'email', c.billing_email, 'contact', c.contact_name)
$$;

-- the GST split: same state = CGST + SGST, else IGST; null when either state is not known
create or replace function billing._split(p_inv bigint) returns void language plpgsql security definer set search_path = '' as $$
declare i billing.invoice; v_ours text; v_theirs text; v_tax numeric;
begin
  select * into i from billing.invoice where id = p_inv;
  v_ours := billing._state_code(i.company->>'state_code');
  v_theirs := billing._state_code(coalesce(i.buyer->>'state_code', ''));
  v_tax := round(i.taxable * i.gst_pct / 100, 2);
  update billing.invoice set gst = v_tax, total = i.taxable + v_tax,
    intra = case when v_ours is null or v_theirs is null then null else v_ours = v_theirs end,
    cgst = case when v_ours is not null and v_ours = v_theirs then round(v_tax / 2, 2) else 0 end,
    sgst = case when v_ours is not null and v_ours = v_theirs then v_tax - round(v_tax / 2, 2) else 0 end,
    igst = case when v_ours is not null and v_theirs is not null and v_ours <> v_theirs then v_tax else 0 end,
    place_of_supply = (select s.name || ' (' || s.code || ')' from billing.gst_state s where s.code = v_theirs)
   where id = p_inv;
end $$;

create or replace function billing._invoice_json(i billing.invoice) returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(i) - 'created_by' - 'finalised_by' || jsonb_build_object('money', billing._money(i.id),
    'customer_name', (select c.name from billing.customer c where c.id = i.customer_id),
    'quote', (select q.number || ' v' || q.revision from sales.quote q where q.id = i.quote_id),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) - 'recorded_by' - 'decided_by' order by p.id) from billing.payment p where p.invoice_id = i.id), '[]'::jsonb),
    'pos', coalesce((select jsonb_agg(to_jsonb(o) - 'recorded_by' - 'decided_by' order by o.id) from billing.po o where o.invoice_id = i.id), '[]'::jsonb))
$$;

-- ------------------------------------------------------------ the quote as the customer sees it (never margin, cost or our formula)
create or replace function sales._public_quote(q sales.quote) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', q.id, 'number', q.number, 'revision', q.revision, 'status', q.status, 'valid_until', q.valid_until,
    'institution', l.institution, 'type', l.inst_type, 'city', l.city, 'state', l.state, 'products', to_jsonb(l.products),
    'years', (select jsonb_agg(jsonb_build_object('year', y->'year', 'students', y->'students', 'price_per_student', y->'price_per_student', 'amount', y->'amount',
                'lines', y->'lines') order by (y->>'year')::int) from jsonb_array_elements(q.result->'yearly') y),
    'payment_plan', q.result->'payment_plan', 'subtotal', q.result->'subtotal', 'setup_fee', q.result->'setup_fee', 'taxable', q.result->'taxable',
    'gst_pct', q.result->'gst_pct', 'gst', q.result->'gst', 'total', q.result->'total', 'per_student_year_one', q.result->'per_student_year_one',
    'per_student_whole_course', q.result->'per_student_whole_course', 'course_years', q.result->'course_years', 'discount_pct', q.discount_pct,
    'yearly_total', q.result#>'{yearly,0,amount}',
    'saving', case when coalesce((q.result#>>'{erp,saving}')::numeric, 0) > 0 then q.result#>'{erp,saving}' end,
    'terms', (select value from billing.setting where key = 'quote_terms'),
    'accepted', (select jsonb_build_object('name', r.name, 'designation', r.designation, 'email', r.email, 'at', r.at, 'by_staff', r.by_staff is not null)
                   from sales.quote_response r where r.quote_id = q.id and r.kind = 'accepted' order by r.id desc limit 1))
    from sales.lead l where l.id = q.lead_id
$$;

-- ------------------------------------------------------------ send (Sales, Customer success on their leads, Owner, Admin)
create or replace function core.sales_quote_send(p_email text, p_id bigint, p_emails text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q sales.quote; l sales.lead; v_emails text[]; v_tok text; x text; v_link bigint; v_resend boolean;
begin
  select * into q from sales.quote where id = p_id for update;
  if q.id is null or not sales._lead_ok(p_email, q.lead_id) then return jsonb_build_object('error', 'Quote not found.'); end if;
  if q.revision <> (select max(revision) from sales.quote x where x.number = q.number) then return jsonb_build_object('error', 'This is an older revision. Use the latest one.'); end if;
  if q.status not in ('draft', 'sent', 'viewed') then return jsonb_build_object('error', 'Only a draft (or a quote already sent) can be sent.'); end if;
  if q.approval in ('pending', 'rejected') then return jsonb_build_object('error', 'The discount needs an owner''s approval first.'); end if;
  if q.valid_until < current_date then return jsonb_build_object('error', 'The quote has expired. Make a new revision.'); end if;
  select * into l from sales.lead where id = q.lead_id;
  v_emails := coalesce((select array_agg(distinct lower(btrim(e))) from unnest(coalesce(p_emails, '{}')) e where btrim(e) <> ''), '{}');
  if cardinality(v_emails) = 0 and l.contact_email is not null then v_emails := array[l.contact_email]; end if;
  if cardinality(v_emails) = 0 then return jsonb_build_object('error', 'Add the contact''s email on the lead first.'); end if;
  if cardinality(v_emails) > 5 then return jsonb_build_object('error', 'At most 5 emails.'); end if;
  foreach x in array v_emails loop
    if x !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(x) > 200 then return jsonb_build_object('error', x || ' does not look like an email.'); end if;
  end loop;
  v_resend := q.status <> 'draft';
  -- one live link per quote: a new send replaces the old link, and older revisions' links stop working
  update sales.quote_link set status = 'replaced'
   where status = 'active' and quote_id in (select y.id from sales.quote y where y.number = q.number);
  v_tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into sales.quote_link (quote_id, token, emails, expires_at, created_by)
  values (q.id, v_tok, v_emails, ((q.valid_until + 1)::timestamp at time zone 'Asia/Kolkata'), lower(p_email)) returning id into v_link;
  update sales.quote set status = case when status = 'draft' then 'sent' else status end, sent_at = coalesce(sent_at, now()) where id = q.id;
  update sales.lead set status = 'quote_sent', updated_at = now() where id = q.lead_id and status in ('new', 'contacted', 'demo_done');
  insert into sales.quote_response (quote_id, link_id, kind, email, by_staff, note) values (q.id, v_link, 'sent', array_to_string(v_emails, ', '), lower(p_email), case when v_resend then 'New link' end);
  perform sales._audit(p_email, 'quote', case when v_resend then 'new link' else 'sent' end, q.number || ' v' || q.revision, jsonb_build_object('to', v_emails));
  perform sales._event(q.lead_id, 'quote', 'Quote ' || q.number || ' v' || q.revision || case when v_resend then ': new link made for ' else ' sent to ' end || array_to_string(v_emails, ', ') || '.', p_email);
  perform console._log(p_email, 'sales', case when v_resend then 'new quote link' else 'sent quote' end, q.number || ' v' || q.revision, jsonb_build_object('to', v_emails));
  return jsonb_build_object('ok', true, 'token', v_tok, 'emails', v_emails, 'expires_at', ((q.valid_until + 1)::timestamp at time zone 'Asia/Kolkata'));
end $$;

create or replace function core.sales_quote_link_revoke(p_email text, p_quote bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q sales.quote; n int;
begin
  select * into q from sales.quote where id = p_quote;
  if q.id is null or not sales._lead_ok(p_email, q.lead_id) then return jsonb_build_object('error', 'Quote not found.'); end if;
  update sales.quote_link set status = 'revoked' where quote_id = q.id and status = 'active';
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('error', 'There is no working link.'); end if;
  insert into sales.quote_response (quote_id, kind, by_staff) values (q.id, 'revoked', lower(p_email));
  perform sales._audit(p_email, 'quote', 'link stopped', q.number || ' v' || q.revision, null);
  perform console._log(p_email, 'sales', 'stopped quote link', q.number || ' v' || q.revision, null);
  return jsonb_build_object('ok', true);
end $$;

-- the link, its history and the money for the quote page in the console
create or replace function core.sales_quote_track(p_email text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q sales.quote; c billing.customer;
begin
  select * into q from sales.quote where id = p_id;
  if q.id is null or not (sales._lead_ok(p_email, q.lead_id) or console._has(p_email, 'money.view') or console._has(p_email, 'golive')) then
    return jsonb_build_object('error', 'Quote not found.'); end if;
  select * into c from billing.customer where quote_id = q.id;
  return jsonb_build_object('ok', true, 'golive_on', to_jsonb(q.golive_on),
    'link', (select jsonb_build_object('token', k.token, 'emails', to_jsonb(k.emails), 'expires_at', k.expires_at, 'views', k.views, 'last_view_at', k.last_view_at,
                    'created_by', k.created_by, 'created_at', k.created_at)
               from sales.quote_link k where k.quote_id = q.id and k.status = 'active' order by k.id desc limit 1),
    'history', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'email', r.email, 'name', r.name, 'designation', r.designation, 'note', r.note,
                    'ip', r.ip, 'user_agent', r.user_agent, 'by_staff', r.by_staff, 'at', r.at) order by r.at, r.id)
               from sales.quote_response r where r.quote_id = q.id), '[]'::jsonb),
    'customer', case when c.id is null then null else jsonb_build_object('id', c.id, 'live_at', c.live_at, 'restricted', c.restricted,
        'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind, 'status', i.status, 'total', i.total, 'money', billing._money(i.id)) order by i.id)
                                from billing.invoice i where i.customer_id = c.id), '[]'::jsonb)) end);
end $$;

-- ------------------------------------------------------------ the customer's side: open, prove the email, respond
create or replace function sales._link(p_token text) returns sales.quote_link language sql stable security definer set search_path = '' as $$
  select k from sales.quote_link k where k.token = lower(btrim(coalesce(p_token, '')))
$$;
-- usable for the quote until it expires; after acceptance it keeps working (invoices, payment) for a year
create or replace function sales._link_state(k sales.quote_link) returns text language sql stable security definer set search_path = '' as $$
  select case when k.id is null then 'missing'
              when k.status = 'revoked' then 'revoked'
              when k.status = 'replaced' then 'replaced'
              when (select q.status from sales.quote q where q.id = k.quote_id) = 'accepted' then case when k.created_at > now() - interval '400 days' then 'ok' else 'expired' end
              when k.expires_at <= now() or (select q.status from sales.quote q where q.id = k.quote_id) in ('expired', 'lost') then 'expired'
              else 'ok' end
$$;

create or replace function core.sales_qlink_peek(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare k sales.quote_link := sales._link(p_token); v_state text;
begin
  v_state := sales._link_state(k);
  if v_state = 'missing' then return jsonb_build_object('state', 'missing'); end if;
  return jsonb_build_object('state', v_state,
    'institution', (select l.institution from sales.quote q join sales.lead l on l.id = q.lead_id where q.id = k.quote_id),
    'number', (select q.number || ' v' || q.revision from sales.quote q where q.id = k.quote_id),
    'emails', (select jsonb_agg(billing._mask(e)) from unnest(k.emails) e));
end $$;

-- a one-time code for one of the link's emails: the console server sends it (or, in the demo, shows it)
create or replace function core.sales_qlink_code(p_token text, p_email text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k sales.quote_link := sales._link(p_token); v_email text := lower(btrim(coalesce(p_email, ''))); v_code text; n int;
begin
  if sales._link_state(k) <> 'ok' then return jsonb_build_object('error', 'This link is not working any more.'); end if;
  if not (v_email = any (k.emails)) then return jsonb_build_object('error', 'Use the email this quote was sent to.'); end if;
  select count(*) into n from sales.quote_code where link_id = k.id and created_at > now() - interval '1 hour';
  if n >= 5 then return jsonb_build_object('error', 'Too many codes. Try again in an hour.'); end if;
  v_code := lpad((abs(('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::int::bigint) % 1000000)::text, 6, '0');
  insert into sales.quote_code (link_id, email, code_hash, expires_at, ip)
  values (k.id, v_email, encode(extensions.digest(k.id || ':' || v_code, 'sha256'), 'hex'), now() + interval '10 minutes', left(p_ip, 64));
  return jsonb_build_object('ok', true, 'code', v_code, 'email', v_email);
end $$;

create or replace function sales._proof_new(k sales.quote_link, p_email text, p_method text, p_ip text, p_ua text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_secret text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into sales.quote_proof (link_id, email, method, secret_hash, ip, user_agent, expires_at)
  values (k.id, p_email, p_method, encode(extensions.digest(v_secret, 'sha256'), 'hex'), left(p_ip, 64), left(p_ua, 300), now() + interval '12 hours');
  perform console._log('customer:' || p_email, 'quotes', 'proved email (' || p_method || ')', (select q.number || ' v' || q.revision from sales.quote q where q.id = k.quote_id),
    jsonb_build_object('ip', p_ip));
  return v_secret;
end $$;

create or replace function core.sales_qlink_verify(p_token text, p_email text, p_code text, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k sales.quote_link := sales._link(p_token); v_email text := lower(btrim(coalesce(p_email, ''))); c sales.quote_code;
begin
  if sales._link_state(k) <> 'ok' then return jsonb_build_object('error', 'This link is not working any more.'); end if;
  select * into c from sales.quote_code where link_id = k.id and email = v_email and used_at is null and expires_at > now() order by id desc limit 1 for update;
  if c.id is null then return jsonb_build_object('error', 'Ask for a new code.'); end if;
  if c.attempts >= 5 then return jsonb_build_object('error', 'Too many tries. Ask for a new code.'); end if;
  if c.code_hash <> encode(extensions.digest(k.id || ':' || btrim(coalesce(p_code, '')), 'sha256'), 'hex') then
    update sales.quote_code set attempts = attempts + 1 where id = c.id;
    return jsonb_build_object('error', 'That code is not right.');
  end if;
  update sales.quote_code set used_at = now() where id = c.id;
  return jsonb_build_object('ok', true, 'secret', sales._proof_new(k, v_email, 'code', p_ip, p_ua));
end $$;

-- Google (or Microsoft) said this is the person's verified email: a proof without a code
create or replace function core.sales_qlink_prove(p_token text, p_email text, p_method text, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k sales.quote_link := sales._link(p_token); v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if p_method not in ('google', 'microsoft') then return jsonb_build_object('error', 'Unknown method.'); end if;
  if sales._link_state(k) <> 'ok' then return jsonb_build_object('error', 'This link is not working any more.'); end if;
  if not (v_email = any (k.emails)) then return jsonb_build_object('error', 'That account''s email is not the one this quote was sent to.'); end if;
  return jsonb_build_object('ok', true, 'secret', sales._proof_new(k, v_email, p_method, p_ip, p_ua));
end $$;

-- the link + proof as one check, used by every call of the customer below
create or replace function sales._proved(p_token text, p_secret text) returns sales.quote_proof
language sql stable security definer set search_path = '' as $$
  select p from sales.quote_proof p join sales.quote_link k on k.id = p.link_id
   where k.token = lower(btrim(coalesce(p_token, ''))) and p.secret_hash = encode(extensions.digest(coalesce(p_secret, ''), 'sha256'), 'hex')
     and p.expires_at > now() and sales._link_state(k) = 'ok'
$$;

create or replace function core.sales_qlink_view(p_token text, p_secret text, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p sales.quote_proof := sales._proved(p_token, p_secret); k sales.quote_link; q sales.quote; c billing.customer;
begin
  if p.id is null then return jsonb_build_object('error', 'proof'); end if;
  select * into k from sales.quote_link where id = p.link_id;
  update sales.quote_link set views = views + 1, last_view_at = now() where id = k.id;
  select * into q from sales.quote where id = k.quote_id for update;
  if q.status = 'sent' then
    update sales.quote set status = 'viewed' where id = q.id;
    insert into sales.quote_response (quote_id, link_id, kind, email, ip, user_agent) values (q.id, k.id, 'viewed', p.email, left(p_ip, 64), left(p_ua, 300));
    perform sales._event(q.lead_id, 'quote', 'Quote ' || q.number || ' v' || q.revision || ' opened by ' || p.email || '.', 'customer');
    q.status := 'viewed';
  end if;
  select * into c from billing.customer where quote_id = q.id;
  return jsonb_build_object('ok', true, 'email', p.email, 'quote', sales._public_quote(q),
    'company', (select jsonb_build_object('legal_name', x->>'legal_name', 'trade_name', x->>'trade_name', 'bank_name', x->>'bank_name', 'bank_account_name', x->>'bank_account_name',
                  'bank_account_no', x->>'bank_account_no', 'bank_ifsc', x->>'bank_ifsc', 'bank_branch', x->>'bank_branch', 'email', x->>'email', 'phone', x->>'phone')
                  from billing._company() x),
    'customer', case when c.id is null then null else jsonb_build_object('live', c.live_at is not null, 'latest_instrument_date', c.latest_instrument_date,
        'invoices', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind, 'status', i.status, 'total', i.total, 'issue_date', i.issue_date,
                    'due_date', i.due_date, 'money', billing._money(i.id),
                    'payments', coalesce((select jsonb_agg(jsonb_build_object('method', y.method, 'amount', y.amount, 'tds', y.tds, 'status', y.status, 'receipt_no', y.receipt_no,
                                 'instrument_no', y.instrument_no, 'utr', y.utr, 'at', y.recorded_at) order by y.id) from billing.payment y where y.invoice_id = i.id), '[]'::jsonb))
                    order by i.id) from billing.invoice i where i.customer_id = c.id and i.status <> 'cancelled'), '[]'::jsonb)) end);
end $$;

-- ------------------------------------------------------------ acceptance makes the customer and the invoice
create or replace function billing._make_invoice(p_customer bigint, p_by text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c billing.customer; q sales.quote; r jsonb; v_plan text; v_y1 numeric; v_sub numeric; v_setup numeric; v_lines jsonb; v_taxable numeric;
        v_kind text; v_num text; v_id bigint; v_days int; v_label text;
begin
  select * into c from billing.customer where id = p_customer;
  select * into q from sales.quote where id = c.quote_id;
  r := q.result;
  v_plan := coalesce(r->>'payment_plan', 'yearly');
  v_y1 := (r#>>'{yearly,0,amount}')::numeric;
  v_sub := case v_plan when 'quarterly' then round(v_y1 / 4, 2) when 'monthly' then round(v_y1 / 12, 2) else v_y1 end;
  v_label := 'CampusTwin subscription, year 1' || case v_plan when 'quarterly' then ', first quarter' when 'monthly' then ', first month' else '' end;
  v_setup := coalesce((r->>'setup_fee')::numeric, 0);
  v_lines := jsonb_build_array(jsonb_build_object('description', v_label,
      'detail', (r#>>'{yearly,0,students}') || ' students at ' || (r#>>'{yearly,0,price_per_student}') || ' per student per year', 'amount', v_sub));
  if v_setup > 0 then v_lines := v_lines || jsonb_build_object('description', 'One-time set-up and data migration', 'detail', null, 'amount', v_setup); end if;
  v_taxable := v_sub + v_setup;
  v_kind := case when billing._company_ready() and coalesce(c.state_code, left(c.gstin, 2)) is not null then 'tax' else 'proforma' end;
  v_num := billing._next(case when v_kind = 'tax' then 'CT' else 'PI' end, current_date);
  v_days := coalesce((billing._company()->>'payment_days')::int, 15);
  insert into billing.invoice (customer_id, quote_id, kind, number, proforma_number, issue_date, due_date, lines, taxable, gst_pct, gst, total, company, buyer, created_by,
                               finalised_at, finalised_by)
  values (c.id, q.id, v_kind, v_num, case when v_kind = 'proforma' then v_num end, current_date, current_date + v_days, v_lines, v_taxable,
          coalesce((r->>'gst_pct')::numeric, 18), 0, v_taxable, billing._company() || jsonb_build_object('sac', coalesce(billing._company()->>'sac', '998315')),
          billing._buyer(c), lower(p_by), case when v_kind = 'tax' then now() end, case when v_kind = 'tax' then lower(p_by) end)
  returning id into v_id;
  perform billing._split(v_id);
  perform billing._log(p_by, case when v_kind = 'tax' then 'issued tax invoice' else 'issued proforma invoice' end, v_num, jsonb_build_object('customer', c.name, 'quote', q.number || ' v' || q.revision));
  return v_id;
end $$;

create or replace function billing._accept(q sales.quote, p_by text, p_email text, p_name text, p_designation text, p_note text, p_link bigint, p_ip text, p_ua text, p_staff text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l sales.lead; v_c bigint; v_inv bigint; v_terms text := (select value #>> '{}' from billing.setting where key = 'quote_terms');
begin
  select * into l from sales.lead where id = q.lead_id;
  update sales.quote set status = 'accepted', responded_at = now() where id = q.id;
  insert into sales.quote_response (quote_id, link_id, kind, email, name, designation, note, terms_hash, ip, user_agent, by_staff)
  values (q.id, p_link, 'accepted', p_email, left(btrim(p_name), 120), left(btrim(p_designation), 120), left(nullif(btrim(p_note), ''), 4000),
          encode(extensions.digest(coalesce(v_terms, ''), 'sha256'), 'hex'), left(p_ip, 64), left(p_ua, 300), p_staff);
  insert into billing.customer (lead_id, quote_id, name, state, state_code, billing_email, contact_name, contact_designation, inst_type)
  values (l.id, q.id, l.institution, l.state, billing._state_code(l.state), coalesce(p_email, l.contact_email), coalesce(nullif(btrim(p_name), ''), l.contact_name),
          nullif(btrim(p_designation), ''), l.inst_type)
  returning id into v_c;
  v_inv := billing._make_invoice(v_c, p_by);
  perform sales._event(q.lead_id, 'quote', 'Quote ' || q.number || ' v' || q.revision || ' ACCEPTED by ' || coalesce(p_name, '?') || ', ' || coalesce(p_designation, '?')
    || coalesce(' (' || p_email || ')', '') || case when p_staff is not null then ', recorded by ' || p_staff else '' end || '. Invoice ' || (select number from billing.invoice where id = v_inv) || ' made.', coalesce(p_staff, 'customer'));
  perform sales._audit(coalesce(p_staff, 'customer:' || p_email), 'quote', 'accepted', q.number || ' v' || q.revision, jsonb_build_object('name', p_name, 'designation', p_designation, 'ip', p_ip));
  perform console._log(p_by, 'quotes', 'accepted quote', q.number || ' v' || q.revision, jsonb_build_object('name', p_name, 'designation', p_designation, 'ip', p_ip));
  return jsonb_build_object('ok', true, 'customer_id', v_c, 'invoice_id', v_inv);
end $$;

create or replace function core.sales_qlink_respond(p_token text, p_secret text, p_kind text, p_in jsonb, p_ip text, p_ua text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p sales.quote_proof := sales._proved(p_token, p_secret); k sales.quote_link; q sales.quote;
        v_name text := btrim(coalesce(p_in->>'name', '')); v_des text := btrim(coalesce(p_in->>'designation', '')); v_note text := btrim(coalesce(p_in->>'note', ''));
begin
  if p.id is null then return jsonb_build_object('error', 'Please confirm your email again.'); end if;
  select * into k from sales.quote_link where id = p.link_id;
  select * into q from sales.quote where id = k.quote_id for update;
  if q.status not in ('sent', 'viewed') then return jsonb_build_object('error', 'This quote has already been answered.'); end if;
  if q.valid_until < current_date then return jsonb_build_object('error', 'This quote has expired. Ask us for a new one.'); end if;
  if p_kind = 'accept' then
    if coalesce((p_in->>'terms')::boolean, false) is not true then return jsonb_build_object('error', 'Tick that you accept the terms.'); end if;
    if char_length(v_name) < 2 or char_length(v_name) > 120 then return jsonb_build_object('error', 'Type your full name.'); end if;
    if char_length(v_des) < 2 or char_length(v_des) > 120 then return jsonb_build_object('error', 'Type your designation.'); end if;
    return billing._accept(q, 'customer:' || p.email, p.email, v_name, v_des, v_note, k.id, p_ip, p_ua, null);
  elsif p_kind in ('changes', 'decline') then
    if char_length(v_note) < 3 then return jsonb_build_object('error', case when p_kind = 'changes' then 'Say what you would like changed.' else 'Please give a reason.' end); end if;
    update sales.quote set status = case when p_kind = 'changes' then 'changes_requested' else 'declined' end, responded_at = now() where id = q.id;
    insert into sales.quote_response (quote_id, link_id, kind, email, name, designation, note, ip, user_agent)
    values (q.id, k.id, case when p_kind = 'changes' then 'changes' else 'declined' end, p.email, nullif(left(v_name, 120), ''), nullif(left(v_des, 120), ''), left(v_note, 4000), left(p_ip, 64), left(p_ua, 300));
    perform sales._event(q.lead_id, 'quote', 'Quote ' || q.number || ' v' || q.revision || case when p_kind = 'changes' then ': CHANGES ASKED by ' else ': DECLINED by ' end
      || p.email || '. "' || left(v_note, 1500) || '"' || case when p_kind = 'changes' then ' Make a new revision and send it.' else '' end, 'customer');
    update sales.lead set next_follow_up = current_date, updated_at = now() where id = q.lead_id;
    perform sales._audit('customer:' || p.email, 'quote', case when p_kind = 'changes' then 'changes asked' else 'declined' end, q.number || ' v' || q.revision, jsonb_build_object('note', v_note, 'ip', p_ip));
    perform console._log('customer:' || p.email, 'quotes', case when p_kind = 'changes' then 'asked for changes' else 'declined quote' end, q.number || ' v' || q.revision, jsonb_build_object('ip', p_ip));
    return jsonb_build_object('ok', true);
  end if;
  return jsonb_build_object('error', 'Unknown answer.');
end $$;

-- ------------------------------------------------------------ console quote status (1000): sent = send a link, accepted = a recorded acceptance
create or replace function core.sales_quote_status(p_email text, p_id bigint, p_status text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q sales.quote; v_old text; r jsonb;
begin
  select * into q from sales.quote where id = p_id for update;
  if q.id is null or not sales._lead_ok(p_email, q.lead_id) then return jsonb_build_object('error', 'Quote not found.'); end if;
  if q.revision <> (select max(revision) from sales.quote x where x.number = q.number) then return jsonb_build_object('error', 'This is an older revision. Use the latest one.'); end if;
  v_old := q.status;
  if p_status = 'sent' then
    return core.sales_quote_send(p_email, p_id, null);
  elsif p_status = 'accepted' then
    -- signed on paper or by email: the person who signed and their designation are typed in (p_reason = "name|designation|note")
    if v_old not in ('sent', 'viewed', 'changes_requested') then return jsonb_build_object('error', 'Only a sent quote can be accepted.'); end if;
    if q.valid_until < current_date then return jsonb_build_object('error', 'The quote has expired. Make a new revision.'); end if;
    if char_length(btrim(split_part(coalesce(p_reason, ''), '|', 1))) < 2 or char_length(btrim(split_part(coalesce(p_reason, ''), '|', 2))) < 2 then
      return jsonb_build_object('error', 'Type who accepted it and their designation.'); end if;
    r := billing._accept(q, p_email, (select l.contact_email from sales.lead l where l.id = q.lead_id), split_part(p_reason, '|', 1), split_part(p_reason, '|', 2),
                         nullif(btrim(split_part(p_reason, '|', 3)), ''), null, null, null, lower(p_email));
    return r;
  elsif p_status = 'lost' then
    if v_old in ('accepted', 'lost') then return jsonb_build_object('error', 'This quote is already closed.'); end if;
    if char_length(btrim(coalesce(p_reason, ''))) < 3 then return jsonb_build_object('error', 'Give the reason it was lost.'); end if;
    update sales.quote set status = 'lost', lost_reason = left(btrim(p_reason), 500) where id = q.id;
    update sales.quote_link set status = 'revoked' where quote_id = q.id and status = 'active';
  else
    return jsonb_build_object('error', 'Choose sent, accepted or lost. Expiry happens by itself on the valid-until date.');
  end if;
  perform sales._audit(p_email, 'quote', 'status ' || p_status, q.number || ' v' || q.revision, jsonb_build_object('from', v_old, 'reason', p_reason));
  perform sales._event(q.lead_id, 'quote', 'Quote ' || q.number || ' v' || q.revision || ': ' || p_status || '.', p_email);
  return jsonb_build_object('ok', true);
end $$;

-- expiry now also covers viewed and changes-asked quotes (1000 had draft and sent)
create or replace function core.sales_quote_list(p_email text, p_lead bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_off bigint := sales._officer(p_email); v_owner boolean := sales._is_owner(p_email);
begin
  if not (v_owner or v_off is not null) then return jsonb_build_object('error', 'Not allowed.'); end if;
  update sales.quote set status = 'expired' where status in ('draft', 'sent', 'viewed', 'changes_requested') and valid_until < current_date;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(sales._quote_json(q, false) || jsonb_build_object('institution', l.institution) order by q.created_at desc)
      from sales.quote q join sales.lead l on l.id = q.lead_id
     where (p_lead is null or q.lead_id = p_lead) and (v_owner or l.owner_officer_id = v_off)), '[]'::jsonb));
end $$;

create or replace function core.sales_quote_get(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q sales.quote; l sales.lead;
begin
  select * into q from sales.quote where id = p_id;
  if q.id is null or not sales._lead_ok(p_email, q.lead_id) then return jsonb_build_object('error', 'Quote not found.'); end if;
  if q.status in ('draft', 'sent', 'viewed', 'changes_requested') and q.valid_until < current_date then update sales.quote set status = 'expired' where id = q.id; q.status := 'expired'; end if;
  select * into l from sales.lead where id = q.lead_id;
  return jsonb_build_object('ok', true, 'quote', sales._quote_json(q, true),
    'lead', jsonb_build_object('id', l.id, 'institution', l.institution, 'type', l.inst_type, 'city', l.city, 'state', l.state, 'contact_name', l.contact_name, 'contact_email', l.contact_email),
    'revisions', (select jsonb_agg(jsonb_build_object('id', x.id, 'revision', x.revision, 'status', x.status, 'total', x.total, 'created_at', x.created_at) order by x.revision desc)
                    from sales.quote x where x.number = q.number),
    'approvals', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'discount_pct', a.discount_pct, 'limit_pct', a.limit_pct, 'reason', a.reason, 'status', a.status,
        'requested_by', a.requested_by, 'decided_by', a.decided_by, 'decision_note', a.decision_note, 'created_at', a.created_at) order by a.id desc) from sales.approval a where a.quote_id = q.id), '[]'::jsonb));
end $$;

do $$ declare v text; begin
  -- 1000's lead page expires quotes too: same widening, body otherwise unchanged
  v := pg_get_functiondef('core.sales_lead_get(text,bigint)'::regprocedure);
  if position('''draft'', ''sent'') and valid_until' in v) > 0 then
    execute replace(v, '''draft'', ''sent'') and valid_until', '''draft'', ''sent'', ''viewed'', ''changes_requested'') and valid_until');
  end if;
end $$;

-- the go-live rule of a quote: what may start the account before the money is cleared (Billing, Owner, Admin)
create or replace function core.billing_golive_rule(p_email text, p_quote bigint, p_on text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text[] := coalesce((select array_agg(distinct x) from unnest(coalesce(p_on, '{}')) x), '{}'); q sales.quote;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin sets the go-live rule.'); end if;
  if exists (select 1 from unnest(v) x where x not in ('online', 'instrument', 'transfer', 'po')) then return jsonb_build_object('error', 'Unknown rule.'); end if;
  select * into q from sales.quote where id = p_quote;
  if q.id is null then return jsonb_build_object('error', 'Quote not found.'); end if;
  if exists (select 1 from billing.customer c where c.quote_id = q.id and c.live_at is not null) then return jsonb_build_object('error', 'The account is already live.'); end if;
  update sales.quote set golive_on = v where id = q.id;
  perform billing._log(p_email, 'set go-live rule', q.number || ' v' || q.revision, jsonb_build_object('on', v));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ settings (our company details, GSTIN, bank, terms)
create or replace function core.billing_settings(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not console._has(p_email, 'money.view') then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'company', billing._company(), 'terms', (select value from billing.setting where key = 'quote_terms'),
    'ready', billing._company_ready(), 'states', (select jsonb_agg(jsonb_build_object('code', code, 'name', name) order by name) from billing.gst_state),
    'updated_by', (select updated_by from billing.setting where key = 'company'), 'updated_at', (select updated_at from billing.setting where key = 'company'));
end $$;

create or replace function core.billing_settings_set(p_email text, p_company jsonb, p_terms text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c jsonb := '{}'::jsonb; k text; v text;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin changes the company details.'); end if;
  foreach k in array array['legal_name', 'trade_name', 'address', 'state_code', 'gstin', 'pan', 'email', 'phone', 'sac', 'bank_name', 'bank_account_name',
                           'bank_account_no', 'bank_ifsc', 'bank_branch', 'payment_days', 'restrict_after_days'] loop
    v := nullif(btrim(coalesce(p_company->>k, '')), '');
    if k in ('gstin', 'pan', 'bank_ifsc') then v := upper(v); end if;
    if v is not null then c := c || jsonb_build_object(k, left(v, 400)); end if;
  end loop;
  if coalesce(c->>'legal_name', '') = '' then return jsonb_build_object('error', 'The legal name is needed.'); end if;
  if c ? 'gstin' and c->>'gstin' !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then return jsonb_build_object('error', 'The GSTIN does not look right (15 characters, like 08AAAAA0000A1Z5).'); end if;
  if c ? 'state_code' and billing._state_code(c->>'state_code') is null then return jsonb_build_object('error', 'Choose the state.'); end if;
  if c ? 'gstin' and c ? 'state_code' and left(c->>'gstin', 2) <> billing._state_code(c->>'state_code') then return jsonb_build_object('error', 'The GSTIN''s first two digits are the state code: they do not match the state chosen.'); end if;
  if c ? 'pan' and c->>'pan' !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then return jsonb_build_object('error', 'The PAN does not look right.'); end if;
  if c ? 'bank_ifsc' and c->>'bank_ifsc' !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then return jsonb_build_object('error', 'The IFSC does not look right (11 characters).'); end if;
  if c ? 'sac' and c->>'sac' !~ '^[0-9]{6}$' then return jsonb_build_object('error', 'The SAC is 6 digits.'); end if;
  if c ? 'payment_days' and (c->>'payment_days' !~ '^[0-9]{1,3}$') then return jsonb_build_object('error', 'Payment days is a number.'); end if;
  if c ? 'restrict_after_days' and (c->>'restrict_after_days' !~ '^[0-9]{1,3}$') then return jsonb_build_object('error', 'Days before restriction is a number.'); end if;
  if c ? 'payment_days' then c := jsonb_set(c, '{payment_days}', to_jsonb((c->>'payment_days')::int)); end if;
  if c ? 'restrict_after_days' then c := jsonb_set(c, '{restrict_after_days}', to_jsonb((c->>'restrict_after_days')::int)); end if;
  update billing.setting set value = c, updated_by = lower(p_email), updated_at = now() where key = 'company';
  if nullif(btrim(coalesce(p_terms, '')), '') is not null then
    if char_length(p_terms) > 20000 then return jsonb_build_object('error', 'The terms are too long.'); end if;
    update billing.setting set value = to_jsonb(btrim(p_terms)), updated_by = lower(p_email), updated_at = now() where key = 'quote_terms';
  end if;
  perform billing._log(p_email, 'changed company billing details', null, c - 'bank_account_no');
  return jsonb_build_object('ok', true, 'ready', billing._company_ready());
end $$;

-- ------------------------------------------------------------ customers
-- may the account go live? the quote's rule, met by any one event; null = not yet (with what is missing in 'why')
create or replace function billing._ready(p_customer bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c billing.customer; v_on text[]; v_by text;
begin
  select * into c from billing.customer where id = p_customer;
  select golive_on into v_on from sales.quote where id = c.quote_id;
  select case
    when 'online' = any (v_on) and exists (select 1 from billing.payment p join billing.invoice i on i.id = p.invoice_id where i.customer_id = c.id and p.method in ('online', 'test') and p.status = 'cleared') then 'online payment'
    when 'transfer' = any (v_on) and exists (select 1 from billing.payment p join billing.invoice i on i.id = p.invoice_id where i.customer_id = c.id and p.method = 'transfer' and p.status = 'cleared') then 'confirmed bank transfer'
    when 'instrument' = any (v_on) and exists (select 1 from billing.payment p join billing.invoice i on i.id = p.invoice_id where i.customer_id = c.id and p.method in ('cheque', 'dd')
                                                and p.status in ('received', 'deposited', 'cleared') and (p.status = 'cleared' or c.latest_instrument_date is null or p.instrument_date <= c.latest_instrument_date)) then 'cheque or DD recorded'
    when 'po' = any (v_on) and exists (select 1 from billing.po o join billing.invoice i on i.id = o.invoice_id where i.customer_id = c.id and o.status = 'accepted') then 'accepted purchase order'
    when exists (select 1 from billing.invoice i where i.customer_id = c.id and i.status = 'paid') then 'invoice paid'
  end into v_by;
  return jsonb_build_object('ready', v_by is not null, 'by', v_by, 'rule', to_jsonb(v_on));
end $$;

create or replace function billing._customer_json(c billing.customer) returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(c) || jsonb_build_object(
    'quote', (select jsonb_build_object('id', q.id, 'number', q.number, 'revision', q.revision, 'golive_on', to_jsonb(q.golive_on), 'result', jsonb_build_object(
                 'years', q.result->'years', 'payment_plan', q.result->'payment_plan', 'total', q.result->'total', 'campuses', q.inputs->'campuses')) from sales.quote q where q.id = c.quote_id),
    'lead', (select jsonb_build_object('id', l.id, 'institution', l.institution, 'contact_name', l.contact_name, 'contact_email', l.contact_email, 'city', l.city,
                 'state', l.state, 'products', to_jsonb(l.products), 'owner_name', (select o.full_name from public.support_officer o where o.id = l.owner_officer_id))
               from sales.lead l where l.id = c.lead_id),
    'money', (select jsonb_build_object('total', coalesce(sum(i.total + i.charges), 0), 'cleared', coalesce(sum((billing._money(i.id)->>'cleared')::numeric), 0),
                 'pending', coalesce(sum((billing._money(i.id)->>'pending')::numeric), 0), 'due', coalesce(sum((billing._money(i.id)->>'due')::numeric), 0))
                from billing.invoice i where i.customer_id = c.id and i.status <> 'cancelled'),
    'ready', billing._ready(c.id),
    'institution', coalesce((select jsonb_build_object('kind', 'university', 'id', u.id, 'name', u.name, 'slug', u.slug) from public.university u where u.id = c.university_id),
                            (select jsonb_build_object('kind', 'school', 'id', s.id, 'name', s.name, 'slug', s.slug) from public.school s where s.id = c.school_id)))
$$;

create or replace function core.billing_customers(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (console._has(p_email, 'money.view') or console._has(p_email, 'golive')) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(billing._customer_json(c) order by (c.live_at is not null), c.created_at desc)
    from (select * from billing.customer order by created_at desc limit 500) c), '[]'::jsonb));
end $$;

create or replace function core.billing_customer_get(p_email text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c billing.customer;
begin
  if not (console._has(p_email, 'money.view') or console._has(p_email, 'golive')) then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into c from billing.customer where id = p_id;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  return jsonb_build_object('ok', true, 'customer', billing._customer_json(c),
    'invoices', coalesce((select jsonb_agg(billing._invoice_json(i) order by i.id) from billing.invoice i where i.customer_id = c.id), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('ref', r.ref, 'note', r.note, 'by', r.by_email, 'at', r.at) order by r.at desc)
                             from (select * from billing.reminder where customer_id = c.id order by at desc limit 50) r), '[]'::jsonb),
    'can_money', console._has(p_email, 'money.manage'), 'can_golive', console._has(p_email, 'golive'), 'can_override', console._has(p_email, 'inst.manage'),
    'plans', (select jsonb_agg(code order by price_paise, code) from core.plan where product_code = 'campustwin' and active));
end $$;

-- billing details printed on invoices (Billing, Owner, Admin)
create or replace function core.billing_customer_details(p_email text, p_id bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_gstin text := upper(nullif(btrim(coalesce(p_in->>'gstin', '')), '')); v_state text := billing._state_code(p_in->>'state_code');
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin changes billing details.'); end if;
  if not exists (select 1 from billing.customer where id = p_id) then return jsonb_build_object('error', 'Not found.'); end if;
  if v_gstin is not null and v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then return jsonb_build_object('error', 'The customer''s GSTIN does not look right.'); end if;
  if v_state is null and v_gstin is not null then v_state := left(v_gstin, 2); end if;
  if v_state is null then return jsonb_build_object('error', 'Choose the customer''s state (the place of supply).'); end if;
  if v_gstin is not null and left(v_gstin, 2) <> v_state then return jsonb_build_object('error', 'The GSTIN''s state code does not match the state chosen.'); end if;
  update billing.customer set legal_name = left(nullif(btrim(p_in->>'legal_name'), ''), 200), gstin = v_gstin, address = left(nullif(btrim(p_in->>'address'), ''), 600),
         state_code = v_state, state = (select name from billing.gst_state where code = v_state),
         billing_email = left(nullif(lower(btrim(p_in->>'billing_email')), ''), 200) where id = p_id;
  -- open proforma invoices carry the new details
  update billing.invoice i set buyer = billing._buyer(c) from billing.customer c where c.id = p_id and i.customer_id = c.id and i.kind = 'proforma' and i.status <> 'cancelled';
  perform billing._split(i.id) from billing.invoice i where i.customer_id = p_id and i.kind = 'proforma' and i.status <> 'cancelled';
  perform billing._log(p_email, 'changed customer billing details', (select name from billing.customer where id = p_id), jsonb_build_object('gstin', v_gstin, 'state', v_state));
  return jsonb_build_object('ok', true);
end $$;

-- the LATEST ALLOWED cheque / DD date (Onboarding, Billing, Owner, Admin)
create or replace function core.billing_allowed_date(p_email text, p_id bigint, p_date date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c billing.customer;
begin
  if not (console._has(p_email, 'golive') or console._has(p_email, 'money.manage')) then return jsonb_build_object('error', 'Only Onboarding, Billing, an Owner or an Admin sets the date.'); end if;
  select * into c from billing.customer where id = p_id;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  if p_date is null or p_date < current_date or p_date > current_date + 180 then return jsonb_build_object('error', 'Choose a date from today up to 180 days ahead.'); end if;
  update billing.customer set latest_instrument_date = p_date, latest_set_by = lower(p_email), latest_set_at = now() where id = p_id;
  perform billing._log(p_email, 'set latest allowed cheque/DD date', c.name, jsonb_build_object('from', c.latest_instrument_date, 'to', p_date));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ invoices
create or replace function core.billing_invoices(p_email text, p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not console._has(p_email, 'money.view') then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'company_ready', billing._company_ready(), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'kind', i.kind, 'status', i.status, 'issue_date', i.issue_date, 'due_date', i.due_date,
        'total', i.total, 'customer_id', i.customer_id, 'customer', c.name, 'money', billing._money(i.id)) order by i.id desc)
      from (select * from billing.invoice order by id desc limit 500) i join billing.customer c on c.id = i.customer_id
     where p_status is null or p_status = '' or i.status = p_status or (p_status = 'proforma' and i.kind = 'proforma')), '[]'::jsonb));
end $$;

create or replace function core.billing_invoice_get(p_email text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare i billing.invoice;
begin
  if not console._has(p_email, 'money.view') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into i from billing.invoice where id = p_id;
  if i.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  return jsonb_build_object('ok', true, 'invoice', billing._invoice_json(i), 'can_money', console._has(p_email, 'money.manage'),
    'latest_instrument_date', (select c.latest_instrument_date from billing.customer c where c.id = i.customer_id));
end $$;

-- the customer's own invoice (to print), through the quote link
create or replace function core.sales_qlink_invoice(p_token text, p_secret text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p sales.quote_proof := sales._proved(p_token, p_secret); i billing.invoice;
begin
  if p.id is null then return jsonb_build_object('error', 'proof'); end if;
  select i2.* into i from billing.invoice i2 join billing.customer c on c.id = i2.customer_id join sales.quote q on q.id = c.quote_id
   where i2.id = p_id and i2.status <> 'cancelled' and q.number = (select q2.number from sales.quote q2 join sales.quote_link k on k.quote_id = q2.id where k.id = p.link_id);
  if i.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  return jsonb_build_object('ok', true, 'invoice', billing._invoice_json(i));
end $$;

-- a proforma becomes a tax invoice once our GSTIN and both states are known (new number in the tax series; the proforma number is kept)
create or replace function core.billing_invoice_finalise(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i billing.invoice; c billing.customer; v_num text;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into i from billing.invoice where id = p_id for update;
  if i.id is null or i.kind <> 'proforma' or i.status = 'cancelled' then return jsonb_build_object('error', 'Only an open proforma becomes a tax invoice.'); end if;
  if not billing._company_ready() then return jsonb_build_object('error', 'Set our GSTIN and state in Billing settings first.'); end if;
  select * into c from billing.customer where id = i.customer_id;
  if coalesce(c.state_code, left(c.gstin, 2)) is null then return jsonb_build_object('error', 'Set the customer''s state (place of supply) first.'); end if;
  v_num := billing._next('CT', current_date);
  update billing.invoice set kind = 'tax', number = v_num, issue_date = current_date, company = billing._company() || jsonb_build_object('sac', coalesce(billing._company()->>'sac', '998315')),
         buyer = billing._buyer(c), finalised_at = now(), finalised_by = lower(p_email) where id = i.id;
  perform billing._split(i.id);
  perform billing._log(p_email, 'issued tax invoice', v_num, jsonb_build_object('from_proforma', i.number));
  return jsonb_build_object('ok', true, 'number', v_num);
end $$;

-- ------------------------------------------------------------ payments (offline: Billing, Owner, Admin)
create or replace function core.billing_payment_add(p_email text, p_invoice bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  i billing.invoice; c billing.customer; m jsonb; v_method text := p_in->>'method'; v_amt numeric; v_tds numeric; v_date date; v_rep bigint; v_id bigint;
  v_no text := upper(nullif(btrim(coalesce(p_in->>'instrument_no', '')), '')); v_bank text := nullif(btrim(coalesce(p_in->>'bank', '')), '');
  v_utr text := upper(nullif(btrim(coalesce(p_in->>'utr', '')), '')); v_proof text := nullif(btrim(coalesce(p_in->>'proof_key', '')), '');
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin records payments.'); end if;
  select * into i from billing.invoice where id = p_invoice for update;
  if i.id is null or i.status = 'cancelled' then return jsonb_build_object('error', 'Invoice not found.'); end if;
  select * into c from billing.customer where id = i.customer_id;
  if v_method not in ('cheque', 'dd', 'transfer') then return jsonb_build_object('error', 'Choose cheque, DD or bank transfer.'); end if;
  begin
    v_amt := round(nullif(replace(coalesce(p_in->>'amount', ''), ',', ''), '')::numeric, 2);
    v_tds := round(coalesce(nullif(replace(coalesce(p_in->>'tds', ''), ',', ''), '')::numeric, 0), 2);
    v_rep := nullif(p_in->>'replaces', '')::bigint;
  exception when others then return jsonb_build_object('error', 'Amounts must be numbers.');
  end;
  if v_amt is null or v_amt <= 0 then return jsonb_build_object('error', 'Enter the amount.'); end if;
  if v_tds < 0 then return jsonb_build_object('error', 'TDS cannot be below 0.'); end if;
  m := billing._money(i.id);
  if v_amt + v_tds > (m->>'outstanding')::numeric then
    return jsonb_build_object('error', 'That is more than is still open on this invoice (' || (m->>'outstanding') || ', after payments waiting to clear).'); end if;
  if v_rep is not null and not exists (select 1 from billing.payment where id = v_rep and invoice_id = i.id and status = 'bounced') then
    return jsonb_build_object('error', 'Re-payment must point to a bounced payment of this invoice.'); end if;
  if v_method in ('cheque', 'dd') then
    begin v_date := nullif(p_in->>'instrument_date', '')::date; exception when others then v_date := null; end;
    if v_no is null or v_no !~ '^[A-Z0-9]{4,12}$' then return jsonb_build_object('error', 'Enter the ' || case when v_method = 'dd' then 'DD' else 'cheque' end || ' number (4 to 12 letters or digits).'); end if;
    if v_bank is null then return jsonb_build_object('error', 'Enter the bank.'); end if;
    if v_date is null then return jsonb_build_object('error', 'Enter the date on the ' || case when v_method = 'dd' then 'DD' else 'cheque' end || '.'); end if;
    if v_date < current_date - 90 then return jsonb_build_object('error', 'That date is more than three months ago: the instrument is stale and the bank will refuse it.'); end if;
    if v_date > current_date and c.latest_instrument_date is null then
      return jsonb_build_object('error', 'A post-dated instrument needs the latest allowed cheque/DD date set first (Onboarding or Billing, on the customer).'); end if;
    if c.latest_instrument_date is not null and v_date > c.latest_instrument_date then
      return jsonb_build_object('error', 'Refused: dated ' || to_char(v_date, 'DD Mon YYYY') || ', after the latest allowed date ' || to_char(c.latest_instrument_date, 'DD Mon YYYY') || '. Ask for an earlier-dated one.'); end if;
    if char_length(btrim(coalesce(p_in->>'received_by', ''))) < 2 then return jsonb_build_object('error', 'Who received it?'); end if;
    if exists (select 1 from billing.payment p where p.method = v_method and p.instrument_no = v_no and lower(p.bank) = lower(v_bank) and p.status <> 'bounced') then
      return jsonb_build_object('error', 'This instrument number from this bank is already recorded.'); end if;
    insert into billing.payment (invoice_id, method, amount, tds, status, instrument_no, bank, instrument_date, received_by, received_on, replaces_payment_id, note, recorded_by)
    values (i.id, v_method, v_amt, v_tds, 'received', v_no, left(v_bank, 120), v_date, left(btrim(p_in->>'received_by'), 120),
            coalesce(nullif(p_in->>'received_on', '')::date, current_date), v_rep, left(nullif(btrim(p_in->>'note'), ''), 500), lower(p_email))
    returning id into v_id;
  else
    begin v_date := nullif(p_in->>'transfer_date', '')::date; exception when others then v_date := null; end;
    if v_utr is null or v_utr !~ '^[A-Z0-9]{8,22}$' then return jsonb_build_object('error', 'Enter the UTR (8 to 22 letters or digits).'); end if;
    if v_date is null or v_date > current_date then return jsonb_build_object('error', 'Enter the transfer date (not in the future).'); end if;
    if v_proof is not null and v_proof !~ '^console/billing/[A-Za-z0-9._-]{1,120}$' then return jsonb_build_object('error', 'The proof file is not valid.'); end if;
    if exists (select 1 from billing.payment p where p.utr = v_utr and p.status <> 'rejected') then return jsonb_build_object('error', 'This UTR is already recorded.'); end if;
    insert into billing.payment (invoice_id, method, amount, tds, status, utr, transfer_date, proof_key, replaces_payment_id, note, recorded_by)
    values (i.id, 'transfer', v_amt, v_tds, 'submitted', v_utr, v_date, v_proof, v_rep, left(nullif(btrim(p_in->>'note'), ''), 500), lower(p_email))
    returning id into v_id;
  end if;
  perform billing._log(p_email, 'recorded ' || v_method, i.number, jsonb_build_object('payment', v_id, 'amount', v_amt, 'tds', v_tds, 'no', coalesce(v_no, v_utr), 'date', v_date));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- deposit / clear / bounce a cheque or DD; confirm / reject a transfer
create or replace function core.billing_payment_step(p_email text, p_id bigint, p_step text, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p billing.payment; i billing.invoice; v_date date; v_charge numeric; v_rc text;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin changes payments.'); end if;
  select * into p from billing.payment where id = p_id for update;
  if p.id is null then return jsonb_build_object('error', 'Payment not found.'); end if;
  select * into i from billing.invoice where id = p.invoice_id;
  begin v_date := coalesce(nullif(p_in->>'date', '')::date, current_date); exception when others then return jsonb_build_object('error', 'The date is not valid.'); end;
  if v_date > current_date then return jsonb_build_object('error', 'The date cannot be in the future.'); end if;
  if p_step = 'deposit' then
    if p.method not in ('cheque', 'dd') or p.status <> 'received' then return jsonb_build_object('error', 'Only a received cheque or DD can be deposited.'); end if;
    if p.instrument_date > v_date then return jsonb_build_object('error', 'A post-dated instrument can be deposited from ' || to_char(p.instrument_date, 'DD Mon YYYY') || '.'); end if;
    update billing.payment set status = 'deposited', deposit_date = v_date where id = p.id;
  elsif p_step = 'clear' then
    if p.method not in ('cheque', 'dd') or p.status not in ('received', 'deposited') then return jsonb_build_object('error', 'Only a received or deposited cheque or DD can clear.'); end if;
    if p.instrument_date > v_date then return jsonb_build_object('error', 'It cannot clear before its date.'); end if;
    v_rc := billing._next('RC', v_date);
    update billing.payment set status = 'cleared', deposit_date = coalesce(deposit_date, v_date), cleared_on = v_date, receipt_no = v_rc, receipt_at = now(),
           decided_by = lower(p_email), decided_at = now() where id = p.id;
  elsif p_step = 'bounce' then
    if p.method not in ('cheque', 'dd') or p.status not in ('received', 'deposited') then return jsonb_build_object('error', 'Only a received or deposited cheque or DD can bounce.'); end if;
    if char_length(btrim(coalesce(p_in->>'reason', ''))) < 3 then return jsonb_build_object('error', 'Give the bank''s reason (for example, insufficient funds).'); end if;
    begin v_charge := round(coalesce(nullif(replace(coalesce(p_in->>'charge', ''), ',', ''), '')::numeric, 0), 2); exception when others then return jsonb_build_object('error', 'The bounce charge is a number.'); end;
    if v_charge < 0 or v_charge > 100000 then return jsonb_build_object('error', 'The bounce charge is out of range.'); end if;
    update billing.payment set status = 'bounced', bounced_on = v_date, bounce_reason = left(btrim(p_in->>'reason'), 300), bounce_charge = v_charge,
           decided_by = lower(p_email), decided_at = now() where id = p.id;
    if v_charge > 0 then update billing.invoice set charges = charges + v_charge where id = i.id; end if;
  elsif p_step = 'confirm' then
    if p.method <> 'transfer' or p.status <> 'submitted' then return jsonb_build_object('error', 'Only a transfer waiting for confirmation can be confirmed.'); end if;
    v_rc := billing._next('RC', current_date);
    update billing.payment set status = 'cleared', cleared_on = coalesce(p.transfer_date, v_date), receipt_no = v_rc, receipt_at = now(), decided_by = lower(p_email), decided_at = now() where id = p.id;
  elsif p_step = 'reject' then
    if p.method <> 'transfer' or p.status <> 'submitted' then return jsonb_build_object('error', 'Only a transfer waiting for confirmation can be rejected.'); end if;
    if char_length(btrim(coalesce(p_in->>'reason', ''))) < 3 then return jsonb_build_object('error', 'Say why (for example, not in the bank statement).'); end if;
    update billing.payment set status = 'rejected', bounce_reason = left(btrim(p_in->>'reason'), 300), decided_by = lower(p_email), decided_at = now() where id = p.id;
  else
    return jsonb_build_object('error', 'Unknown step.');
  end if;
  perform billing._refresh(i.id);
  perform billing._log(p_email, 'payment ' || p_step, i.number, jsonb_build_object('payment', p.id, 'method', p.method, 'receipt', v_rc, 'reason', p_in->>'reason', 'charge', v_charge));
  if p_step = 'bounce' then
    perform sales._event((select c.lead_id from billing.customer c where c.id = i.customer_id), 'system',
      upper(p.method) || ' ' || p.instrument_no || ' for ' || p.amount || ' BOUNCED: ' || btrim(p_in->>'reason') || '.', p_email);
  end if;
  return jsonb_build_object('ok', true, 'receipt_no', v_rc);
end $$;

-- purchase orders
create or replace function core.billing_po_add(p_email text, p_invoice bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i billing.invoice; v_date date; v_amt numeric; v_days int; v_no text := nullif(btrim(coalesce(p_in->>'po_number', '')), ''); v_file text := nullif(btrim(coalesce(p_in->>'file_key', '')), ''); v_id bigint;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin records purchase orders.'); end if;
  select * into i from billing.invoice where id = p_invoice;
  if i.id is null or i.status = 'cancelled' then return jsonb_build_object('error', 'Invoice not found.'); end if;
  begin
    v_date := nullif(p_in->>'po_date', '')::date; v_amt := round(nullif(replace(coalesce(p_in->>'amount', ''), ',', ''), '')::numeric, 2); v_days := coalesce(nullif(p_in->>'terms_days', '')::int, 30);
  exception when others then return jsonb_build_object('error', 'Check the date, amount and days.');
  end;
  if v_no is null or char_length(v_no) > 60 then return jsonb_build_object('error', 'Enter the PO number.'); end if;
  if v_date is null or v_date > current_date then return jsonb_build_object('error', 'Enter the PO date (not in the future).'); end if;
  if v_amt is null or v_amt <= 0 then return jsonb_build_object('error', 'Enter the PO amount.'); end if;
  if v_days < 0 or v_days > 365 then return jsonb_build_object('error', 'Payment terms are 0 to 365 days.'); end if;
  if v_file is not null and v_file !~ '^console/billing/[A-Za-z0-9._-]{1,120}$' then return jsonb_build_object('error', 'The PO file is not valid.'); end if;
  insert into billing.po (invoice_id, po_number, po_date, amount, file_key, terms_days, due_date, note, recorded_by)
  values (i.id, v_no, v_date, v_amt, v_file, v_days, greatest(v_date, i.issue_date) + v_days, left(nullif(btrim(p_in->>'note'), ''), 500), lower(p_email)) returning id into v_id;
  perform billing._log(p_email, 'recorded purchase order', i.number, jsonb_build_object('po', v_no, 'amount', v_amt, 'days', v_days));
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function core.billing_po_decide(p_email text, p_id bigint, p_accept boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o billing.po;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into o from billing.po where id = p_id for update;
  if o.id is null or o.status <> 'received' then return jsonb_build_object('error', 'Nothing to decide.'); end if;
  if not p_accept and char_length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('error', 'Say why it is not accepted.'); end if;
  update billing.po set status = case when p_accept then 'accepted' else 'rejected' end, decided_by = lower(p_email), decided_at = now(),
         note = coalesce(left(nullif(btrim(p_note), ''), 500), note) where id = o.id;
  if p_accept then update billing.invoice set due_date = o.due_date, po_number = o.po_number where id = o.invoice_id; end if;
  perform billing._log(p_email, case when p_accept then 'accepted purchase order' else 'rejected purchase order' end, o.po_number, jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ online payment (the customer, through the quote link)
create or replace function core.billing_online_start(p_token text, p_secret text, p_invoice bigint, p_provider text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p sales.quote_proof := sales._proved(p_token, p_secret); i billing.invoice; v_amt numeric; v_id text := encode(extensions.gen_random_bytes(12), 'hex');
begin
  if p.id is null then return jsonb_build_object('error', 'Please confirm your email again.'); end if;
  if p_provider not in ('razorpay', 'test') then return jsonb_build_object('error', 'Online payment is not available.'); end if;
  select i2.* into i from billing.invoice i2 join billing.customer c on c.id = i2.customer_id join sales.quote q on q.id = c.quote_id join sales.quote_link k on k.quote_id = q.id
   where i2.id = p_invoice and k.id = p.link_id and i2.status = 'open';
  if i.id is null then return jsonb_build_object('error', 'Nothing to pay on this invoice.'); end if;
  v_amt := (billing._money(i.id)->>'outstanding')::numeric;
  if v_amt <= 0 then return jsonb_build_object('error', 'Nothing is open on this invoice (payments may be waiting to clear).'); end if;
  insert into billing.online_order (public_id, invoice_id, link_id, amount, provider, email) values (v_id, i.id, p.link_id, v_amt, p_provider, p.email);
  return jsonb_build_object('ok', true, 'public_id', v_id, 'amount', v_amt, 'invoice', i.number, 'email', p.email,
    'name', (select coalesce(c.legal_name, c.name) from billing.customer c where c.id = i.customer_id));
end $$;

create or replace function core.billing_online_get(p_public_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(o) || jsonb_build_object('invoice', i.number, 'token', k.token) from billing.online_order o join billing.invoice i on i.id = o.invoice_id
    left join sales.quote_link k on k.id = o.link_id where o.public_id = p_public_id
$$;

create or replace function core.billing_online_set_ref(p_public_id text, p_ref text) returns void
language sql security definer set search_path = '' as $$
  update billing.online_order set provider_order_id = left(p_ref, 80) where public_id = p_public_id and status = 'created'
$$;

-- the gateway said it is paid: recorded once, cleared at once, receipt issued
create or replace function core.billing_online_complete(p_public_id text, p_payment_ref text, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o billing.online_order; v_id bigint; v_rc text; i billing.invoice;
begin
  select * into o from billing.online_order where public_id = p_public_id for update;
  if o.public_id is null then return jsonb_build_object('error', 'Unknown payment.'); end if;
  if o.status = 'paid' then return jsonb_build_object('ok', true, 'again', true); end if;
  if p_amount is null or round(p_amount, 2) <> o.amount then
    update billing.online_order set status = 'failed', fail_reason = 'amount mismatch ' || coalesce(p_amount::text, 'null') where public_id = o.public_id;
    return jsonb_build_object('error', 'The amount paid does not match.'); end if;
  select * into i from billing.invoice where id = o.invoice_id;
  v_rc := billing._next('RC', current_date);
  insert into billing.payment (invoice_id, method, amount, status, provider, provider_order_id, provider_payment_id, cleared_on, receipt_no, receipt_at, recorded_by, note)
  values (o.invoice_id, case when o.provider = 'test' then 'test' else 'online' end, o.amount, 'cleared', o.provider, o.provider_order_id, left(p_payment_ref, 80),
          current_date, v_rc, now(), 'customer:' || coalesce(o.email, '?'), case when o.provider = 'test' then 'TEST payment: no real money (demo gateway)' end)
  returning id into v_id;
  update billing.online_order set status = 'paid', payment_id = v_id where public_id = o.public_id;
  perform billing._refresh(o.invoice_id);
  perform console._log('customer:' || coalesce(o.email, '?'), 'billing', 'paid online' || case when o.provider = 'test' then ' (TEST)' else '' end, i.number,
    jsonb_build_object('amount', o.amount, 'receipt', v_rc));
  perform sales._event((select c.lead_id from billing.customer c where c.id = i.customer_id), 'system',
    'Paid online ' || o.amount || ' on ' || i.number || case when o.provider = 'test' then ' (TEST gateway, no real money)' else '' end || '. Receipt ' || v_rc || '.', 'customer');
  return jsonb_build_object('ok', true, 'receipt_no', v_rc);
end $$;

create or replace function core.billing_online_fail(p_public_id text, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update billing.online_order set status = 'failed', fail_reason = left(p_reason, 200) where public_id = p_public_id and status = 'created'
$$;

-- ------------------------------------------------------------ go-live: creates the institution and invites the main admin
create or replace function core.billing_golive(p_email text, p_id bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c billing.customer; q sales.quote; l sales.lead; v_ready jsonb; v_override text := nullif(btrim(coalesce(p_in->>'override', '')), '');
  v_slug text := lower(btrim(coalesce(p_in->>'web_address', ''))); v_plan text := coalesce(nullif(p_in->>'plan', ''), 'standard');
  v_admin text := lower(btrim(coalesce(nullif(p_in->>'admin_email', ''), ''))); v_admin_name text := btrim(coalesce(p_in->>'admin_name', ''));
  v_campuses jsonb := coalesce(p_in->'campuses', '[]'::jsonb); v_multi boolean; v_uni bigint; v_school bigint; v_first bigint; e jsonb; v_cs text; v_cn text;
  v_y int := case when extract(month from current_date) >= 4 then extract(year from current_date)::int else extract(year from current_date)::int - 1 end;
  v_kind text; v_mods jsonb := '{"twin": false, "fees": true, "library": true, "homework": true, "admissions": true, "hr": true, "transport": true}'::jsonb;
  v_org uuid; v_acc uuid; v_off bigint; v_slugs text[] := '{}'; v_taken text; n int := 0;
begin
  if not console._has(p_email, 'golive') then return jsonb_build_object('error', 'Only Onboarding, an Owner or an Admin starts an account.'); end if;
  select * into c from billing.customer where id = p_id for update;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  if c.live_at is not null then return jsonb_build_object('error', 'Already live.'); end if;
  select * into q from sales.quote where id = c.quote_id;
  select * into l from sales.lead where id = c.lead_id;
  v_ready := billing._ready(c.id);
  if not (v_ready->>'ready')::boolean then
    if v_override is null then return jsonb_build_object('error', 'Not ready: the go-live rule (' || array_to_string(q.golive_on, ', ') || ') is not met yet.'); end if;
    if not console._has(p_email, 'inst.manage') then return jsonb_build_object('error', 'Only an Owner or Admin can start an account before the rule is met.'); end if;
    if char_length(v_override) < 5 then return jsonb_build_object('error', 'Give the reason for starting early.'); end if;
  end if;
  if not exists (select 1 from core.plan where product_code = 'campustwin' and code = v_plan and active) then return jsonb_build_object('error', 'Choose a plan.'); end if;
  if v_admin = '' then v_admin := coalesce(l.contact_email, ''); end if;
  if v_admin !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('error', 'Enter the main admin''s email.'); end if;
  if v_admin_name = '' then v_admin_name := coalesce(c.contact_name, l.contact_name, ''); end if;
  if char_length(v_admin_name) < 2 then return jsonb_build_object('error', 'Enter the main admin''s name.'); end if;
  -- one email opens one record anywhere (as the console's leader login does)
  select coalesce((select 'a staff member' from public.staff where lower(email) = v_admin limit 1), (select 'a parent' from public.guardian where lower(email) = v_admin limit 1),
                  (select 'a student' from public.student where lower(email) = v_admin limit 1)) into v_taken;
  if v_taken is not null then return jsonb_build_object('error', v_admin || ' already signs in as ' || v_taken || ' somewhere. Use another email for the main admin.'); end if;
  v_multi := c.inst_type = 'university' or jsonb_array_length(v_campuses) > 1;
  v_kind := case when c.inst_type = 'school' then 'school' else 'college' end;
  -- the web addresses: format, free, not reserved
  v_slugs := array[v_slug] || coalesce((select array_agg(lower(btrim(x->>'web_address'))) from jsonb_array_elements(case when v_multi then v_campuses else '[]'::jsonb end) x), '{}');
  if exists (select 1 from unnest(v_slugs) s where s is null or s !~ '^[a-z0-9][a-z0-9-]{1,40}[a-z0-9]$') then
    return jsonb_build_object('error', 'Web addresses: 3 to 42 small letters, digits or dashes (not at the start or end).'); end if;
  if (select count(distinct s) from unnest(v_slugs) s) <> cardinality(v_slugs) then return jsonb_build_object('error', 'Every web address must be different.'); end if;
  select string_agg(s, ', ') into v_taken from unnest(v_slugs) s
   where exists (select 1 from public.school x where x.slug = s) or exists (select 1 from public.university x where x.slug = s) or exists (select 1 from core.reserved_name r where r.name = s);
  if v_taken is not null then return jsonb_build_object('error', 'Already taken or reserved: ' || v_taken || '.'); end if;
  if v_multi and jsonb_array_length(v_campuses) = 0 then return jsonb_build_object('error', 'Add the campuses.'); end if;

  if v_multi then
    insert into public.university (name, slug, modules) values (l.institution, v_slug, v_mods) returning id, org_id into v_uni, v_org;
    update public.university set plan = v_plan where id = v_uni;
    for e in select x from jsonb_array_elements(v_campuses) x loop
      v_cn := left(btrim(coalesce(e->>'name', '')), 160); v_cs := lower(btrim(e->>'web_address'));
      if char_length(v_cn) < 2 then raise exception 'Every campus needs a name.'; end if;
      insert into public.school (name, slug, code, university_id, modules, institution_type, plan)
      values (v_cn, v_cs, upper(v_cs), v_uni, v_mods, v_kind, v_plan) returning id into v_school;
      insert into public.academic_year (name, start_date, end_date, is_current, school_id)
      values (v_y || '-' || lpad(((v_y + 1) % 100)::text, 2, '0'), make_date(v_y, 4, 1), make_date(v_y + 1, 3, 31), true, v_school);
      v_first := coalesce(v_first, v_school); n := n + 1;
    end loop;
  else
    insert into public.school (name, slug, code, place, modules, institution_type, plan)
    values (l.institution, v_slug, upper(v_slug), l.city, v_mods, v_kind, v_plan) returning id, org_id into v_school, v_org;
    insert into public.academic_year (name, start_date, end_date, is_current, school_id)
    values (v_y || '-' || lpad(((v_y + 1) % 100)::text, 2, '0'), make_date(v_y, 4, 1), make_date(v_y + 1, 3, 31), true, v_school);
    v_first := v_school; n := 1;
  end if;
  if v_org is null then
    select coalesce((select org_id from public.university where id = v_uni), (select org_id from public.school where id = v_first)) into v_org;
  end if;
  select account_id into v_acc from core.organisation where id = v_org;
  -- the main admin: their first leader login, as the console's "Give a school leader access" does; they sign in with Google
  insert into public.staff (school_id, full_name, email, role) values (v_first, left(v_admin_name, 120), v_admin, 'principal');
  -- an Onboarding person who started it keeps the institution assigned to continue the set-up
  select officer_id into v_off from console.member where email = console._email(p_email) and status = 'active';
  if v_off is not null and console._has(p_email, 'inst.setup') then
    insert into public.support_assignment (officer_id, school_id, university_id) values (v_off, case when v_uni is null then v_first end, v_uni) on conflict do nothing;
  end if;
  update billing.customer set live_at = now(), live_by = lower(p_email), live_override = case when not (v_ready->>'ready')::boolean then v_override end,
         school_id = case when v_uni is null then v_first end, university_id = v_uni, account_id = v_acc, web_address = v_slug, plan_code = v_plan, main_admin_email = v_admin
   where id = c.id;
  update sales.lead set status = 'won', lost_reason = null, updated_at = now() where id = c.lead_id;
  perform sales._event(c.lead_id, 'status', 'WON: account live at ' || v_slug || ' (' || n || ' campus' || case when n = 1 then '' else 'es' end || ', plan ' || v_plan
    || '). Main admin invited: ' || v_admin || '. Go-live on: ' || coalesce(v_ready->>'by', 'early start: ' || v_override) || '.', p_email);
  perform billing._log(p_email, 'account went live', c.name, jsonb_build_object('web_address', v_slug, 'university', v_uni, 'school', v_first, 'campuses', n, 'plan', v_plan,
    'main_admin', v_admin, 'by', v_ready->>'by', 'override', v_override));
  return jsonb_build_object('ok', true, 'university_id', v_uni, 'school_id', v_first, 'campuses', n, 'web_address', v_slug, 'main_admin', v_admin);
exception when unique_violation then return jsonb_build_object('error', 'A web address or the admin email is already in use. Choose another.');
  when others then return jsonb_build_object('error', left(sqlerrm, 200));
end $$;

-- ------------------------------------------------------------ money pending, reminders, restriction
create or replace function core.billing_pending(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_days int := coalesce((billing._company()->>'restrict_after_days')::int, 15);
begin
  if not (console._has(p_email, 'money.view') or console._has(p_email, 'golive')) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'restrict_after_days', v_days, 'rows', coalesce((select jsonb_agg(x order by x->>'when') from (
    -- cheques / DDs not cleared (post-dated, waiting to deposit, deposited)
    select jsonb_build_object('kind', case when p.instrument_date > current_date then 'post-dated' when p.status = 'received' then 'to deposit' else 'deposited, not cleared' end,
             'customer_id', c.id, 'customer', c.name, 'live', c.live_at is not null, 'restricted', c.restricted, 'invoice_id', i.id, 'invoice', i.number, 'ref', 'pay:' || p.id,
             'what', upper(p.method) || ' ' || p.instrument_no || ', ' || p.bank, 'amount', p.amount, 'when', p.instrument_date,
             'reminder_due', p.instrument_date <= current_date + 3,
             'overdue_days', greatest(0, current_date - coalesce(c.latest_instrument_date, p.instrument_date))) x
      from billing.payment p join billing.invoice i on i.id = p.invoice_id join billing.customer c on c.id = i.customer_id
     where p.method in ('cheque', 'dd') and p.status in ('received', 'deposited')
    union all
    -- bounced and not paid again
    select jsonb_build_object('kind', 'bounced', 'customer_id', c.id, 'customer', c.name, 'live', c.live_at is not null, 'restricted', c.restricted, 'invoice_id', i.id, 'invoice', i.number,
             'ref', 'pay:' || p.id, 'what', upper(p.method) || ' ' || p.instrument_no || ': ' || coalesce(p.bounce_reason, '') || case when coalesce(p.bounce_charge, 0) > 0 then ', charge ' || p.bounce_charge else '' end,
             'amount', p.amount, 'when', p.bounced_on, 'reminder_due', true, 'overdue_days', current_date - p.bounced_on, 'can_restrict', current_date - p.bounced_on >= 0)
      from billing.payment p join billing.invoice i on i.id = p.invoice_id join billing.customer c on c.id = i.customer_id
     where p.status = 'bounced' and not exists (select 1 from billing.payment r where r.replaces_payment_id = p.id and r.status not in ('bounced', 'rejected')) and i.status = 'open'
    union all
    -- transfers waiting for Billing to confirm
    select jsonb_build_object('kind', 'transfer to confirm', 'customer_id', c.id, 'customer', c.name, 'live', c.live_at is not null, 'restricted', c.restricted, 'invoice_id', i.id,
             'invoice', i.number, 'ref', 'pay:' || p.id, 'what', 'UTR ' || p.utr, 'amount', p.amount, 'when', p.transfer_date, 'reminder_due', false, 'overdue_days', 0)
      from billing.payment p join billing.invoice i on i.id = p.invoice_id join billing.customer c on c.id = i.customer_id
     where p.method = 'transfer' and p.status = 'submitted'
    union all
    -- purchase orders: payment due on the PO terms
    select jsonb_build_object('kind', 'PO due', 'customer_id', c.id, 'customer', c.name, 'live', c.live_at is not null, 'restricted', c.restricted, 'invoice_id', i.id, 'invoice', i.number,
             'ref', 'po:' || o.id, 'what', 'PO ' || o.po_number || ', ' || o.terms_days || ' days', 'amount', (billing._money(i.id)->>'outstanding')::numeric, 'when', o.due_date,
             'reminder_due', o.due_date <= current_date + 7, 'overdue_days', greatest(0, current_date - o.due_date))
      from billing.po o join billing.invoice i on i.id = o.invoice_id join billing.customer c on c.id = i.customer_id
     where o.status = 'accepted' and i.status = 'open' and (billing._money(i.id)->>'outstanding')::numeric > 0
    union all
    -- invoices open with nothing waiting to clear
    select jsonb_build_object('kind', case when i.due_date < current_date then 'overdue' else 'unpaid' end, 'customer_id', c.id, 'customer', c.name, 'live', c.live_at is not null,
             'restricted', c.restricted, 'invoice_id', i.id, 'invoice', i.number, 'ref', 'inv:' || i.id, 'what', case when i.kind = 'proforma' then 'Proforma' else 'Tax invoice' end,
             'amount', (billing._money(i.id)->>'outstanding')::numeric, 'when', i.due_date, 'reminder_due', i.due_date <= current_date + 3, 'overdue_days', greatest(0, current_date - i.due_date))
      from billing.invoice i join billing.customer c on c.id = i.customer_id
     where i.status = 'open' and (billing._money(i.id)->>'outstanding')::numeric > 0
       and not exists (select 1 from billing.po o where o.invoice_id = i.id and o.status = 'accepted')
  ) t(x)), '[]'::jsonb),
  'last_reminders', coalesce((select jsonb_object_agg(ref, at) from (select ref, max(at) at from billing.reminder group by ref) r), '{}'::jsonb));
end $$;

create or replace function core.billing_reminder_done(p_email text, p_customer bigint, p_ref text, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not (console._has(p_email, 'money.manage') or console._has(p_email, 'golive')) then return jsonb_build_object('error', 'Not allowed.'); end if;
  if not exists (select 1 from billing.customer where id = p_customer) then return jsonb_build_object('error', 'Not found.'); end if;
  if coalesce(p_ref, '') !~ '^(inv|pay|po):[0-9]{1,12}$' then return jsonb_build_object('error', 'Unknown reminder.'); end if;
  insert into billing.reminder (customer_id, ref, note, by_email) values (p_customer, p_ref, left(nullif(btrim(p_note), ''), 500), lower(p_email));
  perform billing._log(p_email, 'reminded customer', (select name from billing.customer where id = p_customer), jsonb_build_object('ref', p_ref, 'note', p_note));
  return jsonb_build_object('ok', true);
end $$;

-- the "restricted access" flag (Owner, Admin, Billing). Recorded and shown; the read-only effect inside the product is not built (see the plan).
create or replace function core.billing_restrict(p_email text, p_customer bigint, p_on boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c billing.customer;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin restricts an account.'); end if;
  select * into c from billing.customer where id = p_customer for update;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  if c.live_at is null then return jsonb_build_object('error', 'The account is not live.'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then return jsonb_build_object('error', 'Give the reason.'); end if;
  if p_on = c.restricted then return jsonb_build_object('error', case when p_on then 'Already restricted.' else 'Not restricted.' end); end if;
  update billing.customer set restricted = p_on, restricted_at = now(), restricted_by = lower(p_email), restricted_reason = left(btrim(p_reason), 500) where id = c.id;
  perform billing._log(p_email, case when p_on then 'restricted access' else 'lifted restriction' end, c.name, jsonb_build_object('reason', p_reason));
  perform sales._event(c.lead_id, 'system', case when p_on then 'Access RESTRICTED (read-only): ' else 'Restriction lifted: ' end || btrim(p_reason) || '.', p_email);
  return jsonb_build_object('ok', true);
end $$;

-- the file a payment proof or PO points to may be opened by this person
create or replace function core.billing_file_ok(p_email text, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select console._has(p_email, 'money.view')
     and (exists (select 1 from billing.payment where proof_key = p_key) or exists (select 1 from billing.po where file_key = p_key))
$$;

-- ------------------------------------------------------------ grants: the console server only
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('billing', 'sales')
               or (n.nspname = 'core' and (p.proname like 'sales\_%' or p.proname like 'billing\_%')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
