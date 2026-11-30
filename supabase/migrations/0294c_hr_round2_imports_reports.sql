-- 0294c (Fable round 2, imports, reports, plans): opening balances staged until a second person (HR Head) approves them, own row refused,
-- every row logged, leave capped, locked once a run of the year is approved; archive and opening tables read only through logged functions;
-- statutory screens logged, deductor email checked, challans locked after the token, plan gating, owner report cuts.
begin;


-- ============================================================ H3 opening balances: stage, then a second person applies
alter table hr.import_job add column if not exists applied_by uuid, add column if not exists applied_at timestamptz, add column if not exists rejected_at timestamptz,
  add column if not exists kind text;
create table if not exists hr.opening_stage (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  job_id        bigint not null references hr.import_job(id) on delete cascade,
  employee_id   bigint not null,
  fy_start      date not null,
  as_of         date not null,
  has_pay       boolean not null default false,
  ytd_gross     numeric(14,2) not null default 0, ytd_pf numeric(14,2) not null default 0, ytd_esi numeric(14,2) not null default 0,
  ytd_pt        numeric(14,2) not null default 0, ytd_tds numeric(14,2) not null default 0,
  prev_employer_income numeric(14,2) not null default 0, prev_employer_tds numeric(14,2) not null default 0,
  leave         jsonb not null default '{}'::jsonb,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (job_id, employee_id),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists opening_stage_org on hr.opening_stage (org_id, job_id);
alter table hr.opening_stage enable row level security;
revoke all on hr.opening_stage from anon, authenticated;
select hr.attach_write_guard('hr.opening_stage');
select hr.attach_audit('hr.opening_stage');
-- earlier figures, archive and opening balances are read only through the functions that log the view
revoke select on hr.opening_balance, hr.legacy_salary, hr.legacy_payslip from authenticated;

CREATE OR REPLACE FUNCTION hr.opening_chunk(p_job bigint, p_as_of date, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j hr.import_job; m date; fy date; r record; lt record; t hr.leave_type; yr int; cur numeric; delta numeric;
  v_in int := 0; v_total int := 0; v_cap numeric; v_msg text; v_locked boolean; v_errs jsonb := '[]'::jsonb; v_pay int := 0; v_lv int := 0; v_accrued boolean := false;
begin
  select * into j from hr.import_job where id = p_job for update;
  if not found or not hr._ob_allowed(j.org_id) then raise exception 'Only HR or payroll can import opening balances'; end if;
  if j.status = 'done' then raise exception 'This import has finished; start a new one'; end if;
  m := hr._ob_asof(p_as_of);
  fy := case when extract(month from m) >= 4 then make_date(extract(year from m)::int, 4, 1) else make_date(extract(year from m)::int - 1, 4, 1) end;
  if j.created_by is not null and j.created_by is distinct from auth.uid() then raise exception 'This import was started by someone else'; end if;
  if j.applied_at is not null or j.rejected_at is not null then raise exception 'This import has already been decided; start a new one'; end if;
  -- 0294: once a payroll run of this tax year is approved the opening figures are fixed
  v_locked := exists (select 1 from hr.payroll_run pr where pr.org_id = j.org_id and pr.status in ('approved', 'paid') and pr.month >= fy and pr.month < (fy + interval '1 year')::date);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send up to 200 rows at a time'; end if;

  for r in select * from hr._ob_parse(j.org_id, m, p_rows) loop
    v_total := v_total + 1;
    if r.err is not null then
      v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', r.err));
      continue;
    end if;
    if hr._is_self(j.org_id, r.employee_id) then
      v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', 'You cannot import your own balances: another person must do your row'));
      continue;
    end if;
    if r.has_pay and v_locked then
      v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', 'A payroll run of this tax year is already approved, so pay and tax figures are fixed'));
      continue;
    end if;
    v_msg := null;
    if r.leave <> '{}'::jsonb then
      for lt in select key::bigint as id, value::numeric as days from jsonb_each_text(r.leave) loop
        select * into t from hr.leave_type where id = lt.id and org_id = j.org_id;
        v_cap := greatest(30, coalesce(t.annual_quota, 0) + coalesce(t.carry_forward_cap, 0));
        if lt.days > v_cap then v_msg := t.name || ': ' || lt.days::float8::text || ' days is more than the limit of ' || v_cap::float8::text; end if;
      end loop;
      if v_msg is not null then
        v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', v_msg));
        continue;
      end if;
    end if;
    -- staged only: nothing reaches the tax declaration, the salary projection or the leave ledger until a second person approves the file
    insert into hr.opening_stage (org_id, job_id, employee_id, fy_start, as_of, has_pay, ytd_gross, ytd_pf, ytd_esi, ytd_pt, ytd_tds, prev_employer_income, prev_employer_tds, leave)
    values (j.org_id, p_job, r.employee_id, fy, m, r.has_pay, coalesce(r.ytd_gross, 0), coalesce(r.ytd_pf, 0), coalesce(r.ytd_esi, 0), coalesce(r.ytd_pt, 0), coalesce(r.ytd_tds, 0),
            coalesce(r.pe_income, 0), coalesce(r.pe_tds, 0), r.leave)
    on conflict (job_id, employee_id) do update set as_of = excluded.as_of, has_pay = excluded.has_pay, ytd_gross = excluded.ytd_gross, ytd_pf = excluded.ytd_pf,
      ytd_esi = excluded.ytd_esi, ytd_pt = excluded.ytd_pt, ytd_tds = excluded.ytd_tds, prev_employer_income = excluded.prev_employer_income,
      prev_employer_tds = excluded.prev_employer_tds, leave = excluded.leave, created_by = auth.uid(), created_at = now();
    if r.has_pay then v_pay := v_pay + 1; end if;
    if r.leave <> '{}'::jsonb then v_lv := v_lv + 1; end if;
    perform hr.log_event(j.org_id, 'change', 'staged', 'opening_row', r.employee_id::text, 'Opening balance row for approval', null,
                         jsonb_build_object('job', p_job, 'pay', r.has_pay, 'leave', r.leave <> '{}'::jsonb));
    v_in := v_in + 1;
  end loop;

  update hr.import_job set imported = imported + v_in, failed = failed + (v_total - v_in),
         errors = (errors || v_errs),
         status = case when imported + v_in + failed + (v_total - v_in) >= total_rows then 'done' else status end,
         finished_at = case when imported + v_in + failed + (v_total - v_in) >= total_rows then now() else finished_at end
   where id = p_job;
  if v_in > 0 then
    perform hr.log_event(j.org_id, 'change', 'imported', 'opening_balance', p_job::text, 'Opening balances from file (waiting for a second person to approve)', null,
                         jsonb_build_object('pay_rows', v_pay, 'leave_rows', v_lv, 'first_month', m));
  end if;
  return jsonb_build_object('imported', v_in, 'failed', v_total - v_in, 'errors', v_errs);
end $function$;


-- a second person (an HR Head who did not start the import and is not in the file) applies the staged figures
create or replace function hr.opening_decide(p_job bigint, p_apply boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  j hr.import_job; x record; lt record; t hr.leave_type; yr int; cur numeric; delta numeric; v_n int := 0; v_accrued boolean := false;
begin
  select * into j from hr.import_job where id = p_job for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(j.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can approve opening balances'; end if;
  if not hr.writable(j.org_id) then raise exception 'This organisation is read-only'; end if;
  if j.applied_at is not null or j.rejected_at is not null then raise exception 'This import has already been decided'; end if;
  if j.created_by is not distinct from auth.uid() then raise exception 'A different HR Head must approve this import: you started it'; end if;
  if exists (select 1 from hr.opening_stage s where s.job_id = j.id and hr._is_self(s.org_id, s.employee_id)) then
    raise exception 'Your own row is in this file: another HR Head must approve it'; end if;
  if not p_apply then
    update hr.import_job set rejected_at = now(), applied_by = auth.uid() where id = j.id;
    delete from hr.opening_stage where job_id = j.id;
    perform hr.log_event(j.org_id, 'change', 'rejected', 'opening_balance', j.id::text, 'Opening balance import rejected');
    return jsonb_build_object('applied', 0);
  end if;
  for x in select * from hr.opening_stage s where s.job_id = j.id order by s.employee_id loop
    if x.has_pay then
      if exists (select 1 from hr.payroll_run pr where pr.org_id = j.org_id and pr.status in ('approved', 'paid') and pr.month >= x.fy_start and pr.month < (x.fy_start + interval '1 year')::date) then
        raise exception 'A payroll run of this tax year is already approved, so the pay and tax figures are fixed'; end if;
      perform set_config('hr.quiet', 'on', true);
      insert into hr.opening_balance (org_id, employee_id, fy_start, as_of, ytd_gross, ytd_pf, ytd_esi, ytd_pt, ytd_tds, prev_employer_income, prev_employer_tds, job_id)
      values (j.org_id, x.employee_id, x.fy_start, x.as_of, x.ytd_gross, x.ytd_pf, x.ytd_esi, x.ytd_pt, x.ytd_tds, x.prev_employer_income, x.prev_employer_tds, j.id)
      on conflict (org_id, employee_id, fy_start) do update set
        as_of = excluded.as_of, ytd_gross = excluded.ytd_gross, ytd_pf = excluded.ytd_pf, ytd_esi = excluded.ytd_esi, ytd_pt = excluded.ytd_pt,
        ytd_tds = excluded.ytd_tds, prev_employer_income = excluded.prev_employer_income, prev_employer_tds = excluded.prev_employer_tds,
        job_id = excluded.job_id, created_by = x.created_by, updated_at = now();
      insert into hr.tax_declaration (org_id, employee_id, fy_start, prev_income, prev_tds)
      values (j.org_id, x.employee_id, x.fy_start, x.ytd_gross + x.prev_employer_income, x.ytd_tds + x.prev_employer_tds)
      on conflict (org_id, employee_id, fy_start) do update set prev_income = excluded.prev_income, prev_tds = excluded.prev_tds, updated_at = now();
      perform set_config('hr.quiet', 'off', true);
    end if;
    if x.leave <> '{}'::jsonb then
      if not v_accrued then perform hr.run_accrual(j.org_id, hr.today()); v_accrued := true; end if;
      for lt in select key::bigint as id, value::numeric as days from jsonb_each_text(x.leave) loop
        select * into t from hr.leave_type where id = lt.id and org_id = j.org_id;
        yr := hr.leave_year(t.cycle_start_month, hr.today());
        if t.accrual = 'yearly' and t.annual_quota > 0 then
          insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
          values (j.org_id, x.employee_id, t.id, yr, t.annual_quota, 'allocation', 'Yearly allocation', auth.uid()) on conflict do nothing;
        end if;
        select coalesce(sum(l.days), 0) into cur from hr.leave_ledger l where l.employee_id = x.employee_id and l.leave_type_id = t.id and l.year = yr;
        delta := lt.days - cur;
        if delta <> 0 then
          insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
          values (j.org_id, x.employee_id, t.id, yr, delta, 'opening', 'Opening balance from the earlier system, as on ' || to_char(hr.today(), 'DD Mon YYYY'), auth.uid());
        end if;
      end loop;
    end if;
    perform hr.log_event(j.org_id, 'change', 'applied', 'opening_row', x.employee_id::text, 'Opening balance row applied', null, jsonb_build_object('job', j.id));
    v_n := v_n + 1;
  end loop;
  update hr.import_job set applied_at = now(), applied_by = auth.uid() where id = j.id;
  delete from hr.opening_stage where job_id = j.id;
  perform hr.log_event(j.org_id, 'change', 'approved', 'opening_balance', j.id::text, 'Opening balances applied', null, jsonb_build_object('rows', v_n));
  return jsonb_build_object('applied', v_n);
end $$;
revoke execute on function hr.opening_decide(bigint, boolean) from public, anon;
grant execute on function hr.opening_decide(bigint, boolean) to authenticated;

-- what the opening screen shows: imports waiting for approval, and what was applied (the pay figures are logged as a view)
create or replace function hr.opening_list(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_pay boolean := coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false);
begin
  if auth.uid() is null or not hr._ob_allowed(p_org) then return jsonb_build_object('pending', '[]'::jsonb, 'saved', '[]'::jsonb, 'head', false); end if;
  if v_pay then perform hr.log_view(p_org, 'opening balances', null, 'Opening balances'); end if;
  return jsonb_build_object(
    'head', coalesce(hr.has_role(p_org, 'hr_head'), false),
    'me', auth.uid(),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'file', j.file_name, 'rows', (select count(*) from hr.opening_stage s where s.job_id = j.id),
                  'mine', j.created_by is not distinct from auth.uid(), 'at', j.created_at) order by j.id desc)
                from hr.import_job j where j.org_id = p_org and j.file_name like 'Opening balances:%' and j.applied_at is null and j.rejected_at is null
                 and exists (select 1 from hr.opening_stage s where s.job_id = j.id)), '[]'::jsonb),
    'saved', case when v_pay then coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'employee_id', b.employee_id, 'as_of', b.as_of, 'ytd_gross', b.ytd_gross, 'ytd_tds', b.ytd_tds,
                  'prev_employer_income', b.prev_employer_income, 'prev_employer_tds', b.prev_employer_tds) order by b.id desc)
                from (select * from hr.opening_balance x where x.org_id = p_org order by x.id desc limit 50) b), '[]'::jsonb) else '[]'::jsonb end);
