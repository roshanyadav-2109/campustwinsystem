-- 0582 Money links into Finance, part 3 (LINK-C): hr_finance_payroll.
-- HR payroll -> Finance.
--   Source (HR): triggers on hr.payroll_run and hr.challan emit
--     payroll.approved  run finalised (approved): the salary journal          key payroll.approved:<run>
--     payroll.paid      run marked paid: the salary bank payment              key payroll.paid:<run>
--     payroll.reversed  run reversed: both are reversed                       key payroll.reversed:<run>
--     hr.challan_paid   statutory challan paid (PF, ESI, PT, LWF, TDS)        key hr.challan:<id>:paid:<amount>  (an edited amount re-posts)
--     hr.challan_void   challan voided: its posting is reversed              key hr.challan:<id>:void
--   Read functions (HR owns them): hr.link_payroll_lines, hr.link_challan_info, hr.link_map_keys.
--   Target (Finance): fin.link_payroll_salary (Dr salary expense per component and cost centre = department, Dr employer contribution
--     expense; Cr statutory liabilities and other deductions, Cr salaries payable for the net), fin.link_payroll_paid (Dr salaries
--     payable, Cr bank: Finance's payment approval rule applies, so above the limit it waits for an approver), fin.link_payroll_reversed,
--     fin.link_challan_paid (Dr the liability, Dr interest and late fee, Cr bank), fin.link_challan_void.
--   Ledgers: each HR key maps to a Finance ledger in Finance > Settings > Linked postings; sensible defaults from the standard chart
--   (5100 salaries, 5110 employer PF and ESI, 2130 salaries payable, 2140 PF and ESI payable, 2120 TDS payable, 1150 advances,
--   1121 bank, 5920 interest and late fee). A deduction HR invented with no default and no mapping fails with a clear reason.
-- Idempotent. Needs 0580, 0581 (fin.link_map_keys).
begin;

select core.link_register('hr_finance_payroll', 'hr', 'finance', 'Payroll into Finance',
  'When a payroll run is approved, HR posts the salary journal to Finance (expense by department, deductions and statutory dues, net pay payable); when it is paid, the bank payment; statutory challans settle the dues. Choose the ledgers in Finance > Settings > Linked postings.',
  '{}'::jsonb, 40::smallint);

-- ------------------------------------------------------------ HR: read functions
create or replace function hr.link_payroll_lines(p_run bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with r as (select * from hr.payroll_run where id = p_run),
  base as (
    select l.kind, l.code, coalesce(nullif(btrim(l.label), ''), l.code) as label, l.amount,
           coalesce(nullif(btrim(sl.snapshot ->> 'department'), ''), 'No department') as dept
      from hr.payslip_line l join hr.payslip sl on sl.id = l.payslip_id
     where sl.run_id = p_run and l.kind in ('earning', 'deduction', 'employer') and l.amount <> 0),
  lines as (
    select 'Dr' side, 'expense:comp:' || code key, min(label) label, dept, sum(amount) amount from base where kind = 'earning' group by code, dept
    union all select 'Dr', 'employer_expense:' || code, min(label), dept, sum(amount) from base where kind = 'employer' group by code, dept
    union all select 'Cr', 'payable:' || code, min(label), null, sum(amount) from base where kind in ('deduction', 'employer') group by code)
  select jsonb_build_object('run_id', r.id, 'org_id', r.org_id, 'month', r.month, 'status', r.status,
    'date', coalesce(r.period_end, (r.month + interval '1 month - 1 day')::date),
    'paid_on', coalesce((r.paid_at at time zone 'Asia/Kolkata')::date, (r.month + interval '1 month - 1 day')::date),
    'reversed_on', (r.reversed_at at time zone 'Asia/Kolkata')::date, 'payment_ref', r.payment_ref,
    'narration', 'Salary for ' || to_char(r.month, 'Mon YYYY') || case when r.frequency <> 'monthly' then ' (' || to_char(r.period_start, 'DD Mon') || ' to ' || to_char(r.period_end, 'DD Mon') || ')' else '' end || ' (HR payroll run ' || r.id || ')',
    'lines', coalesce((select jsonb_agg(jsonb_build_object('side', side, 'key', key, 'label', label, 'dept', dept, 'amount', amount) order by side desc, key, dept) from lines where amount <> 0), '[]'::jsonb),
    'pay_net', (select coalesce(sum(sl.net_pay), 0) from hr.payslip sl where sl.run_id = p_run and sl.net_pay > 0 and sl.currency = 'INR' and not hr._slip_held(sl.id)))
  from r
$$;

create or replace function hr.link_challan_info(p_challan bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'org_id', c.org_id, 'kind', c.kind, 'paid_on', c.paid_on, 'amount', c.amount,
    'extra', coalesce(c.interest_amt, 0) + coalesce(c.fee_amt, 0) + coalesce(c.penalty_amt, 0), 'void', c.void_at is not null,
    'void_on', (c.void_at at time zone 'Asia/Kolkata')::date, 'period', c.period,
    'ref', coalesce(c.challan_no, c.trrn, nullif(concat_ws('/', c.bsr_code, c.serial_no), ''), c.ref_no, 'challan ' || c.id))
  from hr.challan c where c.id = p_challan
$$;

-- What can be mapped for these HR organisations: their pay components and departments, plus the fixed keys.
create or replace function hr.link_map_keys(p_orgs uuid[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(k order by k ->> 'group', k ->> 'label'), '[]'::jsonb) from (
    select distinct on (c.kind, c.code) jsonb_build_object(
             'key', case c.kind when 'earning' then 'expense:comp:' when 'employer' then 'employer_expense:' else 'payable:' end || c.code,
             'label', c.name || ' (' || c.code || ')',
             'group', case c.kind when 'earning' then 'Salary expense' when 'employer' then 'Employer contribution expense' else 'Deductions payable' end,
             'default', case when c.kind = 'earning' then '5100' when c.kind = 'employer' then '5110'
                             when c.code in ('PF_EE', 'ESI_EE', 'PT', 'LWF_EE') then '2140' when c.code = 'TDS' then '2120'
                             when c.code in ('LOAN_EMI', 'ADVANCE') then '1150' end) k
      from hr.pay_component c where c.org_id = any(p_orgs) and c.kind in ('earning', 'deduction', 'employer')
    union all
    select distinct on (c.code) jsonb_build_object('key', 'payable:' || c.code, 'label', c.name || ' (' || c.code || ') payable',
             'group', 'Employer contributions payable', 'default', '2140')
      from hr.pay_component c where c.org_id = any(p_orgs) and c.kind = 'employer'
    union all
    select distinct jsonb_build_object('key', 'cc:' || d.dept, 'label', d.dept, 'group', 'Departments (cost centre only)', 'default', null, 'cc_only', true)
      from (select coalesce(nullif(btrim(sl.snapshot ->> 'department'), ''), 'No department') dept
              from hr.payslip sl where sl.org_id = any(p_orgs) and sl.month >= (current_date - 400)) d
    union all
    select jsonb_build_object('key', x.key, 'label', x.label, 'group', x.grp, 'default', x.code)
      from (values ('net_payable', 'Net salary payable', 'Payable and bank', '2130'),
                   ('bank', 'Salary paid from (bank)', 'Payable and bank', '1121'),
                   ('expense:default', 'Any other earning', 'Salary expense', '5100'),
                   ('employer_expense:default', 'Any other employer contribution', 'Employer contribution expense', '5110'),
                   ('payable:default', 'Any other deduction (no default)', 'Deductions payable', null),
                   ('challan:pf', 'PF challan settles', 'Statutory challans', '2140'),
                   ('challan:esi', 'ESI challan settles', 'Statutory challans', '2140'),
                   ('challan:pt', 'Professional tax challan settles', 'Statutory challans', '2140'),
                   ('challan:lwf', 'LWF challan settles', 'Statutory challans', '2140'),
                   ('challan:tds', 'Salary TDS challan settles', 'Statutory challans', '2120'),
                   ('challan:interest', 'Interest, late fee and penalty on challans', 'Statutory challans', '5920'),
                   ('challan:bank', 'Challans paid from (bank)', 'Statutory challans', '1121')) x(key, label, grp, code)) z
$$;

-- ------------------------------------------------------------ HR: emitting
create or replace function hr.link_fin_run_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'paid', 'reversed') and core.link_on_org(new.org_id, 'hr_finance_payroll') then
    if new.status = 'paid' and old.status <> 'approved' then
      perform core.emit_link_event(new.org_id, 'hr', 'payroll.approved', jsonb_build_object('run_id', new.id), 'payroll.approved:' || new.id);
    end if;
    perform core.emit_link_event(new.org_id, 'hr', 'payroll.' || new.status, jsonb_build_object('run_id', new.id), 'payroll.' || new.status || ':' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'hr.link_fin_run_trg: %', sqlerrm;
  return null;
end $$;

create or replace function hr.link_fin_challan_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not core.link_on_org(new.org_id, 'hr_finance_payroll') then return null; end if;
  if new.void_at is not null and (tg_op = 'INSERT' or old.void_at is null) then
    perform core.emit_link_event(new.org_id, 'hr', 'hr.challan_void', jsonb_build_object('challan_id', new.id), 'hr.challan:' || new.id || ':void');
  elsif new.void_at is null and new.paid_on is not null
        and (tg_op = 'INSERT' or old.paid_on is null or old.amount is distinct from new.amount or old.paid_on is distinct from new.paid_on
             or old.interest_amt is distinct from new.interest_amt or old.fee_amt is distinct from new.fee_amt or old.penalty_amt is distinct from new.penalty_amt) then
    perform core.emit_link_event(new.org_id, 'hr', 'hr.challan_paid', jsonb_build_object('challan_id', new.id),
                                 'hr.challan:' || new.id || ':paid:' || new.amount || ':' || new.paid_on);
  end if;
  return null;
exception when others then
  raise warning 'hr.link_fin_challan_trg: %', sqlerrm;
  return null;
end $$;

drop trigger if exists zz_link_fin on hr.payroll_run;
create trigger zz_link_fin after update of status on hr.payroll_run for each row execute function hr.link_fin_run_trg();
drop trigger if exists zz_link_fin on hr.challan;
create trigger zz_link_fin after insert or update on hr.challan for each row execute function hr.link_fin_challan_trg();

-- Existing runs and challans (approved or paid on or after p_from), when the link is switched on.
create or replace function hr.link_backfill(p_org uuid, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not core.link_on_org(p_org, 'hr_finance_payroll') then return jsonb_build_object('off', true); end if;
  for r in select id, status from hr.payroll_run where org_id = p_org and status in ('approved', 'paid') and month >= date_trunc('month', p_from)::date order by month, id limit 500 loop
    perform core.emit_link_event(p_org, 'hr', 'payroll.approved', jsonb_build_object('run_id', r.id), 'payroll.approved:' || r.id);
    if r.status = 'paid' then perform core.emit_link_event(p_org, 'hr', 'payroll.paid', jsonb_build_object('run_id', r.id), 'payroll.paid:' || r.id); end if;
    n := n + 1;
  end loop;
  for r in select id, amount, paid_on from hr.challan where org_id = p_org and void_at is null and paid_on >= p_from order by paid_on, id limit 1000 loop
    perform core.emit_link_event(p_org, 'hr', 'hr.challan_paid', jsonb_build_object('challan_id', r.id), 'hr.challan:' || r.id || ':paid:' || r.amount || ':' || r.paid_on);
    n := n + 1;
  end loop;
  return jsonb_build_object('sent', n);
end $$;

revoke all on function hr.link_payroll_lines(bigint), hr.link_challan_info(bigint), hr.link_map_keys(uuid[]), hr.link_fin_run_trg(),
  hr.link_fin_challan_trg(), hr.link_backfill(uuid, date) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------ Finance: handlers
-- The first mapped key of a chain, else the default code, else a clear reason.
create or replace function fin._link_acct_chain(p_org uuid, p_link text, p_keys text[], p_default_code text, p_label text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare k text; v bigint;
begin
  foreach k in array p_keys loop
    select m.account_id into v from fin.link_map m join fin.account a on a.id = m.account_id and a.org_id = p_org and a.active and not a.is_group
     where m.org_id = p_org and m.link_key = p_link and m.source_key = k;
    if v is not null then return v; end if;
  end loop;
  return fin._link_acct(p_org, p_link, p_keys[1], p_default_code, p_label);
end $$;

create or replace function fin._link_payroll_acct(p_org uuid, p_key text, p_label text) returns bigint
language sql stable security definer set search_path = '' as $$
  select case
    when p_key like 'expense:comp:%' then fin._link_acct_chain(p_org, 'hr_finance_payroll', array[p_key, 'expense:default'], '5100', p_label)
    when p_key like 'employer_expense:%' then fin._link_acct_chain(p_org, 'hr_finance_payroll', array[p_key, 'employer_expense:default'], '5110', p_label)
    when p_key like 'payable:%' then fin._link_acct_chain(p_org, 'hr_finance_payroll', array[p_key, 'payable:default'],
      case when substr(p_key, 9) in ('PF_EE', 'PF_ER', 'EPS_ER', 'EDLI_ER', 'PF_ADMIN', 'ESI_EE', 'ESI_ER', 'PT', 'LWF_EE', 'LWF_ER') then '2140'
           when substr(p_key, 9) = 'TDS' then '2120' when substr(p_key, 9) in ('LOAN_EMI', 'ADVANCE') then '1150' end, p_label)
    else fin._link_acct(p_org, 'hr_finance_payroll', p_key, case p_key when 'net_payable' then '2130' when 'bank' then '1121' end, p_label) end
$$;

create or replace function fin.link_payroll_salary(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v_org uuid; v_lines jsonb; v_dr numeric; v_cr numeric; v_hr uuid;
begin
  s := hr.link_payroll_lines((p_event.payload ->> 'run_id')::bigint);
  if s is null then return jsonb_build_object('skipped', 'run not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payroll run is not in this institution'; end if;
  if s ->> 'status' not in ('approved', 'paid') then return jsonb_build_object('skipped', 'run is ' || (s ->> 'status')); end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  select jsonb_agg(jsonb_build_object('account_id', fin._link_payroll_acct(v_org, x.key, x.label),
           'debit', case when x.side = 'Dr' then x.amount end, 'credit', case when x.side = 'Cr' then x.amount end,
           'memo', left(x.label || coalesce(' - ' || x.dept, ''), 200),
           'cost_centre_id', case when x.side = 'Dr' then fin._link_cc(v_org, 'hr_finance_payroll', 'cc:' || x.dept, x.dept) end)),
         coalesce(sum(x.amount) filter (where x.side = 'Dr'), 0), coalesce(sum(x.amount) filter (where x.side = 'Cr'), 0)
    into v_lines, v_dr, v_cr
    from jsonb_to_recordset(s -> 'lines') as x(side text, key text, label text, dept text, amount numeric);
  if v_dr = 0 then return jsonb_build_object('skipped', 'empty run'); end if;
  if v_dr <> v_cr then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'net_payable', 'Net salary payable'),
                 'debit', case when v_cr > v_dr then v_cr - v_dr end, 'credit', case when v_dr > v_cr then v_dr - v_cr end, 'memo', 'Net salary payable'));
  end if;
  return fin.link_post(p_event, v_org, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id', 'salary', 'salary', greatest(v_dr, v_cr),
    jsonb_build_object('kind', 'journal', 'date', s ->> 'date', 'reference', 'HR-RUN-' || (s ->> 'run_id'), 'narration', s ->> 'narration', 'lines', v_lines));
end $$;

create or replace function fin.link_payroll_paid(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v_org uuid; v_hr uuid; v_net numeric;
begin
  s := hr.link_payroll_lines((p_event.payload ->> 'run_id')::bigint);
  if s is null then return jsonb_build_object('skipped', 'run not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payroll run is not in this institution'; end if;
  if s ->> 'status' <> 'paid' then return jsonb_build_object('skipped', 'run is ' || (s ->> 'status')); end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_net := (s ->> 'pay_net')::numeric;
  if coalesce(v_net, 0) <= 0 then return jsonb_build_object('skipped', 'nothing paid'); end if;
  return fin.link_post(p_event, v_org, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id', 'payment', 'paid', v_net,
    jsonb_build_object('kind', 'journal', 'date', s ->> 'paid_on', 'reference', left('HR-PAY-' || (s ->> 'run_id') || coalesce(' ' || (s ->> 'payment_ref'), ''), 80),
      'narration', replace(s ->> 'narration', 'Salary for', 'Salary paid for'),
      'lines', jsonb_build_array(
        jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'net_payable', 'Net salary payable'), 'debit', v_net, 'memo', 'Net salary paid'),
        jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'bank', 'Salary bank'), 'credit', v_net, 'memo', 'Salary bank payment'))));
end $$;

create or replace function fin.link_payroll_reversed(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s jsonb; v_org uuid; v_hr uuid;
begin
  s := hr.link_payroll_lines((p_event.payload ->> 'run_id')::bigint);
  if s is null then return jsonb_build_object('skipped', 'run not found'); end if;
  v_hr := (s ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Payroll run is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin.link_reverse(p_event, v_org, 'hr_finance_payroll', 'payroll_run', s ->> 'run_id',
                          coalesce((s ->> 'reversed_on')::date, (p_event.created_at at time zone 'Asia/Kolkata')::date), 'payroll run reversed in HR');
end $$;

create or replace function fin.link_challan_paid(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c jsonb; v_org uuid; v_hr uuid; v_amt numeric; v_extra numeric; v_part text; v_lines jsonb; v_rev jsonb;
begin
  c := hr.link_challan_info((p_event.payload ->> 'challan_id')::bigint);
  if c is null then return jsonb_build_object('skipped', 'challan not found'); end if;
  v_hr := (c ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Challan is not in this institution'; end if;
  if (c ->> 'void')::boolean or c ->> 'paid_on' is null then return jsonb_build_object('skipped', 'not paid'); end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_amt := (c ->> 'amount')::numeric; v_extra := least(coalesce((c ->> 'extra')::numeric, 0), v_amt);
  v_part := 'paid:' || v_amt || ':' || (c ->> 'paid_on');
  -- an edited challan: undo what was posted for the earlier amount or date first
  if exists (select 1 from core.link_fin_voucher l where l.org_id = v_org and l.link_key = 'hr_finance_payroll' and l.source_kind = 'challan'
               and l.source_id = c ->> 'id' and l.part like 'paid:%' and l.part <> v_part) then
    v_rev := fin.link_reverse(p_event, v_org, 'hr_finance_payroll', 'challan', c ->> 'id', (c ->> 'paid_on')::date, 'challan changed in HR');
  end if;
  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', fin._link_acct(v_org, 'hr_finance_payroll', 'challan:' || (c ->> 'kind'),
                         case when c ->> 'kind' = 'tds' then '2120' else '2140' end, upper(c ->> 'kind') || ' dues'),
                       'debit', v_amt - v_extra, 'memo', upper(c ->> 'kind') || ' challan ' || (c ->> 'ref')),
    jsonb_build_object('account_id', case when v_extra > 0 then fin._link_acct(v_org, 'hr_finance_payroll', 'challan:interest',
                         -- 5920 comes with Finance's tax setup; books without it use office and general expenses
                         case when exists (select 1 from fin.account a where a.org_id = v_org and a.code = '5920' and a.active) then '5920' else '5290' end,
                         'Interest and late fee on challans') end,
                       'debit', v_extra, 'memo', 'Interest, late fee and penalty'),
    jsonb_build_object('account_id', fin._link_acct(v_org, 'hr_finance_payroll', 'challan:bank', '1121', 'Challan bank'),
                       'credit', v_amt, 'memo', upper(c ->> 'kind') || ' challan paid'));
  return fin.link_post(p_event, v_org, 'hr_finance_payroll', 'challan', c ->> 'id', v_part, 'challan', v_amt,
    jsonb_build_object('kind', 'journal', 'date', c ->> 'paid_on', 'reference', left(upper(c ->> 'kind') || ' ' || (c ->> 'ref'), 80),
      'narration', left(upper(c ->> 'kind') || ' challan paid' || coalesce(' for ' || to_char((c ->> 'period')::date, 'Mon YYYY'), '') || ' (HR challan ' || (c ->> 'id') || ')', 500),
      'lines', v_lines)) || jsonb_build_object('reversed_first', v_rev);
end $$;

create or replace function fin.link_challan_void(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c jsonb; v_org uuid; v_hr uuid;
begin
  c := hr.link_challan_info((p_event.payload ->> 'challan_id')::bigint);
  if c is null then return jsonb_build_object('skipped', 'challan not found'); end if;
  v_hr := (c ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Challan is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  return fin.link_reverse(p_event, v_org, 'hr_finance_payroll', 'challan', c ->> 'id',
                          coalesce((c ->> 'void_on')::date, (p_event.created_at at time zone 'Asia/Kolkata')::date), 'challan voided in HR');
end $$;

-- mapping keys for the screen: the HR organisations whose postings land in these books
create or replace function fin._link_keys_hr_finance_payroll(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select hr.link_map_keys(coalesce((select array_agg(x) from core.account_orgs(core.account_of_org(p_org), 'hr') x
                                     where core.link_fin_org(core.account_of_org(p_org), 'org:' || x) = p_org), '{}'))
$$;

-- bring in existing runs and challans (Finance head)
create or replace function fin.link_payroll_backfill(p_org uuid, p_from date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_out jsonb := '[]'::jsonb; x uuid; v_acc uuid := core.account_of_org(p_org);
begin
  if not fin._link_manage(p_org) then raise exception 'Only the Finance head can bring in existing records'; end if;
  if p_from is null or p_from < fin.today() - 800 then raise exception 'Choose a start date within the last two years'; end if;
  if not core.link_on(v_acc, 'hr_finance_payroll') then raise exception 'Switch the payroll link on first'; end if;
  for x in select y from core.account_orgs(v_acc, 'hr') y where core.link_fin_org(v_acc, 'org:' || y) = p_org loop
    v_out := v_out || jsonb_build_object('hr', x, 'sent', hr.link_backfill(x, p_from));
  end loop;
  return v_out;
end $$;

revoke all on function fin._link_acct_chain(uuid, text, text[], text, text), fin._link_payroll_acct(uuid, text, text),
  fin.link_payroll_salary(core.link_event), fin.link_payroll_paid(core.link_event), fin.link_payroll_reversed(core.link_event),
  fin.link_challan_paid(core.link_event), fin.link_challan_void(core.link_event), fin._link_keys_hr_finance_payroll(uuid)
  from public, anon, authenticated, service_role;
revoke all on function fin.link_payroll_backfill(uuid, date) from public, anon;
grant execute on function fin.link_payroll_backfill(uuid, date) to authenticated;

select core.link_register_handler('payroll.approved', 'hr_finance_payroll', 'finance', 'fin.link_payroll_salary');
select core.link_register_handler('payroll.paid', 'hr_finance_payroll', 'finance', 'fin.link_payroll_paid');
select core.link_register_handler('payroll.reversed', 'hr_finance_payroll', 'finance', 'fin.link_payroll_reversed');
select core.link_register_handler('hr.challan_paid', 'hr_finance_payroll', 'finance', 'fin.link_challan_paid');
select core.link_register_handler('hr.challan_void', 'hr_finance_payroll', 'finance', 'fin.link_challan_void');

commit;
notify pgrst, 'reload schema';
