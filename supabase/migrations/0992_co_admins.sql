-- 0992 One main admin plus any number of co-admins (owner, 12 Dec 2026). Replaces the single backup admin of 0883.
--
-- Co-admins have every power of the main admin (campus and group link approvals, web address, official email domains,
-- naming the IT coordinator, account-wide settings: everything behind core.account_main_admin). Reserved for the main
-- admin alone: adding / removing co-admins, handing over the main admin role, closing or restoring the institution
-- (0930 already checks main_admin_user_id = the caller). Co-admins cannot remove each other.
--
-- core.account_co_admin                 the co-admins (account, login, added by, when). Closed to clients.
-- core.account_main_admin(account)      main admin OR co-admin (true / false, never NULL: 0970)
-- core.account_is_main_admin(account)   THE main admin only (reserved actions); core._account_is_main is kept as an alias
-- public.account_co_admin_add / _remove main admin only. A co-admin must be a login of the account (owner or admin) on one
--                                       of the account's official email domains (0988 core._email_official).
-- public.account_admins                 now returns main, co_admins, me_main, me_admin, candidates, notices
-- public.account_admin_set_backup       removed (replaced by the two above)
-- core.account_set_admins(account, main email, co-admin emails[], actor)   console (platform owner): sets both
-- core.account_main_admin_transfer      console: the platform owner OR the support officer (customer success) assigned to the
--                                       institution moves the main admin role (reason required, new main on an official email
--                                       domain); logged in core.account_admin_log (with the reason) and in the institution's
--                                       access log as "CampusTwin Support: <name>"; the outgoing main, the incoming main and
--                                       every co-admin get a notice (core.account_notice, shown on the main admin screen, and a
--                                       CampusTwin notification for their staff record). The IT coordinator has no way in.
-- Backup admins: migrated to co-admin rows. core.institution_account.backup_admin_user_id stays as a frozen, read-only
--   legacy column (nothing reads or writes it any more); the 0883 log trigger still fires if someone writes it by hand.
-- Also patched to use co-admins instead of the backup: web address (0901), grievance overdue notice (0905), IT protected
--   people (0970), IT "send to the main admin" (0971).
-- Self-test: scripts/test-0992.sql. Idempotent.
begin;

