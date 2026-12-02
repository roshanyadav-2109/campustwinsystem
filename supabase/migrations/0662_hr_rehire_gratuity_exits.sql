-- 0662 Conditions check, area 05 (HR): rehire, gratuity, death, separation loose ends, maternity leave.
-- 1. Rehire: a person who has left can be hired again. The old record stays (status left, former-employee access to
--    old payslips and settlement); the new record points to it (previous_employee_id) and the service book says
--    "Rejoined". Email and login are unique only among people who have not left. HR decides whether service is
--    continuous (hr.set_service_continuity): gratuity then counts from the first joining date (employee.service_from).
-- 2. Gratuity: 4 years and 240 days counts as 5 (rate gratuity_240_days, 1 = on, the default; not for fixed-term), and
--    the HR Head can record a forfeiture order on a termination (section 4(6)); the settlement then pays none.
-- 3. Death: the settlement lists the nominees and their shares (or says to pay the legal heirs on proof).
-- 4. "Left" can no longer be typed into the service book (it skipped clearance, settlement and role removal).
-- 5. A failed nightly completion of a separation is logged instead of being silently skipped.
-- 6. On accepting a separation, leave after the last working day is cancelled (approved leave given back), and new
--    leave beyond the last working day is refused.
-- 7. Maternity leave in the demo is counted in calendar days (26 weeks), and the existing demo type is fixed.
begin;

alter table hr.employee add column if not exists previous_employee_id bigint references hr.employee(id) on delete set null;
alter table hr.employee add column if not exists service_from date;
alter table hr.separation add column if not exists gratuity_forfeit boolean not null default false;
alter table hr.separation add column if not exists gratuity_forfeit_ref text check (gratuity_forfeit_ref is null or char_length(gratuity_forfeit_ref) <= 100);

-- email and login unique among people still employed (a rehired person has a left record with the same email/login)
drop index if exists hr.employee_org_email;
create unique index employee_org_email on hr.employee (org_id, lower(email)) where email is not null and status <> 'left';
drop index if exists hr.employee_org_user;
create unique index employee_org_user on hr.employee (org_id, user_id) where user_id is not null and status <> 'left';

insert into hr.stat_rate (code, value, effective_from)
select 'gratuity_240_days', 1, date '1972-01-01'
where not exists (select 1 from hr.stat_rate where code = 'gratuity_240_days');

