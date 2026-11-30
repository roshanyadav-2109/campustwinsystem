-- Eternity HR phase 3: payroll core.
--
--   * salary components, structures (templates), employee pay with effective dates,
--     per-person overrides, one-time pay, holds, loss-of-pay overrides
--   * aided pay matrix (levels and cells), DA table with effective dates; DA and
--     pay-matrix changes with an earlier date become arrears automatically
--   * the monthly run: draft, calculated, submitted, approved (by a DIFFERENT
--     person), paid, reversed. Calculation is set-based, in the database.
--   * payslips (frozen once approved), register, bank files, comparison with the
--     previous month, pre-run checks, the payroll role's statutory-details screen
--
-- Statutory deductions (PF, ESI, PT, TDS and so on) come from
-- hr.statutory_for_run(org, month, employee, lines) which phase 4 builds. If it
-- does not exist yet a stub returning nothing is created here.
--
-- No signed-in user can read or write an individual's pay directly: every table
-- with individual pay has row security on and NO grants. Everything goes through
-- the functions below, which check the role and write the access log.
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 1. role helpers
-- Payroll, HR Head and Accounts read pay; payroll and HR Head prepare it.
create or replace function hr._pay_view(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts'), false)
$$;
create or replace function hr._pay_manage(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false)
$$;

-- ============================================================ 2. settings
create table if not exists hr.payroll_setting (
  org_id              uuid primary key references core.organisation(id) on delete cascade,
  days_basis          text not null default 'calendar' check (days_basis in ('calendar', '30')),
  attendance_mode     text not null default 'attendance' check (attendance_mode in ('attendance', 'leave_only')),
  wage_floor_percent  numeric(5,2) not null default 50 check (wage_floor_percent between 0 and 100),
  encash_divisor      integer not null default 30 check (encash_divisor between 20 and 31),
  arrears_months      integer not null default 12 check (arrears_months between 0 and 36),
  debit_bank          text check (debit_bank is null or char_length(debit_bank) <= 100),
  debit_account       text check (debit_account is null or char_length(debit_account) <= 30),
  payslip_note        text check (payslip_note is null or char_length(payslip_note) <= 300),
  updated_at          timestamptz not null default now()
);

-- ============================================================ 3. components and structures
create table if not exists hr.pay_component (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  code       text not null check (code ~ '^[A-Z][A-Z0-9_]{0,19}$'),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  kind       text not null check (kind in ('earning', 'deduction')),
  role       text check (role in ('basic', 'da', 'retaining')),
  taxable    boolean not null default true,
  pf_wage    boolean not null default false,
  esi_wage   boolean not null default false,
  code_wage  boolean not null default false,
  prorate    boolean not null default true,
  active     boolean not null default true,
  sort       integer not null default 100,
  system     boolean not null default false,
  created_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id),
  check (role is null or kind = 'earning')
);

create table if not exists hr.pay_structure (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (description is null or char_length(description) <= 300),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);

-- calc: fixed (value = rupees; the amount can be overridden per person),
-- percent (value = percent of percent_of: basic, basic_da or gross),
-- balance (gross minus the other earnings), matrix (basic from the pay matrix),
-- da (dearness allowance from the DA table, percent of basic).
create table if not exists hr.structure_line (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  structure_id bigint not null,
  component_id bigint not null,
  calc         text not null check (calc in ('fixed', 'percent', 'balance', 'matrix', 'da')),
  percent_of   text check (percent_of in ('basic', 'basic_da', 'gross')),
  value        numeric(12,2) not null default 0 check (value >= 0),
  sort         integer not null default 100,
  unique (structure_id, component_id),
  foreign key (org_id, structure_id) references hr.pay_structure (org_id, id) on delete cascade,
  foreign key (org_id, component_id) references hr.pay_component (org_id, id),
  check ((calc = 'percent') = (percent_of is not null))
);

-- ============================================================ 4. aided pay matrix and DA
create table if not exists hr.pay_scale (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);

-- One row per level and cell from a date; a new pay commission adds rows with a
-- new effective date. Rows are never edited, so arrears can be found.
create table if not exists hr.pay_matrix (
  org_id         uuid not null,
  scale_id       bigint not null,
  basic_level    integer not null check (basic_level between 1 and 40),
  basic_cell     integer not null check (basic_cell between 1 and 60),
  effective_from date not null,
  amount         numeric(12,2) not null check (amount > 0),
  created_at     timestamptz not null default clock_timestamp(),
  primary key (scale_id, basic_level, basic_cell, effective_from),
  foreign key (org_id, scale_id) references hr.pay_scale (org_id, id) on delete cascade
);

create table if not exists hr.da_rate (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  scale_id       bigint not null,
  effective_from date not null,
  percent        numeric(6,2) not null check (percent between 0 and 500),
  note           text check (note is null or char_length(note) <= 200),
  created_at     timestamptz not null default clock_timestamp(),
  unique (scale_id, effective_from),
  foreign key (org_id, scale_id) references hr.pay_scale (org_id, id) on delete cascade
);

-- ============================================================ 5. pay of one person, dated
create table if not exists hr.employee_pay (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  employee_id    bigint not null,
  effective_from date not null,
  structure_id   bigint not null,
  monthly_gross  numeric(12,2) check (monthly_gross is null or monthly_gross >= 0),
  ctc_annual     numeric(14,2) check (ctc_annual is null or ctc_annual >= 0),
  scale_id       bigint,
  basic_level    integer,
  basic_cell     integer,
  note           text check (note is null or char_length(note) <= 300),
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default clock_timestamp(),
  unique (employee_id, effective_from),
  unique (org_id, id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, structure_id) references hr.pay_structure (org_id, id),
  foreign key (org_id, scale_id) references hr.pay_scale (org_id, id)
);
create index if not exists employee_pay_org_emp on hr.employee_pay (org_id, employee_id, effective_from);

-- A person's own amount for one component: replaces the structure's amount, or
-- adds a component the structure does not have (a personal allowance, an advance recovery).
create table if not exists hr.employee_pay_line (
  org_id       uuid not null,
  pay_id       bigint not null,
  component_id bigint not null,
  amount       numeric(12,2) not null check (amount >= 0),
  note         text check (note is null or char_length(note) <= 200),
  primary key (pay_id, component_id),
  foreign key (org_id, pay_id) references hr.employee_pay (org_id, id) on delete cascade,
  foreign key (org_id, component_id) references hr.pay_component (org_id, id)
);

-- Bonus, extra lecture or substitution pay, guest lecture count x rate.
create table if not exists hr.one_time_pay (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  employee_id  bigint not null,
  month        date not null check (month = date_trunc('month', month)::date),
  component_id bigint not null,
  qty          numeric(10,2) not null default 1 check (qty > 0),
  unit_amount  numeric(12,2) not null check (unit_amount >= 0),
  amount       numeric(12,2) generated always as (round(qty * unit_amount)) stored,
  note         text check (note is null or char_length(note) <= 200),
  run_id       bigint,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, component_id) references hr.pay_component (org_id, id)
);
create index if not exists one_time_pay_org_month on hr.one_time_pay (org_id, month);

create table if not exists hr.salary_hold (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  employee_id  bigint not null,
  from_month   date not null check (from_month = date_trunc('month', from_month)::date),
  reason       text not null check (char_length(btrim(reason)) between 1 and 300),
  held_by      uuid default auth.uid(),
  held_at      timestamptz not null default now(),
  released_on  date,
  released_by  uuid,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists salary_hold_open on hr.salary_hold (org_id, employee_id) where released_on is null;

-- Loss-of-pay days set by hand for one person and month (replaces the attendance figure).
create table if not exists hr.lop_override (
  org_id      uuid not null,
  employee_id bigint not null,
  month       date not null check (month = date_trunc('month', month)::date),
  lop_days    numeric(5,2) not null check (lop_days >= 0 and lop_days <= 31),
  reason      text not null check (char_length(btrim(reason)) between 1 and 300),
  set_by      uuid default auth.uid(),
  primary key (employee_id, month),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);

-- ============================================================ 6. runs, payslips
create table if not exists hr.payroll_run (
  id                   bigint generated always as identity primary key,
  org_id               uuid not null references core.organisation(id) on delete cascade,
  month                date not null check (month = date_trunc('month', month)::date),
  location_ids         bigint[],
  status               text not null default 'draft' check (status in ('draft', 'calculated', 'submitted', 'approved', 'paid', 'reversed')),
  note                 text check (note is null or char_length(note) <= 300),
  prepared_by          uuid default auth.uid(),
  calculated_by        uuid,
  calculated_at        timestamptz,
  submitted_by         uuid,
  submitted_at         timestamptz,
  approved_by          uuid,
  approved_at          timestamptz,
  paid_by              uuid,
  paid_at              timestamptz,
  payment_ref          text check (payment_ref is null or char_length(payment_ref) <= 100),
  reversed_by          uuid,
  reversed_at          timestamptz,
  reverse_reason       text,
  employee_count       integer not null default 0,
  total_gross          numeric(16,2) not null default 0,
  total_deduction      numeric(16,2) not null default 0,
  total_net            numeric(16,2) not null default 0,
  employer_cost_amount numeric(16,2) not null default 0,
  created_at           timestamptz not null default now(),
  unique (org_id, id),
  -- Two people: whoever approves did not prepare, calculate or submit the run.
  check (approved_by is null or (approved_by is distinct from prepared_by and approved_by is distinct from calculated_by
                                 and approved_by is distinct from submitted_by))
);
create index if not exists payroll_run_org_month on hr.payroll_run (org_id, month);

create table if not exists hr.payslip (
  id                   bigint generated always as identity primary key,
  org_id               uuid not null,
  run_id               bigint not null,
  employee_id          bigint not null,
  month                date not null,
  snapshot             jsonb not null default '{}'::jsonb,
  days_in_month        integer not null,
  employed_days        integer not null,
  lop_days             numeric(5,2) not null default 0,
  unpaid_days          numeric(5,2) not null default 0,
  basis_days           integer not null,
  paid_days            numeric(5,2) not null,
  gross_pay            numeric(14,2) not null default 0,
  total_deduction      numeric(14,2) not null default 0,
  net_pay              numeric(14,2) not null default 0,
  employer_cost_amount numeric(14,2) not null default 0,
  code_wage_amount     numeric(14,2) not null default 0,
  wage_floor_applied   boolean not null default false,
  notes                jsonb not null default '[]'::jsonb,
  pay_ids              bigint[] not null default '{}',
  created_at           timestamptz not null default now(),
  unique (run_id, employee_id),
  unique (org_id, id),
  foreign key (org_id, run_id) references hr.payroll_run (org_id, id) on delete cascade,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) deferrable initially deferred
);
create index if not exists payslip_org_emp on hr.payslip (org_id, employee_id, month);

create table if not exists hr.payslip_line (
  id            bigint generated always as identity primary key,
  org_id        uuid not null,
  payslip_id    bigint not null,
  component_id  bigint,
  code          text not null,
  label         text not null,
  kind          text not null check (kind in ('earning', 'deduction', 'employer')),
  amount        numeric(14,2) not null,
  arrears_month date,
  source        text not null default 'pay' check (source in ('pay', 'one_time', 'encashment', 'arrears', 'statutory')),
  sort          integer not null default 100,
  foreign key (org_id, payslip_id) references hr.payslip (org_id, id) on delete cascade
);
create index if not exists payslip_line_slip on hr.payslip_line (payslip_id);
create index if not exists payslip_line_comp on hr.payslip_line (component_id) where component_id is not null;

-- Leave encashment and one-time pay picked up by a run (so they are paid once).
create table if not exists hr.encashment_paid (
  ledger_id bigint primary key,
  org_id    uuid not null,
  run_id    bigint not null,
  foreign key (org_id, run_id) references hr.payroll_run (org_id, id) on delete cascade
);

-- ============================================================ 7. guards (triggers)
-- Payslips and their lines can change only while their run is a draft or just
-- calculated, and only inside the calculation function.
create or replace function hr.payslip_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_run bigint; v_status text;
begin
  if current_setting('hr.payroll_calc', true) = 'on' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_table_name = 'payslip' then
    v_run := case when tg_op = 'DELETE' then old.run_id else new.run_id end;
  else
    select s.run_id into v_run from hr.payslip s where s.id = case when tg_op = 'DELETE' then old.payslip_id else new.payslip_id end;
  end if;
  select r.status into v_status from hr.payroll_run r where r.id = v_run;
  if v_status is null then return case when tg_op = 'DELETE' then old else new end; end if;   -- the run itself is being deleted
  raise exception 'Payslips can only be changed by calculating the run again (run is %)', v_status;
