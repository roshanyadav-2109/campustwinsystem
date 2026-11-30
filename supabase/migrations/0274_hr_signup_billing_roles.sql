-- Eternity HR phase 0: HR roles first (this part is applied early so the other
-- HR builds can use it), then self sign-up, trial and billing, branding,
-- locations and the access log (later parts of this same file).
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 1. roles
-- Who may do what inside HR. The account owner (core.membership.role = owner),
-- approvers (anyone with direct reports) and employees (anyone linked to an
-- employee record) are worked out; the four below are given explicitly.
--   hr_head  all HR: records, policies, approvals, letters, reports, payroll checker
--   hr_exec  records, documents, onboarding, attendance fixes, leave admin, letters; no salary figures
--   payroll  structures, monthly run (maker), statutory files, tax declarations
--   accounts payroll register, totals, bank file, challans
create table if not exists hr.role_grant (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('hr_head', 'hr_exec', 'payroll', 'accounts')),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index if not exists role_grant_user on hr.role_grant (user_id);

-- The existing HR team and each organisation's owners and admins keep their
-- full HR access as HR Head.
insert into hr.role_grant (org_id, user_id, role)
select t.org_id, t.user_id, 'hr_head' from hr.team t
on conflict do nothing;
insert into hr.role_grant (org_id, user_id, role)
select m.org_id, m.user_id, 'hr_head'
from core.membership m
where m.role in ('owner', 'admin') and m.status = 'active'
  and exists (select 1 from core.subscription s where s.org_id = m.org_id and s.product_code = 'hr')
on conflict do nothing;

-- has_role(org, role): role is one of owner, hr_head, hr_exec, payroll, accounts,
-- approver, employee. hr_head also counts as hr_exec. The Eternity platform owner
-- (support) has no HR role here: support can administer through is_admin but
-- never reads salary.
create or replace function hr.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m
                              where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'hr_head' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'hr_head')
                     or exists (select 1 from hr.team t where t.org_id = p_org and t.user_id = auth.uid())
    when 'hr_exec' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role in ('hr_head', 'hr_exec'))
                     or exists (select 1 from hr.team t where t.org_id = p_org and t.user_id = auth.uid())
    when 'payroll' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'payroll')
    when 'accounts' then exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'accounts')
    when 'approver' then exists (select 1 from hr.employee e
                                 where e.org_id = p_org and e.status <> 'left' and e.manager_id = hr.my_employee(p_org))
    when 'employee' then hr.my_employee(p_org) is not null
    else false end
$$;

-- HR Head or HR Executive (the people who edit HR records).
create or replace function hr.is_hr_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.has_role(p_org, 'hr_exec')
$$;

-- May the signed-in person see this employee's salary figures? Payroll, HR Head,
-- Accounts, and the employee themself. NOT the account owner, HR Executive,
-- approvers or Eternity support. Every read of salary data should also call
-- hr.log_view (below) so it is logged.
create or replace function hr.can_see_pay(p_org uuid, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.subscribed(p_org) and (
    hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts')
    or (p_employee is not null and p_employee = hr.my_employee(p_org))), false)
$$;

-- hr.is_admin keeps its meaning (existing policies use it) and now also admits
-- HR Heads and HR Executives given through role_grant.
create or replace function hr.is_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select hr.subscribed(p_org) and (
    hr.is_platform_owner()
    or exists (select 1 from core.membership m
             where m.org_id = p_org and m.user_id = auth.uid()
               and m.status = 'active' and m.role in ('owner', 'admin'))
    or exists (select 1 from hr.team t where t.org_id = p_org and t.user_id = auth.uid())
    or exists (select 1 from hr.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role in ('hr_head', 'hr_exec')))
$$;

-- Payroll and Accounts people may open HR too.
create or replace function hr.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o.id from core.organisation o
  where o.status = 'active' and hr.subscribed(o.id)
    and (hr.is_admin(o.id) or hr.my_employee(o.id) is not null
         or exists (select 1 from hr.role_grant g where g.org_id = o.id and g.user_id = auth.uid()))
$$;

alter table hr.role_grant enable row level security;
drop policy if exists role_grant_read on hr.role_grant;
create policy role_grant_read on hr.role_grant for select to authenticated
  using (user_id = auth.uid() or hr.is_hr_admin(org_id) or hr.has_role(org_id, 'owner'));

revoke all on hr.role_grant from anon, authenticated;
grant select on hr.role_grant to authenticated;
grant all on hr.role_grant to service_role;
grant execute on function hr.has_role(uuid, text), hr.is_hr_admin(uuid), hr.can_see_pay(uuid, bigint),
  hr.is_admin(uuid), hr.my_orgs() to authenticated, service_role;

-- ============================================================ 2. states, plans
-- Indian states and union territories (for Professional Tax and the default state).
create or replace function hr.states() returns text[] language sql immutable as $$
  select array['Andaman and Nicobar Islands','Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chandigarh',
    'Chhattisgarh','Dadra and Nagar Haveli and Daman and Diu','Delhi','Goa','Gujarat','Haryana','Himachal Pradesh',
    'Jammu and Kashmir','Jharkhand','Karnataka','Kerala','Ladakh','Lakshadweep','Madhya Pradesh','Maharashtra',
    'Manipur','Meghalaya','Mizoram','Nagaland','Odisha','Puducherry','Punjab','Rajasthan','Sikkim','Tamil Nadu',
    'Telangana','Tripura','Uttar Pradesh','Uttarakhand','West Bengal']
$$;

