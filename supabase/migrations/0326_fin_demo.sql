-- Eternity Finance demo (0326): one fictional school trust organisation with seven demo logins (one per role),
-- rebuilt every night so it stays clean. Same pattern as HR 0285.
--   * fin.demo_site         marks THE demo organisation (the only one the rebuild ever touches)
--   * fin.is_demo()         is the signed-in person a demo login (email ends @fin-demo.example.test)
--   * demo guard            demo logins cannot change sign-in, billing, roles, approval rules or the organisation
--   * fin.demo_login_ok / fin.demo_flag   the Worker's checks before it signs a demo button in (service role only)
--   * fin.demo_rebuild()    wipes and rebuilds the demo organisation (database owner only; pg_cron nightly)
-- The seven logins are made by scripts/demo-fin.mjs (random shared password kept in .env.tokens.local and a Worker secret).
-- EXTENSION POINT for packages B to F: after the base books are built, the rebuild calls every function named
--   fin.demo_extend_<anything>(p_org uuid, p_users jsonb)       p_users = {"owner": uuid, "head": uuid, "accountant": uuid, ...}
-- in name order (a failing one is reported in the result, never stops the rebuild). The function runs as the database owner;
-- act as a demo login with fin._demo_as(user) so the real checks run, and end with fin._demo_as(null).
-- Everything the base build makes goes through the real functions (setup, post_voucher, approvals) as the right demo login.
begin;

create table if not exists fin.demo_site (
  one    boolean primary key default true check (one),
  org_id uuid not null
);
alter table fin.demo_site enable row level security;
revoke all on fin.demo_site from public, anon, authenticated;

create or replace function fin.is_demo() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(lower(auth.jwt() ->> 'email') like '%@fin-demo.example.test', false)
$$;
grant execute on function fin.is_demo() to authenticated, anon, service_role;

create or replace function fin.demo_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if fin.is_demo() then
    raise exception 'This is a demo login, so this change is switched off.' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $g$
declare t text;
begin
  foreach t in array array['core.membership', 'core.subscription', 'core.organisation', 'fin.role_grant', 'fin.team', 'fin.invoice',
                           'fin.billing_event', 'fin.approval_policy'] loop
    if to_regclass(t) is not null then
      execute format('drop trigger if exists fin_demo_guard on %s', t);
      execute format('create trigger fin_demo_guard before insert or update or delete on %s for each row execute function fin.demo_guard()', t);
    end if;
  end loop;
end $g$;

-- A demo login keeps its email and password, whoever asks (a direct call to the auth API too).
create or replace function fin.demo_guard_auth_user() returns trigger
language plpgsql set search_path = '' as $$
begin
  if lower(old.email) like '%@fin-demo.example.test'
     and ((old.encrypted_password is not null and old.encrypted_password <> '' and new.encrypted_password is distinct from old.encrypted_password)
          or new.email is distinct from old.email) then
    raise exception 'Demo logins keep their password and email.';
  end if;
  return new;
end $$;
drop trigger if exists fin_demo_guard_auth_user on auth.users;
create trigger fin_demo_guard_auth_user before update of encrypted_password, email on auth.users
  for each row execute function fin.demo_guard_auth_user();
revoke all on function fin.demo_guard_auth_user(), fin.demo_guard() from public, anon, authenticated;

create or replace function fin.demo_login_ok(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join core.membership m on m.user_id = u.id and m.status = 'active'
    join fin.demo_site s on s.org_id = m.org_id
    where lower(u.email) = lower(btrim(p_email)) and lower(u.email) like '%@fin-demo.example.test')
$$;
revoke all on function fin.demo_login_ok(text) from public, anon, authenticated;
grant execute on function fin.demo_login_ok(text) to service_role;

-- A demo login is marked in its app_metadata (only the server can write it); the sign-in checks then skip the second step.
create or replace function fin.demo_flag(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not fin.demo_login_ok(p_email) then return false; end if;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"demo": true}'::jsonb
   where lower(email) = lower(btrim(p_email)) and coalesce(raw_app_meta_data ->> 'demo', '') <> 'true';
  return true;
end $$;
revoke all on function fin.demo_flag(text) from public, anon, authenticated;
grant execute on function fin.demo_flag(text) to service_role;