end $$;
revoke execute on function hr.opening_list(uuid) from public, anon;
grant execute on function hr.opening_list(uuid) to authenticated;


-- H4: id ranges of about p_size people, so a big run is calculated in several short calls (each well inside the 8 second limit)
create or replace function hr.run_ranges(p_run bigint, p_size integer default 250) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r hr.payroll_run; v jsonb; n integer := greatest(coalesce(p_size, 250), 50);
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not hr._pay_manage(r.org_id) then raise exception 'You cannot do this'; end if;
  with q as (select ((row_number() over (order by e.id) - 1) / n) + 1 as rn, e.id from hr.employee e where e.org_id = r.org_id),
       g as (select rn, min(id) as lo from q group by rn),
       z as (select rn, lo, lead(lo) over (order by rn) as nxt from g)
  select coalesce(jsonb_agg(jsonb_build_array(case when rn = 1 then null else lo end, case when nxt is null then null else nxt - 1 end) order by rn), '[]'::jsonb) into v from z;
  return v;
end $$;
revoke execute on function hr.run_ranges(bigint, integer) from public, anon;
grant execute on function hr.run_ranges(bigint, integer) to authenticated;


drop trigger if exists demo_guard on hr.settings;
create trigger demo_guard before insert or update or delete on hr.settings for each row execute function hr.demo_guard();

