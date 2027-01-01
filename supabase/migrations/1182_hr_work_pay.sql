-- 1182: pay by the day, the hour or the class, and pay that changes every month (owner, 1 Jan 2027).
--  * A salary revision (hr.employee_pay) says how the person is paid: a fixed month (as before), per day, per hour, per class, or
--    "varies" (an amount typed every month). Days and hours are counted from attendance when a salary run is calculated.
--  * hr.work_entry is the "This month's pay" sheet: what someone typed for a month. For days and hours it takes the place of the
--    attendance count; for classes and changing amounts it is the only source.
--  * The run turns this into one line per rate, through the same road as bonuses (hr.one_time_pay), so payslips, totals, reversal
--    and the accounts need nothing new. PF, ESI and tax see it as wages.

alter table hr.employee_pay add column if not exists basis text not null default 'month';
alter table hr.employee_pay add column if not exists rate_amount numeric(12,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'employee_pay_basis_ok') then
    alter table hr.employee_pay add constraint employee_pay_basis_ok check (
      (basis in ('day', 'hour', 'class') and rate_amount > 0) or (basis in ('month', 'varies') and rate_amount is null));
  end if;
end $$;

create table if not exists hr.work_entry (
  org_id uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  month date not null check (month = date_trunc('month', month::timestamp)::date),
  qty numeric(8,2) check (qty is null or (qty >= 0 and qty <= 1000)),
  amount numeric(12,2) check (amount is null or amount >= 0),
  note text check (note is null or char_length(note) <= 120),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (employee_id, month),
  foreign key (org_id, employee_id) references hr.employee(org_id, id) on delete cascade
);
create index if not exists work_entry_org_month on hr.work_entry (org_id, month);
alter table hr.work_entry enable row level security;
revoke all on hr.work_entry from public, anon, authenticated;
drop trigger if exists aaa_closure_guard on hr.work_entry;
create trigger aaa_closure_guard before insert or delete or update on hr.work_entry for each row execute function core.closure_guard('raise', 'org_id');
drop trigger if exists write_guard on hr.work_entry;
create trigger write_guard before insert or delete or update on hr.work_entry for each row execute function hr.guard_writable();
drop trigger if exists audit_change on hr.work_entry;
create trigger audit_change after insert or delete or update on hr.work_entry for each row execute function hr.audit_change();

-- which one-time lines a run made from work done, so the next calculation replaces them
create table if not exists hr.work_pay_line (
  otp_id bigint primary key references hr.one_time_pay(id) on delete cascade,
  org_id uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null references hr.employee(id) on delete cascade,
  period_start date not null,
  basis text not null,
  qty numeric(10,2) not null
);
create index if not exists work_pay_line_emp on hr.work_pay_line (employee_id, period_start);
create index if not exists work_pay_line_org on hr.work_pay_line (org_id);
alter table hr.work_pay_line enable row level security;
revoke all on hr.work_pay_line from public, anon, authenticated;

