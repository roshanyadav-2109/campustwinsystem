-- 0864 Fee merge, phase P2c (eternity-plans/fee-merge-plan.md gap G9; owner decisions D11, D12, D13 and Option B for Operations).
-- Builds on 0860 (Finance Basic), 0861 (books-off fee engine), 0862 (campus payers) and 0863 (fee extras). Works with the books on and
-- off: money reaches the ledger only through fin.collect_fee and fin._fee_journal (both branched in 0861), so Finance Basic posts nothing
-- and books keep posting exactly as before. Existing books-on behaviour does not change: no gateway is active until the office turns one
-- on, and the old Razorpay payment links keep making draft receipt vouchers where the books are on.
--
-- Editions (owner rule 7 Dec):
--   | feature                                   | school | college | university | Finance-only books |
--   | gateways, keys, test, activate (office)   | yes    | yes     | yes        | yes (no family pays online: no campus pages) |
--   | online fee orders (families, CampusTwin)  | yes    | yes     | yes        | no (families never come to Finance) |
--   | admission application fees (D12)          | yes    | yes     | yes        | no (the apply pages are CampusTwin's) |
--   | payment links (D13: Basic too)            | yes    | yes     | yes        | yes |
--   | Operations Basic                          | yes    | yes     | yes        | not a CampusTwin customer: nothing |
--
-- 1. G9 gateways. fin.gateway_setting (0331: one Razorpay row per org, for payment links) becomes one row per (org, provider, mode) for
--    the seven providers CampusTwin connects (src/core/payments: razorpay; the hosted connector's payu, cashfree, easebuzz, ccavenue, hdfc;
--    and the built-in test gateway). Public fields in config (the same names as CampusTwin's GATEWAY_FIELDS; Razorpay's key_id also in
--    key_id), secret fields only in ONE vault secret per row holding a JSON object, named 'finpay:<org>:<id>:<uuid>' (secret_id), like
--    CampusTwin's 'pay:<school>:<gateway>:<uuid>'; hints keeps the last 4 characters of each secret field. One active row per org takes new
--    online fee payments (active); enabled still means "payment links are on" for the Razorpay row. The old 'fin-rzp:<org>:<field>' vault
--    secrets are moved into the new secret once here. Nobody reads secrets back: the office writes them through fin.fee_gw_save_keys /
--    fin.gateway_save (security definer); only the service role reads them (fin.fee_gw_svc_keys, fin.gateway_svc_creds,
--    fin.fee_pay_order_for_gateway). Live keys need the organisation's name typed once, and the maker-checker rule 'master_edit' applies.
--    fin.gateway_profile: the gateway application and refund rules (CampusTwin's payment_profile, without PAN and bank as since 0261);
--    a live gateway is turned on only with an address and a phone or email (as CampusTwin's policy pages need). A test-mode gateway is
--    turned on only where every campus the books serve is a sample (demo) institution.
-- 2. Fee pay orders. fin.fee_pay_order (public_id: 24 hex, the id the provider adapters and CampusTwin's public routes use; kind 'fees':
--    a payer and the demands it pays, several at once; kind 'application': an applicant's admission fee, D12) and fin.fee_pay_event
--    (append-only). Statuses created / pending / paid / failed / expired / review as CampusTwin; refund fields; settlement fields.
--    fin.fee_pay_complete credits a fee order with a fin.fee_receipt of mode 'gateway' through fin.collect_fee (allocated to the order's
--    demand lines; books on: a receipt voucher into the gateway's settlement account, else the default bank account; books off: no
--    voucher, the next number of the receipt series). An application order makes a fin.fee_applicant_receipt numbered like CampusTwin's
--    (upper(public_id)); books on: a journal Dr settlement account / Cr 4140 "Application and admission fees". A test-mode payment never
--    reaches books that keep accounts (CampusTwin's test receipts never reached Finance either): with the books off it is a receipt marked
--    TEST, with the books on only the order is marked paid. When the receipt cannot be made (no settlement account, a closed approval
--    rule...) the order waits in review and the office makes it later (fin.fee_pay_retry) instead of the payment being lost. A refund
--    or chargeback at the gateway is recorded on the order; any part beyond the refund due puts the order in review so the office
--    records it in Fees (cancel or refund the receipt; the books follow the normal approval paths). Cron 'fin-pay-orders-expire' every
--    10 minutes: created orders 90 minutes past expiry -> expired; pending orders the bank never confirmed (3 days) -> review.
--    The provider adapters and the public payment routes stay in CampusTwin (Finance is for office staff only). P3 adds the
--    public.* wrappers with CampusTwin's existing names and signatures over these fin.* functions (service role only here):
--      fin.fee_pay_online_available, fin.fee_pay_order_create, fin.fee_pay_order_applicant, fin.fee_pay_order_for_gateway,
--      fin.fee_pay_log, fin.fee_pay_pending, fin.fee_pay_set_ref, fin.fee_pay_fail, fin.fee_pay_complete, fin.fee_pay_refund,
--      fin.fee_gw_svc_keys, fin.fee_pay_expire.
--    Office screens (Finance): fin.fee_gw_list / _add / _save_keys / _test_result / _activate / _remove, fin.gateway_profile_save,
--    fin.fee_pay_resolve, fin.fee_pay_retry.
-- 3. Payment links in Finance Basic (D13; P1 risk): fin.pay_link_receipt made a voucher, which Basic refuses. With the books off a paid
--    link now becomes a fee receipt (mode gateway) of the student whose party the link was for (fin.pay_link.fee_receipt_id). The old
--    Razorpay functions (gateway_get / _save / _remove / _note_test / _svc_creds; same signatures) work on the Razorpay row chosen by
--    fin._gw_link (the active one, else enabled, else live, else the newest); pay_link_draft and pay_link_receipt are text-patched.
-- 4. Operations Basic (owner Option B): every CampusTwin institution gets Operations Basic, free, on its OWN CampusTwin organisation
--    (Operations runs on the CampusTwin school: never a second Operations organisation). core.plan ops/ops_basic (price 0; library desk,
--    inventory, store and purchase; included_with 'campustwin'); core.subscription_basic_guard covers it (never chosen as a plan; leaving
--    it clears included_with). 0560 already counts a live CampusTwin subscription as Operations (core.account_subscribed / account_orgs):
--    that stays as it is, so nothing depends on the Basic row having been made; the row is the plan marker and the upgrade path. Office
--    access needs no grants: Operations reads it live from CampusTwin roles and position titles (app.ops_roles, 0314), so an office
--    position login (office role, or titles ops_head / inventory_head / librarian / warden ...) keeps its access when the person changes.
--    core.ensure_ops_basic(org) gives it; core.ensure_basic_subscriptions and the school / university sync call it only while
--    core.ops_basic_config.auto_provision is on (ships OFF); core.ops_basic_backfill is the separate owner-run backfill. The P2b link
--    ops_finance_fees is switched on for every account with Finance Basic (again here, and whenever Operations Basic is given).
-- Text patches (each anchor found exactly once or the migration stops): fin.collect_fee (the system may take a gateway receipt),
-- fin.pay_link_draft, fin.pay_link_receipt, core.subscription_basic_guard, core.ensure_basic_subscriptions, core._fin_basic_on_sync.
-- Replaced whole (defined once, 0331 / 0339, never patched since): fin.gateway_get, fin.gateway_save, fin.gateway_remove,
-- fin.gateway_note_test, fin.gateway_svc_creds. Self-test: scripts/test-0864.sql. Needs 0055, 0314, 0329-0341d, 0560-0581, 0860-0863.
-- Idempotent. No data is created except the moved vault secrets and the link switches for accounts that already run Finance Basic.
begin;

create temp table _patched (sig regprocedure primary key) on commit drop;
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  -- a function edited in several steps is only whole after the last: each step is stored unchecked and all are checked at the end
  perform set_config('check_function_bodies', 'off', true);
  execute replace(d, p_find, p_repl);
  perform set_config('check_function_bodies', 'on', true);
  insert into pg_temp._patched values (p_sig) on conflict do nothing;
end $$;

-- ================================================================ 1. gateways: one row per (org, provider, mode)
alter table fin.gateway_setting add column if not exists id bigint generated by default as identity;
alter table fin.gateway_setting add column if not exists label text;
alter table fin.gateway_setting add column if not exists config jsonb not null default '{}'::jsonb;
alter table fin.gateway_setting add column if not exists active boolean not null default false;
alter table fin.gateway_setting add column if not exists secret_id uuid;
alter table fin.gateway_setting add column if not exists created_at timestamptz not null default now();
alter table fin.gateway_setting alter column key_id drop not null;
alter table fin.gateway_setting alter column provider drop default;

do $$
declare c record; v_org smallint;
begin
  select attnum into v_org from pg_attribute where attrelid = 'fin.gateway_setting'::regclass and attname = 'org_id';
  if exists (select 1 from pg_constraint where conrelid = 'fin.gateway_setting'::regclass and contype = 'p' and conkey = array[v_org]) then
    alter table fin.gateway_setting drop constraint gateway_setting_pkey;
    alter table fin.gateway_setting add constraint gateway_setting_pkey primary key (id);
  end if;
  -- 0331's checks (Razorpay only, key id always there) go; the new ones are named gateway_setting_v2_*
  for c in select conname from pg_constraint where conrelid = 'fin.gateway_setting'::regclass and contype = 'c' and conname not like 'gateway\_setting\_v2\_%' loop
    execute format('alter table fin.gateway_setting drop constraint %I', c.conname);
  end loop;
end $$;
alter table fin.gateway_setting drop constraint if exists gateway_setting_v2_provider;
alter table fin.gateway_setting add constraint gateway_setting_v2_provider check (provider in ('test', 'razorpay', 'payu', 'cashfree', 'easebuzz', 'ccavenue', 'hdfc'));
alter table fin.gateway_setting drop constraint if exists gateway_setting_v2_mode;
alter table fin.gateway_setting add constraint gateway_setting_v2_mode check (mode in ('test', 'live') and (provider <> 'test' or mode = 'test'));
alter table fin.gateway_setting drop constraint if exists gateway_setting_v2_key;
alter table fin.gateway_setting add constraint gateway_setting_v2_key check (key_id is null or (provider = 'razorpay' and key_id ~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$' and key_id like 'rzp_' || mode || '\_%'));
alter table fin.gateway_setting drop constraint if exists gateway_setting_v2_text;
alter table fin.gateway_setting add constraint gateway_setting_v2_text check ((label is null or char_length(label) <= 60) and octet_length(config::text) <= 4000 and jsonb_typeof(config) = 'object');
create unique index if not exists gateway_setting_kind on fin.gateway_setting (org_id, provider, mode);
create unique index if not exists gateway_setting_active on fin.gateway_setting (org_id) where active;

-- the rows of an organisation whose plan has ended are read-only to people (0325 write guard); this one-off data change is not theirs
do $$ begin
  if exists (select 1 from pg_trigger where tgrelid = 'fin.gateway_setting'::regclass and tgname = 'write_guard') then
    alter table fin.gateway_setting disable trigger write_guard;
  end if;
end $$;

-- Razorpay's key id is public: in config as well, the name CampusTwin's adapter reads
update fin.gateway_setting set config = config || jsonb_build_object('key_id', key_id)
 where provider = 'razorpay' and key_id is not null and (config ->> 'key_id') is distinct from key_id;

-- the old per-field secrets 'fin-rzp:<org>:<field>' (one Razorpay row per org until now) -> one JSON secret 'finpay:<org>:<id>:<uuid>'
do $$
declare g record; v jsonb; v_id uuid;
begin
  for g in select s.id, s.org_id from fin.gateway_setting s where s.secret_id is null loop
    select coalesce(jsonb_object_agg(substr(ds.name, length('fin-rzp:' || g.org_id || ':') + 1), ds.decrypted_secret), '{}'::jsonb) into v
      from vault.decrypted_secrets ds where ds.name like 'fin-rzp:' || g.org_id || ':%' and ds.decrypted_secret is not null;
    if v <> '{}'::jsonb then
      v_id := vault.create_secret(v::text, 'finpay:' || g.org_id || ':' || g.id || ':' || gen_random_uuid(), 'Eternity Finance: payment gateway keys');
      update fin.gateway_setting set secret_id = v_id where id = g.id;
      delete from vault.secrets where name like 'fin-rzp:' || g.org_id || ':%';
    end if;
  end loop;
end $$;
do $$ begin
  if exists (select 1 from pg_trigger where tgrelid = 'fin.gateway_setting'::regclass and tgname = 'write_guard') then
    alter table fin.gateway_setting enable trigger write_guard;
  end if;
end $$;

-- the gateway application (CampusTwin's payment_profile; PAN and bank details are collected by the gateway itself, as since 0261)
create table if not exists fin.gateway_profile (
  org_id               uuid primary key references core.organisation(id) on delete cascade,
  legal_name           text check (legal_name is null or char_length(legal_name) <= 160),
  entity_type          text check (entity_type is null or entity_type in ('trust', 'society', 'company', 'section8', 'government', 'proprietor', 'partnership', 'other')),
  registration_no      text check (registration_no is null or char_length(registration_no) <= 60),
  gstin                text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  contact_name         text check (contact_name is null or char_length(contact_name) <= 100),
  contact_phone        text check (contact_phone is null or char_length(contact_phone) <= 20),
  contact_email        text check (contact_email is null or char_length(contact_email) <= 200),
  address              text check (address is null or char_length(address) <= 400),
  admission_refundable boolean not null default false,
  refund_days          int not null default 15 check (refund_days between 1 and 90),
  hostel_rule          text check (hostel_rule is null or char_length(hostel_rule) <= 400),
  transport_rule       text check (transport_rule is null or char_length(transport_rule) <= 400),
  extra_terms          text check (extra_terms is null or char_length(extra_terms) <= 2000),
  grievance_name       text check (grievance_name is null or char_length(grievance_name) <= 100),
  updated_by           uuid,
  updated_at           timestamptz not null default now()
);

-- ================================================================ 2. orders, events, applicant receipts
create table if not exists fin.fee_pay_order (
  id                   bigint generated always as identity primary key,
  org_id               uuid not null references core.organisation(id) on delete cascade,
  public_id            text not null unique default encode(extensions.gen_random_bytes(12), 'hex') check (public_id ~ '^[a-f0-9]{24}$'),
  kind                 text not null default 'fees' check (kind in ('fees', 'application')),
  gateway_id           bigint not null references fin.gateway_setting(id) on delete restrict,
  provider             text not null,
  mode                 text not null check (mode in ('live', 'test')),
  payer_id             bigint,
  demand_ids           bigint[],
  campus_school_id     bigint,                -- the CampusTwin campus (the payer's, or the applicant's)
  enquiry_id           bigint,                -- CampusTwin's admission enquiry (application fee)
  applicant_name       text check (applicant_name is null or char_length(applicant_name) <= 120),
  created_by           uuid,
  payer_name           text check (payer_name is null or char_length(payer_name) <= 120),
  payer_email          text check (payer_email is null or char_length(payer_email) <= 200),
  payer_phone          text check (payer_phone is null or char_length(payer_phone) <= 20),
  amount               numeric(15,2) not null check (amount > 0),
  currency             text not null default 'INR' check (currency = 'INR'),
  provider_order_id    text check (provider_order_id is null or char_length(provider_order_id) <= 120),
  provider_payment_id  text check (provider_payment_id is null or char_length(provider_payment_id) <= 120),
  status               text not null default 'created' check (status in ('created', 'pending', 'paid', 'failed', 'expired', 'review')),
  failure_reason       text check (failure_reason is null or char_length(failure_reason) <= 200),
  received_amount      numeric(15,2),
  credited_amount      numeric(15,2),
  refund_due           numeric(15,2) not null default 0 check (refund_due >= 0),
  refunded_amount      numeric(15,2) not null default 0 check (refunded_amount >= 0),
  method               text check (method is null or char_length(method) <= 40),
  gateway_fee          numeric(15,2),
  settlement_ref       text check (settlement_ref is null or char_length(settlement_ref) <= 80),
  settled_on           date,
  receipt_id           bigint,
  applicant_receipt_id bigint,
  created_at           timestamptz not null default now(),
  expires_at           timestamptz not null default now() + interval '30 minutes',
  paid_at              timestamptz,
  unique (org_id, id),
  foreign key (org_id, payer_id) references fin.payer (org_id, id),
  foreign key (org_id, receipt_id) references fin.fee_receipt (org_id, id),
  check ((kind = 'fees' and payer_id is not null and coalesce(cardinality(demand_ids), 0) > 0)
      or (kind = 'application' and enquiry_id is not null and campus_school_id is not null and payer_id is null))
);
create index if not exists fee_pay_order_org on fin.fee_pay_order (org_id, created_at desc);
create index if not exists fee_pay_order_payer on fin.fee_pay_order (payer_id, status) where payer_id is not null;
create index if not exists fee_pay_order_demands on fin.fee_pay_order using gin (demand_ids) where status in ('created', 'pending');
create index if not exists fee_pay_order_enquiry on fin.fee_pay_order (org_id, enquiry_id) where enquiry_id is not null;
create index if not exists fee_pay_order_open on fin.fee_pay_order (expires_at) where status in ('created', 'pending');
create index if not exists fee_pay_order_attention on fin.fee_pay_order (org_id) where status = 'review' or refund_due > 0;
create unique index if not exists fee_pay_order_provider_order on fin.fee_pay_order (provider, provider_order_id) where provider_order_id is not null;
create unique index if not exists fee_pay_order_provider_payment on fin.fee_pay_order (provider, provider_payment_id) where provider_payment_id is not null;

create table if not exists fin.fee_pay_event (
  id       bigint generated always as identity primary key,
  org_id   uuid not null references core.organisation(id) on delete cascade,
  order_id bigint,
  kind     text not null check (char_length(kind) between 1 and 40),
  detail   jsonb not null default '{}'::jsonb,
  at       timestamptz not null default now(),
  foreign key (org_id, order_id) references fin.fee_pay_order (org_id, id) on delete cascade
);
create index if not exists fee_pay_event_order on fin.fee_pay_event (order_id, at);
create index if not exists fee_pay_event_org on fin.fee_pay_event (org_id, at desc);
create or replace function fin._fee_pay_event_append_only() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'The payment log cannot be changed'; end $$;
drop trigger if exists fee_pay_event_append_only on fin.fee_pay_event;
create trigger fee_pay_event_append_only before update or delete on fin.fee_pay_event for each row
  when (pg_trigger_depth() = 0) execute function fin._fee_pay_event_append_only();

create table if not exists fin.fee_applicant_receipt (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  order_id         bigint not null unique,
  campus_school_id bigint not null,
  enquiry_id       bigint not null,
  applicant_name   text check (applicant_name is null or char_length(applicant_name) <= 120),
  number           text not null check (char_length(number) between 1 and 40),
  receipt_date     date not null,
  amount           numeric(15,2) not null check (amount > 0),
  mode             text not null default 'gateway' check (mode = 'gateway'),
  reference        text check (reference is null or char_length(reference) <= 80),
  account_id       bigint,
  voucher_id       bigint,
  is_test          boolean not null default false,
  status           text not null default 'posted' check (status in ('posted', 'refunded')),
  created_at       timestamptz not null default now(),
  unique (org_id, id), unique (org_id, number),
  foreign key (org_id, order_id) references fin.fee_pay_order (org_id, id),
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id)
);
create index if not exists fee_applicant_receipt_day on fin.fee_applicant_receipt (org_id, receipt_date desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'fee_pay_order_applicant_receipt_fk') then
    alter table fin.fee_pay_order add constraint fee_pay_order_applicant_receipt_fk foreign key (org_id, applicant_receipt_id)
      references fin.fee_applicant_receipt (org_id, id) deferrable initially deferred;
  end if;
end $$;

-- payment links: the fee receipt a paid link became (Finance Basic)
alter table fin.pay_link add column if not exists fee_receipt_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pay_link_fee_receipt_fk') then
    alter table fin.pay_link add constraint pay_link_fee_receipt_fk foreign key (org_id, fee_receipt_id) references fin.fee_receipt (org_id, id) deferrable initially deferred;
  end if;
end $$;

-- row security: settings only through functions (no direct read, as 0331); orders, events and applicant receipts for the fee office
alter table fin.gateway_profile enable row level security;
alter table fin.fee_pay_order enable row level security;
alter table fin.fee_pay_event enable row level security;
alter table fin.fee_applicant_receipt enable row level security;
drop policy if exists gateway_profile_read on fin.gateway_profile;
create policy gateway_profile_read on fin.gateway_profile for select to authenticated using (fin._bank_secret_admin(org_id) or fin.has_role(org_id, 'accountant'));
drop policy if exists fee_pay_order_read on fin.fee_pay_order;
create policy fee_pay_order_read on fin.fee_pay_order for select to authenticated using (fin._fee_read(org_id));
drop policy if exists fee_pay_event_read on fin.fee_pay_event;
create policy fee_pay_event_read on fin.fee_pay_event for select to authenticated using (fin._fee_all(org_id));
drop policy if exists fee_applicant_receipt_read on fin.fee_applicant_receipt;
create policy fee_applicant_receipt_read on fin.fee_applicant_receipt for select to authenticated using (fin._fee_read(org_id));
revoke all on fin.gateway_profile, fin.fee_pay_order, fin.fee_pay_event, fin.fee_applicant_receipt from public, anon, authenticated;
grant select on fin.gateway_profile, fin.fee_pay_order, fin.fee_pay_event, fin.fee_applicant_receipt to authenticated;
grant all on fin.gateway_profile, fin.fee_pay_order, fin.fee_pay_event, fin.fee_applicant_receipt to service_role;
do $$ declare t text; begin
  foreach t in array array['gateway_profile', 'fee_pay_order', 'fee_pay_event', 'fee_applicant_receipt'] loop
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;
-- a payment that arrived must always be recordable (as billing is, 0325): the order and its log are never read-only
drop trigger if exists write_guard on fin.fee_pay_order;
drop trigger if exists write_guard on fin.fee_pay_event;

-- ================================================================ 3. helpers
-- a fee function run by the system (no signed-in person; the caller raised fin.system), e.g. a payment completed from the gateway
create or replace function fin._fee_system() returns boolean
language sql stable set search_path = '' as $$
  select auth.uid() is null and coalesce(current_setting('fin.system', true), '') = '1'
$$;

-- the fields of each provider (CampusTwin src/core/payments/choices.ts GATEWAY_FIELDS; Razorpay as razorpay.ts)
create or replace function fin._gw_fields(p_provider text) returns jsonb
language sql immutable set search_path = '' as $$
  select (case p_provider
    when 'razorpay' then '{"public": ["key_id"], "secret": ["key_secret", "webhook_secret"], "required": ["key_secret"]}'
    when 'payu'     then '{"public": ["key"], "secret": ["salt"], "required": ["salt"]}'
    when 'cashfree' then '{"public": ["app_id"], "secret": ["secret_key"], "required": ["secret_key"]}'
    when 'ccavenue' then '{"public": ["merchant_id", "access_code"], "secret": ["working_key"], "required": ["working_key"]}'
    when 'hdfc'     then '{"public": ["merchant_id", "reseller_id"], "secret": ["api_key"], "required": ["api_key"]}'
    when 'easebuzz' then '{"public": ["key"], "secret": ["salt"], "required": ["salt"]}'
    when 'test'     then '{"public": [], "secret": [], "required": []}'
  end)::jsonb
$$;

-- every key a payment needs is saved (secret fields are known by their hints; their values are never read here)
create or replace function fin._gw_ready(g fin.gateway_setting) returns boolean
language sql stable set search_path = '' as $$
  select g.provider = 'test' or (
    g.secret_id is not null
    and not exists (select 1 from jsonb_array_elements_text(fin._gw_fields(g.provider) -> 'public') f where coalesce(g.config ->> f, '') = '')
    and not exists (select 1 from jsonb_array_elements_text(fin._gw_fields(g.provider) -> 'required') f where not (coalesce(g.hints, '{}'::jsonb) ? f)))
$$;

-- the Razorpay row the payment links use
create or replace function fin._gw_link(p_org uuid) returns setof fin.gateway_setting
language sql stable security definer set search_path = '' as $$
  select * from fin.gateway_setting where org_id = p_org and provider = 'razorpay'
   order by active desc, enabled desc, (mode = 'live') desc, updated_at desc, id desc limit 1
$$;

-- the secret fields of one row, decrypted (service paths only)
create or replace function fin._gw_keys(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select ds.decrypted_secret::jsonb from fin.gateway_setting g join vault.decrypted_secrets ds on ds.id = g.secret_id
                    where g.id = p_id and ds.name like 'finpay:' || g.org_id || ':' || g.id || ':%'), '{}'::jsonb)
$$;

-- write secret fields (blank ones keep what is saved); hints keep the last 4 characters
create or replace function fin._gw_keys_put(p_id bigint, p_vals jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting; v jsonb; h jsonb; k text; x text; n int := 0;
begin
  select * into g from fin.gateway_setting where id = p_id for update;
  if g.id is null then raise exception 'Unknown gateway'; end if;
  v := fin._gw_keys(p_id); h := coalesce(g.hints, '{}'::jsonb);
  for k, x in select e.key, e.value from jsonb_each_text(coalesce(p_vals, '{}'::jsonb)) e loop
    x := btrim(coalesce(x, ''));
    continue when x = '';
    if char_length(x) > 200 or x ~ '\s' then raise exception 'A secret looks wrong: paste it exactly as the gateway shows it'; end if;
    v := v || jsonb_build_object(k, x); h := h || jsonb_build_object(k, right(x, 4)); n := n + 1;
  end loop;
  if n = 0 then return; end if;
  if g.secret_id is null then
    g.secret_id := vault.create_secret(v::text, 'finpay:' || g.org_id || ':' || g.id || ':' || gen_random_uuid(), 'Eternity Finance: payment gateway keys');
  else
    perform vault.update_secret(g.secret_id, v::text);
  end if;
  update fin.gateway_setting set secret_id = g.secret_id, hints = h, tested_at = null, tested_ok = null, updated_by = auth.uid(), updated_at = now() where id = g.id;
end $$;

-- "Application and admission fees" (books on): made under Income when missing
create or replace function fin._fee_app_account(p_org uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; par bigint;
begin
  select id into v from fin.account where org_id = p_org and code = '4140';
  if v is null then
    select id into par from fin.account where org_id = p_org and code = '4000';
    insert into fin.account (org_id, code, name, root_type, parent_id) values (p_org, '4140', 'Application and admission fees', 'income', par)
    on conflict (org_id, code) do nothing;
    select id into v from fin.account where org_id = p_org and code = '4140';
  end if;
  return v;
end $$;

-- ================================================================ 4. fin.collect_fee: the system may take a gateway receipt (and date it the day it was paid)
select pg_temp._patch('fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text)',
  E'  if not fin._fee_collect(p_org) then raise exception ''You cannot collect fees''; end if;\n',
  E'  if not (fin._fee_collect(p_org) or (fin._fee_system() and p_mode = ''gateway'')) then raise exception ''You cannot collect fees''; end if;   -- 0864: or an online payment\n');
select pg_temp._patch('fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text)',
  E'  if not fin._fee_setup(p_org) and v_date <> fin.today() then raise exception ''Cashiers can only take receipts dated today''; end if;\n',
  E'  if not fin._fee_setup(p_org) and not fin._fee_system() and v_date <> fin.today() then raise exception ''Cashiers can only take receipts dated today''; end if;   -- 0864\n');

-- ================================================================ 5. the old Razorpay (payment link) functions on the new rows
create or replace function fin.gateway_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s fin.gateway_setting;
begin
  if auth.uid() is null or not (fin._bank_secret_admin(p_org) or fin.has_role(p_org, 'accountant')) then raise exception 'Not allowed'; end if;
  select * into s from fin._gw_link(p_org);
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'mode', s.mode, 'key_id', s.key_id, 'hints', s.hints, 'enabled', s.enabled,
    'receipt_account', s.receipt_account, 'tested_at', s.tested_at, 'tested_ok', s.tested_ok);
end $$;

create or replace function fin.gateway_save(p_org uuid, p_key_id text, p_key_secret text, p_webhook_secret text, p_receipt_account bigint, p_enabled boolean, p_confirm text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare s fin.gateway_setting; v_mode text; v_org text; v_appr bigint; v_id bigint;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can connect the payment gateway'; end if;
  v_mode := case when p_key_id ~ '^rzp_test_' then 'test' when p_key_id ~ '^rzp_live_' then 'live' end;
  if v_mode is null or p_key_id !~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$' then raise exception 'The key id looks like rzp_test_xxxx or rzp_live_xxxx'; end if;
  if p_receipt_account is not null and not exists (select 1 from fin.account where org_id = p_org and id = p_receipt_account and account_type in ('bank', 'cash') and active) then
    raise exception 'Choose an active bank or cash account for link payments';
  end if;
  select * into s from fin.gateway_setting where org_id = p_org and provider = 'razorpay' and mode = v_mode;
  select o.name into v_org from core.organisation o where o.id = p_org;
  if v_mode = 'live' and s.id is null and btrim(coalesce(p_confirm, '')) is distinct from v_org then
    raise exception 'To use live keys, type the organisation name exactly to confirm that real fee payments will be collected';
  end if;
  v_appr := fin.approval_request(p_org, 'master_edit', 'gateway', null, 'Change the payment gateway connection',
            jsonb_build_object('hash', encode(extensions.digest(convert_to(concat_ws('|', p_key_id, p_key_secret, p_webhook_secret, p_receipt_account, p_enabled), 'utf8'), 'sha256'), 'hex')));
  if v_appr is not null then return 'pending:' || v_appr; end if;
  if (s.id is null or s.secret_id is null) and btrim(coalesce(p_key_secret, '')) = '' then raise exception 'Enter the key secret'; end if;
  insert into fin.gateway_setting (org_id, provider, mode, key_id, config, receipt_account, enabled, updated_by, updated_at)
  values (p_org, 'razorpay', v_mode, p_key_id, jsonb_build_object('key_id', p_key_id), p_receipt_account, coalesce(p_enabled, true), auth.uid(), now())
  on conflict (org_id, provider, mode) do update set key_id = excluded.key_id, config = fin.gateway_setting.config || excluded.config,
    receipt_account = excluded.receipt_account, enabled = excluded.enabled, tested_at = null, tested_ok = null, updated_by = auth.uid(), updated_at = now()
  returning id into v_id;
  perform fin._gw_keys_put(v_id, jsonb_build_object('key_secret', p_key_secret, 'webhook_secret', p_webhook_secret));
  return null;
end $$;

create or replace function fin.gateway_remove(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s fin.gateway_setting;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can disconnect the payment gateway'; end if;
  delete from vault.secrets where name like fin._gw_secret(p_org, '') || '%';   -- anything left of the old naming
  select * into s from fin._gw_link(p_org);
  if not found then return; end if;
  if exists (select 1 from fin.fee_pay_order o where o.gateway_id = s.id) then
    raise exception 'Online fee payments came in through these keys, so they are kept. Switch payment links off, or replace the keys';
  end if;
  if s.secret_id is not null then delete from vault.secrets where id = s.secret_id; end if;
  delete from fin.gateway_setting where id = s.id;
end $$;

create or replace function fin.gateway_note_test(p_org uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Not allowed'; end if;
  update fin.gateway_setting set tested_at = now(), tested_ok = coalesce(p_ok, false) where id = (select id from fin._gw_link(p_org));
end $$;

-- Service role only (the Worker): the link row's secrets, decrypted for one call.
create or replace function fin.gateway_svc_creds(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s fin.gateway_setting;
begin
  select * into s from fin._gw_link(p_org);
  if not found then return null; end if;
  return jsonb_build_object('mode', s.mode, 'key_id', s.key_id, 'enabled', s.enabled, 'secrets', fin._gw_keys(s.id));
end $$;

select pg_temp._patch('fin.pay_link_draft(uuid, bigint, bigint, text, text, text, numeric, text, timestamp with time zone, text, text)',
  E'  select * into s from fin.gateway_setting where org_id = p_org;\n',
  E'  select * into s from fin._gw_link(p_org);   -- 0864: the Razorpay row of the links\n');

-- Finance Basic (books off): a paid link becomes a fee receipt of the student the link was for (no voucher)
select pg_temp._patch('fin.pay_link_receipt(bigint, bigint)',
  E'declare l fin.pay_link; s fin.gateway_setting; v_acct bigint; v_id bigint; v_due numeric;\n',
  E'declare l fin.pay_link; s fin.gateway_setting; v_acct bigint; v_id bigint; v_due numeric; v_payer bigint;\n');
select pg_temp._patch('fin.pay_link_receipt(bigint, bigint)',
  E'  select * into s from fin.gateway_setting where org_id = l.org_id;\n',
  E'  if not fin.books_on(l.org_id) then   -- Finance Basic (0864): a fee receipt, no voucher\n'
  || E'    if l.fee_receipt_id is not null then return l.fee_receipt_id; end if;\n'
  || E'    select p.id into v_payer from fin.payer p where p.org_id = l.org_id and p.party_id = l.party_id;\n'
  || E'    if v_payer is null then raise exception ''Finance Basic keeps fees only: make the link for a student (payer) to turn it into a fee receipt''; end if;\n'
  || E'    v_id := fin.collect_fee(l.org_id, v_payer, l.paid_amount, ''gateway'', least((coalesce(l.paid_at, now()) at time zone ''Asia/Kolkata'')::date, fin.today()),\n'
  || E'                            left(coalesce(l.payment_id, l.reference_id), 80), null, null, null, null, ''Payment link'', null,\n'
  || E'                            left(''Payment link '' || l.reference_id || '' - '' || l.description, 300));\n'
  || E'    update fin.pay_link set fee_receipt_id = v_id where id = l.id;\n'
  || E'    return v_id;\n  end if;\n'
  || E'  select * into s from fin._gw_link(l.org_id);   -- 0864: the Razorpay row of the links\n');

-- ================================================================ 6. gateway settings (Finance > Fees > Gateways; the office)
create or replace function fin.fee_gw_list(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (fin._bank_secret_admin(p_org) or fin.has_role(p_org, 'accountant')) then raise exception 'Not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', g.id, 'provider', g.provider, 'label', g.label, 'mode', g.mode, 'active', g.active, 'enabled', g.enabled,
      'config', g.config || case when g.key_id is not null then jsonb_build_object('key_id', g.key_id) else '{}'::jsonb end,
      'hints', coalesce(g.hints, '{}'::jsonb), 'ready', fin._gw_ready(g), 'receipt_account', g.receipt_account,
      'tested_at', g.tested_at, 'tested_ok', g.tested_ok, 'updated_at', g.updated_at,
      'orders', (select count(*) from fin.fee_pay_order o where o.gateway_id = g.id)) order by g.active desc, g.provider, g.mode)
    from fin.gateway_setting g where g.org_id = p_org), '[]'::jsonb);
end $$;

create or replace function fin.fee_gw_add(p_org uuid, p_provider text, p_mode text, p_label text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; v_mode text := case when p_provider = 'test' then 'test' when p_mode = 'test' then 'test' else 'live' end;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can add a payment gateway'; end if;
  if fin._gw_fields(p_provider) is null then raise exception 'Choose a gateway'; end if;
  if exists (select 1 from fin.gateway_setting g where g.org_id = p_org and g.provider = p_provider and g.mode = v_mode) then
    raise exception 'This gateway is already added in this mode';
  end if;
  insert into fin.gateway_setting (org_id, provider, mode, label, enabled, updated_by, updated_at)
  values (p_org, p_provider, v_mode, nullif(left(btrim(coalesce(p_label, '')), 60), ''), p_provider = 'razorpay', auth.uid(), now())
  returning id into v;
  insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'gateway_added', jsonb_build_object('gateway', v, 'provider', p_provider, 'mode', v_mode, 'by', auth.uid()));
  return v;
end $$;

-- Keys: public fields to config, secret fields only to the vault (blank keeps what is saved). Answers 'pending:<id>' when a second person
-- must approve the change (fin.approval_request 'master_edit'); it is made after the approval, by saving again.
create or replace function fin.fee_gw_save_keys(p_org uuid, p_id bigint, p_config jsonb, p_secret jsonb, p_receipt_account bigint default null,
                                                p_confirm text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting; f jsonb; v_cfg jsonb := '{}'::jsonb; k text; x text; v_org text; v_appr bigint;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can change gateway keys'; end if;
  select * into g from fin.gateway_setting where id = p_id and org_id = p_org for update;
  if g.id is null then raise exception 'Unknown gateway'; end if;
  if g.provider = 'test' then raise exception 'The test gateway needs no keys'; end if;
  f := fin._gw_fields(g.provider);
  if jsonb_typeof(coalesce(p_config, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_secret, '{}'::jsonb)) <> 'object' then raise exception 'Bad keys'; end if;
  for k, x in select e.key, e.value from jsonb_each_text(coalesce(p_config, '{}'::jsonb)) e loop
    if not ((f -> 'public') ? k) then raise exception 'Unknown field %', k; end if;
    x := btrim(coalesce(x, ''));
    continue when x = '';
    if char_length(x) > 200 or x ~ '\s' then raise exception 'Enter % exactly as the gateway shows it', replace(k, '_', ' '); end if;
    v_cfg := v_cfg || jsonb_build_object(k, x);
  end loop;
  for k in select e.key from jsonb_each_text(coalesce(p_secret, '{}'::jsonb)) e loop
    if not ((f -> 'secret') ? k) then raise exception 'Unknown field %', k; end if;
  end loop;
  if g.provider = 'razorpay' and v_cfg ? 'key_id' and (v_cfg ->> 'key_id' !~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$' or v_cfg ->> 'key_id' not like 'rzp_' || g.mode || '\_%') then
    raise exception 'This gateway is in % mode: the key id starts rzp_%_', g.mode, g.mode;
  end if;
  if p_receipt_account is not null and not exists (select 1 from fin.account a where a.org_id = p_org and a.id = p_receipt_account and a.account_type in ('bank', 'cash') and a.active) then
    raise exception 'Choose an active bank or cash account the payments settle into';
  end if;
  select o.name into v_org from core.organisation o where o.id = p_org;
  if g.mode = 'live' and g.secret_id is null and btrim(coalesce(p_confirm, '')) is distinct from v_org then
    raise exception 'To use live keys, type the organisation name exactly to confirm that real fee payments will be collected';
  end if;
  v_appr := fin.approval_request(p_org, 'master_edit', 'gateway:' || g.id, null, 'Change the keys of a payment gateway',
            jsonb_build_object('hash', encode(extensions.digest(convert_to(concat_ws('|', g.id, v_cfg::text, coalesce(p_secret, '{}'::jsonb)::text, p_receipt_account), 'utf8'), 'sha256'), 'hex')));
  if v_appr is not null then return 'pending:' || v_appr; end if;
  update fin.gateway_setting set config = config || v_cfg,
         key_id = case when provider = 'razorpay' then coalesce(v_cfg ->> 'key_id', key_id) else key_id end,
         receipt_account = p_receipt_account, tested_at = null, tested_ok = null, updated_by = auth.uid(), updated_at = now()
   where id = g.id;
  perform fin._gw_keys_put(g.id, p_secret);
  select * into g from fin.gateway_setting where id = g.id;
  if g.secret_id is null or exists (select 1 from jsonb_array_elements_text(f -> 'required') r where not (coalesce(g.hints, '{}'::jsonb) ? r)) then
    raise exception 'Enter the secret key fields too';
  end if;
  insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'keys_changed', jsonb_build_object('gateway', g.id, 'by', auth.uid()));
  return null;
end $$;

create or replace function fin.fee_gw_test_result(p_org uuid, p_id bigint, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Not allowed'; end if;
  update fin.gateway_setting set tested_at = now(), tested_ok = coalesce(p_ok, false) where id = p_id and org_id = p_org;
  if not found then raise exception 'Unknown gateway'; end if;
end $$;

-- One gateway takes new online fee payments (null: online payment off).
create or replace function fin.fee_gw_activate(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting; pr fin.gateway_profile;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can switch online payment'; end if;
  if p_id is not null then
    select * into g from fin.gateway_setting where id = p_id and org_id = p_org for update;
    if g.id is null then raise exception 'Unknown gateway'; end if;
    if not fin._gw_ready(g) then raise exception 'Save the gateway keys first'; end if;
    if g.mode = 'test' and exists (select 1 from unnest(fin._link_my_schools(p_org)) x join public.school s on s.id = x where not coalesce(s.is_sample, false)) then
      raise exception 'Test mode is for trying the gateway out: switch on the live gateway for families';
    end if;
    if g.mode = 'live' then
      select * into pr from fin.gateway_profile where org_id = p_org;
      if coalesce(btrim(pr.address), '') = '' or (coalesce(btrim(pr.contact_phone), '') = '' and coalesce(btrim(pr.contact_email), '') = '') then
        raise exception 'Fill the gateway application first (address and phone or email): the payment policy pages show them';
      end if;
    end if;
  end if;
  update fin.gateway_setting set active = false, updated_at = now() where org_id = p_org and active and id is distinct from p_id;
  if p_id is not null then update fin.gateway_setting set active = true, enabled = true, updated_by = auth.uid(), updated_at = now() where id = p_id; end if;
  insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'gateway_active', jsonb_build_object('gateway', p_id, 'by', auth.uid()));
end $$;

create or replace function fin.fee_gw_remove(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can remove a gateway'; end if;
  select * into g from fin.gateway_setting where id = p_id and org_id = p_org for update;
  if g.id is null then raise exception 'Unknown gateway'; end if;
  if g.active then raise exception 'Switch online payment off (or to another gateway) first'; end if;
  if exists (select 1 from fin.fee_pay_order o where o.gateway_id = g.id) then raise exception 'Payments came in through this gateway, so it is kept'; end if;
  if g.secret_id is not null then delete from vault.secrets where id = g.secret_id; end if;
  delete from fin.gateway_setting where id = g.id;
  insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'gateway_removed', jsonb_build_object('gateway', p_id, 'provider', g.provider, 'by', auth.uid()));
end $$;

create or replace function fin.gateway_profile_save(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can change the gateway application'; end if;
  if jsonb_typeof(coalesce(p, '{}'::jsonb)) <> 'object' then raise exception 'Bad details'; end if;
  insert into fin.gateway_profile (org_id) values (p_org) on conflict (org_id) do nothing;
  update fin.gateway_profile set
    legal_name = nullif(btrim(p ->> 'legal_name'), ''), entity_type = nullif(p ->> 'entity_type', ''), registration_no = nullif(btrim(p ->> 'registration_no'), ''),
    gstin = nullif(upper(btrim(p ->> 'gstin')), ''), contact_name = nullif(btrim(p ->> 'contact_name'), ''), contact_phone = nullif(btrim(p ->> 'contact_phone'), ''),
    contact_email = nullif(lower(btrim(p ->> 'contact_email')), ''), address = nullif(btrim(p ->> 'address'), ''),
    admission_refundable = coalesce((p ->> 'admission_refundable')::boolean, false), refund_days = coalesce(nullif(p ->> 'refund_days', '')::int, 15),
    hostel_rule = nullif(btrim(p ->> 'hostel_rule'), ''), transport_rule = nullif(btrim(p ->> 'transport_rule'), ''), extra_terms = nullif(btrim(p ->> 'extra_terms'), ''),
    grievance_name = nullif(btrim(p ->> 'grievance_name'), ''), updated_by = auth.uid(), updated_at = now()
  where org_id = p_org;
  insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'profile_changed', jsonb_build_object('by', auth.uid()));
end $$;

-- Service role only: a gateway's keys for a connection test or an adapter (CampusTwin's payment_gateway_keys).
create or replace function fin.fee_gw_svc_keys(p_org uuid, p_id bigint)
returns table (provider text, mode text, config jsonb, secret text)
language sql stable security definer set search_path = '' as $$
  select g.provider, g.mode, g.config || case when g.key_id is not null then jsonb_build_object('key_id', g.key_id) else '{}'::jsonb end,
         nullif(fin._gw_keys(g.id), '{}'::jsonb)::text
    from fin.gateway_setting g where g.id = p_id and g.org_id = p_org
$$;

-- ================================================================ 7. orders (service role: CampusTwin's public wrappers and adapters, P3)
create or replace function fin.fee_pay_online_available(p_org uuid) returns table (provider text, mode text)
language sql stable security definer set search_path = '' as $$
  select g.provider, g.mode from fin.gateway_setting g where g.org_id = p_org and g.active
$$;

-- An order for a payer's open demands (one or several). The amount is what they still owe; the caller (CampusTwin's create_payment_order)
-- has checked that the signed-in family owns the student.
create or replace function fin.fee_pay_order_create(p_org uuid, p_payer bigint, p_demands bigint[], p_by uuid default null,
    p_name text default null, p_email text default null, p_phone text default null)
returns table (order_public_id text, amount numeric, provider text, mode text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare g fin.gateway_setting; p fin.payer; v_ids bigint[]; v_bal numeric; o fin.fee_pay_order;
begin
  select * into g from fin.gateway_setting x where x.org_id = p_org and x.active;
  if g.id is null then raise exception 'Online payment is not switched on at this institution'; end if;
  if p_demands is null or cardinality(p_demands) = 0 or cardinality(p_demands) > 50 then raise exception 'Choose the bills to pay'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  select array_agg(distinct d.id order by d.id) into v_ids from fin.fee_demand d where d.org_id = p_org and d.payer_id = p.id and d.id = any (p_demands);
  if v_ids is null or cardinality(v_ids) <> (select count(distinct x) from unnest(p_demands) x) then raise exception 'That bill could not be found'; end if;
  if exists (select 1 from fin.fee_demand d where d.id = any (v_ids) and d.status = 'cancelled') then raise exception 'This bill is cancelled'; end if;
  select round(coalesce(sum(l.balance), 0), 2) into v_bal from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id
   where d.id = any (v_ids) and d.status = 'open' and l.balance > 0;
  if v_bal <= 0 then raise exception 'This bill is already paid'; end if;
  if exists (select 1 from fin.fee_pay_order x where x.org_id = p_org and x.payer_id = p.id and x.status = 'pending' and x.demand_ids && v_ids) then
    raise exception 'A payment for this bill is still being processed by the bank. Please check again in a few minutes';
  end if;
  -- an open attempt for the same bills and amount is reused (two tabs, two parents)
  select * into o from fin.fee_pay_order x where x.org_id = p_org and x.payer_id = p.id and x.status = 'created' and x.demand_ids = v_ids and x.amount = v_bal
     and x.gateway_id = g.id and x.expires_at > now() + interval '5 minutes' order by x.id desc limit 1;
  if o.id is not null then return query select o.public_id, o.amount, o.provider, o.mode; return; end if;
  if (select count(*) from fin.fee_pay_order x where x.org_id = p_org and x.created_at > now() - interval '1 hour'
        and (x.created_by = p_by or (p_by is null and x.payer_id = p.id))) >= 20 then
    raise exception 'Too many payment attempts. Please try again later';
  end if;
  insert into fin.fee_pay_order (org_id, kind, gateway_id, provider, mode, payer_id, demand_ids, campus_school_id, created_by, payer_name, payer_email, payer_phone, amount)
  values (p_org, 'fees', g.id, g.provider, g.mode, p.id, v_ids, p.campus_school_id, p_by,
          left(coalesce(nullif(btrim(p_name), ''), p.guardian_name, p.name), 120), left(nullif(btrim(coalesce(p_email, p.email, '')), ''), 200),
          left(nullif(btrim(coalesce(p_phone, p.phone, '')), ''), 20), v_bal)
  returning * into o;
  insert into fin.fee_pay_event (org_id, order_id, kind, detail) values (p_org, o.id, 'created', jsonb_build_object('amount', v_bal, 'demands', to_jsonb(v_ids)));
  return query select o.public_id, o.amount, o.provider, o.mode;
end $$;

-- An applicant's admission fee (D12). The caller (CampusTwin's create_application_payment) has checked the applicant's link and the fee.
create or replace function fin.fee_pay_order_applicant(p_org uuid, p_school bigint, p_enquiry bigint, p_amount numeric,
    p_name text default null, p_email text default null, p_phone text default null, p_applicant text default null)
returns table (order_public_id text, amount numeric, provider text, mode text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare g fin.gateway_setting; o fin.fee_pay_order; v_fee numeric := round(p_amount, 2);
begin
  if p_school is null or not (p_school = any (fin._link_my_schools(p_org))) then raise exception 'This campus does not keep its fees in these books'; end if;
  if p_enquiry is null then raise exception 'Unknown application'; end if;
  if coalesce(v_fee, 0) <= 0 then raise exception 'There is no application fee to pay'; end if;
  select * into g from fin.gateway_setting x where x.org_id = p_org and x.active;
  if g.id is null then raise exception 'Online payment is not switched on at this school; please pay at the office'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fin.fee_pay_app:' || p_org || ':' || p_enquiry, 0));
  if exists (select 1 from fin.fee_pay_order x where x.org_id = p_org and x.enquiry_id = p_enquiry and x.status = 'paid') then raise exception 'The application fee is already paid'; end if;
  if exists (select 1 from fin.fee_pay_order x where x.org_id = p_org and x.enquiry_id = p_enquiry and x.status = 'pending') then
    raise exception 'A payment is still being processed by the bank. Please check again in a few minutes';
  end if;
  select * into o from fin.fee_pay_order x where x.org_id = p_org and x.enquiry_id = p_enquiry and x.status = 'created' and x.amount = v_fee and x.gateway_id = g.id
     and x.expires_at > now() + interval '5 minutes' order by x.id desc limit 1;
  if o.id is not null then return query select o.public_id, o.amount, o.provider, o.mode; return; end if;
  if (select count(*) from fin.fee_pay_order x where x.org_id = p_org and x.enquiry_id = p_enquiry and x.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many payment attempts. Please try again later';
  end if;
  insert into fin.fee_pay_order (org_id, kind, gateway_id, provider, mode, campus_school_id, enquiry_id, applicant_name, payer_name, payer_email, payer_phone, amount)
  values (p_org, 'application', g.id, g.provider, g.mode, p_school, p_enquiry, left(nullif(btrim(coalesce(p_applicant, '')), ''), 120),
          left(nullif(btrim(coalesce(p_name, '')), ''), 120), left(nullif(btrim(coalesce(p_email, '')), ''), 200), left(nullif(btrim(coalesce(p_phone, '')), ''), 20), v_fee)
  returning * into o;
  insert into fin.fee_pay_event (org_id, order_id, kind, detail) values (p_org, o.id, 'created', jsonb_build_object('amount', v_fee, 'application', p_enquiry));
  return query select o.public_id, o.amount, o.provider, o.mode;
end $$;

-- What a provider adapter needs (CampusTwin's payment_order_for_gateway, same columns): public settings and the decrypted secret JSON.
create or replace function fin.fee_pay_order_for_gateway(p_public_id text)
returns table (id bigint, school_id bigint, public_id text, amount numeric, currency text, status text, provider text, mode text, provider_order_id text,
               config jsonb, secret text, payer_name text, payer_email text, payer_phone text, student_name text, school_name text, school_slug text,
               expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.campus_school_id, o.public_id, o.amount, o.currency, o.status, o.provider, o.mode, o.provider_order_id,
         g.config || case when g.key_id is not null then jsonb_build_object('key_id', g.key_id) else '{}'::jsonb end,
         nullif(fin._gw_keys(g.id), '{}'::jsonb)::text,
         o.payer_name, o.payer_email, o.payer_phone, coalesce(p.name, o.applicant_name, o.payer_name, ''), coalesce(s.name, org.name), s.slug, o.expires_at
    from fin.fee_pay_order o
    join fin.gateway_setting g on g.id = o.gateway_id
    join core.organisation org on org.id = o.org_id
    left join fin.payer p on p.id = o.payer_id
    left join public.school s on s.id = o.campus_school_id
   where o.public_id = p_public_id
$$;

create or replace function fin.fee_pay_log(p_public_id text, p_kind text, p_detail jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into fin.fee_pay_event (org_id, order_id, kind, detail)
  select o.org_id, o.id, left(p_kind, 40), coalesce(p_detail, '{}'::jsonb) from fin.fee_pay_order o where o.public_id = p_public_id
$$;

create or replace function fin.fee_pay_pending(p_public_id text, p_note text) returns void
language sql security definer set search_path = '' as $$
  update fin.fee_pay_order set status = 'pending', failure_reason = left(p_note, 200), expires_at = now() + interval '3 days'
   where public_id = p_public_id and status in ('created', 'expired')
$$;

create or replace function fin.fee_pay_set_ref(p_public_id text, p_provider_order_id text) returns void
language sql security definer set search_path = '' as $$
  update fin.fee_pay_order set provider_order_id = left(p_provider_order_id, 120)
   where public_id = p_public_id and status in ('created', 'pending') and provider_order_id is null
$$;

create or replace function fin.fee_pay_fail(p_public_id text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform fin.fee_pay_log(p_public_id, 'failed', jsonb_build_object('reason', left(p_reason, 200)));
  update fin.fee_pay_order set status = 'failed', failure_reason = left(p_reason, 200) where public_id = p_public_id and status in ('created', 'pending');
end $$;

-- Credit an order whose money arrived (paid_at, provider_payment_id and received_amount already on it): the fee receipt, or the
-- applicant's receipt. Raises when the receipt cannot be made; the callers keep the order in review then.
create or replace function fin._fee_pay_credit(p_order bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o fin.fee_pay_order; g fin.gateway_setting; v_books boolean; v_day date; v_lines bigint[]; v_bal numeric; v_credit numeric; v_rc bigint;
        v_no text; v_acc bigint; v_vid bigint; v_ar bigint; v_ref text;
begin
  select * into o from fin.fee_pay_order where id = p_order for update;
  select * into g from fin.gateway_setting where id = o.gateway_id;
  v_books := fin.books_on(o.org_id);
  v_day := least((coalesce(o.paid_at, now()) at time zone 'Asia/Kolkata')::date, fin.today());
  v_ref := left(case when o.mode = 'test' then 'TEST ' else '' end || o.provider || ' ' || coalesce(o.provider_payment_id, ''), 80);
  perform set_config('fin.system', '1', true);

  if o.kind = 'application' then
    if exists (select 1 from fin.fee_pay_order x where x.org_id = o.org_id and x.enquiry_id = o.enquiry_id and x.status = 'paid' and x.id <> o.id) then
      update fin.fee_pay_order set status = 'review', failure_reason = 'The application fee was already paid', refund_due = coalesce(received_amount, 0) where id = o.id;
      perform set_config('fin.system', '', true);
      return jsonb_build_object('ok', false, 'message', 'Already paid: kept for refund');
    end if;
    if v_books and o.mode = 'live' then
      v_acc := coalesce(g.receipt_account, (select f.default_bank_account from fin.fee_settings f where f.org_id = o.org_id));
      if v_acc is null then raise exception 'Choose the bank account online payments settle into (Fees, Gateways)'; end if;
      v_vid := fin._fee_journal(o.org_id, v_day, left('Application fee ' || upper(o.public_id) || coalesce(' ' || o.applicant_name, '') || ' (' || o.provider || ' ' || coalesce(o.provider_payment_id, '') || ')', 500),
        jsonb_build_array(jsonb_build_object('account_id', v_acc, 'debit', o.amount, 'memo', 'Online application fee'),
                          jsonb_build_object('account_id', fin._fee_app_account(o.org_id), 'credit', o.amount, 'memo', 'Application fee')));
    end if;
    insert into fin.fee_applicant_receipt (org_id, order_id, campus_school_id, enquiry_id, applicant_name, number, receipt_date, amount, reference, account_id, voucher_id, is_test)
    values (o.org_id, o.id, o.campus_school_id, o.enquiry_id, o.applicant_name, upper(o.public_id), v_day, o.amount, v_ref, v_acc, v_vid, o.mode = 'test')
    returning id into v_ar;
    update fin.fee_pay_order set status = 'paid', credited_amount = o.amount, refund_due = greatest(coalesce(received_amount, 0) - o.amount, 0),
           applicant_receipt_id = v_ar, failure_reason = null where id = o.id;
    perform set_config('fin.system', '', true);
    return jsonb_build_object('ok', true, 'receipt_no', upper(o.public_id), 'message', 'Application fee recorded');
  end if;

  -- a fee order: what its bills still need now; anything more stays as refund due
  select array_agg(l.id order by l.due_date, l.demand_id, l.id), round(coalesce(sum(l.balance), 0), 2) into v_lines, v_bal
    from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id
   where d.id = any (o.demand_ids) and d.org_id = o.org_id and d.status = 'open' and l.balance > 0;
  v_credit := least(o.amount, coalesce(v_bal, 0));
  if v_credit > 0 and o.mode = 'test' and v_books then
    -- a test payment moves no money: it never reaches books that keep accounts
    update fin.fee_pay_order set status = 'paid', credited_amount = 0, refund_due = 0,
           failure_reason = 'Test payment: no money moved, so nothing was recorded in the books' where id = o.id;
    perform set_config('fin.system', '', true);
    return jsonb_build_object('ok', true, 'message', 'Test payment: nothing recorded in the books');
  end if;
  if v_credit > 0 then
    v_rc := fin.collect_fee(o.org_id, o.payer_id, v_credit, 'gateway', v_day, v_ref, g.receipt_account, null, null, null, 'Online', v_lines,
                            left(case when o.mode = 'test' then 'TEST payment: no money was received' else 'Paid online (' || o.provider || ')' end, 300));
    select r.number into v_no from fin.fee_receipt r where r.id = v_rc;
  end if;
  update fin.fee_pay_order set status = case when v_credit > 0 then 'paid' else 'review' end,
         failure_reason = case when v_credit > 0 then null else 'The bill was already paid when the money arrived; refund due' end,
         credited_amount = v_credit, refund_due = greatest(coalesce(received_amount, 0) - v_credit, 0), receipt_id = v_rc
   where id = o.id;
  perform set_config('fin.system', '', true);
  return jsonb_build_object('ok', v_credit > 0, 'receipt_no', v_no,
    'message', case when v_credit = 0 then 'Bill already paid; refund due' when coalesce((select received_amount from fin.fee_pay_order where id = o.id), 0) > v_credit
                    then 'Recorded; extra kept as refund due' else 'Recorded' end);
end $$;

-- The gateway says the money arrived (signature and amount checked by the adapter against the provider's own API). Safe to repeat.
create or replace function fin.fee_pay_complete(p_public_id text, p_provider_payment_id text, p_amount numeric, p_provider_order_id text default null,
    p_paid_at timestamptz default null, p_method text default null, p_gateway_fee numeric default null)
returns table (ok boolean, receipt_no text, message text)
language plpgsql security definer set search_path = '' as $$
declare o fin.fee_pay_order; v_pid text := left(p_provider_payment_id, 120); v_amt numeric := round(p_amount, 2); v jsonb; v_err text;
begin
  select * into o from fin.fee_pay_order x where x.public_id = p_public_id;
  if o.id is null then return query select false, null::text, 'Unknown payment'; return; end if;
  if o.payer_id is not null then perform fin._fee_lock_payer(o.org_id, o.payer_id); end if;   -- the payer first, then the order (as orders are made)
  select * into o from fin.fee_pay_order x where x.id = o.id for update;
  perform fin.fee_pay_log(p_public_id, 'confirmed', jsonb_build_object('payment_id', p_provider_payment_id, 'amount', p_amount, 'order_id', p_provider_order_id));
  if coalesce(v_amt, 0) <= 0 then return query select false, null::text, 'No amount'; return; end if;
  if o.status = 'review' then return query select false, null::text, 'Waiting for the office to review'; return; end if;
  if o.status = 'paid' then
    if o.provider_payment_id is distinct from v_pid then
      update fin.fee_pay_order set status = 'review', failure_reason = left('A second payment arrived for the same attempt: ' || coalesce(v_pid, ''), 200),
             refund_due = refund_due + v_amt where id = o.id;
      return query select false, null::text, 'Second payment kept for review'; return;
    end if;
    return query select true, coalesce((select r.number from fin.fee_receipt r where r.id = o.receipt_id), (select a.number from fin.fee_applicant_receipt a where a.id = o.applicant_receipt_id)),
                        'Already recorded';
    return;
  end if;
  if p_provider_order_id is not null and o.provider_order_id is not null and p_provider_order_id <> o.provider_order_id then
    update fin.fee_pay_order set status = 'review', failure_reason = 'Gateway order did not match', received_amount = v_amt, provider_payment_id = v_pid,
           refund_due = case when kind = 'application' then v_amt else refund_due end where id = o.id;
    return query select false, null::text, 'Kept for review: order did not match'; return;
  end if;
  if v_amt < o.amount then
    update fin.fee_pay_order set status = 'review', failure_reason = case when kind = 'application' then 'Amount or order did not match' else 'Less money arrived than the bill' end,
           received_amount = v_amt, provider_payment_id = v_pid, refund_due = v_amt where id = o.id;
    return query select false, null::text, 'Kept for review: amount was less than the bill'; return;
  end if;
  update fin.fee_pay_order set paid_at = coalesce(p_paid_at, now()), provider_payment_id = v_pid, provider_order_id = coalesce(provider_order_id, left(p_provider_order_id, 120)),
         received_amount = v_amt, method = left(p_method, 40), gateway_fee = p_gateway_fee where id = o.id;
  begin
    v := fin._fee_pay_credit(o.id);
  exception when others then
    get stacked diagnostics v_err = message_text;
    update fin.fee_pay_order set status = 'review', failure_reason = left('Paid, but the receipt could not be made: ' || v_err, 200) where id = o.id;
    insert into fin.fee_pay_event (org_id, order_id, kind, detail) values (o.org_id, o.id, 'receipt_failed', jsonb_build_object('error', left(v_err, 300)));
    return query select false, null::text, 'Paid; kept for the office to record'; return;
  end;
  return query select (v ->> 'ok')::boolean, v ->> 'receipt_no', v ->> 'message';
end $$;

-- A refund or chargeback the gateway reports. Recorded once per reference. Beyond the refund due the money had reached a receipt: the order
-- goes to review so the office records it in Fees (the receipt is cancelled or refunded there, with the books' own approvals).
create or replace function fin.fee_pay_refund(p_public_id text, p_amount numeric, p_ref text, p_kind text default 'refund')
returns table (ok boolean, message text)
language plpgsql security definer set search_path = '' as $$
declare o fin.fee_pay_order; v_amt numeric := round(p_amount, 2); v_part numeric; v_kind text := case when p_kind = 'chargeback' then 'chargeback' else 'refund' end;
begin
  select * into o from fin.fee_pay_order where public_id = p_public_id for update;
  if o.id is null then return query select false, 'Unknown payment'; return; end if;
  if exists (select 1 from fin.fee_pay_event e where e.order_id = o.id and e.kind = v_kind and e.detail ->> 'ref' = p_ref) then
    return query select true, 'Already recorded'; return;
  end if;
  if coalesce(v_amt, 0) <= 0 or o.refunded_amount + v_amt > coalesce(o.received_amount, 0) then
    return query select false, 'Refund is more than was received'; return;
  end if;
  insert into fin.fee_pay_event (org_id, order_id, kind, detail) values (o.org_id, o.id, v_kind, jsonb_build_object('ref', p_ref, 'amount', v_amt));
  v_part := greatest(v_amt - o.refund_due, 0);
  update fin.fee_pay_order set refunded_amount = refunded_amount + v_amt, refund_due = greatest(refund_due - v_amt, 0),
         status = case when v_part > 0 and (receipt_id is not null or applicant_receipt_id is not null) then 'review' else status end,
         failure_reason = case when v_part > 0 and (receipt_id is not null or applicant_receipt_id is not null)
                               then left(initcap(v_kind) || ' of Rs ' || to_char(v_part, 'FM999999990.00') || ' at the gateway after the receipt: record it in Fees', 200)
                               else failure_reason end
   where id = o.id;
  if v_part > 0 and o.applicant_receipt_id is not null then
    update fin.fee_applicant_receipt set status = 'refunded' where id = o.applicant_receipt_id;
  end if;
  return query select true, 'Recorded';
end $$;

-- Every 10 minutes: abandoned attempts close; payments the bank never confirmed go to the office.
create or replace function fin.fee_pay_expire() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a int; b int;
begin
  update fin.fee_pay_order set status = 'expired' where status = 'created' and expires_at < now() - interval '90 minutes';
  get diagnostics a = row_count;
  update fin.fee_pay_order set status = 'review', failure_reason = 'The bank never confirmed this payment; check with the gateway' where status = 'pending' and expires_at < now();
  get diagnostics b = row_count;
  return jsonb_build_object('expired', a, 'review', b);
end $$;

-- ================================================================ 8. the office: stuck orders
create or replace function fin.fee_pay_resolve(p_org uuid, p_order bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare o fin.fee_pay_order;
begin
  if auth.uid() is null or not (fin._fee_setup(p_org) or fin._bank_secret_admin(p_org)) then raise exception 'Only the fee office can resolve online payments'; end if;
  select * into o from fin.fee_pay_order where id = p_order and org_id = p_org for update;
  if o.id is null then raise exception 'Unknown payment'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Write what was done (for example: refunded by bank transfer on 2 Dec)'; end if;
  insert into fin.fee_pay_event (org_id, order_id, kind, detail) values (o.org_id, o.id, 'resolved', jsonb_build_object('note', left(p_note, 300), 'by', auth.uid(), 'refund_due', o.refund_due));
  update fin.fee_pay_order set refund_due = 0, failure_reason = left('Resolved: ' || btrim(p_note), 200),
         status = case when status = 'review' then (case when receipt_id is not null or applicant_receipt_id is not null then 'paid' else 'failed' end) else status end
   where id = o.id;
end $$;

-- A payment that arrived but whose receipt could not be made (no settlement account, an approval rule ...): make it now.
create or replace function fin.fee_pay_retry(p_org uuid, p_order bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o fin.fee_pay_order; v jsonb;
begin
  if auth.uid() is null or not fin._fee_setup(p_org) then raise exception 'Only the fee office can record online payments'; end if;
  select * into o from fin.fee_pay_order where id = p_order and org_id = p_org;
  if o.id is null then raise exception 'Unknown payment'; end if;
  if o.payer_id is not null then perform fin._fee_lock_payer(o.org_id, o.payer_id); end if;
  select * into o from fin.fee_pay_order where id = o.id for update;
  if o.status <> 'review' or o.receipt_id is not null or o.applicant_receipt_id is not null or o.provider_payment_id is null
     or coalesce(o.received_amount, 0) < o.amount or coalesce(o.failure_reason, '') not like 'Paid, but the receipt could not be made%' then
    raise exception 'Only a paid payment whose receipt could not be made can be recorded again';
  end if;
  v := fin._fee_pay_credit(o.id);
  insert into fin.fee_pay_event (org_id, order_id, kind, detail) values (o.org_id, o.id, 'retried', v || jsonb_build_object('by', auth.uid()));
  return v;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'fin-pay-orders-expire';
    perform cron.schedule('fin-pay-orders-expire', '*/10 * * * *', 'select fin.fee_pay_expire();');
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

-- ================================================================ 9. Operations Basic (owner Option B)
insert into core.plan (product_code, code, name, price_paise, period, features)
values ('ops', 'ops_basic', 'Operations Basic', 0, 'year',
        '{"library": true, "inventory": true, "purchase": true, "modules": ["library", "inventory", "purchase"], "included_with": "campustwin"}'::jsonb)
on conflict (product_code, code) do update set price_paise = 0, features = excluded.features, name = excluded.name;

select pg_temp._patch('core.subscription_basic_guard()',
  E'  if new.product_code <> ''finance'' then return new; end if;\n  select id into v_basic from core.plan where product_code = ''finance'' and code = ''fin_basic'';\n',
  E'  if new.product_code not in (''finance'', ''ops'') then return new; end if;   -- 0864: Operations Basic too\n'
  || E'  select id into v_basic from core.plan where product_code = new.product_code and code = case new.product_code when ''ops'' then ''ops_basic'' else ''fin_basic'' end;\n');
select pg_temp._patch('core.subscription_basic_guard()',
  E'      raise exception ''Finance Basic comes free with CampusTwin; it cannot be chosen as a plan'';\n',
  E'      raise exception ''% comes free with CampusTwin; it cannot be chosen as a plan'', case new.product_code when ''ops'' then ''Operations Basic'' else ''Finance Basic'' end;\n');

create table if not exists core.ops_basic_config (
  id             boolean primary key default true check (id),
  auto_provision boolean not null default false,
  updated_at     timestamptz not null default now()
);
insert into core.ops_basic_config (id) values (true) on conflict (id) do nothing;
create table if not exists core.ops_basic_seen (
  org_id uuid primary key references core.organisation(id) on delete cascade,
  at     timestamptz not null default now(),
  result jsonb
);
do $$ declare t text; begin
  foreach t in array array['ops_basic_config', 'ops_basic_seen'] loop
    execute format('alter table core.%I enable row level security', t);
    execute format('revoke all on core.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on core.%I to service_role', t);
  end loop;
end $$;

create or replace function core.ops_basic_auto() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auto_provision from core.ops_basic_config where id), false)
$$;

create or replace function core.ops_is_basic(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code = 'ops'
                  and s.status in ('trial', 'active', 'past_due', 'paused') and s.included_with = 'campustwin')
$$;

-- Operations Basic for one CampusTwin institution, on its own organisation. Safe to run again.
create or replace function core.ensure_ops_basic(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o core.organisation; v_plan uuid; v_action text;
begin
  select * into o from core.organisation where id = p_org;
  if o.id is null or o.status <> 'active'
     or not exists (select 1 from core.subscription s where s.org_id = p_org and s.product_code = 'campustwin' and core.sub_live(s.status)) then
    return jsonb_build_object('action', 'skipped', 'reason', 'not a CampusTwin customer');
  end if;
  if exists (select 1 from core.subscription s join core.organisation x on x.id = s.org_id
              where x.account_id = o.account_id and s.product_code = 'ops' and s.status in ('trial', 'active', 'past_due', 'paused') and s.included_with is null) then
    v_action := 'existing';   -- the account pays for Operations: nothing to add
  elsif core.ops_is_basic(p_org) then
    v_action := 'basic';
  else
    select id into v_plan from core.plan where product_code = 'ops' and code = 'ops_basic';
    insert into core.subscription (org_id, product_code, plan_id, status, included_with, notes)
    values (p_org, 'ops', v_plan, 'active', 'campustwin', 'Operations Basic, included with CampusTwin');
    v_action := 'basic';
  end if;
  -- transport, hostel and mess charges reach Finance Basic (0863 link)
  if exists (select 1 from core.organisation x where x.account_id = o.account_id and x.status = 'active' and core.fin_is_basic(x.id)) then
    perform core._fin_basic_ops_fees_link(p_org);
  end if;
  return jsonb_build_object('action', v_action, 'org', p_org);
end $$;

create or replace function core._ops_basic_on_sync(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org is null or not core.ops_basic_auto() then return; end if;
  begin
    perform core.ensure_ops_basic(p_org);
  exception when others then
    raise warning 'Operations Basic was not set up for organisation %: %', p_org, sqlerrm;
  end;
end $$;

-- the one backfill (owner runs it in batches; never in a migration)
create or replace function core.ops_basic_backfill(p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; j jsonb; v_n int := 0; v_basic int := 0; v_existing int := 0; v_skipped int := 0; v_err int := 0;
begin
  for r in select o.id from core.organisation o
            where o.status = 'active'
              and exists (select 1 from core.subscription s where s.org_id = o.id and s.product_code = 'campustwin' and core.sub_live(s.status))
              and (exists (select 1 from public.school s where s.org_id = o.id) or exists (select 1 from public.university u where u.org_id = o.id))
              and not exists (select 1 from core.ops_basic_seen x where x.org_id = o.id)
            order by o.created_at, o.id limit greatest(1, least(coalesce(p_limit, 200), 2000)) loop
    begin
      j := core.ensure_ops_basic(r.id);
    exception when others then
      j := jsonb_build_object('action', 'error', 'reason', left(sqlerrm, 300));   -- delete its core.ops_basic_seen row to try again
    end;
    insert into core.ops_basic_seen (org_id, result) values (r.id, j) on conflict (org_id) do update set at = now(), result = excluded.result;
    v_n := v_n + 1;
    case j ->> 'action' when 'basic' then v_basic := v_basic + 1; when 'existing' then v_existing := v_existing + 1;
                        when 'error' then v_err := v_err + 1; else v_skipped := v_skipped + 1; end case;
  end loop;
  return jsonb_build_object('looked_at', v_n, 'basic', v_basic, 'existing_ops', v_existing, 'skipped', v_skipped, 'errors', v_err,
                            'left', (select count(*) from core.organisation o where o.status = 'active'
                                       and exists (select 1 from core.subscription s where s.org_id = o.id and s.product_code = 'campustwin' and core.sub_live(s.status))
                                       and (exists (select 1 from public.school s where s.org_id = o.id) or exists (select 1 from public.university u where u.org_id = o.id))
                                       and not exists (select 1 from core.ops_basic_seen x where x.org_id = o.id)));
end $$;

-- the Basic set-up and the school / university sync give Operations Basic too, on its own switch
select pg_temp._patch('core.ensure_basic_subscriptions(uuid)',
  E'    return jsonb_build_object(''action'', ''skipped'', ''reason'', ''not a CampusTwin customer'');\n  end if;\n',
  E'    return jsonb_build_object(''action'', ''skipped'', ''reason'', ''not a CampusTwin customer'');\n  end if;\n'
  || E'  perform core._ops_basic_on_sync(p_org);   -- Operations Basic, on its own switch (0864)\n');
select pg_temp._patch('core._fin_basic_on_sync(uuid)',
  E'  if p_org is null or not core.fin_basic_auto() then return; end if;\n',
  E'  if p_org is null then return; end if;\n  perform core._ops_basic_on_sync(p_org);   -- Operations Basic, on its own switch (0864)\n'
  || E'  if not core.fin_basic_auto() then return; end if;\n');

-- every account with Finance Basic has the Operations charges link on (0863 did this for the Basic orgs of its day)
select core._fin_basic_ops_fees_link(b.org_id) from fin.basic_org b where core.fin_is_basic(b.org_id);

-- ================================================================ grants
revoke all on function fin._fee_system(), fin._gw_fields(text), fin._gw_ready(fin.gateway_setting), fin._gw_link(uuid), fin._gw_keys(bigint),
  fin._gw_keys_put(bigint, jsonb), fin._fee_app_account(uuid), fin._fee_pay_credit(bigint), fin._fee_pay_event_append_only(),
  fin.gateway_get(uuid), fin.gateway_save(uuid, text, text, text, bigint, boolean, text), fin.gateway_remove(uuid), fin.gateway_note_test(uuid, boolean),
  fin.gateway_svc_creds(uuid),
  fin.fee_gw_list(uuid), fin.fee_gw_add(uuid, text, text, text), fin.fee_gw_save_keys(uuid, bigint, jsonb, jsonb, bigint, text),
  fin.fee_gw_test_result(uuid, bigint, boolean), fin.fee_gw_activate(uuid, bigint), fin.fee_gw_remove(uuid, bigint), fin.gateway_profile_save(uuid, jsonb),
  fin.fee_gw_svc_keys(uuid, bigint), fin.fee_pay_online_available(uuid),
  fin.fee_pay_order_create(uuid, bigint, bigint[], uuid, text, text, text), fin.fee_pay_order_applicant(uuid, bigint, bigint, numeric, text, text, text, text),
  fin.fee_pay_order_for_gateway(text), fin.fee_pay_log(text, text, jsonb), fin.fee_pay_pending(text, text), fin.fee_pay_set_ref(text, text),
  fin.fee_pay_fail(text, text), fin.fee_pay_complete(text, text, numeric, text, timestamp with time zone, text, numeric),
  fin.fee_pay_refund(text, numeric, text, text), fin.fee_pay_expire(), fin.fee_pay_resolve(uuid, bigint, text), fin.fee_pay_retry(uuid, bigint),
  core.ops_basic_auto(), core.ops_is_basic(uuid), core.ensure_ops_basic(uuid), core._ops_basic_on_sync(uuid), core.ops_basic_backfill(integer)
  from public, anon, authenticated;
-- the signed-in office (each checks the person's role)
grant execute on function fin.gateway_get(uuid), fin.gateway_save(uuid, text, text, text, bigint, boolean, text), fin.gateway_remove(uuid),
  fin.gateway_note_test(uuid, boolean), fin.fee_gw_list(uuid), fin.fee_gw_add(uuid, text, text, text),
  fin.fee_gw_save_keys(uuid, bigint, jsonb, jsonb, bigint, text), fin.fee_gw_test_result(uuid, bigint, boolean), fin.fee_gw_activate(uuid, bigint),
  fin.fee_gw_remove(uuid, bigint), fin.gateway_profile_save(uuid, jsonb), fin.fee_pay_resolve(uuid, bigint, text), fin.fee_pay_retry(uuid, bigint)
  to authenticated, service_role;
-- the service role only (CampusTwin's adapters and public wrappers, P3; the Finance server's connection test)
grant execute on function fin.gateway_svc_creds(uuid), fin.fee_gw_svc_keys(uuid, bigint), fin.fee_pay_online_available(uuid),
  fin.fee_pay_order_create(uuid, bigint, bigint[], uuid, text, text, text), fin.fee_pay_order_applicant(uuid, bigint, bigint, numeric, text, text, text, text),
  fin.fee_pay_order_for_gateway(text), fin.fee_pay_log(text, text, jsonb), fin.fee_pay_pending(text, text), fin.fee_pay_set_ref(text, text),
  fin.fee_pay_fail(text, text), fin.fee_pay_complete(text, text, numeric, text, timestamp with time zone, text, numeric),
  fin.fee_pay_refund(text, numeric, text, text), fin.fee_pay_expire(),
  core.ops_is_basic(uuid), core.ensure_ops_basic(uuid), core.ops_basic_backfill(integer)
  to service_role;
-- row policies call these as the signed-in person
grant execute on function fin._fee_system() to authenticated, service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

notify pgrst, 'reload schema';
-- every edited function, checked whole (a body that does not parse stops the migration here)
do $chk$
declare r record;
begin
  perform set_config('check_function_bodies', 'on', true);
  for r in select sig from pg_temp._patched loop execute pg_get_functiondef(r.sig); end loop;
end $chk$;

commit;
