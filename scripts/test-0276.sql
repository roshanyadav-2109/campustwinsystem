-- Eternity HR phase 2 self-test (migration 0276): shifts, punches, attendance,
-- regularisation, leave rules, approvals with delegation and escalation,
-- comp-off, accrual, year end, device import, QR, and the monthly summary that
-- payroll reads. Acts as real logins inside one transaction.
-- Run through scripts/dry-run.py with the migration (it rolls back), or after
-- the migration is applied. Any failure raises 'FAIL ...'. Ends with a notice.
begin;

create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
grant execute on function pg_temp.denied(text) to public;

do $$
declare
  ua uuid; ub uuid; uc uuid; eb text;
  o1 uuid; o2 uuid;
  ea bigint; e2 bigint; e3 bigint; e4 bigint; e6 bigint;
  cl bigint; lwp bigint; sw bigint; coff bigint; ml bigint; pw bigint; fem bigint; vac bigint; nohalf bigint; en bigint;
  rq1 bigint; rq2 bigint; rq3 bigint; rq4 bigint; rg1 bigint; rg2 bigint; cq bigint; q1 bigint; imp bigint; dg bigint;
  n int; v numeric; txt text; j jsonb; sh bigint; d date; m date; y date; w date; cal bigint; rec record; gcode text;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id, email into ub, eb from auth.users where id <> ua and email is not null order by created_at limit 1;
  select id into uc from auth.users where id not in (ua, ub) order by created_at limit 1;
  if uc is null then raise exception 'SETUP: need three logins on this project'; end if;
  y := hr.today() - 1;
  m := hr.today() + ((8 - extract(isodow from hr.today())::int) % 7) + 7;   -- a Monday, 7 to 13 days ahead

  insert into core.organisation (name, kind) values ('Sample — HR attendance one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR attendance two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, uc, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head');

  -- ============================================================ A. setup as HR admin
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o1, 'E1', 'Admin Person', ua, '2024-01-01') returning id into ea;
  reset role; update hr.employee set user_id = ua where id = ea; set local role authenticated;   -- 0282: the link is made by the system
  insert into hr.employee (org_id, code, full_name, email, manager_id, gender, date_of_joining)
    values (o1, 'E2', 'Staff Person', eb, ea, 'male', '2024-01-01') returning id into e2;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'E3', 'Hand Counted', '2025-01-01') returning id into e3;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'E4', 'Mid Month Joiner', '2026-02-16') returning id into e4;

  -- 1. leave types: old-style insert still works; new options
  perform hr.seed_defaults(o1);
  select id into cl from hr.leave_type where org_id = o1 and code = 'CL';
  select id into lwp from hr.leave_type where org_id = o1 and code = 'LWP';
  insert into hr.leave_type (org_id, code, name, annual_quota, is_paid) values (o1, 'OLD', 'Old style type', 5, true);
  insert into hr.leave_type (org_id, code, name, annual_quota, sandwich_rule) values (o1, 'SW', 'Sandwich leave', 20, true) returning id into sw;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_comp_off) values (o1, 'COFF', 'Comp-off', 0, true) returning id into coff;
  insert into hr.leave_type (org_id, code, name, annual_quota, accrual) values (o1, 'ML', 'Monthly leave', 12, 'monthly') returning id into ml;
  insert into hr.leave_type (org_id, code, name, annual_quota, accrual, accrual_per_days, accrual_days)
    values (o1, 'PW', 'Per days worked', 0, 'per_days_worked', 2, 1) returning id into pw;
  insert into hr.leave_type (org_id, code, name, annual_quota, only_gender) values (o1, 'MAT', 'Maternity', 180, 'female') returning id into fem;
  insert into hr.leave_type (org_id, code, name, annual_quota, applies_to) values (o1, 'VAC', 'Vacation leave', 30, 'vacation') returning id into vac;
  insert into hr.leave_type (org_id, code, name, annual_quota, half_day_allowed) values (o1, 'NH', 'No half days', 5, false) returning id into nohalf;
  insert into hr.leave_type (org_id, code, name, annual_quota, encashable) values (o1, 'EN', 'Encashable', 10, true) returning id into en;
  if pg_temp.denied(format($f$insert into hr.leave_type (org_id, code, name, accrual) values (%L, 'BAD', 'Bad accrual', 'per_days_worked')$f$, o1)) is not true then
    raise exception 'FAIL 1: per-days-worked type without its numbers';
  end if;
  update hr.leave_type set carry_forward = true, carry_forward_cap = 4 where id = cl;

  -- 2. holiday calendars: a holiday added the old way lands in the default calendar
  insert into hr.holiday (org_id, day, name) values (o1, '2026-02-26', 'Sample holiday');
  select calendar_id into cal from hr.holiday where org_id = o1 and day = '2026-02-26';
  if cal is null or not exists (select 1 from hr.holiday_calendar where id = cal and is_default) then raise exception 'FAIL 2: holiday not in default calendar'; end if;
  if pg_temp.denied(format($f$insert into hr.holiday (org_id, day, name) values (%L, '2026-02-26', 'Again')$f$, o1)) is not true then
    raise exception 'FAIL 2: duplicate holiday accepted';
  end if;

  -- 3. shift: general 09:00 to 18:00, Sunday off
  insert into hr.shift (org_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, week_offs, is_default)
    values (o1, 'General', '09:00', '18:00', 10, 240, 480, '{0}', true) returning id into sh;
  if pg_temp.denied(format($f$insert into hr.shift (org_id, name, half_day_minutes, full_day_minutes) values (%L, 'Bad', 500, 400)$f$, o1)) is not true then
    raise exception 'FAIL 3: half day longer than full day accepted';
  end if;
  perform hr.allocate_year(o1, extract(year from hr.today())::int);
  perform hr.allocate_year(o1, extract(year from m + 14)::int);
  select count(*) into n from hr.leave_ledger where org_id = o1 and leave_type_id = fem;
  if n <> 0 then raise exception 'FAIL 3: allocation ignored the gender limit (% rows)', n; end if;
  reset role;

  -- ============================================================ B. punches become attendance (Feb 2026)
  insert into hr.punch (org_id, employee_id, punched_at, source) values
    (o1, e3, '2026-02-02 09:30:00+05:30', 'device'), (o1, e3, '2026-02-02 18:30:00+05:30', 'device'),   -- late, full day
    (o1, e3, '2026-02-03 09:00:00+05:30', 'device'), (o1, e3, '2026-02-03 13:30:00+05:30', 'device'),   -- half day
    (o1, e3, '2026-02-04 09:00:00+05:30', 'device'), (o1, e3, '2026-02-04 13:30:00+05:30', 'device');   -- worked half; the other half is leave
  perform hr.recompute_attendance(o1, '2026-02-01', '2026-02-28');
  select late_minutes into n from hr.attendance where employee_id = e3 and day = '2026-02-02';
  if n <> 30 then raise exception 'FAIL 4: late minutes %', n; end if;
  select count(*) into n from hr.attendance where employee_id = e3 and day = '2026-02-03' and status = 'half_day' and worked_minutes = 270 and early_exit_minutes = 270;
  if n <> 1 then raise exception 'FAIL 4: half day not worked out'; end if;
  perform hr.recompute_attendance(o1, '2026-02-01', '2026-02-28');   -- again: same result
  select count(*) into n from hr.attendance where employee_id = e3 and day between '2026-02-01' and '2026-02-28';
  if n <> 3 then raise exception 'FAIL 4: % attendance rows after recompute', n; end if;

  -- ============================================================ C. leave days, rules and the hand-counted month
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, half_day, reason)
    values (o1, e3, cl, '2026-02-04', '2026-02-04', true, 'Half day') returning id into rq1;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
    values (o1, e3, lwp, '2026-02-05', '2026-02-06', 'Unpaid') returning id into rq2;
  select days into v from hr.leave_request where id = rq1;
  if v <> 0.5 then raise exception 'FAIL 5: half day counted as %', v; end if;
  select days into v from hr.leave_request where id = rq2;
  if v <> 2 then raise exception 'FAIL 5: two working days counted as %', v; end if;
  perform hr.decide_leave(rq1, true, null);
  perform hr.decide_leave(rq2, true, null);
  insert into hr.attendance (org_id, employee_id, day, status, source, note) values
    (o1, e3, '2026-02-09', 'on_duty', 'regularisation', 'Off-site'),
    (o1, e3, '2026-02-10', 'on_leave', 'manual', 'Marked by HR');

  -- week-offs are not counted, unless the sandwich rule is on (Fri 6 Mar to Tue 10 Mar 2026, Sunday 8 Mar between)
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
    values (o1, e3, cl, '2026-03-06', '2026-03-10', 'Trip') returning id into rq3;
  select days into v from hr.leave_request where id = rq3;
  if v <> 4 then raise exception 'FAIL 6: Sunday counted in leave without the sandwich rule (% days)', v; end if;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
    values (o1, e4, sw, '2026-03-06', '2026-03-10', 'Trip') returning id into rq4;
  select days into v from hr.leave_request where id = rq4;
  if v <> 5 then raise exception 'FAIL 6: sandwich rule gave % days, expected 5', v; end if;
  select count(*) into n from hr.leave_day where request_id = rq4;
  if n <> 5 then raise exception 'FAIL 6: % leave days stored', n; end if;
  if pg_temp.denied(format($f$insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (%L, %s, %s, '2026-03-08', '2026-03-08', 'Sunday only')$f$, o1, e3, cl)) is not true then
    raise exception 'FAIL 6: leave on a week-off alone accepted';
  end if;
  perform hr.cancel_leave(rq3);   -- not started? it is past: refused for approved; pending ones can be cancelled
  perform hr.cancel_leave(rq4);

  -- eligibility: gender, vacation staff, half days
  if pg_temp.denied(format($f$insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (%L, %s, %s, %L, %L, 'x')$f$, o1, e2, fem, m, m)) is not true then
    raise exception 'FAIL 7: female-only leave given to a man';
  end if;
  if pg_temp.denied(format($f$insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (%L, %s, %s, %L, %L, 'x')$f$, o1, e2, vac, m, m)) is not true then
    raise exception 'FAIL 7: vacation leave given to non-vacation staff';
  end if;
  if pg_temp.denied(format($f$insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, half_day, reason) values (%L, %s, %s, %L, %L, true, 'x')$f$, o1, e2, nohalf, m, m)) is not true then
    raise exception 'FAIL 7: half day taken on a type that forbids it';
  end if;
  insert into hr.employee_work (org_id, employee_id, vacation_staff, device_code) values (o1, e2, true, 'D-2');
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason)
    values (o1, e2, vac, m + 21, m + 21, 'Vacation') returning id into rq3;   -- now allowed
  perform hr.cancel_leave(rq3);
  insert into hr.employee_work (org_id, employee_id, device_code) values (o1, e4, '77');
  reset role;

  -- the monthly summary, hand counted. Feb 2026: 28 days, Sundays 1/8/15/22, holiday Thu 26.
  --   E3: 23 working days. Present 1 (2nd, late) + 0.5 (3rd) + 0.5 (4th) + 1 (9th, on duty) = 3.
  --   Paid leave 0.5 (4th) + 1 (10th, marked) = 1.5. Unpaid leave 2 (5th, 6th). Absent: 16 untouched days + half of the 3rd = 16.5.
  --   LWP 18.5; payable 1 + 4 + 3 + 1.5 = 9.5; 9.5 + 18.5 = 28.
  select * into rec from hr.attendance_summary_core(o1, '2026-02-17') where employee_id = e3;
  if rec.days_in_month <> 28 or rec.employed_days <> 28 or rec.working_days <> 23 then raise exception 'FAIL 8: E3 days % % %', rec.days_in_month, rec.employed_days, rec.working_days; end if;
  if rec.holiday_days <> 1 or rec.week_off_days <> 4 then raise exception 'FAIL 8: E3 holidays % week-offs %', rec.holiday_days, rec.week_off_days; end if;
  if rec.present_days <> 3 then raise exception 'FAIL 8: E3 present %', rec.present_days; end if;
  if rec.paid_leave_days <> 1.5 then raise exception 'FAIL 8: E3 paid leave %', rec.paid_leave_days; end if;
  if rec.absent_days <> 16.5 or rec.lwp_days <> 18.5 then raise exception 'FAIL 8: E3 absent % lwp %', rec.absent_days, rec.lwp_days; end if;
  if rec.late_days <> 1 or rec.early_exit_days <> 2 then raise exception 'FAIL 8: E3 late % early %', rec.late_days, rec.early_exit_days; end if;
  if rec.payable_days <> 9.5 or rec.pending_days <> 0 or not rec.month_complete then raise exception 'FAIL 8: E3 payable % pending % complete %', rec.payable_days, rec.pending_days, rec.month_complete; end if;
  if rec.payable_days + rec.lwp_days + rec.pending_days <> rec.employed_days then raise exception 'FAIL 8: E3 days do not add up'; end if;
  -- a mid-month joiner (16 Feb): 13 days employed, 1 Sunday, 1 holiday, 11 working days all absent
  select * into rec from hr.attendance_summary_core(o1, '2026-02-01') where employee_id = e4;
  if rec.employed_days <> 13 or rec.working_days <> 11 or rec.week_off_days <> 1 or rec.holiday_days <> 1 or rec.lwp_days <> 11 or rec.payable_days <> 2 then
    raise exception 'FAIL 8: E4 % % % % % %', rec.employed_days, rec.working_days, rec.week_off_days, rec.holiday_days, rec.lwp_days, rec.payable_days;
  end if;
  select count(*) into n from hr.attendance_summary_core(o1, '2026-02-01');
  if n <> 4 then raise exception 'FAIL 8: % summary rows, expected 4', n; end if;
  -- the month in progress: the days still to come are pending, never absent
  select * into rec from hr.attendance_summary_core(o1, hr.today()) where employee_id = e2;
  if rec.pending_days < 0 or rec.payable_days + rec.lwp_days + rec.pending_days <> rec.employed_days then raise exception 'FAIL 9: current month does not add up'; end if;
  if rec.absent_days > hr.today() - date_trunc('month', hr.today())::date then raise exception 'FAIL 9: future days counted absent'; end if;
  if (date_trunc('month', hr.today()) + interval '1 month - 1 day')::date >= hr.today() and rec.month_complete then raise exception 'FAIL 9: month marked complete early'; end if;

  -- ============================================================ D. as the employee: QR, check in/out, fixes, comp-off, leave
  -- Sunday on which the employee worked (for comp-off)
  d := y; while extract(dow from d) <> 0 loop d := d - 1; end loop;
  w := y; while extract(dow from w) = 0 loop w := w - 1; end loop;
  insert into hr.attendance (org_id, employee_id, day, status, source) values (o1, e2, d, 'present', 'manual'), (o1, e2, w, 'present', 'manual');

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.qr_point (org_id, name) values (o1, 'Main gate') returning id into q1;
  select hr.qr_code(o1, q1) into gcode;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.qr_code(%L, %s)$f$, o1, q1)) is not true then raise exception 'FAIL 10: employee read the gate code'; end if;
  select count(*) into n from hr.qr_point where org_id = o1;
  if n <> 0 then raise exception 'FAIL 10: employee reads gate secrets'; end if;
  if pg_temp.denied(format($f$select hr.qr_punch(%L, %s, 'wrong')$f$, o1, q1)) is not true then raise exception 'FAIL 10: wrong gate code accepted'; end if;
  select hr.qr_punch(o1, q1, gcode) into txt;
  if txt <> 'in' then raise exception 'FAIL 10: first scan gave %', txt; end if;
  select hr.qr_punch(o1, q1, gcode) into txt;
  if txt <> 'already' then raise exception 'FAIL 10: second scan within a minute gave %', txt; end if;
  perform hr.check_in(o1);                       -- already in: nothing happens
  select count(*) into n from hr.punch where employee_id = e2;
  if n <> 1 then raise exception 'FAIL 10: % punches after scan and check-in', n; end if;
  perform hr.check_out(o1);
  select count(*) into n from hr.attendance where employee_id = e2 and day = hr.today() and check_in is not null and check_out is not null and source = 'self';
  if n <> 1 then raise exception 'FAIL 10: check-in and check-out not on the attendance row'; end if;
  if pg_temp.denied('insert into hr.punch (org_id, employee_id, punched_at, source) values (''' || o1 || ''', ' || e2 || ', now(), ''web'')') is not true then
    raise exception 'FAIL 10: employee wrote a punch directly';
  end if;
  select count(*) into n from hr.punch where employee_id = e3;
  if n <> 0 then raise exception 'FAIL 10: employee reads a colleague''s punches'; end if;

  -- fixes
  select hr.request_regularisation(o1, y, '09:00', '18:00', 'present', 'Forgot to punch') into rg1;
  select hr.request_regularisation(o1, y - 1, null, null, 'on_duty', 'Client visit') into rg2;
  if pg_temp.denied(format($f$select hr.request_regularisation(%L, %L, null, null, 'present', 'again')$f$, o1, y)) is not true then raise exception 'FAIL 11: second pending fix for a day accepted'; end if;
  if pg_temp.denied(format($f$select hr.request_regularisation(%L, %L, null, null, 'present', 'future')$f$, o1, hr.today() + 1)) is not true then raise exception 'FAIL 11: fix for a future day accepted'; end if;
  if pg_temp.denied(format($f$select hr.decide_regularisation(%s, true, null)$f$, rg1)) is not true then raise exception 'FAIL 11: employee decided own fix'; end if;

  -- comp-off and leave
  if pg_temp.denied(format($f$select hr.request_comp_off(%L, %L, 1, 'worked')$f$, o1, w)) is not true then
    raise exception 'FAIL 12: comp-off for a normal working day accepted';
  end if;
  select hr.request_comp_off(o1, d, 1, 'Worked on Sunday') into cq;
  if pg_temp.denied(format($f$select hr.request_comp_off(%L, %L, 1, 'twice')$f$, o1, d)) is not true then raise exception 'FAIL 12: comp-off requested twice for one day'; end if;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e2, cl, m, m + 1, 'Family') returning id into rq1;
  select days into v from hr.leave_request where id = rq1;
  if v <> 2 then raise exception 'FAIL 13: Monday and Tuesday counted as %', v; end if;
  select count(*) into n from hr.employee_plan(o1, e2, m, m + 1) where leave_code = 'CL' and leave_status = 'pending' and plan = 'work';
  if n <> 2 then raise exception 'FAIL 13: plan shows % leave days, expected 2', n; end if;
  select count(*) into n from hr.leave_balances(o1, e2, m) where code = 'CL' and credited = 12 and used = 0 and remaining = 12;
  if n <> 1 then raise exception 'FAIL 13: balances before approval'; end if;
  select count(*) into n from hr.leave_balances(o1, e2, m) where code = 'MAT';
  if n <> 0 then raise exception 'FAIL 13: balances list shows types that do not apply'; end if;
  reset role;

  -- ============================================================ E. another organisation's admin is denied everywhere
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.attendance_summary(o1, '2026-02-01');
  if n <> 0 then raise exception 'FAIL 14: other organisation reads the summary'; end if;
  select count(*) into n from hr.approval_inbox(o1);
  if n <> 0 then raise exception 'FAIL 14: other organisation reads the approval inbox'; end if;
  select count(*) into n from hr.employee_plan(o1, e2, m, m + 1);
  if n <> 0 then raise exception 'FAIL 14: other organisation reads a plan'; end if;
  select count(*) into n from hr.team_leave(o1, '2026-02-01', '2026-02-28');
  select n + count(*) into n from hr.away_today(o1);
  select n + count(*) into n from hr.colleagues(o1);
  select n + count(*) into n from hr.leave_balances(o1, e2, m);
  if n <> 0 then raise exception 'FAIL 14: other organisation reads calendars or balances (%)', n; end if;
  select count(*) into n from hr.punch where org_id = o1;
  select n + count(*) into n from hr.regularisation where org_id = o1;
  select n + count(*) into n from hr.comp_off where org_id = o1;
  select n + count(*) into n from hr.leave_day where org_id = o1;
  select n + count(*) into n from hr.shift where org_id = o1;
  select n + count(*) into n from hr.holiday_calendar where org_id = o1;
  select n + count(*) into n from hr.qr_point where org_id = o1;
  select n + count(*) into n from hr.employee_work where org_id = o1;
  if n <> 0 then raise exception 'FAIL 14: other organisation reads % rows', n; end if;
  foreach txt in array array[
      format('select hr.decide_leave(%s, true, null)', rq1),
      format('select hr.decide_regularisation(%s, true, null)', rg1),
      format('select hr.decide_comp_off(%s, true, null)', cq),
      format('select hr.cancel_leave(%s)', rq1),
      format('select hr.cancel_regularisation(%s)', rg1),
      format('select hr.cancel_comp_off(%s)', cq),
      format('select hr.qr_code(%L, %s)', o1, q1),
      format('select hr.qr_punch(%L, %s, %L)', o1, q1, gcode),
      format($f$select hr.start_import(%L, 'x.csv', 'x', '{}')$f$, o1),
      format($f$select hr.run_accrual(%L)$f$, o1),
      format('select hr.close_year(%L, 2024)', o1),
      format('select hr.encash_leave(%L, %s, %s, 2026, 1)', o1, e2, en),
      format($f$select hr.request_regularisation(%L, %L, null, null, 'present', 'x')$f$, o1, y - 5),
      format($f$select hr.request_comp_off(%L, %L, 1, 'x')$f$, o1, d),
      format($f$select hr.set_delegate(%L, %s, %L, %L, %s)$f$, o1, e2, hr.today(), hr.today() + 1, ea),
      format('insert into hr.shift (org_id, name) values (%L, %L)', o1, 'Intruder'),
      format('insert into hr.holiday_calendar (org_id, name) values (%L, %L)', o1, 'Intruder'),
      format('select hr.recompute_attendance(%L, %L, %L)', o1, '2026-02-01'::date, '2026-02-28'::date),
      format('select * from hr.attendance_summary_core(%L, %L)', o1, '2026-02-01'::date)] loop
    if pg_temp.denied(txt) is not true then raise exception 'FAIL 14: another organisation ran: %', txt; end if;
  end loop;
  reset role;

  -- ============================================================ F. decisions, accrual, year end, encashment, import
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  select count(*) into n from hr.approval_inbox(o1) where employee_id = e2;
  if n <> 4 then raise exception 'FAIL 15: inbox shows % items, expected 4 (2 fixes, comp-off, leave)', n; end if;
  perform hr.decide_regularisation(rg1, true, null);
  perform hr.decide_regularisation(rg2, false, 'Not enough detail');
  select count(*) into n from hr.attendance where employee_id = e2 and day = y and source = 'regularisation' and status = 'present' and check_in is not null;
  if n <> 1 then raise exception 'FAIL 15: approved fix not on the attendance row'; end if;
  perform hr.decide_comp_off(cq, true, null);
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = coff;
  if v <> 1 then raise exception 'FAIL 15: comp-off balance %', v; end if;
  perform hr.decide_leave(rq1, true, null);
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = cl and year = extract(year from m)::int;
  if v <> 10 then raise exception 'FAIL 15: CL balance after approval %', v; end if;
  select count(*) into n from hr.leave_balances(o1, e2, m) where code = 'CL' and credited = 12 and used = 2 and remaining = 10;
  if n <> 1 then raise exception 'FAIL 15: balances after approval'; end if;
  select count(*) into n from hr.away_today(o1);   -- nothing today
  reset role;
  -- a punch after the approved fix does not overwrite it
  insert into hr.punch (org_id, employee_id, punched_at, source) values (o1, e2, (y::timestamp + time '10:00') at time zone 'Asia/Kolkata', 'device');
  perform hr.recompute_attendance(o1, y, y, e2);
  select count(*) into n from hr.attendance where employee_id = e2 and day = y and source = 'regularisation';
  if n <> 1 then raise exception 'FAIL 16: a punch overwrote an approved fix'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- accrual: monthly credits one twelfth a month from the start of the cycle; running again adds nothing
  select hr.run_accrual(o1) into n;
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = ml and year = extract(year from hr.today())::int;
  if v <> extract(month from hr.today()) then raise exception 'FAIL 17: monthly accrual %, expected %', v, extract(month from hr.today()); end if;
  select hr.run_accrual(o1) into n;
  if n <> 0 then raise exception 'FAIL 17: accrual added % entries on a second run', n; end if;
  select hr.run_accrual(o1, hr.today() - 40) into n;   -- an earlier date never takes credit back
  if n <> 0 then raise exception 'FAIL 17: accrual to an earlier date added entries'; end if;

  -- year end: unused days lapse, carry-forward is capped (CL: carry up to 4)
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note) values (o1, e2, cl, 2024, 10, 'allocation', 'old year');
  select hr.close_year(o1, 2024) into n;
  if n <> 1 then raise exception 'FAIL 18: year end closed % balances', n; end if;
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = cl and year = 2024;
  if v <> 0 then raise exception 'FAIL 18: 2024 balance after year end %', v; end if;
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = cl and year = 2025;
  if v <> 4 then raise exception 'FAIL 18: carried forward %, expected 4', v; end if;
  select hr.close_year(o1, 2024) into n;
  if n <> 0 then raise exception 'FAIL 18: year end ran twice (% rows)', n; end if;
  select hr.close_year(o1, extract(year from hr.today())::int) into n;
  if n <> 0 then raise exception 'FAIL 18: a cycle that has not ended was closed (% rows)', n; end if;

  -- encashment: only encashable types, only what is there; the ledger entry is what payroll reads
  perform hr.encash_leave(o1, e2, en, extract(year from hr.today())::int, 3, 'Sample');
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = en and year = extract(year from hr.today())::int;
  if v <> 7 then raise exception 'FAIL 19: balance after encashment %', v; end if;
  if pg_temp.denied(format('select hr.encash_leave(%L, %s, %s, 2026, 1)', o1, e2, cl)) is not true then raise exception 'FAIL 19: encashed a type that is not encashable'; end if;
  if pg_temp.denied(format('select hr.encash_leave(%L, %s, %s, 2026, 50)', o1, e2, en)) is not true then raise exception 'FAIL 19: encashed more than the balance'; end if;
  select count(*) into n from hr.leave_ledger where employee_id = e2 and kind = 'encashment' and days = -3;
  if n <> 1 then raise exception 'FAIL 19: no encashment entry'; end if;

  -- device import: map codes, preview counts, import, then the day turns into a status
  select hr.start_import(o1, 'punches.csv', 'ZKTeco', '{"code":"User ID","at":"Date Time"}') into imp;
  select hr.import_punches(o1, imp, '[
    {"code":"E3","at":"2026-03-02T09:05:00+05:30"},{"code":"E3","at":"2026-03-02T18:10:00+05:30"},
    {"code":"77","at":"2026-03-02T09:00:00+05:30"},{"code":"77","at":"2026-03-02T18:00:00+05:30"},
    {"code":"E3","at":"2026-03-03T09:00:00+05:30"},{"code":"E3","at":"2026-03-03T09:00:20+05:30"},
    {"code":"ZZ","at":"2026-03-02T09:00:00+05:30"}]'::jsonb) into j;
  if (j->>'rows')::int <> 7 or (j->>'matched')::int <> 6 or (j->>'new')::int <> 6 or j->'unmatched_codes' <> '["ZZ"]'::jsonb then
    raise exception 'FAIL 20: import result %', j;
  end if;
  select hr.import_punches(o1, imp, '[{"code":"E3","at":"2026-03-02T09:05:00+05:30"}]'::jsonb) into j;
  if (j->>'new')::int <> 0 then raise exception 'FAIL 20: a repeated punch was added again'; end if;
  select count(*) into n from hr.attendance where employee_id = e3 and day = '2026-03-02';
  if n <> 0 then raise exception 'FAIL 20: attendance written before the import was finished'; end if;
  select hr.finish_import(o1, imp) into n;
  if n <> 3 then raise exception 'FAIL 20: import finished % days, expected 3', n; end if;
  select count(*) into n from hr.attendance where employee_id = e3 and day = '2026-03-02' and status = 'present' and late_minutes = 0 and source = 'import';
  if n <> 1 then raise exception 'FAIL 20: imported day not present'; end if;
  select count(*) into n from hr.attendance where employee_id = e4 and day = '2026-03-02' and status = 'present';
  if n <> 1 then raise exception 'FAIL 20: device code 77 not matched to its employee'; end if;
  select count(*) into n from hr.attendance where employee_id = e3 and day = '2026-03-03' and check_out is null;
  if n <> 1 then raise exception 'FAIL 20: a double punch was read as in and out'; end if;
  if pg_temp.denied(format($f$select hr.import_punches(%L, %s, '[]')$f$, o1, imp)) is not true then raise exception 'FAIL 20: a finished import took more rows'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.start_import(%L, 'x.csv', 'x', '{}')$f$, o1)) is not true then raise exception 'FAIL 20: employee started an import'; end if;
  if pg_temp.denied(format('select hr.run_accrual(%L)', o1)) is not true then raise exception 'FAIL 20: employee ran accrual'; end if;
  -- an employee sees only their own row in the summary
  select count(*) into n from hr.attendance_summary(o1, '2026-02-01');
  if n <> 1 then raise exception 'FAIL 21: employee sees % summary rows', n; end if;
  select count(*) into n from hr.attendance_summary(o1, '2026-02-01') where employee_id = e2;
  if n <> 1 then raise exception 'FAIL 21: employee does not see own summary row'; end if;
  -- cancelling approved future leave gives the days back, in the cycle they were taken from
  perform hr.cancel_leave(rq1);
  select balance into v from hr.leave_balance where employee_id = e2 and leave_type_id = cl and year = extract(year from m)::int;
  if v <> 12 then raise exception 'FAIL 21: balance after cancelling %', v; end if;
  reset role;

  -- ============================================================ G. delegation and escalation
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  -- (0282: a signed-in person cannot name a login on a record; the test makes the link as the system)
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o1, 'E6', 'Delegate Person', uc, '2024-01-01') returning id into e6;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e2, cl, m + 7, m + 8, 'Delegation test') returning id into rq3;
  if pg_temp.denied(format($f$select hr.set_delegate(%L, %s, %L, %L, %s)$f$, o1, e6, hr.today(), hr.today() + 3, ea)) is not true then
    raise exception 'FAIL 22: employee handed over their manager''s approvals';
  end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_approve(o1, e2, now()) then raise exception 'FAIL 22: stranger can approve'; end if;
  if pg_temp.denied(format('select hr.decide_leave(%s, true, null)', rq3)) is not true then raise exception 'FAIL 22: stranger decided leave'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select hr.set_delegate(o1, e6, hr.today(), hr.today() + 3) into dg;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not hr.can_approve(o1, e2) then raise exception 'FAIL 22: delegate cannot approve'; end if;
  select count(*) into n from hr.approval_inbox(o1) where id = rq3 and kind = 'leave' and not escalated;
  if n <> 1 then raise exception 'FAIL 22: delegate''s inbox lacks the request'; end if;
  perform hr.decide_leave(rq3, true, 'Approved by delegate');
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.remove_delegate(dg);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e2, cl, m + 14, m + 14, 'Escalation test') returning id into rq4;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_approve(o1, e2) then raise exception 'FAIL 23: handed-back delegation still works'; end if;
  reset role;

  -- escalation: after a day, the approver's own approver may decide
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update hr.employee set manager_id = e6 where id = ea;
  insert into hr.approval_setting (org_id, escalate_after_days) values (o1, 1);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_approve(o1, e2, now()) then raise exception 'FAIL 23: escalated before the wait was over'; end if;
  reset role;
  update hr.leave_request set created_at = now() - interval '3 days' where id = rq4;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.approval_inbox(o1) where id = rq4 and escalated;
  if n <> 1 then raise exception 'FAIL 23: waiting request not escalated to the next approver'; end if;
  perform hr.decide_leave(rq4, false, 'Escalated decision');
  reset role;

  -- ============================================================ H. privileges and cleanup
  if hr.qr_code_value('s', 1) = hr.qr_code_value('s', 2) then raise exception 'FAIL 10: gate code does not change'; end if;
  if has_function_privilege('authenticated', 'hr.attendance_summary_core(uuid, date)', 'execute')
     or has_function_privilege('authenticated', 'hr.recompute_attendance(uuid, date, date, bigint)', 'execute')
     or has_function_privilege('authenticated', 'hr.day_plan(uuid, date, date, bigint)', 'execute')
     or has_function_privilege('authenticated', 'hr.leave_span(uuid, bigint, boolean, date, date, boolean)', 'execute')
     or has_function_privilege('authenticated', 'hr.qr_code_value(text, bigint)', 'execute') then
    raise exception 'FAIL 24: an internal function is open to signed-in users';
  end if;
  if has_function_privilege('anon', 'hr.attendance_summary(uuid, date)', 'execute')
     or has_function_privilege('anon', 'hr.approval_inbox(uuid)', 'execute')
     or has_function_privilege('anon', 'hr.qr_punch(uuid, bigint, text)', 'execute')
     or has_function_privilege('anon', 'hr.can_approve(uuid, bigint, timestamptz)', 'execute')
     or has_function_privilege('public', 'hr.attendance_summary_core(uuid, date)', 'execute') then
    raise exception 'FAIL 24: a function is open to the public';
  end if;
  if not has_function_privilege('authenticated', 'hr.attendance_summary(uuid, date)', 'execute') then raise exception 'FAIL 24: summary not callable'; end if;
  begin
    set local role anon;
    perform 1 from hr.punch limit 1;
    raise exception 'FAIL 24: anon reads punches';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- a read-only organisation (plan ended) cannot change attendance, shifts or requests
  update core.subscription set status = 'paused' where org_id = o1 and product_code = 'hr';
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format($f$select hr.request_regularisation(%L, %L, null, null, 'present', 'read-only check')$f$, o1, y - 4)) is not true then
    raise exception 'FAIL 24: a fix was filed in a read-only organisation';
  end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('insert into hr.shift (org_id, name) values (%L, %L)', o1, 'Late shift')) is not true then raise exception 'FAIL 24: shift added in a read-only organisation'; end if;
  if pg_temp.denied(format('select hr.run_accrual(%L)', o1)) is not true then raise exception 'FAIL 24: accrual ran in a read-only organisation'; end if;
  reset role;
  update core.subscription set status = 'active' where org_id = o1 and product_code = 'hr';

  -- with no shift, week-offs come from the organisation's settings (here Saturday), else Sunday
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o2, 'S1', 'Settings Person', '2024-01-01') returning id into n;
  select plan into txt from hr.day_plan(o2, '2026-03-07', '2026-03-07', n);   -- a Saturday
  if txt <> 'work' then raise exception 'FAIL 24: Saturday is % with no settings', txt; end if;
  insert into hr.settings (org_id, brand_name, week_offs) values (o2, 'Sample settings', '{6}') on conflict (org_id) do update set week_offs = '{6}';
  select plan into txt from hr.day_plan(o2, '2026-03-07', '2026-03-07', n);
  if txt <> 'week_off' then raise exception 'FAIL 24: Saturday is % when settings say week-off', txt; end if;
  select plan into txt from hr.day_plan(o2, '2026-03-08', '2026-03-08', n);   -- the Sunday
  if txt <> 'work' then raise exception 'FAIL 24: Sunday is % when settings say Saturday only', txt; end if;

  -- removing the organisation removes everything built here (the new links all cascade)
  delete from core.organisation where id in (o1, o2);
  select count(*) into n from (
    select org_id from hr.punch where org_id in (o1, o2) union all select org_id from hr.shift where org_id in (o1, o2)
    union all select org_id from hr.shift_assignment where org_id in (o1, o2) union all select org_id from hr.roster_entry where org_id in (o1, o2)
    union all select org_id from hr.holiday_calendar where org_id in (o1, o2) union all select org_id from hr.holiday where org_id in (o1, o2)
    union all select org_id from hr.employee_work where org_id in (o1, o2) union all select org_id from hr.qr_point where org_id in (o1, o2)
    union all select org_id from hr.device_import where org_id in (o1, o2) union all select org_id from hr.regularisation where org_id in (o1, o2)
    union all select org_id from hr.comp_off where org_id in (o1, o2) union all select org_id from hr.leave_day where org_id in (o1, o2)
    union all select org_id from hr.approver_delegate where org_id in (o1, o2) union all select org_id from hr.approval_setting where org_id in (o1, o2)
    union all select org_id from hr.leave_ledger where org_id in (o1, o2) union all select org_id from hr.attendance where org_id in (o1, o2)) x;
  if n <> 0 then raise exception 'FAIL 25: % rows left after the organisation was removed', n; end if;

  raise notice 'HR_0276_TEST_PASSED';
end $$;

rollback;
