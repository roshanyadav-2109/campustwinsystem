-- 16 HR (all eight campuses): the campus's HR organisation is the confirmed 'hr' campus link. Staff attendance for the last month (12 Nov - 11 Dec 2026),
-- leave applications (some approved, one rejected, some pending; decided through hr.decide_leave as the HR head), one draft payroll run (November 2026)
-- through hr.create_run. Signed in by claims as the organisation's HR head. Nothing is sent: queued HR mails of the organisation are marked failed (not sent).
-- Re-runnable: rows that exist are left alone.
create temp table _hr on commit drop as
select l.target_org org_id,
       (select g.user_id from hr.role_grant g where g.org_id = l.target_org and g.role = 'hr_head' order by g.granted_at limit 1) head_user
  from core.campus_link l join qa_s q on q.id = l.school_id
 where l.product = 'hr' and l.confirmed;
do $$ begin
  if (select count(*) from _hr) <> 1 or (select head_user from _hr) is null then raise exception 'qa-fill: no confirmed HR link / HR head for this campus'; end if;
end $$;

select set_config('request.jwt.claims', json_build_object('sub', head_user, 'role', 'authenticated', 'email', 'qa-fill@qa.campustwin.test')::text, true) from _hr;

-- leave balances for 2026: the yearly allocation of each leave type to each active employee (as the allocation screen writes it)
insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
select e.org_id, e.id, t.id, 2026, t.annual_quota, 'allocation', 'Allocation for 2026', auth.uid()
  from hr.employee e join hr.leave_type t on t.org_id = e.org_id and t.active and t.annual_quota > 0 and t.accrual = 'yearly'
 where e.org_id = (select org_id from _hr) and e.status = 'active'
   and not exists (select 1 from hr.leave_ledger l where l.employee_id = e.id and l.leave_type_id = t.id and l.year = 2026 and l.kind = 'allocation');

-- leave applications: by employee rank (code order), type, dates, outcome
create temp table _lv on commit drop as
select e.id employee_id, e.org_id, lt.id leave_type_id, x.f::date from_date, x.t::date to_date, x.half, x.reason, x.outcome
  from (select e2.*, row_number() over (order by e2.code) rn from hr.employee e2 where e2.org_id = (select org_id from _hr) and e2.status = 'active') e
  join (values (2,'CL','2026-11-16','2026-11-17',false,'Family function out of town','approved'),
               (3,'SL','2026-11-24','2026-11-24',false,'Fever, doctor advised rest','approved'),
               (4,'CL','2026-12-02','2026-12-02',true,'Bank work in the morning','approved'),
               (5,'EL','2026-12-21','2026-12-24',false,'Travel for a wedding','pending'),
               (6,'SL','2026-12-09','2026-12-10',false,'Viral fever','pending'),
               (7,'CL','2026-12-04','2026-12-04',false,'Personal work','rejected'),
               (8,'EL','2027-01-04','2027-01-08',false,'Annual vacation','pending')) x(rn, code, f, t, half, reason, outcome) on x.rn = e.rn
  join hr.leave_type lt on lt.org_id = e.org_id and lt.code = x.code
 where not exists (select 1 from hr.leave_request r where r.employee_id = e.id and r.from_date = x.f::date);
insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, half_day, days, reason, created_at)
select org_id, employee_id, leave_type_id, from_date, to_date, half, 1, reason, least(from_date - 5, date '2026-12-11')::timestamptz
  from _lv;
do $$
declare r record;
begin
  for r in select lr.id, v.outcome from hr.leave_request lr join _lv v on v.employee_id = lr.employee_id and v.from_date = lr.from_date
            where lr.status = 'pending' and v.outcome <> 'pending' loop
    perform hr.decide_leave(r.id, r.outcome = 'approved', case r.outcome when 'approved' then 'Approved' else 'Needed at the campus that day; please apply for another date' end);
  end loop;
end $$;

-- attendance: 12 November to 11 December; Sundays are the weekly off, the rest present with small variations; approved leave days are left as the leave wrote them
insert into hr.attendance (org_id, employee_id, day, check_in, check_out, status, source, worked_minutes, late_minutes, early_exit_minutes)
select e.org_id, e.id, d.d,
       case when s.st in ('present','half_day') then (d.d::date || ' 09:00+05:30')::timestamptz + (s.cin || ' minutes')::interval end,
       case when s.st = 'present' then (d.d::date || ' 17:00+05:30')::timestamptz + (s.cout || ' minutes')::interval when s.st = 'half_day' then (d.d::date || ' 13:00+05:30')::timestamptz end,
       s.st, case when pg_temp.hz(e.id::text || d.d::text || 'src', 3) = 0 then 'self' else 'manual' end,
       case s.st when 'present' then 480 + s.cout - s.cin when 'half_day' then 240 end,
       case when s.st in ('present','half_day') and s.cin > 15 then s.cin - 15 else 0 end, 0
  from hr.employee e cross join (select x::date d from generate_series('2026-11-12'::date, '2026-12-11'::date, '1 day') x) d
  cross join lateral (select pg_temp.hz(e.id::text || d.d::text, 100) r, pg_temp.hz(e.id::text || d.d::text || 'in', 40) cin, pg_temp.hz(e.id::text || d.d::text || 'out', 40) - 10 cout) z
  cross join lateral (select case when extract(isodow from d.d) = 7 then 'week_off'
                                  when z.r < 90 then 'present' when z.r < 94 then 'half_day' when z.r < 97 then 'absent' else 'present' end st, z.cin, z.cout) s
 where e.org_id = (select org_id from _hr) and e.status = 'active' and (e.date_of_joining is null or e.date_of_joining <= d.d)
on conflict (employee_id, day) do nothing;

-- approved leave days show as on leave
update hr.attendance a set status = 'on_leave', check_in = null, check_out = null, worked_minutes = null, late_minutes = 0, early_exit_minutes = 0, source = 'system'
  from hr.leave_day ld join hr.leave_request r on r.id = ld.request_id and r.status = 'approved'
 where a.org_id = (select org_id from _hr) and ld.employee_id = a.employee_id and ld.day = a.day and a.status <> 'on_leave' and ld.fraction >= 1;

-- one draft payroll run for November 2026
do $$
declare v_org uuid := (select org_id from _hr);
begin
  if not exists (select 1 from hr.payroll_run where org_id = v_org and month = date '2026-11-01') then
    perform hr.create_run(v_org, date '2026-11-01', null, 'November 2026 payroll (draft)');
  end if;
end $$;

select set_config('request.jwt.claims', '', true);
update hr.outbox set status = 'failed', attempts = 99, last_error = 'qa-fill: seeded data, not sent'
 where org_id = (select org_id from _hr) and status in ('queued', 'sending');
