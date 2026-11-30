-- Eternity HR attendance and leave leftovers self-test (migration 0286):
-- overnight shifts, device import in steps, sandwich rule across separate requests,
-- comp-off expiry, pro-rated credit for joiners, leave types that follow the leave year,
-- and the Approvals flag for named approvers and delegates.
-- Run through scripts/dry-run.py with the migration (it rolls back), or after the
-- migration is applied. Any failure raises 'FAIL ...'. Ends with a notice.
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
  ua uuid; ub uuid; eb text;
  o1 uuid; o3 uuid; o4 uuid;
  ea bigint; e2 bigint; n bigint; x bigint; y bigint; j1 bigint; j2 bigint; j3 bigint; j4 bigint; z bigint;
  sh bigint; night bigint; sw bigint; cl bigint; coff bigint; cl3 bigint; sl3 bigint;
  ra bigint; rb bigint; rc bigint; rd bigint; rq bigint; cq1 bigint; cq2 bigint; c1 bigint; c2 bigint; imp bigint; imp2 bigint;
  cnt int; v numeric; t timestamptz; t2 timestamptz; r record; j jsonb; d date; d2 date; ms numeric; txt text; lo int; hi int;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id, email into ub, eb from auth.users where id <> ua and email is not null order by created_at limit 1;
  if ub is null then raise exception 'SETUP: need two logins on this project'; end if;

  insert into core.organisation (name, kind) values ('Sample — HR leftovers one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR leftovers three', 'business') returning id into o3;
  insert into core.organisation (name, kind) values ('Sample — HR leftovers import', 'business') returning id into o4;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o3, 'hr', 'active'), (o4, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o3, ua, 'owner'), (o4, ua, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head'), (o3, ua, 'hr_head'), (o4, ua, 'hr_head');

  -- ============================================================ setup (organisation one)
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining) values (o1, 'E1', 'Admin Person', ua, '2024-01-01') returning id into ea;
  reset role; update hr.employee set user_id = ua where id = ea; set local role authenticated;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o1, 'E2', 'Staff Person', eb, '2024-01-01') returning id into e2;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'N1', 'Night Person', '2025-01-01') returning id into n;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'X1', 'Sandwich One', '2024-01-01') returning id into x;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'Y1', 'Sandwich Two', '2024-01-01') returning id into y;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'Z1', 'Sandwich Half', '2024-01-01') returning id into z;
  insert into hr.shift (org_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, week_offs, is_default)
    values (o1, 'General', '09:00', '18:00', 10, 240, 480, '{0}', true) returning id into sh;
  insert into hr.shift (org_id, name, start_time, end_time, grace_minutes, half_day_minutes, full_day_minutes, week_offs)
    values (o1, 'Night', '22:00', '06:00', 10, 240, 480, '{0}') returning id into night;
  insert into hr.shift_assignment (org_id, employee_id, shift_id, from_date) values (o1, n, night, '2026-03-01');

  -- ============================================================ 1. overnight shifts
  reset role;
  insert into hr.punch (org_id, employee_id, punched_at, source) values
    (o1, n, '2026-03-02 21:55:00+05:30', 'device'), (o1, n, '2026-03-03 06:05:00+05:30', 'device'),   -- Monday night, out Tuesday morning
    (o1, n, '2026-03-03 21:58:00+05:30', 'device'), (o1, n, '2026-03-04 06:30:00+05:30', 'device'),   -- Tuesday night
    (o1, n, '2026-03-04 22:30:00+05:30', 'device'), (o1, n, '2026-03-05 05:00:00+05:30', 'device'),   -- Wednesday night: late 30, out 60 early
    (o1, n, '2026-03-07 22:00:00+05:30', 'device'), (o1, n, '2026-03-08 06:00:00+05:30', 'device');   -- Saturday night, out on the Sunday week-off
  perform hr.recompute_attendance(o1, '2026-03-02', '2026-03-08');
  select count(*) into cnt from hr.attendance where employee_id = n;
  if cnt <> 4 then raise exception 'FAIL 1: % attendance rows for the night worker, expected 4 (Mon, Tue, Wed, Sat)', cnt; end if;
  select * into r from hr.attendance where employee_id = n and day = '2026-03-02';
  if r.check_in <> '2026-03-02 21:55:00+05:30'::timestamptz or r.check_out <> '2026-03-03 06:05:00+05:30'::timestamptz
     or r.worked_minutes <> 490 or r.status <> 'present' or r.late_minutes <> 0 or r.early_exit_minutes <> 0 then
    raise exception 'FAIL 1: Monday night row wrong: % % % % % %', r.check_in, r.check_out, r.worked_minutes, r.status, r.late_minutes, r.early_exit_minutes;
  end if;
  select * into r from hr.attendance where employee_id = n and day = '2026-03-04';
  if r.late_minutes <> 30 or r.early_exit_minutes <> 60 or r.worked_minutes <> 390 or r.status <> 'half_day' then
    raise exception 'FAIL 1: Wednesday night row wrong: late % early % worked % %', r.late_minutes, r.early_exit_minutes, r.worked_minutes, r.status;
  end if;
  select count(*) into cnt from hr.attendance where employee_id = n and day in ('2026-03-05', '2026-03-08');
  if cnt <> 0 then raise exception 'FAIL 1: morning punches made their own day'; end if;
  select * into r from hr.attendance where employee_id = n and day = '2026-03-07';
  if r.check_out <> '2026-03-08 06:00:00+05:30'::timestamptz or r.status <> 'present' then raise exception 'FAIL 1: Saturday night row wrong'; end if;
  -- a range that ends on Tuesday still takes Wednesday morning's out punch; one that starts on Tuesday ignores Tuesday morning's
  perform hr.recompute_attendance(o1, '2026-03-03', '2026-03-03', n);
  select * into r from hr.attendance where employee_id = n and day = '2026-03-03';
  if r.check_in <> '2026-03-03 21:58:00+05:30'::timestamptz or r.check_out <> '2026-03-04 06:30:00+05:30'::timestamptz then
    raise exception 'FAIL 1: single-day recompute of Tuesday night: % to %', r.check_in, r.check_out;
  end if;
  select count(*) into cnt from hr.attendance where employee_id = n;
  if cnt <> 4 then raise exception 'FAIL 1: single-day recompute changed the row count (%)', cnt; end if;
  -- which day a punch belongs to
  if hr.shift_day(o1, n, '2026-03-04 05:00:00+05:30') <> '2026-03-03' then raise exception 'FAIL 1: 05:00 belongs to the night before'; end if;
  if hr.shift_day(o1, n, '2026-03-04 13:59:00+05:30') <> '2026-03-03' then raise exception 'FAIL 1: 13:59 is before the cut-off'; end if;
  if hr.shift_day(o1, n, '2026-03-04 15:00:00+05:30') <> '2026-03-04' then raise exception 'FAIL 1: 15:00 belongs to its own day'; end if;
  if hr.shift_day(o1, n, '2026-03-08 03:00:00+05:30') <> '2026-03-07' then raise exception 'FAIL 1: Sunday 03:00 belongs to Saturday night'; end if;
  if hr.shift_day(o1, e2, '2026-03-04 05:00:00+05:30') <> '2026-03-04' then raise exception 'FAIL 1: a day-shift worker''s early punch moved'; end if;
  -- the summary payroll reads still counts those days
  select * into r from hr.attendance_summary_core(o1, '2026-03-01') s where s.employee_id = n;
  if r.present_days <> 3.5 then raise exception 'FAIL 1: night worker present days % (expected 3.5: three full nights and a half)', r.present_days; end if;
  -- web check-in for the signed-in person works on the shift day, and the signed-in view returns one row
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from hr.my_today(o1);
  if cnt <> 1 then raise exception 'FAIL 1: my_today returned % rows', cnt; end if;
  perform hr.check_in(o1);
  perform hr.check_out(o1);
  select count(*) into cnt from hr.punch where employee_id = e2 and source = 'web';
  if cnt <> 2 then raise exception 'FAIL 1: % web punches after check in and out', cnt; end if;
  if pg_temp.denied(format('select hr.shift_day(%L, %s, now())', o1, e2)) is not true then raise exception 'FAIL 1: shift_day callable by a signed-in user'; end if;
  reset role;

  -- ============================================================ 3. sandwich rule across separate requests
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_type (org_id, code, name, annual_quota, sandwich_rule) values (o1, 'SW', 'Sandwich leave', 20, true) returning id into sw;
  insert into hr.leave_type (org_id, code, name, annual_quota) values (o1, 'PLN', 'Plain leave', 20) returning id into cl;
  insert into hr.holiday (org_id, day, name) values (o1, '2026-03-30', 'Test holiday');
  perform hr.allocate_year(o1, 2026);
  -- Saturday 21st and Monday 23rd, two requests: the Sunday between counts on the second
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, x, sw, '2026-03-21', '2026-03-21', 'Sat') returning id into ra;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, x, sw, '2026-03-23', '2026-03-23', 'Mon') returning id into rb;
  select days into v from hr.leave_request where id = ra;
  if v <> 1 then raise exception 'FAIL 3: first request counted as %', v; end if;
  select days into v from hr.leave_request where id = rb;
  if v <> 2 then raise exception 'FAIL 3: Monday request counted as % (expected the Sunday too)', v; end if;
  select count(*) into cnt from hr.leave_day where request_id = rb and day = '2026-03-22';
  if cnt <> 1 then raise exception 'FAIL 3: the Sunday is not on the second request'; end if;
  -- approve the second first: the first is not approved yet, so the Sunday is not charged
  perform hr.decide_leave(rb, true, null);
  select days into v from hr.leave_request where id = rb;
  if v <> 1 then raise exception 'FAIL 3: Monday counted as % when the Saturday was not approved yet', v; end if;
  select count(*) into cnt from hr.leave_day where request_id = rb;
  if cnt <> 1 then raise exception 'FAIL 3: % day rows after the Monday was approved alone', cnt; end if;
  -- approving the first now finds the approved Monday and takes the Sunday
  perform hr.decide_leave(ra, true, null);
  select days into v from hr.leave_request where id = ra;
  if v <> 2 then raise exception 'FAIL 3: Saturday counted as % after the Monday was approved (expected 2)', v; end if;
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = x and leave_type_id = sw and year = 2026;
  if v <> 17 then raise exception 'FAIL 3: sandwich balance % (expected 20 - 3 = 17)', v; end if;
  select count(*) into cnt from (select day from hr.leave_day where employee_id = x group by day having count(*) > 1) q;
  if cnt <> 0 then raise exception 'FAIL 3: a day is charged twice'; end if;
  -- a holiday between: Saturday 28th, Tuesday 31st, with Sunday 29th and Monday 30th (holiday) between
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, y, sw, '2026-03-28', '2026-03-28', 'Sat') returning id into rc;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, y, sw, '2026-03-31', '2026-03-31', 'Tue') returning id into rd;
  select days into v from hr.leave_request where id = rd;
  if v <> 3 then raise exception 'FAIL 3: Tuesday request counted as % (expected Sunday, holiday Monday and Tuesday = 3)', v; end if;
  -- a half-day request never pulls the weekend in; a type without the rule does not either
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, half_day, reason) values (o1, z, sw, '2026-03-21', '2026-03-21', true, 'half') returning id into rq;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, z, sw, '2026-03-23', '2026-03-23', 'Mon after half') returning id into rq;
  select days into v from hr.leave_request where id = rq;
  if v <> 1 then raise exception 'FAIL 3: a half day on the Saturday pulled the Sunday in (%)', v; end if;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e2, cl, '2026-03-21', '2026-03-21', 'Sat') returning id into rq;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason) values (o1, e2, cl, '2026-03-23', '2026-03-23', 'Mon') returning id into rq;
  select days into v from hr.leave_request where id = rq;
  if v <> 1 then raise exception 'FAIL 3: a type without the sandwich rule counted the Sunday (%)', v; end if;
  -- a rejected neighbour does not pull the weekend in later
  perform hr.decide_leave(rc, false, 'no');
  perform hr.decide_leave(rd, true, null);
  select days into v from hr.leave_request where id = rd;
  if v <> 1 then raise exception 'FAIL 3: Tuesday with a rejected Saturday counted as %', v; end if;
  reset role;

  -- ============================================================ 4. comp-off expiry
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.leave_type (org_id, code, name, annual_quota, is_comp_off, comp_off_expiry_days) values (o1, 'COFF', 'Comp-off', 0, true, 30) returning id into coff;
  reset role;
  d := hr.today() - 8; while extract(dow from d) <> 0 loop d := d - 1; end loop;     -- a Sunday, 8 to 14 days ago
  d2 := d - 7;
  insert into hr.attendance (org_id, employee_id, day, status, source) values (o1, ea, d, 'present', 'manual'), (o1, ea, d2, 'present', 'manual');
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select hr.request_comp_off(o1, d2, 1, 'Worked Sunday') into cq1;
  select hr.request_comp_off(o1, d, 1, 'Worked Sunday again') into cq2;
  perform hr.decide_comp_off(cq1, true, null);
  perform hr.decide_comp_off(cq2, true, null);
  reset role;
  select expires_on into d2 from hr.comp_off where id = cq1;
  if d2 <> (d - 7) + 30 then raise exception 'FAIL 4: expiry date %, expected 30 days after the day worked', d2; end if;
  select count(*) into cnt from hr.leave_ledger where kind = 'comp_off' and comp_off_id in (cq1, cq2);
  if cnt <> 2 then raise exception 'FAIL 4: credits not linked to their comp-off'; end if;
  -- nothing has expired yet
  cnt := hr.expire_comp_off_core(o1, (d - 7) + 30);
  if cnt <> 0 then raise exception 'FAIL 4: expired on its last valid day (%)', cnt; end if;
  -- the first is past expiry the next day; the second is not: only the first comes off
  cnt := hr.expire_comp_off_core(o1, (d - 7) + 31);
  if cnt <> 1 then raise exception 'FAIL 4: % expiry entries, expected 1', cnt; end if;
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = ea and leave_type_id = coff;
  if v <> 1 then raise exception 'FAIL 4: balance % after one expired (expected 1)', v; end if;
  select expired_days into v from hr.comp_off where id = cq1;
  if v <> 1 then raise exception 'FAIL 4: expired_days %', v; end if;
  cnt := hr.expire_comp_off_core(o1, (d - 7) + 31);
  if cnt <> 0 then raise exception 'FAIL 4: expiry ran twice (%)', cnt; end if;
  select count(*) into cnt from hr.leave_ledger where kind = 'comp_off_expiry' and days = -1 and comp_off_id = cq1;
  if cnt <> 1 then raise exception 'FAIL 4: no expiry entry for the first credit'; end if;
  -- used days are not reversed: Sandwich Half has two credits, uses one day (oldest first), both expire: one comes off
  insert into hr.comp_off (org_id, employee_id, worked_on, days, reason, status, expires_on)
    values (o1, z, d - 14, 1, 'old', 'approved', (d - 14) + 30) returning id into c1;
  insert into hr.comp_off (org_id, employee_id, worked_on, days, reason, status, expires_on)
    values (o1, z, d - 7, 1, 'newer', 'approved', (d - 7) + 30) returning id into c2;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, comp_off_id) values
    (o1, z, coff, hr.leave_year(1, hr.today()), 1, 'comp_off', 'old', c1), (o1, z, coff, hr.leave_year(1, hr.today()), 1, 'comp_off', 'newer', c2);
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason, status)
    select o1, z, coff, m, m, 'use one', 'pending' from (select (hr.today() + ((8 - extract(isodow from hr.today())::int) % 7) + 7) as m) q returning id into rq;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.decide_leave(rq, true, null);
  reset role;
  cnt := hr.expire_comp_off_core(o1, d + 100);
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = z and leave_type_id = coff;
  if v <> 0 then raise exception 'FAIL 4: balance % after both expired with one day used (expected 0)', v; end if;
  select expired_days into v from hr.comp_off where id = c1;
  if v <> 0 then raise exception 'FAIL 4: the used credit expired % days (expected 0)', v; end if;
  select expired_days into v from hr.comp_off where id = c2;
  if v <> 1 then raise exception 'FAIL 4: the unused credit expired % days (expected 1)', v; end if;
  -- a type with no expiry never expires; only HR admins can run it for their organisation
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.expire_comp_off(%L)', o1)) is not true then raise exception 'FAIL 4: an employee ran comp-off expiry'; end if;
  if pg_temp.denied(format('select hr.expire_comp_off_core(%L, null)', o1)) is not true then raise exception 'FAIL 4: an employee ran the internal expiry'; end if;
  reset role;

  -- ============================================================ 5 and 6. joiners and the leave year (organisation three: financial year)
  insert into hr.settings (org_id, brand_name, leave_year, fy_start_month) values (o3, 'Sample leftovers', 'financial', 4)
    on conflict (org_id) do update set leave_year = 'financial', fy_start_month = 4;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.seed_defaults(o3);
  select id into cl3 from hr.leave_type where org_id = o3 and code = 'CL';
  select id into sl3 from hr.leave_type where org_id = o3 and code = 'SL';
  select cycle_start_month into cnt from hr.leave_type where id = cl3;
  if cnt <> 4 then raise exception 'FAIL 6: seeded Casual leave starts in month %, expected 4 for a financial year', cnt; end if;
  select count(*) into cnt from hr.leave_type where org_id = o3 and cycle_start_month <> 4;
  if cnt <> 0 then raise exception 'FAIL 6: % seeded types ignore the leave year', cnt; end if;
  -- the organisation of calendar-year setting (organisation one has no settings row) keeps January
  select cycle_start_month into cnt from hr.leave_type where org_id = o1 and code = 'SW';
  if cnt <> 1 then raise exception 'FAIL 6: a custom type changed its year'; end if;
  -- changing the setting moves the types that have no history yet
  reset role;
  update hr.settings set leave_year = 'calendar' where org_id = o3;
  select cycle_start_month into cnt from hr.leave_type where id = cl3;
  if cnt <> 1 then raise exception 'FAIL 6: Casual leave stayed in month % after the year became calendar', cnt; end if;
  update hr.settings set leave_year = 'financial' where org_id = o3;
  select cycle_start_month into cnt from hr.leave_type where id = cl3;
  if cnt <> 4 then raise exception 'FAIL 6: Casual leave did not follow back to April (%)', cnt; end if;

  -- joiners: financial year 2026 = 1 Apr 2026 to 31 Mar 2027 (365 days)
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o3, 'J1', 'Full Year', '2026-03-15') returning id into j1;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o3, 'J2', 'October Joiner', '2026-10-01') returning id into j2;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o3, 'J3', 'Not Yet Joined', '2027-04-01') returning id into j3;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o3, 'J4', 'No Date', null) returning id into j4;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.allocate_year(o3, 2026);
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = j1 and leave_type_id = cl3 and year = 2026;
  if v <> 12 then raise exception 'FAIL 5: a person who joined before the year got % (expected 12)', v; end if;
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = j2 and leave_type_id = cl3 and year = 2026;
  if v <> 6 then raise exception 'FAIL 5: joined 1 Oct 2026: % of 12 (expected 6: 182 of 365 days, rounded to half days)', v; end if;
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = j2 and leave_type_id = (select id from hr.leave_type where org_id = o3 and code = 'EL') and year = 2026;
  if v <> 7.5 then raise exception 'FAIL 5: earned leave 15 for the October joiner: % (expected 7.5)', v; end if;
  select count(*) into cnt from hr.leave_ledger where employee_id = j3 and year = 2026;
  if cnt <> 0 then raise exception 'FAIL 5: someone joining after the year got leave for it'; end if;
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = j4 and leave_type_id = cl3 and year = 2026;
  if v <> 12 then raise exception 'FAIL 5: someone with no joining date got % (expected the full 12)', v; end if;
  select note into txt from hr.leave_ledger where employee_id = j2 and leave_type_id = cl3 and year = 2026;
  if txt not like '%pro-rated%' then raise exception 'FAIL 5: the entry does not say it is pro-rated: %', txt; end if;
  -- the next year they get the full quota; running it twice adds nothing
  perform hr.allocate_year(o3, 2027);
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = j2 and leave_type_id = cl3 and year = 2027;
  if v <> 12 then raise exception 'FAIL 5: next year %, expected 12', v; end if;
  cnt := hr.allocate_year(o3, 2026);
  if cnt <> 0 then raise exception 'FAIL 5: allocation again added % entries', cnt; end if;
  -- with pro-rating off an October joiner gets everything
  update hr.leave_type set prorate_joiners = false where id = sl3;
  reset role;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o3, 'J5', 'Second October Joiner', '2026-10-01') returning id into z;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.allocate_year(o3, 2026);
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = z and leave_type_id = sl3 and year = 2026;
  if v <> 12 then raise exception 'FAIL 5: with pro-rating off: % (expected 12)', v; end if;
  select coalesce(sum(days), 0) into v from hr.leave_ledger where employee_id = z and leave_type_id = cl3 and year = 2026;
  if v <> 6 then raise exception 'FAIL 5: a type still pro-rating: % (expected 6)', v; end if;
  -- a type that has history keeps its year when the setting changes
  reset role;
  update hr.settings set leave_year = 'calendar' where org_id = o3;
  select cycle_start_month into cnt from hr.leave_type where id = cl3;
  if cnt <> 4 then raise exception 'FAIL 6: a type with allocations moved its year (%)', cnt; end if;

  -- ============================================================ 7. Approvals link
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_decide(o1) then raise exception 'FAIL 7: an ordinary employee can decide'; end if;
  if (hr.my_context(o1) ->> 'can_decide')::boolean is not false then raise exception 'FAIL 7: context flag not false for an ordinary employee'; end if;
  reset role;
  -- the admin hands over to the employee for a week
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.set_delegate(o1, e2, hr.today(), hr.today() + 7);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not hr.can_decide(o1) then raise exception 'FAIL 7: a delegate does not see Approvals'; end if;
  if (hr.my_context(o1) ->> 'can_decide')::boolean is not true then raise exception 'FAIL 7: context flag not true for a delegate'; end if;
  reset role;
  delete from hr.approver_delegate where org_id = o1;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_decide(o1) then raise exception 'FAIL 7: still a delegate after the hand-over was removed'; end if;
  reset role;
  -- a past hand-over does not count
  insert into hr.approver_delegate (org_id, approver_id, delegate_id, from_date, to_date) values (o1, ea, e2, hr.today() - 10, hr.today() - 3);
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_decide(o1) then raise exception 'FAIL 7: an ended hand-over still counts'; end if;
  reset role;
  -- a named approver
  insert into hr.employee_work (org_id, employee_id, leave_approver_id) values (o1, x, e2);
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not hr.can_decide(o1) then raise exception 'FAIL 7: a named approver does not see Approvals'; end if;
  reset role;
  -- someone outside the organisation
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_decide(o4) then raise exception 'FAIL 7: flag true in another organisation'; end if;
  reset role;

  -- ============================================================ 2. device import in steps (organisation four, 700 staff)
  insert into hr.shift (org_id, name, is_default) values (o4, 'General', true);
  insert into hr.employee (org_id, code, full_name, date_of_joining)
    select o4, 'I' || g, 'Import person ' || g, '2025-01-01' from generate_series(1, 700) g;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  imp := hr.start_import(o4, 'march.xlsx', 'Test', '{}');
  j := hr.import_punches(o4, imp, (select jsonb_agg(jsonb_build_object('code', 'I' || g, 'at', '2026-03-02T09:05:00+05:30')) from generate_series(1, 700) g));
  if (j ->> 'new')::int <> 700 then raise exception 'FAIL 2: first chunk added % punches', j ->> 'new'; end if;
  j := hr.import_punches(o4, imp, (select jsonb_agg(jsonb_build_object('code', 'I' || g, 'at', '2026-03-31T09:05:00+05:30')) from generate_series(1, 700) g));
  -- the one-call finish refuses a file this large, and does not close it
  if pg_temp.denied(format('select hr.finish_import(%L, %s)', o4, imp)) is not true then raise exception 'FAIL 2: one-call finish accepted a large file'; end if;
  ms := 0; cnt := 0;
  loop
    t := clock_timestamp();
    j := hr.finish_import_step(o4, imp);
    ms := greatest(ms, extract(epoch from clock_timestamp() - t) * 1000);
    cnt := cnt + 1;
    exit when (j ->> 'done')::boolean or cnt > 10;
  end loop;
  if cnt <> 3 then raise exception 'FAIL 2: finished in % steps (expected 3 for 30 days of 700 staff)', cnt; end if;
  if ms > 4000 then raise exception 'FAIL 2: a step took % ms', ms; end if;
  if (j ->> 'days_done')::int <> 30 or (j ->> 'days_total')::int <> 30 then raise exception 'FAIL 2: progress % of %', j ->> 'days_done', j ->> 'days_total'; end if;
  select count(*) into cnt from hr.attendance where org_id = o4;
  if cnt <> 1400 then raise exception 'FAIL 2: % attendance rows (expected 1400)', cnt; end if;
  if (select status from hr.device_import where id = imp) <> 'done' then raise exception 'FAIL 2: import not closed'; end if;
  j := hr.finish_import_step(o4, imp);
  if (j ->> 'done')::boolean is not true then raise exception 'FAIL 2: a step on a finished import was not done'; end if;
  -- a small file still finishes in one call
  imp2 := hr.start_import(o4, 'tiny.csv', null, '{}');
  perform hr.import_punches(o4, imp2, '[{"code": "I1", "at": "2026-03-03T09:00:00+05:30"}, {"code": "I1", "at": "2026-03-03T18:00:00+05:30"}]'::jsonb);
  perform hr.finish_import(o4, imp2);
  select count(*) into cnt from hr.attendance where employee_id = (select id from hr.employee where org_id = o4 and code = 'I1') and day = '2026-03-03' and status = 'present';
  if cnt <> 1 then raise exception 'FAIL 2: the small file did not become attendance'; end if;
  reset role;
  -- an employee cannot step an import
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.finish_import_step(%L, %s)', o4, imp)) is not true then raise exception 'FAIL 2: an outsider stepped an import'; end if;
  reset role;

  -- ============================================================ clean up
  delete from core.organisation where id in (o1, o3, o4);
  select count(*) into cnt from (
    select org_id from hr.punch where org_id in (o1, o3, o4) union all select org_id from hr.comp_off where org_id in (o1, o3, o4)
    union all select org_id from hr.leave_ledger where org_id in (o1, o3, o4) union all select org_id from hr.attendance where org_id in (o1, o3, o4)
    union all select org_id from hr.leave_day where org_id in (o1, o3, o4) union all select org_id from hr.device_import where org_id in (o1, o3, o4)) q;
  if cnt <> 0 then raise exception 'FAIL 8: % rows left after the organisations were removed', cnt; end if;

  raise notice 'HR_0286_TEST_PASSED';
end $$;

rollback;
