-- 0307: pay approved salaries from inside HR through the customer's OWN payout account (bring your own keys).
--
-- Eternity never holds money and has no bank partnership. Each organisation connects its own RazorpayX, Cashfree, PayU or Decentro
-- account. Keys live in Vault (never shown again; only the last 4 characters are kept in the table). After a run is approved, Accounts or
-- the HR Head presses "Pay salaries"; the provider moves money from the customer's own account to the employees.
--
-- Split of trust:
--   * hr.payout_* (authenticated): role checks, settings, starting a payment, retry, status. They never return keys or bank numbers.
--   * hr.payout_svc_* (service_role only): used by the HR server code to read the keys and the decrypted bank details of queued payouts,
--     and to record what the provider said. The server authorises the person first through hr.payout_can.
-- Money rules: one payout row per payslip attempt (idempotency key = row), a retry makes a new attempt row, the run becomes 'paid' only
-- when the latest attempt of every payout is paid.

-- ============================================================ 1. settings
create table if not exists hr.payout_setting (
  org_id        uuid primary key references core.organisation(id) on delete cascade,
  provider      text not null check (provider in ('razorpayx', 'cashfree', 'payu', 'decentro')),
  mode          text not null default 'test' check (mode in ('test', 'live')),
  config        jsonb not null default '{}'::jsonb,   -- not secret: debit account number, source account ids
  hints         jsonb not null default '{}'::jsonb,   -- field -> last 4 characters of each stored secret
  tested_at     timestamptz,
  tested_ok     boolean,
  live_confirmed_at timestamptz,
  updated_by    uuid,
  updated_at    timestamptz not null default now(),
  check (jsonb_typeof(config) = 'object' and jsonb_typeof(hints) = 'object')
);

-- ============================================================ 2. payouts (one row per payslip attempt)
create table if not exists hr.payout (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  run_id        bigint not null,
  payslip_id    bigint not null references hr.payslip(id) on delete cascade,
  employee_id   bigint not null,
  attempt       integer not null default 1 check (attempt between 1 and 20),
  amount        numeric(14,2) not null check (amount > 0),
  mode          text not null check (mode in ('NEFT', 'RTGS')),
  provider      text not null check (provider in ('razorpayx', 'cashfree', 'payu', 'decentro')),
  provider_mode text not null check (provider_mode in ('test', 'live')),
  idem_key      text not null unique check (idem_key ~ '^ETH[0-9]+A[0-9]+$'),   -- also our reference at the provider
  provider_ref  text,                                  -- the provider's own payout id
  status        text not null default 'queued' check (status in ('queued', 'processing', 'paid', 'failed', 'reversed')),
  utr           text,
  reason        text check (reason is null or char_length(reason) <= 300),
  claimed_at    timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (org_id, run_id) references hr.payroll_run (org_id, id) on delete cascade,
  unique (payslip_id, attempt)
);
create unique index if not exists payout_one_live on hr.payout (payslip_id) where status in ('queued', 'processing', 'paid');
create index if not exists payout_run on hr.payout (run_id, status);
create index if not exists payout_ref on hr.payout (provider, provider_ref) where provider_ref is not null;

alter table hr.payout_setting enable row level security;
alter table hr.payout enable row level security;
revoke all on hr.payout_setting, hr.payout from public, anon, authenticated;
grant select, insert, update, delete on hr.payout_setting, hr.payout to service_role;
do $$ begin
  perform hr.attach_write_guard('hr.payout_setting'), hr.attach_write_guard('hr.payout');
  perform hr.attach_audit('hr.payout_setting'), hr.attach_audit('hr.payout');
end $$;

-- ============================================================ 3. helpers
create or replace function hr._payout_secret_name(p_org uuid, p_field text) returns text
language sql immutable set search_path = '' as $$ select 'hr-payout:' || p_org::text || ':' || p_field $$;

-- the people who can press Pay: accounts and HR heads
create or replace function hr._payout_pay_role(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'accounts') or hr.has_role(p_org, 'hr_head'), false)
$$;