end $$;
drop trigger if exists payslip_lock on hr.payslip;
create trigger payslip_lock before insert or update or delete on hr.payslip for each row execute function hr.payslip_lock();
drop trigger if exists payslip_line_lock on hr.payslip_line;
create trigger payslip_line_lock before insert or update or delete on hr.payslip_line for each row execute function hr.payslip_lock();

-- A run that is approved or paid cannot be edited, only reversed.
create or replace function hr.payroll_run_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c record;
begin
  if pg_trigger_depth() > 1 then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if old.status not in ('draft', 'calculated') then raise exception 'A % run cannot be deleted. Reverse it instead.', old.status; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if old.status in ('approved', 'paid') and new.status not in ('approved', 'paid', 'reversed') then
      raise exception 'An approved run cannot be edited. Reverse it instead.';
    end if;
    if old.status = 'reversed' and new.status <> 'reversed' then raise exception 'A reversed run stays reversed'; end if;
    if old.status in ('approved', 'paid') and (new.month is distinct from old.month or new.location_ids is distinct from old.location_ids
        or new.total_net is distinct from old.total_net or new.total_gross is distinct from old.total_gross) then
      raise exception 'An approved run cannot be edited. Reverse it instead.';
    end if;
  end if;
  -- one live run per month and place: scopes may not overlap
  if new.status <> 'reversed' then
    for c in select r.id from hr.payroll_run r
             where r.org_id = new.org_id and r.month = new.month and r.status <> 'reversed' and r.id is distinct from new.id
               and (r.location_ids is null or new.location_ids is null or r.location_ids && new.location_ids) loop
      raise exception 'There is already a payroll run for this month and place';
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists payroll_run_guard on hr.payroll_run;
create trigger payroll_run_guard before insert or update or delete on hr.payroll_run for each row execute function hr.payroll_run_guard();

-- Structures that people are paid by are not edited: add a new one and assign it
-- with a date (the history and arrears then work).
create or replace function hr.structure_line_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_s bigint := case when tg_op = 'DELETE' then old.structure_id else new.structure_id end;
begin
  if exists (select 1 from hr.employee_pay ep where ep.structure_id = v_s) then
    raise exception 'This structure is already used by employees. Copy it, change the copy, and assign the copy from a date.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists structure_line_guard on hr.structure_line;
create trigger structure_line_guard before insert or update or delete on hr.structure_line for each row execute function hr.structure_line_guard();

-- Once a component appears on a payslip, its meaning (earning or deduction, wage flags) is fixed.
create or replace function hr.component_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.kind, new.role, new.taxable, new.pf_wage, new.esi_wage, new.code_wage, new.prorate)
     is distinct from (old.kind, old.role, old.taxable, old.pf_wage, old.esi_wage, old.code_wage, old.prorate)
     and exists (select 1 from hr.payslip_line l where l.component_id = old.id) then
    raise exception 'This component is already on payslips. Add a new component instead of changing its type or wage flags.';
  end if;
  return new;
end $$;
drop trigger if exists component_guard on hr.pay_component;
create trigger component_guard before update on hr.pay_component for each row execute function hr.component_guard();

-- DA rates and matrix rows are history: never edited (changes are new rows with a date).
create or replace function hr.history_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'UPDATE' then raise exception 'Add a new row with its own date instead of changing this one'; end if;
  if exists (select 1 from hr.payroll_run r where r.org_id = old.org_id and r.status in ('approved', 'paid')
             and r.month >= date_trunc('month', old.effective_from)::date) then
    raise exception 'Payroll has already been approved for this period, so this row stays';
  end if;
  return old;
end $$;
drop trigger if exists history_guard on hr.da_rate;
create trigger history_guard before update or delete on hr.da_rate for each row execute function hr.history_guard();
drop trigger if exists history_guard on hr.pay_matrix;
create trigger history_guard before update or delete on hr.pay_matrix for each row execute function hr.history_guard();

-- employee_pay rows are history too; only the functions replace an unused one.
create or replace function hr.employee_pay_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'UPDATE' then raise exception 'Pay is never edited in place. Add a revision with a date.'; end if;
  if coalesce(current_setting('hr.pay_edit', true), '') <> 'on' and tg_op = 'DELETE' then
    raise exception 'Pay revisions are kept for the record';
  end if;
  if exists (select 1 from hr.payslip p where p.org_id = old.org_id and p.employee_id = old.employee_id and old.id = any (p.pay_ids)) then
    raise exception 'This pay revision has been used on a payslip, so it stays';
  end if;
  return old;
end $$;
drop trigger if exists employee_pay_guard on hr.employee_pay;
create trigger employee_pay_guard before update or delete on hr.employee_pay for each row execute function hr.employee_pay_guard();

-- Write guard (read-only accounts) and audit on the small tables; not on payslips
-- (written in bulk by the run, which checks once and logs one event).
do $a$
declare t text;
begin
  foreach t in array array['payroll_setting', 'pay_component', 'pay_structure', 'structure_line', 'pay_scale', 'pay_matrix', 'da_rate',
                           'employee_pay', 'employee_pay_line', 'one_time_pay', 'salary_hold', 'lop_override', 'payroll_run'] loop
    perform hr.attach_write_guard(format('hr.%I', t)::regclass);
    perform hr.attach_audit(format('hr.%I', t)::regclass);
  end loop;
end $a$;

-- ============================================================ 8. row security
alter table hr.payroll_setting  enable row level security;
alter table hr.pay_component    enable row level security;
alter table hr.pay_structure    enable row level security;
alter table hr.structure_line   enable row level security;
alter table hr.pay_scale        enable row level security;
alter table hr.pay_matrix       enable row level security;
alter table hr.da_rate          enable row level security;
alter table hr.employee_pay     enable row level security;
alter table hr.employee_pay_line enable row level security;
alter table hr.one_time_pay     enable row level security;
alter table hr.salary_hold      enable row level security;
alter table hr.lop_override     enable row level security;
alter table hr.payroll_run      enable row level security;
alter table hr.payslip          enable row level security;
alter table hr.payslip_line     enable row level security;
alter table hr.encashment_paid  enable row level security;

