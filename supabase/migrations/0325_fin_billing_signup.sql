-- Eternity Finance foundation (0325): self sign-up, 14-day trial, plans and invoices (pricing is a PLACEHOLDER the owner
-- sets in core.plan), read-only after the trial, branding settings, the console functions for the Eternity team.
-- Needs 0324. Idempotent. Copies the pattern of HR 0274 (own schema objects: fin.*, nothing shared with HR).
--   * one organisation = one legal entity; billed per organisation per month plus users above the included ones
--   * no free tier: after the trial (or 7 days after a paid period) the books stay readable, nothing can be changed
--   * data is never deleted for non-payment
begin;

-- ============================================================ 1. states (name to GST state code)
create or replace function fin.state_code(p_name text) returns text language sql immutable as $$
  select (array['01','02','03','04','05','06','07','08','09','10','11','12','13','14','15','16','17','18','19','20','21','22','23','24','26','27','29','30','31','32','33','34','35','36','37','38'])[
    array_position(array['Jammu and Kashmir','Himachal Pradesh','Punjab','Chandigarh','Uttarakhand','Haryana','Delhi','Rajasthan','Uttar Pradesh','Bihar','Sikkim',
      'Arunachal Pradesh','Nagaland','Manipur','Mizoram','Tripura','Meghalaya','Assam','West Bengal','Jharkhand','Odisha','Chhattisgarh','Madhya Pradesh','Gujarat',
      'Dadra and Nagar Haveli and Daman and Diu','Maharashtra','Karnataka','Goa','Lakshadweep','Kerala','Tamil Nadu','Puducherry','Andaman and Nicobar Islands',
      'Telangana','Andhra Pradesh','Ladakh'], p_name)]
$$;

-- ============================================================ 2. settings: branding and kind
alter table fin.settings add column if not exists brand_name text check (brand_name is null or char_length(btrim(brand_name)) between 1 and 120);
alter table fin.settings add column if not exists logo_data text check (logo_data is null or (char_length(logo_data) <= 300000 and logo_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));
alter table fin.settings add column if not exists logo_version integer not null default 0;
alter table fin.settings add column if not exists colour text not null default '#1f2937' check (colour ~ '^#[0-9a-fA-F]{6}$');
alter table fin.settings add column if not exists sub_address text check (sub_address is null or sub_address ~ '^[a-z0-9][a-z0-9-]{0,62}$');
alter table fin.settings add column if not exists org_kind text check (org_kind is null or org_kind in ('school', 'college', 'university', 'business', 'trust', 'other'));
create unique index if not exists fin_settings_sub_address on fin.settings (lower(sub_address)) where sub_address is not null;

create or replace function fin.settings_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.logo_data is distinct from old.logo_data then new.logo_version := old.logo_version + 1; end if;
  return new;
end $$;
drop trigger if exists settings_touch on fin.settings;
create trigger settings_touch before update on fin.settings for each row execute function fin.settings_touch();