-- runs the checks for pressing Pay / Retry on a run. Raises with a plain message; returns the run.
create or replace function hr._payout_gate(p_run bigint) returns hr.payroll_run
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_people integer;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._payout_pay_role(r.org_id) then raise exception 'Only Accounts or the HR Head can pay salaries'; end if;
  if r.status <> 'approved' then raise exception 'Salaries are paid after the run is approved (the run is %)', r.status; end if;
  -- a different person from the approver, when the organisation has more than one eligible person
  select count(distinct g.user_id) into v_people from hr.role_grant g
   where g.org_id = r.org_id and g.role in ('accounts', 'hr_head')
     and not exists (select 1 from core.membership m where m.org_id = g.org_id and m.user_id = g.user_id and m.status = 'suspended');
  if v_people > 1 and r.approved_by is not distinct from auth.uid() then
    raise exception 'You approved this run, so another Accounts or HR Head person must pay it';
  end if;
  if not exists (select 1 from hr.payout_setting s where s.org_id = r.org_id) then raise exception 'Connect a payout provider first (Settings, Salary payments)'; end if;
  return r;
end $$;

-- ============================================================ 4. settings functions (owner or HR Head)
create or replace function hr.payout_get(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.payout_setting;
begin
  if auth.uid() is null or not (hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head')) then raise exception 'Only the account owner or the HR Head can see salary payment settings'; end if;
  select * into s from hr.payout_setting where org_id = p_org;
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'provider', s.provider, 'mode', s.mode, 'config', s.config, 'hints', s.hints,
    'tested_at', s.tested_at, 'tested_ok', s.tested_ok, 'live_confirmed_at', s.live_confirmed_at);
end $$;

-- p_secrets: {field: value}; a blank value keeps the stored one. p_confirm must be the organisation's name to go live.
create or replace function hr.payout_save(p_org uuid, p_provider text, p_mode text, p_config jsonb, p_secrets jsonb, p_confirm text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.payout_setting; k text; v text; v_id uuid; v_hints jsonb; v_org text; v_go_live boolean;
begin
  if auth.uid() is null or not (hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head')) then raise exception 'Only the account owner or the HR Head can connect a payout account'; end if;
  if p_provider not in ('razorpayx', 'cashfree', 'payu', 'decentro') then raise exception 'Unknown payout provider'; end if;
  if p_mode not in ('test', 'live') then raise exception 'Mode is test or live'; end if;
  if jsonb_typeof(coalesce(p_config, '{}'::jsonb)) <> 'object' or jsonb_typeof(coalesce(p_secrets, '{}'::jsonb)) <> 'object' then raise exception 'Bad settings'; end if;
  select * into s from hr.payout_setting where org_id = p_org;
  select o.name into v_org from core.organisation o where o.id = p_org;
  v_go_live := p_mode = 'live' and (s.org_id is null or s.mode <> 'live' or s.provider <> p_provider);
  if p_mode = 'live' and (v_go_live or p_confirm is not null) and btrim(coalesce(p_confirm, '')) is distinct from v_org then
    raise exception 'To use live mode, type the organisation name exactly to confirm that real salaries will be paid';
  end if;
  -- another provider: drop the old keys
  if s.org_id is not null and s.provider <> p_provider then
    delete from vault.secrets where name like hr._payout_secret_name(p_org, '') || '%';
    v_hints := '{}'::jsonb;
  else v_hints := coalesce(s.hints, '{}'::jsonb); end if;
  for k, v in select * from jsonb_each_text(coalesce(p_secrets, '{}'::jsonb)) loop
    if k !~ '^[a-z_]{1,30}$' then raise exception 'Bad field name'; end if;
    v := btrim(v);
    continue when v = '';
    if char_length(v) > 600 then raise exception 'A key is too long'; end if;
    select id into v_id from vault.secrets where name = hr._payout_secret_name(p_org, k);
    if v_id is null then perform vault.create_secret(v, hr._payout_secret_name(p_org, k), 'Eternity HR payout key');
    else perform vault.update_secret(v_id, v); end if;
    v_hints := v_hints || jsonb_build_object(k, right(v, 4));
  end loop;
  if exists (select 1 from jsonb_each(coalesce(p_config, '{}'::jsonb)) c where c.key !~ '^[a-z_]{1,30}$' or jsonb_typeof(c.value) <> 'string' or char_length(c.value #>> '{}') > 100) then
    raise exception 'Bad settings';
  end if;
  insert into hr.payout_setting (org_id, provider, mode, config, hints, tested_at, tested_ok, live_confirmed_at, updated_by, updated_at)
  values (p_org, p_provider, p_mode, coalesce(p_config, '{}'::jsonb), v_hints, null, null, case when p_mode = 'live' then now() end, auth.uid(), now())
  on conflict (org_id) do update set provider = excluded.provider, mode = excluded.mode, config = excluded.config, hints = excluded.hints,
     tested_at = null, tested_ok = null, updated_by = auth.uid(), updated_at = now(),
     live_confirmed_at = case when excluded.mode = 'live' then (case when v_go_live then now() else coalesce(hr.payout_setting.live_confirmed_at, now()) end) end;
  perform hr.log_event(p_org, 'change', case when s.org_id is null then 'connected' else 'updated' end, 'payout_setting', null, p_provider || ' (' || p_mode || ')');
end $$;

create or replace function hr.payout_disconnect(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.payout_setting;
begin
  if auth.uid() is null or not (hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head')) then raise exception 'Only the account owner or the HR Head can disconnect the payout account'; end if;
  select * into s from hr.payout_setting where org_id = p_org;
  if not found then return; end if;
  if exists (select 1 from hr.payout p where p.org_id = p_org and p.status in ('queued', 'processing')) then
    raise exception 'Some salary payments are still in progress. Disconnect when they have finished';
  end if;
  delete from vault.secrets where name like hr._payout_secret_name(p_org, '') || '%';
  delete from hr.payout_setting where org_id = p_org;
  perform hr.log_event(p_org, 'change', 'disconnected', 'payout_setting', null, s.provider);
end $$;

create or replace function hr.payout_note_test(p_org uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head')) then raise exception 'Not allowed'; end if;
  update hr.payout_setting set tested_at = now(), tested_ok = coalesce(p_ok, false) where org_id = p_org;
  perform hr.log_event(p_org, 'change', 'tested', 'payout_setting', null, case when p_ok then 'connection ok' else 'connection failed' end);
end $$;

-- ============================================================ 5. start, retry, status
-- Makes a payout row for every payslip of the approved run that has none and passes the bank checks of 0302. Held salaries and people
-- without usable bank details are left out and listed. Calling it again adds nobody twice.
create or replace function hr.payout_start(p_run bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; s hr.payout_setting; v_key text; v_made integer; v_skipped jsonb;
begin
  r := hr._payout_gate(p_run);
  select * into s from hr.payout_setting where org_id = r.org_id;
  v_key := hr._org_key(r.org_id);
  drop table if exists pg_temp._po;
  create temp table _po on commit drop as
  select sl.id as sid, sl.employee_id as eid, sl.snapshot ->> 'code' as code, sl.snapshot ->> 'name' as nm, sl.net_pay as amt,
         hr._bank_name(coalesce(nullif(pr.account_holder, ''), sl.snapshot ->> 'name')) as holder,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc,
         hr._slip_held(sl.id) as held, true as has_bank
    from hr.payslip sl
    left join hr.employee_secret x on x.employee_id = sl.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
    left join hr.employee_private pr on pr.employee_id = sl.employee_id
   where sl.run_id = p_run and sl.net_pay > 0
     and not exists (select 1 from hr.payout o where o.payslip_id = sl.id);
  alter table pg_temp._po add column issue text;
  update pg_temp._po set issue = case when held then 'Salary on hold' when acct is null then 'No bank details' else hr._bank_issue(holder, acct, ifsc, amt) end;
  with ins as (
    insert into hr.payout (org_id, run_id, payslip_id, employee_id, attempt, amount, mode, provider, provider_mode, idem_key, created_by)
    select r.org_id, p_run, sid, eid, 1, amt, hr._bank_mode(amt, ifsc, null), s.provider, s.mode, 'ETH' || sid || 'A1', auth.uid()
      from pg_temp._po where issue is null
    returning 1)
  select count(*) into v_made from ins;
  select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', nm, 'reason', issue) order by code), '[]'::jsonb) into v_skipped from pg_temp._po where issue is not null;
  -- amounts are not written to the log (counts only)
  perform hr.log_event(r.org_id, 'change', 'pay_started', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'),
    null, jsonb_build_object('queued', v_made, 'left_out', jsonb_array_length(v_skipped), 'provider', s.provider, 'mode', s.mode));
  return jsonb_build_object('queued', v_made, 'left_out', v_skipped, 'provider', s.provider, 'mode', s.mode);
end $$;

-- A new attempt for every failed or reversed payout whose latest attempt is not already queued or paid.
create or replace function hr.payout_retry(p_run bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; s hr.payout_setting; v_n integer;
begin
  r := hr._payout_gate(p_run);
  select * into s from hr.payout_setting where org_id = r.org_id;
  with latest as (select distinct on (payslip_id) * from hr.payout where run_id = p_run order by payslip_id, attempt desc),
  ins as (
    insert into hr.payout (org_id, run_id, payslip_id, employee_id, attempt, amount, mode, provider, provider_mode, idem_key, created_by)
    select l.org_id, l.run_id, l.payslip_id, l.employee_id, l.attempt + 1, l.amount, l.mode, s.provider, s.mode, 'ETH' || l.payslip_id || 'A' || (l.attempt + 1), auth.uid()
      from latest l where l.status in ('failed', 'reversed') and l.attempt < 20
      and not hr._slip_held(l.payslip_id)
    returning 1)
  select count(*) into v_n from ins;
  perform hr.log_event(r.org_id, 'change', 'pay_retry', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'), null, jsonb_build_object('retried', v_n));
  return v_n;
end $$;

-- for the server: may this person send / refresh payments of this run? (same checks as start)
create or replace function hr.payout_can(p_run bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._payout_gate(p_run);
  return true;
exception when others then return false;
end $$;

-- run page: counts and the people list (latest attempt each). Amounts only for people who may see pay.
create or replace function hr.payout_status(p_run bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; s hr.payout_setting; v_rows jsonb; v_counts jsonb; v_none integer;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._pay_view(r.org_id) then raise exception 'You cannot see salary payments'; end if;
  select * into s from hr.payout_setting where org_id = r.org_id;
  with latest as (select distinct on (payslip_id) * from hr.payout where run_id = p_run order by payslip_id, attempt desc)
  select coalesce(jsonb_object_agg(x.status, x.n), '{}'::jsonb) into v_counts from (select status, count(*) n from latest group by status) x;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'code', e.code, 'name', e.full_name, 'amount', l.amount, 'mode', l.mode, 'status', l.status,
           'reason', l.reason, 'attempt', l.attempt, 'utr', l.utr) order by (l.status in ('failed', 'reversed')) desc, e.code), '[]'::jsonb) into v_rows
    from (select distinct on (payslip_id) * from hr.payout where run_id = p_run order by payslip_id, attempt desc limit 5000) l join hr.employee e on e.id = l.employee_id;
  select count(*) into v_none from hr.payslip sl where sl.run_id = p_run and sl.net_pay > 0 and not exists (select 1 from hr.payout o where o.payslip_id = sl.id);
  return jsonb_build_object('connected', s.org_id is not null, 'provider', s.provider, 'mode', s.mode, 'counts', v_counts, 'rows', v_rows, 'not_started', v_none,
    'can_pay', hr.payout_can(p_run));
end $$;

revoke all on function hr._payout_secret_name(uuid, text), hr._payout_pay_role(uuid), hr._payout_gate(bigint) from public, anon, authenticated;
revoke all on function hr.payout_get(uuid), hr.payout_save(uuid, text, text, jsonb, jsonb, text), hr.payout_disconnect(uuid), hr.payout_note_test(uuid, boolean),
  hr.payout_start(bigint), hr.payout_retry(bigint), hr.payout_can(bigint), hr.payout_status(bigint) from public, anon;
grant execute on function hr.payout_get(uuid), hr.payout_save(uuid, text, text, jsonb, jsonb, text), hr.payout_disconnect(uuid), hr.payout_note_test(uuid, boolean),
  hr.payout_start(bigint), hr.payout_retry(bigint), hr.payout_can(bigint), hr.payout_status(bigint) to authenticated;

-- ============================================================ 6. service-only functions (the HR server code)
create or replace function hr.payout_svc_creds(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.payout_setting; v_sec jsonb;
begin
  select * into s from hr.payout_setting where org_id = p_org;
  if not found then return null; end if;
  select coalesce(jsonb_object_agg(substr(ds.name, length(hr._payout_secret_name(p_org, '')) + 1), ds.decrypted_secret), '{}'::jsonb) into v_sec
    from vault.decrypted_secrets ds where ds.name like hr._payout_secret_name(p_org, '') || '%';
  return jsonb_build_object('provider', s.provider, 'mode', s.mode, 'config', s.config, 'secrets', v_sec);
end $$;

-- Next payouts to send (claimed so two workers never send the same one), with the decrypted bank details. A claim older than 5 minutes
-- is taken again: the provider's idempotency (our reference) makes that safe. A person who no longer passes the bank checks is failed here.
create or replace function hr.payout_svc_next(p_run bigint, p_limit integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_key text; v_out jsonb;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or r.status <> 'approved' then return '[]'::jsonb; end if;
  v_key := hr._org_key(r.org_id);
  drop table if exists pg_temp._pn;
  create temp table _pn on commit drop as
  with pick as (
    select o.id from hr.payout o where o.run_id = p_run and o.status = 'queued' and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
     order by o.id limit greatest(1, least(coalesce(p_limit, 10), 50)) for update skip locked)
  select o.id, o.idem_key, o.amount, o.mode, o.provider, o.provider_mode, o.payslip_id, e.code,
         hr._bank_name(coalesce(nullif(pr.account_holder, ''), sl.snapshot ->> 'name')) as holder,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
         regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc
    from pick join hr.payout o on o.id = pick.id join hr.payslip sl on sl.id = o.payslip_id join hr.employee e on e.id = o.employee_id
    left join hr.employee_secret x on x.employee_id = o.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
    left join hr.employee_private pr on pr.employee_id = o.employee_id;
  alter table pg_temp._pn add column issue text;
  update pg_temp._pn set issue = case when acct is null then 'No bank details' else hr._bank_issue(holder, acct, ifsc, amount) end;
  update hr.payout o set status = 'failed', reason = n.issue, updated_at = now() from pg_temp._pn n where o.id = n.id and n.issue is not null;
  update hr.payout o set claimed_at = now(), updated_at = now() from pg_temp._pn n where o.id = n.id and n.issue is null;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ref', idem_key, 'name', holder, 'account', acct, 'ifsc', ifsc, 'amount', amount, 'mode', mode,
           'code', code, 'month', to_char(r.month, 'Mon YYYY'), 'provider', provider, 'provider_mode', provider_mode) order by id), '[]'::jsonb) into v_out from pg_temp._pn where issue is null;
  return v_out;
end $$;

-- Records what the provider said about one payout. Only moves forward: queued -> processing -> paid | failed; paid -> reversed. Repeats
-- (webhooks are delivered more than once) change nothing. When every latest attempt of the run is paid, the run is marked paid.
create or replace function hr.payout_svc_record(p_id bigint, p_status text, p_ref text, p_utr text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o hr.payout; r hr.payroll_run; v_open integer; v_paid boolean := false;
begin
  if p_status not in ('queued', 'processing', 'paid', 'failed', 'reversed') then raise exception 'Bad status'; end if;
  select * into o from hr.payout where id = p_id for update;
  if not found then return jsonb_build_object('found', false); end if;
  if (o.status in ('queued', 'processing') and p_status <> o.status and not (o.status = 'processing' and p_status = 'queued'))
     or (o.status = 'paid' and p_status = 'reversed') then
    update hr.payout set status = p_status, updated_at = now(),
           provider_ref = coalesce(provider_ref, left(p_ref, 80)), utr = coalesce(left(p_utr, 60), utr), reason = left(coalesce(p_reason, reason), 300)
     where id = p_id;
    perform hr.log_event(o.org_id, 'change', 'payout_' || p_status, 'payout', p_id::text, null, null, jsonb_build_object('run', o.run_id, 'attempt', o.attempt));
  else
    update hr.payout set provider_ref = coalesce(provider_ref, left(p_ref, 80)), utr = coalesce(utr, left(p_utr, 60)), updated_at = now() where id = p_id and (provider_ref is null or utr is null);
  end if;
  select * into r from hr.payroll_run where id = o.run_id for update;
  if r.status = 'approved' then
    select count(*) into v_open from (select distinct on (payslip_id) status from hr.payout where run_id = o.run_id order by payslip_id, attempt desc) l where l.status <> 'paid';
    if v_open = 0 then
      update hr.payroll_run set status = 'paid', paid_by = coalesce(o.created_by, r.approved_by), paid_at = clock_timestamp(), payment_ref = 'Paid through the payout provider' where id = r.id;
      perform hr.log_event(r.org_id, 'change', 'paid', 'payroll_run', r.id::text, to_char(r.month, 'Mon YYYY'), null, jsonb_build_object('via', 'payout provider'));
      v_paid := true;
    end if;
  end if;
  return jsonb_build_object('found', true, 'run_paid', v_paid, 'status', (select status from hr.payout where id = p_id));
end $$;

-- A payout the server asks the provider about: processing ones of a run (for the refresh button)
create or replace function hr.payout_svc_open(p_run bigint, p_limit integer) returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'ref', o.idem_key, 'provider_ref', o.provider_ref, 'org', o.org_id) order by o.id), '[]'::jsonb)
    from (select * from hr.payout where run_id = p_run and status = 'processing' order by id limit greatest(1, least(coalesce(p_limit, 20), 40))) o
$$;

-- Webhooks: find the payout by the reference we made or the provider's id. The organisation comes from OUR row, never from the payload.
create or replace function hr.payout_svc_find(p_provider text, p_ref text, p_provider_ref text) returns jsonb
language sql security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('id', o.id, 'org', o.org_id, 'run', o.run_id, 'ref', o.idem_key, 'provider_ref', o.provider_ref, 'status', o.status)
    from hr.payout o where o.provider = p_provider
     and ((p_ref is not null and o.idem_key = p_ref) or (p_provider_ref is not null and o.provider_ref = p_provider_ref))
    order by o.attempt desc limit 1), 'null'::jsonb)
$$;

revoke all on function hr.payout_svc_creds(uuid), hr.payout_svc_next(bigint, integer), hr.payout_svc_record(bigint, text, text, text, text),
  hr.payout_svc_open(bigint, integer), hr.payout_svc_find(text, text, text) from public, anon, authenticated;
grant execute on function hr.payout_svc_creds(uuid), hr.payout_svc_next(bigint, integer), hr.payout_svc_record(bigint, text, text, text, text),
  hr.payout_svc_open(bigint, integer), hr.payout_svc_find(text, text, text) to service_role;

notify pgrst, 'reload schema';