-- ---------- what attendance says, per rate ----------
-- A day: present or on duty 1, half day 0.5, and approved paid leave; work on a holiday or day off counts too. An hour: the time
-- between coming and going. no_time: days present without a time, so their hours are unknown.
create or replace function hr._work_qty(p_org uuid, p_from date, p_to date, p_emps bigint[])
returns table (employee_id bigint, pay_id bigint, basis text, rate numeric, seg_from date, qty numeric, no_time integer, latest boolean)
language sql stable security definer set search_path = '' as $$
  with a as (
    select ep.employee_id as eid, ep.id as pid, ep.basis as b, ep.rate_amount as rt, ep.effective_from as ef,
           lead(ep.effective_from) over (partition by ep.employee_id order by ep.effective_from) as nxt,
           row_number() over (partition by ep.employee_id order by ep.effective_from) as rn
      from hr.employee_pay ep where ep.org_id = p_org and ep.employee_id = any (p_emps) and ep.effective_from <= p_to),
  s as (select a.*, case when a.rn = 1 then p_from else greatest(a.ef, p_from) end as d1, least(coalesce(a.nxt - 1, p_to), p_to) as d2 from a),
  g as (select * from s where s.d2 >= s.d1 and s.b <> 'month'),
  lv as (
    select ld.employee_id as eid, ld.day, sum(ld.fraction) as paid
      from hr.leave_day ld join hr.leave_request r on r.id = ld.request_id and r.status = 'approved'
      join hr.leave_type t on t.id = r.leave_type_id and t.is_paid
     where ld.org_id = p_org and ld.day between p_from and p_to and ld.employee_id in (select g.eid from g where g.b = 'day')
     group by 1, 2),
  w as (
    select g.pid, coalesce(x.day, l.day) as day, x.worked_minutes, x.status,
           least(1, case x.status when 'present' then 1 when 'on_duty' then 1 when 'half_day' then 0.5 else 0 end + coalesce(l.paid, 0)) as d
      from g
      join lateral (select t.day, t.worked_minutes, t.status from hr.attendance t
                     where t.org_id = p_org and t.employee_id = g.eid and t.day between g.d1 and g.d2) x
        full join (select lv.eid, lv.day, lv.paid from lv) l on l.day = x.day on true
     where (x.day is not null or (l.eid = g.eid and l.day between g.d1 and g.d2)))
  select g.eid, g.pid, g.b, g.rt, g.d1,
         case g.b when 'day' then coalesce((select sum(w.d) from w where w.pid = g.pid), 0)
                  when 'hour' then coalesce((select round(sum(w.worked_minutes) / 60.0, 2) from w where w.pid = g.pid), 0) end,
         case when g.b = 'hour' then (select count(*) from w where w.pid = g.pid and w.status in ('present', 'half_day', 'on_duty') and w.worked_minutes is null)::int else 0 end,
         g.d2 = p_to
    from g
$$;
revoke all on function hr._work_qty(uuid, date, date, bigint[]) from public, anon, authenticated;

-- ---------- the pay lines of a run ----------
create or replace function hr._work_component(p_org uuid) returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  select id into v from hr.pay_component where org_id = p_org and code = 'WORK_PAY';
  if v is null then
    insert into hr.pay_component (org_id, code, name, kind, taxable, pf_wage, esi_wage, code_wage, prorate, system, sort)
    values (p_org, 'WORK_PAY', 'Pay for work done', 'earning', true, true, true, true, false, true, 10) returning id into v;
  end if;
  return v;
end $$;
revoke all on function hr._work_component(uuid) from public, anon, authenticated;

create or replace function hr._work_pay(p_run bigint) returns integer language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_ps date; v_pe date; v_month boolean; v_c bigint; v_otp bigint; x record; n int := 0;
begin
  select * into r from hr.payroll_run where id = p_run;
  v_month := coalesce(r.frequency, 'monthly') = 'monthly';
  v_ps := coalesce(r.period_start, r.month); v_pe := coalesce(r.period_end, (r.month + interval '1 month - 1 day')::date);
  delete from hr.one_time_pay o using hr.work_pay_line l
   where l.org_id = r.org_id and o.id = l.otp_id and (o.run_id is null or o.run_id = r.id) and l.employee_id in (select employee_id from _pr_emp);
  if not exists (select 1 from hr.employee_pay ep where ep.org_id = r.org_id and ep.basis <> 'month') then return 0; end if;
  for x in
    with q as (select * from hr._work_qty(r.org_id, v_ps, v_pe, (select coalesce(array_agg(employee_id), '{}') from _pr_emp))),
    e as (select w.* from hr.work_entry w where v_month and w.org_id = r.org_id and w.month = r.month),
    -- a typed figure replaces the whole month and is paid at the month's last rate
    typed as (select q.employee_id, q.basis, e.qty, case when q.basis = 'varies' then e.amount else q.rate end as unit, e.note
                from q join e on e.employee_id = q.employee_id
               where q.latest and case when q.basis = 'varies' then e.amount is not null else e.qty is not null end),
    counted as (select q.employee_id, q.basis, q.qty, q.rate, e.note from q left join e on e.employee_id = q.employee_id
                 where q.basis in ('day', 'hour') and not exists (select 1 from typed t where t.employee_id = q.employee_id))
    select t.employee_id, t.basis, case when t.basis = 'varies' then 1 else t.qty end as qty, t.unit, t.note from typed t
    union all select * from counted
  loop
    continue when coalesce(x.qty, 0) <= 0 or coalesce(x.unit, 0) <= 0;
    v_c := coalesce(v_c, hr._work_component(r.org_id));
    insert into hr.one_time_pay (org_id, employee_id, month, component_id, qty, unit_amount, note, created_by)
    values (r.org_id, x.employee_id, r.month, v_c, x.qty, x.unit,
            nullif(concat_ws(', ', case when x.basis <> 'varies' then x.qty::float8 || ' ' || case x.basis when 'day' then 'day' when 'hour' then 'hour' else 'class' end
                             || case when x.qty = 1 then '' when x.basis = 'class' then 'es' else 's' end || ' at ' || x.unit::float8 end, x.note), ''), auth.uid())
    returning id into v_otp;
    insert into hr.work_pay_line (otp_id, org_id, employee_id, period_start, basis, qty) values (v_otp, r.org_id, x.employee_id, v_ps, x.basis, x.qty);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function hr._work_pay(bigint) from public, anon, authenticated;

