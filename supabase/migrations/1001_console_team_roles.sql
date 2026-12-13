-- =============================================================================
-- 1001 Console team and roles (our company console, not institutions). Owner decision, 13 Dec 2026.
-- Notes and comparison: eternity-plans/console-team-roles.md
--
-- Schema "console", which the API does not expose. Row security is on with no policy, so only the console server (service
-- role) can reach it, and only through the core.console_* functions below. Each function checks the person (p_email, taken
-- from the verified session by the server) against the permission matrix.
--   console.role / role_perm   8 fixed roles and what each may do. This is the ONE place the matrix lives: the screens ask
--                              core.console_whoami for the signed-in person's permissions, and the database checks use console._has.
--   console.member / member_role  the team: email, name, status (active / removed), break-glass owner, personal discount
--                              limit, regions, and the support_officer row of the person (CSM, Sales and Onboarding own leads
--                              and assignments through it, as in 0265 / 1000).
--   console.invite             invite by email: pending, expires after 7 days, accepted by signing in with that email.
--   console.setting            allowed company email domains (set by an Owner; empty = any domain, with a warning).
--   console.activity           every console action: who, what, target, when, IP and device.
-- Kept in step: platform_owner = the active Owners (other products use it), support_officer = the active CSM / Sales /
-- Onboarding people. A row added straight into either table (old scripts, tests) becomes a member with role Owner or CSM.
-- Existing people: every platform_owner becomes an Owner (labelled break-glass) and every support officer a CSM. Nobody
-- loses access.
-- Self-test: scripts/test-1001.sql. Idempotent.
-- =============================================================================
begin;

create schema if not exists console;
revoke all on schema console from public, anon, authenticated;
grant usage on schema console to service_role;

create table if not exists console.role (
  code  text primary key,
  label text not null,
  sort  integer not null,
  about text not null
);
insert into console.role (code, label, sort, about) values
  ('owner', 'Owner', 10, 'Everything, including the rate card, discount approvals, Owners and allowed email domains.'),
  ('admin', 'Admin', 20, 'Runs the console: institutions, accounts, tickets, closures, all leads, the team (except Owners), the activity log.'),
  ('sales', 'Sales', 30, 'Their own leads and quotes, up to their own discount limit.'),
  ('csm', 'Customer success', 40, 'The institutions assigned to them (every view logged, changes with the institution''s permission), their tickets and their leads.'),
  ('onboarding', 'Onboarding', 50, 'Sets up the new institutions assigned to them: read and set-up changes, no billing.'),
  ('billing', 'Billing', 60, 'Plans, accounts and plan requests. No institution data.'),
  ('support', 'Support', 70, 'Every institution''s tickets and the institution list (names and status only).'),
  ('readonly', 'Read-only', 80, 'Looks at the dashboard, institution list, plans, product links and health. No customer personal data, no changes.')
on conflict (code) do update set label = excluded.label, sort = excluded.sort, about = excluded.about;

create table if not exists console.role_perm (
  role text not null references console.role(code) on delete cascade,
  perm text not null,
  primary key (role, perm)
);
-- the matrix (see the permission list in core.console_perm_list below)
delete from console.role_perm;
insert into console.role_perm (role, perm)
select r, p from (values
  ('owner', array['dashboard','inst.list','inst.all','inst.manage','billing.view','billing.manage','accounts','links.view','links.manage',
                  'tickets.all','closures','health','sales.all','sales.card','sales.approve','sales.audit','team.view','team.manage','team.owners',
                  'activity','settings']),
  ('admin', array['dashboard','inst.list','inst.all','inst.manage','billing.view','billing.manage','accounts','links.view','links.manage',
                  'tickets.all','closures','health','sales.all','sales.audit','team.view','team.manage','activity']),
  ('sales', array['dashboard','sales.own']),
  ('csm', array['dashboard','inst.list','inst.assigned','tickets.assigned','sales.own']),
  ('onboarding', array['dashboard','inst.list','inst.assigned','inst.setup','tickets.assigned','links.view','health']),
  ('billing', array['dashboard','billing.view','billing.manage','accounts']),
  ('support', array['dashboard','inst.list','tickets.all','health']),
  ('readonly', array['dashboard','inst.list','billing.view','links.view','health'])
) m(r, ps), unnest(m.ps) p;

create table if not exists console.member (
  id             bigint generated always as identity primary key,
  email          text not null unique check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name      text not null check (char_length(btrim(full_name)) between 1 and 120),
  status         text not null default 'active' check (status in ('active', 'removed')),
  break_glass    boolean not null default false,       -- an owner's personal account kept for emergencies (from before the team)
  discount_limit numeric(5, 2) check (discount_limit is null or discount_limit between 0 and 100),   -- null = the rate card's default
  regions        text[] not null default '{}',
  officer_id     bigint references public.support_officer(id) on delete set null,
  added_by       text not null default 'system',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  removed_at     timestamptz,
  removed_by     text,
  removed_note   text,
  handed_to      bigint references console.member(id) on delete set null,
  last_seen_at   timestamptz
);
create table if not exists console.member_role (
  member_id bigint not null references console.member(id) on delete cascade,
  role      text not null references console.role(code),
  primary key (member_id, role)
);
create table if not exists console.invite (
  id             bigint generated always as identity primary key,
  email          text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  full_name      text not null check (char_length(btrim(full_name)) between 1 and 120),
  roles          text[] not null check (cardinality(roles) between 1 and 8),
  discount_limit numeric(5, 2) check (discount_limit is null or discount_limit between 0 and 100),
  regions        text[] not null default '{}',
  assign         text[] not null default '{}',     -- 's:<school id>' or 'u:<university id>'
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  expires_at     timestamptz not null,
  invited_by     text not null,
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     text
);
create unique index if not exists invite_one_pending on console.invite (email) where status = 'pending';

