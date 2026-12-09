-- 0903: a payroll range builds its people list in one pass (10 Dec 2026; found by test-0294 H4).
-- hr.calculate_run joined hr.attendance_summary_range(org, period) to hr.employee and filtered each row with the pay frequency, the
-- pay-assignment check and "not already paid in another run". When the planner thinks the organisation has few employees (rows
-- just added, statistics not refreshed yet: a bulk import followed by a payroll run the same day), it put the summary function on
-- the inner side of a nested loop and ran it, and those filters, once PER EMPLOYEE: a 250-person range of a 2,000-person
-- organisation took over 10 minutes. The summary and the filters on it are now worked out once (a materialised set) and joined
-- to the employee rows from there. Same rows, same results. Patched in place (anchor found exactly once or this stops). Idempotent.
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $$;

select pg_temp._patch('hr.calculate_run(bigint, bigint, bigint)', $q$  from hr.attendance_summary_range(r.org_id, v_ps, v_pe) a
  join hr.employee e on e.org_id = r.org_id and e.id = a.employee_id
  left join hr.lop_override lo on lo.employee_id = a.employee_id and lo.month = m1
  left join hr.employee_pay_option opt on opt.org_id = r.org_id and opt.employee_id = a.employee_id
  where (r.location_ids is null or e.location_id = any (r.location_ids)) and hr._emp_freq(r.org_id, a.employee_id, v_pe) = v_freq
    and (p_from_id is null or a.employee_id >= p_from_id) and (p_to_id is null or a.employee_id <= p_to_id)
    and exists (select 1 from hr.employee_pay ep where ep.org_id = r.org_id and ep.employee_id = a.employee_id and ep.effective_from <= m2)
    and not exists (select 1 from hr.payslip ps join hr.payroll_run pr on pr.id = ps.run_id   -- B8: already paid in another live run this month
                     where ps.org_id = r.org_id and ps.employee_id = a.employee_id and ps.period_start <= v_pe and ps.period_end >= v_ps and ps.run_id <> r.id and pr.status <> 'reversed');$q$,
$q$  from (with sm as materialized (       -- 0903: the summary and the per-person filters once, not once per employee
          select x.* from hr.attendance_summary_range(r.org_id, v_ps, v_pe) x
           where (p_from_id is null or x.employee_id >= p_from_id) and (p_to_id is null or x.employee_id <= p_to_id)
             and hr._emp_freq(r.org_id, x.employee_id, v_pe) = v_freq
             and exists (select 1 from hr.employee_pay ep where ep.org_id = r.org_id and ep.employee_id = x.employee_id and ep.effective_from <= m2)
             and not exists (select 1 from hr.payslip ps join hr.payroll_run pr on pr.id = ps.run_id   -- B8: already paid in another live run this month
                              where ps.org_id = r.org_id and ps.employee_id = x.employee_id and ps.period_start <= v_pe and ps.period_end >= v_ps and ps.run_id <> r.id and pr.status <> 'reversed'))
        select * from sm) a
  join hr.employee e on e.org_id = r.org_id and e.id = a.employee_id
  left join hr.lop_override lo on lo.employee_id = a.employee_id and lo.month = m1
  left join hr.employee_pay_option opt on opt.org_id = r.org_id and opt.employee_id = a.employee_id
  where (r.location_ids is null or e.location_id = any (r.location_ids));$q$);

commit;
