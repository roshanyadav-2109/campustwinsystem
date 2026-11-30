-- 0303: Supabase (pg-safeupdate) refuses UPDATE/DELETE without WHERE from API calls; add `where true` to temp-table statements that lack one.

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
    v_narr := 'Salary ' || to_char(r.month, 'Mon YYYY');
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
    where s.run_id = p_run and s.net_pay > 0 and not hr._slip_held(s.id);
  else
    create temp table _bf on commit drop as
    select s.id as sid, s.employee_id as eid, s.snapshot ->> 'code' as code, coalesce(nullif(pr.account_holder, ''), s.snapshot ->> 'name') as holder0,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc,
           pr.bank_name as bank, s.net_pay as amt, 'Salary ' || to_char(s.month, 'Mon YYYY') || ' (released)' as narr
      from hr.payslip s join hr.payroll_run r2 on r2.id = s.run_id and r2.status in ('approved', 'paid')
      join hr.employee_secret x on x.employee_id = s.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
      left join hr.employee_private pr on pr.employee_id = s.employee_id
     where s.org_id = p_org and s.net_pay > 0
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
             'reason', case when s.net_pay <= 0 then 'Net pay is zero'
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
end $function$
;

CREATE OR REPLACE FUNCTION hr.calculate_run(p_run bigint, p_from_id bigint DEFAULT NULL::bigint, p_to_id bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r hr.payroll_run; s hr.payroll_setting; m1 date; m2 date; v_n integer; v_enc bigint; v_t timestamptz := clock_timestamp();
  v_t1 numeric; v_t2 numeric; v_t3 numeric; v_t4 numeric; v_t5 numeric; v_proj boolean := false;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found then raise exception 'Payroll run not found'; end if;
  if auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'Only Payroll or the HR Head can calculate a run'; end if;
  if r.status not in ('draft', 'calculated') then raise exception 'This run is %. Reverse it to calculate again.', r.status; end if;
  if not hr.writable(r.org_id) then raise exception 'This organisation is read-only'; end if;
  m1 := r.month; m2 := (r.month + interval '1 month - 1 day')::date;
  s := hr._ensure_setting(r.org_id);
  if m2 >= hr.today() then
    -- D: from the chosen day of the month, calculate early; days not yet over are taken as worked and the run is marked projected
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
         case when s.days_basis = '30' then 30 else a.days_in_month end as basis
  from hr.attendance_summary_core(r.org_id, m1) a
  join hr.employee e on e.org_id = r.org_id and e.id = a.employee_id
  left join hr.lop_override lo on lo.employee_id = a.employee_id and lo.month = m1
  where (r.location_ids is null or e.location_id = any (r.location_ids))
    and (p_from_id is null or a.employee_id >= p_from_id) and (p_to_id is null or a.employee_id <= p_to_id)
    and exists (select 1 from hr.employee_pay ep where ep.org_id = r.org_id and ep.employee_id = a.employee_id and ep.effective_from <= m2)
    and not exists (select 1 from hr.payslip ps join hr.payroll_run pr on pr.id = ps.run_id   -- B8: already paid in another live run this month
                     where ps.org_id = r.org_id and ps.employee_id = a.employee_id and ps.month = m1 and ps.run_id <> r.id and pr.status <> 'reversed');
  alter table _pr_emp add column unpaid numeric, add column paid numeric;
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
                              source text not null default 'pay', rate_amt numeric) on commit drop;
  insert into _pr_line (employee_id, component_id, code, label, kind, amount, sort, pf_wage, esi_wage, taxable, code_wage, rate_amt)
  select en.employee_id, c.id, c.code, c.name, c.kind,
         case when c.prorate then round(en.amount * e.paid / e.basis) else en.amount end,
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
  if s.arrears_months > 0 then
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
  where q.amount > 0 and exists (select 1 from _pr_line x where x.employee_id = q.employee_id and x.kind = 'earning');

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
                                        jsonb_build_object('code', 'PF_RATE', 'kind', 'rate', 'amount', coalesce(t.pf_rate, 0)))) as j
    from per p left join rt t on t.employee_id = p.employee_id;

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

  -- B2: keep the statutory figures with the payslip; approval posts exactly these
  insert into hr.payslip_ledger (payslip_id, org_id, run_id, employee_id, month, ledger, prior_sig)
  select p.id, r.org_id, r.id, p.employee_id, m1, st.j -> 'ledger', coalesce(sg.sig, 0)
    from _pr_stat st join hr.payslip p on p.run_id = r.id and p.employee_id = st.employee_id
    left join hr._ledger_sigs(r.org_id, m1) sg on sg.employee_id = p.employee_id
   where st.j -> 'ledger' is not null;
  v_t5 := extract(milliseconds from clock_timestamp() - v_t);
  -- 6. totals per payslip, the labour-code wage test, notes
  update hr.payslip p set
    gross_pay = t.gross, total_deduction = t.ded, net_pay = t.gross - t.ded, employer_cost_amount = t.gross + t.emp,
    code_wage_amount = greatest(t.wages, round(t.gross * s.wage_floor_percent / 100)),
    wage_floor_applied = t.wages < round(t.gross * s.wage_floor_percent / 100),
    notes = coalesce((select jsonb_agg(n) from _pr_stat st, jsonb_array_elements(coalesce(st.j -> 'notes', '[]'::jsonb)) n
                      where st.employee_id = p.employee_id), '[]'::jsonb)
            || case when v_proj then jsonb_build_array('Projected: days from ' || to_char(hr.today(), 'DD Mon') || ' to the month end are taken as worked') else '[]'::jsonb end
  from (select l.employee_id,
               coalesce(sum(l.amount) filter (where l.kind = 'earning'), 0) as gross,
               coalesce(sum(l.amount) filter (where l.kind = 'deduction'), 0) as ded,
               coalesce(sum(l.amount) filter (where l.kind = 'employer'), 0) as emp,
               coalesce(sum(l.amount) filter (where l.kind = 'earning' and l.code_wage), 0) as wages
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
end $function$
;
