-- Eternity HR phase 2: shifts and rosters, punches (web, QR, device import),
-- attendance worked out from punches, regularisation requests, leave rules
-- (cycles, accrual, carry-forward, encashment, vacation staff, half days,
-- sandwich rule, comp-off), holiday calendars per location, approvals with
-- delegation and escalation, and the monthly attendance summary payroll reads.
--
-- Everything is additive: the 0054 functions keep their signatures, old
-- inserts (a holiday without a calendar, a leave type with the old columns, a
-- leave request with days = 0) still work, hr.leave_balance keeps its columns.
-- Idempotent: safe to run twice.

begin;

-- ============================================================ 0. small helpers
-- Leave cycle a day falls in, named by the calendar year the cycle starts in.
-- Start month 1 = calendar year, 4 = financial year, 6 = a June academic year.
create or replace function hr.leave_year(p_start_month integer, p_day date) returns integer
language sql immutable as $$
  select case when extract(month from p_day)::int >= p_start_month
              then extract(year from p_day)::int else extract(year from p_day)::int - 1 end
$$;

-- ============================================================ 1. holiday calendars
create table if not exists hr.holiday_calendar (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  location_id bigint,
  is_default  boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);
create unique index if not exists holiday_calendar_one_default on hr.holiday_calendar (org_id) where is_default;
create index if not exists holiday_calendar_location on hr.holiday_calendar (org_id, location_id) where location_id is not null;

do $fk$
begin
  if to_regclass('hr.location') is not null
     and exists (select 1 from pg_constraint where conrelid = 'hr.location'::regclass and contype in ('u', 'p')
                 and pg_get_constraintdef(oid) ilike '%(org_id, id)%')
     and not exists (select 1 from pg_constraint where conname = 'holiday_calendar_location_fk' and conrelid = 'hr.holiday_calendar'::regclass) then
    alter table hr.holiday_calendar add constraint holiday_calendar_location_fk
      foreign key (org_id, location_id) references hr.location (org_id, id) on delete set null (location_id);
  end if;
end $fk$;

alter table hr.holiday add column if not exists calendar_id bigint;

insert into hr.holiday_calendar (org_id, name, is_default)
select distinct h.org_id, 'Default', true from hr.holiday h
where not exists (select 1 from hr.holiday_calendar c where c.org_id = h.org_id and c.is_default)
on conflict do nothing;
update hr.holiday h set calendar_id = c.id
  from hr.holiday_calendar c where c.org_id = h.org_id and c.is_default and h.calendar_id is null;

-- A holiday added the old way (no calendar) goes into the organisation's default calendar.
create or replace function hr.holiday_fill() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.calendar_id is null then
    select c.id into new.calendar_id from hr.holiday_calendar c where c.org_id = new.org_id and c.is_default;
    if new.calendar_id is null then
      insert into hr.holiday_calendar (org_id, name, is_default) values (new.org_id, 'Default', true)
      on conflict do nothing;
      select c.id into new.calendar_id from hr.holiday_calendar c where c.org_id = new.org_id and c.is_default;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists holiday_fill on hr.holiday;
create trigger holiday_fill before insert on hr.holiday for each row execute function hr.holiday_fill();

do $h$
declare c record;
begin
  if not exists (select 1 from pg_constraint where conname = 'holiday_calendar_fk' and conrelid = 'hr.holiday'::regclass) then
    alter table hr.holiday add constraint holiday_calendar_fk
      foreign key (org_id, calendar_id) references hr.holiday_calendar (org_id, id) on delete cascade;
  end if;
  alter table hr.holiday alter column calendar_id set not null;
  -- one holiday per date per calendar (was: per organisation)
  alter table hr.holiday drop constraint if exists holiday_org_id_day_key;
  if not exists (select 1 from pg_constraint where conname = 'holiday_calendar_id_day_key' and conrelid = 'hr.holiday'::regclass) then
    alter table hr.holiday add constraint holiday_calendar_id_day_key unique (calendar_id, day);
  end if;
end $h$;
create index if not exists holiday_org_day on hr.holiday (org_id, day);

-- ============================================================ 2. per-employee work settings
-- Kept in its own table so the employee master (phase 1) stays untouched.
create table if not exists hr.employee_work (
  org_id              uuid   not null references core.organisation(id) on delete cascade,
  employee_id         bigint not null,
  vacation_staff      boolean not null default false,
  holiday_calendar_id bigint,
  leave_approver_id   bigint,
  device_code         text check (device_code is null or char_length(btrim(device_code)) between 1 and 40),
  primary key (org_id, employee_id),
  foreign key (org_id, employee_id)        references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, holiday_calendar_id) references hr.holiday_calendar (org_id, id) on delete set null (holiday_calendar_id),
  foreign key (org_id, leave_approver_id)  references hr.employee (org_id, id) on delete set null (leave_approver_id),
  check (leave_approver_id is null or leave_approver_id <> employee_id)
);
create unique index if not exists employee_work_device on hr.employee_work (org_id, lower(device_code)) where device_code is not null;

-- ============================================================ 3. shifts and rosters
create table if not exists hr.shift (
  id               bigint generated always as identity primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 60),
  start_time       time not null default '09:00',
  end_time         time not null default '18:00',
  grace_minutes    integer not null default 10 check (grace_minutes between 0 and 120),
  half_day_minutes integer not null default 240 check (half_day_minutes between 30 and 1440),
  full_day_minutes integer not null default 480 check (full_day_minutes between 30 and 1440),
  week_offs        smallint[] not null default '{0}' check (week_offs <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  is_default       boolean not null default false,
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id),
  check (half_day_minutes <= full_day_minutes)
);
create unique index if not exists shift_one_default on hr.shift (org_id) where is_default;

-- Standing assignment: the latest row on or before a day applies.
create table if not exists hr.shift_assignment (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  shift_id    bigint not null,
  from_date   date not null,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (employee_id, from_date),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, shift_id)    references hr.shift (org_id, id) on delete cascade
);

-- Day-by-day roster for rotating shifts. shift_id null = a day off. Beats the standing assignment.
create table if not exists hr.roster_entry (
  org_id      uuid   not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  day         date   not null,
  shift_id    bigint,
  primary key (employee_id, day),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, shift_id)    references hr.shift (org_id, id) on delete cascade
);
create index if not exists roster_entry_org_day on hr.roster_entry (org_id, day);

-- ============================================================ 4. punches, imports, QR points
create table if not exists hr.device_import (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  file_name   text check (file_name is null or char_length(file_name) <= 200),
  label       text check (label is null or char_length(label) <= 80),
  mapping     jsonb not null default '{}',
  row_count   integer not null default 0,
  matched     integer not null default 0,
  unmatched   integer not null default 0,
  duplicates  integer not null default 0,
  date_from   date,
  date_to     date,
  status      text not null default 'open' check (status in ('open', 'done')),
  imported_by uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  unique (org_id, id)
);

create table if not exists hr.punch (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  punched_at  timestamptz not null,
  source      text not null check (source in ('web', 'qr', 'device', 'import')),
  import_id   bigint,
  qr_point_id bigint,
  created_at  timestamptz not null default now(),
  unique (employee_id, punched_at, source),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, import_id)   references hr.device_import (org_id, id) on delete set null (import_id)
);
create index if not exists punch_org_time on hr.punch (org_id, punched_at);

create table if not exists hr.qr_point (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  secret     text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, name),
  unique (org_id, id)
);

-- ============================================================ 5. attendance, widened
alter table hr.attendance
  add column if not exists shift_id           bigint,
  add column if not exists worked_minutes     integer check (worked_minutes is null or worked_minutes >= 0),
  add column if not exists late_minutes       integer not null default 0 check (late_minutes >= 0),
  add column if not exists early_exit_minutes integer not null default 0 check (early_exit_minutes >= 0);
