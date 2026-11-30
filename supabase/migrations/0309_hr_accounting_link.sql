-- 0309: payroll to accounting. An approved run becomes a balanced journal in the customer's own books without retyping.
--
-- Targets: Tally (XML file, optional push from the customer's own network), Zoho Books (the customer's own Zoho organisation through OAuth),
-- and a plain CSV journal (any other software, with Busy and Marg column layouts). Eternity never holds the books.
-- The journal is built here, in the database, from the payslip lines of the run (so it always agrees with payroll):
--   Dr salary expense (by component / department / default), Dr employer contribution expense
--   Cr PF / ESI / PT / LWF / TDS payables, Cr loan and advance recoverable, Cr employer contribution payables, Cr net salary payable
-- and, once the run is paid, an optional payment journal: Dr net salary payable, Cr bank.
-- Zoho tokens live in Vault (never returned to a browser; only service functions read them).

-- ============================================================ 1. tables
create table if not exists hr.acct_setting (
  org_id           uuid primary key references core.organisation(id) on delete cascade,
  target           text not null default 'csv' check (target in ('tally', 'zoho', 'busy', 'marg', 'csv')),
  voucher_type     text not null default 'Journal' check (voucher_type in ('Journal', 'Payroll')),
  company_name     text check (company_name is null or char_length(company_name) <= 150),    -- Tally company, as it is named in Tally
  cost_centre_by   text not null default 'none' check (cost_centre_by in ('none', 'department', 'location')),
  create_masters   boolean not null default true,                                          -- Tally: also create missing ledgers and cost centres
  post_payment     boolean not null default false,                                         -- also make the payment journal once the run is paid
  zoho_dc          text not null default 'in' check (zoho_dc in ('in', 'com', 'eu', 'com.au', 'jp')),
  zoho_org_id      text check (zoho_org_id is null or zoho_org_id ~ '^[0-9]{1,30}$'),
  zoho_org_name    text check (zoho_org_name is null or char_length(zoho_org_name) <= 150),
  zoho_hint        text,                                                                   -- last 4 characters of the refresh token
  zoho_at          timestamptz,
  tested_at        timestamptz,
  tested_ok        boolean,
  updated_by       uuid,
  updated_at       timestamptz not null default now()
);

create table if not exists hr.acct_map (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  key        text not null check (key ~ '^[a-z_]+(:.{1,100})*$' and char_length(key) <= 140),
  ledger     text not null check (char_length(btrim(ledger)) between 1 and 150),
  code       text check (code is null or char_length(code) <= 50),      -- the customer's own account code, where the software uses one
  updated_at timestamptz not null default now(),
  unique (org_id, key)
);

create table if not exists hr.acct_post (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  run_id      bigint not null,
  kind        text not null check (kind in ('salary', 'payment')),
  target      text not null check (target in ('tally', 'zoho', 'busy', 'marg', 'csv')),
  status      text not null check (status in ('exported', 'posting', 'posted', 'failed')),
  external_id text check (external_id is null or char_length(external_id) <= 100),   -- Zoho journal id
  error       text check (error is null or char_length(error) <= 500),
  attempts    integer not null default 1,
  by_user     uuid,
  claimed_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (org_id, run_id) references hr.payroll_run (org_id, id) on delete cascade,
  unique (run_id, kind, target)
);

alter table hr.acct_setting enable row level security;
alter table hr.acct_map enable row level security;
alter table hr.acct_post enable row level security;
revoke all on hr.acct_setting, hr.acct_map, hr.acct_post from public, anon, authenticated;
grant select, insert, update, delete on hr.acct_setting, hr.acct_map, hr.acct_post to service_role;
do $$ begin
  perform hr.attach_write_guard('hr.acct_setting'), hr.attach_write_guard('hr.acct_map'), hr.attach_write_guard('hr.acct_post');
  perform hr.attach_audit('hr.acct_setting'), hr.attach_audit('hr.acct_map'), hr.attach_audit('hr.acct_post');
