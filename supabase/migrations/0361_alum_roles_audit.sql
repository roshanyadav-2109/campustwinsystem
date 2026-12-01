-- Eternity Alumni foundation (0361): roles, the audit trail, the access log, and the contract names the other packages build on.
-- Idempotent. Needs 0057, 0059 and 0293/0293b/0293c (the second-step gate stays in front of every role function).
--
-- 1. ROLES. alum.role_grant: several roles per person per organisation, each with an optional scope.
--      owner           account owner (core.membership owner): implicit, not stored
--      office_admin    everything in the alumni office except gateway secrets (also: membership admin, old alum.team admin)
--      finance         campaigns, donations, receipts, gateway; sees donor PAN
--      chapter_admin   scope {"chapters":[ids]}: members, posts and events of those chapters
--      batch_admin     scope {"batches":[years], "programmes":["..."]}: verify and message those batches
--      moderator       the moderation queue only
--      viewer          read-only reports
--    Alumni (verified, pending, student) are NOT grants: they come from the alum.member row (alum.my_member).
--    alum.has_role(org, role): owner implies office_admin implies chapter_admin, batch_admin, moderator; finance = owner or a finance
--    grant; viewer = any office role at all. The old alum.team admin is an office_admin; the old alum.team editor is a viewer here and may write office data through is_staff (not settings, not the trail).
--    alum.role(org) keeps returning 'admin' | 'editor' | 'member' | null exactly (0293 person_access and the second-step gate depend on it):
--      admin  = platform owner, membership owner/admin, office_admin grant, old team admin
--      editor = every other office grant (finance, chapter_admin, batch_admin, moderator, viewer) and the old team editor
--      member = a verified alumnus. WRITE policies of later packages must call has_role / scope_ok, not role() alone (viewer reads as 'editor').
--    alum.is_staff(org) now means "may write alumni office data": admin, or an editor holding more than viewer/moderator.
--    alum.is_office(org) means "any office role at all" (reports and other read-only screens). Existing policies keep working;
--    viewers and moderators lose write access through them.
--    alum.scope_ok(org, chapter_id, batch_year): true for owner/office_admin, for a chapter_admin whose scope lists the chapter,
--    for a batch_admin whose scope lists the batch year.
-- 2. AUDIT TRAIL alum.audit_event (append-only, monthly partitions) on every alum table; a DDL event trigger attaches it (and the
--    read-only write guard from 0362) to every NEW alum table with org_id. Personal text is masked in the trail.
--    alum.audit_event(...) logs a view/export by hand. Bulk functions: set_config('alum.quiet','on',true) + one summary row.
-- 3. ACCESS LOG alum.access_event (append-only): reveals of phone/email/PAN/address, proof downloads, exports, receipts.
--    alum.log_access(org, kind, ref) writes one. Visible to owner and office_admin.
-- 4. CONTRACT STUBS: alum.notify(org, member, kind, ref) (package E fills it), alum.consent table skeleton.
begin;

-- ============================================================ 1. roles
create table if not exists alum.role_grant (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('office_admin', 'finance', 'chapter_admin', 'batch_admin', 'moderator', 'viewer')),
  scope      jsonb not null default '{}'::jsonb check (jsonb_typeof(scope) = 'object' and pg_column_size(scope) <= 4000),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index if not exists alum_role_grant_user on alum.role_grant (user_id);

create or replace function alum.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function alum.is_platform_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_owner po join auth.users u on lower(u.email) = lower(po.email) where u.id = auth.uid())
$$;

create or replace function alum.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and alum.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'office_admin' then
         exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'office_admin')
      or exists (select 1 from alum.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'admin')
    when 'finance' then alum.has_role(p_org, 'owner')
      or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'finance')
    when 'chapter_admin' then alum.has_role(p_org, 'office_admin')
      or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'chapter_admin')
    when 'batch_admin' then alum.has_role(p_org, 'office_admin')
      or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'batch_admin')
    when 'moderator' then alum.has_role(p_org, 'office_admin')
      or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'moderator')
    when 'viewer' then alum.has_role(p_org, 'office_admin')
      or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
      or exists (select 1 from alum.team t where t.org_id = p_org and t.user_id = auth.uid())
    else false end
