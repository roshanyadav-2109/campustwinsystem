-- Eternity HR, attendance and leave leftovers from phase 2 (0276):
--   1. overnight shifts: punches that cross midnight count to the day the shift started
--   2. device import that fits the 8 second limit for 1,500+ staff: finished in steps
--   3. sandwich rule across separate requests (Friday and Monday asked for separately)
--   4. comp-off expiry: a configurable number of days; the unused part reverses in the ledger
--   5. pro-rated leave credit for people who join part-way through a leave year
--   6. the leave types a new organisation starts with follow its leave year setting
--   7. an Approvals link for named approvers and delegates (a flag in my_context)
-- The functions below replace their 0276 versions. Each was taken from the LIVE
-- definition first (it matched 0276 exactly) and changed only where said.
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 0. columns
alter table hr.leave_type
  add column if not exists comp_off_expiry_days integer check (comp_off_expiry_days is null or comp_off_expiry_days between 1 and 730),
  add column if not exists prorate_joiners      boolean not null default true;

alter table hr.comp_off
  add column if not exists expires_on   date,
  add column if not exists expired_days numeric(4,1),
  add column if not exists expired_at   timestamptz;

-- No foreign key on purpose: the ledger is append-only and a set-null action would be refused.
alter table hr.leave_ledger add column if not exists comp_off_id bigint;
alter table hr.leave_ledger drop constraint if exists leave_ledger_kind_check;
alter table hr.leave_ledger add constraint leave_ledger_kind_check
  check (kind in ('allocation', 'leave', 'reversal', 'adjustment', 'accrual', 'carry_forward', 'lapse', 'encashment', 'comp_off', 'comp_off_expiry', 'opening'));
create index if not exists leave_ledger_comp_off on hr.leave_ledger (comp_off_id) where comp_off_id is not null;
create index if not exists comp_off_expiry_due on hr.comp_off (expires_on) where status = 'approved' and expired_at is null and expires_on is not null;

alter table hr.device_import add column if not exists recomputed_through date;

create index if not exists employee_work_approver on hr.employee_work (org_id, leave_approver_id) where leave_approver_id is not null;

-- ============================================================ 1. overnight shifts
-- A shift whose end time is not after its start time crosses midnight (22:00 to 06:00).
-- The day a punch belongs to: the day before, when that day is a work day on an
-- overnight shift and the punch falls before the middle of the gap between the shift's
-- end and its next start (06:00 and 22:00: before 14:00). Internal.
create or replace function hr.shift_day(p_org uuid, p_employee bigint, p_at timestamptz) returns date
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select l.ld - 1
       from (select (p_at at time zone 'Asia/Kolkata')::date as ld, (p_at at time zone 'Asia/Kolkata')::time as lt) l
       cross join lateral hr.day_plan(p_org, l.ld - 1, l.ld - 1, p_employee) pv
      where pv.plan = 'work' and pv.end_time is not null and pv.end_time <= pv.start_time
        and l.lt < pv.end_time + (pv.start_time - pv.end_time) / 2),
    (p_at at time zone 'Asia/Kolkata')::date)
$$;