CREATE OR REPLACE FUNCTION hr.module_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_mod text := tg_argv[0];
begin
  if hr.is_platform_owner() or hr.module_on(new.org_id, v_mod) then return new; end if;
  raise exception '% is part of %. Ask the account owner to change the plan.',
    case v_mod when 'recruitment' then 'Recruitment' when 'payroll' then 'Payroll' when 'statutory' then 'Statutory filing' else 'Appraisal' end,
    case when v_mod in ('payroll', 'statutory') then 'the HR + Payroll plan or higher' else 'the HR + Payroll + Hiring and appraisal plan' end using errcode = 'P0001';
end $function$;


drop trigger if exists module_gate on hr.payroll_run;
create trigger module_gate before insert on hr.payroll_run for each row execute function hr.module_gate('payroll');
drop trigger if exists module_gate on hr.challan;
create trigger module_gate before insert on hr.challan for each row execute function hr.module_gate('statutory');
revoke execute on function hr.module_gate() from public, anon, authenticated;


create table if not exists hr.report_cut_use (
  org_id uuid not null references core.organisation(id) on delete cascade,
  user_id uuid not null,
  month date not null,
  dim text not null,
  at timestamptz not null default now(),
  primary key (org_id, user_id, month)
);
alter table hr.report_cut_use enable row level security;
revoke all on hr.report_cut_use from anon, authenticated;

CREATE OR REPLACE FUNCTION hr._rpt_payroll_cost(p_org uuid, a jsonb, p_cap integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_to date := coalesce((a ->> 'to_month')::date, date_trunc('month', hr.today()::timestamp)::date);
  v_from date := coalesce((a ->> 'from_month')::date, (date_trunc('month', coalesce((a ->> 'to_month')::date, hr.today())::timestamp) - interval '5 months')::date);
  v_by text := coalesce(a ->> 'group_by', 'none');
  v_full boolean := coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false);
  v_rows jsonb; v_note text;