-- ------------------------------------------------------------ 1. the table
create table if not exists core.account_co_admin (
  account_id uuid not null references core.institution_account(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  added_by   uuid,
  added_at   timestamptz not null default now(),
  primary key (account_id, user_id)
);
create index if not exists account_co_admin_user on core.account_co_admin (user_id);
alter table core.account_co_admin enable row level security;
alter table core.account_co_admin force row level security;
drop policy if exists account_co_admin_closed on core.account_co_admin;
create policy account_co_admin_closed on core.account_co_admin as restrictive for all to anon, authenticated using (false) with check (false);
revoke all on core.account_co_admin from public, anon, authenticated;
grant all on core.account_co_admin to service_role;
comment on column core.institution_account.backup_admin_user_id is 'LEGACY (0992): migrated to core.account_co_admin; nothing reads or writes this any more.';

alter table core.account_admin_log add column if not exists reason text;
alter table core.account_admin_log drop constraint if exists account_admin_log_field_check;
alter table core.account_admin_log add constraint account_admin_log_field_check check (field in ('main', 'backup', 'co_admin'));

-- a notice for a login about a change to the account's admins
create table if not exists core.account_notice (
  id         bigint generated always as identity primary key,
  account_id uuid not null references core.institution_account(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  title      text not null,
  body       text not null,
  at         timestamptz not null default now()
);
create index if not exists account_notice_user on core.account_notice (user_id, at desc);
alter table core.account_notice enable row level security;
alter table core.account_notice force row level security;
drop policy if exists account_notice_closed on core.account_notice;
create policy account_notice_closed on core.account_notice as restrictive for all to anon, authenticated using (false) with check (false);
revoke all on core.account_notice from public, anon, authenticated;
grant all on core.account_notice to service_role;

insert into comms.notification_event_type (key, label, urgent, channels, sort) values
  ('account_admin_changed', 'The institution''s main admin changed', true, '{}', 926)
on conflict (key) do nothing;

-- ------------------------------------------------------------ 2. the log: main changes carry the reason, co-admin changes are logged
create or replace function core._account_admin_logged() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_email text := nullif(current_setting('core.actor_email', true), ''); v_reason text := nullif(current_setting('core.actor_reason', true), '');
begin
  if new.main_admin_user_id is distinct from old.main_admin_user_id then
    insert into core.account_admin_log (account_id, field, from_user, to_user, by_user, by_email, reason)
    values (new.id, 'main', old.main_admin_user_id, new.main_admin_user_id, auth.uid(), v_email, v_reason);
  end if;
  if new.backup_admin_user_id is distinct from old.backup_admin_user_id then
    insert into core.account_admin_log (account_id, field, from_user, to_user, by_user, by_email)
    values (new.id, 'backup', old.backup_admin_user_id, new.backup_admin_user_id, auth.uid(), v_email);
  end if;
  return null;
end $$;

-- added: to_user = the co-admin; removed: from_user = the co-admin
create or replace function core._co_admin_logged() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_email text := coalesce(nullif(current_setting('core.actor_email', true), ''), (select u.email from auth.users u where u.id = auth.uid()));
begin
  if tg_op = 'INSERT' then
    insert into core.account_admin_log (account_id, field, from_user, to_user, by_user, by_email)
    values (new.account_id, 'co_admin', null, new.user_id, coalesce(auth.uid(), new.added_by), v_email);
  elsif exists (select 1 from core.institution_account a where a.id = old.account_id) then
    insert into core.account_admin_log (account_id, field, from_user, to_user, by_user, by_email)
    values (old.account_id, 'co_admin', old.user_id, null, auth.uid(), v_email);
  end if;
  return null;
end $$;
drop trigger if exists co_admin_logged on core.account_co_admin;
create trigger co_admin_logged after insert or delete on core.account_co_admin for each row execute function core._co_admin_logged();

-- ------------------------------------------------------------ 3. backup admins become co-admins (logged as the migration)
select set_config('core.actor_email', 'migration 0992', true);
insert into core.account_co_admin (account_id, user_id)
select a.id, a.backup_admin_user_id from core.institution_account a
 where a.backup_admin_user_id is not null and a.backup_admin_user_id is distinct from a.main_admin_user_id
on conflict do nothing;
select set_config('core.actor_email', '', true);

-- ------------------------------------------------------------ 4. the checks
-- main admin OR co-admin. Always true or false.
create or replace function core.account_main_admin(p_account uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare a core.institution_account;
begin
  if p_account is null or auth.uid() is null or app.second_step_pending() or core.link_is_platform_owner() then return false; end if;
  select * into a from core.institution_account where id = p_account;
  if not found then return false; end if;
  if a.main_admin_user_id is not null or exists (select 1 from core.account_co_admin c where c.account_id = p_account) then
    return coalesce(auth.uid() = a.main_admin_user_id, false)
        or exists (select 1 from core.account_co_admin c where c.account_id = p_account and c.user_id = auth.uid());
  end if;
  return exists (select 1 from core.membership m
                  where m.org_id in (select core._account_top_orgs(p_account))
                    and m.user_id = auth.uid() and m.role = 'owner' and m.status = 'active');
end $$;

-- THE main admin only (reserved actions). While the account has no explicit main admin and no co-admin, the inferred one.
create or replace function core.account_is_main_admin(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select case
            when a.main_admin_user_id is not null then coalesce(a.main_admin_user_id = auth.uid(), false) and not app.second_step_pending()
            when exists (select 1 from core.account_co_admin c where c.account_id = a.id) then false
            else core.account_main_admin(a.id) end
          from core.institution_account a where a.id = p_account), false)
$$;
create or replace function core._account_is_main(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select core.account_is_main_admin(p_account) $$;

-- ------------------------------------------------------------ 5. product screens
create or replace function public.account_admins(p_product text, p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c record; a core.institution_account; v_me boolean;
begin
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null then return null; end if;
  select * into a from core.institution_account where id = c.account;
  v_me := core.account_is_main_admin(a.id);
  return jsonb_build_object(
    'main', core._account_person(a.main_admin_user_id),
    'co_admins', coalesce((select jsonb_agg(core._account_person(x.user_id) order by x.added_at) from core.account_co_admin x where x.account_id = a.id), '[]'::jsonb),
    'me_main', v_me,
    'me_admin', core.account_main_admin(a.id),
    'candidates', case when v_me then coalesce((
        select jsonb_agg(core._account_person(x) order by core._account_person(x) ->> 'name')
          from core._account_admin_candidates(a.id) x), '[]'::jsonb) else '[]'::jsonb end,
    'notices', coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'body', n.body, 'at', n.at) order by n.at desc)
          from (select * from core.account_notice z where z.account_id = a.id and z.user_id = auth.uid() and z.at > now() - interval '60 days'
                 order by z.at desc limit 10) n), '[]'::jsonb));
