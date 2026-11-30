-- 0294b (Fable round 2, payroll and settlement): settlement needs the last month's approved payroll (or a logged 'no salary due'), a run
-- cannot be reversed under a settlement, leave encashment exemption (10(10AA)), settlement tax posted to the right month with its amount paid,
-- loans: a second person sanctions and forecloses, the Rs 20,000 test is per person and the benefit runs from disbursal.
begin;


alter table hr.full_final add column if not exists no_salary_note text, add column if not exists no_salary_by uuid, add column if not exists no_salary_at timestamptz,
  add column if not exists ledger_gross numeric;

-- the last month's salary is paid by an approved run (the settlement's tax needs it), or Payroll says in writing that none is due
create or replace function hr._ff_salary_ok(p_ff bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select f.no_salary_note is not null or exists (
    select 1 from hr.payslip p join hr.payroll_run r on r.id = p.run_id
     where p.employee_id = f.employee_id and p.month = date_trunc('month', s.last_working_day)::date and r.status in ('approved', 'paid')
       and (f.calculated_at is null or r.approved_at is null or r.approved_at <= f.calculated_at))
  from hr.full_final f join hr.separation s on s.id = f.separation_id where f.id = p_ff
$$;
revoke execute on function hr._ff_salary_ok(bigint) from public, anon, authenticated;

create or replace function hr.ff_no_salary_due(p_ff bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare f hr.full_final;
begin
  select * into f from hr.full_final where id = p_ff for update;
  if not found or auth.uid() is null or not hr._pay_manage(f.org_id) then raise exception 'Only Payroll or the HR Head can do this'; end if;
  if hr._is_self(f.org_id, f.employee_id) then raise exception 'You cannot do this for your own settlement'; end if;
  if f.status <> 'draft' then raise exception 'The settlement is %', f.status; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why no salary is due for the last month'; end if;
  update hr.full_final set no_salary_note = left(btrim(p_reason), 300), no_salary_by = auth.uid(), no_salary_at = now() where id = f.id;
  perform hr.log_event(f.org_id, 'change', 'no_salary_due', 'full_final', f.id::text, left(btrim(p_reason), 200));
end $$;
revoke execute on function hr.ff_no_salary_due(bigint, text) from public, anon;
grant execute on function hr.ff_no_salary_due(bigint, text) to authenticated;

CREATE OR REPLACE FUNCTION hr.submit_ff(p_ff bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if not hr._ff_salary_ok(f.id) then
    raise exception 'Approve the payroll run for the last month first (and calculate this settlement again after it), or record in writing that no salary is due'; end if;
  update hr.full_final set status = 'submitted', submitted_by = auth.uid(), submitted_at = now() where id = f.id;
  perform hr.log_event(f.org_id, 'change', 'submitted', 'full_final', f.id::text, null);
end $function$;

CREATE OR REPLACE FUNCTION hr.approve_ff(p_ff bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare f hr.full_final; s hr.separation; x record; v_year integer; v_bal numeric; v_l hr.loan;
begin
  select * into f from hr.full_final where id = p_ff for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(f.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can approve a settlement'; end if;
  if hr._is_self(f.org_id, f.employee_id) then raise exception 'You cannot approve your own settlement'; end if;
  if f.status <> 'submitted' then raise exception 'The settlement has to be submitted first (it is %)', f.status; end if;
  if auth.uid() is not distinct from f.prepared_by or auth.uid() is not distinct from f.calculated_by or auth.uid() is not distinct from f.submitted_by then
    raise exception 'A different person must approve this settlement: you prepared, calculated or submitted it'; end if;
  select * into s from hr.separation where id = f.separation_id;
  if not hr._ff_salary_ok(f.id) then
    raise exception 'The last month''s payroll is not approved (or was approved after this settlement was calculated). Send it back and calculate again, or record that no salary is due'; end if;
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
  for x in select ln.ref_id as type_id, ln.qty from hr.full_final_line ln where ln.ff_id = f.id and ln.source = 'encashment' and ln.qty is not null loop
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
  perform hr._ff_post_tds(f.id);   -- 0289: the settlement's tax goes to the statutory ledger
  perform hr.log_event(f.org_id, 'change', 'approved', 'full_final', f.id::text, null);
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
  if exists (select 1 from hr.payroll_run x where x.org_id = r.org_id and x.month > r.month and x.status in ('approved', 'paid')
                and (x.location_ids is null or r.location_ids is null or x.location_ids && r.location_ids)) then
    raise exception 'This run cannot be reversed yet: % is already approved or paid. Reverse the latest month first and work back to %.',   -- 0289: B6, says which months
      (select string_agg(to_char(x.month, 'Mon YYYY'), ', ' order by x.month desc) from hr.payroll_run x
        where x.org_id = r.org_id and x.month > r.month and x.status in ('approved', 'paid') and (x.location_ids is null or r.location_ids is null or x.location_ids && r.location_ids)),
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
  delete from hr.stat_ledger l using hr.payslip p
   where p.run_id = p_run and l.org_id = r.org_id and l.employee_id = p.employee_id and l.month = r.month;
  perform hr._ff_ledger_add(r.org_id, r.month, (select array_agg(p.employee_id) from hr.payslip p where p.run_id = p_run));   -- 0289: settlements for this month stay
  perform hr.log_event(r.org_id, 'change', 'reversed', 'payroll_run', p_run::text, to_char(r.month, 'Mon YYYY'));
end $function$;

CREATE OR REPLACE FUNCTION hr.calculate_ff(p_sep bigint, p_last_wage numeric DEFAULT NULL::numeric, p_bonus_pct numeric DEFAULT NULL::numeric)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s hr.separation; e hr.employee; f hr.full_final; fl hr.flow_setting; ps hr.payroll_setting;
  m1 date; v_basic numeric := 0; v_gross numeric := 0; v_div numeric; v_wage numeric; v_bonus numeric; t record; v_days numeric; v_amt numeric; g jsonb; w jsonb := '[]'::jsonb;
  c record; l record; d jsonb; v_nt numeric; v_tx numeric; v_run text; v_per numeric; v_n integer;
  v_enc_amt numeric := 0; v_enc_days numeric := 0; v_ex_left numeric := 0; v_ex_part numeric; v_yrs numeric;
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
  update hr.full_final set last_wage = v_wage, bonus_pct = v_bonus, calculated_by = auth.uid(), calculated_at = clock_timestamp(), as_of = s.last_working_day where id = f.id returning * into f;
  delete from hr.full_final_line where ff_id = f.id and source <> 'manual';

  select coalesce(sum(en.amount) filter (where c2.role in ('basic', 'da')), 0), coalesce(sum(en.amount) filter (where c2.kind = 'earning'), 0)
    into v_basic, v_gross
    from hr._entitled(s.org_id, m1, array[e.id]) en join hr.pay_component c2 on c2.id = en.component_id;
  if v_gross <= 0 then w := hr._ff_warn(w, 'warn', 'No salary is on record for ' || to_char(m1, 'Mon YYYY') || ', so leave encashment and notice recovery use Rs 0'); end if;

  -- leave encashment: leave types marked encashable, balance in the cycle of the last day, whole and half days
  -- 0294 (H7): on death all of it is exempt; on retirement or resignation (not government) the exempt part is the least of the amount received, ten months'
  -- salary, the cash value of leave at credit (at most 30 days for each year of service) and Rs 25,00,000; the rest is taxed. Anything else is taxed in full.
  select coalesce(sum(round(floor(x.bal * 2) / 2 * v_basic / v_div)), 0), coalesce(sum(floor(x.bal * 2) / 2), 0) into v_enc_amt, v_enc_days
    from (select coalesce(sum(l2.days), 0) as bal from hr.leave_type lt
          left join hr.leave_ledger l2 on l2.employee_id = e.id and l2.leave_type_id = lt.id and l2.year = hr.leave_year(lt.cycle_start_month, s.last_working_day)
          where lt.org_id = s.org_id and lt.active and lt.encashable group by lt.id) x where x.bal >= 0.5;
  v_yrs := greatest(0, (s.last_working_day - e.date_of_joining + 1) / 365.25);
  if s.kind = 'death' then v_ex_left := v_enc_amt;
  elsif s.kind in ('retirement', 'resignation') then
    v_ex_left := greatest(0, least(v_enc_amt, 10 * v_basic, 2500000, round(least(v_enc_days, 30 * v_yrs) * v_basic / v_div)));
  end if;
  if v_enc_amt > 0 and s.kind in ('retirement', 'resignation') then
    w := hr._ff_warn(w, 'info', 'Leave encashment: Rs ' || round(v_ex_left) || ' of Rs ' || v_enc_amt || ' is exempt under section 10(10AA) (the least of the amount, 10 months'' salary, leave at credit up to 30 days a year, Rs 25 lakh). The 10 months'' average uses the last month''s basic and the Rs 25 lakh is for all employers together: the CA must confirm');
  end if;
  for t in select lt.id, lt.name, coalesce(sum(l2.days), 0) as bal
           from hr.leave_type lt
           left join hr.leave_ledger l2 on l2.employee_id = e.id and l2.leave_type_id = lt.id and l2.year = hr.leave_year(lt.cycle_start_month, s.last_working_day)
           where lt.org_id = s.org_id and lt.active and lt.encashable group by lt.id, lt.name order by lt.name loop
    v_days := floor(t.bal * 2) / 2;
    if v_days > 0 then
      v_amt := round(v_days * v_basic / v_div);
      if v_amt > 0 then
        v_ex_part := least(v_amt, v_ex_left); v_ex_left := v_ex_left - v_ex_part;
        if v_ex_part > 0 then
          perform hr._ff_line(f, 'earning', 'ENCASH', 'Leave encashment: ' || t.name || ' (' || v_days::float8::text || ' days)' || case when v_amt > v_ex_part then ', exempt part' else '' end, v_ex_part, false, 'encashment', t.id, v_days, 10);
        end if;
        if v_amt > v_ex_part then
          perform hr._ff_line(f, 'earning', 'ENCASH', 'Leave encashment: ' || t.name || case when v_ex_part > 0 then ', taxable part' else ' (' || v_days::float8::text || ' days)' end, v_amt - v_ex_part, true, 'encashment', t.id, case when v_ex_part > 0 then null else v_days end, 11);
        end if;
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
end $function$;

CREATE OR REPLACE FUNCTION hr._ff_ledger_add(p_org uuid, p_month date, p_employees bigint[] DEFAULT NULL::bigint[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer; m1 date := date_trunc('month', p_month)::date;
begin
  with f as (select ff.employee_id, sum(ff.ledger_tds) as t, sum(ff.ledger_taxable) as x, sum(coalesce(ff.ledger_gross, 0)) as g from hr.full_final ff
              where ff.org_id = p_org and ff.ledger_month = m1 and ff.ledger_tds > 0 and ff.status in ('approved', 'paid')
                and (p_employees is null or ff.employee_id = any (p_employees))
              group by ff.employee_id)
  insert into hr.stat_ledger (org_id, employee_id, month, taxable, tds, gross, posted_by)
  select p_org, f.employee_id, m1, f.x, f.t, f.g, auth.uid() from f
  on conflict (org_id, employee_id, month) do update
    set taxable = hr.stat_ledger.taxable + excluded.taxable, tds = hr.stat_ledger.tds + excluded.tds, gross = coalesce(hr.stat_ledger.gross, 0) + excluded.gross, posted_at = now();
  get diagnostics n = row_count;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION hr._ff_post_tds(p_ff bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare f hr.full_final; s hr.separation; v_tds numeric; v_x numeric; v_m date := date_trunc('month', hr.today())::date; v_note text := ''; v_fy date; v_q integer;
begin
  select * into f from hr.full_final where id = p_ff for update;
  select * into s from hr.separation where id = f.separation_id;
  -- 0294 (M3): the tax belongs to the month of the last working day; if that quarter's return is already filed it goes to this month and is flagged
  v_fy := hr._fy_start(s.last_working_day);
  v_m := date_trunc('month', s.last_working_day)::date;
  if v_fy < hr._fy_start(hr.today()) then v_m := (v_fy + interval '11 months')::date; end if;
  v_q := ((extract(month from v_m)::int + 8) % 12) / 3 + 1;
  if exists (select 1 from hr.tds_filing t where t.org_id = f.org_id and t.fy_start = v_fy and t.quarter = v_q) then
    v_m := date_trunc('month', hr.today())::date; v_note := ' (the return for that quarter is already filed: posted in this month, the CA must check a correction statement)';
  end if;
  v_tds := coalesce((select sum(l.amount) from hr.full_final_line l where l.ff_id = f.id and l.source = 'tax' and l.code = 'TDS'), 0);
  v_x := coalesce(nullif(f.tax ->> 'settlement_taxable', '')::numeric, 0);
  update hr.full_final set ledger_month = case when v_tds > 0 then v_m end, ledger_tds = v_tds, ledger_taxable = case when v_tds > 0 then v_x else 0 end, ledger_gross = case when v_tds > 0 then coalesce(f.total_earning, 0) else 0 end where id = f.id;
  if v_tds > 0 then
    perform hr._ff_ledger_add(f.org_id, v_m, array[f.employee_id]);
    perform hr.log_event(f.org_id, 'change', 'posted', 'full_final_tds', f.id::text, 'Tax Rs ' || v_tds || ' in ' || to_char(v_m, 'Mon YYYY') || v_note);
  end if;
end $function$;

CREATE OR REPLACE FUNCTION hr.sanction_loan(p_loan bigint, p_rate numeric, p_tenure integer, p_method text, p_start date, p_disbursed date, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l hr.loan; e hr.employee; fl hr.flow_setting; v_start date := date_trunc('month', p_start)::date; v_gross numeric; v_first numeric; v_last date; v_rate numeric;
begin
  select * into l from hr.loan where id = p_loan for update;
  if not found or auth.uid() is null or not hr._pay_manage(l.org_id) then raise exception 'Only Payroll or the HR Head can sanction a loan'; end if;
  if not hr.writable(l.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(l.org_id, l.employee_id) or l.employee_id is not distinct from hr.my_employee(l.org_id) then raise exception 'You cannot sanction your own loan'; end if;
  if l.status <> 'requested' then raise exception 'This loan is %, not waiting for a decision', l.status; end if;
  if l.requested_by is not distinct from auth.uid() then raise exception 'A different person must sanction this loan: you raised the request'; end if;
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
         perquisite = (l.kind = 'loan' and fl.loan_benchmark_rate is not null and v_rate < fl.loan_benchmark_rate
                       and l.principal + coalesce((select sum(x.principal) from hr.loan x where x.org_id = l.org_id and x.employee_id = l.employee_id and x.kind = 'loan' and x.status = 'active' and x.id <> l.id), 0) > 20000)
   where id = l.id;
  perform hr.log_event(l.org_id, 'change', 'sanctioned', 'loan', l.id::text, e.code || ' ' || e.full_name);
  return hr.loan_get(l.id);
end $function$;

CREATE OR REPLACE FUNCTION hr.foreclose_loan(p_loan bigint, p_on date, p_ref text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l hr.loan; d jsonb;
begin
  select * into l from hr.loan where id = p_loan for update;
  if not found or auth.uid() is null or not hr._pay_manage(l.org_id) then raise exception 'Only Payroll or the HR Head can foreclose a loan'; end if;
  if not hr.writable(l.org_id) then raise exception 'This organisation is read-only'; end if;
  if hr._is_self(l.org_id, l.employee_id) then raise exception 'You cannot foreclose your own loan'; end if;
  if l.status <> 'active' then raise exception 'This loan is %', l.status; end if;
  if char_length(btrim(coalesce(p_ref, ''))) < 3 then raise exception 'Enter the payment reference of the amount received'; end if;
  if auth.uid() is not distinct from l.sanctioned_by or auth.uid() is not distinct from l.requested_by then
    raise exception 'A different person must foreclose this loan: you raised or sanctioned it'; end if;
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
end $function$;


-- the Rs 20,000 test is per person (all loans outstanding together), and the benefit runs from the day the money is paid out, not from the first instalment
create or replace function hr._loan_perq_rows(p_org uuid, p_employees bigint[], p_from date, p_to date)
returns table(employee_id bigint, month date, amount numeric)
language sql stable security definer set search_path = '' as $$
  with b as (
    select l.employee_id, l.annual_rate, fl.loan_benchmark_rate as br, m.m as month, m.opening
      from hr.loan l join hr.flow_setting fl on fl.org_id = l.org_id and fl.loan_benchmark_rate is not null
      cross join lateral (
        select i.due_month as m, i.opening from hr.loan_installment i where i.loan_id = l.id and i.status <> 'cancelled'
        union all
        select g::date, l.principal from generate_series(date_trunc('month', l.disbursed_on), (l.start_month - interval '1 month'), interval '1 month') g
         where l.disbursed_on is not null and l.start_month is not null and date_trunc('month', l.disbursed_on) < l.start_month
      ) m
     where l.org_id = p_org and l.kind = 'loan' and l.status in ('active', 'closed', 'foreclosed') and l.employee_id = any (p_employees)
       and m.m >= p_from and m.m < p_to),
  a as (select b.*, sum(b.opening) over (partition by b.employee_id, b.month) as agg from b)
  select a.employee_id, a.month, sum(round(a.opening * (a.br - a.annual_rate) / 1200, 2))
    from a where a.agg > 20000 and a.annual_rate < a.br group by a.employee_id, a.month
$$;
revoke execute on function hr._loan_perq_rows(uuid, bigint[], date, date) from public, anon, authenticated;

create or replace function hr._loan_perq_month(p_org uuid, p_month date, p_employees bigint[])
returns table(employee_id bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  select r.employee_id, sum(r.amount) from hr._loan_perq_rows(p_org, p_employees, date_trunc('month', p_month)::date, (date_trunc('month', p_month) + interval '1 month')::date) r
   where exists (select 1 from hr.loan l where l.org_id = p_org and l.employee_id = any (p_employees) and l.kind = 'loan' and l.status in ('active', 'closed', 'foreclosed')) group by r.employee_id
$$;
create or replace function hr._loan_perq_future(p_org uuid, p_employee bigint, p_from date, p_to date)
returns numeric
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from hr.loan l where l.org_id = p_org and l.employee_id = p_employee and l.kind = 'loan' and l.status in ('active', 'closed', 'foreclosed'))
              then (select coalesce(sum(r.amount), 0) from hr._loan_perq_rows(p_org, array[p_employee], p_from, p_to) r) else 0 end
$$;

commit;
