-- 0663 Conditions check, area 05 (HR): suspension pay, leave fixes, approvers who left, nightly accrual, transfers.
-- 1. Suspension: a "suspended" service-book entry opens hr.suspension; "reinstated" closes it. Each monthly run pays
--    subsistence allowance: a "Suspension adjustment" deduction of (100 - 50)% of the day rate for the first 90 days and
--    (100 - 75)% after (payroll_setting.subsistence_pct / subsistence_pct_after_90). If the reinstatement order gives full
--    back pay (hr.set_suspension_back_pay), the next run refunds what was deducted. Rebuilt on every recalculation.
-- 2. Leave across two leave years is charged to each year by its own days; cancellations reverse per year.
-- 3. Approved leave can be shortened: the employee from today (came back early), HR for any day (with a reason);
--    shortening before the first day cancels it. Payroll follows through the 0661 loss-of-pay corrections.
-- 4. Leave and attendance approvers who have left are skipped: leave approver, then manager, then the manager's manager.
-- 5. Monthly / per-days-worked accrual runs nightly (it needed HR to press a button).
-- 6. Transfers and promotions dated in the future are applied on that day (nightly), not at once; a transfer to
--    another place also moves the person to that place's holiday list.
begin;

alter table hr.payroll_setting add column if not exists subsistence_pct smallint not null default 50 check (subsistence_pct between 0 and 100);
alter table hr.payroll_setting add column if not exists subsistence_pct_after_90 smallint not null default 75 check (subsistence_pct_after_90 between 0 and 100);

create table if not exists hr.suspension (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  employee_id bigint not null references hr.employee(id) on delete cascade,
  from_date date not null,
  to_date date check (to_date is null or to_date >= from_date - 1),
  order_ref text check (order_ref is null or char_length(order_ref) <= 100),
  back_pay boolean not null default false,
  back_pay_ref text check (back_pay_ref is null or char_length(back_pay_ref) <= 100),
  created_at timestamptz not null default now()
);
create unique index if not exists suspension_open on hr.suspension (employee_id) where to_date is null;
alter table hr.suspension enable row level security;
revoke all on hr.suspension from public, anon, authenticated;
drop policy if exists suspension_read on hr.suspension;
create policy suspension_read on hr.suspension for select to authenticated using (hr.can_see_employee(org_id, employee_id));
grant select on hr.suspension to authenticated;

create table if not exists hr.suspension_line (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  suspension_id bigint not null references hr.suspension(id) on delete cascade,
  month date not null,
  amount numeric(12,2) not null,      -- negative: deducted, positive: back pay refunded
  otp_id bigint not null references hr.one_time_pay(id) on delete cascade
);
create index if not exists suspension_line_s on hr.suspension_line (suspension_id);
alter table hr.suspension_line enable row level security;
revoke all on hr.suspension_line from public, anon, authenticated;