-- Same as 0276, with: punches are given to their shift day (see above), late and early
-- exit are measured against the shift's real start and end instants, and punches up to
-- the end of the day after p_to are read (the morning of an overnight shift's last day).
create or replace function hr.recompute_attendance(p_org uuid, p_from date, p_to date, p_employee bigint default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_to < p_from or p_to - p_from > 92 then raise exception 'Choose up to three months at a time'; end if;
  with pl as (select * from hr.day_plan(p_org, p_from - 1, p_to, p_employee)),
  raw as (
    select pu.employee_id, pu.punched_at, pu.source,
           (pu.punched_at at time zone 'Asia/Kolkata')::date as ld,
           (pu.punched_at at time zone 'Asia/Kolkata')::time as lt
    from hr.punch pu
    where pu.org_id = p_org and (p_employee is null or pu.employee_id = p_employee)
      and pu.punched_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
      and pu.punched_at <  ((p_to + 2)::timestamp at time zone 'Asia/Kolkata')),
  asg as (
    select r.employee_id, r.punched_at, r.source,
           case when pv.plan = 'work' and pv.end_time is not null and pv.end_time <= pv.start_time
                     and r.lt < pv.end_time + (pv.start_time - pv.end_time) / 2
                then r.ld - 1 else r.ld end as day
    from raw r left join pl pv on pv.employee_id = r.employee_id and pv.day = r.ld - 1),
  pun as (
    select a.employee_id, a.day,
           min(a.punched_at) as first_in, max(a.punched_at) as last_out,
           bool_or(a.source in ('web', 'qr')) as has_self,
           max(case a.source when 'web' then 3 when 'qr' then 3 when 'import' then 2 else 1 end) as src_rank
    from asg a where a.day between p_from and p_to
    group by 1, 2),
  c as (
    select pun.*, pl.shift_id, pl.plan, pl.start_time, pl.end_time, pl.grace_minutes, pl.half_day_minutes, pl.full_day_minutes,
           (pl.end_time is not null and pl.end_time <= pl.start_time) as overnight,
           case when pun.last_out > pun.first_in and (pun.has_self or pun.last_out - pun.first_in >= interval '1 minute')
                then pun.last_out end as out_at
    from pun left join pl on pl.employee_id = pun.employee_id and pl.day = pun.day),
  d as (
    select c.*, case when c.out_at is not null then round(extract(epoch from c.out_at - c.first_in) / 60)::int end as worked,
           case when c.start_time is not null then (c.day + c.start_time)::timestamp at time zone 'Asia/Kolkata' end as start_ts,
           case when c.end_time is not null
                then ((c.day + case when c.overnight then 1 else 0 end) + c.end_time)::timestamp at time zone 'Asia/Kolkata' end as end_ts
    from c)
  insert into hr.attendance as a (org_id, employee_id, day, check_in, check_out, status, source, shift_id,
                                  worked_minutes, late_minutes, early_exit_minutes, updated_by, updated_at)
  select p_org, d.employee_id, d.day, d.first_in, d.out_at,
         case when d.worked is null then 'present'
              when d.worked >= coalesce(d.full_day_minutes, 480) then 'present'
              when d.worked >= coalesce(d.half_day_minutes, 240) then 'half_day'
              else 'absent' end,
         case d.src_rank when 3 then 'self' when 2 then 'import' else 'device' end,
         d.shift_id, d.worked,
         case when d.plan = 'work' and d.start_ts is not null and d.first_in > d.start_ts + make_interval(mins => d.grace_minutes)
              then round(extract(epoch from d.first_in - d.start_ts) / 60)::int else 0 end,
         case when d.plan = 'work' and d.out_at is not null and d.end_ts is not null
                   and d.out_at < d.end_ts - make_interval(mins => d.grace_minutes)
              then round(extract(epoch from d.end_ts - d.out_at) / 60)::int else 0 end,
         null, now()
  from d
  on conflict (employee_id, day) do update set
    check_in = excluded.check_in, check_out = excluded.check_out, status = excluded.status,
    source = excluded.source, shift_id = excluded.shift_id, worked_minutes = excluded.worked_minutes,
    late_minutes = excluded.late_minutes, early_exit_minutes = excluded.early_exit_minutes,
    updated_by = null, updated_at = now()
  where a.source in ('self', 'device', 'import', 'system') or (a.source = 'manual' and a.status = 'absent' and a.check_in is null);
  get diagnostics n = row_count;
  return n;
end $$;

-- Web check-in and check-out and the QR scan work on the shift day, so a night-shift
-- person checks out at 06:00 against the shift that began the evening before.
create or replace function hr.check_in(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org); v_day date;
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  v_day := hr.shift_day(p_org, v_emp, now());
  if exists (select 1 from hr.punch p where p.employee_id = v_emp
             and p.punched_at >= (v_day::timestamp at time zone 'Asia/Kolkata')
             and hr.shift_day(p_org, v_emp, p.punched_at) = v_day) then
    return;
  end if;
  insert into hr.punch (org_id, employee_id, punched_at, source) values (p_org, v_emp, clock_timestamp(), 'web');
  perform hr.recompute_attendance(p_org, v_day, v_day, v_emp);
end $$;

create or replace function hr.check_out(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org); v_day date;
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  v_day := hr.shift_day(p_org, v_emp, now());
  if not exists (select 1 from hr.punch p where p.employee_id = v_emp
                 and p.punched_at >= (v_day::timestamp at time zone 'Asia/Kolkata')
                 and hr.shift_day(p_org, v_emp, p.punched_at) = v_day) then
    raise exception 'Check in first';
  end if;
  insert into hr.punch (org_id, employee_id, punched_at, source) values (p_org, v_emp, clock_timestamp(), 'web');
  perform hr.recompute_attendance(p_org, v_day, v_day, v_emp);
end $$;

create or replace function hr.qr_punch(p_org uuid, p_point bigint, p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_emp bigint := hr.my_employee(p_org);
  q hr.qr_point;
  w bigint := floor(extract(epoch from now()) / 300)::bigint;
  v_had boolean; v_day date;
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  select * into q from hr.qr_point where id = p_point and org_id = p_org and active;
  if not found or p_code is null or p_code not in (hr.qr_code_value(q.secret, w), hr.qr_code_value(q.secret, w - 1)) then
    raise exception 'This code has expired. Scan the code at the gate again.';
  end if;
  if exists (select 1 from hr.punch where employee_id = v_emp and punched_at > now() - interval '1 minute') then
    return 'already';
  end if;
  v_day := hr.shift_day(p_org, v_emp, now());
  v_had := exists (select 1 from hr.punch p where p.employee_id = v_emp
                   and p.punched_at >= (v_day::timestamp at time zone 'Asia/Kolkata')
                   and hr.shift_day(p_org, v_emp, p.punched_at) = v_day);
  insert into hr.punch (org_id, employee_id, punched_at, source, qr_point_id) values (p_org, v_emp, clock_timestamp(), 'qr', q.id);
  perform hr.recompute_attendance(p_org, v_day, v_day, v_emp);
  return case when v_had then 'out' else 'in' end;
end $$;

-- The signed-in person's attendance for the shift day now (a night shift keeps showing
-- yesterday's row until the shift is over). One row, with empty times when nothing yet.
create or replace function hr.my_today(p_org uuid)
returns table (day date, check_in timestamptz, check_out timestamptz, status text)
language sql stable security definer set search_path = '' as $$
  select d.day, a.check_in, a.check_out, a.status
  from (select hr.shift_day(p_org, hr.my_employee(p_org), now()) as day where hr.my_employee(p_org) is not null) d
  left join hr.attendance a on a.employee_id = hr.my_employee(p_org) and a.day = d.day
$$;

-- ============================================================ 2. device import in steps
-- The old one-call finish stays for small files; a file whose days times staff is large
-- is finished with hr.finish_import_step, a few days at a time (each call well under 8 s).
create or replace function hr.finish_import(p_org uuid, p_import bigint)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_in hr.device_import; v_n int := 0; v_emps int;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can import punches'; end if;
  select * into v_in from hr.device_import where id = p_import and org_id = p_org for update;
  if not found then raise exception 'Import not found'; end if;
  if v_in.status = 'open' and v_in.date_from is not null then
    if v_in.date_to - v_in.date_from > 92 then raise exception 'This file covers more than three months. Import one or two months at a time.'; end if;
    select count(*) into v_emps from hr.employee where org_id = p_org;
    if v_emps * (v_in.date_to - v_in.date_from + 1) > 12000 then
      raise exception 'This file is large. Finish it in steps.';
    end if;
    v_n := hr.recompute_attendance(p_org, v_in.date_from, v_in.date_to);
  end if;
  update hr.device_import set status = 'done', finished_at = now() where id = p_import;
  return v_n;
end $$;

-- Same as 0276, with the employee matching done as joins instead of one look-up per
-- row (the per-row version scanned the staff list for every punch: 2 s for 1,000 rows
-- with 1,600 staff; this takes a fraction of that). Same rules: the device code first,
-- then the employee number, ignoring capital letters.
create or replace function hr.import_punches(p_org uuid, p_import bigint, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_in hr.device_import; v_rows int; v_new int; v_matched int; v_unm jsonb;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can import punches'; end if;
  select * into v_in from hr.device_import where id = p_import and org_id = p_org for update;
  if not found or v_in.status <> 'open' then raise exception 'This import is not open'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Send up to 1000 rows at a time'; end if;

  create temp table if not exists _imp (code text, at timestamptz, employee_id bigint) on commit drop;
  truncate _imp;
  insert into _imp (code, at)
  select btrim(x.code), x.at from jsonb_to_recordset(p_rows) as x(code text, at timestamptz)
  where x.code is not null and btrim(x.code) <> '' and x.at is not null
    and x.at between now() - interval '400 days' and now() + interval '1 day';
  get diagnostics v_rows = row_count;

  update _imp i set employee_id = e.id from hr.employee e where e.org_id = p_org and e.code = i.code;
  update _imp i set employee_id = e.id from hr.employee e
   where i.employee_id is null and e.org_id = p_org and lower(e.code) = lower(i.code);
  update _imp i set employee_id = w.employee_id from hr.employee_work w
   where w.org_id = p_org and lower(w.device_code) = lower(i.code);
  select count(*) into v_matched from _imp where employee_id is not null;
  select coalesce(jsonb_agg(c), '[]') into v_unm from (select distinct code as c from _imp where employee_id is null limit 20) u;

  with ins as (
    insert into hr.punch (org_id, employee_id, punched_at, source, import_id)
    select distinct p_org, i.employee_id, date_trunc('second', i.at), 'import', p_import from _imp i where i.employee_id is not null
    on conflict do nothing returning 1)
  select count(*) into v_new from ins;

  update hr.device_import set
    row_count = row_count + v_rows, matched = matched + v_matched, unmatched = unmatched + (v_rows - v_matched),
    duplicates = duplicates + (v_matched - v_new),
    date_from = least(coalesce(date_from, (select min((at at time zone 'Asia/Kolkata')::date) from _imp)), coalesce((select min((at at time zone 'Asia/Kolkata')::date) from _imp), date_from)),
    date_to   = greatest(coalesce(date_to,   (select max((at at time zone 'Asia/Kolkata')::date) from _imp)), coalesce((select max((at at time zone 'Asia/Kolkata')::date) from _imp), date_to))
  where id = p_import;
  return jsonb_build_object('rows', v_rows, 'matched', v_matched, 'new', v_new, 'unmatched_codes', v_unm);
end $$;

-- One step: works out the next few days of the file (as many as keep a step to about
-- 10,000 employee-days). Call again until "done" is true. Safe to repeat.
create or replace function hr.finish_import_step(p_org uuid, p_import bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_in hr.device_import; v_emps int; v_span int; v_from date; v_to date; v_n int := 0; v_done boolean;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can import punches'; end if;
  select * into v_in from hr.device_import where id = p_import and org_id = p_org for update;
  if not found then raise exception 'Import not found'; end if;
  if v_in.date_from is null or v_in.status = 'done' then
    if v_in.status <> 'done' then update hr.device_import set status = 'done', finished_at = now() where id = p_import; end if;
    return jsonb_build_object('done', true, 'rows', 0, 'days_done', coalesce(v_in.date_to - v_in.date_from + 1, 0),
                              'days_total', coalesce(v_in.date_to - v_in.date_from + 1, 0));
  end if;
  if v_in.date_to - v_in.date_from > 400 then raise exception 'This file covers more than a year. Import a shorter period.'; end if;
  select count(*) into v_emps from hr.employee where org_id = p_org;
  v_span := greatest(1, least(31, 10000 / greatest(v_emps, 1)));
  v_from := coalesce(v_in.recomputed_through + 1, v_in.date_from);
  v_to := least(v_in.date_to, v_from + v_span - 1);
  v_n := hr.recompute_attendance(p_org, v_from, v_to);
  v_done := v_to >= v_in.date_to;
  update hr.device_import set recomputed_through = v_to,
         status = case when v_done then 'done' else status end,
         finished_at = case when v_done then now() else finished_at end
   where id = p_import;
  return jsonb_build_object('done', v_done, 'rows', v_n, 'days_done', v_to - v_in.date_from + 1, 'days_total', v_in.date_to - v_in.date_from + 1);
end $$;

-- ============================================================ 3. sandwich rule across requests
-- The days a request takes, like hr.leave_span, plus: with the sandwich rule, when the
-- last working day before (or the first working day after) the request is a full day of
-- leave in another request of the employee (statuses given), the holidays and week-offs
-- between them count too. Half-day requests never extend. Days already on another
-- request are not counted twice. Internal.
create or replace function hr.leave_span_x(p_org uuid, p_employee bigint, p_sandwich boolean, p_from date, p_to date,
                                           p_half boolean, p_statuses text[], p_exclude bigint default null)
returns table (day date, fraction numeric)
language sql stable security definer set search_path = '' as $$
  with base as (select s.day as d, s.fraction as f from hr.leave_span(p_org, p_employee, p_sandwich, p_from, p_to, p_half) s),
  ends as (select min(b.d) as fw, max(b.d) as lw from base b),
  busy as (
    select ld.day as d, ld.fraction as f
    from ends e
    join hr.leave_day ld on ld.employee_id = p_employee and ld.day between e.fw - 61 and e.lw + 61
    join hr.leave_request r on r.id = ld.request_id and r.status = any (p_statuses) and r.id is distinct from p_exclude
    where e.fw is not null),
  lp as (select q.day as d, q.plan as pl from ends e, hr.day_plan(p_org, e.fw - 60, e.fw - 1, p_employee) q where e.fw is not null),
  rp as (select q.day as d, q.plan as pl from ends e, hr.day_plan(p_org, e.lw + 1, e.lw + 60, p_employee) q where e.lw is not null),
  lwd as (select max(lp.d) as d from lp where lp.pl = 'work'),
  rwd as (select min(rp.d) as d from rp where rp.pl = 'work'),
  lgap as (
    select lp.d from lp, lwd
    where p_sandwich and not p_half and lwd.d is not null and lp.d > lwd.d and lp.pl <> 'work'
      and exists (select 1 from busy b where b.d = lwd.d and b.f = 1)
      and not exists (select 1 from busy b where b.d = lp.d)),
  rgap as (
    select rp.d from rp, rwd
    where p_sandwich and not p_half and rwd.d is not null and rp.d < rwd.d and rp.pl <> 'work'
      and exists (select 1 from busy b where b.d = rwd.d and b.f = 1)
      and not exists (select 1 from busy b where b.d = rp.d))
  select b.d, b.f from base b
  union all select g.d, 1::numeric from lgap g
  union all select g.d, 1::numeric from rgap g
$$;

-- Same as 0276, except: a request that is changed by the system when it is decided may
-- have its day count updated (the decision step below sets hr.leave_recalc for that).
create or replace function hr.leave_request_check()
returns trigger language plpgsql security definer set search_path = '' as $$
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
end $$;

create or replace function hr.leave_request_days() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into hr.leave_day (request_id, org_id, employee_id, day, fraction)
  select new.id, new.org_id, new.employee_id, s.day, s.fraction
  from hr.leave_span_x(new.org_id, new.employee_id,
                       (select t.sandwich_rule from hr.leave_type t where t.id = new.leave_type_id),
                       new.from_date, new.to_date, new.half_day, array['pending', 'approved'], new.id) s;
  return new;
end $$;

-- Same as 0276, except for a type with the sandwich rule: at approval the weekend
-- between two separate requests is charged to the request approved second (a
-- neighbour counts only once it is approved), so the days and the balance check use
-- the position at the time of the decision.
create or replace function hr.decide_leave(p_request bigint, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r hr.leave_request; t hr.leave_type; v_owner boolean; v_bal numeric; v_year int; v_new numeric;
begin
  select * into r from hr.leave_request where id = p_request for update;
  if not found then raise exception 'Leave request not found'; end if;
  if not hr.can_approve(r.org_id, r.employee_id, r.created_at) then raise exception 'You cannot decide this request'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been decided'; end if;
  select exists (select 1 from core.membership m where m.org_id = r.org_id and m.user_id = auth.uid() and m.role = 'owner')
         or hr.is_platform_owner() into v_owner;
  if exists (select 1 from hr.employee e where e.id = r.employee_id and e.user_id = auth.uid()) and not v_owner then
    raise exception 'You cannot decide your own leave request';
  end if;
  if p_note is not null and char_length(p_note) > 500 then raise exception 'Note is too long'; end if;

  if p_approve then
    select * into t from hr.leave_type where id = r.leave_type_id;
    if t.sandwich_rule then
      select coalesce(sum(s.fraction), 0) into v_new
        from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day, array['approved'], r.id) s;
      if v_new > 0 then
        perform set_config('hr.leave_recalc', '1', true);
        delete from hr.leave_day where request_id = r.id;
        insert into hr.leave_day (request_id, org_id, employee_id, day, fraction)
        select r.id, r.org_id, r.employee_id, s.day, s.fraction
          from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day, array['approved'], r.id) s;
        update hr.leave_request set days = v_new where id = r.id;
        perform set_config('hr.leave_recalc', '', true);
        r.days := v_new;
      end if;
    end if;
    v_year := hr.leave_year(t.cycle_start_month, r.from_date);
    if t.is_paid and not t.allow_negative then
      select coalesce(sum(days), 0) into v_bal from hr.leave_ledger
       where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = v_year;
      if v_bal < r.days then
        raise exception 'Not enough % balance: % day(s) left, % requested', t.name, v_bal, r.days;
      end if;
    end if;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by)
    values (r.org_id, r.employee_id, r.leave_type_id, v_year, -r.days, 'leave', r.id, auth.uid());
  end if;
  update hr.leave_request
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = r.id;
end $$;

-- ============================================================ 4. comp-off expiry
-- Approving a comp-off sets when it expires (the day worked plus the type's number of
-- days; none = never). Each night the unused part of every expired credit comes off
-- the balance as a 'comp_off_expiry' ledger entry. Credits are used oldest first.
create or replace function hr.decide_comp_off(p_request bigint, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c hr.comp_off; v_owner boolean; t hr.leave_type;
begin
  select * into c from hr.comp_off where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  if not hr.can_approve(c.org_id, c.employee_id, c.created_at) then raise exception 'You cannot decide this request'; end if;
  if c.status <> 'pending' then raise exception 'This request has already been decided'; end if;
  select exists (select 1 from core.membership m where m.org_id = c.org_id and m.user_id = auth.uid() and m.role = 'owner')
         or hr.is_platform_owner() into v_owner;
  if c.employee_id = hr.my_employee(c.org_id) and not v_owner then raise exception 'You cannot decide your own request'; end if;
  if p_note is not null and char_length(p_note) > 500 then raise exception 'Note is too long'; end if;
  if p_approve then
    select * into t from hr.leave_type where org_id = c.org_id and active and is_comp_off order by id limit 1;
    if not found then raise exception 'Your organisation has not set up a comp-off leave type'; end if;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, comp_off_id, created_by)
    values (c.org_id, c.employee_id, t.id, hr.leave_year(t.cycle_start_month, hr.today()), c.days, 'comp_off',
            'Comp-off for ' || to_char(c.worked_on, 'DD Mon YYYY'), c.id, auth.uid());
    update hr.comp_off set expires_on = case when t.comp_off_expiry_days is not null then c.worked_on + t.comp_off_expiry_days end
     where id = c.id;
  end if;
  update hr.comp_off set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '') where id = c.id;
end $$;

-- Internal: p_org null = every organisation (the nightly job). Returns the entries added.
create or replace function hr.expire_comp_off_core(p_org uuid, p_as_of date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_as date := coalesce(p_as_of, hr.today()); v_n integer;
begin
  perform pg_advisory_xact_lock(hashtext('hr.compoff.expiry.' || coalesce(p_org::text, 'all')));
  with grp as (
    select distinct l.org_id, l.employee_id, l.leave_type_id, l.year
    from hr.comp_off c
    join hr.leave_ledger l on l.comp_off_id = c.id and l.kind = 'comp_off'
    where c.status = 'approved' and c.expired_at is null and c.expires_on is not null and c.expires_on < v_as
      and (p_org is null or c.org_id = p_org)),
  bal as (
    select g.*, (select coalesce(sum(x.days), 0) from hr.leave_ledger x
                  where x.employee_id = g.employee_id and x.leave_type_id = g.leave_type_id and x.year = g.year) as b
    from grp g),
  live as (
    select l.org_id, l.employee_id, l.leave_type_id, l.year, c.id as cid, l.days as credit, c.expires_on,
           sum(l.days) over (partition by l.employee_id, l.leave_type_id, l.year
                             order by coalesce(c.worked_on, date '1900-01-01'), l.id) as cum
    from hr.leave_ledger l
    left join hr.comp_off c on c.id = l.comp_off_id
    join grp g on g.employee_id = l.employee_id and g.leave_type_id = l.leave_type_id and g.year = l.year
    where l.kind = 'comp_off' and (c.id is null or c.expired_at is null)),
  tot as (select lv.employee_id, lv.leave_type_id, lv.year, sum(lv.credit) as s from live lv group by 1, 2, 3),
  amt as (
    select lv.*, least(lv.credit, greatest(0, lv.cum - greatest(0, t.s - b.b))) as rem
    from live lv
    join tot t on t.employee_id = lv.employee_id and t.leave_type_id = lv.leave_type_id and t.year = lv.year
    join bal b on b.employee_id = lv.employee_id and b.leave_type_id = lv.leave_type_id and b.year = lv.year
    where lv.cid is not null and lv.expires_on < v_as),
  ins as (
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, comp_off_id, created_by)
    select a.org_id, a.employee_id, a.leave_type_id, a.year, -a.rem, 'comp_off_expiry', 'Comp-off expired on ' || to_char(a.expires_on, 'DD Mon YYYY'), a.cid, null
    from amt a where a.rem > 0
    returning 1),
  mark as (
    update hr.comp_off c set expired_at = now(), expired_days = coalesce((select sum(a.rem) from amt a where a.cid = c.id), 0)
    where c.id in (select a.cid from amt a)
    returning 1)
  select count(*) into v_n from ins;
  return coalesce(v_n, 0);
end $$;

-- For an HR admin: expire this organisation's comp-offs now.
create or replace function hr.expire_comp_off(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can expire comp-off'; end if;
  return hr.expire_comp_off_core(p_org, null);
end $$;

-- Same as the live version (0276 with 0284's opening balances); credited now also counts the
-- comp-off expiry entries, so credited - used = remaining.
create or replace function hr.leave_balances(p_org uuid, p_employee bigint, p_on date default null)
returns table (leave_type_id bigint, code text, name text, is_paid boolean, year integer,
               credited numeric, used numeric, remaining numeric)
language sql stable security definer set search_path = '' as $$
  select t.id, t.code, t.name, t.is_paid, y.yr,
         coalesce(sum(l.days) filter (where l.kind in ('allocation', 'accrual', 'carry_forward', 'comp_off', 'comp_off_expiry', 'opening') or (l.kind = 'adjustment' and l.days > 0)), 0)::numeric,
         coalesce(-sum(l.days) filter (where l.kind in ('leave', 'reversal')), 0)::numeric,
         coalesce(sum(l.days), 0)::numeric
  from hr.leave_type t
  cross join lateral (select hr.leave_year(t.cycle_start_month, coalesce(p_on, hr.today())) as yr) y
  left join hr.leave_ledger l on l.employee_id = p_employee and l.leave_type_id = t.id and l.year = y.yr
  where t.org_id = p_org and t.active and hr.leave_eligible(t.id, p_employee)
    and (hr.can_see_employee(p_org, p_employee) or hr.can_approve(p_org, p_employee))
  group by t.id, t.code, t.name, t.is_paid, y.yr
  order by t.name
$$;

-- ============================================================ 5. pro-rated credit for joiners
-- Same as 0276, except a person who joined inside the leave year gets the share of the
-- year they are employed for (by days, in steps of half a day), when the type has
-- prorate_joiners (the default). Someone who has not joined by the year's end gets
-- nothing for that year. Run it again after new joiners: it only adds what is missing.
create or replace function hr.allocate_year(p_org uuid, p_year int)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can allocate leave'; end if;
  if p_year not between 2000 and 2100 then raise exception 'Invalid year'; end if;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
  select p_org, e.id, t.id, p_year, x.credit, 'allocation',
         case when x.part then 'Yearly allocation, pro-rated from ' || to_char(e.date_of_joining, 'DD Mon YYYY') else 'Yearly allocation' end,
         auth.uid()
  from hr.employee e
  cross join hr.leave_type t
  cross join lateral (
    select make_date(p_year, t.cycle_start_month, 1) as cs,
           (make_date(p_year, t.cycle_start_month, 1) + interval '1 year')::date - 1 as ce) c
  cross join lateral (
    select (t.prorate_joiners and e.date_of_joining is not null and e.date_of_joining > c.cs) as part,
           case when t.prorate_joiners and e.date_of_joining is not null and e.date_of_joining > c.cs
                then round(t.annual_quota * (c.ce - e.date_of_joining + 1)::numeric / (c.ce - c.cs + 1) * 2) / 2
                else t.annual_quota end as credit) x
  where e.org_id = p_org and e.status <> 'left'
    and t.org_id = p_org and t.active and t.annual_quota > 0 and t.accrual = 'yearly'
    and (e.date_of_joining is null or e.date_of_joining <= c.ce)
    and x.credit > 0
    and hr.leave_eligible(t.id, e.id)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ============================================================ 6. leave types follow the leave year
-- The month a leave year starts in, from the organisation's setting (null when it has none).
create or replace function hr.leave_start_month(p_org uuid) returns smallint
language sql stable security definer set search_path = '' as $$
  select case s.leave_year when 'calendar' then 1 when 'financial' then coalesce(s.fy_start_month, 4) when 'academic' then 6 end::smallint
  from hr.settings s where s.org_id = p_org
$$;

-- The four types a new organisation starts with take the organisation's leave year.
create or replace function hr.leave_type_seed_year() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m smallint;
begin
  if new.cycle_start_month = 1
     and (new.code, new.name) in (('CL', 'Casual leave'), ('SL', 'Sick leave'), ('EL', 'Earned leave'), ('LWP', 'Leave without pay')) then
    m := hr.leave_start_month(new.org_id);
    if m is not null then new.cycle_start_month := m; end if;
  end if;
  return new;
end $$;
drop trigger if exists leave_type_seed_year on hr.leave_type;
create trigger leave_type_seed_year before insert on hr.leave_type for each row execute function hr.leave_type_seed_year();

-- Changing the organisation's leave year moves the types that followed it and have no
-- history yet (types with ledger entries keep their year: moving it would shift balances).
create or replace function hr.settings_leave_year_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m_old smallint; m_new smallint;
begin
  m_new := hr.leave_start_month(new.org_id);
  m_old := case old.leave_year when 'calendar' then 1 when 'financial' then coalesce(old.fy_start_month, 4) when 'academic' then 6 end;
  if m_new is not null and m_old is not null and m_new <> m_old then
    update hr.leave_type t set cycle_start_month = m_new
     where t.org_id = new.org_id and t.cycle_start_month = m_old
       and not exists (select 1 from hr.leave_ledger l where l.leave_type_id = t.id);
  end if;
  return new;
end $$;
drop trigger if exists settings_leave_year_follow on hr.settings;
create trigger settings_leave_year_follow after update of leave_year, fy_start_month on hr.settings
  for each row execute function hr.settings_leave_year_follow();

-- Organisations that already exist: the seeded types with no history yet move to the
-- organisation's leave year (the owner's demo organisation is left alone).
update hr.leave_type t set cycle_start_month = hr.leave_start_month(t.org_id)
 where t.cycle_start_month = 1 and hr.leave_start_month(t.org_id) is not null and hr.leave_start_month(t.org_id) <> 1
   and (t.code, t.name) in (('CL', 'Casual leave'), ('SL', 'Sick leave'), ('EL', 'Earned leave'), ('LWP', 'Leave without pay'))
   and not exists (select 1 from hr.leave_ledger l where l.leave_type_id = t.id)
   and not exists (select 1 from core.organisation o where o.id = t.org_id and o.name = 'Sample — Demo School HR');

-- ============================================================ 7. Approvals link for named approvers and delegates
-- True for a named leave approver, or someone an approver has handed over to (now or
-- in the future). Managers and HR admins already have the Approvals link.
create or replace function hr.can_decide(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    exists (select 1 from hr.employee_work w where w.org_id = p_org and w.leave_approver_id = hr.my_employee(p_org))
    or exists (select 1 from hr.approver_delegate d where d.org_id = p_org and d.delegate_id = hr.my_employee(p_org) and d.to_date >= hr.today()),
    false)
$$;

-- Add the flag to my_context, taking whatever the live definition is now.
do $mc$
declare d text;
begin
  select pg_get_functiondef('hr.my_context(uuid)'::regprocedure) into d;
  if d not like '%can_decide%' and d like '%''is_admin'', hr.is_admin(p_org),%' then
    d := replace(d, '''is_admin'', hr.is_admin(p_org),', '''is_admin'', hr.is_admin(p_org), ''can_decide'', hr.can_decide(p_org),');
    execute d;
  end if;
end $mc$;

-- ============================================================ 8. grants and nightly job
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'hr'::regnamespace
             and p.proname in ('shift_day', 'my_today', 'finish_import', 'finish_import_step', 'import_punches', 'leave_span_x', 'expire_comp_off_core', 'expire_comp_off',
                               'leave_start_month', 'leave_type_seed_year', 'settings_leave_year_follow', 'can_decide')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname in ('shift_day', 'leave_span_x', 'expire_comp_off_core', 'leave_type_seed_year', 'settings_leave_year_follow') then
      execute format('revoke all on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $g$;
grant execute on function hr.check_in(uuid), hr.check_out(uuid), hr.qr_punch(uuid, bigint, text), hr.decide_leave(bigint, boolean, text),
  hr.decide_comp_off(bigint, boolean, text), hr.leave_balances(uuid, bigint, date), hr.allocate_year(uuid, int) to authenticated, service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin perform cron.unschedule('hr-comp-off-expiry'); exception when others then null; end;
    perform cron.schedule('hr-comp-off-expiry', '30 19 * * *', 'select hr.expire_comp_off_core(null);');
  end if;
end $cron$;

commit;

notify pgrst, 'reload schema';
