-- =============================================================================
-- 0970: the institution's IT coordinator, across every Eternity product (owner, 10 Dec 2026).
-- "Settings and fixes, never data."
--
-- 1. The name. CampusTwin's "ERP Coordinator" (0263, 0263b, 0272) is now "IT Coordinator": the position title of existing
--    colleges/universities, the position seed, and every message in the database that names it. The marker is unchanged:
--    staff.erp_coordinator (schools) and the 'erp_coordinator' access type (positions). app.is_it_coordinator() is the new
--    name for app.is_erp_coordinator() (CampusTwin, this campus).
-- 2. One access type for every product. The coordinator is recognised per institution ACCOUNT (core.institution_account),
--    so one person covers CampusTwin, Finance, HR, Desk, Operations, Placement and Alumni of the same institution:
--      * a CampusTwin IT coordinator (tick or position) at any campus of the account, and
--      * core.it_coordinator: a person named directly (for institutions without CampusTwin, or a product login), set by
--        the account's main admin or a product owner (public.it_coordinator_set).
--    core.it_accounts()                accounts where the signed-in person is the IT coordinator (none while 2-step pending)
--    core.is_it_coordinator_org(org)   ... for the account of this organisation (any product)
--    public.it_is_coordinator(org)     the same, callable from the products' apps
--    core.it_protected_user(org, user) the head, the main/backup admin, an owner/admin login, another IT coordinator, or
--                                      the caller: the coordinator never helps or changes these
--    public.it_may_help(org, user)     may the caller give sign-in help (password link, 2-step reset, devices) to this login
--    core.it_access(org)               coordinator, head (CampusTwin head/management of that campus), main admin, or owner
--                                      login of the organisation: who opens the Issues page, the checker and tickets
-- 3. The coordinator gets NO data: nothing here adds them to any product's data roles. Each product lets them through
--    only in named settings/fix functions (roles and positions other than head/management/main admin, never their own;
--    sign-in help; settings; links; integrations; machines; gateway technical setup; imports).
-- 4. Campus links: an IT coordinator proposes (the main admin approves), like a product admin (core._link_caller).
-- 5. core.it_action_log: what a coordinator did in a product without its own log (sign-in help in products).
-- Self-test: scripts/test-0970.sql. Idempotent.
-- =============================================================================
begin;

-- ------------------------------------------------------------ 1. the name
update public.position_title set name = 'IT Coordinator' where access_type = 'erp_coordinator' and name = 'ERP Coordinator';

do $do$
declare r record; v text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app', 'core') and p.prokind = 'f'
              and (p.prosrc like '%ERP Coordinator%' or p.prosrc like '%ERP coordinator%')
              and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    v := pg_get_functiondef(r.oid);
    v := replace(replace(v, 'ERP Coordinator', 'IT Coordinator'), 'ERP coordinator', 'IT coordinator');
    execute v;
  end loop;
end $do$;

create or replace function app.is_it_coordinator() returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce(app.is_erp_coordinator(), false) $$;
revoke all on function app.is_it_coordinator() from public, anon;
grant execute on function app.is_it_coordinator() to authenticated, service_role;

