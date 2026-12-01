-- Eternity Alumni, package D (giving), part 3: alumni association membership (annual and lifetime dues,
-- paid through the institution's own gateway, with their OWN receipts: dues are not 80G donations),
-- and more gateways (PayU, Cashfree, PayPal) per institution. Depends on 0368 and 0369. Idempotent.

begin;

-- ------------------------------------------------------------ more gateways
alter table alum.gateway_setting drop constraint if exists gateway_setting_provider_check;
alter table alum.gateway_setting add constraint gateway_setting_provider_check check (provider in ('off', 'razorpay', 'payu', 'cashfree', 'paypal', 'test'));

-- config (non-secret) holds the public id of the merchant; the secret JSON {"key_secret": "...", "webhook_secret": "..."} goes to Vault.
--   razorpay: key_id (rzp_test_/rzp_live_)   payu: key (merchant key), key_secret = salt
--   cashfree: app_id, key_secret = secret key   paypal: client_id, key_secret = client secret
create or replace function alum.save_gateway(p_org uuid, p_provider text, p_mode text, p_config jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_key text; v_field text; v_secret boolean; v_cfg jsonb;
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can change payment settings'; end if;
  if p_provider not in ('off', 'razorpay', 'payu', 'cashfree', 'paypal', 'test') then raise exception 'Choose a gateway from the list'; end if;
  if p_provider = 'test' and p_mode <> 'test' then raise exception 'The test gateway works in test mode only'; end if;
  v_cfg := '{}'::jsonb;
  if p_provider not in ('off', 'test') then
    if p_mode not in ('sandbox', 'live') then raise exception 'Choose sandbox or live'; end if;
    v_field := case p_provider when 'razorpay' then 'key_id' when 'payu' then 'key' when 'cashfree' then 'app_id' else 'client_id' end;
    v_key := btrim(coalesce(p_config ->> v_field, ''));
    if v_key !~ '^[A-Za-z0-9_\-]{6,100}$' then raise exception 'Enter the merchant key id for this gateway'; end if;
    if p_provider = 'razorpay' then
      if v_key !~ '^rzp_(test|live)_' then raise exception 'Enter the Razorpay key id (it starts with rzp_test_ or rzp_live_)'; end if;
      if (p_mode = 'sandbox') <> (v_key like 'rzp_test_%') then raise exception 'Sandbox needs a rzp_test_ key and live needs a rzp_live_ key'; end if;
    end if;
    v_cfg := jsonb_build_object(v_field, v_key);
    select g.secret_id is not null into v_secret from alum.gateway_setting g where g.org_id = p_org;
    if p_mode = 'live' and not coalesce(v_secret, false) then raise exception 'Save the key secret before going live'; end if;
  end if;
  insert into alum.gateway_setting (org_id, provider, mode, config, updated_by)
  values (p_org, p_provider, case when p_provider = 'off' then 'test' else p_mode end, v_cfg, auth.uid())
  on conflict (org_id) do update set provider = excluded.provider, mode = excluded.mode, config = excluded.config,
    updated_at = now(), updated_by = auth.uid();
end $$;

-- ------------------------------------------------------------ membership plans and memberships
create table if not exists alum.member_plan (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  kind        text not null check (kind in ('annual', 'lifetime')),
  amount      numeric(15,2) not null check (amount > 0 and amount <= 10000000),
  description text check (description is null or char_length(description) <= 500),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, id)
);

create table if not exists alum.membership (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  member_id        bigint not null,
  plan_id          bigint not null,
  plan_name        text not null,
  kind             text not null,
  amount           numeric(15,2) not null check (amount > 0),
  status           text not null default 'pending' check (status in ('pending', 'active', 'expired', 'cancelled')),
  starts_on        date,
  ends_on          date,                         -- null for lifetime
  mode             text,                         -- how it was paid: upi, card, cheque ...
  reference        text check (reference is null or char_length(reference) <= 80),
  payment_id       bigint references alum.payment(id) on delete set null,
  is_test          boolean not null default false,
  receipt_number   text,                         -- MEM/2026-27/0001: a dues receipt, never an 80G receipt
  receipt_entity   jsonb,
  void_reason      text check (void_reason is null or char_length(void_reason) <= 300),
  reminded_on      date,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id),
  foreign key (org_id, plan_id) references alum.member_plan (org_id, id),
  unique (org_id, id)
);
create unique index if not exists membership_receipt on alum.membership (org_id, receipt_number) where receipt_number is not null;
create index if not exists membership_member on alum.membership (org_id, member_id, status);
create index if not exists membership_ends on alum.membership (org_id, ends_on) where status = 'active';

