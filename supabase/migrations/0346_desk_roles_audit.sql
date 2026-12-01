-- Eternity Desk foundation (0346): roles, the audit trail, the access log, and the contract stubs other packages build on.
-- Idempotent. Needs 0058 and 0293/0293b/0293c (the second-step gate stays in front of every role function).
--
-- 1. ROLES. desk.role_grant: several roles per person per organisation. Only the organisation's support staff have roles;
--    requesters (students, parents, staff, outsiders) are never Desk users.
--      owner               account owner (core.membership owner): implicit, not stored
--      desk_admin          configures types, forms, SLA, templates, committees; gives the other roles (also: membership admin, old desk.team admin)
--      team_lead           queue of their teams, reassign, escalation inbox
--      agent               works tickets (also: old desk.team agent)
--      committee_member    statutory committee member (package D adds their policies)
--      ombudsperson        appealed cases only (package D)
--      viewer              reads reports and non-confidential tickets, no replies
--    desk.has_role(org, role): desk_admin implies team_lead implies agent; viewer = any role at all.
--    desk.role(org) keeps returning 'admin' | 'agent' | null exactly (0293 person_access and the second-step gate depend on it):
--      admin = platform owner, membership owner/admin, desk_admin grant, old desk.team admin; agent = every other grant or team row.
--    desk.can_work(org): may create and update ordinary tickets (platform owner, desk_admin, team_lead, agent; not viewer).
-- 2. AUDIT TRAIL. desk.audit_event (append-only, monthly partitions): every insert/update/delete on every desk table, old and new
--    row, who, when, IP, browser, device. Attached by trigger; a DDL event trigger attaches it (and the read-only write guard from
--    0347) to every NEW desk table with org_id, so a table cannot be forgotten. Text and personal fields are masked in the trail
--    (so a confidential case never leaks through it). desk.audit_event(...) (function) logs a view or export by hand.
--    Bulk set-based functions may set_config('desk.quiet','on',true) and write ONE summary row with desk.audit_event().
-- 3. ACCESS LOG. desk.access_event (append-only): reads of confidential tickets, attachment downloads, exports, break-glass.
--    desk.access_event(...) (function) writes one; platform-owner reads are always logged. Visible to owner and desk_admin.
-- 4. STUBS other packages fill: desk.can_see_ticket (replaced by D), desk.notify (filled by C).
begin;

-- ============================================================ 1. roles
create table if not exists desk.role_grant (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('desk_admin', 'team_lead', 'agent', 'committee_member', 'ombudsperson', 'viewer')),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index if not exists desk_role_grant_user on desk.role_grant (user_id);

-- people already in the old desk.team keep their access as grants
insert into desk.role_grant (org_id, user_id, role)
select t.org_id, t.user_id, case t.role when 'admin' then 'desk_admin' else 'agent' end from desk.team t
on conflict do nothing;

create or replace function desk.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function desk.is_platform_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_owner po join auth.users u on lower(u.email) = lower(po.email) where u.id = auth.uid())
$$;

create or replace function desk.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and desk.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'desk_admin' then
         exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'desk_admin')
      or exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'admin')
    when 'team_lead' then desk.has_role(p_org, 'desk_admin')
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'team_lead')
    when 'agent' then desk.has_role(p_org, 'team_lead')
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'agent')
      or exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'agent')
    when 'committee_member' then
         exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'committee_member')
    when 'ombudsperson' then
         exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'ombudsperson')
    when 'viewer' then
         desk.has_role(p_org, 'desk_admin')
      or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
      or exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = auth.uid())
    else false end
$$;

-- admin / agent / null, same contract as 0058 + 0293b (second-step gate first).
create or replace function desk.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not desk.subscribed(p_org) then null
    when desk.is_platform_owner() then 'admin'
    else (
      with r as (
        select 'desk_admin'::text x from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')
        union all select g.role from desk.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
        union all select case t.role when 'admin' then 'desk_admin' else 'agent' end from desk.team t where t.org_id = p_org and t.user_id = auth.uid())
      select case when exists (select 1 from r where x = 'desk_admin') then 'admin'
                  when exists (select 1 from r) then 'agent' end)
  end
$$;