end $$;

create or replace function public.account_admin_handover(p_product text, p_org uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null or not core.account_is_main_admin(c.account) then return jsonb_build_object('error', 'Only the main admin can hand over.'); end if;
  if p_user is null or p_user not in (select core._account_admin_candidates(c.account)) then
    return jsonb_build_object('error', 'Choose an owner or admin of this institution.'); end if;
  delete from core.account_co_admin where account_id = c.account and user_id = p_user;   -- the new main admin is no longer a co-admin
  update core.institution_account set main_admin_user_id = p_user where id = c.account;
  return jsonb_build_object('ok', true);
end $$;

drop function if exists public.account_admin_set_backup(text, uuid, uuid);

create or replace function public.account_co_admin_add(p_product text, p_org uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record; v_user uuid; v_email text := lower(btrim(coalesce(p_email, ''))); v_login text;
begin
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null or not core.account_is_main_admin(c.account) then return jsonb_build_object('error', 'Only the main admin can add co-admins.'); end if;
  if v_email = '' then return jsonb_build_object('error', 'Enter the co-admin''s email.'); end if;
  select u.id, lower(u.email) into v_user, v_login from auth.users u where lower(u.email) = v_email;
  if v_user is null then return jsonb_build_object('error', 'No login with that email. They need an owner or admin login in this institution first.'); end if;
  if v_user = (select a.main_admin_user_id from core.institution_account a where a.id = c.account) then
    return jsonb_build_object('error', 'This person is already the main admin.'); end if;
  if v_user not in (select core._account_admin_candidates(c.account)) then
    return jsonb_build_object('error', 'Choose an owner or admin of this institution.'); end if;
  if not exists (select 1 from core.official_domain d where d.account_id = c.account) then
    return jsonb_build_object('error', 'Add the institution''s official email domains first (Settings, Official email domains).'); end if;
  if not core._email_official(c.account, v_login) then
    return jsonb_build_object('error', 'Co-admins need the institution''s own email address (for example name@college.edu), not a personal email.'); end if;
  insert into core.account_co_admin (account_id, user_id, added_by) values (c.account, v_user, auth.uid()) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.account_co_admin_remove(p_product text, p_org uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  select * into c from core._link_caller(p_product, p_org);
  if c.account is null or not core.account_is_main_admin(c.account) then return jsonb_build_object('error', 'Only the main admin can remove co-admins.'); end if;
  delete from core.account_co_admin where account_id = c.account and user_id = p_user;
  if not found then return jsonb_build_object('error', 'This person is not a co-admin.'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ 6. console (service role)
drop function if exists core.account_set_admins(uuid, text, text, text);
create or replace function core.account_set_admins(p_account uuid, p_main_email text, p_co_emails text[], p_actor_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_main uuid; v_co uuid[] := '{}'; v_u uuid; x text; v_login text;
begin
  if not exists (select 1 from core.institution_account where id = p_account) then raise exception 'Account not found'; end if;
  select id into v_main from auth.users where lower(email) = lower(btrim(coalesce(p_main_email, '')));
  if v_main is null then raise exception 'No login with that main admin email'; end if;
  foreach x in array coalesce(p_co_emails, '{}') loop
    x := lower(btrim(coalesce(x, '')));
    if x = '' then continue; end if;
    select id, lower(email) into v_u, v_login from auth.users where lower(email) = x;
    if v_u is null then raise exception 'No login with the co-admin email %', x; end if;
    if v_u = v_main then raise exception 'The main admin cannot also be a co-admin'; end if;
    if exists (select 1 from core.official_domain d where d.account_id = p_account) and not core._email_official(p_account, v_login) then
      raise exception 'Co-admin % is not on the institution''s official email domains', x; end if;
    if not (v_u = any (v_co)) then v_co := v_co || v_u; end if;
  end loop;
  perform set_config('core.actor_email', coalesce(p_actor_email, ''), true);
  update core.institution_account set main_admin_user_id = v_main where id = p_account;
  delete from core.account_co_admin where account_id = p_account and not (user_id = any (v_co));
  insert into core.account_co_admin (account_id, user_id) select p_account, u from unnest(v_co) u on conflict do nothing;
  perform set_config('core.actor_email', '', true);
end $$;

drop function if exists core.account_admins_list();
create or replace function core.account_admins_list() returns table (account_id uuid, main_email text, co_admin_emails text[])
language sql stable security definer set search_path = '' as $$
  select a.id, mu.email::text,
         coalesce((select array_agg(u.email::text order by c.added_at) from core.account_co_admin c join auth.users u on u.id = c.user_id where c.account_id = a.id), '{}')
    from core.institution_account a left join auth.users mu on mu.id = a.main_admin_user_id
$$;

-- a notice to one login (account notice, plus a CampusTwin notification on their staff record at the account's campuses)
create or replace function core._admin_notice(p_account uuid, p_user uuid, p_title text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare s bigint; st bigint;
begin
  if p_user is null then return; end if;
  insert into core.account_notice (account_id, user_id, title, body) values (p_account, p_user, p_title, p_body);
  for s in select core.account_schools(p_account) loop
    for st in select z from core._it_staff_of(p_user) z where exists (select 1 from public.staff f where f.id = z and f.school_id = s) loop
      perform public.notify_safe(s, 'account_admin_changed', 'acc_admin:' || p_account || ':' || p_user || ':' || extract(epoch from now())::bigint,
                                 null, st, null, '{}'::jsonb, p_title, left(p_body, 300), null);
    end loop;
  end loop;
end $$;

-- Customer success (the support officer assigned to the institution) or the platform owner moves the main admin role.
create or replace function core.account_main_admin_transfer(p_account uuid, p_new_email text, p_reason text, p_actor_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old uuid; v_new uuid; v_login text; v_reason text := btrim(coalesce(p_reason, '')); v_name text := core._csm_name(p_actor_email);
        v_officer bigint := core._csm_officer(p_actor_email); v_inst text; s bigint; u uuid; v_co uuid[];
begin
  if p_account is null or p_account not in (select core._csm_accounts(p_actor_email)) then
    return jsonb_build_object('error', 'You are not assigned to this institution.'); end if;
  if char_length(v_reason) < 5 then return jsonb_build_object('error', 'Give the reason (for example, the main admin has left).'); end if;
  select a.main_admin_user_id, a.name into v_old, v_inst from core.institution_account a where a.id = p_account;
  select id, lower(email) into v_new, v_login from auth.users where lower(email) = lower(btrim(coalesce(p_new_email, '')));
  if v_new is null then return jsonb_build_object('error', 'No login with that email.'); end if;
  if v_new is not distinct from v_old then return jsonb_build_object('error', 'This person is already the main admin.'); end if;
  if not exists (select 1 from core.official_domain d where d.account_id = p_account) then
    return jsonb_build_object('error', 'The institution has no official email domains set yet.'); end if;
  if not core._email_official(p_account, v_login) then
    return jsonb_build_object('error', 'The new main admin must use the institution''s own email address.'); end if;
  select coalesce(array_agg(c.user_id), '{}') into v_co from core.account_co_admin c where c.account_id = p_account and c.user_id <> v_new;
  perform set_config('core.actor_email', left(v_name, 200), true);
  perform set_config('core.actor_reason', left(v_reason, 500), true);
  delete from core.account_co_admin where account_id = p_account and user_id = v_new;
  update core.institution_account set main_admin_user_id = v_new where id = p_account;
  perform set_config('core.actor_email', '', true);
  perform set_config('core.actor_reason', '', true);
  for s in select core.account_schools(p_account) loop
    perform app.support_log(s, 'change', 'changed', 'main_admin', 'Main admin changed by ' || v_name,
      jsonb_build_object('reason', v_reason, 'from', core._account_person(v_old) ->> 'email', 'to', v_login), v_officer);
  end loop;
  perform core._admin_notice(p_account, v_old, 'You are no longer the main admin of ' || v_inst,
    v_name || ' moved the main admin role to ' || v_login || '. Reason: ' || v_reason);
  perform core._admin_notice(p_account, v_new, 'You are now the main admin of ' || v_inst,
    v_name || ' made you the main admin. Reason: ' || v_reason);
  foreach u in array v_co loop
    perform core._admin_notice(p_account, u, 'The main admin of ' || v_inst || ' changed',
      v_name || ' moved the main admin role to ' || v_login || '. Reason: ' || v_reason);
  end loop;
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------------------ 7. other users of the backup admin / the strict check
create function pg_temp._p(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $p$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', '');
begin
  if position(p_find in d) = 0 then
    if position(p_repl in d) > 0 then return; end if;
    raise exception 'patch anchor missing in %', p_sig;
  end if;
  execute replace(d, p_find, p_repl);
end $p$;

-- web address (0901): the main admin or a co-admin
select pg_temp._p('public.web_address_get(text,uuid)'::regprocedure, 'core._account_is_main(t.account)', 'core.account_main_admin(t.account)');
select pg_temp._p('public.web_address_set(text,uuid,text)'::regprocedure, 'core._account_is_main(t.account)', 'core.account_main_admin(t.account)');
select pg_temp._p('public.web_address_set(text,uuid,text)'::regprocedure, 'Only the main admin can change', 'Only the main admin or a co-admin can change');
select pg_temp._p('public.web_address_remove(text,uuid)'::regprocedure, 'core._account_is_main(t.account)', 'core.account_main_admin(t.account)');
select pg_temp._p('public.web_address_remove(text,uuid)'::regprocedure, 'Only the main admin can change', 'Only the main admin or a co-admin can change');
select pg_temp._p('public.web_address_choose(text,uuid,boolean,boolean)'::regprocedure, 'core._account_is_main(t.account)', 'core.account_main_admin(t.account)');
select pg_temp._p('public.web_address_choose(text,uuid,boolean,boolean)'::regprocedure, 'Only the main admin can change', 'Only the main admin or a co-admin can change');

-- grievance overdue notice for a confidential case (0905)
select pg_temp._p('desk.grievance_sweep()'::regprocedure,
  'select a.main_admin_user_id, a.backup_admin_user_id into v_main, v_backup from core.institution_account a',
  'select a.main_admin_user_id into v_main from core.institution_account a');
select pg_temp._p('desk.grievance_sweep()'::regprocedure,
  'for u in select z from unnest(array[v_main, v_backup]) z where z is not null',
  'for u in select z from unnest(array[v_main]) z where z is not null union select c.user_id from core.account_co_admin c where c.account_id = core.account_of_org(r.org_id)');

-- IT coordinator: people they never help (0970), "send to the main admin" (0971)
select pg_temp._p('core.it_protected_user(uuid,uuid)'::regprocedure,
  'where p_user in (x.main_admin_user_id, x.backup_admin_user_id))',
  'where p_user = x.main_admin_user_id or exists (select 1 from core.account_co_admin c where c.account_id = x.id and c.user_id = p_user))');
select pg_temp._p('core._it_owner_staff(bigint,jsonb)'::regprocedure,
  'select core._it_staff_of(a.main_admin_user_id) union select core._it_staff_of(a.backup_admin_user_id))',
  'select core._it_staff_of(a.main_admin_user_id) union select core._it_staff_of(c.user_id) from core.account_co_admin c where c.account_id = a.id)');

-- ------------------------------------------------------------ grants
revoke all on function core._account_admin_logged(), core._co_admin_logged(), core._account_is_main(uuid), core.account_is_main_admin(uuid),
  core.account_set_admins(uuid, text, text[], text), core.account_admins_list(), core._admin_notice(uuid, uuid, text, text),
  core.account_main_admin_transfer(uuid, text, text, text) from public, anon, authenticated;
grant execute on function core.account_main_admin(uuid), core.account_is_main_admin(uuid), core.account_set_admins(uuid, text, text[], text),
  core.account_admins_list(), core.account_main_admin_transfer(uuid, text, text, text) to service_role;
revoke all on function public.account_admins(text, uuid), public.account_admin_handover(text, uuid, uuid),
  public.account_co_admin_add(text, uuid, text), public.account_co_admin_remove(text, uuid, uuid) from public, anon;
grant execute on function public.account_admins(text, uuid), public.account_admin_handover(text, uuid, uuid),
  public.account_co_admin_add(text, uuid, text), public.account_co_admin_remove(text, uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