-- Gives the membership its dates and its own receipt number (series MEM). Internal.
create or replace function alum._membership_activate(p_id bigint, p_mode text, p_reference text, p_paid_on date, p_payment bigint, p_test boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m alum.membership; v_from date; v_n integer; v_ent jsonb; e alum.issuing_entity; v_org text;
begin
  select * into m from alum.membership x where x.id = p_id for update;
  if m.id is null or m.status = 'active' then return; end if;
  if m.status <> 'pending' then raise exception 'This membership is no longer waiting for payment'; end if;
  -- renewal: a new year starts when the current one ends
  select greatest(p_paid_on, max(x.ends_on) + 1) into v_from from alum.membership x
   where x.org_id = m.org_id and x.member_id = m.member_id and x.status = 'active' and x.kind = 'annual' and x.id <> m.id;
  v_from := coalesce(v_from, p_paid_on);
  select * into e from alum.issuing_entity ie where ie.org_id = m.org_id and ie.is_default;
  select coalesce(st.display_name, o.name) into v_org from core.organisation o left join alum.settings st on st.org_id = o.id where o.id = m.org_id;
  v_ent := jsonb_build_object('name', coalesce(e.name, v_org), 'address', e.address, 'kind', coalesce(e.kind, 'institution'));
  if not p_test then
    insert into alum.series as sr (org_id, prefix, fy, current) values (m.org_id, 'MEM', alum.fy(p_paid_on), 1)
    on conflict (org_id, prefix, fy) do update set current = sr.current + 1 returning current into v_n;
  end if;
  update alum.membership set status = 'active', starts_on = v_from,
      ends_on = case when kind = 'annual' then (v_from + interval '1 year' - interval '1 day')::date end,
      mode = p_mode, reference = left(p_reference, 80), payment_id = p_payment, is_test = p_test,
      receipt_number = case when p_test then null else 'MEM/' || alum.fy(p_paid_on) || '/' || lpad(v_n::text, 4, '0') end,
      receipt_entity = v_ent
   where id = p_id;
end $$;

-- hooks for the shared payment contract (purpose 'membership')
create or replace function alum._membership_amount(p_org uuid, p_ref bigint) returns numeric
language plpgsql security definer set search_path = '' as $$
declare m alum.membership;
begin
  select * into m from alum.membership x where x.id = p_ref and x.org_id = p_org;
  if m.id is null or m.status <> 'pending' then raise exception 'This membership is not waiting for payment'; end if;
  if m.created_by is distinct from auth.uid() then raise exception 'This membership was started by someone else'; end if;
  return m.amount;
end $$;
create or replace function alum._membership_paid(p_payment bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p alum.payment;
begin
  select * into p from alum.payment x where x.id = p_payment;
  perform alum._membership_activate(p.ref_id, case lower(coalesce(p.raw ->> 'method', '')) when 'upi' then 'upi' when 'card' then 'card' when 'netbanking' then 'bank_transfer' else 'other' end,
    p.provider || ' ' || coalesce(p.provider_payment_id, ''), (now() at time zone 'Asia/Kolkata')::date, p.id, p.is_test);
end $$;
create or replace function alum._membership_refunded(p_payment bigint, p_amount numeric, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update alum.membership set status = 'cancelled', void_reason = left('Refunded: ' || coalesce(nullif(p_reason, ''), 'by the gateway'), 300)
   where payment_id = p_payment and status = 'active'
$$;
insert into alum.payment_hook (purpose, amount_fn, paid_fn, refund_fn) values ('membership', 'alum._membership_amount', 'alum._membership_paid', 'alum._membership_refunded')
  on conflict (purpose) do update set amount_fn = excluded.amount_fn, paid_fn = excluded.paid_fn, refund_fn = excluded.refund_fn;

-- The alumnus chooses a plan: a pending membership whose amount is the plan's. Then the app starts a 'membership' payment for it.
create or replace function alum.start_membership(p_org uuid, p_plan bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_member bigint := alum.my_member(p_org); pl alum.member_plan; v_id bigint;
begin
  if auth.uid() is null or v_member is null then raise exception 'Only verified alumni can join the association'; end if;
  select * into pl from alum.member_plan x where x.id = p_plan and x.org_id = p_org and x.active;
  if pl.id is null then raise exception 'That plan is not available'; end if;
  if pl.kind = 'lifetime' and exists (select 1 from alum.membership x where x.org_id = p_org and x.member_id = v_member and x.kind = 'lifetime' and x.status = 'active') then
    raise exception 'You are already a lifetime member';
  end if;
  update alum.membership set status = 'cancelled', void_reason = 'Replaced by a newer attempt' where org_id = p_org and member_id = v_member and status = 'pending';
  insert into alum.membership (org_id, member_id, plan_id, plan_name, kind, amount) values (p_org, v_member, pl.id, pl.name, pl.kind, pl.amount) returning id into v_id;
  return v_id;
end $$;

-- Finance records dues paid by cheque, cash, bank transfer or UPI.
create or replace function alum.record_membership(p_org uuid, p_member bigint, p_plan bigint, p_mode text, p_reference text, p_paid_on date)
returns table (id bigint, receipt_number text)
language plpgsql security definer set search_path = '' as $$
declare pl alum.member_plan; v_id bigint; v_r text;
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can record dues'; end if;
  if p_mode not in ('cash', 'cheque', 'bank_transfer', 'upi', 'card', 'other') then raise exception 'Choose how it was paid'; end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Kolkata')::date or p_paid_on < date '2000-01-01' then raise exception 'Choose a date that is not in the future'; end if;
  select * into pl from alum.member_plan x where x.id = p_plan and x.org_id = p_org;
  if pl.id is null then raise exception 'That plan was not found'; end if;
  if not exists (select 1 from alum.member m where m.id = p_member and m.org_id = p_org and m.status = 'verified') then raise exception 'Choose a verified alumnus'; end if;
  insert into alum.membership (org_id, member_id, plan_id, plan_name, kind, amount) values (p_org, p_member, pl.id, pl.name, pl.kind, pl.amount) returning alum.membership.id into v_id;
  perform alum._membership_activate(v_id, p_mode, p_reference, p_paid_on, null, false);
  select x.receipt_number into v_r from alum.membership x where x.id = v_id;
  return query select v_id, v_r;
end $$;

create or replace function alum.cancel_membership(p_org uuid, p_id bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not alum._money(p_org) then raise exception 'Only the owner or finance role can cancel a membership'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give a reason for cancelling'; end if;
  if exists (select 1 from alum.membership m where m.id = p_id and m.org_id = p_org and m.payment_id is not null
             and exists (select 1 from alum.payment p where p.id = m.payment_id and p.status = 'paid')) then
    raise exception 'This was paid online. Refund it from your gateway dashboard; it is cancelled here when the refund arrives';
  end if;
  update alum.membership set status = 'cancelled', void_reason = left(btrim(p_reason), 300) where id = p_id and org_id = p_org and status in ('pending', 'active');
  if not found then raise exception 'That membership could not be cancelled'; end if;
end $$;

-- A dues receipt as a document (member, finance, office). Not an 80G receipt.
create or replace function alum.membership_receipt(p_org uuid, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m alum.membership; v_name text; v_own boolean;
begin
  select * into m from alum.membership x where x.id = p_id and x.org_id = p_org;
  if m.id is null then return null; end if;
  v_own := coalesce(m.member_id = alum.my_member(p_org), false);
  if not (v_own or coalesce(alum._office(p_org), false)) then return null; end if;
  select a.full_name into v_name from alum.member a where a.id = m.member_id;
  return jsonb_build_object('id', m.id, 'receipt_number', m.receipt_number, 'status', m.status, 'plan', m.plan_name, 'kind', m.kind, 'amount', m.amount,
    'starts_on', m.starts_on, 'ends_on', m.ends_on, 'mode', m.mode, 'reference', m.reference, 'is_test', m.is_test, 'void_reason', m.void_reason,
    'member_name', v_name, 'entity', m.receipt_entity);
end $$;

-- Daily: memberships past their end date expire; members get an in-app reminder 30 days before and again on the day.
create or replace function alum.membership_sweep() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  update alum.membership set status = 'expired' where status = 'active' and ends_on < current_date;
  for r in select m.id, m.org_id, m.member_id from alum.membership m
            where m.status = 'active' and m.ends_on <= current_date + 30 and (m.reminded_on is null or m.reminded_on < current_date - 14)
              and not exists (select 1 from alum.membership x where x.org_id = m.org_id and x.member_id = m.member_id and x.status = 'active' and (x.kind = 'lifetime' or x.ends_on > m.ends_on))
            order by m.ends_on limit 500
  loop
    begin perform alum.notify(r.org_id, r.member_id, 'membership_renew', 'membership:' || r.id); exception when others then null; end;
    update alum.membership set reminded_on = current_date where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------------------ row security and grants
alter table alum.member_plan enable row level security;
alter table alum.membership enable row level security;
drop policy if exists member_plan_read on alum.member_plan;
create policy member_plan_read on alum.member_plan for select to authenticated using (alum.role(org_id) is not null);
drop policy if exists member_plan_write on alum.member_plan;
create policy member_plan_write on alum.member_plan for all to authenticated using (alum._money(org_id)) with check (alum._money(org_id));
drop policy if exists membership_read on alum.membership;
create policy membership_read on alum.membership for select to authenticated using (alum._office(org_id) or member_id = alum.my_member(org_id));

revoke all on alum.member_plan, alum.membership from public, anon, authenticated;
grant select, insert, update, delete on alum.member_plan to authenticated;
grant select (id, org_id, member_id, plan_id, plan_name, kind, amount, status, starts_on, ends_on, mode, reference, is_test, receipt_number, void_reason, created_at) on alum.membership to authenticated;
grant all on alum.member_plan, alum.membership to service_role;
grant usage, select on all sequences in schema alum to authenticated, service_role;

revoke all on function alum.save_gateway(uuid, text, text, jsonb), alum._membership_activate(bigint, text, text, date, bigint, boolean), alum._membership_amount(uuid, bigint),
  alum._membership_paid(bigint), alum._membership_refunded(bigint, numeric, text), alum.start_membership(uuid, bigint),
  alum.record_membership(uuid, bigint, bigint, text, text, date), alum.cancel_membership(uuid, bigint, text), alum.membership_receipt(uuid, bigint), alum.membership_sweep()
  from public, anon, authenticated;
grant execute on function alum.save_gateway(uuid, text, text, jsonb), alum.start_membership(uuid, bigint), alum.record_membership(uuid, bigint, bigint, text, text, date),
  alum.cancel_membership(uuid, bigint, text), alum.membership_receipt(uuid, bigint) to authenticated;
grant execute on function alum._membership_amount(uuid, bigint), alum._membership_paid(bigint), alum._membership_refunded(bigint, numeric, text),
  alum.membership_sweep() to service_role;

do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'alum-membership-sweep';
  perform cron.schedule('alum-membership-sweep', '15 22 * * *', $q$select alum.membership_sweep()$q$);
end $$;

commit;