-- The shared "set your password" / "reset 2-step" check (0293) refuses finance demo logins too (live definition patched in place).
do $p$
declare d text; d2 text;
begin
  d := pg_get_functiondef('core.app_person_access(text,uuid,uuid,text)'::regprocedure);
  if d not like '%fin-demo.example.test%' then
    d2 := replace(d, 'lower(u.email) like ''%@hr-demo.example.test''', '(lower(u.email) like ''%@hr-demo.example.test'' or lower(u.email) like ''%@fin-demo.example.test'')');
    if d2 = d then raise exception 'person_access demo patch did not apply'; end if;
    execute d2;
  end if;
end $p$;

-- ============================================================ helpers (database owner only)
create or replace function fin._demo_as(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if p_user is null then
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_user, 'role', 'authenticated', 'email', (select u.email from auth.users u where u.id = p_user))::text, true);
  end if;
end $$;

-- one-line invoice or bill, posted; returns the voucher id
create or replace function fin._demo_doc(p_org uuid, p_kind text, p_date date, p_party bigint, p_account text, p_desc text, p_rate numeric, p_tax numeric)
returns bigint language plpgsql set search_path = '' as $$
declare v bigint;
begin
  insert into fin.voucher (org_id, kind, date, due_date, party_id, narration)
  values (p_org, p_kind, p_date, p_date + 30, p_party, p_desc) returning id into v;
  insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate)
  values (p_org, v, 1, p_desc, (select a.id from fin.account a where a.org_id = p_org and a.code = p_account), 1, p_rate, p_tax);
  perform fin.post_voucher(v);
  return v;
end $$;

-- receipt or payment against one document, posted
create or replace function fin._demo_settle(p_org uuid, p_kind text, p_date date, p_party bigint, p_against bigint, p_amount numeric, p_ref text)
returns bigint language plpgsql set search_path = '' as $$
declare v bigint;
begin
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, reference)
  values (p_org, p_kind, p_date, p_party, (select a.id from fin.account a where a.org_id = p_org and a.code = '1121'), p_amount, p_ref) returning id into v;
  insert into fin.allocation (org_id, voucher_id, against_id, amount) values (p_org, v, p_against, p_amount);
  perform fin.post_voucher(v);
  return v;
end $$;

-- two-line journal, posted
create or replace function fin._demo_jv(p_org uuid, p_date date, p_dr text, p_cr text, p_amount numeric, p_memo text)
returns bigint language plpgsql set search_path = '' as $$
declare v bigint;
begin
  insert into fin.voucher (org_id, kind, date, narration) values (p_org, 'journal', p_date, p_memo) returning id into v;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo) values
    (p_org, v, 1, (select a.id from fin.account a where a.org_id = p_org and a.code = p_dr), p_amount, 0, p_memo),
    (p_org, v, 2, (select a.id from fin.account a where a.org_id = p_org and a.code = p_cr), 0, p_amount, p_memo);
  perform fin.post_voucher(v);
  return v;
end $$;
revoke all on function fin._demo_as(uuid), fin._demo_doc(uuid, text, date, bigint, text, text, numeric, numeric),
  fin._demo_settle(uuid, text, date, bigint, bigint, numeric, text), fin._demo_jv(uuid, date, text, text, numeric, text) from public, anon, authenticated, service_role;

