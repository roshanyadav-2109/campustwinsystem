-- Eternity Alumni, package D (giving), part 1: the institution's own payment gateway,
-- payments, issuing entities (the legal donee on a receipt) and the donation rules.
--
-- Money rule: the platform never holds money. Payments are made with the
-- institution's OWN gateway keys (secret in Vault, per organisation). The amount
-- always comes from the database row; one credit per provider payment id; a failed
-- or abandoned payment leaves no donation; a refund cancels the donation (never
-- deletes it) and voids the receipt with a reason.
--
-- Depends on package A (alum.has_role) and the shared payment contract in
-- docs/eternity/alumni-payment-contract.md. Idempotent.

begin;

-- ------------------------------------------------------------ who may handle money
-- owner and finance (the plan's "finance" role: campaigns, donations, receipts, gateway, PAN)
create or replace function alum._money(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(alum.has_role(p_org, 'owner') or alum.has_role(p_org, 'finance'), false)
$$;
create or replace function alum._office(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(alum._money(p_org) or alum.has_role(p_org, 'office_admin'), false)
$$;
grant execute on function alum._money(uuid), alum._office(uuid) to authenticated, service_role;

-- ------------------------------------------------------------ issuing entities
-- The legal donee that signs receipts: the institution or its Alumni Association,
-- each with its own PAN, 80G and FCRA numbers. A receipt prints a snapshot of these.
create table if not exists alum.issuing_entity (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null references core.organisation(id) on delete cascade,
  name                text not null check (char_length(btrim(name)) between 1 and 200),
  kind                text not null default 'institution' check (kind in ('institution', 'association')),
  address             text check (address is null or char_length(address) <= 500),
  pan                 text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  reg_80g             text check (reg_80g is null or char_length(reg_80g) between 5 and 60),
  reg_80g_valid_until date,
  fcra_registered     boolean not null default false,
  fcra_number         text check (fcra_number is null or char_length(fcra_number) <= 40),
  fcra_valid_until    date,
  receipt_prefix      text not null default '80G' check (receipt_prefix ~ '^[A-Z0-9]{2,8}$'),
  is_default          boolean not null default false,
  confirmed_at        timestamptz,       -- the owner has previewed a receipt and confirmed these numbers
  confirmed_by        uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, receipt_prefix)
);
create unique index if not exists issuing_entity_default on alum.issuing_entity (org_id) where is_default;

alter table alum.campaign add column if not exists issuing_entity_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'campaign_issuing_entity_fk') then
    alter table alum.campaign add constraint campaign_issuing_entity_fk
      foreign key (org_id, issuing_entity_id) references alum.issuing_entity (org_id, id) deferrable initially deferred;
  end if;
end $$;

-- ------------------------------------------------------------ gateway settings (one per organisation)
create table if not exists alum.gateway_setting (
  org_id            uuid primary key references core.organisation(id) on delete cascade,
  provider          text not null default 'off' check (provider in ('off', 'razorpay', 'test')),
  mode              text not null default 'test' check (mode in ('test', 'sandbox', 'live')),
  config            jsonb not null default '{}'::jsonb check (octet_length(config::text) <= 2000),   -- non-secret (key id)
  secret_id         uuid,                                                                             -- Vault: key secret + webhook secret
  webhook_public_id text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);

-- ------------------------------------------------------------ payments
create table if not exists alum.payment (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null references core.organisation(id) on delete cascade,
  public_id           text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  purpose             text not null check (purpose in ('donation', 'ticket', 'membership')),
  ref_id              bigint,                    -- donation: campaign id; ticket: registration id
  amount              numeric(15,2) not null check (amount > 0),
  currency            text not null default 'INR',
  provider            text not null,
  mode                text not null,
  is_test             boolean not null default false,
  provider_order_id   text,
  provider_payment_id text,
  status              text not null default 'created' check (status in ('created', 'paid', 'failed', 'refunded', 'expired')),
  failure_reason      text,
  payer               jsonb not null default '{}'::jsonb check (octet_length(payer::text) <= 3000),
  member_id           bigint,
  created_by          uuid,
  raw                 jsonb not null default '{}'::jsonb check (octet_length(raw::text) <= 4000),
  needs_review        boolean not null default false,
  review_reason       text,
  refunded_amount     numeric(15,2) not null default 0,
  result_ref          bigint,                    -- donation id created by this payment
  paid_at             timestamptz,
  expires_at          timestamptz not null default now() + interval '30 minutes',
  created_at          timestamptz not null default now()
);
create unique index if not exists payment_provider_id on alum.payment (org_id, provider, provider_payment_id) where provider_payment_id is not null;
create index if not exists payment_org_created on alum.payment (org_id, created_at desc);
create index if not exists payment_org_review on alum.payment (org_id) where needs_review;
create index if not exists payment_ref on alum.payment (org_id, purpose, ref_id);

create table if not exists alum.payment_refund (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  payment_id   bigint not null references alum.payment(id) on delete cascade,
  provider_ref text not null,
  amount       numeric(15,2) not null check (amount > 0),
  reason       text,
  created_at   timestamptz not null default now(),
  unique (payment_id, provider_ref)
);

-- Other packages (tickets: package C) register what to do for their purpose.
create table if not exists alum.payment_hook (
  purpose   text primary key check (purpose in ('ticket', 'membership')),
  amount_fn text not null check (amount_fn ~ '^alum\.[a-z_0-9]+$'),   -- (org uuid, ref bigint) returns numeric
  paid_fn   text not null check (paid_fn   ~ '^alum\.[a-z_0-9]+$'),   -- (payment_id bigint) returns void
  refund_fn text not null check (refund_fn ~ '^alum\.[a-z_0-9]+$')    -- (payment_id bigint, amount numeric, reason text) returns void
);

-- ------------------------------------------------------------ donation columns
alter table alum.donation add column if not exists payment_id           bigint references alum.payment(id) on delete set null;
alter table alum.donation add column if not exists is_test              boolean not null default false;
alter table alum.donation add column if not exists cancel_reason        text check (cancel_reason is null or char_length(cancel_reason) <= 300);
alter table alum.donation add column if not exists receipt_void_reason  text check (receipt_void_reason is null or char_length(receipt_void_reason) <= 300);
alter table alum.donation add column if not exists receipt_entity       jsonb;     -- the issuing entity as it was when the receipt was issued
alter table alum.donation add column if not exists anonymous            boolean not null default false;
alter table alum.donation add column if not exists consent_recognition  boolean not null default false;
alter table alum.donation add column if not exists fcra_flag            boolean generated always as (donor_citizenship = 'foreign') stored;
create unique index if not exists donation_payment on alum.donation (payment_id) where payment_id is not null;

-- ------------------------------------------------------------ donation rules (replaces 0057's; receipts only by the database)
create or replace function alum.donation_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  s alum.settings;
  c alum.campaign;
  e alum.issuing_entity;
  v_why text;
  v_n integer;
  v_prefix text := '80G';
  v_fcra boolean;
  v_reg text;
  v_valid date;
  v_confirmed boolean := true;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'cancelled' then raise exception 'A cancelled donation cannot be changed'; end if;
    if (new.amount, new.donor_name, new.donor_pan, new.donor_citizenship, new.mode, new.donated_on, new.campaign_id, new.org_id, new.receipt_number, new.eligible_80g, new.is_test, new.payment_id, new.receipt_entity)
       is distinct from (old.amount, old.donor_name, old.donor_pan, old.donor_citizenship, old.mode, old.donated_on, old.campaign_id, old.org_id, old.receipt_number, old.eligible_80g, old.is_test, old.payment_id, old.receipt_entity) then
      raise exception 'A recorded donation cannot be changed; cancel it and record it again';
    end if;
    if new.status = 'cancelled' then
      new.cancelled_at := now();
      if old.receipt_number is not null then new.receipt_void_reason := coalesce(new.receipt_void_reason, new.cancel_reason, 'Cancelled'); end if;
    end if;
    return new;
  end if;

  new.status := 'recorded';
  new.receipt_void_reason := null;
  new.cancel_reason := null;
  new.donor_pan := nullif(upper(btrim(coalesce(new.donor_pan, ''))), '');
  if new.donor_email is not null then new.donor_email := lower(btrim(new.donor_email)); end if;
  select * into s from alum.settings where org_id = new.org_id;
  select * into c from alum.campaign where id = new.campaign_id and org_id = new.org_id;
  if not found then raise exception 'Choose a campaign'; end if;

  -- the legal donee: the campaign's issuing entity, else the default one, else the settings page (before entities were set up)
  select * into e from alum.issuing_entity ie where ie.org_id = new.org_id and ie.id = c.issuing_entity_id;
  if not found then select * into e from alum.issuing_entity ie where ie.org_id = new.org_id and ie.is_default; end if;
  if e.id is not null then
    v_fcra := e.fcra_registered; v_reg := e.reg_80g; v_valid := e.reg_80g_valid_until; v_prefix := e.receipt_prefix; v_confirmed := e.confirmed_at is not null;
  else
    v_fcra := coalesce(s.fcra_registered, false); v_reg := s.reg_80g; v_valid := s.reg_80g_valid_until;
  end if;

  if new.donor_citizenship = 'foreign' and not coalesce(v_fcra, false) then
    raise exception 'Donations from foreign citizens need FCRA registration; this institution is not FCRA-registered';
  end if;

  v_why := case
    when new.is_test then 'Test payment: no real money, no receipt'
    when not c.eligible_80g then 'This campaign is not eligible for 80G'
    when v_reg is null then 'The 80G registration is not set'
    when not v_confirmed then 'The receipt details of the issuing entity are not confirmed yet'
    when v_valid is not null and v_valid < new.donated_on then 'The 80G registration had expired on this date'
    when new.donor_citizenship = 'foreign' then 'Foreign contributions do not qualify for 80G'
    when new.donor_pan is null then 'The donor''s PAN is needed for an 80G receipt'
    when new.mode = 'cash' and new.amount > 2000 then 'Cash donations above Rs 2,000 do not qualify for 80G'
    else null end;
  new.eligible_80g := v_why is null;
  new.not_eligible_why := v_why;
  new.receipt_number := null;
  new.receipt_entity := null;
  if new.eligible_80g then
    insert into alum.series as sr (org_id, prefix, fy, current) values (new.org_id, v_prefix, alum.fy(new.donated_on), 1)
    on conflict (org_id, prefix, fy) do update set current = sr.current + 1
    returning current into v_n;
    new.receipt_number := v_prefix || '/' || alum.fy(new.donated_on) || '/' || lpad(v_n::text, 4, '0');
    new.receipt_entity := jsonb_build_object(
      'name', coalesce(e.name, s.display_name, (select o.name from core.organisation o where o.id = new.org_id)),
      'address', coalesce(e.address, s.address), 'pan', coalesce(e.pan, s.pan),
      'reg_80g', v_reg, 'reg_80g_valid_until', v_valid, 'kind', coalesce(e.kind, 'institution'));
  end if;
  return new;
end $$;

-- A donation made through a payment can belong to a fundraising team and settle a pledge instalment (replaced in 0369).
create or replace function alum._link_donation(p_donation bigint, p_meta jsonb) returns void
language sql security definer set search_path = '' as $$ select null::void $$;

-- ------------------------------------------------------------ gateway settings screen (money roles)
create or replace function alum.gateway_view(p_org uuid)
returns table (provider text, mode text, config jsonb, secret_set boolean, webhook_public_id text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select g.provider, g.mode, g.config, g.secret_id is not null, g.webhook_public_id, g.updated_at
  from alum.gateway_setting g where g.org_id = p_org and alum._money(p_org)
$$;

create or replace function alum.save_gateway(p_org uuid, p_provider text, p_mode text, p_config jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_key text := coalesce(p_config ->> 'key_id', ''); v_secret boolean;
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can change payment settings'; end if;
  if p_provider not in ('off', 'razorpay', 'test') then raise exception 'Choose a gateway from the list'; end if;
  if p_provider = 'test' and p_mode <> 'test' then raise exception 'The test gateway works in test mode only'; end if;
  if p_provider = 'razorpay' then
    if p_mode not in ('sandbox', 'live') then raise exception 'Choose sandbox or live'; end if;
    if v_key !~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$' then raise exception 'Enter the Razorpay key id (it starts with rzp_test_ or rzp_live_)'; end if;
    if (p_mode = 'sandbox') <> (v_key like 'rzp_test_%') then raise exception 'Sandbox needs a rzp_test_ key and live needs a rzp_live_ key'; end if;
    select g.secret_id is not null into v_secret from alum.gateway_setting g where g.org_id = p_org;
    if p_mode = 'live' and not coalesce(v_secret, false) then raise exception 'Save the key secret and webhook secret before going live'; end if;
  end if;
  insert into alum.gateway_setting (org_id, provider, mode, config, updated_by)
  values (p_org, p_provider, case when p_provider = 'off' then 'test' else p_mode end,
          case when p_provider = 'razorpay' then jsonb_build_object('key_id', v_key) else '{}'::jsonb end, auth.uid())
  on conflict (org_id) do update set provider = excluded.provider, mode = excluded.mode, config = excluded.config,
    updated_at = now(), updated_by = auth.uid();
end $$;

-- The secret is JSON {"key_secret": "...", "webhook_secret": "..."}; it goes to Vault and is never shown again.
create or replace function alum.set_gateway_secret(p_org uuid, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; j jsonb;
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can change payment settings'; end if;
  begin j := p_secret::jsonb; exception when others then raise exception 'The keys were not in the expected form'; end;
  if jsonb_typeof(j) <> 'object' or coalesce(j ->> 'key_secret', '') = '' or char_length(p_secret) > 1500 then
    raise exception 'Enter both the key secret and the webhook secret';
  end if;
  insert into alum.gateway_setting (org_id, updated_by) values (p_org, auth.uid()) on conflict (org_id) do nothing;
  select secret_id into v_id from alum.gateway_setting where org_id = p_org;
  if v_id is null then
    v_id := vault.create_secret(p_secret, 'alumpay:' || p_org || ':' || gen_random_uuid(), 'Alumni payment gateway keys');
    update alum.gateway_setting set secret_id = v_id, updated_at = now(), updated_by = auth.uid() where org_id = p_org;
  else
    perform vault.update_secret(v_id, p_secret);
    update alum.gateway_setting set updated_at = now(), updated_by = auth.uid() where org_id = p_org;
  end if;
end $$;

create or replace function alum.gateway_status(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('on', true, 'provider', g.provider, 'mode', g.mode)
                   from alum.gateway_setting g where g.org_id = p_org and g.provider <> 'off' and alum.subscribed(p_org)),
                  jsonb_build_object('on', false))
$$;

-- ------------------------------------------------------------ issuing entity screen (money roles)
create or replace function alum.save_entity(p_org uuid, p_id bigint, p_name text, p_kind text, p_address text, p_pan text,
  p_reg_80g text, p_reg_valid date, p_fcra boolean, p_fcra_number text, p_fcra_valid date, p_prefix text, p_default boolean)
returns bigint language plpgsql security definer set search_path = '' as $$
declare o alum.issuing_entity; v_id bigint; v_changed boolean;
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can change issuing entities'; end if;
  if p_id is not null then
    select * into o from alum.issuing_entity where id = p_id and org_id = p_org for update;
    if o.id is null then raise exception 'That issuing entity was not found'; end if;
    v_changed := (o.name, o.address, o.pan, o.reg_80g, o.reg_80g_valid_until, o.fcra_registered, o.fcra_number, o.fcra_valid_until, o.receipt_prefix)
      is distinct from (btrim(p_name), nullif(btrim(p_address), ''), nullif(upper(btrim(p_pan)), ''), nullif(btrim(p_reg_80g), ''), p_reg_valid, coalesce(p_fcra, false),
                        nullif(btrim(p_fcra_number), ''), p_fcra_valid, upper(btrim(coalesce(nullif(p_prefix, ''), o.receipt_prefix))));
    if nullif(btrim(p_prefix), '') is not null and upper(btrim(p_prefix)) <> o.receipt_prefix
       and exists (select 1 from alum.donation d where d.org_id = p_org and d.receipt_number like o.receipt_prefix || '/%') then
      raise exception 'The receipt prefix cannot change after receipts were issued with it';
    end if;
  end if;
  if coalesce(p_default, false) then update alum.issuing_entity set is_default = false where org_id = p_org and is_default and id is distinct from p_id; end if;
  if p_id is null then
    insert into alum.issuing_entity (org_id, name, kind, address, pan, reg_80g, reg_80g_valid_until, fcra_registered, fcra_number, fcra_valid_until, receipt_prefix, is_default)
    values (p_org, btrim(p_name), coalesce(nullif(p_kind, ''), 'institution'), nullif(btrim(p_address), ''), nullif(upper(btrim(p_pan)), ''), nullif(btrim(p_reg_80g), ''),
            p_reg_valid, coalesce(p_fcra, false), nullif(btrim(p_fcra_number), ''), p_fcra_valid, upper(coalesce(nullif(btrim(p_prefix), ''), '80G')),
            coalesce(p_default, false) or not exists (select 1 from alum.issuing_entity x where x.org_id = p_org))
    returning id into v_id;
  else
    update alum.issuing_entity set name = btrim(p_name), kind = coalesce(nullif(p_kind, ''), kind), address = nullif(btrim(p_address), ''), pan = nullif(upper(btrim(p_pan)), ''),
      reg_80g = nullif(btrim(p_reg_80g), ''), reg_80g_valid_until = p_reg_valid, fcra_registered = coalesce(p_fcra, false), fcra_number = nullif(btrim(p_fcra_number), ''),
      fcra_valid_until = p_fcra_valid, receipt_prefix = upper(coalesce(nullif(btrim(p_prefix), ''), receipt_prefix)),
      is_default = coalesce(p_default, is_default), updated_at = now(),
      confirmed_at = case when v_changed then null else confirmed_at end, confirmed_by = case when v_changed then null else confirmed_by end
    where id = p_id and org_id = p_org;
    v_id := p_id;
  end if;
  return v_id;
end $$;

-- Only the owner confirms that the receipt details are right (after previewing a receipt and showing it to a CA).
create or replace function alum.confirm_entity(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum.has_role(p_org, 'owner') then raise exception 'Only the owner can confirm receipt details'; end if;
  update alum.issuing_entity set confirmed_at = now(), confirmed_by = auth.uid(), updated_at = now() where id = p_id and org_id = p_org;
  if not found then raise exception 'That issuing entity was not found'; end if;
end $$;

-- ------------------------------------------------------------ starting a payment
-- Internal: the one place that checks a payment may start and fixes its amount.
create or replace function alum._create_payment(p_org uuid, p_purpose text, p_ref bigint, p_amount numeric, p_payer jsonb, p_user uuid, p_member bigint, p_guest boolean)
returns table (public_id text, amount numeric, provider text, mode text, currency text)
language plpgsql security definer set search_path = '' as $$
declare
  g alum.gateway_setting; c alum.campaign; h alum.payment_hook; v_amt numeric; v_pid text;
  v_name text := left(btrim(coalesce(p_payer ->> 'name', '')), 150);
  v_email text := lower(btrim(coalesce(p_payer ->> 'email', '')));
  v_phone text := left(btrim(coalesce(p_payer ->> 'phone', '')), 20);
  m jsonb := coalesce(p_payer -> 'meta', '{}'::jsonb);
  v_meta jsonb := '{}'::jsonb;
  v_cit text; v_pan text; v_fcra boolean; e alum.issuing_entity; s alum.settings; v_n integer;
begin
  if not alum.subscribed(p_org) then raise exception 'Payments are not available for this institution'; end if;
  select * into g from alum.gateway_setting x where x.org_id = p_org and x.provider <> 'off';
  if g.org_id is null then raise exception 'Online payment is not switched on at this institution'; end if;
  if p_purpose not in ('donation', 'ticket', 'membership') then raise exception 'Unknown payment purpose'; end if;
  if v_name = '' then raise exception 'Enter your name'; end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  if p_guest and v_email = '' then raise exception 'Enter your email address'; end if;

  -- attempts per person and per institution per hour
  select count(*) into v_n from alum.payment x
   where x.org_id = p_org and x.created_at > now() - interval '1 hour'
     and ((p_user is not null and x.created_by = p_user) or (v_email <> '' and x.payer ->> 'email' = v_email));
  if v_n >= 20 then raise exception 'Too many payment attempts. Please try again later'; end if;
  if p_guest and (select count(*) from alum.payment x where x.org_id = p_org and x.created_by is null and x.created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Too many payment attempts. Please try again later';
  end if;

  if p_purpose = 'donation' then
    select * into c from alum.campaign x where x.id = p_ref and x.org_id = p_org;
    if c.id is null or not c.active then raise exception 'This campaign is not open for giving'; end if;
    v_amt := round(p_amount, 2);
    if v_amt is null or v_amt < 1 or v_amt > 10000000 then raise exception 'Enter an amount between Rs 1 and Rs 1,00,00,000'; end if;
    v_cit := coalesce(nullif(m ->> 'donor_citizenship', ''), 'indian');
    if v_cit not in ('indian', 'nri', 'foreign') then raise exception 'Choose whether you are an Indian resident, an NRI or a foreign citizen'; end if;
    v_pan := nullif(upper(btrim(coalesce(m ->> 'donor_pan', ''))), '');
    if v_pan is not null and v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then raise exception 'Enter a valid PAN, like ABCDE1234F'; end if;
    -- foreign donors are refused unless the donee is FCRA-registered
    select * into e from alum.issuing_entity ie where ie.org_id = p_org and ie.id = c.issuing_entity_id;
    if not found then select * into e from alum.issuing_entity ie where ie.org_id = p_org and ie.is_default; end if;
    if e.id is not null then v_fcra := e.fcra_registered;
    else select * into s from alum.settings st where st.org_id = p_org; v_fcra := coalesce(s.fcra_registered, false); end if;
    if v_cit = 'foreign' and not v_fcra then
      raise exception 'This institution cannot accept donations from foreign citizens (it has no FCRA registration)';
    end if;
    v_meta := jsonb_build_object('donor_citizenship', v_cit, 'donor_pan', v_pan,
      'donor_address', nullif(left(btrim(coalesce(m ->> 'donor_address', '')), 500), ''),
      'anonymous', coalesce((m ->> 'anonymous')::boolean, false), 'consent_recognition', coalesce((m ->> 'consent_recognition')::boolean, false));
    if m ? 'instalment_id' and (m ->> 'instalment_id') ~ '^\d{1,12}$' then v_meta := v_meta || jsonb_build_object('instalment_id', (m ->> 'instalment_id')::bigint); end if;
    if m ? 'team_id' and (m ->> 'team_id') ~ '^\d{1,12}$' then v_meta := v_meta || jsonb_build_object('team_id', (m ->> 'team_id')::bigint); end if;
  else
    select * into h from alum.payment_hook x where x.purpose = p_purpose;
    if h.purpose is null then raise exception 'Paid tickets are not available yet'; end if;
    if to_regprocedure(h.amount_fn || '(uuid,bigint)') is null then raise exception 'Paid tickets are not available yet'; end if;
    execute format('select %s($1, $2)', h.amount_fn) into v_amt using p_org, p_ref;      -- the amount is the registration's, never the browser's
    v_amt := round(v_amt, 2);
    if v_amt is null or v_amt <= 0 then raise exception 'Nothing to pay for this registration'; end if;
    -- one open attempt per registration: an older one expires
    update alum.payment x set status = 'expired' where x.org_id = p_org and x.purpose = p_purpose and x.ref_id = p_ref and x.status = 'created';
  end if;

  insert into alum.payment (org_id, purpose, ref_id, amount, provider, mode, is_test, payer, member_id, created_by)
  values (p_org, p_purpose, p_ref, v_amt, g.provider, g.mode, g.mode <> 'live',
          jsonb_build_object('name', v_name, 'email', nullif(v_email, ''), 'phone', nullif(v_phone, ''), 'meta', v_meta), p_member, p_user)
  returning alum.payment.public_id into v_pid;
  return query select v_pid, v_amt, g.provider, g.mode, 'INR'::text;
end $$;

create or replace function alum.create_payment(p_org uuid, p_purpose text, p_ref_id bigint, p_amount numeric, p_payer jsonb default '{}'::jsonb)
returns table (public_id text, amount numeric, provider text, mode text, currency text)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or alum.role(p_org) is null then raise exception 'Sign in to continue'; end if;
  return query select * from alum._create_payment(p_org, p_purpose, p_ref_id, p_amount, p_payer, auth.uid(), alum.my_member(p_org), false);
end $$;

create or replace function alum.create_payment_guest(p_org uuid, p_purpose text, p_ref_id bigint, p_amount numeric, p_payer jsonb default '{}'::jsonb)
returns table (public_id text, amount numeric, provider text, mode text, currency text)
language sql security definer set search_path = '' as $$
  select * from alum._create_payment(p_org, p_purpose, p_ref_id, p_amount, p_payer, null, null, true)
$$;

-- ------------------------------------------------------------ the Worker's side (service role only)
create or replace function alum.payment_for_gateway(p_public_id text)
returns table (id bigint, org_id uuid, public_id text, purpose text, amount numeric, currency text, status text, provider text, provider_order_id text,
               mode text, config jsonb, secret text, payer_name text, payer_email text, payer_phone text, org_name text, webhook_public_id text, expires_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.org_id, p.public_id, p.purpose, p.amount, p.currency, p.status, p.provider, p.provider_order_id,
         p.mode, g.config,
         (select ds.decrypted_secret from vault.decrypted_secrets ds where ds.id = g.secret_id and ds.name like 'alumpay:' || p.org_id || ':%'),
         p.payer ->> 'name', p.payer ->> 'email', p.payer ->> 'phone',
         coalesce((select st.display_name from alum.settings st where st.org_id = p.org_id), (select o.name from core.organisation o where o.id = p.org_id)),
         g.webhook_public_id, p.expires_at
  from alum.payment p join alum.gateway_setting g on g.org_id = p.org_id
  where p.public_id = p_public_id
$$;

create or replace function alum.set_payment_ref(p_public_id text, p_provider_order_id text) returns void
language sql security definer set search_path = '' as $$
  update alum.payment set provider_order_id = left(p_provider_order_id, 120) where public_id = p_public_id and status = 'created'
$$;

create or replace function alum.fail_payment(p_public_id text, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update alum.payment set status = 'failed', failure_reason = left(p_reason, 200) where public_id = p_public_id and status = 'created'
$$;

-- Where a payment stands: the payer or a money role, or the Worker (no end-user).
create or replace function alum.payment_status(p_public_id text)
returns table (public_id text, org_id uuid, purpose text, ref_id bigint, amount numeric, status text, paid_at timestamptz, needs_review boolean)
language sql stable security definer set search_path = '' as $$
  select p.public_id, p.org_id, p.purpose, p.ref_id, p.amount, p.status, p.paid_at, p.needs_review
  from alum.payment p
  where p.public_id = p_public_id and (auth.uid() is null or p.created_by = auth.uid() or alum._money(p.org_id))
$$;

-- The gateway proved the money. Idempotent: a second confirmation changes nothing.
create or replace function alum.complete_payment(p_public_id text, p_provider_payment_id text, p_amount numeric, p_raw jsonb default '{}'::jsonb)
returns table (ok boolean, message text)
language plpgsql security definer set search_path = '' as $$
declare
  p alum.payment; h alum.payment_hook; m jsonb; v_don bigint; v_mode text; v_method text; v_inst bigint;
begin
  select * into p from alum.payment x where x.public_id = p_public_id for update;
  if p.id is null then return query select false, 'Unknown payment'::text; return; end if;
  if p.status in ('paid', 'refunded') then return query select true, 'Already recorded'::text; return; end if;
  if coalesce(p_provider_payment_id, '') = '' then return query select false, 'Missing gateway payment id'::text; return; end if;
  if exists (select 1 from alum.payment x where x.org_id = p.org_id and x.provider = p.provider and x.provider_payment_id = p_provider_payment_id and x.id <> p.id) then
    return query select false, 'That gateway payment was already recorded'::text; return;
  end if;
  if round(p_amount, 2) <> p.amount then
    update alum.payment set status = 'failed', provider_payment_id = left(p_provider_payment_id, 120), needs_review = true,
      review_reason = 'The gateway reports ' || round(p_amount, 2) || ' but ' || p.amount || ' was due', failure_reason = 'Amount did not match'
    where id = p.id;
    return query select false, 'Amount did not match'::text; return;
  end if;

  update alum.payment set status = 'paid', provider_payment_id = left(p_provider_payment_id, 120),
    paid_at = coalesce(nullif(p_raw ->> 'paid_at', '')::timestamptz, now()),
    raw = case when octet_length(p_raw::text) <= 4000 then p_raw else '{}'::jsonb end
  where id = p.id;

  -- what the payment is for; a failure here keeps the money recorded and flags it for review
  begin
    if p.purpose = 'donation' then
      m := p.payer -> 'meta';
      v_method := lower(coalesce(p_raw ->> 'method', ''));
      v_mode := case v_method when 'upi' then 'upi' when 'card' then 'card' when 'netbanking' then 'bank_transfer' else 'other' end;
      v_inst := nullif(m ->> 'instalment_id', '')::bigint;
      insert into alum.donation (org_id, campaign_id, member_id, donor_name, donor_email, donor_pan, donor_address, donor_citizenship, amount, mode, reference,
                                 donated_on, payment_id, is_test, anonymous, consent_recognition, created_by)
      values (p.org_id, p.ref_id, p.member_id, p.payer ->> 'name', p.payer ->> 'email', m ->> 'donor_pan', m ->> 'donor_address',
              coalesce(m ->> 'donor_citizenship', 'indian'), p.amount, v_mode, left(p.provider || ' ' || p_provider_payment_id, 80),
              (now() at time zone 'Asia/Kolkata')::date, p.id, p.is_test, coalesce((m ->> 'anonymous')::boolean, false),
              coalesce((m ->> 'consent_recognition')::boolean, false), p.created_by)
      returning id into v_don;
      update alum.payment set result_ref = v_don where id = p.id;
      perform alum._link_donation(v_don, m);
    else
      select * into h from alum.payment_hook x where x.purpose = p.purpose;
      if h.purpose is null then raise exception 'No handler is registered for % payments', p.purpose; end if;
      execute format('select %s($1)', h.paid_fn) using p.id;
    end if;
  exception when others then
    update alum.payment set needs_review = true, review_reason = left('Paid, but not applied: ' || sqlerrm, 300) where id = p.id;
  end;
  return query select true, 'Recorded'::text;
end $$;

-- A refund from the gateway: the donation is cancelled (never deleted) and its receipt number voided with a reason.
create or replace function alum.refund_payment(p_public_id text, p_amount numeric, p_ref text, p_reason text)
returns table (ok boolean, message text)
language plpgsql security definer set search_path = '' as $$
declare p alum.payment; h alum.payment_hook; v_new integer; v_total numeric;
begin
  select * into p from alum.payment x where x.public_id = p_public_id for update;
  if p.id is null or p.status not in ('paid', 'refunded') then return query select false, 'Nothing to refund'::text; return; end if;
  insert into alum.payment_refund (org_id, payment_id, provider_ref, amount, reason)
  values (p.org_id, p.id, left(coalesce(p_ref, ''), 80), round(p_amount, 2), left(p_reason, 200)) on conflict (payment_id, provider_ref) do nothing;
  get diagnostics v_new = row_count;
  if v_new = 0 then return query select true, 'Already recorded'::text; return; end if;
  select coalesce(sum(r.amount), 0) into v_total from alum.payment_refund r where r.payment_id = p.id;
  update alum.payment set refunded_amount = v_total where id = p.id;
  if v_total < p.amount then
    update alum.payment set needs_review = true, review_reason = 'Partly refunded: ' || v_total || ' of ' || p.amount || '. Review the donation.' where id = p.id;
    return query select true, 'Partial refund recorded'::text; return;
  end if;
  update alum.payment set status = 'refunded' where id = p.id;
  begin
    if p.purpose = 'donation' then
      update alum.donation set status = 'cancelled', cancel_reason = left('Refunded: ' || coalesce(nullif(p_reason, ''), 'by the gateway'), 300)
       where payment_id = p.id and status = 'recorded';
    else
      select * into h from alum.payment_hook x where x.purpose = p.purpose;
      if h.purpose is not null then execute format('select %s($1, $2, $3)', h.refund_fn) using p.id, v_total, p_reason; end if;
    end if;
  exception when others then
    update alum.payment set needs_review = true, review_reason = left('Refunded, but not applied: ' || sqlerrm, 300) where id = p.id;
  end;
  return query select true, 'Refund recorded'::text;
end $$;

-- ------------------------------------------------------------ row security and grants
alter table alum.issuing_entity enable row level security;
alter table alum.gateway_setting enable row level security;
alter table alum.payment enable row level security;
alter table alum.payment_refund enable row level security;
alter table alum.payment_hook enable row level security;

drop policy if exists entity_read on alum.issuing_entity;
create policy entity_read on alum.issuing_entity for select to authenticated using (alum._office(org_id));
drop policy if exists payment_read on alum.payment;
create policy payment_read on alum.payment for select to authenticated using (alum._money(org_id) or created_by = auth.uid());
drop policy if exists payment_refund_read on alum.payment_refund;
create policy payment_refund_read on alum.payment_refund for select to authenticated using (alum._money(org_id));

-- no direct writes: everything goes through the functions above
revoke all on alum.issuing_entity, alum.gateway_setting, alum.payment, alum.payment_refund, alum.payment_hook from public, anon, authenticated;
grant select on alum.issuing_entity, alum.payment_refund to authenticated;
grant select (id, org_id, public_id, purpose, ref_id, amount, currency, provider, mode, is_test, status, failure_reason, member_id, needs_review, review_reason,
              refunded_amount, result_ref, paid_at, created_at, created_by, expires_at, payer) on alum.payment to authenticated;
grant all on alum.issuing_entity, alum.gateway_setting, alum.payment, alum.payment_refund, alum.payment_hook to service_role;
grant usage, select on all sequences in schema alum to authenticated, service_role;

revoke all on function
  alum.gateway_view(uuid), alum.save_gateway(uuid, text, text, jsonb), alum.set_gateway_secret(uuid, text), alum.gateway_status(uuid),
  alum.save_entity(uuid, bigint, text, text, text, text, text, date, boolean, text, date, text, boolean), alum.confirm_entity(uuid, bigint),
  alum._create_payment(uuid, text, bigint, numeric, jsonb, uuid, bigint, boolean),
  alum.create_payment(uuid, text, bigint, numeric, jsonb), alum.create_payment_guest(uuid, text, bigint, numeric, jsonb),
  alum.payment_for_gateway(text), alum.set_payment_ref(text, text), alum.fail_payment(text, text), alum.payment_status(text),
  alum.complete_payment(text, text, numeric, jsonb), alum.refund_payment(text, numeric, text, text), alum._link_donation(bigint, jsonb)
  from public, anon, authenticated;
grant execute on function
  alum.gateway_view(uuid), alum.save_gateway(uuid, text, text, jsonb), alum.set_gateway_secret(uuid, text), alum.gateway_status(uuid),
  alum.save_entity(uuid, bigint, text, text, text, text, text, date, boolean, text, date, text, boolean), alum.confirm_entity(uuid, bigint),
  alum.create_payment(uuid, text, bigint, numeric, jsonb), alum.payment_status(text)
  to authenticated;
grant execute on function
  alum.gateway_status(uuid), alum.create_payment_guest(uuid, text, bigint, numeric, jsonb), alum.payment_for_gateway(text),
  alum.set_payment_ref(text, text), alum.fail_payment(text, text), alum.payment_status(text),
  alum.complete_payment(text, text, numeric, jsonb), alum.refund_payment(text, numeric, text, text)
  to service_role;
grant execute on function alum._create_payment(uuid, text, bigint, numeric, jsonb, uuid, bigint, boolean) to service_role;

-- abandoned attempts expire (every 10 minutes)
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'alum-payments-expire';
  perform cron.schedule('alum-payments-expire', '*/10 * * * *', $q$update alum.payment set status = 'expired' where status = 'created' and expires_at < now()$q$);
end $$;

commit;
