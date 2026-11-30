-- Eternity Finance foundation (0324): roles, the audit trail, maker-checker approvals.
-- Idempotent. Needs 0055 and 0293/0293b/0293c (the second-step gate stays in front of every role function).
--
-- 1. ROLES. fin.role_grant: several roles per person per organisation.
--      owner         account owner (core.membership owner): implicit, not stored
--      finance_head  all finance; approves; locks periods; closes the year (also: membership admin, old fin.team admin)
--      accountant    creates and posts non-money-moving vouchers, masters, reports
--      cashier       fee receipts and own counter (reads nothing else through fin.role)
--      approver      approves items above the limit; cannot approve their own
--      auditor       read-only everything including the audit trail
--      viewer        read only
--    fin.has_role(org, role) answers for one role (finance_head implies accountant, approver and cashier; viewer = any role).
--    fin.role(org) keeps returning admin / accountant / viewer (or null) so 0055 policies and 0293 keep working:
--      admin = owner, membership admin, platform owner, finance_head; accountant = accountant; viewer = approver, auditor, viewer;
--      null = cashier-only (package C adds its own policies with fin.has_role(org,'cashier')).
-- 2. AUDIT TRAIL. fin.audit_event (append-only, monthly partitions): every insert/update/delete on every fin table, old and
--    new row, who, when, IP, browser, device. Attached by trigger; a DDL event trigger attaches it (and the read-only write
--    guard) to every NEW fin table that has org_id, so a table cannot be forgotten; scripts/test-0324.sql fails if one lacks it.
--    There is no function to drop the trigger and no grant to do so. fin.audit_event(...) (function) logs a view / export.
--    Bulk set-based functions may set_config('fin.quiet','on',true) and write ONE summary row with fin.audit_event().
-- 3. APPROVALS (maker-checker). fin.approval_policy (per kind, threshold, who checks), fin.approval (requests).
--      fin.approval_request(org, kind, ref, amount, summary, payload) -> bigint
--        null  = go ahead (no approval needed, or an approved request for this kind+ref was waiting and is now used up)
--        id    = a pending request now exists (or already did): do NOT do the action; return normally (do not raise:
--                that would roll the request back) and tell the person it waits for approval.
--      fin.approval_decide(id, approve, reason): checker role, never the maker (database check). Then the maker repeats the
--      action and fin.approval_request returns null.
--    Kinds: payment, bank_file, refund, concession, fine_waiver, journal, receipt_cancel, period_unlock, year_close,
--           opening_balance, master_edit, voucher_cancel. Built-in defaults apply until the owner sets a policy:
--           payment over 50,000; every refund, fine waiver, concession, receipt cancel, period unlock, year close,
--           opening balance edit, bank file; journal and master_edit only when the owner switches them on.
begin;

-- ============================================================ 1. roles
create table if not exists fin.role_grant (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null check (role in ('finance_head', 'accountant', 'cashier', 'approver', 'auditor', 'viewer')),
  granted_by uuid,
  granted_at timestamptz not null default now(),
  primary key (org_id, user_id, role)
);
create index if not exists fin_role_grant_user on fin.role_grant (user_id);

-- people already in the old fin.team keep their access as grants
insert into fin.role_grant (org_id, user_id, role)
select t.org_id, t.user_id, case t.role when 'admin' then 'finance_head' else t.role end from fin.team t
on conflict do nothing;

create or replace function fin.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function fin.has_role(p_org uuid, p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not app.second_step_pending() and fin.subscribed(p_org) and case p_role
    when 'owner' then exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role = 'owner')
    when 'finance_head' then
         exists (select 1 from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'finance_head')
      or exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'admin')
    when 'accountant' then fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'accountant')
      or exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid() and t.role = 'accountant')
    when 'cashier' then fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'cashier')
    when 'approver' then fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'approver')
    when 'auditor' then
         exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'auditor')
    when 'viewer' then
         fin.has_role(p_org, 'finance_head')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid())
      or exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid())
    else false end
