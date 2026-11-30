-- Eternity HR phase 5: expense claims, loans and advances, exits, full and final settlement,
-- guards for the tax declaration screens, per-person statutory options, former-employee access.
--
--   Claims       types with limits (per claim, month, year) and receipt rules; an employee's claim with
--                lines and receipts (private storage keys); approval by the employee's approver, a second
--                approval by HR above a threshold (a different person); payroll queues approved claims as
--                one-time pay (REIMB, or ONEOFF when taxable); the paid state is read from the payroll run.
--   Loans        loans and salary advances: request, sanction by someone other than the borrower, schedule
--                (reducing balance or flat, whole rupees, remainder on the last instalment), one deduction
--                row per instalment in one_time_pay, recovered when the run is approved, reschedule,
--                foreclosure, perquisite flag with the monthly figure shown.
--   Exits        resignation (employee) or separation (HR), notice and shortfall, accepting sets the last day
--                on the employee (payroll stops after it), clearance checklist signed off by each owner,
--                exit interview, completion writes the service-book entry (also nightly), letters.
--   F&F          one document per separation: leave encashment, gratuity, bonus, claims, notice recovery,
--                loan balance, clearance recoveries, manual lines, tax true-up; prepared, submitted, then
--                approved by a different HR Head; approval settles claims and loans and writes the leave
--                ledger; printable statement.
--   Former       a person who has left keeps payslips and the settlement statement, read only.
--
-- Integration with payroll is only through its tables: hr.one_time_pay rows made here, read back through
-- hr.payroll_run status. No function from 0274 to 0279 is redefined.
-- Money tables: row security on and no grants; everything goes through the functions below.
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 0. switches and helpers
create table if not exists hr.flow_setting (
  org_id              uuid primary key references core.organisation(id) on delete cascade,
  claim_review_above  numeric check (claim_review_above is null or claim_review_above >= 0),
  claim_max_age_days  integer not null default 90 check (claim_max_age_days between 1 and 730),
  loan_max_emi_pct    numeric not null default 50 check (loan_max_emi_pct between 1 and 100),
  loan_benchmark_rate numeric check (loan_benchmark_rate is null or loan_benchmark_rate between 0 and 40),
  default_notice_days integer not null default 30 check (default_notice_days between 0 and 365),
  notice_recovery_on  text not null default 'gross' check (notice_recovery_on in ('gross', 'basic_da')),
  updated_at          timestamptz not null default now()
);

create or replace function hr._flow(p_org uuid) returns hr.flow_setting
language plpgsql stable security definer set search_path = '' as $$
declare r hr.flow_setting;
begin
  select * into r from hr.flow_setting where org_id = p_org;
  if not found then
    r.org_id := p_org; r.claim_review_above := null; r.claim_max_age_days := 90; r.loan_max_emi_pct := 50;
    r.loan_benchmark_rate := null; r.default_notice_days := 30; r.notice_recovery_on := 'gross';
  end if;
  return r;
end $$;

-- HR people and payroll: may set up claim types, clearance lists and these settings.
create or replace function hr._flow_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr._pay_manage(p_org), false) or coalesce(hr.can_edit_records(p_org), false)
$$;

-- A private-storage key that was made for this person in this organisation.
create or replace function hr._key_ok(p_org uuid, p_employee bigint, p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_key is not null and char_length(p_key) <= 300 and p_key not like '%..%'
         and p_key like 'hr/' || p_org::text || '/' || p_employee::text || '/%', false)
$$;

create or replace function hr._fy_start(p_day date) returns date
language sql immutable set search_path = '' as $$
  select case when extract(month from p_day) >= 4 then make_date(extract(year from p_day)::int, 4, 1)
              else make_date(extract(year from p_day)::int - 1, 4, 1) end
$$;

-- The caller is this employee (by login), whether or not they have left.
create or replace function hr._is_self(p_org uuid, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from hr.employee e
    where e.org_id = p_org and e.id = p_employee and e.user_id is not distinct from auth.uid())
$$;

create or replace function hr.save_flow_setting(p_org uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (coalesce(hr.has_role(p_org, 'hr_head'), false) or coalesce(hr._pay_manage(p_org), false)) then
    raise exception 'Only the HR Head or Payroll can change these settings'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  insert into hr.flow_setting (org_id) values (p_org) on conflict do nothing;
  update hr.flow_setting set
    claim_review_above = case when p_data ? 'claim_review_above' then nullif(p_data ->> 'claim_review_above', '')::numeric else claim_review_above end,
    claim_max_age_days = coalesce(nullif(p_data ->> 'claim_max_age_days', '')::int, claim_max_age_days),
    loan_max_emi_pct = coalesce(nullif(p_data ->> 'loan_max_emi_pct', '')::numeric, loan_max_emi_pct),
    loan_benchmark_rate = case when p_data ? 'loan_benchmark_rate' then nullif(p_data ->> 'loan_benchmark_rate', '')::numeric else loan_benchmark_rate end,
    default_notice_days = coalesce(nullif(p_data ->> 'default_notice_days', '')::int, default_notice_days),
    notice_recovery_on = coalesce(nullif(p_data ->> 'notice_recovery_on', ''), notice_recovery_on),
    updated_at = now()
  where org_id = p_org;
  perform hr.log_event(p_org, 'change', 'changed', 'flow_setting', p_org::text, 'Claims, loans and exits settings');
end $$;

create or replace function hr.flow_setting_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r hr.flow_setting;
begin
  if auth.uid() is null or p_org not in (select hr.my_orgs()) then raise exception 'Not allowed'; end if;
  r := hr._flow(p_org);
  return jsonb_build_object('claim_review_above', r.claim_review_above, 'claim_max_age_days', r.claim_max_age_days, 'loan_max_emi_pct', r.loan_max_emi_pct,
    'loan_benchmark_rate', r.loan_benchmark_rate, 'default_notice_days', r.default_notice_days, 'notice_recovery_on', r.notice_recovery_on);
end $$;

-- ============================================================ 1. claims
create table if not exists hr.claim_type (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  code            text not null check (code ~ '^[A-Z][A-Z0-9_]{0,19}$'),
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  limit_per_claim numeric check (limit_per_claim is null or limit_per_claim > 0),
  limit_per_month numeric check (limit_per_month is null or limit_per_month > 0),
  limit_per_year  numeric check (limit_per_year is null or limit_per_year > 0),
  needs_receipt   boolean not null default true,
  receipt_above   numeric not null default 0 check (receipt_above >= 0),
  taxable         boolean not null default false,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id)
);