create or replace function hr._suspension_pay(p_run bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; s hr.payroll_setting; v_ps date; v_pe date; x record; v_c bigint; v_otp bigint; v_amt numeric; n int := 0;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or coalesce(r.frequency, 'monthly') <> 'monthly' then return 0; end if;
  s := hr._ensure_setting(r.org_id);
  v_ps := r.month; v_pe := (r.month + interval '1 month - 1 day')::date;
  perform set_config('hr.flow_ok', 'on', true);
  with gone as (
    delete from hr.suspension_line l using hr.one_time_pay o, hr.suspension sp
     where l.org_id = r.org_id and o.id = l.otp_id and sp.id = l.suspension_id and (o.run_id is null or o.run_id = r.id)
       and sp.employee_id in (select employee_id from _pr_emp)
    returning l.otp_id)
  delete from hr.one_time_pay o where o.id in (select otp_id from gone);
  perform set_config('hr.flow_ok', '', true);
  for x in
    with sp as (
      select sp.*, e.basis from hr.suspension sp join _pr_emp e on e.employee_id = sp.employee_id
       where sp.org_id = r.org_id and sp.from_date <= v_pe and (sp.to_date is null or sp.to_date >= v_ps or sp.back_pay)),
    rate as (
      select en.employee_id, sum(en.amount) as prorated
        from hr._entitled_range(r.org_id, v_ps, v_pe, (select coalesce(array_agg(distinct employee_id), '{}') from sp)) en
        join hr.pay_component c on c.id = en.component_id and c.kind = 'earning' and c.prorate
       group by en.employee_id)
    select sp.id, sp.employee_id, sp.back_pay, round(rt.prorated / nullif(sp.basis, 0), 2) as per_day,
           (select count(*) from generate_series(greatest(sp.from_date, v_ps), least(coalesce(sp.to_date, v_pe), v_pe), interval '1 day') d
             where d::date < sp.from_date + 90) as d1,
           (select count(*) from generate_series(greatest(sp.from_date, v_ps), least(coalesce(sp.to_date, v_pe), v_pe), interval '1 day') d
             where d::date >= sp.from_date + 90) as d2,
           (select coalesce(sum(l.amount), 0) from hr.suspension_line l where l.suspension_id = sp.id) as so_far
      from sp left join rate rt on rt.employee_id = sp.employee_id
  loop
    if x.back_pay then
      v_amt := -x.so_far;      -- refund everything deducted (and not yet refunded)
      continue when v_amt <= 0;
      v_c := hr._sys_component(r.org_id, 'SUSP_BACKPAY', 'Suspension back pay', 'earning');
    else
      continue when coalesce(x.per_day, 0) <= 0 or (x.d1 + x.d2) = 0;
      v_amt := round(x.per_day * (x.d1 * (100 - s.subsistence_pct) + x.d2 * (100 - s.subsistence_pct_after_90)) / 100.0);
      continue when v_amt <= 0;
      v_c := hr._sys_component(r.org_id, 'SUSP_ADJ', 'Suspension adjustment (subsistence allowance)', 'deduction');
    end if;
    insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note, created_by)
    values (r.org_id, x.employee_id, r.month, v_c, 1, v_amt,
            case when x.back_pay then 'back pay on reinstatement' else (x.d1 + x.d2) || ' day(s) under suspension' end, auth.uid())
    returning id, amount into v_otp, v_amt;
    insert into hr.suspension_line (org_id, suspension_id, month, amount, otp_id)
    values (r.org_id, x.id, r.month, case when x.back_pay then v_amt else -v_amt end, v_otp);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function hr._suspension_pay(bigint) from public, anon, authenticated;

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
         coalesce(case when v_per then round(lo.lop_days * a.days_in_month / extract(day from (m1 + interval '1 month - 1 day')), 2) else lo.lop_days end, case when s.attendance_mode = 'leave_only' then a.lwp_days - a.absent_days else a.lwp_days end) as lop,
         case when v_per then a.days_in_month when s.days_basis = '30' then 30 else a.days_in_month end as basis,
         coalesce(opt.pay_currency, 'INR') as cur
  from hr.attendance_summary_range(r.org_id, v_ps, v_pe) a
  join hr.employee e on e.org_id = r.org_id and e.id = a.employee_id
  left join hr.lop_override lo on lo.employee_id = a.employee_id and lo.month = m1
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
  perform hr._lop_corrections(r.id);   -- 0661: loss of pay changed after an earlier month was approved is refunded or recovered here
  perform hr._suspension_pay(r.id);   -- 0663: subsistence allowance while suspended, back pay on reinstatement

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
  from hr._entitled_range(r.org_id, v_ps, v_pe, (select coalesce(array_agg(employee_id), '{}') from _pr_emp)) en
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
               from hr._entitled_range(r.org_id, v_ps, v_pe, (select coalesce(array_agg(employee_id), '{}') from _pr_emp)) en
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
                 (select coalesce(sum(en.amount), 0) from hr._entitled_range(r.org_id, v_ps, v_pe, array[l.employee_id]) en
                    join hr.pay_component pc on pc.id = en.component_id and pc.role in ('basic', 'da')) / s.encash_divisor as perday
          from hr.leave_ledger l join hr.encashment_paid x on x.ledger_id = l.id and x.run_id = r.id
          group by l.employee_id) d
    join hr.pay_component c on c.id = v_enc
    where d.days > 0 and round(d.days * d.perday) <> 0;
  end if;

  -- arrears from earlier approved months
  if s.arrears_months > 0 then
    insert into _pr_line (employee_id, component_id, code, label, kind, amount, arrears_month, sort, pf_wage, esi_wage, taxable, code_wage, source)
    select a.employee_id, c.id, c.code, c.name || ' arrears ' || to_char(a.arrears_month, case when v_per then 'DD Mon YYYY' else 'Mon YYYY' end), 'earning', a.amount, a.arrears_month,
           c.sort + 200, c.pf_wage, c.esi_wage, c.taxable, (c.code_wage or c.role in ('basic', 'da', 'retaining')), 'arrears'
    from hr._arrears_range(r.org_id, v_ps, v_pe, (select coalesce(array_agg(employee_id), '{}') from _pr_emp), s.arrears_months) a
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
         (select coalesce(array_agg(sg.pay_id), '{}') from hr._pay_segments_range(r.org_id, v_ps, v_pe, array[e.employee_id]) sg), v_ps, v_pe, e.cur, e.fx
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


