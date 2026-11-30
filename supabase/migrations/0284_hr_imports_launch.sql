-- Eternity HR, phase 8 (builder part): opening balances for customers who switch mid-year,
-- the one-off move of CampusTwin's closed payroll history, and launch support.
--
--   Opening balances  One Excel/CSV file per switch: for each employee the year-to-date taxable
--                     salary, PF, ESI, PT and TDS already deducted, income and TDS from a previous
--                     employer, and the leave balance on the import day.
--                       * income and TDS go into hr.tax_declaration.prev_income / prev_tds, the two
--                         columns the TDS projection (hr._stat_calc) and the settlement already read.
--                         Nothing is added to hr.stat_ledger, so statutory files and the PT half-year
--                         averages never see these figures. Importing again REPLACES, never adds.
--                       * the full figures are kept in hr.opening_balance (PF, ESI, PT are for the record;
--                         the PT cap, ESI period and old-regime PF deduction do not read them: see the notes).
--                       * leave: the balance is "as on the import day". Accrual is brought up to date and the
--                         yearly allocation is posted first, then ONE ledger row of kind 'opening' makes the
--                         balance equal the file, so later accrual or allocation never counts it twice.
--   CampusTwin move   hr.console_migrate_campustwin(school, apply, by): copies a school's staff as
--                     employees (matched by lower-cased email), and the old salary structures and payslips into
--                     read-only archive tables. Service role only, one school at a time, with a reconciliation
--                     report. No ongoing link: nothing in HR reads CampusTwin after the copy.
--   Launch            hr.public_plans() for the public landing page, hr.console_status() for /status.
--
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 1. leave ledger: the 'opening' kind
alter table hr.leave_ledger drop constraint if exists leave_ledger_kind_check;
alter table hr.leave_ledger add constraint leave_ledger_kind_check
  check (kind in ('allocation', 'leave', 'reversal', 'adjustment', 'accrual', 'carry_forward', 'lapse', 'encashment', 'comp_off', 'opening'));

-- LIVE definition of leave_balances, with the new kind counted as credited (it may be negative when the
-- file's balance is below the year's allocation, so every 'opening' row counts).
create or replace function hr.leave_balances(p_org uuid, p_employee bigint, p_on date default null)
returns table (leave_type_id bigint, code text, name text, is_paid boolean, year integer, credited numeric, used numeric, remaining numeric)
language sql stable security definer set search_path = '' as $$
  select t.id, t.code, t.name, t.is_paid, y.yr,
         coalesce(sum(l.days) filter (where l.kind in ('allocation', 'accrual', 'carry_forward', 'comp_off', 'opening') or (l.kind = 'adjustment' and l.days > 0)), 0)::numeric,
         coalesce(-sum(l.days) filter (where l.kind in ('leave', 'reversal')), 0)::numeric,
         coalesce(sum(l.days), 0)::numeric
  from hr.leave_type t
  cross join lateral (select hr.leave_year(t.cycle_start_month, coalesce(p_on, hr.today())) as yr) y
  left join hr.leave_ledger l on l.employee_id = p_employee and l.leave_type_id = t.id and l.year = y.yr
  where t.org_id = p_org and t.active and hr.leave_eligible(t.id, p_employee)
    and (hr.can_see_employee(p_org, p_employee) or hr.can_approve(p_org, p_employee))
  group by t.id, t.code, t.name, t.is_paid, y.yr
  order by t.name
$$;