-- may create and update ordinary tickets and replies (viewers, committee members and ombudspersons use package D's own policies)
create or replace function desk.can_work(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk.role(p_org) is not null and (desk.is_platform_owner() or desk.has_role(p_org, 'agent'))
$$;

create or replace function desk.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o.id from core.organisation o where o.status = 'active' and (desk.role(o.id) is not null or desk.has_role(o.id, 'viewer'))
$$;

-- All the person's roles in one call (for the shell).
create or replace function desk.my_roles(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r), '{}') from unnest(array['owner', 'desk_admin', 'team_lead', 'agent', 'committee_member', 'ombudsperson', 'viewer']) r
  where desk.has_role(p_org, r)
$$;

-- People who can be assigned tickets in an organisation (for the agent picker). Same columns as 0058.
create or replace function desk.agents(p_org uuid)
returns table (user_id uuid, email text, role text)
language sql stable security definer set search_path = '' as $$
  select x.user_id, u.email::text, case when bool_or(x.adm) then 'admin' else 'agent' end
    from (
      select g.user_id, g.role = 'desk_admin' as adm from desk.role_grant g where g.org_id = p_org and g.role in ('desk_admin', 'team_lead', 'agent')
      union all select t.user_id, t.role = 'admin' from desk.team t where t.org_id = p_org
      union all select m.user_id, true from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin')
    ) x join auth.users u on u.id = x.user_id
   where desk.role(p_org) is not null
   group by x.user_id, u.email
$$;

alter table desk.role_grant enable row level security;
drop policy if exists role_grant_read on desk.role_grant;
create policy role_grant_read on desk.role_grant for select to authenticated
  using (user_id = auth.uid() or desk.has_role(org_id, 'desk_admin') or desk.has_role(org_id, 'owner'));

-- Give and take away. Only the owner makes a desk admin; desk admins give the others. Never the last admin.
create or replace function desk.grant_role(p_org uuid, p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid;
begin
  if p_role not in ('desk_admin', 'team_lead', 'agent', 'committee_member', 'ombudsperson', 'viewer') then raise exception 'Unknown role'; end if;
  if not (desk.has_role(p_org, 'owner') or (desk.has_role(p_org, 'desk_admin') and p_role <> 'desk_admin')) then
    raise exception 'Only the account owner can make a desk admin; desk admins give the other roles';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'desk') on conflict do nothing;
  insert into desk.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
end $$;

create or replace function desk.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (desk.has_role(p_org, 'owner') or (desk.has_role(p_org, 'desk_admin') and p_role <> 'desk_admin')) then
    raise exception 'Only the account owner can remove a desk admin; desk admins remove the other roles';
  end if;
  if p_role = 'desk_admin'
     and not exists (select 1 from desk.role_grant g where g.org_id = p_org and g.role = 'desk_admin' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user) then
    raise exception 'Keep at least one desk admin';
  end if;
  delete from desk.role_grant where org_id = p_org and user_id = p_user and role = p_role;
  -- the old team row is the same role under its old name
  delete from desk.team where org_id = p_org and user_id = p_user and role = case p_role when 'desk_admin' then 'admin' when 'agent' then 'agent' else '-' end;
end $$;

create or replace function desk.list_roles(p_org uuid)
returns table (user_id uuid, email text, name text, role text, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active' and (desk.has_role(p_org, 'desk_admin') or desk.has_role(p_org, 'owner'))
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.granted_at
    from desk.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and (desk.has_role(p_org, 'desk_admin') or desk.has_role(p_org, 'owner'))
   order by 4, 3
$$;

-- 0293 person_access and the shared sign-in lookup learn about role_grant (live definitions patched in place).
do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('core.app_person_access(text,uuid,uuid,text)'::regprocedure);
  if d not like '%desk.role_grant%' then
    d2 := replace(d, 'v_in := exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = p_target);',
                     'v_in := exists (select 1 from desk.team t where t.org_id = p_org and t.user_id = p_target) or exists (select 1 from desk.role_grant g where g.org_id = p_org and g.user_id = p_target);');
    d2 := replace(d2, 'or exists (select 1 from desk.team t where t.user_id = p_target and t.org_id <> p_org)',
                      'or exists (select 1 from desk.team t where t.user_id = p_target and t.org_id <> p_org) or exists (select 1 from desk.role_grant g where g.user_id = p_target and g.org_id <> p_org)');
    if d2 = d or d2 not like '%desk.role_grant%' then raise exception 'person_access patch did not apply'; end if;
    execute d2;
  end if;
  d := pg_get_functiondef('core.login_for_email(text)'::regprocedure);
  if d not like '%desk.role_grant%' then
    d2 := replace(d, 'or exists (select 1 from desk.team t where t.user_id = u.id)',
                     'or exists (select 1 from desk.team t where t.user_id = u.id) or exists (select 1 from desk.role_grant g where g.user_id = u.id)');
    if d2 = d then raise exception 'login_for_email patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

-- viewers (and other non-working roles) cannot create or change ordinary tickets and replies
drop policy if exists ticket_write on desk.ticket;
create policy ticket_write on desk.ticket for insert to authenticated with check (desk.can_work(org_id));
drop policy if exists ticket_update on desk.ticket;
create policy ticket_update on desk.ticket for update to authenticated using (desk.can_work(org_id)) with check (desk.can_work(org_id));
drop policy if exists message_write on desk.message;
create policy message_write on desk.message for insert to authenticated
  with check (desk.can_work(org_id) and author_kind = 'agent' and author_user_id = auth.uid());

-- ============================================================ 1b. branding columns and the shell's one-call context
alter table desk.settings add column if not exists brand_name text check (brand_name is null or char_length(btrim(brand_name)) between 1 and 120);
alter table desk.settings add column if not exists logo_data text check (logo_data is null or (char_length(logo_data) <= 300000 and logo_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));
alter table desk.settings add column if not exists logo_version integer not null default 0;
alter table desk.settings add column if not exists colour text not null default '#1f2937' check (colour ~ '^#[0-9a-fA-F]{6}$');
alter table desk.settings add column if not exists org_kind text check (org_kind is null or org_kind in ('school', 'college', 'university', 'business', 'trust', 'other'));

create or replace function desk.settings_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.logo_data is distinct from old.logo_data then new.logo_version := old.logo_version + 1; end if;
  return new;
end $$;
drop trigger if exists settings_touch on desk.settings;
create trigger settings_touch before update on desk.settings for each row execute function desk.settings_touch();

drop policy if exists settings_write on desk.settings;
create policy settings_write on desk.settings for update to authenticated
  using (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'))
  with check (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'));

create or replace function desk._sub(p_org uuid) returns core.subscription
language sql stable security definer set search_path = '' as $$
  select s from core.subscription s
  where s.org_id = p_org and s.product_code = 'desk' and s.status in ('trial', 'active', 'past_due', 'paused')
  limit 1
$$;

-- Writable while on trial, or within 7 days after a paid period. Billing closes everything else (guard attached in 0347).
create or replace function desk.writable(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription;
begin
  s := desk._sub(p_org);
  if s.id is null then return true; end if;
  if s.status = 'paused' then return false; end if;
  if s.status = 'trial' and (s.trial_ends_at is null or s.trial_ends_at > now()) then return true; end if;
  if s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then return true; end if;
  return false;
end $$;

create or replace function desk.my_context(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s desk.settings; sb core.subscription; v_pl core.plan;
begin
  if p_org not in (select desk.my_orgs()) then return null; end if;
  select * into s from desk.settings where org_id = p_org;
  sb := desk._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  return jsonb_build_object(
    'role', desk.role(p_org), 'roles', to_jsonb(desk.my_roles(p_org)), 'set_up', s.org_id is not null, 'public_code', s.public_code,
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.display_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0)),
    'billing', jsonb_build_object('status', sb.status, 'writable', desk.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', desk.is_platform_owner()));
end $$;

create or replace function desk.my_org_list() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, s.display_name, o.name)::text
  from desk.my_orgs() m(id) join core.organisation o on o.id = m.id left join desk.settings s on s.org_id = o.id
  order by 2
$$;

-- ============================================================ 2. audit trail
create sequence if not exists desk.audit_event_id_seq;
create table if not exists desk.audit_event (
  id         bigint not null default nextval('desk.audit_event_id_seq'),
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
  diff       jsonb,                   -- {field: [old, new]}
  detail     jsonb,
  ip         inet,
  ua         text,
  country    text,
  device     text,
  primary key (id, at)
) partition by range (at);
alter sequence desk.audit_event_id_seq owned by desk.audit_event.id;
create table if not exists desk.audit_event_default partition of desk.audit_event default;
create index if not exists desk_audit_org_at on desk.audit_event (org_id, at desc, id desc);
create index if not exists desk_audit_entity on desk.audit_event (org_id, entity, entity_id, at desc);
create index if not exists desk_audit_actor on desk.audit_event (org_id, actor_id, at desc);

create or replace function desk.audit_ensure_partitions() returns void
language plpgsql security definer set search_path = '' as $$
declare m date; nm text;
begin
  for i in -1..14 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'audit_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('desk.' || nm) is null then
      perform set_config('desk.purge', 'on', true);
      execute format('create table desk.%I (like desk.audit_event including defaults including constraints)', nm);
      execute format('with moved as (delete from desk.audit_event_default where at >= %L and at < %L returning *) insert into desk.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table desk.audit_event attach partition desk.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('desk.purge', 'off', true);
    end if;
  end loop;
end $$;
select desk.audit_ensure_partitions();

-- Nobody edits or deletes; rows go only with their organisation (a cascade) or the retention job.
create or replace function desk.audit_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and (current_setting('desk.purge', true) = 'on' or pg_trigger_depth() > 1) then return old; end if;
  raise exception 'The audit trail cannot be edited';
end $$;
drop trigger if exists audit_event_no_change on desk.audit_event;
create trigger audit_event_no_change before update or delete on desk.audit_event
  for each row execute function desk.audit_event_append_only();

create or replace function desk._ua_family(p text) returns text language sql immutable as $$
  select case when p is null or p = '' then null else
    (case when p ~* 'edg/' then 'Edge' when p ~* 'opr/|opera' then 'Opera' when p ~* 'samsungbrowser' then 'Samsung Internet'
          when p ~* 'chrome|crios' then 'Chrome' when p ~* 'firefox|fxios' then 'Firefox' when p ~* 'safari' then 'Safari'
          when p ~* 'node|undici|deno|bun' then 'Server' else 'Other browser' end)
    || ' on ' ||
    (case when p ~* 'android' then 'Android' when p ~* 'iphone|ipad|ios' then 'iPhone/iPad' when p ~* 'windows' then 'Windows'
          when p ~* 'mac os|macintosh' then 'Mac' when p ~* 'linux' then 'Linux' else 'unknown device' end) end
$$;

-- Credentials and case text are never copied into the trail: a confidential case cannot leak through it.
create or replace function desk._mask(j jsonb) returns jsonb language sql immutable as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, case when k ~* '(password|secret|token|api_key|key_hash|credential|logo_data|^body$|^description$|^answers$|^payload$|^reasons?$|^decision$|^comment$|^content$|^note$|^text_body$|^html_body$|^subject$|^requester_name$|^author_name$|requester_email|requester_phone|^email$|^phone$)' then to_jsonb('•••'::text) else v end), '{}'::jsonb)
       from jsonb_each(j) e(k, v)) end
$$;

-- The one writer. Not callable by users (the public wrapper desk.audit_event(...) checks the caller first).
create or replace function desk._log(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text, p_label text,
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
  insert into desk.audit_event (org_id, actor_id, actor_name, kind, action, entity, entity_id, label, old_data, new_data, diff, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, p_kind, p_action, p_entity, left(p_entity_id, 80), left(p_label, 160), p_old, p_new, p_diff, p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, desk._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

-- Row trigger: old and new row (masked), only the fields that changed in the diff.
create or replace function desk.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_diff jsonb; v_id text;
begin
  if current_setting('desk.quiet', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(desk._mask(jsonb_build_object(k, o -> k)) -> k, desk._mask(jsonb_build_object(k, n -> k)) -> k)) into v_diff
      from jsonb_object_keys(n) k where k not in ('updated_at') and (n -> k) is distinct from (o -> k);
    if v_diff is null then return null; end if;
  end if;
  v_id := coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id');
  perform desk._log((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, v_id,
    coalesce(r ->> 'name', r ->> 'ref', r ->> 'number', r ->> 'code', r ->> 'role', r ->> 'kind'),
    case when tg_op <> 'INSERT' then desk._mask(o) end, case when tg_op <> 'DELETE' then desk._mask(n) end, v_diff, null);
  return null;
end $$;

-- Attach the trail to a table with an org_id column. (Done automatically for new tables by the event trigger below.)
create or replace function desk.audit_attach(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists audit_change on %s', p_table);
  execute format('create trigger audit_change after insert or update or delete on %s for each row execute function desk.audit_change()', p_table);
end $$;

-- Public logger for views and exports (not for changes: triggers do that).
create or replace function desk.audit_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text default null,
                                            p_label text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('view', 'export', 'refused', 'approval') then raise exception 'Only views, exports, refusals and approvals are logged by hand'; end if;
  if not desk.has_role(p_org, 'viewer') then return; end if;
  if p_kind = 'view' and exists (select 1 from desk.audit_event a where a.org_id = p_org and a.actor_id = auth.uid() and a.kind = 'view'
      and a.entity = p_entity and a.entity_id is not distinct from left(p_entity_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  perform desk._log(p_org, p_kind, p_action, left(p_entity, 60), p_entity_id, p_label, null, null, null, p_detail);
end $$;

-- every existing desk table (except the trail itself, the counter, and partitions)
do $a$
declare t record;
begin
  for t in select c.oid::regclass as r, c.relname from pg_class c
           where c.relnamespace = 'desk'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
             and c.relname not in ('audit_event', 'series', 'access_event') and c.relname not like 'audit_event\_%'
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) loop
    perform desk.audit_attach(t.r);
  end loop;
end $a$;

-- ============================================================ 3. access log
create table if not exists desk.access_event (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  actor_kind text not null default 'staff' check (actor_kind in ('staff', 'platform', 'system')),
  action     text not null check (action in ('view', 'download', 'export', 'break_glass', 'add_case_member', 'search', 'print')),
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
create index if not exists desk_access_org_at on desk.access_event (org_id, at desc, id desc);
create index if not exists desk_access_entity on desk.access_event (org_id, entity, entity_id, at desc);

create or replace function desk.access_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The access log cannot be edited';
end $$;
drop trigger if exists access_event_no_change on desk.access_event;
create trigger access_event_no_change before update or delete on desk.access_event
  for each row execute function desk.access_event_append_only();

-- Log one access. Callable by any signed-in person with a role in the organisation (or the platform owner, always logged as such).
-- A repeated view of the same thing by the same person within 10 minutes is logged once.
create or replace function desk.access_event(p_org uuid, p_action text, p_entity text, p_entity_id text default null,
                                             p_label text default null, p_reason text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_actor uuid := auth.uid(); v_name text; v_key text; v_dev text; v_plat boolean := desk.is_platform_owner();
begin
  if v_actor is null or not (v_plat or desk.has_role(p_org, 'viewer')) then return; end if;
  if p_action = 'view' and exists (select 1 from desk.access_event a where a.org_id = p_org and a.actor_id = v_actor and a.action = 'view'
      and a.entity = p_entity and a.entity_id is not distinct from left(p_entity_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) into v_name from auth.users u where u.id = v_actor;
  v_key := h ->> 'x-campustwin-device';
  if v_key ~ '^[0-9a-f]{64}$' then
    select coalesce(d.name, 'Unnamed device') into v_dev from core.device d where d.user_id = v_actor and d.device_key_hash = v_key;
  end if;
  insert into desk.access_event (org_id, actor_id, actor_name, actor_kind, action, entity, entity_id, label, reason, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, case when v_plat and not desk.has_role(p_org, 'viewer') then 'platform' else 'staff' end, p_action, left(p_entity, 60),
          left(p_entity_id, 80), left(p_label, 160), left(p_reason, 300), p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, desk._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

-- Server-side logger for routes that run with the service role (token downloads, public exports): no person, org given.
create or replace function desk._access_system(p_org uuid, p_action text, p_entity text, p_entity_id text, p_label text, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from core.organisation o where o.id = p_org) then return; end if;
  insert into desk.access_event (org_id, actor_kind, action, entity, entity_id, label, detail)
  values (p_org, 'system', p_action, left(p_entity, 60), left(p_entity_id, 80), left(p_label, 160), p_detail);
end $$;

-- ============================================================ 4. contract stubs
-- Package D REPLACES this (confidential tickets visible only to named case members). Until then: ordinary tickets are visible
-- to anyone with a desk role in the organisation, confidential ones to nobody.
create or replace function desk.can_see_ticket(p_org uuid, p_confidential boolean, p_team bigint, p_assignee uuid, p_ticket bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select desk.role(p_org) is not null and not coalesce(p_confidential, false)
$$;

-- Package C fills this in (in-app bell). Called from definer functions and triggers, never by users.
create or replace function desk.notify(p_org uuid, p_user uuid, p_ticket bigint, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  return;
end $$;

-- ============================================================ 5. a table cannot be forgotten: new desk tables get the trail
create or replace function desk._autoattach() returns event_trigger
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  for o in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and schema_name = 'desk' loop
    if to_regclass(o.object_identity) is not null
       and (select not c.relispartition and c.relname not in ('audit_event', 'series', 'access_event') and c.relname not like 'audit_event\_%' from pg_class c where c.oid = o.objid)
       and exists (select 1 from pg_attribute a where a.attrelid = o.objid and a.attname = 'org_id' and not a.attisdropped) then
      perform desk.audit_attach(o.objid::regclass);
      if to_regprocedure('desk.attach_write_guard(regclass)') is not null then perform desk.attach_write_guard(o.objid::regclass); end if;
    end if;
  end loop;
end $$;
do $e$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'desk_autoattach') then
    create event trigger desk_autoattach on ddl_command_end when tag in ('CREATE TABLE') execute function desk._autoattach();
  end if;
exception when others then
  raise notice 'event trigger not created (%): builders must call desk.audit_attach / desk.attach_write_guard themselves', sqlerrm;
end $e$;

-- ============================================================ 6. row security and grants
alter table desk.audit_event enable row level security;
alter table desk.access_event enable row level security;

drop policy if exists audit_read on desk.audit_event;
create policy audit_read on desk.audit_event for select to authenticated
  using (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'));
drop policy if exists access_read on desk.access_event;
create policy access_read on desk.access_event for select to authenticated
  using (desk.has_role(org_id, 'owner') or desk.has_role(org_id, 'desk_admin'));

revoke all on desk.audit_event, desk.access_event, desk.role_grant from anon, authenticated;
grant select on desk.audit_event, desk.access_event, desk.role_grant to authenticated;
grant all on desk.audit_event, desk.access_event, desk.role_grant to service_role;
grant usage, select on all sequences in schema desk to authenticated, service_role;

revoke execute on function desk._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb), desk._mask(jsonb), desk._ua_family(text),
  desk.audit_change(), desk._autoattach(), desk.audit_event_append_only(), desk.access_event_append_only(), desk.audit_ensure_partitions(),
  desk.audit_attach(regclass), desk._access_system(uuid, text, text, text, text, jsonb), desk.notify(uuid, uuid, bigint, text),
  desk._sub(uuid), desk.settings_touch() from public, anon, authenticated;
grant execute on function desk.audit_ensure_partitions(), desk._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb),
  desk._access_system(uuid, text, text, text, text, jsonb), desk.notify(uuid, uuid, bigint, text) to service_role;
revoke execute on function desk.has_role(uuid, text), desk.my_roles(uuid), desk.today(), desk.grant_role(uuid, text, text), desk.revoke_role(uuid, uuid, text),
  desk.list_roles(uuid), desk.audit_event(uuid, text, text, text, text, text, jsonb), desk.access_event(uuid, text, text, text, text, text, jsonb),
  desk.my_orgs(), desk.role(uuid), desk.can_work(uuid), desk.is_platform_owner(), desk.can_see_ticket(uuid, boolean, bigint, uuid, bigint),
  desk.writable(uuid), desk.my_context(uuid), desk.my_org_list(), desk.agents(uuid) from public, anon;
grant execute on function desk.has_role(uuid, text), desk.my_roles(uuid), desk.today(), desk.grant_role(uuid, text, text), desk.revoke_role(uuid, uuid, text),
  desk.list_roles(uuid), desk.audit_event(uuid, text, text, text, text, text, jsonb), desk.access_event(uuid, text, text, text, text, text, jsonb),
  desk.my_orgs(), desk.role(uuid), desk.can_work(uuid), desk.is_platform_owner(), desk.can_see_ticket(uuid, boolean, bigint, uuid, bigint),
  desk.writable(uuid), desk.my_context(uuid), desk.my_org_list(), desk.agents(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