alter table hr.attendance drop constraint if exists attendance_status_check;
alter table hr.attendance add constraint attendance_status_check
  check (status in ('present', 'absent', 'half_day', 'on_leave', 'holiday', 'week_off', 'on_duty'));
alter table hr.attendance drop constraint if exists attendance_source_check;
alter table hr.attendance add constraint attendance_source_check
  check (source in ('self', 'manual', 'device', 'import', 'regularisation', 'system'));

create table if not exists hr.regularisation (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  employee_id    bigint not null,
  day            date not null,
  in_time        time,
  out_time       time,
  new_status     text not null default 'present' check (new_status in ('present', 'half_day', 'on_duty')),
  reason         text not null check (char_length(btrim(reason)) between 1 and 300),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by     uuid references auth.users(id) on delete set null,
  decided_at     timestamptz,
  decision_note  text check (decision_note is null or char_length(decision_note) <= 500),
  created_at     timestamptz not null default now(),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade,
  check (out_time is null or in_time is null or out_time > in_time)
);
create unique index if not exists regularisation_one_pending on hr.regularisation (employee_id, day) where status = 'pending';
create index if not exists regularisation_org_status on hr.regularisation (org_id, status, created_at);

-- ============================================================ 6. leave rules
alter table hr.leave_type
  add column if not exists cycle_start_month smallint not null default 1 check (cycle_start_month between 1 and 12),
  add column if not exists accrual           text not null default 'yearly' check (accrual in ('yearly', 'monthly', 'per_days_worked')),
  add column if not exists accrual_per_days  integer check (accrual_per_days is null or accrual_per_days between 1 and 366),
  add column if not exists accrual_days      numeric(4,2) check (accrual_days is null or accrual_days > 0),
  add column if not exists carry_forward     boolean not null default false,
  add column if not exists carry_forward_cap numeric(5,1) check (carry_forward_cap is null or carry_forward_cap >= 0),
  add column if not exists encashable        boolean not null default false,
  add column if not exists half_day_allowed  boolean not null default true,
  add column if not exists sandwich_rule     boolean not null default false,
  add column if not exists only_gender       text check (only_gender is null or only_gender in ('female', 'male')),
  add column if not exists only_employment   text[],
  add column if not exists applies_to        text not null default 'all' check (applies_to in ('all', 'vacation', 'non_vacation')),
  add column if not exists is_comp_off       boolean not null default false;
alter table hr.leave_type drop constraint if exists leave_type_accrual_rule;
alter table hr.leave_type add constraint leave_type_accrual_rule
  check (accrual <> 'per_days_worked' or (accrual_per_days is not null and accrual_days is not null));

-- The ledger takes fractional accruals and new kinds of entry.
drop view if exists hr.leave_balance;
alter table hr.leave_ledger alter column days type numeric(7,2);
alter table hr.leave_ledger drop constraint if exists leave_ledger_kind_check;
alter table hr.leave_ledger add constraint leave_ledger_kind_check
  check (kind in ('allocation', 'leave', 'reversal', 'adjustment', 'accrual', 'carry_forward', 'lapse', 'encashment', 'comp_off'));
create unique index if not exists leave_ledger_one_year_end
  on hr.leave_ledger (employee_id, leave_type_id, year, kind) where kind in ('carry_forward', 'lapse');
create view hr.leave_balance with (security_invoker = true) as
  select org_id, employee_id, leave_type_id, year, sum(days)::numeric(7,2) as balance
  from hr.leave_ledger
  group by org_id, employee_id, leave_type_id, year;