begin
  if v_by not in ('none', 'department', 'location', 'category', 'type') then raise exception 'Choose how to group the cost'; end if;
  if v_to < v_from then raise exception 'The first month is after the last month'; end if;
  if (extract(year from v_to) * 12 + extract(month from v_to)) - (extract(year from v_from) * 12 + extract(month from v_from)) > 35 then raise exception 'Choose at most 36 months'; end if;
  -- 0294 (M6): the owner and accounts see pay cut one way for a given month; a second cut (department, then location) could be subtracted to find one person
  if not v_full and v_by <> 'none' then
    if exists (select 1 from hr.report_cut_use u where u.org_id = p_org and u.user_id = auth.uid() and u.month between v_from and v_to and u.dim <> v_by) then
      raise exception 'For privacy, payroll cost by a different grouping is not shown for months you have already seen grouped by %.', (select u.dim from hr.report_cut_use u where u.org_id = p_org and u.user_id = auth.uid() and u.month between v_from and v_to and u.dim <> v_by limit 1);
    end if;
    insert into hr.report_cut_use (org_id, user_id, month, dim)
    select p_org, auth.uid(), g::date, v_by from generate_series(v_from::timestamp, v_to::timestamp, interval '1 month') g on conflict do nothing;
  end if;
  v_note := 'Approved and paid runs only; reversed runs are left out. Employer cost is the employer''s statutory share on top of gross pay.'
    || case when v_full then '' else ' Any group of fewer than three people in a month is folded into the smallest larger group that month, and a month with fewer than three people is left out altogether, so no one''s pay can be worked out.' end;
  with s as (
    select p.month, p.employee_id,
           case v_by when 'department' then coalesce(p.snapshot ->> 'department', 'No department')
                     when 'location' then coalesce(p.snapshot ->> 'location', 'No location')
                     when 'category' then coalesce(initcap(replace(p.snapshot ->> 'category', '_', ' ')), 'Not set')
                     when 'type' then coalesce(initcap(replace(p.snapshot ->> 'employment_type', '_', ' ')), 'Not set')
                     else 'All employees' end as g,
           p.gross_pay as gp, p.total_deduction as td, p.net_pay as np, p.employer_cost_amount as ec
    from hr.payslip p join hr.payroll_run r on r.id = p.run_id
    where p.org_id = p_org and r.status in ('approved', 'paid') and p.month between v_from and v_to),
  monthly as (select month, g, count(distinct employee_id) as c, sum(gp) as gp, sum(td) as td, sum(np) as np, sum(ec) as ec from s group by month, g),
  -- everyone who may see every group
  fullrows as (select month, g, c, gp, td, np, ec from monthly where v_full),
  -- the owner and accounts: cells under three people are folded inside their own month, never across months
  mvis as (select * from monthly where not v_full and c >= 3),
  mrem as (select month, sum(c) as c, sum(gp) as gp, sum(td) as td, sum(np) as np, sum(ec) as ec from monthly where not v_full and c < 3 group by month),
  msmall as (select distinct on (month) month, g from mvis order by month, c, g),
  nfrows as (
    select v.month, case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then v.g || ' and smaller groups' else v.g end as g,
           v.c + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.c else 0 end as c,
           v.gp + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.gp else 0 end as gp,
           v.td + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.td else 0 end as td,
           v.np + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.np else 0 end as np,
           v.ec + case when m.g is not null and coalesce(r.c, 0) between 1 and 2 then r.ec else 0 end as ec
    from mvis v left join mrem r on r.month = v.month left join msmall m on m.month = v.month and m.g = v.g
    union all
    select r.month, 'Other (smaller groups)', r.c, r.gp, r.td, r.np, r.ec from mrem r where r.c >= 3),
  shown as (select * from fullrows union all select * from nfrows),
  months as (select distinct month from shown),
  tot as (select (select count(distinct s.employee_id) from s where s.month in (select month from months)) as c,
                 coalesce(sum(gp), 0) as gp, coalesce(sum(td), 0) as td, coalesce(sum(np), 0) as np, coalesce(sum(ec), 0) as ec from shown),
  o as (
    select to_char(month, 'Mon YYYY') as period, g, c, gp, td, np, ec, 0 as o1, month::text as o2, g as o3 from shown
    union all
    select 'Total', 'All employees', tot.c, tot.gp, tot.td, tot.np, tot.ec, 1, '', '' from tot where tot.c > 0)
  select coalesce(jsonb_agg(jsonb_build_array(period, g, c, gp, td, np, ec) order by o1, o2, o3), '[]'::jsonb) into v_rows from o;
  return jsonb_build_object('columns', hr._cols('Period', 'Group', 'People:int', 'Gross pay:money', 'Deductions:money', 'Net pay:money', 'Employer cost:money'), 'rows', v_rows, 'note', v_note);
end $function$;

CREATE OR REPLACE FUNCTION hr._rpt_statutory(p_org uuid, a jsonb, p_cap integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_to date := coalesce((a ->> 'to_month')::date, date_trunc('month', hr.today()::timestamp)::date);
  v_from date := coalesce((a ->> 'from_month')::date, (date_trunc('month', coalesce((a ->> 'to_month')::date, hr.today())::timestamp) - interval '5 months')::date);
  v_rows jsonb; v_full boolean := coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false);
