-- 0661 Conditions check, area 05 (HR): loss of pay corrected after payroll.
-- Before: once a month's payroll was approved, a leave approved later, an attendance fix (regularisation), a cancelled
-- absence or a loss-of-pay override changed the attendance but never the pay (arrears only followed pay-rate changes),
-- and an early ("projected") run never recovered absences after the calculation day.
-- Now: every monthly run looks back over the approved/paid months (setting payroll_setting.lop_correction_months,
-- default 3, 0 = off) and compares the paid days on each payslip with the paid days the attendance gives today.
-- The difference, less corrections already paid, becomes a one-time line in this run: "LOP refund" (earning) or
-- "LOP recovery" (deduction), at the per-day rate of that month's prorated pay. Recalculating the run rebuilds its own
-- corrections; corrections in approved runs are kept (hr.lop_correction), so nothing is paid twice.
-- PF/ESI: the two system components are not PF/ESI wages (same as other one-time lines); HR can change the flags.
begin;

alter table hr.payroll_setting add column if not exists lop_correction_months smallint not null default 3
  check (lop_correction_months between 0 and 12);

create table if not exists hr.lop_correction (
  id bigint generated always as identity primary key,
  org_id uuid not null,
  employee_id bigint not null references hr.employee(id) on delete cascade,
  slip_id bigint not null references hr.payslip(id) on delete cascade,
  for_month date not null,
  days numeric(6,2) not null check (days <> 0),
  amount numeric(12,2) not null,
  otp_id bigint not null references hr.one_time_pay(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists lop_correction_slip on hr.lop_correction (slip_id);
create index if not exists lop_correction_emp on hr.lop_correction (org_id, employee_id);
alter table hr.lop_correction enable row level security;
revoke all on hr.lop_correction from public, anon, authenticated;
drop policy if exists lop_correction_read on hr.lop_correction;
create policy lop_correction_read on hr.lop_correction for select to authenticated using (hr.can_see_pay(org_id, employee_id));
grant select on hr.lop_correction to authenticated;

-- Runs inside hr.calculate_run after the people of the run (temp table _pr_emp) are known.
create or replace function hr._lop_corrections(p_run bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; s hr.payroll_setting; v_back int; v_ref bigint; v_rec bigint; m record; x record; v_otp bigint; v_amt numeric; n int := 0;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or coalesce(r.frequency, 'monthly') <> 'monthly' then return 0; end if;
  s := hr._ensure_setting(r.org_id);
  v_back := coalesce(s.lop_correction_months, 3);
  -- this run's own earlier corrections (not yet in an approved run) are rebuilt
  perform set_config('hr.flow_ok', 'on', true);
  with gone as (
    delete from hr.lop_correction c using hr.one_time_pay o
     where c.org_id = r.org_id and o.id = c.otp_id and (o.run_id is null or o.run_id = r.id)
       and c.employee_id in (select employee_id from _pr_emp)
    returning c.otp_id)
  delete from hr.one_time_pay o where o.id in (select otp_id from gone);
  perform set_config('hr.flow_ok', '', true);
  if v_back = 0 then return 0; end if;
  for m in select distinct pr.month from hr.payroll_run pr
            where pr.org_id = r.org_id and pr.status in ('approved', 'paid') and coalesce(pr.frequency, 'monthly') = 'monthly'
              and pr.month < r.month and pr.month >= (r.month - make_interval(months => v_back))::date
            order by 1 loop
    for x in
      with slips as (
        select ps.id, ps.employee_id, ps.paid_days, ps.basis_days, ps.employed_days, ps.days_in_month
          from hr.payslip ps join hr.payroll_run pr on pr.id = ps.run_id
         where pr.org_id = r.org_id and pr.month = m.month and pr.status in ('approved', 'paid') and coalesce(pr.frequency, 'monthly') = 'monthly'
           and ps.currency = 'INR' and ps.paid_days > 0 and ps.employee_id in (select employee_id from _pr_emp)),
      cur as (
        select a.employee_id,
               coalesce(lo.lop_days, case when s.attendance_mode = 'leave_only' then a.lwp_days - a.absent_days else a.lwp_days end) as lop
          from hr.attendance_summary_range(r.org_id, m.month, (m.month + interval '1 month - 1 day')::date) a
          left join hr.lop_override lo on lo.employee_id = a.employee_id and lo.month = m.month
         where a.employee_id in (select employee_id from slips)),
      rate as (
        select l.payslip_id, sum(l.amount) as prorated
          from hr.payslip_line l join hr.pay_component c on c.id = l.component_id and c.prorate
         where l.payslip_id in (select id from slips) and l.kind = 'earning' and l.source = 'pay'
         group by l.payslip_id)
      select sl.id, sl.employee_id,
             greatest(0, least(sl.basis_days, case when sl.employed_days = sl.days_in_month then sl.basis_days - cur.lop
                                                   else least(sl.basis_days, sl.employed_days) - cur.lop end))
               - sl.paid_days - coalesce((select sum(c.days) from hr.lop_correction c where c.slip_id = sl.id), 0) as d,
             round(rt.prorated / sl.paid_days, 2) as per_day
        from slips sl join cur on cur.employee_id = sl.employee_id join rate rt on rt.payslip_id = sl.id
    loop
      continue when x.d = 0 or coalesce(x.per_day, 0) <= 0 or round(abs(x.d) * x.per_day) = 0;
      if x.d > 0 then
        v_ref := coalesce(v_ref, hr._sys_component(r.org_id, 'LOP_REFUND', 'Loss of pay refund', 'earning'));
      else
        v_rec := coalesce(v_rec, hr._sys_component(r.org_id, 'LOP_RECOVERY', 'Loss of pay recovery', 'deduction'));
      end if;
      insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note, created_by)
      values (r.org_id, x.employee_id, r.month, case when x.d > 0 then v_ref else v_rec end, abs(x.d), x.per_day,
              'for ' || to_char(m.month, 'Mon YYYY') || ', ' || abs(x.d)::float8 || ' day(s)', auth.uid())
      returning id, amount into v_otp, v_amt;
      insert into hr.lop_correction (org_id, employee_id, slip_id, for_month, days, amount, otp_id)
      values (r.org_id, x.employee_id, x.id, m.month, x.d, sign(x.d) * v_amt, v_otp);
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
revoke all on function hr._lop_corrections(bigint) from public, anon, authenticated;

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

commit;