end $$;

-- ============================================================ 2. helpers
create or replace function hr._acct_role(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts'), false)
$$;
create or replace function hr._acct_head(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'owner') or hr.has_role(p_org, 'hr_head'), false)
$$;
create or replace function hr._acct_m(p_org uuid, p_key text) returns text
language sql stable security definer set search_path = '' as $$
  select m.ledger from hr.acct_map m where m.org_id = p_org and m.key = p_key
$$;
create or replace function hr._acct_secret(p_org uuid, p_field text) returns text
language sql immutable set search_path = '' as $$ select 'hr-acct:' || p_org::text || ':' || p_field $$;

-- ============================================================ 3. the journal (built from the payslip lines)
-- p_kind 'salary' (the run) or 'payment' (net salary payable to bank, only once the run is paid).
create or replace function hr._acct_build(p_run bigint, p_kind text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r hr.payroll_run; s hr.acct_setting; v_cc text; v_lines jsonb; v_keys jsonb; v_dr numeric; v_cr numeric; v_net numeric;
        v_date date; v_bank text; v_netled text; v_run_net numeric;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found then raise exception 'Run not found'; end if;
  select * into s from hr.acct_setting where org_id = r.org_id;
  v_cc := coalesce(s.cost_centre_by, 'none');
  v_netled := coalesce(hr._acct_m(r.org_id, 'net_payable'), 'Salary Payable');
  v_bank := coalesce(hr._acct_m(r.org_id, 'bank'), 'Bank Account');
  if p_kind = 'payment' then
    select coalesce(sum(sl.net_pay), 0) into v_net from hr.payslip sl where sl.run_id = p_run and sl.net_pay > 0 and not hr._slip_held(sl.id);
    v_date := coalesce((r.paid_at at time zone 'Asia/Kolkata')::date, (r.month + interval '1 month - 1 day')::date);
    v_lines := case when v_net > 0 then jsonb_build_array(
        jsonb_build_object('side', 'Dr', 'ledger', v_netled, 'cc', null, 'amount', v_net, 'keys', jsonb_build_array('net_payable'), 'mapped', hr._acct_m(r.org_id, 'net_payable') is not null),
        jsonb_build_object('side', 'Cr', 'ledger', v_bank, 'cc', null, 'amount', v_net, 'keys', jsonb_build_array('bank'), 'mapped', hr._acct_m(r.org_id, 'bank') is not null)) else '[]'::jsonb end;
    v_keys := '[]'::jsonb;
  else
    v_date := (r.month + interval '1 month - 1 day')::date;
    with base as (
      select l.kind, l.code, l.amount,
             coalesce(nullif(btrim(sl.snapshot ->> 'department'), ''), 'No department') as dept,
             case v_cc when 'department' then coalesce(nullif(btrim(sl.snapshot ->> 'department'), ''), 'No department')
                       when 'location' then coalesce(nullif(btrim(sl.snapshot ->> 'location'), ''), 'No location') end as cc
        from hr.payslip_line l join hr.payslip sl on sl.id = l.payslip_id
       where sl.run_id = p_run and l.kind in ('earning', 'deduction', 'employer') and l.amount <> 0),
    grp as (select kind, code, dept, cc, sum(amount) as amt from base group by kind, code, dept, cc),
    raw as (
      select 'Dr' as side, 'expense:comp:' || code as key,
             coalesce(hr._acct_m(r.org_id, 'expense:comp:' || code), hr._acct_m(r.org_id, 'expense:dept:' || dept), hr._acct_m(r.org_id, 'expense:default'), 'Salaries and Wages') as ledger,
             coalesce(hr._acct_m(r.org_id, 'expense:comp:' || code), hr._acct_m(r.org_id, 'expense:dept:' || dept), hr._acct_m(r.org_id, 'expense:default')) is not null as mapped,
             cc, amt from grp where kind = 'earning'
      union all
      select 'Cr', 'payable:' || code,
             coalesce(hr._acct_m(r.org_id, 'payable:' || code),
                      case code when 'PF_EE' then 'PF Payable' when 'ESI_EE' then 'ESI Payable' when 'PT' then 'Professional Tax Payable'
                                when 'LWF_EE' then 'LWF Payable' when 'TDS' then 'TDS on Salary Payable'
                                when 'LOAN_EMI' then 'Employee Loans and Advances' when 'ADVANCE' then 'Employee Loans and Advances' end,
                      hr._acct_m(r.org_id, 'payable:default_deduction'), 'Other Salary Deductions Payable'),
             hr._acct_m(r.org_id, 'payable:' || code) is not null, null::text, amt from grp where kind = 'deduction'
      union all
      select 'Dr', 'employer_expense:' || code,
             coalesce(hr._acct_m(r.org_id, 'employer_expense:' || code), hr._acct_m(r.org_id, 'employer_expense:default'), 'Employer Contribution Expense'),
             coalesce(hr._acct_m(r.org_id, 'employer_expense:' || code), hr._acct_m(r.org_id, 'employer_expense:default')) is not null, cc, amt
        from grp where kind = 'employer'
      union all
      select 'Cr', 'payable:' || code,
             coalesce(hr._acct_m(r.org_id, 'payable:' || code),
                      case code when 'PF_ER' then 'PF Payable' when 'EPS_ER' then 'PF Payable' when 'EDLI_ER' then 'PF Payable' when 'PF_ADMIN' then 'PF Payable'
                                when 'ESI_ER' then 'ESI Payable' when 'LWF_ER' then 'LWF Payable' end,
                      hr._acct_m(r.org_id, 'payable:default_employer'), 'Employer Contributions Payable'),
             hr._acct_m(r.org_id, 'payable:' || code) is not null, null::text, amt from grp where kind = 'employer'),
    fin as (select side, ledger, cc, sum(amt) as amount, array_agg(distinct key) as keys, bool_and(mapped) as mapped from raw group by side, ledger, cc)
    select coalesce(jsonb_agg(jsonb_build_object('side', f.side, 'ledger', f.ledger, 'cc', f.cc, 'amount', f.amount, 'keys', to_jsonb(f.keys), 'mapped', f.mapped)
                             order by (f.side = 'Cr'), f.ledger, f.cc), '[]'::jsonb),
           coalesce((select jsonb_agg(jsonb_build_object('key', k.key, 'side', k.side, 'ledger', k.ledger, 'mapped', k.mapped) order by k.side desc, k.key)
                       from (select distinct side, key, ledger, mapped from raw) k), '[]'::jsonb),
           coalesce(sum(f.amount) filter (where f.side = 'Dr'), 0) - coalesce(sum(f.amount) filter (where f.side = 'Cr'), 0)
      into v_lines, v_keys, v_net from fin f;
    if v_net <> 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('side', case when v_net > 0 then 'Cr' else 'Dr' end, 'ledger', v_netled, 'cc', null, 'amount', abs(v_net),
                                'keys', jsonb_build_array('net_payable'), 'mapped', hr._acct_m(r.org_id, 'net_payable') is not null));
      v_keys := v_keys || jsonb_build_array(jsonb_build_object('key', 'net_payable', 'side', 'Cr', 'ledger', v_netled, 'mapped', hr._acct_m(r.org_id, 'net_payable') is not null));
    end if;
  end if;
  select coalesce(sum((x ->> 'amount')::numeric) filter (where x ->> 'side' = 'Dr'), 0), coalesce(sum((x ->> 'amount')::numeric) filter (where x ->> 'side' = 'Cr'), 0)
    into v_dr, v_cr from jsonb_array_elements(v_lines) x;
  select coalesce(sum(case when kind = 'earning' then amount when kind = 'deduction' then -amount else 0 end), 0) into v_run_net
    from hr.payslip_line l where l.payslip_id in (select id from hr.payslip where run_id = p_run);
  return jsonb_build_object('run_id', p_run, 'org_id', r.org_id, 'month', r.month, 'status', r.status, 'kind', p_kind, 'date', v_date,
    'reference', 'ETH-' || case when p_kind = 'payment' then 'PAY-' else 'RUN-' end || p_run,
    'narration', case when p_kind = 'payment' then 'Salary paid for ' else 'Salary for ' end || to_char(r.month, 'Mon YYYY') || ' (payroll run ' || p_run || ')',
    'lines', v_lines, 'keys', v_keys, 'debit', v_dr, 'credit', v_cr, 'balanced', v_dr = v_cr,
    'run_net', r.total_net, 'reconciles', v_run_net = r.total_net,
    'target', coalesce(s.target, 'csv'), 'voucher_type', coalesce(s.voucher_type, 'Journal'), 'company', s.company_name,
    'create_masters', coalesce(s.create_masters, true), 'cost_centre_by', v_cc, 'post_payment', coalesce(s.post_payment, false));
