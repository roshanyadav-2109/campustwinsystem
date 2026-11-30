-- 0321b: weekly, fortnightly and semi-monthly runs honour manual loss-of-pay overrides, arrears and mid-period salary revisions.
-- Pay is entitled over the period's own days; arrears compare an earlier run's period with what was paid for it (the arrears line is keyed by the earlier period's start date).
begin;

CREATE OR REPLACE FUNCTION hr._pay_segments_range(p_org uuid, p_from date, p_to date, p_emps bigint[])
 RETURNS TABLE(employee_id bigint, pay_id bigint, days integer, total integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with m as (select p_from as m1, p_to as m2),
  a as (select ep.employee_id as eid, ep.id as pid, ep.effective_from as ef,
               lead(ep.effective_from) over (partition by ep.employee_id order by ep.effective_from) as nxt,
               row_number() over (partition by ep.employee_id order by ep.effective_from) as rn
        from hr.employee_pay ep, m
        where ep.org_id = p_org and ep.employee_id = any (p_emps) and ep.effective_from <= m.m2),
  s as (select a.eid, a.pid,
               (least(coalesce(a.nxt - 1, m.m2), m.m2) - case when a.rn = 1 then m.m1 else greatest(a.ef, m.m1) end + 1) as d
        from a, m)
  select s.eid, s.pid, s.d, (sum(s.d) over (partition by s.eid))::int from s where s.d > 0
$function$;

create or replace function hr._pay_segments(p_org uuid, p_month date, p_emps bigint[]) returns table(employee_id bigint, pay_id bigint, days integer, total integer)
 language sql stable security definer set search_path to '' as $f$
 select * from hr._pay_segments_range(p_org, date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month - 1 day')::date, p_emps) $f$;
create or replace function hr._entitled_range(p_org uuid, p_from date, p_to date, p_emps bigint[]) returns table(employee_id bigint, component_id bigint, amount numeric)
 language sql stable security definer set search_path to '' as $f$
  with seg as (select * from hr._pay_segments_range(p_org, p_from, p_to, p_emps)),
  pl as (select * from hr._pay_lines(p_org, date_trunc('month', p_to)::date, (select coalesce(array_agg(s.pay_id), '{}') from seg s)))
  select seg.employee_id, pl.component_id, round(sum(pl.amount * seg.days / seg.total::numeric))
  from seg join pl on pl.pay_id = seg.pay_id
  group by seg.employee_id, pl.component_id $f$;
create or replace function hr._entitled(p_org uuid, p_month date, p_emps bigint[]) returns table(employee_id bigint, component_id bigint, amount numeric)
 language sql stable security definer set search_path to '' as $f$
 select * from hr._entitled_range(p_org, date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month - 1 day')::date, p_emps) $f$;
revoke all on function hr._pay_segments_range(uuid, date, date, bigint[]), hr._entitled_range(uuid, date, date, bigint[]) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION hr._arrears_range(p_org uuid, p_from date, p_to date, p_emps bigint[], p_back integer)
 RETURNS TABLE(employee_id bigint, component_id bigint, arrears_month date, amount numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; v_end date; v_ids bigint[];
begin
  for r in select pr.id, pr.month, pr.approved_at, pr.period_start, pr.period_end, pr.frequency from hr.payroll_run pr
           where pr.org_id = p_org and pr.status in ('approved', 'paid') and pr.period_end < p_from
             and pr.month >= (date_trunc('month', p_to)::date - make_interval(months => p_back))::date
           order by pr.period_start loop
    v_end := r.period_end;
    select coalesce(array_agg(s.employee_id), '{}') into v_ids from hr.payslip s where s.run_id = r.id and s.employee_id = any (p_emps);
    continue when cardinality(v_ids) = 0;
    continue when not (
      exists (select 1 from hr.employee_pay ep where ep.org_id = p_org and ep.employee_id = any (v_ids)
                and ep.created_at > r.approved_at and ep.effective_from <= v_end)
      or exists (select 1 from hr.da_rate d where d.org_id = p_org and d.created_at > r.approved_at and d.effective_from <= v_end)
      or exists (select 1 from hr.pay_matrix x where x.org_id = p_org and x.created_at > r.approved_at and x.effective_from <= v_end));
    return query
    with ps as (select s.employee_id as eid, s.paid_days, s.basis_days, s.currency as cur from hr.payslip s where s.run_id = r.id and s.employee_id = any (v_ids)),
    ent as (select en.employee_id as eid, en.component_id as cid,
                   case when c.prorate then round(en.amount * (case r.frequency when 'weekly' then 12.0 / 52 when 'fortnightly' then 12.0 / 26 when 'semi_monthly' then 0.5 else 1 end) * ps.paid_days / ps.basis_days, case when ps.cur = 'INR' then 0 else 2 end)
                        else round(en.amount * (case r.frequency when 'weekly' then 12.0 / 52 when 'fortnightly' then 12.0 / 26 when 'semi_monthly' then 0.5 else 1 end), case when ps.cur = 'INR' then 0 else 2 end) end as amt
            from hr._entitled_range(p_org, r.period_start, r.period_end, v_ids) en
            join ps on ps.eid = en.employee_id
            join hr.pay_component c on c.id = en.component_id and c.kind = 'earning'),
    paid as (select s2.employee_id as eid, l.component_id as cid, sum(coalesce(l.amount_fx, l.amount)) as amt
             from hr.payslip_line l
             join hr.payslip s2 on s2.id = l.payslip_id
             join hr.payroll_run r2 on r2.id = s2.run_id
             where r2.org_id = p_org and r2.status in ('approved', 'paid') and s2.employee_id = any (v_ids)
               and l.component_id is not null and l.kind = 'earning'
               and ((l.arrears_month is null and l.source = 'pay' and r2.id = r.id) or l.arrears_month = r.period_start)
             group by s2.employee_id, l.component_id)
    select coalesce(ent.eid, paid.eid), coalesce(ent.cid, paid.cid), r.period_start, coalesce(ent.amt, 0) - coalesce(paid.amt, 0)
    from ent full join paid on paid.eid = ent.eid and paid.cid = ent.cid
    where coalesce(ent.amt, 0) - coalesce(paid.amt, 0) <> 0;
  end loop;
end $function$;

create or replace function hr._arrears(p_org uuid, p_month date, p_emps bigint[], p_back integer) returns table(employee_id bigint, component_id bigint, arrears_month date, amount numeric)
 language sql stable security definer set search_path to '' as $f$
 select * from hr._arrears_range(p_org, date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month - 1 day')::date, p_emps, p_back) $f$;
revoke all on function hr._arrears_range(uuid, date, date, bigint[], integer) from public, anon, authenticated;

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
    from hr.lop_override lo join scope e on e.id = lo.employee_id, m where lo.month = date_trunc('month', m.m2)::date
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


-- people's pay options for the screen
create or replace function hr.pay_options_list(p_org uuid) returns table(employee_id bigint, currency text, frequency text, effective_frequency text, fx_override numeric, esi_disability boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'You cannot see this'; end if;
  return query
  select e.id, coalesce(o.pay_currency, 'INR'), o.pay_frequency, hr._emp_freq(p_org, e.id, hr.today()), o.fx_override, coalesce(s.esi_disability, false)
    from hr.employee e left join hr.employee_pay_option o on o.org_id = e.org_id and o.employee_id = e.id
    left join hr.employee_stat s on s.org_id = e.org_id and s.employee_id = e.id
   where e.org_id = p_org;
end $$;

-- people of a run paid outside the system (another currency): amounts in both currencies
create or replace function hr.run_outside(p_run bigint) returns table(code text, name text, currency text, fx_rate numeric, net_fx numeric, net_inr numeric)
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not (hr._pay_manage(r.org_id) or (hr.has_role(r.org_id, 'accounts') and r.status in ('approved', 'paid'))) then raise exception 'You cannot open this run'; end if;
  return query select s.snapshot ->> 'code', s.snapshot ->> 'name', s.currency, s.fx_rate, s.net_fx, s.net_pay from hr.payslip s where s.run_id = p_run and s.currency <> 'INR' order by 1;
end $$;
revoke all on function hr.pay_options_list(uuid), hr.run_outside(bigint) from public, anon;
grant execute on function hr.pay_options_list(uuid), hr.run_outside(bigint) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;