begin
  if v_to < v_from then raise exception 'The first month is after the last month'; end if;
  if (extract(year from v_to) * 12 + extract(month from v_to)) - (extract(year from v_from) * 12 + extract(month from v_from)) > 35 then raise exception 'Choose at most 36 months'; end if;
  with s as (
    select l.month, count(*) as c, sum(l.gross) as gross, sum(l.pf_ee) as pf_ee, sum(l.vpf) as vpf, sum(l.epf_er) as epf_er, sum(l.eps_er) as eps_er,
           sum(l.edli_er) as edli, sum(l.pf_admin) as adm, sum(l.esi_ee) as esi_ee, sum(l.esi_er) as esi_er, sum(l.pt) as pt, sum(l.lwf_ee) as lwf_ee, sum(l.lwf_er) as lwf_er, sum(l.tds) as tds
    from hr.stat_ledger l where l.org_id = p_org and l.month between v_from and v_to group by l.month having v_full or count(*) >= 3),
  rws as (
    select jsonb_build_array(to_char(month, 'Mon YYYY'), c, gross, pf_ee, vpf, epf_er, eps_er, edli, adm, esi_ee, esi_er, pt, lwf_ee, lwf_er, tds) as r, 0 as o, month::text as k from s
    union all
    select jsonb_build_array('Total', null, sum(gross), sum(pf_ee), sum(vpf), sum(epf_er), sum(eps_er), sum(edli), sum(adm), sum(esi_ee), sum(esi_er), sum(pt), sum(lwf_ee), sum(lwf_er), sum(tds)), 1, ''
      from s having count(*) > 0)
  select coalesce(jsonb_agg(r order by o, k), '[]'::jsonb) into v_rows from rws;
  return jsonb_build_object('columns', hr._cols('Month', 'People:int', 'Gross pay:money', 'Employee PF:money', 'Voluntary PF:money', 'Employer EPF:money', 'Employer EPS:money', 'EDLI:money', 'PF admin charges:money',
                                                'Employee ESI:money', 'Employer ESI:money', 'Professional tax:money', 'LWF employee:money', 'LWF employer:money', 'Tax deducted:money'), 'rows', v_rows,
                            'note', 'From the statutory ledger, which is posted when a payroll run is approved and cleared if the run is reversed.' || case when v_full then '' else ' A month with fewer than three people is left out, so no one''s pay can be worked out.' end);
end $function$;