-- HR Head: the reinstatement order gives (or does not give) full back pay for the suspension period.
create or replace function hr.set_suspension_back_pay(p_suspension bigint, p_full boolean, p_order_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare sp hr.suspension;
begin
  select * into sp from hr.suspension where id = p_suspension for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(sp.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can decide back pay'; end if;
  if hr._is_self(sp.org_id, sp.employee_id) then raise exception 'You cannot decide this for yourself'; end if;
  if sp.to_date is null then raise exception 'Record the reinstatement first'; end if;
  if p_full and char_length(btrim(coalesce(p_order_ref, ''))) < 3 then raise exception 'Give the order reference'; end if;
  update hr.suspension set back_pay = coalesce(p_full, false), back_pay_ref = case when p_full then left(btrim(p_order_ref), 100) end where id = sp.id;
  perform hr.log_event(sp.org_id, 'change', case when p_full then 'suspension_back_pay' else 'suspension_no_back_pay' end, 'suspension', sp.id::text, p_order_ref);
end $$;
revoke all on function hr.set_suspension_back_pay(bigint, boolean, text) from public, anon;
grant execute on function hr.set_suspension_back_pay(bigint, boolean, text) to authenticated;

create table if not exists hr.scheduled_change (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  employee_id bigint not null references hr.employee(id) on delete cascade,
  service_event_id bigint not null,
  effective_on date not null,
  designation_id bigint, department_id bigint, location_id bigint,
  applied_at timestamptz
);
create index if not exists scheduled_change_due on hr.scheduled_change (effective_on) where applied_at is null;
alter table hr.scheduled_change enable row level security;
revoke all on hr.scheduled_change from public, anon, authenticated;

-- a move to another place also moves the person to that place's holiday list (when they were on the old place's list or none)
create or replace function hr._move_holiday_list(p_employee bigint, p_old_loc bigint, p_new_loc bigint) returns void
language sql security definer set search_path = '' as $$
  update hr.employee_work w set holiday_calendar_id = c.id
    from (select hc.id from hr.holiday_calendar hc join hr.employee e on e.org_id = hc.org_id and e.id = p_employee
           where hc.location_id = p_new_loc order by hc.is_default desc, hc.id limit 1) c
   where w.employee_id = p_employee and p_new_loc is distinct from p_old_loc
     and (w.holiday_calendar_id is null or w.holiday_calendar_id in (select x.id from hr.holiday_calendar x where x.location_id is not distinct from p_old_loc));
$$;
revoke all on function hr._move_holiday_list(bigint, bigint, bigint) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION hr.add_service_event(p_employee bigint, p_kind text, p_effective date, p_title text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_from text DEFAULT NULL::text, p_to text DEFAULT NULL::text, p_until date DEFAULT NULL::date, p_order_ref text DEFAULT NULL::text, p_designation bigint DEFAULT NULL::bigint, p_department bigint DEFAULT NULL::bigint, p_location bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e hr.employee; v_id bigint; v_from text := nullif(btrim(p_from), ''); v_to text := nullif(btrim(p_to), ''); v_later boolean := p_effective > hr.today();
begin
  select * into e from hr.employee where id = p_employee for update;
  if not found or not hr.can_edit_records(e.org_id) then raise exception 'You cannot add to this service book'; end if;
  if p_kind is null or p_kind not in ('probation_extended', 'confirmed', 'transferred', 'promoted', 'increment', 'pay_revised',
       'leave_without_pay', 'suspended', 'reinstated', 'warning', 'punishment', 'award', 'left', 'note') then
    raise exception 'Choose what kind of entry this is';
  end if;
  if p_effective is null then raise exception 'Choose the date it takes effect'; end if;
  if p_kind = 'left' then   -- 0662: leaving goes through a separation (clearance, settlement, roles, CampusTwin access)
    raise exception 'Record leaving from Separations (resignation, termination, retirement, death), so clearance and the final settlement follow';
  end if;
  if p_kind = 'suspended' then   -- 0663: suspension pay follows the dates
    if exists (select 1 from hr.suspension sp where sp.employee_id = e.id and sp.to_date is null) then raise exception 'This person is already under suspension'; end if;
    insert into hr.suspension (org_id, employee_id, from_date, order_ref) values (e.org_id, e.id, p_effective, nullif(btrim(p_order_ref), ''));
  elsif p_kind = 'reinstated' then
    update hr.suspension set to_date = p_effective - 1 where employee_id = e.id and to_date is null and from_date <= p_effective;
    if not found then raise exception 'This person is not under suspension (or the date is before the suspension)'; end if;
  end if;
  if p_until is not null and p_until < p_effective then raise exception 'The end date cannot be before the start date'; end if;
  if p_kind = 'leave_without_pay' and p_until is null then
    raise exception 'Give the last day of the leave without pay';
  end if;

  if p_kind = 'confirmed' then
    update hr.employee set confirmation_date = p_effective,
           employment_type = case when employment_type = 'probation' then 'permanent' else employment_type end
     where id = e.id;
  elsif p_kind = 'probation_extended' then
    if p_until is null then raise exception 'Give the new probation end date'; end if;
    update hr.employee set probation_end = p_until where id = e.id;
  elsif p_kind = 'promoted' and p_designation is not null then
    select coalesce(v_from, (select d.name from hr.designation d where d.id = e.designation_id)) into v_from;
    select coalesce(v_to, (select d.name from hr.designation d where d.org_id = e.org_id and d.id = p_designation)) into v_to;
    if not v_later then update hr.employee set designation_id = p_designation where id = e.id; end if;   -- 0663: a later date is applied on that day
  elsif p_kind = 'transferred' and (p_department is not null or p_location is not null) then
    select coalesce(v_from, concat_ws(', ',
        (select d.name from hr.department d where d.id = e.department_id),
        (select l.name from hr.location l where l.id = e.location_id))) into v_from;
    select coalesce(v_to, concat_ws(', ',
        (select d.name from hr.department d where d.org_id = e.org_id and d.id = coalesce(p_department, e.department_id)),
        (select l.name from hr.location l where l.org_id = e.org_id and l.id = coalesce(p_location, e.location_id)))) into v_to;
    if not v_later then
      update hr.employee set department_id = coalesce(p_department, department_id), location_id = coalesce(p_location, location_id) where id = e.id;
      perform hr._move_holiday_list(e.id, e.location_id, coalesce(p_location, e.location_id));
    end if;
  elsif p_kind = 'left' then
    update hr.employee set status = 'left', date_of_leaving = p_effective where id = e.id;
  end if;

  insert into hr.service_event (org_id, employee_id, kind, effective_on, until_on, title, note, from_value, to_value, order_ref)
  values (e.org_id, e.id, p_kind, p_effective, p_until, nullif(btrim(p_title), ''), nullif(btrim(p_note), ''), v_from, v_to, nullif(btrim(p_order_ref), ''))
  returning id into v_id;
  if v_later and ((p_kind = 'promoted' and p_designation is not null) or (p_kind = 'transferred' and (p_department is not null or p_location is not null))) then
    insert into hr.scheduled_change (org_id, employee_id, service_event_id, effective_on, designation_id, department_id, location_id)
    values (e.org_id, e.id, v_id, p_effective, case when p_kind = 'promoted' then p_designation end,
            case when p_kind = 'transferred' then p_department end, case when p_kind = 'transferred' then p_location end);
  end if;
  return v_id;
end $function$;


create or replace function hr.apply_scheduled_changes() returns integer
language plpgsql security definer set search_path = '' as $$
declare c record; e hr.employee; n int := 0;
begin
  for c in select * from hr.scheduled_change where applied_at is null and effective_on <= hr.today() order by effective_on, id limit 2000 loop
    select * into e from hr.employee where id = c.employee_id for update;
    if e.status <> 'left' then
      update hr.employee set designation_id = coalesce(c.designation_id, designation_id), department_id = coalesce(c.department_id, department_id),
             location_id = coalesce(c.location_id, location_id) where id = e.id;
      if c.location_id is not null then perform hr._move_holiday_list(e.id, e.location_id, c.location_id); end if;
    end if;
    update hr.scheduled_change set applied_at = now() where id = c.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function hr.apply_scheduled_changes() from public, anon, authenticated;

-- approvers who have left are skipped
create or replace function hr.approver_of(p_employee bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select a.id from hr.employee_work w join hr.employee a on a.id = w.leave_approver_id where w.employee_id = e.id and a.status <> 'left'),
    (select m.id from hr.employee m where m.id = e.manager_id and m.status <> 'left'),
    (select mm.id from hr.employee m join hr.employee mm on mm.id = m.manager_id where m.id = e.manager_id and mm.status <> 'left' and mm.id <> e.id))
  from hr.employee e where e.id = p_employee
$$;

CREATE OR REPLACE FUNCTION hr.decide_leave(p_request bigint, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.leave_request; t hr.leave_type; v_owner boolean; v_bal numeric; v_year int; v_new numeric;
begin
  select * into r from hr.leave_request where id = p_request for update;
  if not found then raise exception 'Leave request not found'; end if;
  if not hr.can_approve(r.org_id, r.employee_id, r.created_at) then raise exception 'You cannot decide this request'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been decided'; end if;
  select exists (select 1 from core.membership m where m.org_id = r.org_id and m.user_id = auth.uid() and m.role = 'owner')
         or hr.is_platform_owner() into v_owner;
  if exists (select 1 from hr.employee e where e.id = r.employee_id and e.user_id = auth.uid()) and not v_owner then
    raise exception 'You cannot decide your own leave request';
  end if;
  if p_note is not null and char_length(p_note) > 500 then raise exception 'Note is too long'; end if;

  if p_approve then
    select * into t from hr.leave_type where id = r.leave_type_id;
    if t.sandwich_rule then
      select coalesce(sum(s.fraction), 0) into v_new
        from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day, array['approved'], r.id) s;
      if v_new > 0 then
        perform set_config('hr.leave_recalc', '1', true);
        delete from hr.leave_day where request_id = r.id;
        insert into hr.leave_day (request_id, org_id, employee_id, day, fraction)
        select r.id, r.org_id, r.employee_id, s.day, s.fraction
          from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day, array['approved'], r.id) s;
        update hr.leave_request set days = v_new where id = r.id;
        perform set_config('hr.leave_recalc', '', true);
        r.days := v_new;
      end if;
    end if;
    v_year := hr.leave_year(t.cycle_start_month, r.from_date);
    if t.is_paid and not t.allow_negative then
      select coalesce(sum(days), 0) into v_bal from hr.leave_ledger
       where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = v_year;
      if v_bal < coalesce((select sum(ld.fraction) from hr.leave_day ld where ld.request_id = r.id and hr.leave_year(t.cycle_start_month, ld.day) = v_year), r.days) then
        raise exception 'Not enough % balance: % day(s) left, % requested', t.name, v_bal, r.days;
      end if;
    end if;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by)
    select r.org_id, r.employee_id, r.leave_type_id, y.yr, -y.d, 'leave', r.id, auth.uid()   -- 0663: each leave year gets its own days
      from (select hr.leave_year(t.cycle_start_month, ld.day) as yr, sum(ld.fraction) as d from hr.leave_day ld where ld.request_id = r.id group by 1
            union all select v_year, r.days where not exists (select 1 from hr.leave_day ld where ld.request_id = r.id)) y
     where y.d <> 0;
  end if;
  update hr.leave_request
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = r.id;
  if not p_approve then perform hr._leave_resandwich(r.id); end if;   -- 0301