-- ------------------------------------------------------------ found while building: the main-admin check answered NULL
-- (not false) for anyone else when the account has no backup admin ("uid in (main, null)"), so "if not main_admin then
-- refuse" let them through (campus_link_decide and friends). Rebased on 0884: always true or false.
create or replace function core.account_main_admin(p_account uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare a core.institution_account;
begin
  if p_account is null or auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return false; end if;
  select * into a from core.institution_account where id = p_account;
  if not found then return false; end if;
  if a.main_admin_user_id is not null or a.backup_admin_user_id is not null then
    return coalesce(auth.uid() = a.main_admin_user_id, false) or coalesce(auth.uid() = a.backup_admin_user_id, false);
  end if;
  return exists (select 1 from core.membership m
                  where m.org_id in (select core._account_top_orgs(p_account))
                    and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active');
end $$;

-- ------------------------------------------------------------ 2. named coordinators (any product)
create table if not exists core.it_coordinator (
  account_id uuid not null references core.institution_account(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (account_id, user_id)
);
create index if not exists it_coordinator_user on core.it_coordinator (user_id);
alter table core.it_coordinator enable row level security;
revoke all on core.it_coordinator from public, anon, authenticated;
grant all on core.it_coordinator to service_role;

create table if not exists core.it_action_log (
  id         bigint generated always as identity primary key,
  account_id uuid not null references core.institution_account(id) on delete cascade,
  org_id     uuid references core.organisation(id) on delete set null,
  actor_id   uuid,
  actor_name text,
  action     text not null check (char_length(action) between 1 and 60),
  target_id  uuid,
  label      text not null check (char_length(label) between 1 and 300),
  at         timestamptz not null default now()
);
create index if not exists it_action_log_account on core.it_action_log (account_id, at desc);
alter table core.it_action_log enable row level security;
revoke all on core.it_action_log from public, anon, authenticated;
grant all on core.it_action_log to service_role;

-- the CampusTwin staff records of a login (its profile, and every campus it is a member of)
create or replace function core._it_staff_of(p_user uuid) returns setof bigint
language sql stable security definer set search_path = '' as $$
  select p.staff_id from public.profile p where p.id = p_user and p.staff_id is not null
  union
  select m.staff_id from public.person_membership m where m.user_id = p_user and m.staff_id is not null
$$;

-- accounts where a login is a CampusTwin IT coordinator (school tick, or a current position)
create or replace function core._it_ct_accounts(p_user uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select distinct core.account_of_school(s.school_id)
    from public.staff s
   where s.id in (select core._it_staff_of(p_user)) and s.left_on is null
     and ((s.erp_coordinator and not public.is_higher_ed(s.school_id))
          or exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id
                      where sp.staff_id = s.id and t.access_type = 'erp_coordinator'
                        and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date
                        and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)))
$$;

create or replace function core._it_accounts_of(p_user uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select c.account_id from core.it_coordinator c where c.user_id = p_user
  union
  select a from core._it_ct_accounts(p_user) a where a is not null
$$;

create or replace function core.it_accounts() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a from core._it_accounts_of(auth.uid()) a where auth.uid() is not null and not app.second_step_pending()
$$;

create or replace function core.is_it_coordinator_org(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and coalesce(core.account_of_org(p_org) in (select core.it_accounts()), false)
$$;

create or replace function public.it_is_coordinator(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select core.is_it_coordinator_org(p_org) $$;

-- the head of a CampusTwin campus (principal, management, a head or governing position)
create or replace function core._it_is_ct_head(p_user uuid, p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff s
     where s.id in (select core._it_staff_of(p_user)) and s.left_on is null
       and s.school_id in (select core.account_schools(p_account))
       and (s.role in ('principal', 'management')
            or exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id
                        where sp.staff_id = s.id and t.access_type in ('head', 'governing')
                          and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date
                          and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date))))
$$;

-- people the coordinator never helps or changes
create or replace function core.it_protected_user(p_org uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with a as (select core.account_of_org(p_org) id)
  select p_user is null or p_user = auth.uid()
      or exists (select 1 from a join core.institution_account x on x.id = a.id where p_user in (x.main_admin_user_id, x.backup_admin_user_id))
      or exists (select 1 from a join core.organisation o on o.account_id = a.id join core.membership m on m.org_id = o.id
                  where m.user_id = p_user and m.role in ('owner', 'admin') and m.status = 'active')
      or (select a.id from a) in (select core._it_accounts_of(p_user))
      or coalesce(core._it_is_ct_head(p_user, (select a.id from a)), false)
$$;

-- the login belongs to this institution (a member of one of its organisations, or a person on a campus of it)
create or replace function core._it_user_in_account(p_account uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.membership m join core.organisation o on o.id = m.org_id where o.account_id = p_account and m.user_id = p_user)
      or exists (select 1 from public.profile p where p.id = p_user and coalesce(p.active_campus_id, p.school_id) in (select core.account_schools(p_account)))
      or exists (select 1 from public.person_membership m where m.user_id = p_user and m.school_id in (select core.account_schools(p_account)))
$$;

-- may the caller give sign-in help to this login? {ok} or {error}
create or replace function public.it_may_help(p_org uuid, p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_main boolean;
begin
  if auth.uid() is null or v_acc is null then return jsonb_build_object('error', 'Not allowed.'); end if;
  v_main := core.account_main_admin(v_acc);
  if not (v_main or core.is_it_coordinator_org(p_org)) then
    return jsonb_build_object('error', 'Only the IT coordinator or the main admin can do this.');
  end if;
  if p_user is null or not core._it_user_in_account(v_acc, p_user) then return jsonb_build_object('error', 'This login is not at your institution.'); end if;
  if p_user = auth.uid() then return jsonb_build_object('error', 'Use your own account settings for your own login.'); end if;
  if not v_main and core.it_protected_user(p_org, p_user) then
    return jsonb_build_object('error', 'The head, the main admin, owner logins and other IT coordinators are helped by the main admin only.');
  end if;
  return jsonb_build_object('ok', true, 'main_admin', v_main);
end $$;

-- who opens the Issues page, the "why can't they see it" checker and tickets to Eternity
create or replace function core.it_access(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and not app.second_step_pending() and p_org is not null and (
       core.is_it_coordinator_org(p_org)
    or coalesce(core.account_main_admin(core.account_of_org(p_org)), false)
    or exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.role in ('owner', 'admin') and m.status = 'active')
    or coalesce(core._it_is_ct_head(auth.uid(), core.account_of_org(p_org)), false))
$$;

-- a product writes one line about what the coordinator did (service role: the apps call it after the action)
create or replace function core.it_log(p_org uuid, p_actor uuid, p_action text, p_target uuid, p_label text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email) into v_name from auth.users u where u.id = p_actor;
  insert into core.it_action_log (account_id, org_id, actor_id, actor_name, action, target_id, label)
  values (core.account_of_org(p_org), p_org, p_actor, v_name, left(p_action, 60), p_target, left(p_label, 300));
end $$;

-- name or remove an IT coordinator for the whole account (main admin, or an owner login of a product organisation of it)
create or replace function public.it_coordinator_set(p_org uuid, p_email text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_user uuid;
begin
  if v_acc is null or auth.uid() is null or app.second_step_pending() then return jsonb_build_object('error', 'Not allowed.'); end if;
  if not (core.account_main_admin(v_acc)
          or exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active')) then
    return jsonb_build_object('error', 'Only the main admin or the account owner chooses the IT coordinator.');
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then return jsonb_build_object('error', 'No login with this email. Ask them to sign in once first.'); end if;
  if v_user = auth.uid() then return jsonb_build_object('error', 'Choose someone else: you can''t make yourself the IT coordinator.'); end if;
  if not core._it_user_in_account(v_acc, v_user) then return jsonb_build_object('error', 'This login is not at your institution. Add them to the team first.'); end if;
  if coalesce(p_on, false) then
    insert into core.it_coordinator (account_id, user_id, granted_by) values (v_acc, v_user, auth.uid()) on conflict do nothing;
  else
    delete from core.it_coordinator where account_id = v_acc and user_id = v_user;
  end if;
  insert into core.it_action_log (account_id, org_id, actor_id, actor_name, action, target_id, label)
  select v_acc, p_org, auth.uid(), (select u.email from auth.users u where u.id = auth.uid()),
         case when p_on then 'it coordinator added' else 'it coordinator removed' end, v_user,
         case when p_on then 'Made ' else 'Removed ' end || lower(btrim(p_email)) || case when p_on then ' the IT coordinator' else ' as IT coordinator' end;
  return jsonb_build_object('ok', true);
end $$;

-- the account's IT coordinators (named here, and CampusTwin ones), for the people who may see them
create or replace function public.it_coordinators(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org);
begin
  if not core.it_access(p_org) then return jsonb_build_object('error', 'Not allowed.'); end if;
  return jsonb_build_object(
    'can_choose', core.account_main_admin(v_acc)
       or exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active'),
    'named', coalesce((select jsonb_agg(jsonb_build_object('email', u.email, 'since', c.granted_at) order by u.email)
                         from core.it_coordinator c join auth.users u on u.id = c.user_id where c.account_id = v_acc), '[]'::jsonb),
    'campustwin', coalesce((select jsonb_agg(distinct s.full_name)
                              from public.staff s
                             where s.school_id in (select core.account_schools(v_acc)) and s.left_on is null
                               and ((s.erp_coordinator and not public.is_higher_ed(s.school_id))
                                    or exists (select 1 from public.staff_position sp join public.position_title t on t.id = sp.title_id
                                                where sp.staff_id = s.id and t.access_type = 'erp_coordinator'
                                                  and sp.starts_on <= (now() at time zone 'Asia/Kolkata')::date
                                                  and (sp.ends_on is null or sp.ends_on >= (now() at time zone 'Asia/Kolkata')::date)))), '[]'::jsonb));
end $$;

-- the shells: is this login the IT coordinator here, and what may they open
create or replace function public.it_my_context(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('it', core.is_it_coordinator_org(p_org), 'desk', core.it_access(p_org),
                            'main_admin', coalesce(core.account_main_admin(core.account_of_org(p_org)), false))
$$;

-- ------------------------------------------------------------ 4. campus links: the coordinator proposes, the main admin approves
do $do$
declare v text; n int;
begin
  v := pg_get_functiondef('core._link_caller(text,uuid)'::regprocedure);
  n := (length(v) - length(replace(v, '  main := account is not null and core.account_main_admin(account);', ''))) / length('  main := account is not null and core.account_main_admin(account);');
  if n <> 1 then raise exception 'patch anchor for _link_caller found % times', n; end if;
  if v not like '%core.it_accounts()%' then
    v := replace(v, '  main := account is not null and core.account_main_admin(account);',
      '  main := account is not null and core.account_main_admin(account);' || chr(10)
      || '  -- the IT coordinator proposes like a product admin; the main admin still approves (0970)' || chr(10)
      || '  if not admin and account is not null and account in (select core.it_accounts()) then admin := true; end if;');
    execute v;
  end if;
end $do$;

-- ------------------------------------------------------------ grants
revoke all on function core._it_staff_of(uuid), core._it_ct_accounts(uuid), core._it_accounts_of(uuid), core._it_is_ct_head(uuid, uuid),
  core._it_user_in_account(uuid, uuid), core.it_accounts(), core.is_it_coordinator_org(uuid), core.it_protected_user(uuid, uuid),
  core.it_access(uuid), core.it_log(uuid, uuid, text, uuid, text) from public, anon, authenticated;
grant execute on function core.it_accounts(), core.is_it_coordinator_org(uuid), core.it_protected_user(uuid, uuid), core.it_access(uuid),
  core.it_log(uuid, uuid, text, uuid, text) to service_role;
revoke all on function public.it_is_coordinator(uuid), public.it_may_help(uuid, uuid), public.it_coordinator_set(uuid, text, boolean),
  public.it_coordinators(uuid), public.it_my_context(uuid) from public, anon;
grant execute on function public.it_is_coordinator(uuid), public.it_may_help(uuid, uuid), public.it_coordinator_set(uuid, text, boolean),
  public.it_coordinators(uuid), public.it_my_context(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