-- Plans: price in paise per employee per month. PROVISIONAL prices (the owner sets
-- the real ones in core.plan). Every plan is free up to features.free_employees.
insert into core.plan (product_code, code, name, price_paise, period, features) values
  ('hr', 'hr_starter',  'HR',                                   4900,  'month',
     '{"free_employees":10,"modules":["people","attendance","leave"]}'),
  ('hr', 'hr_standard', 'HR + Payroll',                         9900,  'month',
     '{"free_employees":10,"modules":["people","attendance","leave","payroll","statutory"]}'),
  ('hr', 'hr_plus',     'HR + Payroll + Hiring and appraisal', 14900, 'month',
     '{"free_employees":10,"modules":["people","attendance","leave","payroll","statutory","recruitment","appraisal"]}')
on conflict (product_code, code) do nothing;
update core.product set status = 'beta' where code = 'hr' and status = 'planned';

-- ============================================================ 3. settings and locations
create table if not exists hr.settings (
  org_id            uuid primary key references core.organisation(id) on delete cascade,
  brand_name        text not null check (char_length(btrim(brand_name)) between 1 and 120),
  logo_data         text check (logo_data is null or (char_length(logo_data) <= 300000 and logo_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  logo_version      integer not null default 0,
  colour            text not null default '#1f2937' check (colour ~ '^#[0-9a-fA-F]{6}$'),
  sub_address       text check (sub_address is null or sub_address ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  fy_start_month    smallint not null default 4 check (fy_start_month between 1 and 12),
  leave_year        text not null default 'financial' check (leave_year in ('calendar', 'financial', 'academic')),
  default_state     text check (default_state is null or default_state = any (hr.states())),
  week_offs         smallint[] not null default '{0}' check (week_offs <@ array[0,1,2,3,4,5,6]::smallint[]),
  onboarding_done   boolean not null default false,
  onboarding_step   smallint not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists settings_sub_address on hr.settings (lower(sub_address)) where sub_address is not null;
drop trigger if exists settings_touch on hr.settings;
create trigger settings_touch before update on hr.settings for each row execute function hr.touch();

-- a new logo bumps the version (so browsers fetch it again)
create or replace function hr.settings_logo_version() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.logo_data is distinct from old.logo_data then new.logo_version := old.logo_version + 1; end if;
  return new;
end $$;
drop trigger if exists settings_logo_version on hr.settings;
create trigger settings_logo_version before update on hr.settings for each row execute function hr.settings_logo_version();

create table if not exists hr.location (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  state          text check (state is null or state = any (hr.states())),
  is_head_office boolean not null default false,
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);
-- (phase 1's migration may have created a plainer hr.location first; complete it either way)
alter table hr.location add column if not exists is_head_office boolean not null default false;
alter table hr.location add column if not exists active boolean not null default true;
create unique index if not exists location_org_name on hr.location (org_id, name);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'hr.location'::regclass and conname = 'location_state_valid') then
    alter table hr.location add constraint location_state_valid check (state is null or state = any (hr.states()));
  end if;
end $$;
create unique index if not exists location_one_head on hr.location (org_id) where is_head_office;

-- ============================================================ 4. billing tables
create table if not exists hr.billing_event (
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
create index if not exists billing_event_org on hr.billing_event (org_id, at desc);

create sequence if not exists hr.invoice_no_seq;
create table if not exists hr.invoice (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  number          text not null unique,
  period_start    date not null,
  period_end      date not null,
  plan_code       text not null,
  quantity        integer not null check (quantity >= 0),
  free_employees  integer not null default 0,
  unit_paise      bigint not null check (unit_paise >= 0),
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
-- one live invoice per organisation per month
create unique index if not exists invoice_one_per_period on hr.invoice (org_id, period_start) where status <> 'void';

create or replace function hr.billing_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'Billing history cannot be changed';
end $$;
drop trigger if exists billing_event_append_only on hr.billing_event;
create trigger billing_event_append_only before update or delete on hr.billing_event
  for each row execute function hr.billing_append_only();

-- ============================================================ 5. the access log
create sequence if not exists hr.access_event_id_seq;
create table if not exists hr.access_event (
  id         bigint not null default nextval('hr.access_event_id_seq'),
  org_id     uuid not null references core.organisation(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  kind       text not null check (kind in ('change', 'view', 'salary_view', 'export', 'reveal', 'refused', 'billing', 'signup')),
  action     text,                    -- added / changed / removed
  entity     text,
  entity_id  text,
  label      text,
  diff       jsonb,                   -- {field: [old, new]}; sensitive values shown as "•••"
  detail     jsonb,
  ip         inet,
  ua         text,                    -- browser family ("Chrome on Android")
  country    text,
  primary key (id, at)
) partition by range (at);
alter sequence hr.access_event_id_seq owned by hr.access_event.id;
create table if not exists hr.access_event_default partition of hr.access_event default;
create index if not exists access_event_org_at on hr.access_event (org_id, at desc, id desc);
create index if not exists access_event_actor on hr.access_event (org_id, actor_id, at desc);
create index if not exists access_event_kind on hr.access_event (org_id, kind, at desc);

-- Month partitions: last month and the next 14 (also callable from the console).
create or replace function hr.access_ensure_partitions() returns void
language plpgsql security definer set search_path = '' as $$
declare m date; nm text;
begin
  for i in -1..14 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'access_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('hr.' || nm) is null then
      perform set_config('hr.purge', 'on', true);
      execute format('create table hr.%I (like hr.access_event including defaults including constraints)', nm);
      execute format('with moved as (delete from hr.access_event_default where at >= %L and at < %L returning *) insert into hr.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table hr.access_event attach partition hr.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('hr.purge', 'off', true);
    end if;
  end loop;
end $$;
select hr.access_ensure_partitions();

-- append-only: nobody edits; rows go only with their organisation or the retention job
create or replace function hr.access_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and (current_setting('hr.purge', true) = 'on' or pg_trigger_depth() > 1) then return old; end if;
  raise exception 'The access log cannot be edited';
end $$;
drop trigger if exists access_event_no_change on hr.access_event;
create trigger access_event_no_change before update or delete on hr.access_event
  for each row execute function hr.access_event_append_only();

-- "Chrome on Android" from a user-agent string
create or replace function hr.ua_family(p text) returns text language sql immutable as $$
  select case when p is null or p = '' then null else
    (case when p ~* 'edg/' then 'Edge' when p ~* 'opr/|opera' then 'Opera' when p ~* 'samsungbrowser' then 'Samsung Internet'
          when p ~* 'chrome|crios' then 'Chrome' when p ~* 'firefox|fxios' then 'Firefox' when p ~* 'safari' then 'Safari'
          when p ~* 'node|undici|deno|bun' then 'Server' else 'Other browser' end)
    || ' on ' ||
    (case when p ~* 'android' then 'Android' when p ~* 'iphone|ipad|ios' then 'iPhone/iPad' when p ~* 'windows' then 'Windows'
          when p ~* 'mac os|macintosh' then 'Mac' when p ~* 'linux' then 'Linux' else 'unknown device' end) end
$$;

-- Values masked in the log: identity numbers, bank details, phones, all pay and money fields.
create or replace function hr.access_masked(k text) returns boolean language sql immutable as $$
  select k !~ '_id$' and k ~* '(^|_)(aadhaar|aadhar|phone|mobile|account|ifsc|bank|pan|upi|uan|esi|amount|paise|salary|price|net|gross|basic|hra|allowance|ctc|deduction|balance|dob|birth)(_|$)'
$$;

-- Server-side writer. Everything that writes the log goes through here. Not callable by users.
create or replace function hr.log_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text,
                                        p_label text, p_diff jsonb default null, p_detail jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_actor uuid := auth.uid(); v_name text;
begin
  if p_org is null or not exists (select 1 from core.organisation o where o.id = p_org) then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  if v_actor is not null then
    select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) into v_name from auth.users u where u.id = v_actor;
  end if;
  insert into hr.access_event (org_id, actor_id, actor_name, kind, action, entity, entity_id, label, diff, detail, ip, ua, country)
  values (p_org, v_actor, v_name, p_kind, p_action, p_entity, p_entity_id, left(p_label, 160), p_diff, p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, hr.ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2));
end $$;

-- Generic change trigger (after insert, update, delete): who changed what, before to after.
create or replace function hr.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_fields text[]; v_diff jsonb; v_id text;
begin
  if current_setting('hr.quiet', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_fields
      from jsonb_object_keys(n) k
     where k not in ('updated_at', 'created_at', 'logo_version') and (n -> k) is distinct from (o -> k);
    if cardinality(v_fields) = 0 then return null; end if;
    select jsonb_object_agg(k, case when k = 'logo_data' or hr.access_masked(k) then jsonb_build_array('•••', '•••')
                                    else jsonb_build_array(left(o ->> k, 300), left(n ->> k, 300)) end)
      into v_diff from unnest(v_fields) k;
  end if;
  v_id := coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id');
  perform hr.log_event((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, v_id,
    coalesce(r ->> 'full_name', r ->> 'name', r ->> 'brand_name', r ->> 'number', r ->> 'role', r ->> 'code'),
    v_diff, null);
  return null;
end $$;

-- Reads of pay: a person with the right looks at an employee's salary figures. Always logged
-- (no 10-minute grouping), and a refused attempt is logged too. Returns whether it is allowed:
-- payroll and other pay functions call this and return no pay rows when it is false.
create or replace function hr.pay_access(p_org uuid, p_employee bigint, p_entity text default 'salary') returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_label text; v_ok boolean := hr.can_see_pay(p_org, p_employee);
begin
  select e.code || ' ' || e.full_name into v_label from hr.employee e where e.org_id = p_org and e.id = p_employee;
  perform hr.log_event(p_org, case when v_ok then 'salary_view' else 'refused' end, case when v_ok then 'viewed' else 'refused' end,
                       p_entity, p_employee::text, v_label);
  return v_ok;
end $$;

-- Same, but raises when not allowed (the refusal is then rolled back with the call).
create or replace function hr.require_pay_access(p_org uuid, p_employee bigint, p_entity text default 'salary') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.pay_access(p_org, p_employee, p_entity) then raise exception 'You cannot see salary figures'; end if;
end $$;

-- A page view of something sensitive (once per 10 minutes per person and item).
create or replace function hr.log_view(p_org uuid, p_entity text, p_entity_id text default null, p_label text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org not in (select hr.my_orgs()) then return; end if;
  if exists (select 1 from hr.access_event a
             where a.org_id = p_org and a.actor_id = auth.uid() and a.kind = 'view' and a.entity = p_entity
               and a.entity_id is not distinct from p_entity_id and a.at > now() - interval '10 minutes') then return; end if;
  perform hr.log_event(p_org, 'view', 'viewed', left(p_entity, 60), left(p_entity_id, 60), p_label);
end $$;

create or replace function hr.log_export(p_org uuid, p_entity text, p_rows integer default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_org not in (select hr.my_orgs()) then return; end if;
  perform hr.log_event(p_org, 'export', 'exported', left(p_entity, 60), null, null, null, jsonb_build_object('rows', p_rows));
end $$;

-- Attach the change log to a table with an org_id column. Other phases attach their own:
--   select hr.attach_audit('hr.some_table');
create or replace function hr.attach_audit(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists audit_change on %s', p_table);
  execute format('create trigger audit_change after insert or update or delete on %s for each row execute function hr.audit_change()', p_table);
end $$;
select hr.attach_audit('hr.employee'), hr.attach_audit('hr.location'), hr.attach_audit('hr.settings'),
       hr.attach_audit('hr.role_grant'), hr.attach_audit('hr.invoice');

-- ============================================================ 6. trial and read-only
-- The live HR subscription of an organisation (one at most).
create or replace function hr._sub(p_org uuid) returns core.subscription
language sql stable security definer set search_path = '' as $$
  select s from core.subscription s
  where s.org_id = p_org and s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due', 'paused')
  limit 1
$$;

-- Employees counted for billing on a day: joined by then and not gone before it.
create or replace function hr._active_count(p_org uuid, p_on date) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from hr.employee e
  where e.org_id = p_org
    and coalesce(e.date_of_joining, e.created_at::date) <= p_on
    and not (e.status = 'left' and coalesce(e.date_of_leaving, e.updated_at::date) < p_on)
$$;

create or replace function hr._free_employees(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select (p.features ->> 'free_employees')::int
    from core.subscription s join core.plan p on p.id = s.plan_id
    where s.org_id = p_org and s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due', 'paused')
    limit 1), 10)
$$;

-- May this organisation's data be changed now? Yes during the trial and while paid up
-- (7 days of grace after the paid period). Afterwards it is read-only, unless the
-- organisation is within its free employees. Nothing is ever deleted.
-- p_extra: employees about to be added (so the free limit is not overshot).
create or replace function hr.writable(p_org uuid, p_extra integer default 0) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription;
begin
  s := hr._sub(p_org);
  if s.id is null then return true; end if;     -- no live subscription: row security already closes everything
  if s.status = 'paused' then return false; end if;
  if s.status = 'trial' and (s.trial_ends_at is null or s.trial_ends_at > now()) then return true; end if;
  if s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then return true; end if;
  return hr._active_count(p_org, hr.today()) + p_extra <= hr._free_employees(p_org);
end $$;

-- Before insert, update or delete: refuse changes while an organisation is read-only.
-- Skipped for cascades and for Eternity support. Attach to every HR data table:
--   select hr.attach_write_guard('hr.some_table');   (the table needs an org_id column)
create or replace function hr.guard_writable() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> 'org_id')::uuid;
begin
  if pg_trigger_depth() > 1 or hr.is_platform_owner() then return case when tg_op = 'DELETE' then old else new end; end if;
  if not hr.writable(v_org, case when tg_op = 'INSERT' and tg_table_name = 'employee' then 1 else 0 end) then
    raise exception 'This organisation''s trial or plan has ended, so Eternity HR is read-only. Ask the account owner to pay the open invoice.'
      using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function hr.attach_write_guard(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists write_guard on %s', p_table);
  execute format('create trigger write_guard before insert or update or delete on %s for each row execute function hr.guard_writable()', p_table);
end $$;
select hr.attach_write_guard('hr.department'), hr.attach_write_guard('hr.designation'), hr.attach_write_guard('hr.employee'),
       hr.attach_write_guard('hr.holiday'), hr.attach_write_guard('hr.leave_type'), hr.attach_write_guard('hr.leave_request'),
       hr.attach_write_guard('hr.leave_ledger'), hr.attach_write_guard('hr.attendance'), hr.attach_write_guard('hr.location');

-- ============================================================ 7. sign-up
create table if not exists core.signup_intent (
  email      text primary key,
  org_name   text not null,
  kind       text not null,
  state      text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz,
  org_id     uuid references core.organisation(id) on delete set null
);
alter table core.signup_intent enable row level security;
revoke all on core.signup_intent from public, anon, authenticated;
grant select, insert, update, delete on core.signup_intent to service_role;

-- The shared Google sign-in also admits a person who has just started a sign-up
-- (the login exists, an unexpired intent is waiting). Everything else as before (0058).
create or replace function core.login_for_email(p_email text)
returns uuid language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u
  where lower(u.email) = lower(btrim(p_email))
    and (exists (select 1 from core.membership m where m.user_id = u.id and m.status = 'active')
      or exists (select 1 from fin.team t where t.user_id = u.id)
      or exists (select 1 from hr.team t where t.user_id = u.id)
      or exists (select 1 from alum.team t where t.user_id = u.id)
      or exists (select 1 from alum.member a where a.user_id = u.id and a.status = 'verified')
      or exists (select 1 from desk.team t where t.user_id = u.id)
      or exists (select 1 from core.signup_intent i where i.email = lower(btrim(p_email)) and i.used_at is null and i.expires_at > now()))
  limit 1
$$;
revoke all on function core.login_for_email(text) from public, anon, authenticated;
grant execute on function core.login_for_email(text) to service_role;

-- Step 1: remember what the person typed (valid for 30 minutes). The login itself
-- is created by the sign-up page; the organisation only after Google confirms the email.
create or replace function core.signup_begin(p_email text, p_name text, p_kind text, p_state text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200 then raise exception 'Enter a valid email address'; end if;
  if char_length(btrim(p_name)) not between 2 and 120 then raise exception 'Enter the organisation name (2 to 120 letters)'; end if;
  if p_kind not in ('school', 'college', 'university', 'business', 'trust', 'other') then raise exception 'Choose the type of organisation'; end if;
  if p_state is not null and p_state <> '' and not (p_state = any (hr.states())) then raise exception 'Choose a state from the list'; end if;
  if (select count(*) from core.signup_intent where created_at > now() - interval '1 hour') >= 300 then
    raise exception 'Sign-up is busy right now. Please try again in a few minutes.';
  end if;
  insert into core.signup_intent (email, org_name, kind, state, created_at, expires_at, used_at, org_id)
  values (v_email, btrim(p_name), p_kind, nullif(p_state, ''), now(), now() + interval '30 minutes', null, null)
  on conflict (email) do update
    set org_name = excluded.org_name, kind = excluded.kind, state = excluded.state,
        created_at = now(), expires_at = excluded.expires_at, used_at = null, org_id = null;
end $$;

-- The organisation: owner, 14-day trial, settings, head-office location, default leave types.
-- Service role only; p_owner_email must be the signed-in, Google-verified email.
create or replace function core.signup_organisation(p_name text, p_kind text, p_state text, p_owner_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid; v_org uuid; v_member uuid; v_plan uuid; v_name text := btrim(p_name);
  v_base text; v_sub text; v_n int := 1; v_state text := nullif(btrim(coalesce(p_state, '')), '');
begin
  if char_length(v_name) not between 2 and 120 then raise exception 'Enter the organisation name (2 to 120 letters)'; end if;
  if p_kind not in ('school', 'college', 'university', 'business', 'trust', 'other') then raise exception 'Choose the type of organisation'; end if;
  if v_state is not null and not (v_state = any (hr.states())) then raise exception 'Choose a state from the list'; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_owner_email));
  if v_user is null then raise exception 'No login for that email'; end if;
  if (select count(*) from core.membership m join core.subscription s on s.org_id = m.org_id and s.product_code = 'hr'
       where m.user_id = v_user and m.role = 'owner') >= 5 then
    raise exception 'This login already owns five organisations on Eternity HR';
  end if;

  v_base := trim(both '-' from left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 40));
  if char_length(v_base) < 2 then v_base := 'org'; end if;
  if exists (select 1 from core.reserved_name r where r.name = v_base) then
    raise exception 'The name "%" is reserved for Eternity. Please choose another.', v_name;
  end if;
  perform pg_advisory_xact_lock(hashtext('hr_signup'));
  v_sub := v_base;
  while exists (select 1 from hr.settings s where lower(s.sub_address) = v_sub)
     or exists (select 1 from core.reserved_name r where r.name = v_sub) loop
    v_n := v_n + 1;
    v_sub := left(v_base, 58) || '-' || v_n;
  end loop;

  insert into core.organisation (name, kind, state, billing_email) values (v_name, p_kind, v_state, lower(btrim(p_owner_email)))
  returning id into v_org;
  insert into core.membership (org_id, user_id, role) values (v_org, v_user, 'owner') returning id into v_member;
  insert into core.product_access (membership_id, product_code) values (v_member, 'hr');
  select id into v_plan from core.plan where product_code = 'hr' and code = 'hr_standard';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, trial_ends_at)
  values (v_org, 'hr', v_plan, 'trial', now(), now() + interval '14 days');

  insert into hr.settings (org_id, brand_name, sub_address, default_state) values (v_org, v_name, v_sub, v_state);
  insert into hr.location (org_id, name, state, is_head_office) values (v_org, 'Head office', v_state, true);
  insert into hr.role_grant (org_id, user_id, role, granted_by) values (v_org, v_user, 'hr_head', v_user);
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative) values
    (v_org, 'CL',  'Casual leave',      12, true,  false),
    (v_org, 'SL',  'Sick leave',        12, true,  false),
    (v_org, 'EL',  'Earned leave',      15, true,  false),
    (v_org, 'LWP', 'Leave without pay',  0, false, true);
  insert into hr.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (v_org, 'trial_started', jsonb_build_object('days', 14, 'plan', 'hr_standard'), v_user, lower(btrim(p_owner_email)));
  perform hr.log_event(v_org, 'signup', 'added', 'organisation', v_org::text, v_name,
                       null, jsonb_build_object('owner', lower(btrim(p_owner_email)), 'kind', p_kind));
  return v_org;
end $$;

-- Step 2, after Google confirmed the email: create the organisation from the waiting
-- intent. Safe to call twice (the second call returns the same organisation).
create or replace function core.signup_finish(p_email text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i core.signup_intent; v_org uuid;
begin
  select * into i from core.signup_intent where email = lower(btrim(p_email)) for update;
  if not found then return null; end if;
  if i.used_at is not null then
    return case when i.used_at > now() - interval '1 day' then i.org_id end;
  end if;
  if i.expires_at < now() then return null; end if;
  v_org := core.signup_organisation(i.org_name, i.kind, i.state, i.email);
  update core.signup_intent set used_at = now(), org_id = v_org where email = i.email;
  return v_org;
end $$;

revoke all on function core.signup_begin(text, text, text, text), core.signup_organisation(text, text, text, text),
  core.signup_finish(text) from public, anon, authenticated;
grant execute on function core.signup_begin(text, text, text, text), core.signup_organisation(text, text, text, text),
  core.signup_finish(text) to service_role;

-- existing HR organisations (made from the console): give them settings
do $$
declare r record; v_base text; v_sub text; v_n int;
begin
  for r in select o.id, o.name, o.state from core.organisation o
            where exists (select 1 from core.subscription s where s.org_id = o.id and s.product_code = 'hr')
              and not exists (select 1 from hr.settings x where x.org_id = o.id) loop
    v_base := trim(both '-' from left(trim(both '-' from regexp_replace(lower(r.name), '[^a-z0-9]+', '-', 'g')), 40));
    if char_length(v_base) < 2 then v_base := 'org'; end if;
    v_sub := v_base; v_n := 1;
    while exists (select 1 from hr.settings s where lower(s.sub_address) = v_sub) or exists (select 1 from core.reserved_name x where x.name = v_sub) loop
      v_n := v_n + 1; v_sub := left(v_base, 58) || '-' || v_n;
    end loop;
    insert into hr.settings (org_id, brand_name, sub_address, default_state, onboarding_done)
    values (r.id, r.name, v_sub, case when r.state = any (hr.states()) then r.state end, true);
  end loop;
end $$;

-- ============================================================ 8. roles: give and take away
create or replace function hr.grant_role(p_org uuid, p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid;
begin
  if p_role not in ('hr_head', 'hr_exec', 'payroll', 'accounts') then raise exception 'Unknown role'; end if;
  if not (hr.has_role(p_org, 'owner') or (hr.has_role(p_org, 'hr_head') and p_role <> 'hr_head')) then
    raise exception 'Only the account owner can make an HR Head; HR Heads give the other roles';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user)
    on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'hr') on conflict do nothing;
  insert into hr.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
end $$;

create or replace function hr.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (hr.has_role(p_org, 'owner') or (hr.has_role(p_org, 'hr_head') and p_role <> 'hr_head')) then
    raise exception 'Only the account owner can remove an HR Head; HR Heads remove the other roles';
  end if;
  if p_role = 'hr_head'
     and not exists (select 1 from hr.role_grant g where g.org_id = p_org and g.role = 'hr_head' and g.user_id <> p_user)
     and not exists (select 1 from hr.team t where t.org_id = p_org and t.user_id <> p_user) then
    raise exception 'Keep at least one HR Head';
  end if;
  delete from hr.role_grant where org_id = p_org and user_id = p_user and role = p_role;
end $$;

-- Who holds which role (emails are in auth, which signed-in users cannot read).
create or replace function hr.list_roles(p_org uuid)
returns table (user_id uuid, email text, name text, role text, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active' and (hr.is_hr_admin(p_org) or hr.has_role(p_org, 'owner'))
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.granted_at
    from hr.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and (hr.is_hr_admin(p_org) or hr.has_role(p_org, 'owner'))
   order by 4, 3
$$;

-- ============================================================ 9. billing
-- Billable employees on a day (default: the 1st of this month).
create or replace function hr.billing_quantity(p_org uuid, p_on date default null) returns integer
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr.is_admin(p_org) then raise exception 'Not allowed'; end if;
  return hr._active_count(p_org, coalesce(p_on, date_trunc('month', hr.today())::date));
end $$;

-- The billing page in one call: plan, price, trial, employee counts, estimate.
create or replace function hr.billing_state(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription; p core.plan; v_free int; v_q int; v_now int;
begin
  if not hr.is_admin(p_org) then raise exception 'Not allowed'; end if;
  s := hr._sub(p_org);
  select * into p from core.plan where id = s.plan_id;
  v_free := coalesce((p.features ->> 'free_employees')::int, 10);
  v_q := hr._active_count(p_org, date_trunc('month', hr.today())::date);
  v_now := hr._active_count(p_org, hr.today());
  return jsonb_build_object(
    'status', s.status, 'plan_code', p.code, 'plan_name', p.name, 'unit_paise', p.price_paise,
    'trial_ends_at', s.trial_ends_at,
    'trial_days_left', case when s.status = 'trial' then greatest(0, ceil(extract(epoch from (s.trial_ends_at - now())) / 86400))::int end,
    'paid_until', s.current_period_end, 'writable', hr.writable(p_org),
    'free_employees', v_free, 'employees_first_of_month', v_q, 'employees_now', v_now,
    'estimate_paise', greatest(0, v_q - v_free) * coalesce(p.price_paise, 0));
end $$;

-- Everything the shell needs for one page, in one call (the Worker has little CPU).
create or replace function hr.my_context(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.settings; sb core.subscription; v_emp bigint; v_roles text[] := '{}'; v_pl core.plan;
begin
  if p_org not in (select hr.my_orgs()) then return null; end if;
  select * into s from hr.settings where org_id = p_org;
  sb := hr._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  v_emp := hr.my_employee(p_org);
  select array_agg(r) into v_roles from unnest(array['owner', 'hr_head', 'hr_exec', 'payroll', 'accounts', 'approver', 'employee']) r where hr.has_role(p_org, r);
  return jsonb_build_object(
    'roles', coalesce(v_roles, '{}'),
    'is_admin', hr.is_admin(p_org),
    'employee_id', v_emp,
    'brand', jsonb_build_object('name', coalesce(s.brand_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null,
                                'logo_version', coalesce(s.logo_version, 0), 'sub', s.sub_address),
    'billing', jsonb_build_object('status', sb.status, 'writable', hr.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', hr.is_platform_owner()),
    'onboarding_done', coalesce(s.onboarding_done, true),
    'onboarding_step', coalesce(s.onboarding_step, 0));
end $$;

-- Organisations the person may open, with their brand names.
create or replace function hr.my_org_list() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, o.name)::text
  from hr.my_orgs() m(id) join core.organisation o on o.id = m.id left join hr.settings s on s.org_id = o.id
  order by 2
$$;

-- Login page branding for ?org=<address> (service role only: name, colour, whether there is a logo).
create or replace function hr.public_brand(p_sub text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', s.brand_name, 'colour', s.colour, 'has_logo', s.logo_data is not null, 'logo_version', s.logo_version)
  from hr.settings s join core.organisation o on o.id = s.org_id
  where lower(s.sub_address) = lower(p_sub) and o.status = 'active'
$$;

-- Owner picks a plan (billed from the next invoice).
create or replace function hr.choose_plan(p_org uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan core.plan;
begin
  if not hr.has_role(p_org, 'owner') then raise exception 'Only the account owner can change the plan'; end if;
  select * into v_plan from core.plan where product_code = 'hr' and code = p_plan and active;
  if not found then raise exception 'Unknown plan'; end if;
  update core.subscription set plan_id = v_plan.id where org_id = p_org and product_code = 'hr' and status in ('trial', 'active', 'past_due');
  insert into hr.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'plan_changed', jsonb_build_object('plan', p_plan), auth.uid(), (select email from auth.users where id = auth.uid()));
end $$;

-- ------------------------------------------------------------ Eternity operator (platform owner only)
create or replace function hr._operator() returns void language plpgsql security definer set search_path = '' as $$
begin
  if not hr.is_platform_owner() then raise exception 'Only the Eternity team can do this'; end if;
end $$;

create or replace function hr._actor() returns text language sql stable security definer set search_path = '' as $$
  select 'Eternity: ' || coalesce((select email from auth.users where id = auth.uid()), 'staff')
$$;

create or replace function hr.console_orgs()
returns table (org_id uuid, name text, kind text, state text, owner_email text, status text, plan_name text,
               trial_ends_at timestamptz, paid_until timestamptz, employees integer, writable boolean,
               open_invoices integer, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform hr._operator();
  return query
  select o.id, coalesce(st.brand_name, o.name)::text, o.kind, o.state, o.billing_email::text, s.status, p.name::text,
         s.trial_ends_at, s.current_period_end,
         (select count(*)::int from hr.employee e where e.org_id = o.id and e.status <> 'left'),
         hr.writable(o.id),
         (select count(*)::int from hr.invoice i where i.org_id = o.id and i.status = 'open'),
         o.created_at
  from core.subscription s
  join core.organisation o on o.id = s.org_id
  left join hr.settings st on st.org_id = o.id
  left join core.plan p on p.id = s.plan_id
  where s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due', 'paused')
  order by o.created_at desc;
end $$;

create or replace function hr.console_extend_trial(p_org uuid, p_days integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._operator();
  if p_days not between 1 and 90 then raise exception 'Extend by 1 to 90 days'; end if;
  update core.subscription
     set status = 'trial', trial_ends_at = greatest(coalesce(trial_ends_at, now()), now()) + make_interval(days => p_days)
   where org_id = p_org and product_code = 'hr' and status in ('trial', 'past_due');
  if not found then raise exception 'This organisation is not on a trial'; end if;
  insert into hr.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'trial_extended', jsonb_build_object('days', p_days), auth.uid(), hr._actor());
end $$;

create or replace function hr.console_set_plan(p_org uuid, p_plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan core.plan;
begin
  perform hr._operator();
  select * into v_plan from core.plan where product_code = 'hr' and code = p_plan and active;
  if not found then raise exception 'Unknown plan'; end if;
  update core.subscription set plan_id = v_plan.id where org_id = p_org and product_code = 'hr' and status in ('trial', 'active', 'past_due', 'paused');
  insert into hr.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'plan_changed', jsonb_build_object('plan', p_plan), auth.uid(), hr._actor());
end $$;

-- Suspend: nobody in the organisation can open HR until it is reactivated. Data stays.
create or replace function hr.console_suspend(p_org uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._operator();
  update core.subscription set status = 'paused', notes = left(p_reason, 300)
   where org_id = p_org and product_code = 'hr' and status in ('trial', 'active', 'past_due');
  if not found then raise exception 'Not an active HR customer'; end if;
  insert into hr.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'suspended', jsonb_build_object('reason', left(p_reason, 300)), auth.uid(), hr._actor());
end $$;

create or replace function hr.console_reactivate(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s core.subscription;
begin
  perform hr._operator();
  s := hr._sub(p_org);
  if s.id is null or s.status <> 'paused' then raise exception 'This organisation is not suspended'; end if;
  update core.subscription
     set status = case when s.current_period_end is not null then 'active' else 'trial' end, notes = null
   where id = s.id;
  insert into hr.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (p_org, 'reactivated', '{}'::jsonb, auth.uid(), hr._actor());
end $$;

-- Raise the invoice for a month: employees on the 1st, less the free employees, times the plan price.
create or replace function hr._raise_invoice(p_org uuid, p_month date) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s core.subscription; p core.plan; v_start date := date_trunc('month', p_month)::date; v_q int; v_free int; v_amount bigint; v_id bigint;
begin
  s := hr._sub(p_org);
  if s.id is null then raise exception 'Not an active HR customer'; end if;
  select * into p from core.plan where id = s.plan_id;
  v_q := hr._active_count(p_org, v_start);
  v_free := coalesce((p.features ->> 'free_employees')::int, 10);
  v_amount := greatest(0, v_q - v_free) * coalesce(p.price_paise, 0);
  if v_amount = 0 then return null; end if;
  insert into hr.invoice (org_id, number, period_start, period_end, plan_code, quantity, free_employees, unit_paise, amount_paise, due_on)
  values (p_org, 'EHR-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('hr.invoice_no_seq')::text, 5, '0'), v_start,
          (v_start + interval '1 month')::date - 1, p.code, v_q, v_free, p.price_paise, v_amount, greatest(hr.today(), v_start) + 7)
  returning id into v_id;
  insert into hr.billing_event (org_id, kind, detail, amount_paise, actor_id, actor_label)
  values (p_org, 'invoice_raised', jsonb_build_object('invoice', v_id, 'month', v_start, 'employees', v_q), v_amount, auth.uid(), hr._actor());
  return v_id;
end $$;

create or replace function hr.console_raise_invoice(p_org uuid, p_month date default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform hr._operator();
  if exists (select 1 from hr.invoice i where i.org_id = p_org and i.period_start = date_trunc('month', coalesce(p_month, hr.today()))::date and i.status <> 'void') then
    raise exception 'An invoice for that month already exists';
  end if;
  v_id := hr._raise_invoice(p_org, coalesce(p_month, hr.today()));
  if v_id is null then raise exception 'Nothing to bill: the organisation is within its free employees'; end if;
  return v_id;
end $$;

-- Every customer whose trial is over or that has paid before, for one month.
create or replace function hr.console_raise_all(p_month date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0; v_month date := date_trunc('month', coalesce(p_month, hr.today()))::date;
begin
  perform hr._operator();
  for r in select s.org_id from core.subscription s
            where s.product_code = 'hr' and s.status in ('active', 'past_due', 'trial')
              and (s.status <> 'trial' or s.trial_ends_at <= now())
              and not exists (select 1 from hr.invoice i where i.org_id = s.org_id and i.period_start = v_month and i.status <> 'void') loop
    if hr._raise_invoice(r.org_id, v_month) is not null then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- Paid: the subscription becomes active through the end of the invoiced month.
create or replace function hr._mark_paid(p_invoice bigint, p_method text, p_ref text, p_paid_on date) returns void
language plpgsql security definer set search_path = '' as $$
declare i hr.invoice;
begin
  select * into i from hr.invoice where id = p_invoice for update;
  if not found then raise exception 'Invoice not found'; end if;
  if i.status <> 'open' then raise exception 'This invoice is already %', i.status; end if;
  update hr.invoice set status = 'paid', paid_at = coalesce(p_paid_on::timestamptz, now()), payment_method = p_method, payment_ref = left(p_ref, 120)
   where id = i.id;
  update core.subscription
     set status = 'active',
         current_period_end = greatest(coalesce(current_period_end, now()), (i.period_end + 1)::timestamptz)
   where org_id = i.org_id and product_code = 'hr' and status in ('trial', 'active', 'past_due');
  insert into hr.billing_event (org_id, kind, detail, amount_paise, actor_id, actor_label)
  values (i.org_id, 'payment_recorded', jsonb_build_object('invoice', i.id, 'number', i.number, 'method', p_method, 'ref', left(p_ref, 120)),
          i.amount_paise, auth.uid(), case when auth.uid() is null then 'Online payment' else hr._actor() end);
end $$;

create or replace function hr.console_record_payment(p_invoice bigint, p_method text, p_ref text, p_paid_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._operator();
  if p_method not in ('bank_transfer', 'upi', 'cheque', 'cash', 'other') then raise exception 'Choose how it was paid'; end if;
  perform hr._mark_paid(p_invoice, p_method, p_ref, p_paid_on);
end $$;

-- Online payment confirmed by the payment provider's signed message (service role only).
create or replace function hr.record_online_payment(p_invoice bigint, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._mark_paid(p_invoice, 'razorpay', p_ref, null);
end $$;

create or replace function hr.console_void_invoice(p_invoice bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i hr.invoice;
begin
  perform hr._operator();
  update hr.invoice set status = 'void', note = left(p_note, 300) where id = p_invoice and status = 'open' returning * into i;
  if not found then raise exception 'Only an open invoice can be voided'; end if;
  insert into hr.billing_event (org_id, kind, detail, actor_id, actor_label)
  values (i.org_id, 'invoice_void', jsonb_build_object('invoice', i.id, 'number', i.number), auth.uid(), hr._actor());
end $$;

-- ============================================================ 10. row security and grants
alter table hr.settings       enable row level security;
alter table hr.location       enable row level security;
alter table hr.billing_event  enable row level security;
alter table hr.invoice        enable row level security;
alter table hr.access_event   enable row level security;

drop policy if exists settings_read on hr.settings;
create policy settings_read on hr.settings for select to authenticated using (org_id in (select hr.my_orgs()));
drop policy if exists settings_write on hr.settings;
create policy settings_write on hr.settings for update to authenticated
  using (hr.has_role(org_id, 'owner') or hr.has_role(org_id, 'hr_head'))
  with check (hr.has_role(org_id, 'owner') or hr.has_role(org_id, 'hr_head'));

drop policy if exists location_read on hr.location;
create policy location_read on hr.location for select to authenticated using (org_id in (select hr.my_orgs()));
drop policy if exists location_write on hr.location;
create policy location_write on hr.location for all to authenticated
  using (hr.is_hr_admin(org_id) or hr.has_role(org_id, 'owner')) with check (hr.is_hr_admin(org_id) or hr.has_role(org_id, 'owner'));

drop policy if exists billing_event_read on hr.billing_event;
create policy billing_event_read on hr.billing_event for select to authenticated using (hr.is_admin(org_id));
drop policy if exists invoice_read on hr.invoice;
create policy invoice_read on hr.invoice for select to authenticated using (hr.is_admin(org_id));

drop policy if exists access_event_read on hr.access_event;
create policy access_event_read on hr.access_event for select to authenticated
  using (hr.has_role(org_id, 'owner') or hr.has_role(org_id, 'hr_head'));

revoke all on hr.settings, hr.location, hr.billing_event, hr.invoice, hr.access_event from anon, authenticated;
grant select on hr.settings, hr.location, hr.billing_event, hr.invoice, hr.access_event to authenticated;
grant update (brand_name, logo_data, colour, fy_start_month, leave_year, default_state, week_offs, onboarding_done, onboarding_step)
  on hr.settings to authenticated;
grant insert, update, delete on hr.location to authenticated;
grant all on hr.settings, hr.location, hr.billing_event, hr.invoice, hr.access_event to service_role;
grant usage, select on all sequences in schema hr to authenticated, service_role;

-- functions: users call these; the rest are internal (definer code only), for the operator, or for the server
revoke execute on all functions in schema hr from public, anon;
grant execute on function
  hr.states(), hr.writable(uuid, integer), hr.grant_role(uuid, text, text), hr.revoke_role(uuid, uuid, text),
  hr.list_roles(uuid), hr.billing_quantity(uuid, date), hr.billing_state(uuid), hr.my_context(uuid), hr.my_org_list(),
  hr.choose_plan(uuid, text), hr.pay_access(uuid, bigint, text), hr.require_pay_access(uuid, bigint, text),
  hr.log_view(uuid, text, text, text), hr.log_export(uuid, text, integer),
  hr.console_orgs(), hr.console_extend_trial(uuid, integer), hr.console_set_plan(uuid, text), hr.console_suspend(uuid, text),
  hr.console_reactivate(uuid), hr.console_raise_invoice(uuid, date), hr.console_raise_all(date),
  hr.console_record_payment(bigint, text, text, date), hr.console_void_invoice(bigint, text),
  hr.has_role(uuid, text), hr.is_hr_admin(uuid), hr.can_see_pay(uuid, bigint), hr.is_admin(uuid), hr.my_orgs(),
  hr.is_platform_owner(), hr.subscribed(uuid), hr.my_employee(uuid), hr.today(), hr.manages(bigint), hr.can_see_employee(uuid, bigint),
  hr.decide_leave(bigint, boolean, text), hr.cancel_leave(bigint), hr.allocate_year(uuid, int), hr.check_in(uuid), hr.check_out(uuid),
  hr.seed_defaults(uuid)
  to authenticated, service_role;
grant execute on function hr.public_brand(text), hr.record_online_payment(bigint, text),
  hr.log_event(uuid, text, text, text, text, text, jsonb, jsonb), hr.access_ensure_partitions() to service_role;

commit;