-- ============================================================ 2. opening balances
create table if not exists hr.opening_balance (
  id                   bigint generated always as identity primary key,
  org_id               uuid not null references core.organisation(id) on delete cascade,
  employee_id          bigint not null,
  fy_start             date not null check (extract(month from fy_start) = 4 and extract(day from fy_start) = 1),
  as_of                date not null check (extract(day from as_of) = 1),     -- first month paid in Eternity
  ytd_gross            numeric(14,2) not null default 0 check (ytd_gross >= 0),     -- taxable salary April to the month before as_of
  ytd_pf               numeric(14,2) not null default 0 check (ytd_pf >= 0),
  ytd_esi              numeric(14,2) not null default 0 check (ytd_esi >= 0),
  ytd_pt               numeric(14,2) not null default 0 check (ytd_pt >= 0),
  ytd_tds              numeric(14,2) not null default 0 check (ytd_tds >= 0),
  prev_employer_income numeric(14,2) not null default 0 check (prev_employer_income >= 0),
  prev_employer_tds    numeric(14,2) not null default 0 check (prev_employer_tds >= 0),
  job_id               bigint,
  created_by           uuid default auth.uid(),
  updated_at           timestamptz not null default now(),
  unique (org_id, employee_id, fy_start),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists opening_balance_org on hr.opening_balance (org_id, fy_start);

alter table hr.opening_balance enable row level security;
drop policy if exists opening_balance_read on hr.opening_balance;
create policy opening_balance_read on hr.opening_balance for select to authenticated using (hr.can_see_pay(org_id, employee_id));
revoke all on hr.opening_balance from anon, authenticated;
grant select on hr.opening_balance to authenticated;
grant select, insert, update, delete on hr.opening_balance to service_role;
select hr.attach_write_guard('hr.opening_balance');
select hr.attach_audit('hr.opening_balance');

-- A money amount from a spreadsheet cell: digits with up to two decimals, commas and a rupee sign allowed.
create or replace function hr._ob_amt(p text) returns numeric
language plpgsql immutable set search_path = '' as $$
declare t text := btrim(replace(replace(replace(coalesce(p, ''), ',', ''), '₹', ''), ' ', ''));
begin
  if t ~ '^\d{1,12}(\.\d{1,2})?$' then return t::numeric; end if;
  return null;
end $$;

-- Reads and checks rows. One output row per input row; err is null when the row is good.
-- Input row: {_row, code, ytd_gross, ytd_pf, ytd_esi, ytd_pt, ytd_tds, prev_employer_income, prev_employer_tds,
--             leave: {"CL": "5", "EL": "12.5"}}.
create or replace function hr._ob_parse(p_org uuid, p_as_of date, p_rows jsonb)
returns table (rn int, employee_id bigint, has_pay boolean, ytd_gross numeric, ytd_pf numeric, ytd_esi numeric, ytd_pt numeric, ytd_tds numeric,
               pe_income numeric, pe_tds numeric, leave jsonb, err text)
language plpgsql stable security definer set search_path = '' as $$
declare
  r record; e_id bigint; e_status text; errs text[]; fy date; v_pay_ok boolean; v_edit_ok boolean; v_leave jsonb; k text; v text; lt record; d numeric;
  a_g numeric; a_pf numeric; a_esi numeric; a_pt numeric; a_tds numeric; a_pi numeric; a_pt2 numeric; pay_in boolean; n_seen int; v_codes text[];
begin
  v_pay_ok := coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false);
  v_edit_ok := hr.can_edit_records(p_org);
  fy := case when extract(month from p_as_of) >= 4 then make_date(extract(year from p_as_of)::int, 4, 1)
             else make_date(extract(year from p_as_of)::int - 1, 4, 1) end;
  select array_agg(lower(btrim(x.code))) into v_codes from jsonb_to_recordset(p_rows) as x(code text) where nullif(btrim(x.code), '') is not null;
  for r in select * from jsonb_to_recordset(p_rows) as x("_row" int, code text, ytd_gross text, ytd_pf text, ytd_esi text, ytd_pt text, ytd_tds text,
                                                        prev_employer_income text, prev_employer_tds text, leave jsonb) loop
    errs := '{}'; v_leave := '{}'::jsonb; pay_in := false;
    a_g := null; a_pf := null; a_esi := null; a_pt := null; a_tds := null; a_pi := null; a_pt2 := null;
    e_id := null; e_status := null;
    if nullif(btrim(r.code), '') is null then
      errs := errs || 'Employee number is missing'::text;
    else
      select x.id, x.status into e_id, e_status from hr.employee x where x.org_id = p_org and x.code = btrim(r.code);
      if e_id is null then errs := errs || 'No employee has this employee number'::text;
      elsif e_status = 'left' then errs := errs || 'This employee has left'::text; end if;
      select count(*) into n_seen from unnest(v_codes) c where c = lower(btrim(r.code));
      if n_seen > 1 then errs := errs || 'Employee number appears more than once in the file'::text; end if;
    end if;

    -- pay and tax figures
    if nullif(btrim(r.ytd_gross), '') is not null or nullif(btrim(r.ytd_pf), '') is not null or nullif(btrim(r.ytd_esi), '') is not null
       or nullif(btrim(r.ytd_pt), '') is not null or nullif(btrim(r.ytd_tds), '') is not null
       or nullif(btrim(r.prev_employer_income), '') is not null or nullif(btrim(r.prev_employer_tds), '') is not null then
      pay_in := true;
      if not v_pay_ok then errs := errs || 'Only payroll or the HR Head can import pay and tax figures'::text; end if;
      a_g := coalesce(hr._ob_amt(r.ytd_gross), case when nullif(btrim(r.ytd_gross), '') is null then 0 end);
      a_pf := coalesce(hr._ob_amt(r.ytd_pf), case when nullif(btrim(r.ytd_pf), '') is null then 0 end);
      a_esi := coalesce(hr._ob_amt(r.ytd_esi), case when nullif(btrim(r.ytd_esi), '') is null then 0 end);
      a_pt := coalesce(hr._ob_amt(r.ytd_pt), case when nullif(btrim(r.ytd_pt), '') is null then 0 end);
      a_tds := coalesce(hr._ob_amt(r.ytd_tds), case when nullif(btrim(r.ytd_tds), '') is null then 0 end);
      a_pi := coalesce(hr._ob_amt(r.prev_employer_income), case when nullif(btrim(r.prev_employer_income), '') is null then 0 end);
      a_pt2 := coalesce(hr._ob_amt(r.prev_employer_tds), case when nullif(btrim(r.prev_employer_tds), '') is null then 0 end);
      if a_g is null then errs := errs || 'Year-to-date salary must be a number (rupees, up to 2 decimals)'::text; end if;
      if a_pf is null then errs := errs || 'Year-to-date PF must be a number'::text; end if;
      if a_esi is null then errs := errs || 'Year-to-date ESI must be a number'::text; end if;
      if a_pt is null then errs := errs || 'Year-to-date Professional Tax must be a number'::text; end if;
      if a_tds is null then errs := errs || 'Year-to-date TDS must be a number'::text; end if;
      if a_pi is null then errs := errs || 'Previous employer income must be a number'::text; end if;
      if a_pt2 is null then errs := errs || 'Previous employer TDS must be a number'::text; end if;
      if a_tds is not null and a_pt2 is not null and a_g is not null and a_pi is not null and a_tds + a_pt2 > a_g + a_pi then
        errs := errs || 'TDS is more than the income given'::text;
      end if;
      if e_id is not null and exists (select 1 from hr.stat_ledger l where l.org_id = p_org and l.employee_id = e_id and l.month >= fy and l.month < p_as_of) then
        errs := errs || ('Eternity has already run payroll for this person before ' || to_char(p_as_of, 'Mon YYYY') || '; the same months would be counted twice')::text;
      end if;
    end if;

    -- leave balances: every other key of the row's leave object is a leave type code
    if r.leave is not null and jsonb_typeof(r.leave) = 'object' then
      for k, v in select * from jsonb_each_text(r.leave) loop
        if nullif(btrim(v), '') is null then continue; end if;
        if not v_edit_ok then errs := errs || 'Only HR can import leave balances'::text; exit; end if;
        select t.id, t.code into lt from hr.leave_type t where t.org_id = p_org and t.active and lower(t.code) = lower(btrim(k));
        if lt.id is null then errs := errs || ('Leave type "' || left(k, 20) || '" is not set up')::text; continue; end if;
        d := case when btrim(replace(v, ',', '')) ~ '^\d{1,3}(\.\d{1,2})?$' then btrim(replace(v, ',', ''))::numeric end;
        if d is null or d > 366 then errs := errs || ('Leave balance for ' || lt.code || ' must be a number of days (0 to 366)')::text; continue; end if;
        if e_id is not null and not hr.leave_eligible(lt.id, e_id) then errs := errs || ('This employee is not eligible for ' || lt.code)::text; continue; end if;
        v_leave := v_leave || jsonb_build_object(lt.id::text, d);
      end loop;
    end if;

    if not pay_in and v_leave = '{}'::jsonb and cardinality(errs) = 0 then errs := errs || 'The row has no figures to import'::text; end if;

    rn := r."_row"; employee_id := e_id; has_pay := pay_in; ytd_gross := a_g; ytd_pf := a_pf; ytd_esi := a_esi; ytd_pt := a_pt; ytd_tds := a_tds;
    pe_income := a_pi; pe_tds := a_pt2; leave := v_leave;
    err := nullif(array_to_string(errs, '; '), '');
    return next;
  end loop;
