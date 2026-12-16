-- =============================================================================
-- 1024 Restricted access = read-only, enforced in the database. Owner, 16 Dec 2026.
--
-- Billing's "restrict access" flag (1003, unpaid or bounced) now puts the customer's whole account (every organisation, school,
-- college and university on it, so CampusTwin and every Eternity product) in read-only mode:
--   * everyone can still sign in and read everything; nothing is deleted;
--   * nobody can write: every insert / update / delete of one of its rows fails with a clear message;
--   * what stays open: paying our own invoice (billing schema, the quote link), and Owner / Billing lifting it (console).
-- Mechanism: the closure guard (0930 / 0932, core.closure_guard, a trigger on every tenant table, attached to new tables by
-- core._closure_autoattach) is the ONE central check. It now also reads core.restrict_block (kind, key), filled and emptied
-- by core.billing_restrict. Same keys (school_id, org_id, account_id), same per-transaction "anything blocked?" memo.
-- Unlike a closure: sign-in is NOT blocked, and the bookkeeping tables the guard marks 'skip' (sign-in and access logs, read
-- marks, notification queues, logins and memberships) keep working, so people can sign in and read. A write made inside
-- another trigger or by a scheduled job is quietly left out, as for a closure (it never breaks a job or another institution).
-- core.read_only_of(kind, key) is the helper; public.read_only_me() (CampusTwin) and public.read_only_org(org) (the other
-- products) tell the screens, which show a banner.
-- Self-test: scripts/test-1024.sql. Idempotent.
-- =============================================================================
begin;

create table if not exists core.restrict_block (
  kind        text not null check (kind in ('school', 'university', 'org', 'account')),
  key         text not null,
  customer_id bigint not null,
  since       timestamptz not null default now(),
  primary key (kind, key, customer_id)
);
alter table core.restrict_block enable row level security;
revoke all on core.restrict_block from public, anon, authenticated;
grant select on core.restrict_block to service_role;

-- the helper: is this school / university / organisation / account read-only for payment?
create or replace function core.read_only_of(p_kind text, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from core.restrict_block b where b.kind = p_kind and b.key = p_key)
$$;

