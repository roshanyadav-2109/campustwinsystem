-- 0900 Campus filter where it was still missing (owner, 9 Dec). Builds on 0891-0893 (campus-limited roles).
--
-- A person whose role is limited to some campuses of a central organisation now gets their campuses' figures here too:
--   Desk:    team counts on Queues (teams of other campuses are left out; tickets counted only for their campuses, plus tickets
--            assigned to them or made by them, the same rule as the ticket row rule), the unrouted confidential cases list and the
--            hidden / unrouted counts on Cases.
--   HR:      payroll run totals by department and place (hr.run_totals), and the run totals on the Payroll list and run page
--            (hr.run_campus_totals: null for everyone with no limit, who keep reading the run's own totals; for a limited person
--            the totals of their campuses' payslips per run; for people who see totals only, fewer than 3 people shows no money).
--   Finance: fee ageing, fee by head, fee collection and the cashier day summary used to refuse a limited person ("This report
--            covers every campus"); they now show only the payers of that person's campuses. The public names stay wrappers
--            (0892): no limit = the whole-organisation body (fin._<fn>_all), limited = fin._<fn>_campus(..., the campuses).
-- Unlimited people (everyone today): one campus_limit call per query, same results as before.
-- Self-tests: scripts/test-0900.sql (behaviour), scripts/test-0899.sql (every wrapped function still calls the campus filter).
begin;

-- ================================================================ Desk
-- Runs as the caller (row rules apply as before); the campus rule is also written out so it holds on its own.
create or replace function desk.team_counts(p_org uuid)
returns table (team_id bigint, name text, open_count bigint, unassigned bigint, overdue bigint, replied bigint)
language sql stable set search_path = '' as $$
  select u.id, u.name,
    count(t.id) filter (where t.id is not null),
    count(t.id) filter (where t.assignee_id is null),
    count(t.id) filter (where (t.first_response_at is null and t.respond_by < now()) or t.resolve_by < now()),
    count(t.id) filter (where t.needs_attention)
  from (select desk.campus_limit(p_org) a) lim
  cross join desk.team_unit u
  left join desk.ticket t on t.org_id = u.org_id and t.team_id = u.id and t.status not in ('resolved', 'closed') and t.merged_into is null
        and (lim.a is null or t.campus_id = any (lim.a) or t.assignee_id = auth.uid() or t.created_by = auth.uid())
  where u.org_id = p_org and u.active and (lim.a is null or u.campus_id is null or u.campus_id = any (lim.a))
  group by u.id, u.name order by u.name
$$;

create or replace function desk.unrouted_cases(p_org uuid)
returns table (id bigint, ref text, number integer, created_at timestamp with time zone)
language sql stable security definer set search_path = '' as $$
  select t.id, t.ref, t.number, t.created_at
    from desk.ticket t cross join (select desk.campus_limit(p_org) a) lim
   where t.org_id = p_org and t.confidential and t.committee_id is null and t.status <> 'closed' and desk.role(p_org) = 'admin'
     and (lim.a is null or t.campus_id = any (lim.a) or t.assignee_id = auth.uid() or t.created_by = auth.uid())
   order by t.created_at
$$;

create or replace function desk.hidden_case_counts(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with lim as (select desk.campus_limit(p_org) a)
  select case when desk.role(p_org) is null then null else jsonb_build_object(
    'hidden', (select count(*) from desk.ticket t, lim where t.org_id = p_org and t.confidential and t.status <> 'closed'
                 and not desk.can_see_ticket(t.org_id, t.confidential, t.team_id, t.assignee_id, t.id)
                 and (lim.a is null or t.campus_id = any (lim.a) or t.assignee_id = auth.uid() or t.created_by = auth.uid())),
    'unrouted', (select count(*) from desk.ticket t, lim where t.org_id = p_org and t.confidential and t.committee_id is null and t.status <> 'closed'
                 and (lim.a is null or t.campus_id = any (lim.a) or t.assignee_id = auth.uid() or t.created_by = auth.uid()))) end
$$;

-- ================================================================ HR: payroll run totals
create or replace function hr.run_totals(p_run bigint)
returns table (dimension text, name text, employees bigint, gross numeric, deduction numeric, net numeric, employer_cost numeric)
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_manage boolean; v_dim text; v_lim bigint[]; v_ids bigint[];
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null then raise exception 'You cannot open this run'; end if;
  v_manage := hr._pay_manage(r.org_id);
  if not (v_manage or (r.status in ('approved', 'paid') and (hr.has_role(r.org_id, 'accounts') or hr.has_role(r.org_id, 'owner')))) then
    raise exception 'You cannot open this run';
  end if;
  -- 0900: a person limited to some campuses gets the totals of their campuses' employees only
  v_lim := hr.campus_limit(r.org_id);
  if v_lim is not null then v_ids := hr._limit_emp_ids(r.org_id); end if;
  perform hr.log_view(r.org_id, 'payroll_totals', p_run::text, to_char(r.month, 'Mon YYYY'));
  if v_manage then
    return query
    select 'department'::text, coalesce(s.snapshot ->> 'department', 'No department'), count(*), sum(s.gross_pay), sum(s.total_deduction), sum(s.net_pay), sum(s.employer_cost_amount)
      from hr.payslip s where s.run_id = p_run and (v_lim is null or s.employee_id = any (v_ids)) group by 2
    union all
    select 'location'::text, coalesce(s.snapshot ->> 'location', 'No location'), count(*), sum(s.gross_pay), sum(s.total_deduction), sum(s.net_pay), sum(s.employer_cost_amount)
      from hr.payslip s where s.run_id = p_run and (v_lim is null or s.employee_id = any (v_ids)) group by 2
    union all
    select 'total'::text, 'All employees', count(*), sum(s.gross_pay), sum(s.total_deduction), sum(s.net_pay), sum(s.employer_cost_amount)
      from hr.payslip s where s.run_id = p_run and (v_lim is null or s.employee_id = any (v_ids))
    order by 1, 2;
    return;
  end if;
  drop table if exists pg_temp._rt;
  create temp table _rt (dimension text, name text, employees bigint, gross numeric, deduction numeric, net numeric, employer_cost numeric) on commit drop;
  foreach v_dim in array array['department', 'location'] loop
    with g as (
      select coalesce(case v_dim when 'department' then s.snapshot ->> 'department' else s.snapshot ->> 'location' end,
                      case v_dim when 'department' then 'No department' else 'No location' end) as n,
             count(*) as c, sum(s.gross_pay) as gp, sum(s.total_deduction) as td, sum(s.net_pay) as np, sum(s.employer_cost_amount) as ec
        from hr.payslip s where s.run_id = p_run and (v_lim is null or s.employee_id = any (v_ids)) group by 1),
    vis as (select * from g where c >= 3),
    rem as (select coalesce(sum(c), 0) as c, sum(gp) as gp, sum(td) as td, sum(np) as np, sum(ec) as ec from g where c < 3),
    small as (select n from vis order by c, n limit 1)
    insert into _rt
    select v_dim, case when v.n = (select n from small) and (select c from rem) between 1 and 2 then v.n || ' and smaller groups' else v.n end,
           v.c + case when v.n = (select n from small) and (select c from rem) between 1 and 2 then (select c from rem) else 0 end,
           v.gp + case when v.n = (select n from small) and (select c from rem) between 1 and 2 then (select gp from rem) else 0 end,
           v.td + case when v.n = (select n from small) and (select c from rem) between 1 and 2 then (select td from rem) else 0 end,
           v.np + case when v.n = (select n from small) and (select c from rem) between 1 and 2 then (select np from rem) else 0 end,
           v.ec + case when v.n = (select n from small) and (select c from rem) between 1 and 2 then (select ec from rem) else 0 end
      from vis v
    union all
    select v_dim, 'Smaller groups combined', rem.c, rem.gp, rem.td, rem.np, rem.ec from rem where rem.c >= 3;
  end loop;
  insert into _rt select 'total', 'All employees', count(*), sum(s.gross_pay), sum(s.total_deduction), sum(s.net_pay), sum(s.employer_cost_amount)
    from hr.payslip s where s.run_id = p_run and (v_lim is null or s.employee_id = any (v_ids)) having count(*) >= 3;
  insert into _rt select 'total', 'fewer than 3 people', null, null, null, null, null
    from (select count(*) c from hr.payslip s where s.run_id = p_run and (v_lim is null or s.employee_id = any (v_ids))) x where x.c < 3;
  return query select t.dimension, t.name, t.employees, t.gross, t.deduction, t.net, t.employer_cost from _rt t order by 1, 2;
end $$;

-- The Payroll list and the run page show the run's own totals (hr.payroll_run.total_*), which cover everyone. For a limited person
-- this gives {"<run id>": {employees, gross, deduction, net, employer_cost}} over their campuses' payslips (runs with none are
-- missing = 0); null = no limit, use the run's own totals. People who see totals only (accounts) see approved / paid runs, and
-- no money for fewer than 3 people.
create or replace function hr.run_campus_totals(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_lim bigint[] := hr.campus_limit(p_org); v_manage boolean; v_ids bigint[];
begin
  if v_lim is null then return null; end if;
  v_manage := hr._pay_manage(p_org);
  if not (v_manage or hr.has_role(p_org, 'accounts') or hr.has_role(p_org, 'owner')) then return '{}'::jsonb; end if;
  v_ids := hr._limit_emp_ids(p_org);
  return coalesce((
    select jsonb_object_agg(x.run_id::text, jsonb_build_object('employees', x.c,
             'gross', case when v_manage or x.c >= 3 then x.g end, 'deduction', case when v_manage or x.c >= 3 then x.d end,
             'net', case when v_manage or x.c >= 3 then x.n end, 'employer_cost', case when v_manage or x.c >= 3 then x.e end))
      from (select s.run_id, count(*) c, sum(s.gross_pay) g, sum(s.total_deduction) d, sum(s.net_pay) n, sum(s.employer_cost_amount) e
              from hr.payslip s join hr.payroll_run pr on pr.id = s.run_id and pr.org_id = p_org
             where s.org_id = p_org and s.employee_id = any (v_ids) and (v_manage or pr.status in ('approved', 'paid'))
             group by s.run_id) x), '{}'::jsonb);
end $$;
revoke all on function hr.run_campus_totals(uuid) from public, anon;
grant execute on function hr.run_campus_totals(uuid) to authenticated, service_role;

-- ================================================================ Finance: the four whole-organisation fee reports
-- Same bodies as the live fin._<fn>_all (0892 renamed them; fee_collection includes 0895's "by campus"), plus "payers of these
-- campuses only". Server only: reached through the public wrappers below.
create or replace function fin._fee_ageing_campus(p_org uuid, p_as_of date, p_lim bigint[])
returns table (class_key text, payers bigint, not_yet_due numeric, age_0_30 numeric, age_31_60 numeric, age_61_90 numeric, age_over_90 numeric, total numeric)
language sql stable security definer set search_path = '' as $$
  with x as (select coalesce(p_as_of, fin.today()) d)
  select coalesce(p.class_key, '(none)'), count(distinct p.id),
         coalesce(sum(l.balance) filter (where l.due_date >= x.d), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 1 and 30), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 31 and 60), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date between 61 and 90), 0),
         coalesce(sum(l.balance) filter (where x.d - l.due_date > 90), 0),
         sum(l.balance)
    from x, fin.fee_demand_line l
    join fin.fee_demand d on d.id = l.demand_id and d.status = 'open'
    join fin.payer p on p.id = l.payer_id
   where fin._fee_read(p_org) and l.org_id = p_org and l.balance > 0
     and p.org_id = p_org and p.campus_school_id = any (p_lim)
   group by coalesce(p.class_key, '(none)')
   order by 1
$$;

create or replace function fin._fee_by_head_campus(p_org uuid, p_from date, p_to date, p_lim bigint[])
returns table (head text, kind text, demanded numeric, concession numeric, waived numeric, collected numeric, outstanding numeric)
language sql stable security definer set search_path = '' as $$
  select h.name, h.kind, sum(l.gross), sum(l.concession), sum(l.waived), sum(l.paid), sum(l.balance)
    from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id and d.status <> 'cancelled'
    join fin.fee_head h on h.id = l.head_id
   where fin._fee_all(p_org) and l.org_id = p_org and l.due_date between p_from and p_to
     and l.payer_id in (select p.id from fin.payer p where p.org_id = p_org and p.campus_school_id = any (p_lim))
   group by h.id order by h.name
$$;

create or replace function fin._fee_collection_campus(p_org uuid, p_from date, p_to date, p_by text, p_cashier uuid, p_lim bigint[])
returns table (bucket text, receipts bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  with me as (select fin._fee_all(p_org) as everyone),
  rc as (select r.* from fin.fee_receipt r, me
          where r.org_id = p_org and r.status = 'posted' and r.receipt_date between p_from and p_to
            and fin._fee_read(p_org) and (me.everyone or coalesce(r.cashier_id = auth.uid(), false))
            and (p_cashier is null or r.cashier_id = p_cashier)
            and r.payer_id in (select p.id from fin.payer p where p.org_id = p_org and p.campus_school_id = any (p_lim)))
  select to_char(receipt_date, 'YYYY-MM-DD'), count(*), sum(amount) from rc where p_by = 'day' group by 1
  union all select mode, count(*), sum(amount) from rc where p_by = 'mode' group by 1
  union all select coalesce(u.email, rc.cashier_id::text, '(unknown)'), count(*), sum(rc.amount)
              from rc left join auth.users u on u.id = rc.cashier_id where p_by = 'cashier' group by 1
  union all select coalesce(pa.class_key, '(none)'), count(*), sum(rc.amount) from rc join fin.payer pa on pa.id = rc.payer_id where p_by = 'class' group by 1
  union all select h.name, count(distinct rc.id), sum(a.amount)
              from rc join fin.fee_receipt_alloc a on a.receipt_id = rc.id and not a.reversed
              join fin.fee_demand_line l on l.id = a.line_id join fin.fee_head h on h.id = l.head_id where p_by = 'head' group by 1
  union all select 'Advance (not yet applied)', count(*), sum(advance) from rc where p_by = 'head' and advance > 0
  union all select coalesce(sc.name, 'No campus'), count(*), sum(rc.amount) from rc join fin.payer pa on pa.id = rc.payer_id
              left join public.school sc on sc.id = pa.campus_school_id where p_by = 'campus' group by 1
  order by 1
$$;

create or replace function fin._fee_day_summary_campus(p_org uuid, p_day date, p_cashier uuid, p_lim bigint[])
returns table (mode text, receipts bigint, amount numeric)
language sql stable security definer set search_path = '' as $$
  select r.mode, count(*), sum(r.amount)
    from fin.fee_receipt r
   where r.org_id = p_org and r.receipt_date = p_day and r.status = 'posted' and fin._fee_collect(p_org)
     and r.cashier_id = case when fin._fee_all(p_org) then coalesce(p_cashier, auth.uid()) else auth.uid() end
     and r.payer_id in (select p.id from fin.payer p where p.org_id = p_org and p.campus_school_id = any (p_lim))
   group by r.mode order by r.mode
$$;

revoke all on function fin._fee_ageing_campus(uuid, date, bigint[]), fin._fee_by_head_campus(uuid, date, date, bigint[]),
  fin._fee_collection_campus(uuid, date, date, text, uuid, bigint[]), fin._fee_day_summary_campus(uuid, date, uuid, bigint[])
  from public, anon, authenticated;
grant execute on function fin._fee_ageing_campus(uuid, date, bigint[]), fin._fee_by_head_campus(uuid, date, date, bigint[]),
  fin._fee_collection_campus(uuid, date, date, text, uuid, bigint[]), fin._fee_day_summary_campus(uuid, date, uuid, bigint[])
  to service_role;

-- the public names: no limit = as before; limited = their campuses (no more "This report covers every campus")
create or replace function fin.fee_ageing(p_org uuid, p_as_of date default null::date)
returns table (class_key text, payers bigint, not_yet_due numeric, age_0_30 numeric, age_31_60 numeric, age_61_90 numeric, age_over_90 numeric, total numeric)
language plpgsql stable security definer set search_path = '' as $c$
declare v_lim bigint[] := fin.campus_limit(p_org);
begin
  if v_lim is null then return query select * from fin._fee_ageing_all(p_org, p_as_of); return; end if;
  return query select * from fin._fee_ageing_campus(p_org, p_as_of, v_lim);
end $c$;

create or replace function fin.fee_by_head(p_org uuid, p_from date, p_to date)
returns table (head text, kind text, demanded numeric, concession numeric, waived numeric, collected numeric, outstanding numeric)
language plpgsql stable security definer set search_path = '' as $c$
declare v_lim bigint[] := fin.campus_limit(p_org);
begin
  if v_lim is null then return query select * from fin._fee_by_head_all(p_org, p_from, p_to); return; end if;
  return query select * from fin._fee_by_head_campus(p_org, p_from, p_to, v_lim);
end $c$;

create or replace function fin.fee_collection(p_org uuid, p_from date, p_to date, p_by text default 'day'::text, p_cashier uuid default null::uuid)
returns table (bucket text, receipts bigint, amount numeric)
language plpgsql stable security definer set search_path = '' as $c$
declare v_lim bigint[] := fin.campus_limit(p_org);
begin
  if v_lim is null then return query select * from fin._fee_collection_all(p_org, p_from, p_to, p_by, p_cashier); return; end if;
  return query select * from fin._fee_collection_campus(p_org, p_from, p_to, p_by, p_cashier, v_lim);
end $c$;

create or replace function fin.fee_day_summary(p_org uuid, p_day date, p_cashier uuid default null::uuid)
returns table (mode text, receipts bigint, amount numeric)
language plpgsql stable security definer set search_path = '' as $c$
declare v_lim bigint[] := fin.campus_limit(p_org);
begin
  if v_lim is null then return query select * from fin._fee_day_summary_all(p_org, p_day, p_cashier); return; end if;
  return query select * from fin._fee_day_summary_campus(p_org, p_day, p_cashier, v_lim);
end $c$;

revoke all on function fin.fee_ageing(uuid, date), fin.fee_by_head(uuid, date, date), fin.fee_collection(uuid, date, date, text, uuid),
  fin.fee_day_summary(uuid, date, uuid) from public, anon;
grant execute on function fin.fee_ageing(uuid, date), fin.fee_by_head(uuid, date, date), fin.fee_collection(uuid, date, date, text, uuid),
  fin.fee_day_summary(uuid, date, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