end $$;

create or replace function hr.acct_journal(p_run bigint, p_kind text default 'salary') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._acct_role(r.org_id) then raise exception 'You cannot see the accounting entries'; end if;
  if p_kind not in ('salary', 'payment') then raise exception 'Choose the salary or the payment entry'; end if;
  if p_kind = 'salary' and r.status not in ('approved', 'paid') then raise exception 'The accounting entry is made after the run is approved (the run is %)', r.status; end if;
  if p_kind = 'payment' and r.status <> 'paid' then raise exception 'The payment entry is made after the run is marked paid (the run is %)', r.status; end if;
  return hr._acct_build(p_run, p_kind);
end $$;

-- ============================================================ 4. settings and the ledger mapping
create or replace function hr.acct_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s hr.acct_setting; v_run bigint; v_keys jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not hr._acct_role(p_org) then raise exception 'You cannot see the accounting settings'; end if;
  select * into s from hr.acct_setting where org_id = p_org;
  select r.id into v_run from hr.payroll_run r where r.org_id = p_org and r.status in ('approved', 'paid') order by r.month desc, r.id desc limit 1;
  if v_run is not null then v_keys := hr._acct_build(v_run, 'salary') -> 'keys'; end if;
  return jsonb_build_object('target', coalesce(s.target, 'csv'), 'voucher_type', coalesce(s.voucher_type, 'Journal'), 'company_name', s.company_name,
    'cost_centre_by', coalesce(s.cost_centre_by, 'none'), 'create_masters', coalesce(s.create_masters, true), 'post_payment', coalesce(s.post_payment, false),
    'zoho', jsonb_build_object('connected', s.zoho_at is not null, 'dc', coalesce(s.zoho_dc, 'in'), 'org_id', s.zoho_org_id, 'org_name', s.zoho_org_name, 'hint', s.zoho_hint,
                               'tested_at', s.tested_at, 'tested_ok', s.tested_ok),
    'maps', coalesce((select jsonb_agg(jsonb_build_object('key', m.key, 'ledger', m.ledger, 'code', m.code) order by m.key) from hr.acct_map m where m.org_id = p_org), '[]'::jsonb),
    'keys', v_keys, 'can_connect', hr._acct_head(p_org));