-- the guard (0932's body, plus the restriction). Fast path once per transaction: is anything closed or restricted at all?
create or replace function core.closure_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i int; k text; v_new text; v_old text; v_kind text; v_hit boolean := false; v_ro boolean := false; v_memo text := current_setting('core.cb', true);
begin
  if v_memo = 'n' or current_setting('core.closure_bypass', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if v_memo is null or v_memo = '' then
    if not exists (select 1 from core.closure_block) and not exists (select 1 from core.restrict_block) then
      perform set_config('core.cb', 'n', true);
      return case when tg_op = 'DELETE' then old else new end;
    end if;
    perform set_config('core.cb', 'y', true);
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
    if not v_ro and exists (select 1 from core.restrict_block b where b.kind = v_kind and b.key in (v_new, v_old)) then
      v_ro := true;
    end if;
  end loop;
  if v_hit then
    if tg_argv[0] = 'skip' or pg_trigger_depth() > 1 or current_setting('application_name', true) = 'pg_cron' then
      return null;
    end if;
    raise exception 'This institution''s account is closed, so its data is read-only.' using errcode = 'P0001',
      hint = 'Restore the institution first (console > Closures, or the account''s main admin).';
  end if;
  if not v_ro or tg_argv[0] = 'skip' then return case when tg_op = 'DELETE' then old else new end; end if;
  -- restricted for payment: read-only, but signing in and reading go on
  if pg_trigger_depth() > 1 or current_setting('application_name', true) = 'pg_cron' then
    return null;
  end if;
  raise exception 'This institution''s account is read-only until a payment to CampusTwin is settled. You can view everything; nothing has been deleted.'
    using errcode = 'P0001', hint = 'The institution''s main admin can pay the invoice, or contact CampusTwin billing.';
end $$;

create or replace function core._restrict_cb_forget() returns trigger language plpgsql as $$
begin
  perform set_config('core.cb', '', true);
  return null;
end $$;
drop trigger if exists restrict_block_forget on core.restrict_block;
create trigger restrict_block_forget after insert or update or delete on core.restrict_block
  for each statement execute function core._restrict_cb_forget();

-- put a customer's blocks in place / take them away (the account when known, else its university or school)
create or replace function billing._restrict_apply(p_customer bigint, p_on boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare c billing.customer; v_scope jsonb; n int;
begin
  delete from core.restrict_block where customer_id = p_customer;
  if not p_on then return 0; end if;
  select * into c from billing.customer where id = p_customer;
  v_scope := case
    when c.account_id is not null then core.closure_scope('account', null, c.account_id)
    when c.university_id is not null then core.closure_scope('account', null, (select o.account_id from public.university u join core.organisation o on o.id = u.org_id where u.id = c.university_id))
    when c.school_id is not null then core.closure_scope('account', null, core.account_of_school(c.school_id)) end;
  if v_scope is null then return 0; end if;
  insert into core.restrict_block (kind, key, customer_id)
  select 'school', x, p_customer from jsonb_array_elements_text(v_scope->'schools') x
  union all select 'university', x, p_customer from jsonb_array_elements_text(v_scope->'universities') x
  union all select 'org', x, p_customer from jsonb_array_elements_text(v_scope->'orgs') x
  union all select 'account', x, p_customer from jsonb_array_elements_text(v_scope->'accounts') x
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- 1003's flag, now with the read-only effect (Owner, Admin, Billing)
create or replace function core.billing_restrict(p_email text, p_customer bigint, p_on boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c billing.customer; n int;
begin
  if not console._has(p_email, 'money.manage') then return jsonb_build_object('error', 'Only Billing, an Owner or an Admin restricts an account.'); end if;
  select * into c from billing.customer where id = p_customer for update;
  if c.id is null then return jsonb_build_object('error', 'Not found.'); end if;
  if c.live_at is null then return jsonb_build_object('error', 'The account is not live.'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then return jsonb_build_object('error', 'Give the reason.'); end if;
  if p_on = c.restricted then return jsonb_build_object('error', case when p_on then 'Already restricted.' else 'Not restricted.' end); end if;
  update billing.customer set restricted = p_on, restricted_at = now(), restricted_by = lower(p_email), restricted_reason = left(btrim(p_reason), 500) where id = c.id;
  n := billing._restrict_apply(c.id, p_on);
  if p_on and n = 0 then raise exception 'The account''s institution was not found, so it cannot be made read-only.'; end if;
  perform billing._log(p_email, case when p_on then 'restricted access' else 'lifted restriction' end, c.name, jsonb_build_object('reason', p_reason, 'blocks', n));
  perform sales._event(c.lead_id, 'system', case when p_on then 'Access RESTRICTED (read-only): ' else 'Restriction lifted: ' end || btrim(p_reason) || '.', p_email);
  return jsonb_build_object('ok', true, 'blocks', n);
end $$;

-- customers already flagged before this (the flag had no effect yet)
do $$ declare c record; begin
  for c in select id from billing.customer where restricted and live_at is not null loop perform billing._restrict_apply(c.id, true); end loop;
end $$;

-- the screens: is the signed-in campus read-only? (staff get the reason; parents and students a plain notice)
create or replace function public.read_only_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint;
begin
  if auth.uid() is null then return jsonb_build_object('read_only', false); end if;
  v_school := public.current_school_id();
  if v_school is null or not core.read_only_of('school', v_school::text) then return jsonb_build_object('read_only', false); end if;
  return jsonb_build_object('read_only', true, 'staff', exists (select 1 from public.profile p where p.id = auth.uid() and p.role = 'staff'),
    'since', (select min(b.since) from core.restrict_block b where b.kind = 'school' and b.key = v_school::text));
end $$;
create or replace function public.read_only_org(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('read_only', auth.uid() is not null and p_org is not null and core.read_only_of('org', p_org::text))
$$;

revoke all on function core.read_only_of(text, text), billing._restrict_apply(bigint, boolean), core.billing_restrict(text, bigint, boolean, text) from public, anon, authenticated;
grant execute on function core.read_only_of(text, text), billing._restrict_apply(bigint, boolean), core.billing_restrict(text, bigint, boolean, text) to service_role;
revoke all on function public.read_only_me(), public.read_only_org(uuid) from public, anon;
grant execute on function public.read_only_me(), public.read_only_org(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