$$;

-- admin / accountant / viewer / null, same contract as 0055 + 0293b (second-step gate first).
create or replace function fin.role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when app.second_step_pending() then null
    when not fin.subscribed(p_org) then null
    when fin.is_platform_owner() then 'admin'
    else (
      with r as (
        select 'finance_head'::text x from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')
        union all select g.role from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
        union all select case t.role when 'admin' then 'finance_head' else t.role end from fin.team t where t.org_id = p_org and t.user_id = auth.uid())
      select case when exists (select 1 from r where x = 'finance_head') then 'admin'
                  when exists (select 1 from r where x = 'accountant') then 'accountant'
                  when exists (select 1 from r where x in ('approver', 'auditor', 'viewer')) then 'viewer' end)
  end
$$;

-- the person may open this organisation (any role, including cashier-only)
create or replace function fin.my_orgs() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o.id from core.organisation o
  where o.status = 'active' and (fin.role(o.id) is not null or fin.has_role(o.id, 'viewer'))
$$;

-- All the person's roles in one call (for the shell).
create or replace function fin.my_roles(p_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r), '{}') from unnest(array['owner', 'finance_head', 'accountant', 'cashier', 'approver', 'auditor', 'viewer']) r
  where fin.has_role(p_org, r)
$$;

alter table fin.role_grant enable row level security;
drop policy if exists role_grant_read on fin.role_grant;
create policy role_grant_read on fin.role_grant for select to authenticated
  using (user_id = auth.uid() or fin.has_role(org_id, 'finance_head') or fin.has_role(org_id, 'owner'));

-- Give and take away. Only the owner makes a finance head; finance heads give the others. Never the last head.
create or replace function fin.grant_role(p_org uuid, p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_member uuid;
begin
  if p_role not in ('finance_head', 'accountant', 'cashier', 'approver', 'auditor', 'viewer') then raise exception 'Unknown role'; end if;
  if not (fin.has_role(p_org, 'owner') or (fin.has_role(p_org, 'finance_head') and p_role <> 'finance_head')) then
    raise exception 'Only the account owner can make a Finance Head; Finance Heads give the other roles';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'finance') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
end $$;

create or replace function fin.revoke_role(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (fin.has_role(p_org, 'owner') or (fin.has_role(p_org, 'finance_head') and p_role <> 'finance_head')) then
    raise exception 'Only the account owner can remove a Finance Head; Finance Heads remove the other roles';
  end if;
  if p_role = 'finance_head'
     and not exists (select 1 from fin.role_grant g where g.org_id = p_org and g.role = 'finance_head' and g.user_id <> p_user)
     and not exists (select 1 from core.membership m where m.org_id = p_org and m.status = 'active' and m.role in ('owner', 'admin') and m.user_id <> p_user) then
    raise exception 'Keep at least one Finance Head';
  end if;
  delete from fin.role_grant where org_id = p_org and user_id = p_user and role = p_role;
  if p_role = 'finance_head' then delete from fin.team where org_id = p_org and user_id = p_user and role = 'admin'; end if;
end $$;

create or replace function fin.list_roles(p_org uuid)
returns table (user_id uuid, email text, name text, role text, granted_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, 'owner'::text, m.created_at
    from core.membership m join auth.users u on u.id = m.user_id
   where m.org_id = p_org and m.role = 'owner' and m.status = 'active' and (fin.has_role(p_org, 'finance_head') or fin.has_role(p_org, 'owner'))
  union all
  select g.user_id, u.email::text, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email)::text, g.role, g.granted_at
    from fin.role_grant g join auth.users u on u.id = g.user_id
   where g.org_id = p_org and (fin.has_role(p_org, 'finance_head') or fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'auditor'))
   order by 4, 3
$$;

