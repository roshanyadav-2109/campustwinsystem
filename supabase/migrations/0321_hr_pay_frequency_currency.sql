-- 0321: pay frequency (monthly, semi-monthly, fortnightly, weekly), pay in another currency, ESI ceiling for a person with disability.
-- Design: a run covers one pay period of one frequency. The statutory ledger (hr.stat_ledger) stays one row per person per calendar month
-- (the month of the period end) and is rebuilt from the per-run rows in hr.stat_ledger_run, so every return and file reads the month total.
-- PF and ESI are worked on the month-to-date total (cumulative minus what earlier periods already took); PT and LWF fall in the last period of the month;
-- TDS is the annual projection spread over the pay periods left in the year. Statutory figures are always in rupees.
begin;

-- ---------------------------------------------------------------- run and payslip periods
alter table hr.payroll_run add column if not exists frequency text not null default 'monthly',
  add column if not exists period_start date, add column if not exists period_end date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'payroll_run_frequency_check') then
    alter table hr.payroll_run add constraint payroll_run_frequency_check check (frequency in ('monthly', 'semi_monthly', 'fortnightly', 'weekly'));
  end if;
end $$;
alter table hr.payslip add column if not exists period_start date, add column if not exists period_end date,
  add column if not exists currency text not null default 'INR', add column if not exists fx_rate numeric(18, 8) not null default 1,
  add column if not exists gross_fx numeric, add column if not exists deduction_fx numeric, add column if not exists net_fx numeric;
alter table hr.payslip_line add column if not exists amount_fx numeric;
alter table hr.payslip_ledger add column if not exists prior_run_sig numeric not null default 0;

alter table hr.payroll_run disable trigger user;
alter table hr.payslip disable trigger user;
update hr.payroll_run set period_start = month, period_end = (month + interval '1 month - 1 day')::date where period_start is null;
update hr.payslip set period_start = month, period_end = (month + interval '1 month - 1 day')::date where period_start is null;
alter table hr.payroll_run enable trigger user;
alter table hr.payslip enable trigger user;
alter table hr.payroll_run alter column period_start set not null, alter column period_end set not null;
alter table hr.payslip alter column period_start set not null, alter column period_end set not null;

create or replace function hr.payroll_run_period_fill() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.period_start := coalesce(new.period_start, new.month);
  new.period_end := coalesce(new.period_end, (new.month + interval '1 month - 1 day')::date);
  return new;
end $$;
drop trigger if exists payroll_run_aa_period on hr.payroll_run;
create trigger payroll_run_aa_period before insert on hr.payroll_run for each row execute function hr.payroll_run_period_fill();

create or replace function hr.payslip_period_fill() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.period_start is null or new.period_end is null then
    select coalesce(new.period_start, r.period_start, new.month), coalesce(new.period_end, r.period_end, (new.month + interval '1 month - 1 day')::date)
      into new.period_start, new.period_end from hr.payroll_run r where r.id = new.run_id;
    new.period_start := coalesce(new.period_start, new.month);
    new.period_end := coalesce(new.period_end, (new.month + interval '1 month - 1 day')::date);
  end if;
  return new;
end $$;
drop trigger if exists payslip_aa_period on hr.payslip;
create trigger payslip_aa_period before insert on hr.payslip for each row execute function hr.payslip_period_fill();
create index if not exists payslip_period_idx on hr.payslip (org_id, employee_id, period_start, period_end);

-- ---------------------------------------------------------------- frequency per pay structure, currency and frequency per person
alter table hr.pay_structure add column if not exists pay_frequency text not null default 'monthly';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pay_structure_pay_frequency_check') then
    alter table hr.pay_structure add constraint pay_structure_pay_frequency_check check (pay_frequency in ('monthly', 'semi_monthly', 'fortnightly', 'weekly'));
  end if;
end $$;