-- Organisation-wide setup (no individual's pay): readable by payroll, HR Head, Accounts.
do $p$
declare t text;
begin
  foreach t in array array['payroll_setting', 'pay_component', 'pay_structure', 'structure_line', 'pay_scale', 'pay_matrix', 'da_rate'] loop
    execute format('drop policy if exists %1$s_read on hr.%1$s', t);
    execute format('create policy %1$s_read on hr.%1$s for select to authenticated using (hr._pay_view(org_id))', t);
  end loop;
end $p$;
-- Run totals: the owner may see them too (totals only).
drop policy if exists payroll_run_read on hr.payroll_run;
create policy payroll_run_read on hr.payroll_run for select to authenticated
  using (hr._pay_view(org_id) or hr.has_role(org_id, 'owner'));
-- Everything else (individual pay) has no policy and no grant: functions only.

-- ============================================================ 9. the statutory contract
-- Phase 4 replaces this. Stub: nothing is deducted. Created only if it does not exist.
do $stub$
begin
  if to_regprocedure('hr.statutory_for_run(uuid,date,bigint,jsonb)') is null then
    execute $f$
      create function hr.statutory_for_run(p_org uuid, p_month date, p_employee bigint, p_lines jsonb)
      returns jsonb language sql stable as
      $b$ select jsonb_build_object('lines', '[]'::jsonb, 'notes', '[]'::jsonb) $b$
    $f$;
  end if;
end $stub$;

-- ============================================================ 10. calculation helpers
-- The full-month amount of each component for each listed pay revision, in fixed
-- passes (no formula text is ever evaluated):
--   pass 1: fixed, matrix and percent of gross      pass 2: DA and percent of basic
--   pass 3: percent of basic + DA                   pass 4: the balancing earning
-- A person's own amount (employee_pay_line) replaces the computed one at its pass.
-- Percentages are rounded to the whole rupee (half up). DA and matrix are looked
-- up as at the first day of the month.
create or replace function hr._pay_lines(p_org uuid, p_month date, p_pay bigint[])
returns table (pay_id bigint, component_id bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  with m as (select date_trunc('month', p_month)::date as m1),
  pay as (select ep.id, ep.structure_id, ep.monthly_gross as g, ep.scale_id, ep.basic_level as lv, ep.basic_cell as ce
          from hr.employee_pay ep where ep.org_id = p_org and ep.id = any (p_pay)),
  mx as (select pay.id as pid,
                (select x.amount from hr.pay_matrix x, m
                  where x.scale_id = pay.scale_id and x.basic_level = pay.lv and x.basic_cell = pay.ce and x.effective_from <= m.m1
                  order by x.effective_from desc limit 1) as amt
         from pay),
  dr as (select pay.id as pid,
                (select d.percent from hr.da_rate d, m where d.scale_id = pay.scale_id and d.effective_from <= m.m1
                  order by d.effective_from desc limit 1) as pct
         from pay),
  sl as (
    select pay.id as pid, l.component_id as cid, c.role, c.kind, l.calc, l.percent_of, l.value, o.amount as ov
    from pay
    join hr.structure_line l on l.structure_id = pay.structure_id
    join hr.pay_component c on c.id = l.component_id
    left join hr.employee_pay_line o on o.pay_id = pay.id and o.component_id = l.component_id
    union all
    select pay.id, o.component_id, c.role, c.kind, 'fixed', null, o.amount, o.amount
    from pay
    join hr.employee_pay_line o on o.pay_id = pay.id
    join hr.pay_component c on c.id = o.component_id
    where not exists (select 1 from hr.structure_line l where l.structure_id = pay.structure_id and l.component_id = o.component_id)),
  s1 as (
    select sl.pid, sl.cid, sl.role, sl.kind,
           coalesce(sl.ov, case sl.calc when 'fixed' then sl.value when 'matrix' then mx.amt
                                         else round(sl.value * coalesce(pay.g, 0) / 100) end, 0) as amt
    from sl join pay on pay.id = sl.pid join mx on mx.pid = sl.pid
    where sl.calc in ('fixed', 'matrix') or (sl.calc = 'percent' and sl.percent_of = 'gross')),
  b as (select pid, sum(amt) as basic from s1 where role = 'basic' group by pid),
  s2 as (
    select sl.pid, sl.cid, sl.role, sl.kind,
           coalesce(sl.ov, case when sl.calc = 'da' then round(coalesce(dr.pct, 0) * coalesce(b.basic, 0) / 100)
                                else round(sl.value * coalesce(b.basic, 0) / 100) end) as amt
    from sl left join b on b.pid = sl.pid left join dr on dr.pid = sl.pid
    where sl.calc = 'da' or (sl.calc = 'percent' and sl.percent_of = 'basic')),
  d as (select pid, sum(amt) as da from (select * from s1 union all select * from s2) x where role = 'da' group by pid),
  s3 as (
    select sl.pid, sl.cid, sl.role, sl.kind,
           coalesce(sl.ov, round(sl.value * (coalesce(b.basic, 0) + coalesce(d.da, 0)) / 100)) as amt
    from sl left join b on b.pid = sl.pid left join d on d.pid = sl.pid
    where sl.calc = 'percent' and sl.percent_of = 'basic_da'),
  e as (select pid, sum(amt) as earned from (select * from s1 union all select * from s2 union all select * from s3) x
        where kind = 'earning' group by pid),
  s4 as (
    select sl.pid, sl.cid, sl.role, sl.kind,
           coalesce(sl.ov, greatest(coalesce(pay.g, 0) - coalesce(e.earned, 0), 0)) as amt
    from sl join pay on pay.id = sl.pid left join e on e.pid = sl.pid
    where sl.calc = 'balance')
  select x.pid, x.cid, x.amt from (
    select * from s1 union all select * from s2 union all select * from s3 union all select * from s4) x
$$;

-- The pay revisions in force during a month, with the share of the month each covers.
-- The first revision of a person counts from the 1st (so a joiner assigned late is not underpaid).
create or replace function hr._pay_segments(p_org uuid, p_month date, p_emps bigint[])
returns table (employee_id bigint, pay_id bigint, days integer, total integer)
language sql stable security definer set search_path = '' as $$
  with m as (select date_trunc('month', p_month)::date as m1, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m2),
  a as (select ep.employee_id as eid, ep.id as pid, ep.effective_from as ef,
               lead(ep.effective_from) over (partition by ep.employee_id order by ep.effective_from) as nxt,
               row_number() over (partition by ep.employee_id order by ep.effective_from) as rn
        from hr.employee_pay ep, m
        where ep.org_id = p_org and ep.employee_id = any (p_emps) and ep.effective_from <= m.m2),
  s as (select a.eid, a.pid,
               (least(coalesce(a.nxt - 1, m.m2), m.m2) - case when a.rn = 1 then m.m1 else greatest(a.ef, m.m1) end + 1) as d
        from a, m)
  select s.eid, s.pid, s.d, (sum(s.d) over (partition by s.eid))::int from s where s.d > 0
$$;

-- Full-month amount of each component for each person: revisions inside the month
-- are weighted by days, then rounded to the rupee.
create or replace function hr._entitled(p_org uuid, p_month date, p_emps bigint[])
returns table (employee_id bigint, component_id bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  with seg as (select * from hr._pay_segments(p_org, p_month, p_emps)),
  pl as (select * from hr._pay_lines(p_org, p_month, (select coalesce(array_agg(s.pay_id), '{}') from seg s)))
  select seg.employee_id, pl.component_id, round(sum(pl.amount * seg.days / seg.total::numeric))
  from seg join pl on pl.pay_id = seg.pay_id
  group by seg.employee_id, pl.component_id
$$;

-- Arrears: for earlier months whose run is approved or paid, compare what the
-- current pay revisions, DA table and pay matrix say with what was paid (the
-- month's own line plus arrears already paid for it). Only looked at when
-- something changed after that run was approved.
create or replace function hr._arrears(p_org uuid, p_month date, p_emps bigint[], p_back integer)
returns table (employee_id bigint, component_id bigint, arrears_month date, amount numeric)
language plpgsql stable security definer set search_path = '' as $$
declare r record; v_end date; v_ids bigint[];
begin
  for r in select pr.id, pr.month, pr.approved_at from hr.payroll_run pr
           where pr.org_id = p_org and pr.status in ('approved', 'paid') and pr.month < p_month
             and pr.month >= (p_month - make_interval(months => p_back))::date
           order by pr.month loop
    v_end := (r.month + interval '1 month - 1 day')::date;
    select coalesce(array_agg(s.employee_id), '{}') into v_ids from hr.payslip s where s.run_id = r.id and s.employee_id = any (p_emps);
    continue when cardinality(v_ids) = 0;
    continue when not (
      exists (select 1 from hr.employee_pay ep where ep.org_id = p_org and ep.employee_id = any (v_ids)
                and ep.created_at > r.approved_at and ep.effective_from <= v_end)
      or exists (select 1 from hr.da_rate d where d.org_id = p_org and d.created_at > r.approved_at and d.effective_from <= v_end)
      or exists (select 1 from hr.pay_matrix x where x.org_id = p_org and x.created_at > r.approved_at and x.effective_from <= v_end));
    return query
    with ps as (select s.employee_id as eid, s.paid_days, s.basis_days from hr.payslip s where s.run_id = r.id and s.employee_id = any (v_ids)),
    ent as (select en.employee_id as eid, en.component_id as cid,
                   case when c.prorate then round(en.amount * ps.paid_days / ps.basis_days) else en.amount end as amt
            from hr._entitled(p_org, r.month, v_ids) en
            join ps on ps.eid = en.employee_id
            join hr.pay_component c on c.id = en.component_id and c.kind = 'earning'),
    paid as (select s2.employee_id as eid, l.component_id as cid, sum(l.amount) as amt
             from hr.payslip_line l
             join hr.payslip s2 on s2.id = l.payslip_id
             join hr.payroll_run r2 on r2.id = s2.run_id
             where r2.org_id = p_org and r2.status in ('approved', 'paid') and s2.employee_id = any (v_ids)
               and l.component_id is not null and l.kind = 'earning'
               and ((l.arrears_month is null and l.source = 'pay' and r2.month = r.month) or l.arrears_month = r.month)
             group by s2.employee_id, l.component_id)
    select coalesce(ent.eid, paid.eid), coalesce(ent.cid, paid.cid), r.month, coalesce(ent.amt, 0) - coalesce(paid.amt, 0)
    from ent full join paid on paid.eid = ent.eid and paid.cid = ent.cid
    where coalesce(ent.amt, 0) - coalesce(paid.amt, 0) <> 0;
  end loop;
end $$;

-- ============================================================ 11. the run: create, calculate
create or replace function hr._ensure_setting(p_org uuid) returns hr.payroll_setting
language plpgsql security definer set search_path = '' as $$
declare s hr.payroll_setting;
begin
  insert into hr.payroll_setting (org_id) values (p_org) on conflict do nothing;
  select * into s from hr.payroll_setting where org_id = p_org;
  return s;
end $$;

create or replace function hr._sys_component(p_org uuid, p_code text, p_name text, p_kind text, p_taxable boolean default true)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  select id into v from hr.pay_component where org_id = p_org and code = p_code;
  if v is null then
    insert into hr.pay_component (org_id, code, name, kind, taxable, prorate, system, sort)
    values (p_org, p_code, p_name, p_kind, p_taxable, false, true, 500) returning id into v;
  end if;
  return v;
end $$;

create or replace function hr.create_run(p_org uuid, p_month date, p_location_ids bigint[] default null, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint; v_m date := date_trunc('month', p_month)::date;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can start a payroll run'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if v_m is null then raise exception 'Choose the month'; end if;
  if p_location_ids is not null and cardinality(p_location_ids) = 0 then p_location_ids := null; end if;
  if p_location_ids is not null and exists (select 1 from unnest(p_location_ids) l where not exists (
       select 1 from hr.location x where x.id = l and x.org_id = p_org)) then raise exception 'Choose places of this organisation'; end if;
  perform hr._ensure_setting(p_org);
  insert into hr.payroll_run (org_id, month, location_ids, note, prepared_by) values (p_org, v_m, p_location_ids, left(p_note, 300), auth.uid())
    returning id into v;
  perform hr.log_event(p_org, 'change', 'created', 'payroll_run', v::text, to_char(v_m, 'Mon YYYY'));
  return v;
end $$;

-- One set-based calculation. p_from_id / p_to_id (inclusive employee id range)
-- let a very large organisation calculate in parts; a call with no range
-- replaces everything in the run.
create or replace function hr.calculate_run(p_run bigint, p_from_id bigint default null, p_to_id bigint default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r hr.payroll_run; s hr.payroll_setting; m1 date; m2 date; v_n integer; v_enc bigint; v_t timestamptz := clock_timestamp();
  v_t1 numeric; v_t2 numeric; v_t3 numeric; v_t4 numeric; v_t5 numeric;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found then raise exception 'Payroll run not found'; end if;
  if auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'Only Payroll or the HR Head can calculate a run'; end if;
  if r.status not in ('draft', 'calculated') then raise exception 'This run is %. Reverse it to calculate again.', r.status; end if;
  if not hr.writable(r.org_id) then raise exception 'This organisation is read-only'; end if;
  m1 := r.month; m2 := (r.month + interval '1 month - 1 day')::date;
  if m2 >= hr.today() then raise exception 'Attendance for % is not complete yet. Run payroll after the month ends.', to_char(m1, 'Mon YYYY'); end if;
  s := hr._ensure_setting(r.org_id);
  perform set_config('hr.payroll_calc', 'on', true);
  perform set_config('hr.quiet', 'on', true);

  drop table if exists pg_temp._pr_emp; drop table if exists pg_temp._pr_line; drop table if exists pg_temp._pr_stat;
  -- 1. who is in the run and how many days are paid
  create temp table _pr_emp on commit drop as
  select a.employee_id, e.location_id, a.days_in_month as dim, a.employed_days,
         coalesce(lo.lop_days, case when s.attendance_mode = 'leave_only' then a.lwp_days - a.absent_days else a.lwp_days end) as lop,
         case when s.days_basis = '30' then 30 else a.days_in_month end as basis
  from hr.attendance_summary_core(r.org_id, m1) a
  join hr.employee e on e.org_id = r.org_id and e.id = a.employee_id
  left join hr.lop_override lo on lo.employee_id = a.employee_id and lo.month = m1
  where (r.location_ids is null or e.location_id = any (r.location_ids))
    and (p_from_id is null or a.employee_id >= p_from_id) and (p_to_id is null or a.employee_id <= p_to_id)
    and exists (select 1 from hr.employee_pay ep where ep.org_id = r.org_id and ep.employee_id = a.employee_id and ep.effective_from <= m2);
  alter table _pr_emp add column unpaid numeric, add column paid numeric;
  update _pr_emp set unpaid = (dim - employed_days) + lop;
  update _pr_emp set paid = greatest(0, least(basis, basis - unpaid));
  create index on _pr_emp (employee_id);

  v_t1 := extract(milliseconds from clock_timestamp() - v_t);
  -- 2. clear what this call replaces
  if p_from_id is null and p_to_id is null then
    delete from hr.payslip where run_id = r.id;
    delete from hr.encashment_paid where run_id = r.id;
    update hr.one_time_pay set run_id = null where org_id = r.org_id and run_id = r.id;
  else
    delete from hr.payslip where run_id = r.id and employee_id in (select employee_id from _pr_emp);
    delete from hr.encashment_paid where run_id = r.id and ledger_id in
      (select l.id from hr.leave_ledger l where l.employee_id in (select employee_id from _pr_emp));
    update hr.one_time_pay set run_id = null where org_id = r.org_id and run_id = r.id and employee_id in (select employee_id from _pr_emp);
  end if;

  -- 3. the lines
  create temp table _pr_line (employee_id bigint, component_id bigint, code text, label text, kind text, amount numeric,
                              arrears_month date, sort integer, pf_wage boolean, esi_wage boolean, taxable boolean, code_wage boolean,
                              source text not null default 'pay') on commit drop;
  insert into _pr_line (employee_id, component_id, code, label, kind, amount, sort, pf_wage, esi_wage, taxable, code_wage)
  select en.employee_id, c.id, c.code, c.name, c.kind,
         case when c.prorate then round(en.amount * e.paid / e.basis) else en.amount end,
         c.sort, c.pf_wage, c.esi_wage, c.taxable, (c.code_wage or c.role is not null)
  from hr._entitled(r.org_id, m1, (select coalesce(array_agg(employee_id), '{}') from _pr_emp)) en
  join _pr_emp e on e.employee_id = en.employee_id
  join hr.pay_component c on c.id = en.component_id
  where en.amount <> 0;

  -- one-time pay waiting for this month (or earlier months not yet paid)
  insert into _pr_line (employee_id, component_id, code, label, kind, amount, sort, pf_wage, esi_wage, taxable, code_wage, source)
  select o.employee_id, c.id, c.code, c.name || coalesce(' (' || nullif(o.note, '') || ')', ''), c.kind, o.amount, c.sort + 1,
         c.pf_wage, c.esi_wage, c.taxable, (c.code_wage or c.role is not null), 'one_time'
  from hr.one_time_pay o join hr.pay_component c on c.id = o.component_id
  where o.org_id = r.org_id and o.month <= m1 and (o.run_id is null or o.run_id = r.id)
    and o.employee_id in (select employee_id from _pr_emp) and o.amount <> 0;
  update hr.one_time_pay o set run_id = r.id
   where o.org_id = r.org_id and o.month <= m1 and o.run_id is null and o.employee_id in (select employee_id from _pr_emp);

  -- leave encashment entered in the leave ledger and not yet paid
  if exists (select 1 from hr.leave_ledger l where l.org_id = r.org_id and l.kind = 'encashment') then
    v_enc := hr._sys_component(r.org_id, 'LEAVE_ENC', 'Leave encashment', 'earning');
    insert into hr.encashment_paid (ledger_id, org_id, run_id)
    select l.id, r.org_id, r.id from hr.leave_ledger l
    where l.org_id = r.org_id and l.kind = 'encashment' and l.employee_id in (select employee_id from _pr_emp)
      and (l.created_at at time zone 'Asia/Kolkata')::date <= m2
      and not exists (select 1 from hr.encashment_paid x where x.ledger_id = l.id)
    on conflict do nothing;
    insert into _pr_line (employee_id, component_id, code, label, kind, amount, sort, pf_wage, esi_wage, taxable, code_wage, source)
    select d.employee_id, c.id, c.code, c.name || ' (' || d.days::float8::text || ' days)', 'earning',
           round(d.days * d.perday), c.sort, false, false, c.taxable, false, 'encashment'
    from (select l.employee_id, sum(-l.days) as days,
                 (select coalesce(sum(en.amount), 0) from hr._entitled(r.org_id, m1, array[l.employee_id]) en
                    join hr.pay_component pc on pc.id = en.component_id and pc.role in ('basic', 'da')) / s.encash_divisor as perday
          from hr.leave_ledger l join hr.encashment_paid x on x.ledger_id = l.id and x.run_id = r.id
          group by l.employee_id) d
    join hr.pay_component c on c.id = v_enc
    where d.days > 0 and round(d.days * d.perday) <> 0;
  end if;

  -- arrears from earlier approved months
  if s.arrears_months > 0 then
    insert into _pr_line (employee_id, component_id, code, label, kind, amount, arrears_month, sort, pf_wage, esi_wage, taxable, code_wage, source)
    select a.employee_id, c.id, c.code, c.name || ' arrears ' || to_char(a.arrears_month, 'Mon YYYY'), 'earning', a.amount, a.arrears_month,
           c.sort + 200, c.pf_wage, c.esi_wage, c.taxable, (c.code_wage or c.role is not null), 'arrears'
    from hr._arrears(r.org_id, m1, (select coalesce(array_agg(employee_id), '{}') from _pr_emp), s.arrears_months) a
    join hr.pay_component c on c.id = a.component_id;
  end if;

  v_t2 := extract(milliseconds from clock_timestamp() - v_t);
  -- 4. payslips (totals filled below)
  insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, lop_days, unpaid_days, basis_days, paid_days, pay_ids)
  select r.org_id, r.id, e.employee_id, m1,
         jsonb_build_object('code', emp.code, 'name', emp.full_name, 'designation', dg.name, 'department', dp.name, 'location', lc.name,
                            'joined', emp.date_of_joining, 'left', emp.date_of_leaving, 'grade', emp.grade, 'category', emp.staff_category,
                            'employment_type', emp.employment_type, 'uan', pr.uan, 'esi_ip', pr.esi_ip, 'pan', pr.pan_masked,
                            'bank', pr.bank_name, 'account', pr.bank_account_masked, 'ifsc', pr.ifsc_masked),
         e.dim, e.employed_days, e.lop, e.unpaid, e.basis, e.paid,
         (select coalesce(array_agg(sg.pay_id), '{}') from hr._pay_segments(r.org_id, m1, array[e.employee_id]) sg)
  from _pr_emp e
  join hr.employee emp on emp.id = e.employee_id
  left join hr.designation dg on dg.id = emp.designation_id
  left join hr.department dp on dp.id = emp.department_id
  left join hr.location lc on lc.id = emp.location_id
  left join hr.employee_private pr on pr.employee_id = e.employee_id
  where exists (select 1 from _pr_line l where l.employee_id = e.employee_id);

  v_t3 := extract(milliseconds from clock_timestamp() - v_t);
  -- 5. statutory deductions and employer contributions (phase 4's function)
  create temp table _pr_stat on commit drop as
  with agg as (select l.employee_id, l.code, l.kind, sum(l.amount) as amount, bool_or(l.pf_wage) as pf_wage, bool_or(l.esi_wage) as esi_wage,
                      bool_or(l.taxable) as taxable
               from _pr_line l group by l.employee_id, l.code, l.kind),
  per as (select g.employee_id, jsonb_agg(jsonb_build_object('code', g.code, 'kind', g.kind, 'amount', g.amount,
                                                              'pf_wage', g.pf_wage, 'esi_wage', g.esi_wage, 'taxable', g.taxable)) as lines
          from agg g group by g.employee_id)
  select p.employee_id, hr.statutory_for_run(r.org_id, m1, p.employee_id, p.lines) as j from per p;

  insert into _pr_line (employee_id, code, label, kind, amount, sort, source)
  select st.employee_id, ln ->> 'code', coalesce(ln ->> 'label', ln ->> 'code'),
         case when ln ->> 'kind' = 'employer' then 'employer' else 'deduction' end,
         round((ln ->> 'amount')::numeric, 2), case when ln ->> 'kind' = 'employer' then 950 else 800 end, 'statutory'
  from _pr_stat st, jsonb_array_elements(coalesce(st.j -> 'lines', '[]'::jsonb)) ln
  where coalesce((ln ->> 'amount')::numeric, 0) <> 0;

  v_t4 := extract(milliseconds from clock_timestamp() - v_t);
  insert into hr.payslip_line (org_id, payslip_id, component_id, code, label, kind, amount, arrears_month, sort, source)
  select r.org_id, p.id, l.component_id, l.code, l.label, l.kind, l.amount, l.arrears_month, l.sort, l.source
  from _pr_line l join hr.payslip p on p.run_id = r.id and p.employee_id = l.employee_id;

  v_t5 := extract(milliseconds from clock_timestamp() - v_t);
  -- 6. totals per payslip, the labour-code wage test, notes
  update hr.payslip p set
    gross_pay = t.gross, total_deduction = t.ded, net_pay = t.gross - t.ded, employer_cost_amount = t.gross + t.emp,
    code_wage_amount = greatest(t.wages, round(t.gross * s.wage_floor_percent / 100)),
    wage_floor_applied = t.wages < round(t.gross * s.wage_floor_percent / 100),
    notes = coalesce((select jsonb_agg(n) from _pr_stat st, jsonb_array_elements(coalesce(st.j -> 'notes', '[]'::jsonb)) n
                      where st.employee_id = p.employee_id), '[]'::jsonb)
  from (select l.employee_id,
               coalesce(sum(l.amount) filter (where l.kind = 'earning'), 0) as gross,
               coalesce(sum(l.amount) filter (where l.kind = 'deduction'), 0) as ded,
               coalesce(sum(l.amount) filter (where l.kind = 'employer'), 0) as emp,
               coalesce(sum(l.amount) filter (where l.kind = 'earning' and l.code_wage), 0) as wages
        from _pr_line l group by l.employee_id) t
  where p.run_id = r.id and p.employee_id = t.employee_id;

  select count(*) into v_n from hr.payslip where run_id = r.id;
  update hr.payroll_run x set status = 'calculated', calculated_by = auth.uid(), calculated_at = clock_timestamp(),
    employee_count = v_n,
    total_gross = coalesce(t.g, 0), total_deduction = coalesce(t.d, 0), total_net = coalesce(t.n, 0), employer_cost_amount = coalesce(t.c, 0)
  from (select sum(gross_pay) g, sum(total_deduction) d, sum(net_pay) n, sum(employer_cost_amount) c from hr.payslip where run_id = r.id) t
  where x.id = r.id;
  perform set_config('hr.payroll_calc', 'off', true);
  perform set_config('hr.quiet', 'off', true);
  perform hr.log_event(r.org_id, 'change', 'calculated', 'payroll_run', r.id::text, to_char(m1, 'Mon YYYY'), null,
                       jsonb_build_object('employees', v_n, 'ms', round(extract(milliseconds from clock_timestamp() - v_t))));
  return jsonb_build_object('employees', v_n, 'ms', round(extract(milliseconds from clock_timestamp() - v_t)),
                            'stages', jsonb_build_object('people', round(v_t1), 'lines', round(v_t2 - v_t1), 'payslips', round(v_t3 - v_t2),
                                                         'statutory', round(v_t4 - v_t3), 'save_lines', round(v_t5 - v_t4)));
end $$;

-- ============================================================ 12. the run: workflow
-- Problems that stop a run ('block'), things worth a look ('warn') and notes ('info').
create or replace function hr._run_checks(p_run bigint)
returns table (severity text, kind text, employee_id bigint, employee text, message text)
language sql stable security definer set search_path = '' as $$
  with r as (select * from hr.payroll_run where id = p_run),
  m as (select r.org_id, r.month as m1, (r.month + interval '1 month - 1 day')::date as m2, r.location_ids from r),
  scope as (select e.* from hr.employee e, m
            where e.org_id = m.org_id and (m.location_ids is null or e.location_id = any (m.location_ids))
              and e.date_of_joining <= m.m2 and (e.date_of_leaving is null or e.date_of_leaving >= m.m1)),
  slips as (select p.*, e.pf_applicable from hr.payslip p join hr.employee e on e.id = p.employee_id where p.run_id = p_run)
  select 'block', 'negative_net', s.employee_id, s.snapshot ->> 'name', 'Net pay is below zero: deductions are more than earnings' from slips s where s.net_pay < 0
  union all
  select 'warn', 'no_pay', e.id, e.full_name, 'Employed this month but no salary is assigned, so there is no payslip'
    from scope e, m where not exists (select 1 from hr.employee_pay ep where ep.employee_id = e.id and ep.effective_from <= m.m2)
  union all
  select 'warn', 'no_lines', e.id, e.full_name, 'Has a salary assigned but nothing to pay this month'
    from scope e, m where exists (select 1 from hr.employee_pay ep where ep.employee_id = e.id and ep.effective_from <= m.m2)
      and not exists (select 1 from slips s where s.employee_id = e.id)
      and exists (select 1 from r where r.status <> 'draft')
  union all
  select 'warn', 'no_bank', s.employee_id, s.snapshot ->> 'name', 'No bank account on record: left out of the bank file'
    from slips s where s.net_pay > 0 and not exists (select 1 from hr.employee_secret x where x.employee_id = s.employee_id
                                                       and x.bank_account_enc is not null and x.ifsc_enc is not null)
  union all
  select 'warn', 'no_uan', s.employee_id, s.snapshot ->> 'name', 'Provident fund applies but there is no UAN on record'
    from slips s where s.pf_applicable and coalesce(s.snapshot ->> 'uan', '') = ''
  union all
  select 'warn', 'pending_leave', lr.employee_id, e.full_name, 'Leave request still waiting for a decision in this month'
    from hr.leave_request lr join scope e on e.id = lr.employee_id, m
    where lr.org_id = m.org_id and lr.status = 'pending' and lr.from_date <= m.m2 and lr.to_date >= m.m1
  union all
  select 'warn', 'pending_fix', g.employee_id, e.full_name, 'Attendance fix still waiting for a decision in this month'
    from hr.regularisation g join scope e on e.id = g.employee_id, m
    where g.org_id = m.org_id and g.status = 'pending' and g.day between m.m1 and m.m2
  union all
  select 'warn', 'lop_override', lo.employee_id, e.full_name, 'Loss-of-pay days were set by hand: ' || lo.lop_days::text || ' (' || lo.reason || ')'
    from hr.lop_override lo join scope e on e.id = lo.employee_id, m where lo.month = m.m1
  union all
  select 'warn', 'wage_floor', s.employee_id, s.snapshot ->> 'name', 'Allowances are more than half of pay: the excess counts as wages under the labour codes'
    from slips s where s.wage_floor_applied
  union all
  select 'info', 'hold', h.employee_id, e.full_name, 'Salary is on hold: ' || h.reason
    from hr.salary_hold h join scope e on e.id = h.employee_id, m
    where h.org_id = m.org_id and h.released_on is null and h.from_month <= m.m1
  union all
  select 'info', 'joiner', e.id, e.full_name, 'Joined this month: pay is for the days employed'
    from scope e, m where e.date_of_joining >= m.m1
  union all
  select 'info', 'leaver', e.id, e.full_name, 'Left this month: pay is for the days employed'
    from scope e, m where e.date_of_leaving is not null and e.date_of_leaving <= m.m2
$$;

create or replace function hr.run_checks(p_run bigint)
returns table (severity text, kind text, employee_id bigint, employee text, message text)
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._pay_view(r.org_id) then raise exception 'You cannot open this run'; end if;
  if r.month > date_trunc('month', hr.today())::date then raise exception 'Choose a month that has started'; end if;
  return query select c.severity, c.kind, c.employee_id, c.employee, c.message from hr._run_checks(p_run) c order by 1 desc, 2, 4;
end $$;

create or replace function hr.submit_run(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_blocks integer;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'Only Payroll or the HR Head can submit a run'; end if;
  if r.status <> 'calculated' then raise exception 'Calculate the run first (it is %)', r.status; end if;
  if r.employee_count = 0 then raise exception 'The run has no payslips'; end if;
  select count(*) into v_blocks from hr._run_checks(p_run) c where c.severity = 'block';
  if v_blocks > 0 then raise exception '% problem(s) must be fixed before the run can be submitted. See the checks.', v_blocks; end if;
  update hr.payroll_run set status = 'submitted', submitted_by = auth.uid(), submitted_at = clock_timestamp() where id = p_run;
  perform hr.log_event(r.org_id, 'change', 'submitted', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $$;

-- The second person. Whoever prepared, calculated or submitted cannot approve.
-- Posting to the statutory ledger (phase 4): when a run is approved each payslip is posted
-- (hr.stat_post), when a run is reversed the month is cleared (hr.stat_unpost) and any other
-- live run of that month is posted again. Skipped when phase 4 is not installed.
create or replace function hr._stat_post_run(p_run bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; n integer := 0; x record;
begin
  if to_regprocedure('hr.stat_post(uuid,date,bigint,jsonb,numeric,numeric)') is null then return 0; end if;
  select * into r from hr.payroll_run where id = p_run;
  for x in
    select p.employee_id, p.paid_days, p.unpaid_days,
           (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'kind', g.kind, 'amount', g.amount, 'pf_wage', g.pf_wage,
                                                         'esi_wage', g.esi_wage, 'taxable', g.taxable)), '[]'::jsonb)
            from (select l.code, l.kind, sum(l.amount) as amount, coalesce(bool_or(c.pf_wage), false) as pf_wage,
                         coalesce(bool_or(c.esi_wage), false) as esi_wage, coalesce(bool_or(c.taxable), false) as taxable
                  from hr.payslip_line l left join hr.pay_component c on c.id = l.component_id
                  where l.payslip_id = p.id and l.kind in ('earning', 'deduction') and l.source <> 'statutory'
                  group by l.code, l.kind) g) as lines
    from hr.payslip p where p.run_id = p_run
  loop
    perform hr.stat_post(r.org_id, r.month, x.employee_id, x.lines, x.paid_days, x.unpaid_days);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function hr.approve_run(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr.has_role(r.org_id, 'hr_head') then raise exception 'Only the HR Head can approve a payroll run'; end if;
  if r.status <> 'submitted' then raise exception 'The run has to be submitted first (it is %)', r.status; end if;
  if auth.uid() is not distinct from r.prepared_by or auth.uid() is not distinct from r.calculated_by
     or auth.uid() is not distinct from r.submitted_by then
    raise exception 'A different person must approve this run: you prepared, calculated or submitted it';
  end if;
  update hr.payroll_run set status = 'approved', approved_by = auth.uid(), approved_at = clock_timestamp() where id = p_run;
  perform hr._stat_post_run(p_run);
  perform hr.log_event(r.org_id, 'change', 'approved', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $$;

create or replace function hr.send_back_run(p_run bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr.has_role(r.org_id, 'hr_head') then raise exception 'Only the HR Head can send a run back'; end if;
  if r.status <> 'submitted' then raise exception 'Only a submitted run can be sent back'; end if;
  update hr.payroll_run set status = 'calculated', submitted_by = null, submitted_at = null,
         note = left(coalesce(nullif(btrim(p_note), ''), note), 300) where id = p_run;
  perform hr.log_event(r.org_id, 'change', 'sent_back', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $$;

create or replace function hr.mark_paid(p_run bigint, p_ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr._pay_view(r.org_id) then raise exception 'You cannot mark a run paid'; end if;
  if r.status <> 'approved' then raise exception 'Only an approved run can be marked paid (it is %)', r.status; end if;
  update hr.payroll_run set status = 'paid', paid_by = auth.uid(), paid_at = clock_timestamp(), payment_ref = left(nullif(btrim(p_ref), ''), 100) where id = p_run;
  perform hr.log_event(r.org_id, 'change', 'paid', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $$;

create or replace function hr.reverse_run(p_run bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_other bigint;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr.has_role(r.org_id, 'hr_head') then raise exception 'Only the HR Head can reverse a run'; end if;
  if r.status not in ('approved', 'paid') then raise exception 'Only an approved or paid run is reversed (it is %)', r.status; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the run is reversed'; end if;
  perform set_config('hr.quiet', 'on', true);
  update hr.one_time_pay set run_id = null where org_id = r.org_id and run_id = p_run;
  delete from hr.encashment_paid where run_id = p_run;
  perform set_config('hr.quiet', 'off', true);
  update hr.payroll_run set status = 'reversed', reversed_by = auth.uid(), reversed_at = clock_timestamp(), reverse_reason = left(btrim(p_reason), 300) where id = p_run;
  if to_regprocedure('hr.stat_unpost(uuid,date)') is not null then
    perform hr.stat_unpost(r.org_id, r.month);
    for v_other in select x.id from hr.payroll_run x where x.org_id = r.org_id and x.month = r.month and x.status in ('approved', 'paid') loop
      perform hr._stat_post_run(v_other);
    end loop;
  end if;
  perform hr.log_event(r.org_id, 'change', 'reversed', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $$;

create or replace function hr.delete_run(p_run bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'You cannot delete this run'; end if;
  if r.status not in ('draft', 'calculated') then raise exception 'Only a draft or calculated run can be deleted. Reverse an approved run.'; end if;
  perform set_config('hr.quiet', 'on', true);
  update hr.one_time_pay set run_id = null where org_id = r.org_id and run_id = p_run;
  perform set_config('hr.quiet', 'off', true);
  delete from hr.payroll_run where id = p_run;
  perform hr.log_event(r.org_id, 'change', 'deleted', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $$;

-- ============================================================ 13. setup (components, structures, matrix, DA)
create or replace function hr.save_pay_setting(p_org uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'You cannot change payroll settings'; end if;
  perform hr._ensure_setting(p_org);
  update hr.payroll_setting set
    days_basis = case when p_data ? 'days_basis' then p_data ->> 'days_basis' else days_basis end,
    attendance_mode = case when p_data ? 'attendance_mode' then p_data ->> 'attendance_mode' else attendance_mode end,
    wage_floor_percent = case when p_data ? 'wage_floor_percent' then (p_data ->> 'wage_floor_percent')::numeric else wage_floor_percent end,
    encash_divisor = case when p_data ? 'encash_divisor' then (p_data ->> 'encash_divisor')::int else encash_divisor end,
    arrears_months = case when p_data ? 'arrears_months' then (p_data ->> 'arrears_months')::int else arrears_months end,
    debit_bank = case when p_data ? 'debit_bank' then nullif(btrim(p_data ->> 'debit_bank'), '') else debit_bank end,
    debit_account = case when p_data ? 'debit_account' then nullif(btrim(p_data ->> 'debit_account'), '') else debit_account end,
    payslip_note = case when p_data ? 'payslip_note' then nullif(btrim(p_data ->> 'payslip_note'), '') else payslip_note end,
    updated_at = now()
  where org_id = p_org;
end $$;

create or replace function hr.save_component(p_org uuid, p_data jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint := nullif(p_data ->> 'id', '')::bigint; v_role text := nullif(p_data ->> 'role', ''); v_kind text := p_data ->> 'kind';
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'You cannot change salary components'; end if;
  if v_kind not in ('earning', 'deduction') then raise exception 'Choose earning or deduction'; end if;
  if v_role is not null and v_kind <> 'earning' then raise exception 'Only an earning can be basic, DA or retaining allowance'; end if;
  if v_id is null then
    insert into hr.pay_component (org_id, code, name, kind, role, taxable, pf_wage, esi_wage, code_wage, prorate, active, sort)
    values (p_org, upper(btrim(p_data ->> 'code')), btrim(p_data ->> 'name'), v_kind, v_role,
            coalesce((p_data ->> 'taxable')::boolean, true), coalesce((p_data ->> 'pf_wage')::boolean, false),
            coalesce((p_data ->> 'esi_wage')::boolean, false), coalesce((p_data ->> 'code_wage')::boolean, false) or v_role is not null,
            coalesce((p_data ->> 'prorate')::boolean, true), coalesce((p_data ->> 'active')::boolean, true),
            coalesce((p_data ->> 'sort')::int, 100))
    returning id into v_id;
  else
    update hr.pay_component set name = btrim(p_data ->> 'name'), kind = v_kind, role = v_role,
      taxable = coalesce((p_data ->> 'taxable')::boolean, taxable), pf_wage = coalesce((p_data ->> 'pf_wage')::boolean, pf_wage),
      esi_wage = coalesce((p_data ->> 'esi_wage')::boolean, esi_wage),
      code_wage = coalesce((p_data ->> 'code_wage')::boolean, code_wage) or v_role is not null,
      prorate = coalesce((p_data ->> 'prorate')::boolean, prorate), active = coalesce((p_data ->> 'active')::boolean, active),
      sort = coalesce((p_data ->> 'sort')::int, sort)
    where id = v_id and org_id = p_org;
    if not found then raise exception 'Component not found'; end if;
  end if;
  return v_id;
end $$;

-- p_lines: [{component_id, calc, percent_of, value}]
create or replace function hr.save_structure(p_org uuid, p_id bigint, p_name text, p_description text, p_lines jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint := p_id; ln jsonb; c hr.pay_component; v_calc text; v_basics int := 0; v_bal int := 0; v_has_basic boolean := false; v_i int := 0;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'You cannot change salary structures'; end if;
  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then raise exception 'Lines must be a list'; end if;
  -- check every line before saving anything
  for ln in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select * into c from hr.pay_component where id = (ln ->> 'component_id')::bigint and org_id = p_org;
    if not found then raise exception 'Choose components of this organisation'; end if;
    v_calc := ln ->> 'calc';
    if v_calc not in ('fixed', 'percent', 'balance', 'matrix', 'da') then raise exception 'Unknown way of working out %', c.name; end if;
    if v_calc = 'percent' and coalesce(ln ->> 'percent_of', '') not in ('basic', 'basic_da', 'gross') then raise exception '% needs "percent of"', c.name; end if;
    if v_calc = 'matrix' and c.role is distinct from 'basic' then raise exception 'Only the basic component can come from the pay matrix'; end if;
    if v_calc = 'da' and c.role is distinct from 'da' then raise exception 'Only the DA component can come from the DA table'; end if;
    if v_calc = 'balance' then v_bal := v_bal + 1; if c.kind <> 'earning' then raise exception 'The balancing component must be an earning'; end if; end if;
    if c.kind = 'deduction' and v_calc not in ('fixed', 'percent') then raise exception 'A deduction can be fixed or a percent'; end if;
    if c.role = 'basic' then v_basics := v_basics + 1; v_has_basic := true;
      if v_calc not in ('fixed', 'matrix') and not (v_calc = 'percent' and ln ->> 'percent_of' = 'gross') then
        raise exception 'Basic must be a fixed amount, a percent of gross, or from the pay matrix'; end if;
    end if;
    if c.role = 'da' and v_calc not in ('da', 'fixed', 'percent') then raise exception 'DA must come from the DA table, be fixed or a percent'; end if;
  end loop;
  if v_basics > 1 then raise exception 'Only one basic component per structure'; end if;
  if v_bal > 1 then raise exception 'Only one balancing component per structure'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l where l ->> 'calc' = 'da') and not v_has_basic then
    raise exception 'DA needs a basic component in the same structure'; end if;

  if v_id is null then
    insert into hr.pay_structure (org_id, name, description) values (p_org, btrim(p_name), nullif(btrim(p_description), '')) returning id into v_id;
  else
    update hr.pay_structure set name = btrim(p_name), description = nullif(btrim(p_description), '') where id = v_id and org_id = p_org;
    if not found then raise exception 'Structure not found'; end if;
    delete from hr.structure_line where structure_id = v_id;   -- refused by the guard if the structure is in use
  end if;
  for ln in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_i := v_i + 1;
    insert into hr.structure_line (org_id, structure_id, component_id, calc, percent_of, value, sort)
    values (p_org, v_id, (ln ->> 'component_id')::bigint, ln ->> 'calc', nullif(ln ->> 'percent_of', ''),
            coalesce((ln ->> 'value')::numeric, 0), v_i * 10);
  end loop;
  return v_id;
end $$;

-- Standard components and two example structures (private staff, aided staff) and a guest-faculty one.
create or replace function hr.seed_pay_defaults(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_b bigint; v_da bigint; v_hra bigint; v_conv bigint; v_sp bigint; v_ta bigint;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'You cannot set up payroll'; end if;
  perform hr._ensure_setting(p_org);
  insert into hr.pay_component (org_id, code, name, kind, role, taxable, pf_wage, esi_wage, code_wage, prorate, sort) values
    (p_org, 'BASIC', 'Basic pay', 'earning', 'basic', true, true, true, true, true, 10),
    (p_org, 'DA', 'Dearness allowance', 'earning', 'da', true, true, true, true, true, 20),
    (p_org, 'HRA', 'House rent allowance', 'earning', null, true, false, true, false, true, 30),
    (p_org, 'CONV', 'Conveyance allowance', 'earning', null, true, false, true, false, true, 40),
    (p_org, 'TA', 'Transport allowance', 'earning', null, true, false, true, false, true, 45),
    (p_org, 'SPECIAL', 'Special allowance', 'earning', null, true, false, true, false, true, 50),
    (p_org, 'BONUS', 'Bonus', 'earning', null, true, false, false, false, false, 60),
    (p_org, 'EXTRALEC', 'Extra lecture pay', 'earning', null, true, false, false, false, false, 62),
    (p_org, 'GUESTLEC', 'Guest lecture pay', 'earning', null, true, false, false, false, false, 64),
    (p_org, 'ADVANCE', 'Salary advance recovery', 'deduction', null, true, false, false, false, false, 70)
  on conflict (org_id, code) do nothing;
  select id into v_b from hr.pay_component where org_id = p_org and code = 'BASIC';
  select id into v_da from hr.pay_component where org_id = p_org and code = 'DA';
  select id into v_hra from hr.pay_component where org_id = p_org and code = 'HRA';
  select id into v_conv from hr.pay_component where org_id = p_org and code = 'CONV';
  select id into v_sp from hr.pay_component where org_id = p_org and code = 'SPECIAL';
  select id into v_ta from hr.pay_component where org_id = p_org and code = 'TA';
  if not exists (select 1 from hr.pay_structure where org_id = p_org and name = 'Standard (private)') then
    perform hr.save_structure(p_org, null, 'Standard (private)', 'Basic is half of gross, HRA 40% of basic, conveyance fixed, the rest special allowance',
      jsonb_build_array(jsonb_build_object('component_id', v_b, 'calc', 'percent', 'percent_of', 'gross', 'value', 50),
                        jsonb_build_object('component_id', v_hra, 'calc', 'percent', 'percent_of', 'basic', 'value', 40),
                        jsonb_build_object('component_id', v_conv, 'calc', 'fixed', 'value', 1600),
                        jsonb_build_object('component_id', v_sp, 'calc', 'balance', 'value', 0)));
  end if;
  if not exists (select 1 from hr.pay_structure where org_id = p_org and name = 'Aided (pay matrix)') then
    perform hr.save_structure(p_org, null, 'Aided (pay matrix)', 'Basic from the pay matrix, DA from the DA table, HRA 10% of basic, transport allowance',
      jsonb_build_array(jsonb_build_object('component_id', v_b, 'calc', 'matrix', 'value', 0),
                        jsonb_build_object('component_id', v_da, 'calc', 'da', 'value', 0),
                        jsonb_build_object('component_id', v_hra, 'calc', 'percent', 'percent_of', 'basic', 'value', 10),
                        jsonb_build_object('component_id', v_ta, 'calc', 'fixed', 'value', 1350)));
  end if;
  if not exists (select 1 from hr.pay_structure where org_id = p_org and name = 'Guest or visiting faculty') then
    perform hr.save_structure(p_org, null, 'Guest or visiting faculty', 'No fixed pay: paid per lecture through one-time pay', '[]'::jsonb);
  end if;
end $$;

create or replace function hr.add_scale(p_org uuid, p_name text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'You cannot change pay scales'; end if;
  insert into hr.pay_scale (org_id, name) values (p_org, btrim(p_name)) returning id into v;
  return v;
end $$;

-- p_rows: [{level, cell, amount}] from a date. Existing level/cell/date rows are kept (history).
create or replace function hr.save_matrix(p_scale bigint, p_from date, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare sc hr.pay_scale; n integer;
begin
  select * into sc from hr.pay_scale where id = p_scale;
  if not found or auth.uid() is null or not hr._pay_manage(sc.org_id) then raise exception 'You cannot change the pay matrix'; end if;
  if p_from is null then raise exception 'Choose the date the matrix applies from'; end if;
  insert into hr.pay_matrix (org_id, scale_id, basic_level, basic_cell, effective_from, amount)
  select sc.org_id, p_scale, (x ->> 'level')::int, (x ->> 'cell')::int, p_from, (x ->> 'amount')::numeric
  from jsonb_array_elements(p_rows) x;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function hr.add_da_rate(p_scale bigint, p_from date, p_percent numeric, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare sc hr.pay_scale; v bigint;
begin
  select * into sc from hr.pay_scale where id = p_scale;
  if not found or auth.uid() is null or not hr._pay_manage(sc.org_id) then raise exception 'You cannot change the DA table'; end if;
  insert into hr.da_rate (org_id, scale_id, effective_from, percent, note) values (sc.org_id, p_scale, p_from, p_percent, left(nullif(btrim(p_note), ''), 200))
    returning id into v;
  return v;
end $$;

-- ============================================================ 14. assigning and revising pay
-- The labour-code wage test for one pay revision: wages (basic, DA, retaining and
-- anything flagged) against all earnings.
create or replace function hr._wage_check(p_org uuid, p_pay bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('total', coalesce(t.total, 0), 'wages', coalesce(t.wages, 0),
                            'pct', case when coalesce(t.total, 0) > 0 then round(100 * t.wages / t.total, 1) else 100 end,
                            'ok', coalesce(t.total, 0) = 0 or t.wages >= t.total * st.wage_floor_percent / 100)
  from (select coalesce(sum(l.amount), 0) as total, coalesce(sum(l.amount) filter (where c.code_wage or c.role is not null), 0) as wages
        from hr._pay_lines(p_org, (select date_trunc('month', ep.effective_from)::date from hr.employee_pay ep where ep.id = p_pay), array[p_pay]) l
        join hr.pay_component c on c.id = l.component_id and c.kind = 'earning') t,
       (select coalesce((select s.wage_floor_percent from hr.payroll_setting s where s.org_id = p_org), 50) as wage_floor_percent) st
$$;

-- Add a salary revision from a date. A revision dated earlier than a month already
-- paid creates arrears in the next run. p_lines: [{component_id, amount}] personal amounts.
create or replace function hr.assign_pay(p_employee bigint, p_from date, p_structure bigint, p_gross numeric default null, p_ctc numeric default null,
                                         p_scale bigint default null, p_level integer default null, p_cell integer default null,
                                         p_lines jsonb default '[]'::jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_id bigint; v_gross boolean; v_matrix boolean; ln jsonb; v_wage jsonb; v_behind integer;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'You cannot change pay'; end if;
  if p_employee is not distinct from hr.my_employee(e.org_id) then
    raise exception 'You cannot change your own salary. Ask another person in payroll or the HR Head.';
  end if;
  if p_from is null then raise exception 'Choose the date the pay applies from'; end if;
  if not exists (select 1 from hr.pay_structure s where s.id = p_structure and s.org_id = e.org_id and s.active) then raise exception 'Choose a salary structure'; end if;
  select exists (select 1 from hr.structure_line l where l.structure_id = p_structure and (l.calc = 'balance' or (l.calc = 'percent' and l.percent_of = 'gross'))),
         exists (select 1 from hr.structure_line l where l.structure_id = p_structure and l.calc in ('matrix', 'da'))
    into v_gross, v_matrix;
  if v_gross and (p_gross is null or p_gross <= 0) then raise exception 'This structure needs the monthly gross'; end if;
  if v_matrix then
    if p_scale is null or p_level is null or p_cell is null then raise exception 'Choose the pay scale, level and cell'; end if;
    if exists (select 1 from hr.structure_line l where l.structure_id = p_structure and l.calc = 'matrix')
       and not exists (select 1 from hr.pay_matrix x where x.scale_id = p_scale and x.basic_level = p_level and x.basic_cell = p_cell
                       and x.effective_from <= date_trunc('month', p_from)::date) then
      raise exception 'The pay matrix has no amount for level % cell % from this date', p_level, p_cell;
    end if;
  else
    p_scale := null; p_level := null; p_cell := null;
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x
             where not exists (select 1 from hr.pay_component c where c.id = (x ->> 'component_id')::bigint and c.org_id = e.org_id)) then
    raise exception 'Choose components of this organisation';
  end if;
  -- replace a revision on the same date if no payslip used it
  perform set_config('hr.pay_edit', 'on', true);
  delete from hr.employee_pay where employee_id = p_employee and effective_from = p_from;
  perform set_config('hr.pay_edit', 'off', true);
  insert into hr.employee_pay (org_id, employee_id, effective_from, structure_id, monthly_gross, ctc_annual, scale_id, basic_level, basic_cell, note)
  values (e.org_id, p_employee, p_from, p_structure, p_gross, p_ctc, p_scale, p_level, p_cell, left(nullif(btrim(p_note), ''), 300))
  returning id into v_id;
  for ln in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    insert into hr.employee_pay_line (org_id, pay_id, component_id, amount, note)
    values (e.org_id, v_id, (ln ->> 'component_id')::bigint, (ln ->> 'amount')::numeric, left(nullif(ln ->> 'note', ''), 200));
  end loop;
  v_wage := hr._wage_check(e.org_id, v_id);
  select count(*) into v_behind from hr.payroll_run r
   where r.org_id = e.org_id and r.status in ('approved', 'paid') and r.month >= date_trunc('month', p_from)::date
     and exists (select 1 from hr.payslip s where s.run_id = r.id and s.employee_id = p_employee);
  perform hr.log_event(e.org_id, 'change', 'changed', 'employee_pay', v_id::text, e.code || ' ' || e.full_name);
  return jsonb_build_object('pay_id', v_id, 'wage_pct', v_wage -> 'pct', 'wage_ok', v_wage -> 'ok', 'arrears_months', v_behind);
end $$;

create or replace function hr.add_one_time(p_employee bigint, p_month date, p_component bigint, p_qty numeric, p_unit numeric, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v bigint;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'You cannot add one-time pay'; end if;
  if p_employee is not distinct from hr.my_employee(e.org_id) then raise exception 'You cannot add pay for yourself'; end if;
  insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note)
  values (e.org_id, p_employee, date_trunc('month', p_month)::date, p_component, coalesce(p_qty, 1), p_unit, left(nullif(btrim(p_note), ''), 200))
  returning id into v;
  return v;
end $$;

create or replace function hr.remove_one_time(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare o hr.one_time_pay;
begin
  select * into o from hr.one_time_pay where id = p_id;
  if not found or auth.uid() is null or not hr._pay_manage(o.org_id) then raise exception 'You cannot remove this'; end if;
  if o.run_id is not null and exists (select 1 from hr.payroll_run r where r.id = o.run_id and r.status in ('submitted', 'approved', 'paid')) then
    raise exception 'It is already in a submitted or approved run'; end if;
  delete from hr.one_time_pay where id = p_id;
end $$;

create or replace function hr.hold_salary(p_employee bigint, p_from_month date, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v bigint;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'You cannot hold salary'; end if;
  insert into hr.salary_hold (org_id, employee_id, from_month, reason) values (e.org_id, p_employee, date_trunc('month', p_from_month)::date, btrim(p_reason))
    returning id into v;
  perform hr.log_event(e.org_id, 'change', 'held', 'salary_hold', v::text, e.code || ' ' || e.full_name);
  return v;
end $$;

create or replace function hr.release_salary(p_hold bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare h hr.salary_hold;
begin
  select * into h from hr.salary_hold where id = p_hold;
  if not found or auth.uid() is null or not hr._pay_manage(h.org_id) then raise exception 'You cannot release this'; end if;
  update hr.salary_hold set released_on = hr.today(), released_by = auth.uid() where id = p_hold and released_on is null;
  perform hr.log_event(h.org_id, 'change', 'released', 'salary_hold', p_hold::text, null);
end $$;

create or replace function hr.set_lop(p_employee bigint, p_month date, p_days numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'You cannot set loss of pay'; end if;
  if p_days is null then
    delete from hr.lop_override where employee_id = p_employee and month = date_trunc('month', p_month)::date;
  else
    insert into hr.lop_override (org_id, employee_id, month, lop_days, reason) values (e.org_id, p_employee, date_trunc('month', p_month)::date, p_days, btrim(p_reason))
    on conflict (employee_id, month) do update set lop_days = excluded.lop_days, reason = excluded.reason, set_by = auth.uid();
  end if;
end $$;

-- ============================================================ 15. reading (always through here; always logged)
create or replace function hr._slip_ok(p_org uuid, p_employee bigint, p_status text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head')
    or (p_status in ('approved', 'paid') and hr.has_role(p_org, 'accounts'))
    or (p_status in ('approved', 'paid') and p_employee is not null and hr.my_employee(p_org) is not null
        and p_employee = hr.my_employee(p_org)), false)
$$;

create or replace function hr.pay_people(p_org uuid)
returns table (employee_id bigint, code text, full_name text, department text, designation text, location text, status text,
               date_of_joining date, date_of_leaving date, structure text, effective_from date, monthly_gross numeric, has_pay boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._pay_view(p_org) then raise exception 'You cannot see salaries'; end if;
  perform hr.log_view(p_org, 'salary_list', null, 'Salary list');
  return query
  with cur as (select distinct on (ep.employee_id) ep.* from hr.employee_pay ep
               where ep.org_id = p_org and ep.effective_from <= hr.today() order by ep.employee_id, ep.effective_from desc),
  amt as (select l.pay_id, sum(l.amount) as gross
          from hr._pay_lines(p_org, date_trunc('month', hr.today())::date, (select coalesce(array_agg(c.id), '{}') from cur c)) l
          join hr.pay_component pc on pc.id = l.component_id and pc.kind = 'earning' group by l.pay_id)
  select e.id, e.code, e.full_name, dp.name, dg.name, lc.name, e.status, e.date_of_joining, e.date_of_leaving,
         st.name, c.effective_from, amt.gross, c.id is not null
  from hr.employee e
  left join hr.department dp on dp.id = e.department_id
  left join hr.designation dg on dg.id = e.designation_id
  left join hr.location lc on lc.id = e.location_id
  left join cur c on c.employee_id = e.id
  left join hr.pay_structure st on st.id = c.structure_id
  left join amt on amt.pay_id = c.id
  where e.org_id = p_org and e.status <> 'left'
  order by e.full_name;
end $$;

create or replace function hr.pay_history(p_employee bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e hr.employee;
begin
  select * into e from hr.employee where id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  perform hr.require_pay_access(e.org_id, p_employee, 'salary');
  return coalesce((
    select jsonb_agg(jsonb_build_object('pay_id', ep.id, 'effective_from', ep.effective_from, 'structure', st.name, 'monthly_gross', ep.monthly_gross,
             'ctc_annual', ep.ctc_annual, 'scale', sc.name, 'level', ep.basic_level, 'cell', ep.basic_cell, 'note', ep.note,
             'created_at', ep.created_at,
             'lines', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'kind', c.kind, 'amount', l.amount) order by c.sort), '[]'::jsonb)
                       from hr._pay_lines(e.org_id, date_trunc('month', ep.effective_from)::date, array[ep.id]) l
                       join hr.pay_component c on c.id = l.component_id),
             'wage', hr._wage_check(e.org_id, ep.id))
             order by ep.effective_from desc)
    from hr.employee_pay ep
    join hr.pay_structure st on st.id = ep.structure_id
    left join hr.pay_scale sc on sc.id = ep.scale_id
    where ep.employee_id = p_employee), '[]'::jsonb);
end $$;

-- One-time pay, holds and loss-of-pay overrides, for the screens.
create or replace function hr.pay_extras(p_org uuid, p_month date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_m date := date_trunc('month', coalesce(p_month, hr.today()))::date;
begin
  if auth.uid() is null or not hr._pay_view(p_org) then raise exception 'You cannot see salaries'; end if;
  perform hr.log_view(p_org, 'salary_list', 'extras', 'One-time pay, holds and loss of pay');
  return jsonb_build_object(
    'one_time', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'employee_id', o.employee_id, 'employee', e.full_name, 'code', e.code,
                'month', o.month, 'component', c.name, 'qty', o.qty, 'unit_amount', o.unit_amount, 'amount', o.amount, 'note', o.note, 'run_id', o.run_id)
                order by o.month desc, e.full_name)
              from hr.one_time_pay o join hr.employee e on e.id = o.employee_id join hr.pay_component c on c.id = o.component_id
              where o.org_id = p_org and (o.run_id is null or o.month >= (v_m - interval '3 months')::date)), '[]'::jsonb),
    'holds', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'employee_id', h.employee_id, 'employee', e.full_name, 'code', e.code,
                'from_month', h.from_month, 'reason', h.reason, 'released_on', h.released_on) order by h.released_on nulls first, h.held_at desc)
              from hr.salary_hold h join hr.employee e on e.id = h.employee_id where h.org_id = p_org), '[]'::jsonb),
    'lop', coalesce((select jsonb_agg(jsonb_build_object('employee_id', l.employee_id, 'employee', e.full_name, 'code', e.code,
                'month', l.month, 'lop_days', l.lop_days, 'reason', l.reason) order by l.month desc, e.full_name)
              from hr.lop_override l join hr.employee e on e.id = l.employee_id where l.org_id = p_org and l.month >= (v_m - interval '3 months')::date), '[]'::jsonb));
end $$;

create or replace function hr.run_compare(p_run bigint)
returns table (employee_id bigint, code text, full_name text, prev_net numeric, net numeric, diff numeric, change text)
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'You cannot open this run'; end if;
  perform hr.log_view(r.org_id, 'payroll_compare', p_run::text, to_char(r.month, 'Mon YYYY'));
  return query
  with prev as (select distinct on (s.employee_id) s.employee_id as eid, s.net_pay
                from hr.payslip s join hr.payroll_run x on x.id = s.run_id
                where s.org_id = r.org_id and s.month = (r.month - interval '1 month')::date and x.status <> 'reversed'
                order by s.employee_id, (x.status in ('approved', 'paid')) desc, x.id desc),
  cur as (select s.employee_id as eid, s.net_pay from hr.payslip s where s.run_id = p_run)
  select coalesce(cur.eid, prev.eid), e.code, e.full_name, prev.net_pay, cur.net_pay, coalesce(cur.net_pay, 0) - coalesce(prev.net_pay, 0),
         case when prev.eid is null then 'new' when cur.eid is null then 'not in this run' else 'changed' end
  from cur full join prev on prev.eid = cur.eid
  join hr.employee e on e.id = coalesce(cur.eid, prev.eid)
  where cur.eid is null or prev.eid is null or cur.net_pay is distinct from prev.net_pay
  order by abs(coalesce(cur.net_pay, 0) - coalesce(prev.net_pay, 0)) desc, e.full_name;
end $$;

-- Totals only (what the account owner sees), by department and by place.
create or replace function hr.run_totals(p_run bigint)
returns table (dimension text, name text, employees bigint, gross numeric, deduction numeric, net numeric, employer_cost numeric)
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null then raise exception 'You cannot open this run'; end if;
  if not (hr._pay_manage(r.org_id)
          or (r.status in ('approved', 'paid') and (hr.has_role(r.org_id, 'accounts') or hr.has_role(r.org_id, 'owner')))) then
    raise exception 'You cannot open this run';
  end if;
  perform hr.log_view(r.org_id, 'payroll_totals', p_run::text, to_char(r.month, 'Mon YYYY'));
  return query
  select 'department', coalesce(s.snapshot ->> 'department', 'No department'), count(*), sum(s.gross_pay), sum(s.total_deduction), sum(s.net_pay), sum(s.employer_cost_amount)
    from hr.payslip s where s.run_id = p_run group by 2
  union all
  select 'location', coalesce(s.snapshot ->> 'location', 'No location'), count(*), sum(s.gross_pay), sum(s.total_deduction), sum(s.net_pay), sum(s.employer_cost_amount)
    from hr.payslip s where s.run_id = p_run group by 2
  order by 1, 2;
end $$;

-- The register: one row per payslip. Lines only when asked.
create or replace function hr.payroll_register(p_run bigint, p_lines boolean default false)
returns table (payslip_id bigint, employee_id bigint, code text, full_name text, department text, location text, designation text,
               paid_days numeric, lop_days numeric, gross numeric, deduction numeric, net numeric, employer_cost numeric, held boolean, lines jsonb)
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not (hr._pay_manage(r.org_id) or (r.status in ('approved', 'paid') and hr.has_role(r.org_id, 'accounts'))) then
    raise exception 'You cannot open this register';
  end if;
  perform hr.log_view(r.org_id, 'payroll_register', p_run::text, to_char(r.month, 'Mon YYYY'));
  return query
  select s.id, s.employee_id, s.snapshot ->> 'code', s.snapshot ->> 'name', s.snapshot ->> 'department', s.snapshot ->> 'location',
         s.snapshot ->> 'designation', s.paid_days, s.lop_days, s.gross_pay, s.total_deduction, s.net_pay, s.employer_cost_amount,
         exists (select 1 from hr.salary_hold h where h.employee_id = s.employee_id and h.released_on is null and h.from_month <= r.month),
         case when p_lines then (select jsonb_agg(jsonb_build_object('code', l.code, 'label', l.label, 'kind', l.kind, 'amount', l.amount,
                                   'arrears', l.arrears_month) order by l.sort, l.id) from hr.payslip_line l where l.payslip_id = s.id) end
  from hr.payslip s where s.run_id = p_run order by s.snapshot ->> 'name';
end $$;

create or replace function hr._csv(p text) returns text language sql immutable as $$
  select case when p is null then '' else
    case when p ~ '[",\r\n]' or p ~ '^[=+@-]' then '"' || replace(case when p ~ '^[=+@-]' then '''' || p else p end, '"', '""') || '"' else p end end
$$;

-- The whole register as CSV text, built here (nothing is computed on the web server).
create or replace function hr.register_csv(p_run bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_e text[]; v_d text[]; v_head text; v_body text;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not (hr._pay_manage(r.org_id) or (r.status in ('approved', 'paid') and hr.has_role(r.org_id, 'accounts'))) then
    raise exception 'You cannot download this register';
  end if;
  select coalesce(array_agg(x.code order by x.s, x.code), '{}') into v_e from
    (select l.code, min(l.sort) s from hr.payslip_line l join hr.payslip p on p.id = l.payslip_id where p.run_id = p_run and l.kind = 'earning' group by l.code) x;
  select coalesce(array_agg(x.code order by x.s, x.code), '{}') into v_d from
    (select l.code, min(l.sort) s from hr.payslip_line l join hr.payslip p on p.id = l.payslip_id where p.run_id = p_run and l.kind = 'deduction' group by l.code) x;
  v_head := 'Code,Name,Department,Location,Designation,Paid days,LOP days'
    || coalesce((select ',' || string_agg(hr._csv(c), ',' order by o) from unnest(v_e) with ordinality t(c, o)), '')
    || ',Gross' || coalesce((select ',' || string_agg(hr._csv(c), ',' order by o) from unnest(v_d) with ordinality t(c, o)), '')
    || ',Total deductions,Net pay,Employer contributions,Employer cost';
  select string_agg(
      concat_ws(',', hr._csv(s.snapshot ->> 'code'), hr._csv(s.snapshot ->> 'name'), hr._csv(s.snapshot ->> 'department'), hr._csv(s.snapshot ->> 'location'),
                hr._csv(s.snapshot ->> 'designation'), s.paid_days::text, s.lop_days::text,
                (select string_agg(coalesce((select sum(l.amount) from hr.payslip_line l where l.payslip_id = s.id and l.code = c and l.kind = 'earning'), 0)::text, ',' order by o)
                   from unnest(v_e) with ordinality t(c, o)),
                s.gross_pay::text,
                (select string_agg(coalesce((select sum(l.amount) from hr.payslip_line l where l.payslip_id = s.id and l.code = c and l.kind = 'deduction'), 0)::text, ',' order by o)
                   from unnest(v_d) with ordinality t(c, o)),
                s.total_deduction::text, s.net_pay::text,
                (s.employer_cost_amount - s.gross_pay)::text, s.employer_cost_amount::text), E'\n' order by s.snapshot ->> 'name')
    into v_body from hr.payslip s where s.run_id = p_run;
  perform hr.log_export(r.org_id, 'payroll_register', r.employee_count);
  return v_head || E'\n' || coalesce(v_body, '');
end $$;

-- One payslip (print view, self-service). Logged each time.
create or replace function hr.payslip_get(p_payslip bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s hr.payslip; r hr.payroll_run; v_org text; v_note text;
begin
  select * into s from hr.payslip where id = p_payslip;
  if not found then raise exception 'Payslip not found'; end if;
  select * into r from hr.payroll_run where id = s.run_id;
  if auth.uid() is null or not hr._slip_ok(s.org_id, s.employee_id, r.status) then
    -- refused: logged, and nothing is returned (a raise would roll the log entry back)
    perform hr.log_event(s.org_id, 'refused', 'refused', 'payslip', s.employee_id::text, null);
    return null;
  end if;
  perform hr.require_pay_access(s.org_id, s.employee_id, 'payslip');
  select o.name into v_org from core.organisation o where o.id = s.org_id;
  select ps.payslip_note into v_note from hr.payroll_setting ps where ps.org_id = s.org_id;
  return jsonb_build_object(
    'id', s.id, 'org', v_org, 'note', v_note, 'month', s.month, 'run_status', r.status, 'employee_id', s.employee_id,
    'snapshot', s.snapshot, 'days_in_month', s.days_in_month, 'paid_days', s.paid_days, 'lop_days', s.lop_days, 'unpaid_days', s.unpaid_days,
    'gross', s.gross_pay, 'deduction', s.total_deduction, 'net', s.net_pay, 'employer_cost', s.employer_cost_amount,
    'notes', s.notes,
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'label', l.label, 'kind', l.kind, 'amount', l.amount, 'arrears', l.arrears_month)
                                        order by l.sort, l.id), '[]'::jsonb) from hr.payslip_line l where l.payslip_id = s.id));
end $$;

create or replace function hr.my_payslips(p_org uuid)
returns table (payslip_id bigint, month date, gross numeric, net numeric, status text)
language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org);
begin
  if auth.uid() is null or v_emp is null then raise exception 'You do not have an employee record here'; end if;
  perform hr.log_view(p_org, 'my_payslips', v_emp::text, 'My payslips');
  return query
  select s.id, s.month, s.gross_pay, s.net_pay, r.status
  from hr.payslip s join hr.payroll_run r on r.id = s.run_id
  where s.org_id = p_org and s.employee_id = v_emp and r.status in ('approved', 'paid')
  order by s.month desc, s.id desc;
end $$;

-- Payslips of one person for payroll / HR Head (employee page).
create or replace function hr.payslips_of(p_employee bigint)
returns table (payslip_id bigint, month date, gross numeric, net numeric, status text)
language plpgsql security definer set search_path = '' as $$
declare e hr.employee;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not (hr._pay_manage(e.org_id)) then raise exception 'You cannot see salaries'; end if;
  perform hr.require_pay_access(e.org_id, p_employee, 'payslip');
  return query
  select s.id, s.month, s.gross_pay, s.net_pay, r.status
  from hr.payslip s join hr.payroll_run r on r.id = s.run_id
  where s.employee_id = p_employee and r.status <> 'reversed' order by s.month desc;
end $$;

-- ============================================================ 16. bank file
-- Formats: generic, hdfc, icici, sbi, axis (common column layouts; check with
-- your bank's current template). Net pay of zero or less, held salaries and
-- people without bank details are left out and listed. Account numbers are
-- opened once for the whole file and the export is logged once.
create or replace function hr.bank_file(p_run bigint, p_format text default 'generic') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_key text; v_rows jsonb; v_content text; v_head text; v_skipped jsonb; v_total numeric; v_n integer;
        v_fmt text := lower(coalesce(p_format, 'generic')); v_narr text;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not (hr._pay_manage(r.org_id) or hr.has_role(r.org_id, 'accounts')) then raise exception 'You cannot create the bank file'; end if;
  if r.status not in ('approved', 'paid') then raise exception 'The bank file is made after the run is approved'; end if;
  if v_fmt not in ('generic', 'hdfc', 'icici', 'sbi', 'axis') then raise exception 'Unknown bank format'; end if;
  v_key := hr._org_key(r.org_id);
  drop table if exists pg_temp._bf;
  v_narr := 'Salary ' || to_char(r.month, 'Mon YYYY');
  create temp table _bf on commit drop as
  select s.employee_id as eid, s.snapshot ->> 'code' as code, coalesce(nullif(pr.account_holder, ''), s.snapshot ->> 'name') as holder,
         extensions.pgp_sym_decrypt(x.bank_account_enc, v_key) as acct, extensions.pgp_sym_decrypt(x.ifsc_enc, v_key) as ifsc,
         pr.bank_name as bank, s.net_pay as amt
  from hr.payslip s
  join hr.employee_secret x on x.employee_id = s.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
  left join hr.employee_private pr on pr.employee_id = s.employee_id
  where s.run_id = p_run and s.net_pay > 0
    and not exists (select 1 from hr.salary_hold h where h.employee_id = s.employee_id and h.released_on is null and h.from_month <= r.month);
  select coalesce(jsonb_agg(jsonb_build_object('code', s.snapshot ->> 'code', 'name', s.snapshot ->> 'name',
           'reason', case when s.net_pay <= 0 then 'Net pay is zero'
                          when exists (select 1 from hr.salary_hold h where h.employee_id = s.employee_id and h.released_on is null and h.from_month <= r.month) then 'Salary on hold'
                          else 'No bank details' end)), '[]'::jsonb)
    into v_skipped from hr.payslip s where s.run_id = p_run and s.employee_id not in (select eid from _bf);
  select count(*), coalesce(sum(amt), 0) into v_n, v_total from _bf;
  v_head := case v_fmt
    when 'generic' then 'Employee code,Beneficiary name,Account number,IFSC,Bank,Amount,Narration'
    when 'icici' then 'Beneficiary Name,Beneficiary Account No,IFSC,Amount,Remarks'
    when 'sbi' then 'Account Number,Beneficiary Name,IFSC,Amount,Narration'
    when 'axis' then 'Beneficiary Name,Beneficiary Account Number,IFSC,Amount,Payment Details,Employee Code'
    else null end;
  select string_agg(case v_fmt
      when 'generic' then concat_ws(',', hr._csv(b.code), hr._csv(b.holder), b.acct, b.ifsc, hr._csv(b.bank), to_char(b.amt, 'FM999999990.00'), hr._csv(v_narr))
      when 'hdfc' then concat_ws(',', 'N', b.acct, to_char(b.amt, 'FM999999990.00'), hr._csv(b.holder), b.ifsc, hr._csv(v_narr))
      when 'icici' then concat_ws(',', hr._csv(b.holder), b.acct, b.ifsc, to_char(b.amt, 'FM999999990.00'), hr._csv(v_narr))
      when 'sbi' then concat_ws(',', b.acct, hr._csv(b.holder), b.ifsc, to_char(b.amt, 'FM999999990.00'), hr._csv(v_narr))
      else concat_ws(',', hr._csv(b.holder), b.acct, b.ifsc, to_char(b.amt, 'FM999999990.00'), hr._csv(v_narr), hr._csv(b.code)) end,
    E'\n' order by b.code) into v_content from _bf b;
  drop table if exists pg_temp._bf;
  perform hr.log_export(r.org_id, 'bank_file', v_n);
  return jsonb_build_object('filename', 'salary-' || to_char(r.month, 'YYYY-MM') || '-' || v_fmt || '.csv',
                            'content', coalesce(case when v_head is null then '' else v_head || E'\n' end, '') || coalesce(v_content, ''),
                            'rows', v_n, 'total', v_total, 'skipped', v_skipped);
end $$;

-- ============================================================ 17. the payroll role's screen for statutory details
create or replace function hr.payroll_people(p_org uuid)
returns table (employee_id bigint, code text, full_name text, department text, location text, status text,
               uan text, esi_ip text, pan_masked text, bank_name text, bank_account_masked text, ifsc_masked text,
               pf_applicable boolean, esi_applicable boolean, pt_applicable boolean, gratuity_applicable boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._pay_view(p_org) then raise exception 'You cannot open this screen'; end if;
  perform hr.log_view(p_org, 'statutory_list', null, 'Payroll statutory details');
  return query
  select e.id, e.code, e.full_name, dp.name, lc.name, e.status, pr.uan, pr.esi_ip, pr.pan_masked, pr.bank_name, pr.bank_account_masked, pr.ifsc_masked,
         e.pf_applicable, e.esi_applicable, e.pt_applicable, e.gratuity_applicable
  from hr.employee e
  left join hr.department dp on dp.id = e.department_id
  left join hr.location lc on lc.id = e.location_id
  left join hr.employee_private pr on pr.employee_id = e.id
  where e.org_id = p_org and e.status <> 'left'
  order by e.full_name;
end $$;

-- Payroll keeps the numbers it needs for statutory work: UAN, ESI number and
-- which statutory schemes apply. PAN and bank details stay with HR and the
-- person (change requests), so the person who prepares pay cannot redirect it.
create or replace function hr.payroll_save_ids(p_employee bigint, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'You cannot change these details'; end if;
  perform hr._check_statutory(p_data - 'pan' - 'bank_account' - 'ifsc' - 'bank_name' - 'account_holder' - 'aadhaar_last4');
  insert into hr.employee_private (org_id, employee_id) values (e.org_id, e.id) on conflict do nothing;
  update hr.employee_private set
    uan = case when p_data ? 'uan' then nullif(btrim(p_data ->> 'uan'), '') else uan end,
    esi_ip = case when p_data ? 'esi_ip' then nullif(btrim(p_data ->> 'esi_ip'), '') else esi_ip end,
    updated_at = now(), updated_by = auth.uid()
  where employee_id = p_employee;
  update hr.employee set
    pf_applicable = coalesce((p_data ->> 'pf_applicable')::boolean, pf_applicable),
    esi_applicable = coalesce((p_data ->> 'esi_applicable')::boolean, esi_applicable),
    pt_applicable = coalesce((p_data ->> 'pt_applicable')::boolean, pt_applicable),
    gratuity_applicable = coalesce((p_data ->> 'gratuity_applicable')::boolean, gratuity_applicable)
  where id = p_employee;
  perform hr._pii_log(e.org_id, e.id, 'statutory_change');
end $$;

-- A clean view for a later link (journal entries): approved and paid runs by department.
create or replace view hr.v_payroll_journal with (security_invoker = true) as
select r.org_id, r.month, r.id as run_id, coalesce(s.snapshot ->> 'department', 'No department') as department,
       count(*) as employees, sum(s.gross_pay) as gross, sum(s.total_deduction) as deduction, sum(s.net_pay) as net, sum(s.employer_cost_amount) as employer_cost
from hr.payroll_run r join hr.payslip s on s.run_id = r.id
where r.status in ('approved', 'paid')
group by r.org_id, r.month, r.id, coalesce(s.snapshot ->> 'department', 'No department');

-- ============================================================ 18. grants
revoke all on hr.payroll_setting, hr.pay_component, hr.pay_structure, hr.structure_line, hr.pay_scale, hr.pay_matrix, hr.da_rate,
  hr.employee_pay, hr.employee_pay_line, hr.one_time_pay, hr.salary_hold, hr.lop_override, hr.payroll_run, hr.payslip, hr.payslip_line,
  hr.encashment_paid, hr.v_payroll_journal from public, anon, authenticated;
grant select on hr.payroll_setting, hr.pay_component, hr.pay_structure, hr.structure_line, hr.pay_scale, hr.pay_matrix, hr.da_rate, hr.payroll_run to authenticated;
grant select, insert, update, delete on hr.payroll_setting, hr.pay_component, hr.pay_structure, hr.structure_line, hr.pay_scale, hr.pay_matrix, hr.da_rate,
  hr.employee_pay, hr.employee_pay_line, hr.one_time_pay, hr.salary_hold, hr.lop_override, hr.payroll_run, hr.payslip, hr.payslip_line,
  hr.encashment_paid, hr.v_payroll_journal to service_role;

do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'hr'::regnamespace
             and p.proname in ('_pay_view', '_pay_manage', '_ensure_setting', '_sys_component', 'create_run', 'calculate_run', '_run_checks', 'run_checks',
               'submit_run', 'approve_run', 'send_back_run', 'mark_paid', 'reverse_run', 'delete_run', 'save_pay_setting', 'save_component',
               'save_structure', 'seed_pay_defaults', 'add_scale', 'save_matrix', 'add_da_rate', '_wage_check', 'assign_pay', 'add_one_time',
               'remove_one_time', 'hold_salary', 'release_salary', 'set_lop', '_slip_ok', 'pay_people', 'pay_history', 'pay_extras', 'run_compare',
               'run_totals', 'payroll_register', '_csv', 'register_csv', 'payslip_get', 'my_payslips', 'payslips_of', 'bank_file',
               'payroll_people', 'payroll_save_ids', '_pay_lines', '_pay_segments', '_entitled', '_arrears', 'statutory_for_run',
               '_stat_post_run', 'payslip_lock', 'payroll_run_guard', 'structure_line_guard', 'component_guard', 'history_guard', 'employee_pay_guard')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname in ('_ensure_setting', '_sys_component', '_run_checks', '_wage_check', '_slip_ok', '_pay_lines', '_pay_segments', '_entitled',
                     '_arrears', 'statutory_for_run', 'payslip_lock', 'payroll_run_guard', 'structure_line_guard', 'component_guard',
                     'history_guard', 'employee_pay_guard', '_csv', '_stat_post_run') then
      execute format('revoke all on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $g$;

commit;

notify pgrst, 'reload schema';