create table if not exists console.setting (
  key        text primary key,
  value      jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into console.setting (key, value, updated_by) values ('allowed_domains', '[]'::jsonb, 'system') on conflict (key) do nothing;

create table if not exists console.activity (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_email text not null,
  actor_name  text,
  roles       text[] not null default '{}',
  area        text not null,
  action      text not null,
  target      text,
  detail      jsonb,
  ok          boolean not null default true,
  ip          text,
  device      text,
  user_agent  text
);
create index if not exists activity_at on console.activity (at desc);
create index if not exists activity_actor on console.activity (actor_email, at desc);
create index if not exists activity_area on console.activity (area, at desc);

do $$ declare t text; begin
  foreach t in array array['role', 'role_perm', 'member', 'member_role', 'invite', 'setting', 'activity'] loop
    execute format('alter table console.%I enable row level security', t);
    execute format('revoke all on console.%I from public, anon, authenticated', t);
    execute format('grant all on console.%I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema console to service_role;

-- ------------------------------------------------------------ the people already here: nobody loses access
insert into console.member (email, full_name, break_glass, added_by)
select lower(btrim(p.email)), left(split_part(lower(btrim(p.email)), '@', 1), 120), true, 'migration 1001'
  from public.platform_owner p
 where lower(btrim(p.email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
on conflict (email) do nothing;
insert into console.member_role (member_id, role)
select m.id, 'owner' from console.member m join public.platform_owner p on lower(btrim(p.email)) = m.email
on conflict do nothing;

insert into console.member (email, full_name, status, officer_id, added_by, removed_at, removed_by)
select o.email, o.full_name, case when o.active then 'active' else 'removed' end, o.id, 'migration 1001',
       case when o.active then null else now() end, case when o.active then null else 'migration 1001 (officer was already removed)' end
  from public.support_officer o
 where o.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
on conflict (email) do update set officer_id = coalesce(console.member.officer_id, excluded.officer_id);
insert into console.member_role (member_id, role)
select m.id, 'csm' from console.member m join public.support_officer o on o.email = m.email
on conflict do nothing;

-- ------------------------------------------------------------ who
create or replace function console._email(p text) returns text language sql immutable set search_path = '' as $$
  select lower(btrim(coalesce(p, '')))
$$;

create or replace function console._member(p_email text) returns console.member
language sql stable security definer set search_path = '' as $$
  select m from console.member m where m.email = console._email(p_email) and m.status = 'active'
$$;

create or replace function console._roles(p_email text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r.role order by ro.sort), '{}') from console.member m join console.member_role r on r.member_id = m.id
    join console.role ro on ro.code = r.role
   where m.email = console._email(p_email) and m.status = 'active'
$$;

create or replace function console._has(p_email text, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from console.member m join console.member_role r on r.member_id = m.id join console.role_perm p on p.role = r.role
                  where m.email = console._email(p_email) and m.status = 'active' and p.perm = p_perm)
$$;

create or replace function console._is_owner_member(p_member bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from console.member_role r where r.member_id = p_member and r.role = 'owner')
$$;

create or replace function console._active_owners() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from console.member m where m.status = 'active' and exists (select 1 from console.member_role r where r.member_id = m.id and r.role = 'owner')
$$;

create or replace function console._log(p_by text, p_area text, p_action text, p_target text, p_detail jsonb default null, p_ok boolean default true) returns void
language sql security definer set search_path = '' as $$
  insert into console.activity (actor_email, actor_name, roles, area, action, target, detail, ok)
  values (console._email(p_by), (select m.full_name from console.member m where m.email = console._email(p_by)), console._roles(p_by),
          p_area, left(p_action, 200), left(p_target, 300), p_detail, p_ok)
$$;

-- keep platform_owner (Owners, read by every product) and support_officer (people who own leads and assignments) in step
create or replace function console._sync(p_member bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare m console.member; v_roles text[]; v_off bigint;
begin
  select * into m from console.member where id = p_member;
  if m.id is null then return; end if;
  select coalesce(array_agg(role), '{}') into v_roles from console.member_role where member_id = m.id;
  if m.status = 'active' and 'owner' = any (v_roles) then
    insert into public.platform_owner (email, note) values (m.email, left(m.full_name, 200)) on conflict (email) do nothing;
  else
    delete from public.platform_owner where lower(btrim(email)) = m.email;
  end if;
  if m.status = 'active' and v_roles && array['csm', 'sales', 'onboarding'] then
    insert into public.support_officer (email, full_name, active) values (m.email, m.full_name, true)
    on conflict (email) do update set active = true, full_name = excluded.full_name
    returning id into v_off;
    if m.officer_id is distinct from v_off then update console.member set officer_id = v_off where id = m.id; end if;
  elsif m.officer_id is not null then
    update public.support_officer set active = false where id = m.officer_id and active;
    update public.support_grant set revoked_at = now(), revoked_by_name = 'CampusTwin (access ended)' where officer_id = m.officer_id and revoked_at is null;
  end if;
end $$;

-- a row added straight into platform_owner / support_officer (old screens, scripts, tests) becomes a member
create or replace function console._from_owner_row() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_email text := console._email(new.email);
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or exists (select 1 from console.member where email = v_email) then return new; end if;
  insert into console.member (email, full_name, added_by) values (v_email, split_part(v_email, '@', 1), 'owner list') returning id into v_id;
  insert into console.member_role (member_id, role) values (v_id, 'owner');
  return new;
end $$;
drop trigger if exists console_member_from_owner on public.platform_owner;
create trigger console_member_from_owner after insert on public.platform_owner for each row execute function console._from_owner_row();

create or replace function console._from_officer_row() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if new.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return new; end if;
  if exists (select 1 from console.member where email = new.email) then
    update console.member set officer_id = new.id where email = new.email and officer_id is null;
    return new;
  end if;
  insert into console.member (email, full_name, status, officer_id, added_by)
  values (new.email, new.full_name, case when new.active then 'active' else 'removed' end, new.id, 'support officer list') returning id into v_id;
  insert into console.member_role (member_id, role) values (v_id, 'csm');
  return new;
end $$;
drop trigger if exists console_member_from_officer on public.support_officer;
create trigger console_member_from_officer after insert on public.support_officer for each row execute function console._from_officer_row();

-- ------------------------------------------------------------ the signed-in person
-- What the console server reads once per request. Null when the email is not an active member.
create or replace function core.console_whoami(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m console.member;
begin
  m := console._member(p_email);
  if m.id is null then return null; end if;
  if m.last_seen_at is null or m.last_seen_at < now() - interval '5 minutes' then
    update console.member set last_seen_at = now() where id = m.id;
  end if;
  return jsonb_build_object('id', m.id, 'email', m.email, 'name', m.full_name, 'break_glass', m.break_glass, 'discount_limit', m.discount_limit,
    'officer_id', (select o.id from public.support_officer o where o.id = m.officer_id and o.active),
    'roles', to_jsonb(console._roles(m.email)),
    'perms', coalesce((select jsonb_agg(distinct p.perm) from console.member_role r join console.role_perm p on p.role = r.role where r.member_id = m.id), '[]'::jsonb));
end $$;

-- may this email sign in to the console (an active member, or someone with an invite still open)?
create or replace function core.console_email_kind(p_email text) returns text
language sql stable security definer set search_path = '' as $$
  select case when (console._member(p_email)).id is not null then 'member'
              when exists (select 1 from console.invite i where i.email = console._email(p_email) and i.status = 'pending' and i.expires_at > now()) then 'invite'
              end
$$;

-- one line in the activity log, written by the console server for each action (the database functions below log their own)
create or replace function core.console_log(p_email text, p_area text, p_action text, p_target text, p_detail jsonb, p_ok boolean,
                                            p_ip text, p_session uuid, p_user_agent text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_dev text;
begin
  if p_session is not null then
    select coalesce(d.name, nullif(concat_ws(' on ', d.browser, d.os), '')) into v_dev
      from core.device_session ds join core.device d on d.id = ds.device_id where ds.session_id = p_session;
  end if;
  insert into console.activity (actor_email, actor_name, roles, area, action, target, detail, ok, ip, device, user_agent)
  values (console._email(p_email), (select m.full_name from console.member m where m.email = console._email(p_email)), console._roles(p_email),
          left(coalesce(nullif(btrim(p_area), ''), 'console'), 40), left(coalesce(p_action, ''), 200), left(p_target, 300), p_detail, coalesce(p_ok, true),
          left(p_ip, 64), left(v_dev, 120), left(p_user_agent, 300));
end $$;

-- ------------------------------------------------------------ the team page
create or replace function console._member_json(m console.member) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'email', m.email, 'name', m.full_name, 'status', m.status, 'break_glass', m.break_glass,
    'discount_limit', m.discount_limit, 'regions', to_jsonb(m.regions), 'officer_id', m.officer_id, 'added_by', m.added_by, 'created_at', m.created_at,
    'removed_at', m.removed_at, 'removed_by', m.removed_by, 'removed_note', m.removed_note, 'last_seen_at', m.last_seen_at,
    'handed_to', (select h.full_name from console.member h where h.id = m.handed_to),
    'roles', coalesce((select jsonb_agg(r.role order by ro.sort) from console.member_role r join console.role ro on ro.code = r.role where r.member_id = m.id), '[]'::jsonb),
    'assigned', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'target', case when a.school_id is not null then 's:' || a.school_id else 'u:' || a.university_id end,
                    'name', coalesce(s.name, u.name || ' (all campuses)')) order by coalesce(s.name, u.name))
                from public.support_assignment a left join public.school s on s.id = a.school_id left join public.university u on u.id = a.university_id
               where m.officer_id is not null and a.officer_id = m.officer_id), '[]'::jsonb),
    'open_leads', (select count(*) from sales.lead l where m.officer_id is not null and l.owner_officer_id = m.officer_id and l.status not in ('won', 'lost')),
    'leads', (select count(*) from sales.lead l where m.officer_id is not null and l.owner_officer_id = m.officer_id))
$$;

create or replace function core.console_team(p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not console._has(p_email, 'team.view') then return jsonb_build_object('error', 'Only an Owner or Admin sees the team.'); end if;
  update console.invite set status = 'revoked', decided_at = now(), decided_by = 'expired' where status = 'pending' and expires_at < now() - interval '30 days';
  return jsonb_build_object('ok', true,
    'members', coalesce((select jsonb_agg(console._member_json(m) order by (m.status = 'active') desc, m.full_name) from console.member m), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'name', i.full_name, 'roles', to_jsonb(i.roles),
        'discount_limit', i.discount_limit, 'assign', to_jsonb(i.assign), 'expires_at', i.expires_at, 'expired', i.expires_at < now(),
        'invited_by', i.invited_by, 'created_at', i.created_at) order by i.created_at desc) from console.invite i where i.status = 'pending'), '[]'::jsonb),
    'roles', (select jsonb_agg(jsonb_build_object('code', r.code, 'label', r.label, 'about', r.about,
        'perms', coalesce((select jsonb_agg(p.perm order by p.perm) from console.role_perm p where p.role = r.code), '[]'::jsonb)) order by r.sort) from console.role r),
    'allowed_domains', coalesce((select value from console.setting where key = 'allowed_domains'), '[]'::jsonb),
    'owners', console._active_owners(),
    'can_owners', console._has(p_email, 'team.owners'), 'can_settings', console._has(p_email, 'settings'));
