-- Eternity Placement foundation (0400, package A): the plc schema, roles, the audit trail, the access log, read-only after the plan,
-- and the contract names packages B to E build on. Idempotent. Billing, sign-up and the console are in 0400b.
--
-- CONTRACT (other packages call these; signatures are fixed):
--   plc.has_role(org, role) boolean        role = owner | tpo_head | coordinator | faculty_coordinator | viewer | student | recruiter
--        owner               core.membership owner (the account owner; implicit, never stored in role_grant)
--        tpo_head            owner, a core.membership admin, or a tpo_head grant  (implies every office role)
--        coordinator         tpo_head or a coordinator grant          scope {"programmes":[..],"campuses":[..],"companies":[ids]} (empty = all)
--        faculty_coordinator tpo_head or a faculty_coordinator grant  scope {"departments":[..],"programmes":[..]} (at least one)
--        viewer              any office role (read-only screens and reports)
--        student             plc.my_student(org) is not null          recruiter: plc.my_recruiter(org) is not null
--      Every answer is false while a password session still owes its second step, or the organisation has no live Placement subscription.
--   plc.role(org) text                     the highest OFFICE role: tpo_head | coordinator | faculty_coordinator | viewer | null.
--                                          Students and recruiters get null here (so "role(org) is not null" means "office").
--   plc.my_roles(org) text[]               every office role the person holds (owner included).
--   plc.my_student(org) bigint             STUB here, package B replaces it (0402): the signed-in person's plc.student id.
--   plc.my_recruiter(org) bigint           STUB here, package E replaces it (0410): the signed-in person's plc.recruiter_user id.
--   plc.can_view_student(org, student)     own record or office in scope; delegates to B's plc._stu_visible once it exists (fails closed before).
--                                          Recruiter views are NOT decided here: E's consent-checked functions decide those.
--   plc.writable(org) boolean              false once the trial or paid period has ended (everything stays readable).
--   plc.notify(org, user uuid, kind, ref)  STUB, package E replaces it with the in-app bell. Called from definer functions only.
--   plc.notify_office(org, kind, ref)      STUB, package E replaces it (tells the office people of the org).
--   plc.log_access(org, kind, ref, label, reason, detail)   access log (reveals, downloads, exports); office, students and recruiters.
--   plc._access_system(org, action, entity, entity_id, label, detail)  the same for service-role routes (no person).
--   plc.audit_event(org, kind, action, entity, entity_id, label, detail)  views/exports/approvals by hand (changes are logged by triggers).
--   plc.audit_attach(table) / plc.attach_write_guard(table): done automatically for every NEW plc table with org_id (event trigger);
--      call them yourself only if the event trigger notice says it could not be created. Bulk functions: set_config('plc.quiet','on',true)
--      plus one plc.audit_event summary row.
--   plc.settings: institution name, brand, kind (college | university), campuses and departments (the vocabulary of scopes and imports).
-- Tables owned by other packages are NOT created here (student: B, company: C, application: C, offer: D, recruiter and consent: E).
begin;

create schema if not exists plc;
grant usage on schema plc to authenticated, service_role;
-- new tables and sequences are reachable by the service role; each package grants authenticated what it needs
alter default privileges in schema plc grant all on tables to service_role;
alter default privileges in schema plc grant usage, select on sequences to authenticated, service_role;

-- ============================================================ 0. the product
insert into core.product (code, name, unit, status, sort) values ('placement', 'Eternity Placement', 'student', 'beta', 37)
on conflict (code) do nothing;

create or replace function plc.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function plc.is_platform_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_owner po join auth.users u on lower(u.email) = lower(po.email) where u.id = auth.uid())
$$;

create or replace function plc.subscribed(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.subscription s
    where s.org_id = p_org and s.product_code = 'placement' and s.status in ('trial', 'active', 'past_due'))
$$;

create or replace function plc._sub(p_org uuid) returns core.subscription
language sql stable security definer set search_path = '' as $$
  select s from core.subscription s
  where s.org_id = p_org and s.product_code = 'placement' and s.status in ('trial', 'active', 'past_due', 'paused')
  limit 1
$$;