create table if not exists hr.claim (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  employee_id  bigint not null,
  purpose      text not null check (char_length(btrim(purpose)) between 1 and 200),
  status       text not null default 'draft' check (status in ('draft', 'submitted', 'review', 'approved', 'rejected', 'cancelled', 'queued', 'settled')),
  total        numeric(14,2) not null default 0 check (total >= 0),
  submitted_at timestamptz,
  l1_by        uuid,
  l1_at        timestamptz,
  l1_note      text check (l1_note is null or char_length(l1_note) <= 500),
  l2_by        uuid,
  l2_at        timestamptz,
  l2_note      text check (l2_note is null or char_length(l2_note) <= 500),
  rejected_by  uuid,
  reject_note  text check (reject_note is null or char_length(reject_note) <= 500),
  queued_month date,
  queued_by    uuid,
  queued_at    timestamptz,
  otp_ids      bigint[] not null default '{}',
  settled_ff   bigint,
  created_at   timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists claim_org_status on hr.claim (org_id, status);
create index if not exists claim_employee on hr.claim (employee_id, created_at desc);

create table if not exists hr.claim_line (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  claim_id     bigint not null,
  type_id      bigint not null,
  spent_on     date not null,
  description  text not null check (char_length(btrim(description)) between 1 and 200),
  amount       numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  receipt_key  text check (receipt_key is null or char_length(receipt_key) <= 300),
  receipt_type text check (receipt_type is null or char_length(receipt_type) <= 100),
  foreign key (org_id, claim_id) references hr.claim (org_id, id) on delete cascade,
  foreign key (org_id, type_id) references hr.claim_type (org_id, id)
);
create index if not exists claim_line_claim on hr.claim_line (claim_id);

create or replace function hr.save_claim_type(p_org uuid, p_data jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint := nullif(p_data ->> 'id', '')::bigint; v_code text := upper(btrim(coalesce(p_data ->> 'code', '')));
begin
  if auth.uid() is null or not hr._flow_admin(p_org) then raise exception 'Only HR or Payroll can set up claim types'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if v is null then
    insert into hr.claim_type (org_id, code, name, limit_per_claim, limit_per_month, limit_per_year, needs_receipt, receipt_above, taxable)
    values (p_org, v_code, btrim(p_data ->> 'name'), nullif(p_data ->> 'limit_per_claim', '')::numeric, nullif(p_data ->> 'limit_per_month', '')::numeric,
            nullif(p_data ->> 'limit_per_year', '')::numeric, coalesce((p_data ->> 'needs_receipt')::boolean, true),
            coalesce(nullif(p_data ->> 'receipt_above', '')::numeric, 0), coalesce((p_data ->> 'taxable')::boolean, false))
    returning id into v;
  else
    update hr.claim_type set
      name = coalesce(nullif(btrim(p_data ->> 'name'), ''), name),
      limit_per_claim = case when p_data ? 'limit_per_claim' then nullif(p_data ->> 'limit_per_claim', '')::numeric else limit_per_claim end,
      limit_per_month = case when p_data ? 'limit_per_month' then nullif(p_data ->> 'limit_per_month', '')::numeric else limit_per_month end,
      limit_per_year = case when p_data ? 'limit_per_year' then nullif(p_data ->> 'limit_per_year', '')::numeric else limit_per_year end,
      needs_receipt = coalesce((p_data ->> 'needs_receipt')::boolean, needs_receipt),
      receipt_above = coalesce(nullif(p_data ->> 'receipt_above', '')::numeric, receipt_above),
      taxable = coalesce((p_data ->> 'taxable')::boolean, taxable),
      active = coalesce((p_data ->> 'active')::boolean, active)
    where id = v and org_id = p_org;
    if not found then raise exception 'Claim type not found'; end if;
  end if;
  return v;
end $$;

create or replace function hr.seed_claim_defaults(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._flow_admin(p_org) then raise exception 'Only HR or Payroll can set up claim types'; end if;
  insert into hr.claim_type (org_id, code, name, limit_per_month, needs_receipt, receipt_above, taxable) values
    (p_org, 'TRAVEL', 'Travel', null, true, 0, false),
    (p_org, 'MEDICAL', 'Medical', null, true, 0, false),
    (p_org, 'PHONE', 'Phone and internet', 2000, true, 0, false),
    (p_org, 'MEALS', 'Meals during duty', null, true, 500, false),
    (p_org, 'TRAINING', 'Training and books', null, true, 0, false),
    (p_org, 'OTHER', 'Other', null, true, 0, false)
  on conflict (org_id, code) do nothing;
end $$;

create or replace function hr.claim_types(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is null or p_org not in (select hr.my_orgs()) then '[]'::jsonb
    else coalesce((select jsonb_agg(to_jsonb(t) - 'org_id' - 'created_at' order by t.name) from hr.claim_type t where t.org_id = p_org), '[]'::jsonb) end
$$;

-- A claim in draft: the employee's own, with its lines. p_lines:
--   [{"type_id", "spent_on", "description", "amount", "receipt_key", "receipt_type"}]
create or replace function hr.save_claim(p_org uuid, p_claim bigint, p_purpose text, p_lines jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org); c hr.claim; ln jsonb; v_total numeric := 0;
        t hr.claim_type; v_day date; v_amt numeric; fl hr.flow_setting := hr._flow(p_org); v_key text;
begin
  if auth.uid() is null or v_emp is null then raise exception 'You do not have an employee record here'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if char_length(btrim(coalesce(p_purpose, ''))) < 1 then raise exception 'Say what the claim is for'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'Add at least one expense'; end if;
  if jsonb_array_length(p_lines) > 50 then raise exception 'A claim can have up to 50 lines'; end if;
  if p_claim is null then
    insert into hr.claim (org_id, employee_id, purpose) values (p_org, v_emp, left(btrim(p_purpose), 200)) returning * into c;
  else
    select * into c from hr.claim where id = p_claim and org_id = p_org for update;
    if not found or c.employee_id is distinct from v_emp then raise exception 'Claim not found'; end if;
    if c.status <> 'draft' then raise exception 'Only a draft claim can be edited (this one is %)', c.status; end if;
    update hr.claim set purpose = left(btrim(p_purpose), 200) where id = c.id;
    delete from hr.claim_line where claim_id = c.id;
  end if;
  for ln in select * from jsonb_array_elements(p_lines) loop
    select * into t from hr.claim_type where org_id = p_org and id = nullif(ln ->> 'type_id', '')::bigint and active;
    if not found then raise exception 'Choose the kind of expense for each line'; end if;
    v_day := nullif(ln ->> 'spent_on', '')::date; v_amt := nullif(ln ->> 'amount', '')::numeric;
    if v_day is null or v_day > hr.today() then raise exception 'The date of an expense cannot be empty or in the future'; end if;
    if v_day < hr.today() - fl.claim_max_age_days then raise exception 'Expenses older than % days cannot be claimed', fl.claim_max_age_days; end if;
    if v_amt is null or v_amt <= 0 or v_amt > 10000000 then raise exception 'Check the amount of each expense'; end if;
    if char_length(btrim(coalesce(ln ->> 'description', ''))) < 1 then raise exception 'Describe each expense'; end if;
    v_key := nullif(ln ->> 'receipt_key', '');
    if v_key is not null and not hr._key_ok(p_org, v_emp, v_key) then raise exception 'That receipt does not belong to you'; end if;
    insert into hr.claim_line (org_id, claim_id, type_id, spent_on, description, amount, receipt_key, receipt_type)
    values (p_org, c.id, t.id, v_day, left(btrim(ln ->> 'description'), 200), v_amt, v_key, case when v_key is null then null else left(ln ->> 'receipt_type', 100) end);
    v_total := v_total + v_amt;
  end loop;
  update hr.claim set total = v_total where id = c.id;
  return c.id;
end $$;

create or replace function hr.submit_claim(p_claim bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.claim; x record;
begin
  select * into c from hr.claim where id = p_claim for update;
  if not found or auth.uid() is null or c.employee_id is distinct from hr.my_employee(c.org_id) then raise exception 'Claim not found'; end if;
  if not hr.writable(c.org_id) then raise exception 'This organisation is read-only'; end if;
  if c.status <> 'draft' then raise exception 'This claim is already %', c.status; end if;
  if not exists (select 1 from hr.claim_line where claim_id = c.id) then raise exception 'Add at least one expense'; end if;
  for x in select l.description, t.name from hr.claim_line l join hr.claim_type t on t.id = l.type_id
           where l.claim_id = c.id and t.needs_receipt and l.amount > t.receipt_above and l.receipt_key is null limit 1 loop
    raise exception 'Add a receipt for "%" (% claims need one)', x.description, x.name;
  end loop;
  for x in select t.name, sum(l.amount) as s, t.limit_per_claim as lim from hr.claim_line l join hr.claim_type t on t.id = l.type_id
           where l.claim_id = c.id group by t.id, t.name, t.limit_per_claim
           having t.limit_per_claim is not null and sum(l.amount) > t.limit_per_claim limit 1 loop
    raise exception '% in this claim is Rs % but the limit is Rs % for one claim', x.name, x.s, x.lim;
  end loop;
  for x in
    with g as (select t.id as tid, t.name, date_trunc('month', l.spent_on)::date as m, sum(l.amount) as s, t.limit_per_month as lim
               from hr.claim_line l join hr.claim_type t on t.id = l.type_id
               where l.claim_id = c.id and t.limit_per_month is not null
               group by t.id, t.name, t.limit_per_month, date_trunc('month', l.spent_on))
    select g.name, g.m, g.lim, g.s + coalesce((select sum(o.amount) from hr.claim_line o join hr.claim oc on oc.id = o.claim_id
              where oc.employee_id = c.employee_id and oc.id <> c.id and oc.status in ('submitted', 'review', 'approved', 'queued', 'settled')
                and o.type_id = g.tid and date_trunc('month', o.spent_on)::date = g.m), 0) as s from g
  loop
    if x.s > x.lim then raise exception '% for % comes to Rs % with your other claims, above the monthly limit of Rs %', x.name, to_char(x.m, 'Mon YYYY'), x.s, x.lim; end if;
  end loop;
  for x in
    with g as (select t.id as tid, t.name, hr._fy_start(l.spent_on) as fy, sum(l.amount) as s, t.limit_per_year as lim
               from hr.claim_line l join hr.claim_type t on t.id = l.type_id
               where l.claim_id = c.id and t.limit_per_year is not null
               group by t.id, t.name, t.limit_per_year, hr._fy_start(l.spent_on))
    select g.name, g.fy, g.lim, g.s + coalesce((select sum(o.amount) from hr.claim_line o join hr.claim oc on oc.id = o.claim_id
              where oc.employee_id = c.employee_id and oc.id <> c.id and oc.status in ('submitted', 'review', 'approved', 'queued', 'settled')
                and o.type_id = g.tid and hr._fy_start(o.spent_on) = g.fy), 0) as s from g
  loop
    if x.s > x.lim then raise exception '% for the year from % comes to Rs % with your other claims, above the yearly limit of Rs %', x.name, to_char(x.fy, 'Mon YYYY'), x.s, x.lim; end if;
  end loop;
  update hr.claim set status = 'submitted', submitted_at = now() where id = c.id;
  perform hr.log_event(c.org_id, 'change', 'submitted', 'claim', c.id::text, c.purpose);
end $$;

create or replace function hr.cancel_claim(p_claim bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.claim;
begin
  select * into c from hr.claim where id = p_claim for update;
  if not found or auth.uid() is null or c.employee_id is distinct from hr.my_employee(c.org_id) then raise exception 'Claim not found'; end if;
  if c.status not in ('draft', 'submitted', 'review') then raise exception 'This claim is %, so it cannot be cancelled', c.status; end if;
  update hr.claim set status = 'cancelled' where id = c.id;
end $$;

-- First approval: the employee's approver (or a delegate, or HR). Second approval, above the threshold: HR,
-- never the same person and never the claimant.
create or replace function hr.decide_claim(p_claim bigint, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.claim; fl hr.flow_setting; v_note text := left(nullif(btrim(p_note), ''), 500);
begin
  select * into c from hr.claim where id = p_claim for update;
  if not found or auth.uid() is null then raise exception 'Claim not found'; end if;
  if not hr.writable(c.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(c.org_id, c.employee_id) or c.employee_id is not distinct from hr.my_employee(c.org_id) then
    raise exception 'You cannot decide your own claim'; end if;
  if p_approve is not true and v_note is null then raise exception 'Say why the claim is rejected'; end if;
  fl := hr._flow(c.org_id);
  if c.status = 'submitted' then
    if coalesce(hr.can_approve(c.org_id, c.employee_id, c.submitted_at), false) is not true then raise exception 'You cannot decide this claim'; end if;
    if p_approve is true then
      update hr.claim set l1_by = auth.uid(), l1_at = now(), l1_note = v_note,
             status = case when fl.claim_review_above is not null and c.total > fl.claim_review_above then 'review' else 'approved' end
       where id = c.id;
    else
      update hr.claim set status = 'rejected', rejected_by = auth.uid(), reject_note = v_note where id = c.id;
    end if;
  elsif c.status = 'review' then
    if coalesce(hr.can_edit_records(c.org_id), false) is not true then raise exception 'Only HR can give the second approval'; end if;
    if auth.uid() is not distinct from c.l1_by then raise exception 'A different person must give the second approval'; end if;
    if p_approve is true then
      update hr.claim set status = 'approved', l2_by = auth.uid(), l2_at = now(), l2_note = v_note where id = c.id;
    else
      update hr.claim set status = 'rejected', rejected_by = auth.uid(), reject_note = v_note where id = c.id;
    end if;
  else
    raise exception 'This claim is %, so it cannot be decided', c.status;
  end if;
  perform hr.log_event(c.org_id, 'change', case when p_approve is true then 'approved' else 'rejected' end, 'claim', c.id::text, c.purpose);
end $$;

-- Payroll picks approved claims up: each becomes one-time pay for the month chosen (REIMB when not taxable,
-- ONEOFF when taxable) and is paid by the run that takes it.
create or replace function hr.queue_claims(p_org uuid, p_ids bigint[], p_month date) returns integer
language plpgsql security definer set search_path = '' as $$
declare c hr.claim; e hr.employee; v_m date := date_trunc('month', p_month)::date; v_n int := 0; v_ids bigint[]; v_o bigint;
        v_nt numeric; v_tx numeric; v_c_nt bigint; v_c_tx bigint;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can add claims to payroll'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if v_m is null or v_m > date_trunc('month', hr.today())::date or v_m < (date_trunc('month', hr.today()) - interval '6 months')::date then
    raise exception 'Choose this month or one of the last six months'; end if;
  v_c_nt := hr._sys_component(p_org, 'REIMB', 'Expense reimbursement', 'earning', false);
  v_c_tx := hr._sys_component(p_org, 'ONEOFF', 'One-off payment', 'earning', true);
  for c in select * from hr.claim where org_id = p_org and id = any (p_ids) order by id for update loop
    if c.status <> 'approved' then raise exception 'Claim % is %, not approved', c.id, c.status; end if;
    select * into e from hr.employee where id = c.employee_id;
    if hr._is_self(p_org, c.employee_id) then raise exception 'You cannot add your own claim to payroll'; end if;
    if e.status = 'left' then raise exception '% has left: the claim is paid in the final settlement', e.full_name; end if;
    if e.date_of_leaving is not null and v_m > date_trunc('month', e.date_of_leaving)::date then
      raise exception '% leaves on %: choose a month up to the last working day', e.full_name, to_char(e.date_of_leaving, 'DD Mon YYYY'); end if;
    select coalesce(sum(l.amount) filter (where not t.taxable), 0), coalesce(sum(l.amount) filter (where t.taxable), 0)
      into v_nt, v_tx from hr.claim_line l join hr.claim_type t on t.id = l.type_id where l.claim_id = c.id;
    v_ids := '{}';
    if round(v_nt) > 0 then
      insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note)
      values (p_org, c.employee_id, v_m, v_c_nt, 1, round(v_nt), 'Claim #' || c.id) returning id into v_o;
      v_ids := v_ids || v_o;
    end if;
    if round(v_tx) > 0 then
      insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note)
      values (p_org, c.employee_id, v_m, v_c_tx, 1, round(v_tx), 'Claim #' || c.id) returning id into v_o;
      v_ids := v_ids || v_o;
    end if;
    if cardinality(v_ids) = 0 then raise exception 'Claim % is less than one rupee', c.id; end if;
    update hr.claim set status = 'queued', queued_month = v_m, queued_by = auth.uid(), queued_at = now(), otp_ids = v_ids where id = c.id;
    v_n := v_n + 1;
  end loop;
  if v_n <> coalesce(cardinality(p_ids), 0) then raise exception 'Some claims were not found'; end if;
  perform hr.log_event(p_org, 'change', 'queued', 'claim', null, v_n || ' claim(s) for ' || to_char(v_m, 'Mon YYYY'));
  return v_n;
end $$;

create or replace function hr.unqueue_claim(p_claim bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.claim;
begin
  select * into c from hr.claim where id = p_claim for update;
  if not found or auth.uid() is null or not hr._pay_manage(c.org_id) then raise exception 'You cannot do this'; end if;
  if c.status <> 'queued' then raise exception 'This claim is %, not waiting for payroll', c.status; end if;
  if exists (select 1 from hr.one_time_pay o join hr.payroll_run r on r.id = o.run_id
              where o.id = any (c.otp_ids) and r.status in ('submitted', 'approved', 'paid')) then
    raise exception 'It is already in a submitted or approved run'; end if;
  perform set_config('hr.flow_ok', 'on', true);
  delete from hr.one_time_pay where id = any (c.otp_ids);
  perform set_config('hr.flow_ok', 'off', true);
  update hr.claim set status = 'approved', otp_ids = '{}', queued_month = null, queued_by = null, queued_at = null where id = c.id;
end $$;

-- Where a queued claim stands in payroll, read from the run: waiting, in_run, approved, paid.
create or replace function hr._claim_pay_state(c hr.claim) returns text
language sql stable security definer set search_path = '' as $$
  select case when c.status = 'settled' then 'settled'
              when c.status <> 'queued' then null
              when exists (select 1 from hr.one_time_pay o join hr.payroll_run r on r.id = o.run_id where o.id = any (c.otp_ids) and r.status = 'paid') then 'paid'
              when exists (select 1 from hr.one_time_pay o join hr.payroll_run r on r.id = o.run_id where o.id = any (c.otp_ids) and r.status = 'approved') then 'approved'
              when exists (select 1 from hr.one_time_pay o where o.id = any (c.otp_ids) and o.run_id is not null) then 'in_run'
              else 'waiting' end
$$;

create or replace function hr._claim_row(c hr.claim) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'employee_id', c.employee_id, 'employee', e.full_name, 'code', e.code, 'status', c.status,
           'purpose', c.purpose, 'total', c.total, 'submitted_at', c.submitted_at, 'queued_month', c.queued_month,
           'pay_state', hr._claim_pay_state(c), 'created_at', c.created_at, 'reject_note', c.reject_note,
           'lines', (select count(*) from hr.claim_line l where l.claim_id = c.id))
  from hr.employee e where e.id = c.employee_id
$$;

-- scope: mine | inbox (waiting for the caller) | all (HR, payroll, accounts)
create or replace function hr.claims_list(p_org uuid, p_scope text, p_status text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org); v jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_scope = 'mine' then
    if v_me is null then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(hr._claim_row(c) order by c.id desc), '[]'::jsonb) into v from hr.claim c where c.org_id = p_org and c.employee_id = v_me;
  elsif p_scope = 'inbox' then
    select coalesce(jsonb_agg(hr._claim_row(c) order by c.submitted_at), '[]'::jsonb) into v from hr.claim c
     where c.org_id = p_org and c.employee_id is distinct from v_me and not hr._is_self(p_org, c.employee_id)
       and ((c.status = 'submitted' and coalesce(hr.can_approve(p_org, c.employee_id, c.submitted_at), false))
         or (c.status = 'review' and coalesce(hr.can_edit_records(p_org), false) and auth.uid() is distinct from c.l1_by));
  elsif p_scope = 'all' then
    if not (coalesce(hr._pay_view(p_org), false) or coalesce(hr.can_edit_records(p_org), false)) then raise exception 'You cannot see all claims'; end if;
    select coalesce(jsonb_agg(hr._claim_row(c) order by c.id desc), '[]'::jsonb) into v from hr.claim c
     where c.id in (select x.id from hr.claim x where x.org_id = p_org and (p_status is null or x.status = p_status) order by x.id desc limit 500);
  else raise exception 'Unknown list';
  end if;
  return v;
end $$;

create or replace function hr._claim_access(c hr.claim) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (hr._is_self(c.org_id, c.employee_id)
    or coalesce(hr.can_approve(c.org_id, c.employee_id, null), false) or coalesce(hr.can_edit_records(c.org_id), false) or coalesce(hr._pay_view(c.org_id), false))
$$;

create or replace function hr.claim_get(p_claim bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c hr.claim;
begin
  select * into c from hr.claim where id = p_claim;
  if not found or not hr._claim_access(c) then return null; end if;
  return hr._claim_row(c) || jsonb_build_object('l1_note', c.l1_note, 'l2_note', c.l2_note, 'l1_at', c.l1_at, 'l2_at', c.l2_at,
    'own', hr._is_self(c.org_id, c.employee_id),
    'can_decide', c.employee_id is distinct from hr.my_employee(c.org_id) and not hr._is_self(c.org_id, c.employee_id) and (
        (c.status = 'submitted' and coalesce(hr.can_approve(c.org_id, c.employee_id, c.submitted_at), false))
        or (c.status = 'review' and coalesce(hr.can_edit_records(c.org_id), false) and auth.uid() is distinct from c.l1_by)),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'type_id', l.type_id, 'type', t.name, 'spent_on', l.spent_on,
                  'description', l.description, 'amount', l.amount, 'has_receipt', l.receipt_key is not null,
                  'receipt_key', case when hr._is_self(c.org_id, c.employee_id) and c.status = 'draft' then l.receipt_key end,
                  'receipt_type', l.receipt_type, 'needs_receipt', t.needs_receipt) order by l.id), '[]'::jsonb)
              from hr.claim_line l join hr.claim_type t on t.id = l.type_id where l.claim_id = c.id));
end $$;

-- The private-storage key of one receipt, for the download route (which then makes a short link). Logged.
create or replace function hr.claim_receipt(p_line bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l hr.claim_line; c hr.claim;
begin
  select * into l from hr.claim_line where id = p_line;
  if not found then return null; end if;
  select * into c from hr.claim where id = l.claim_id;
  if not hr._claim_access(c) or l.receipt_key is null then return null; end if;
  perform hr.log_view(c.org_id, 'claim_receipt', p_line::text, null);
  return jsonb_build_object('key', l.receipt_key, 'type', l.receipt_type, 'name', 'Receipt - ' || left(l.description, 60));
end $$;

-- Storage keys of a claim's receipts, for the app to clean up after a draft is deleted or edited.
create or replace function hr.claim_keys(p_claim bigint) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare c hr.claim;
begin
  select * into c from hr.claim where id = p_claim;
  if not found or not hr._is_self(c.org_id, c.employee_id) then return '{}'; end if;
  return coalesce((select array_agg(l.receipt_key) from hr.claim_line l where l.claim_id = c.id and l.receipt_key is not null), '{}');
end $$;

-- ============================================================ 2. loans and advances
create table if not exists hr.loan (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  employee_id        bigint not null,
  kind               text not null check (kind in ('loan', 'advance')),
  principal          numeric(12,2) not null check (principal > 0 and principal = round(principal)),
  annual_rate        numeric(5,2) not null default 0 check (annual_rate between 0 and 40),
  tenure             integer not null check (tenure between 1 and 120),
  method             text not null default 'reducing' check (method in ('reducing', 'flat')),
  emi                numeric(12,2),
  start_month        date check (start_month is null or start_month = date_trunc('month', start_month)::date),
  perquisite         boolean not null default false,
  reason             text check (reason is null or char_length(reason) <= 300),
  status             text not null default 'requested' check (status in ('requested', 'active', 'closed', 'foreclosed', 'rejected', 'cancelled')),
  requested_by       uuid default auth.uid(),
  requested_at       timestamptz not null default now(),
  sanctioned_by      uuid,
  sanctioned_at      timestamptz,
  disbursed_on       date,
  note               text check (note is null or char_length(note) <= 300),
  closed_on          date,
  foreclosed_on      date,
  foreclosure_amount numeric(14,2),
  foreclosure_ref    text check (foreclosure_ref is null or char_length(foreclosure_ref) <= 100),
  created_at         timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  check (kind = 'loan' or annual_rate = 0)
);
create index if not exists loan_org_status on hr.loan (org_id, status);
create index if not exists loan_employee on hr.loan (employee_id);

create table if not exists hr.loan_installment (
  id        bigint generated always as identity primary key,
  org_id    uuid not null,
  loan_id   bigint not null,
  seq       integer not null check (seq >= 1),
  due_month date not null check (due_month = date_trunc('month', due_month)::date),
  opening   numeric(14,2) not null,
  principal numeric(14,2) not null check (principal >= 0),
  interest  numeric(14,2) not null check (interest >= 0),
  emi       numeric(14,2) not null check (emi > 0),
  otp_id    bigint references hr.one_time_pay (id) on delete set null,
  status    text not null default 'scheduled' check (status in ('scheduled', 'cancelled')),
  unique (loan_id, seq),
  foreign key (org_id, loan_id) references hr.loan (org_id, id) on delete cascade
);
create index if not exists loan_installment_otp on hr.loan_installment (otp_id) where otp_id is not null;

-- Deduction rows made for loans and claims are not removed by hand from the one-time pay screen.
create or replace function hr.flow_otp_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('hr.flow_ok', true) = 'on' or pg_trigger_depth() > 1 then return old; end if;
  if exists (select 1 from hr.loan_installment i where i.otp_id = old.id and i.status <> 'cancelled') then
    raise exception 'This deduction belongs to a loan. Change it from Loans (reschedule or foreclose).'; end if;
  if exists (select 1 from hr.claim c where c.org_id = old.org_id and c.status = 'queued' and old.id = any (c.otp_ids)) then
    raise exception 'This payment belongs to an expense claim. Take the claim out of payroll from Claims.'; end if;
  return old;
end $$;
drop trigger if exists flow_otp_guard on hr.one_time_pay;
create trigger flow_otp_guard before delete on hr.one_time_pay for each row execute function hr.flow_otp_guard();

-- The instalments of a loan with where each stands, read from payroll:
--   recovered  its one-time deduction is in an approved or paid run
--   in_run     it has been taken by a run that is not approved yet
--   scheduled  waiting for a run
create or replace function hr._loan_inst(p_loan bigint)
returns table (id bigint, seq integer, due_month date, opening numeric, principal numeric, interest numeric, emi numeric, otp_id bigint, state text)
language sql stable security definer set search_path = '' as $$
  select i.id, i.seq, i.due_month, i.opening, i.principal, i.interest, i.emi, i.otp_id,
         case when i.status = 'cancelled' then 'cancelled'
              when r.status in ('approved', 'paid') then 'recovered'
              when o.run_id is not null then 'in_run'
              else 'scheduled' end
  from hr.loan_installment i
  left join hr.one_time_pay o on o.id = i.otp_id
  left join hr.payroll_run r on r.id = o.run_id
  where i.loan_id = p_loan
  order by i.seq
$$;

-- Instalment table. Reducing balance: a fixed instalment, interest each month on the balance (whole
-- rupees, half up), the last instalment clears what is left. Flat: interest on the original amount each
-- month, equal principal, the remainder on the last instalment. No interest: equal principal, remainder last.
create or replace function hr._schedule(p_principal numeric, p_rate numeric, p_n integer, p_method text)
returns table (seq integer, opening numeric, principal numeric, interest numeric, emi numeric)
language plpgsql immutable set search_path = '' as $$
declare r numeric := p_rate / 1200; v_emi numeric; bal numeric := p_principal; i integer; v_int numeric; v_pr numeric;
begin
  if p_method = 'flat' then
    v_int := round(p_principal * p_rate / 1200);
    v_emi := floor(p_principal / p_n);
  elsif r = 0 then
    v_int := 0; v_emi := floor(p_principal / p_n);
  else
    v_emi := round(p_principal * r / (1 - power(1 + r, -p_n)));
  end if;
  for i in 1..p_n loop
    if p_method = 'flat' then v_pr := case when i = p_n then bal else v_emi end;
    else
      v_int := round(bal * r);
      v_pr := case when i = p_n then bal else least(v_emi - v_int, bal) end;
    end if;
    seq := i; opening := bal; principal := v_pr; interest := v_int; emi := v_pr + v_int;
    return next;
    bal := bal - v_pr;
  end loop;
end $$;

create or replace function hr._loan_component(p_org uuid, p_kind text) returns bigint
language sql security definer set search_path = '' as $$
  select case when p_kind = 'advance' then hr._sys_component(p_org, 'ADVANCE', 'Salary advance recovery', 'deduction', false)
              else hr._sys_component(p_org, 'LOAN_EMI', 'Loan recovery', 'deduction', false) end
$$;

-- Monthly pay of a person in a month (all earning components), for the instalment limit.
create or replace function hr._gross_in(p_org uuid, p_employee bigint, p_month date) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(en.amount), 0) from hr._entitled(p_org, date_trunc('month', p_month)::date, array[p_employee]) en
  join hr.pay_component c on c.id = en.component_id and c.kind = 'earning'
$$;

create or replace function hr._make_installments(p_loan hr.loan, p_from_seq integer, p_principal numeric, p_n integer, p_start date) returns numeric
language plpgsql security definer set search_path = '' as $$
declare x record; v_comp bigint; v_otp bigint; v_first numeric;
begin
  v_comp := hr._loan_component(p_loan.org_id, p_loan.kind);
  perform set_config('hr.flow_ok', 'on', true);
  for x in select * from hr._schedule(p_principal, p_loan.annual_rate, p_n, p_loan.method) loop
    insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note)
    values (p_loan.org_id, p_loan.employee_id, (p_start + make_interval(months => x.seq - 1))::date, v_comp, 1, x.emi,
            (case when p_loan.kind = 'advance' then 'Advance #' else 'Loan #' end) || p_loan.id || ' instalment ' || (p_from_seq + x.seq) || ' of ' || (p_from_seq + p_n))
    returning id into v_otp;
    insert into hr.loan_installment (org_id, loan_id, seq, due_month, opening, principal, interest, emi, otp_id)
    values (p_loan.org_id, p_loan.id, p_from_seq + x.seq, (p_start + make_interval(months => x.seq - 1))::date, x.opening, x.principal, x.interest, x.emi, v_otp);
    if x.seq = 1 then v_first := x.emi; end if;
  end loop;
  perform set_config('hr.flow_ok', 'off', true);
  return v_first;
end $$;

create or replace function hr.request_loan(p_org uuid, p_employee bigint, p_kind text, p_principal numeric, p_tenure integer, p_reason text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org); v_emp bigint := coalesce(p_employee, v_me); e hr.employee; v bigint;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if v_emp is null then raise exception 'Choose the employee'; end if;
  if v_emp is distinct from v_me and not hr._pay_manage(p_org) then raise exception 'You can request a loan only for yourself'; end if;
  select * into e from hr.employee where id = v_emp and org_id = p_org;
  if not found or e.status = 'left' then raise exception 'Employee not found'; end if;
  if coalesce(p_kind, '') not in ('loan', 'advance') then raise exception 'Choose loan or salary advance'; end if;
  if p_principal is null or p_principal <= 0 or p_principal <> round(p_principal) or p_principal > 10000000 then raise exception 'Enter the amount in whole rupees'; end if;
  if p_tenure is null or p_tenure < 1 or p_tenure > (case when p_kind = 'advance' then 12 else 120 end) then
    raise exception 'Choose the number of instalments (up to % months)', case when p_kind = 'advance' then 12 else 120 end; end if;
  if p_principal < p_tenure then raise exception 'The amount is too small for that many instalments'; end if;
  insert into hr.loan (org_id, employee_id, kind, principal, tenure, reason) values (p_org, v_emp, p_kind, p_principal, p_tenure, left(nullif(btrim(p_reason), ''), 300))
  returning id into v;
  perform hr.log_event(p_org, 'change', 'requested', 'loan', v::text, e.code || ' ' || e.full_name);
  return v;
end $$;

create or replace function hr.cancel_loan(p_loan bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare l hr.loan;
begin
  select * into l from hr.loan where id = p_loan for update;
  if not found or auth.uid() is null then raise exception 'Loan not found'; end if;
  if not (hr._is_self(l.org_id, l.employee_id) or l.requested_by is not distinct from auth.uid() or hr._pay_manage(l.org_id)) then raise exception 'You cannot cancel this request'; end if;
  if l.status <> 'requested' then raise exception 'Only a request can be cancelled (this is %)', l.status; end if;
  update hr.loan set status = case when hr._is_self(l.org_id, l.employee_id) or l.requested_by is not distinct from auth.uid() then 'cancelled' else 'rejected' end where id = l.id;
end $$;

create or replace function hr.reject_loan(p_loan bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare l hr.loan;
begin
  select * into l from hr.loan where id = p_loan for update;
  if not found or auth.uid() is null or not hr._pay_manage(l.org_id) then raise exception 'You cannot decide loans'; end if;
  if hr._is_self(l.org_id, l.employee_id) then raise exception 'You cannot decide your own loan'; end if;
  if l.status <> 'requested' then raise exception 'This loan is %', l.status; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the loan is refused'; end if;
  update hr.loan set status = 'rejected', note = left(btrim(p_note), 300), sanctioned_by = auth.uid(), sanctioned_at = now() where id = l.id;
end $$;

-- Sanction: someone other than the borrower sets the terms; the schedule and the deductions are made.
create or replace function hr.sanction_loan(p_loan bigint, p_rate numeric, p_tenure integer, p_method text, p_start date, p_disbursed date, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l hr.loan; e hr.employee; fl hr.flow_setting; v_start date := date_trunc('month', p_start)::date; v_gross numeric; v_first numeric; v_last date; v_rate numeric;
begin
  select * into l from hr.loan where id = p_loan for update;
  if not found or auth.uid() is null or not hr._pay_manage(l.org_id) then raise exception 'Only Payroll or the HR Head can sanction a loan'; end if;
  if not hr.writable(l.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(l.org_id, l.employee_id) or l.employee_id is not distinct from hr.my_employee(l.org_id) then raise exception 'You cannot sanction your own loan'; end if;
  if l.status <> 'requested' then raise exception 'This loan is %, not waiting for a decision', l.status; end if;
  select * into e from hr.employee where id = l.employee_id;
  if e.status = 'left' then raise exception 'This person has left'; end if;
  fl := hr._flow(l.org_id);
  v_rate := case when l.kind = 'advance' then 0 else coalesce(p_rate, 0) end;
  if v_rate < 0 or v_rate > 40 then raise exception 'Check the interest rate'; end if;
  if coalesce(p_method, '') not in ('reducing', 'flat') then raise exception 'Choose reducing balance or flat'; end if;
  if p_tenure is null or p_tenure < 1 or p_tenure > (case when l.kind = 'advance' then 12 else 120 end) or l.principal < p_tenure then raise exception 'Check the number of instalments'; end if;
  if v_start is null or v_start < (date_trunc('month', hr.today()) - interval '1 month')::date or v_start > (date_trunc('month', hr.today()) + interval '12 months')::date then
    raise exception 'The first deduction month must be between last month and a year ahead'; end if;
  v_last := (v_start + make_interval(months => p_tenure - 1))::date;
  if e.date_of_leaving is not null and v_last > date_trunc('month', e.date_of_leaving)::date then
    raise exception 'The last instalment (%) falls after the last working day. Use fewer instalments.', to_char(v_last, 'Mon YYYY'); end if;
  v_gross := hr._gross_in(l.org_id, l.employee_id, v_start);
  if v_gross <= 0 then raise exception 'Assign a salary to this person before sanctioning a loan'; end if;
  update hr.loan set annual_rate = v_rate, tenure = p_tenure, method = p_method, start_month = v_start where id = l.id returning * into l;
  v_first := hr._make_installments(l, 0, l.principal, p_tenure, v_start);
  if (select max(i.emi) from hr.loan_installment i where i.loan_id = l.id) > round(v_gross * fl.loan_max_emi_pct / 100) then
    raise exception 'The instalment of Rs % is more than % percent of monthly pay (Rs %). Use more instalments.',
      (select max(i.emi) from hr.loan_installment i where i.loan_id = l.id), fl.loan_max_emi_pct, round(v_gross * fl.loan_max_emi_pct / 100);
  end if;
  update hr.loan set status = 'active', emi = v_first, sanctioned_by = auth.uid(), sanctioned_at = now(),
         disbursed_on = coalesce(p_disbursed, hr.today()), note = left(nullif(btrim(p_note), ''), 300),
         perquisite = (l.kind = 'loan' and l.principal > 20000 and fl.loan_benchmark_rate is not null and v_rate < fl.loan_benchmark_rate)
   where id = l.id;
  perform hr.log_event(l.org_id, 'change', 'sanctioned', 'loan', l.id::text, e.code || ' ' || e.full_name);
  return hr.loan_get(l.id);
end $$;

-- What would clear the loan on a date: instalments already due (with interest) and the principal still to come,
-- leaving out instalments already recovered and those a payroll run has taken.
create or replace function hr._loan_due(p_loan bigint, p_on date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', coalesce(sum(case when x.due_month <= date_trunc('month', p_on)::date then x.principal + x.interest else x.principal end) filter (where x.state = 'scheduled'), 0),
    'past_due', coalesce(sum(x.principal + x.interest) filter (where x.state = 'scheduled' and x.due_month <= date_trunc('month', p_on)::date), 0),
    'future_principal', coalesce(sum(x.principal) filter (where x.state = 'scheduled' and x.due_month > date_trunc('month', p_on)::date), 0),
    'in_run', count(*) filter (where x.state = 'in_run'),
    'open', count(*) filter (where x.state = 'scheduled'))
  from hr._loan_inst(p_loan) x
$$;

create or replace function hr._loan_access(l hr.loan) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (hr._is_self(l.org_id, l.employee_id) or coalesce(hr._pay_view(l.org_id), false))
$$;

create or replace function hr.loan_get(p_loan bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l hr.loan; e hr.employee; fl hr.flow_setting; v jsonb;
begin
  select * into l from hr.loan where id = p_loan;
  if not found then return null; end if;
  if not hr._loan_access(l) then
    perform hr.log_event(l.org_id, 'refused', 'refused', 'loan', l.id::text, null);
    return null;
  end if;
  if not hr._is_self(l.org_id, l.employee_id) then perform hr.log_view(l.org_id, 'loan', l.id::text, null); end if;
  select * into e from hr.employee where id = l.employee_id;
  fl := hr._flow(l.org_id);
  select jsonb_build_object('id', l.id, 'employee_id', l.employee_id, 'employee', e.full_name, 'code', e.code, 'kind', l.kind, 'principal', l.principal,
      'annual_rate', l.annual_rate, 'tenure', l.tenure, 'method', l.method, 'emi', l.emi, 'start_month', l.start_month, 'perquisite', l.perquisite,
      'benchmark_rate', fl.loan_benchmark_rate, 'reason', l.reason, 'status', l.status, 'disbursed_on', l.disbursed_on, 'note', l.note,
      'closed_on', l.closed_on, 'foreclosed_on', l.foreclosed_on, 'foreclosure_amount', l.foreclosure_amount, 'foreclosure_ref', l.foreclosure_ref,
      'own', hr._is_self(l.org_id, l.employee_id),
      'recovered_principal', coalesce((select sum(x.principal) from hr._loan_inst(l.id) x where x.state = 'recovered'), 0),
      'outstanding_principal', case when l.status in ('active', 'closed') then coalesce((select sum(x.principal) from hr._loan_inst(l.id) x where x.state in ('scheduled', 'in_run')), 0) else 0 end,
      'due_now', case when l.status = 'active' then hr._loan_due(l.id, hr.today()) end,
      'schedule', (select coalesce(jsonb_agg(jsonb_build_object('seq', x.seq, 'due_month', x.due_month, 'opening', x.opening, 'principal', x.principal,
          'interest', x.interest, 'emi', x.emi, 'state', x.state,
          'perquisite', case when l.perquisite and fl.loan_benchmark_rate is not null then round(x.opening * (fl.loan_benchmark_rate - l.annual_rate) / 1200, 2) end)
          order by x.seq), '[]'::jsonb) from hr._loan_inst(l.id) x))
    into v;
  return v;
end $$;

create or replace function hr.loans_list(p_org uuid, p_scope text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org); v jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_scope = 'mine' then
    if v_me is null then return '[]'::jsonb; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'principal', l.principal, 'tenure', l.tenure, 'emi', l.emi, 'status', l.status,
             'annual_rate', l.annual_rate, 'start_month', l.start_month,
             'outstanding', case when l.status in ('active', 'closed') then coalesce((select sum(x.principal) from hr._loan_inst(l.id) x where x.state in ('scheduled', 'in_run')), 0) else 0 end,
             'created_at', l.created_at) order by l.id desc), '[]'::jsonb) into v from hr.loan l where l.org_id = p_org and l.employee_id = v_me;
  elsif p_scope = 'all' then
    if not coalesce(hr._pay_view(p_org), false) then raise exception 'You cannot see all loans'; end if;
    perform hr.log_view(p_org, 'loans', null, 'Loans list');
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'employee_id', l.employee_id, 'employee', e.full_name, 'code', e.code, 'kind', l.kind,
             'principal', l.principal, 'tenure', l.tenure, 'emi', l.emi, 'status', l.status, 'annual_rate', l.annual_rate, 'start_month', l.start_month,
             'outstanding', case when l.status in ('active', 'closed') then coalesce((select sum(x.principal) from hr._loan_inst(l.id) x where x.state in ('scheduled', 'in_run')), 0) else 0 end,
             'created_at', l.created_at) order by l.id desc), '[]'::jsonb)
      into v from (select * from hr.loan x where x.org_id = p_org order by x.id desc limit 500) l join hr.employee e on e.id = l.employee_id;
  else raise exception 'Unknown list';
  end if;
  return v;