$$;

-- admin / editor / member / null, same contract as 0057 + 0293b (second-step gate first).
create or replace function alum.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not alum.subscribed(p_org) then null
    when alum.is_platform_owner() then 'admin'
    else (
      with r as (
        select 'office_admin'::text x from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')
        union all select g.role from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
        union all select case t.role when 'admin' then 'office_admin' else 'legacy_editor' end from alum.team t where t.org_id = p_org and t.user_id = auth.uid())
      select case when exists (select 1 from r where x = 'office_admin') then 'admin'
                  when exists (select 1 from r) then 'editor'
                  when alum.my_member(p_org) is not null then 'member' end)
  end
$$;

-- may write alumni office data (members, events, news, jobs, donations in the old policies): not viewers or moderators alone
create or replace function alum.is_staff(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() or not alum.subscribed(p_org) then false
    when alum.is_platform_owner() then true
    else exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from alum.team t where t.org_id = p_org and t.user_id = auth.uid())
      or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role not in ('viewer', 'moderator'))
  end
$$;

-- any office role at all (reports and other read-only screens)
create or replace function alum.is_office(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (alum.is_platform_owner() and alum.subscribed(p_org) and not app.second_step_pending()) or alum.has_role(p_org, 'viewer')
$$;

-- fine scope of a chapter or batch admin (office_admin and owner are unscoped)
create or replace function alum.scope_ok(p_org uuid, p_chapter_id bigint, p_batch_year integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and alum.subscribed(p_org) and (
       alum.is_platform_owner()
    or alum.has_role(p_org, 'office_admin')
    or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'chapter_admin'
               and p_chapter_id is not null and g.scope -> 'chapters' @> to_jsonb(p_chapter_id))
    or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'batch_admin'
               and p_batch_year is not null and g.scope -> 'batches' @> to_jsonb(p_batch_year)))
$$;

create or replace function alum.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o.id from core.organisation o where o.status = 'active' and alum.role(o.id) is not null
$$;

-- All the person's office roles in one call (for the shell).
create or replace function alum.my_roles(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r), '{}') from unnest(array['owner', 'office_admin', 'finance', 'chapter_admin', 'batch_admin', 'moderator', 'viewer']) r
  where alum.has_role(p_org, r)
$$;

alter table alum.role_grant enable row level security;
drop policy if exists role_grant_read on alum.role_grant;
create policy role_grant_read on alum.role_grant for select to authenticated
  using (user_id = auth.uid() or alum.has_role(org_id, 'office_admin') or alum.has_role(org_id, 'owner'));

-- Give and take away. Only the owner makes an office admin; office admins give the other roles. Never the last admin.
create or replace function alum.grant_role(p_org uuid, p_email text, p_role text, p_scope jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid; v_scope jsonb := coalesce(p_scope, '{}'::jsonb);
begin
  if p_role not in ('office_admin', 'finance', 'chapter_admin', 'batch_admin', 'moderator', 'viewer') then raise exception 'Unknown role'; end if;
  if not (alum.has_role(p_org, 'owner') or (alum.has_role(p_org, 'office_admin') and p_role <> 'office_admin')) then
    raise exception 'Only the account owner can make an office admin; office admins give the other roles';
  end if;
  if p_role = 'finance' and not (alum.has_role(p_org, 'owner') or alum.has_role(p_org, 'finance')) then
    raise exception 'Only the account owner or a finance person can give the finance role';
  end if;
  if jsonb_typeof(v_scope) <> 'object' then raise exception 'Scope must be an object'; end if;
  if p_role = 'chapter_admin' and jsonb_typeof(v_scope -> 'chapters') is distinct from 'array' then raise exception 'Choose at least one chapter'; end if;
  if p_role = 'batch_admin' and jsonb_typeof(v_scope -> 'batches') is distinct from 'array' and jsonb_typeof(v_scope -> 'programmes') is distinct from 'array' then
    raise exception 'Choose at least one batch year or programme';
  end if;
  if p_role not in ('chapter_admin', 'batch_admin') then v_scope := '{}'::jsonb; end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'alumni') on conflict do nothing;
  insert into alum.role_grant (org_id, user_id, role, scope, granted_by) values (p_org, v_user, p_role, v_scope, auth.uid())
  on conflict (org_id, user_id, role) do update set scope = excluded.scope;