-- ---------- joining it to what is there ----------
do $$
declare v text; w text;
begin
  v := pg_get_functiondef('hr.calculate_run(bigint,bigint,bigint)'::regprocedure);
  if position('hr._work_pay' in v) = 0 then
    w := replace(v, 'perform hr._suspension_pay(r.id);', 'perform hr._work_pay(r.id);   -- 1182: pay by day, hour, class, or typed for the month
  perform hr._suspension_pay(r.id);');
    if w = v then raise exception '1182: calculate_run has changed (1)'; end if; v := w;
    -- ESI and PF judge a person by their monthly rate; for work done that is what this period comes to
    w := replace(v, '  -- leave encashment entered in the leave ledger and not yet paid', '  update _pr_line l set rate_amt = round(l.amount / e.mult, 2) from _pr_emp e where e.employee_id = l.employee_id and l.code = ''WORK_PAY'' and l.source = ''one_time'';
  -- leave encashment entered in the leave ledger and not yet paid');
    if w = v then raise exception '1182: calculate_run has changed (2)'; end if; v := w;
    w := replace(v, 'from _pr_line l where l.source = ''pay'' group by l.employee_id', 'from _pr_line l where l.source = ''pay'' or l.code = ''WORK_PAY'' group by l.employee_id');
    if w = v then raise exception '1182: calculate_run has changed (3)'; end if;
    execute w;
  end if;

  v := pg_get_functiondef('hr.submit_run(bigint)'::regprocedure);
  if position('work_entry' in v) = 0 then
    w := replace(v, '  select count(*) into v_blocks from', '  if r.frequency = ''monthly'' and exists (select 1 from hr.work_entry we join hr.employee e on e.id = we.employee_id
      where we.org_id = r.org_id and we.month = r.month and we.updated_at > r.calculated_at and (r.location_ids is null or e.location_id = any (r.location_ids))) then
    raise exception ''This month''''s pay was changed after the run was calculated. Calculate the run again.''; end if;
  select count(*) into v_blocks from');
    if w = v then raise exception '1182: submit_run has changed'; end if;
    execute w;
  end if;

  v := pg_get_functiondef('hr.pay_history(bigint)'::regprocedure);
  if position('rate_amount' in v) = 0 then
    w := replace(v, '''note'', ep.note,', '''note'', ep.note, ''basis'', ep.basis, ''rate'', ep.rate_amount,');
    if w = v then raise exception '1182: pay_history has changed'; end if;
    execute w;
  end if;

  -- the lines a run makes by itself are not "one-time pay" someone added
  v := pg_get_functiondef('hr.pay_extras(uuid,date)'::regprocedure);
  if position('work_pay_line' in v) = 0 then
    w := replace(v, 'where o.org_id = p_org and (o.run_id is null', 'where o.org_id = p_org and not exists (select 1 from hr.work_pay_line wl where wl.otp_id = o.id) and (o.run_id is null');
    if w = v then raise exception '1182: pay_extras has changed'; end if;
    execute w;
  end if;

  v := pg_get_functiondef('hr._run_checks(bigint)'::regprocedure);
  if position('no_time' in v) = 0 then
    w := replace(v, '    from r where r.projected', '    from r where r.projected
  union all
  select ''warn'', ''no_time'', q.employee_id, e.full_name, ''Paid by the hour, but '' || q.no_time || '' day(s) have no time in or out, so those hours are not paid''
    from m cross join lateral hr._work_qty(m.org_id, m.m1, m.m2, (select coalesce(array_agg(sc.id), ''{}'') from scope sc)) q join hr.employee e on e.id = q.employee_id
   where q.no_time > 0 and not exists (select 1 from hr.work_entry we, r where r.frequency = ''monthly'' and we.employee_id = q.employee_id and we.month = r.month and we.qty is not null)');
    if w = v then raise exception '1182: _run_checks has changed'; end if;
    execute w;
  end if;
end $$;

-- ---------- how a person is paid ----------
create or replace function hr.set_work_rate(p_employee bigint, p_from date, p_basis text, p_rate numeric default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e hr.employee; v_s bigint; v_id bigint; v_last date;
begin
  select * into e from hr.employee where id = p_employee;
  if not found or auth.uid() is null or not hr._pay_manage(e.org_id) then raise exception 'You cannot change pay'; end if;
  if hr._is_me(e.org_id, p_employee) then raise exception 'You cannot change your own salary. Ask another person in payroll or the HR Head.'; end if;
  if hr.campus_limit(e.org_id) is not null and not (p_employee = any (hr._limit_emp_ids(e.org_id))) then raise exception 'You cannot change pay'; end if;
  if p_from is null then raise exception 'Choose the date the pay applies from'; end if;
  if p_basis is null or p_basis not in ('day', 'hour', 'class', 'varies') then raise exception 'Choose how the person is paid'; end if;
  if p_basis <> 'varies' and coalesce(p_rate, 0) <= 0 then raise exception 'Enter the rate'; end if;
  if p_basis in ('class', 'varies') and hr._emp_freq(e.org_id, p_employee, p_from) <> 'monthly' then
    raise exception 'Pay by class, or pay that changes, is paid once a month. Set how often this person is paid to Monthly first (PF and bank details).'; end if;
  -- months already approved stay as they were paid
  select max(s.period_end) into v_last from hr.payslip s join hr.payroll_run r on r.id = s.run_id where s.employee_id = p_employee and r.status in ('submitted', 'approved', 'paid');
  if v_last is not null and p_from <= v_last then raise exception 'Salary is already approved up to %. Choose a later date.', to_char(v_last, 'DD Mon YYYY'); end if;
  insert into hr.pay_structure (org_id, name, description, active) values (e.org_id, 'Paid for work done', 'By the day, hour or class, or an amount typed every month', false)
    on conflict (org_id, name) do nothing;
  select id into v_s from hr.pay_structure where org_id = e.org_id and name = 'Paid for work done';
  if exists (select 1 from hr.structure_line l where l.structure_id = v_s) then raise exception 'Rename your own salary structure "Paid for work done" first'; end if;
  perform set_config('hr.pay_edit', 'on', true);
  delete from hr.employee_pay where employee_id = p_employee and effective_from = p_from;
  perform set_config('hr.pay_edit', 'off', true);
  insert into hr.employee_pay (org_id, employee_id, effective_from, structure_id, basis, rate_amount, note)
  values (e.org_id, p_employee, p_from, v_s, p_basis, case when p_basis <> 'varies' then round(p_rate, 2) end, left(nullif(btrim(p_note), ''), 300)) returning id into v_id;
  perform hr.log_event(e.org_id, 'change', 'changed', 'employee_pay', v_id::text, e.code || ' ' || e.full_name);
  return jsonb_build_object('pay_id', v_id);
end $$;
revoke all on function hr.set_work_rate(bigint, date, text, numeric, text) from public, anon;
grant execute on function hr.set_work_rate(bigint, date, text, numeric, text) to authenticated;

-- today's way of paying, for the list of salaries (only those not paid a fixed month)
create or replace function hr.work_rates(p_org uuid) returns table (employee_id bigint, basis text, rate numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := hr.campus_limit(p_org) is null; v_ids bigint[];
begin
  if auth.uid() is null or not hr._pay_view(p_org) then raise exception 'You cannot see salaries'; end if;
  if not v_all then v_ids := hr._limit_emp_ids(p_org); end if;
  return query select c.employee_id, c.basis, c.rate_amount from (
      select distinct on (ep.employee_id) ep.employee_id, ep.basis, ep.rate_amount from hr.employee_pay ep
       where ep.org_id = p_org and ep.effective_from <= hr.today() order by ep.employee_id, ep.effective_from desc) c
   where c.basis <> 'month' and (v_all or c.employee_id = any (v_ids));
end $$;
revoke all on function hr.work_rates(uuid) from public, anon;
grant execute on function hr.work_rates(uuid) to authenticated;

-- ---------- the month's sheet ----------
create or replace function hr._work_locked(p_org uuid, p_month date) returns table (employee_id bigint)
language sql stable security definer set search_path = '' as $$
  select s.employee_id from hr.payslip s join hr.payroll_run r on r.id = s.run_id
   where r.org_id = p_org and r.month = p_month and r.status in ('submitted', 'approved', 'paid')
$$;
revoke all on function hr._work_locked(uuid, date) from public, anon, authenticated;

create or replace function hr.work_month(p_org uuid, p_month date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m1 date := date_trunc('month', p_month)::date; m2 date; v_lim boolean; v_ids bigint[]; v_emps bigint[];
begin
  if auth.uid() is null or not hr._pay_view(p_org) then raise exception 'You cannot see salaries'; end if;
  m2 := (m1 + interval '1 month - 1 day')::date;
  v_lim := hr.campus_limit(p_org) is not null;
  if v_lim then v_ids := hr._limit_emp_ids(p_org); end if;
  select coalesce(array_agg(e.id), '{}') into v_emps from hr.employee e
   where e.org_id = p_org and e.date_of_joining <= m2 and (e.date_of_leaving is null or e.date_of_leaving >= m1) and (not v_lim or e.id = any (v_ids))
     and (select ep.basis from hr.employee_pay ep where ep.employee_id = e.id and ep.effective_from <= m2 order by ep.effective_from desc limit 1) <> 'month'
     and hr._emp_freq(p_org, e.id, m2) = 'monthly';
  perform hr.log_view(p_org, 'salary_list', 'work', 'This month''s pay');
  return coalesce((
    with q as (select * from hr._work_qty(p_org, m1, m2, v_emps)),
    lastm as (select l.employee_id, sum(l.qty) as qty, sum(o.amount) as amount from hr.work_pay_line l join hr.one_time_pay o on o.id = l.otp_id
               where l.org_id = p_org and l.period_start = (m1 - interval '1 month')::date and o.run_id is not null and l.employee_id = any (v_emps) group by 1)
    select jsonb_agg(jsonb_build_object('employee_id', e.id, 'code', e.code, 'name', e.full_name, 'department', d.name,
             'basis', q.basis, 'rate', q.rate,
             'counted', case when q.basis in ('day', 'hour') then (select sum(x.qty) from q x where x.employee_id = e.id and x.basis = q.basis) end,
             -- what attendance alone comes to, each part of the month at its own rate
             'counted_amount', case when q.basis in ('day', 'hour') then (select sum(round(x.qty * x.rate)) from q x where x.employee_id = e.id and x.basis in ('day', 'hour')) end,
             'no_time', (select sum(x.no_time) from q x where x.employee_id = e.id),
             'qty', w.qty, 'amount', w.amount, 'note', w.note, 'last_qty', lm.qty, 'last_amount', lm.amount,
             'locked', e.id in (select k.employee_id from hr._work_locked(p_org, m1) k), 'me', hr._is_me(p_org, e.id)) order by e.full_name, e.id)
      from q join hr.employee e on e.id = q.employee_id
      left join hr.department d on d.id = e.department_id
      left join hr.work_entry w on w.employee_id = e.id and w.month = m1
      left join lastm lm on lm.employee_id = e.id
     where q.latest), '[]'::jsonb);
end $$;
revoke all on function hr.work_month(uuid, date) from public, anon;
grant execute on function hr.work_month(uuid, date) to authenticated;

create or replace function hr.work_save(p_org uuid, p_month date, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare m1 date := date_trunc('month', p_month)::date; m2 date; j jsonb; e hr.employee; v_b text; v_q numeric; v_a numeric; v_lim boolean; v_ids bigint[]; v_lock bigint[]; n int := 0;
begin
  if auth.uid() is null or not hr._pay_manage(p_org) then raise exception 'Only Payroll or the HR Head can enter pay'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Send up to 1,000 people at a time'; end if;
  m2 := (m1 + interval '1 month - 1 day')::date;
  if m1 > hr.today() then raise exception 'That month has not started yet'; end if;
  v_lim := hr.campus_limit(p_org) is not null;
  if v_lim then v_ids := hr._limit_emp_ids(p_org); end if;
  -- a run of this month being submitted waits for this, or this waits for it
  perform 1 from hr.payroll_run r where r.org_id = p_org and r.month = m1 and r.status in ('draft', 'calculated') order by r.id for update;
  select coalesce(array_agg(k.employee_id), '{}') into v_lock from hr._work_locked(p_org, m1) k;
  for j in select * from jsonb_array_elements(p_rows) loop
    select * into e from hr.employee x where x.id = (j ->> 'employee_id')::bigint and x.org_id = p_org;
    if not found or (v_lim and not (e.id = any (v_ids))) then raise exception 'A person in the list is not in this organisation'; end if;
    if hr._is_me(p_org, e.id) then raise exception 'You cannot enter your own pay. Ask another person in payroll or the HR Head.'; end if;
    if e.id = any (v_lock) then raise exception 'The salary of % for % is already sent for approval', e.full_name, to_char(m1, 'Mon YYYY'); end if;
    select ep.basis into v_b from hr.employee_pay ep where ep.employee_id = e.id and ep.effective_from <= m2 order by ep.effective_from desc limit 1;
    if coalesce(v_b, 'month') = 'month' then raise exception '% is paid a fixed salary in %', e.full_name, to_char(m1, 'Mon YYYY'); end if;
    v_q := case when v_b <> 'varies' then (j ->> 'qty')::numeric end; v_a := case when v_b = 'varies' then (j ->> 'amount')::numeric end;
    if v_b = 'day' and v_q > m2 - m1 + 1 then raise exception '%: % has only % days', e.full_name, to_char(m1, 'Mon YYYY'), m2 - m1 + 1; end if;
    if v_b = 'hour' and v_q > 24 * (m2 - m1 + 1) then raise exception '%: too many hours', e.full_name; end if;
    insert into hr.work_entry as w (org_id, employee_id, month, qty, amount, note)
    values (p_org, e.id, m1, v_q, v_a, left(nullif(btrim(j ->> 'note'), ''), 120))
    on conflict (employee_id, month) do update set qty = excluded.qty, amount = excluded.amount, note = excluded.note, updated_by = auth.uid(), updated_at = clock_timestamp()
      where (w.qty, w.amount, w.note) is distinct from (excluded.qty, excluded.amount, excluded.note);
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function hr.work_save(uuid, date, jsonb) from public, anon;
grant execute on function hr.work_save(uuid, date, jsonb) to authenticated;

-- the console switch for the new page (1181); the next line is read by scripts/check-features.mjs
-- catalogue: hr|salary.work|This month's pay|/payroll/work
insert into core.feature (product_code, key, parent, name, sort, pages)
select 'hr', 'salary.work', 'salary', 'This month''s pay', f.sort, '{/payroll/work}' from core.feature f where f.product_code = 'hr' and f.key = 'salary.pay'
on conflict (product_code, key) do update set parent = excluded.parent, name = excluded.name, pages = excluded.pages;
