-- Eternity Admissions foundation (1040, package A; plan eternity-plans/admissions-crm-plan.md): the adm schema, the product, roles for
-- POSITION accounts on the institution's official email domains (0988 gate), the audit trail, the access log, read-only after the plan,
-- settings, admission cycles and programmes, the organisation made by our console (account_add_product), and the product switcher.
-- Colleges and universities only. Idempotent. Self-test: scripts/test-1040.sql.
--
-- CONTRACT (later packages call these; signatures are fixed):
--   adm.has_role(org, role) boolean   role = owner | head | counsellor | verifier | viewer
--        owner       core.membership owner (implicit, never stored in role_grant)
--        head        owner, a core.membership admin, or an adm_head grant (implies every office role)
--        counsellor  head or a counsellor grant   scope {"programmes":[codes],"campuses":[names]} (empty = all)
--        verifier    head or a verifier grant     scope as counsellor
--        viewer      any office role (read-only screens and reports)
--      Every answer is false while a password session still owes its second step, or the organisation has no live Admissions subscription.
--   adm.role(org) text                 the highest office role: head | counsellor | verifier | viewer | null
--   adm.my_roles(org) text[]           every office role held (owner included)
--   adm.in_scope(org, programme, campus) boolean   the signed-in office person may work on this programme / campus
--   adm.writable(org) boolean          false once the trial or paid period has ended (everything stays readable)
--   adm.log_access(org, kind, ref, label)          access log (reveals, downloads, exports) of office people
--   adm._access_system(org, action, entity, id, label, detail)   the same for service-role routes (the applicant portal)
--   adm.audit_event(org, kind, action, entity, id, label, detail) views/exports/approvals by hand (changes are logged by triggers)
--   Every NEW adm table with org_id gets the audit trigger and the write guard automatically (event trigger adm_autoattach).
begin;

create schema if not exists adm;
grant usage on schema adm to authenticated, service_role;
alter default privileges in schema adm grant all on tables to service_role;
alter default privileges in schema adm grant usage, select on sequences to authenticated, service_role;

-- ============================================================ 0. the product and its (placeholder) plans
insert into core.product (code, name, unit, status, sort) values ('admissions', 'Eternity Admissions', 'student', 'beta', 38)
on conflict (code) do nothing;
-- PLACEHOLDER prices (paise per organisation per month): the owner sets the real ones.
insert into core.plan (product_code, code, name, price_paise, period, features) values
  ('admissions', 'adm_standard', 'Admissions',      199900, 'month', '{"included_leads_per_year":20000}'),
  ('admissions', 'adm_large',    'Admissions Plus', 449900, 'month', '{"included_leads_per_year":100000}')
on conflict (product_code, code) do nothing;

create or replace function adm.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function adm.is_platform_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_owner po join auth.users u on lower(u.email) = lower(po.email) where u.id = auth.uid())
$$;

create or replace function adm.subscribed(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.subscription s
    where s.org_id = p_org and s.product_code = 'admissions' and s.status in ('trial', 'active', 'past_due'))
$$;

create or replace function adm._sub(p_org uuid) returns core.subscription
language sql stable security definer set search_path = '' as $$
  select s from core.subscription s
  where s.org_id = p_org and s.product_code = 'admissions' and s.status in ('trial', 'active', 'past_due', 'paused')
  limit 1
$$;