end $function$;


CREATE OR REPLACE FUNCTION hr.cancel_leave(p_request bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.leave_request; l hr.leave_ledger;
begin
  select * into r from hr.leave_request where id = p_request for update;
  if not found then raise exception 'Leave request not found'; end if;
  if not (hr.is_admin(r.org_id) or coalesce(r.employee_id = hr.my_employee(r.org_id), false)) then
    raise exception 'You cannot cancel this request';
  end if;
  if r.status = 'pending' then
    null;
  elsif r.status = 'approved' and r.from_date > hr.today() then
    null;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by)
    select r.org_id, r.employee_id, r.leave_type_id, x.year, -x.net, 'reversal', r.id, auth.uid()   -- 0663: per leave year
      from (select l2.year, sum(l2.days) as net from hr.leave_ledger l2 where l2.request_id = r.id group by l2.year) x where x.net <> 0;
  else
    raise exception 'Only pending requests, or approved leave that has not started, can be cancelled';
  end if;
  update hr.leave_request set status = 'cancelled' where id = r.id;
  perform hr._leave_resandwich(r.id);   -- 0301: days this request had pulled into a neighbour come off it
end $function$;


CREATE OR REPLACE FUNCTION hr._accept_sep(s hr.separation, p_lwd date, p_action text, p_waiver text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- 0662: leave after the last working day is cancelled; approved leave goes back to the balance
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by, note)
  select r.org_id, r.employee_id, r.leave_type_id, l.year, -l.net, 'reversal', r.id, auth.uid(), 'Cancelled: after the last working day'
    from hr.leave_request r
    join lateral (select l2.year, sum(l2.days) as net from hr.leave_ledger l2 where l2.request_id = r.id group by l2.year having sum(l2.days) <> 0) l on true
   where r.employee_id = e.id and r.status = 'approved' and r.from_date > p_lwd
     ;
  update hr.leave_request set status = 'cancelled', decision_note = left(coalesce(decision_note || ' / ', '') || 'Cancelled: after the last working day', 500)
   where employee_id = e.id and status in ('pending', 'approved') and from_date > p_lwd;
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
end $function$;