-- ============================================================ the rebuild
-- Remove every row of one organisation (fin and core), table by table; triggers are switched off for the delete.
create or replace function fin._demo_wipe(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  execute 'set local session_replication_role = replica';
  delete from core.product_access where membership_id in (select m.id from core.membership m where m.org_id = p_org);
  for r in select n.nspname, c.relname
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
           where n.nspname in ('fin', 'core') and c.relkind in ('r', 'p') and not c.relispartition
             and not (n.nspname = 'fin' and c.relname = 'demo_site')
             and not (n.nspname = 'core' and c.relname = 'organisation') loop
    execute format('delete from %I.%I where org_id = $1', r.nspname, r.relname) using p_org;
  end loop;
  delete from core.organisation where id = p_org;
  execute 'set local session_replication_role = origin';
end $$;

create or replace function fin.demo_remove() returns void
language plpgsql security definer set search_path = '' as $$
declare v_site fin.demo_site;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can remove the demo';
  end if;
  select * into v_site from fin.demo_site where one;
  if found then
    perform fin._demo_wipe(v_site.org_id);
    delete from fin.demo_site where one;
  end if;
end $$;
revoke all on function fin._demo_wipe(uuid), fin.demo_remove() from public, anon, authenticated, service_role;

create or replace function fin.demo_rebuild() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare
  v_suffix constant text := '@fin-demo.example.test';
  o uuid; v_site fin.demo_site; v_plan uuid; v_users jsonb;
  u_owner uuid; u_head uuid; u_acc uuid; u_cash uuid; u_appr uuid; u_aud uuid; u_view uuid;
  today date := fin.today(); mstart date; d date; i int;
  p_canteen bigint; p_sponsor bigint; p_hall bigint; p_stat bigint; p_power bigint; p_labs bigint; p_audit bigint; p_fix bigint;
  b_elec bigint; b_stat bigint; b_labs bigint; inv1 bigint; inv2 bigint; ap bigint; ap2 bigint;
  r record; v_failed jsonb := '[]'::jsonb; v_ext int := 0;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can rebuild the demo';
  end if;
  select id into u_owner from auth.users where lower(email) = 'owner' || v_suffix;
  select id into u_head  from auth.users where lower(email) = 'head' || v_suffix;
  select id into u_acc   from auth.users where lower(email) = 'accountant' || v_suffix;
  select id into u_cash  from auth.users where lower(email) = 'cashier' || v_suffix;
  select id into u_appr  from auth.users where lower(email) = 'approver' || v_suffix;
  select id into u_aud   from auth.users where lower(email) = 'auditor' || v_suffix;
  select id into u_view  from auth.users where lower(email) = 'viewer' || v_suffix;
  if u_owner is null or u_head is null or u_acc is null or u_cash is null or u_appr is null or u_aud is null or u_view is null then
    if not exists (select 1 from fin.demo_site) and u_owner is null and u_head is null then return null; end if;
    raise exception 'The demo logins are missing: run scripts/demo-fin.mjs first';
  end if;

  select * into v_site from fin.demo_site where one;
  if found then
    o := v_site.org_id;
    perform fin._demo_wipe(o);
  else
    o := gen_random_uuid();
    insert into fin.demo_site (org_id) values (o);
  end if;

  -- organisation, people with access, plan (paid far ahead: the demo is never read-only and never billed)
  insert into core.organisation (id, name, kind, state, billing_email)
  values (o, 'Demo — Eternity Education Trust', 'trust', 'Karnataka', 'owner' || v_suffix);
  insert into core.membership (org_id, user_id, role) values
    (o, u_owner, 'owner'), (o, u_head, 'member'), (o, u_acc, 'member'), (o, u_cash, 'member'), (o, u_appr, 'member'), (o, u_aud, 'member'), (o, u_view, 'member');
  insert into core.product_access (membership_id, product_code) select m.id, 'finance' from core.membership m where m.org_id = o;
  select id into v_plan from core.plan where code = 'fin_fees';
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, current_period_end)
  values (o, 'finance', v_plan, 'active', now(), now() + interval '20 years');
  insert into fin.role_grant (org_id, user_id, role) values
    (o, u_head, 'finance_head'), (o, u_acc, 'accountant'), (o, u_cash, 'cashier'), (o, u_appr, 'approver'), (o, u_aud, 'auditor'), (o, u_view, 'viewer');
  insert into fin.settings (org_id, legal_name, brand_name, sub_address, org_kind, state_code, colour)
  values (o, 'Demo Eternity Education Trust', 'Demo — Eternity Education Trust', null, 'trust', '29', '#1f2937');

  v_users := jsonb_build_object('owner', u_owner, 'head', u_head, 'accountant', u_acc, 'cashier', u_cash, 'approver', u_appr, 'auditor', u_aud, 'viewer', u_view);

  -- chart of accounts: the real setup, as the owner
  perform fin._demo_as(u_owner);
  perform fin.setup(o, '29', null);

  -- people and companies the trust deals with
  perform fin._demo_as(u_acc);
  insert into fin.party (org_id, kind, name, state_code, email) values
    (o, 'customer', 'Greenfield Canteen Services', '29', 'canteen@example.test'),
    (o, 'customer', 'Demo Motors (annual day sponsor)', '29', null),
    (o, 'customer', 'City Hall Events (auditorium hire)', '29', null),
    (o, 'vendor', 'Demo Stationers', '29', null),
    (o, 'vendor', 'Karnataka Power Supply Co', '29', null),
    (o, 'vendor', 'Bright Labs Supplies (Pune)', '27', null),
    (o, 'vendor', 'Demo Auditors and Co', '29', null),
    (o, 'vendor', 'Fix-It Maintenance', '29', null);
  select id into p_canteen from fin.party where org_id = o and name like 'Greenfield%';
  select id into p_sponsor from fin.party where org_id = o and name like 'Demo Motors%';
  select id into p_hall    from fin.party where org_id = o and name like 'City Hall%';
  select id into p_stat    from fin.party where org_id = o and name = 'Demo Stationers';
  select id into p_power   from fin.party where org_id = o and name like 'Karnataka Power%';
  select id into p_labs    from fin.party where org_id = o and name like 'Bright Labs%';
  select id into p_audit   from fin.party where org_id = o and name like 'Demo Auditors%';
  select id into p_fix     from fin.party where org_id = o and name = 'Fix-It Maintenance';

  -- three months of books
  perform fin._demo_jv(o, (date_trunc('month', today) - interval '2 months')::date, '1121', '3100', 2000000, 'Opening corpus fund received in bank');
  for i in reverse 2..0 loop
    mstart := (date_trunc('month', today) - make_interval(months => i))::date;
    d := least(today, mstart + 4);
    perform fin._demo_jv(o, d, '1121', '4100', 600000, 'Fee collection for the month');
    perform fin._demo_jv(o, least(today, mstart + 6), '5100', '1121', 420000, 'Salaries paid');
    b_elec := fin._demo_doc(o, 'purchase_bill', least(today, mstart + 8), p_power, '5210', 'Electricity for the month', 38000, 0);
    b_stat := fin._demo_doc(o, 'purchase_bill', least(today, mstart + 9), p_stat, '5240', 'Stationery and printing', 12000, 18);
    inv1   := fin._demo_doc(o, 'sales_invoice', least(today, mstart + 3), p_canteen, '4200', 'Canteen licence fee', 25000, 18);
    if i > 0 then
      perform fin._demo_settle(o, 'payment', mstart + 20, p_power, b_elec, 38000, 'NEFT');
      perform fin._demo_settle(o, 'payment', mstart + 21, p_stat, b_stat, 14160, 'UPI');
      perform fin._demo_settle(o, 'receipt', mstart + 15, p_canteen, inv1, 29500, 'NEFT');
    end if;
    if i = 1 then
      b_labs := fin._demo_doc(o, 'purchase_bill', mstart + 12, p_labs, '5250', 'Science lab materials', 56000, 18);
      perform fin._demo_settle(o, 'payment', mstart + 26, p_labs, b_labs, 40000, 'NEFT');
      inv2 := fin._demo_doc(o, 'sales_invoice', mstart + 16, p_hall, '4200', 'Auditorium hire for the annual day', 45000, 0);
      perform fin._demo_settle(o, 'receipt', mstart + 28, p_hall, inv2, 20000, 'Cheque');
      perform fin._demo_doc(o, 'purchase_bill', mstart + 18, p_fix, '5220', 'Roof repairs, block B', 24500, 18);
    end if;
    if i = 0 then
      perform fin._demo_doc(o, 'purchase_bill', least(today, mstart + 2), p_audit, '5260', 'Statutory audit fee', 30000, 18);
      perform fin._demo_doc(o, 'sales_invoice', least(today, mstart + 1), p_sponsor, '4300', 'Sponsorship, annual day', 100000, 0);
    end if;
  end loop;

  -- approvals: one waiting for the approver, one already decided (the accountant asks, the approver decides)
  ap := fin.approval_request(o, 'payment', 'DEMO-PAY-LABS', 60000, 'Pay Bright Labs Supplies (advance for next term equipment)');
  ap2 := fin.approval_request(o, 'refund', 'DEMO-REFUND-1', 1500, 'Refund of an excess collection');
  perform fin._demo_as(u_appr);
  perform fin.approval_decide(ap2, true, null);

  -- packages B to F add their own demo content here
  perform fin._demo_as(null);
  for r in select p.proname from pg_proc p where p.pronamespace = 'fin'::regnamespace and p.proname like 'demo\_extend\_%'
             and p.pronargs = 2 order by p.proname loop
    begin
      execute format('select fin.%I($1, $2)', r.proname) using o, v_users;
      v_ext := v_ext + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object('function', r.proname, 'error', sqlerrm);
    end;
    perform fin._demo_as(null);
  end loop;

  perform fin._demo_as(null);
  return jsonb_build_object('org', o, 'vouchers', (select count(*) from fin.voucher where org_id = o),
                            'posted', (select count(*) from fin.voucher where org_id = o and status = 'posted'),
                            'approvals', (select count(*) from fin.approval where org_id = o), 'extensions_run', v_ext, 'extensions_failed', v_failed);
end $fn$;
revoke all on function fin.demo_rebuild() from public, anon, authenticated, service_role;

-- nightly, just after midnight in India
do $c$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'fin-demo-rebuild';
    perform cron.schedule('fin-demo-rebuild', '40 18 * * *', 'select fin.demo_rebuild();');
  end if;
end $c$;

notify pgrst, 'reload schema';
commit;