end $$;

create or replace function alum.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (alum.has_role(p_org, 'owner') or (alum.has_role(p_org, 'office_admin') and p_role <> 'office_admin')) then
    raise exception 'Only the account owner can remove an office admin; office admins remove the other roles';
  end if;
  if p_role = 'office_admin'
     and not exists (select 1 from alum.role_grant g where g.org_id = p_org and g.role = 'office_admin' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user)
     and not exists (select 1 from alum.team t where t.org_id = p_org and t.role = 'admin' and t.user_id <> p_user) then
    raise exception 'Keep at least one office admin';
  end if;
  delete from alum.role_grant where org_id = p_org and user_id = p_user and role = p_role;
  -- the old team rows are the same roles under their old names
  delete from alum.team where org_id = p_org and user_id = p_user and role = case p_role when 'office_admin' then 'admin' when 'legacy_editor' then 'editor' else '-' end;
end $$;

create or replace function alum.list_roles(p_org uuid)
returns table (user_id uuid, email text, name text, role text, scope jsonb, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, '{}'::jsonb, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active' and (alum.has_role(p_org, 'office_admin') or alum.has_role(p_org, 'owner'))
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.scope, g.granted_at
    from alum.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and (alum.has_role(p_org, 'office_admin') or alum.has_role(p_org, 'owner'))
  union all
  select t.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text,
         case t.role when 'admin' then 'office_admin' else 'legacy_editor' end, '{"legacy_team":true}'::jsonb, t.added_at
    from alum.team t join auth.users u on u.id = t.user_id
   where t.org_id = p_org and (alum.has_role(p_org, 'office_admin') or alum.has_role(p_org, 'owner'))
     and not (t.role = 'admin' and exists (select 1 from alum.role_grant g where g.org_id = t.org_id and g.user_id = t.user_id and g.role = 'office_admin'))
   order by 4, 3
$$;

-- People who can be named as staff in a picker (owner, admins and every grant holder).
create or replace function alum.staff_people(p_org uuid) returns table (user_id uuid, email text, name text, role text)
language sql stable security definer set search_path = '' as $$
  select x.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, case when bool_or(x.adm) then 'admin' else 'editor' end
    from (
      select g.user_id, g.role = 'office_admin' as adm from alum.role_grant g where g.org_id = p_org
      union all select t.user_id, t.role = 'admin' from alum.team t where t.org_id = p_org
      union all select m.user_id, true from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin')
    ) x join auth.users u on u.id = x.user_id
   where alum.has_role(p_org, 'viewer')
   group by x.user_id, u.email, u.raw_user_meta_data
$$;

-- 0293 person_access and the shared sign-in lookup learn about role_grant (live definitions patched in place).
do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('core.app_person_access(text,uuid,uuid,text)'::regprocedure);
  if d not like '%alum.role_grant%' then
    d2 := replace(d, 'or exists (select 1 from alum.member m where m.org_id = p_org and m.user_id = p_target and m.status = ''verified'');',
                     'or exists (select 1 from alum.member m where m.org_id = p_org and m.user_id = p_target and m.status = ''verified'')
         or exists (select 1 from alum.role_grant g where g.org_id = p_org and g.user_id = p_target);');
    d2 := replace(d2, 'or exists (select 1 from alum.team t where t.user_id = p_target and t.org_id <> p_org)',
                      'or exists (select 1 from alum.team t where t.user_id = p_target and t.org_id <> p_org) or exists (select 1 from alum.role_grant g where g.user_id = p_target and g.org_id <> p_org)');
    if d2 = d or d2 not like '%alum.role_grant%' then raise exception 'person_access patch did not apply'; end if;
    execute d2;
  end if;
  d := pg_get_functiondef('core.login_for_email(text)'::regprocedure);
  if d not like '%alum.role_grant%' then
    d2 := replace(d, 'or exists (select 1 from alum.team t where t.user_id = u.id)',
                     'or exists (select 1 from alum.team t where t.user_id = u.id) or exists (select 1 from alum.role_grant g where g.user_id = u.id)');
    if d2 = d then raise exception 'login_for_email patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

-- ============================================================ 1b. branding columns and the shell's one-call context
alter table alum.settings add column if not exists brand_name text check (brand_name is null or char_length(btrim(brand_name)) between 1 and 120);
alter table alum.settings add column if not exists logo_data text check (logo_data is null or (char_length(logo_data) <= 300000 and logo_data ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));
alter table alum.settings add column if not exists logo_version integer not null default 0;
alter table alum.settings add column if not exists colour text not null default '#1f2937' check (colour ~ '^#[0-9a-fA-F]{6}$');
alter table alum.settings add column if not exists org_kind text check (org_kind is null or org_kind in ('school', 'college', 'university', 'business', 'trust', 'other'));

create or replace function alum.settings_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if new.logo_data is distinct from old.logo_data then new.logo_version := old.logo_version + 1; end if;
  return new;
end $$;
drop trigger if exists settings_touch on alum.settings;
create trigger settings_touch before update on alum.settings for each row execute function alum.settings_touch();

create or replace function alum._sub(p_org uuid) returns core.subscription
language sql stable security definer set search_path = '' as $$
  select s from core.subscription s
  where s.org_id = p_org and s.product_code = 'alumni' and s.status in ('trial', 'active', 'past_due', 'paused')
  limit 1
$$;

-- Writable while on trial, or within 7 days after a paid period. Billing closes everything else (guard attached in 0362).
create or replace function alum.writable(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare s core.subscription;
begin
  s := alum._sub(p_org);
  if s.id is null then return true; end if;
  if s.status = 'paused' then return false; end if;
  if s.status = 'trial' and (s.trial_ends_at is null or s.trial_ends_at > now()) then return true; end if;
  if s.status = 'active' and (s.current_period_end is null or s.current_period_end + interval '7 days' > now()) then return true; end if;
  return false;
end $$;

-- The shell's one call: roles, the person's own alumnus record state, brand and billing.
create or replace function alum.my_context(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s alum.settings; sb core.subscription; v_pl core.plan; v_mstatus text;
begin
  if p_org not in (select alum.my_orgs()) then return null; end if;
  select * into s from alum.settings where org_id = p_org;
  sb := alum._sub(p_org);
  select * into v_pl from core.plan where id = sb.plan_id;
  select x.status into v_mstatus from alum.member x where x.org_id = p_org and x.user_id = auth.uid() limit 1;
  return jsonb_build_object(
    'role', alum.role(p_org), 'roles', to_jsonb(alum.my_roles(p_org)), 'set_up', s.org_id is not null, 'join_code', s.join_code,
    'member_id', alum.my_member(p_org), 'member_status', v_mstatus,
    'brand', jsonb_build_object('name', coalesce(s.brand_name, s.display_name, (select o.name from core.organisation o where o.id = p_org)),
                                'colour', coalesce(s.colour, '#1f2937'), 'has_logo', s.logo_data is not null, 'logo_version', coalesce(s.logo_version, 0)),
    'billing', jsonb_build_object('status', sb.status, 'writable', alum.writable(p_org), 'plan_name', v_pl.name,
                                  'trial_days_left', case when sb.status = 'trial' then greatest(0, ceil(extract(epoch from (sb.trial_ends_at - now())) / 86400))::int end,
                                  'platform_owner', alum.is_platform_owner()));
end $$;

create or replace function alum.my_org_list() returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select o.id, coalesce(s.brand_name, s.display_name, o.name)::text
  from alum.my_orgs() m(id) join core.organisation o on o.id = m.id left join alum.settings s on s.org_id = o.id
  order by 2
$$;

-- ============================================================ 2. audit trail
create sequence if not exists alum.audit_event_id_seq;
create table if not exists alum.audit_event (
  id         bigint not null default nextval('alum.audit_event_id_seq'),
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
alter sequence alum.audit_event_id_seq owned by alum.audit_event.id;
create table if not exists alum.audit_event_default partition of alum.audit_event default;
create index if not exists alum_audit_org_at on alum.audit_event (org_id, at desc, id desc);
create index if not exists alum_audit_entity on alum.audit_event (org_id, entity, entity_id, at desc);
create index if not exists alum_audit_actor on alum.audit_event (org_id, actor_id, at desc);

create or replace function alum.audit_ensure_partitions() returns void
language plpgsql security definer set search_path = '' as $$
declare m date; nm text;
begin
  for i in -1..14 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'audit_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('alum.' || nm) is null then
      perform set_config('alum.purge', 'on', true);
      execute format('create table alum.%I (like alum.audit_event including defaults including constraints)', nm);
      execute format('with moved as (delete from alum.audit_event_default where at >= %L and at < %L returning *) insert into alum.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table alum.audit_event attach partition alum.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('alum.purge', 'off', true);
    end if;
  end loop;
end $$;
select alum.audit_ensure_partitions();

create or replace function alum.audit_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and (current_setting('alum.purge', true) = 'on' or pg_trigger_depth() > 1) then return old; end if;
  raise exception 'The audit trail cannot be edited';
end $$;
drop trigger if exists audit_event_no_change on alum.audit_event;
create trigger audit_event_no_change before update or delete on alum.audit_event
  for each row execute function alum.audit_event_append_only();

create or replace function alum._ua_family(p text) returns text language sql immutable as $$
  select case when p is null or p = '' then null else
    (case when p ~* 'edg/' then 'Edge' when p ~* 'opr/|opera' then 'Opera' when p ~* 'samsungbrowser' then 'Samsung Internet'
          when p ~* 'chrome|crios' then 'Chrome' when p ~* 'firefox|fxios' then 'Firefox' when p ~* 'safari' then 'Safari'
          when p ~* 'node|undici|deno|bun' then 'Server' else 'Other browser' end)
    || ' on ' ||
    (case when p ~* 'android' then 'Android' when p ~* 'iphone|ipad|ios' then 'iPhone/iPad' when p ~* 'windows' then 'Windows'
          when p ~* 'mac os|macintosh' then 'Mac' when p ~* 'linux' then 'Linux' else 'unknown device' end) end
$$;

-- Credentials, contact details, PAN, addresses and free text are never copied into the trail.
create or replace function alum._mask(j jsonb) returns jsonb language sql immutable as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, case when k ~* '(password|secret|token|api_key|key_hash|credential|logo_data|^body$|^description$|^bio$|^answers$|^payload$|^reasons?$|^decision$|^comment$|^content$|^note$|^message$|^text_body$|^html_body$|^subject$|pan$|address|^email$|^phone$|_email$|_phone$|^config$|^raw$)' then to_jsonb('•••'::text) else v end), '{}'::jsonb)
       from jsonb_each(j) e(k, v)) end
$$;

-- The one writer. Not callable by users (the public wrappers check the caller first).
create or replace function alum._log(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text, p_label text,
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
  insert into alum.audit_event (org_id, actor_id, actor_name, kind, action, entity, entity_id, label, old_data, new_data, diff, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, p_kind, p_action, p_entity, left(p_entity_id, 80), left(p_label, 160), p_old, p_new, p_diff, p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, alum._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

create or replace function alum.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_diff jsonb;
begin
  if current_setting('alum.quiet', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(alum._mask(jsonb_build_object(k, o -> k)) -> k, alum._mask(jsonb_build_object(k, n -> k)) -> k)) into v_diff
      from jsonb_object_keys(n) k where k not in ('updated_at') and (n -> k) is distinct from (o -> k);
    if v_diff is null then return null; end if;
  end if;
  perform alum._log((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id'),
    coalesce(r ->> 'full_name', r ->> 'name', r ->> 'title', r ->> 'receipt_number', r ->> 'number', r ->> 'code', r ->> 'role', r ->> 'kind'),
    case when tg_op <> 'INSERT' then alum._mask(o) end, case when tg_op <> 'DELETE' then alum._mask(n) end, v_diff, null);
  return null;
end $$;

-- Attach the trail to a table with an org_id column. (Done automatically for new tables by the event trigger below.)
create or replace function alum.audit_attach(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists audit_change on %s', p_table);
  execute format('create trigger audit_change after insert or update or delete on %s for each row execute function alum.audit_change()', p_table);
end $$;

-- Public logger for views and exports (changes are logged by triggers).
create or replace function alum.audit_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text default null,
                                            p_label text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('view', 'export', 'refused', 'approval') then raise exception 'Only views, exports, refusals and approvals are logged by hand'; end if;
  if not alum.has_role(p_org, 'viewer') then return; end if;
  if p_kind = 'view' and exists (select 1 from alum.audit_event a where a.org_id = p_org and a.actor_id = auth.uid() and a.kind = 'view'
      and a.entity = p_entity and a.entity_id is not distinct from left(p_entity_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  perform alum._log(p_org, p_kind, p_action, left(p_entity, 60), p_entity_id, p_label, null, null, null, p_detail);
end $$;

-- every existing alum table (except the trail itself, the receipt counter, and partitions)
do $a$
declare t record;
begin
  for t in select c.oid::regclass as r from pg_class c
           where c.relnamespace = 'alum'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
             and c.relname not in ('audit_event', 'series', 'access_event') and c.relname not like 'audit_event\_%'
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) loop
    perform alum.audit_attach(t.r);
  end loop;
end $a$;

-- ============================================================ 3. access log
create table if not exists alum.access_event (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  actor_kind text not null default 'staff' check (actor_kind in ('staff', 'platform', 'system')),
  action     text not null check (action in ('view', 'download', 'export', 'reveal_contact', 'reveal_pan', 'reveal_address', 'proof_view', 'search', 'print', 'receipt', 'break_glass', 'other')),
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
create index if not exists alum_access_org_at on alum.access_event (org_id, at desc, id desc);
create index if not exists alum_access_entity on alum.access_event (org_id, entity, entity_id, at desc);

create or replace function alum.access_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'The access log cannot be edited';
end $$;
drop trigger if exists access_event_no_change on alum.access_event;
create trigger access_event_no_change before update or delete on alum.access_event
  for each row execute function alum.access_event_append_only();

-- CONTRACT: alum.log_access(org, kind, ref). kind is one of the actions above (anything else is stored as 'other'); ref is what was
-- touched, as 'entity:id' (for example 'member:123'). A repeated view of the same thing by the same person within 10 minutes is logged once.
create or replace function alum.log_access(p_org uuid, p_kind text, p_ref text default null, p_label text default null,
                                           p_reason text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare h jsonb; v_ip text; v_actor uuid := auth.uid(); v_name text; v_key text; v_dev text; v_plat boolean := alum.is_platform_owner();
        v_act text := case when p_kind in ('view', 'download', 'export', 'reveal_contact', 'reveal_pan', 'reveal_address', 'proof_view', 'search', 'print', 'receipt', 'break_glass') then p_kind else 'other' end;
        v_ent text := coalesce(nullif(split_part(coalesce(p_ref, ''), ':', 1), ''), 'record');
        v_id text := nullif(split_part(coalesce(p_ref, ''), ':', 2), '');
begin
  if v_actor is null or not (v_plat or alum.has_role(p_org, 'viewer')) then return; end if;
  if v_act in ('view', 'reveal_contact', 'reveal_pan', 'reveal_address') and exists (select 1 from alum.access_event a where a.org_id = p_org and a.actor_id = v_actor
      and a.action = v_act and a.entity = left(v_ent, 60) and a.entity_id is not distinct from left(v_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  begin h := current_setting('request.headers', true)::jsonb; exception when others then h := null; end;
  v_ip := coalesce(h ->> 'cf-connecting-ip', split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1));
  select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) into v_name from auth.users u where u.id = v_actor;
  v_key := h ->> 'x-campustwin-device';
  if v_key ~ '^[0-9a-f]{64}$' then
    select coalesce(d.name, 'Unnamed device') into v_dev from core.device d where d.user_id = v_actor and d.device_key_hash = v_key;
  end if;
  insert into alum.access_event (org_id, actor_id, actor_name, actor_kind, action, entity, entity_id, label, reason, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, case when v_plat and not alum.has_role(p_org, 'viewer') then 'platform' else 'staff' end, v_act, left(v_ent, 60),
          left(v_id, 80), left(p_label, 160), left(p_reason, 300), p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, alum._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

-- Server-side logger for routes that run with the service role (public exports, token downloads): no person, org given.
create or replace function alum._access_system(p_org uuid, p_action text, p_entity text, p_entity_id text, p_label text, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from core.organisation o where o.id = p_org) then return; end if;
  insert into alum.access_event (org_id, actor_kind, action, entity, entity_id, label, detail)
  values (p_org, 'system', case when p_action in ('view', 'download', 'export', 'reveal_contact', 'reveal_pan', 'reveal_address', 'proof_view', 'search', 'print', 'receipt', 'break_glass') then p_action else 'other' end,
          left(p_entity, 60), left(p_entity_id, 80), left(p_label, 160), p_detail);
end $$;

-- ============================================================ 4. contract stubs
-- Package E replaces this with the in-app bell. Called from definer functions and triggers, never by users.
create or replace function alum.notify(p_org uuid, p_member bigint, p_kind text, p_ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  return;
end $$;

-- DPDP consent log skeleton (package E fills the screens and withdrawal rules).
create table if not exists alum.consent (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  member_id  bigint not null,
  purpose    text not null check (purpose in ('directory', 'contact_sharing', 'communications', 'donor_recognition', 'photo_use', 'data_processing')),
  granted    boolean not null,
  version    text,
  at         timestamptz not null default now(),
  foreign key (org_id, member_id) references alum.member (org_id, id) on delete cascade
);
create index if not exists alum_consent_member on alum.consent (org_id, member_id, purpose, at desc);

-- ============================================================ 5. a table cannot be forgotten: new alum tables get the trail
create or replace function alum._autoattach() returns event_trigger
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  for o in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and schema_name = 'alum' loop
    if to_regclass(o.object_identity) is not null
       and (select not c.relispartition and c.relname not in ('audit_event', 'series', 'access_event') and c.relname not like 'audit_event\_%' from pg_class c where c.oid = o.objid)
       and exists (select 1 from pg_attribute a where a.attrelid = o.objid and a.attname = 'org_id' and not a.attisdropped) then
      perform alum.audit_attach(o.objid::regclass);
      if to_regprocedure('alum.attach_write_guard(regclass)') is not null then perform alum.attach_write_guard(o.objid::regclass); end if;
    end if;
  end loop;
end $$;
do $e$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'alum_autoattach') then
    create event trigger alum_autoattach on ddl_command_end when tag in ('CREATE TABLE') execute function alum._autoattach();
  end if;
exception when others then
  raise notice 'event trigger not created (%): builders must call alum.audit_attach / alum.attach_write_guard themselves', sqlerrm;
end $e$;

select alum.audit_attach('alum.consent');

-- ============================================================ 6. row security and grants
alter table alum.audit_event enable row level security;
alter table alum.access_event enable row level security;
alter table alum.consent enable row level security;

drop policy if exists audit_read on alum.audit_event;
create policy audit_read on alum.audit_event for select to authenticated
  using (alum.has_role(org_id, 'owner') or alum.has_role(org_id, 'office_admin'));
drop policy if exists access_read on alum.access_event;
create policy access_read on alum.access_event for select to authenticated
  using (alum.has_role(org_id, 'owner') or alum.has_role(org_id, 'office_admin'));
drop policy if exists consent_read on alum.consent;
create policy consent_read on alum.consent for select to authenticated
  using (member_id = alum.my_member(org_id) or alum.is_staff(org_id));
drop policy if exists consent_own_write on alum.consent;
create policy consent_own_write on alum.consent for insert to authenticated
  with check (member_id = alum.my_member(org_id));

revoke all on alum.audit_event, alum.access_event, alum.role_grant from anon, authenticated;
grant select on alum.audit_event, alum.access_event, alum.role_grant to authenticated;
grant all on alum.audit_event, alum.access_event, alum.role_grant to service_role;
revoke all on alum.consent from anon, authenticated;
grant select, insert on alum.consent to authenticated;
grant all on alum.consent to service_role;
grant usage, select on all sequences in schema alum to authenticated, service_role;

revoke execute on function alum._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb), alum._mask(jsonb), alum._ua_family(text),
  alum.audit_change(), alum._autoattach(), alum.audit_event_append_only(), alum.access_event_append_only(), alum.audit_ensure_partitions(),
  alum.audit_attach(regclass), alum._access_system(uuid, text, text, text, text, jsonb), alum.notify(uuid, bigint, text, text),
  alum._sub(uuid), alum.settings_touch() from public, anon, authenticated;
grant execute on function alum.audit_ensure_partitions(), alum._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb),
  alum._access_system(uuid, text, text, text, text, jsonb), alum.notify(uuid, bigint, text, text) to service_role;
revoke execute on function alum.has_role(uuid, text), alum.my_roles(uuid), alum.today(), alum.grant_role(uuid, text, text, jsonb), alum.revoke_role(uuid, uuid, text),
  alum.list_roles(uuid), alum.staff_people(uuid), alum.audit_event(uuid, text, text, text, text, text, jsonb),
  alum.log_access(uuid, text, text, text, text, jsonb), alum.my_orgs(), alum.role(uuid), alum.is_staff(uuid), alum.is_office(uuid),
  alum.scope_ok(uuid, bigint, integer), alum.is_platform_owner(), alum.writable(uuid), alum.my_context(uuid), alum.my_org_list() from public, anon;
grant execute on function alum.has_role(uuid, text), alum.my_roles(uuid), alum.today(), alum.grant_role(uuid, text, text, jsonb), alum.revoke_role(uuid, uuid, text),
  alum.list_roles(uuid), alum.staff_people(uuid), alum.audit_event(uuid, text, text, text, text, text, jsonb),
  alum.log_access(uuid, text, text, text, text, jsonb), alum.my_orgs(), alum.role(uuid), alum.is_staff(uuid), alum.is_office(uuid),
  alum.scope_ok(uuid, bigint, integer), alum.is_platform_owner(), alum.writable(uuid), alum.my_context(uuid), alum.my_org_list() to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