create table if not exists hr.employee_pay_option (
  org_id uuid not null,
  employee_id bigint not null,
  pay_currency text not null default 'INR' check (pay_currency ~ '^[A-Z]{3}$'),
  pay_frequency text check (pay_frequency in ('monthly', 'semi_monthly', 'fortnightly', 'weekly')),   -- null: follow the pay structure
  fx_override numeric(18, 8) check (fx_override is null or fx_override > 0),                          -- optional fixed rate for this person
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (org_id, employee_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create table if not exists hr.payroll_run_fx (
  org_id uuid not null,
  run_id bigint not null references hr.payroll_run (id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$' and currency <> 'INR'),
  rate numeric(18, 8) not null check (rate > 0),   -- rupees per one unit of the currency
  note text check (note is null or char_length(note) <= 200),
  set_by uuid,
  set_at timestamptz not null default now(),
  primary key (run_id, currency)
);
alter table hr.employee_pay_option enable row level security;
alter table hr.payroll_run_fx enable row level security;
revoke all on hr.employee_pay_option, hr.payroll_run_fx from public, anon, authenticated;
grant select, insert, update, delete on hr.employee_pay_option, hr.payroll_run_fx to service_role;
do $$ begin
  perform hr.attach_write_guard('hr.employee_pay_option'), hr.attach_write_guard('hr.payroll_run_fx');
  perform hr.attach_audit('hr.employee_pay_option'), hr.attach_audit('hr.payroll_run_fx');
end $$;

-- ---------------------------------------------------------------- per-run statutory figures (the month row is their sum)
create table if not exists hr.stat_ledger_run (like hr.stat_ledger including defaults, run_id bigint not null references hr.payroll_run (id) on delete cascade, period_end date not null);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'hr.stat_ledger_run'::regclass and contype = 'p') then
    alter table hr.stat_ledger_run add primary key (run_id, employee_id);
  end if;
end $$;
create index if not exists stat_ledger_run_month_idx on hr.stat_ledger_run (org_id, employee_id, month);
alter table hr.stat_ledger_run enable row level security;
revoke all on hr.stat_ledger_run from public, anon, authenticated;
grant select, insert, update, delete on hr.stat_ledger_run to service_role;

-- ---------------------------------------------------------------- ESI: person with disability
alter table hr.employee_stat add column if not exists esi_disability boolean not null default false;
-- ESIC coverage page (esic.gov.in/coverage): wage limit Rs 21,000 from 1 Jan 2017, Rs 25,000 for persons with disability
insert into hr.stat_rate (code, effective_from, value, source)
values ('esi_wage_limit_disabled', '2017-01-01', 25000, 'ESIC coverage: Rs 25,000 a month for persons with disability (esic.gov.in/coverage)')
on conflict do nothing;

CREATE OR REPLACE FUNCTION hr.attendance_summary_range(p_org uuid, p_from date, p_to date)
 RETURNS TABLE(org_id uuid, employee_id bigint, month date, days_in_month integer, employed_days integer, working_days integer, holiday_days numeric, week_off_days numeric, present_days numeric, paid_leave_days numeric, lwp_days numeric, absent_days numeric, pending_days numeric, late_days integer, early_exit_days integer, payable_days numeric, month_complete boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with m as (select p_from as m1, p_to as m2),
  pl as (select p.* from m, hr.day_plan(p_org, m.m1, m.m2) p),
  lv as (
    select ld.employee_id, ld.day,
           coalesce(sum(ld.fraction) filter (where t.is_paid), 0) as paid, coalesce(sum(ld.fraction) filter (where not t.is_paid), 0) as unpaid
    from m
    join hr.leave_day ld on ld.org_id = p_org and ld.day between m.m1 and m.m2
    join hr.leave_request r on r.id = ld.request_id and r.status = 'approved'
    join hr.leave_type t on t.id = r.leave_type_id
    group by ld.employee_id, ld.day),
  x as (
    select pl.employee_id, pl.day, pl.plan, coalesce(lv.paid, 0) as lp, coalesce(lv.unpaid, 0) as lu,
           a.status as ast, coalesce(a.late_minutes, 0) as late, coalesce(a.early_exit_minutes, 0) as early
    from pl
    left join lv on lv.employee_id = pl.employee_id and lv.day = pl.day
    left join hr.attendance a on a.org_id = p_org and a.employee_id = pl.employee_id and a.day = pl.day),
  y as (
    select x.*, case when x.plan = 'work' then greatest(1 - x.lp - x.lu, 0) else 0 end as rem from x),
  z as (
    select y.*,
      case when y.rem > 0 then least(y.rem, case y.ast when 'present' then 1 when 'on_duty' then 1 when 'half_day' then 0.5 else 0 end) else 0 end as pres,
      case when y.rem > 0 and y.ast = 'on_leave' then y.rem else 0 end as ml,
      case when y.rem > 0 and y.ast in ('holiday', 'week_off') then y.rem else 0 end as mo
    from y),
  w as (select z.*, greatest(z.rem - z.pres - z.ml - z.mo, 0) as open from z)
  select p_org, w.employee_id, (select m1 from m), ((select m2 from m) - (select m1 from m) + 1)::int,
         count(*)::int, (count(*) filter (where w.plan = 'work'))::int,
         (count(*) filter (where w.plan = 'holiday' and w.lp + w.lu = 0) + sum(w.mo))::numeric,
         (count(*) filter (where w.plan = 'week_off' and w.lp + w.lu = 0))::numeric,
         sum(w.pres)::numeric, (sum(w.lp) + sum(w.ml))::numeric,
         (sum(w.lu) + sum(case when w.day < hr.today() then w.open else 0 end))::numeric,
         sum(case when w.day < hr.today() then w.open else 0 end)::numeric,
         sum(case when w.day >= hr.today() then w.open else 0 end)::numeric,
         (count(*) filter (where w.plan = 'work' and w.late > 0))::int,
         (count(*) filter (where w.plan = 'work' and w.early > 0))::int,
         (count(*) filter (where w.plan = 'holiday' and w.lp + w.lu = 0) + sum(w.mo)
          + count(*) filter (where w.plan = 'week_off' and w.lp + w.lu = 0) + sum(w.pres) + sum(w.lp) + sum(w.ml))::numeric,
         (select m2 from m) < hr.today()
  from w group by w.employee_id
$function$;

create or replace function hr.attendance_summary_core(p_org uuid, p_month date)
 returns table(org_id uuid, employee_id bigint, month date, days_in_month integer, employed_days integer, working_days integer, holiday_days numeric, week_off_days numeric, present_days numeric, paid_leave_days numeric, lwp_days numeric, absent_days numeric, pending_days numeric, late_days integer, early_exit_days integer, payable_days numeric, month_complete boolean)
 language sql stable security definer set search_path to ''
as $f$ select * from hr.attendance_summary_range(p_org, date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month - 1 day')::date) $f$;
revoke all on function hr.attendance_summary_range(uuid, date, date) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION hr._stat_calc(p_org uuid, p_month date, p_employee bigint, p_lines jsonb, p_ctx jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pp record; v_per boolean := p_ctx is not null; v_last boolean := coalesce((p_ctx ->> 'last')::boolean, true); v_pl integer := coalesce((p_ctx ->> 'periods_left')::integer, 1); v_ml integer;
  m1 date := date_trunc('month', p_month)::date;
  m_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  e record; es hr.employee_stat; ss hr.stat_setting; dd hr.tax_declaration;
  v_oneoff text[]; v_rule boolean;
  gross numeric; w_pf numeric; w_esi numeric; basic_c numeric; hra_c numeric; tax_reg numeric; tax_one numeric;
  lns jsonb := '[]'::jsonb; notes text[] := '{}'; led jsonb := '{}'::jsonb; taxj jsonb := null;
  -- PF
  epf_wage numeric := 0; eps_wage numeric := 0; edli_wage numeric := 0; pf_ee numeric := 0; vpf numeric := 0; eps_amt numeric := 0; epf_er numeric := 0;
  edli numeric := 0; adm numeric := 0; er_total numeric; eps_ok boolean;
  -- ESI
  esi_ee numeric := 0; esi_er numeric := 0; esi_cov boolean; lim numeric; ps date; prev_cov boolean;
  -- PT, LWF
  pt numeric := 0; lwf_ee numeric := 0; lwf_er numeric := 0; ptr hr.pt_rule; lr hr.lwf_rule; gkey text; wage numeric; amt numeric; spec numeric;
  hs date; hn int; hsum numeric; cap numeric;
  -- tax
  fy date; fy_end date; m_left int; y record; reg text; t_proj numeric; ded jsonb; inc numeric; ann_tax numeric; tds numeric := 0; rd numeric;
  ann_pf numeric; ann_pt numeric; ann_basic numeric; ann_hra numeric; remaining numeric;
  ob hr.opening_balance; ob_pf numeric := 0; ob_pt numeric := 0; ob_n integer := 0; v_perq numeric := 0; v_perq_fut numeric := 0; v_ff_tx numeric := 0; v_ff_td numeric := 0;   -- 0289: loan perquisite, opening balances
  pset hr.payroll_setting; gross_rule numeric; v_pct numeric; nps_c numeric; w_esi_rate numeric; gross_rate numeric; pf_rate numeric; w_cov numeric; ann_nps numeric; v_band text;
begin
  if auth.uid() is not null and not hr.can_see_pay(p_org, p_employee) then raise exception 'You cannot see salary figures'; end if;
  select x.*, coalesce(l.state, st.default_state) as pstate into e
    from hr.employee x left join hr.location l on l.org_id = x.org_id and l.id = x.location_id
    left join hr.settings st on st.org_id = x.org_id
   where x.org_id = p_org and x.id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  select * into es from hr.employee_stat where org_id = p_org and employee_id = p_employee;
  select * into ss from hr.stat_setting where org_id = p_org;
  v_oneoff := coalesce(ss.oneoff_codes, array['BONUS', 'ARREARS', 'ENCASH', 'ONEOFF', 'INCENTIVE']);
  v_pct := coalesce((select s.wage_floor_percent from hr.payroll_setting s where s.org_id = p_org), 50) / 100;      -- B9: the one wage-rule setting (payroll settings); 0 turns the rule off
  v_rule := v_pct > 0;
  -- 0289: figures brought from the previous system for this year (only once the first month in Eternity has come)
  select * into ob from hr.opening_balance b where b.org_id = p_org and b.employee_id = p_employee and b.as_of <= m1
     and b.fy_start = (case when extract(month from m1) >= 4 then make_date(extract(year from m1)::int, 4, 1) else make_date(extract(year from m1)::int - 1, 4, 1) end);
  if found then
    ob_pf := ob.ytd_pf; ob_pt := ob.ytd_pt;
    ob_n := (extract(year from ob.as_of)::int - extract(year from ob.fy_start)::int) * 12 + extract(month from ob.as_of)::int - extract(month from ob.fy_start)::int;
  end if;
  select coalesce(sum(x.amount), 0) into v_perq from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(kind text, amount numeric) where x.kind = 'perquisite';

  select coalesce(sum(x.amount) filter (where x.kind = 'earning'), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.pf_wage, false)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.esi_wage, false)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and (x.role in ('basic', 'da') or (x.role is null and x.code in ('BASIC', 'DA')))), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and (x.role = 'hra' or (x.role is null and x.code = 'HRA'))), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.taxable, false) and coalesce(x.source, 'pay') = 'pay' and x.code <> all (v_oneoff)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.taxable, false) and (coalesce(x.source, 'pay') <> 'pay' or x.code = any (v_oneoff))), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and x.role = 'nps_er' and coalesce(x.source, 'pay') = 'pay'), 0),
         sum(x.amount) filter (where x.kind = 'rate' and x.code = 'ESI_RATE'),
         sum(x.amount) filter (where x.kind = 'rate' and x.code = 'GROSS_RATE'),
         sum(x.amount) filter (where x.kind = 'rate' and x.code = 'PF_RATE'),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.source, 'pay') = 'pay' and x.code <> all (array['REIMB', 'ENCASH', 'LEAVE_ENC'])), 0)
    into gross, w_pf, w_esi, basic_c, hra_c, tax_reg, tax_one, nps_c, w_esi_rate, gross_rate, pf_rate, gross_rule
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb))
         as x(code text, kind text, amount numeric, pf_wage boolean, esi_wage boolean, taxable boolean, source text, role text);

  -- Labour codes: if pay left out of "wages" is more than half of the total, the excess counts as wages.
  -- the rule looks at regular pay only: reimbursements, one-time pay, encashment and arrears are not part of the total it tests
  if v_rule and gross_rule > 0 and w_pf < gross_rule * v_pct then
    notes := notes || format('Labour codes %s%% rule: Rs %s of excluded pay counted as wages', round(v_pct * 100), round(gross_rule * v_pct - w_pf, 2));
    w_pf := gross_rule * v_pct;
  end if;
  if v_rule and gross_rule > 0 and w_esi < gross_rule * v_pct then
    w_esi := gross_rule * v_pct;
  end if;

  -- 0321: earlier pay periods of the same calendar month (cumulative-difference method: ceilings and ESI rounding work on the month total)
  select coalesce(sum(x.gross), 0) as g, coalesce(sum(x.code_wage), 0) as cw, coalesce(sum(x.pf_wage), 0) as pw, coalesce(sum(x.eps_wage), 0) as ew, coalesce(sum(x.edli_wage), 0) as dw,
         coalesce(sum(x.esi_wage), 0) as sw, coalesce(sum(x.pf_ee), 0) as pf_ee, coalesce(sum(x.vpf), 0) as vpf, coalesce(sum(x.eps_er), 0) as eps, coalesce(sum(x.epf_er), 0) as epf,
         coalesce(sum(x.edli_er), 0) as edli, coalesce(sum(x.pf_admin), 0) as adm, coalesce(sum(x.esi_ee), 0) as esie, coalesce(sum(x.esi_er), 0) as esir,
         coalesce(sum(x.taxable), 0) as tx, coalesce(sum(x.tds), 0) as tds, coalesce(sum(x.basic_amt), 0) as bs, coalesce(sum(x.hra_amt), 0) as hra, coalesce(sum(x.nps_er), 0) as nps
    into pp from hr.stat_ledger_run x join hr.payroll_run pr on pr.id = x.run_id
   where v_per and x.org_id = p_org and x.employee_id = p_employee and x.month = m1 and pr.status in ('approved', 'paid')
     and pr.id <> (p_ctx ->> 'run_id')::bigint and pr.period_end < (p_ctx ->> 'period_start')::date;

  -- ---------------------------------------------------------------- Provident Fund
  if e.pf_applicable and w_pf > 0 then
    epf_wage := case when coalesce(es.pf_wage_mode, 'ceiling') = 'actual' then w_pf + pp.cw else hr._capped('pf_wage_ceiling', w_pf + pp.cw, m1) end;
    eps_ok := coalesce(es.eps_member, true)
              and (e.date_of_birth is null or e.date_of_birth + make_interval(years => coalesce(hr.rate('eps_age_limit', m1), 58)::int) > m1);
    eps_wage := case when eps_ok then hr._capped('eps_wage_ceiling', w_pf + pp.cw, m1) else 0 end;
    edli_wage := hr._capped('edli_wage_ceiling', w_pf + pp.cw, m1);
    pf_ee := round(epf_wage * coalesce(hr.rate('pf_employee_pct', m1), 12) / 100) - pp.pf_ee;
    er_total := round(epf_wage * coalesce(hr.rate('pf_employer_pct', m1), 12) / 100);
    eps_amt := round(eps_wage * coalesce(hr.rate('eps_pct', m1), 8.33) / 100);
    epf_er := er_total - eps_amt - pp.epf; eps_amt := eps_amt - pp.eps;
    vpf := round((w_pf + pp.cw) * coalesce(es.vpf_pct, 0) / 100) - pp.vpf;
    edli := round(edli_wage * coalesce(hr.rate('edli_pct', m1), 0.5) / 100, 2) - pp.edli;
    adm := round(epf_wage * coalesce(hr.rate('pf_admin_pct', m1), 0.5) / 100, 2) - pp.adm;
    epf_wage := epf_wage - pp.pw; eps_wage := eps_wage - pp.ew; edli_wage := edli_wage - pp.dw;
    if not eps_ok then notes := notes || 'EPS does not apply (not a member or past the age limit): the whole employer 12% goes to EPF'::text; end if;
    if pf_ee > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_EE', 'label', 'Provident Fund (employee)', 'kind', 'deduction', 'amount', pf_ee)); end if;
    if vpf > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'VPF', 'label', 'Voluntary Provident Fund', 'kind', 'deduction', 'amount', vpf)); end if;
    if epf_er > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_ER', 'label', 'Provident Fund (employer, EPF share)', 'kind', 'employer', 'amount', epf_er)); end if;
    if eps_amt > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'EPS_ER', 'label', 'Pension (employer, EPS share)', 'kind', 'employer', 'amount', eps_amt)); end if;
    if edli > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'EDLI_ER', 'label', 'EDLI (employer)', 'kind', 'employer', 'amount', edli)); end if;
    if adm > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_ADMIN', 'label', 'PF admin charge (employer)', 'kind', 'employer', 'amount', adm)); end if;
  end if;

  -- ---------------------------------------------------------------- ESI
  if e.esi_applicable and w_esi > 0 then
    lim := coalesce(case when coalesce(es.esi_disability, false) then hr.rate('esi_wage_limit_disabled', m1) end, hr.rate('esi_wage_limit', m1));   -- 0321: higher ceiling for a person with disability
    ps := case when extract(month from m1) between 4 and 9 then make_date(extract(year from m1)::int, 4, 1)
               when extract(month from m1) >= 10 then make_date(extract(year from m1)::int, 10, 1)
               else make_date(extract(year from m1)::int - 1, 10, 1) end;
    select l.esi_covered into prev_cov from hr.stat_ledger l
     where l.org_id = p_org and l.employee_id = p_employee and l.month >= ps and l.month < m1 and l.esi_covered is not null
     order by l.month limit 1;
    -- 0289: ESI paid before the switch in the same April-September period means the person is already covered (October-March cannot be told from a year-to-date total)
    -- 0301: the same holds for October-March (the file gives the ESI wage of that period); the opening figure is the earliest, so it wins
    if ob.id is not null and ob.as_of > ps
       and coalesce(case when ps = ob.fy_start then coalesce(ob.esi_apr_sep, ob.ytd_esi)
                         when ps = (ob.fy_start + interval '6 months')::date then ob.esi_oct_mar end, 0) > 0 then prev_cov := true; end if;
    -- C1: coverage follows the wage RATE (full-month ESI wages), not what was earned this month; contributions are on what was earned
    w_cov := case when w_esi_rate is null then w_esi + pp.sw
                  else greatest(w_esi_rate, case when v_rule then coalesce(gross_rate, 0) * v_pct else 0 end) end;
    esi_cov := coalesce(prev_cov, w_cov <= lim);
    if esi_cov then
      esi_ee := ceil((w_esi + pp.sw) * coalesce(hr.rate('esi_employee_pct', m1), 0.75) / 100) - pp.esie;
      esi_er := ceil((w_esi + pp.sw) * coalesce(hr.rate('esi_employer_pct', m1), 3.25) / 100) - pp.esir;
      if w_cov > lim then notes := notes || 'ESI continues to the end of the contribution period although wages are above the limit'::text; end if;
      lns := lns || jsonb_build_array(jsonb_build_object('code', 'ESI_EE', 'label', 'ESI (employee)', 'kind', 'deduction', 'amount', esi_ee),
                                      jsonb_build_object('code', 'ESI_ER', 'label', 'ESI (employer)', 'kind', 'employer', 'amount', esi_er));
    else
      notes := notes || 'ESI does not apply in this contribution period (wages above the limit)'::text;
    end if;
  end if;

  -- ---------------------------------------------------------------- Professional Tax
  fy := case when extract(month from m1) >= 4 then make_date(extract(year from m1)::int, 4, 1) else make_date(extract(year from m1)::int - 1, 4, 1) end;
  fy_end := (fy + interval '1 year')::date;
  select coalesce(sum(l.taxable), 0) as taxable, coalesce(sum(l.tds), 0) as tds, coalesce(sum(l.pt), 0) as pt,
         coalesce(sum(l.pf_ee + l.vpf), 0) as pf, count(*)::int as n, coalesce(sum(l.basic_amt), 0) as basic, coalesce(sum(l.hra_amt), 0) as hra, coalesce(sum(l.nps_er), 0) as nps
    into y from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= fy and l.month < m1;
  -- 0301: a settlement of this same month (approved before this run): its income and tax count in the projection
  select coalesce(sum(ff.ledger_taxable), 0), coalesce(sum(ff.ledger_tds), 0) into v_ff_tx, v_ff_td from hr.full_final ff
   where ff.org_id = p_org and ff.employee_id = p_employee and ff.ledger_month = m1 and (ff.ledger_tds > 0 or ff.ledger_taxable > 0) and ff.status in ('approved', 'paid');
  if e.pt_applicable and gross + pp.g > 0 and v_last then
    if e.pstate is null then
      notes := notes || 'No work state is set, so Professional Tax was not deducted'::text;
    else
      select * into ptr from hr.pt_rule r where lower(r.state) = lower(e.pstate) and r.effective_from <= m_end order by r.effective_from desc limit 1;
      if not found then
        notes := notes || format('No Professional Tax slab is loaded for %s, so none was deducted', e.pstate);
      elsif ptr.levies then
        gkey := case when exists (select 1 from hr.pt_slab s where s.rule_id = ptr.id and s.gender = lower(coalesce(e.gender, ''))) then lower(e.gender) else 'any' end;
        wage := null;
        if ptr.frequency = 'monthly' then wage := gross + pp.g;
        elsif extract(month from m1)::int = any (ptr.collect_months) then
          hs := (m1 - interval '5 months')::date;
          select count(*), coalesce(sum(l.gross), 0) into hn, hsum from hr.stat_ledger l
           where l.org_id = p_org and l.employee_id = p_employee and l.month >= hs and l.month < m1;
          wage := hsum + gross + pp.g;      -- C4: the half-year's actual earnings, not an average times six
          -- 0301: months of this half-year paid before the switch (opening figures)
          if ob.id is not null and ob.as_of > hs then
            wage := wage + case when hs <= ob.fy_start then ob.ytd_gross
                                when hs = (ob.fy_start + interval '6 months')::date then coalesce(ob.gross_oct_mar, 0) else 0 end;
          end if;
        end if;
        if wage is not null then
          select s.amount, s.special_amount into amt, spec from hr.pt_slab s
           where s.rule_id = ptr.id and s.gender = gkey and wage >= s.wage_from and (s.wage_below is null or wage < s.wage_below);
          if ptr.special_month is not null and extract(month from m1)::int = ptr.special_month and spec is not null then amt := spec; end if;
          cap := ptr.annual_cap;
          pt := greatest(least(coalesce(amt, 0), cap - y.pt - ob_pt), 0);   -- 0289: the yearly cap counts tax paid before the switch
          if pt > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PT', 'label', 'Professional Tax', 'kind', 'deduction', 'amount', pt)); end if;
        end if;
      end if;
    end if;
  end if;

  -- ---------------------------------------------------------------- Labour Welfare Fund
  if coalesce(es.lwf_applicable, true) and e.pstate is not null and gross + pp.g > 0 and v_last then
    select * into lr from hr.lwf_rule r where lower(r.state) = lower(e.pstate) and r.effective_from <= m_end order by r.effective_from desc limit 1;
    if found and (lr.frequency = 'monthly' or extract(month from m1)::int = any (lr.collect_months)) then
      lwf_ee := case when lr.employee_pct is not null then round(least((gross + pp.g) * lr.employee_pct / 100, coalesce(lr.employee_cap, 1e12)), 2) else lr.employee_amount end; lwf_er := case when lr.employer_pct is not null then round(least((gross + pp.g) * lr.employer_pct / 100, coalesce(lr.employer_cap, 1e12)), 2) else lr.employer_amount end;
      if lwf_ee > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'LWF_EE', 'label', 'Labour Welfare Fund (employee)', 'kind', 'deduction', 'amount', lwf_ee)); end if;
      if lwf_er > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'LWF_ER', 'label', 'Labour Welfare Fund (employer)', 'kind', 'employer', 'amount', lwf_er)); end if;
    end if;
  end if;

  -- ---------------------------------------------------------------- Income tax (TDS)
  if tax_reg + tax_one > 0 then
    select * into dd from hr.tax_declaration where org_id = p_org and employee_id = p_employee and fy_start = fy;
    reg := coalesce(dd.regime, 'new');
    m_left := (extract(year from fy_end)::int - extract(year from m1)::int) * 12 + extract(month from fy_end)::int - extract(month from m1)::int;
    if e.date_of_leaving is not null and e.date_of_leaving >= m1 and e.date_of_leaving < fy_end then
      m_left := least(m_left, (extract(year from e.date_of_leaving)::int - extract(year from m1)::int) * 12
                              + extract(month from e.date_of_leaving)::int - extract(month from m1)::int + 1);
    end if;
    m_left := greatest(m_left, 1);
    v_ml := m_left;
    if v_per then
      v_ml := v_pl;
      if e.date_of_leaving is not null and e.date_of_leaving >= (p_ctx ->> 'period_end')::date and e.date_of_leaving < fy_end then
        v_ml := least(v_ml, ((e.date_of_leaving - (p_ctx ->> 'period_end')::date) / coalesce((p_ctx ->> 'step')::integer, 7)) + 1);
      end if;
      v_ml := greatest(v_ml, 1);
    end if;
    v_perq_fut := hr._loan_perq_future(p_org, p_employee, (m1 + interval '1 month')::date, fy_end);   -- 0289: the benefit still to come this year (it shrinks with the balance)
    t_proj := coalesce(dd.prev_income, 0) + y.taxable + pp.tx + v_ff_tx + tax_reg * v_ml + tax_one + v_perq + v_perq_fut;
    ann_pf := y.pf + ob_pf + pp.pf_ee + pp.vpf + (pf_ee + vpf) * v_ml;   -- 0289: opening PF, PT and months
    ann_pt := y.pt + ob_pt + pt * m_left;
    ann_basic := case when v_per then y.basic + pp.bs + basic_c * v_ml else basic_c * (m_left + y.n + ob_n) end;
    ann_hra := case when v_per then y.hra + pp.hra + hra_c * v_ml else hra_c * (m_left + y.n + ob_n) end;
    ann_nps := y.nps + pp.nps + nps_c * v_ml;
    v_band := case when e.date_of_birth is null then 'all' when e.date_of_birth + interval '80 years' < fy_end then 'super'
                   when e.date_of_birth + interval '60 years' < fy_end then 'senior' else 'all' end;
    ded := hr._tax_deductions(p_org, p_employee, fy, reg, ann_pf, ann_pt, ann_basic, ann_hra, ann_nps);
    rd := coalesce(hr.rate('tax_round_to', fy), 0);
    inc := greatest(t_proj - (ded ->> 'total')::numeric, 0);
    if rd > 1 then inc := round(inc / rd) * rd; end if;
    ann_tax := hr.income_tax(fy, reg, inc, v_band);
    remaining := ann_tax - coalesce(dd.prev_tds, 0) - y.tds - pp.tds - v_ff_td;
    tds := greatest(round(remaining / v_ml), 0);
    taxj := jsonb_build_object('regime', reg, 'months_left', v_ml, 'projected_income', t_proj, 'deductions', ded, 'taxable_income', inc,
                               'annual_tax', ann_tax, 'already_deducted', coalesce(dd.prev_tds, 0) + y.tds + pp.tds + v_ff_td, 'tds', tds);
    if tds > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'TDS', 'label', 'Income tax (TDS)', 'kind', 'deduction', 'amount', tds)); end if;
  end if;

  led := jsonb_build_object('state', e.pstate, 'gross', gross, 'code_wage', w_pf, 'basic_amt', basic_c, 'hra_amt', hra_c,
    'pf_wage', epf_wage, 'eps_wage', eps_wage, 'edli_wage', edli_wage, 'esi_wage', case when esi_cov then w_esi else 0 end,
    'taxable', tax_reg + tax_one + v_perq, 'pf_ee', pf_ee, 'vpf', vpf, 'eps_er', eps_amt, 'epf_er', epf_er, 'edli_er', edli, 'pf_admin', adm,
    'esi_ee', esi_ee, 'esi_er', esi_er, 'esi_covered', esi_cov, 'pt', pt, 'lwf_ee', lwf_ee, 'lwf_er', lwf_er, 'tds', tds,
    'wage_rate', case when pf_rate is null then w_pf else greatest(pf_rate, case when v_rule then coalesce(gross_rate, 0) * v_pct else 0 end) end,
    'nps_er', nps_c);
  return jsonb_build_object('lines', lns, 'notes', to_jsonb(notes), 'ledger', led, 'tax', taxj);
