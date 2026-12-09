-- 0930: closing an institution (owner, 10 Dec 2026). Enterprise way: nothing is deleted when an institution closes.
--
--   CLOSE   our team (console, service role) or the account's main admin (typed confirmation) closes one campus or a whole
--           account. At once: its logins are blocked from it (other memberships unaffected), its public pages say the
--           account is closed, its queued notifications / webhooks / link events are cancelled, scheduled jobs skip it, and
--           every one of its rows becomes read-only (core.closure_guard on every tenant table). Logged in core.closure_event.
--   EXPORT  a full export per area (students, staff, fees & receipts, results, attendance, finance books, HR, other) built
--           on demand by core.closure_export_chunk and streamed by the app as a download. No storage bucket is used.
--   GRACE   core.closure_setting.grace_days (30): until archive_after our team or the main admin restores with one click.
--   ARCHIVE after grace, by the server's archive job (0931 + deploy/eternity-db/archive/), never from here.
--
-- Scope of a closure (core.closure_scope):
--   campus   that school's own rows; its organisation too when the organisation serves no other school or university
--            (a standalone school). A campus of a university keeps the university's organisation (HR, Finance books of the
--            whole group stay live and untouched).
--   account  every organisation of the account, every school and university on them, and the account itself.
-- A row is the institution's only when every tenant key it carries (school_id, org_id, account_id) is in the scope.
--
-- The closure tables carry no school_id / org_id / account_id column on purpose: they are platform records that outlive the
-- institution (never archived, never blocked).

-- 1. statuses -------------------------------------------------------------------------------------------------------------
alter table public.school drop constraint if exists school_status_check;
alter table public.school add constraint school_status_check check (status in ('active', 'suspended', 'closed', 'archived'));
alter table public.university drop constraint if exists university_status_check;
alter table public.university add constraint university_status_check check (status in ('active', 'suspended', 'closed', 'archived'));
alter table core.organisation drop constraint if exists organisation_status_check;
alter table core.organisation add constraint organisation_status_check check (status in ('active', 'suspended', 'closed', 'archived'));
alter table core.institution_account drop constraint if exists institution_account_status_check;
alter table core.institution_account add constraint institution_account_status_check check (status in ('active', 'closed', 'archived'));

-- a standalone school's organisation follows its status (core.school_sync): closed and archived follow too
create or replace function core.org_status(p text) returns text language sql immutable as $$
  select case when p in ('suspended', 'closed', 'archived') then p else 'active' end
$$;

-- 2. tables ---------------------------------------------------------------------------------------------------------------
create table if not exists core.closure_setting (
  one boolean primary key default true check (one),
  grace_days integer not null default 30 check (grace_days between 1 and 365)
);
insert into core.closure_setting (one) values (true) on conflict do nothing;

create table if not exists core.closure (
  id              bigint generated always as identity primary key,
  kind            text not null check (kind in ('campus', 'account')),
  target_school   bigint references public.school(id),
  target_account  uuid references core.institution_account(id),
  label           text not null,
  scope           jsonb not null,            -- {schools:[], universities:[], orgs:[], accounts:[]}
  prior           jsonb not null,            -- statuses before closing, put back by a restore
  reason          text not null check (char_length(btrim(reason)) between 3 and 1000),
  via             text not null check (via in ('console', 'main_admin', 'script')),
  closed_by       uuid,
  closed_by_label text,
  closed_at       timestamptz not null default now(),
  grace_days      integer not null,
  archive_after   timestamptz not null,
  legal_hold      boolean not null default false,
  legal_hold_note text,
  status          text not null default 'closed'
                  check (status in ('closed', 'restored', 'archiving', 'archived', 'restoring', 'restored_from_archive')),
  restored_at     timestamptz,
  restored_by_label text,
  archived_at     timestamptz,
  archive_batch   uuid,
  archive_rows    bigint,
  last_error      text,
  updated_at      timestamptz not null default now(),
  check ((kind = 'campus' and target_school is not null) or (kind = 'account' and target_account is not null))
);
create unique index if not exists closure_open_school on core.closure (target_school)
  where status in ('closed', 'archiving', 'archived', 'restoring') and kind = 'campus';
create unique index if not exists closure_open_account on core.closure (target_account)
  where status in ('closed', 'archiving', 'archived', 'restoring') and kind = 'account';
create index if not exists closure_due on core.closure (archive_after) where status = 'closed';

-- what is blocked right now: read by the guard on every write, so tiny and keyed
create table if not exists core.closure_block (
  kind       text not null check (kind in ('school', 'university', 'org', 'account')),
  key        text not null,
  closure_id bigint not null references core.closure(id),
  primary key (kind, key)
);