end $$;

create or replace function hr.foreclose_loan(p_loan bigint, p_on date, p_ref text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l hr.loan; d jsonb;
begin
  select * into l from hr.loan where id = p_loan for update;
  if not found or auth.uid() is null or not hr._pay_manage(l.org_id) then raise exception 'Only Payroll or the HR Head can foreclose a loan'; end if;
  if not hr.writable(l.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(l.org_id, l.employee_id) then raise exception 'You cannot foreclose your own loan'; end if;
  if l.status <> 'active' then raise exception 'This loan is %', l.status; end if;
  d := hr._loan_due(l.id, coalesce(p_on, hr.today()));
  if (d ->> 'in_run')::int > 0 then raise exception 'An instalment is in a payroll run that is not approved yet. Approve or send back that run first.'; end if;
  perform set_config('hr.flow_ok', 'on', true);
  update hr.loan_installment i set status = 'cancelled' where i.loan_id = l.id and i.id in (select x.id from hr._loan_inst(l.id) x where x.state = 'scheduled');
  delete from hr.one_time_pay o where o.id in (select i.otp_id from hr.loan_installment i where i.loan_id = l.id and i.status = 'cancelled' and i.otp_id is not null) and o.run_id is null;
  perform set_config('hr.flow_ok', 'off', true);
  update hr.loan set status = 'foreclosed', foreclosed_on = coalesce(p_on, hr.today()), closed_on = hr.today(), foreclosure_amount = (d ->> 'total')::numeric,
         foreclosure_ref = left(nullif(btrim(p_ref), ''), 100), note = coalesce(left(nullif(btrim(p_note), ''), 300), note) where id = l.id;
  perform hr.log_event(l.org_id, 'change', 'foreclosed', 'loan', l.id::text, null);
  return d;
end $$;

-- Spread what is left over a new number of instalments starting in p_start.
create or replace function hr.reschedule_loan(p_loan bigint, p_tenure integer, p_start date, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l hr.loan; e hr.employee; fl hr.flow_setting; v_start date := date_trunc('month', p_start)::date; v_out numeric; v_last_seq integer; v_gross numeric; v_first numeric;
        v_rec integer; v_end date;
begin
  select * into l from hr.loan where id = p_loan for update;
  if not found or auth.uid() is null or not hr._pay_manage(l.org_id) then raise exception 'Only Payroll or the HR Head can reschedule a loan'; end if;
  if not hr.writable(l.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(l.org_id, l.employee_id) then raise exception 'You cannot reschedule your own loan'; end if;
  if l.status <> 'active' then raise exception 'This loan is %', l.status; end if;
  if exists (select 1 from hr._loan_inst(l.id) x where x.state = 'in_run') then raise exception 'An instalment is in a payroll run that is not approved yet. Approve or send back that run first.'; end if;
  if v_start is null or v_start < date_trunc('month', hr.today())::date or v_start > (date_trunc('month', hr.today()) + interval '12 months')::date then
    raise exception 'The new first deduction month must be this month or within a year'; end if;
  select coalesce(sum(x.principal), 0) into v_out from hr._loan_inst(l.id) x where x.state = 'scheduled';
  if v_out <= 0 then raise exception 'Nothing is left to schedule'; end if;
  if p_tenure is null or p_tenure < 1 or p_tenure > 120 or v_out < p_tenure then raise exception 'Check the number of instalments'; end if;
  select * into e from hr.employee where id = l.employee_id;
  v_end := (v_start + make_interval(months => p_tenure - 1))::date;
  if e.date_of_leaving is not null and v_end > date_trunc('month', e.date_of_leaving)::date then raise exception 'The last instalment falls after the last working day'; end if;
  fl := hr._flow(l.org_id);
  perform set_config('hr.flow_ok', 'on', true);
  update hr.loan_installment i set status = 'cancelled' where i.loan_id = l.id and i.id in (select x.id from hr._loan_inst(l.id) x where x.state = 'scheduled');
  delete from hr.one_time_pay o where o.id in (select i.otp_id from hr.loan_installment i where i.loan_id = l.id and i.status = 'cancelled' and i.otp_id is not null) and o.run_id is null;
  perform set_config('hr.flow_ok', 'off', true);
  select coalesce(max(i.seq), 0) into v_last_seq from hr.loan_installment i where i.loan_id = l.id;
  select count(*) into v_rec from hr._loan_inst(l.id) x where x.state = 'recovered';
  v_first := hr._make_installments(l, v_last_seq, v_out, p_tenure, v_start);
  v_gross := hr._gross_in(l.org_id, l.employee_id, v_start);
  if v_gross > 0 and (select max(i.emi) from hr.loan_installment i where i.loan_id = l.id and i.status = 'scheduled') > round(v_gross * fl.loan_max_emi_pct / 100) then
    raise exception 'The new instalment is more than % percent of monthly pay. Use more instalments.', fl.loan_max_emi_pct; end if;
  update hr.loan set emi = v_first, tenure = v_rec + p_tenure, note = coalesce(left(nullif(btrim(p_note), ''), 300), note) where id = l.id;
  perform hr.log_event(l.org_id, 'change', 'rescheduled', 'loan', l.id::text, null);
  return hr.loan_get(l.id);
end $$;

-- When a run's status changes, loans whose every instalment is recovered close, and reopen if a run is reversed.
create or replace function hr._loans_refresh() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_quiet text;
begin
  if new.status is not distinct from old.status then return null; end if;
  v_quiet := coalesce(current_setting('hr.quiet', true), 'off');
  perform set_config('hr.quiet', 'on', true);
  update hr.loan l set status = 'closed', closed_on = hr.today()
   where l.org_id = new.org_id and l.status = 'active'
     and l.employee_id in (select p.employee_id from hr.payslip p where p.run_id = new.id)
     and exists (select 1 from hr._loan_inst(l.id) x where x.state = 'recovered')
     and not exists (select 1 from hr._loan_inst(l.id) x where x.state not in ('recovered', 'cancelled'));
  update hr.loan l set status = 'active', closed_on = null
   where l.org_id = new.org_id and l.status = 'closed' and l.foreclosed_on is null
     and l.employee_id in (select p.employee_id from hr.payslip p where p.run_id = new.id)
     and exists (select 1 from hr._loan_inst(l.id) x where x.state not in ('recovered', 'cancelled'));
  perform set_config('hr.quiet', v_quiet, true);
  return null;
end $$;
drop trigger if exists loans_refresh on hr.payroll_run;
create trigger loans_refresh after update of status on hr.payroll_run for each row execute function hr._loans_refresh();

-- ============================================================ 3. exits
create table if not exists hr.separation (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  employee_id      bigint not null,
  kind             text not null check (kind in ('resignation', 'termination', 'retirement', 'contract_end', 'death', 'other')),
  initiated_by     text not null check (initiated_by in ('employee', 'hr')),
  status           text not null default 'submitted' check (status in ('submitted', 'accepted', 'completed', 'withdrawn', 'rejected')),
  resignation_date date not null,
  reason           text check (reason is null or char_length(reason) <= 500),
  requested_last_day date,
  notice_days      integer not null default 0 check (notice_days between 0 and 365),
  last_working_day date,
  notice_shortfall numeric(5,1) not null default 0 check (notice_shortfall >= 0),
  notice_action    text check (notice_action is null or notice_action in ('recover', 'waive')),
  waiver_reason    text check (waiver_reason is null or char_length(waiver_reason) <= 300),
  decided_by       uuid,
  decided_at       timestamptz,
  decision_note    text check (decision_note is null or char_length(decision_note) <= 500),
  completed_at     timestamptz,
  completed_by     uuid,
  relieving_letter_id   bigint,
  experience_letter_id  bigint,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  check (last_working_day is null or last_working_day >= resignation_date)
);
create unique index if not exists separation_one_live on hr.separation (employee_id) where status in ('submitted', 'accepted', 'completed');
create index if not exists separation_org_status on hr.separation (org_id, status);

create table if not exists hr.exit_interview (
  separation_id   bigint primary key,
  org_id          uuid not null,
  taken_by        uuid default auth.uid(),
  taken_on        date not null default current_date,
  reason_category text check (reason_category is null or reason_category in ('better_offer', 'pay', 'growth', 'manager', 'relocation', 'studies', 'health', 'personal', 'retirement', 'other')),
  answers         jsonb not null default '{}'::jsonb,
  would_rehire    boolean,
  would_recommend boolean,
  notes           text check (notes is null or char_length(notes) <= 2000),
  foreign key (org_id, separation_id) references hr.separation (org_id, id) on delete cascade,
  check (pg_column_size(answers) < 20000)
);

create table if not exists hr.clearance_template (
  id                bigint generated always as identity primary key,
  org_id            uuid not null references core.organisation(id) on delete cascade,
  department        text not null check (char_length(btrim(department)) between 1 and 80),
  item              text not null check (char_length(btrim(item)) between 1 and 200),
  owner_kind        text not null default 'hr' check (owner_kind in ('person', 'manager', 'hr')),
  owner_employee_id bigint,
  sort              integer not null default 100,
  active            boolean not null default true,
  unique (org_id, department, item),
  foreign key (org_id, owner_employee_id) references hr.employee (org_id, id) on delete set null (owner_employee_id)
);

create table if not exists hr.clearance_item (
  id                bigint generated always as identity primary key,
  org_id            uuid not null,
  separation_id     bigint not null,
  department        text not null,
  item              text not null,
  owner_employee_id bigint,
  status            text not null default 'pending' check (status in ('pending', 'cleared', 'not_applicable')),
  recovery_amount   numeric(12,2) not null default 0 check (recovery_amount >= 0),
  note              text check (note is null or char_length(note) <= 300),
  cleared_by        uuid,
  cleared_on        date,
  sort              integer not null default 100,
  foreign key (org_id, separation_id) references hr.separation (org_id, id) on delete cascade,
  foreign key (org_id, owner_employee_id) references hr.employee (org_id, id) on delete set null (owner_employee_id)
);
create index if not exists clearance_item_sep on hr.clearance_item (separation_id);

create or replace function hr.seed_exit_defaults(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null or not coalesce(hr.can_edit_records(p_org), false) then raise exception 'Only HR can set up clearance'; end if;
  insert into hr.clearance_template (org_id, department, item, owner_kind, sort) values
    (p_org, 'Reporting manager', 'Handover of work and files', 'manager', 10),
    (p_org, 'IT', 'Laptop, phone and other equipment returned; accounts closed', 'hr', 20),
    (p_org, 'Library', 'Books returned, no dues', 'hr', 30),
    (p_org, 'Accounts', 'Advances, loans and claims settled; no dues', 'hr', 40),
    (p_org, 'Administration', 'ID card, keys and access cards returned', 'hr', 50),
    (p_org, 'HR', 'Exit interview, documents and records closed', 'hr', 60)
  on conflict (org_id, department, item) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function hr.save_clearance_template(p_org uuid, p_id bigint, p_department text, p_item text, p_owner_kind text, p_owner_employee bigint, p_active boolean default true)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint := p_id;
begin
  if auth.uid() is null or not coalesce(hr.can_edit_records(p_org), false) then raise exception 'Only HR can set up clearance'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if coalesce(p_owner_kind, '') not in ('person', 'manager', 'hr') then raise exception 'Choose who signs off'; end if;
  if p_owner_kind = 'person' and not exists (select 1 from hr.employee where org_id = p_org and id = p_owner_employee) then raise exception 'Choose the person who signs off'; end if;
  if v is null then
    insert into hr.clearance_template (org_id, department, item, owner_kind, owner_employee_id, active)
    values (p_org, btrim(p_department), btrim(p_item), p_owner_kind, case when p_owner_kind = 'person' then p_owner_employee end, coalesce(p_active, true)) returning id into v;
  else
    update hr.clearance_template set department = btrim(p_department), item = btrim(p_item), owner_kind = p_owner_kind,
           owner_employee_id = case when p_owner_kind = 'person' then p_owner_employee end, active = coalesce(p_active, true)
     where id = v and org_id = p_org;
    if not found then raise exception 'Not found'; end if;
  end if;
  return v;
end $$;

create or replace function hr.clearance_templates(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(hr.can_edit_records(p_org), false) then raise exception 'Only HR can see this'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'department', t.department, 'item', t.item, 'owner_kind', t.owner_kind,
      'owner_employee_id', t.owner_employee_id, 'owner', e.full_name, 'active', t.active) order by t.sort, t.id)
    from hr.clearance_template t left join hr.employee e on e.id = t.owner_employee_id where t.org_id = p_org), '[]'::jsonb);
end $$;

-- Snapshot the notice policy, work out the shortfall, set the last day on the employee. Internal.
create or replace function hr._accept_sep(s hr.separation, p_lwd date, p_action text, p_waiver text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_short numeric := 0; v_action text := p_action;
begin
  select * into e from hr.employee where id = s.employee_id for update;
  if p_lwd is null then raise exception 'Choose the last working day'; end if;
  if p_lwd < s.resignation_date then raise exception 'The last working day cannot be before the notice date'; end if;
  if e.date_of_joining is not null and p_lwd < e.date_of_joining then raise exception 'The last working day cannot be before the joining date'; end if;
  if s.kind = 'resignation' then v_short := greatest(0, s.notice_days - (p_lwd - s.resignation_date + 1)); end if;
  if v_short > 0 then
    if coalesce(v_action, '') not in ('recover', 'waive') then raise exception 'The notice period falls % day(s) short: choose to recover or waive the notice pay', v_short; end if;
    if v_action = 'waive' then
      if not coalesce(hr.has_role(s.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can waive notice recovery'; end if;
      if char_length(btrim(coalesce(p_waiver, ''))) < 3 then raise exception 'Say why the notice recovery is waived'; end if;
    end if;
  else v_action := null;
  end if;
  update hr.separation set status = 'accepted', last_working_day = p_lwd, notice_shortfall = v_short, notice_action = v_action,
         waiver_reason = case when v_action = 'waive' then left(btrim(p_waiver), 300) end, decided_by = auth.uid(), decided_at = now(),
         decision_note = left(nullif(btrim(p_note), ''), 500)
   where id = s.id;
  update hr.employee set status = 'on_notice', date_of_leaving = p_lwd where id = e.id;
  if not exists (select 1 from hr.clearance_template where org_id = s.org_id) then
    insert into hr.clearance_template (org_id, department, item, owner_kind, sort) values
      (s.org_id, 'Reporting manager', 'Handover of work and files', 'manager', 10),
      (s.org_id, 'IT', 'Laptop, phone and other equipment returned; accounts closed', 'hr', 20),
      (s.org_id, 'Library', 'Books returned, no dues', 'hr', 30),
      (s.org_id, 'Accounts', 'Advances, loans and claims settled; no dues', 'hr', 40),
      (s.org_id, 'Administration', 'ID card, keys and access cards returned', 'hr', 50),
      (s.org_id, 'HR', 'Exit interview, documents and records closed', 'hr', 60) on conflict do nothing;
  end if;
  delete from hr.clearance_item where separation_id = s.id and status = 'pending';
  insert into hr.clearance_item (org_id, separation_id, department, item, owner_employee_id, sort)
  select s.org_id, s.id, t.department, t.item,
         case t.owner_kind when 'manager' then e.manager_id when 'person' then t.owner_employee_id end, t.sort
  from hr.clearance_template t where t.org_id = s.org_id and t.active
    and not exists (select 1 from hr.clearance_item i where i.separation_id = s.id and i.department = t.department and i.item = t.item);
  perform hr.log_event(s.org_id, 'change', 'accepted', 'separation', s.id::text, e.code || ' ' || e.full_name);
end $$;

-- The employee hands in a resignation.
create or replace function hr.submit_resignation(p_org uuid, p_last_day date, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org); e hr.employee; fl hr.flow_setting; v bigint;
begin
  if auth.uid() is null or v_me is null then raise exception 'You do not have an employee record here'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  select * into e from hr.employee where id = v_me;
  if e.status <> 'active' then raise exception 'You are already on notice or have left'; end if;
  if p_last_day is not null and p_last_day < hr.today() then raise exception 'The last day you ask for cannot be in the past'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why you are leaving'; end if;
  fl := hr._flow(p_org);
  insert into hr.separation (org_id, employee_id, kind, initiated_by, resignation_date, reason, requested_last_day, notice_days)
  values (p_org, v_me, 'resignation', 'employee', hr.today(), left(btrim(p_reason), 500), p_last_day, coalesce(e.notice_days, fl.default_notice_days))
  returning id into v;
  perform hr.log_event(p_org, 'change', 'resigned', 'separation', v::text, e.code || ' ' || e.full_name);
  return v;
end $$;

-- HR records a separation (resignation received on paper, termination, retirement, end of contract, death).
-- The last working day is set at once.
create or replace function hr.start_separation(p_employee bigint, p_kind text, p_notice_date date, p_last_day date, p_reason text,
                                               p_notice_action text default null, p_waiver_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; fl hr.flow_setting; v bigint; s hr.separation;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(e.org_id), false) then raise exception 'Only HR can record a separation'; end if;
  if not hr.writable(e.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(e.org_id, e.id) then raise exception 'You cannot record your own separation'; end if;
  if e.status = 'left' then raise exception 'This person has already left'; end if;
  if coalesce(p_kind, '') not in ('resignation', 'termination', 'retirement', 'contract_end', 'death', 'other') then raise exception 'Choose the kind of separation'; end if;
  if p_notice_date is null or p_notice_date > hr.today() then raise exception 'The notice date cannot be empty or in the future'; end if;
  fl := hr._flow(e.org_id);
  insert into hr.separation (org_id, employee_id, kind, initiated_by, resignation_date, reason, notice_days)
  values (e.org_id, e.id, p_kind, 'hr', p_notice_date, left(nullif(btrim(p_reason), ''), 500),
          case when p_kind = 'resignation' then coalesce(e.notice_days, fl.default_notice_days) else 0 end)
  returning * into s;
  perform hr._accept_sep(s, p_last_day, p_notice_action, p_waiver_reason, null);
  return s.id;
end $$;

create or replace function hr.accept_separation(p_sep bigint, p_lwd date, p_action text default null, p_waiver_reason text default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.separation;
begin
  select * into s from hr.separation where id = p_sep for update;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(s.org_id), false) then raise exception 'Only HR can accept a resignation'; end if;
  if not hr.writable(s.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(s.org_id, s.employee_id) then raise exception 'You cannot accept your own resignation'; end if;
  if s.status <> 'submitted' then raise exception 'This separation is %', s.status; end if;
  perform hr._accept_sep(s, p_lwd, p_action, p_waiver_reason, p_note);
end $$;

create or replace function hr.reject_separation(p_sep bigint, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.separation;
begin
  select * into s from hr.separation where id = p_sep for update;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(s.org_id), false) then raise exception 'Only HR can decide this'; end if;
  if hr._is_self(s.org_id, s.employee_id) then raise exception 'You cannot decide your own resignation'; end if;
  if s.status <> 'submitted' then raise exception 'This separation is %', s.status; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why it is not accepted'; end if;
  update hr.separation set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = left(btrim(p_note), 500) where id = s.id;
end $$;

-- The person (before it is accepted) or HR (until the person has left) withdraws it; the person is active again.
create or replace function hr.withdraw_separation(p_sep bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.separation;
begin
  select * into s from hr.separation where id = p_sep for update;
  if not found or auth.uid() is null then raise exception 'Not found'; end if;
  if s.status not in ('submitted', 'accepted') then raise exception 'This separation is %, so it cannot be withdrawn', s.status; end if;
  if not ((hr._is_self(s.org_id, s.employee_id) and s.status = 'submitted' and s.initiated_by = 'employee')
          or (coalesce(hr.can_edit_records(s.org_id), false) and not hr._is_self(s.org_id, s.employee_id))) then
    raise exception 'You cannot withdraw this'; end if;
  update hr.separation set status = 'withdrawn' where id = s.id;
  if s.status = 'accepted' then
    update hr.employee set status = 'active', date_of_leaving = null where id = s.employee_id and status = 'on_notice';
    delete from hr.clearance_item where separation_id = s.id;
  end if;
  perform hr.log_event(s.org_id, 'change', 'withdrawn', 'separation', s.id::text, null);
end $$;

create or replace function hr.change_last_day(p_sep bigint, p_lwd date, p_action text default null, p_waiver_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.separation;
begin
  select * into s from hr.separation where id = p_sep for update;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(s.org_id), false) then raise exception 'Only HR can change the last day'; end if;
  if hr._is_self(s.org_id, s.employee_id) then raise exception 'You cannot change your own last day'; end if;
  if s.status <> 'accepted' then raise exception 'The last day can be changed only while the person is on notice'; end if;
  perform hr._accept_sep(s, p_lwd, p_action, p_waiver_reason, s.decision_note);
end $$;

-- The last day has come: the person leaves, the service book gets its entry, payroll stops after the day.
create or replace function hr._finish_separation(p_sep bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.separation; e hr.employee; v_roles text[];
begin
  select * into s from hr.separation where id = p_sep for update;
  select * into e from hr.employee where id = s.employee_id for update;
  update hr.employee set status = 'left', date_of_leaving = s.last_working_day where id = e.id;
  insert into hr.service_event (org_id, employee_id, kind, effective_on, title, note)
  values (s.org_id, e.id, 'left', s.last_working_day, 'Left service: ' || replace(s.kind, '_', ' '), left(s.reason, 1000));
  update hr.separation set status = 'completed', completed_at = now(), completed_by = auth.uid() where id = s.id;
  -- a person who has left keeps no role: HR Head, payroll, accounts and the like are taken away (each removal is logged)
  if e.user_id is not null then
    -- the only HR Head keeps that role, so the organisation is never left without one (the owner then names a successor)
    with gone as (delete from hr.role_grant g where g.org_id = s.org_id and g.user_id = e.user_id
                    and (g.role <> 'hr_head' or exists (select 1 from hr.role_grant h where h.org_id = s.org_id and h.role = 'hr_head' and h.user_id <> e.user_id)
                         or exists (select 1 from hr.team t where t.org_id = s.org_id and t.user_id <> e.user_id))
                  returning g.role)
    select coalesce(array_agg(role), '{}') into v_roles from gone;
  end if;
  perform hr.log_event(s.org_id, 'change', 'completed', 'separation', s.id::text, e.code || ' ' || e.full_name, null,
                       jsonb_build_object('roles_removed', to_jsonb(coalesce(v_roles, '{}'::text[])),
                                          'roles_kept', (select coalesce(jsonb_agg(g.role), '[]'::jsonb) from hr.role_grant g where g.org_id = s.org_id and g.user_id = e.user_id)));
end $$;

create or replace function hr.complete_separation(p_sep bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.separation; v_roles text[];
begin
  select * into s from hr.separation where id = p_sep for update;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(s.org_id), false) then raise exception 'Only HR can complete a separation'; end if;
  if not hr.writable(s.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(s.org_id, s.employee_id) then raise exception 'You cannot complete your own separation'; end if;
  if s.status <> 'accepted' then raise exception 'This separation is %', s.status; end if;
  if s.last_working_day > hr.today() then raise exception 'The last working day (%) has not come yet', to_char(s.last_working_day, 'DD Mon YYYY'); end if;
  select coalesce(array_agg(g.role), '{}') into v_roles from hr.role_grant g join hr.employee e on e.user_id = g.user_id
   where g.org_id = s.org_id and e.id = s.employee_id;
  perform hr._finish_separation(s.id);
  return jsonb_build_object('roles_removed', to_jsonb(v_roles));
end $$;

-- Nightly: anyone whose last working day has passed leaves. (service role only)
create or replace function hr.run_due_separations() returns integer
language plpgsql security definer set search_path = '' as $$
declare s record; n integer := 0;
begin
  for s in select id from hr.separation where status = 'accepted' and last_working_day < hr.today() loop
    begin perform hr._finish_separation(s.id); n := n + 1; exception when others then null; end;
  end loop;
  return n;
end $$;

create or replace function hr._sep_access(s hr.separation) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (hr._is_self(s.org_id, s.employee_id)
    or coalesce(hr.can_edit_records(s.org_id), false) or coalesce(hr._pay_view(s.org_id), false))
$$;

create or replace function hr._sep_row(s hr.separation) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'employee_id', s.employee_id, 'employee', e.full_name, 'code', e.code, 'kind', s.kind, 'initiated_by', s.initiated_by,
    'status', s.status, 'resignation_date', s.resignation_date, 'reason', s.reason, 'requested_last_day', s.requested_last_day, 'notice_days', s.notice_days,
    'last_working_day', s.last_working_day, 'notice_shortfall', s.notice_shortfall, 'notice_action', s.notice_action, 'waiver_reason', s.waiver_reason,
    'decision_note', s.decision_note, 'completed_at', s.completed_at, 'relieving_letter_id', s.relieving_letter_id, 'experience_letter_id', s.experience_letter_id,
    'department', (select d.name from hr.department d where d.id = e.department_id),
    'designation', (select d.name from hr.designation d where d.id = e.designation_id),
    'clearance_open', (select count(*) from hr.clearance_item i where i.separation_id = s.id and i.status = 'pending'),
    'clearance_total', (select count(*) from hr.clearance_item i where i.separation_id = s.id))
  from hr.employee e where e.id = s.employee_id
$$;

create or replace function hr.separations_list(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (coalesce(hr.can_edit_records(p_org), false) or coalesce(hr._pay_view(p_org), false)) then raise exception 'You cannot see separations'; end if;
  return coalesce((select jsonb_agg(hr._sep_row(s) || jsonb_build_object('ff_status', (select f.status from hr.full_final f where f.separation_id = s.id), 'ff_id', (select f.id from hr.full_final f where f.separation_id = s.id))
                                    order by s.id desc)
                   from hr.separation s where s.id in (select x.id from hr.separation x where x.org_id = p_org order by x.id desc limit 500)), '[]'::jsonb);
end $$;

-- The person's own separation, if any.
create or replace function hr.my_separation(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org); s hr.separation;
begin
  if auth.uid() is null or v_me is null then return null; end if;
  select * into s from hr.separation where employee_id = v_me and status in ('submitted', 'accepted', 'completed') order by id desc limit 1;
  if not found then return null; end if;
  return hr._sep_row(s) || jsonb_build_object('clearance', (select coalesce(jsonb_agg(jsonb_build_object('department', i.department, 'item', i.item, 'status', i.status) order by i.sort, i.id), '[]'::jsonb)
                                                          from hr.clearance_item i where i.separation_id = s.id));
end $$;

create or replace function hr.separation_get(p_sep bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.separation; v_hr boolean; v_pay boolean;
begin
  select * into s from hr.separation where id = p_sep;
  if not found or not hr._sep_access(s) then return null; end if;
  v_hr := coalesce(hr.can_edit_records(s.org_id), false); v_pay := coalesce(hr._pay_view(s.org_id), false);
  return hr._sep_row(s) || jsonb_build_object(
    'own', hr._is_self(s.org_id, s.employee_id),
    'clearance', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'department', i.department, 'item', i.item, 'owner_employee_id', i.owner_employee_id,
        'owner', o.full_name, 'status', i.status, 'recovery_amount', case when v_hr or v_pay or hr._is_self(s.org_id, s.employee_id) then i.recovery_amount end,
        'note', i.note, 'cleared_on', i.cleared_on,
        'can_sign', not hr._is_self(s.org_id, s.employee_id) and (v_hr or i.owner_employee_id is not distinct from hr.my_employee(s.org_id))) order by i.sort, i.id), '[]'::jsonb)
      from hr.clearance_item i left join hr.employee o on o.id = i.owner_employee_id where i.separation_id = s.id),
    'interview', case when v_hr and not hr._is_self(s.org_id, s.employee_id) then (select to_jsonb(x) - 'org_id' from hr.exit_interview x where x.separation_id = s.id) end,
    'ff_id', case when v_hr or v_pay then (select f.id from hr.full_final f where f.separation_id = s.id) end,
    'ff_status', case when v_hr or v_pay then (select f.status from hr.full_final f where f.separation_id = s.id) end);
end $$;

-- Sign off one clearance item: its owner or HR (never the person leaving). Frozen once the settlement is submitted.
create or replace function hr.clear_item(p_item bigint, p_status text, p_recovery numeric default 0, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare i hr.clearance_item; s hr.separation;
begin
  select * into i from hr.clearance_item where id = p_item for update;
  if not found or auth.uid() is null then raise exception 'Not found'; end if;
  select * into s from hr.separation where id = i.separation_id;
  if not hr.writable(s.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(s.org_id, s.employee_id) or s.employee_id is not distinct from hr.my_employee(s.org_id) then raise exception 'You cannot sign off your own clearance'; end if;
  if not (coalesce(hr.can_edit_records(s.org_id), false) or i.owner_employee_id is not distinct from hr.my_employee(s.org_id)) then raise exception 'This item is signed off by %', coalesce((select full_name from hr.employee where id = i.owner_employee_id), 'HR'); end if;
  if i.owner_employee_id is null and not coalesce(hr.can_edit_records(s.org_id), false) then raise exception 'Only HR can sign off this item'; end if;
  if s.status not in ('accepted', 'completed') then raise exception 'The separation is %', s.status; end if;
  if exists (select 1 from hr.full_final f where f.separation_id = s.id and f.status <> 'draft') then raise exception 'The settlement has been submitted: send it back to change clearance'; end if;
  if coalesce(p_status, '') not in ('pending', 'cleared', 'not_applicable') then raise exception 'Choose cleared, not applicable or pending'; end if;
  if p_status = 'not_applicable' and char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'Say why it does not apply'; end if;
  if coalesce(p_recovery, 0) < 0 or coalesce(p_recovery, 0) > 10000000 then raise exception 'Check the recovery amount'; end if;
  if coalesce(p_recovery, 0) > 0 and p_status <> 'cleared' then raise exception 'A recovery goes with a cleared item (cleared with the amount to recover)'; end if;
  update hr.clearance_item set status = p_status, recovery_amount = case when p_status = 'cleared' then coalesce(p_recovery, 0) else 0 end,
         note = left(nullif(btrim(p_note), ''), 300), cleared_by = case when p_status = 'pending' then null else auth.uid() end,
         cleared_on = case when p_status = 'pending' then null else hr.today() end where id = i.id;
end $$;

create or replace function hr.add_clearance_item(p_sep bigint, p_department text, p_item text, p_owner bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare s hr.separation; v bigint;
begin
  select * into s from hr.separation where id = p_sep;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(s.org_id), false) then raise exception 'Only HR can add clearance items'; end if;
  if s.status not in ('accepted', 'completed') then raise exception 'The separation is %', s.status; end if;
  if exists (select 1 from hr.full_final f where f.separation_id = s.id and f.status <> 'draft') then raise exception 'The settlement has been submitted'; end if;
  if p_owner is not null and not exists (select 1 from hr.employee where org_id = s.org_id and id = p_owner) then raise exception 'Choose someone in this organisation'; end if;
  insert into hr.clearance_item (org_id, separation_id, department, item, owner_employee_id, sort)
  values (s.org_id, s.id, left(btrim(p_department), 80), left(btrim(p_item), 200), p_owner, 200) returning id into v;
  return v;
end $$;

create or replace function hr.save_exit_interview(p_sep bigint, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.separation;
begin
  select * into s from hr.separation where id = p_sep;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(s.org_id), false) or hr._is_self(s.org_id, s.employee_id) then raise exception 'Only HR can record an exit interview'; end if;
  if not hr.writable(s.org_id) then raise exception 'This organisation is read-only'; end if;
  if s.status not in ('accepted', 'completed') then raise exception 'The separation is %', s.status; end if;
  insert into hr.exit_interview (separation_id, org_id, taken_on, reason_category, answers, would_rehire, would_recommend, notes)
  values (s.id, s.org_id, coalesce(nullif(p_data ->> 'taken_on', '')::date, hr.today()), nullif(p_data ->> 'reason_category', ''),
          coalesce(p_data -> 'answers', '{}'::jsonb), nullif(p_data ->> 'would_rehire', '')::boolean, nullif(p_data ->> 'would_recommend', '')::boolean,
          left(nullif(btrim(p_data ->> 'notes'), ''), 2000))
  on conflict (separation_id) do update set taken_by = auth.uid(), taken_on = excluded.taken_on, reason_category = excluded.reason_category,
    answers = excluded.answers, would_rehire = excluded.would_rehire, would_recommend = excluded.would_recommend, notes = excluded.notes;
  perform hr.log_event(s.org_id, 'change', 'recorded', 'exit_interview', s.id::text, null);
end $$;

-- Relieving and experience letters from the letter templates (0275), once the person has left.
create or replace function hr.issue_exit_letters(p_sep bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.separation; t_rel bigint; t_exp bigint; v_rel bigint; v_exp bigint;
begin
  select * into s from hr.separation where id = p_sep for update;
  if not found or auth.uid() is null or not coalesce(hr.can_edit_records(s.org_id), false) then raise exception 'Only HR can issue letters'; end if;
  if s.status <> 'completed' then raise exception 'Letters are issued after the person has left'; end if;
  if not exists (select 1 from hr.letter_template where org_id = s.org_id and kind in ('relieving', 'experience') and active) then
    perform hr.seed_letter_templates(s.org_id);
  end if;
  select id into t_rel from hr.letter_template where org_id = s.org_id and kind = 'relieving' and active order by id limit 1;
  select id into t_exp from hr.letter_template where org_id = s.org_id and kind = 'experience' and active order by id limit 1;
  v_rel := s.relieving_letter_id; v_exp := s.experience_letter_id;
  if v_rel is null and t_rel is not null and s.kind in ('resignation', 'retirement', 'contract_end', 'other') then v_rel := hr.issue_letter(s.employee_id, t_rel, '{}'::jsonb, s.last_working_day); end if;
  if v_exp is null and t_exp is not null then v_exp := hr.issue_letter(s.employee_id, t_exp, '{}'::jsonb, s.last_working_day); end if;
  update hr.separation set relieving_letter_id = v_rel, experience_letter_id = v_exp where id = s.id;
  return jsonb_build_object('relieving', v_rel, 'experience', v_exp);
end $$;

-- ============================================================ 4. full and final settlement
create table if not exists hr.full_final (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  separation_id   bigint not null unique,
  employee_id     bigint not null,
  status          text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'paid')),
  as_of           date not null,
  last_wage       numeric(12,2) check (last_wage is null or last_wage >= 0),
  bonus_pct       numeric(5,2) check (bonus_pct is null or bonus_pct between 0 and 100),
  warnings        jsonb not null default '[]'::jsonb,
  tax             jsonb,
  total_earning   numeric(14,2) not null default 0,
  total_deduction numeric(14,2) not null default 0,
  net             numeric(14,2) not null default 0,
  note            text check (note is null or char_length(note) <= 500),
  prepared_by     uuid default auth.uid(),
  calculated_by   uuid default auth.uid(),
  calculated_at   timestamptz not null default now(),
  submitted_by    uuid,
  submitted_at    timestamptz,
  approved_by     uuid,
  approved_at     timestamptz,
  paid_by         uuid,
  paid_at         timestamptz,
  payment_ref     text check (payment_ref is null or char_length(payment_ref) <= 100),
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, separation_id) references hr.separation (org_id, id) on delete cascade,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  -- Two people: whoever prepared, calculated or submitted cannot approve.
  check (approved_by is null or (approved_by is distinct from prepared_by and approved_by is distinct from calculated_by
                                 and approved_by is distinct from submitted_by))
);

create table if not exists hr.full_final_line (
  id      bigint generated always as identity primary key,
  org_id  uuid not null,
  ff_id   bigint not null,
  kind    text not null check (kind in ('earning', 'deduction')),
  code    text not null,
  label   text not null check (char_length(label) <= 300),
  amount  numeric(14,2) not null check (amount >= 0),
  taxable boolean not null default false,
  source  text not null check (source in ('encashment', 'gratuity', 'bonus', 'claim', 'notice', 'loan', 'clearance', 'manual', 'tax')),
  ref_id  bigint,
  qty     numeric(8,2),
  sort    integer not null default 100,
  foreign key (org_id, ff_id) references hr.full_final (org_id, id) on delete cascade
);
create index if not exists full_final_line_ff on hr.full_final_line (ff_id);

create or replace function hr._ff_warn(p jsonb, p_level text, p_text text) returns jsonb
language sql immutable set search_path = '' as $$
  select p || jsonb_build_array(jsonb_build_object('level', p_level, 'text', p_text))
$$;

create or replace function hr._ff_line(p_ff hr.full_final, p_kind text, p_code text, p_label text, p_amount numeric, p_taxable boolean, p_source text,
                                       p_ref bigint default null, p_qty numeric default null, p_sort integer default 100) returns void
language sql security definer set search_path = '' as $$
  insert into hr.full_final_line (org_id, ff_id, kind, code, label, amount, taxable, source, ref_id, qty, sort)
  values (p_ff.org_id, p_ff.id, p_kind, p_code, left(p_label, 300), p_amount, p_taxable, p_source, p_ref, p_qty, p_sort)
$$;

-- Tax true-up on what the settlement adds: the year's tax on (earlier income + ledger months + taxable settlement
-- items) less tax already taken. It does not write the statutory ledger (see the note on Form 130 in the app).
-- Then the totals. Internal.
create or replace function hr._ff_finish(p_ff bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final; s hr.separation; v_tax_in numeric; v_fy date; dd hr.tax_declaration; reg text; y record; t_proj numeric; ded jsonb; inc numeric;
        rd numeric; ann numeric; tds numeric := 0; v_tj jsonb := null;
begin
  select * into f from hr.full_final where id = p_ff for update;
  select * into s from hr.separation where id = f.separation_id;
  delete from hr.full_final_line where ff_id = f.id and source = 'tax';
  select coalesce(sum(amount), 0) into v_tax_in from hr.full_final_line where ff_id = f.id and kind = 'earning' and taxable;
  if v_tax_in > 0 then
    v_fy := hr._fy_start(s.last_working_day);
    select * into dd from hr.tax_declaration where org_id = f.org_id and employee_id = f.employee_id and fy_start = v_fy;
    reg := coalesce(dd.regime, 'new');
    select coalesce(sum(l.taxable), 0) as tx, coalesce(sum(l.tds), 0) as td, coalesce(sum(l.pt), 0) as pt, coalesce(sum(l.pf_ee + l.vpf), 0) as pf,
           coalesce(sum(l.basic_amt), 0) as basic, coalesce(sum(l.hra_amt), 0) as hra
      into y from hr.stat_ledger l where l.org_id = f.org_id and l.employee_id = f.employee_id and l.month >= v_fy and l.month < (v_fy + interval '1 year')::date;
    t_proj := coalesce(dd.prev_income, 0) + y.tx + v_tax_in;
    ded := hr._tax_deductions(f.org_id, f.employee_id, v_fy, reg, y.pf, y.pt, y.basic, y.hra);
    inc := greatest(t_proj - (ded ->> 'total')::numeric, 0);
    rd := coalesce(hr.rate('tax_round_to', v_fy), 0);
    if rd > 1 then inc := round(inc / rd) * rd; end if;
    ann := hr.income_tax(v_fy, reg, inc);
    tds := greatest(round(ann - coalesce(dd.prev_tds, 0) - y.td), 0);
    v_tj := jsonb_build_object('fy_start', v_fy, 'regime', reg, 'earlier_income', coalesce(dd.prev_income, 0), 'ledger_income', y.tx, 'settlement_taxable', v_tax_in,
                               'projected_income', t_proj, 'deductions', ded ->> 'total', 'taxable_income', inc, 'annual_tax', ann,
                               'already_deducted', coalesce(dd.prev_tds, 0) + y.td, 'tds', tds);
    if tds > 0 then perform hr._ff_line(f, 'deduction', 'TDS', 'Income tax (TDS) on the settlement', tds, false, 'tax', null, null, 900); end if;
  end if;
  update hr.full_final x set tax = v_tj,
    total_earning = (select coalesce(sum(amount), 0) from hr.full_final_line where ff_id = f.id and kind = 'earning'),
    total_deduction = (select coalesce(sum(amount), 0) from hr.full_final_line where ff_id = f.id and kind = 'deduction'),
    net = (select coalesce(sum(amount) filter (where kind = 'earning'), 0) - coalesce(sum(amount) filter (where kind = 'deduction'), 0) from hr.full_final_line where ff_id = f.id)
   where x.id = f.id;
end $$;

create or replace function hr.calculate_ff(p_sep bigint, p_last_wage numeric default null, p_bonus_pct numeric default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  s hr.separation; e hr.employee; f hr.full_final; fl hr.flow_setting; ps hr.payroll_setting;
  m1 date; v_basic numeric := 0; v_gross numeric := 0; v_div numeric; v_wage numeric; v_bonus numeric; t record; v_days numeric; v_amt numeric; g jsonb; w jsonb := '[]'::jsonb;
  c record; l record; d jsonb; v_nt numeric; v_tx numeric; v_run text; v_per numeric; v_n integer;
begin
  select * into s from hr.separation where id = p_sep;
  if not found or auth.uid() is null or not hr._pay_manage(s.org_id) then raise exception 'Only Payroll or the HR Head can prepare a final settlement'; end if;
  if not hr.writable(s.org_id) then raise exception 'This organisation is read-only'; end if;
  if s.status <> 'completed' then raise exception 'The person has not left yet: prepare the settlement after the last working day is over and the separation is completed'; end if;
  select * into e from hr.employee where id = s.employee_id;
  if hr._is_self(s.org_id, e.id) then raise exception 'You cannot prepare your own settlement'; end if;
  perform hr.require_pay_access(s.org_id, e.id, 'final_settlement');
  fl := hr._flow(s.org_id); ps := hr._ensure_setting(s.org_id);
  v_div := ps.encash_divisor;
  m1 := date_trunc('month', s.last_working_day)::date;

  select * into f from hr.full_final where separation_id = s.id for update;
  if not found then
    insert into hr.full_final (org_id, separation_id, employee_id, as_of) values (s.org_id, s.id, e.id, s.last_working_day) returning * into f;
  elsif f.status <> 'draft' then raise exception 'The settlement is %: send it back to change it', f.status;
  end if;
  v_wage := coalesce(p_last_wage, f.last_wage); v_bonus := coalesce(p_bonus_pct, f.bonus_pct);
  update hr.full_final set last_wage = v_wage, bonus_pct = v_bonus, calculated_by = auth.uid(), calculated_at = now(), as_of = s.last_working_day where id = f.id returning * into f;
  delete from hr.full_final_line where ff_id = f.id and source <> 'manual';

  select coalesce(sum(en.amount) filter (where c2.role in ('basic', 'da')), 0), coalesce(sum(en.amount) filter (where c2.kind = 'earning'), 0)
    into v_basic, v_gross
    from hr._entitled(s.org_id, m1, array[e.id]) en join hr.pay_component c2 on c2.id = en.component_id;
  if v_gross <= 0 then w := hr._ff_warn(w, 'warn', 'No salary is on record for ' || to_char(m1, 'Mon YYYY') || ', so leave encashment and notice recovery use Rs 0'); end if;

  -- leave encashment: leave types marked encashable, balance in the cycle of the last day, whole and half days
  for t in select lt.id, lt.name, coalesce(sum(l2.days), 0) as bal
           from hr.leave_type lt
           left join hr.leave_ledger l2 on l2.employee_id = e.id and l2.leave_type_id = lt.id and l2.year = hr.leave_year(lt.cycle_start_month, s.last_working_day)
           where lt.org_id = s.org_id and lt.active and lt.encashable group by lt.id, lt.name order by lt.name loop
    v_days := floor(t.bal * 2) / 2;
    if v_days > 0 then
      v_amt := round(v_days * v_basic / v_div);
      if v_amt > 0 then
        perform hr._ff_line(f, 'earning', 'ENCASH', 'Leave encashment: ' || t.name || ' (' || v_days::float8::text || ' days)', v_amt, s.kind not in ('retirement', 'death'), 'encashment', t.id, v_days, 10);
      end if;
    end if;
  end loop;
  if exists (select 1 from hr.leave_ledger l2 where l2.employee_id = e.id and l2.kind = 'encashment' and not exists (select 1 from hr.encashment_paid x where x.ledger_id = l2.id)) then
    w := hr._ff_warn(w, 'warn', 'Leave was encashed earlier and is waiting to be picked up by payroll. Payroll pays it with the salary of the last month: it is not repeated here');
  end if;

  -- gratuity
  if e.gratuity_applicable then
    g := hr.gratuity_amount(s.org_id, e.id, s.last_working_day, v_wage, s.kind = 'death');
    if coalesce((g ->> 'eligible')::boolean, false) then
      if g ->> 'amount' is null then
        w := hr._ff_warn(w, 'warn', 'Gratuity is due (' || (g ->> 'years_counted') || ' years counted) but there is no last wage on record. Enter the last drawn wage and calculate again');
      else
        perform hr._ff_line(f, 'earning', 'GRATUITY', 'Gratuity (' || (g ->> 'years_counted') || ' years counted, ' || (g ->> 'completed_years') || ' years ' || (g ->> 'extra_months') || ' months of service)', (g ->> 'amount')::numeric, false, 'gratuity', null, (g ->> 'years_counted')::numeric, 20);
      end if;
    else
      w := hr._ff_warn(w, 'info', 'No gratuity: ' || (g ->> 'completed_years') || ' completed years of service, ' || coalesce(g ->> 'min_years', '?') || ' needed');
    end if;
  end if;

  -- bonus (Code on Wages), only when a percentage is given
  if v_bonus is not null then
    select b.bonus into v_amt from hr.bonus_calc(s.org_id, hr._fy_start(s.last_working_day), v_bonus) b where b.employee_id = e.id;
    if coalesce(v_amt, 0) > 0 then perform hr._ff_line(f, 'earning', 'BONUS', 'Bonus for the year from ' || to_char(hr._fy_start(s.last_working_day), 'Mon YYYY') || ' at ' || v_bonus::float8::text || '%', v_amt, true, 'bonus', null, null, 30);
    else w := hr._ff_warn(w, 'info', 'No bonus is due for this year'); end if;
  end if;

  -- claims: approved and not yet taken by a run
  for c in select cl.* from hr.claim cl where cl.org_id = s.org_id and cl.employee_id = e.id
             and (cl.status = 'approved' or (cl.status = 'queued' and not exists (select 1 from hr.one_time_pay o where o.id = any (cl.otp_ids) and o.run_id is not null)))
           order by cl.id loop
    select coalesce(sum(x.amount) filter (where not t2.taxable), 0), coalesce(sum(x.amount) filter (where t2.taxable), 0)
      into v_nt, v_tx from hr.claim_line x join hr.claim_type t2 on t2.id = x.type_id where x.claim_id = c.id;
    if round(v_nt) > 0 then perform hr._ff_line(f, 'earning', 'CLAIM', 'Expense claim #' || c.id || ': ' || c.purpose, round(v_nt), false, 'claim', c.id, null, 40); end if;
    if round(v_tx) > 0 then perform hr._ff_line(f, 'earning', 'CLAIM', 'Expense claim #' || c.id || ' (taxable part): ' || c.purpose, round(v_tx), true, 'claim', c.id, null, 41); end if;
  end loop;
  select count(*) into v_n from hr.claim cl where cl.org_id = s.org_id and cl.employee_id = e.id and cl.status in ('submitted', 'review');
  if v_n > 0 then w := hr._ff_warn(w, 'warn', v_n || ' expense claim(s) are still waiting for approval and are not included'); end if;

  -- notice recovery
  if s.notice_action = 'recover' and s.notice_shortfall > 0 then
    v_per := (case fl.notice_recovery_on when 'basic_da' then v_basic else v_gross end) / v_div;
    v_amt := round(s.notice_shortfall * v_per);
    if v_amt > 0 then perform hr._ff_line(f, 'deduction', 'NOTICE', 'Notice period recovery (' || s.notice_shortfall::float8::text || ' days short)', v_amt, false, 'notice', null, s.notice_shortfall, 100); end if;
  elsif s.notice_action = 'waive' and s.notice_shortfall > 0 then
    w := hr._ff_warn(w, 'info', 'Notice recovery of ' || s.notice_shortfall::float8::text || ' day(s) was waived: ' || coalesce(s.waiver_reason, ''));
  end if;

  -- loans and advances still running
  for l in select * from hr.loan where org_id = s.org_id and employee_id = e.id and status = 'active' order by id loop
    d := hr._loan_due(l.id, s.last_working_day);
    if (d ->> 'total')::numeric > 0 then
      perform hr._ff_line(f, 'deduction', 'LOAN', (case when l.kind = 'advance' then 'Salary advance #' else 'Loan #' end) || l.id || ' balance', (d ->> 'total')::numeric, false, 'loan', l.id, null, 110);
    end if;
    if (d ->> 'in_run')::int > 0 then w := hr._ff_warn(w, 'warn', 'An instalment of loan #' || l.id || ' is in a payroll run that is not approved yet: it is deducted there, not here'); end if;
  end loop;

  -- recoveries entered at clearance
  for c in select i.* from hr.clearance_item i where i.separation_id = s.id and i.status = 'cleared' and i.recovery_amount > 0 order by i.sort, i.id loop
    perform hr._ff_line(f, 'deduction', 'CLEARANCE', 'Recovery: ' || c.department || ' - ' || c.item, c.recovery_amount, false, 'clearance', c.id, null, 120);
  end loop;
  select count(*) into v_n from hr.clearance_item i where i.separation_id = s.id and i.status = 'pending';
  if v_n > 0 then w := hr._ff_warn(w, 'warn', v_n || ' clearance item(s) are still pending: the settlement cannot be submitted until they are signed off'); end if;

  -- salary of the last month comes from payroll, never from here
  select r.status into v_run from hr.payslip p join hr.payroll_run r on r.id = p.run_id
   where p.employee_id = e.id and p.month = m1 and r.status <> 'reversed' order by r.id desc limit 1;
  if v_run is null then
    w := hr._ff_warn(w, 'warn', 'There is no payroll for ' || to_char(m1, 'Mon YYYY') || ' for this person yet. Run payroll for that month to pay the salary; add a manual line only for salary payroll will not pay');
  elsif v_run not in ('approved', 'paid') then
    w := hr._ff_warn(w, 'warn', 'The payroll run for ' || to_char(m1, 'Mon YYYY') || ' is ' || v_run || '. Approve it before submitting this settlement, so its pay and tax are counted');
  end if;

  update hr.full_final set warnings = w where id = f.id;
  perform hr._ff_finish(f.id);
  perform hr.log_event(s.org_id, 'change', 'calculated', 'full_final', f.id::text, e.code || ' ' || e.full_name);
  return f.id;
end $$;

create or replace function hr.add_ff_line(p_ff bigint, p_kind text, p_label text, p_amount numeric, p_taxable boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final;
begin
  select * into f from hr.full_final where id = p_ff for update;
  if not found or auth.uid() is null or not hr._pay_manage(f.org_id) then raise exception 'You cannot change this settlement'; end if;
  if hr._is_self(f.org_id, f.employee_id) then raise exception 'You cannot change your own settlement'; end if;
  if f.status <> 'draft' then raise exception 'The settlement is %: send it back to change it', f.status; end if;
  if coalesce(p_kind, '') not in ('earning', 'deduction') then raise exception 'Choose an addition or a deduction'; end if;
  if char_length(btrim(coalesce(p_label, ''))) < 2 then raise exception 'Describe the line'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'Check the amount'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why this line is added'; end if;
  perform hr._ff_line(f, p_kind, 'MANUAL', btrim(p_label) || ' (' || btrim(p_reason) || ')', round(p_amount, 2), coalesce(p_taxable, false) and p_kind = 'earning', 'manual', null, null, 300);
  update hr.full_final set calculated_by = auth.uid(), calculated_at = now() where id = f.id;
  perform hr._ff_finish(f.id);
end $$;

create or replace function hr.remove_ff_line(p_line bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare ln hr.full_final_line; f hr.full_final;
begin
  select * into ln from hr.full_final_line where id = p_line;
  if not found then raise exception 'Not found'; end if;
  select * into f from hr.full_final where id = ln.ff_id for update;
  if auth.uid() is null or not hr._pay_manage(f.org_id) or ln.source <> 'manual' then raise exception 'You cannot remove this line'; end if;
  if hr._is_self(f.org_id, f.employee_id) then raise exception 'You cannot change your own settlement'; end if;
  if f.status <> 'draft' then raise exception 'The settlement is %: send it back to change it', f.status; end if;
  delete from hr.full_final_line where id = ln.id;
  update hr.full_final set calculated_by = auth.uid(), calculated_at = now() where id = f.id;
  perform hr._ff_finish(f.id);
end $$;

create or replace function hr.submit_ff(p_ff bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final; s hr.separation; v_run text; v_open integer;
begin
  select * into f from hr.full_final where id = p_ff for update;
  if not found or auth.uid() is null or not hr._pay_manage(f.org_id) then raise exception 'Only Payroll or the HR Head can submit a settlement'; end if;
  if hr._is_self(f.org_id, f.employee_id) then raise exception 'You cannot submit your own settlement'; end if;
  if f.status <> 'draft' then raise exception 'The settlement is %', f.status; end if;
  select * into s from hr.separation where id = f.separation_id;
  select count(*) into v_open from hr.clearance_item where separation_id = s.id and status = 'pending';
  if v_open > 0 then raise exception '% clearance item(s) are still pending', v_open; end if;
  if not exists (select 1 from hr.full_final_line where ff_id = f.id) then raise exception 'The settlement has no lines'; end if;
  select r.status into v_run from hr.payslip p join hr.payroll_run r on r.id = p.run_id
   where p.employee_id = f.employee_id and p.month = date_trunc('month', s.last_working_day)::date and r.status in ('draft', 'calculated', 'submitted') limit 1;
  if v_run is not null then raise exception 'The payroll run for the last month is %. Approve it first so its pay and tax are counted', v_run; end if;
  update hr.full_final set status = 'submitted', submitted_by = auth.uid(), submitted_at = now() where id = f.id;
  perform hr.log_event(f.org_id, 'change', 'submitted', 'full_final', f.id::text, null);
end $$;

create or replace function hr.send_back_ff(p_ff bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final;
begin
  select * into f from hr.full_final where id = p_ff for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(f.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can send a settlement back'; end if;
  if f.status <> 'submitted' then raise exception 'Only a submitted settlement can be sent back'; end if;
  update hr.full_final set status = 'draft', submitted_by = null, submitted_at = null, note = left(coalesce(nullif(btrim(p_note), ''), note), 500) where id = f.id;
  perform hr.log_event(f.org_id, 'change', 'sent_back', 'full_final', f.id::text, null);
end $$;

-- The second person. Settles the claims and loans in it and takes the encashed leave off the ledger.
create or replace function hr.approve_ff(p_ff bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final; s hr.separation; x record; v_year integer; v_bal numeric; v_l hr.loan;
begin
  select * into f from hr.full_final where id = p_ff for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(f.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can approve a settlement'; end if;
  if hr._is_self(f.org_id, f.employee_id) then raise exception 'You cannot approve your own settlement'; end if;
  if f.status <> 'submitted' then raise exception 'The settlement has to be submitted first (it is %)', f.status; end if;
  if auth.uid() is not distinct from f.prepared_by or auth.uid() is not distinct from f.calculated_by or auth.uid() is not distinct from f.submitted_by then
    raise exception 'A different person must approve this settlement: you prepared, calculated or submitted it'; end if;
  select * into s from hr.separation where id = f.separation_id;
  -- what the settlement took must still be free: a payroll run may have taken a claim or an instalment since it was calculated
  for x in select ln.ref_id as claim_id from hr.full_final_line ln where ln.ff_id = f.id and ln.source = 'claim' loop
    if exists (select 1 from hr.claim cl join hr.one_time_pay o on o.id = any (cl.otp_ids) where cl.id = x.claim_id and o.run_id is not null) then
      raise exception 'Claim % has been taken by a payroll run since the settlement was calculated. Send it back and calculate again', x.claim_id; end if;
  end loop;
  for x in select ln.ref_id as loan_id, ln.amount from hr.full_final_line ln where ln.ff_id = f.id and ln.source = 'loan' loop
    if (hr._loan_due(x.loan_id, s.last_working_day) ->> 'total')::numeric is distinct from x.amount then
      raise exception 'Loan % has changed since the settlement was calculated (a payroll run took an instalment, or it was rescheduled). Send it back and calculate again', x.loan_id; end if;
  end loop;
  perform set_config('hr.flow_ok', 'on', true);
  -- leave
  for x in select ln.ref_id as type_id, ln.qty from hr.full_final_line ln where ln.ff_id = f.id and ln.source = 'encashment' loop
    v_year := hr.leave_year((select cycle_start_month from hr.leave_type where id = x.type_id), s.last_working_day);
    select coalesce(sum(days), 0) into v_bal from hr.leave_ledger where employee_id = f.employee_id and leave_type_id = x.type_id and year = v_year;
    if v_bal < x.qty then raise exception 'The leave balance has changed since the settlement was calculated. Send it back and calculate again'; end if;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
    values (f.org_id, f.employee_id, x.type_id, v_year, -x.qty, 'adjustment', 'Encashed in final settlement #' || f.id, auth.uid());
  end loop;
  -- claims
  for x in select distinct ln.ref_id as claim_id from hr.full_final_line ln where ln.ff_id = f.id and ln.source = 'claim' loop
    if not exists (select 1 from hr.claim where id = x.claim_id and status in ('approved', 'queued')) then
      raise exception 'Claim % has changed since the settlement was calculated. Send it back and calculate again', x.claim_id; end if;
    delete from hr.one_time_pay where id in (select unnest(cl.otp_ids) from hr.claim cl where cl.id = x.claim_id) and run_id is null;
    update hr.claim set status = 'settled', settled_ff = f.id, otp_ids = '{}' where id = x.claim_id;
  end loop;
  -- loans
  for x in select ln.ref_id as loan_id, ln.amount from hr.full_final_line ln where ln.ff_id = f.id and ln.source = 'loan' loop
    select * into v_l from hr.loan where id = x.loan_id for update;
    if v_l.status <> 'active' then raise exception 'Loan % has changed since the settlement was calculated. Send it back and calculate again', x.loan_id; end if;
    update hr.loan_installment i set status = 'cancelled' where i.loan_id = v_l.id and i.id in (select y.id from hr._loan_inst(v_l.id) y where y.state = 'scheduled');
    delete from hr.one_time_pay o where o.id in (select i.otp_id from hr.loan_installment i where i.loan_id = v_l.id and i.status = 'cancelled' and i.otp_id is not null) and o.run_id is null;
    update hr.loan set status = 'foreclosed', foreclosed_on = s.last_working_day, closed_on = hr.today(), foreclosure_amount = x.amount,
           foreclosure_ref = 'Final settlement #' || f.id where id = v_l.id;
  end loop;
  perform set_config('hr.flow_ok', 'off', true);
  update hr.full_final set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = f.id;
  perform hr.log_event(f.org_id, 'change', 'approved', 'full_final', f.id::text, null);
end $$;

create or replace function hr.mark_ff_paid(p_ff bigint, p_ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final;
begin
  select * into f from hr.full_final where id = p_ff for update;
  if not found or auth.uid() is null or not coalesce(hr._pay_view(f.org_id), false) then raise exception 'You cannot mark a settlement paid'; end if;
  if f.status <> 'approved' then raise exception 'Only an approved settlement can be marked paid (it is %)', f.status; end if;
  update hr.full_final set status = 'paid', paid_by = auth.uid(), paid_at = now(), payment_ref = left(nullif(btrim(p_ref), ''), 100) where id = f.id;
  perform hr.log_event(f.org_id, 'change', 'paid', 'full_final', f.id::text, null);
end $$;

-- The settlement as a document: the person, the lines, the totals, the warnings. Payroll and the HR Head see any
-- state; Accounts sees approved and paid ones.
create or replace function hr._ff_json(f hr.full_final) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', f.id, 'status', f.status, 'as_of', f.as_of, 'last_wage', f.last_wage, 'bonus_pct', f.bonus_pct, 'warnings', f.warnings,
    'tax', f.tax, 'total_earning', f.total_earning, 'total_deduction', f.total_deduction, 'net', f.net, 'note', f.note,
    'calculated_at', f.calculated_at, 'submitted_at', f.submitted_at, 'approved_at', f.approved_at, 'paid_at', f.paid_at, 'payment_ref', f.payment_ref,
    'org', (select o.name from core.organisation o where o.id = f.org_id),
    'employee', jsonb_build_object('id', e.id, 'code', e.code, 'name', e.full_name, 'joined', e.date_of_joining, 'left', e.date_of_leaving,
        'designation', (select d.name from hr.designation d where d.id = e.designation_id), 'department', (select d.name from hr.department d where d.id = e.department_id)),
    'separation', jsonb_build_object('id', s.id, 'kind', s.kind, 'notice_date', s.resignation_date, 'last_working_day', s.last_working_day, 'notice_days', s.notice_days,
        'shortfall', s.notice_shortfall, 'notice_action', s.notice_action),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'code', l.code, 'label', l.label, 'amount', l.amount, 'taxable', l.taxable,
        'source', l.source) order by l.kind desc, l.sort, l.id), '[]'::jsonb) from hr.full_final_line l where l.ff_id = f.id))
  from hr.employee e, hr.separation s where e.id = f.employee_id and s.id = f.separation_id
$$;

create or replace function hr.ff_get(p_ff bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final;
begin
  select * into f from hr.full_final where id = p_ff;
  if not found then return null; end if;
  if auth.uid() is null or not (coalesce(hr._pay_manage(f.org_id), false)
       or (f.status in ('approved', 'paid') and coalesce(hr.has_role(f.org_id, 'accounts'), false))) then
    perform hr.log_event(f.org_id, 'refused', 'refused', 'full_final', f.id::text, null);
    return null;
  end if;
  perform hr.require_pay_access(f.org_id, f.employee_id, 'final_settlement');
  return hr._ff_json(f) || jsonb_build_object('can_edit', f.status = 'draft' and not hr._is_self(f.org_id, f.employee_id),
    'can_approve', f.status = 'submitted' and coalesce(hr.has_role(f.org_id, 'hr_head'), false) and auth.uid() is distinct from f.prepared_by
                   and auth.uid() is distinct from f.calculated_by and auth.uid() is distinct from f.submitted_by);
end $$;

create or replace function hr.ff_list(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(hr._pay_view(p_org), false) then raise exception 'You cannot see settlements'; end if;
  perform hr.log_view(p_org, 'full_final', null, 'Settlements list');
  return coalesce((select jsonb_agg(jsonb_build_object('separation_id', s.id, 'employee_id', e.id, 'employee', e.full_name, 'code', e.code, 'kind', s.kind,
      'last_working_day', s.last_working_day, 'ff_id', f.id, 'status', coalesce(f.status, 'not_started'), 'net', f.net,
      'clearance_open', (select count(*) from hr.clearance_item i where i.separation_id = s.id and i.status = 'pending')) order by s.last_working_day desc, s.id desc)
    from hr.separation s join hr.employee e on e.id = s.employee_id left join hr.full_final f on f.separation_id = s.id
    where s.org_id = p_org and s.status = 'completed'), '[]'::jsonb);
end $$;

-- ============================================================ 5. people who have left
-- A former employee (their login matches an employee record marked left) keeps their payslips and the
-- approved settlement statement, read only. Nothing else.
create or replace function hr.former_orgs() returns table (org_id uuid, org_name text, employee_id bigint, left_on date)
language sql stable security definer set search_path = '' as $$
  select e.org_id, o.name, e.id, e.date_of_leaving
  from hr.employee e join core.organisation o on o.id = e.org_id
  where auth.uid() is not null and e.user_id = auth.uid() and e.status = 'left' and o.status = 'active'
  order by e.date_of_leaving desc nulls last
$$;

create or replace function hr._former_emp(p_org uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select e.id from hr.employee e where auth.uid() is not null and e.org_id = p_org and e.user_id = auth.uid() and e.status = 'left' limit 1
$$;

create or replace function hr.former_payslips(p_org uuid)
returns table (payslip_id bigint, month date, gross numeric, net numeric, status text)
language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr._former_emp(p_org);
begin
  if v_emp is null then raise exception 'No former employee record here'; end if;
  perform hr.log_view(p_org, 'former_payslips', v_emp::text, 'Former employee payslips');
  return query select s.id, s.month, s.gross_pay, s.net_pay, r.status from hr.payslip s join hr.payroll_run r on r.id = s.run_id
    where s.org_id = p_org and s.employee_id = v_emp and r.status in ('approved', 'paid') order by s.month desc, s.id desc;
end $$;

create or replace function hr.former_payslip_get(p_payslip bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.payslip; r hr.payroll_run; v_note text;
begin
  select * into s from hr.payslip where id = p_payslip;
  if not found or hr._former_emp(s.org_id) is distinct from s.employee_id then return null; end if;
  select * into r from hr.payroll_run where id = s.run_id;
  if r.status not in ('approved', 'paid') then return null; end if;
  perform hr.log_event(s.org_id, 'salary_view', 'viewed', 'payslip', s.employee_id::text, 'Former employee');
  select ps.payslip_note into v_note from hr.payroll_setting ps where ps.org_id = s.org_id;
  return jsonb_build_object('id', s.id, 'org', (select o.name from core.organisation o where o.id = s.org_id), 'note', v_note, 'month', s.month, 'run_status', r.status,
    'employee_id', s.employee_id, 'snapshot', s.snapshot, 'days_in_month', s.days_in_month, 'paid_days', s.paid_days, 'lop_days', s.lop_days, 'unpaid_days', s.unpaid_days,
    'gross', s.gross_pay, 'deduction', s.total_deduction, 'net', s.net_pay, 'notes', s.notes,
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'label', l.label, 'kind', l.kind, 'amount', l.amount, 'arrears', l.arrears_month)
                                        order by l.sort, l.id), '[]'::jsonb) from hr.payslip_line l where l.payslip_id = s.id and l.kind in ('earning', 'deduction')));
end $$;

create or replace function hr.former_settlement(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr._former_emp(p_org); f hr.full_final;
begin
  if v_emp is null then return null; end if;
  select * into f from hr.full_final where org_id = p_org and employee_id = v_emp and status in ('approved', 'paid');
  if not found then return null; end if;
  perform hr.log_event(p_org, 'salary_view', 'viewed', 'full_final', f.id::text, 'Former employee');
  return hr._ff_json(f) - 'warnings';
end $$;

-- ============================================================ 6. statutory options and the tax declaration guards
-- Payroll or the HR Head sets a person's provident fund choices, ESI, Professional Tax and gratuity flags.
create or replace function hr.save_stat_options(p_org uuid, p_employee bigint, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee;
begin
  select * into e from hr.employee where org_id = p_org and id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can change statutory options'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(p_org, p_employee) then raise exception 'You cannot change your own statutory options'; end if;
  if p_data ? 'pf_wage_mode' and coalesce(p_data ->> 'pf_wage_mode', '') not in ('ceiling', 'actual') then raise exception 'Choose the ceiling or actual wages for provident fund'; end if;
  if p_data ? 'vpf_pct' and (coalesce(nullif(p_data ->> 'vpf_pct', '')::numeric, 0) < 0 or coalesce(nullif(p_data ->> 'vpf_pct', '')::numeric, 0) > 100) then raise exception 'Voluntary PF is a percentage between 0 and 100'; end if;
  update hr.employee set
    pf_applicable = coalesce((p_data ->> 'pf_applicable')::boolean, pf_applicable),
    esi_applicable = coalesce((p_data ->> 'esi_applicable')::boolean, esi_applicable),
    pt_applicable = coalesce((p_data ->> 'pt_applicable')::boolean, pt_applicable),
    gratuity_applicable = coalesce((p_data ->> 'gratuity_applicable')::boolean, gratuity_applicable)
  where id = e.id;
  perform hr.save_employee_stat(p_org, p_employee, p_data);
  perform hr.log_event(p_org, 'change', 'changed', 'statutory_options', p_employee::text, e.code || ' ' || e.full_name);
end $$;

create or replace function hr.stat_options_list(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (coalesce(hr._pay_view(p_org), false)) then raise exception 'You cannot see statutory options'; end if;
  perform hr.log_view(p_org, 'statutory_options', null, 'Statutory options');
  return coalesce((select jsonb_agg(jsonb_build_object('employee_id', e.id, 'code', e.code, 'name', e.full_name, 'status', e.status,
      'pf_applicable', e.pf_applicable, 'esi_applicable', e.esi_applicable, 'pt_applicable', e.pt_applicable, 'gratuity_applicable', e.gratuity_applicable,
      'pf_wage_mode', coalesce(s.pf_wage_mode, 'ceiling'), 'vpf_pct', coalesce(s.vpf_pct, 0), 'eps_member', coalesce(s.eps_member, true),
      'lwf_applicable', coalesce(s.lwf_applicable, true), 'fixed_term', coalesce(s.fixed_term, false), 'fixed_term_end', s.fixed_term_end) order by e.code)
    from hr.employee e left join hr.employee_stat s on s.org_id = e.org_id and s.employee_id = e.id
    where e.org_id = p_org and e.status <> 'left'), '[]'::jsonb);
end $$;

-- A proof file must be this person's own file in private storage, and nobody verifies their own proofs.
create or replace function hr.tax_item_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.proof_key is not null and not hr._key_ok(new.org_id, new.employee_id, new.proof_key) then
    raise exception 'That proof file does not belong to this person'; end if;
  if tg_op = 'UPDATE' and new.status in ('verified', 'rejected')
     and (new.status is distinct from old.status or new.verified_amount is distinct from old.verified_amount)
     and hr._is_self(new.org_id, new.employee_id) then
    raise exception 'You cannot verify your own proofs'; end if;
  return new;
end $$;
drop trigger if exists tax_item_guard on hr.tax_decl_item;
create trigger tax_item_guard before insert or update on hr.tax_decl_item for each row execute function hr.tax_item_guard();

-- ============================================================ 7. row security, guards, audit
do $r$
declare t text;
begin
  foreach t in array array['flow_setting', 'claim_type', 'claim', 'claim_line', 'loan', 'loan_installment', 'separation', 'exit_interview',
                           'clearance_template', 'clearance_item', 'full_final', 'full_final_line'] loop
    execute format('alter table hr.%I enable row level security', t);
    execute format('revoke all on hr.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on hr.%I to service_role', t);
  end loop;
  foreach t in array array['flow_setting', 'claim_type', 'claim', 'loan', 'separation', 'exit_interview', 'clearance_template', 'clearance_item', 'full_final'] loop
    perform hr.attach_write_guard(format('hr.%I', t)::regclass);
  end loop;
  foreach t in array array['flow_setting', 'claim_type', 'claim', 'loan', 'separation', 'clearance_template', 'clearance_item', 'full_final', 'full_final_line'] loop
    perform hr.attach_audit(format('hr.%I', t)::regclass);
  end loop;
end $r$;
-- Setup lists are readable by everyone in the organisation through the functions above; nothing is read directly.

-- ============================================================ 8. function grants
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'hr'::regnamespace
             and p.proname in ('_flow', '_flow_admin', '_key_ok', '_fy_start', '_is_self', 'save_flow_setting', 'flow_setting_get',
               'save_claim_type', 'seed_claim_defaults', 'claim_types', 'save_claim', 'submit_claim', 'cancel_claim', 'decide_claim', 'queue_claims', 'unqueue_claim',
               '_claim_pay_state', '_claim_row', 'claims_list', '_claim_access', 'claim_get', 'claim_receipt', 'claim_keys',
               'flow_otp_guard', '_loan_inst', '_schedule', '_loan_component', '_gross_in', '_make_installments', 'request_loan', 'cancel_loan', 'reject_loan',
               'sanction_loan', '_loan_due', '_loan_access', 'loan_get', 'loans_list', 'foreclose_loan', 'reschedule_loan', '_loans_refresh',
               'seed_exit_defaults', 'save_clearance_template', 'clearance_templates', '_accept_sep', 'submit_resignation', 'start_separation', 'accept_separation',
               'reject_separation', 'withdraw_separation', 'change_last_day', '_finish_separation', 'complete_separation', 'run_due_separations',
               '_sep_access', '_sep_row', 'separations_list', 'my_separation', 'separation_get', 'clear_item', 'add_clearance_item', 'save_exit_interview',
               'issue_exit_letters', '_ff_warn', '_ff_line', '_ff_finish', 'calculate_ff', 'add_ff_line', 'remove_ff_line', 'submit_ff', 'send_back_ff', 'approve_ff',
               'mark_ff_paid', '_ff_json', 'ff_get', 'ff_list', 'former_orgs', '_former_emp', 'former_payslips', 'former_payslip_get', 'former_settlement',
               'save_stat_options', 'stat_options_list', 'tax_item_guard')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' or f.proname in ('flow_otp_guard', 'tax_item_guard', 'run_due_separations') then
      execute format('revoke all on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $g$;
-- Policies and some reads call these helpers while signed in: open the ones row security or other functions need.
grant execute on function hr._is_self(uuid, bigint), hr._key_ok(uuid, bigint, text), hr._fy_start(date), hr._flow_admin(uuid) to authenticated;

-- ============================================================ 9. nightly: people whose last day has passed leave
do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('hr-complete-separations'); exception when others then null; end;
    perform cron.schedule('hr-complete-separations', '50 18 * * *', 'select hr.run_due_separations();');
  end if;
end $cron$;

notify pgrst, 'reload schema';
commit;