end $function$;

create or replace function hr._stat_calc(p_org uuid, p_month date, p_employee bigint, p_lines jsonb) returns jsonb
 language sql stable security definer set search_path to '' as $f$ select hr._stat_calc(p_org, p_month, p_employee, p_lines, null::jsonb) $f$;
create or replace function hr.statutory_for_run(p_org uuid, p_month date, p_employee bigint, p_lines jsonb, p_ctx jsonb) returns jsonb
 language sql stable security definer set search_path to '' as $f$
  select jsonb_build_object('lines', c -> 'lines', 'notes', c -> 'notes', 'ledger', c -> 'ledger') from (select hr._stat_calc(p_org, p_month, p_employee, p_lines, p_ctx) c) x $f$;
revoke all on function hr._stat_calc(uuid, date, bigint, jsonb, jsonb), hr.statutory_for_run(uuid, date, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function hr._stat_calc(uuid, date, bigint, jsonb, jsonb), hr.statutory_for_run(uuid, date, bigint, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------- helpers
create or replace function hr._emp_freq(p_org uuid, p_emp bigint, p_on date) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(o.pay_frequency, st.pay_frequency, 'monthly')
    from (select 1) x
    left join hr.employee_pay_option o on o.org_id = p_org and o.employee_id = p_emp
    left join lateral (select ps.pay_frequency from hr.employee_pay ep join hr.pay_structure ps on ps.id = ep.structure_id
                        where ep.org_id = p_org and ep.employee_id = p_emp and ep.effective_from <= p_on
                        order by ep.effective_from desc limit 1) st on true
$$;

-- a signature of what earlier periods of the same month posted for this person (approval checks it has not changed)
create or replace function hr._mtd_sig(p_org uuid, p_month date, p_emp bigint, p_start date, p_run bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(coalesce(x.gross, 0) + coalesce(x.taxable, 0) + coalesce(x.tds, 0) + coalesce(x.pf_ee, 0) + coalesce(x.vpf, 0) + coalesce(x.esi_wage, 0) + 7), 0)
    from hr.stat_ledger_run x join hr.payroll_run pr on pr.id = x.run_id
   where x.org_id = p_org and x.employee_id = p_emp and x.month = p_month and pr.status in ('approved', 'paid') and pr.period_end < p_start and pr.id <> p_run
$$;

-- rebuild the month row of the statutory ledger from the per-run rows of live (approved or paid) runs, then add settlements back
create or replace function hr._stat_roll(p_org uuid, p_month date, p_emps bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare m1 date := date_trunc('month', p_month)::date;
begin
  delete from hr.stat_ledger where org_id = p_org and month = m1 and employee_id = any (coalesce(p_emps, '{}'));
  insert into hr.stat_ledger (org_id, employee_id, month, state, gross, code_wage, basic_amt, hra_amt, pf_wage, eps_wage, edli_wage, esi_wage, taxable,
      pf_ee, vpf, eps_er, epf_er, edli_er, pf_admin, esi_ee, esi_er, esi_covered, pt, lwf_ee, lwf_er, tds, paid_days, ncp_days, posted_by, wage_rate, nps_er)
  select x.org_id, x.employee_id, m1, (array_agg(x.state order by x.period_end desc))[1], sum(x.gross), sum(x.code_wage), sum(x.basic_amt), sum(x.hra_amt),
         sum(x.pf_wage), sum(x.eps_wage), sum(x.edli_wage), sum(x.esi_wage), sum(x.taxable), sum(x.pf_ee), sum(x.vpf), sum(x.eps_er), sum(x.epf_er), sum(x.edli_er),
         sum(x.pf_admin), sum(x.esi_ee), sum(x.esi_er), bool_or(x.esi_covered), sum(x.pt), sum(x.lwf_ee), sum(x.lwf_er), sum(x.tds), sum(x.paid_days), sum(x.ncp_days),
         (array_agg(x.posted_by order by x.period_end desc))[1], (array_agg(x.wage_rate order by x.period_end desc))[1], sum(x.nps_er)
    from hr.stat_ledger_run x join hr.payroll_run pr on pr.id = x.run_id and pr.status in ('approved', 'paid')
   where x.org_id = p_org and x.month = m1 and x.employee_id = any (coalesce(p_emps, '{}'))
   group by x.org_id, x.employee_id;
  perform hr._ff_ledger_add(p_org, m1, p_emps);
end $$;
revoke all on function hr._emp_freq(uuid, bigint, date), hr._mtd_sig(uuid, date, bigint, date, bigint), hr._stat_roll(uuid, date, bigint[]) from public, anon, authenticated;

-- ---------------------------------------------------------------- start a pay-period run
create or replace function hr.create_period_run(p_org uuid, p_frequency text, p_start date, p_end date, p_location_ids bigint[] default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; v_m date;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can start a payroll run'; end if;
  if not hr.writable(p_org) then raise exception 'This organisation is read-only'; end if;
  if p_frequency not in ('semi_monthly', 'fortnightly', 'weekly') then raise exception 'Choose weekly, fortnightly or semi-monthly (monthly runs are started by month)'; end if;
  if p_start is null or p_end is null then raise exception 'Choose the pay period'; end if;
  if p_frequency = 'weekly' and p_end - p_start <> 6 then raise exception 'A weekly period is 7 days'; end if;
  if p_frequency = 'fortnightly' and p_end - p_start <> 13 then raise exception 'A fortnightly period is 14 days'; end if;
  if p_frequency = 'semi_monthly' and not ((extract(day from p_start) = 1 and extract(day from p_end) = 15 and date_trunc('month', p_start) = date_trunc('month', p_end))
       or (extract(day from p_start) = 16 and p_end = (date_trunc('month', p_start) + interval '1 month - 1 day')::date)) then
    raise exception 'A semi-monthly period is the 1st to the 15th or the 16th to the month end';
  end if;
  if p_location_ids is not null and cardinality(p_location_ids) = 0 then p_location_ids := null; end if;
  if p_location_ids is not null and exists (select 1 from unnest(p_location_ids) l where not exists (select 1 from hr.location x where x.id = l and x.org_id = p_org)) then
    raise exception 'Choose places of this organisation'; end if;
  v_m := date_trunc('month', p_end)::date;   -- the month of the period end: monthly ceilings, PT and returns follow it
  perform hr._ensure_setting(p_org);
  insert into hr.payroll_run (org_id, month, location_ids, note, prepared_by, frequency, period_start, period_end)
    values (p_org, v_m, p_location_ids, left(p_note, 300), auth.uid(), p_frequency, p_start, p_end) returning id into v;
  perform hr.log_event(p_org, 'change', 'created', 'payroll_run', v::text, p_frequency || ' ' || to_char(p_start, 'DD Mon') || ' to ' || to_char(p_end, 'DD Mon YYYY'));
  return v;
end $$;

-- ---------------------------------------------------------------- exchange rate per run
create or replace function hr.set_run_fx(p_run bigint, p_currency text, p_rate numeric, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; c text := upper(btrim(coalesce(p_currency, '')));
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'Only Payroll or the HR Head can set exchange rates'; end if;
  if r.status not in ('draft', 'calculated') then raise exception 'The run is %: the rate can no longer change', r.status; end if;
  if c !~ '^[A-Z]{3}$' or c = 'INR' then raise exception 'Give a currency code such as USD or AED'; end if;
  if p_rate is null or p_rate <= 0 then raise exception 'The rate (rupees for one unit) must be more than zero'; end if;
  insert into hr.payroll_run_fx (org_id, run_id, currency, rate, note, set_by) values (r.org_id, p_run, c, p_rate, left(p_note, 200), auth.uid())
    on conflict (run_id, currency) do update set rate = excluded.rate, note = excluded.note, set_by = excluded.set_by, set_at = now();
  if r.status = 'calculated' then update hr.payroll_run set status = 'draft' where id = p_run; end if;   -- the figures change: calculate again
  perform hr.log_event(r.org_id, 'change', 'fx_rate', 'payroll_run', p_run::text, c, null, jsonb_build_object('rate', p_rate));
end $$;

create or replace function hr.run_fx_get(p_run bigint) returns table(currency text, rate numeric, note text, set_at timestamptz, people bigint)
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._pay_view(r.org_id) then raise exception 'You cannot open this run'; end if;
  return query
  select o.pay_currency, f.rate, f.note, f.set_at, count(*)
    from hr.employee_pay_option o join hr.employee e on e.id = o.employee_id and e.org_id = o.org_id
    left join hr.payroll_run_fx f on f.run_id = p_run and f.currency = o.pay_currency
   where o.org_id = r.org_id and o.pay_currency <> 'INR' and e.date_of_joining <= r.period_end and (e.date_of_leaving is null or e.date_of_leaving >= r.period_start)
   group by o.pay_currency, f.rate, f.note, f.set_at order by 1;
end $$;

-- ---------------------------------------------------------------- per person: pay currency, frequency, fixed rate, ESI disability flag
create or replace function hr.set_pay_option(p_employee bigint, p_currency text, p_frequency text, p_fx_override numeric default null, p_esi_disability boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; c text := upper(btrim(coalesce(nullif(p_currency, ''), 'INR')));
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'Only Payroll or the HR Head can change this'; end if;
  if not hr.writable(e.org_id) then raise exception 'This organisation is read-only'; end if;
  if c !~ '^[A-Z]{3}$' then raise exception 'Give a currency code such as INR, USD or AED'; end if;
  if nullif(p_frequency, '') is not null and p_frequency not in ('monthly', 'semi_monthly', 'fortnightly', 'weekly') then raise exception 'Unknown pay frequency'; end if;
  if p_fx_override is not null and (p_fx_override <= 0 or c = 'INR') then raise exception 'A fixed rate needs a foreign currency and a rate above zero'; end if;
  if exists (select 1 from hr.payslip s join hr.payroll_run r on r.id = s.run_id where s.employee_id = p_employee and r.status in ('calculated', 'submitted')) then
    raise exception 'This person is in a run that is waiting for approval. Finish or send back that run first.'; end if;
  insert into hr.employee_pay_option (org_id, employee_id, pay_currency, pay_frequency, fx_override, updated_by)
    values (e.org_id, p_employee, c, nullif(p_frequency, ''), p_fx_override, auth.uid())
    on conflict (org_id, employee_id) do update set pay_currency = excluded.pay_currency, pay_frequency = excluded.pay_frequency, fx_override = excluded.fx_override,
      updated_by = excluded.updated_by, updated_at = now();
  if p_esi_disability is not null then
    insert into hr.employee_stat (org_id, employee_id, esi_disability) values (e.org_id, p_employee, p_esi_disability)
      on conflict (org_id, employee_id) do update set esi_disability = excluded.esi_disability, updated_at = now();
  end if;
  perform hr.log_event(e.org_id, 'change', 'pay_option', 'employee', p_employee::text, c);
end $$;

create or replace function hr.pay_option_get(p_employee bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e hr.employee;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'You cannot see this'; end if;
  return jsonb_build_object('currency', coalesce((select o.pay_currency from hr.employee_pay_option o where o.employee_id = p_employee), 'INR'),
    'frequency', (select o.pay_frequency from hr.employee_pay_option o where o.employee_id = p_employee),
    'effective_frequency', hr._emp_freq(e.org_id, p_employee, hr.today()),
    'fx_override', (select o.fx_override from hr.employee_pay_option o where o.employee_id = p_employee),
    'esi_disability', coalesce((select s.esi_disability from hr.employee_stat s where s.employee_id = p_employee), false));
end $$;

create or replace function hr.set_structure_frequency(p_structure bigint, p_frequency text) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.pay_structure;
begin
  select * into s from hr.pay_structure where id = p_structure;
  if not found or auth.uid() is null or not hr._pay_manage(s.org_id) then raise exception 'Only Payroll or the HR Head can change this'; end if;
  if p_frequency not in ('monthly', 'semi_monthly', 'fortnightly', 'weekly') then raise exception 'Unknown pay frequency'; end if;
  update hr.pay_structure set pay_frequency = p_frequency where id = p_structure;
end $$;

revoke all on function hr.create_period_run(uuid, text, date, date, bigint[], text), hr.set_run_fx(bigint, text, numeric, text), hr.run_fx_get(bigint),
  hr.set_pay_option(bigint, text, text, numeric, boolean), hr.pay_option_get(bigint), hr.set_structure_frequency(bigint, text) from public, anon;
grant execute on function hr.create_period_run(uuid, text, date, date, bigint[], text), hr.set_run_fx(bigint, text, numeric, text), hr.run_fx_get(bigint),
  hr.set_pay_option(bigint, text, text, numeric, boolean), hr.pay_option_get(bigint), hr.set_structure_frequency(bigint, text) to authenticated, service_role;
revoke all on function hr.payroll_run_period_fill(), hr.payslip_period_fill() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION hr.calculate_run(p_run bigint, p_from_id bigint DEFAULT NULL::bigint, p_to_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r hr.payroll_run; s hr.payroll_setting; m1 date; m2 date; v_n integer; v_enc bigint; v_t timestamptz := clock_timestamp();
  v_t1 numeric; v_t2 numeric; v_t3 numeric; v_t4 numeric; v_t5 numeric; v_proj boolean := false;
  v_freq text; v_per boolean; v_ps date; v_pe date; v_last boolean; v_pl integer; v_step integer; v_ctx jsonb; v_fyend date; v_bad text;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found then raise exception 'Payroll run not found'; end if;
  if auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'Only Payroll or the HR Head can calculate a run'; end if;
  if r.status not in ('draft', 'calculated') then raise exception 'This run is %. Reverse it to calculate again.', r.status; end if;
  if not hr.writable(r.org_id) then raise exception 'This organisation is read-only'; end if;
  v_freq := coalesce(r.frequency, 'monthly'); v_per := v_freq <> 'monthly';
  v_ps := coalesce(r.period_start, r.month); v_pe := coalesce(r.period_end, (r.month + interval '1 month - 1 day')::date);
  m1 := r.month; m2 := v_pe;
  if v_per then
    v_step := case v_freq when 'weekly' then 7 when 'fortnightly' then 14 else 15 end;
    v_last := case v_freq when 'semi_monthly' then extract(day from v_pe) > 15 else date_trunc('month', v_pe + v_step)::date <> m1 end;
    v_fyend := case when extract(month from m1) >= 4 then make_date(extract(year from m1)::int + 1, 4, 1) else make_date(extract(year from m1)::int, 4, 1) end;
    v_pl := case v_freq when 'semi_monthly' then 2 * ((extract(year from v_fyend)::int * 12 + extract(month from v_fyend)::int) - (extract(year from m1)::int * 12 + extract(month from m1)::int) - 1)
                                                   + case when extract(day from v_pe) > 15 then 1 else 2 end
                        else ((v_fyend - 1 - v_pe) / v_step) + 1 end;
    v_ctx := jsonb_build_object('run_id', r.id, 'period_start', v_ps, 'period_end', v_pe, 'last', v_last, 'periods_left', v_pl, 'step', v_step);
    if exists (select 1 from hr.payroll_run x where x.org_id = r.org_id and x.id <> r.id and x.frequency = r.frequency and x.month = r.month and x.period_end < v_ps
                 and x.status in ('draft', 'calculated', 'submitted') and (x.location_ids is null or r.location_ids is null or x.location_ids && r.location_ids)) then
      raise exception 'Approve (or delete) the earlier pay period of this month first: its figures count towards the month''s ceilings and tax';
    end if;
  else v_last := true; end if;
  s := hr._ensure_setting(r.org_id);
  if m2 >= hr.today() then
    -- D: from the chosen day of the month, calculate early; days not yet over are taken as worked and the run is marked projected
    if v_per then raise exception 'This pay period has not ended yet. Run payroll after %.', to_char(v_pe, 'DD Mon YYYY'); end if;
    if s.early_calc_day is null or date_trunc('month', hr.today())::date <> m1 or extract(day from hr.today()) < s.early_calc_day then
      raise exception 'Attendance for % is not complete yet. Run payroll after the month ends%.', to_char(m1, 'Mon YYYY'),
        case when s.early_calc_day is null then '' else ' (or from day ' || s.early_calc_day || ' of the month)' end;
    end if;
    v_proj := true;
  end if;
  perform set_config('hr.payroll_calc', 'on', true);
  perform set_config('hr.quiet', 'on', true);

  drop table if exists pg_temp._pr_emp; drop table if exists pg_temp._pr_line; drop table if exists pg_temp._pr_stat;
  -- 1. who is in the run and how many days are paid
  create temp table _pr_emp on commit drop as
  select a.employee_id, e.location_id, a.days_in_month as dim, a.employed_days,
         coalesce(lo.lop_days, case when s.attendance_mode = 'leave_only' then a.lwp_days - a.absent_days else a.lwp_days end) as lop,
         case when v_per then a.days_in_month when s.days_basis = '30' then 30 else a.days_in_month end as basis,
         coalesce(opt.pay_currency, 'INR') as cur
  from hr.attendance_summary_range(r.org_id, v_ps, v_pe) a
  join hr.employee e on e.org_id = r.org_id and e.id = a.employee_id
  left join hr.lop_override lo on lo.employee_id = a.employee_id and lo.month = m1 and not v_per
  left join hr.employee_pay_option opt on opt.org_id = r.org_id and opt.employee_id = a.employee_id
  where (r.location_ids is null or e.location_id = any (r.location_ids)) and hr._emp_freq(r.org_id, a.employee_id, v_pe) = v_freq
    and (p_from_id is null or a.employee_id >= p_from_id) and (p_to_id is null or a.employee_id <= p_to_id)
    and exists (select 1 from hr.employee_pay ep where ep.org_id = r.org_id and ep.employee_id = a.employee_id and ep.effective_from <= m2)
    and not exists (select 1 from hr.payslip ps join hr.payroll_run pr on pr.id = ps.run_id   -- B8: already paid in another live run this month
                     where ps.org_id = r.org_id and ps.employee_id = a.employee_id and ps.period_start <= v_pe and ps.period_end >= v_ps and ps.run_id <> r.id and pr.status <> 'reversed');
  alter table _pr_emp add column unpaid numeric, add column paid numeric, add column fx numeric, add column mult numeric;
  update _pr_emp set mult = case v_freq when 'weekly' then 12.0 / 52 when 'fortnightly' then 12.0 / 26 when 'semi_monthly' then 0.5 else 1 end where true;
  update _pr_emp e set fx = case when e.cur = 'INR' then 1 else coalesce(
      (select o.fx_override from hr.employee_pay_option o where o.org_id = r.org_id and o.employee_id = e.employee_id),
      (select f.rate from hr.payroll_run_fx f where f.run_id = r.id and f.currency = e.cur)) end where true;
  select string_agg(distinct cur, ', ') into v_bad from _pr_emp where fx is null;
  if v_bad is not null then raise exception 'Enter the exchange rate for % before calculating (payroll run, exchange rates)', v_bad; end if;
  update _pr_emp set unpaid = (dim - employed_days) + lop where true;
  -- B5: a full month pays the whole basis less loss of pay; a part month pays the days employed (never more than the basis) less loss of pay
  update _pr_emp set paid = greatest(0, least(basis, case when employed_days = dim then basis - lop else least(basis, employed_days) - lop end)) where true;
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
                              source text not null default 'pay', rate_amt numeric, amount_fx numeric) on commit drop;
  insert into _pr_line (employee_id, component_id, code, label, kind, amount, sort, pf_wage, esi_wage, taxable, code_wage, rate_amt)
  select en.employee_id, c.id, c.code, c.name, c.kind,
         case when c.prorate then round(en.amount * e.mult * e.paid / e.basis, case when e.cur = 'INR' then 0 else 2 end) else round(en.amount * e.mult, case when e.cur = 'INR' then 0 else 2 end) end,
         c.sort, c.pf_wage, c.esi_wage, c.taxable, (c.code_wage or c.role in ('basic', 'da', 'retaining')), en.amount
  from hr._entitled(r.org_id, m1, (select coalesce(array_agg(employee_id), '{}') from _pr_emp)) en
  join _pr_emp e on e.employee_id = en.employee_id
  join hr.pay_component c on c.id = en.component_id
  where en.amount <> 0;

  -- 0295: loan and advance instalments are recovered up to the instalment limit (percent of monthly pay); the oldest goes first, the rest wait for the next run
  drop table if exists pg_temp._pr_otp;
  create temp table _pr_otp (id bigint primary key) on commit drop;
  insert into _pr_otp (id)
  select q.id from (
    select o.id, o.employee_id, (li.id is not null) as is_loan,
           sum(case when li.id is not null then o.amount else 0 end) over (partition by o.employee_id order by o.month, o.id) as cum,
           count(li.id) over (partition by o.employee_id order by o.month, o.id) as loan_rn
    from hr.one_time_pay o
    left join hr.loan_installment li on li.otp_id = o.id and li.status <> 'cancelled'
    where o.org_id = r.org_id and o.month <= m1 and (o.run_id is null or o.run_id = r.id)
      and o.employee_id in (select employee_id from _pr_emp) and o.amount <> 0) q
  left join (select en.employee_id, sum(en.amount) as gross
               from hr._entitled(r.org_id, m1, (select coalesce(array_agg(employee_id), '{}') from _pr_emp)) en
               join hr.pay_component pc on pc.id = en.component_id and pc.kind = 'earning' group by en.employee_id) g on g.employee_id = q.employee_id
  where not q.is_loan or q.loan_rn <= 1 or coalesce(g.gross, 0) <= 0
     or q.cum <= round(g.gross * (select f.loan_max_emi_pct from hr._flow(r.org_id) f) / 100);

  -- one-time pay waiting for this month (or earlier months not yet paid)
  insert into _pr_line (employee_id, component_id, code, label, kind, amount, sort, pf_wage, esi_wage, taxable, code_wage, source)
  select o.employee_id, c.id, c.code, c.name || coalesce(' (' || nullif(o.note, '') || ')', ''), c.kind, o.amount, c.sort + 1,
         c.pf_wage, c.esi_wage, c.taxable, (c.code_wage or c.role in ('basic', 'da', 'retaining')), 'one_time'
  from hr.one_time_pay o join hr.pay_component c on c.id = o.component_id
  where o.org_id = r.org_id and o.month <= m1 and (o.run_id is null or o.run_id = r.id)
    and o.employee_id in (select employee_id from _pr_emp) and o.amount <> 0 and o.id in (select id from _pr_otp);
  update hr.one_time_pay o set run_id = r.id
   where o.org_id = r.org_id and o.month <= m1 and o.run_id is null and o.employee_id in (select employee_id from _pr_emp) and o.id in (select id from _pr_otp);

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
  if s.arrears_months > 0 and not v_per then
    insert into _pr_line (employee_id, component_id, code, label, kind, amount, arrears_month, sort, pf_wage, esi_wage, taxable, code_wage, source)
    select a.employee_id, c.id, c.code, c.name || ' arrears ' || to_char(a.arrears_month, 'Mon YYYY'), 'earning', a.amount, a.arrears_month,
           c.sort + 200, c.pf_wage, c.esi_wage, c.taxable, (c.code_wage or c.role in ('basic', 'da', 'retaining')), 'arrears'
    from hr._arrears(r.org_id, m1, (select coalesce(array_agg(employee_id), '{}') from _pr_emp), s.arrears_months) a
    join hr.pay_component c on c.id = a.component_id;
  end if;

  -- 0289: loan interest benefit (perquisite): taxable, not paid in cash
  insert into _pr_line (employee_id, code, label, kind, amount, sort, source)
  select q.employee_id, 'LOAN_PERQ', 'Loan interest benefit (taxable perquisite, not paid in cash)', 'perquisite', q.amount, 850, 'statutory'
  from hr._loan_perq_month(r.org_id, m1, (select coalesce(array_agg(employee_id), '{}') from _pr_emp)) q
  where q.amount > 0 and v_last and exists (select 1 from _pr_line x where x.employee_id = q.employee_id and x.kind = 'earning');

  -- 0321: pay in another currency: the lines above are in the pay currency; the payslip keeps the rupee equivalent (statutory work is always in rupees)
  update _pr_line l set amount_fx = l.amount, amount = round(l.amount * e.fx), rate_amt = case when l.rate_amt is null then null else round(l.rate_amt * e.fx) end
    from _pr_emp e
   where e.employee_id = l.employee_id and e.cur <> 'INR' and l.source in ('pay', 'arrears', 'encashment', 'one_time') and not (l.source = 'one_time' and l.kind <> 'earning');

  v_t2 := extract(milliseconds from clock_timestamp() - v_t);
  -- 4. payslips (totals filled below)
  insert into hr.payslip (org_id, run_id, employee_id, month, snapshot, days_in_month, employed_days, lop_days, unpaid_days, basis_days, paid_days, pay_ids, period_start, period_end, currency, fx_rate)
  select r.org_id, r.id, e.employee_id, m1,
         jsonb_build_object('code', emp.code, 'name', emp.full_name, 'designation', dg.name, 'department', dp.name, 'location', lc.name,
                            'joined', emp.date_of_joining, 'left', emp.date_of_leaving, 'grade', emp.grade, 'category', emp.staff_category,
                            'employment_type', emp.employment_type, 'uan', pr.uan, 'esi_ip', pr.esi_ip, 'pan', pr.pan_masked,
                            'bank', pr.bank_name, 'account', pr.bank_account_masked, 'ifsc', pr.ifsc_masked),
         e.dim, e.employed_days, e.lop, e.unpaid, e.basis, e.paid,
         (select coalesce(array_agg(sg.pay_id), '{}') from hr._pay_segments(r.org_id, m1, array[e.employee_id]) sg), v_ps, v_pe, e.cur, e.fx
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
  with agg as (select l.employee_id, l.code, l.kind, l.source, pc.role, sum(l.amount) as amount, bool_or(l.pf_wage) as pf_wage, bool_or(l.esi_wage) as esi_wage,
                      bool_or(l.taxable) as taxable
               from _pr_line l left join hr.pay_component pc on pc.id = l.component_id
               group by l.employee_id, l.code, l.kind, l.source, pc.role),
  rt as (select l.employee_id, coalesce(sum(l.rate_amt) filter (where l.kind = 'earning'), 0) as gross_rate,
                coalesce(sum(l.rate_amt) filter (where l.kind = 'earning' and l.esi_wage), 0) as esi_rate,
                coalesce(sum(l.rate_amt) filter (where l.kind = 'earning' and l.pf_wage), 0) as pf_rate
         from _pr_line l where l.source = 'pay' group by l.employee_id),
  per as (select g.employee_id, jsonb_agg(jsonb_build_object('code', g.code, 'kind', g.kind, 'amount', g.amount,
                                                              'pf_wage', g.pf_wage, 'esi_wage', g.esi_wage, 'taxable', g.taxable,
                                                              'source', g.source, 'role', g.role)) as lines
          from agg g group by g.employee_id)
  select p.employee_id, hr.statutory_for_run(r.org_id, m1, p.employee_id,
           p.lines || jsonb_build_array(jsonb_build_object('code', 'GROSS_RATE', 'kind', 'rate', 'amount', coalesce(t.gross_rate, 0)),
                                        jsonb_build_object('code', 'ESI_RATE', 'kind', 'rate', 'amount', coalesce(t.esi_rate, 0)),
                                        jsonb_build_object('code', 'PF_RATE', 'kind', 'rate', 'amount', coalesce(t.pf_rate, 0))), v_ctx) as j
    from per p left join rt t on t.employee_id = p.employee_id;

  insert into _pr_line (employee_id, code, label, kind, amount, sort, source)
  select st.employee_id, ln ->> 'code', coalesce(ln ->> 'label', ln ->> 'code'),
         case when ln ->> 'kind' = 'employer' then 'employer' else 'deduction' end,
         round((ln ->> 'amount')::numeric, 2), case when ln ->> 'kind' = 'employer' then 950 else 800 end, 'statutory'
  from _pr_stat st, jsonb_array_elements(coalesce(st.j -> 'lines', '[]'::jsonb)) ln
  where coalesce((ln ->> 'amount')::numeric, 0) <> 0;
  update _pr_line l set amount_fx = round(l.amount / e.fx, 2) from _pr_emp e where e.employee_id = l.employee_id and e.cur <> 'INR' and l.amount_fx is null;

  v_t4 := extract(milliseconds from clock_timestamp() - v_t);
  insert into hr.payslip_line (org_id, payslip_id, component_id, code, label, kind, amount, arrears_month, sort, source, amount_fx)
  select r.org_id, p.id, l.component_id, l.code, l.label, l.kind, l.amount, l.arrears_month, l.sort, l.source, l.amount_fx
  from _pr_line l join hr.payslip p on p.run_id = r.id and p.employee_id = l.employee_id;

  -- B2: keep the statutory figures with the payslip; approval posts exactly these
  insert into hr.payslip_ledger (payslip_id, org_id, run_id, employee_id, month, ledger, prior_sig, prior_run_sig)
  select p.id, r.org_id, r.id, p.employee_id, m1, st.j -> 'ledger', coalesce(sg.sig, 0), hr._mtd_sig(r.org_id, m1, p.employee_id, v_ps, r.id)
    from _pr_stat st join hr.payslip p on p.run_id = r.id and p.employee_id = st.employee_id
    left join hr._ledger_sigs(r.org_id, m1) sg on sg.employee_id = p.employee_id
   where st.j -> 'ledger' is not null;
  v_t5 := extract(milliseconds from clock_timestamp() - v_t);
  -- 6. totals per payslip, the labour-code wage test, notes
  update hr.payslip p set
    gross_pay = t.gross, total_deduction = t.ded, net_pay = t.gross - t.ded, employer_cost_amount = t.gross + t.emp,
    gross_fx = case when p.currency <> 'INR' then coalesce(t.gfx, 0) end, deduction_fx = case when p.currency <> 'INR' then coalesce(t.dfx, 0) end,
    net_fx = case when p.currency <> 'INR' then coalesce(t.gfx, 0) - coalesce(t.dfx, 0) end,
    code_wage_amount = greatest(t.wages, round(t.gross * s.wage_floor_percent / 100)),
    wage_floor_applied = t.wages < round(t.gross * s.wage_floor_percent / 100),
    notes = coalesce((select jsonb_agg(n) from _pr_stat st, jsonb_array_elements(coalesce(st.j -> 'notes', '[]'::jsonb)) n
                      where st.employee_id = p.employee_id), '[]'::jsonb)
            || case when v_proj then jsonb_build_array('Projected: days from ' || to_char(hr.today(), 'DD Mon') || ' to the month end are taken as worked') else '[]'::jsonb end
  from (select l.employee_id,
               coalesce(sum(l.amount) filter (where l.kind = 'earning'), 0) as gross,
               coalesce(sum(l.amount) filter (where l.kind = 'deduction'), 0) as ded,
               coalesce(sum(l.amount) filter (where l.kind = 'employer'), 0) as emp,
               coalesce(sum(l.amount) filter (where l.kind = 'earning' and l.code_wage), 0) as wages,
               sum(l.amount_fx) filter (where l.kind = 'earning') as gfx, sum(l.amount_fx) filter (where l.kind = 'deduction') as dfx
        from _pr_line l group by l.employee_id) t
  where p.run_id = r.id and p.employee_id = t.employee_id;

  select count(*) into v_n from hr.payslip where run_id = r.id;
  update hr.payroll_run x set projected = v_proj, status = 'calculated', calculated_by = auth.uid(), calculated_at = clock_timestamp(),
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
end $function$;

CREATE OR REPLACE FUNCTION hr._stat_post_run(p_run bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run; n integer := 0; n2 integer := 0; x record;
begin
  select * into r from hr.payroll_run where id = p_run;
  delete from hr.stat_ledger_run where run_id = p_run;
  insert into hr.stat_ledger_run (run_id, period_end, org_id, employee_id, month, state, gross, code_wage, basic_amt, hra_amt, pf_wage, eps_wage, edli_wage, esi_wage, taxable,
      pf_ee, vpf, eps_er, epf_er, edli_er, pf_admin, esi_ee, esi_er, esi_covered, pt, lwf_ee, lwf_er, tds, paid_days, ncp_days, posted_by, wage_rate, nps_er)
  select p_run, coalesce(r.period_end, r.month), r.org_id, p.employee_id, r.month, l ->> 'state', (l ->> 'gross')::numeric, (l ->> 'code_wage')::numeric, (l ->> 'basic_amt')::numeric, (l ->> 'hra_amt')::numeric,
      (l ->> 'pf_wage')::numeric, (l ->> 'eps_wage')::numeric, (l ->> 'edli_wage')::numeric, (l ->> 'esi_wage')::numeric, (l ->> 'taxable')::numeric,
      (l ->> 'pf_ee')::numeric, (l ->> 'vpf')::numeric, (l ->> 'eps_er')::numeric, (l ->> 'epf_er')::numeric, (l ->> 'edli_er')::numeric, (l ->> 'pf_admin')::numeric,
      (l ->> 'esi_ee')::numeric, (l ->> 'esi_er')::numeric, (l ->> 'esi_covered')::boolean, (l ->> 'pt')::numeric, (l ->> 'lwf_ee')::numeric, (l ->> 'lwf_er')::numeric,
      (l ->> 'tds')::numeric, p.paid_days, least(p.lop_days, p.paid_days + p.lop_days), auth.uid(), (l ->> 'wage_rate')::numeric, coalesce((l ->> 'nps_er')::numeric, 0)
    from hr.payslip_ledger pl join hr.payslip p on p.id = pl.payslip_id, lateral (select pl.ledger as l) q
   where pl.run_id = p_run;
  get diagnostics n = row_count;
  perform hr._stat_roll(r.org_id, r.month, (select array_agg(p.employee_id) from hr.payslip p where p.run_id = p_run));   -- 0321: month total across the pay periods; 0289: settlements stay
  -- payslips calculated before 0282 have no stored figures: work them out again, as before
  if to_regprocedure('hr.stat_post(uuid,date,bigint,jsonb,numeric,numeric)') is not null then
    for x in
      select p.employee_id, p.paid_days, p.lop_days,
             (select coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'kind', g.kind, 'amount', g.amount, 'pf_wage', g.pf_wage,
                                                           'esi_wage', g.esi_wage, 'taxable', g.taxable, 'source', g.source, 'role', g.role)), '[]'::jsonb)
              from (select l.code, l.kind, l.source, c.role, sum(l.amount) as amount, coalesce(bool_or(c.pf_wage), false) as pf_wage,
                           coalesce(bool_or(c.esi_wage), false) as esi_wage, coalesce(bool_or(c.taxable), false) as taxable
                    from hr.payslip_line l left join hr.pay_component c on c.id = l.component_id
                    where l.payslip_id = p.id and l.kind in ('earning', 'deduction') and l.source <> 'statutory'
                    group by l.code, l.kind, l.source, c.role) g) as lines
      from hr.payslip p
      where p.run_id = p_run and not exists (select 1 from hr.payslip_ledger pl where pl.payslip_id = p.id)
    loop
      perform hr.stat_post(r.org_id, r.month, x.employee_id, x.lines, x.paid_days, x.lop_days);
      n2 := n2 + 1;
    end loop;
  end if;
  return n + n2;
end $function$;

CREATE OR REPLACE FUNCTION hr.reverse_run(p_run bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run; v_other bigint;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr.has_role(r.org_id, 'hr_head') then raise exception 'Only the HR Head can reverse a run'; end if;
  if r.status not in ('approved', 'paid') then raise exception 'Only an approved or paid run is reversed (it is %)', r.status; end if;
  if exists (select 1 from hr.payroll_run x where x.org_id = r.org_id and coalesce(x.period_end, x.month) > coalesce(r.period_end, r.month) and x.frequency = r.frequency and x.status in ('approved', 'paid')
                and (x.location_ids is null or r.location_ids is null or x.location_ids && r.location_ids)) then
    raise exception 'This run cannot be reversed yet: % is already approved or paid. Reverse the latest month first and work back to %.',   -- 0289: B6, says which months
      (select string_agg(to_char(x.month, 'Mon YYYY'), ', ' order by x.month desc) from hr.payroll_run x
        where x.org_id = r.org_id and coalesce(x.period_end, x.month) > coalesce(r.period_end, r.month) and x.frequency = r.frequency and x.status in ('approved', 'paid') and (x.location_ids is null or r.location_ids is null or x.location_ids && r.location_ids)),
      to_char(r.month, 'Mon YYYY');
  end if;
  -- 0294: an approved settlement counted this run's pay and tax; reversing the run would leave it frozen on figures that no longer exist
  if exists (select 1 from hr.full_final f join hr.separation s on s.id = f.separation_id join hr.payslip p on p.employee_id = f.employee_id and p.run_id = p_run
              where f.org_id = r.org_id and f.status in ('approved', 'paid') and date_trunc('month', s.last_working_day)::date >= r.month) then
    raise exception 'This run cannot be reversed: an approved final settlement depends on it. Send the settlement back first.'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the run is reversed'; end if;
  perform set_config('hr.quiet', 'on', true);
  update hr.one_time_pay set run_id = null where org_id = r.org_id and run_id = p_run;
  delete from hr.encashment_paid where run_id = p_run;
  perform set_config('hr.quiet', 'off', true);
  update hr.payroll_run set status = 'reversed', reversed_by = auth.uid(), reversed_at = clock_timestamp(), reverse_reason = left(btrim(p_reason), 300) where id = p_run;
  -- only this run's people leave the statutory ledger (a run for another place in the same month keeps its own)
  delete from hr.stat_ledger_run where run_id = p_run;
  perform hr._stat_roll(r.org_id, r.month, (select array_agg(p.employee_id) from hr.payslip p where p.run_id = p_run));   -- 0321: the month total without this period   -- 0289: settlements for this month stay
  perform hr.log_event(r.org_id, 'change', 'reversed', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $function$;

CREATE OR REPLACE FUNCTION hr.approve_run(p_run bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run for update;
  if not found or auth.uid() is null or not hr.has_role(r.org_id, 'hr_head') then raise exception 'Only the HR Head can approve a payroll run'; end if;
  if r.status <> 'submitted' then raise exception 'The run has to be submitted first (it is %)', r.status; end if;
  if auth.uid() is not distinct from r.prepared_by or auth.uid() is not distinct from r.calculated_by
     or auth.uid() is not distinct from r.submitted_by then
    raise exception 'A different person must approve this run: you prepared, calculated or submitted it';
  end if;
  if exists (select 1 from hr.payslip_ledger pl left join hr._ledger_sigs(pl.org_id, pl.month) sg on sg.employee_id = pl.employee_id
              where pl.run_id = p_run and pl.prior_sig is distinct from coalesce(sg.sig, 0)) then
    raise exception 'An earlier month of this year changed after the run was calculated. Calculate the run again before approving.';
  end if;
  if r.frequency <> 'monthly' then
    if exists (select 1 from hr.payroll_run x where x.org_id = r.org_id and x.id <> r.id and x.frequency = r.frequency and x.month = r.month and x.period_end < r.period_start
                 and x.status in ('draft', 'calculated', 'submitted') and (x.location_ids is null or r.location_ids is null or x.location_ids && r.location_ids)) then
      raise exception 'Approve the earlier pay period of this month first';
    end if;
    if exists (select 1 from hr.payslip_ledger pl where pl.run_id = p_run and pl.prior_run_sig is distinct from hr._mtd_sig(pl.org_id, pl.month, pl.employee_id, r.period_start, p_run)) then
      raise exception 'An earlier pay period of this month changed after the run was calculated. Calculate the run again before approving.';
    end if;
  end if;
  update hr.payroll_run set status = 'approved', approved_by = auth.uid(), approved_at = clock_timestamp() where id = p_run;
  perform hr._stat_post_run(p_run);
  perform hr.log_event(r.org_id, 'change', 'approved', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $function$;

CREATE OR REPLACE FUNCTION hr.payroll_run_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
             where r.org_id = new.org_id and r.frequency = new.frequency and r.status <> 'reversed' and r.id is distinct from new.id
               and coalesce(r.period_start, r.month) <= coalesce(new.period_end, (new.month + interval '1 month - 1 day')::date)
               and coalesce(r.period_end, (r.month + interval '1 month - 1 day')::date) >= coalesce(new.period_start, new.month)
               and (r.location_ids is null or new.location_ids is null or r.location_ids && new.location_ids) loop
      raise exception 'There is already a payroll run for this month and place';
    end loop;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION hr.payslip_one_live()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from hr.payslip p join hr.payroll_run r on r.id = p.run_id
              where p.org_id = new.org_id and p.employee_id = new.employee_id and coalesce(p.period_start, p.month) <= coalesce(new.period_end, (new.month + interval '1 month - 1 day')::date)
                and coalesce(p.period_end, (p.month + interval '1 month - 1 day')::date) >= coalesce(new.period_start, new.month)
                and p.run_id <> new.run_id and r.status <> 'reversed') then
    raise exception 'This person already has a payslip for this month in another payroll run';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION hr._bank_core(p_kind text, p_run bigint, p_org uuid, p_fmt text, p_flag boolean, p_record boolean, p_content boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run; v_key text; v_narr text; v_own text := hr._bank_own(p_fmt); v_head text; v_content text;
        v_n integer; v_total numeric; v_skipped jsonb; v_warn jsonb := '[]'::jsonb; v_dup integer; v_cleaned integer;
        v_today date := hr.today(); v_max integer;
begin
  v_key := hr._org_key(p_org);
  if p_kind = 'run' then
    select * into r from hr.payroll_run where id = p_run;
    v_narr := 'Salary ' || case when r.frequency = 'monthly' then to_char(r.month, 'Mon YYYY') else to_char(r.period_start, 'DD Mon') || '-' || to_char(r.period_end, 'DD Mon YYYY') end;
  end if;
  drop table if exists pg_temp._bf;
  if p_kind = 'run' then
    create temp table _bf on commit drop as
    select s.id as sid, s.employee_id as eid, s.snapshot ->> 'code' as code, coalesce(nullif(pr.account_holder, ''), s.snapshot ->> 'name') as holder0,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc,
           pr.bank_name as bank, s.net_pay as amt, v_narr as narr
    from hr.payslip s
    join hr.employee_secret x on x.employee_id = s.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
    left join hr.employee_private pr on pr.employee_id = s.employee_id
    where s.run_id = p_run and s.net_pay > 0 and s.currency = 'INR' and not hr._slip_held(s.id);
  else
    create temp table _bf on commit drop as
    select s.id as sid, s.employee_id as eid, s.snapshot ->> 'code' as code, coalesce(nullif(pr.account_holder, ''), s.snapshot ->> 'name') as holder0,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc,
           pr.bank_name as bank, s.net_pay as amt, 'Salary ' || to_char(s.month, 'Mon YYYY') || ' (released)' as narr
      from hr.payslip s join hr.payroll_run r2 on r2.id = s.run_id and r2.status in ('approved', 'paid')
      join hr.employee_secret x on x.employee_id = s.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
      left join hr.employee_private pr on pr.employee_id = s.employee_id
     where s.org_id = p_org and s.net_pay > 0 and s.currency = 'INR'
       and exists (select 1 from hr.salary_hold h where h.org_id = s.org_id and h.employee_id = s.employee_id and h.from_month <= s.month
                      and h.released_on is not null and h.released_on > coalesce((r2.approved_at at time zone 'Asia/Kolkata')::date, hr.today()))
       and not exists (select 1 from hr.salary_hold h2 where h2.org_id = s.org_id and h2.employee_id = s.employee_id and h2.released_on is null and h2.from_month <= s.month)
       and (not exists (select 1 from hr.hold_payout o where o.payslip_id = s.id)
            or (p_flag and exists (select 1 from hr.hold_payout o where o.payslip_id = s.id and o.made_at > now() - interval '30 days')));
  end if;
  alter table pg_temp._bf add column holder text, add column issue text, add column mode text;
  update pg_temp._bf set holder = hr._bank_name(holder0) where true;
  update pg_temp._bf set issue = hr._bank_issue(holder, acct, ifsc, amt), mode = hr._bank_mode(amt, ifsc, v_own) where true;

  -- left-out list: the same reasons as before, plus the failed checks
  if p_kind = 'run' then
    select coalesce(jsonb_agg(jsonb_build_object('code', s.snapshot ->> 'code', 'name', s.snapshot ->> 'name',
             'reason', case when s.currency <> 'INR' then 'Paid outside the system (' || s.currency || ')' when s.net_pay <= 0 then 'Net pay is zero'
                            when hr._slip_held(s.id) then 'Salary on hold'
                            when not exists (select 1 from pg_temp._bf b where b.sid = s.id) then 'No bank details'
                            else (select b.issue from pg_temp._bf b where b.sid = s.id) end) order by s.snapshot ->> 'code'), '[]'::jsonb)
      into v_skipped from hr.payslip s
     where s.run_id = p_run and not exists (select 1 from pg_temp._bf b where b.sid = s.id and b.issue is null);
  else
    select coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'name', b.holder0, 'reason', b.issue) order by b.code), '[]'::jsonb)
      into v_skipped from pg_temp._bf b where b.issue is not null;
  end if;

  delete from pg_temp._bf where issue is not null;
  select count(*), coalesce(sum(amt), 0) into v_n, v_total from pg_temp._bf;
  select count(*) into v_dup from (select acct from pg_temp._bf group by acct having count(*) > 1) d;
  select count(*) into v_cleaned from pg_temp._bf where holder is distinct from btrim(holder0);
  if v_dup > 0 then v_warn := v_warn || to_jsonb(v_dup || ' account number(s) appear more than once in this file'); end if;
  if v_cleaned > 0 then v_warn := v_warn || to_jsonb(v_cleaned || ' name(s) were shortened to 35 plain characters (accents and symbols removed)'); end if;
  v_max := case p_fmt when 'icici' then 2000 end;
  if v_max is not null and v_n > v_max then v_warn := v_warn || to_jsonb('ICICI takes about ' || v_max || ' payments per file; this one has ' || v_n || ', split it in the bank screen'); end if;

  if p_content then
    v_head := hr._bank_head(p_fmt);
    select string_agg(hr._bank_line(p_fmt, b.code, b.holder, b.acct, b.ifsc, b.bank, b.amt, b.mode, b.narr, v_today), E'\r\n' order by b.code, b.sid) into v_content from pg_temp._bf b;
  end if;
  if p_record then
    insert into hr.hold_payout (payslip_id, org_id) select sid, p_org from pg_temp._bf on conflict do nothing;
  end if;
  return jsonb_build_object('rows', v_n, 'total', v_total, 'skipped', v_skipped, 'warnings', v_warn,
    'neft', (select count(*) from pg_temp._bf where mode = 'NEFT'), 'rtgs', (select count(*) from pg_temp._bf where mode = 'RTGS'),
    'internal', (select count(*) from pg_temp._bf where mode = 'IFT'),
    'content', case when p_content then coalesce(case when v_head is null then '' else v_head || E'\r\n' end, '') || coalesce(v_content, '') end);
end $function$;

CREATE OR REPLACE FUNCTION hr.payout_start(p_run bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   where sl.run_id = p_run and sl.net_pay > 0 and sl.currency = 'INR'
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
end $function$;

CREATE OR REPLACE FUNCTION hr.bank_file(p_run bigint, p_format text DEFAULT 'generic'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.payroll_run; v_fmt text := lower(coalesce(p_format, 'generic')); j jsonb;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not (hr._pay_manage(r.org_id) or hr.has_role(r.org_id, 'accounts')) then raise exception 'You cannot create the bank file'; end if;
  if r.status not in ('approved', 'paid') then raise exception 'The bank file is made after the run is approved'; end if;
  if v_fmt not in ('generic', 'hdfc', 'icici', 'sbi', 'axis', 'kotak') then raise exception 'Unknown bank format'; end if;
  j := hr._bank_core('run', p_run, r.org_id, v_fmt, false, false, true);
  perform hr.log_export(r.org_id, 'bank_file', (j ->> 'rows')::int);
  return j || jsonb_build_object('filename', 'salary-' || case when r.frequency = 'monthly' then to_char(r.month, 'YYYY-MM') else to_char(r.period_end, 'YYYY-MM-DD') end || '-' || v_fmt || '.csv');
end $function$;

CREATE OR REPLACE FUNCTION hr.payslip_get(p_payslip bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s hr.payslip; r hr.payroll_run; v_org text; v_note text;
begin
  select * into s from hr.payslip where id = p_payslip;
  if not found then raise exception 'Payslip not found'; end if;
  select * into r from hr.payroll_run where id = s.run_id;
  if auth.uid() is null or not hr._slip_ok(s.org_id, s.employee_id, r.status) then
    -- refused: logged, and nothing is returned (a raise would roll the log entry back)
    if s.org_id in (select hr.my_orgs()) then perform hr.log_event(s.org_id, 'refused', 'refused', 'payslip', s.employee_id::text, null); end if;
    return null;
  end if;
  perform hr.require_pay_access(s.org_id, s.employee_id, 'payslip');
  select o.name into v_org from core.organisation o where o.id = s.org_id;
  select ps.payslip_note into v_note from hr.payroll_setting ps where ps.org_id = s.org_id;
  return jsonb_build_object(
    'id', s.id, 'org', v_org, 'note', v_note, 'month', s.month, 'period_start', s.period_start, 'period_end', s.period_end, 'frequency', r.frequency, 'currency', s.currency, 'fx_rate', s.fx_rate,
    'gross_fx', s.gross_fx, 'deduction_fx', s.deduction_fx, 'net_fx', s.net_fx, 'run_status', r.status, 'employee_id', s.employee_id,
    'snapshot', s.snapshot, 'days_in_month', s.days_in_month, 'paid_days', s.paid_days, 'lop_days', s.lop_days, 'unpaid_days', s.unpaid_days,
    'gross', s.gross_pay, 'deduction', s.total_deduction, 'net', s.net_pay, 'employer_cost', s.employer_cost_amount,
    'notes', s.notes,
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'label', l.label, 'kind', l.kind, 'amount', l.amount, 'amount_fx', l.amount_fx, 'arrears', l.arrears_month)
                                        order by l.sort, l.id), '[]'::jsonb) from hr.payslip_line l where l.payslip_id = s.id));
end $function$;

CREATE OR REPLACE FUNCTION hr._acct_build(p_run bigint, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    select coalesce(sum(sl.net_pay), 0) into v_net from hr.payslip sl where sl.run_id = p_run and sl.net_pay > 0 and sl.currency = 'INR' and not hr._slip_held(sl.id);
    v_date := coalesce((r.paid_at at time zone 'Asia/Kolkata')::date, (r.month + interval '1 month - 1 day')::date);
    v_lines := case when v_net > 0 then jsonb_build_array(
        jsonb_build_object('side', 'Dr', 'ledger', v_netled, 'cc', null, 'amount', v_net, 'keys', jsonb_build_array('net_payable'), 'mapped', hr._acct_m(r.org_id, 'net_payable') is not null),
        jsonb_build_object('side', 'Cr', 'ledger', v_bank, 'cc', null, 'amount', v_net, 'keys', jsonb_build_array('bank'), 'mapped', hr._acct_m(r.org_id, 'bank') is not null)) else '[]'::jsonb end;
    v_keys := '[]'::jsonb;
  else
    v_date := coalesce(r.period_end, (r.month + interval '1 month - 1 day')::date);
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
    'narration', case when p_kind = 'payment' then 'Salary paid for ' else 'Salary for ' end || to_char(r.month, 'Mon YYYY') || case when r.frequency <> 'monthly' then ' (' || to_char(r.period_start, 'DD Mon') || ' to ' || to_char(r.period_end, 'DD Mon') || ')' else '' end
      || coalesce((select '; rupee equivalent of ' || string_agg(distinct x.currency, ', ') || ' pay' from hr.payslip x where x.run_id = p_run and x.currency <> 'INR'), '') || ' (payroll run ' || p_run || ')',
    'lines', v_lines, 'keys', v_keys, 'debit', v_dr, 'credit', v_cr, 'balanced', v_dr = v_cr,
    'run_net', r.total_net, 'reconciles', v_run_net = r.total_net,
    'target', coalesce(s.target, 'csv'), 'voucher_type', coalesce(s.voucher_type, 'Journal'), 'company', s.company_name,
    'create_masters', coalesce(s.create_masters, true), 'cost_centre_by', v_cc, 'post_payment', coalesce(s.post_payment, false));
end $function$;

CREATE OR REPLACE FUNCTION hr._run_checks(p_run bigint)
 RETURNS TABLE(severity text, kind text, employee_id bigint, employee text, message text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with r as (select * from hr.payroll_run where id = p_run),
  m as (select r.org_id, coalesce(r.period_start, r.month) as m1, coalesce(r.period_end, (r.month + interval '1 month - 1 day')::date) as m2, r.location_ids from r),
  scope as (select e.* from hr.employee e, m
            where e.org_id = m.org_id and (m.location_ids is null or e.location_id = any (m.location_ids))
              and e.date_of_joining <= m.m2 and (e.date_of_leaving is null or e.date_of_leaving >= m.m1)
              and hr._emp_freq(e.org_id, e.id, m.m2) = (select r2.frequency from r r2)),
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
    from slips s where s.net_pay > 0 and s.currency = 'INR' and not exists (select 1 from hr.employee_secret x where x.employee_id = s.employee_id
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
  union all
  select 'info', 'outside_system', s.employee_id, s.snapshot ->> 'name', 'Paid in ' || s.currency || ' outside the system: left out of the bank file' from slips s where s.currency <> 'INR'
  union all
  select 'warn', 'projected', null::bigint, null::text, 'Calculated before the month ended: days not yet over are taken as worked. Calculate again at the month end if attendance changes.'
    from r where r.projected
$function$;

notify pgrst, 'reload schema';
commit;
