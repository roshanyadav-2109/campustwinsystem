-- 0295 (HR last fixes):
--  1. Loan and advance recovery in a payroll run is capped at the instalment limit (the flow setting "loan_max_emi_pct", a percent of the
--     person's monthly pay). A late instalment that falls due together with this month's one no longer doubles the cut: the oldest
--     instalment goes first, the rest stay unpaid and are taken, oldest first, by the next run (they are still "scheduled").
--     The oldest instalment is always taken, so recovery never stalls when pay has fallen below the limit.
--  2. Stored-file clean-up queue (reuses hr.storage_purge from 0279): files whose delete failed, and uploads that never finished
--     (a link was handed out, no row ever used the file, older than 24 hours). The database cannot call the file store, so the app
--     fetches a batch (pending_purge), deletes, and reports back (finish_purge); failures are retried later with a longer wait
--     and kept after 8 tries for the Eternity team to see.
begin;

-- ============================================================ 2. storage clean-up queue
alter table hr.storage_purge
  add column if not exists kind          text not null default 'delete' check (kind in ('delete', 'unfinished')),
  add column if not exists attempts      integer not null default 0,
  add column if not exists last_error    text check (last_error is null or char_length(last_error) <= 300),
  add column if not exists last_tried_at timestamptz,
  add column if not exists not_before    timestamptz not null default now();
create index if not exists storage_purge_due on hr.storage_purge (org_id, not_before) where attempts < 8;

-- Is a stored file still used by a row? (Never delete a file a row points at.)
create or replace function hr._key_in_use(p_org uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.employee x where x.org_id = p_org and x.photo_key = p_key)
      or exists (select 1 from hr.document x where x.org_id = p_org and x.storage_key = p_key)
      or exists (select 1 from hr.application x where x.org_id = p_org and x.resume_key = p_key)
      or exists (select 1 from hr.promotion_evidence x where x.org_id = p_org and x.storage_key = p_key)
      or exists (select 1 from hr.training x where x.org_id = p_org and x.certificate_key = p_key)
      or exists (select 1 from hr.challan x where x.org_id = p_org and x.receipt_key = p_key)
      or exists (select 1 from hr.claim_line x where x.org_id = p_org and x.receipt_key = p_key)
      or exists (select 1 from hr.tax_decl_item x where x.org_id = p_org and x.proof_key = p_key)
$$;

-- A file whose delete failed: queue it (any signed-in member of the organisation, only for a key under the organisation's own folder).
create or replace function hr.queue_file_delete(p_org uuid, p_key text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_org is null or p_key is null then return; end if;
  if not exists (select 1 from hr.my_orgs() m where m = p_org) then raise exception 'Not allowed'; end if;
  if p_key !~ '^hr/[0-9a-f-]{36}/[A-Za-z0-9._/-]{1,255}$' or p_key like '%..%' or p_key not like 'hr/' || p_org::text || '/%' then return; end if;
  insert into hr.storage_purge (org_id, storage_key, kind, last_error, last_tried_at, attempts)
  values (p_org, p_key, 'delete', left(p_error, 300), now(), 1)
  on conflict (storage_key) do update set kind = 'delete', last_error = excluded.last_error, last_tried_at = now(),
    not_before = now() + interval '15 minutes'
    where hr.storage_purge.org_id = excluded.org_id;
end $$;

-- An upload link was handed out for this key. If no row uses the file within 24 hours the sweep removes it.
create or replace function hr.note_upload(p_org uuid, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_org is null or p_key is null then return; end if;
  if not exists (select 1 from hr.my_orgs() m where m = p_org) then return; end if;
  if p_key !~ '^hr/[0-9a-f-]{36}/[A-Za-z0-9._/-]{1,255}$' or p_key like '%..%' or p_key not like 'hr/' || p_org::text || '/%' then return; end if;
  if (select count(*) from hr.storage_purge s where s.org_id = p_org and s.kind = 'unfinished') >= 5000 then return; end if;
  insert into hr.storage_purge (org_id, storage_key, kind, not_before) values (p_org, p_key, 'unfinished', now() + interval '24 hours')
  on conflict (storage_key) do nothing;
end $$;

-- The next files to remove. Rows whose file a row now uses are dropped (an upload that did finish). A batch is handed out for ten minutes
-- (not_before moves), so two sweeps at once do not both take it; finish_purge settles it.
create or replace function hr._take_purge(p_org uuid, p_limit integer) returns table (org_id uuid, storage_key text)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with c as (
    select s.id from hr.storage_purge s
     where (p_org is null or s.org_id = p_org) and s.not_before <= now() and s.attempts < 8
     order by s.not_before, s.id limit least(greatest(p_limit, 1), 50) for update skip locked),
  gone as (
    delete from hr.storage_purge s using c where s.id = c.id and hr._key_in_use(s.org_id, s.storage_key) returning s.id),
  took as (
    update hr.storage_purge s set not_before = now() + interval '10 minutes', last_tried_at = now()
     from c where s.id = c.id and not exists (select 1 from gone g where g.id = s.id) returning s.org_id, s.storage_key)
  select t.org_id, t.storage_key from took t;
end $$;

-- The same name and shape as 0279's, now with the retry rules.
create or replace function hr.pending_purge(p_org uuid, p_limit integer default 20) returns text[]
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.can_edit_records(p_org) then return '{}'; end if;
  return coalesce((select array_agg(t.storage_key) from hr._take_purge(p_org, p_limit) t), '{}');
end $$;

create or replace function hr._settle_purge(p_org uuid, p_done text[], p_failed text[], p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_done integer; v_failed integer;
begin
  delete from hr.storage_purge where storage_key = any (coalesce(p_done, '{}')) and (p_org is null or org_id = p_org);
  get diagnostics v_done = row_count;
  update hr.storage_purge set attempts = attempts + 1, last_error = left(coalesce(p_error, 'Delete failed'), 300), last_tried_at = now(),
         not_before = now() + make_interval(hours => least(attempts + 1, 6))
   where storage_key = any (coalesce(p_failed, '{}')) and (p_org is null or org_id = p_org);
  get diagnostics v_failed = row_count;
  if p_org is not null and (v_done > 0 or v_failed > 0) then
    perform hr.log_event(p_org, 'change', 'files_cleared', 'storage', 'purge', 'Stored files cleaned up: ' || v_done || ' removed, ' || v_failed || ' to retry');
  end if;
end $$;

create or replace function hr.finish_purge(p_org uuid, p_done text[], p_failed text[] default '{}', p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.can_edit_records(p_org) then return; end if;
  perform hr._settle_purge(p_org, p_done, p_failed, p_error);
end $$;

-- Eternity team: the same across every organisation.
create or replace function hr.console_purge_batch(p_limit integer default 40) returns table (org_id uuid, storage_key text)
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._operator();
  return query select t.org_id, t.storage_key from hr._take_purge(null, p_limit) t;
end $$;
create or replace function hr.console_finish_purge(p_done text[], p_failed text[] default '{}', p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._operator();
  perform hr._settle_purge(null, p_done, p_failed, p_error);
end $$;
create or replace function hr.console_purge_status() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform hr._operator();
  return jsonb_build_object(
    'due', (select count(*) from hr.storage_purge where not_before <= now() and attempts < 8),
    'waiting', (select count(*) from hr.storage_purge where attempts < 8),
    'stuck', (select count(*) from hr.storage_purge where attempts >= 8),
    'unfinished_uploads', (select count(*) from hr.storage_purge where kind = 'unfinished' and attempts < 8));
end $$;

revoke all on function hr._key_in_use(uuid, text), hr._take_purge(uuid, integer), hr._settle_purge(uuid, text[], text[], text) from public, anon, authenticated;
revoke all on function hr.queue_file_delete(uuid, text, text), hr.note_upload(uuid, text), hr.pending_purge(uuid, integer),
  hr.finish_purge(uuid, text[], text[], text), hr.console_purge_batch(integer), hr.console_finish_purge(text[], text[], text), hr.console_purge_status() from public, anon;
grant execute on function hr.queue_file_delete(uuid, text, text), hr.note_upload(uuid, text), hr.pending_purge(uuid, integer),
  hr.finish_purge(uuid, text[], text[], text), hr.console_purge_batch(integer), hr.console_finish_purge(text[], text[], text), hr.console_purge_status() to authenticated, service_role;

-- ============================================================ 1. loan recovery cap in calculate_run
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
  update _pr_emp set unpaid = (dim - employed_days) + lop;
  -- B5: a full month pays the whole basis less loss of pay; a part month pays the days employed (never more than the basis) less loss of pay
  update _pr_emp set paid = greatest(0, least(basis, case when employed_days = dim then basis - lop else least(basis, employed_days) - lop end));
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
end $function$;

commit;