-- Writable while on trial, or within 7 days after a paid period.
create or replace function plc.writable(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription;
begin
  s := plc._sub(p_org);
  if s.id is null then return true; end if;          -- no live subscription: row security already closes everything
  if s.status = 'paused' then return false; end if;
  if s.status = 'trial' and (s.trial_ends_at is null or s.trial_ends_at > now()) then return true; end if;
  if s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then return true; end if;
  return false;
end $$;

-- ============================================================ 1. settings (the institution and its vocabulary)
create table if not exists plc.settings (
  org_id       uuid primary key references core.organisation(id) on delete cascade,
  display_name text check (display_name is null or char_length(btrim(display_name)) between 1 and 160),
  brand_name   text check (brand_name is null or char_length(btrim(brand_name)) between 1 and 120),
  logo_data    text check (logo_data is null or (char_length(logo_data) <= 300000 and logo_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  logo_version integer not null default 0,
  colour       text not null default '#1f2937' check (colour ~ '^#[0-9a-fA-F]{6}$'),
  org_kind     text not null default 'college' check (org_kind in ('college', 'university')),
  campuses     text[] not null default '{}' check (cardinality(campuses) <= 50),
  departments  text[] not null default '{}' check (cardinality(departments) <= 200),
  contact_email text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone        text check (phone is null or char_length(phone) <= 20),
  address      text check (address is null or char_length(address) <= 400),
  website      text check (website is null or website ~ '^https://'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create or replace function plc.settings_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.logo_data is distinct from old.logo_data then new.logo_version := old.logo_version + 1; end if;
  return new;
end $$;
drop trigger if exists settings_touch on plc.settings;
create trigger settings_touch before update on plc.settings for each row execute function plc.settings_touch();

-- ============================================================ 2. roles
create table if not exists plc.role_grant (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('tpo_head', 'coordinator', 'faculty_coordinator', 'viewer')),
  scope      jsonb not null default '{}'::jsonb check (jsonb_typeof(scope) = 'object' and pg_column_size(scope) <= 4000),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index if not exists plc_role_grant_user on plc.role_grant (user_id);

-- STUBS (B and E replace the bodies; keep the signatures).
-- Made only when missing, so running this file again never replaces B's or E's real bodies.
do $s$
begin
  if to_regprocedure('plc.my_student(uuid)') is null then
    execute $f$create function plc.my_student(p_org uuid) returns bigint language sql stable security definer set search_path = '' as $b$ select null::bigint $b$$f$;
  end if;
  if to_regprocedure('plc.my_recruiter(uuid)') is null then
    execute $f$create function plc.my_recruiter(p_org uuid) returns bigint language sql stable security definer set search_path = '' as $b$ select null::bigint $b$$f$;
  end if;
end $s$;

create or replace function plc.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not app.second_step_pending() and plc.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'tpo_head' then
         exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'tpo_head')
    when 'coordinator' then plc.has_role(p_org, 'tpo_head')
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'coordinator')
    when 'faculty_coordinator' then plc.has_role(p_org, 'tpo_head')
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'faculty_coordinator')
    when 'viewer' then plc.has_role(p_org, 'tpo_head')
      or exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
    when 'student' then plc.my_student(p_org) is not null
    when 'recruiter' then plc.my_recruiter(p_org) is not null
    else false end
$$;

-- The highest office role (null for students, recruiters and everyone else).
create or replace function plc.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when auth.uid() is null or app.second_step_pending() or not plc.subscribed(p_org) then null
    when plc.has_role(p_org, 'tpo_head') then 'tpo_head'
    else (select g.role from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
          order by case g.role when 'coordinator' then 1 when 'faculty_coordinator' then 2 else 3 end limit 1)
  end
$$;

create or replace function plc.my_roles(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or app.second_step_pending() or not plc.subscribed(p_org) then '{}'::text[] else
    coalesce((select array_agg(r order by o) from (
      select 'owner'::text r, 0 o where exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
      union all select 'tpo_head', 1 where exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
                                         and not exists (select 1 from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'tpo_head')
      union all select g.role, case g.role when 'tpo_head' then 1 when 'coordinator' then 2 when 'faculty_coordinator' then 3 else 4 end
        from plc.role_grant g where g.org_id = p_org and g.user_id = auth.uid()) x), '{}'::text[]) end
$$;

-- Own record, or an office person allowed to see it (package B's plc._stu_visible: scope rules). Fails closed until B lands.
create or replace function plc.can_view_student(p_org uuid, p_student bigint) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or p_student is null or auth.uid() is null then return false; end if;
  if to_regprocedure('plc._stu_visible(uuid,bigint)') is null then return false; end if;
  return plc._stu_visible(p_org, p_student);
end $$;

-- Organisations the person can open here: office, own student record or recruiter login, with a live subscription.
create or replace function plc.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct s.org_id from core.subscription s join core.organisation o on o.id = s.org_id
  where s.product_code = 'placement' and s.status in ('trial', 'active', 'past_due') and o.status = 'active' and auth.uid() is not null
    and (plc.has_role(s.org_id, 'viewer') or plc.my_student(s.org_id) is not null or plc.my_recruiter(s.org_id) is not null)
$$;

create or replace function plc.my_org_list() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(st.brand_name, st.display_name, o.name)::text
  from plc.my_orgs() m(id) join core.organisation o on o.id = m.id left join plc.settings st on st.org_id = o.id
  order by 2
$$;

-- The shell's one call: who the person is here (office roles, student, recruiter), brand and billing.
create or replace function plc.my_context(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s plc.settings; sb core.subscription; v_pl core.plan; v_roles text[]; v_stu bigint; v_rec bigint;
begin
  if p_org is null or p_org not in (select plc.my_orgs()) then return null; end if;
  select * into s from plc.settings where org_id = p_org;
  sb := plc._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  v_roles := plc.my_roles(p_org);
  v_stu := plc.my_student(p_org);
  v_rec := plc.my_recruiter(p_org);
  return jsonb_build_object(
    'role', plc.role(p_org), 'roles', to_jsonb(v_roles), 'set_up', s.org_id is not null,
    'student_id', v_stu, 'recruiter_id', v_rec,
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.display_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0),
                                'kind', s.org_kind),
    'campuses', to_jsonb(coalesce(s.campuses, '{}')), 'departments', to_jsonb(coalesce(s.departments, '{}')),
    'billing', jsonb_build_object('status', sb.status, 'writable', plc.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', plc.is_platform_owner()));
end $$;

-- Give and take away. Only the owner makes a TPO head; TPO heads give the other roles. Never the last head.
create or replace function plc.grant_role(p_org uuid, p_email text, p_role text, p_scope jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_scope jsonb := coalesce(p_scope, '{}'::jsonb); k text;
begin
  if p_role not in ('tpo_head', 'coordinator', 'faculty_coordinator', 'viewer') then raise exception 'Unknown role'; end if;
  if not (plc.has_role(p_org, 'owner') or (plc.has_role(p_org, 'tpo_head') and p_role <> 'tpo_head')) then
    raise exception 'Only the account owner can make a TPO head; TPO heads give the other roles';
  end if;
  if not plc.writable(p_org) then raise exception 'The plan has ended; records can be read, not changed'; end if;
  if jsonb_typeof(v_scope) <> 'object' then raise exception 'Scope must be an object'; end if;
  for k in select jsonb_object_keys(v_scope) loop
    if k not in ('programmes', 'campuses', 'companies', 'departments') or jsonb_typeof(v_scope -> k) <> 'array' then raise exception 'Unknown scope'; end if;
  end loop;
  if p_role = 'coordinator' then v_scope := v_scope - 'departments';
  elsif p_role = 'faculty_coordinator' then
    v_scope := v_scope - 'campuses' - 'companies';
    if coalesce(jsonb_array_length(v_scope -> 'departments'), 0) + coalesce(jsonb_array_length(v_scope -> 'programmes'), 0) = 0 then
      raise exception 'Choose at least one department or programme for a faculty coordinator';
    end if;
  else v_scope := '{}'::jsonb;
  end if;
  -- a password login made by self sign-up whose email is not proven is never linked by email (suite C1)
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email)) and not core.login_unproven(u.raw_app_meta_data);
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'placement') on conflict do nothing;
  insert into plc.role_grant (org_id, user_id, role, scope, granted_by) values (p_org, v_user, p_role, v_scope, auth.uid())
  on conflict (org_id, user_id, role) do update set scope = excluded.scope;
end $$;

create or replace function plc.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (plc.has_role(p_org, 'owner') or (plc.has_role(p_org, 'tpo_head') and p_role <> 'tpo_head')) then
    raise exception 'Only the account owner can remove a TPO head; TPO heads remove the other roles';
  end if;
  if p_role = 'tpo_head'
     and not exists (select 1 from plc.role_grant g where g.org_id = p_org and g.role = 'tpo_head' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user) then
    raise exception 'Keep at least one TPO head';
  end if;
  delete from plc.role_grant where org_id = p_org and user_id = p_user and role = p_role;
end $$;

create or replace function plc.list_roles(p_org uuid)
returns table (user_id uuid, email text, name text, role text, scope jsonb, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, '{}'::jsonb, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active' and plc.has_role(p_org, 'tpo_head')
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.scope, g.granted_at
    from plc.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and plc.has_role(p_org, 'tpo_head')
   order by 4, 3
$$;

-- Office people for a picker (owner, admins and every grant holder). Any office person may read it.
create or replace function plc.staff_people(p_org uuid) returns table (user_id uuid, email text, name text, roles text[])
language sql stable security definer set search_path = '' as $$
  select x.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, array_agg(distinct x.role)
    from (
      select g.user_id, g.role from plc.role_grant g where g.org_id = p_org
      union all select m.user_id, 'tpo_head' from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin')
    ) x join auth.users u on u.id = x.user_id
   where plc.has_role(p_org, 'viewer')
   group by x.user_id, u.email, u.raw_user_meta_data
$$;

-- ============================================================ 3. audit trail (append-only, monthly partitions)
create sequence if not exists plc.audit_event_id_seq;
create table if not exists plc.audit_event (
  id         bigint not null default nextval('plc.audit_event_id_seq'),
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
alter sequence plc.audit_event_id_seq owned by plc.audit_event.id;
create table if not exists plc.audit_event_default partition of plc.audit_event default;
create index if not exists plc_audit_org_at on plc.audit_event (org_id, at desc, id desc);
create index if not exists plc_audit_entity on plc.audit_event (org_id, entity, entity_id, at desc);

create or replace function plc.audit_ensure_partitions() returns void
language plpgsql security definer set search_path = '' as $$
declare m date; nm text;
begin
  for i in -1..14 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'audit_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('plc.' || nm) is null then
      perform set_config('plc.purge', 'on', true);
      execute format('create table plc.%I (like plc.audit_event including defaults including constraints)', nm);
      execute format('with moved as (delete from plc.audit_event_default where at >= %L and at < %L returning *) insert into plc.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table plc.audit_event attach partition plc.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('plc.purge', 'off', true);
    end if;
  end loop;
end $$;

create or replace function plc.audit_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and (current_setting('plc.purge', true) = 'on' or pg_trigger_depth() > 1) then return old; end if;
  raise exception 'The audit trail cannot be edited';
end $$;
drop trigger if exists audit_event_no_change on plc.audit_event;
create trigger audit_event_no_change before update or delete on plc.audit_event for each row execute function plc.audit_event_append_only();

select plc.audit_ensure_partitions();

create or replace function plc._ua_family(p text) returns text language sql immutable as $$
  select case when p is null or p = '' then null else
    (case when p ~* 'edg/' then 'Edge' when p ~* 'opr/|opera' then 'Opera' when p ~* 'samsungbrowser' then 'Samsung Internet'
          when p ~* 'chrome|crios' then 'Chrome' when p ~* 'firefox|fxios' then 'Firefox' when p ~* 'safari' then 'Safari'
          when p ~* 'node|undici|deno|bun' then 'Server' else 'Other browser' end)
    || ' on ' ||
    (case when p ~* 'android' then 'Android' when p ~* 'iphone|ipad|ios' then 'iPhone/iPad' when p ~* 'windows' then 'Windows'
          when p ~* 'mac os|macintosh' then 'Mac' when p ~* 'linux' then 'Linux' else 'unknown device' end) end
$$;

-- Credentials, codes, contact details, birth dates, ID numbers and free text never go into the trail. Marks and CGPA DO
-- (who changed a mark from what to what is the point of the trail); it is readable only by the owner and TPO heads.
create or replace function plc._mask(j jsonb) returns jsonb language sql immutable as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, case when k ~* '(password|secret|token|api_key|key_hash|_hash$|^code$|claim|credential_key|logo_data|^body$|^description$|^about$|^bio$|^answers$|^payload$|^reasons?$|^decision$|^comment$|^content$|^note$|^message$|^text_body$|^html_body$|^subject$|pan$|aadhaar|passport|id_number|^dob$|birth|address|^email$|^phone$|_email$|_phone$|^config$|^raw$|^data$)' then to_jsonb('•••'::text) else v end), '{}'::jsonb)
       from jsonb_each(j) e(k, v)) end
$$;

-- The one writer. Not callable by users (the public wrappers check the caller first).
create or replace function plc._log(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text, p_label text,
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
  insert into plc.audit_event (org_id, actor_id, actor_name, kind, action, entity, entity_id, label, old_data, new_data, diff, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, p_kind, p_action, p_entity, left(p_entity_id, 80), left(p_label, 160), p_old, p_new, p_diff, p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, plc._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

create or replace function plc.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_diff jsonb;
begin
  if current_setting('plc.quiet', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(plc._mask(jsonb_build_object(k, o -> k)) -> k, plc._mask(jsonb_build_object(k, n -> k)) -> k)) into v_diff
      from jsonb_object_keys(n) k where k not in ('updated_at') and (n -> k) is distinct from (o -> k);
    if v_diff is null then return null; end if;
  end if;
  perform plc._log((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id'),
    coalesce(r ->> 'full_name', r ->> 'name', r ->> 'title', r ->> 'roll_number', r ->> 'number', r ->> 'role', r ->> 'kind', r ->> 'status'),
    case when tg_op <> 'INSERT' then plc._mask(o) end, case when tg_op <> 'DELETE' then plc._mask(n) end, v_diff, null);
  return null;
end $$;

create or replace function plc.audit_attach(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists audit_change on %s', p_table);
  execute format('create trigger audit_change after insert or update or delete on %s for each row execute function plc.audit_change()', p_table);
end $$;

create or replace function plc.audit_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text default null,
                                           p_label text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('view', 'export', 'refused', 'approval') then raise exception 'Only views, exports, refusals and approvals are logged by hand'; end if;
  if not plc.has_role(p_org, 'viewer') then return; end if;
  if p_kind = 'view' and exists (select 1 from plc.audit_event a where a.org_id = p_org and a.actor_id = auth.uid() and a.kind = 'view'
      and a.entity = p_entity and a.entity_id is not distinct from left(p_entity_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  perform plc._log(p_org, p_kind, p_action, left(p_entity, 60), p_entity_id, p_label, null, null, null, p_detail);
end $$;

-- ============================================================ 4. access log (reveals, downloads, exports): office, students, recruiters
create table if not exists plc.access_event (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  actor_kind text not null default 'staff' check (actor_kind in ('staff', 'student', 'recruiter', 'platform', 'system')),
  action     text not null check (action in ('view', 'download', 'export', 'reveal_contact', 'reveal_marks', 'reveal_id', 'proof_view', 'search', 'print', 'break_glass', 'other')),
  entity     text not null,
  entity_id  text,
  label      text,
  reason     text check (reason is null or char_length(reason) <= 300),
  detail     jsonb,
  ip         inet,
  ua         text,
  country    text,
  device     text
);
create index if not exists plc_access_org_at on plc.access_event (org_id, at desc, id desc);
create index if not exists plc_access_entity on plc.access_event (org_id, entity, entity_id, at desc);

create or replace function plc.access_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The access log cannot be edited';
end $$;
drop trigger if exists access_event_no_change on plc.access_event;
create trigger access_event_no_change before update or delete on plc.access_event for each row execute function plc.access_event_append_only();

-- ref is 'entity:id' (for example 'student:123', 'resume_file:9'). A repeated view of the same thing by the same person within
-- 10 minutes is logged once. Logs for office people, the student themselves and recruiters of this organisation; ignores anyone else.
create or replace function plc.log_access(p_org uuid, p_kind text, p_ref text default null, p_label text default null,
                                          p_reason text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_actor uuid := auth.uid(); v_name text; v_key text; v_dev text; v_kind text;
        v_act text := case when p_kind in ('view', 'download', 'export', 'reveal_contact', 'reveal_marks', 'reveal_id', 'proof_view', 'search', 'print', 'break_glass') then p_kind else 'other' end;
        v_ent text := coalesce(nullif(split_part(coalesce(p_ref, ''), ':', 1), ''), 'record');
        v_id text := nullif(split_part(coalesce(p_ref, ''), ':', 2), '');
begin
  if v_actor is null or p_org is null then return; end if;
  v_kind := case when plc.has_role(p_org, 'viewer') then 'staff' when plc.my_recruiter(p_org) is not null then 'recruiter'
                 when plc.my_student(p_org) is not null then 'student' when plc.is_platform_owner() then 'platform' end;
  if v_kind is null then return; end if;
  if v_act in ('view', 'reveal_contact', 'reveal_marks', 'reveal_id') and exists (select 1 from plc.access_event a where a.org_id = p_org and a.actor_id = v_actor
      and a.action = v_act and a.entity = left(v_ent, 60) and a.entity_id is not distinct from left(v_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) into v_name from auth.users u where u.id = v_actor;
  v_key := h ->> 'x-campustwin-device';
  if v_key ~ '^[0-9a-f]{64}$' then
    select coalesce(d.name, 'Unnamed device') into v_dev from core.device d where d.user_id = v_actor and d.device_key_hash = v_key;
  end if;
  insert into plc.access_event (org_id, actor_id, actor_name, actor_kind, action, entity, entity_id, label, reason, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, v_kind, v_act, left(v_ent, 60), left(v_id, 80), left(p_label, 160), left(p_reason, 300), p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, plc._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

-- Service-role routes (public pages, token downloads, the open API): no person, org given.
create or replace function plc._access_system(p_org uuid, p_action text, p_entity text, p_entity_id text, p_label text, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from core.organisation o where o.id = p_org) then return; end if;
  insert into plc.access_event (org_id, actor_kind, action, entity, entity_id, label, detail)
  values (p_org, 'system', case when p_action in ('view', 'download', 'export', 'reveal_contact', 'reveal_marks', 'reveal_id', 'proof_view', 'search', 'print', 'break_glass') then p_action else 'other' end,
          left(p_entity, 60), left(p_entity_id, 80), left(p_label, 160), p_detail);
end $$;

-- ============================================================ 5. contract stubs (package E replaces both bodies)
-- Made only when missing, so running this file again never replaces E's real bodies.
do $s$
begin
  if to_regprocedure('plc.notify(uuid,uuid,text,text)') is null then
    execute $f$create function plc.notify(p_org uuid, p_user uuid, p_kind text, p_ref text default null) returns void
      language plpgsql security definer set search_path = '' as $b$ begin return; end $b$$f$;
  end if;
  if to_regprocedure('plc.notify_office(uuid,text,text)') is null then
    execute $f$create function plc.notify_office(p_org uuid, p_kind text, p_ref text default null) returns void
      language plpgsql security definer set search_path = '' as $b$ begin return; end $b$$f$;
  end if;
end $s$;

-- ============================================================ 6. read-only after the plan (write guard)
create or replace function plc.guard_writable() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> 'org_id')::uuid;
begin
  if pg_trigger_depth() > 1 or v_org is null or current_setting('plc.wok', true) = v_org::text then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if not plc.writable(v_org) then
    raise exception 'This organisation''s trial or plan has ended, so Eternity Placement is read-only. Ask the account owner to pay the open invoice.'
      using errcode = 'P0001';
  end if;
  perform set_config('plc.wok', v_org::text, true);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- Billing, sign-up, demo bookkeeping, logs, consent and notifications stay writable (payments, withdrawals and logs must always work).
create or replace function plc.attach_write_guard(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  if split_part(p_table::text, '.', 2) in ('billing_event', 'invoice', 'signup_intent', 'demo_site', 'audit_event', 'access_event', 'consent', 'consent_log',
                                            'notification', 'outbox', 'file_purge', 'claim_attempt', 'webhook_delivery', 'api_key_use')
     or p_table::text like 'plc.audit_event\_%' then return; end if;
  execute format('drop trigger if exists write_guard on %s', p_table);
  execute format('create trigger write_guard before insert or update or delete on %s for each row execute function plc.guard_writable()', p_table);
end $$;

-- every existing plc table with org_id (except the trail and the access log) gets both
do $a$
declare t record;
begin
  for t in select c.oid::regclass as r, c.relname from pg_class c
           where c.relnamespace = 'plc'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
             and c.relname not in ('audit_event', 'access_event') and c.relname not like 'audit_event\_%'
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) loop
    perform plc.audit_attach(t.r);
    perform plc.attach_write_guard(t.r);
  end loop;
end $a$;

-- A table cannot be forgotten: every NEW plc table with org_id gets the trail and the write guard.
create or replace function plc._autoattach() returns event_trigger
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  for o in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and schema_name = 'plc' loop
    if to_regclass(o.object_identity) is not null
       and (select not c.relispartition and c.relname not in ('audit_event', 'access_event') and c.relname not like 'audit_event\_%' from pg_class c where c.oid = o.objid)
       and exists (select 1 from pg_attribute a where a.attrelid = o.objid and a.attname = 'org_id' and not a.attisdropped) then
      perform plc.audit_attach(o.objid::regclass);
      perform plc.attach_write_guard(o.objid::regclass);
    end if;
  end loop;
end $$;
do $e$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'plc_autoattach') then
    create event trigger plc_autoattach on ddl_command_end when tag in ('CREATE TABLE') execute function plc._autoattach();
  end if;
exception when others then
  raise notice 'event trigger not created (%): builders must call plc.audit_attach / plc.attach_write_guard themselves', sqlerrm;
end $e$;

select plc.audit_attach('plc.settings'), plc.attach_write_guard('plc.settings');
select plc.audit_attach('plc.role_grant'), plc.attach_write_guard('plc.role_grant');

-- ============================================================ 7. settings writes (TPO head), set-up
create or replace function plc.save_settings(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_campuses text[]; v_depts text[];
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only a TPO head can change the settings'; end if;
  if jsonb_typeof(p) <> 'object' then raise exception 'Nothing to save'; end if;
  select coalesce(array_agg(distinct btrim(x)) filter (where btrim(x) <> ''), '{}') into v_campuses from jsonb_array_elements_text(coalesce(p -> 'campuses', '[]')) x;
  select coalesce(array_agg(distinct btrim(x)) filter (where btrim(x) <> ''), '{}') into v_depts from jsonb_array_elements_text(coalesce(p -> 'departments', '[]')) x;
  if exists (select 1 from unnest(v_campuses || v_depts) x where char_length(x) > 120) then raise exception 'A campus or department name is too long'; end if;
  insert into plc.settings (org_id, display_name, brand_name, colour, org_kind, campuses, departments, contact_email, phone, address, website)
  values (p_org, nullif(btrim(p ->> 'display_name'), ''), nullif(btrim(p ->> 'brand_name'), ''), coalesce(nullif(p ->> 'colour', ''), '#1f2937'),
          coalesce(nullif(p ->> 'org_kind', ''), 'college'), v_campuses, v_depts, nullif(lower(btrim(p ->> 'contact_email')), ''),
          nullif(btrim(p ->> 'phone'), ''), nullif(btrim(p ->> 'address'), ''), nullif(btrim(p ->> 'website'), ''))
  on conflict (org_id) do update set display_name = excluded.display_name, brand_name = excluded.brand_name, colour = excluded.colour,
    org_kind = excluded.org_kind, campuses = excluded.campuses, departments = excluded.departments, contact_email = excluded.contact_email,
    phone = excluded.phone, address = excluded.address, website = excluded.website;
end $$;

create or replace function plc.set_logo(p_org uuid, p_logo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not plc.has_role(p_org, 'tpo_head') then raise exception 'Only a TPO head can change the logo'; end if;
  update plc.settings set logo_data = nullif(p_logo, '') where org_id = p_org;
end $$;

-- ============================================================ 8. row security and grants
alter table plc.settings enable row level security;
alter table plc.role_grant enable row level security;
alter table plc.audit_event enable row level security;
alter table plc.access_event enable row level security;

drop policy if exists settings_read on plc.settings;
create policy settings_read on plc.settings for select to authenticated using (org_id in (select plc.my_orgs()));
drop policy if exists role_grant_read on plc.role_grant;
create policy role_grant_read on plc.role_grant for select to authenticated
  using ((user_id = auth.uid() and not app.second_step_pending()) or plc.has_role(org_id, 'tpo_head'));
drop policy if exists audit_read on plc.audit_event;
create policy audit_read on plc.audit_event for select to authenticated using (plc.has_role(org_id, 'tpo_head'));
drop policy if exists access_read on plc.access_event;
create policy access_read on plc.access_event for select to authenticated using (plc.has_role(org_id, 'tpo_head'));

revoke all on plc.settings, plc.role_grant, plc.audit_event, plc.access_event from public, anon, authenticated;
grant select on plc.settings, plc.role_grant, plc.audit_event, plc.access_event to authenticated;
grant all on plc.settings, plc.role_grant, plc.audit_event, plc.access_event to service_role;
grant usage, select on all sequences in schema plc to authenticated, service_role;

-- internal: never callable by people
revoke execute on function plc._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb), plc._mask(jsonb), plc._ua_family(text),
  plc.audit_change(), plc._autoattach(), plc.audit_event_append_only(), plc.access_event_append_only(), plc.audit_ensure_partitions(),
  plc.audit_attach(regclass), plc.attach_write_guard(regclass), plc.guard_writable(), plc._access_system(uuid, text, text, text, text, jsonb),
  plc.notify(uuid, uuid, text, text), plc.notify_office(uuid, text, text), plc._sub(uuid), plc.settings_touch() from public, anon, authenticated;
grant execute on function plc.audit_ensure_partitions(), plc._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb),
  plc._access_system(uuid, text, text, text, text, jsonb), plc.notify(uuid, uuid, text, text), plc.notify_office(uuid, text, text) to service_role;
-- callable by signed-in people (each checks the caller; row policies call the helpers)
revoke execute on function plc.today(), plc.is_platform_owner(), plc.subscribed(uuid), plc.writable(uuid), plc.has_role(uuid, text), plc.role(uuid),
  plc.my_roles(uuid), plc.my_student(uuid), plc.my_recruiter(uuid), plc.can_view_student(uuid, bigint), plc.my_orgs(), plc.my_org_list(),
  plc.my_context(uuid), plc.grant_role(uuid, text, text, jsonb), plc.revoke_role(uuid, uuid, text), plc.list_roles(uuid), plc.staff_people(uuid),
  plc.audit_event(uuid, text, text, text, text, text, jsonb), plc.log_access(uuid, text, text, text, text, jsonb),
  plc.save_settings(uuid, jsonb), plc.set_logo(uuid, text) from public, anon;
grant execute on function plc.today(), plc.is_platform_owner(), plc.subscribed(uuid), plc.writable(uuid), plc.has_role(uuid, text), plc.role(uuid),
  plc.my_roles(uuid), plc.my_student(uuid), plc.my_recruiter(uuid), plc.can_view_student(uuid, bigint), plc.my_orgs(), plc.my_org_list(),
  plc.my_context(uuid), plc.grant_role(uuid, text, text, jsonb), plc.revoke_role(uuid, uuid, text), plc.list_roles(uuid), plc.staff_people(uuid),
  plc.audit_event(uuid, text, text, text, text, text, jsonb), plc.log_access(uuid, text, text, text, text, jsonb),
  plc.save_settings(uuid, jsonb), plc.set_logo(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