-- One row per day taken, so calendars and the monthly summary never re-derive it.
create table if not exists hr.leave_day (
  request_id  bigint not null references hr.leave_request(id) on delete cascade,
  org_id      uuid   not null references core.organisation(id) on delete cascade,
  employee_id bigint not null,
  day         date   not null,
  fraction    numeric(2,1) not null check (fraction in (0.5, 1)),
  primary key (request_id, day),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists leave_day_employee on hr.leave_day (employee_id, day);
create index if not exists leave_day_org_day  on hr.leave_day (org_id, day);

-- Backfill for requests made before this migration: the days they were already counted on.
insert into hr.leave_day (request_id, org_id, employee_id, day, fraction)
select r.id, r.org_id, r.employee_id, g::date, case when r.half_day then 0.5 else 1 end
from hr.leave_request r
cross join lateral generate_series(r.from_date::timestamp, r.to_date::timestamp, interval '1 day') g
where not exists (select 1 from hr.leave_day d where d.request_id = r.id)
on conflict do nothing;

create table if not exists hr.comp_off (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  employee_id   bigint not null,
  worked_on     date not null,
  days          numeric(2,1) not null default 1 check (days in (0.5, 1)),
  reason        text not null check (char_length(btrim(reason)) between 1 and 300),
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by    uuid references auth.users(id) on delete set null,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  created_at    timestamptz not null default now(),
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create unique index if not exists comp_off_one_per_day on hr.comp_off (employee_id, worked_on) where status in ('pending', 'approved');
create index if not exists comp_off_org_status on hr.comp_off (org_id, status, created_at);

-- ============================================================ 7. approvals: delegation and escalation
create table if not exists hr.approver_delegate (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  approver_id bigint not null,
  delegate_id bigint not null,
  from_date   date not null,
  to_date     date not null,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  foreign key (org_id, approver_id) references hr.employee (org_id, id) on delete cascade,
  foreign key (org_id, delegate_id) references hr.employee (org_id, id) on delete cascade,
  check (approver_id <> delegate_id),
  check (to_date >= from_date and to_date - from_date <= 366)
);
create index if not exists approver_delegate_delegate on hr.approver_delegate (delegate_id, from_date, to_date);

create table if not exists hr.approval_setting (
  org_id              uuid primary key references core.organisation(id) on delete cascade,
  escalate_after_days integer not null default 3 check (escalate_after_days between 0 and 30)
);

-- ============================================================ 8. planning core (internal)
-- One row per employee per day in the range, from the day the employee joined to
-- the day they left: the shift in force, and whether the day is a working day,
-- a week-off or a holiday. Order of rules: holiday, roster entry, shift week-offs,
-- (no shift: the organisation's week-offs from hr.settings, else Sunday). Internal: callers must do their own access check.
create or replace function hr.day_plan(p_org uuid, p_from date, p_to date, p_employee bigint default null)
returns table (employee_id bigint, day date, shift_id bigint, plan text, holiday_name text,
               start_time time, end_time time, grace_minutes integer, half_day_minutes integer, full_day_minutes integer)
language sql stable security definer set search_path = '' as $$
  with cal as (select c.id from hr.holiday_calendar c where c.org_id = p_org and c.is_default limit 1),
       ds  as (select s.id from hr.shift s where s.org_id = p_org and s.is_default and s.active limit 1),
       stg as (select g.week_offs from hr.settings g where g.org_id = p_org)
  select e.id, d.day, s.id,
         case when h.id is not null then 'holiday'
              when r.employee_id is not null then case when r.shift_id is null then 'week_off' else 'work' end
              when s.id is not null then case when extract(dow from d.day)::smallint = any (s.week_offs) then 'week_off' else 'work' end
              when extract(dow from d.day)::smallint = any (coalesce((select g.week_offs from stg g), '{0}'::smallint[])) then 'week_off'
              else 'work' end,
         h.name, s.start_time, s.end_time, s.grace_minutes, s.half_day_minutes, s.full_day_minutes
  from hr.employee e
  left join hr.employee_work w on w.employee_id = e.id
  cross join lateral (select g::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
  left join hr.roster_entry r on r.employee_id = e.id and r.day = d.day
  left join lateral (select a.shift_id from hr.shift_assignment a
                     where a.employee_id = e.id and a.from_date <= d.day order by a.from_date desc limit 1) a on true
  left join ds on true
  left join hr.shift s on s.id = case when r.employee_id is not null then r.shift_id else coalesce(a.shift_id, ds.id) end
  left join cal on true
  left join hr.holiday h on h.org_id = p_org and h.day = d.day and h.calendar_id = coalesce(
        w.holiday_calendar_id,
        (select c2.id from hr.holiday_calendar c2 where c2.org_id = p_org and c2.location_id is not null and c2.location_id = e.location_id limit 1),
        cal.id)
  where e.org_id = p_org and (p_employee is null or e.id = p_employee)
    and p_to >= p_from and p_to - p_from <= 400
    and (e.date_of_joining is null or d.day >= e.date_of_joining)
    and (e.date_of_leaving is null or d.day <= e.date_of_leaving)
$$;

-- The days a leave request takes: working days only; with the sandwich rule the
-- holidays and week-offs between the first and last working day count too.
create or replace function hr.leave_span(p_org uuid, p_employee bigint, p_sandwich boolean, p_from date, p_to date, p_half boolean)
returns table (day date, fraction numeric)
language sql stable security definer set search_path = '' as $$
  with d as (select * from hr.day_plan(p_org, p_from, p_to, p_employee)),
       w as (select min(d2.day) as fw, max(d2.day) as lw from d d2 where d2.plan = 'work')
  select d.day, (case when p_half then 0.5 else 1 end)::numeric
  from d cross join w
  where d.plan = 'work' or (p_sandwich and w.fw is not null and d.day between w.fw and w.lw)
$$;

create or replace function hr.leave_eligible(p_type bigint, p_employee bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from hr.leave_type t
    join hr.employee e on e.org_id = t.org_id and e.id = p_employee
    left join hr.employee_work w on w.employee_id = e.id
    where t.id = p_type
      and (t.applies_to = 'all' or (t.applies_to = 'vacation') = coalesce(w.vacation_staff, false))
      and (t.only_gender is null or t.only_gender = e.gender)
      and (t.only_employment is null or e.employment_type = any (t.only_employment)))
$$;

-- ============================================================ 9. who may approve
-- The approver of an employee: the named approver, else the manager.
create or replace function hr.approver_of(p_employee bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(w.leave_approver_id, e.manager_id)
  from hr.employee e left join hr.employee_work w on w.employee_id = e.id
  where e.id = p_employee
$$;

-- May the signed-in person decide a request of this employee? HR admins always;
-- the employee's approver; someone the approver has delegated to for today;
-- and, once a request has waited longer than the organisation's escalation
-- period (p_since = when it was made), the approver's own approver.
create or replace function hr.can_approve(p_org uuid, p_employee bigint, p_since timestamptz default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from hr.employee e where e.id = p_employee and e.org_id = p_org)
     and hr.subscribed(p_org)
     and (
       hr.is_admin(p_org)
       or (hr.my_employee(p_org) is not null and (
            hr.approver_of(p_employee) = hr.my_employee(p_org)
            or exists (select 1 from hr.approver_delegate d
                       where d.org_id = p_org and d.delegate_id = hr.my_employee(p_org)
                         and d.approver_id = hr.approver_of(p_employee)
                         and hr.today() between d.from_date and d.to_date)
            or (p_since is not null
                and p_since < now() - make_interval(days => coalesce((select s.escalate_after_days from hr.approval_setting s where s.org_id = p_org), 3))
                and coalesce((select s.escalate_after_days from hr.approval_setting s where s.org_id = p_org), 3) > 0
                and hr.approver_of(hr.approver_of(p_employee)) = hr.my_employee(p_org)))))
$$;

-- ============================================================ 10. attendance from punches
-- Works out attendance rows for employees' days from their punches (first = in,
-- last = out). Rows an HR person marked by hand or an approved fix are never
-- overwritten (a manual "absent" with no times can still be turned into present
-- by a later punch, as before). Internal.
create or replace function hr.recompute_attendance(p_org uuid, p_from date, p_to date, p_employee bigint default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_to < p_from or p_to - p_from > 92 then raise exception 'Choose up to three months at a time'; end if;
  with pun as (
    select pu.employee_id, (pu.punched_at at time zone 'Asia/Kolkata')::date as day,
           min(pu.punched_at) as first_in, max(pu.punched_at) as last_out,
           bool_or(pu.source in ('web', 'qr')) as has_self,
           max(case pu.source when 'web' then 3 when 'qr' then 3 when 'import' then 2 else 1 end) as src_rank
    from hr.punch pu
    where pu.org_id = p_org and (p_employee is null or pu.employee_id = p_employee)
      and pu.punched_at >= (p_from::timestamp at time zone 'Asia/Kolkata')
      and pu.punched_at <  ((p_to + 1)::timestamp at time zone 'Asia/Kolkata')
    group by 1, 2),
  pl as (select * from hr.day_plan(p_org, p_from, p_to, p_employee)),
  c as (
    select pun.*, pl.shift_id, pl.plan, pl.start_time, pl.end_time, pl.grace_minutes, pl.half_day_minutes, pl.full_day_minutes,
           case when pun.last_out > pun.first_in and (pun.has_self or pun.last_out - pun.first_in >= interval '1 minute')
                then pun.last_out end as out_at
    from pun left join pl on pl.employee_id = pun.employee_id and pl.day = pun.day),
  d as (
    select c.*, case when c.out_at is not null then round(extract(epoch from c.out_at - c.first_in) / 60)::int end as worked,
           (c.first_in at time zone 'Asia/Kolkata')::time as in_local,
           (c.out_at at time zone 'Asia/Kolkata')::time as out_local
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
         case when d.plan = 'work' and d.start_time is not null and d.in_local > d.start_time + make_interval(mins => d.grace_minutes)
              then round(extract(epoch from d.in_local - d.start_time) / 60)::int else 0 end,
         case when d.plan = 'work' and d.out_local is not null and d.end_time is not null and d.end_time > d.start_time
                   and d.out_local < d.end_time - make_interval(mins => d.grace_minutes)
              then round(extract(epoch from d.end_time - d.out_local) / 60)::int else 0 end,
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

-- Replaces the 0054 versions (same signatures): they now record punches.
create or replace function hr.check_in(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org);
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  if exists (select 1 from hr.punch where employee_id = v_emp
             and punched_at >= (hr.today()::timestamp at time zone 'Asia/Kolkata')) then
    return;
  end if;
  insert into hr.punch (org_id, employee_id, punched_at, source) values (p_org, v_emp, clock_timestamp(), 'web');
  perform hr.recompute_attendance(p_org, hr.today(), hr.today(), v_emp);
end $$;

create or replace function hr.check_out(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org);
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  if not exists (select 1 from hr.punch where employee_id = v_emp
                 and punched_at >= (hr.today()::timestamp at time zone 'Asia/Kolkata')) then
    raise exception 'Check in first';
  end if;
  insert into hr.punch (org_id, employee_id, punched_at, source) values (p_org, v_emp, clock_timestamp(), 'web');
  perform hr.recompute_attendance(p_org, hr.today(), hr.today(), v_emp);
end $$;

-- QR check-in. The code at the gate changes every five minutes; the previous
-- one is still accepted, so a scan lasts up to ten minutes.
create or replace function hr.qr_code_value(p_secret text, p_window bigint) returns text
language sql immutable as $$
  select substr(encode(sha256(convert_to(p_secret || ':' || p_window::text, 'UTF8')), 'hex'), 1, 20)
$$;

create or replace function hr.qr_code(p_org uuid, p_point bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare q hr.qr_point;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can show the gate code'; end if;
  select * into q from hr.qr_point where id = p_point and org_id = p_org and active;
  if not found then raise exception 'Gate code not found'; end if;
  return hr.qr_code_value(q.secret, floor(extract(epoch from now()) / 300)::bigint);
end $$;

create or replace function hr.qr_punch(p_org uuid, p_point bigint, p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_emp bigint := hr.my_employee(p_org);
  q hr.qr_point;
  w bigint := floor(extract(epoch from now()) / 300)::bigint;
  v_had boolean;
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  select * into q from hr.qr_point where id = p_point and org_id = p_org and active;
  if not found or p_code is null or p_code not in (hr.qr_code_value(q.secret, w), hr.qr_code_value(q.secret, w - 1)) then
    raise exception 'This code has expired. Scan the code at the gate again.';
  end if;
  if exists (select 1 from hr.punch where employee_id = v_emp and punched_at > now() - interval '1 minute') then
    return 'already';
  end if;
  v_had := exists (select 1 from hr.punch where employee_id = v_emp and punched_at >= (hr.today()::timestamp at time zone 'Asia/Kolkata'));
  insert into hr.punch (org_id, employee_id, punched_at, source, qr_point_id) values (p_org, v_emp, clock_timestamp(), 'qr', q.id);
  perform hr.recompute_attendance(p_org, hr.today(), hr.today(), v_emp);
  return case when v_had then 'out' else 'in' end;
end $$;

-- ============================================================ 11. device file import
create or replace function hr.start_import(p_org uuid, p_file text, p_label text, p_mapping jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can import punches'; end if;
  insert into hr.device_import (org_id, file_name, label, mapping)
  values (p_org, left(p_file, 200), left(p_label, 80), coalesce(p_mapping, '{}')) returning id into v;
  return v;
end $$;

-- p_rows: [{"code": "E12", "at": "2026-11-03T09:01:00+05:30"}, ...], up to 1000 per call.
-- The code is matched to an employee's device code, then to their employee number.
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

  update _imp i set employee_id = coalesce(
      (select w.employee_id from hr.employee_work w where w.org_id = p_org and lower(w.device_code) = lower(i.code)),
      (select e.id from hr.employee e where e.org_id = p_org and lower(e.code) = lower(i.code)));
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

-- Closing an import turns the days it touched into attendance, once for the whole file.
create or replace function hr.finish_import(p_org uuid, p_import bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_in hr.device_import; v_n int := 0; v_d date;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can import punches'; end if;
  select * into v_in from hr.device_import where id = p_import and org_id = p_org for update;
  if not found then raise exception 'Import not found'; end if;
  if v_in.status = 'open' and v_in.date_from is not null then
    if v_in.date_to - v_in.date_from > 92 then raise exception 'This file covers more than three months. Import one or two months at a time.'; end if;
    v_n := hr.recompute_attendance(p_org, v_in.date_from, v_in.date_to);
  end if;
  update hr.device_import set status = 'done', finished_at = now() where id = p_import;
  return v_n;
end $$;

-- ============================================================ 12. regularisation
create or replace function hr.request_regularisation(p_org uuid, p_day date, p_in text, p_out text, p_status text, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org); v_id bigint; v_in time; v_out time;
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  if p_day is null or p_day > hr.today() or p_day < hr.today() - 60 then raise exception 'Choose a day within the last 60 days'; end if;
  if p_status not in ('present', 'half_day', 'on_duty') then raise exception 'Choose present, half day or on duty'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Add a short reason'; end if;
  v_in := nullif(btrim(p_in), '')::time; v_out := nullif(btrim(p_out), '')::time;
  if v_in is not null and v_out is not null and v_out <= v_in then raise exception 'The out time must be after the in time'; end if;
  if exists (select 1 from hr.regularisation where employee_id = v_emp and day = p_day and status = 'pending') then
    raise exception 'You already have a request for this day waiting';
  end if;
  insert into hr.regularisation (org_id, employee_id, day, in_time, out_time, new_status, reason)
  values (p_org, v_emp, p_day, v_in, v_out, p_status, btrim(p_reason)) returning id into v_id;
  return v_id;
end $$;

create or replace function hr.cancel_regularisation(p_request bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r hr.regularisation;
begin
  select * into r from hr.regularisation where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  if not (hr.is_admin(r.org_id) or coalesce(r.employee_id = hr.my_employee(r.org_id), false)) then raise exception 'You cannot cancel this request'; end if;
  if r.status <> 'pending' then raise exception 'Only a waiting request can be cancelled'; end if;
  update hr.regularisation set status = 'cancelled' where id = r.id;
end $$;

create or replace function hr.decide_regularisation(p_request bigint, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r hr.regularisation; v_owner boolean; v_in timestamptz; v_out timestamptz;
begin
  select * into r from hr.regularisation where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  if not hr.can_approve(r.org_id, r.employee_id, r.created_at) then raise exception 'You cannot decide this request'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been decided'; end if;
  select exists (select 1 from core.membership m where m.org_id = r.org_id and m.user_id = auth.uid() and m.role = 'owner')
         or hr.is_platform_owner() into v_owner;
  if r.employee_id = hr.my_employee(r.org_id) and not v_owner then raise exception 'You cannot decide your own request'; end if;
  if p_note is not null and char_length(p_note) > 500 then raise exception 'Note is too long'; end if;
  if p_approve then
    v_in  := case when r.in_time  is not null then (r.day + r.in_time)::timestamp at time zone 'Asia/Kolkata' end;
    v_out := case when r.out_time is not null then (r.day + r.out_time)::timestamp at time zone 'Asia/Kolkata' end;
    insert into hr.attendance as a (org_id, employee_id, day, check_in, check_out, status, source, note, worked_minutes, updated_by)
    values (r.org_id, r.employee_id, r.day, v_in, v_out, r.new_status, 'regularisation', left('Regularised: ' || r.reason, 300),
            case when v_in is not null and v_out is not null then round(extract(epoch from v_out - v_in) / 60)::int end, auth.uid())
    on conflict (employee_id, day) do update set
      check_in = coalesce(excluded.check_in, a.check_in), check_out = coalesce(excluded.check_out, a.check_out),
      status = excluded.status, source = 'regularisation', note = excluded.note,
      worked_minutes = excluded.worked_minutes, late_minutes = 0, early_exit_minutes = 0,
      updated_by = auth.uid(), updated_at = now();
  end if;
  update hr.regularisation set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '') where id = r.id;
end $$;

-- ============================================================ 13. leave requests and decisions
create or replace function hr.leave_request_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t hr.leave_type; v_days numeric;
begin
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
    from hr.leave_span(new.org_id, new.employee_id, t.sandwich_rule, new.from_date, new.to_date, new.half_day) s;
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
  from hr.leave_span(new.org_id, new.employee_id,
                     (select t.sandwich_rule from hr.leave_type t where t.id = new.leave_type_id),
                     new.from_date, new.to_date, new.half_day) s;
  return new;
end $$;
drop trigger if exists leave_request_days on hr.leave_request;
create trigger leave_request_days after insert on hr.leave_request for each row execute function hr.leave_request_days();

create or replace function hr.decide_leave(p_request bigint, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r hr.leave_request; t hr.leave_type; v_owner boolean; v_bal numeric; v_year int;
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

create or replace function hr.cancel_leave(p_request bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare r hr.leave_request; l hr.leave_ledger;
begin
  select * into r from hr.leave_request where id = p_request for update;
  if not found then raise exception 'Leave request not found'; end if;
  if not (hr.is_admin(r.org_id) or coalesce(r.employee_id = hr.my_employee(r.org_id), false)) then
    raise exception 'You cannot cancel this request';
  end if;
  if r.status = 'pending' then
    null;
  elsif r.status = 'approved' and r.from_date > hr.today() then
    select * into l from hr.leave_ledger where request_id = r.id and kind = 'leave' order by id desc limit 1;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by)
    values (r.org_id, r.employee_id, r.leave_type_id, coalesce(l.year, extract(year from r.from_date)::int), r.days, 'reversal', r.id, auth.uid());
  else
    raise exception 'Only pending requests, or approved leave that has not started, can be cancelled';
  end if;
  update hr.leave_request set status = 'cancelled' where id = r.id;
end $$;

-- Yearly allocation, per leave type and its own cycle. p_year = the year the cycle starts in.
create or replace function hr.allocate_year(p_org uuid, p_year int)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can allocate leave'; end if;
  if p_year not between 2000 and 2100 then raise exception 'Invalid year'; end if;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
  select p_org, e.id, t.id, p_year, t.annual_quota, 'allocation', 'Yearly allocation', auth.uid()
  from hr.employee e
  cross join hr.leave_type t
  where e.org_id = p_org and e.status <> 'left'
    and t.org_id = p_org and t.active and t.annual_quota > 0 and t.accrual = 'yearly'
    and hr.leave_eligible(t.id, e.id)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Monthly and per-days-worked accrual, up to a date. Safe to run as often as you
-- like: it only adds what has been earned and not yet credited.
create or replace function hr.run_accrual(p_org uuid, p_as_of date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_as date := coalesce(p_as_of, hr.today()); v_n integer;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can run accrual'; end if;
  if v_as > hr.today() then raise exception 'Accrual cannot run for a future date'; end if;
  perform pg_advisory_xact_lock(hashtext('hr.accrual.' || p_org::text));
  with base as (
    select e.id as emp, t.id as typ, t.accrual, t.annual_quota, t.accrual_per_days, t.accrual_days,
           hr.leave_year(t.cycle_start_month, v_as) as yr,
           make_date(hr.leave_year(t.cycle_start_month, v_as), t.cycle_start_month, 1) as cstart,
           e.date_of_joining as doj
    from hr.employee e join hr.leave_type t on t.org_id = e.org_id
    where e.org_id = p_org and e.status <> 'left' and t.active and t.accrual <> 'yearly'
      and (e.date_of_joining is null or e.date_of_joining <= v_as)
      and hr.leave_eligible(t.id, e.id)),
  tgt as (
    select b.*, case b.accrual
      when 'monthly' then
        round(b.annual_quota / 12.0 * greatest(0,
          (extract(year from v_as)::int * 12 + extract(month from v_as)::int)
          - (extract(year from greatest(b.cstart, date_trunc('month', coalesce(b.doj, b.cstart))::date))::int * 12
             + extract(month from greatest(b.cstart, date_trunc('month', coalesce(b.doj, b.cstart))::date))::int) + 1), 2)
      else
        floor(coalesce((select sum(case a.status when 'present' then 1 when 'on_duty' then 1 when 'half_day' then 0.5 else 0 end)
                        from hr.attendance a where a.employee_id = b.emp and a.day >= b.cstart and a.day <= v_as), 0)
              / b.accrual_per_days) * b.accrual_days
      end as earned
    from base b),
  delta as (
    select t.*, t.earned - coalesce((select sum(l.days) from hr.leave_ledger l
                                     where l.employee_id = t.emp and l.leave_type_id = t.typ and l.year = t.yr and l.kind = 'accrual'), 0) as add_days
    from tgt t)
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
  select p_org, d.emp, d.typ, d.yr, d.add_days, 'accrual', 'Accrual to ' || to_char(v_as, 'DD Mon YYYY'), auth.uid()
  from delta d where d.add_days > 0;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- End of a leave cycle: unused days lapse, or carry forward up to the type's cap.
-- p_year = the year the finished cycle started in. Only cycles that have ended.
create or replace function hr.close_year(p_org uuid, p_year int) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can close a leave year'; end if;
  perform pg_advisory_xact_lock(hashtext('hr.closeyear.' || p_org::text));
  drop table if exists _close;
  create temp table _close on commit drop as
  select b.org_id, b.employee_id, b.leave_type_id, b.bal,
         case when t.carry_forward then least(b.bal, coalesce(t.carry_forward_cap, b.bal)) else 0 end as carry
  from (select l.org_id, l.employee_id, l.leave_type_id, sum(l.days) as bal
        from hr.leave_ledger l where l.org_id = p_org and l.year = p_year group by 1, 2, 3 having sum(l.days) > 0) b
  join hr.leave_type t on t.id = b.leave_type_id
  where make_date(p_year + 1, t.cycle_start_month, 1) - 1 < hr.today()
    and not exists (select 1 from hr.leave_ledger x where x.employee_id = b.employee_id and x.leave_type_id = b.leave_type_id
                    and x.year = p_year and x.kind = 'lapse');
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
  select org_id, employee_id, leave_type_id, p_year, -bal, 'lapse', 'Year end', auth.uid() from _close
  on conflict do nothing;
  get diagnostics v_n = row_count;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
  select org_id, employee_id, leave_type_id, p_year + 1, carry, 'carry_forward', 'Carried from ' || p_year, auth.uid() from _close where carry > 0
  on conflict do nothing;
  return v_n;
end $$;

-- Pay out leave. The ledger entry (kind 'encashment') is what payroll picks up.
create or replace function hr.encash_leave(p_org uuid, p_employee bigint, p_type bigint, p_year int, p_days numeric, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare t hr.leave_type; v_bal numeric;
begin
  if not hr.is_admin(p_org) then raise exception 'Only HR admins can encash leave'; end if;
  select * into t from hr.leave_type where id = p_type and org_id = p_org;
  if not found or not t.encashable then raise exception 'This leave type cannot be encashed'; end if;
  if p_days is null or p_days <= 0 or round(p_days * 2) <> p_days * 2 then raise exception 'Enter days in steps of 0.5'; end if;
  if not exists (select 1 from hr.employee e where e.id = p_employee and e.org_id = p_org) then raise exception 'Employee not found'; end if;
  select coalesce(sum(days), 0) into v_bal from hr.leave_ledger where employee_id = p_employee and leave_type_id = p_type and year = p_year;
  if v_bal < p_days then raise exception 'Only % day(s) available to encash', v_bal; end if;
  insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
  values (p_org, p_employee, p_type, p_year, -p_days, 'encashment', coalesce(nullif(btrim(p_note), ''), 'Encashed'), auth.uid());
end $$;

-- Balances for one person in the cycle each leave type is in on p_on (today by default).
-- credited = everything added (allocation, accrual, carry-forward, comp-off, plus adjustments);
-- used = approved leave net of cancellations; remaining = the whole ledger for that cycle.
create or replace function hr.leave_balances(p_org uuid, p_employee bigint, p_on date default null)
returns table (leave_type_id bigint, code text, name text, is_paid boolean, year integer,
               credited numeric, used numeric, remaining numeric)
language sql stable security definer set search_path = '' as $$
  select t.id, t.code, t.name, t.is_paid, y.yr,
         coalesce(sum(l.days) filter (where l.kind in ('allocation', 'accrual', 'carry_forward', 'comp_off') or (l.kind = 'adjustment' and l.days > 0)), 0)::numeric,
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

-- ============================================================ 14. comp-off
create or replace function hr.request_comp_off(p_org uuid, p_day date, p_days numeric, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_emp bigint := hr.my_employee(p_org); v_id bigint; v_plan text;
begin
  if v_emp is null then raise exception 'You are not an employee of this organisation'; end if;
  if p_day is null or p_day > hr.today() or p_day < hr.today() - 60 then raise exception 'Choose a day within the last 60 days'; end if;
  if p_days not in (0.5, 1) then raise exception 'Choose half a day or one day'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Add a short reason'; end if;
  if not exists (select 1 from hr.leave_type where org_id = p_org and active and is_comp_off) then
    raise exception 'Your organisation has not set up a comp-off leave type';
  end if;
  select pl.plan into v_plan from hr.day_plan(p_org, p_day, p_day, v_emp) pl;
  if v_plan is null or v_plan = 'work' then raise exception 'Comp-off is for work done on a holiday or week-off'; end if;
  if not exists (select 1 from hr.attendance a where a.employee_id = v_emp and a.day = p_day and a.status in ('present', 'half_day', 'on_duty')) then
    raise exception 'There is no attendance for that day';
  end if;
  insert into hr.comp_off (org_id, employee_id, worked_on, days, reason) values (p_org, v_emp, p_day, p_days, btrim(p_reason)) returning id into v_id;
  return v_id;
end $$;

create or replace function hr.cancel_comp_off(p_request bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.comp_off;
begin
  select * into c from hr.comp_off where id = p_request for update;
  if not found then raise exception 'Request not found'; end if;
  if not (hr.is_admin(c.org_id) or coalesce(c.employee_id = hr.my_employee(c.org_id), false)) then raise exception 'You cannot cancel this request'; end if;
  if c.status <> 'pending' then raise exception 'Only a waiting request can be cancelled'; end if;
  update hr.comp_off set status = 'cancelled' where id = c.id;
end $$;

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
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
    values (c.org_id, c.employee_id, t.id, hr.leave_year(t.cycle_start_month, hr.today()), c.days, 'comp_off',
            'Comp-off for ' || to_char(c.worked_on, 'DD Mon YYYY'), auth.uid());
  end if;
  update hr.comp_off set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '') where id = c.id;
end $$;

-- ============================================================ 15. delegation
create or replace function hr.set_delegate(p_org uuid, p_delegate bigint, p_from date, p_to date, p_approver bigint default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_me bigint := hr.my_employee(p_org); v_appr bigint; v_id bigint;
begin
  v_appr := coalesce(p_approver, v_me);
  if v_appr is null then raise exception 'You are not an employee of this organisation'; end if;
  if v_appr is distinct from v_me and not hr.is_admin(p_org) then raise exception 'You can only hand over your own approvals'; end if;
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose the dates you will be away'; end if;
  if p_delegate = v_appr then raise exception 'Choose someone else'; end if;
  if not exists (select 1 from hr.employee e where e.id = p_delegate and e.org_id = p_org and e.status <> 'left') then
    raise exception 'Choose a current employee';
  end if;
  insert into hr.approver_delegate (org_id, approver_id, delegate_id, from_date, to_date) values (p_org, v_appr, p_delegate, p_from, p_to)
  returning id into v_id;
  return v_id;
end $$;

create or replace function hr.remove_delegate(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare d hr.approver_delegate;
begin
  select * into d from hr.approver_delegate where id = p_id;
  if not found then raise exception 'Not found'; end if;
  if not (hr.is_admin(d.org_id) or coalesce(d.approver_id = hr.my_employee(d.org_id), false)) then raise exception 'You cannot remove this'; end if;
  delete from hr.approver_delegate where id = p_id;
end $$;

-- ============================================================ 16. reads for the screens
-- Names and codes of current colleagues (for choosing a delegate or a named approver).
create or replace function hr.colleagues(p_org uuid) returns table (id bigint, full_name text, code text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.full_name, e.code from hr.employee e
  where e.org_id = p_org and e.status <> 'left' and p_org in (select hr.my_orgs()) order by e.full_name
$$;

-- Everything waiting for the signed-in person to decide: leave, attendance fixes, comp-off.
-- escalated = it reached this person only because it waited too long for the usual approver.
create or replace function hr.approval_inbox(p_org uuid)
returns table (kind text, id bigint, employee_id bigint, employee_name text, employee_code text, title text, detail text,
               from_date date, to_date date, days numeric, created_at timestamptz, escalated boolean)
language sql stable security definer set search_path = '' as $$
  with me as (select hr.my_employee(p_org) as id), x as (
    select 'leave'::text as kind, r.id, r.employee_id, t.name as title, r.reason as detail, r.from_date, r.to_date, r.days, r.created_at
      from hr.leave_request r join hr.leave_type t on t.id = r.leave_type_id where r.org_id = p_org and r.status = 'pending'
    union all
    select 'fix', g.id, g.employee_id, 'Attendance fix: ' || g.new_status,
           g.reason || coalesce(' (in ' || to_char(g.in_time, 'HH24:MI') || ')', '') || coalesce(' (out ' || to_char(g.out_time, 'HH24:MI') || ')', ''),
           g.day, g.day, null, g.created_at
      from hr.regularisation g where g.org_id = p_org and g.status = 'pending'
    union all
    select 'comp_off', c.id, c.employee_id, 'Comp-off', c.reason, c.worked_on, c.worked_on, c.days, c.created_at
      from hr.comp_off c where c.org_id = p_org and c.status = 'pending')
  select x.kind, x.id, x.employee_id, e.full_name, e.code, x.title, x.detail, x.from_date, x.to_date, x.days, x.created_at,
         not hr.can_approve(p_org, x.employee_id, null)
  from x join hr.employee e on e.id = x.employee_id, me
  where x.employee_id is distinct from me.id and hr.can_approve(p_org, x.employee_id, x.created_at)
  order by x.created_at limit 300
$$;

-- Who is away today (approved leave), for anyone in the organisation. Names only, no reasons.
create or replace function hr.away_today(p_org uuid)
returns table (employee_id bigint, full_name text, code text, leave_type text, fraction numeric, until date)
language sql stable security definer set search_path = '' as $$
  select e.id, e.full_name, e.code, t.name, d.fraction, r.to_date
  from hr.leave_day d
  join hr.leave_request r on r.id = d.request_id and r.status = 'approved'
  join hr.leave_type t on t.id = r.leave_type_id
  join hr.employee e on e.id = d.employee_id
  where d.org_id = p_org and d.day = hr.today() and p_org in (select hr.my_orgs())
  order by e.full_name
$$;

-- Team calendar: pending and approved leave of the people the caller approves for
-- (everyone, for HR admins), plus their own.
create or replace function hr.team_leave(p_org uuid, p_from date, p_to date)
returns table (employee_id bigint, employee_name text, employee_code text, day date, fraction numeric, leave_code text, status text)
language sql stable security definer set search_path = '' as $$
  with vis as (
    select e.id, e.full_name, e.code from hr.employee e
    where e.org_id = p_org and e.status <> 'left' and p_to - p_from <= 62
      and (e.id = hr.my_employee(p_org) or hr.can_approve(p_org, e.id)))
  select v.id, v.full_name, v.code, d.day, d.fraction, t.code, r.status
  from vis v
  join hr.leave_day d on d.employee_id = v.id and d.day between p_from and p_to
  join hr.leave_request r on r.id = d.request_id and r.status in ('pending', 'approved')
  join hr.leave_type t on t.id = r.leave_type_id
  order by v.full_name, d.day
$$;

-- One person's days in a range (up to 62): working day, week-off or holiday, the shift, and any leave.
-- For the attendance calendar. Visible to the person, their approvers and HR admins.
create or replace function hr.employee_plan(p_org uuid, p_employee bigint, p_from date, p_to date)
returns table (day date, plan text, holiday_name text, shift_name text, start_time time, end_time time,
               leave_code text, leave_fraction numeric, leave_status text)
language sql stable security definer set search_path = '' as $$
  select p.day, p.plan, p.holiday_name, s.name, p.start_time, p.end_time, lv.code, lv.fraction, lv.status
  from hr.day_plan(p_org, p_from, p_to, p_employee) p
  left join hr.shift s on s.id = p.shift_id
  left join lateral (
    select t.code, d.fraction, r.status
    from hr.leave_day d
    join hr.leave_request r on r.id = d.request_id and r.status in ('pending', 'approved')
    join hr.leave_type t on t.id = r.leave_type_id
    where d.employee_id = p_employee and d.day = p.day limit 1) lv on true
  where p_to - p_from <= 62 and (hr.can_see_employee(p_org, p_employee) or hr.can_approve(p_org, p_employee))
  order by p.day
$$;

create or replace view hr.v_away_today with (security_invoker = true) as
  select e.org_id, e.id as employee_id, e.full_name, e.code, t.name as leave_type, d.fraction, r.to_date as until
  from hr.leave_day d
  join hr.leave_request r on r.id = d.request_id and r.status = 'approved'
  join hr.leave_type t on t.id = r.leave_type_id
  join hr.employee e on e.id = d.employee_id
  where d.day = hr.today();

-- ============================================================ 17. monthly attendance summary (payroll reads this)
-- hr.attendance_summary_core(p_org, p_month): one row per employee employed at any
-- point in the month. p_month is any date in the month. No access check: for
-- payroll's own definer functions; not executable by signed-in users.
-- hr.attendance_summary(p_org, p_month): the same rows, for HR admins (all), and for
-- others only the people they can see or approve for.
-- Columns (days are fractions of a day; half days count 0.5):
--   org_id, employee_id, month (first day)
--   days_in_month    calendar days in the month
--   employed_days    days from joining to leaving inside the month (a mid-month joiner has fewer)
--   working_days     employed days that are scheduled work days (not holiday, not week-off)
--   holiday_days     holidays on the employee's calendar (plus days an HR person marked holiday or week-off by hand)
--   week_off_days    week-offs from the shift or roster
--   present_days     days worked: present, on duty, and half of each half day
--   paid_leave_days  approved leave of paid types, plus days marked on leave by hand
--   lwp_days         loss of pay: approved unpaid leave plus unexplained absence
--   absent_days      the unexplained-absence part of lwp_days (no punch, no leave, no fix)
--   pending_days     work days not yet decided (today and later); never counted as absent
--   late_days, early_exit_days   days with a late arrival / early exit beyond grace
--   payable_days     holiday + week_off + present + paid_leave. payable_days + lwp_days + pending_days = employed_days
--   month_complete   true once the month has ended; run payroll on complete months only
-- Leave on a holiday or week-off counts as leave only under the sandwich rule.
create or replace function hr.attendance_summary_core(p_org uuid, p_month date)
returns table (org_id uuid, employee_id bigint, month date, days_in_month integer, employed_days integer, working_days integer,
               holiday_days numeric, week_off_days numeric, present_days numeric, paid_leave_days numeric, lwp_days numeric,
               absent_days numeric, pending_days numeric, late_days integer, early_exit_days integer, payable_days numeric,
               month_complete boolean)
language sql stable security definer set search_path = '' as $$
  with m as (select date_trunc('month', p_month)::date as m1, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as m2),
  pl as (select p.* from m, hr.day_plan(p_org, m.m1, m.m2) p),
  lv as (
    select ld.employee_id, ld.day,
           coalesce(sum(ld.fraction) filter (where t.is_paid), 0) as paid, coalesce(sum(ld.fraction) filter (where not t.is_paid), 0) as unpaid
    from m
    join hr.leave_day ld on ld.org_id = p_org and ld.day between m.m1 and m.m2
    join hr.leave_request r on r.id = ld.request_id and r.status = 'approved'
    join hr.leave_type t on t.id = r.leave_type_id
    group by ld.employee_id, ld.day),
  x as (
    select pl.employee_id, pl.day, pl.plan, coalesce(lv.paid, 0) as lp, coalesce(lv.unpaid, 0) as lu,
           a.status as ast, coalesce(a.late_minutes, 0) as late, coalesce(a.early_exit_minutes, 0) as early
    from pl
    left join lv on lv.employee_id = pl.employee_id and lv.day = pl.day
    left join hr.attendance a on a.org_id = p_org and a.employee_id = pl.employee_id and a.day = pl.day),
  y as (
    select x.*, case when x.plan = 'work' then greatest(1 - x.lp - x.lu, 0) else 0 end as rem from x),
  z as (
    select y.*,
      case when y.rem > 0 then least(y.rem, case y.ast when 'present' then 1 when 'on_duty' then 1 when 'half_day' then 0.5 else 0 end) else 0 end as pres,
      case when y.rem > 0 and y.ast = 'on_leave' then y.rem else 0 end as ml,
      case when y.rem > 0 and y.ast in ('holiday', 'week_off') then y.rem else 0 end as mo
    from y),
  w as (select z.*, greatest(z.rem - z.pres - z.ml - z.mo, 0) as open from z)
  select p_org, w.employee_id, (select m1 from m), extract(day from (select m2 from m))::int,
         count(*)::int, (count(*) filter (where w.plan = 'work'))::int,
         (count(*) filter (where w.plan = 'holiday' and w.lp + w.lu = 0) + sum(w.mo))::numeric,
         (count(*) filter (where w.plan = 'week_off' and w.lp + w.lu = 0))::numeric,
         sum(w.pres)::numeric, (sum(w.lp) + sum(w.ml))::numeric,
         (sum(w.lu) + sum(case when w.day < hr.today() then w.open else 0 end))::numeric,
         sum(case when w.day < hr.today() then w.open else 0 end)::numeric,
         sum(case when w.day >= hr.today() then w.open else 0 end)::numeric,
         (count(*) filter (where w.plan = 'work' and w.late > 0))::int,
         (count(*) filter (where w.plan = 'work' and w.early > 0))::int,
         (count(*) filter (where w.plan = 'holiday' and w.lp + w.lu = 0) + sum(w.mo)
          + count(*) filter (where w.plan = 'week_off' and w.lp + w.lu = 0) + sum(w.pres) + sum(w.lp) + sum(w.ml))::numeric,
         (select m2 from m) < hr.today()
  from w group by w.employee_id
$$;

create or replace function hr.attendance_summary(p_org uuid, p_month date)
returns table (org_id uuid, employee_id bigint, month date, days_in_month integer, employed_days integer, working_days integer,
               holiday_days numeric, week_off_days numeric, present_days numeric, paid_leave_days numeric, lwp_days numeric,
               absent_days numeric, pending_days numeric, late_days integer, early_exit_days integer, payable_days numeric,
               month_complete boolean)
language sql stable security definer set search_path = '' as $$
  select s.* from hr.attendance_summary_core(p_org, p_month) s
  where hr.subscribed(p_org) and (hr.is_admin(p_org) or hr.can_see_employee(p_org, s.employee_id) or hr.can_approve(p_org, s.employee_id))
$$;

comment on function hr.attendance_summary_core(uuid, date) is
  'Monthly attendance for payroll, one row per employee employed in the month: days_in_month, employed_days, working_days, holiday_days, week_off_days, present_days, paid_leave_days, lwp_days (unpaid leave + unexplained absence), absent_days (the unexplained part of lwp_days), pending_days (today and later, never absent), late_days, early_exit_days, payable_days (= holiday + week_off + present + paid_leave), month_complete. payable_days + lwp_days + pending_days = employed_days. No access check; internal.';
comment on function hr.attendance_summary(uuid, date) is
  'Same rows as hr.attendance_summary_core, limited to the people the signed-in person may see. See the core function for the columns.';

-- ============================================================ 18. row security
alter table hr.holiday_calendar  enable row level security;
alter table hr.employee_work     enable row level security;
alter table hr.shift             enable row level security;
alter table hr.shift_assignment  enable row level security;
alter table hr.roster_entry      enable row level security;
alter table hr.device_import     enable row level security;
alter table hr.punch             enable row level security;
alter table hr.qr_point          enable row level security;
alter table hr.regularisation    enable row level security;
alter table hr.leave_day         enable row level security;
alter table hr.comp_off          enable row level security;
alter table hr.approver_delegate enable row level security;
alter table hr.approval_setting  enable row level security;

do $p$
declare t text;
begin
  -- organisation-wide lists: everyone in HR reads, admins write
  foreach t in array array['holiday_calendar', 'shift'] loop
    execute format('drop policy if exists %1$s_read on hr.%1$s', t);
    execute format('create policy %1$s_read on hr.%1$s for select to authenticated using (org_id in (select hr.my_orgs()))', t);
    execute format('drop policy if exists %1$s_write on hr.%1$s', t);
    execute format('create policy %1$s_write on hr.%1$s for all to authenticated using (hr.is_admin(org_id)) with check (hr.is_admin(org_id))', t);
  end loop;
  -- per-employee settings: the person and their approvers read, admins write
  foreach t in array array['employee_work', 'shift_assignment', 'roster_entry'] loop
    execute format('drop policy if exists %1$s_read on hr.%1$s', t);
    execute format('create policy %1$s_read on hr.%1$s for select to authenticated using (hr.can_see_employee(org_id, employee_id))', t);
    execute format('drop policy if exists %1$s_write on hr.%1$s', t);
    execute format('create policy %1$s_write on hr.%1$s for all to authenticated using (hr.is_admin(org_id)) with check (hr.is_admin(org_id))', t);
  end loop;
  -- written only by the functions above; people read their own, approvers read their people's
  foreach t in array array['punch', 'regularisation', 'leave_day', 'comp_off'] loop
    execute format('drop policy if exists %1$s_read on hr.%1$s', t);
    execute format('create policy %1$s_read on hr.%1$s for select to authenticated using (hr.can_see_employee(org_id, employee_id))', t);
  end loop;
end $p$;

-- Approvers and delegates also read what they approve (added next to the 0054 policies).
drop policy if exists leave_request_approver_read on hr.leave_request;
create policy leave_request_approver_read on hr.leave_request for select to authenticated
  using (hr.can_approve(org_id, employee_id, created_at));
drop policy if exists attendance_approver_read on hr.attendance;
create policy attendance_approver_read on hr.attendance for select to authenticated
  using (hr.can_approve(org_id, employee_id));
drop policy if exists regularisation_approver_read on hr.regularisation;
create policy regularisation_approver_read on hr.regularisation for select to authenticated
  using (hr.can_approve(org_id, employee_id, created_at));
drop policy if exists comp_off_approver_read on hr.comp_off;
create policy comp_off_approver_read on hr.comp_off for select to authenticated
  using (hr.can_approve(org_id, employee_id, created_at));
drop policy if exists leave_day_approver_read on hr.leave_day;
create policy leave_day_approver_read on hr.leave_day for select to authenticated
  using (hr.can_approve(org_id, employee_id));

drop policy if exists device_import_read on hr.device_import;
create policy device_import_read on hr.device_import for select to authenticated using (hr.is_admin(org_id));
drop policy if exists qr_point_all on hr.qr_point;
create policy qr_point_all on hr.qr_point for all to authenticated using (hr.is_admin(org_id)) with check (hr.is_admin(org_id));
drop policy if exists approval_setting_all on hr.approval_setting;
create policy approval_setting_all on hr.approval_setting for all to authenticated using (hr.is_admin(org_id)) with check (hr.is_admin(org_id));
drop policy if exists approver_delegate_read on hr.approver_delegate;
create policy approver_delegate_read on hr.approver_delegate for select to authenticated
  using (hr.is_admin(org_id) or approver_id = hr.my_employee(org_id) or delegate_id = hr.my_employee(org_id));

-- ============================================================ 19. grants
grant select, insert, update, delete on
  hr.holiday_calendar, hr.employee_work, hr.shift, hr.shift_assignment, hr.roster_entry, hr.qr_point, hr.approval_setting
  to authenticated, service_role;
grant select on hr.device_import, hr.punch, hr.regularisation, hr.leave_day, hr.comp_off, hr.approver_delegate to authenticated;
grant select, insert, update, delete on hr.device_import, hr.punch, hr.regularisation, hr.leave_day, hr.comp_off, hr.approver_delegate to service_role;
grant select on hr.leave_balance, hr.v_away_today to authenticated, service_role;
grant usage, select on all sequences in schema hr to authenticated, service_role;

-- Functions: nothing is executable by everyone by default. Internal ones stay
-- closed to signed-in users; the rest are open to them (each checks access itself).
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
           where p.pronamespace = 'hr'::regnamespace
             and p.proname in ('leave_year', 'day_plan', 'leave_span', 'leave_eligible', 'approver_of', 'can_approve', 'recompute_attendance',
               'qr_code_value', 'qr_code', 'qr_punch', 'start_import', 'import_punches', 'finish_import', 'request_regularisation',
               'cancel_regularisation', 'decide_regularisation', 'run_accrual', 'close_year', 'encash_leave', 'leave_balances',
               'request_comp_off', 'cancel_comp_off', 'decide_comp_off', 'set_delegate', 'remove_delegate', 'colleagues', 'approval_inbox',
               'away_today', 'team_leave', 'employee_plan', 'attendance_summary_core', 'attendance_summary', 'holiday_fill', 'leave_request_days')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname in ('day_plan', 'leave_span', 'recompute_attendance', 'qr_code_value', 'attendance_summary_core', 'holiday_fill', 'leave_request_days') then
      execute format('revoke all on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $g$;
-- the replaced 0054 functions keep their grants; make sure of it
grant execute on function hr.check_in(uuid), hr.check_out(uuid), hr.decide_leave(bigint, boolean, text),
  hr.cancel_leave(bigint), hr.allocate_year(uuid, int) to authenticated, service_role;

-- Read-only accounts (trial or plan ended) cannot change anything here either.
do $w$
declare t text;
begin
  if to_regprocedure('hr.attach_write_guard(regclass)') is not null then
    foreach t in array array['holiday_calendar', 'employee_work', 'shift', 'shift_assignment', 'roster_entry', 'device_import', 'punch',
                             'qr_point', 'regularisation', 'leave_day', 'comp_off', 'approver_delegate', 'approval_setting'] loop
      perform hr.attach_write_guard(format('hr.%I', t)::regclass);
    end loop;
  end if;
end $w$;

-- New links to employees, calendars and shifts are checked when the change is saved.
do $fix$
declare c record;
begin
  for c in select conrelid::regclass as t, conname
           from pg_constraint
           where connamespace = 'hr'::regnamespace and contype = 'f' and confdeltype = 'a' and not condeferrable
             and conrelid in ('hr.employee_work'::regclass, 'hr.shift_assignment'::regclass, 'hr.roster_entry'::regclass,
                              'hr.punch'::regclass, 'hr.regularisation'::regclass, 'hr.leave_day'::regclass, 'hr.comp_off'::regclass,
                              'hr.approver_delegate'::regclass, 'hr.holiday'::regclass, 'hr.holiday_calendar'::regclass) loop
    execute format('alter table %s alter constraint %I deferrable initially deferred', c.t, c.conname);
  end loop;
end $fix$;

commit;

notify pgrst, 'reload schema';