-- 0293 person_access and the shared sign-in lookup learn about role_grant (live definitions patched in place).
do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('core.app_person_access(text,uuid,uuid,text)'::regprocedure);
  d2 := replace(d, 'v_in := exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = p_target);',
                   'v_in := exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = p_target) or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = p_target);');
  d2 := replace(d2, 'or exists (select 1 from fin.team t where t.user_id = p_target and t.org_id <> p_org)',
                    'or exists (select 1 from fin.team t where t.user_id = p_target and t.org_id <> p_org) or exists (select 1 from fin.role_grant g where g.user_id = p_target and g.org_id <> p_org)');
  if d2 = d then
    if d not like '%fin.role_grant%' then raise exception 'person_access patch did not apply'; end if;
  else
    execute d2;
  end if;
  d := pg_get_functiondef('core.login_for_email(text)'::regprocedure);
  if d not like '%fin.role_grant%' then
    d2 := replace(d, 'or exists (select 1 from fin.team t where t.user_id = u.id)',
                     'or exists (select 1 from fin.team t where t.user_id = u.id) or exists (select 1 from fin.role_grant g where g.user_id = u.id)');
    if d2 = d then raise exception 'login_for_email patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

-- ============================================================ 2. audit trail
create sequence if not exists fin.audit_event_id_seq;
create table if not exists fin.audit_event (
  id         bigint not null default nextval('fin.audit_event_id_seq'),
  org_id     uuid not null references core.organisation(id) on delete cascade,
  at         timestamptz not null default now(),
  actor_id   uuid,
  actor_name text,
  kind       text not null check (kind in ('change', 'view', 'export', 'refused', 'billing', 'signup', 'approval', 'batch')),
  action     text,                    -- added / changed / removed / viewed / exported ...
  entity     text,                    -- table or screen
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
alter sequence fin.audit_event_id_seq owned by fin.audit_event.id;
create table if not exists fin.audit_event_default partition of fin.audit_event default;
create index if not exists fin_audit_org_at on fin.audit_event (org_id, at desc, id desc);
create index if not exists fin_audit_entity on fin.audit_event (org_id, entity, entity_id, at desc);
create index if not exists fin_audit_actor on fin.audit_event (org_id, actor_id, at desc);

create or replace function fin.audit_ensure_partitions() returns void
language plpgsql security definer set search_path = '' as $$
declare m date; nm text;
begin
  for i in -1..14 loop
    m := (date_trunc('month', now() at time zone 'utc') + make_interval(months => i))::date;
    nm := 'audit_event_' || to_char(m, 'YYYY_MM');
    if to_regclass('fin.' || nm) is null then
      perform set_config('fin.purge', 'on', true);
      execute format('create table fin.%I (like fin.audit_event including defaults including constraints)', nm);
      execute format('with moved as (delete from fin.audit_event_default where at >= %L and at < %L returning *) insert into fin.%I select * from moved',
                     m, (m + interval '1 month')::date, nm);
      execute format('alter table fin.audit_event attach partition fin.%I for values from (%L) to (%L)', nm, m, (m + interval '1 month')::date);
      perform set_config('fin.purge', 'off', true);
    end if;
  end loop;
end $$;
select fin.audit_ensure_partitions();

-- Nobody edits or deletes; rows go only with their organisation (a cascade) or the retention job.
create or replace function fin.audit_event_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and (current_setting('fin.purge', true) = 'on' or pg_trigger_depth() > 1) then return old; end if;
  raise exception 'The audit trail cannot be edited';
end $$;
drop trigger if exists audit_event_no_change on fin.audit_event;
create trigger audit_event_no_change before update or delete on fin.audit_event
  for each row execute function fin.audit_event_append_only();

create or replace function fin._ua_family(p text) returns text language sql immutable as $$
  select case when p is null or p = '' then null else
    (case when p ~* 'edg/' then 'Edge' when p ~* 'opr/|opera' then 'Opera' when p ~* 'samsungbrowser' then 'Samsung Internet'
          when p ~* 'chrome|crios' then 'Chrome' when p ~* 'firefox|fxios' then 'Firefox' when p ~* 'safari' then 'Safari'
          when p ~* 'node|undici|deno|bun' then 'Server' else 'Other browser' end)
    || ' on ' ||
    (case when p ~* 'android' then 'Android' when p ~* 'iphone|ipad|ios' then 'iPhone/iPad' when p ~* 'windows' then 'Windows'
          when p ~* 'mac os|macintosh' then 'Mac' when p ~* 'linux' then 'Linux' else 'unknown device' end) end
$$;

-- values that are credentials are never copied into the trail
create or replace function fin._mask(j jsonb) returns jsonb language sql immutable as $$
  select case when j is null then null else
    (select coalesce(jsonb_object_agg(k, case when k ~* '(password|secret|token|api_key|key_hash|credential|bank_account_no|account_number|ifsc|logo_data)' then to_jsonb('•••'::text) else v end), '{}'::jsonb)
       from jsonb_each(j) e(k, v)) end
$$;

-- The one writer. Not callable by users (the public wrapper fin.audit_event(...) checks the caller first).
create or replace function fin._log(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text, p_label text,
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
  insert into fin.audit_event (org_id, actor_id, actor_name, kind, action, entity, entity_id, label, old_data, new_data, diff, detail, ip, ua, country, device)
  values (p_org, v_actor, v_name, p_kind, p_action, p_entity, left(p_entity_id, 80), left(p_label, 160), p_old, p_new, p_diff, p_detail,
          case when v_ip ~ '^[0-9a-fA-F:.]+$' then v_ip::inet end, fin._ua_family(h ->> 'user-agent'), left(h ->> 'cf-ipcountry', 2), left(v_dev, 60));
end $$;

-- Row trigger: old and new row, only the fields that changed in the diff.
create or replace function fin.audit_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  v_diff jsonb; v_id text;
begin
  if current_setting('fin.quiet', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(fin._mask(jsonb_build_object(k, o -> k)) -> k, fin._mask(jsonb_build_object(k, n -> k)) -> k)) into v_diff
      from jsonb_object_keys(n) k where k not in ('updated_at') and (n -> k) is distinct from (o -> k);
    if v_diff is null then return null; end if;
  end if;
  v_id := coalesce(r ->> 'id', concat_ws(':', r ->> 'user_id', r ->> 'role'), r ->> 'org_id');
  perform fin._log((r ->> 'org_id')::uuid, 'change',
    case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'removed' end,
    tg_table_name, v_id,
    coalesce(r ->> 'name', r ->> 'legal_name', r ->> 'number', r ->> 'code', r ->> 'role', r ->> 'kind'),
    case when tg_op <> 'INSERT' then fin._mask(o) end, case when tg_op <> 'DELETE' then fin._mask(n) end, v_diff, null);
  return null;
end $$;

-- Statement trigger for append-only ledger tables: one summary row per statement.
create or replace function fin.audit_batch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('fin.quiet', true) = 'on' then return null; end if;
  perform fin._log(x.org_id, 'batch', 'added', tg_table_name, null, x.n || ' rows', null, null, null,
                   jsonb_build_object('rows', x.n, 'first_id', x.a, 'last_id', x.b))
  from (select org_id, count(*) n, min(id) a, max(id) b from new_rows group by org_id) x;
  return null;
end $$;

-- Attach the trail to a table with an org_id column. (Done automatically for new tables by the event trigger below.)
create or replace function fin.audit_attach(p_table regclass) returns void
language plpgsql set search_path = '' as $$
begin
  execute format('drop trigger if exists audit_change on %s', p_table);
  execute format('create trigger audit_change after insert or update or delete on %s for each row execute function fin.audit_change()', p_table);
end $$;

-- Public logger for views and exports (not for changes: triggers do that).
create or replace function fin.audit_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text default null,
                                           p_label text default null, p_detail jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('view', 'export', 'refused', 'approval') then raise exception 'Only views, exports, refusals and approvals are logged by hand'; end if;
  if not fin.has_role(p_org, 'viewer') then return; end if;
  if p_kind = 'view' and exists (select 1 from fin.audit_event a where a.org_id = p_org and a.actor_id = auth.uid() and a.kind = 'view'
      and a.entity = p_entity and a.entity_id is not distinct from left(p_entity_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  perform fin._log(p_org, p_kind, p_action, left(p_entity, 60), p_entity_id, p_label, null, null, null, p_detail);
end $$;

-- every existing fin table (except the trail itself, billing history and partitions)
do $a$
declare t record;
begin
  for t in select c.oid::regclass as r, c.relname from pg_class c
           where c.relnamespace = 'fin'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
             and c.relname not in ('audit_event', 'billing_event', 'gl_entry') and c.relname not like 'audit_event\_%'
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped) loop
    perform fin.audit_attach(t.r);
  end loop;
end $a$;
drop trigger if exists audit_batch on fin.gl_entry;
create trigger audit_batch after insert on fin.gl_entry referencing new table as new_rows for each statement execute function fin.audit_batch();

-- ============================================================ 3. approvals
create table if not exists fin.approval_policy (
  org_id       uuid not null references core.organisation(id) on delete cascade,
  kind         text not null check (kind in ('payment', 'bank_file', 'refund', 'concession', 'fine_waiver', 'journal', 'receipt_cancel',
                                              'period_unlock', 'year_close', 'opening_balance', 'master_edit', 'voucher_cancel')),
  required     boolean not null default true,
  threshold    numeric(15,2) check (threshold is null or threshold >= 0),   -- approval needed when amount > threshold (null = always)
  checker_role text not null default 'approver' check (checker_role in ('approver', 'finance_head')),
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  primary key (org_id, kind)
);

create table if not exists fin.approval (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  kind        text not null check (kind in ('payment', 'bank_file', 'refund', 'concession', 'fine_waiver', 'journal', 'receipt_cancel',
                                             'period_unlock', 'year_close', 'opening_balance', 'master_edit', 'voucher_cancel')),
  ref         text not null check (char_length(ref) between 1 and 120),
  amount      numeric(15,2),
  summary     text check (summary is null or char_length(summary) <= 300),
  payload     jsonb not null default '{}'::jsonb,
  checker_role text not null default 'approver',
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'used')),
  maker_id    uuid not null,
  checker_id  uuid,
  reason      text check (reason is null or char_length(reason) <= 300),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  used_at     timestamptz,
  -- the database refuses a maker deciding their own request
  check (checker_id is null or checker_id <> maker_id),
  check (checker_id is not null or status in ('pending', 'cancelled'))
);
create index if not exists fin_approval_org on fin.approval (org_id, status, created_at desc);
create unique index if not exists fin_approval_one_open on fin.approval (org_id, kind, ref) where status in ('pending', 'approved');
create index if not exists fin_approval_maker on fin.approval (maker_id);
select fin.audit_attach('fin.approval_policy'), fin.audit_attach('fin.approval'), fin.audit_attach('fin.role_grant');

-- is approval needed for this kind and amount? built-in defaults until the owner sets a policy
create or replace function fin._approval_rule(p_org uuid, p_kind text, p_amount numeric)
returns table (needed boolean, checker_role text)
language sql stable security definer set search_path = '' as $$
  select case when p.org_id is not null then p.required and (p.threshold is null or coalesce(p_amount, 0) > p.threshold)
              else case p_kind when 'payment' then coalesce(p_amount, 0) > 50000
                               when 'journal' then false when 'master_edit' then false when 'voucher_cancel' then false
                               else true end end,
         coalesce(p.checker_role, case when p_kind in ('period_unlock', 'year_close', 'opening_balance') then 'finance_head' else 'approver' end)
  from (select 1) x left join fin.approval_policy p on p.org_id = p_org and p.kind = p_kind
$$;

create or replace function fin.approval_needed(p_org uuid, p_kind text, p_amount numeric default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select r.needed from fin._approval_rule(p_org, p_kind, p_amount) r where fin.has_role(p_org, 'viewer')
$$;

create or replace function fin.approval_request(p_org uuid, p_kind text, p_ref text, p_amount numeric default null,
                                                p_summary text default null, p_payload jsonb default '{}'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_rule record; a fin.approval; v_me uuid := auth.uid();
begin
  if v_me is null or not fin.has_role(p_org, 'viewer') then raise exception 'Not allowed'; end if;
  select * into v_rule from fin._approval_rule(p_org, p_kind, p_amount);
  if not v_rule.needed then return null; end if;
  select * into a from fin.approval where org_id = p_org and kind = p_kind and ref = p_ref and status in ('pending', 'approved') for update;
  if found then
    if a.status = 'approved' then
      -- approved earlier (by someone else): this is the go-ahead, used once; the amount must not have grown since
      if coalesce(p_amount, 0) > coalesce(a.amount, 0) then
        update fin.approval set status = 'cancelled', reason = 'Amount changed after approval' where id = a.id;
      else
        update fin.approval set status = 'used', used_at = now() where id = a.id;
        return null;
      end if;
    else
      return a.id;
    end if;
  end if;
  insert into fin.approval (org_id, kind, ref, amount, summary, payload, checker_role, maker_id)
  values (p_org, p_kind, left(p_ref, 120), p_amount, left(p_summary, 300), coalesce(p_payload, '{}'::jsonb), v_rule.checker_role, v_me)
  returning id into a.id;
  return a.id;
end $$;

create or replace function fin.approval_decide(p_id bigint, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a fin.approval; v_me uuid := auth.uid();
begin
  select * into a from fin.approval where id = p_id for update;
  if not found or v_me is null then raise exception 'Not found'; end if;
  if a.status <> 'pending' then raise exception 'This request was already %', a.status; end if;
  if not (case a.checker_role when 'finance_head' then fin.has_role(a.org_id, 'finance_head') else fin.has_role(a.org_id, 'approver') end) then
    raise exception 'You cannot approve this';
  end if;
  if coalesce(a.maker_id = v_me, true) then raise exception 'You cannot approve your own request'; end if;
  if not p_approve and coalesce(btrim(p_reason), '') = '' then raise exception 'Say why you are turning it down'; end if;
  update fin.approval set status = case when p_approve then 'approved' else 'rejected' end, checker_id = v_me,
         reason = left(p_reason, 300), decided_at = now() where id = a.id;
  perform fin._log(a.org_id, 'approval', case when p_approve then 'approved' else 'rejected' end, 'approval', a.id::text, a.summary,
                   null, null, null, jsonb_build_object('kind', a.kind, 'ref', a.ref, 'amount', a.amount, 'maker', a.maker_id));
end $$;

create or replace function fin.approval_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update fin.approval set status = 'cancelled' where id = p_id and status = 'pending' and maker_id = auth.uid() and fin.has_role(org_id, 'viewer');
  if not found then raise exception 'Only the person who asked can withdraw a waiting request'; end if;
end $$;

-- policy: only the owner or a finance head sets it (money fields are checked here, not in the screen)
create or replace function fin.approval_policy_set(p_org uuid, p_kind text, p_required boolean, p_threshold numeric, p_checker text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head')) then raise exception 'Only the owner or a Finance Head sets approval rules'; end if;
  insert into fin.approval_policy (org_id, kind, required, threshold, checker_role, updated_by)
  values (p_org, p_kind, p_required, p_threshold, coalesce(p_checker, 'approver'), auth.uid())
  on conflict (org_id, kind) do update set required = excluded.required, threshold = excluded.threshold,
    checker_role = excluded.checker_role, updated_by = auth.uid(), updated_at = now();
end $$;

-- ============================================================ 4. a table cannot be forgotten: new fin tables get the trail
create or replace function fin._autoattach() returns event_trigger
language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  for o in select * from pg_event_trigger_ddl_commands() where object_type = 'table' and schema_name = 'fin' loop
    if to_regclass(o.object_identity) is not null
       and (select not c.relispartition and c.relname not in ('audit_event', 'billing_event', 'gl_entry') and c.relname not like 'audit_event\_%' from pg_class c where c.oid = o.objid)
       and exists (select 1 from pg_attribute a where a.attrelid = o.objid and a.attname = 'org_id' and not a.attisdropped) then
      perform fin.audit_attach(o.objid::regclass);
      if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(o.objid::regclass); end if;
    end if;
  end loop;
end $$;
do $e$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'fin_autoattach') then
    create event trigger fin_autoattach on ddl_command_end when tag in ('CREATE TABLE') execute function fin._autoattach();
  end if;
exception when others then
  raise notice 'event trigger not created (%): builders must call fin.audit_attach / fin.attach_write_guard themselves', sqlerrm;
end $e$;

-- ============================================================ 5. row security and grants
alter table fin.audit_event enable row level security;
alter table fin.approval_policy enable row level security;
alter table fin.approval enable row level security;

drop policy if exists audit_read on fin.audit_event;
create policy audit_read on fin.audit_event for select to authenticated
  using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head') or fin.has_role(org_id, 'auditor'));
drop policy if exists policy_read on fin.approval_policy;
create policy policy_read on fin.approval_policy for select to authenticated using (fin.has_role(org_id, 'viewer'));
drop policy if exists approval_read on fin.approval;
create policy approval_read on fin.approval for select to authenticated
  using (maker_id = auth.uid() or fin.has_role(org_id, 'approver') or fin.has_role(org_id, 'auditor'));

revoke all on fin.audit_event, fin.approval_policy, fin.approval, fin.role_grant from anon, authenticated;
grant select on fin.audit_event, fin.approval_policy, fin.approval, fin.role_grant to authenticated;
grant all on fin.audit_event, fin.approval_policy, fin.approval, fin.role_grant to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke execute on function fin._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb), fin._approval_rule(uuid, text, numeric),
  fin._mask(jsonb), fin._ua_family(text), fin.audit_change(), fin.audit_batch(), fin._autoattach(), fin.audit_event_append_only(),
  fin.audit_ensure_partitions(), fin.audit_attach(regclass) from public, anon, authenticated;
grant execute on function fin.audit_ensure_partitions(), fin._log(uuid, text, text, text, text, text, jsonb, jsonb, jsonb, jsonb) to service_role;
revoke execute on function fin.has_role(uuid, text), fin.my_roles(uuid), fin.today(), fin.grant_role(uuid, text, text), fin.revoke_role(uuid, uuid, text),
  fin.list_roles(uuid), fin.audit_event(uuid, text, text, text, text, text, jsonb), fin.approval_needed(uuid, text, numeric),
  fin.approval_request(uuid, text, text, numeric, text, jsonb), fin.approval_decide(bigint, boolean, text), fin.approval_cancel(bigint),
  fin.approval_policy_set(uuid, text, boolean, numeric, text), fin.my_orgs(), fin.role(uuid) from public, anon;
grant execute on function fin.has_role(uuid, text), fin.my_roles(uuid), fin.today(), fin.grant_role(uuid, text, text), fin.revoke_role(uuid, uuid, text),
  fin.list_roles(uuid), fin.audit_event(uuid, text, text, text, text, text, jsonb), fin.approval_needed(uuid, text, numeric),
  fin.approval_request(uuid, text, text, numeric, text, jsonb), fin.approval_decide(bigint, boolean, text), fin.approval_cancel(bigint),
  fin.approval_policy_set(uuid, text, boolean, numeric, text), fin.my_orgs(), fin.role(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