end $$;

-- p_maps: [{key, ledger, code}]; a blank ledger removes the line. The whole list sent replaces what was shown on the screen (keys not sent are kept).
create or replace function hr.acct_save(p_org uuid, p_target text, p_voucher_type text, p_company text, p_cost_centre_by text, p_create_masters boolean, p_post_payment boolean, p_maps jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare m jsonb; v_key text; v_led text;
begin
  if auth.uid() is null or not hr._acct_role(p_org) or not hr.writable(p_org) then raise exception 'You cannot change the accounting settings'; end if;
  if p_target not in ('tally', 'zoho', 'busy', 'marg', 'csv') then raise exception 'Choose where the entries go'; end if;
  if p_voucher_type not in ('Journal', 'Payroll') then raise exception 'The voucher type is Journal or Payroll'; end if;
  if p_cost_centre_by not in ('none', 'department', 'location') then raise exception 'Cost centre is none, department or location'; end if;
  if jsonb_typeof(coalesce(p_maps, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_maps, '[]'::jsonb)) > 400 then raise exception 'Too many ledger lines'; end if;
  insert into hr.acct_setting (org_id, target, voucher_type, company_name, cost_centre_by, create_masters, post_payment, updated_by, updated_at)
  values (p_org, p_target, p_voucher_type, left(nullif(btrim(p_company), ''), 150), p_cost_centre_by, coalesce(p_create_masters, true), coalesce(p_post_payment, false), auth.uid(), now())
  on conflict (org_id) do update set target = excluded.target, voucher_type = excluded.voucher_type, company_name = excluded.company_name,
    cost_centre_by = excluded.cost_centre_by, create_masters = excluded.create_masters, post_payment = excluded.post_payment, updated_by = auth.uid(), updated_at = now();
  for m in select * from jsonb_array_elements(coalesce(p_maps, '[]'::jsonb)) loop
    v_key := btrim(coalesce(m ->> 'key', '')); v_led := btrim(coalesce(m ->> 'ledger', ''));
    if v_key = '' then continue; end if;
    if v_key !~ '^(expense:(comp|dept|default)(:.{1,80})?|payable:[A-Za-z0-9_]{1,30}|employer_expense:[A-Za-z0-9_]{1,30}|net_payable|bank)$' then raise exception 'Unknown ledger line "%"', left(v_key, 40); end if;
    if v_led = '' then delete from hr.acct_map where org_id = p_org and key = v_key;
    else
      if char_length(v_led) > 150 then raise exception 'A ledger name is too long'; end if;
      insert into hr.acct_map (org_id, key, ledger, code) values (p_org, v_key, v_led, left(nullif(btrim(m ->> 'code'), ''), 50))
      on conflict (org_id, key) do update set ledger = excluded.ledger, code = excluded.code, updated_at = now();
    end if;
  end loop;
end $$;

-- ============================================================ 5. files: record a download (access log + one row per run/kind/target)
create or replace function hr.acct_note_export(p_run bigint, p_kind text, p_target text) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._acct_role(r.org_id) then raise exception 'You cannot download the accounting entries'; end if;
  if p_kind not in ('salary', 'payment') or p_target not in ('tally', 'busy', 'marg', 'csv', 'zoho') then raise exception 'Unknown file'; end if;
  insert into hr.acct_post (org_id, run_id, kind, target, status, by_user) values (r.org_id, p_run, p_kind, p_target, 'exported', auth.uid())
  on conflict (run_id, kind, target) do update set attempts = hr.acct_post.attempts + 1, by_user = auth.uid(), updated_at = now(),
    status = case when hr.acct_post.status = 'posted' then 'posted' else 'exported' end;
  perform hr.log_export(r.org_id, 'accounting ' || p_kind || ' entry (' || p_target || ') ' || to_char(r.month, 'Mon YYYY'), 1);
end $$;

-- the page: what has been sent where, per run
create or replace function hr.acct_runs(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._acct_role(p_org) then raise exception 'You cannot see the accounting entries'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'month', r.month, 'status', r.status, 'net', r.total_net,
      'posts', coalesce((select jsonb_agg(jsonb_build_object('kind', p.kind, 'target', p.target, 'status', p.status, 'external_id', p.external_id, 'error', p.error, 'at', p.updated_at))
                           from hr.acct_post p where p.run_id = r.id), '[]'::jsonb)) order by r.month desc, r.id desc)
     from (select * from hr.payroll_run x where x.org_id = p_org and x.status in ('approved', 'paid') order by x.month desc, x.id desc limit 24) r), '[]'::jsonb);