CREATE OR REPLACE FUNCTION hr._rpt_leave_usage(p_org uuid, a jsonb, p_cap integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_year integer := coalesce((a ->> 'year')::int, extract(year from hr.today())::int); v_rows jsonb;
begin
  select coalesce(jsonb_agg(r order by ord), '[]'::jsonb) into v_rows from (
    select r, ord from (
      select jsonb_build_array(e.code, e.full_name, coalesce(d.name, ''), t.name, x.credited, x.used, x.remaining) as r,
             row_number() over (order by e.full_name, e.id, t.name) as ord
      from (select l.employee_id, l.leave_type_id,
                   coalesce(sum(l.days) filter (where l.kind in ('allocation', 'accrual', 'carry_forward', 'comp_off', 'opening') or (l.kind = 'adjustment' and l.days > 0)), 0) as credited,
                   coalesce(-sum(l.days) filter (where l.kind in ('leave', 'reversal')), 0) as used,
                   coalesce(sum(l.days), 0) as remaining
            from hr.leave_ledger l
            where l.org_id = p_org and l.year = v_year and (a ->> 'leave_type' is null or l.leave_type_id = (a ->> 'leave_type')::bigint)
            group by l.employee_id, l.leave_type_id) x
      join hr._rpt_emp(p_org, a) e on e.id = x.employee_id
      join hr.leave_type t on t.id = x.leave_type_id
      left join hr.department d on d.id = e.department_id) q
    where ord <= p_cap + 1) w;
  return jsonb_build_object('columns', hr._cols('Code', 'Name', 'Department', 'Leave type', 'Credited:num', 'Used:num', 'Balance:num'), 'rows', v_rows,
                            'note', 'Figures are for leave cycles recorded under the year ' || v_year || '.');
end $function$;

CREATE OR REPLACE FUNCTION hr._rpt_attendance_trend(p_org uuid, a jsonb, p_cap integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_n integer := least(greatest(coalesce((a ->> 'months')::int, 6), 1), 12); v_rows jsonb; v_big boolean := (select count(*) from hr.employee where org_id = p_org) > 1000;
begin
  -- each month is a full attendance summary (about a second for 2,000 people): a big organisation sees at most six months, so the report stays inside the 8 second limit
  if v_big then v_n := least(v_n, 6); end if;
  if false then null; end if;
  with m as (select d::date as m1 from generate_series(date_trunc('month', hr.today()::timestamp) - make_interval(months => v_n - 1), date_trunc('month', hr.today()::timestamp), interval '1 month') d),
  e as (select x.id from hr._rpt_emp(p_org, a) x),
  s as (select m.m1, count(*) as emps, sum(c.working_days) as wd, sum(c.present_days) as pr, sum(c.absent_days) as ab, sum(c.lwp_days) as lw, sum(c.late_days) as lt
        from m cross join lateral hr.attendance_summary_core(p_org, m.m1) c join e on e.id = c.employee_id group by m.m1)
  select coalesce(jsonb_agg(jsonb_build_array(to_char(m1, 'Mon YYYY'), emps, wd, pr, ab, lw, lt, round(100.0 * ab / nullif(wd, 0), 1), round(100.0 * lt / nullif(wd, 0), 1)) order by m1), '[]'::jsonb)
    into v_rows from s;
  return jsonb_build_object('columns', hr._cols('Month', 'People:int', 'Working days:num', 'Present:num', 'Unexplained absence:num', 'Loss of pay:num', 'Late days:int', 'Absent %:pct', 'Late %:pct'),
                            'rows', v_rows, 'note', 'Absent % and late % are against working days.' || case when v_big then ' Organisations of more than 1,000 people see up to six months.' else '' end);
end $function$;

CREATE OR REPLACE FUNCTION hr.tds_quarter(p_org uuid, p_fy date, p_quarter integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare q1 date;
begin
  if not hr._challan_ok(p_org) then raise exception 'You cannot open challans'; end if;
  if p_quarter not between 1 and 4 then raise exception 'Quarter must be 1 to 4'; end if;
  perform hr.log_view(p_org, 'TDS quarter', p_fy::text || ' Q' || p_quarter, 'TDS quarter ' || p_quarter);
  q1 := (p_fy + make_interval(months => (p_quarter - 1) * 3))::date;
  return jsonb_build_object(
    'months', (select jsonb_agg(jsonb_build_object('month', m.mm, 'deducted', coalesce(l.t, 0), 'people', coalesce(l.n, 0),
                  'allocated', coalesce(a.t, 0), 'people_open', coalesce(o.n, 0)) order by m.mm)
               from (select (q1 + make_interval(months => g))::date as mm from generate_series(0, 2) g) m
               left join (select month, sum(tds) t, count(*) filter (where tds > 0) n from hr.stat_ledger where org_id = p_org and month >= q1 and month < (q1 + interval '3 months')::date group by month) l on l.month = m.mm
               left join (select month, sum(amount) t from hr.challan_alloc where org_id = p_org and month >= q1 and month < (q1 + interval '3 months')::date group by month) a on a.month = m.mm
               left join (select s.month, count(*) n from hr.stat_ledger s
                          where s.org_id = p_org and s.month >= q1 and s.month < (q1 + interval '3 months')::date and s.tds >
                                coalesce((select sum(x.amount) from hr.challan_alloc x where x.org_id = s.org_id and x.employee_id = s.employee_id and x.month = s.month), 0)
                          group by s.month) o on o.month = m.mm),
    'challans', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'bsr_code', c.bsr_code, 'serial_no', c.serial_no, 'paid_on', c.paid_on, 'tax_amt', c.tax_amt,
                  'amount', c.amount, 'allocated', coalesce((select sum(a.amount) from hr.challan_alloc a where a.challan_id = c.id), 0), 'has_receipt', c.receipt_key is not null) order by c.paid_on, c.id)
               from hr.challan c where c.org_id = p_org and c.kind = 'tds' and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter), '[]'::jsonb),
    'filings', coalesce((select jsonb_agg(jsonb_build_object('quarter', f.quarter, 'token_no', f.token_no, 'filed_on', f.filed_on) order by f.quarter)
               from hr.tds_filing f where f.org_id = p_org and f.fy_start = p_fy), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION hr.form130_part_a(p_org uuid, p_employee bigint, p_fy date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (hr._challan_ok(p_org) or hr.can_see_pay(p_org, p_employee)) or not exists (select 1 from hr.employee where org_id = p_org and id = p_employee) then
    raise exception 'You cannot open this certificate';
  end if;
  perform hr.log_view(p_org, 'Form 16 part A', p_employee::text, 'Tax certificate (part A) for the year from ' || p_fy::text);
  return jsonb_build_object('fy_start', p_fy, 'quarters', (
    select jsonb_agg(jsonb_build_object(
      'quarter', q.n,
      'tax_deducted', coalesce((select sum(l.tds) from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee
                                and l.month >= q.q1 and l.month < (q.q1 + interval '3 months')::date), 0),
      'tax_on_challans', coalesce((select sum(a.amount) from hr.challan_alloc a where a.org_id = p_org and a.employee_id = p_employee
                                   and a.month >= q.q1 and a.month < (q.q1 + interval '3 months')::date), 0),
      'deposits', coalesce((select jsonb_agg(jsonb_build_object('bsr_code', d.bsr_code, 'serial_no', d.serial_no, 'paid_on', d.paid_on, 'amount', d.amt,
                                 'minor_head', d.minor_head, 'months', d.months) order by d.paid_on, d.cid)
                  from (select c.id as cid, c.bsr_code, c.serial_no, c.paid_on, c.minor_head, sum(a.amount) as amt, jsonb_agg(distinct a.month) as months
                        from hr.challan_alloc a join hr.challan c on c.org_id = a.org_id and c.id = a.challan_id
                        where a.org_id = p_org and a.employee_id = p_employee and a.month >= q.q1 and a.month < (q.q1 + interval '3 months')::date and c.void_at is null
                        group by c.id, c.bsr_code, c.serial_no, c.paid_on, c.minor_head) d), '[]'::jsonb))
      order by q.n)
    from (select g as n, (p_fy + make_interval(months => (g - 1) * 3))::date as q1 from generate_series(1, 4) g) q));
end $function$;

CREATE OR REPLACE FUNCTION hr.save_tds_deductor(p_org uuid, p_data jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k text; v jsonb := '{}'::jsonb; keys text[] := array['deductor_type','addr1','addr2','addr3','addr4','addr5','state','pincode','email','phone',
  'resp_name','resp_designation','resp_pan','resp_addr1','resp_addr2','resp_state','resp_pincode','resp_email','resp_phone','gstin'];
begin
  if not hr._stat_write_ok(p_org) then raise exception 'You cannot change these details'; end if;
  foreach k in array keys loop
    if p_data ? k then v := v || jsonb_build_object(k, nullif(btrim(p_data ->> k), '')); end if;
  end loop;
  foreach k in array keys loop
    if v ->> k ~ '[\x01-\x1f\x7f^|]' then raise exception 'Details for the TDS file cannot contain line breaks or the characters ^ and |'; end if;
  end loop;
  if v ->> 'email' is not null and v ->> 'email' !~* '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then raise exception 'Check the deductor email address'; end if;
  if v ->> 'resp_email' is not null and v ->> 'resp_email' !~* '^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$' then raise exception 'Check the responsible person''s email address'; end if;
  if v ->> 'state' is not null and not ((v ->> 'state') = any (hr.states())) then raise exception 'Choose the deductor state from the list'; end if;
  if v ->> 'resp_state' is not null and not ((v ->> 'resp_state') = any (hr.states())) then raise exception 'Choose the responsible person''s state from the list'; end if;
  if v ? 'resp_pan' and v ->> 'resp_pan' is not null then v := v || jsonb_build_object('resp_pan', upper(v ->> 'resp_pan')); end if;
  if v ? 'gstin' and v ->> 'gstin' is not null then v := v || jsonb_build_object('gstin', upper(v ->> 'gstin')); end if;
  insert into hr.tds_deductor (org_id) values (p_org) on conflict do nothing;
  update hr.tds_deductor d set
    deductor_type = case when v ? 'deductor_type' then v ->> 'deductor_type' else d.deductor_type end,
    addr1 = case when v ? 'addr1' then v ->> 'addr1' else d.addr1 end, addr2 = case when v ? 'addr2' then v ->> 'addr2' else d.addr2 end,
    addr3 = case when v ? 'addr3' then v ->> 'addr3' else d.addr3 end, addr4 = case when v ? 'addr4' then v ->> 'addr4' else d.addr4 end,
    addr5 = case when v ? 'addr5' then v ->> 'addr5' else d.addr5 end, state = case when v ? 'state' then v ->> 'state' else d.state end,
    pincode = case when v ? 'pincode' then v ->> 'pincode' else d.pincode end, email = case when v ? 'email' then v ->> 'email' else d.email end,
    phone = case when v ? 'phone' then v ->> 'phone' else d.phone end,
    resp_name = case when v ? 'resp_name' then v ->> 'resp_name' else d.resp_name end,
    resp_designation = case when v ? 'resp_designation' then v ->> 'resp_designation' else d.resp_designation end,
    resp_pan = case when v ? 'resp_pan' then v ->> 'resp_pan' else d.resp_pan end,
    resp_addr1 = case when v ? 'resp_addr1' then v ->> 'resp_addr1' else d.resp_addr1 end,
    resp_addr2 = case when v ? 'resp_addr2' then v ->> 'resp_addr2' else d.resp_addr2 end,
    resp_state = case when v ? 'resp_state' then v ->> 'resp_state' else d.resp_state end,
    resp_pincode = case when v ? 'resp_pincode' then v ->> 'resp_pincode' else d.resp_pincode end,
    resp_email = case when v ? 'resp_email' then v ->> 'resp_email' else d.resp_email end,
    resp_phone = case when v ? 'resp_phone' then v ->> 'resp_phone' else d.resp_phone end,
    gstin = case when v ? 'gstin' then v ->> 'gstin' else d.gstin end,
    updated_at = now()
  where d.org_id = p_org;
end $function$;

CREATE OR REPLACE FUNCTION hr.set_challan_alloc(p_challan bigint, p_employee bigint, p_month date, p_amount numeric, p_deducted_on date DEFAULT NULL::date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c hr.challan; m1 date := date_trunc('month', p_month)::date; q1 date; v_led numeric; v_other numeric; v_mine numeric; v_ded date;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.kind <> 'tds' then raise exception 'Only a TDS challan is allocated to people'; end if;
  if c.void_at is not null then raise exception 'A cancelled challan cannot be changed'; end if;
  if exists (select 1 from hr.tds_filing f where f.org_id = c.org_id and f.fy_start = c.fy_start and f.quarter = c.quarter) then
    raise exception 'The return for this quarter is filed (its token number is recorded). Clear the token first if it has to be corrected.'; end if;
  if coalesce(p_amount, 0) <= 0 then
    delete from hr.challan_alloc where challan_id = p_challan and employee_id = p_employee and month = m1;
    return;
  end if;
  if p_amount <> round(p_amount, 2) then raise exception 'Amounts are in rupees and paise'; end if;
  q1 := (c.fy_start + make_interval(months => (c.quarter - 1) * 3))::date;
  if m1 < q1 or m1 >= (q1 + interval '3 months')::date then raise exception 'That month is outside the quarter this challan belongs to'; end if;
  select tds into v_led from hr.stat_ledger where org_id = c.org_id and employee_id = p_employee and month = m1;
  if v_led is null or v_led <= 0 then raise exception 'No tax was deducted for this person in that month'; end if;
  select coalesce(sum(amount), 0) into v_other from hr.challan_alloc where org_id = c.org_id and employee_id = p_employee and month = m1 and challan_id <> p_challan;
  if v_other + p_amount > v_led then raise exception 'More than the tax deducted: % was deducted, % is already on other challans', v_led, v_other; end if;
  select coalesce(sum(amount), 0) into v_mine from hr.challan_alloc where challan_id = p_challan and not (employee_id = p_employee and month = m1);
  if v_mine + p_amount > c.tax_amt then raise exception 'More than the tax on this challan (%)', c.tax_amt; end if;
  v_ded := coalesce(p_deducted_on, (m1 + interval '1 month' - interval '1 day')::date);
  if v_ded < q1 or v_ded >= (q1 + interval '3 months')::date then raise exception 'The date of deduction must fall in the quarter'; end if;
  insert into hr.challan_alloc (org_id, challan_id, employee_id, month, amount, deducted_on)
  values (c.org_id, p_challan, p_employee, m1, p_amount, v_ded)
  on conflict (challan_id, employee_id, month) do update set amount = excluded.amount, deducted_on = excluded.deducted_on;
end $function$;

CREATE OR REPLACE FUNCTION hr.allocate_challan_month(p_challan bigint, p_month date, p_employees bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c hr.challan; m1 date := date_trunc('month', p_month)::date; q1 date; v_cap numeric; v_need numeric; v_n int; v_ded date;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.kind <> 'tds' then raise exception 'Only a TDS challan is allocated to people'; end if;
  if c.void_at is not null then raise exception 'A cancelled challan cannot be changed'; end if;
  if exists (select 1 from hr.tds_filing f where f.org_id = c.org_id and f.fy_start = c.fy_start and f.quarter = c.quarter) then
    raise exception 'The return for this quarter is filed (its token number is recorded). Clear the token first if it has to be corrected.'; end if;
  q1 := (c.fy_start + make_interval(months => (c.quarter - 1) * 3))::date;
  if m1 < q1 or m1 >= (q1 + interval '3 months')::date then raise exception 'That month is outside the quarter this challan belongs to'; end if;
  v_ded := (m1 + interval '1 month' - interval '1 day')::date;
  select c.tax_amt - coalesce(sum(amount), 0) into v_cap from hr.challan_alloc where challan_id = p_challan;
  create temp table if not exists _alloc_need (employee_id bigint, need numeric) on commit drop;
  delete from _alloc_need;
  insert into _alloc_need
    select l.employee_id, l.tds - coalesce((select sum(a.amount) from hr.challan_alloc a where a.org_id = l.org_id and a.employee_id = l.employee_id and a.month = l.month), 0)
    from hr.stat_ledger l
    where l.org_id = c.org_id and l.month = m1 and l.tds > 0 and (p_employees is null or l.employee_id = any (p_employees));
  delete from _alloc_need where need <= 0;
  select coalesce(sum(need), 0), count(*) into v_need, v_n from _alloc_need;
  if v_n = 0 then return jsonb_build_object('people', 0, 'amount', 0); end if;
  if v_need > v_cap then
    raise exception 'This challan has room for % but % of tax for that month is not yet on a challan. Raise the challan amount, or choose people one by one.', v_cap, v_need;
  end if;
  insert into hr.challan_alloc (org_id, challan_id, employee_id, month, amount, deducted_on)
    select c.org_id, p_challan, n.employee_id, m1, n.need, v_ded from _alloc_need n
  on conflict (challan_id, employee_id, month) do update set amount = hr.challan_alloc.amount + excluded.amount;
  return jsonb_build_object('people', v_n, 'amount', v_need);
end $function$;

CREATE OR REPLACE FUNCTION hr.void_challan(p_challan bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c hr.challan;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.void_at is not null then return; end if;
  if c.kind = 'tds' and exists (select 1 from hr.tds_filing f where f.org_id = c.org_id and f.fy_start = c.fy_start and f.quarter = c.quarter) then
    if not coalesce(hr.has_role(c.org_id, 'hr_head'), false) then raise exception 'The return for this quarter is filed: only the HR Head can cancel this challan'; end if;
    perform hr.log_event(c.org_id, 'change', 'voided_after_filing', 'challan', c.id::text, 'Cancelled after the return of the quarter was filed: ' || left(coalesce(btrim(p_reason), ''), 200));
  end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Say why the challan is cancelled'; end if;
  delete from hr.challan_alloc where challan_id = p_challan;
  update hr.challan set void_at = now(), void_by = auth.uid(), void_reason = left(btrim(p_reason), 300), updated_at = now() where id = p_challan;
end $function$;

CREATE OR REPLACE FUNCTION hr.challan_get(p_challan bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c hr.challan; v_due numeric; v_paid numeric; v_warn text;
begin
  select * into c from hr.challan where id = p_challan;
  if not found or not hr._challan_ok(c.org_id) then return null; end if;
  if c.kind in ('pf', 'esi', 'pt', 'lwf') and c.period is not null then
    select case c.kind when 'pf' then coalesce(sum(l.pf_ee + l.vpf + l.epf_er + l.eps_er + l.edli_er + l.pf_admin), 0)
                       when 'esi' then coalesce(sum(l.esi_ee + l.esi_er), 0)
                       when 'pt' then coalesce(sum(l.pt), 0) else coalesce(sum(l.lwf_ee + l.lwf_er), 0) end
      into v_due from hr.stat_ledger l where l.org_id = c.org_id and l.month = date_trunc('month', c.period)::date and (c.kind not in ('pt', 'lwf') or l.state is not distinct from c.state);
    select coalesce(sum(x.amount), 0) into v_paid from hr.challan x where x.org_id = c.org_id and x.kind = c.kind and x.void_at is null
       and date_trunc('month', x.period) = date_trunc('month', c.period) and (c.kind not in ('pt', 'lwf') or x.state is not distinct from c.state);
    if abs(v_paid - v_due) >= 1 then
      v_warn := 'Payments recorded for this month add up to Rs ' || v_paid || ', but the payroll ledger says Rs ' || v_due || ' is due. Check the amount or the month.';
    end if;
  end if;
  return to_jsonb(c) - 'receipt_key' - 'created_by' - 'void_by' || jsonb_build_object(
    'warning', v_warn, 'ledger_due', v_due, 'has_receipt', c.receipt_key is not null,
    'allocated', (select coalesce(sum(a.amount), 0) from hr.challan_alloc a where a.challan_id = c.id),
    'allocations', coalesce((select jsonb_agg(jsonb_build_object('employee_id', a.employee_id, 'code', e.code, 'name', e.full_name, 'month', a.month,
        'amount', a.amount, 'deducted_on', a.deducted_on, 'tax_deducted', l.tds) order by a.month, e.code)
      from hr.challan_alloc a join hr.employee e on e.org_id = a.org_id and e.id = a.employee_id
      left join hr.stat_ledger l on l.org_id = a.org_id and l.employee_id = a.employee_id and l.month = a.month
      where a.challan_id = c.id), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION hr._age_band(p_employee bigint, p_fy date)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select case when e.date_of_birth is null then 'all'
                               when e.date_of_birth + interval '80 years' <= (p_fy + interval '1 year') then 'super'
                               when e.date_of_birth + interval '60 years' <= (p_fy + interval '1 year') then 'senior'
                               else 'all' end
                     from hr.employee e where e.id = p_employee), 'all')
$function$;

commit;