-- Shorten approved leave: last day of leave becomes p_last_day (before the first day = cancel all).
-- The employee may do it for their own leave from yesterday on (came back early); HR admins for any day, with a reason.
create or replace function hr.shorten_leave(p_request bigint, p_last_day date, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.leave_request; v_self boolean; v_admin boolean; v_left numeric; t hr.leave_type;
begin
  select * into r from hr.leave_request where id = p_request for update;
  if not found then raise exception 'Leave request not found'; end if;
  v_self := coalesce(r.employee_id = hr.my_employee(r.org_id), false);
  v_admin := hr.is_admin(r.org_id) and not v_self;
  if not (v_self or v_admin) then raise exception 'You cannot change this leave'; end if;
  if r.status <> 'approved' then raise exception 'Only approved leave can be shortened (cancel a pending request instead)'; end if;
  if p_last_day is null or p_last_day >= r.to_date then raise exception 'Choose a last day before the present end of the leave'; end if;
  if v_self and not v_admin and p_last_day < hr.today() - 1 then raise exception 'You can only end your leave from yesterday on; ask HR for earlier days'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the leave is shortened'; end if;
  select * into t from hr.leave_type where id = r.leave_type_id;
  perform set_config('hr.leave_recalc', '1', true);
  delete from hr.leave_day where request_id = r.id and day > p_last_day;
  select coalesce(sum(fraction), 0) into v_left from hr.leave_day where request_id = r.id;
  if p_last_day < r.from_date or v_left = 0 then
    update hr.leave_request set status = 'cancelled', decision_note = left(coalesce(decision_note || ' / ', '') || 'Cancelled: ' || btrim(p_reason), 500) where id = r.id;
  else
    update hr.leave_request set to_date = p_last_day, days = v_left,
           decision_note = left(coalesce(decision_note || ' / ', '') || 'Shortened to ' || to_char(p_last_day, 'DD Mon YYYY') || ': ' || btrim(p_reason), 500)
     where id = r.id;
  end if;
  perform set_config('hr.leave_recalc', '', true);
  -- the ledger follows what is left, per leave year
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by, note)
  select r.org_id, r.employee_id, r.leave_type_id, y.yr, y.want - coalesce(y.have, 0), 'reversal', r.id, auth.uid(), 'Leave shortened'
    from (select coalesce(a.yr, b.year) as yr, -coalesce(a.d, 0) as want, b.net as have
            from (select hr.leave_year(t.cycle_start_month, ld.day) as yr, sum(ld.fraction) as d from hr.leave_day ld where ld.request_id = r.id group by 1) a
            full join (select l2.year, sum(l2.days) as net from hr.leave_ledger l2 where l2.request_id = r.id group by l2.year) b on b.year = a.yr) y
   where y.want - coalesce(y.have, 0) <> 0;
  perform hr.log_event(r.org_id, 'change', 'leave_shortened', 'leave_request', r.id::text, to_char(p_last_day, 'DD Mon YYYY'));