end $$;

create or replace function core.console_member_get(p_email text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m console.member;
begin
  if not console._has(p_email, 'team.view') then return jsonb_build_object('error', 'Only an Owner or Admin sees the team.'); end if;
  select * into m from console.member where id = p_id;
  if m.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  return jsonb_build_object('ok', true, 'member', console._member_json(m),
    'activity', coalesce((select jsonb_agg(jsonb_build_object('at', a.at, 'area', a.area, 'action', a.action, 'target', a.target, 'ok', a.ok, 'ip', a.ip, 'device', a.device) order by a.id desc)
                            from (select * from console.activity where actor_email = m.email order by id desc limit 30) a), '[]'::jsonb),
    -- who can take over: other active people who own leads or assignments
    'takers', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.full_name, 'roles', to_jsonb(console._roles(x.email))) order by x.full_name)
                          from console.member x where x.status = 'active' and x.id <> m.id
                           and exists (select 1 from console.member_role r where r.member_id = x.id and r.role in ('csm', 'sales', 'onboarding'))), '[]'::jsonb));
end $$;

-- the roles and their checks, shared by invite, accept and save
create or replace function console._roles_ok(p_by text, p_roles text[], p_target_is_owner boolean) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_roles is null or cardinality(p_roles) = 0 then return 'Choose at least one role.'; end if;
  if exists (select 1 from unnest(p_roles) r where r not in (select code from console.role)) then return 'Unknown role.'; end if;
  if ('owner' = any (p_roles) or p_target_is_owner) and not console._has(p_by, 'team.owners') then return 'Only an Owner can make or change an Owner.'; end if;
  return null;
end $$;