-- every step, append-only
create table if not exists core.closure_event (
  id         bigint generated always as identity primary key,
  closure_id bigint not null references core.closure(id),
  at         timestamptz not null default now(),
  step       text not null,
  by_label   text,
  detail     jsonb not null default '{}'::jsonb
);
create index if not exists closure_event_closure on core.closure_event (closure_id, at);

create or replace function core._closure_event_no_change() returns trigger language plpgsql as $$
begin
  raise exception 'core.closure_event is append-only';
end $$;
drop trigger if exists closure_event_no_change on core.closure_event;
create trigger closure_event_no_change before update or delete or truncate on core.closure_event
  for each statement execute function core._closure_event_no_change();

alter table core.closure enable row level security;
alter table core.closure_block enable row level security;
alter table core.closure_event enable row level security;
alter table core.closure_setting enable row level security;
revoke all on core.closure, core.closure_block, core.closure_event, core.closure_setting from public, anon, authenticated;
grant select on core.closure, core.closure_event, core.closure_setting to service_role;
grant update (grace_days) on core.closure_setting to service_role;

-- 3. scope ----------------------------------------------------------------------------------------------------------------
create or replace function core.closure_scope(p_kind text, p_school bigint, p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v_orgs uuid[]; v_schools bigint[]; v_unis bigint[];
begin
  if p_kind = 'campus' then
    select s.org_id into v_org from public.school s where s.id = p_school;
    if not found then return null; end if;
    v_schools := array[p_school];
    v_unis := '{}';
    -- the school's organisation closes with it only when nothing else stands on it (a standalone school)
    if v_org is not null
       and not exists (select 1 from public.school s where s.org_id = v_org and s.id <> p_school)
       and not exists (select 1 from public.university u where u.org_id = v_org) then
      v_orgs := array[v_org];
    else
      v_orgs := '{}';
    end if;
    return jsonb_build_object('schools', to_jsonb(v_schools), 'universities', to_jsonb(v_unis), 'orgs', to_jsonb(v_orgs),
                              'accounts', '[]'::jsonb);
  elsif p_kind = 'account' then
    if not exists (select 1 from core.institution_account a where a.id = p_account) then return null; end if;
    select coalesce(array_agg(o.id order by o.id), '{}') into v_orgs from core.organisation o where o.account_id = p_account;
    select coalesce(array_agg(s.id order by s.id), '{}') into v_schools from public.school s where s.org_id = any(v_orgs);
    select coalesce(array_agg(u.id order by u.id), '{}') into v_unis from public.university u where u.org_id = any(v_orgs);
    return jsonb_build_object('schools', to_jsonb(v_schools), 'universities', to_jsonb(v_unis), 'orgs', to_jsonb(v_orgs),
                              'accounts', jsonb_build_array(p_account));
  end if;
  return null;
end $$;

-- a tenant key column: school_id (a number), org_id and account_id (ids); fin's ledger account_id (a number) is not one
create or replace function core.closure_is_key(p_name name, p_type oid) returns boolean language sql immutable as $$
  select (p_name = 'school_id' and p_type in ('bigint'::regtype, 'integer'::regtype))
      or (p_name in ('org_id', 'account_id') and p_type = 'uuid'::regtype)
$$;

-- The SQL condition (alias t) that picks a table's rows of a scope, or null when the table carries no tenant key. A row is
-- picked when every tenant key it carries is in the scope and at least one is set. The four root tables are picked by id.
create or replace function core.closure_pred(p_rel regclass, p_scope jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_s text := format('%L::bigint[]', translate(coalesce(p_scope -> 'schools', '[]')::text, '[]', '{}'));
  v_u text := format('%L::bigint[]', translate(coalesce(p_scope -> 'universities', '[]')::text, '[]', '{}'));
  v_o text := format('%L::uuid[]', translate(coalesce(p_scope -> 'orgs', '[]')::text, '[]', '{}'));
  v_a text := format('%L::uuid[]', translate(coalesce(p_scope -> 'accounts', '[]')::text, '[]', '{}'));
  v_keys text[]; v_any text[] := '{}'; v_all text[] := '{}'; k text; v_set text; v_pred text;
begin
  if p_rel = 'public.school'::regclass then return format('t.id = any(%s)', v_s); end if;
  if p_rel = 'public.university'::regclass then return format('t.id = any(%s)', v_u); end if;
  if p_rel = 'core.organisation'::regclass then return format('t.id = any(%s)', v_o); end if;
  if p_rel = 'core.institution_account'::regclass then return format('t.id = any(%s)', v_a); end if;
  select array_agg(a.attname::text order by a.attname) into v_keys from pg_attribute a
   where a.attrelid = p_rel and a.attnum > 0 and not a.attisdropped and core.closure_is_key(a.attname, a.atttypid);
  if v_keys is null then return null; end if;
  foreach k in array v_keys loop
    v_set := case k when 'school_id' then v_s when 'org_id' then v_o else v_a end;
    v_any := v_any || format('t.%I = any(%s)', k, v_set);
    v_all := v_all || format('(t.%I is null or t.%I = any(%s))', k, k, v_set);
  end loop;
  v_pred := '(' || array_to_string(v_any, ' or ') || ') and ' || array_to_string(v_all, ' and ');
  -- a login whose profile names this school but who still belongs to another school keeps the profile: the archive moves
  -- it to that other membership and moves it back on restore (0931)
  if p_rel = 'public.profile'::regclass then
    v_pred := v_pred || format(' and not exists (select 1 from public.person_membership m where m.user_id = t.id and not (m.school_id = any(%s)))', v_s);
  end if;
  return v_pred;
end $$;

-- the tables of the suite (not partitions), in the schemas the apps use
create or replace function core.closure_tables() returns setof regclass
language sql stable security definer set search_path = '' as $$
  select c.oid::regclass from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and not c.relispartition
     and n.nspname in ('acad', 'alum', 'app', 'audit', 'comms', 'core', 'desk', 'exam', 'fees', 'fin', 'hr', 'ops', 'plc', 'public', 'talk')
     and not (n.nspname = 'core' and c.relname like 'closure%')
     and not (n.nspname = 'app' and c.relname in ('migration_ledger', 'archive_inbox'))
   order by 1
$$;

-- 4. the guard: a closed institution's rows are read-only ------------------------------------------------------------------
-- Arguments: mode ('raise' | 'skip'), then the key columns ('school_id', 'org_id', 'account_id', or 'id:school' /
-- 'id:university' / 'id:org' / 'id:account' on the four root tables).
-- A blocked write by a person or an app fails with a clear message; a scheduled job (pg_cron), a write made inside another
-- trigger, and every write to a queue / log table ('skip') is silently left out instead, so one closed institution never
-- breaks a job or another institution's work. core.closure_bypass = 'on' (the closure and archive functions) passes.
create or replace function core.closure_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i int; k text; v_new text; v_old text; v_kind text; v_hit boolean := false;
begin
  if not exists (select 1 from core.closure_block) or current_setting('core.closure_bypass', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  for i in 1 .. tg_nargs - 1 loop
    k := tg_argv[i]; v_new := null; v_old := null;
    if k = 'school_id' then
      v_kind := 'school';
      if tg_op <> 'DELETE' then v_new := new.school_id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.school_id::text; end if;
    elsif k = 'org_id' then
      v_kind := 'org';
      if tg_op <> 'DELETE' then v_new := new.org_id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.org_id::text; end if;
    elsif k = 'account_id' then
      v_kind := 'account';
      if tg_op <> 'DELETE' then v_new := new.account_id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.account_id::text; end if;
    else
      v_kind := split_part(k, ':', 2);
      if tg_op <> 'DELETE' then v_new := new.id::text; end if;
      if tg_op <> 'INSERT' then v_old := old.id::text; end if;
    end if;
    if exists (select 1 from core.closure_block b where b.kind = v_kind and b.key in (v_new, v_old)) then
      v_hit := true; exit;
    end if;
  end loop;
  if not v_hit then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_argv[0] = 'skip' or pg_trigger_depth() > 1 or current_setting('application_name', true) = 'pg_cron' then
    return null;
  end if;
  raise exception 'This institution''s account is closed, so its data is read-only.' using errcode = 'P0001',
    hint = 'Restore the institution first (console > Closures, or the account''s main admin).';
end $$;

-- attach (or re-attach) the guard to one table; returns false when the table carries no tenant key
create or replace function core.closure_guard_attach(p_rel regclass) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_keys text[]; v_mode text; v_n text; v_r text;
begin
  select n.nspname, c.relname into v_n, v_r from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = p_rel;
  v_keys := case p_rel
    when 'public.school'::regclass then array['id:school']
    when 'public.university'::regclass then array['id:university']
    when 'core.organisation'::regclass then array['id:org']
    when 'core.institution_account'::regclass then array['id:account'] end;
  if v_keys is null then
    select array_agg(a.attname::text order by a.attname) into v_keys from pg_attribute a
     where a.attrelid = p_rel and a.attnum > 0 and not a.attisdropped and core.closure_is_key(a.attname, a.atttypid);
  end if;
  if v_keys is null then return false; end if;
  v_mode := case when v_n = 'audit'
                   or v_r ~ '(outbox|_delivery$|_queue$|^notification|access_log|_seen$|_read$|^live_|_log$)'
                   or p_rel in ('public.profile'::regclass, 'public.person_membership'::regclass)
                 then 'skip' else 'raise' end;
  if exists (select 1 from pg_trigger g where g.tgrelid = p_rel and g.tgname = 'aaa_closure_guard') then
    execute format('drop trigger aaa_closure_guard on %s', p_rel);
  end if;
  execute format('create trigger aaa_closure_guard before insert or update or delete on %s for each row execute function core.closure_guard(%s)',
                 p_rel, array_to_string(array(select quote_literal(x) from unnest(v_mode || v_keys) x), ', '));
  return true;
end $$;

do $$
declare r regclass; n int := 0;
begin
  for r in select * from core.closure_tables() loop
    if core.closure_guard_attach(r) then n := n + 1; end if;
  end loop;
  raise notice 'closure guard on % tables', n;
end $$;

-- 5. signed-in access: a closed school is no one's current school (except its main admin, who sees the closed notice with
-- Restore and Export). Same body as before, plus the closed check before the per-request memo.
create or replace function core.main_admin_of_school(p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select a.main_admin_user_id from public.school s join core.organisation o on o.id = s.org_id
    join core.institution_account a on a.id = o.account_id where s.id = p_school
$$;
revoke all on function core.main_admin_of_school(bigint) from public, anon, authenticated;

create or replace function public.current_school_id()
 returns bigint language plpgsql stable security definer set search_path to 'public' as $function$
declare k text; memo text; v bigint;
begin
  if auth.uid() is null and coalesce(auth.jwt() ->> 'email', '') = '' then return null; end if;
  k := app.id_key(); memo := current_setting('app.m_csi', true);
  if memo is not null and length(memo) > 32 and left(memo, 32) = k then return nullif(substr(memo, 34), '')::bigint; end if;
  select coalesce(
    (select case
       -- university central admins: their own campus switch, unchanged
       when p.university_id is not null then coalesce(p.active_campus_id, p.school_id)
       else coalesce((select cm.school_id from public.current_membership() cm), coalesce(p.active_campus_id, p.school_id))
     end
     from public.profile p where p.id = auth.uid()),
    (select app.support_school_id() where not exists (select 1 from public.profile p2 where p2.id = auth.uid())))
  into v
  where not app.second_step_pending();
  -- 0930: a closed institution is closed to everyone but its account's main admin
  if v is not null and exists (select 1 from core.closure_block b where b.kind = 'school' and b.key = v::text)
     and core.main_admin_of_school(v) is distinct from auth.uid() then
    v := null;
  end if;
  perform set_config('app.m_csi', k || ':' || coalesce(v::text, ''), true);
  return v;
end $function$;

-- 6. close / restore / legal hold ----------------------------------------------------------------------------------------
create or replace function core.closure_log(p_closure bigint, p_step text, p_by text, p_detail jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into core.closure_event (closure_id, step, by_label, detail) values (p_closure, p_step, p_by, coalesce(p_detail, '{}'::jsonb))
$$;

create or replace function core.close_institution(p_kind text, p_school bigint, p_account uuid, p_reason text,
  p_via text, p_by uuid, p_by_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_scope jsonb; v_prior jsonb; v_label text; v_id bigint; v_grace int; v_taken text;
  v_s bigint[]; v_u bigint[]; v_o uuid[]; v_a uuid[]; v_cancel jsonb := '{}'::jsonb; v_n bigint;
begin
  if p_kind not in ('campus', 'account') then return jsonb_build_object('error', 'Choose a campus or a whole account.'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then return jsonb_build_object('error', 'Give a reason (at least 3 letters).'); end if;
  v_scope := core.closure_scope(p_kind, p_school, p_account);
  if v_scope is null then return jsonb_build_object('error', 'Institution not found.'); end if;
  v_s := array(select jsonb_array_elements_text(v_scope -> 'schools')::bigint);
  v_u := array(select jsonb_array_elements_text(v_scope -> 'universities')::bigint);
  v_o := array(select jsonb_array_elements_text(v_scope -> 'orgs')::uuid);
  v_a := array(select jsonb_array_elements_text(v_scope -> 'accounts')::uuid);
  select string_agg(b.kind || ' ' || b.key || ' (closure ' || b.closure_id || ')', ', ') into v_taken from core.closure_block b
   where (b.kind = 'school' and b.key = any(v_s::text[])) or (b.kind = 'university' and b.key = any(v_u::text[]))
      or (b.kind = 'org' and b.key = any(v_o::text[])) or (b.kind = 'account' and b.key = any(v_a::text[]));
  if v_taken is not null then return jsonb_build_object('error', 'Already closed: ' || v_taken || '. Restore that first.'); end if;

  v_label := case p_kind when 'campus' then (select s.name from public.school s where s.id = p_school)
                         else (select a.name from core.institution_account a where a.id = p_account) end;
  v_prior := jsonb_build_object(
    'schools', coalesce((select jsonb_object_agg(s.id, s.status) from public.school s where s.id = any(v_s)), '{}'),
    'universities', coalesce((select jsonb_object_agg(u.id, u.status) from public.university u where u.id = any(v_u)), '{}'),
    'orgs', coalesce((select jsonb_object_agg(o.id, o.status) from core.organisation o where o.id = any(v_o)), '{}'),
    'accounts', coalesce((select jsonb_object_agg(a.id, a.status) from core.institution_account a where a.id = any(v_a)), '{}'));
  select grace_days into v_grace from core.closure_setting;
  insert into core.closure (kind, target_school, target_account, label, scope, prior, reason, via, closed_by, closed_by_label,
                            grace_days, archive_after)
  values (p_kind, case when p_kind = 'campus' then p_school end, case when p_kind = 'account' then p_account end,
          coalesce(v_label, '?'), v_scope, v_prior, btrim(p_reason), p_via, p_by, p_by_label,
          coalesce(v_grace, 30), now() + make_interval(days => coalesce(v_grace, 30)))
  returning id into v_id;

  perform set_config('core.closure_bypass', 'on', true);
  update public.school set status = 'closed' where id = any(v_s);
  update public.university set status = 'closed' where id = any(v_u);
  update core.organisation set status = 'closed' where id = any(v_o);
  update core.institution_account set status = 'closed' where id = any(v_a);
  insert into core.closure_block (kind, key, closure_id)
    select 'school', x::text, v_id from unnest(v_s) x
    union all select 'university', x::text, v_id from unnest(v_u) x
    union all select 'org', x::text, v_id from unnest(v_o) x
    union all select 'account', x::text, v_id from unnest(v_a) x;

  -- nothing more goes out for it: queued notifications, emails, webhooks and link events are cancelled (not restored)
  update comms.notification_outbox set processed_at = now(), error = 'institution closed'
   where processed_at is null and school_id = any(v_s);
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('comms.notification_outbox', v_n);
  update comms.notification_delivery set status = 'skipped', last_error = 'institution closed'
   where status in ('queued', 'sending', 'failed') and school_id = any(v_s);
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('comms.notification_delivery', v_n);
  update public.ct_webhook_delivery set status = 'dead', last_error = 'institution closed'
   where status in ('pending', 'sending') and school_id = any(v_s);
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('public.ct_webhook_delivery', v_n);
  update desk.mail_outbox set status = 'not_sent', last_error = 'institution closed'
   where status in ('queued', 'sending', 'failed') and org_id = any(v_o);
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('desk.mail_outbox', v_n);
  update hr.outbox set status = 'failed', last_error = 'institution closed', attempts = greatest(attempts, 1000)
   where status in ('queued', 'sending', 'failed') and org_id = any(v_o);
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('hr.outbox', v_n);
  update plc.outbox set status = 'failed' where status in ('held', 'queued') and org_id = any(v_o);
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('plc.outbox', v_n);
  update alum.outbox set status = 'skipped' where status = 'queued' and org_id = any(v_o);
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('alum.outbox', v_n);
  update hr.webhook_delivery set status = 'dead', last_error = 'institution closed' where status in ('pending', 'sending') and org_id = any(v_o);
  update fin.webhook_delivery set status = 'dead', last_error = 'institution closed' where status in ('pending', 'sending') and org_id = any(v_o);
  update desk.webhook_delivery set status = 'dead', last_error = 'institution closed' where status in ('pending', 'sending') and org_id = any(v_o);
  update alum.webhook_delivery set status = 'dead', last_error = 'institution closed' where status in ('pending', 'sending') and org_id = any(v_o);
  update plc.webhook_delivery set status = 'dead', last_error = 'institution closed' where status in ('pending', 'sending') and org_id = any(v_o);
  update core.link_event set status = 'skipped', last_error = 'institution closed', done_at = now()
   where status = 'pending' and (school_id = any(v_s) or org_id = any(v_o) or account_id = any(v_a));
  get diagnostics v_n = row_count; v_cancel := v_cancel || jsonb_build_object('core.link_event', v_n);
  perform set_config('core.closure_bypass', 'off', true);

  perform core.closure_log(v_id, 'closed', p_by_label, jsonb_build_object('via', p_via, 'reason', btrim(p_reason), 'scope', v_scope,
    'grace_days', coalesce(v_grace, 30), 'cancelled', v_cancel));
  return jsonb_build_object('ok', true, 'id', v_id, 'archive_after', now() + make_interval(days => coalesce(v_grace, 30)));
end $$;

-- put every status back and lift the block (only while closed, within or after grace but before the archive job took it)
create or replace function core.restore_closure(p_closure bigint, p_via text, p_by_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c core.closure;
begin
  select * into c from core.closure where id = p_closure for update;
  if not found then return jsonb_build_object('error', 'Closure not found.'); end if;
  if c.status <> 'closed' then
    return jsonb_build_object('error', case c.status
      when 'archived' then 'Its data is in the archive now: our team restores it from the archive (deploy/eternity-db/archive).'
      when 'archiving' then 'The archive job is working on it right now. Try again in a few minutes.'
      else 'Nothing to restore (' || c.status || ').' end);
  end if;
  perform core._closure_put_back(c);
  update core.closure set status = 'restored', restored_at = now(), restored_by_label = p_by_label, updated_at = now() where id = p_closure;
  perform core.closure_log(p_closure, 'restored', p_by_label, jsonb_build_object('via', p_via));
  return jsonb_build_object('ok', true);
end $$;

create or replace function core._closure_put_back(c core.closure) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('core.closure_bypass', 'on', true);
  delete from core.closure_block where closure_id = c.id;
  update core.institution_account a set status = (c.prior -> 'accounts' ->> a.id::text) where (c.prior -> 'accounts') ? a.id::text;
  update core.organisation o set status = (c.prior -> 'orgs' ->> o.id::text) where (c.prior -> 'orgs') ? o.id::text;
  update public.university u set status = (c.prior -> 'universities' ->> u.id::text) where (c.prior -> 'universities') ? u.id::text;
  update public.school s set status = (c.prior -> 'schools' ->> s.id::text) where (c.prior -> 'schools') ? s.id::text;
  -- core.school_sync may have moved a standalone school's organisation: its own saved status wins
  update core.organisation o set status = (c.prior -> 'orgs' ->> o.id::text) where (c.prior -> 'orgs') ? o.id::text;
  perform set_config('core.closure_bypass', 'off', true);
end $$;

create or replace function core.closure_set_hold(p_closure bigint, p_hold boolean, p_note text, p_by_label text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update core.closure set legal_hold = p_hold, legal_hold_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
   where id = p_closure and status in ('closed', 'archived');
  if not found then return jsonb_build_object('error', 'Only a closed or archived institution can be put on hold.'); end if;
  perform core.closure_log(p_closure, case when p_hold then 'legal_hold_on' else 'legal_hold_off' end, p_by_label,
    jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end $$;

-- the console's list: status in words (Active -> Closed (day 12 of 30) -> Archived on <date>)
create or replace function core.closure_list() returns table (id bigint, kind text, label text, status text, status_text text,
  reason text, via text, closed_by_label text, closed_at timestamptz, archive_after timestamptz, archived_at timestamptz,
  legal_hold boolean, legal_hold_note text, target_school bigint, target_account uuid, scope jsonb, last_error text, restored_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.label, c.status,
    case c.status
      when 'closed' then 'Closed (day ' || least(c.grace_days, greatest(1, (now()::date - c.closed_at::date) + 1)) || ' of ' || c.grace_days || ')'
                         || case when c.legal_hold then ' · legal hold' when now() >= c.archive_after then ' · archive due' else '' end
      when 'archiving' then 'Archiving now'
      when 'archived' then 'Archived on ' || to_char(c.archived_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || case when c.legal_hold then ' · legal hold' else '' end
      when 'restoring' then 'Restoring from the archive'
      when 'restored' then 'Active (restored ' || to_char(c.restored_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || ')'
      else 'Active (restored from the archive ' || to_char(c.restored_at at time zone 'Asia/Kolkata', 'DD Mon YYYY') || ')' end,
    c.reason, c.via, c.closed_by_label, c.closed_at, c.archive_after, c.archived_at, c.legal_hold, c.legal_hold_note,
    c.target_school, c.target_account, c.scope, c.last_error, c.restored_at
  from core.closure c order by c.closed_at desc
$$;

-- 7. export (on demand; the app streams it) -------------------------------------------------------------------------------
create or replace function core.closure_area(p_schema text, p_rel text) returns text language sql immutable as $$
  select case
    when p_schema = 'hr' then 'hr'
    when p_schema = 'fin' then 'finance'
    when p_schema = 'exam' or p_rel ~ '(result|mark|grade|transcript)' then 'results'
    when p_rel ~ 'attendance' then 'attendance'
    when p_schema = 'fees' or p_rel ~ '(fee|receipt|payment|concession)' then 'fees'
    when p_rel ~ '^(student|guardian|admission|enquiry|applicant|parent)' then 'students'
    when p_rel ~ '^(staff|teacher)' then 'staff'
    else 'other' end
$$;

create or replace function core.closure_export_tables(p_closure bigint) returns table (area text, tbl text, rows bigint)
language plpgsql stable security definer set search_path = '' as $$
declare c core.closure; r regclass; v_pred text; v_n bigint; v_ns text; v_rel text;
begin
  select * into c from core.closure where id = p_closure;
  if not found or c.status not in ('closed', 'archiving') then return; end if;
  for r in select * from core.closure_tables() loop
    v_pred := core.closure_pred(r, c.scope);
    continue when v_pred is null;
    execute format('select count(*) from %s t where %s', r, v_pred) into v_n;
    continue when v_n = 0;
    select n.nspname, cl.relname into v_ns, v_rel from pg_class cl join pg_namespace n on n.oid = cl.relnamespace where cl.oid = r;
    area := core.closure_area(v_ns, v_rel); tbl := r::text; rows := v_n;
    return next;
  end loop;
end $$;

-- one piece of one table: CSV (with a header on the first piece) or JSON lines; p_after is the last row's position from
-- the previous piece ('' to start). Rows are frozen while closed, so the pieces join up exactly.
create or replace function core.closure_export_chunk(p_closure bigint, p_tbl text, p_after text, p_format text, p_limit int default 2000)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c core.closure; r regclass; v_pred text; v_part boolean; v_cols text[]; v_head text := ''; v_data text; v_next text;
  v_n int; v_lim int := least(greatest(coalesce(p_limit, 2000), 1), 5000); v_where text;
begin
  select * into c from core.closure where id = p_closure;
  if not found or c.status not in ('closed', 'archiving') then return jsonb_build_object('error', 'Not available.'); end if;
  r := to_regclass(p_tbl);
  if r is null or r not in (select * from core.closure_tables()) then return jsonb_build_object('error', 'Unknown table.'); end if;
  v_pred := core.closure_pred(r, c.scope);
  if v_pred is null then return jsonb_build_object('error', 'Unknown table.'); end if;
  select relkind = 'p' into v_part from pg_class where oid = r;
  if coalesce(p_after, '') = '' then
    v_where := 'true';
    if p_format = 'csv' then
      select array_agg(attname::text order by attnum) into v_cols from pg_attribute where attrelid = r and attnum > 0 and not attisdropped;
      v_head := array_to_string(array(select '"' || replace(x, '"', '""') || '"' from unnest(v_cols) x), ',') || E'\n';
    end if;
  elsif v_part then
    v_where := format('(t.tableoid::oid::bigint, t.ctid) > (%s, %L::tid)', split_part(p_after, '/', 1)::bigint, split_part(p_after, '/', 2));
  else
    v_where := format('t.ctid > %L::tid', p_after);
  end if;
  execute format(
    'with p as (select t.tableoid::oid::bigint as o, t.ctid as id, row_to_json(t) as j from %s t where %s and %s order by t.tableoid::oid::bigint, t.ctid limit %s)
     select count(*)::int, string_agg(%s, E''\n'' order by o, id) || E''\n'', (select o::text || ''/'' || id::text from p order by o desc, id desc limit 1) from p',
    r, v_pred, v_where, v_lim,
    case when p_format = 'csv'
      then '(select string_agg(case when e.value is null then '''' else ''"'' || replace(e.value, ''"'', ''""'') || ''"'' end, '','' order by e.ord) from json_each_text(p.j) with ordinality e(key, value, ord))'
      else 'p.j::text' end)
    into v_n, v_data, v_next;
  if not v_part and v_next is not null then v_next := split_part(v_next, '/', 2); end if;
  return jsonb_build_object('data', v_head || coalesce(v_data, ''), 'rows', v_n, 'next', case when v_n = v_lim then v_next end);
end $$;

revoke all on function core.closure_scope(text, bigint, uuid), core.closure_pred(regclass, jsonb), core.closure_tables(),
  core.closure_guard_attach(regclass), core.closure_log(bigint, text, text, jsonb),
  core.close_institution(text, bigint, uuid, text, text, uuid, text), core.restore_closure(bigint, text, text),
  core._closure_put_back(core.closure), core.closure_set_hold(bigint, boolean, text, text), core.closure_list(),
  core.closure_export_tables(bigint), core.closure_export_chunk(bigint, text, text, text, int)
  from public, anon, authenticated;
grant execute on function core.closure_scope(text, bigint, uuid), core.close_institution(text, bigint, uuid, text, text, uuid, text),
  core.restore_closure(bigint, text, text), core.closure_set_hold(bigint, boolean, text, text), core.closure_list(),
  core.closure_export_tables(bigint), core.closure_export_chunk(bigint, text, text, text, int) to service_role;

-- 8. the account's main admin (signed in) -------------------------------------------------------------------------------
create or replace function public._closure_my_accounts() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.id from core.institution_account a where auth.uid() is not null and a.main_admin_user_id = auth.uid()
$$;
revoke all on function public._closure_my_accounts() from public, anon, authenticated;

-- what the main admin may close, and what of theirs is closed now
create or replace function public.closure_mine() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'account_id', a.id, 'account', a.name, 'account_status', a.status,
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'status', s.status) order by s.name)
       from public.school s join core.organisation o on o.id = s.org_id where o.account_id = a.id), '[]'),
    'closures', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'label', l.label, 'status', l.status,
         'status_text', l.status_text, 'closed_at', l.closed_at, 'archive_after', l.archive_after, 'reason', l.reason))
       from core.closure_list() l
       where l.status in ('closed', 'archiving', 'archived', 'restoring')
         and (l.target_account = a.id or l.target_school in (select s.id from public.school s join core.organisation o on o.id = s.org_id where o.account_id = a.id))), '[]')
  ) order by a.name), '[]')
  from core.institution_account a where a.id in (select public._closure_my_accounts())
$$;

create or replace function public.closure_close(p_kind text, p_school bigint, p_reason text, p_confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_account uuid; v_name text; v_email text;
begin
  if p_kind = 'campus' then
    select o.account_id, s.name into v_account, v_name from public.school s join core.organisation o on o.id = s.org_id where s.id = p_school;
  else
    select o.account_id into v_account from public.school s join core.organisation o on o.id = s.org_id where s.id = p_school;
    select a.name into v_name from core.institution_account a where a.id = v_account;
  end if;
  if v_account is null or v_account not in (select public._closure_my_accounts()) then
    return jsonb_build_object('error', 'Only the account''s main admin can close it.');
  end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> lower(btrim(v_name)) then
    return jsonb_build_object('error', 'Type the name exactly as shown to confirm.');
  end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  return core.close_institution(p_kind, case when p_kind = 'campus' then p_school end, case when p_kind = 'account' then v_account end,
    p_reason, 'main_admin', auth.uid(), coalesce(v_email, 'main admin'));
end $$;

create or replace function public._closure_mine_ok(p_closure bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.closure c where c.id = p_closure and (
    c.target_account in (select public._closure_my_accounts())
    or c.target_school in (select s.id from public.school s join core.organisation o on o.id = s.org_id
                            where o.account_id in (select public._closure_my_accounts()))))
$$;
revoke all on function public._closure_mine_ok(bigint) from public, anon, authenticated;

create or replace function public.closure_restore(p_closure bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not public._closure_mine_ok(p_closure) then return jsonb_build_object('error', 'Only the account''s main admin can restore it.'); end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  return core.restore_closure(p_closure, 'main_admin', coalesce(v_email, 'main admin'));
end $$;

create or replace function public.closure_export_tables(p_closure bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public._closure_mine_ok(p_closure) then
    coalesce((select jsonb_agg(jsonb_build_object('area', x.area, 'tbl', x.tbl, 'rows', x.rows) order by x.area, x.tbl)
       from core.closure_export_tables(p_closure) x), '[]') end
$$;

create or replace function public.closure_export_chunk(p_closure bigint, p_tbl text, p_after text, p_format text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public._closure_mine_ok(p_closure) then core.closure_export_chunk(p_closure, p_tbl, p_after, p_format, 2000)
              else jsonb_build_object('error', 'Only the account''s main admin can export it.') end
$$;

revoke all on function public.closure_mine(), public.closure_close(text, bigint, text, text), public.closure_restore(bigint),
  public.closure_export_tables(bigint), public.closure_export_chunk(bigint, text, text, text) from public, anon;
grant execute on function public.closure_mine(), public.closure_close(text, bigint, text, text), public.closure_restore(bigint),
  public.closure_export_tables(bigint), public.closure_export_chunk(bigint, text, text, text) to authenticated, service_role;
