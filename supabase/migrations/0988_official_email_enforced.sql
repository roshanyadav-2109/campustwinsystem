-- 0988 Office work needs the institution's own email, in every product (owner, 12 Dec 2026).
--
-- Office staff and wardens use the institution's COMMON / POSITION accounts on its own domain (office@college.edu, accounts@college.edu,
-- warden.boyshostel@college.edu), never a personal address (gmail.com, yahoo, outlook ...) and never a domain that is not the institution's.
--
-- 1. ONE LIST PER INSTITUTION ACCOUNT: core.official_domain (account_id, domain), used by every product. It replaces Desk's per-organisation
--    list of 0985: desk.official_domain becomes a view over the account list (organisation -> its account), so Desk's email matching, its
--    settings call (public.desk_official_domains / _set) and test-0985 keep working. The same refusal list of public mail domains applies.
--    Set by the main admin or the IT coordinator (public.official_domains_set); our console sets it with the service role
--    (core.official_domains_console_set). Every change is audited (core.audit_event).
-- 2. ENFORCED IN THE DATABASE (triggers on the grant tables, so no screen, RPC or import can skip it): giving an office/work role is refused
--    unless the login's email domain is one of the account's official domains:
--      Finance (fin.role_grant, fin.team), HR admin roles (hr.role_grant, hr.team; self-service is not a grant), Desk (desk.role_grant, desk.team),
--      Alumni (alum.role_grant, alum.team), Placement (plc.role_grant), Operations (ops.ops_role_grant, ops.ops_unit_staff: unit heads,
--      wardens, mess, transport ...), CampusTwin office staff (public.staff role 'office'), the IT coordinator (core.it_coordinator, and the
--      CampusTwin tick), and an organisation owner / admin (core.membership).
--    Teachers, students, parents and staff self-service are not office roles and are not touched. Ops device / PIN staff have no email at all
--    (no login and no address on the staff record): nothing to check, exempt.
-- 3. An account with NO official domains refuses new office-role grants and says the main admin must add the domains first. Exceptions: the
--    service role / migrations (auth.uid() is null: our console onboarding, imports run by us), and the FIRST owner of a brand-new
--    organisation while its account has no domains yet (self-sign-up must still be able to create the organisation; the owner then adds the
--    domains, and the login shows up in the issues list until it is on one).
-- 4. EXISTING grants on personal addresses are NOT removed. The IT Issues page (0971) gets the row "Office role on a personal email" (or "Official
--    email domains not set" while the list is empty), and public.office_email_check(org) gives the signed-in login a warning for the products' banner.
-- Self-test: scripts/test-0988.sql. Idempotent.
begin;

-- ------------------------------------------------------------ 1. the account list
create table if not exists core.official_domain (
  account_id uuid not null references core.institution_account(id) on delete cascade,
  domain     text not null check (domain = lower(domain) and domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' and char_length(domain) <= 120),
  added_by   uuid,
  added_at   timestamptz not null default now(),
  primary key (account_id, domain),
  check (not desk._public_domain(domain))
);
alter table core.official_domain enable row level security;
revoke all on core.official_domain from public, anon, authenticated;
grant all on core.official_domain to service_role;
drop policy if exists official_domain_deny on core.official_domain;
create policy official_domain_deny on core.official_domain as restrictive for all to authenticated using (false) with check (false);

-- Desk's old per-organisation list moves to the account (all of an account's organisations share one list)
do $do$
begin
  if (select c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'desk' and c.relname = 'official_domain') = 'r' then
    insert into core.official_domain (account_id, domain, added_by, added_at)
    select o.account_id, d.domain, (array_agg(d.added_by order by d.added_at))[1], min(d.added_at)
      from desk.official_domain d join core.organisation o on o.id = d.org_id
     where o.account_id is not null group by o.account_id, d.domain
    on conflict do nothing;
    drop table desk.official_domain;
  end if;
end $do$;

-- compatibility view: org_id -> every organisation of the account
create or replace view desk.official_domain as
  select o.id as org_id, d.domain, d.added_by, d.added_at
    from core.official_domain d join core.organisation o on o.account_id = d.account_id;
revoke all on desk.official_domain from public, anon, authenticated;
grant select, insert, delete on desk.official_domain to service_role;

create or replace function desk._official_domain_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into core.official_domain (account_id, domain, added_by) values (core.account_of_org(new.org_id), new.domain, new.added_by) on conflict do nothing;
    return new;
  end if;
  delete from core.official_domain where account_id = core.account_of_org(old.org_id) and domain = old.domain;
  return old;
end $$;
drop trigger if exists official_domain_write on desk.official_domain;
create trigger official_domain_write instead of insert or delete on desk.official_domain for each row execute function desk._official_domain_write();

-- Desk reads the account list
create or replace function desk._official_email(p_org uuid, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.official_domain d
                  where d.account_id = core.account_of_org(p_org) and d.domain = desk._mail_domain(p_email) and not desk._public_domain(d.domain))
     and lower(btrim(coalesce(p_email, ''))) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
$$;

-- Who may change the list: the account's main admin or its IT coordinator
create or replace function core._domains_editor(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and p_org is not null
     and (coalesce(core.account_main_admin(core.account_of_org(p_org)), false) or coalesce(core.is_it_coordinator_org(p_org), false))
$$;

-- Validates and replaces the account's list; audits. Returns an error text, or null when saved. No permission check (callers do it).
create or replace function core._official_domains_apply(p_account uuid, p_org uuid, p_domains text[], p_actor_user uuid, p_actor_email text, p_via text) returns text
language plpgsql security definer set search_path = '' as $$
declare x text; v text[] := '{}'; v_before jsonb; v_after jsonb;
begin
  if p_account is null then return 'Institution not found.'; end if;
  if cardinality(coalesce(p_domains, '{}')) > 50 then return 'Add at most 50 domains.'; end if;
  foreach x in array coalesce(p_domains, '{}') loop
    x := lower(btrim(coalesce(x, '')));
    x := regexp_replace(x, '^@', '');
    if x = '' then continue; end if;
    if x ~ '[@\s/]' or x !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or char_length(x) > 120 then
      return 'Enter domains like college.edu, one for each line.';
    end if;
    if desk._public_domain(x) then return x || ' is a public mail domain. Only your own domains can be added.'; end if;
    if not (x = any (v)) then v := v || x; end if;
  end loop;
  select coalesce(jsonb_agg(domain order by domain), '[]'::jsonb) into v_before from core.official_domain where account_id = p_account;
  delete from core.official_domain where account_id = p_account and not (domain = any (v));
  insert into core.official_domain (account_id, domain, added_by) select p_account, d, p_actor_user from unnest(v) d on conflict do nothing;
  v_after := to_jsonb(v);
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (p_org, null, p_actor_user, p_actor_email, 'core.official_domains_set', 'institution_account', p_account::text,
          jsonb_build_object('before', v_before, 'after', v_after, 'via', p_via));
  return null;
end $$;

create or replace function public.official_domains(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (coalesce(core.it_access(p_org), false) or core._domains_editor(p_org)) then return null; end if;
  return jsonb_build_object('can_edit', core._domains_editor(p_org),
    'domains', (select coalesce(jsonb_agg(d.domain order by d.domain), '[]'::jsonb) from core.official_domain d where d.account_id = core.account_of_org(p_org)));
end $$;

create or replace function public.official_domains_set(p_org uuid, p_domains text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not core._domains_editor(p_org) then return 'Only the main admin or the IT coordinator can change this.'; end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  return core._official_domains_apply(core.account_of_org(p_org), p_org, p_domains, auth.uid(), v_email, 'app');
end $$;

-- our console (service role)
create or replace function core.official_domains_console_set(p_account uuid, p_domains text[], p_actor_email text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  return core._official_domains_apply(p_account, (select o.id from core.organisation o where o.account_id = p_account order by o.created_at limit 1),
                                      p_domains, null, left(coalesce(p_actor_email, 'console'), 200), 'console');
end $$;

-- Desk's own settings call (0985): same list, Desk admins can still change it
create or replace function public.desk_official_domains(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (core._domains_editor(p_org) or coalesce(core.it_access(p_org), false)
          or (auth.uid() is not null and desk.subscribed(p_org) and (desk.has_role(p_org, 'desk_admin') or desk.can_work(p_org)))) then return null; end if;
  return jsonb_build_object('can_edit', core._domains_editor(p_org) or (auth.uid() is not null and desk.subscribed(p_org) and desk.has_role(p_org, 'desk_admin')),
    'domains', (select coalesce(jsonb_agg(d.domain order by d.domain), '[]'::jsonb) from core.official_domain d where d.account_id = core.account_of_org(p_org)));
end $$;

create or replace function public.desk_official_domains_set(p_org uuid, p_domains text[]) returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not (core._domains_editor(p_org) or (auth.uid() is not null and desk.subscribed(p_org) and desk.has_role(p_org, 'desk_admin'))) then
    return 'Only the main admin, the IT coordinator or a Desk admin can change this.';
  end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  return core._official_domains_apply(core.account_of_org(p_org), p_org, p_domains, auth.uid(), v_email, 'desk');
end $$;

-- ------------------------------------------------------------ 2. the gate
create or replace function core._official_gate(p_account uuid, p_email text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_doms text[]; v_dom text;
begin
  if auth.uid() is null or p_account is null then return null; end if;   -- service role, migrations, our console
  select coalesce(array_agg(d.domain), '{}') into v_doms from core.official_domain d where d.account_id = p_account;
  if cardinality(v_doms) = 0 then
    return 'Your institution has not set its official email domains yet. Ask the main admin to add them first (Settings, Official email domains), then give this role.';
  end if;
  v_dom := lower(btrim(coalesce(substring(btrim(coalesce(p_email, '')) from '@([^@]+)$'), '')));
  if v_dom <> '' and v_dom = any (v_doms) and not desk._public_domain(v_dom) then return null; end if;
  return 'Office work needs the institution''s own email (for example office@college.edu), not a personal email.';
end $$;

-- is this address on one of the account's official domains (for the existing-grants checks; no caller condition)
create or replace function core._email_official(p_account uuid, p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.official_domain d where d.account_id = p_account
                    and d.domain = lower(btrim(coalesce(substring(btrim(coalesce(p_email, '')) from '@([^@]+)$'), ''))))
$$;

-- CampusTwin staff record: the login's address; with no login yet, the address on the record; with neither (device / PIN staff), nothing to check
create or replace function core._staff_office_gate(p_staff bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_email text; v_semail text; v_login boolean;
begin
  if auth.uid() is null or p_staff is null then return null; end if;
  select s.school_id, nullif(lower(btrim(s.email)), '') into v_school, v_semail from public.staff s where s.id = p_staff;
  if v_school is null then return null; end if;
  select true, lower(u.email) into v_login, v_email from public.profile p join auth.users u on u.id = p.id where p.staff_id = p_staff limit 1;
  if not coalesce(v_login, false) then
    v_email := v_semail;
    if v_email is null then return null; end if;
  end if;
  return core._official_gate(core.account_of_school(v_school), v_email);
end $$;

-- ------------------------------------------------------------ triggers
-- tables with (org_id, user_id): Finance, HR, Desk, Alumni, Placement grants and the older team lists
create or replace function core._tg_office_org() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_err text;
begin
  if tg_op = 'UPDATE' and new.user_id is not distinct from old.user_id and to_jsonb(new) -> 'role' is not distinct from to_jsonb(old) -> 'role' then return new; end if;
  v_err := core._official_gate(core.account_of_org(new.org_id), (select lower(u.email) from auth.users u where u.id = new.user_id));
  if v_err is not null then raise exception '%', v_err; end if;
  return new;
end $$;

-- organisation owner / admin (the first owner of a new organisation is allowed while the account has no domains: self-sign-up)
create or replace function core._tg_office_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_err text; v_acc uuid;
begin
  if new.role not in ('owner', 'admin') or new.status = 'suspended' then return new; end if;
  if tg_op = 'UPDATE' and new.user_id is not distinct from old.user_id and old.role in ('owner', 'admin') then return new; end if;
  v_acc := core.account_of_org(new.org_id);
  if not exists (select 1 from core.membership m where m.org_id = new.org_id and m.id <> new.id and m.role in ('owner', 'admin') and m.status <> 'suspended')
     and not exists (select 1 from core.official_domain d where d.account_id = v_acc) then
    return new;
  end if;
  v_err := core._official_gate(v_acc, (select lower(u.email) from auth.users u where u.id = new.user_id));
  if v_err is not null then raise exception '%', v_err; end if;
  return new;
end $$;

create or replace function core._tg_office_itcoord() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_err text;
begin
  v_err := core._official_gate(new.account_id, (select lower(u.email) from auth.users u where u.id = new.user_id));
  if v_err is not null then raise exception '%', v_err; end if;
  return new;
end $$;

-- Operations: unit staff and role grants (by staff record)
create or replace function core._tg_office_ops() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_err text;
begin
  if tg_op = 'UPDATE' and new.staff_id is not distinct from old.staff_id then return new; end if;
  if tg_table_name = 'ops_unit_staff' and coalesce((to_jsonb(new) ->> 'legacy')::boolean, false) then return new; end if;
  v_err := core._staff_office_gate(new.staff_id);
  if v_err is not null then raise exception '%', v_err; end if;
  return new;
end $$;

-- CampusTwin office staff and the IT coordinator tick
create or replace function core._tg_office_staff() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_err text; v_new_office boolean; v_new_it boolean;
begin
  v_new_office := new.role = 'office' and (tg_op = 'INSERT' or old.role is distinct from 'office');
  v_new_it := coalesce(new.erp_coordinator, false) and (tg_op = 'INSERT' or not coalesce(old.erp_coordinator, false));
  if not (v_new_office or v_new_it) then return new; end if;
  if tg_op = 'INSERT' then
    -- the row has no id-based login yet: check the address on the record (none: nothing to check)
    if auth.uid() is null or new.school_id is null or nullif(btrim(coalesce(new.email, '')), '') is null then return new; end if;
    v_err := core._official_gate(core.account_of_school(new.school_id), lower(btrim(new.email)));
  else
    v_err := core._staff_office_gate(new.id);
  end if;
  if v_err is not null then raise exception '%', v_err; end if;
  return new;
end $$;

do $do$
declare t text; sch text; nm text; cols text;
begin
  foreach t in array array['fin.role_grant', 'hr.role_grant', 'desk.role_grant', 'alum.role_grant', 'plc.role_grant', 'fin.team', 'hr.team', 'desk.team', 'alum.team'] loop
    if to_regclass(t) is not null then
      sch := split_part(t, '.', 1); nm := split_part(t, '.', 2);
      execute format('drop trigger if exists office_email_gate on %I.%I', sch, nm);
      cols := case when exists (select 1 from information_schema.columns c where c.table_schema = sch and c.table_name = nm and c.column_name = 'role')
                   then 'user_id, role' else 'user_id' end;
      execute format('create trigger office_email_gate before insert or update of %s on %I.%I for each row execute function core._tg_office_org()',
                     cols, sch, nm);
    end if;
  end loop;
end $do$;

drop trigger if exists office_email_gate on core.membership;
create trigger office_email_gate before insert or update of role, user_id, status on core.membership for each row execute function core._tg_office_membership();
drop trigger if exists office_email_gate on core.it_coordinator;
create trigger office_email_gate before insert on core.it_coordinator for each row execute function core._tg_office_itcoord();
drop trigger if exists office_email_gate on ops.ops_role_grant;
create trigger office_email_gate before insert or update of staff_id on ops.ops_role_grant for each row execute function core._tg_office_ops();
drop trigger if exists office_email_gate on ops.ops_unit_staff;
create trigger office_email_gate before insert or update of staff_id on ops.ops_unit_staff for each row execute function core._tg_office_ops();
drop trigger if exists office_email_gate on public.staff;
create trigger office_email_gate before insert or update of role, erp_coordinator on public.staff for each row execute function core._tg_office_staff();

-- ------------------------------------------------------------ 4. existing grants: who holds an office role, and is the address official
create or replace function core._office_logins(p_account uuid) returns table (user_id uuid, email text, product text, role text, org_id uuid)
language plpgsql stable security definer set search_path = '' as $$
declare v_orgs uuid[] := array(select o.id from core.organisation o where o.account_id = p_account);
        v_schools bigint[] := array(select x from core.account_schools(p_account) x);
        v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  return query
    select g.user_id, lower(u.email), 'finance', g.role, g.org_id from fin.role_grant g join auth.users u on u.id = g.user_id where g.org_id = any (v_orgs)
    union all select g.user_id, lower(u.email), 'hr', g.role, g.org_id from hr.role_grant g join auth.users u on u.id = g.user_id where g.org_id = any (v_orgs)
    union all select g.user_id, lower(u.email), 'desk', g.role, g.org_id from desk.role_grant g join auth.users u on u.id = g.user_id where g.org_id = any (v_orgs)
    union all select g.user_id, lower(u.email), 'alumni', g.role, g.org_id from alum.role_grant g join auth.users u on u.id = g.user_id where g.org_id = any (v_orgs)
    union all select g.user_id, lower(u.email), 'placement', g.role, g.org_id from plc.role_grant g join auth.users u on u.id = g.user_id where g.org_id = any (v_orgs)
    union all select m.user_id, lower(u.email), 'account', m.role, m.org_id from core.membership m join auth.users u on u.id = m.user_id
               where m.org_id = any (v_orgs) and m.role in ('owner', 'admin') and m.status = 'active'
    union all select c.user_id, lower(u.email), 'account', 'it_coordinator', null::uuid from core.it_coordinator c join auth.users u on u.id = c.user_id where c.account_id = p_account
    union all select p.id, lower(u.email), 'campustwin', case when s.role = 'office' then 'office' else 'it_coordinator' end, null::uuid
                from public.staff s join public.profile p on p.staff_id = s.id join auth.users u on u.id = p.id
               where s.school_id = any (v_schools) and s.left_on is null and (s.role = 'office' or s.erp_coordinator)
    union all select p.id, lower(u.email), 'ops', g.role, null::uuid
                from ops.ops_role_grant g join public.profile p on p.staff_id = g.staff_id join auth.users u on u.id = p.id
               where g.school_id = any (v_schools) and g.starts_on <= v_today and (g.ends_on is null or g.ends_on >= v_today)
    union all select p.id, lower(u.email), 'ops', 'unit ' || us.unit_role, null::uuid
                from ops.ops_unit_staff us join public.profile p on p.staff_id = us.staff_id join auth.users u on u.id = p.id
               where us.school_id = any (v_schools) and us.starts_on <= v_today and (us.ends_on is null or us.ends_on >= v_today);
end $$;

-- the IT issues list gets the rows; the 0971 body stays as it was (renamed once)
do $do$
begin
  if to_regprocedure('core.it_issues_base(uuid)') is null then
    alter function core.it_issues_for(uuid) rename to it_issues_base;
  end if;
end $do$;

create or replace function core.it_issues_for(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb := core.it_issues_base(p_account); n bigint; d text; v_set boolean;
begin
  if p_account is null then return v_rows; end if;
  v_set := exists (select 1 from core.official_domain x where x.account_id = p_account);
  select count(distinct l.user_id), string_agg(distinct l.email, ', ') into n, d
    from (select * from core._office_logins(p_account)) l
   where not core._email_official(p_account, l.email);
  if n > 0 then
    if v_set then
      v_rows := v_rows || core._it_row('office_personal_email', 'other', 'Office role on a personal email', n,
        left('Move these roles to the institution''s own address (office@, accounts@, warden@ ...): ' || coalesce(d, ''), 300), 'fix');
    else
      v_rows := v_rows || core._it_row('official_domains_missing', 'other', 'Official email domains not set', n,
        'Office roles are held by ' || n || ' login(s). Add the institution''s email domains, then move personal addresses to them', 'fix');
    end if;
  end if;
  return v_rows;
end $$;

-- the warning for the signed-in login (the products show it as a banner)
create or replace function public.office_email_check(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_email text; v_roles text[]; v_doms jsonb;
begin
  if auth.uid() is null or v_acc is null then return jsonb_build_object('warn', false); end if;
  select lower(u.email) into v_email from auth.users u where u.id = auth.uid();
  if core._email_official(v_acc, v_email) then return jsonb_build_object('warn', false); end if;
  select array_agg(distinct l.product || ': ' || l.role) into v_roles from core._office_logins(v_acc) l where l.user_id = auth.uid();
  if v_roles is null then return jsonb_build_object('warn', false); end if;
  select coalesce(jsonb_agg(d.domain order by d.domain), '[]'::jsonb) into v_doms from core.official_domain d where d.account_id = v_acc;
  return jsonb_build_object('warn', true, 'email', v_email, 'roles', to_jsonb(v_roles), 'domains', v_doms, 'domains_set', jsonb_array_length(v_doms) > 0,
    'message', case when jsonb_array_length(v_doms) > 0
      then 'This sign-in uses a personal email. Office work needs the institution''s own email (for example office@college.edu). Ask the main admin or the IT coordinator to move your role.'
      else 'Your institution has not set its official email domains yet. The main admin or the IT coordinator must add them, then your role moves to an institutional email.' end);
end $$;

-- ------------------------------------------------------------ grants
revoke all on function desk._official_domain_write(), core._domains_editor(uuid), core._official_domains_apply(uuid, uuid, text[], uuid, text, text),
  core._official_gate(uuid, text), core._email_official(uuid, text), core._staff_office_gate(bigint), core._tg_office_org(), core._tg_office_membership(),
  core._tg_office_itcoord(), core._tg_office_ops(), core._tg_office_staff(), core._office_logins(uuid), core.it_issues_base(uuid), core.it_issues_for(uuid),
  core.official_domains_console_set(uuid, text[], text), desk._official_email(uuid, text) from public, anon, authenticated;
grant execute on function core.it_issues_for(uuid), core.it_issues_base(uuid), core.official_domains_console_set(uuid, text[], text) to service_role;
revoke all on function public.official_domains(uuid), public.official_domains_set(uuid, text[]), public.office_email_check(uuid),
  public.desk_official_domains(uuid), public.desk_official_domains_set(uuid, text[]) from public, anon;
grant execute on function public.official_domains(uuid), public.official_domains_set(uuid, text[]), public.office_email_check(uuid),
  public.desk_official_domains(uuid), public.desk_official_domains_set(uuid, text[]) to authenticated, service_role;

commit;
notify pgrst, 'reload schema';