end $$;

-- The first month paid in Eternity must be inside the current tax year (or the next month).
create or replace function hr._ob_asof(p_as_of date) returns date
language plpgsql stable set search_path = '' as $$
declare m date := date_trunc('month', p_as_of)::date; t date := hr.today(); fy date;
begin
  if p_as_of is null then raise exception 'Choose the first month Eternity will pay'; end if;
  fy := case when extract(month from t) >= 4 then make_date(extract(year from t)::int, 4, 1) else make_date(extract(year from t)::int - 1, 4, 1) end;
  if m < fy or m > (date_trunc('month', t) + interval '1 month')::date then
    raise exception 'The first month must fall between April of this tax year and next month';
  end if;
  return m;
end $$;

create or replace function hr._ob_allowed(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.can_edit_records(p_org) or hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false)
$$;

create or replace function hr.opening_check(p_org uuid, p_as_of date, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb; m date;
begin
  if not hr._ob_allowed(p_org) then raise exception 'Only HR or payroll can import opening balances'; end if;
  m := hr._ob_asof(p_as_of);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send up to 200 rows at a time'; end if;
  select jsonb_build_object('rows', count(*), 'ok', count(*) filter (where err is null),
    'errors', coalesce(jsonb_agg(jsonb_build_object('row', rn, 'message', err) order by rn) filter (where err is not null), '[]'::jsonb))
  into v from hr._ob_parse(p_org, m, p_rows);
  return v;
end $$;

create or replace function hr.opening_start(p_org uuid, p_file text, p_total int)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not hr._ob_allowed(p_org) then raise exception 'Only HR or payroll can import opening balances'; end if;
  insert into hr.import_job (org_id, file_name, total_rows)
  values (p_org, left('Opening balances: ' || coalesce(p_file, ''), 200), greatest(coalesce(p_total, 0), 0)) returning id into v_id;
  return v_id;
end $$;

-- Saves the good rows of one chunk. Returns {imported, failed, errors:[{row, message}]}.
create or replace function hr.opening_chunk(p_job bigint, p_as_of date, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  j hr.import_job; m date; fy date; r record; lt record; t hr.leave_type; yr int; cur numeric; delta numeric;
  v_in int := 0; v_total int := 0; v_errs jsonb := '[]'::jsonb; v_pay int := 0; v_lv int := 0; v_accrued boolean := false;
begin
  select * into j from hr.import_job where id = p_job for update;
  if not found or not hr._ob_allowed(j.org_id) then raise exception 'Only HR or payroll can import opening balances'; end if;
  if j.status = 'done' then raise exception 'This import has finished; start a new one'; end if;
  m := hr._ob_asof(p_as_of);
  fy := case when extract(month from m) >= 4 then make_date(extract(year from m)::int, 4, 1) else make_date(extract(year from m)::int - 1, 4, 1) end;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send up to 200 rows at a time'; end if;

  for r in select * from hr._ob_parse(j.org_id, m, p_rows) loop
    v_total := v_total + 1;
    if r.err is not null then
      v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', r.err));
      continue;
    end if;
    if r.has_pay then
      perform set_config('hr.quiet', 'on', true);
      insert into hr.opening_balance (org_id, employee_id, fy_start, as_of, ytd_gross, ytd_pf, ytd_esi, ytd_pt, ytd_tds, prev_employer_income, prev_employer_tds, job_id)
      values (j.org_id, r.employee_id, fy, m, r.ytd_gross, r.ytd_pf, r.ytd_esi, r.ytd_pt, r.ytd_tds, r.pe_income, r.pe_tds, p_job)
      on conflict (org_id, employee_id, fy_start) do update set
        as_of = excluded.as_of, ytd_gross = excluded.ytd_gross, ytd_pf = excluded.ytd_pf, ytd_esi = excluded.ytd_esi, ytd_pt = excluded.ytd_pt,
        ytd_tds = excluded.ytd_tds, prev_employer_income = excluded.prev_employer_income, prev_employer_tds = excluded.prev_employer_tds,
        job_id = excluded.job_id, created_by = auth.uid(), updated_at = now();
      -- the two columns the TDS projection and the settlement already read; replaced, never added to
      insert into hr.tax_declaration (org_id, employee_id, fy_start, prev_income, prev_tds)
      values (j.org_id, r.employee_id, fy, r.ytd_gross + r.pe_income, r.ytd_tds + r.pe_tds)
      on conflict (org_id, employee_id, fy_start) do update set
        prev_income = excluded.prev_income, prev_tds = excluded.prev_tds, updated_at = now();
      perform set_config('hr.quiet', 'off', true);
      v_pay := v_pay + 1;
    end if;
    if r.leave <> '{}'::jsonb then
      if not v_accrued then
        perform hr.run_accrual(j.org_id, hr.today());       -- bring monthly and per-days accrual up to date first
        v_accrued := true;
      end if;
      for lt in select key::bigint as id, value::numeric as days from jsonb_each_text(r.leave) loop
        select * into t from hr.leave_type where id = lt.id and org_id = j.org_id;
        yr := hr.leave_year(t.cycle_start_month, hr.today());
        if t.accrual = 'yearly' and t.annual_quota > 0 then      -- what hr.allocate_year would post, so it is never posted twice
          insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
          values (j.org_id, r.employee_id, t.id, yr, t.annual_quota, 'allocation', 'Yearly allocation', auth.uid()) on conflict do nothing;
        end if;
        select coalesce(sum(l.days), 0) into cur from hr.leave_ledger l where l.employee_id = r.employee_id and l.leave_type_id = t.id and l.year = yr;
        delta := lt.days - cur;
        if delta <> 0 then
          insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
          values (j.org_id, r.employee_id, t.id, yr, delta, 'opening', 'Opening balance from the earlier system, as on ' || to_char(hr.today(), 'DD Mon YYYY'), auth.uid());
        end if;
      end loop;
      v_lv := v_lv + 1;
    end if;
    v_in := v_in + 1;
  end loop;

  update hr.import_job set imported = imported + v_in, failed = failed + (v_total - v_in),
         errors = (errors || v_errs),
         status = case when imported + v_in + failed + (v_total - v_in) >= total_rows then 'done' else status end,
         finished_at = case when imported + v_in + failed + (v_total - v_in) >= total_rows then now() else finished_at end
   where id = p_job;
  if v_in > 0 then
    perform hr.log_event(j.org_id, 'change', 'imported', 'opening_balance', p_job::text, 'Opening balances from file', null,
                         jsonb_build_object('pay_rows', v_pay, 'leave_rows', v_lv, 'first_month', m));
  end if;
  return jsonb_build_object('imported', v_in, 'failed', v_total - v_in, 'errors', v_errs);
end $$;

-- The leave type codes a file may use (for the template and the column mapping).
create or replace function hr.opening_leave_types(p_org uuid)
returns table (code text, name text)
language sql stable security definer set search_path = '' as $$
  select t.code, t.name from hr.leave_type t where t.org_id = p_org and t.active and hr._ob_allowed(p_org) order by t.name
$$;

-- ============================================================ 3. CampusTwin history: archive tables
-- Read-only history. No foreign key or view into the public schema; the copy is one-way and one-off.
create table if not exists hr.legacy_salary (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  employee_id      bigint,
  source_staff_id  bigint not null,
  staff_code       text,
  staff_name       text,
  basic            numeric(12,2) not null default 0,
  hra              numeric(12,2) not null default 0,
  da               numeric(12,2) not null default 0,
  other_allowance  numeric(12,2) not null default 0,
  pf_deduction     numeric(12,2) not null default 0,
  tax_deduction    numeric(12,2) not null default 0,
  other_deduction  numeric(12,2) not null default 0,
  bank_name        text,
  account_last4    text,
  effective_from   date,
  migrated_at      timestamptz not null default now(),
  unique (org_id, source_staff_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete set null (employee_id)
);

create table if not exists hr.legacy_payslip (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  employee_id        bigint,
  source_payslip_id  bigint not null,
  source_staff_id    bigint not null,
  staff_code         text,
  staff_name         text,
  month              date not null,
  working_days       numeric(5,1) not null default 0,
  unpaid_leave_days  numeric(5,1) not null default 0,
  basic              numeric(12,2) not null default 0,
  hra                numeric(12,2) not null default 0,
  da                 numeric(12,2) not null default 0,
  other_allowance    numeric(12,2) not null default 0,
  gross              numeric(12,2) not null default 0,
  pf_deduction       numeric(12,2) not null default 0,
  tax_deduction      numeric(12,2) not null default 0,
  other_deduction    numeric(12,2) not null default 0,
  lwp_deduction      numeric(12,2) not null default 0,
  net                numeric(12,2) not null default 0,
  migrated_at        timestamptz not null default now(),
  unique (org_id, source_payslip_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete set null (employee_id)
);
create index if not exists legacy_payslip_month on hr.legacy_payslip (org_id, month desc);
create index if not exists legacy_payslip_emp on hr.legacy_payslip (employee_id) where employee_id is not null;

create table if not exists hr.legacy_migration (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  school_id  bigint not null,
  by_label   text,
  report     jsonb not null,
  created_at timestamptz not null default now()
);

-- Read-only: nobody edits or deletes archive rows (a cascade from the employee or organisation still works).
create or replace function hr.legacy_readonly() returns trigger
language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return case when tg_op = 'DELETE' then old else new end; end if;
  raise exception 'The archive of earlier payslips cannot be changed';
end $$;
drop trigger if exists legacy_readonly on hr.legacy_salary;
create trigger legacy_readonly before update or delete on hr.legacy_salary for each row execute function hr.legacy_readonly();
drop trigger if exists legacy_readonly on hr.legacy_payslip;
create trigger legacy_readonly before update or delete on hr.legacy_payslip for each row execute function hr.legacy_readonly();

alter table hr.legacy_salary enable row level security;
alter table hr.legacy_payslip enable row level security;
alter table hr.legacy_migration enable row level security;
drop policy if exists legacy_salary_read on hr.legacy_salary;
create policy legacy_salary_read on hr.legacy_salary for select to authenticated using (hr.can_see_pay(org_id, employee_id));
drop policy if exists legacy_payslip_read on hr.legacy_payslip;
create policy legacy_payslip_read on hr.legacy_payslip for select to authenticated using (hr.can_see_pay(org_id, employee_id));
revoke all on hr.legacy_salary, hr.legacy_payslip, hr.legacy_migration from anon, authenticated;
grant select on hr.legacy_salary, hr.legacy_payslip to authenticated;
grant select, insert on hr.legacy_salary, hr.legacy_payslip, hr.legacy_migration to service_role;

-- Customers: the archive, read through pay_access (logged), for payroll people and the person themselves.
create or replace function hr.legacy_payslips(p_org uuid, p_month date default null, p_employee bigint default null)
returns table (id bigint, employee_id bigint, staff_code text, staff_name text, month date, gross numeric, pf_deduction numeric,
               tax_deduction numeric, other_deduction numeric, lwp_deduction numeric, net numeric, working_days numeric, unpaid_leave_days numeric)
language plpgsql security definer set search_path = '' as $$
begin
  if p_employee is not null then
    if not hr.pay_access(p_org, p_employee, 'earlier payslips') then return; end if;
  elsif not (coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts'), false)) then
    return;
  else
    perform hr.log_event(p_org, 'salary_view', 'viewed', 'earlier payslips', null, 'Earlier payslips (archive)');
  end if;
  return query
    select s.id, s.employee_id, s.staff_code, s.staff_name, s.month, s.gross, s.pf_deduction, s.tax_deduction, s.other_deduction,
           s.lwp_deduction, s.net, s.working_days, s.unpaid_leave_days
    from hr.legacy_payslip s
    where s.org_id = p_org and (p_month is null or s.month = date_trunc('month', p_month)::date)
      and (p_employee is null or s.employee_id = p_employee)
    order by s.month desc, s.staff_name, s.id
    limit 1000;
end $$;

-- ============================================================ 4. CampusTwin move (service role only)
-- Schools that can be moved: they have an organisation with a live HR subscription.
create or replace function hr.console_migration_candidates()
returns table (school_id bigint, school_name text, org_id uuid, staff integer, payslips integer, last_moved timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then raise exception 'Service use only'; end if;
  return query
    select s.id, s.name::text, s.org_id,
           (select count(*)::int from public.staff st where st.school_id = s.id),
           (select count(*)::int from public.payslip p join public.staff st on st.id = p.staff_id where st.school_id = s.id),
           (select max(m.created_at) from hr.legacy_migration m where m.school_id = s.id)
    from public.school s
    where s.org_id is not null and (hr._sub(s.org_id)).id is not null
    order by s.name;
end $$;

-- Copies one school's staff, salary structures and payslips into its HR organisation.
--   p_apply false: report only (nothing is written).   p_apply true: copy and report.
-- Staff are matched to existing employees by lower-cased email. A person with no match is added as an
-- employee (employee number from CampusTwin, or CT-<id>). A person whose number is already used by a
-- different employee is left out and listed. Every payslip is archived whether or not its person was
-- added, so the history is complete; the report compares counts and net totals with the source.
create or replace function hr.console_migrate_campustwin(p_school bigint, p_apply boolean default false, p_by text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_name text; rep jsonb; v_created int := 0; v_sal int := 0; v_pay int := 0;
  src_n int; src_net numeric; arc_n int; arc_net numeric; sal_src int; sal_arc int; skipped jsonb; v_matched int; v_new int; v_staff int;
begin
  if auth.uid() is not null then raise exception 'Service use only'; end if;
  select s.org_id, s.name into v_org, v_name from public.school s where s.id = p_school;
  if v_org is null then raise exception 'That school has no organisation'; end if;
  if (hr._sub(v_org)).id is null then raise exception 'That school has no Eternity HR organisation'; end if;

  drop table if exists pg_temp.ct_map;
  create temp table ct_map on commit drop as
  with s as (
    select st.id as staff_id, left(btrim(st.full_name), 150) as name,
           case when st.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then lower(btrim(st.email)) end as email,
           left(coalesce(nullif(btrim(st.employee_code), ''), 'CT-' || st.id), 30) as code,
           left(st.phone, 20) as phone, case when st.gender in ('male', 'female', 'other') then st.gender end as gender,
           st.joined_on, st.left_on
    from public.staff st where st.school_id = p_school),
  d as (select s.*, row_number() over (partition by s.email order by s.staff_id) as email_rank from s)
  select d.*,
         (select e.id from hr.employee e where e.org_id = v_org and d.email is not null and lower(e.email) = d.email limit 1) as match_id,
         null::bigint as emp_id,
         case
           when d.email is not null and d.email_rank > 1 then 'Another staff record has the same email'
           when nullif(d.name, '') is null then 'No name'
           when exists (select 1 from hr.employee e where e.org_id = v_org and e.code = d.code
                        and (d.email is null or e.email is null or lower(e.email) <> d.email)) then 'Employee number ' || d.code || ' is used by a different employee'
         end as skip_reason
  from d;
  update pg_temp.ct_map set emp_id = match_id where match_id is not null;
  -- a matched person is never "skipped" (the match wins), except the second record with the same email
  update pg_temp.ct_map set skip_reason = null where match_id is not null and skip_reason not like 'Another staff record%';

  select count(*) into v_staff from pg_temp.ct_map;
  select count(*) into v_matched from pg_temp.ct_map where match_id is not null and skip_reason is null;
  select count(*) into v_new from pg_temp.ct_map where match_id is null and skip_reason is null;
  select coalesce(jsonb_agg(jsonb_build_object('staff_id', staff_id, 'name', name, 'reason', skip_reason) order by staff_id), '[]'::jsonb)
    into skipped from pg_temp.ct_map where skip_reason is not null;

  if p_apply then
    with ins as (
      insert into hr.employee (org_id, code, full_name, email, phone, gender, date_of_joining, date_of_leaving, status)
      select v_org, m.code, m.name, m.email, m.phone, m.gender, m.joined_on,
             case when m.left_on is not null then greatest(m.left_on, coalesce(m.joined_on, m.left_on)) end,
             case when m.left_on is not null then 'left' else 'active' end
      from pg_temp.ct_map m where m.match_id is null and m.skip_reason is null
      returning id, code)
    update pg_temp.ct_map m set emp_id = ins.id from ins where ins.code = m.code and m.match_id is null;
    get diagnostics v_created = row_count;

    insert into hr.legacy_salary (org_id, employee_id, source_staff_id, staff_code, staff_name, basic, hra, da, other_allowance,
                                  pf_deduction, tax_deduction, other_deduction, bank_name, account_last4, effective_from)
    select v_org, m.emp_id, ss.staff_id, m.code, m.name, ss.basic, ss.hra, ss.da, ss.other_allowance, ss.pf_deduction,
           ss.tax_deduction, ss.other_deduction, ss.bank_name, ss.account_last4, ss.effective_from
    from public.staff_salary ss join pg_temp.ct_map m on m.staff_id = ss.staff_id
    on conflict (org_id, source_staff_id) do nothing;
    get diagnostics v_sal = row_count;

    insert into hr.legacy_payslip (org_id, employee_id, source_payslip_id, source_staff_id, staff_code, staff_name, month, working_days,
                                   unpaid_leave_days, basic, hra, da, other_allowance, gross, pf_deduction, tax_deduction, other_deduction,
                                   lwp_deduction, net)
    select v_org, m.emp_id, p.id, p.staff_id, m.code, m.name, p.month, p.working_days, p.unpaid_leave_days, p.basic, p.hra, p.da,
           p.other_allowance, p.gross, p.pf_deduction, p.tax_deduction, p.other_deduction, p.lwp_deduction, p.net
    from public.payslip p join pg_temp.ct_map m on m.staff_id = p.staff_id
    on conflict (org_id, source_payslip_id) do nothing;
    get diagnostics v_pay = row_count;
  end if;

  select count(*), coalesce(sum(p.net), 0) into src_n, src_net from public.payslip p join pg_temp.ct_map m on m.staff_id = p.staff_id;
  select count(*), coalesce(sum(a.net), 0) into arc_n, arc_net from hr.legacy_payslip a
    where a.org_id = v_org and a.source_staff_id in (select staff_id from pg_temp.ct_map);
  select count(*) into sal_src from public.staff_salary ss join pg_temp.ct_map m on m.staff_id = ss.staff_id;
  select count(*) into sal_arc from hr.legacy_salary a where a.org_id = v_org and a.source_staff_id in (select staff_id from pg_temp.ct_map);

  rep := jsonb_build_object(
    'school', v_name, 'applied', p_apply,
    'staff', jsonb_build_object('total', v_staff, 'matched_by_email', v_matched, 'to_add', v_new, 'added_now', v_created, 'left_out', skipped),
    'salary_structures', jsonb_build_object('in_campustwin', sal_src, 'archived', sal_arc, 'copied_now', v_sal),
    'payslips', jsonb_build_object('in_campustwin', src_n, 'net_in_campustwin', src_net, 'archived', arc_n, 'net_archived', arc_net,
                                   'copied_now', v_pay, 'complete', src_n = arc_n and src_net = arc_net));
  if p_apply then
    insert into hr.legacy_migration (org_id, school_id, by_label, report) values (v_org, p_school, left(p_by, 200), rep);
    perform hr.log_event(v_org, 'change', 'imported', 'campustwin_history', p_school::text,
                         'CampusTwin history copied by ' || coalesce(nullif(p_by, ''), 'Eternity staff'), null,
                         jsonb_build_object('employees_added', v_created, 'payslips', v_pay));
  end if;
  return rep;
end $$;

-- ============================================================ 5. launch: plans, status
-- Plans and prices for the public page. Service use only (the landing page reads it on the server).
create or replace function hr.public_plans() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name, 'price_paise', p.price_paise, 'period', p.period,
                                               'free_employees', coalesce((p.features ->> 'free_employees')::int, 0),
                                               'modules', coalesce(p.features -> 'modules', '[]'::jsonb)) order by p.price_paise), '[]'::jsonb)
  from core.plan p where p.product_code = 'hr' and p.active
$$;

-- Health of the system for Eternity staff: database, counts, queues and the last run of each nightly job.
create or replace function hr.console_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_jobs jsonb := '[]'::jsonb; v_cron boolean := true;
begin
  perform hr._operator();
  begin
    select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active,
             'last_status', d.status, 'last_start', d.start_time, 'last_end', d.end_time, 'last_message', left(d.return_message, 200))
             order by j.jobname), '[]'::jsonb)
      into v_jobs
      from cron.job j
      left join lateral (select x.status, x.start_time, x.end_time, x.return_message from cron.job_run_details x
                         where x.jobid = j.jobid order by x.start_time desc limit 1) d on true
     where j.jobname like 'hr-%';
  exception when others then v_cron := false;
  end;
  return jsonb_build_object(
    'now', now(), 'database', true, 'cron_readable', v_cron, 'jobs', v_jobs,
    'organisations', (select count(*) from core.subscription s where s.product_code = 'hr' and s.status in ('trial', 'active', 'past_due', 'paused')),
    'employees', (select count(*) from hr.employee),
    'files_waiting_to_be_removed', (select count(*) from hr.storage_purge),
    'open_invoices', (select count(*) from hr.invoice i where i.status = 'open'));
end $$;

-- ============================================================ 6. grants
revoke all on function hr._ob_amt(text), hr._ob_parse(uuid, date, jsonb), hr._ob_asof(date), hr._ob_allowed(uuid), hr.legacy_readonly() from public, anon, authenticated;
revoke all on function hr.opening_check(uuid, date, jsonb), hr.opening_start(uuid, text, int), hr.opening_chunk(bigint, date, jsonb),
  hr.opening_leave_types(uuid), hr.legacy_payslips(uuid, date, bigint), hr.console_status() from public, anon;
grant execute on function hr.opening_check(uuid, date, jsonb), hr.opening_start(uuid, text, int), hr.opening_chunk(bigint, date, jsonb),
  hr.opening_leave_types(uuid), hr.legacy_payslips(uuid, date, bigint), hr.console_status() to authenticated, service_role;
revoke all on function hr.console_migrate_campustwin(bigint, boolean, text), hr.console_migration_candidates(), hr.public_plans() from public, anon, authenticated;
grant execute on function hr.console_migrate_campustwin(bigint, boolean, text), hr.console_migration_candidates(), hr.public_plans() to service_role;
revoke all on function hr.leave_balances(uuid, bigint, date) from public, anon;
grant execute on function hr.leave_balances(uuid, bigint, date) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