create or replace function console._domain_ok(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select jsonb_array_length(coalesce(s.value, '[]'::jsonb)) = 0
      or split_part(console._email(p_email), '@', 2) in (select jsonb_array_elements_text(s.value))
    from console.setting s where s.key = 'allowed_domains'
$$;

create or replace function core.console_invite(p_email text, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_to text := console._email(p_in->>'email'); v_name text := btrim(coalesce(p_in->>'name', ''));
  v_roles text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_in->'roles', '[]'::jsonb)) x), '{}');
  v_assign text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_in->'assign', '[]'::jsonb)) x where x ~ '^[su]:[0-9]{1,12}$'), '{}');
  v_regions text[] := coalesce((select array_agg(distinct left(btrim(x), 60)) from jsonb_array_elements_text(coalesce(p_in->'regions', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  v_limit numeric := nullif(p_in->>'discount_limit', '')::numeric; v_err text; v_id bigint; v_warn text;
begin
  if not console._has(p_email, 'team.manage') then return jsonb_build_object('error', 'Only an Owner or Admin invites people.'); end if;
  if v_to !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_to) > 200 then return jsonb_build_object('error', 'Enter a proper email address.'); end if;
  if char_length(v_name) < 1 or char_length(v_name) > 120 then return jsonb_build_object('error', 'Enter the person''s name.'); end if;
  v_err := console._roles_ok(p_email, v_roles, false);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if v_limit is not null and (v_limit < 0 or v_limit > 100) then return jsonb_build_object('error', 'The discount limit is a percentage from 0 to 100.'); end if;
  if not console._domain_ok(v_to) then return jsonb_build_object('error', 'That email is not on an allowed company domain.'); end if;
  if (console._member(v_to)).id is not null then return jsonb_build_object('error', 'This person is already on the team. Change their roles on their page.'); end if;
  if cardinality(v_assign) > 0 and not (v_roles && array['csm', 'onboarding']) then return jsonb_build_object('error', 'Only Customer success and Onboarding have assigned institutions.'); end if;
  update console.invite set status = 'revoked', decided_at = now(), decided_by = console._email(p_email) where email = v_to and status = 'pending';
  insert into console.invite (email, full_name, roles, discount_limit, regions, assign, expires_at, invited_by)
  values (v_to, left(v_name, 120), v_roles, v_limit, v_regions, v_assign, now() + interval '7 days', console._email(p_email)) returning id into v_id;
  perform console._log(p_email, 'team', 'invited', v_to, jsonb_build_object('roles', v_roles, 'discount_limit', v_limit, 'assign', v_assign));
  if not exists (select 1 from console.setting s where s.key = 'allowed_domains' and jsonb_array_length(s.value) > 0) then
    v_warn := 'No company email domain is set yet, so any email can be invited. An Owner can set the domain in Team settings.';
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'warning', v_warn);
end $$;

create or replace function core.console_invite_revoke(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i console.invite;
begin
  if not console._has(p_email, 'team.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into i from console.invite where id = p_id and status = 'pending';
  if i.id is null then return jsonb_build_object('error', 'That invite is no longer open.'); end if;
  if 'owner' = any (i.roles) and not console._has(p_email, 'team.owners') then return jsonb_build_object('error', 'Only an Owner can cancel an Owner''s invite.'); end if;
  update console.invite set status = 'revoked', decided_at = now(), decided_by = console._email(p_email) where id = i.id;
  perform console._log(p_email, 'team', 'invite cancelled', i.email, null);
  return jsonb_build_object('ok', true);
end $$;

-- the invite waiting for this signed-in email (shown on the console's "no access" page)
create or replace function core.console_invite_mine(p_email text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('id', i.id, 'name', i.full_name, 'roles', to_jsonb(i.roles), 'invited_by', i.invited_by, 'expires_at', i.expires_at,
                 'role_labels', (select jsonb_agg(r.label order by r.sort) from console.role r where r.code = any (i.roles)))
            from console.invite i where i.email = console._email(p_email) and i.status = 'pending' and i.expires_at > now()
           order by i.created_at desc limit 1)
$$;

create or replace function core.console_invite_accept(p_email text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i console.invite; v_id bigint; v_off bigint; t text;
begin
  select * into i from console.invite where id = p_id for update;
  if i.id is null or i.status <> 'pending' then return jsonb_build_object('error', 'This invite is no longer open. Ask for a new one.'); end if;
  if i.email <> console._email(p_email) then return jsonb_build_object('error', 'This invite is for another email. Sign in with the email it was sent to.'); end if;
  if i.expires_at <= now() then return jsonb_build_object('error', 'This invite has expired. Ask for a new one.'); end if;
  if not console._domain_ok(i.email) then return jsonb_build_object('error', 'Your email is not on an allowed company domain any more. Ask an Owner.'); end if;
  select id into v_id from console.member where email = i.email for update;
  if v_id is null then
    insert into console.member (email, full_name, discount_limit, regions, added_by)
    values (i.email, i.full_name, i.discount_limit, i.regions, i.invited_by) returning id into v_id;
  else
    update console.member set status = 'active', full_name = i.full_name, discount_limit = i.discount_limit, regions = i.regions, added_by = i.invited_by,
           removed_at = null, removed_by = null, removed_note = null, handed_to = null, updated_at = now() where id = v_id;
    delete from console.member_role where member_id = v_id;
  end if;
  insert into console.member_role (member_id, role) select v_id, r from unnest(i.roles) r on conflict do nothing;
  perform console._sync(v_id);
  select officer_id into v_off from console.member where id = v_id;
  if v_off is not null then
    foreach t in array i.assign loop
      if t like 's:%' and exists (select 1 from public.school where id = substr(t, 3)::bigint) then
        insert into public.support_assignment (officer_id, school_id) values (v_off, substr(t, 3)::bigint) on conflict do nothing;
      elsif t like 'u:%' and exists (select 1 from public.university where id = substr(t, 3)::bigint) then
        insert into public.support_assignment (officer_id, university_id) values (v_off, substr(t, 3)::bigint) on conflict do nothing;
      end if;
    end loop;
  end if;
  update console.invite set status = 'accepted', decided_at = now(), decided_by = i.email where id = i.id;
  perform console._log(p_email, 'team', 'accepted invite', i.email, jsonb_build_object('roles', i.roles));
  return jsonb_build_object('ok', true, 'member_id', v_id);
end $$;

-- name, roles, discount limit, regions
create or replace function core.console_member_save(p_email text, p_id bigint, p_in jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m console.member; v_old text[];
  v_roles text[] := coalesce((select array_agg(distinct x) from jsonb_array_elements_text(coalesce(p_in->'roles', '[]'::jsonb)) x), '{}');
  v_regions text[] := coalesce((select array_agg(distinct left(btrim(x), 60)) from jsonb_array_elements_text(coalesce(p_in->'regions', '[]'::jsonb)) x where btrim(x) <> ''), '{}');
  v_name text := btrim(coalesce(p_in->>'name', '')); v_limit numeric := nullif(p_in->>'discount_limit', '')::numeric; v_err text;
begin
  if not console._has(p_email, 'team.manage') then return jsonb_build_object('error', 'Only an Owner or Admin changes the team.'); end if;
  select * into m from console.member where id = p_id for update;
  if m.id is null or m.status <> 'active' then return jsonb_build_object('error', 'Not an active member.'); end if;
  v_err := console._roles_ok(p_email, v_roles, console._is_owner_member(m.id));
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if char_length(v_name) < 1 or char_length(v_name) > 120 then return jsonb_build_object('error', 'Enter the name.'); end if;
  if v_limit is not null and (v_limit < 0 or v_limit > 100) then return jsonb_build_object('error', 'The discount limit is a percentage from 0 to 100.'); end if;
  if console._is_owner_member(m.id) and not ('owner' = any (v_roles)) and console._active_owners() <= 1 then
    return jsonb_build_object('error', 'At least one active Owner must remain. Make someone else an Owner first.'); end if;
  if not (v_roles && array['csm', 'sales', 'onboarding']) and m.officer_id is not null
     and (exists (select 1 from sales.lead l where l.owner_officer_id = m.officer_id and l.status not in ('won', 'lost'))
          or exists (select 1 from public.support_assignment a where a.officer_id = m.officer_id)) then
    return jsonb_build_object('error', 'This person still has leads or assigned institutions. Hand them over (Remove access) or keep a role that holds them.'); end if;
  select coalesce(array_agg(role order by role), '{}') into v_old from console.member_role where member_id = m.id;
  delete from console.member_role where member_id = m.id and role <> all (v_roles);
  insert into console.member_role (member_id, role) select m.id, r from unnest(v_roles) r on conflict do nothing;
  update console.member set full_name = left(v_name, 120), discount_limit = v_limit, regions = v_regions, updated_at = now() where id = m.id;
  perform console._sync(m.id);
  perform console._log(p_email, 'team', 'changed member', m.email,
    jsonb_build_object('roles_from', v_old, 'roles_to', v_roles, 'discount_limit_from', m.discount_limit, 'discount_limit_to', v_limit, 'regions', v_regions));
  return jsonb_build_object('ok', true);
end $$;

-- assign or unassign an institution (CSM / Onboarding)
create or replace function core.console_member_assign(p_email text, p_id bigint, p_target text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m console.member; v_kind text := split_part(coalesce(p_target, ''), ':', 1); v_ref bigint;
begin
  if not console._has(p_email, 'team.manage') then return jsonb_build_object('error', 'Not allowed.'); end if;
  if coalesce(p_target, '') !~ '^[su]:[0-9]{1,12}$' then return jsonb_build_object('error', 'Choose an institution.'); end if;
  v_ref := split_part(p_target, ':', 2)::bigint;
  select * into m from console.member where id = p_id;
  if m.id is null or m.status <> 'active' then return jsonb_build_object('error', 'Not an active member.'); end if;
  if not exists (select 1 from console.member_role where member_id = m.id and role in ('csm', 'onboarding')) or m.officer_id is null then
    return jsonb_build_object('error', 'Only Customer success and Onboarding have assigned institutions.'); end if;
  if p_on then
    if v_kind = 's' and exists (select 1 from public.school where id = v_ref) then
      insert into public.support_assignment (officer_id, school_id) values (m.officer_id, v_ref) on conflict do nothing;
    elsif v_kind = 'u' and exists (select 1 from public.university where id = v_ref) then
      insert into public.support_assignment (officer_id, university_id) values (m.officer_id, v_ref) on conflict do nothing;
    else return jsonb_build_object('error', 'Institution not found.'); end if;
  else
    delete from public.support_assignment where officer_id = m.officer_id
       and ((v_kind = 's' and school_id = v_ref) or (v_kind = 'u' and university_id = v_ref));
  end if;
  perform console._log(p_email, 'team', case when p_on then 'assigned institution' else 'unassigned institution' end, m.email, jsonb_build_object('target', p_target));
  return jsonb_build_object('ok', true);
end $$;

-- a leaver: access ends at once, leads (with their quotes) and assigned institutions go to p_to, sign-ins are ended
create or replace function core.console_member_remove(p_email text, p_id bigint, p_to bigint, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m console.member; t console.member; v_leads int := 0; v_assign int := 0; v_moved_leads int := 0; v_moved_assign int := 0; v_sessions int := 0;
  v_t_roles text[];
begin
  if not console._has(p_email, 'team.manage') then return jsonb_build_object('error', 'Only an Owner or Admin removes access.'); end if;
  select * into m from console.member where id = p_id for update;
  if m.id is null or m.status <> 'active' then return jsonb_build_object('error', 'Not an active member.'); end if;
  if m.email = console._email(p_email) then return jsonb_build_object('error', 'You cannot remove your own access. Ask another Owner or Admin.'); end if;
  if console._is_owner_member(m.id) and not console._has(p_email, 'team.owners') then return jsonb_build_object('error', 'Only an Owner can remove an Owner.'); end if;
  if console._is_owner_member(m.id) and console._active_owners() <= 1 then return jsonb_build_object('error', 'At least one active Owner must remain.'); end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('error', 'Give the reason (for example, left the company).'); end if;
  if m.officer_id is not null then
    select count(*) into v_leads from sales.lead where owner_officer_id = m.officer_id;
    select count(*) into v_assign from public.support_assignment where officer_id = m.officer_id;
  end if;
  if v_leads + v_assign > 0 then
    if p_to is null then return jsonb_build_object('error', 'Choose who takes over their leads, quotes and assigned institutions.'); end if;
    select * into t from console.member where id = p_to and status = 'active';
    if t.id is null or t.id = m.id then return jsonb_build_object('error', 'Choose an active person to take over.'); end if;
    v_t_roles := console._roles(t.email);
    if v_leads > 0 and not (v_t_roles && array['sales', 'csm']) then return jsonb_build_object('error', t.full_name || ' cannot hold leads: choose someone in Sales or Customer success.'); end if;
    if v_assign > 0 and not (v_t_roles && array['csm', 'onboarding']) then return jsonb_build_object('error', t.full_name || ' cannot hold institutions: choose someone in Customer success or Onboarding.'); end if;
    perform console._sync(t.id);
    select * into t from console.member where id = t.id;
    if v_leads > 0 then
      with moved as (update sales.lead set owner_officer_id = t.officer_id, updated_at = now() where owner_officer_id = m.officer_id returning id)
      insert into sales.lead_event (lead_id, kind, body, by_email)
      select moved.id, 'assign', 'Handed over from ' || m.full_name || ' (left the team) to ' || t.full_name || '.', console._email(p_email) from moved;
      get diagnostics v_moved_leads = row_count;
      insert into sales.audit (by_email, area, action, ref, detail)
      values (console._email(p_email), 'lead', 'handed over', m.email, jsonb_build_object('to', t.email, 'leads', v_moved_leads));
    end if;
    if v_assign > 0 then
      insert into public.support_assignment (officer_id, school_id, university_id)
      select t.officer_id, a.school_id, a.university_id from public.support_assignment a where a.officer_id = m.officer_id
      on conflict do nothing;
      delete from public.support_assignment where officer_id = m.officer_id;
      get diagnostics v_moved_assign = row_count;
    end if;
  end if;
  update console.member set status = 'removed', removed_at = now(), removed_by = console._email(p_email), removed_note = left(btrim(p_note), 500),
         handed_to = case when v_leads + v_assign > 0 then t.id end, updated_at = now() where id = m.id;
  perform console._sync(m.id);
  update console.invite set status = 'revoked', decided_at = now(), decided_by = console._email(p_email) where email = m.email and status = 'pending';
  -- every sign-in of that login ends now (its refresh tokens go with the sessions); the console also refuses it on the next request
  delete from auth.sessions where user_id in (select u.id from auth.users u where lower(u.email) = m.email);
  get diagnostics v_sessions = row_count;
  perform console._log(p_email, 'team', 'removed access', m.email,
    jsonb_build_object('reason', btrim(p_note), 'handed_to', t.email, 'leads', v_moved_leads, 'institutions', v_moved_assign, 'sessions_ended', v_sessions));
  return jsonb_build_object('ok', true, 'leads', v_moved_leads, 'institutions', v_moved_assign, 'sessions_ended', v_sessions);
end $$;

create or replace function core.console_settings_set(p_email text, p_domains text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v text[] := coalesce((select array_agg(distinct lower(btrim(x))) from unnest(coalesce(p_domains, '{}')) x where btrim(x) <> ''), '{}'); d text;
begin
  if not console._has(p_email, 'settings') then return jsonb_build_object('error', 'Only an Owner sets the allowed domains.'); end if;
  foreach d in array v loop
    if d !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' then return jsonb_build_object('error', d || ' is not a domain (for example anantya.in).'); end if;
  end loop;
  update console.setting set value = to_jsonb(v), updated_by = console._email(p_email), updated_at = now() where key = 'allowed_domains';
  perform console._log(p_email, 'settings', 'allowed domains', null, jsonb_build_object('domains', v));
  return jsonb_build_object('ok', true,
    -- the people now outside the domains keep working (break-glass owners among them); the screen lists them
    'outside', coalesce((select jsonb_agg(m.email) from console.member m where m.status = 'active' and cardinality(v) > 0 and split_part(m.email, '@', 2) <> all (v)), '[]'::jsonb));
end $$;

-- the activity log: console actions and the sales audit, newest first, searchable
create or replace function core.console_activity(p_email text, p_q text default null, p_area text default null, p_actor text default null,
                                                 p_from date default null, p_to date default null, p_limit int default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(btrim(coalesce(p_q, '')), ''); v_actor text := nullif(console._email(p_actor), '');
begin
  if not console._has(p_email, 'activity') then return jsonb_build_object('error', 'Only an Owner or Admin sees the activity log.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(y.x order by y.at desc) from (
      select a.at, jsonb_build_object('at', a.at, 'by', a.actor_email, 'name', a.actor_name, 'roles', to_jsonb(a.roles), 'area', a.area, 'action', a.action,
               'target', a.target, 'detail', a.detail, 'ok', a.ok, 'ip', a.ip, 'device', a.device) x
        from console.activity a
       where (p_area is null or p_area = '' or a.area = p_area) and (v_actor is null or a.actor_email = v_actor)
         and (p_from is null or a.at >= p_from) and (p_to is null or a.at < p_to + 1)
         and (v_q is null or a.action ilike '%' || v_q || '%' or a.target ilike '%' || v_q || '%' or a.actor_email ilike '%' || v_q || '%' or coalesce(a.actor_name, '') ilike '%' || v_q || '%')
       union all
      select s.at, jsonb_build_object('at', s.at, 'by', s.by_email, 'name', (select m.full_name from console.member m where m.email = s.by_email), 'roles', '[]'::jsonb,
               'area', 'sales', 'action', s.area || ': ' || s.action, 'target', s.ref, 'detail', s.detail, 'ok', true, 'ip', null, 'device', null)
        from sales.audit s
       where (p_area is null or p_area = '' or p_area = 'sales') and (v_actor is null or s.by_email = v_actor)
         and (p_from is null or s.at >= p_from) and (p_to is null or s.at < p_to + 1)
         and (v_q is null or s.action ilike '%' || v_q || '%' or s.ref ilike '%' || v_q || '%' or s.by_email ilike '%' || v_q || '%')
       order by 1 desc limit least(greatest(coalesce(p_limit, 200), 1), 1000)) y(at, x)), '[]'::jsonb));
end $$;

-- ------------------------------------------------------------ institutions and tickets (0972): by permission, not by list
-- full institution data: Owner / Admin everywhere; Customer success and Onboarding at their assigned institutions
create or replace function core._csm_is_owner(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select console._has(p_email, 'inst.all')
$$;
create or replace function core._csm_officer(p_email text) returns bigint
language sql stable security definer set search_path = '' as $$
  select o.id from console.member m join public.support_officer o on o.id = m.officer_id and o.active
   where m.email = console._email(p_email) and m.status = 'active' and console._has(p_email, 'inst.assigned')
$$;
create or replace function core._csm_name(p_email text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select 'CampusTwin Support: ' || o.full_name from public.support_officer o where o.id = core._csm_officer(p_email)),
                  (select 'Eternity team: ' || m.full_name from console.member m where m.email = console._email(p_email) and m.status = 'active'),
                  'Eternity team')
$$;
-- tickets: Owner / Admin / Support every institution's; Customer success / Onboarding their assigned institutions'
create or replace function core._csm_ticket_accounts(p_email text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id from core.institution_account a where console._has(p_email, 'tickets.all')
  union
  select x from core._csm_accounts(p_email) x where console._has(p_email, 'tickets.assigned') and not console._has(p_email, 'tickets.all')
$$;

create or replace function core.csm_ticket_list(p_email text, p_status text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'ref', core._it_ref(t.id), 'title', t.title, 'product', t.product, 'priority', t.priority,
           'status', t.status, 'updated_at', t.updated_at, 'created_at', t.created_at, 'created_by', t.created_by_name,
           'institution', coalesce(s.name, a.name), 'school_id', t.school_id,
           'replies', (select count(*) from core.it_ticket_message m where m.ticket_id = t.id))
         order by (t.status = 'resolved'), case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.updated_at desc), '[]'::jsonb)
    from (select * from core.it_ticket x
           where x.account_id in (select core._csm_ticket_accounts(p_email))
             and (p_status is null or (p_status = 'active' and x.status <> 'resolved') or x.status = p_status)
           order by x.updated_at desc limit 500) t
    join core.institution_account a on a.id = t.account_id
    left join public.school s on s.id = t.school_id
$$;

create or replace function core.csm_ticket_get(p_email text, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t core.it_ticket;
begin
  select * into t from core.it_ticket where id = p_id and account_id in (select core._csm_ticket_accounts(p_email));
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  return jsonb_build_object('ok', true, 'ticket', core._it_ticket_json(t) || jsonb_build_object('school_id', t.school_id,
           'institution', coalesce((select s.name from public.school s where s.id = t.school_id), (select a.name from core.institution_account a where a.id = t.account_id))),
         'messages', core._it_messages(t.id));
end $$;

create or replace function core.csm_ticket_reply(p_email text, p_id bigint, p_body text, p_status text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t core.it_ticket;
begin
  if char_length(btrim(coalesce(p_body, ''))) = 0 then return jsonb_build_object('error', 'Write a reply.'); end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'waiting', 'resolved') then return jsonb_build_object('error', 'Unknown status.'); end if;
  select * into t from core.it_ticket where id = p_id and account_id in (select core._csm_ticket_accounts(p_email)) for update;
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  insert into core.it_ticket_message (ticket_id, side, by_name, body) values (t.id, 'eternity', core._csm_name(p_email), btrim(left(p_body, 8000)));
  update core.it_ticket set updated_at = now(), status = coalesce(p_status, case when status = 'open' then 'in_progress' else status end),
         resolved_at = case when coalesce(p_status, status) = 'resolved' then coalesce(resolved_at, now()) else null end
   where id = t.id;
  perform core._csm_notify(t, p_body);
  perform console._log(p_email, 'tickets', 'replied', core._it_ref(t.id), jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.csm_ticket_set_status(p_email text, p_id bigint, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('open', 'in_progress', 'waiting', 'resolved') then return jsonb_build_object('error', 'Unknown status.'); end if;
  update core.it_ticket set status = p_status, updated_at = now(), resolved_at = case when p_status = 'resolved' then now() end
   where id = p_id and account_id in (select core._csm_ticket_accounts(p_email));
  if not found then return jsonb_build_object('error', 'Ticket not found.'); end if;
  perform console._log(p_email, 'tickets', 'status ' || p_status, core._it_ref(p_id), null);
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ sales (1000): by permission, with a discount limit per person
create or replace function sales._is_owner(p_email text) returns boolean language sql stable security definer set search_path = '' as $$
  select console._has(p_email, 'sales.all')
$$;
create or replace function sales._officer(p_email text) returns bigint language sql stable security definer set search_path = '' as $$
  select o.id from console.member m join public.support_officer o on o.id = m.officer_id and o.active
   where m.email = console._email(p_email) and m.status = 'active' and console._has(p_email, 'sales.own')
$$;
-- the person's discount limit: an approver (Owner) the card's owner limit; anyone else their own, else the card's default
create or replace function sales._limit(p_email text, p_card jsonb) returns numeric language sql stable security definer set search_path = '' as $$
  select case when console._has(p_email, 'sales.approve') then (p_card#>>'{discount_limit,owner}')::numeric
              else coalesce((console._member(p_email)).discount_limit, (p_card#>>'{discount_limit,csm}')::numeric) end
$$;

create or replace function core.sales_me(p_email text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when sales._is_owner(p_email) then jsonb_build_object('role', 'owner', 'approve', console._has(p_email, 'sales.approve'),
                                                                    'discount_limit', (console._member(p_email)).discount_limit)
              when sales._officer(p_email) is not null then jsonb_build_object('role', 'officer', 'officer_id', sales._officer(p_email),
                                                                    'discount_limit', (console._member(p_email)).discount_limit)
              else jsonb_build_object('error', 'Not allowed.') end
$$;

create or replace function core.sales_officers(p_email text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not sales._staff(p_email) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object('ok', true, 'officers', coalesce((
    select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.full_name) order by o.full_name)
      from public.support_officer o join console.member m on m.officer_id = o.id and m.status = 'active'
     where o.active and exists (select 1 from console.member_role r join console.role_perm p on p.role = r.role where r.member_id = m.id and p.perm = 'sales.own')), '[]'::jsonb));
end $$;

create or replace function core.sales_lead_assign(p_email text, p_id bigint, p_officer bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not sales._is_owner(p_email) then return jsonb_build_object('error', 'Only an Owner or Admin can assign a lead.'); end if;
  if not exists (select 1 from sales.lead where id = p_id) then return jsonb_build_object('error', 'Lead not found.'); end if;
  if p_officer is not null then
    select o.full_name into v_name from public.support_officer o join console.member m on m.officer_id = o.id and m.status = 'active'
     where o.id = p_officer and o.active
       and exists (select 1 from console.member_role r join console.role_perm p on p.role = r.role where r.member_id = m.id and p.perm = 'sales.own');
    if v_name is null then return jsonb_build_object('error', 'That person cannot hold leads (Sales or Customer success only).'); end if;
  end if;
  update sales.lead set owner_officer_id = p_officer, updated_at = now() where id = p_id;
  perform sales._event(p_id, 'assign', 'Assigned to ' || coalesce(v_name, 'nobody (Owners and Admins only)') || '.', p_email);
  perform sales._audit(p_email, 'lead', 'assigned', p_id::text, jsonb_build_object('officer_id', p_officer));
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.sales_card_create(p_email text, p_config jsonb, p_effective date, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_err text; v_ver int; v_id bigint;
begin
  if not console._has(p_email, 'sales.card') then return jsonb_build_object('error', 'Only an Owner can change the rate card.'); end if;
  v_err := sales._card_check(p_config);
  if v_err is not null then return jsonb_build_object('error', v_err); end if;
  if p_effective is null or p_effective < current_date then
    return jsonb_build_object('error', 'The effective date cannot be in the past.');
  end if;
  lock table sales.rate_card in share row exclusive mode;
  select coalesce(max(version), 0) + 1 into v_ver from sales.rate_card;
  insert into sales.rate_card (version, effective_from, config, note, created_by) values (v_ver, p_effective, p_config, left(nullif(btrim(p_note), ''), 1000), lower(p_email))
  returning id into v_id;
  perform sales._audit(p_email, 'rate_card', 'new version', 'v' || v_ver, jsonb_build_object('effective_from', p_effective, 'config', p_config));
  return jsonb_build_object('ok', true, 'id', v_id, 'version', v_ver);
end $$;

create or replace function core.sales_approval_list(p_email text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not console._has(p_email, 'sales.approve') then return jsonb_build_object('error', 'Only an Owner sees approvals.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'quote_id', q.id, 'number', q.number, 'revision', q.revision, 'institution', l.institution, 'lead_id', l.id,
        'discount_pct', a.discount_pct, 'limit_pct', a.limit_pct, 'reason', a.reason, 'requested_by', a.requested_by, 'status', a.status, 'total', q.total,
        'margin_pct', q.result#>'{margin,margin_pct}', 'decided_by', a.decided_by, 'decision_note', a.decision_note, 'created_at', a.created_at)
      order by (a.status = 'pending') desc, a.created_at desc)
      from (select * from sales.approval order by (status = 'pending') desc, created_at desc limit 200) a
      join sales.quote q on q.id = a.quote_id join sales.lead l on l.id = q.lead_id), '[]'::jsonb));
end $$;

create or replace function core.sales_approval_decide(p_email text, p_id bigint, p_approve boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a sales.approval; q sales.quote;
begin
  if not console._has(p_email, 'sales.approve') then return jsonb_build_object('error', 'Only an Owner can decide.'); end if;
  select * into a from sales.approval where id = p_id;
  if a.id is null or a.status <> 'pending' then return jsonb_build_object('error', 'Nothing to decide.'); end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('error', 'Say why it is refused.'); end if;
  select * into q from sales.quote where id = a.quote_id;
  update sales.approval set status = case when p_approve then 'approved' else 'rejected' end, decided_by = lower(p_email), decided_at = now(), decision_note = left(nullif(btrim(p_note), ''), 500) where id = a.id;
  update sales.quote set approval = case when p_approve then 'approved' else 'rejected' end, status = 'draft' where id = q.id;
  perform sales._audit(p_email, 'approval', case when p_approve then 'approved' else 'rejected' end, q.number || ' v' || q.revision, jsonb_build_object('discount_pct', a.discount_pct, 'note', p_note));
  perform sales._event(q.lead_id, 'quote', 'Discount ' || a.discount_pct || '% on ' || q.number || ' v' || q.revision || (case when p_approve then ' approved' else ' refused' end) || ' by an owner.', p_email);
  return jsonb_build_object('ok', true);
end $$;

create or replace function core.sales_audit_list(p_email text, p_limit int default 200) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not console._has(p_email, 'sales.audit') then return jsonb_build_object('error', 'Only an Owner or Admin sees the audit log.'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'at', a.at, 'by', a.by_email, 'area', a.area, 'action', a.action, 'ref', a.ref, 'detail', a.detail) order by a.id desc)
    from (select * from sales.audit order by id desc limit least(greatest(p_limit, 1), 500)) a), '[]'::jsonb));
end $$;

-- save a quote: the discount limit is now the person's own (1000 used one CSM limit for everyone)
create or replace function core.sales_quote_save(p_email text, p_lead bigint, p_inputs jsonb, p_valid_until date, p_number text default null, p_card bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l sales.lead; c sales.rate_card; v_res jsonb; v_disc numeric; v_limit numeric;
  v_num text; v_rev int := 1; v_year int := extract(year from current_date)::int; v_n int; v_status text := 'draft'; v_appr text := 'none';
  v_id bigint; v_reason text := nullif(btrim(coalesce(p_inputs->>'discount_reason', '')), ''); v_valid date := coalesce(p_valid_until, current_date + 30);
begin
  if not sales._lead_ok(p_email, p_lead) then return jsonb_build_object('error', 'Not allowed.'); end if;
  select * into l from sales.lead where id = p_lead;
  if l.avg_fee is null or l.avg_fee_at is null then return jsonb_build_object('error', 'Confirm the average yearly fee first. A quote only uses a fee a CSM has confirmed.'); end if;
  select * into c from sales.rate_card where id = coalesce(p_card, (sales._current_card()).id);
  if c.id is null then return jsonb_build_object('error', 'No rate card.'); end if;
  if v_valid < current_date then return jsonb_build_object('error', 'The valid-until date is in the past.'); end if;
  begin
    v_res := sales.calc(c.config, (p_inputs - 'avg_fee' - 'type') || jsonb_build_object('avg_fee', l.avg_fee, 'type', l.inst_type));
  exception when others then return jsonb_build_object('error', sqlerrm);
  end;
  v_disc := (v_res->>'discount_pct')::numeric;
  if v_disc > 0 and (v_reason is null or char_length(v_reason) < 3) then return jsonb_build_object('error', 'Give the reason for the discount.'); end if;
  v_limit := sales._limit(p_email, c.config);
  if v_disc > v_limit then v_status := 'awaiting_approval'; v_appr := 'pending'; end if;
  if p_number is not null then
    select number, max(revision) + 1 into v_num, v_rev from sales.quote q where q.number = p_number and q.lead_id = p_lead group by number;
    if v_num is null then return jsonb_build_object('error', 'Quote not found on this lead.'); end if;
  else
    insert into sales.quote_counter (year, n) values (v_year, 1) on conflict (year) do update set n = sales.quote_counter.n + 1 returning n into v_n;
    v_num := 'Q-' || v_year || '-' || lpad(v_n::text, 4, '0');
  end if;
  insert into sales.quote (number, revision, lead_id, rate_card_id, inputs, result, discount_pct, discount_reason, approval, total_ex_gst, total, valid_until, status, created_by)
  values (v_num, v_rev, p_lead, c.id, p_inputs || jsonb_build_object('avg_fee', l.avg_fee, 'type', l.inst_type), v_res, v_disc, v_reason, v_appr,
          (v_res->>'taxable')::numeric, (v_res->>'total')::numeric, v_valid, v_status, lower(p_email))
  returning id into v_id;
  if v_status = 'awaiting_approval' then
    insert into sales.approval (quote_id, requested_by, discount_pct, limit_pct, reason) values (v_id, lower(p_email), v_disc, v_limit, v_reason);
    perform sales._audit(p_email, 'approval', 'requested', v_num || ' v' || v_rev, jsonb_build_object('discount_pct', v_disc, 'limit_pct', v_limit, 'reason', v_reason));
  end if;
  if v_disc > 0 then perform sales._audit(p_email, 'discount', 'discount ' || v_disc || '%', v_num || ' v' || v_rev, jsonb_build_object('reason', v_reason)); end if;
  perform sales._audit(p_email, 'quote', case when v_rev = 1 then 'created' else 'revised' end, v_num || ' v' || v_rev,
    jsonb_build_object('card_version', c.version, 'total', v_res->>'total', 'subtotal', v_res->>'subtotal'));
  perform sales._event(p_lead, 'quote', 'Quote ' || v_num || ' v' || v_rev || ' saved (' || replace(v_status, '_', ' ') || ').', p_email);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_num, 'revision', v_rev, 'status', v_status, 'limit', v_limit);
end $$;

-- ------------------------------------------------------------ grants: the console server only
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'console'
               or (n.nspname = 'core' and (p.proname like 'console\_%' or p.proname like 'csm\_%' or p.proname like '\_csm\_%' or p.proname like 'sales\_%'))
               or n.nspname = 'sales' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