end $$;

-- ============================================================ 6. Zoho Books: claim (one post per run), then the server calls Zoho, then records the result
create or replace function hr.acct_zoho_claim(p_run bigint, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; s hr.acct_setting; p hr.acct_post; v_j jsonb;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._acct_role(r.org_id) or not hr.writable(r.org_id) then raise exception 'You cannot post to Zoho Books'; end if;
  select * into s from hr.acct_setting where org_id = r.org_id;
  if s.org_id is null or s.zoho_at is null or s.zoho_org_id is null then raise exception 'Connect Zoho Books first (Payroll, Accounting)'; end if;
  v_j := hr.acct_journal(p_run, p_kind);                      -- also checks the run status
  if not (v_j ->> 'balanced')::boolean or jsonb_array_length(v_j -> 'lines') = 0 then raise exception 'There is nothing to post, or the entry does not balance'; end if;
  insert into hr.acct_post (org_id, run_id, kind, target, status, by_user, claimed_at) values (r.org_id, p_run, p_kind, 'zoho', 'posting', auth.uid(), now())
  on conflict (run_id, kind, target) do nothing returning * into p;
  if p.id is null then
    select * into p from hr.acct_post where run_id = p_run and kind = p_kind and target = 'zoho' for update;
    if p.status = 'posted' then return jsonb_build_object('state', 'posted', 'external_id', p.external_id); end if;
    if p.status = 'posting' and p.claimed_at > now() - interval '2 minutes' then return jsonb_build_object('state', 'busy'); end if;
    update hr.acct_post set status = 'posting', claimed_at = now(), attempts = attempts + 1, by_user = auth.uid(), error = null, updated_at = now() where id = p.id returning * into p;
  end if;
  return jsonb_build_object('state', 'claimed', 'post_id', p.id, 'journal', v_j, 'zoho_org_id', s.zoho_org_id, 'dc', s.zoho_dc);
end $$;

create or replace function hr.acct_svc_finish(p_post bigint, p_ok boolean, p_external text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare p hr.acct_post;
begin
  update hr.acct_post set status = case when p_ok then 'posted' else 'failed' end, external_id = case when p_ok then left(p_external, 100) else external_id end,
         error = case when p_ok then null else left(p_error, 500) end, updated_at = now()
   where id = p_post and status = 'posting' returning * into p;
  if found then
    perform hr.log_event(p.org_id, 'export', case when p_ok then 'posted' else 'failed' end, 'zoho journal', p.run_id::text, 'accounting ' || p.kind || ' entry',
                         null, jsonb_build_object('external_id', p.external_id));
  end if;
end $$;

-- connect / disconnect (owner or HR Head); the server calls the store function after Zoho returns the tokens
create or replace function hr.acct_zoho_may_connect(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select auth.uid() is not null and hr._acct_head(p_org) and hr.writable(p_org) $$;

create or replace function hr.acct_svc_zoho_store(p_org uuid, p_refresh text, p_access text, p_expires timestamptz, p_dc text, p_zoho_org text, p_zoho_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; f text; v text;
begin
  if p_dc not in ('in', 'com', 'eu', 'com.au', 'jp') then raise exception 'Unknown Zoho data centre'; end if;
  for f, v in select * from (values ('refresh', p_refresh), ('access', p_access), ('expires', p_expires::text)) t(f, v) loop
    continue when v is null or v = '';
    select id into v_id from vault.secrets where name = hr._acct_secret(p_org, f);
    if v_id is null then perform vault.create_secret(v, hr._acct_secret(p_org, f), 'Eternity HR Zoho Books token');
    else perform vault.update_secret(v_id, v); end if;
  end loop;
  insert into hr.acct_setting (org_id, target, zoho_dc, zoho_org_id, zoho_org_name, zoho_hint, zoho_at)
  values (p_org, 'zoho', p_dc, p_zoho_org, left(p_zoho_name, 150), right(coalesce(p_refresh, ''), 4), now())
  on conflict (org_id) do update set zoho_dc = excluded.zoho_dc, zoho_org_id = excluded.zoho_org_id, zoho_org_name = coalesce(excluded.zoho_org_name, hr.acct_setting.zoho_org_name),
    zoho_hint = coalesce(nullif(excluded.zoho_hint, ''), hr.acct_setting.zoho_hint), zoho_at = coalesce(hr.acct_setting.zoho_at, now()),
    target = case when coalesce(p_refresh, '') <> '' then 'zoho' else hr.acct_setting.target end,
    tested_ok = case when coalesce(p_refresh, '') <> '' then null else hr.acct_setting.tested_ok end,
    tested_at = case when coalesce(p_refresh, '') <> '' then null else hr.acct_setting.tested_at end, updated_at = now();
end $$;

create or replace function hr.acct_svc_zoho_creds(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.acct_setting; v jsonb;
begin
  select * into s from hr.acct_setting where org_id = p_org;
  if s.org_id is null or s.zoho_at is null then return null; end if;
  select coalesce(jsonb_object_agg(substr(d.name, length(hr._acct_secret(p_org, '')) + 1), d.decrypted_secret), '{}'::jsonb) into v
    from vault.decrypted_secrets d where d.name like hr._acct_secret(p_org, '') || '%';
  return jsonb_build_object('dc', s.zoho_dc, 'zoho_org_id', s.zoho_org_id, 'secrets', v);
end $$;

create or replace function hr.acct_svc_note_test(p_org uuid, p_ok boolean) returns void
language sql security definer set search_path = '' as $$
  update hr.acct_setting set tested_at = now(), tested_ok = p_ok where org_id = p_org
$$;

create or replace function hr.acct_zoho_disconnect(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._acct_head(p_org) then raise exception 'Only the account owner or the HR Head can disconnect Zoho Books'; end if;
  delete from vault.secrets where name like hr._acct_secret(p_org, '') || '%';
  update hr.acct_setting set zoho_at = null, zoho_org_id = null, zoho_org_name = null, zoho_hint = null, tested_at = null, tested_ok = null,
    target = case when target = 'zoho' then 'csv' else target end where org_id = p_org;
  perform hr.log_event(p_org, 'change', 'disconnected', 'zoho books', null, 'Zoho Books');
end $$;

-- ============================================================ 7. grants
revoke all on function hr._acct_role(uuid), hr._acct_head(uuid), hr._acct_m(uuid, text), hr._acct_secret(uuid, text), hr._acct_build(bigint, text) from public, anon, authenticated;
revoke all on function hr.acct_journal(bigint, text), hr.acct_get(uuid), hr.acct_save(uuid, text, text, text, text, boolean, boolean, jsonb), hr.acct_note_export(bigint, text, text),
  hr.acct_runs(uuid), hr.acct_zoho_claim(bigint, text), hr.acct_zoho_may_connect(uuid), hr.acct_zoho_disconnect(uuid) from public, anon;
grant execute on function hr.acct_journal(bigint, text), hr.acct_get(uuid), hr.acct_save(uuid, text, text, text, text, boolean, boolean, jsonb), hr.acct_note_export(bigint, text, text),
  hr.acct_runs(uuid), hr.acct_zoho_claim(bigint, text), hr.acct_zoho_may_connect(uuid), hr.acct_zoho_disconnect(uuid) to authenticated;
revoke all on function hr.acct_svc_finish(bigint, boolean, text, text), hr.acct_svc_zoho_store(uuid, text, text, timestamptz, text, text, text),
  hr.acct_svc_zoho_creds(uuid), hr.acct_svc_note_test(uuid, boolean) from public, anon, authenticated;
grant execute on function hr.acct_svc_finish(bigint, boolean, text, text), hr.acct_svc_zoho_store(uuid, text, text, timestamptz, text, text, text),
  hr.acct_svc_zoho_creds(uuid), hr.acct_svc_note_test(uuid, boolean) to service_role;
notify pgrst, 'reload schema';