CREATE OR REPLACE FUNCTION hr.hire_candidate(p_offer bigint, p_code text, p_manager bigint DEFAULT NULL::bigint, p_onboarding bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o hr.offer; a hr.application; ap hr.applicant; v_emp bigint; ex hr.employee; v_kind text; v_prev hr.employee;
begin
  select * into o from hr.offer where id = p_offer for update;
  if not found or not hr.can_edit_records(o.org_id) then raise exception 'Only HR can hire'; end if;
  if o.status <> 'accepted' then raise exception 'Mark the offer as accepted first'; end if;
  select * into a from hr.application where id = o.application_id for update;
  if a.stage = 'hired' then raise exception 'This candidate has already been hired'; end if;
  select * into ap from hr.applicant where id = a.applicant_id;
  if ap.source = 'internal' then
    select * into ex from hr.employee e
     where e.org_id = o.org_id and e.status <> 'left' and (lower(e.email) = lower(ap.email) or lower(e.personal_email) = lower(ap.email)) limit 1;
    if found then
      v_kind := case when o.designation_id is distinct from ex.designation_id and o.designation_id is not null then 'promoted' else 'transferred' end;
      update hr.employee set department_id = coalesce(o.department_id, department_id), designation_id = coalesce(o.designation_id, designation_id),
             location_id = coalesce(o.location_id, location_id), manager_id = coalesce(p_manager, manager_id),
             staff_category = coalesce(o.staff_category, staff_category), post_type = coalesce(o.post_type, post_type)
       where id = ex.id;
      perform hr.add_service_event(ex.id, v_kind, o.joining_on, 'Moved by internal application',
        'Offer ' || o.number, (select d.name from hr.designation d where d.id = ex.designation_id), (select d.name from hr.designation d where d.id = o.designation_id),
        null, null, o.designation_id, o.department_id, o.location_id);
      update hr.application set stage = 'hired', stage_changed_at = now(), hired_employee_id = ex.id where id = a.id;
      if p_onboarding is not null then perform hr.start_onboarding(ex.id, p_onboarding); end if;
      perform hr.log_event(o.org_id, 'change', 'hired', 'application', a.id::text, 'Internal candidate moved: employee ' || ex.code);
      return ex.id;
    end if;
  end if;
  if nullif(btrim(coalesce(p_code, '')), '') is null then raise exception 'Give the employee number'; end if;
  -- 0662: a person who has left may be hired again (rehire); someone still employed may not be hired twice
  select * into v_prev from hr.employee e where e.org_id = o.org_id and lower(e.email) = lower(ap.email) and e.status = 'left'
   order by e.date_of_leaving desc nulls last, e.id desc limit 1;
  if exists (select 1 from hr.employee e where e.org_id = o.org_id and lower(e.email) = lower(ap.email) and e.status <> 'left') then
    raise exception 'An employee with this email already exists';
  end if;
  insert into hr.employee (org_id, code, full_name, email, phone, department_id, designation_id, location_id, manager_id, employment_type,
                           staff_category, post_type, date_of_joining)
  values (o.org_id, btrim(p_code), ap.full_name, lower(ap.email), ap.phone, o.department_id, o.designation_id, o.location_id, p_manager,
          o.employment_type, o.staff_category, o.post_type, o.joining_on)
  returning id into v_emp;
  if v_prev.id is not null then
    update hr.employee set previous_employee_id = v_prev.id where id = v_emp;
    insert into hr.service_event (org_id, employee_id, kind, effective_on, title, note, created_by)
    values (o.org_id, v_emp, 'note', coalesce(o.joining_on, hr.today()), 'Rejoined',
            left('Earlier employee ' || v_prev.code || ', joined ' || coalesce(to_char(v_prev.date_of_joining, 'DD Mon YYYY'), '?') || ', left '
                 || coalesce(to_char(v_prev.date_of_leaving, 'DD Mon YYYY'), '?') || '. Service counts afresh unless HR marks it continuous.', 1000), auth.uid());
  end if;
  update hr.application set stage = 'hired', stage_changed_at = now(), hired_employee_id = v_emp where id = a.id;
  if p_onboarding is not null then perform hr.start_onboarding(v_emp, p_onboarding); end if;
  perform hr.log_event(o.org_id, 'change', 'hired', 'application', a.id::text, 'Candidate hired as employee ' || btrim(p_code));
  return v_emp;
end $function$;


-- HR decides whether a rehired person's service is continuous (break condoned): gratuity then counts from the first joining.
create or replace function hr.set_service_continuity(p_employee bigint, p_continuous boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_first date; v_id bigint; n int := 0;
begin
  select * into e from hr.employee where id = p_employee for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(e.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can decide service continuity'; end if;
  if hr._is_self(e.org_id, e.id) then raise exception 'You cannot decide this for yourself'; end if;
  if e.previous_employee_id is null then raise exception 'This person has no earlier service here'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Give the order or reason'; end if;
  v_id := e.previous_employee_id; v_first := e.date_of_joining;
  while v_id is not null and n < 10 loop      -- earliest joining along the chain of earlier records
    select x.date_of_joining, x.previous_employee_id into v_first, v_id from hr.employee x where x.id = v_id and x.org_id = e.org_id;
    n := n + 1;
  end loop;
  update hr.employee set service_from = case when p_continuous then v_first end where id = e.id;
  insert into hr.service_event (org_id, employee_id, kind, effective_on, title, note, created_by)
  values (e.org_id, e.id, 'note', hr.today(), case when p_continuous then 'Service made continuous' else 'Service counted afresh' end,
          left(btrim(p_reason), 1000), auth.uid());
  perform hr.log_event(e.org_id, 'change', 'service_continuity', 'employee', e.id::text, e.code, null, jsonb_build_object('continuous', p_continuous, 'from', v_first));
end $$;
revoke all on function hr.set_service_continuity(bigint, boolean, text) from public, anon;
grant execute on function hr.set_service_continuity(bigint, boolean, text) to authenticated;

CREATE OR REPLACE FUNCTION hr.gratuity_amount(p_org uuid, p_employee bigint, p_as_of date, p_last_wage numeric DEFAULT NULL::numeric, p_exception boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e hr.employee; es hr.employee_stat; a interval; yrs int; mon int; dy int; rounded int; wage numeric; minyrs numeric; cap numeric;
        ok boolean; amt numeric; exact numeric;
begin
  if auth.uid() is not null and not hr.can_see_pay(p_org, p_employee) then raise exception 'You cannot see salary figures'; end if;
  select * into e from hr.employee where org_id = p_org and id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  select * into es from hr.employee_stat where org_id = p_org and employee_id = p_employee;
  a := age(p_as_of + 1, coalesce(e.service_from, e.date_of_joining));   -- 0662: continuous service of a rehired person
  yrs := extract(year from a)::int; mon := extract(month from a)::int; dy := extract(day from a)::int;
  rounded := yrs + case when mon > coalesce(hr.rate('gratuity_round_months', p_as_of), 6)
                          or (mon = coalesce(hr.rate('gratuity_round_months', p_as_of), 6) and dy > 0) then 1 else 0 end;
  exact := yrs + mon / 12.0 + dy / 365.0;
  minyrs := case when coalesce(es.fixed_term, false) then hr.rate('gratuity_fixed_term_min_years', p_as_of) else hr.rate('gratuity_min_years', p_as_of) end;
  cap := hr.rate('gratuity_cap', p_as_of);
  -- B3: basic plus DA from the pay revision in force at the exit date (not a part-month, prorated ledger figure)
  wage := coalesce(p_last_wage,
    (select sum(pl.amount) from hr._pay_lines(p_org, date_trunc('month', p_as_of)::date,
        array[(select ep.id from hr.employee_pay ep where ep.org_id = p_org and ep.employee_id = p_employee and ep.effective_from <= p_as_of
                order by ep.effective_from desc limit 1)]) pl
       join hr.pay_component c on c.id = pl.component_id and c.role in ('basic', 'da')),
    (select l.code_wage from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month <= p_as_of
      order by l.month desc limit 1));
  ok := e.gratuity_applicable and (p_exception or yrs >= minyrs
        -- 0662: 4 years and 240 days counts as 5 (continuous service as the courts read it); rate gratuity_240_days = 0 switches it off
        or (not coalesce(es.fixed_term, false) and coalesce(hr.rate('gratuity_240_days', p_as_of), 1) = 1 and yrs = minyrs - 1
            and (p_as_of + 1) - (coalesce(e.service_from, e.date_of_joining) + make_interval(years => yrs))::date >= 240));
  if wage is not null and ok then
    amt := least(round(wage * coalesce(hr.rate('gratuity_days', p_as_of), 15) / coalesce(hr.rate('gratuity_divisor', p_as_of), 26) * case when coalesce(es.fixed_term, false) and coalesce(hr.rate('gratuity_fixed_term_prorata', p_as_of), 0) = 1 then exact else rounded end), cap);   -- C7: exact months for fixed-term staff when the organisation's CA says so (rate row, default off)
  end if;
  return jsonb_build_object('eligible', ok, 'completed_years', yrs, 'extra_months', mon, 'years_counted', rounded, 'service_years', round(exact, 4),
                            'last_wage', wage, 'amount', amt, 'cap', cap, 'min_years', minyrs, 'applicable', e.gratuity_applicable);
end $function$;


-- HR Head records (or lifts) a gratuity forfeiture order on a termination, before the settlement is approved.
create or replace function hr.set_gratuity_forfeit(p_sep bigint, p_forfeit boolean, p_order_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare s hr.separation;
begin
  select * into s from hr.separation where id = p_sep for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(s.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can record a gratuity forfeiture'; end if;
  if hr._is_self(s.org_id, s.employee_id) then raise exception 'You cannot decide this for yourself'; end if;
  if s.kind <> 'termination' then raise exception 'Gratuity can be forfeited only on a termination for misconduct'; end if;
  if exists (select 1 from hr.full_final f where f.separation_id = s.id and f.status in ('approved', 'paid')) then
    raise exception 'The settlement is already approved'; end if;
  if p_forfeit and char_length(btrim(coalesce(p_order_ref, ''))) < 3 then raise exception 'Give the order reference'; end if;
  update hr.separation set gratuity_forfeit = coalesce(p_forfeit, false),
         gratuity_forfeit_ref = case when p_forfeit then left(btrim(p_order_ref), 100) end where id = s.id;
  perform hr.log_event(s.org_id, 'change', case when p_forfeit then 'gratuity_forfeited' else 'gratuity_forfeit_lifted' end, 'separation', s.id::text, p_order_ref);
end $$;
revoke all on function hr.set_gratuity_forfeit(bigint, boolean, text) from public, anon;
grant execute on function hr.set_gratuity_forfeit(bigint, boolean, text) to authenticated;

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
  if coalesce(s.gratuity_forfeit, false) then     -- 0662: forfeiture order on a termination
    w := hr._ff_warn(w, 'info', 'Gratuity forfeited by order ' || coalesce(s.gratuity_forfeit_ref, '') || ' (termination for misconduct, section 4(6))');
    e.gratuity_applicable := false;
  end if;
  if s.kind = 'death' then                        -- 0662: who receives the money
    w := hr._ff_warn(w, 'info', 'Pay to the nominees: ' || coalesce((select string_agg(fm.name || ' (' || fm.relation || ', ' || fm.nominee_for || ' ' || fm.nominee_share::float8 || '%)', ', ' order by fm.nominee_for, fm.id)
      from hr.family_member fm where fm.employee_id = e.id and fm.nominee_share > 0), 'no nominee is on record: pay the legal heirs on proof of succession'));
  end if;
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


CREATE OR REPLACE FUNCTION hr.add_service_event(p_employee bigint, p_kind text, p_effective date, p_title text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_from text DEFAULT NULL::text, p_to text DEFAULT NULL::text, p_until date DEFAULT NULL::date, p_order_ref text DEFAULT NULL::text, p_designation bigint DEFAULT NULL::bigint, p_department bigint DEFAULT NULL::bigint, p_location bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e hr.employee; v_id bigint; v_from text := nullif(btrim(p_from), ''); v_to text := nullif(btrim(p_to), '');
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
    update hr.employee set designation_id = p_designation where id = e.id;
  elsif p_kind = 'transferred' and (p_department is not null or p_location is not null) then
    select coalesce(v_from, concat_ws(', ',
        (select d.name from hr.department d where d.id = e.department_id),
        (select l.name from hr.location l where l.id = e.location_id))) into v_from;
    select coalesce(v_to, concat_ws(', ',
        (select d.name from hr.department d where d.org_id = e.org_id and d.id = coalesce(p_department, e.department_id)),
        (select l.name from hr.location l where l.org_id = e.org_id and l.id = coalesce(p_location, e.location_id)))) into v_to;
    update hr.employee set department_id = coalesce(p_department, department_id), location_id = coalesce(p_location, location_id) where id = e.id;
  elsif p_kind = 'left' then
    update hr.employee set status = 'left', date_of_leaving = p_effective where id = e.id;
  end if;

  insert into hr.service_event (org_id, employee_id, kind, effective_on, until_on, title, note, from_value, to_value, order_ref)
  values (e.org_id, e.id, p_kind, p_effective, p_until, nullif(btrim(p_title), ''), nullif(btrim(p_note), ''), v_from, v_to, nullif(btrim(p_order_ref), ''))
  returning id into v_id;
  return v_id;
end $function$;


CREATE OR REPLACE FUNCTION hr.run_due_separations()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s record; n integer := 0;
begin
  for s in select id from hr.separation where status = 'accepted' and last_working_day < hr.today() loop
    begin perform hr._finish_separation(s.id); n := n + 1;
    exception when others then   -- 0662: logged for HR instead of silently skipped
      begin
        perform hr.log_event((select x.org_id from hr.separation x where x.id = s.id), 'refused', 'complete_failed', 'separation', s.id::text,
                             left('Could not complete the separation: ' || sqlerrm, 160));
      exception when others then null; end;
    end;
  end loop;
  return n;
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
  select r.org_id, r.employee_id, r.leave_type_id, l.year, r.days, 'reversal', r.id, auth.uid(), 'Cancelled: after the last working day'
    from hr.leave_request r
    join lateral (select l2.year from hr.leave_ledger l2 where l2.request_id = r.id and l2.kind = 'leave' order by l2.id desc limit 1) l on true
   where r.employee_id = e.id and r.status = 'approved' and r.from_date > p_lwd
     and not exists (select 1 from hr.leave_ledger x where x.request_id = r.id and x.kind = 'reversal');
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


CREATE OR REPLACE FUNCTION hr.leave_request_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t hr.leave_type; v_days numeric;
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('hr.leave_recalc', true), '') = '1' then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.employee_id, new.leave_type_id, new.from_date, new.to_date, new.half_day)
       is distinct from (old.employee_id, old.leave_type_id, old.from_date, old.to_date, old.half_day) then
    raise exception 'A leave request cannot be changed after it is made; cancel it and apply again';
  end if;
  if tg_op = 'UPDATE' then
    new.days := old.days;
    return new;
  end if;
  select * into t from hr.leave_type where id = new.leave_type_id and org_id = new.org_id and active;
  if not found then raise exception 'This leave type is not available'; end if;
  if not hr.leave_eligible(t.id, new.employee_id) then raise exception '% does not apply to this employee', t.name; end if;
  if new.half_day and not t.half_day_allowed then raise exception 'Half days are not allowed for %', t.name; end if;
  if exists (select 1 from hr.employee e where e.id = new.employee_id and e.date_of_leaving is not null and new.to_date > e.date_of_leaving) then
    raise exception 'Leave cannot go beyond the last working day';   -- 0662
  end if;
  if exists (select 1 from hr.leave_request r
             where r.employee_id = new.employee_id and r.status in ('pending', 'approved')
               and r.from_date <= new.to_date and r.to_date >= new.from_date) then
    raise exception 'These dates overlap another leave request';
  end if;
  select coalesce(sum(s.fraction), 0) into v_days
    from hr.leave_span_x(new.org_id, new.employee_id, t.sandwich_rule, new.from_date, new.to_date, new.half_day,
                         array['pending', 'approved'], null) s;
  if v_days = 0 then raise exception 'These dates have no working days to take leave on (holidays and week-offs are not counted)'; end if;
  new.days := v_days;
  new.status := 'pending';
  new.decided_by := null; new.decided_at := null; new.decision_note := null;
  return new;
end $function$;


CREATE OR REPLACE FUNCTION hr.demo_rebuild()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_suffix constant text := '@hr-demo.example.test';
  o uuid; v_site hr.demo_site;
  u_owner uuid; u_head uuid; u_exec uuid; u_pay uuid; u_acc uuid; u_mgr uuid; u_tea uuid;
  today date := hr.today();
  m1 date := (date_trunc('month', hr.today()) - interval '1 month')::date;
  m2 date := (date_trunc('month', hr.today()) - interval '2 months')::date;
  y int := extract(year from hr.today())::int;
  v_from date; v_cal bigint; v_shift bigint; v_plan uuid;
  r record; v_id bigint; v_d1 date; v_d2 date; v_user uuid;
  c_cl bigint; c_sl bigint; c_el bigint; c_ml bigint; c_lwp bigint;
  s_std bigint; s_aid bigint; s_guest bigint; v_scale bigint;
  run2 bigint; run1 bigint; v_json jsonb;
  cmp_basic bigint; cyc bigint; tpl bigint; cs1 bigint; cs2 bigint; v_op1 bigint; v_op2 bigint; v_op3 bigint; v_rq bigint;
  ap bigint; app bigint; iv bigint;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '') <> '' then
    raise exception 'Only the database owner can rebuild the demo';
  end if;
  perform set_config('hr.quiet', 'on', true);
  drop table if exists pg_temp._demo_spec; drop table if exists pg_temp._demo_e;
  drop table if exists pg_temp._demo_leave; drop table if exists pg_temp._demo_cand;

  select id into u_owner from auth.users where lower(email) = 'owner' || v_suffix;
  select id into u_head  from auth.users where lower(email) = 'hrhead' || v_suffix;
  select id into u_exec  from auth.users where lower(email) = 'hrexec' || v_suffix;
  select id into u_pay   from auth.users where lower(email) = 'payroll' || v_suffix;
  select id into u_acc   from auth.users where lower(email) = 'accounts' || v_suffix;
  select id into u_mgr   from auth.users where lower(email) = 'manager' || v_suffix;
  select id into u_tea   from auth.users where lower(email) = 'teacher' || v_suffix;
  if u_owner is null or u_head is null or u_exec is null or u_pay is null or u_acc is null or u_mgr is null or u_tea is null then
    -- the demo was removed (no marker, no logins): the nightly job has nothing to do
    if not exists (select 1 from hr.demo_site) and u_owner is null and u_head is null then return null; end if;
    raise exception 'The demo logins are missing: run scripts/demo-hr.mjs first';
  end if;

  -- ---------------------------------------------------------- wipe the old demo organisation
  select * into v_site from hr.demo_site where one;
  if found then
    o := v_site.org_id;
    perform hr._demo_wipe(o);
  else
    o := gen_random_uuid();
    insert into hr.demo_site (org_id) values (o);
  end if;

  -- ---------------------------------------------------------- organisation, people with access, plan
  insert into core.organisation (id, name, kind, state, billing_email)
  values (o, 'Demo — Eternity School HR', 'school', 'Karnataka', 'owner' || v_suffix);
  insert into core.membership (org_id, user_id, role) values
    (o, u_owner, 'owner'), (o, u_head, 'member'), (o, u_exec, 'member'), (o, u_pay, 'member'),
    (o, u_acc, 'member'), (o, u_mgr, 'member'), (o, u_tea, 'member');
  insert into core.product_access (membership_id, product_code) select m.id, 'hr' from core.membership m where m.org_id = o;
  select id into v_plan from core.plan where code = 'hr_plus';
  -- a trial that is renewed with every rebuild, so the demo is never read-only and never billed
  insert into core.subscription (org_id, product_code, plan_id, status, started_at, trial_ends_at)
  values (o, 'hr', v_plan, 'trial', now(), now() + interval '60 days');
  insert into hr.settings (org_id, brand_name, sub_address, default_state, onboarding_done, leave_year)
  values (o, 'Demo — Eternity School HR', 'demo-school', 'Karnataka', true, 'calendar');
  -- the account owner is deliberately not an HR Head: the owner view shows totals only
  insert into hr.role_grant (org_id, user_id, role) values
    (o, u_head, 'hr_head'), (o, u_exec, 'hr_exec'), (o, u_pay, 'payroll'), (o, u_acc, 'accounts');

  insert into hr.location (org_id, name, state, is_head_office) values
    (o, 'Whitefield campus, Bengaluru', 'Karnataka', true), (o, 'Hubballi branch', 'Karnataka', false);
  insert into hr.department (org_id, name) values
    (o, 'Administration'), (o, 'Academics'), (o, 'Human Resources'), (o, 'Accounts'), (o, 'Transport'),
    (o, 'Facilities'), (o, 'Laboratories'), (o, 'Library'), (o, 'Sports');
  insert into hr.designation (org_id, name) values
    (o, 'Principal'), (o, 'Vice Principal'), (o, 'HR Manager'), (o, 'HR Executive'), (o, 'Payroll Officer'),
    (o, 'Accounts Officer'), (o, 'Accounts Assistant'), (o, 'Head of Department'), (o, 'Senior Teacher'), (o, 'Teacher'),
    (o, 'Assistant Teacher'), (o, 'Guest Faculty'), (o, 'Visiting Faculty'), (o, 'Counsellor'), (o, 'Physical Education Teacher'),
    (o, 'Music Teacher'), (o, 'Librarian'), (o, 'Lab Assistant'), (o, 'Office Superintendent'), (o, 'Office Assistant'),
    (o, 'Transport In-charge'), (o, 'Driver'), (o, 'Bus Conductor'), (o, 'Security Guard'), (o, 'Housekeeping');

  -- ---------------------------------------------------------- the people (all fictional)
  create temp table _demo_spec (code text, name text, login text, dept text, desig text, etype text, cat text, post text,
                                joined date, gender text, mgr text, loc text, kind text, gross numeric, lvl int, cell int) on commit drop;
  insert into _demo_spec values
    ('E001', 'Dr. Lakshmi Samplekar',   null,       'Administration',   'Principal',                  'permanent', 'admin',        'management',     date '2012-06-04', 'female', null,   'Whitefield campus, Bengaluru', 'std', 120000, null, null),
    ('E002', 'Ramesh Demogowda',        null,       'Administration',   'Vice Principal',             'permanent', 'admin',        'management',     date '2015-06-01', 'male',   'E001', 'Whitefield campus, Bengaluru', 'std',  95000, null, null),
    ('E003', 'Priya Testwal',           'hrhead',   'Human Resources',  'HR Manager',                 'permanent', 'admin',        'management',     date '2016-08-16', 'female', 'E001', 'Whitefield campus, Bengaluru', 'std',  78000, null, null),
    ('E004', 'Imran Mockrao',           'hrexec',   'Human Resources',  'HR Executive',               'permanent', 'admin',        'self_financing', date '2019-01-07', 'male',   'E003', 'Whitefield campus, Bengaluru', 'std',  38000, null, null),
    ('E005', 'Sunita Examplan',         'payroll',  'Human Resources',  'Payroll Officer',            'permanent', 'admin',        'self_financing', date '2018-04-02', 'female', 'E003', 'Whitefield campus, Bengaluru', 'std',  42000, null, null),
    ('E006', 'Vikram Fictiva',          'accounts', 'Accounts',         'Accounts Officer',           'permanent', 'admin',        'self_financing', date '2014-07-21', 'male',   'E001', 'Whitefield campus, Bengaluru', 'std',  58000, null, null),
    ('E007', 'Neha Samplekar',          null,       'Accounts',         'Accounts Assistant',         'permanent', 'non_teaching', 'self_financing', date '2021-06-14', 'female', 'E006', 'Whitefield campus, Bengaluru', 'std',  26000, null, null),
    ('E008', 'Dr. Arvind Testgowda',    'manager',  'Academics',        'Head of Department',         'permanent', 'teaching',     'self_financing', date '2013-06-03', 'male',   'E002', 'Whitefield campus, Bengaluru', 'std',  88000, null, null),
    ('E009', 'Kavitha Mockrao',         null,       'Academics',        'Head of Department',         'permanent', 'teaching',     'self_financing', date '2014-06-02', 'female', 'E002', 'Whitefield campus, Bengaluru', 'std',  84000, null, null),
    ('E010', 'Ananya Demogowda',        'teacher',  'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2018-06-04', 'female', 'E008', 'Whitefield campus, Bengaluru', 'std',  56000, null, null),
    ('E011', 'Rohit Examplan',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2019-06-03', 'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  52000, null, null),
    ('E012', 'Deepa Fictiva',           null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2020-06-01', 'female', 'E008', 'Whitefield campus, Bengaluru', 'std',  50000, null, null),
    ('E013', 'Sanjay Testwal',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2017-06-05', 'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  54000, null, null),
    ('E014', 'Meena Samplekar',         null,       'Academics',        'Senior Teacher',             'permanent', 'teaching',     'self_financing', date '2015-06-01', 'female', 'E009', 'Whitefield campus, Bengaluru', 'std',  62000, null, null),
    ('E015', 'Harish Mockrao',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2016-06-06', 'male',   'E009', 'Whitefield campus, Bengaluru', 'std',  53000, null, null),
    ('E016', 'Fatima Demogowda',        null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2021-06-07', 'female', 'E009', 'Hubballi branch',              'std',  47000, null, null),
    ('E017', 'Rahul Examplan',          null,       'Academics',        'Assistant Teacher',          'probation', 'teaching',     'self_financing', today - 100,     'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  36000, null, null),
    ('E018', 'Pooja Fictiva',           null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2019-06-03', 'female', 'E009', 'Whitefield campus, Bengaluru', 'std',  51000, null, null),
    ('E019', 'Suresh Testwal',          null,       'Academics',        'Teacher',                    'permanent', 'teaching',     'self_financing', date '2020-06-01', 'male',   'E008', 'Hubballi branch',              'std',  49000, null, null),
    ('E020', 'Divya Samplekar',         null,       'Academics',        'Assistant Teacher',          'contract',  'teaching',     'contract',       date '2022-06-01', 'female', 'E009', 'Hubballi branch',              'std',  38000, null, null),
    ('E021', 'Gopal Mockrao',           null,       'Academics',        'Senior Teacher',             'permanent', 'teaching',     'aided',          date '2010-07-01', 'male',   'E002', 'Whitefield campus, Bengaluru', 'aided', null, 10, 4),
    ('E022', 'Shruti Demogowda',        null,       'Academics',        'Counsellor',                 'permanent', 'support',      'self_financing', date '2020-08-03', 'female', 'E002', 'Whitefield campus, Bengaluru', 'std',  44000, null, null),
    ('E023', 'Karthik Examplan',        null,       'Sports',           'Physical Education Teacher', 'permanent', 'teaching',     'self_financing', date '2017-06-05', 'male',   'E002', 'Whitefield campus, Bengaluru', 'std',  46000, null, null),
    ('E024', 'Dr. Nandini Fictiva',     null,       'Academics',        'Guest Faculty',              'guest',     'teaching',     'guest',          date '2023-07-03', 'female', 'E008', 'Whitefield campus, Bengaluru', 'guest', null, null, null),
    ('E025', 'Mahesh Testwal',          null,       'Academics',        'Visiting Faculty',           'visiting',  'teaching',     'guest',          date '2024-06-03', 'male',   'E009', 'Whitefield campus, Bengaluru', 'guest', null, null, null),
    ('E026', 'Rekha Samplekar',         null,       'Library',          'Librarian',                  'permanent', 'non_teaching', 'self_financing', date '2016-06-01', 'female', 'E002', 'Whitefield campus, Bengaluru', 'std',  34000, null, null),
    ('E027', 'Anil Mockrao',            null,       'Laboratories',     'Lab Assistant',              'permanent', 'non_teaching', 'self_financing', date '2018-07-02', 'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  24000, null, null),
    ('E028', 'Latha Demogowda',         null,       'Laboratories',     'Lab Assistant',              'contract',  'non_teaching', 'contract',       date '2023-06-12', 'female', 'E008', 'Hubballi branch',              'std',  20000, null, null),
    ('E029', 'Girish Examplan',         null,       'Administration',   'Office Superintendent',      'permanent', 'non_teaching', 'self_financing', date '2013-04-01', 'male',   'E001', 'Whitefield campus, Bengaluru', 'std',  40000, null, null),
    ('E030', 'Savita Fictiva',          null,       'Administration',   'Office Assistant',           'permanent', 'non_teaching', 'self_financing', date '2019-09-02', 'female', 'E029', 'Whitefield campus, Bengaluru', 'std',  21000, null, null),
    ('E031', 'Basavaraj Testwal',       null,       'Transport',        'Transport In-charge',        'permanent', 'support',      'self_financing', date '2015-06-15', 'male',   'E029', 'Whitefield campus, Bengaluru', 'std',  32000, null, null),
    ('E032', 'Manjunath Samplekar',     null,       'Transport',        'Driver',                     'contract',  'support',      'contract',       date '2020-06-01', 'male',   'E031', 'Whitefield campus, Bengaluru', 'std',  20000, null, null),
    ('E033', 'Ravi Mockrao',            null,       'Transport',        'Driver',                     'contract',  'support',      'contract',       date '2021-06-01', 'male',   'E031', 'Whitefield campus, Bengaluru', 'std',  20000, null, null),
    ('E034', 'Shankar Demogowda',       null,       'Transport',        'Bus Conductor',              'contract',  'support',      'contract',       date '2022-06-01', 'male',   'E031', 'Whitefield campus, Bengaluru', 'std',  16000, null, null),
    ('E035', 'Prakash Examplan',        null,       'Facilities',       'Security Guard',             'contract',  'support',      'contract',       date '2019-06-01', 'male',   'E029', 'Hubballi branch',              'std',  17000, null, null),
    ('E036', 'Mohan Fictiva',           null,       'Facilities',       'Security Guard',             'contract',  'support',      'contract',       date '2020-06-01', 'male',   'E029', 'Hubballi branch',              'std',  17000, null, null),
    ('E037', 'Gowramma Testwal',        null,       'Facilities',       'Housekeeping',               'daily_wage','support',      'contract',       date '2022-08-01', 'female', 'E029', 'Whitefield campus, Bengaluru', 'std',  14000, null, null),
    ('E038', 'Yellamma Samplekar',      null,       'Facilities',       'Housekeeping',               'daily_wage','support',      'contract',       date '2023-03-13', 'female', 'E029', 'Whitefield campus, Bengaluru', 'std',  14000, null, null),
    ('E039', 'Chitra Mockrao',          null,       'Academics',        'Music Teacher',              'part_time', 'teaching',     'self_financing', date '2021-08-02', 'female', 'E009', 'Whitefield campus, Bengaluru', 'std',  18000, null, null),
    ('E040', 'Tarun Demogowda',         null,       'Academics',        'Teacher',                    'probation', 'teaching',     'self_financing', m2 + 9,          'male',   'E008', 'Whitefield campus, Bengaluru', 'std',  42000, null, null);

  insert into hr.employee (org_id, code, full_name, email, user_id, phone, department_id, designation_id, location_id,
                           employment_type, staff_category, post_type, date_of_joining, gender, date_of_birth, notice_days,
                           pf_applicable, esi_applicable, pt_applicable, probation_end, confirmation_date)
  select o, s.code, s.name,
         case when s.login is not null then s.login || v_suffix
              else btrim(lower(regexp_replace(s.name, '[^A-Za-z]+', '.', 'g')), '.') || '@demo-school.example.test' end,
         case s.login when 'hrhead' then u_head when 'hrexec' then u_exec when 'payroll' then u_pay when 'accounts' then u_acc
                      when 'manager' then u_mgr when 'teacher' then u_tea end,
         '+91 99999 000' || right(s.code, 2),
         d.id, g.id, l.id, s.etype, s.cat, s.post, s.joined, s.gender,
         make_date(1968 + (right(s.code, 3)::int * 7) % 30, 1 + (right(s.code, 3)::int * 5) % 12, 1 + (right(s.code, 3)::int * 11) % 27),
         case when s.etype in ('guest', 'visiting') then 15 else 30 end,
         s.etype not in ('guest', 'visiting', 'part_time'),
         s.gross is not null and s.gross <= 21000,
         true,
         case when s.etype = 'probation' then s.joined + 180 end,
         case when s.etype = 'permanent' then s.joined + 180 end
  from _demo_spec s
  join hr.department d on d.org_id = o and d.name = s.dept
  join hr.designation g on g.org_id = o and g.name = s.desig
  join hr.location l on l.org_id = o and l.name = s.loc;
  update hr.employee e set manager_id = m.id
    from _demo_spec s join hr.employee m on m.org_id = o and m.code = s.mgr
   where e.org_id = o and e.code = s.code and s.mgr is not null;
  create temp table _demo_e on commit drop as select code, id from hr.employee where org_id = o;
  create unique index on _demo_e (code);

  -- ---------------------------------------------------------- shifts, holidays
  insert into hr.shift (org_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, week_offs, is_default) values
    (o, 'School day', '08:30', '15:45', 10, 240, 400, '{0}', true),
    (o, 'Office hours', '09:30', '17:30', 10, 240, 450, '{0}', false),
    (o, 'Security morning', '06:00', '14:00', 5, 240, 450, '{0}', false);
  insert into hr.shift_assignment (org_id, employee_id, shift_id, from_date)
  select o, e.id, (select sh.id from hr.shift sh where sh.org_id = o and sh.name = case when s.dept in ('Accounts', 'Human Resources', 'Administration') then 'Office hours' else 'Security morning' end),
         s.joined
  from _demo_spec s join _demo_e e on e.code = s.code
  where s.dept in ('Accounts', 'Human Resources', 'Administration') or s.desig = 'Security Guard';

  insert into hr.holiday_calendar (org_id, name, is_default) values (o, 'Karnataka school holidays', true) returning id into v_cal;
  insert into hr.holiday (org_id, calendar_id, day, name)
  select o, v_cal, make_date(yy, h.mo, h.dd), h.nm
  from generate_series(y - 1, y + 1) yy
  cross join (values (1, 26, 'Republic Day'), (5, 1, 'Labour Day'), (8, 15, 'Independence Day'), (10, 2, 'Gandhi Jayanti'),
                     (11, 1, 'Kannada Rajyotsava'), (12, 25, 'Christmas')) h (mo, dd, nm)
  on conflict do nothing;

  -- ---------------------------------------------------------- leave types and balances
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative, carry_forward, carry_forward_cap, encashable)
  values (o, 'CL', 'Casual leave', 12, true, false, false, null, false) returning id into c_cl;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative)
  values (o, 'SL', 'Sick leave', 10, true, false) returning id into c_sl;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative, carry_forward, carry_forward_cap, encashable)
  values (o, 'EL', 'Earned leave', 15, true, false, true, 30, true) returning id into c_el;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative, only_gender)
  values (o, 'ML', 'Maternity leave', 182, true, false, 'female') returning id into c_ml;
  update hr.leave_type set sandwich_rule = true where id = c_ml;   -- 0662: 26 weeks are calendar days
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid, allow_negative)
  values (o, 'LWP', 'Leave without pay', 0, false, true) returning id into c_lwp;

  perform hr._demo_as(u_head);
  perform hr.allocate_year(o, y - 1);
  perform hr.allocate_year(o, y);
  if extract(month from today) = 12 then perform hr.allocate_year(o, y + 1); end if;
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- statutory details and bank (through the real function, as HR)
  perform hr._demo_as(u_exec);
  for r in select s.code, s.etype, s.gross, e.id from _demo_spec s join _demo_e e on e.code = s.code loop
    perform hr.save_statutory(r.id, jsonb_build_object(
      'uan', case when r.etype in ('guest', 'visiting', 'part_time') then '' else '1000000' || lpad(right(r.code, 3), 5, '0') end,
      'esi_ip', case when r.gross is not null and r.gross <= 21000 then '31000000' || right(r.code, 2) else '' end,
      'pan', 'DEMOP' || lpad(right(r.code, 3), 4, '0') || 'X',
      'bank_account', '5550001' || lpad(right(r.code, 3), 6, '0'),
      'ifsc', 'DEMO0000001',
      'bank_name', 'Demo Bank of Karnataka',
      'account_holder', (select e2.full_name from hr.employee e2 where e2.id = r.id)));
  end loop;
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- leave requests: made, then decided by the right person
  create temp table _demo_leave (code text, typ text, ofs int, len int, half boolean, reason text, decision text) on commit drop;
  insert into _demo_leave values
    ('E010', 'CL', -26, 1, false, 'Family function', 'approve'),
    ('E010', 'SL', -12, 2, false, 'Viral fever', 'approve'),
    ('E010', 'CL',   6, 1, false, 'Passport appointment', 'pending'),
    ('E011', 'EL', -40, 3, false, 'Visiting parents', 'approve'),
    ('E012', 'CL', -18, 1, true,  'Bank work', 'approve'),
    ('E013', 'SL', -33, 2, false, 'Dental surgery', 'approve'),
    ('E013', 'CL',   9, 2, false, 'Cousin''s wedding', 'pending'),
    ('E014', 'EL',   4, 3, false, 'Short break with family', 'pending'),
    ('E015', 'CL', -9, 1, false, 'Personal work', 'approve'),
    ('E016', 'SL', -21, 1, false, 'Migraine', 'approve'),
    ('E018', 'CL',  12, 1, false, 'School annual day of my child', 'reject'),
    ('E019', 'EL',   3, 2, false, 'Home repair', 'approve'),
    ('E022', 'CL', -5, 1, false, 'Family function', 'approve'),
    ('E026', 'SL', -15, 1, false, 'Cold and cough', 'approve'),
    ('E027', 'CL',   8, 1, false, 'Government office work', 'pending'),
    ('E007', 'CL', -28, 1, false, 'Festival travel', 'approve'),
    ('E004', 'CL',   5, 2, false, 'Out of station', 'pending'),
    ('E008', 'EL',  11, 3, false, 'Conference travel', 'pending');
  for r in select l.*, e.id as emp, t.id as typ_id, m.code as mgr_code
           from _demo_leave l join _demo_e e on e.code = l.code
           join hr.leave_type t on t.org_id = o and t.code = l.typ
           left join hr.employee em on em.id = e.id left join hr.employee m on m.id = em.manager_id loop
    v_d1 := hr._demo_workday(o, r.emp, today + r.ofs, case when r.ofs < 0 then -1 else 1 end);
    if v_d1 is null then continue; end if;
    v_d2 := v_d1 + (r.len - 1);
    insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, half_day, days, reason, created_at)
    values (o, r.emp, r.typ_id, v_d1, v_d2, r.half, 0, r.reason, least(now(), v_d1::timestamptz - interval '4 days'))
    returning id into v_id;
    if r.decision <> 'pending' then
      perform hr._demo_as(case when r.mgr_code = 'E008' then u_mgr else u_head end);
      perform hr.decide_leave(v_id, r.decision = 'approve', case when r.decision = 'approve' then 'Approved' else 'Needed that day for the annual function; please pick another date' end);
      perform hr._demo_as(null);
    end if;
  end loop;

  -- ---------------------------------------------------------- attendance: every working day since the start of two months ago
  with pl as (select * from hr.day_plan(o, m2, today, null) where plan = 'work'),
  x as (
    select pl.*, abs(hashtext(pl.employee_id::text || pl.day::text)) as h
    from pl
    where not exists (select 1 from hr.leave_day ld join hr.leave_request lr on lr.id = ld.request_id and lr.status = 'approved'
                       where ld.employee_id = pl.employee_id and ld.day = pl.day)),
  y as (
    select x.*, case when x.h % 100 < 2 and x.day < today then 'absent'
                     when x.h % 100 < 6 and x.day < today then 'half_day' else 'present' end as st,
           (x.start_time + make_interval(mins => case when (x.h / 7) % 100 < 9 then 12 + (x.h / 13) % 25 else -15 + (x.h / 13) % 22 end)) as tin
    from x),
  z as (
    select y.*, (y.day + y.tin) at time zone 'Asia/Kolkata' as t_in,
           case when y.st = 'half_day' then (y.day + y.tin + interval '4 hours 10 minutes') at time zone 'Asia/Kolkata'
                when y.day < today then (y.day + y.end_time + make_interval(mins => -10 + (y.h / 3) % 40)) at time zone 'Asia/Kolkata' end as t_out
    from y)
  insert into hr.attendance (org_id, employee_id, day, check_in, check_out, status, source, shift_id, worked_minutes, late_minutes, early_exit_minutes)
  select o, z.employee_id, z.day,
         case when z.st = 'absent' then null when z.day = today then least(z.t_in, now() - make_interval(mins => 5 + z.h % 50)) else z.t_in end,
         case when z.st = 'absent' then null else z.t_out end,
         z.st, case when z.st = 'absent' then 'manual' else 'device' end, z.shift_id,
         case when z.st <> 'absent' and z.t_out is not null then round(extract(epoch from z.t_out - z.t_in) / 60)::int end,
         case when z.st <> 'absent' and z.tin > z.start_time + make_interval(mins => z.grace_minutes)
              then round(extract(epoch from z.tin - z.start_time) / 60)::int else 0 end,
         0
  from z;
  -- a few attendance fixes waiting for HR
  insert into hr.regularisation (org_id, employee_id, day, in_time, out_time, new_status, reason)
  select o, a.employee_id, a.day, '08:35', '15:50', 'present', 'Forgot to punch in; was at the morning assembly'
  from hr.attendance a join _demo_e e on e.id = a.employee_id and e.code in ('E012', 'E015')
  where a.org_id = o and a.status = 'absent' and a.day >= today - 20
  order by a.day desc limit 2;

  -- ---------------------------------------------------------- pay: components, structures, assignments (as the payroll officer)
  perform hr._demo_as(u_pay);
  perform hr.seed_pay_defaults(o);
  select id into s_std from hr.pay_structure where org_id = o and name = 'Standard (private)';
  select id into s_aid from hr.pay_structure where org_id = o and name = 'Aided (pay matrix)';
  select id into s_guest from hr.pay_structure where org_id = o and name = 'Guest or visiting faculty';
  v_scale := hr.add_scale(o, 'Aided teachers scale (demo)');
  perform hr.save_matrix(v_scale, make_date(y - 2, 1, 1), (
    select jsonb_agg(jsonb_build_object('level', 10, 'cell', c, 'amount', 56000 + (c - 1) * 1800)) from generate_series(1, 8) c));
  perform hr.add_da_rate(v_scale, make_date(y - 2, 1, 1), 46, 'Demo rate');
  perform hr.add_da_rate(v_scale, make_date(y - 1, 7, 1), 50, 'Demo rate');
  v_from := make_date(y - 1, 1, 1);
  for r in select s.code, s.kind, s.gross, s.lvl, s.cell, s.joined, e.id from _demo_spec s join _demo_e e on e.code = s.code loop
    perform hr._demo_as(case when r.code = 'E005' then u_head else u_pay end);
    perform hr.assign_pay(r.id, greatest(r.joined, v_from), case r.kind when 'aided' then s_aid when 'guest' then s_guest else s_std end,
                          r.gross, null, case when r.kind = 'aided' then v_scale end, r.lvl, r.cell, '[]'::jsonb, 'Demo salary');
  end loop;

  -- guest lectures and extra lectures (one-time pay)
  perform hr._demo_as(u_pay);
  perform hr.add_one_time((select id from _demo_e where code = 'E024'), m2, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 14, 900, 'Guest lectures, Chemistry');
  perform hr.add_one_time((select id from _demo_e where code = 'E025'), m2, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 9, 1000, 'Guest lectures, Hindi');
  perform hr.add_one_time((select id from _demo_e where code = 'E011'), m2, (select id from hr.pay_component where org_id = o and code = 'EXTRALEC'), 6, 400, 'Extra lectures for Class 10');
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- the paid run for the month before last
  -- 0289 demo extras A: expense claims (one approved and paid with the run of the month before last, one waiting) and the loan benchmark rate
  perform hr._demo_as(u_head);
  perform hr.save_flow_setting(o, '{"loan_benchmark_rate": 9.5, "claim_review_above": 25000}'::jsonb);
  perform hr.seed_claim_defaults(o);
  perform hr._demo_as(null);
  update hr.claim_type set needs_receipt = false where org_id = o;      -- the demo has no receipt files
  declare v_c1 bigint; v_c2 bigint; v_t bigint;
  begin
    select id into v_t from hr.claim_type where org_id = o and code = 'TRAINING';
    perform hr._demo_as(u_tea);
    v_c1 := hr.save_claim(o, null, 'Books and kits for the Class 8 science fair', jsonb_build_array(
      jsonb_build_object('type_id', v_t, 'spent_on', (m2 + 9)::text, 'description', 'Reference books', 'amount', 1850),
      jsonb_build_object('type_id', v_t, 'spent_on', (m2 + 9)::text, 'description', 'Model-making kits', 'amount', 1200)));
    perform hr.submit_claim(v_c1);
    perform hr._demo_as(u_mgr);
    perform hr.decide_claim(v_c1, true, 'Approved, for the science fair');
    perform hr._demo_as(u_pay);
    perform hr.queue_claims(o, array[v_c1], m2);
    select id into v_t from hr.claim_type where org_id = o and code = 'TRAVEL';
    perform hr._demo_as(u_mgr);
    v_c2 := hr.save_claim(o, null, 'Travel to the district education office', jsonb_build_array(
      jsonb_build_object('type_id', v_t, 'spent_on', (today - 4)::text, 'description', 'Cab to the district office and back', 'amount', 940),
      jsonb_build_object('type_id', v_t, 'spent_on', (today - 4)::text, 'description', 'Parking', 'amount', 120)));
    perform hr.submit_claim(v_c2);
    perform hr._demo_as(null);
  end;
  perform hr._demo_as(u_pay);
  run2 := hr.create_run(o, m2, null, 'Regular monthly run');
  perform hr.calculate_run(run2);
  perform hr.submit_run(run2);
  perform hr._demo_as(u_head);
  perform hr.approve_run(run2);
  perform hr._demo_as(u_acc);
  perform hr.mark_paid(run2, 'DEMO-NEFT-' || to_char(m2, 'YYYYMM'));
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- yearly revision from last month, then last month's run left calculated
  perform hr._demo_as(u_pay);
  for r in select s.code, s.kind, s.gross, e.id from _demo_spec s join _demo_e e on e.code = s.code
           where s.code in ('E010', 'E011', 'E013', 'E014') loop
    perform hr.assign_pay(r.id, m1, s_std, round(r.gross * 1.08, -2), null, null, null, null, '[]'::jsonb, 'Yearly revision');
  end loop;
  perform hr.add_one_time((select id from _demo_e where code = 'E024'), m1, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 12, 900, 'Guest lectures, Chemistry');
  perform hr.add_one_time((select id from _demo_e where code = 'E025'), m1, (select id from hr.pay_component where org_id = o and code = 'GUESTLEC'), 10, 1000, 'Guest lectures, Hindi');
  perform hr.add_one_time((select id from _demo_e where code = 'E010'), m1, (select id from hr.pay_component where org_id = o and code = 'EXTRALEC'), 8, 400, 'Substitution lectures');
  -- 0289 demo extras B: a salary advance (three instalments) and a concessional loan (interest below the benchmark: a perquisite on the payslip)
  declare v_l1 bigint; v_l2 bigint;
  begin
    perform hr._demo_as(u_pay);
    v_l1 := hr.request_loan(o, (select id from _demo_e where code = 'E011'), 'advance', 30000, 3, 'Medical expense in the family');
    v_l2 := hr.request_loan(o, (select id from _demo_e where code = 'E013'), 'loan', 60000, 24, 'Two-wheeler purchase');
    perform hr._demo_as(u_head);
    perform hr.sanction_loan(v_l1, 0, 3, 'reducing', m1, today - 3, 'Recovered over three months');
    perform hr.sanction_loan(v_l2, 4, 24, 'reducing', m1, today - 3, 'Staff loan at 4 percent');
    perform hr._demo_as(u_pay);
  end;
  run1 := hr.create_run(o, m1, null, 'Regular monthly run');
  perform hr.calculate_run(run1);
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- recruitment
  -- 0289 demo extras C: a teacher on notice (clearance half done) and issued letters
  declare v_s bigint; v_i record; v_n integer := 0; v_t record;
  begin
    perform hr._demo_as(u_head);
    v_s := hr.start_separation((select id from _demo_e where code = 'E015'), 'resignation', today - 12, today + 45, 'Relocating to another city with family');
    for v_i in select i.id, i.department from hr.clearance_item i where i.separation_id = v_s order by i.sort, i.id loop
      v_n := v_n + 1;
      exit when v_n > 2;
      perform hr.clear_item(v_i.id, 'cleared', 0, 'Done');
    end loop;
    if not exists (select 1 from hr.letter_template where org_id = o and kind in ('appointment', 'confirmation')) then
      perform hr.seed_letter_templates(o);
    end if;
    for v_t in select t.id, t.kind, c.code from (values ('appointment', 'E017'), ('appointment', 'E018'), ('confirmation', 'E014')) c (kind, code)
               join hr.letter_template t on t.org_id = o and t.kind = c.kind and t.active loop
      perform hr.issue_letter((select id from _demo_e where code = v_t.code), v_t.id, '{}'::jsonb, today - 20);
    end loop;
    perform hr._demo_as(null);
  end;
  perform hr._demo_as(u_head);
  perform hr.seed_recruit_defaults(o);
  perform hr._demo_as(null);
  insert into hr.requisition (org_id, title, department_id, designation_id, location_id, positions, employment_type, staff_category, justification,
                              needed_by, status, requested_by, requested_employee_id, decided_by, decided_at, decision_note)
  select o, 'Mathematics teacher, secondary', d.id, g.id, l.id, 2, 'permanent', 'teaching', 'Two teachers are leaving after this term and the timetable needs cover.',
         today + 45, 'approved', u_mgr, (select id from _demo_e where code = 'E008'), u_head, now() - interval '10 days', 'Approved'
  from hr.department d, hr.designation g, hr.location l
  where d.org_id = o and d.name = 'Academics' and g.org_id = o and g.name = 'Teacher' and l.org_id = o and l.is_head_office
  returning id into v_rq;
  insert into hr.requisition (org_id, title, department_id, positions, employment_type, staff_category, justification, status, requested_by, requested_employee_id)
  select o, 'Lab assistant, Physics', d.id, 1, 'permanent', 'non_teaching', 'The new Physics lab needs a full-time assistant.', 'pending', u_mgr, (select id from _demo_e where code = 'E008')
  from hr.department d where d.org_id = o and d.name = 'Laboratories';
  insert into hr.opening (org_id, requisition_id, title, department_id, designation_id, location_id, employment_type, staff_category, post_type,
                          description, requirements, positions, status, is_public, closes_on, created_by)
  select o, v_rq, 'Mathematics teacher, secondary', d.id, g.id, l.id, 'permanent', 'teaching', 'self_financing',
         'Teach Mathematics to classes 8 to 10, take a class as class teacher and support the Maths club.',
         'Master''s degree in Mathematics, B.Ed., and two years of teaching experience.', 2, 'open', true, today + 30, u_head
  from hr.department d, hr.designation g, hr.location l
  where d.org_id = o and d.name = 'Academics' and g.org_id = o and g.name = 'Teacher' and l.org_id = o and l.is_head_office
  returning id into v_op1;
  insert into hr.opening (org_id, title, department_id, designation_id, location_id, employment_type, staff_category, post_type,
                          description, requirements, positions, status, is_public, closes_on, created_by)
  select o, 'Primary teacher, Hubballi branch', d.id, g.id, l.id, 'permanent', 'teaching', 'self_financing',
         'Teach English and Environmental Studies to classes 1 to 4.', 'Graduate with a Diploma in Elementary Education.', 1, 'open', true, today + 20, u_head
  from hr.department d, hr.designation g, hr.location l
  where d.org_id = o and d.name = 'Academics' and g.org_id = o and g.name = 'Assistant Teacher' and l.org_id = o and l.name = 'Hubballi branch'
  returning id into v_op2;
  insert into hr.opening (org_id, title, department_id, employment_type, staff_category, description, positions, status, is_public, created_by)
  select o, 'Accounts assistant', d.id, 'permanent', 'non_teaching', 'Support the accounts officer with fee records and vouchers.', 1, 'draft', false, u_head
  from hr.department d where d.org_id = o and d.name = 'Accounts'
  returning id into v_op3;

  create temp table _demo_cand (n text, mail text, op bigint, stage text, exp numeric, employer text, qual text, src text) on commit drop;
  insert into _demo_cand values
    ('Aditi Candidateson',  'aditi.candidateson@example.test',  v_op1, 'applied',     3.0, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'careers'),
    ('Bharat Samplewal',    'bharat.samplewal@example.test',    v_op1, 'applied',     1.5, 'A fictional school',      'M.Sc. Mathematics',        'careers'),
    ('Charulatha Mockwala', 'charulatha.mockwala@example.test', v_op1, 'screening',   5.0, 'A fictional college',     'M.A. Mathematics, B.Ed.',  'referral'),
    ('Dinesh Testkar',      'dinesh.testkar@example.test',      v_op1, 'shortlisted', 4.0, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'careers'),
    ('Esha Fictivan',       'esha.fictivan@example.test',       v_op1, 'interview',   6.5, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'careers'),
    ('Farhan Demowal',      'farhan.demowal@example.test',      v_op1, 'selected',    7.0, 'A fictional school',      'M.Sc. Mathematics, B.Ed.', 'walk_in'),
    ('Geeta Examplekar',    'geeta.examplekar@example.test',    v_op1, 'rejected',    0.5, null,                      'B.Sc. Mathematics',        'careers'),
    ('Hemant Samplegowda',  'hemant.samplegowda@example.test',  v_op2, 'applied',     2.0, 'A fictional school',      'B.El.Ed.',                 'careers'),
    ('Indira Testrao',      'indira.testrao@example.test',      v_op2, 'shortlisted', 3.5, 'A fictional school',      'B.A., D.El.Ed.',           'agency');
  insert into hr.applicant (org_id, full_name, email, phone, current_employer, experience_years, qualification, source, consent_at, consent_text)
  select o, c.n, c.mail, null, c.employer, c.exp, c.qual, c.src, now() - interval '12 days', hr._default_consent() from _demo_cand c;
  insert into hr.application (org_id, opening_id, applicant_id, stage, stage_changed_at, cover_note, reject_reason)
  select o, c.op, a.id, c.stage, now() - interval '3 days', 'I would like to be considered for this post.',
         case when c.stage = 'rejected' then 'Does not meet the minimum experience' end
  from _demo_cand c join hr.applicant a on a.org_id = o and a.email = c.mail;
  -- a finished interview with panel scores, and one coming up
  select ap.id into app from hr.application ap join hr.applicant a on a.id = ap.applicant_id and a.org_id = o and a.email = 'farhan.demowal@example.test' where ap.org_id = o;
  insert into hr.interview (org_id, application_id, kind, round_name, scheduled_at, duration_min, mode, venue, status, created_by)
  values (o, app, 'demo_lecture', 'Demo lecture', now() - interval '6 days', 45, 'in_person', 'Seminar hall', 'done', u_head) returning id into iv;
  insert into hr.interview_panel (org_id, interview_id, employee_id, score, recommendation, comments, submitted_at)
  select o, iv, e.id, case e.code when 'E008' then 8.5 else 8.0 end, 'strong_yes', 'Clear explanations and good rapport with students.', now() - interval '6 days'
  from _demo_e e where e.code in ('E008', 'E002');
  select ap.id into app from hr.application ap join hr.applicant a on a.id = ap.applicant_id and a.org_id = o and a.email = 'esha.fictivan@example.test' where ap.org_id = o;
  insert into hr.interview (org_id, application_id, kind, round_name, scheduled_at, duration_min, mode, venue, status, created_by)
  values (o, app, 'interview', 'Panel round', ((today + 3)::timestamp + time '11:00') at time zone 'Asia/Kolkata', 40, 'in_person', 'Principal''s office', 'scheduled', u_head) returning id into iv;
  insert into hr.interview_panel (org_id, interview_id, employee_id)
  select o, iv, e.id from _demo_e e where e.code in ('E008', 'E002', 'E003');

  -- ---------------------------------------------------------- appraisal cycle, goals and self reviews
  insert into hr.review_cycle (org_id, name, period_start, period_end, stage, scale_max, rating_labels, use_reviewer, calibrate, letter_template_id)
  values (o, 'Annual appraisal ' || y, make_date(y, 1, 1), make_date(y, 12, 31), 'manager', 5,
          array['Needs improvement', 'Below expectations', 'Meets expectations', 'Exceeds expectations', 'Outstanding'], false, true,
          (select t.id from hr.letter_template t where t.org_id = o and t.kind = 'appraisal' limit 1))
  returning id into cyc;
  perform hr._demo_as(u_head);
  perform hr.start_cycle_reviews(cyc);
  perform hr._demo_as(null);
  insert into hr.goal (org_id, cycle_id, employee_id, title, detail, target, weight, self_score, self_comment)
  select o, cyc, e.id, g.title, g.detail, g.target, g.w, g.score, g.comment
  from _demo_e e
  cross join lateral (values
    ('Raise average marks in my classes', 'Weekly practice sets and remedial sessions for weak learners.', 'Average up by 5 percent', 40, 4.0, 'Class average rose from 62 to 67.'),
    ('Complete two professional development programmes', 'One subject workshop and one on classroom assessment.', '2 programmes, 24 hours', 30, 3.5, 'One done, the second is booked for next month.'),
    ('Run the school science and maths club', 'Fortnightly club sessions and one exhibition.', '10 sessions and 1 exhibition', 30, 4.5, 'Held 9 sessions and the annual exhibition.')) g (title, detail, target, w, score, comment)
  where e.code in ('E010', 'E011', 'E012');
  update hr.review rv set self_rating = 3 + (abs(hashtext(e.code)) % 3), self_comment = 'I met my main targets this year and want to take on more responsibility.', self_at = now() - interval '5 days'
    from _demo_e e where rv.cycle_id = cyc and rv.employee_id = e.id and e.code in
      ('E010', 'E011', 'E012', 'E013', 'E014', 'E015', 'E016', 'E018', 'E019', 'E022', 'E023', 'E026', 'E027', 'E007', 'E004', 'E005', 'E006');
  update hr.review rv set mgr_rating = 4, mgr_comment = 'Reliable, well prepared and liked by students.', mgr_at = now() - interval '2 days'
    from _demo_e e where rv.cycle_id = cyc and rv.employee_id = e.id and e.code in ('E014', 'E015', 'E026');

  -- ---------------------------------------------------------- promotion files
  insert into hr.promotion_template (org_id, name, format, from_level, to_level, min_years, note, sections, rules, stages)
  values (o, 'Teacher to Senior Teacher', 'qualitative', 'Teacher', 'Senior Teacher', 3,
          'Example template for a school. Edit the sections and committee stages to match your own policy.',
          '[{"key":"teaching","title":"Teaching and results","kind":"narrative"},
            {"key":"service","title":"Contribution to the school","kind":"narrative"},
            {"key":"development","title":"Professional development","kind":"narrative"}]'::jsonb,
          '["Completed the required refresher training","No disciplinary action pending"]'::jsonb,
          '[{"name":"Head of department"},{"name":"Principal"}]'::jsonb)
  returning id into tpl;
  perform hr._demo_as(u_head);
  cs1 := hr.open_promotion_case((select id from _demo_e where code = 'E010'), tpl, null);
  perform hr.save_promotion_claims(cs1,
    '{"teaching":{"text":"Class 9 Science results improved from a 62 to a 67 average. I introduced weekly practice sets."},"service":{"text":"Ran the science club and the annual exhibition for three years."}}'::jsonb,
    '{"0":true}'::jsonb);
  cs2 := hr.open_promotion_case((select id from _demo_e where code = 'E011'), tpl, null);
  perform hr.save_promotion_claims(cs2,
    '{"teaching":{"text":"Consistently high pass percentage in Class 10 Physics."},"service":{"text":"Examination coordinator for two years."},"development":{"text":"Completed two assessment workshops and a subject refresher."}}'::jsonb,
    '{"0":true,"1":true}'::jsonb);
  perform hr.submit_promotion_case(cs2);
  perform hr.assign_committee(cs2, 1, (select id from _demo_e where code = 'E008'));
  perform hr.assign_committee(cs2, 2, (select id from _demo_e where code = 'E001'));
  perform hr.send_to_committee(cs2);
  perform hr._demo_as(null);

  -- ---------------------------------------------------------- training
  insert into hr.training (org_id, employee_id, title, kind, provider, from_date, to_date, hours, mode, verified_by, verified_at)
  select o, e.id, t.title, t.kind, t.provider, today - t.ago, today - t.ago + t.len, t.hrs, t.mode,
         case when t.ver then u_head end, case when t.ver then now() - interval '5 days' end
  from (values
    ('E010', 'Classroom assessment workshop',             'workshop',    'Fictional Education Trust',        60, 1,  8, 'offline', true),
    ('E010', 'Teaching Science with activities',          'fdp',         'Demo State Teachers Academy',      150, 4, 30, 'online', true),
    ('E011', 'Physics lab safety refresher',              'refresher',   'Fictional Education Trust',        90, 0,  6, 'offline', true),
    ('E011', 'Assessment design course',                  'course',      'Demo Open Learning',               200, 12, 40, 'online', true),
    ('E012', 'Child safety and protection orientation',   'orientation', 'Demo Child Welfare Board',          45, 0,  4, 'offline', false),
    ('E013', 'Teaching Mathematics with technology',      'workshop',    'Demo Maths Association',           75, 1, 10, 'offline', true),
    ('E014', 'Leadership for senior teachers',            'seminar',     'Fictional Education Trust',        120, 1, 12, 'offline', true),
    ('E015', 'Kannada language teaching methods',         'workshop',    'Demo Language Institute',          30, 1,  8, 'offline', false),
    ('E016', 'Early learning and foundational literacy',  'fdp',         'Demo State Teachers Academy',      100, 4, 30, 'online', true),
    ('E017', 'New teacher induction',                     'orientation', 'Whitefield campus',                95, 2, 16, 'offline', true),
    ('E018', 'Inclusive classroom practices',             'workshop',    'Demo Inclusion Network',           50, 1, 10, 'offline', false),
    ('E019', 'Computer science teaching conference',      'conference',  'Demo Computing Society',           180, 2, 14, 'offline', true),
    ('E022', 'Adolescent counselling certificate',        'course',      'Demo Counselling Institute',       140, 20, 60, 'online', true),
    ('E023', 'First aid and sports injury workshop',      'workshop',    'Demo Red Cross Chapter',           70, 0,  6, 'offline', true),
    ('E026', 'Library automation basics',                 'workshop',    'Demo Library Association',         85, 1,  8, 'offline', false),
    ('E004', 'Labour codes for HR practitioners',         'seminar',     'Demo HR Forum',                    40, 1,  7, 'online', true),
    ('E005', 'Payroll and statutory compliance update',   'workshop',    'Demo Payroll Forum',               35, 1,  8, 'online', true),
    ('E006', 'GST and TDS update for institutions',       'seminar',     'Demo Accountants Forum',           55, 0,  6, 'offline', false),
    ('E040', 'New teacher induction',                     'orientation', 'Whitefield campus',                50, 2, 16, 'offline', false)
  ) t (code, title, kind, provider, ago, len, hrs, mode, ver)
  join _demo_e e on e.code = t.code;

  -- 0313 demo chat: announcements, a desk thread, a one-to-one, a group and the approval cards
  perform hr._demo_chat(o, u_owner, u_head, u_exec, u_mgr, u_tea);
  perform set_config('hr.quiet', 'off', true);
  perform hr._demo_as(null);
  select jsonb_build_object('org', o, 'employees', (select count(*) from hr.employee where org_id = o),
                            'run_paid', run2, 'run_calculated', run1,
                            'payslips', (select count(*) from hr.payslip where org_id = o)) into v_json;
  return v_json;
end $function$;


update hr.leave_type set sandwich_rule = true
 where code = 'ML' and only_gender = 'female' and annual_quota >= 180 and not sandwich_rule
   and org_id in (select o.id from core.organisation o where o.name ilike 'Demo%');

commit;