create or replace function adm.writable(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription;
begin
  s := adm._sub(p_org);
  if s.id is null then return true; end if;
  if s.status = 'paused' then return false; end if;
  if s.status = 'trial' and (s.trial_ends_at is null or s.trial_ends_at > now()) then return true; end if;
  if s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then return true; end if;
  return false;
end $$;

-- ============================================================ 1. settings
create table if not exists adm.settings (
  org_id        uuid primary key references core.organisation(id) on delete cascade,
  display_name  text check (display_name is null or char_length(btrim(display_name)) between 1 and 160),
  brand_name    text check (brand_name is null or char_length(btrim(brand_name)) between 1 and 120),
  logo_data     text check (logo_data is null or (char_length(logo_data) <= 300000 and logo_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  logo_version  integer not null default 0,
  colour        text not null default '#1f2937' check (colour ~ '^#[0-9a-fA-F]{6}$'),
  org_kind      text not null default 'college' check (org_kind in ('college', 'university')),
  campuses      text[] not null default '{}' check (cardinality(campuses) <= 50),
  departments   text[] not null default '{}' check (cardinality(departments) <= 200),
  contact_email text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone         text check (phone is null or char_length(phone) <= 20),
  address       text check (address is null or char_length(address) <= 400),
  website       text check (website is null or website ~ '^https://'),
  -- the public address of the enquiry form and applicant portal: /enquire/<public_code>, /apply/<public_code>
  public_code   text not null default substr(md5(gen_random_uuid()::text), 1, 10) unique check (public_code ~ '^[a-z0-9]{6,20}$'),
  -- DPDP: the consent wording shown on every public form; its version goes on each lead
  consent_text  text not null default 'I agree that the institution may contact me by phone, SMS, WhatsApp and email about admissions, and keep my details for this admission cycle.'
                check (char_length(consent_text) between 20 and 1000),
  consent_version integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create or replace function adm.settings_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.logo_data is distinct from old.logo_data then new.logo_version := old.logo_version + 1; end if;
  if new.consent_text is distinct from old.consent_text then new.consent_version := old.consent_version + 1; end if;
  return new;
end $$;
drop trigger if exists settings_touch on adm.settings;
create trigger settings_touch before update on adm.settings for each row execute function adm.settings_touch();

-- ============================================================ 2. roles (position accounts)
create table if not exists adm.role_grant (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('adm_head', 'counsellor', 'verifier', 'viewer')),
  scope      jsonb not null default '{}'::jsonb check (jsonb_typeof(scope) = 'object' and pg_column_size(scope) <= 4000),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index if not exists adm_role_grant_user on adm.role_grant (user_id);

-- Office roles only on the institution's official email domains (0988): the same gate as every other product.
drop trigger if exists office_email_gate on adm.role_grant;
create trigger office_email_gate before insert or update of user_id, role on adm.role_grant for each row execute function core._tg_office_org();

create or replace function adm._member_role(p_org uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = any (p_roles))
$$;

create or replace function adm.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not app.second_step_pending() and adm.subscribed(p_org) and case p_role
    when 'owner' then adm._member_role(p_org, array['owner'])
    when 'head' then adm._member_role(p_org, array['owner', 'admin'])
      or exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'adm_head')
    when 'counsellor' then adm.has_role(p_org, 'head')
      or exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'counsellor')
    when 'verifier' then adm.has_role(p_org, 'head')
      or exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'verifier')
    when 'viewer' then adm.has_role(p_org, 'head')
      or exists (select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
    else false end
$$;

create or replace function adm.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or app.second_step_pending() or not adm.subscribed(p_org) then null
    when adm.has_role(p_org, 'head') then 'head'
    else (select case g.role when 'adm_head' then 'head' else g.role end from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
          order by case g.role when 'counsellor' then 1 when 'verifier' then 2 else 3 end limit 1)
  end
$$;

create or replace function adm.my_roles(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or app.second_step_pending() or not adm.subscribed(p_org) then '{}'::text[] else
    coalesce((select array_agg(distinct r) from (
      select 'owner'::text r where adm._member_role(p_org, array['owner'])
      union all select 'head' where adm._member_role(p_org, array['owner', 'admin'])
      union all select case g.role when 'adm_head' then 'head' else g.role end from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid()) x), '{}'::text[]) end
$$;

-- The signed-in office person may work on this programme (code) and campus: heads always; a counsellor or verifier when the grant's
-- scope is empty or lists it. A null programme or campus is "not said": allowed only to people with no limit on that key.
create or replace function adm.in_scope(p_org uuid, p_programme text, p_campus text) returns boolean
language sql stable security definer set search_path = '' as $$
  select adm.has_role(p_org, 'head') or exists (
    select 1 from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role in ('counsellor', 'verifier', 'viewer')
      and (coalesce(jsonb_array_length(g.scope -> 'programmes'), 0) = 0 or (p_programme is not null and g.scope -> 'programmes' ? p_programme))
      and (coalesce(jsonb_array_length(g.scope -> 'campuses'), 0) = 0 or (p_campus is not null and g.scope -> 'campuses' ? p_campus)))
    and adm.subscribed(p_org) and not app.second_step_pending()
$$;

create or replace function adm.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct s.org_id from core.subscription s join core.organisation o on o.id = s.org_id
  where s.product_code = 'admissions' and s.status in ('trial', 'active', 'past_due') and o.status = 'active' and auth.uid() is not null
    and adm.has_role(s.org_id, 'viewer')
$$;

create or replace function adm.my_org_list() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(st.brand_name, st.display_name, o.name)::text
  from adm.my_orgs() m(id) join core.organisation o on o.id = m.id left join adm.settings st on st.org_id = o.id
  order by 2
$$;

-- The shell's one call.
create or replace function adm.my_context(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s adm.settings; sb core.subscription; v_pl core.plan;
begin
  if p_org is null or p_org not in (select adm.my_orgs()) then return null; end if;
  select * into s from adm.settings where org_id = p_org;
  sb := adm._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  return jsonb_build_object(
    'role', adm.role(p_org), 'roles', to_jsonb(adm.my_roles(p_org)), 'set_up', s.org_id is not null,
    'scope', coalesce((select jsonb_agg(jsonb_build_object('role', g.role, 'scope', g.scope)) from adm.role_grant g where g.org_id = p_org and g.user_id = auth.uid()), '[]'::jsonb),
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.display_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0),
                                'kind', s.org_kind),
    'campuses', to_jsonb(coalesce(s.campuses, '{}')), 'departments', to_jsonb(coalesce(s.departments, '{}')),
    'public_code', s.public_code,
    'billing', jsonb_build_object('status', sb.status, 'writable', adm.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', adm.is_platform_owner()));
end $$;

-- Give and take away. Only the owner makes an admissions head; heads give the other roles. Never the last head.
create or replace function adm.grant_role(p_org uuid, p_email text, p_role text, p_scope jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_scope jsonb := coalesce(p_scope, '{}'::jsonb); k text;
begin
  if p_role not in ('adm_head', 'counsellor', 'verifier', 'viewer') then raise exception 'Unknown role'; end if;
  if not (adm.has_role(p_org, 'owner') or (adm.has_role(p_org, 'head') and p_role <> 'adm_head')) then
    raise exception 'Only the account owner can make an admissions head; heads give the other roles';
  end if;
  if not adm.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if jsonb_typeof(v_scope) <> 'object' then raise exception 'Scope must be an object'; end if;
  for k in select jsonb_object_keys(v_scope) loop
    if k not in ('programmes', 'campuses') or jsonb_typeof(v_scope -> k) <> 'array' then raise exception 'Unknown scope'; end if;
  end loop;
  if p_role in ('adm_head', 'viewer') then v_scope := '{}'::jsonb; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'admissions') on conflict do nothing;
  insert into adm.role_grant (org_id, user_id, role, scope, granted_by) values (p_org, v_user, p_role, v_scope, auth.uid())
  on conflict (org_id, user_id, role) do update set scope = excluded.scope;
end $$;

create or replace function adm.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (adm.has_role(p_org, 'owner') or (adm.has_role(p_org, 'head') and p_role <> 'adm_head')) then
    raise exception 'Only the account owner can remove an admissions head; heads remove the other roles';
  end if;
  if p_role = 'adm_head'
     and not exists (select 1 from adm.role_grant g where g.org_id = p_org and g.role = 'adm_head' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user) then
    raise exception 'Keep at least one admissions head';
  end if;
  delete from adm.role_grant where org_id = p_org and user_id = p_user and role = p_role;
end $$;

create or replace function adm.list_roles(p_org uuid)
returns table (user_id uuid, email text, name text, role text, scope jsonb, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, '{}'::jsonb, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active' and adm.has_role(p_org, 'head')
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.scope, g.granted_at
    from adm.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and adm.has_role(p_org, 'head')
   order by 4, 3
$$;

-- Office people for pickers (counsellor assignment). Any office person may read it.
create or replace function adm.staff_people(p_org uuid) returns table (user_id uuid, email text, name text, roles text[])
language sql stable security definer set search_path = '' as $$
  select x.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, array_agg(distinct x.role)
    from (
      select g.user_id, case g.role when 'adm_head' then 'head' else g.role end role from adm.role_grant g where g.org_id = p_org
      union all select m.user_id, 'head' from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin')
    ) x join auth.users u on u.id = x.user_id
   where adm.has_role(p_org, 'viewer')
   group by x.user_id, u.email, u.raw_user_meta_data
$$;

-- ============================================================ 3. audit trail (append-only, monthly partitions)
create sequence if not exists adm.audit_event_id_seq;
create table if not exists adm.audit_event (
  id         bigint not null default nextval('adm.audit_event_id_seq'),
  org_id     uuid not null references core.organisation(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  kind       text not null check (kind in ('change', 'view', 'export', 'refused', 'billing', 'signup', 'approval', 'batch')),
  action     text,
  entity     text,
  entity_id  text,
  label      text,
  old_data   jsonb,
  new_data   jsonb,
  diff       jsonb,
  detail     jsonb,
  ip         inet,
  ua         text,
  country    text,
  device     text,
  primary key (id, at)
) partition by range (at);
alter sequence adm.audit_event_id_seq owned by adm.audit_event.id;
create table if not exists adm.audit_event_default partition of adm.audit_event default;
create index if not exists adm_audit_org_at on adm.audit_event (org_id, at desc, id desc);
create index if not exists adm_audit_entity on adm.audit_event (org_id, entity, entity_id, at desc);

create or replace function adm.audit_ensure_partitions() returns void
language plpgsql security definer set search_path = '' as $$
declare m date; nm text;
begin
  for i in -1..14 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'audit_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('adm.' || nm) is null then
      perform set_config('adm.purge', 'on', true);
      execute format('create table adm.%I (like adm.audit_event including defaults including constraints)', nm);
      execute format('with moved as (delete from adm.audit_event_default where at >= %L and at < %L returning *) insert into adm.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table adm.audit_event attach partition adm.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('adm.purge', 'off', true);
    end if;
  end loop;
end $$;

create or replace function adm.audit_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and (current_setting('adm.purge', true) = 'on' or pg_trigger_depth() > 1) then return old; end if;
  raise exception 'The audit trail cannot be edited';
end $$;
drop trigger if exists audit_event_no_change on adm.audit_event;
create trigger audit_event_no_change before update or delete on adm.audit_event for each row execute function adm.audit_event_append_only();

select adm.audit_ensure_partitions();

create or replace function adm._ua_family(p text) returns text language sql immutable as $$
  select case when p is null or p = '' then null else
    (case when p ~* 'edg/' then 'Edge' when p ~* 'opr/|opera' then 'Opera' when p ~* 'samsungbrowser' then 'Samsung Internet'
          when p ~* 'chrome|crios' then 'Chrome' when p ~* 'firefox|fxios' then 'Firefox' when p ~* 'safari' then 'Safari'
          when p ~* 'node|undici|deno|bun' then 'Server' else 'Other browser' end)
    || ' on ' ||
    (case when p ~* 'android' then 'Android' when p ~* 'iphone|ipad|ios' then 'iPhone/iPad' when p ~* 'windows' then 'Windows'
          when p ~* 'mac os|macintosh' then 'Mac' when p ~* 'linux' then 'Linux' else 'unknown device' end) end
$$;

-- Contact details, birth dates, ID numbers, codes and free text never go into the trail (the timeline keeps notes; the trail keeps who/when).
create or replace function adm._mask(j jsonb) returns jsonb language sql immutable as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, case when k ~* '(password|secret|token|api_key|key_hash|_hash$|^code$|logo_data|^body$|^description$|^note$|^message$|^answers$|^payload$|^reasons?$|^comment$|^content$|aadhaar|passport|id_number|^dob$|birth|address|^email$|^phone$|_email$|_phone$|^alt_phone$|^raw$|^data$|^utm$|^consent_text$)' then to_jsonb('•••'::text) else v end), '{}'::jsonb)
       from jsonb_each(j) e(k, v)) end
$$;

create or replace function adm._log(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text, p_label text,
                                    p_old jsonb default null, p_new jsonb default null, p_diff jsonb default null, p_detail jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_actor uuid := auth.uid(); v_name text; v_key text; v_dev text;
begin
  if p_org is null or not exists (select 1 from core.organisation o where o.id = p_org) then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  if v_actor is not null then
    select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) into v_name from auth.users u where u.id = v_actor;
    v_key := h ->> 'x-campustwin-device';
    if v_key ~ '^[0-9a-f]{64}$' then
      select coalesce(d.name, 'Unnamed device') into v_dev from core.device d where d.user_id = v_actor and d.device_key_hash = v_key;
    end if;
  end if;
  insert into adm.audit_event (org_id, actor_id, actor_name, kind, action, entity, entity_id, label, old_data, new_data, diff, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, p_kind, p_action, p_entity, left(p_entity_id, 80), left(p_label, 160), p_old, p_new, p_diff, p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, adm._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

create or replace function adm.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_diff jsonb;
begin
  if current_setting('adm.quiet', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(adm._mask(jsonb_build_object(k, o -> k)) -> k, adm._mask(jsonb_build_object(k, n -> k)) -> k)) into v_diff
      from jsonb_object_keys(n) k where k not in ('updated_at') and (n -> k) is distinct from (o -> k);
    if v_diff is null then return null; end if;
  end if;
  perform adm._log((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id'),
    coalesce(r ->> 'lead_no', r ->> 'full_name', r ->> 'name', r ->> 'title', r ->> 'code', r ->> 'role', r ->> 'kind', r ->> 'status'),
    case when tg_op <> 'INSERT' then adm._mask(o) end, case when tg_op <> 'DELETE' then adm._mask(n) end, v_diff, null);
  return null;
end $$;

create or replace function adm.audit_attach(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists audit_change on %s', p_table);
  execute format('create trigger audit_change after insert or update or delete on %s for each row execute function adm.audit_change()', p_table);
end $$;

create or replace function adm.audit_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text default null,
                                           p_label text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('view', 'export', 'refused', 'approval') then raise exception 'Only views, exports, refusals and approvals are logged by hand'; end if;
  if not adm.has_role(p_org, 'viewer') then return; end if;
  if p_kind = 'view' and exists (select 1 from adm.audit_event a where a.org_id = p_org and a.actor_id = auth.uid() and a.kind = 'view'
      and a.entity = p_entity and a.entity_id is not distinct from left(p_entity_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  perform adm._log(p_org, p_kind, p_action, left(p_entity, 60), p_entity_id, p_label, null, null, null, p_detail);
end $$;

-- ============================================================ 4. access log (reveals, downloads, exports)
create table if not exists adm.access_event (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  actor_kind text not null default 'staff' check (actor_kind in ('staff', 'applicant', 'platform', 'system')),
  action     text not null check (action in ('view', 'download', 'export', 'reveal_contact', 'reveal_id', 'search', 'print', 'other')),
  entity     text not null,
  entity_id  text,
  label      text,
  detail     jsonb,
  ip         inet,
  ua         text,
  country    text,
  device     text
);
create index if not exists adm_access_org_at on adm.access_event (org_id, at desc, id desc);
create index if not exists adm_access_entity on adm.access_event (org_id, entity, entity_id, at desc);

create or replace function adm.access_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The access log cannot be edited';
end $$;
drop trigger if exists access_event_no_change on adm.access_event;
create trigger access_event_no_change before update or delete on adm.access_event for each row execute function adm.access_event_append_only();

create or replace function adm.log_access(p_org uuid, p_kind text, p_ref text default null, p_label text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_actor uuid := auth.uid(); v_name text; v_key text; v_dev text; v_kind text;
        v_act text := case when p_kind in ('view', 'download', 'export', 'reveal_contact', 'reveal_id', 'search', 'print') then p_kind else 'other' end;
        v_ent text := coalesce(nullif(split_part(coalesce(p_ref, ''), ':', 1), ''), 'record');
        v_id text := nullif(split_part(coalesce(p_ref, ''), ':', 2), '');
begin
  if v_actor is null or p_org is null then return; end if;
  v_kind := case when adm.has_role(p_org, 'viewer') then 'staff' when adm.is_platform_owner() then 'platform' end;
  if v_kind is null then return; end if;
  if v_act in ('view', 'reveal_contact', 'reveal_id') and exists (select 1 from adm.access_event a where a.org_id = p_org and a.actor_id = v_actor
      and a.action = v_act and a.entity = left(v_ent, 60) and a.entity_id is not distinct from left(v_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) into v_name from auth.users u where u.id = v_actor;
  v_key := h ->> 'x-campustwin-device';
  if v_key ~ '^[0-9a-f]{64}$' then
    select coalesce(d.name, 'Unnamed device') into v_dev from core.device d where d.user_id = v_actor and d.device_key_hash = v_key;
  end if;
  insert into adm.access_event (org_id, actor_id, actor_name, actor_kind, action, entity, entity_id, label, ip, ua, country, device)
  values (p_org, v_actor, v_name, v_kind, v_act, left(v_ent, 60), left(v_id, 80), left(p_label, 160),
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, adm._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

create or replace function adm._access_system(p_org uuid, p_action text, p_entity text, p_entity_id text, p_label text, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from core.organisation o where o.id = p_org) then return; end if;
  insert into adm.access_event (org_id, actor_kind, action, entity, entity_id, label, detail)
  values (p_org, 'system', case when p_action in ('view', 'download', 'export', 'reveal_contact', 'reveal_id', 'search', 'print') then p_action else 'other' end,
          left(p_entity, 60), left(p_entity_id, 80), left(p_label, 160), p_detail);
end $$;

-- ============================================================ 5. read-only after the plan (write guard), automatic for new tables
create or replace function adm.guard_writable() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> 'org_id')::uuid;
begin
  if pg_trigger_depth() > 1 or v_org is null or current_setting('adm.wok', true) = v_org::text then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if not adm.writable(v_org) then
    raise exception 'This organisation''s trial or plan has ended, so Eternity Admissions is read-only. Ask the account owner to pay the open invoice.'
      using errcode = 'P0001';
  end if;
  perform set_config('adm.wok', v_org::text, true);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- Logs, applicant sessions and codes stay writable (an applicant must always be able to sign in and see their status).
create or replace function adm.attach_write_guard(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  if split_part(p_table::text, '.', 2) in ('audit_event', 'access_event', 'applicant_code', 'applicant_session', 'intake_log')
     or p_table::text like 'adm.audit_event\_%' then return; end if;
  execute format('drop trigger if exists write_guard on %s', p_table);
  execute format('create trigger write_guard before insert or update or delete on %s for each row execute function adm.guard_writable()', p_table);
end $$;

create or replace function adm._autoattach() returns event_trigger
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  for o in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and schema_name = 'adm' loop
    if to_regclass(o.object_identity) is not null
       and (select not c.relispartition and c.relname not in ('audit_event', 'access_event') and c.relname not like 'audit_event\_%' from pg_class c where c.oid = o.objid)
       and exists (select 1 from pg_attribute a where a.attrelid = o.objid and a.attname = 'org_id' and not a.attisdropped) then
      perform adm.audit_attach(o.objid::regclass);
      perform adm.attach_write_guard(o.objid::regclass);
    end if;
  end loop;
end $$;
do $e$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'adm_autoattach') then
    create event trigger adm_autoattach on ddl_command_end when tag in ('CREATE TABLE') execute function adm._autoattach();
  end if;
exception when others then
  raise notice 'event trigger not created (%): builders must call adm.audit_attach / adm.attach_write_guard themselves', sqlerrm;
end $e$;

select adm.audit_attach('adm.settings'), adm.attach_write_guard('adm.settings');
select adm.audit_attach('adm.role_grant'), adm.attach_write_guard('adm.role_grant');

-- ============================================================ 6. admission cycles and programmes
create table if not exists adm.cycle (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 2 and 40),
  opens_on   date,
  closes_on  date,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, name),
  check (closes_on is null or opens_on is null or closes_on >= opens_on)
);
create unique index if not exists adm_cycle_one_current on adm.cycle (org_id) where is_current;

create table if not exists adm.programme (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  code           text not null check (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$'),
  name           text not null check (char_length(btrim(name)) between 2 and 120),
  level          text not null default 'ug' check (level in ('ug', 'pg', 'diploma', 'doctoral', 'certificate', 'lateral')),
  campus         text check (campus is null or char_length(campus) <= 120),
  department     text check (department is null or char_length(department) <= 120),
  duration_years numeric(3,1) check (duration_years is null or duration_years between 0.5 and 7),
  intake         integer check (intake is null or intake between 1 and 20000),
  app_fee        integer check (app_fee is null or app_fee between 0 and 100000),   -- whole rupees (1006)
  is_open        boolean not null default true,
  ct_class_id    bigint,          -- CampusTwin class the admitted student joins (package E checks it belongs to the account)
  eligibility    text check (eligibility is null or char_length(eligibility) <= 500),
  sort           smallint not null default 100,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (org_id, code)
);
create index if not exists adm_programme_org on adm.programme (org_id, sort, name);

-- the event trigger normally does this; done again so a database without it is still covered
select adm.audit_attach('adm.cycle'), adm.attach_write_guard('adm.cycle');
select adm.audit_attach('adm.programme'), adm.attach_write_guard('adm.programme');

create or replace function adm.programme_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists programme_touch on adm.programme;
create trigger programme_touch before update on adm.programme for each row execute function adm.programme_touch();

-- ============================================================ 7. writes (admissions head)
create or replace function adm.save_settings(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_campuses text[]; v_depts text[];
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can change the settings'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save'; end if;
  select coalesce(array_agg(distinct btrim(x)) filter (where btrim(x) <> ''), '{}') into v_campuses from jsonb_array_elements_text(coalesce(p -> 'campuses', '[]')) x;
  select coalesce(array_agg(distinct btrim(x)) filter (where btrim(x) <> ''), '{}') into v_depts from jsonb_array_elements_text(coalesce(p -> 'departments', '[]')) x;
  if exists (select 1 from unnest(v_campuses || v_depts) x where char_length(x) > 120) then raise exception 'A campus or department name is too long'; end if;
  insert into adm.settings (org_id, display_name, brand_name, colour, org_kind, campuses, departments, contact_email, phone, address, website, consent_text)
  values (p_org, nullif(btrim(p ->> 'display_name'), ''), nullif(btrim(p ->> 'brand_name'), ''), coalesce(nullif(p ->> 'colour', ''), '#1f2937'),
          coalesce(nullif(p ->> 'org_kind', ''), 'college'), v_campuses, v_depts, nullif(lower(btrim(p ->> 'contact_email')), ''),
          nullif(btrim(p ->> 'phone'), ''), nullif(btrim(p ->> 'address'), ''), nullif(btrim(p ->> 'website'), ''),
          coalesce(nullif(btrim(p ->> 'consent_text'), ''), 'I agree that the institution may contact me by phone, SMS, WhatsApp and email about admissions, and keep my details for this admission cycle.'))
  on conflict (org_id) do update set display_name = excluded.display_name, brand_name = excluded.brand_name, colour = excluded.colour,
    org_kind = excluded.org_kind, campuses = excluded.campuses, departments = excluded.departments, contact_email = excluded.contact_email,
    phone = excluded.phone, address = excluded.address, website = excluded.website,
    consent_text = coalesce(nullif(btrim(p ->> 'consent_text'), ''), adm.settings.consent_text);
end $$;

create or replace function adm.set_logo(p_org uuid, p_logo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can change the logo'; end if;
  update adm.settings set logo_data = nullif(p_logo, '') where org_id = p_org;
end $$;

-- A new public address (the old enquiry form and portal links stop working).
create or replace function adm.new_public_code(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can change the public address'; end if;
  v := substr(md5(gen_random_uuid()::text), 1, 10);
  update adm.settings set public_code = v where org_id = p_org;
  return v;
end $$;

-- p: {id?, name, opens_on, closes_on, is_current}
create or replace function adm.save_cycle(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; v_cur boolean := coalesce((p ->> 'is_current')::boolean, false);
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can change admission cycles'; end if;
  if v_cur then update adm.cycle set is_current = false where org_id = p_org and is_current and id is distinct from v_id; end if;
  if v_id is null then
    insert into adm.cycle (org_id, name, opens_on, closes_on, is_current)
    values (p_org, btrim(p ->> 'name'), nullif(p ->> 'opens_on', '')::date, nullif(p ->> 'closes_on', '')::date, v_cur)
    returning id into v_id;
  else
    update adm.cycle set name = btrim(p ->> 'name'), opens_on = nullif(p ->> 'opens_on', '')::date, closes_on = nullif(p ->> 'closes_on', '')::date,
           is_current = v_cur
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown cycle'; end if;
  end if;
  return v_id;
end $$;

-- p: {id?, code, name, level, campus, department, duration_years, intake, app_fee, is_open, eligibility, sort}
create or replace function adm.save_programme(p_org uuid, p jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p ->> 'id', '')::bigint; s adm.settings; v_campus text := nullif(btrim(p ->> 'campus'), ''); v_dept text := nullif(btrim(p ->> 'department'), '');
begin
  if not adm.has_role(p_org, 'head') then raise exception 'Only an admissions head can change programmes'; end if;
  select * into s from adm.settings where org_id = p_org;
  if v_campus is not null and cardinality(coalesce(s.campuses, '{}')) > 0 and not (v_campus = any (s.campuses)) then raise exception 'Choose a campus from Settings'; end if;
  if v_dept is not null and cardinality(coalesce(s.departments, '{}')) > 0 and not (v_dept = any (s.departments)) then raise exception 'Choose a department from Settings'; end if;
  if v_id is null then
    insert into adm.programme (org_id, code, name, level, campus, department, duration_years, intake, app_fee, is_open, eligibility, sort)
    values (p_org, upper(btrim(p ->> 'code')), btrim(p ->> 'name'), coalesce(nullif(p ->> 'level', ''), 'ug'), v_campus, v_dept,
            nullif(p ->> 'duration_years', '')::numeric, nullif(p ->> 'intake', '')::int, nullif(p ->> 'app_fee', '')::int,
            coalesce((p ->> 'is_open')::boolean, true), nullif(btrim(p ->> 'eligibility'), ''), coalesce(nullif(p ->> 'sort', '')::smallint, 100))
    returning id into v_id;
  else
    update adm.programme set code = upper(btrim(p ->> 'code')), name = btrim(p ->> 'name'), level = coalesce(nullif(p ->> 'level', ''), 'ug'),
           campus = v_campus, department = v_dept, duration_years = nullif(p ->> 'duration_years', '')::numeric, intake = nullif(p ->> 'intake', '')::int,
           app_fee = nullif(p ->> 'app_fee', '')::int, is_open = coalesce((p ->> 'is_open')::boolean, true),
           eligibility = nullif(btrim(p ->> 'eligibility'), ''), sort = coalesce(nullif(p ->> 'sort', '')::smallint, 100)
     where id = v_id and org_id = p_org;
    if not found then raise exception 'Unknown programme'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'A programme with this code already exists';
end $$;

-- ============================================================ 8. the organisation (made by our console, service role only)
create or replace function adm.signup_organisation(p_name text, p_kind text, p_owner_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_org uuid; v_member uuid; v_plan uuid; v_name text := btrim(p_name); y int := extract(year from adm.today())::int;
begin
  if char_length(v_name) not between 2 and 120 then raise exception 'Enter the institution name (2 to 120 letters)'; end if;
  if p_kind not in ('college', 'university') then raise exception 'Eternity Admissions is for colleges and universities'; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_owner_email));
  if v_user is null then raise exception 'No login for that email'; end if;
  insert into core.organisation (name, kind, billing_email) values (v_name, p_kind, lower(btrim(p_owner_email))) returning id into v_org;
  insert into core.membership (org_id, user_id, role) values (v_org, v_user, 'owner') returning id into v_member;
  insert into core.product_access (membership_id, product_code) values (v_member, 'admissions');
  select id into v_plan from core.plan where product_code = 'admissions' and code = 'adm_standard';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, trial_ends_at)
  values (v_org, 'admissions', v_plan, 'trial', now(), now() + interval '14 days');
  insert into adm.role_grant (org_id, user_id, role, granted_by) values (v_org, v_user, 'adm_head', v_user);
  insert into adm.settings (org_id, display_name, org_kind) values (v_org, v_name, p_kind);
  -- the admission session that starts next (Indian colleges admit from about May for a July start)
  insert into adm.cycle (org_id, name, opens_on, closes_on, is_current)
  values (v_org, (case when extract(month from adm.today()) >= 8 then y + 1 else y end)::text || '-' ||
                 lpad(((case when extract(month from adm.today()) >= 8 then y + 2 else y + 1 end) % 100)::text, 2, '0'), null, null, true);
  perform adm._log(v_org, 'signup', 'added', 'organisation', v_org::text, v_name, null, null, null,
                   jsonb_build_object('owner', lower(btrim(p_owner_email)), 'kind', p_kind));
  return v_org;
end $$;

-- Our console's "Add product" (0560s), now with Admissions. Same body as live, one more product.
create or replace function core.account_add_product(p_account uuid, p_product text, p_owner_email text, p_actor_email text)
 returns uuid language plpgsql security definer set search_path to '' as $function$
declare a core.institution_account; v_user auth.users; v_kind text; v_state text; v_org uuid;
begin
  select * into a from core.institution_account where id = p_account and status = 'active';
  if not found then raise exception 'Account not found'; end if;
  if p_product not in ('hr', 'finance', 'desk', 'alumni', 'placement', 'admissions') then
    raise exception 'CampusTwin is added from New institution; Operations comes with CampusTwin';
  end if;
  if core.account_subscribed(p_account, p_product) then raise exception 'This account already has that product'; end if;
  select u.* into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_owner_email, '')));
  if not found then raise exception 'No login for that email'; end if;
  if core.login_unproven(v_user.raw_app_meta_data) then
    raise exception 'That login has not proven its email yet (it must sign in with Google or Microsoft first)';
  end if;
  if not exists (select 1 from core.membership m join core.organisation o on o.id = m.org_id
                  where m.user_id = v_user.id and m.status = 'active' and o.account_id = p_account) then
    raise exception 'The owner must already belong to this account (a member of one of its organisations)';
  end if;
  select o.kind, o.state into v_kind, v_state from core.organisation o
   where o.account_id = p_account order by (o.kind in ('school', 'college', 'university')) desc, o.created_at limit 1;
  if exists (select 1 from public.university u join core.organisation o on o.id = u.org_id where o.account_id = p_account) then
    v_kind := 'university';
  elsif exists (select 1 from public.school s join core.organisation o on o.id = s.org_id
                 where o.account_id = p_account and s.institution_type = 'college') then
    v_kind := 'college';
  end if;
  if p_product = 'admissions' and v_kind not in ('college', 'university') then
    raise exception 'Eternity Admissions is for colleges and universities';
  end if;
  if v_state is not null and not (v_state = any (hr.states())) then v_state := null; end if;
  v_org := case p_product
    when 'hr'         then core.signup_organisation(a.name, v_kind, v_state, v_user.email)
    when 'finance'    then fin.signup_organisation(a.name, v_kind, v_state, v_user.email)
    when 'desk'       then desk.signup_organisation(a.name, v_kind, v_user.email)
    when 'alumni'     then alum.signup_organisation(a.name, v_kind, v_user.email)
    when 'placement'  then plc.signup_organisation(a.name, v_kind, v_user.email)
    when 'admissions' then adm.signup_organisation(a.name, v_kind, v_user.email) end;
  perform core.account_move_org(v_org, p_account, p_actor_email);
  insert into core.audit_event (org_id, product_code, actor_email, action, entity, entity_id, data)
  values (v_org, p_product, p_actor_email, 'account.product_added', 'institution_account', p_account::text,
          jsonb_build_object('owner', v_user.email, 'product', p_product));
  return v_org;
end $function$;

-- ============================================================ 9. the product switcher (0563): Admissions for its office people
create or replace function public.link_switcher(p_product text, p_org uuid default null::uuid)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_acc uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null or app.second_step_pending() then return '[]'::jsonb; end if;
  v_acc := core.account_of_org(core.link_org_for(p_product, p_org));
  if v_acc is null then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('product', x.product, 'name', p.name, 'org', x.org, 'place', x.place, 'url', case when x.product in ('campustwin', 'placement') then public.web_address_main(x.product, x.org) ->> 'host' end) order by p.sort, x.place)
    from (
      select 'campustwin'::text product, s.slug org, s.name place
        from public.school s join core.organisation o on o.id = s.org_id
       where o.account_id = v_acc and s.university_id is null and coalesce(s.status, 'active') <> 'deleted'
         and core.account_subscribed(v_acc, 'campustwin')
         and (exists (select 1 from public.person_membership m where m.user_id = v_uid and m.school_id = s.id)
              or exists (select 1 from public.profile pr where pr.id = v_uid and pr.school_id = s.id))
      union
      select 'campustwin', coalesce(c.slug, u.slug), coalesce(c.name, u.name)
        from public.university u join core.organisation o on o.id = u.org_id join public.profile pr on pr.university_id = u.id and pr.id = v_uid
        left join public.school c on c.id = coalesce(pr.active_campus_id, pr.school_id) and c.university_id = u.id
       where o.account_id = v_acc and core.account_subscribed(v_acc, 'campustwin')
      union
      select 'campustwin', s.slug, s.name
        from public.school s join core.organisation o on o.id = s.org_id
       where o.account_id = v_acc and s.university_id is not null and coalesce(s.status, 'active') <> 'deleted'
         and core.account_subscribed(v_acc, 'campustwin')
         and exists (select 1 from public.person_membership m where m.user_id = v_uid and m.school_id = s.id)
         and not exists (select 1 from public.profile pr where pr.id = v_uid and pr.university_id = s.university_id)
      union
      select 'ops', s.slug, s.name
        from public.school s join core.organisation o on o.id = s.org_id
       where o.account_id = v_acc and coalesce(s.status, 'active') <> 'deleted' and core.account_subscribed(v_acc, 'ops')
         and (exists (select 1 from public.person_membership m where m.user_id = v_uid and m.school_id = s.id and m.role = 'staff' and m.staff_id is not null)
              or exists (select 1 from public.profile pr where pr.id = v_uid and pr.university_id = s.university_id and pr.staff_id is not null))
      union
      select 'hr', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and hr.subscribed(o.id)
         and (hr.is_admin(o.id) or hr.my_employee(o.id) is not null
              or exists (select 1 from hr.role_grant g where g.org_id = o.id and g.user_id = v_uid))
      union
      select 'finance', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and (fin.role(o.id) is not null or fin.has_role(o.id, 'viewer'))
      union
      select 'desk', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and (desk.role(o.id) is not null or desk.has_role(o.id, 'viewer'))
      union
      select 'alumni', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and (alum.role(o.id) is not null or alum._pending_in(o.id))
      union
      select 'placement', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and plc.subscribed(o.id)
         and (plc.has_role(o.id, 'viewer') or plc.my_student(o.id) is not null or plc.my_recruiter(o.id) is not null)
      union
      select 'admissions', o.id::text, o.name from core.organisation o
       where o.account_id = v_acc and o.status = 'active' and adm.subscribed(o.id) and adm.has_role(o.id, 'viewer')
    ) x join core.product p on p.code = x.product
    where core.link_switch_keep_org(v_acc, p_product, p_org, x.product, x.org)), '[]'::jsonb);
end $function$;

-- ============================================================ 10. row security and grants
alter table adm.settings enable row level security;
alter table adm.role_grant enable row level security;
alter table adm.audit_event enable row level security;
alter table adm.access_event enable row level security;
alter table adm.cycle enable row level security;
alter table adm.programme enable row level security;

drop policy if exists settings_read on adm.settings;
create policy settings_read on adm.settings for select to authenticated using (org_id in (select adm.my_orgs()));
drop policy if exists role_grant_read on adm.role_grant;
create policy role_grant_read on adm.role_grant for select to authenticated
  using ((user_id = auth.uid() and not app.second_step_pending()) or adm.has_role(org_id, 'head'));
drop policy if exists audit_read on adm.audit_event;
create policy audit_read on adm.audit_event for select to authenticated using (adm.has_role(org_id, 'head'));
drop policy if exists access_read on adm.access_event;
create policy access_read on adm.access_event for select to authenticated using (adm.has_role(org_id, 'head'));
drop policy if exists cycle_read on adm.cycle;
create policy cycle_read on adm.cycle for select to authenticated using (adm.has_role(org_id, 'viewer'));
drop policy if exists programme_read on adm.programme;
create policy programme_read on adm.programme for select to authenticated using (adm.has_role(org_id, 'viewer'));

revoke all on adm.settings, adm.role_grant, adm.audit_event, adm.access_event, adm.cycle, adm.programme from public, anon, authenticated;
grant select on adm.settings, adm.role_grant, adm.audit_event, adm.access_event, adm.cycle, adm.programme to authenticated;
grant all on adm.settings, adm.role_grant, adm.audit_event, adm.access_event, adm.cycle, adm.programme to service_role;
grant usage, select on all sequences in schema adm to authenticated, service_role;

revoke execute on all functions in schema adm from public, anon;
revoke execute on function adm._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb), adm._mask(jsonb), adm._ua_family(text),
  adm.audit_change(), adm._autoattach(), adm.audit_event_append_only(), adm.access_event_append_only(), adm.audit_ensure_partitions(),
  adm.audit_attach(regclass), adm.attach_write_guard(regclass), adm.guard_writable(), adm._access_system(uuid, text, text, text, text, jsonb),
  adm._sub(uuid), adm.settings_touch(), adm.programme_touch(), adm._member_role(uuid, text[]), adm.signup_organisation(text, text, text)
  from authenticated;
grant execute on function adm.audit_ensure_partitions(), adm._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb),
  adm._access_system(uuid, text, text, text, text, jsonb), adm.signup_organisation(text, text, text) to service_role;
grant execute on function adm.today(), adm.is_platform_owner(), adm.subscribed(uuid), adm.writable(uuid), adm.has_role(uuid, text), adm.role(uuid),
  adm.my_roles(uuid), adm.in_scope(uuid, text, text), adm.my_orgs(), adm.my_org_list(), adm.my_context(uuid), adm.grant_role(uuid, text, text, jsonb),
  adm.revoke_role(uuid, uuid, text), adm.list_roles(uuid), adm.staff_people(uuid), adm.audit_event(uuid, text, text, text, text, text, jsonb),
  adm.log_access(uuid, text, text, text), adm.save_settings(uuid, jsonb), adm.set_logo(uuid, text), adm.new_public_code(uuid),
  adm.save_cycle(uuid, jsonb), adm.save_programme(uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