drop policy if exists settings_write on fin.settings;
create policy settings_write on fin.settings for update to authenticated
  using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'))
  with check (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'));

-- ============================================================ 3. plans (PLACEHOLDER prices, paise per organisation per month)
insert into core.plan (product_code, code, name, price_paise, period, features) values
  ('finance', 'fin_standard', 'Finance',          99900,  'month', '{"included_users":5,"extra_user_paise":9900,"modules":["ledger","reports","banking","tax"]}'),
  ('finance', 'fin_fees',     'Finance + Fees',   149900, 'month', '{"included_users":5,"extra_user_paise":9900,"modules":["ledger","reports","banking","tax","fees"]}')
on conflict (product_code, code) do nothing;
update core.product set status = 'beta' where code = 'finance' and status = 'planned';

-- ============================================================ 4. billing tables
create table if not exists fin.billing_event (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  at           timestamptz not null default now(),
  kind         text not null check (kind in ('trial_started', 'trial_extended', 'trial_ended', 'plan_changed', 'invoice_raised',
                                             'invoice_void', 'payment_recorded', 'suspended', 'reactivated')),
  detail       jsonb not null default '{}'::jsonb,
  amount_paise bigint,
  actor_id     uuid,
  actor_label  text
);
create index if not exists fin_billing_event_org on fin.billing_event (org_id, at desc);

create sequence if not exists fin.invoice_no_seq;
create table if not exists fin.invoice (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  number          text not null unique,
  period_start    date not null,
  period_end      date not null,
  plan_code       text not null,
  quantity        integer not null check (quantity >= 0),     -- users counted on the 1st
  free_users      integer not null default 0,
  unit_paise      bigint not null check (unit_paise >= 0),    -- the plan's monthly price
  extra_user_paise bigint not null default 0,
  amount_paise    bigint not null check (amount_paise >= 0),
  status          text not null default 'open' check (status in ('open', 'paid', 'void')),
  issued_at       timestamptz not null default now(),
  due_on          date not null,
  paid_at         timestamptz,
  payment_method  text check (payment_method is null or payment_method in ('bank_transfer', 'upi', 'cheque', 'cash', 'razorpay', 'other')),
  payment_ref     text check (payment_ref is null or char_length(payment_ref) <= 120),
  razorpay_order  text,
  note            text check (note is null or char_length(note) <= 300),
  check (period_end >= period_start),
  check ((status = 'paid') = (paid_at is not null)),
  unique (org_id, id)
);
create unique index if not exists fin_invoice_one_per_period on fin.invoice (org_id, period_start) where status <> 'void';

create or replace function fin.billing_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Billing history cannot be changed';
end $$;
drop trigger if exists billing_event_append_only on fin.billing_event;
create trigger billing_event_append_only before update or delete on fin.billing_event
  for each row execute function fin.billing_append_only();
select fin.audit_attach('fin.invoice');

-- ============================================================ 5. trial and read-only
create or replace function fin._sub(p_org uuid) returns core.subscription
language sql stable security definer set search_path = '' as $$
  select s from core.subscription s
  where s.org_id = p_org and s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due', 'paused')
  limit 1
$$;

-- People with a role in the organisation (owner and admins included): the billable users.
create or replace function fin._seats(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from (
    select m.user_id from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin')
    union select g.user_id from fin.role_grant g where g.org_id = p_org
    union select t.user_id from fin.team t where t.org_id = p_org) x
$$;

create or replace function fin.writable(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription;
begin
  s := fin._sub(p_org);
  if s.id is null then return true; end if;          -- no live subscription: row security already closes everything
  if s.status = 'paused' then return false; end if;
  if s.status = 'trial' and (s.trial_ends_at is null or s.trial_ends_at > now()) then return true; end if;
  if s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then return true; end if;
  return false;
end $$;

create or replace function fin.guard_writable() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> 'org_id')::uuid;
begin
  if pg_trigger_depth() > 1 or fin.is_platform_owner() or current_setting('fin.wok', true) = v_org::text then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if not fin.writable(v_org) then
    raise exception 'This organisation''s trial or plan has ended, so Eternity Finance is read-only. Ask the account owner to pay the open invoice.'
      using errcode = 'P0001';
  end if;
  perform set_config('fin.wok', v_org::text, true);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- Billing, sign-up and demo bookkeeping stay writable (payments must always be recordable).
create or replace function fin.attach_write_guard(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  if split_part(p_table::text, '.', 2) in ('billing_event', 'invoice', 'signup_intent', 'demo_site', 'audit_event') or p_table::text like 'fin.audit_event\_%' then return; end if;
  execute format('drop trigger if exists write_guard on %s', p_table);
  execute format('create trigger write_guard before insert or update or delete on %s for each row execute function fin.guard_writable()', p_table);
end $$;
do $g$
declare t record;
begin
  for t in select c.oid::regclass as r from pg_class c
           where c.relnamespace = 'fin'::regnamespace and c.relkind = 'r' and not c.relispartition
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) loop
    perform fin.attach_write_guard(t.r);
  end loop;
end $g$;

-- ============================================================ 6. sign-up
create table if not exists fin.signup_intent (
  email      text primary key,
  org_name   text not null,
  kind       text not null,
  state      text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  org_id     uuid references core.organisation(id) on delete set null
);
alter table fin.signup_intent enable row level security;
revoke all on fin.signup_intent from public, anon, authenticated;
grant select, insert, update, delete on fin.signup_intent to service_role;

-- the shared sign-in lookup also admits a person who just started a Finance sign-up (live definition patched in place)
do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('core.login_for_email(text)'::regprocedure);
  if d not like '%fin.signup_intent%' then
    d2 := replace(d, 'or exists (select 1 from core.signup_intent i', 'or exists (select 1 from fin.signup_intent i where i.email = lower(btrim(p_email)) and i.used_at is null and i.expires_at > now())
      or exists (select 1 from core.signup_intent i');
    if d2 = d then raise exception 'login_for_email patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

create or replace function fin.signup_begin(p_email text, p_name text, p_kind text, p_state text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then raise exception 'Enter a valid email address'; end if;
  if char_length(btrim(p_name)) not between 2 and 120 then raise exception 'Enter the organisation name (2 to 120 letters)'; end if;
  if p_kind not in ('school', 'college', 'university', 'business', 'trust', 'other') then raise exception 'Choose the type of organisation'; end if;
  if p_state is not null and p_state <> '' and fin.state_code(p_state) is null then raise exception 'Choose a state from the list'; end if;
  if (select count(*) from fin.signup_intent where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Sign-up is busy right now. Please try again in a few minutes.';
  end if;
  insert into fin.signup_intent (email, org_name, kind, state, created_at, expires_at, used_at, org_id)
  values (v_email, btrim(p_name), p_kind, nullif(p_state, ''), now(), now() + interval '30 minutes', null, null)
  on conflict (email) do update
    set org_name = excluded.org_name, kind = excluded.kind, state = excluded.state,
        created_at = now(), expires_at = excluded.expires_at, used_at = null, org_id = null;
end $$;

-- The organisation: owner, 14-day trial, settings. Service role only. NO chart of accounts and NO data: the owner runs setup.
create or replace function fin.signup_organisation(p_name text, p_kind text, p_state text, p_owner_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid; v_org uuid; v_member uuid; v_plan uuid; v_name text := btrim(p_name);
  v_base text; v_sub text; v_n int := 1; v_state text := nullif(btrim(coalesce(p_state, '')), '');
begin
  if char_length(v_name) not between 2 and 120 then raise exception 'Enter the organisation name (2 to 120 letters)'; end if;
  if p_kind not in ('school', 'college', 'university', 'business', 'trust', 'other') then raise exception 'Choose the type of organisation'; end if;
  if v_state is not null and fin.state_code(v_state) is null then raise exception 'Choose a state from the list'; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_owner_email));
  if v_user is null then raise exception 'No login for that email'; end if;
  if (select count(*) from core.membership m join core.subscription s on s.org_id = m.org_id and s.product_code = 'finance'
       where m.user_id = v_user and m.role = 'owner') >= 5 then
    raise exception 'This login already owns five organisations on Eternity Finance';
  end if;

  v_base := trim(both '-' from left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 40));
  if char_length(v_base) < 2 then v_base := 'org'; end if;
  if exists (select 1 from core.reserved_name r where r.name = v_base) then
    raise exception 'The name "%" is reserved for Eternity. Please choose another.', v_name;
  end if;
  perform pg_advisory_xact_lock(hashtext('fin_signup'));
  v_sub := v_base;
  while exists (select 1 from fin.settings s where lower(s.sub_address) = v_sub)
     or exists (select 1 from core.reserved_name r where r.name = v_sub) loop
    v_n := v_n + 1;
    v_sub := left(v_base, 58) || '-' || v_n;
  end loop;

  insert into core.organisation (name, kind, state, billing_email) values (v_name, p_kind, v_state, lower(btrim(p_owner_email)))
  returning id into v_org;
  insert into core.membership (org_id, user_id, role) values (v_org, v_user, 'owner') returning id into v_member;
  insert into core.product_access (membership_id, product_code) values (v_member, 'finance');
  select id into v_plan from core.plan where product_code = 'finance' and code = 'fin_standard';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, trial_ends_at)
  values (v_org, 'finance', v_plan, 'trial', now(), now() + interval '14 days');

  -- the owner runs setup (chart of accounts) on first visit; "books set up" means accounts exist (fin.my_context.set_up)
  insert into fin.role_grant (org_id, user_id, role, granted_by) values (v_org, v_user, 'finance_head', v_user);
  insert into fin.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (v_org, 'trial_started', jsonb_build_object('days', 14, 'plan', 'fin_standard'), v_user, lower(btrim(p_owner_email)));
  perform fin._log(v_org, 'signup', 'added', 'organisation', v_org::text, v_name, null, null, null,
                   jsonb_build_object('owner', lower(btrim(p_owner_email)), 'kind', p_kind));
  insert into fin.settings (org_id, legal_name, brand_name, sub_address, org_kind, state_code)
  values (v_org, v_name, v_name, v_sub, p_kind, fin.state_code(v_state));
  return v_org;
end $$;

create or replace function fin.signup_finish(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i fin.signup_intent; v_org uuid;
begin
  select * into i from fin.signup_intent where email = lower(btrim(p_email)) for update;
  if not found then return null; end if;
  if i.used_at is not null then
    return case when i.used_at > now() - interval '1 day' then i.org_id end;
  end if;
  if i.expires_at < now() then return null; end if;
  v_org := fin.signup_organisation(i.org_name, i.kind, i.state, i.email);
  update fin.signup_intent set used_at = now(), org_id = v_org where email = i.email;
  return v_org;
end $$;

-- ============================================================ 7. what the shell needs, one call
create or replace function fin.my_context(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s fin.settings; sb core.subscription; v_pl core.plan; v_roles text[];
begin
  if p_org not in (select fin.my_orgs()) then return null; end if;
  select * into s from fin.settings where org_id = p_org;
  sb := fin._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  v_roles := fin.my_roles(p_org);
  return jsonb_build_object(
    'role', fin.role(p_org), 'roles', to_jsonb(v_roles), 'set_up', exists (select 1 from fin.account a where a.org_id = p_org),
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.legal_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null,
                                'logo_version', coalesce(s.logo_version, 0), 'sub', s.sub_address),
    'billing', jsonb_build_object('status', sb.status, 'writable', fin.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', fin.is_platform_owner()));
end $$;

create or replace function fin.my_org_list() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, o.name)::text
  from fin.my_orgs() m(id) join core.organisation o on o.id = m.id left join fin.settings s on s.org_id = o.id
  order by 2
$$;

create or replace function fin.public_brand(p_sub text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', s.brand_name, 'colour', s.colour, 'has_logo', s.logo_data is not null, 'logo_version', s.logo_version)
  from fin.settings s join core.organisation o on o.id = s.org_id
  where lower(s.sub_address) = lower(p_sub) and o.status = 'active'
$$;

-- The billing page in one call.
create or replace function fin.billing_state(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription; p core.plan; v_free int; v_extra bigint; v_seats int;
begin
  if not (fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head')) then raise exception 'Not allowed'; end if;
  s := fin._sub(p_org);
  select * into p from core.plan where id = s.plan_id;
  v_free := coalesce((p.features ->> 'included_users')::int, 5);
  v_extra := coalesce((p.features ->> 'extra_user_paise')::bigint, 0);
  v_seats := fin._seats(p_org);
  return jsonb_build_object(
    'status', s.status, 'plan_code', p.code, 'plan_name', p.name, 'unit_paise', p.price_paise,
    'trial_ends_at', s.trial_ends_at,
    'trial_days_left', case when s.status = 'trial' then greatest(0, ceil(extract(epoch from (s.trial_ends_at - now())) / 86400))::int end,
    'paid_until', s.current_period_end, 'writable', fin.writable(p_org),
    'included_users', v_free, 'extra_user_paise', v_extra, 'users', v_seats,
    'estimate_paise', coalesce(p.price_paise, 0) + greatest(0, v_seats - v_free) * v_extra);
end $$;

create or replace function fin.choose_plan(p_org uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan core.plan;
begin
  if not fin.has_role(p_org, 'owner') then raise exception 'Only the account owner can change the plan'; end if;
  select * into v_plan from core.plan where product_code = 'finance' and code = p_plan and active;
  if not found then raise exception 'Unknown plan'; end if;
  update core.subscription set plan_id = v_plan.id where org_id = p_org and product_code = 'finance' and status in ('trial', 'active', 'past_due');
  insert into fin.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'plan_changed', jsonb_build_object('plan', p_plan), auth.uid(), (select email from auth.users where id = auth.uid()));
end $$;

-- ============================================================ 8. Eternity operator (platform owner only)
create or replace function fin._operator() returns void language plpgsql security definer set search_path = '' as $$
begin
  if not fin.is_platform_owner() then raise exception 'Only the Eternity team can do this'; end if;
  perform set_config('fin.wok', '', true);
end $$;
create or replace function fin._actor() returns text language sql stable security definer set search_path = '' as $$
  select 'Eternity: ' || coalesce((select email from auth.users where id = auth.uid()), 'staff')
$$;

create or replace function fin.console_orgs()
returns table (org_id uuid, name text, kind text, state text, owner_email text, status text, plan_name text,
               trial_ends_at timestamptz, paid_until timestamptz, users integer, writable boolean, open_invoices integer, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform fin._operator();
  return query
  select o.id, coalesce(st.brand_name, o.name)::text, o.kind, o.state, o.billing_email::text, s.status, p.name::text,
         s.trial_ends_at, s.current_period_end, fin._seats(o.id), fin.writable(o.id),
         (select count(*)::int from fin.invoice i where i.org_id = o.id and i.status = 'open'), o.created_at
  from core.subscription s
  join core.organisation o on o.id = s.org_id
  left join fin.settings st on st.org_id = o.id
  left join core.plan p on p.id = s.plan_id
  where s.product_code = 'finance' and s.status in ('trial', 'active', 'past_due', 'paused')
  order by o.created_at desc;
end $$;

create or replace function fin.console_extend_trial(p_org uuid, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform fin._operator();
  if p_days not between 1 and 90 then raise exception 'Extend by 1 to 90 days'; end if;
  update core.subscription
     set status = 'trial', trial_ends_at = greatest(coalesce(trial_ends_at, now()), now()) + make_interval(days => p_days)
   where org_id = p_org and product_code = 'finance' and status in ('trial', 'past_due');
  if not found then raise exception 'This organisation is not on a trial'; end if;
  insert into fin.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'trial_extended', jsonb_build_object('days', p_days), auth.uid(), fin._actor());
end $$;

create or replace function fin.console_set_plan(p_org uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan core.plan;
begin
  perform fin._operator();
  select * into v_plan from core.plan where product_code = 'finance' and code = p_plan and active;
  if not found then raise exception 'Unknown plan'; end if;
  update core.subscription set plan_id = v_plan.id where org_id = p_org and product_code = 'finance' and status in ('trial', 'active', 'past_due', 'paused');
  insert into fin.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'plan_changed', jsonb_build_object('plan', p_plan), auth.uid(), fin._actor());
end $$;

create or replace function fin.console_suspend(p_org uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform fin._operator();
  update core.subscription set status = 'paused', notes = left(p_reason, 300)
   where org_id = p_org and product_code = 'finance' and status in ('trial', 'active', 'past_due');
  if not found then raise exception 'Not an active Finance customer'; end if;
  insert into fin.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'suspended', jsonb_build_object('reason', left(p_reason, 300)), auth.uid(), fin._actor());
end $$;

create or replace function fin.console_reactivate(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s core.subscription;
begin
  perform fin._operator();
  s := fin._sub(p_org);
  if s.id is null or s.status <> 'paused' then raise exception 'This organisation is not suspended'; end if;
  update core.subscription set status = case when s.current_period_end is not null then 'active' else 'trial' end, notes = null where id = s.id;
  insert into fin.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'reactivated', '{}'::jsonb, auth.uid(), fin._actor());
end $$;

-- The invoice for a month: plan price plus users above the included ones (users counted now).
create or replace function fin._raise_invoice(p_org uuid, p_month date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s core.subscription; p core.plan; v_start date := date_trunc('month', p_month)::date; v_q int; v_free int; v_extra bigint; v_amount bigint; v_id bigint;
begin
  s := fin._sub(p_org);
  if s.id is null then raise exception 'Not an active Finance customer'; end if;
  select * into p from core.plan where id = s.plan_id;
  v_q := fin._seats(p_org);
  v_free := coalesce((p.features ->> 'included_users')::int, 5);
  v_extra := coalesce((p.features ->> 'extra_user_paise')::bigint, 0);
  v_amount := coalesce(p.price_paise, 0) + greatest(0, v_q - v_free) * v_extra;
  if v_amount = 0 then return null; end if;
  insert into fin.invoice (org_id, number, period_start, period_end, plan_code, quantity, free_users, unit_paise, extra_user_paise, amount_paise, due_on)
  values (p_org, 'EFIN-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('fin.invoice_no_seq')::text, 5, '0'), v_start,
          (v_start + interval '1 month')::date - 1, p.code, v_q, v_free, p.price_paise, v_extra, v_amount, greatest(fin.today(), v_start) + 7)
  returning id into v_id;
  insert into fin.billing_event (org_id, kind, detail, amount_paise, actor_id, actor_label)
  values (p_org, 'invoice_raised', jsonb_build_object('invoice', v_id, 'month', v_start, 'users', v_q), v_amount, auth.uid(), fin._actor());
  return v_id;
end $$;

create or replace function fin.console_raise_invoice(p_org uuid, p_month date default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform fin._operator();
  if exists (select 1 from fin.invoice i where i.org_id = p_org and i.period_start = date_trunc('month', coalesce(p_month, fin.today()))::date and i.status <> 'void') then
    raise exception 'An invoice for that month already exists';
  end if;
  v_id := fin._raise_invoice(p_org, coalesce(p_month, fin.today()));
  if v_id is null then raise exception 'Nothing to bill for this plan'; end if;
  return v_id;
end $$;

create or replace function fin.console_raise_all(p_month date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0; v_month date := date_trunc('month', coalesce(p_month, fin.today()))::date;
begin
  perform fin._operator();
  for r in select s.org_id from core.subscription s
            where s.product_code = 'finance' and s.status in ('active', 'past_due', 'trial')
              and (s.status <> 'trial' or s.trial_ends_at <= now())
              and not exists (select 1 from fin.invoice i where i.org_id = s.org_id and i.period_start = v_month and i.status <> 'void') loop
    if fin._raise_invoice(r.org_id, v_month) is not null then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

create or replace function fin._mark_paid(p_invoice bigint, p_method text, p_ref text, p_paid_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare i fin.invoice;
begin
  select * into i from fin.invoice where id = p_invoice for update;
  if not found then raise exception 'Invoice not found'; end if;
  if i.status <> 'open' then raise exception 'This invoice is already %', i.status; end if;
  update fin.invoice set status = 'paid', paid_at = coalesce(p_paid_on::timestamptz, now()), payment_method = p_method, payment_ref = left(p_ref, 120)
   where id = i.id;
  update core.subscription
     set status = 'active', current_period_end = greatest(coalesce(current_period_end, now()), (i.period_end + 1)::timestamptz)
   where org_id = i.org_id and product_code = 'finance' and status in ('trial', 'active', 'past_due');
  insert into fin.billing_event (org_id, kind, detail, amount_paise, actor_id, actor_label)
  values (i.org_id, 'payment_recorded', jsonb_build_object('invoice', i.id, 'number', i.number, 'method', p_method, 'ref', left(p_ref, 120)),
          i.amount_paise, auth.uid(), case when auth.uid() is null then 'Online payment' else fin._actor() end);
end $$;

create or replace function fin.console_record_payment(p_invoice bigint, p_method text, p_ref text, p_paid_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform fin._operator();
  if p_method not in ('bank_transfer', 'upi', 'cheque', 'cash', 'other') then raise exception 'Choose how it was paid'; end if;
  perform fin._mark_paid(p_invoice, p_method, p_ref, p_paid_on);
end $$;

create or replace function fin.record_online_payment(p_invoice bigint, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform fin._mark_paid(p_invoice, 'razorpay', p_ref, null);
end $$;

create or replace function fin.console_void_invoice(p_invoice bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i fin.invoice;
begin
  perform fin._operator();
  update fin.invoice set status = 'void', note = left(p_note, 300) where id = p_invoice and status = 'open' returning * into i;
  if not found then raise exception 'Only an open invoice can be voided'; end if;
  insert into fin.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (i.org_id, 'invoice_void', jsonb_build_object('invoice', i.id, 'number', i.number), auth.uid(), fin._actor());
end $$;

-- ============================================================ 9. row security and grants
alter table fin.billing_event enable row level security;
alter table fin.invoice enable row level security;
drop policy if exists billing_event_read on fin.billing_event;
create policy billing_event_read on fin.billing_event for select to authenticated
  using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'));
drop policy if exists invoice_read on fin.invoice;
create policy invoice_read on fin.invoice for select to authenticated
  using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head'));

revoke all on fin.billing_event, fin.invoice from anon, authenticated;
grant select on fin.billing_event, fin.invoice to authenticated;
grant all on fin.billing_event, fin.invoice to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke execute on function fin._sub(uuid), fin._seats(uuid), fin.guard_writable(), fin.attach_write_guard(regclass), fin._operator(), fin._actor(),
  fin._raise_invoice(uuid, date), fin._mark_paid(bigint, text, text, date), fin.billing_append_only(), fin.settings_touch() from public, anon, authenticated;
revoke execute on function fin.state_code(text), fin.writable(uuid), fin.my_context(uuid), fin.my_org_list(), fin.public_brand(text), fin.billing_state(uuid),
  fin.choose_plan(uuid, text), fin.signup_begin(text, text, text, text), fin.signup_organisation(text, text, text, text), fin.signup_finish(text),
  fin.record_online_payment(bigint, text), fin.console_orgs(), fin.console_extend_trial(uuid, integer), fin.console_set_plan(uuid, text),
  fin.console_suspend(uuid, text), fin.console_reactivate(uuid), fin.console_raise_invoice(uuid, date), fin.console_raise_all(date),
  fin.console_record_payment(bigint, text, text, date), fin.console_void_invoice(bigint, text) from public, anon;
grant execute on function fin.state_code(text), fin.writable(uuid), fin.my_context(uuid), fin.my_org_list(), fin.billing_state(uuid), fin.choose_plan(uuid, text),
  fin.console_orgs(), fin.console_extend_trial(uuid, integer), fin.console_set_plan(uuid, text), fin.console_suspend(uuid, text),
  fin.console_reactivate(uuid), fin.console_raise_invoice(uuid, date), fin.console_raise_all(date),
  fin.console_record_payment(bigint, text, text, date), fin.console_void_invoice(bigint, text) to authenticated, service_role;
revoke execute on function fin.signup_begin(text, text, text, text), fin.signup_organisation(text, text, text, text), fin.signup_finish(text),
  fin.record_online_payment(bigint, text), fin.public_brand(text) from authenticated;
grant execute on function fin.signup_begin(text, text, text, text), fin.signup_organisation(text, text, text, text), fin.signup_finish(text),
  fin.record_online_payment(bigint, text), fin.public_brand(text) to service_role;

notify pgrst, 'reload schema';
commit;