end $$;
revoke all on function hr.shorten_leave(bigint, date, text) from public, anon;
grant execute on function hr.shorten_leave(bigint, date, text) to authenticated;

CREATE OR REPLACE FUNCTION hr.run_accrual(p_org uuid, p_as_of date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_as date := coalesce(p_as_of, hr.today()); v_n integer;
begin
  if not (hr.is_admin(p_org) or (auth.uid() is null and coalesce(current_setting('hr.accrual_job', true), '') = 'on')) then   -- 0663: nightly job
    raise exception 'Only HR admins can run accrual'; end if;
  if v_as > hr.today() then raise exception 'Accrual cannot run for a future date'; end if;
  perform pg_advisory_xact_lock(hashtext('hr.accrual.' || p_org::text));
  with base as (
    select e.id as emp, t.id as typ, t.accrual, t.annual_quota, t.accrual_per_days, t.accrual_days,
           hr.leave_year(t.cycle_start_month, v_as) as yr,
           make_date(hr.leave_year(t.cycle_start_month, v_as), t.cycle_start_month, 1) as cstart,
           e.date_of_joining as doj
    from hr.employee e join hr.leave_type t on t.org_id = e.org_id
    where e.org_id = p_org and e.status <> 'left' and t.active and t.accrual <> 'yearly'
      and (e.date_of_joining is null or e.date_of_joining <= v_as)
      and hr.leave_eligible(t.id, e.id)),
  tgt as (
    select b.*, case b.accrual
      when 'monthly' then
        round(b.annual_quota / 12.0 * greatest(0,
          (extract(year from v_as)::int * 12 + extract(month from v_as)::int)
          - (extract(year from greatest(b.cstart, date_trunc('month', coalesce(b.doj, b.cstart))::date))::int * 12
             + extract(month from greatest(b.cstart, date_trunc('month', coalesce(b.doj, b.cstart))::date))::int) + 1), 2)
      else
        floor(coalesce((select sum(case a.status when 'present' then 1 when 'on_duty' then 1 when 'half_day' then 0.5 else 0 end)
                        from hr.attendance a where a.employee_id = b.emp and a.day >= b.cstart and a.day <= v_as), 0)
              / b.accrual_per_days) * b.accrual_days
      end as earned
    from base b),
  delta as (
    select t.*, t.earned - coalesce((select sum(l.days) from hr.leave_ledger l
                                     where l.employee_id = t.emp and l.leave_type_id = t.typ and l.year = t.yr and l.kind = 'accrual'), 0) as add_days
    from tgt t)
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
  select p_org, d.emp, d.typ, d.yr, d.add_days, 'accrual', 'Accrual to ' || to_char(v_as, 'DD Mon YYYY'), auth.uid()
  from delta d where d.add_days > 0;
  get diagnostics v_n = row_count;
  return v_n;
end $function$;


create or replace function hr.accrual_nightly() returns integer
language plpgsql security definer set search_path = '' as $$
declare o record; n int := 0;
begin
  perform set_config('hr.accrual_job', 'on', true);
  for o in select distinct t.org_id from hr.leave_type t where t.active and t.accrual <> 'yearly' and hr.subscribed(t.org_id) and hr.writable(t.org_id) loop
    begin n := n + hr.run_accrual(o.org_id, hr.today()); exception when others then null; end;
  end loop;
  perform set_config('hr.accrual_job', '', true);
  return n;
end $$;
revoke all on function hr.accrual_nightly() from public, anon, authenticated;

do $c$ begin
  perform cron.unschedule(j) from unnest(array['hr-accrual-nightly', 'hr-scheduled-changes']) j where exists (select 1 from cron.job where jobname = j);
  perform cron.schedule('hr-accrual-nightly', '20 19 * * *', 'select hr.accrual_nightly()');
  perform cron.schedule('hr-scheduled-changes', '5 19 * * *', 'select hr.apply_scheduled_changes()');
end $c$;

commit;
