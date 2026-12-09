-- 0910: student attendance from the same attendance machines HR already takes (eSSL / ZKTeco ADMS push, Hikvision, generic JSON).
-- Owner, 10 Dec 2026: "eSSL attendance - teachers and all happen; student also, if the institute supports". Additions the same
-- day: a campus has many machines, each with a name, place, serial, use (staff / students / both) and status; every punch keeps
-- its machine; one shared machine list (no second registration); the office is told when a machine goes quiet.
--
-- One machine list. hr.punch_device stays the only register the push endpoints know (same address, secret, IP guard, rate
-- limit, queue). It now also says which campus the machine stands at, the place there (an Operations unit: gate, hostel or
-- block, library), what kind of place it is (entry, hostel, library, classroom, other), and who uses it (for_staff,
-- for_students). HR adds staff machines as before and may tie one to a campus and tick "students too"; the campus office adds
-- student-only machines in Operations (org = the campus's own organisation, no HR plan needed). Both screens edit the same row.
--
-- Every punch is still stored first in hr.punch_raw (machine, user code, time, and now direction when the machine sends its
-- in/out key). device_ingest never matches a student-only machine's codes to employees. For machines with students on, the codes
-- HR does not know are handed to ops._machine_take: one ops.machine_punch row each (machine name kept, so the record outlives a
-- removed machine), matched to a student by the explicit code list (ops.machine_student_code), else the admission / university
-- registration number (or the class roll number, if the campus chose it) when exactly one student has it. Anything else waits
-- in "Unmatched punches" for the office; nothing is guessed.
-- What a matched punch does (ops._machine_apply), by place:
--   entry    gate log (when the place is a gate unit). Schools: the first IN punch of the day marks the day present, late after
--            the campus cut-off (school.late_after), the same rules as the gate scan (Sunday, holidays, approved leave, an
--            earlier absent turned to present/late); later punches leave the day alone, so a teacher's correction stands.
--            Colleges / universities: logged as campus presence only, unless the campus chose "count campus entry as day
--            attendance". Optional family notices for schools: "arrived at 08:02", and "not arrived by 09:30" (sweep).
--   hostel   the hostel in/out log, passes handled like the hostel desk (out on an approved pass, back, late).
--   library  a library visit opened on IN, closed on OUT.
--   classroom / other: logged only.
-- Repeats within the campus's minutes are ignored; uploads that arrive late or out of order are worked in time order and an
-- earlier punch can still turn a machine "late" into "present"; days are Asia/Kolkata; punches older than 7 days are logged only.
-- Privacy: fingerprints / faces stay on the machine; only machine, user code, time and direction are stored.
-- Off by default: ops.machine_setting.students_on per campus.
begin;

-- ------------------------------------------------------------------ 1. the shared machine register
alter table hr.punch_device
  add column if not exists school_id bigint references public.school(id) on delete set null,
  add column if not exists ops_unit_id bigint references ops.ops_unit(id) on delete set null,
  add column if not exists place_kind text not null default 'entry',
  add column if not exists for_staff boolean not null default true,
  add column if not exists for_students boolean not null default false,
  add column if not exists direction_mode text not null default 'auto',
  add column if not exists retired_at timestamptz;
alter table hr.punch_device drop constraint if exists punch_device_place_kind_check;
alter table hr.punch_device add constraint punch_device_place_kind_check check (place_kind in ('entry', 'hostel', 'library', 'classroom', 'other'));
alter table hr.punch_device drop constraint if exists punch_device_direction_mode_check;
alter table hr.punch_device add constraint punch_device_direction_mode_check check (direction_mode in ('auto', 'machine', 'in', 'out'));
alter table hr.punch_device drop constraint if exists punch_device_some_use;
alter table hr.punch_device add constraint punch_device_some_use check (for_staff or for_students);
alter table hr.punch_device drop constraint if exists punch_device_students_campus;
alter table hr.punch_device add constraint punch_device_students_campus check (not for_students or school_id is not null);
create index if not exists punch_device_school on hr.punch_device (school_id) where school_id is not null;
create index if not exists punch_device_unit on hr.punch_device (ops_unit_id) where ops_unit_id is not null;
grant select (school_id, ops_unit_id, place_kind, for_staff, for_students, direction_mode, retired_at) on hr.punch_device to authenticated;

alter table hr.punch_raw add column if not exists direction text;
alter table hr.punch_raw drop constraint if exists punch_raw_direction_check;
alter table hr.punch_raw add constraint punch_raw_direction_check check (direction is null or direction in ('in', 'out'));
create index if not exists punch_raw_device_time on hr.punch_raw (device_id, punched_at desc);

-- ------------------------------------------------------------------ 2. campus settings, code list, punches
create table if not exists ops.machine_setting (
  school_id        bigint primary key references public.school(id) on delete cascade,
  students_on      boolean not null default false,
  mark_day         boolean not null default true,
  match_by         text not null default 'admission' check (match_by in ('admission', 'roll', 'map_only')),
  repeat_minutes   smallint not null default 5 check (repeat_minutes between 1 and 120),
  tell_arrival     boolean not null default false,
  not_arrived_by   time,
  tell_not_arrived boolean not null default false,
  silent_hours     smallint not null default 3 check (silent_hours between 0 and 72),
  updated_by       bigint references public.staff(id) on delete set null,
  updated_at       timestamptz not null default now(),
  check (not tell_not_arrived or not_arrived_by is not null)
);

create table if not exists ops.machine_student_code (
  id         bigint generated always as identity primary key,
  school_id  bigint not null references public.school(id) on delete cascade,
  code       text not null check (char_length(btrim(code)) between 1 and 40),
  student_id bigint not null references public.student(id) on delete cascade,
  created_by bigint references public.staff(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists machine_student_code_u on ops.machine_student_code (school_id, lower(code));
create index if not exists machine_student_code_student on ops.machine_student_code (student_id);

create table if not exists ops.machine_punch (
  id          bigint generated always as identity primary key,
  school_id   bigint not null references public.school(id) on delete cascade,
  raw_id      bigint not null unique,            -- hr.punch_raw.id; no foreign key, so it outlives a removed machine
  device_id   bigint references hr.punch_device(id) on delete set null,
  device_name text not null,
  place_kind  text not null,
  ops_unit_id bigint references ops.ops_unit(id) on delete set null,
  user_code   text not null,
  student_id  bigint references public.student(id) on delete cascade,
  punched_at  timestamptz not null,
  machine_dir text check (machine_dir in ('in', 'out')),
  direction   text check (direction in ('in', 'out')),
  outcome     text,
  done        boolean not null default false,
  received_at timestamptz not null default now()
);
create index if not exists machine_punch_school_time on ops.machine_punch (school_id, punched_at desc);
create index if not exists machine_punch_student_time on ops.machine_punch (student_id, punched_at desc) where student_id is not null;
create index if not exists machine_punch_unmatched on ops.machine_punch (school_id, lower(user_code)) where student_id is null;
create index if not exists machine_punch_device_time on ops.machine_punch (device_id, punched_at desc);

-- the office's quiet-machine notices and the families' "not arrived" notices, once a day each
create table if not exists ops.machine_told (
  kind      text not null check (kind in ('silent', 'not_arrived')),
  ref_id    bigint not null,
  on_date   date not null,
  school_id bigint not null references public.school(id) on delete cascade,
  at        timestamptz not null default now(),
  primary key (kind, ref_id, on_date)
);

alter table ops.machine_setting enable row level security;
alter table ops.machine_student_code enable row level security;
alter table ops.machine_punch enable row level security;
alter table ops.machine_told enable row level security;
revoke all on ops.machine_setting, ops.machine_student_code, ops.machine_punch, ops.machine_told from public, anon, authenticated;
grant all on ops.machine_setting, ops.machine_student_code, ops.machine_punch, ops.machine_told to service_role;
-- the punch log: the campus office and the staff of that gate / hostel / library read it (families through my_machine_punches)
grant select on ops.machine_punch to authenticated;
drop policy if exists tenant_isolation on ops.machine_punch;
create policy tenant_isolation on ops.machine_punch as restrictive to authenticated
  using (school_id = (select public.current_school_id())) with check (school_id = (select public.current_school_id()));
drop policy if exists machine_punch_read on ops.machine_punch;
create policy machine_punch_read on ops.machine_punch for select to authenticated
  using ((select app.ops_admin()) or ops_unit_id = any ((select app.my_ops_unit_ids('viewer'))::bigint[]));

-- where a machine punch shows up in the existing logs
alter table ops.gate_log add column if not exists device_id bigint references hr.punch_device(id) on delete set null;
alter table ops.gate_log drop constraint if exists gate_log_source_check;
alter table ops.gate_log add constraint gate_log_source_check check (source in ('scan', 'manual', 'machine'));
alter table ops.hostel_checkin_log add column if not exists device_id bigint references hr.punch_device(id) on delete set null;
alter table ops.library_visit add column if not exists device_id bigint references hr.punch_device(id) on delete set null;
alter table ops.library_visit drop constraint if exists library_visit_source_check;
alter table ops.library_visit add constraint library_visit_source_check check (source in ('scan', 'manual', 'machine'));
alter table acad.attendance_record drop constraint if exists attendance_record_source_check;
alter table acad.attendance_record add constraint attendance_record_source_check check (source in ('teacher', 'gate', 'machine')) not valid;
alter table acad.attendance_record validate constraint attendance_record_source_check;

insert into comms.notification_event_type (key, label, urgent, channels, sort) values
  ('arrival', 'Arrived at school (attendance machine)', false, '{whatsapp}', 12),
  ('not_arrived', 'Not arrived at school by the set time', false, '{sms,whatsapp}', 13),
  ('machine_silent', 'Attendance machine silent (to the office)', false, '{}', 940)
on conflict (key) do nothing;

-- ------------------------------------------------------------------ 3. matching and working out a punch (internal)
-- The student a machine code means at a campus: the office's code list first, then (exactly one) admission / university
-- registration number, or current-year class roll number. None or more than one: null (the punch waits for the office).
create or replace function ops._machine_student_for(p_school bigint, p_code text, p_match text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint; v_n int; v_c text := lower(btrim(coalesce(p_code, '')));
begin
  if v_c = '' then return null; end if;
  select m.student_id into v_id from ops.machine_student_code m where m.school_id = p_school and lower(m.code) = v_c;
  if v_id is not null then return v_id; end if;
  if p_match = 'admission' then
    select min(s.id), count(*) into v_id, v_n from public.student s
     where s.school_id = p_school and (lower(s.admission_no) = v_c or lower(s.university_reg_no) = v_c);
  elsif p_match = 'roll' and v_c ~ '^[0-9]{1,4}$' then
    select min(e.student_id), count(*) into v_id, v_n from public.student_enrollment e
     where e.school_id = p_school and e.status = 'active' and e.roll_no = v_c::int
       and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = p_school and y.is_current limit 1);
  else
    return null;
  end if;
  return case when v_n = 1 then v_id end;
end $$;

-- One matched punch, worked out once. Returns what happened (also kept on the row).
create or replace function ops._machine_apply(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p ops.machine_punch; st ops.machine_setting; v_mode text; v_day date; v_t time; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_higher boolean; v_late time; v_dir text; v_out text; k record; v_prev text; v_rec record; v_new text; v_holiday text;
  v_hunit bigint; v_hostel bigint; v_room bigint; hp ops.hostel_pass; v_label text; v_flag boolean := false; v_first boolean := false;
  v_day_start timestamptz; v_gate boolean;
begin
  select * into p from ops.machine_punch where id = p_id for update;
  if p.id is null or p.done or p.student_id is null then return null; end if;
  select * into st from ops.machine_setting where school_id = p.school_id;
  if st.school_id is null then return null; end if;
  select coalesce(x.direction_mode, 'auto') into v_mode from hr.punch_device x where x.id = p.device_id;
  v_day := (p.punched_at at time zone 'Asia/Kolkata')::date;
  v_t := (p.punched_at at time zone 'Asia/Kolkata')::time;
  v_day_start := v_day::timestamp at time zone 'Asia/Kolkata';
  v_higher := public.is_higher_ed(p.school_id);
  select sc.late_after into v_late from public.school sc where sc.id = p.school_id;

  select s.id, s.full_name, s.status, e.section_id, e.academic_year_id, cl.name || '-' || sec.name as cls into k
    from public.student s
    left join public.student_enrollment e on e.student_id = s.id and e.status = 'active'
      and e.academic_year_id = (select y.id from public.academic_year y where y.school_id = s.school_id and y.is_current limit 1)
    left join public.section sec on sec.id = e.section_id
    left join public.class cl on cl.id = sec.class_id
   where s.id = p.student_id and s.school_id = p.school_id
   limit 1;
  if k.id is null then
    update ops.machine_punch set done = true, outcome = 'Not a student of this campus' where id = p.id;
    return 'Not a student of this campus';
  end if;
  v_label := left(k.full_name || coalesce(' (' || k.cls || ')', ''), 120);

  -- a repeat of a punch already worked out a moment before, at the same place: ignored
  if exists (select 1 from ops.machine_punch q
              where q.student_id = p.student_id and q.id <> p.id and q.done and q.place_kind = p.place_kind
                and coalesce(q.ops_unit_id, 0) = coalesce(p.ops_unit_id, 0) and q.outcome is distinct from 'Repeat punch, ignored'
                and q.punched_at <= p.punched_at and q.punched_at > p.punched_at - make_interval(mins => st.repeat_minutes)) then
    update ops.machine_punch set done = true, outcome = 'Repeat punch, ignored' where id = p.id;
    return 'Repeat punch, ignored';
  end if;

  -- which way: a machine set to one way; or its own in/out key when the office chose that (many machines send "in" for every
  -- punch unless a key is pressed, so the default turns each punch round from the last one instead)
  v_dir := case when v_mode in ('in', 'out') then v_mode when v_mode = 'machine' then p.machine_dir end;
  if v_dir is null then
    if p.place_kind = 'hostel' then
      select l.kind into v_prev from ops.hostel_checkin_log l
       where l.student_id = p.student_id and l.kind in ('in', 'out') and l.at < p.punched_at order by l.at desc limit 1;
      v_dir := case when v_prev = 'out' then 'in' else 'out' end;   -- someone who lives there is in until they go out
    elsif p.place_kind = 'library' then
      v_dir := case when exists (select 1 from ops.library_visit v where v.student_id = p.student_id and v.branch_unit_id = p.ops_unit_id
                                   and v.out_at is null and v.in_at <= p.punched_at and v.in_at > p.punched_at - interval '14 hours')
                    then 'out' else 'in' end;
    else
      select q.direction into v_prev from ops.machine_punch q
       where q.student_id = p.student_id and q.id <> p.id and q.done and q.place_kind = p.place_kind and q.direction is not null
         and q.punched_at >= v_day_start and q.punched_at < p.punched_at
       order by q.punched_at desc limit 1;
      v_dir := case when v_prev = 'in' then 'out' else 'in' end;    -- the first punch of the day is in
    end if;
  end if;

  v_gate := exists (select 1 from ops.ops_unit u where u.id = p.ops_unit_id and u.school_id = p.school_id and u.kind = 'gate');

  if k.status <> 'active' then
    v_out := case when k.status = 'suspended' then 'Suspended student' else 'Not an active student' end;
    if v_gate then
      insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, student_id, label, result, note, source, device_id)
      values (p.school_id, p.ops_unit_id, p.punched_at, v_dir, 'student', p.student_id, v_label, 'flagged',
              left(v_out || ' (machine: ' || p.device_name || ')', 200), 'machine', p.device_id);
    end if;
    update ops.machine_punch set done = true, direction = v_dir, outcome = v_out where id = p.id;
    return v_out;
  end if;

  if p.place_kind = 'entry' then
    if v_dir = 'in' and st.mark_day then
      if k.section_id is null then v_out := 'Not in a class this year: logged only';
      elsif v_day > v_today then v_out := 'Machine clock is ahead: not counted';
      elsif v_day < v_today - 7 then v_out := 'More than 7 days old: logged only';
      elsif extract(isodow from v_day) = 7 then v_out := 'Sunday: attendance not marked';
      else
        select e.title into v_holiday from public.event e where e.school_id = p.school_id and e.event_type = 'holiday'
           and v_day between e.start_date and coalesce(e.end_date, e.start_date) and e.class_id is null limit 1;
        if v_holiday is not null then v_out := 'Holiday: attendance not marked';
        else
          v_new := case when v_late is not null and v_t > v_late then 'late' else 'present' end;
          select a.id, a.status::text as stat, a.source into v_rec from acad.attendance_record a
           where a.student_id = p.student_id and a.on_date = v_day and a.period is null order by a.id limit 1;
          if v_rec.id is null then
            insert into acad.attendance_record (student_id, section_id, academic_year_id, on_date, status, marked_by, school_id, source)
            values (p.student_id, k.section_id, k.academic_year_id, v_day, v_new::public.attendance_status, null, p.school_id, 'machine');
            v_out := 'Marked ' || v_new; v_first := true;
          elsif exists (select 1 from ops.machine_punch q where q.student_id = p.student_id and q.id <> p.id and q.done
                          and q.place_kind = 'entry' and q.direction = 'in' and q.punched_at >= v_day_start and q.punched_at < v_day_start + interval '1 day') then
            -- the day was already worked out from a machine punch: only an earlier punch arriving late changes a machine "late"
            if v_rec.source = 'machine' and v_rec.stat = 'late' and v_new = 'present' then
              update acad.attendance_record set status = 'present' where id = v_rec.id;
              v_out := 'Earlier punch arrived: now present';
            else
              v_out := 'Already marked ' || v_rec.stat;
            end if;
          elsif v_rec.stat = 'absent' then
            update acad.attendance_record set status = v_new::public.attendance_status where id = v_rec.id;
            v_out := 'Was absent: now marked ' || v_new; v_first := true;
          else
            v_out := 'Already marked ' || v_rec.stat;
          end if;
        end if;
      end if;
    else
      v_out := case when v_dir = 'in' then 'Came in' else 'Went out' end;
    end if;
    if v_gate then
      if v_dir = 'out' and not v_higher and not exists (
           select 1 from ops.gate_pass g where g.student_id = p.student_id and g.school_id = p.school_id and g.status in ('approved', 'left')
              and (g.leave_at at time zone 'Asia/Kolkata')::date = v_day) then
        v_flag := true; v_out := 'Went out without an approved gate pass';
      end if;
      insert into ops.gate_log (school_id, ops_unit_id, at, direction, subject, student_id, label, result, note, source, device_id)
      values (p.school_id, p.ops_unit_id, p.punched_at, v_dir, 'student', p.student_id, v_label, case when v_flag then 'flagged' else 'ok' end,
              left(v_out || ' (machine: ' || p.device_name || ')', 200), 'machine', p.device_id);
    end if;
    if v_first and not v_higher and st.tell_arrival and v_day = v_today and p.punched_at > now() - interval '3 hours' then
      perform public.notify_family(p.school_id, 'arrival', 'arrival:' || p.student_id || ':' || v_day, p.student_id,
        jsonb_build_object('name', k.full_name, 'time', to_char(p.punched_at at time zone 'Asia/Kolkata', 'HH24:MI'), 'place', p.device_name),
        'Arrived at school', '{name} arrived at {time} ({place}).', '/dashboard/attendance');
    end if;

  elsif p.place_kind = 'hostel' then
    select case when u.kind = 'block' then u.parent_id else u.id end into v_hunit from ops.ops_unit u where u.id = p.ops_unit_id and u.school_id = p.school_id;
    select u.legacy_ref into v_hostel from ops.ops_unit u where u.id = v_hunit and u.kind = 'hostel';
    v_room := app.opsb_student_room(p.student_id);
    if v_hostel is null then
      v_out := case when v_dir = 'in' then 'Came in' else 'Went out' end || ' (machine place is not set to a hostel)';
    elsif v_room is null or (select r.hostel_id from ops.hostel_room r where r.id = v_room) is distinct from v_hostel then
      v_out := 'Does not live in this hostel';
    else
      if v_dir = 'out' then
        select * into hp from ops.hostel_pass x where x.student_id = p.student_id and x.status = 'approved'
           and p.punched_at between x.out_at - interval '3 hours' and x.back_by order by x.out_at limit 1 for update;
        if hp.id is not null then
          update ops.hostel_pass set status = 'out', left_at = p.punched_at where id = hp.id;
          if p.punched_at > now() - interval '6 hours' then
            perform public.notify_family(hp.school_id, 'announcement', 'hpass:' || hp.id || ':left', hp.student_id,
              jsonb_build_object('now', to_char(p.punched_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'back', to_char(hp.back_by at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
              'Left the hostel', 'Left the hostel at {now}; due back by {back}.', '/dashboard/hostel');
          end if;
          v_out := 'Out on pass';
        else
          v_out := 'Out without an approved pass';
        end if;
      else
        select * into hp from ops.hostel_pass x where x.student_id = p.student_id and x.status = 'out' and x.left_at <= p.punched_at
         order by x.left_at desc limit 1 for update;
        if hp.id is not null then
          update ops.hostel_pass set status = 'back', returned_at = p.punched_at where id = hp.id;
          if p.punched_at > now() - interval '6 hours' then
            perform public.notify_family(hp.school_id, 'announcement', 'hpass:' || hp.id || ':back', hp.student_id,
              jsonb_build_object('now', to_char(p.punched_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')),
              case when p.punched_at > hp.back_by then 'Back at the hostel (late)' else 'Back at the hostel' end, 'Back at the hostel at {now}.', '/dashboard/hostel');
          end if;
          v_out := case when p.punched_at > hp.back_by then 'Back, late' else 'Back on time' end;
        else
          v_out := 'Came in';
        end if;
      end if;
      insert into ops.hostel_checkin_log (school_id, unit_id, hostel_id, student_id, kind, at, pass_id, note, device_id)
      values (p.school_id, coalesce(app.opsb_room_unit(v_room), v_hunit), v_hostel, p.student_id, v_dir, p.punched_at, hp.id,
              left('Machine: ' || p.device_name || '. ' || v_out, 200), p.device_id);
    end if;

  elsif p.place_kind = 'library' then
    if not exists (select 1 from ops.ops_unit u where u.id = p.ops_unit_id and u.school_id = p.school_id and u.kind = 'library') then
      v_out := case when v_dir = 'in' then 'Came in' else 'Went out' end || ' (machine place is not set to a library)';
    elsif v_dir = 'in' then
      insert into ops.library_visit (school_id, branch_unit_id, student_id, in_at, source, device_id)
      values (p.school_id, p.ops_unit_id, p.student_id, p.punched_at, 'machine', p.device_id);
      v_out := 'In the library';
    else
      update ops.library_visit set out_at = p.punched_at
       where id = (select v.id from ops.library_visit v where v.student_id = p.student_id and v.branch_unit_id = p.ops_unit_id
                      and v.out_at is null and v.in_at <= p.punched_at order by v.in_at desc limit 1);
      v_out := 'Left the library';
    end if;

  else
    v_out := case when v_dir = 'in' then 'Came in' else 'Went out' end;
  end if;

  update ops.machine_punch set done = true, direction = v_dir, outcome = left(v_out, 120) where id = p.id;
  return v_out;
end $$;

-- New raw punches of a machine (hr.punch_raw ids) that HR did not match to an employee: recorded for the campus and worked out.
create or replace function ops._machine_take(p_device bigint, p_ids bigint[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare d hr.punch_device; st ops.machine_setting; v_p record; n int := 0; v_quiet text;
begin
  if p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  select * into d from hr.punch_device where id = p_device;
  if d.id is null or not d.for_students or d.school_id is null then return 0; end if;
  select * into st from ops.machine_setting where school_id = d.school_id;
  if st.school_id is null or not st.students_on then return 0; end if;
  insert into ops.machine_punch (school_id, raw_id, device_id, device_name, place_kind, ops_unit_id, user_code, student_id, punched_at, machine_dir)
  select d.school_id, pr.id, d.id, d.name, d.place_kind, d.ops_unit_id, pr.user_code,
         ops._machine_student_for(d.school_id, pr.user_code, st.match_by), pr.punched_at, pr.direction
    from hr.punch_raw pr
   where pr.id = any (p_ids) and pr.device_id = d.id and pr.employee_id is null
  on conflict (raw_id) do nothing;
  -- machine rows in the gate / hostel / library logs are not people's edits: kept out of the change log
  v_quiet := current_setting('audit.quiet', true);
  perform set_config('audit.quiet', 'on', true);
  for v_p in select mp.id from ops.machine_punch mp where mp.raw_id = any (p_ids) and not mp.done and mp.student_id is not null
             order by mp.punched_at, mp.id loop
    perform ops._machine_apply(v_p.id);
    n := n + 1;
  end loop;
  perform set_config('audit.quiet', coalesce(v_quiet, ''), true);
  return n;
end $$;

-- Waiting matched punches of a campus (after a code is mapped or the campus switches on), oldest first, at most p_n.
create or replace function ops._machine_replay(p_school bigint, p_n int) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_p record; n int := 0; v_quiet text;
begin
  v_quiet := current_setting('audit.quiet', true);
  perform set_config('audit.quiet', 'on', true);
  for v_p in select mp.id from ops.machine_punch mp where mp.school_id = p_school and not mp.done and mp.student_id is not null
             order by mp.punched_at, mp.id limit greatest(p_n, 1) loop
    perform ops._machine_apply(v_p.id);
    n := n + 1;
  end loop;
  perform set_config('audit.quiet', coalesce(v_quiet, ''), true);
  return n;
end $$;

revoke all on function ops._machine_student_for(bigint, text, text), ops._machine_apply(bigint), ops._machine_take(bigint, bigint[]),
  ops._machine_replay(bigint, int) from public, anon, authenticated;

-- ------------------------------------------------------------------ 4. the push call: direction kept; student-only machines never match employees
-- p_rows: [{"u": user code, "t": time, "d": "in"|"out" (optional, the machine's own key)}]. Otherwise as 0308 / 0387.
create or replace function hr.device_ingest(p_serial text, p_token text, p_rows jsonb, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare d hr.punch_device; v_newip integer := 0; v_new integer := 0; v_unk integer := 0; v_q bigint; v_ids bigint[];
begin
  if p_token is not null and p_token ~ '^[0-9a-f]{64}$' then
    select * into d from hr.punch_device where token_hash = encode(sha256(convert_to(p_token, 'utf8')), 'hex') and active;
  elsif p_serial is not null and char_length(p_serial) between 3 and 60 then
    select * into d from hr.punch_device where lower(serial) = lower(p_serial) and active;
  end if;
  if d.id is null then return jsonb_build_object('status', 'unknown'); end if;
  if d.allowed_ips is not null and cardinality(d.allowed_ips) > 0 and (p_ip is null or not (p_ip = any (d.allowed_ips))) then
    return jsonb_build_object('status', 'unknown');   -- not from this machine's allowed address
  end if;
  if p_ip is not null and p_ip <> '' then
    insert into hr.punch_device_ip (device_id, org_id, ip) values (d.id, d.org_id, left(p_ip, 45)) on conflict do nothing;
    get diagnostics v_newip = row_count;
    if v_newip = 1 and exists (select 1 from hr.punch_device_ip i where i.device_id = d.id and i.ip <> left(p_ip, 45)) then
      update hr.punch_device set ip_flag = 'Punches arrived from a new address: ' || left(p_ip, 45), ip_flag_at = now() where id = d.id;
    end if;
  end if;
  update hr.punch_device x set last_seen_at = now(), last_ip = left(p_ip, 45),
    win_count = case when x.win_start is null or x.win_start < now() - interval '1 minute' then 1 else x.win_count + 1 end,
    win_start = case when x.win_start is null or x.win_start < now() - interval '1 minute' then now() else x.win_start end
  where x.id = d.id returning * into d;
  if d.win_count > 240 then return jsonb_build_object('status', 'rate'); end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    perform hr.punch_queue_run(d.org_id, 10);
    return jsonb_build_object('status', 'ok', 'rows', 0, 'unknown', 0);
  end if;
  if jsonb_array_length(p_rows) > 1000 then return jsonb_build_object('status', 'bad'); end if;
  begin
    with src as (
      select btrim(x.u) as u,
             date_trunc('second', case when x.t ~ '(Z|[+-][0-9][0-9]:?[0-9][0-9])$' then x.t::timestamptz else (x.t::timestamp at time zone d.tz) end) as at,
             min(case when lower(btrim(x.d)) in ('in', 'out') then lower(btrim(x.d)) end) as dir
      from jsonb_to_recordset(p_rows) as x(u text, t text, d text)
      where x.u is not null and btrim(x.u) <> '' and char_length(btrim(x.u)) <= 40
        and x.t ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9]{2}:[0-9]{2}'
      group by 1, 2),
    ok as (select * from src where at between now() - interval '400 days' and now() + interval '1 day'),
    new_raw as (
      insert into hr.punch_raw (org_id, device_id, user_code, punched_at, employee_id, direction)
      select d.org_id, d.id, o.u, o.at, case when d.for_staff then coalesce(w.employee_id, e.id) end, o.dir
      from ok o
      left join hr.employee_work w on d.for_staff and w.org_id = d.org_id and lower(w.device_code) = lower(o.u)
      left join hr.employee e on d.for_staff and e.org_id = d.org_id and lower(e.code) = lower(o.u)
      on conflict (device_id, user_code, punched_at) do nothing
      returning id, employee_id, punched_at),
    ins_punch as (
      insert into hr.punch (org_id, employee_id, punched_at, source)
      select d.org_id, n.employee_id, n.punched_at, 'device' from new_raw n where n.employee_id is not null
      on conflict do nothing returning employee_id, punched_at),
    q as (
      insert into hr.punch_recompute_queue (org_id, employee_id, from_day, to_day)
      select d.org_id, i.employee_id, min((i.punched_at at time zone 'Asia/Kolkata')::date), max((i.punched_at at time zone 'Asia/Kolkata')::date)
      from ins_punch i group by i.employee_id
      on conflict (org_id, employee_id) do update set from_day = least(hr.punch_recompute_queue.from_day, excluded.from_day),
                                                      to_day = greatest(hr.punch_recompute_queue.to_day, excluded.to_day)
      returning 1)
    select (select count(*) from new_raw), (select count(*) from new_raw where employee_id is null), (select count(*) from q),
           (select array_agg(id) from new_raw where employee_id is null)
    into v_new, v_unk, v_q, v_ids;
  exception when others then
    return jsonb_build_object('status', 'bad');
  end;
  -- students (0910): never holds up the staff side; the raw punches stay in hr.punch_raw either way
  if d.for_students and v_ids is not null then
    begin
      perform ops._machine_take(d.id, v_ids);
    exception when others then
      raise warning 'device_ingest students (machine %): %', d.id, sqlerrm;
    end;
  end if;
  perform hr.punch_queue_run(d.org_id, 10);
  update hr.punch_device set last_push_at = now(), last_rows = v_new, total_rows = total_rows + v_new where id = d.id;
  return jsonb_build_object('status', 'ok', 'rows', v_new, 'unknown', v_unk);
end $$;
revoke all on function hr.device_ingest(text, text, jsonb, text) from public, anon, authenticated;
grant execute on function hr.device_ingest(text, text, jsonb, text) to service_role;

-- HR's unknown-code list: only staff machines, and not codes the campus matched to a student.
create or replace function hr.punch_unknown_codes(p_org uuid)
returns table (code text, punches bigint, first_at timestamptz, last_at timestamptz, device text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can see this'; end if;
  return query
    select min(r.user_code), count(*), min(r.punched_at), max(r.punched_at), min(d.name)
    from hr.punch_raw r join hr.punch_device d on d.org_id = r.org_id and d.id = r.device_id
    where r.org_id = p_org and r.employee_id is null and d.for_staff
      and not exists (select 1 from ops.machine_punch mp where mp.raw_id = r.id and mp.student_id is not null)
    group by lower(r.user_code) order by max(r.punched_at) desc limit 200;
end $$;

-- Linking a code to an employee takes only punches from staff machines.
create or replace function hr.punch_map_code(p_org uuid, p_code text, p_employee bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_code text := btrim(p_code); v_n integer; v_emp text;
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can map machine codes'; end if;
  select e.code into v_emp from hr.employee e where e.org_id = p_org and e.id = p_employee;
  if v_emp is null then raise exception 'Employee not found'; end if;
  if char_length(v_code) not between 1 and 40 then raise exception 'Enter the machine user code'; end if;
  if exists (select 1 from hr.employee_work w where w.org_id = p_org and lower(w.device_code) = lower(v_code) and w.employee_id <> p_employee) then
    raise exception 'That code already belongs to another employee'; end if;
  insert into hr.employee_work (org_id, employee_id, device_code) values (p_org, p_employee, v_code)
  on conflict (org_id, employee_id) do update set device_code = excluded.device_code;
  update hr.punch_raw r set employee_id = p_employee
   where r.org_id = p_org and r.employee_id is null and lower(r.user_code) = lower(v_code)
     and exists (select 1 from hr.punch_device d where d.id = r.device_id and d.for_staff)
     and not exists (select 1 from ops.machine_punch mp where mp.raw_id = r.id and mp.student_id is not null);
  get diagnostics v_n = row_count;
  insert into hr.punch (org_id, employee_id, punched_at, source)
  select p_org, p_employee, r.punched_at, 'device' from hr.punch_raw r where r.org_id = p_org and r.employee_id = p_employee and lower(r.user_code) = lower(v_code)
  on conflict do nothing;
  insert into hr.punch_recompute_queue (org_id, employee_id, from_day, to_day)
  select p_org, p_employee, min((r.punched_at at time zone 'Asia/Kolkata')::date), max((r.punched_at at time zone 'Asia/Kolkata')::date)
  from hr.punch_raw r where r.org_id = p_org and r.employee_id = p_employee and lower(r.user_code) = lower(v_code) having count(*) > 0
  on conflict (org_id, employee_id) do update set from_day = least(hr.punch_recompute_queue.from_day, excluded.from_day), to_day = greatest(hr.punch_recompute_queue.to_day, excluded.to_day);
  perform hr.punch_queue_run(p_org, 5);
  perform hr.log_event(p_org, 'change', 'code_mapped', 'punch_device', null, v_emp || ' = ' || v_code, null, jsonb_build_object('punches', v_n));
  return v_n;
end $$;

-- ------------------------------------------------------------------ 5. HR: campus and use of a machine, campuses, punch log
create or replace function hr.punch_campuses(p_org uuid) returns table (id bigint, name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can see this'; end if;
  return query select s.id, s.name from public.school s
    where s.id in (select x from core.account_schools((select o.account_id from core.organisation o where o.id = p_org)) x)
    order by s.name;
end $$;

create or replace function hr.punch_device_use(p_org uuid, p_id bigint, p_school bigint, p_students boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_acct uuid;
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can change attendance machines'; end if;
  select o.account_id into v_acct from core.organisation o where o.id = p_org;
  if p_school is not null and (v_acct is null or p_school not in (select x from core.account_schools(v_acct) x)) then
    raise exception 'Choose a campus of this institution'; end if;
  if coalesce(p_students, false) and p_school is null then raise exception 'Choose the campus the machine stands at'; end if;
  update hr.punch_device set school_id = p_school, for_students = coalesce(p_students, false),
         ops_unit_id = case when p_school is distinct from school_id then null else ops_unit_id end
   where org_id = p_org and id = p_id and for_staff returning name into v_name;
  if v_name is null then raise exception 'Machine not found'; end if;
end $$;

-- Staff punches of one day as the machines sent them (one machine or all), with the person when known.
create or replace function hr.punch_log(p_org uuid, p_day date, p_device bigint default null)
returns table (at timestamptz, code text, direction text, device_id bigint, device text, employee_id bigint, employee text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(hr.is_admin(p_org), false) then raise exception 'Only HR admins can see this'; end if;
  return query
    select r.punched_at, r.user_code, r.direction, d.id, d.name, e.id, e.full_name
      from hr.punch_raw r join hr.punch_device d on d.id = r.device_id
      left join hr.employee e on e.org_id = r.org_id and e.id = r.employee_id
     where r.org_id = p_org and d.for_staff and (p_device is null or r.device_id = p_device)
       and r.punched_at >= (p_day::timestamp at time zone 'Asia/Kolkata') and r.punched_at < ((p_day + 1)::timestamp at time zone 'Asia/Kolkata')
       and not exists (select 1 from ops.machine_punch mp where mp.raw_id = r.id and mp.student_id is not null)
     order by r.punched_at desc limit 2000;
end $$;

revoke all on function hr.punch_campuses(uuid), hr.punch_device_use(uuid, bigint, bigint, boolean), hr.punch_log(uuid, date, bigint) from public, anon;
grant execute on function hr.punch_campuses(uuid), hr.punch_device_use(uuid, bigint, bigint, boolean), hr.punch_log(uuid, date, bigint) to authenticated, service_role;

-- ------------------------------------------------------------------ 6. Operations: the campus machine list and settings (office)
create or replace function public.ops_machine_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); st ops.machine_setting; v_higher boolean;
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can see machine settings'; end if;
  v_higher := public.is_higher_ed(v_school);
  select * into st from ops.machine_setting where school_id = v_school;
  return jsonb_build_object('students_on', coalesce(st.students_on, false), 'mark_day', coalesce(st.mark_day, not v_higher),
    'match_by', coalesce(st.match_by, 'admission'), 'repeat_minutes', coalesce(st.repeat_minutes, 5), 'tell_arrival', coalesce(st.tell_arrival, false),
    'not_arrived_by', to_char(st.not_arrived_by, 'HH24:MI'), 'tell_not_arrived', coalesce(st.tell_not_arrived, false),
    'silent_hours', coalesce(st.silent_hours, 3), 'higher_ed', v_higher,
    'late_after', (select to_char(sc.late_after, 'HH24:MI') from public.school sc where sc.id = v_school));
end $$;

create or replace function public.ops_machine_settings_save(p_students_on boolean, p_mark_day boolean, p_match_by text, p_repeat_minutes int,
  p_tell_arrival boolean, p_not_arrived_by time, p_tell_not_arrived boolean, p_silent_hours int) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_higher boolean; v_was boolean; n int := 0;
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can change machine settings'; end if;
  if p_match_by not in ('admission', 'roll', 'map_only') then raise exception 'Choose how machine codes find students'; end if;
  if coalesce(p_repeat_minutes, 0) not between 1 and 120 then raise exception 'Repeat punches: 1 to 120 minutes'; end if;
  if coalesce(p_silent_hours, -1) not between 0 and 72 then raise exception 'Quiet machine notice: 0 to 72 hours'; end if;
  if coalesce(p_tell_not_arrived, false) and p_not_arrived_by is null then raise exception 'Give the time for the "not arrived" notice'; end if;
  v_higher := public.is_higher_ed(v_school);
  select students_on into v_was from ops.machine_setting where school_id = v_school;
  insert into ops.machine_setting (school_id, students_on, mark_day, match_by, repeat_minutes, tell_arrival, not_arrived_by, tell_not_arrived, silent_hours, updated_by, updated_at)
  values (v_school, coalesce(p_students_on, false), coalesce(p_mark_day, not v_higher), p_match_by, p_repeat_minutes,
          coalesce(p_tell_arrival, false) and not v_higher, p_not_arrived_by, coalesce(p_tell_not_arrived, false) and not v_higher, p_silent_hours, app.my_staff_id(), now())
  on conflict (school_id) do update set students_on = excluded.students_on, mark_day = excluded.mark_day, match_by = excluded.match_by,
    repeat_minutes = excluded.repeat_minutes, tell_arrival = excluded.tell_arrival, not_arrived_by = excluded.not_arrived_by,
    tell_not_arrived = excluded.tell_not_arrived, silent_hours = excluded.silent_hours, updated_by = excluded.updated_by, updated_at = now();
  -- punches that came in while it was off are not worked out later; a new code rule finds students for waiting punches
  update ops.machine_punch mp set student_id = ops._machine_student_for(v_school, mp.user_code, p_match_by)
   where mp.school_id = v_school and mp.student_id is null and mp.punched_at > now() - interval '7 days'
     and exists (select 1 from hr.punch_raw pr where pr.id = mp.raw_id and pr.employee_id is null);
  if coalesce(p_students_on, false) then n := ops._machine_replay(v_school, 3000); end if;
  return n;
end $$;

create or replace function public.ops_machine_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_start timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can see attendance machines'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', d.name, 'vendor', d.vendor, 'serial', d.serial, 'model', d.model, 'tz', d.tz, 'token_hint', d.token_hint,
      'place_kind', d.place_kind, 'unit_id', d.ops_unit_id, 'unit', u.name, 'unit_kind', u.kind, 'for_staff', d.for_staff, 'for_students', d.for_students,
      'direction_mode', d.direction_mode, 'active', d.active, 'retired_at', d.retired_at, 'last_seen_at', d.last_seen_at, 'last_push_at', d.last_push_at,
      'online', coalesce(d.last_seen_at > now() - interval '15 minutes', false),
      'students_today', (select count(*) from ops.machine_punch mp where mp.device_id = d.id and mp.punched_at >= v_start and mp.student_id is not null),
      'staff_today', case when d.for_staff then (select count(*) from hr.punch_raw r where r.device_id = d.id and r.punched_at >= v_start and r.employee_id is not null) else 0 end,
      'unmatched', (select count(*) from ops.machine_punch mp where mp.device_id = d.id and mp.student_id is null and mp.punched_at > now() - interval '30 days'
                      and exists (select 1 from hr.punch_raw pr where pr.id = mp.raw_id and pr.employee_id is null)))
      order by d.retired_at nulls first, d.name)
    from hr.punch_device d left join ops.ops_unit u on u.id = d.ops_unit_id
   where d.school_id = v_school), '[]'::jsonb);
end $$;

-- the place must be a unit of this campus that fits the kind of place
create or replace function ops._machine_place_ok(p_school bigint, p_place text, p_unit bigint) returns void
language plpgsql stable security definer set search_path = '' as $$
declare v_kind text;
begin
  if p_place not in ('entry', 'hostel', 'library', 'classroom', 'other') then raise exception 'Choose what kind of place it is'; end if;
  if p_unit is null then
    if p_place in ('hostel', 'library') then raise exception 'Choose the hostel or library'; end if;
    return;
  end if;
  select u.kind into v_kind from ops.ops_unit u where u.id = p_unit and u.school_id = p_school and u.active;
  if v_kind is null then raise exception 'That place is not at this campus'; end if;
  if (p_place = 'entry' and v_kind <> 'gate') or (p_place = 'hostel' and v_kind not in ('hostel', 'block')) or (p_place = 'library' and v_kind <> 'library') then
    raise exception 'That place does not fit: entry needs a gate, hostel a hostel or block, library a library';
  end if;
end $$;
revoke all on function ops._machine_place_ok(bigint, text, bigint) from public, anon, authenticated;

-- A student-only machine added by the campus office (no HR needed). Returns {id, token}: the secret is shown once.
create or replace function public.ops_machine_add(p_name text, p_vendor text, p_serial text, p_model text, p_place text, p_unit bigint, p_mode text, p_tz text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_org uuid; v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_id bigint; v_ser text := nullif(btrim(p_serial), '');
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can add attendance machines'; end if;
  select sc.org_id into v_org from public.school sc where sc.id = v_school;
  if v_org is null then raise exception 'This campus has no organisation record yet. Ask Eternity support.'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the machine a name'; end if;
  if p_vendor not in ('zkteco', 'cosec', 'hikvision', 'biostar', 'realtime', 'mantra', 'other') then raise exception 'Choose the make'; end if;
  if p_mode not in ('auto', 'machine', 'in', 'out') then raise exception 'Choose which way the machine counts'; end if;
  if coalesce(p_tz, '') = '' or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = p_tz) then raise exception 'Unknown time zone'; end if;
  if p_vendor = 'zkteco' and v_ser is null then raise exception 'Enter the serial number printed on the machine'; end if;
  if v_ser is not null and exists (select 1 from hr.punch_device d where lower(d.serial) = lower(v_ser)) then
    raise exception 'This serial number is already registered (HR or another campus may have added it)'; end if;
  perform ops._machine_place_ok(v_school, p_place, p_unit);
  insert into hr.punch_device (org_id, name, vendor, serial, model, location, tz, token_hash, token_hint, school_id, ops_unit_id, place_kind,
                               for_staff, for_students, direction_mode, created_by)
  values (v_org, btrim(p_name), p_vendor, v_ser, nullif(btrim(p_model), ''), (select u.name from ops.ops_unit u where u.id = p_unit), p_tz,
          encode(sha256(convert_to(v_tok, 'utf8')), 'hex'), right(v_tok, 4), v_school, p_unit, p_place, false, true, p_mode, auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_tok);
end $$;

-- Rename, move, students on / off, which way. HR's staff side of a shared machine is left alone.
create or replace function public.ops_machine_save(p_id bigint, p_name text, p_place text, p_unit bigint, p_students boolean, p_mode text, p_tz text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); d hr.punch_device;
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can change attendance machines'; end if;
  select * into d from hr.punch_device where id = p_id and school_id = v_school;
  if d.id is null then raise exception 'Machine not found at this campus'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 80 then raise exception 'Give the machine a name'; end if;
  if p_mode not in ('auto', 'machine', 'in', 'out') then raise exception 'Choose which way the machine counts'; end if;
  if coalesce(p_tz, '') = '' or not exists (select 1 from pg_catalog.pg_timezone_names n where n.name = p_tz) then raise exception 'Unknown time zone'; end if;
  if not coalesce(p_students, false) and not d.for_staff then raise exception 'Nobody would use this machine. Retire it instead.'; end if;
  perform ops._machine_place_ok(v_school, p_place, p_unit);
  update hr.punch_device set name = btrim(p_name), place_kind = p_place, ops_unit_id = p_unit, for_students = coalesce(p_students, false),
         direction_mode = p_mode, tz = p_tz, location = coalesce((select u.name from ops.ops_unit u where u.id = p_unit), location)
   where id = p_id;
end $$;

-- Retire (stops taking punches; history stays) or bring back a student-only machine; a staff machine is retired in HR.
create or replace function public.ops_machine_set_active(p_id bigint, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); d hr.punch_device;
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can change attendance machines'; end if;
  select * into d from hr.punch_device where id = p_id and school_id = v_school;
  if d.id is null then raise exception 'Machine not found at this campus'; end if;
  if d.for_staff then raise exception 'HR uses this machine for staff. Switch students off here, or retire it in Eternity HR.'; end if;
  update hr.punch_device set active = coalesce(p_on, false), retired_at = case when coalesce(p_on, false) then null else now() end where id = p_id;
end $$;

create or replace function public.ops_machine_rotate(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); d hr.punch_device;
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can change attendance machines'; end if;
  select * into d from hr.punch_device where id = p_id and school_id = v_school;
  if d.id is null then raise exception 'Machine not found at this campus'; end if;
  if d.for_staff then raise exception 'HR keeps this machine''s secret. Make a new one in Eternity HR.'; end if;
  update hr.punch_device set token_hash = encode(sha256(convert_to(v_tok, 'utf8')), 'hex'), token_hint = right(v_tok, 4) where id = p_id;
  return v_tok;
end $$;

-- ------------------------------------------------------------------ 7. Operations: punches, report, unmatched codes, code list
create or replace function public.ops_machine_punches(p_day date, p_device bigint default null)
returns table (id bigint, at timestamptz, device_id bigint, device text, place_kind text, code text, student_id bigint, student text, class text,
               direction text, outcome text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not (coalesce(app.ops_admin(), false) or exists (select 1 from hr.punch_device d where d.school_id = v_school
            and d.ops_unit_id = any (app.my_ops_unit_ids('viewer')::bigint[]) and (p_device is null or d.id = p_device))) then
    raise exception 'Only the campus office or the staff of that place can see machine punches';
  end if;
  return query
    select mp.id, mp.punched_at, mp.device_id, mp.device_name, mp.place_kind, mp.user_code, mp.student_id, s.full_name,
           (select cl.name || '-' || sec.name from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.class cl on cl.id = sec.class_id
             where e.student_id = mp.student_id and e.status = 'active' order by e.academic_year_id desc limit 1),
           mp.direction, coalesce(mp.outcome, case when mp.student_id is null then 'Code not matched to a student' end)
      from ops.machine_punch mp left join public.student s on s.id = mp.student_id
     where mp.school_id = v_school and (p_device is null or mp.device_id = p_device)
       and (coalesce(app.ops_admin(), false) or mp.ops_unit_id = any (app.my_ops_unit_ids('viewer')::bigint[]))
       and mp.punched_at >= (p_day::timestamp at time zone 'Asia/Kolkata') and mp.punched_at < ((p_day + 1)::timestamp at time zone 'Asia/Kolkata')
     order by mp.punched_at desc limit 3000;
end $$;

create or replace function public.ops_machine_day_report(p_day date)
returns table (device_id bigint, device text, place_kind text, punches bigint, students bigint, ins bigint, outs bigint, unmatched bigint,
               repeats bigint, first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can see this report'; end if;
  return query
    select mp.device_id, min(mp.device_name), min(mp.place_kind), count(*), count(distinct mp.student_id),
           count(*) filter (where mp.direction = 'in'), count(*) filter (where mp.direction = 'out'),
           count(*) filter (where mp.student_id is null), count(*) filter (where mp.outcome = 'Repeat punch, ignored'),
           min(mp.punched_at), max(mp.punched_at)
      from ops.machine_punch mp
     where mp.school_id = v_school
       and mp.punched_at >= (p_day::timestamp at time zone 'Asia/Kolkata') and mp.punched_at < ((p_day + 1)::timestamp at time zone 'Asia/Kolkata')
     group by mp.device_id order by 2;
end $$;

create or replace function public.ops_machine_unmatched()
returns table (code text, device_id bigint, device text, punches bigint, first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can see this'; end if;
  return query
    select min(mp.user_code), mp.device_id, min(mp.device_name), count(*), min(mp.punched_at), max(mp.punched_at)
      from ops.machine_punch mp
     where mp.school_id = v_school and mp.student_id is null and mp.punched_at > now() - interval '30 days'
       and exists (select 1 from hr.punch_raw pr where pr.id = mp.raw_id and pr.employee_id is null)
     group by lower(mp.user_code), mp.device_id order by max(mp.punched_at) desc limit 300;
end $$;

-- Map codes to students: [{code, student (id) | admission (admission / university registration number)}], at most 2000.
-- Waiting punches with those codes (last 7 days count for attendance; older are logged) are then worked out.
-- Returns {mapped, punches, errors: [{code, error}]}.
create or replace function public.ops_machine_map(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_row jsonb; v_code text; v_stu bigint; v_n int; v_other bigint; v_errs jsonb := '[]';
  v_mapped int := 0; v_p int := 0;
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can link machine codes'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 2000 then raise exception 'At most 2,000 rows at a time'; end if;
  for v_row in select x from jsonb_array_elements(p_rows) x loop
    v_code := btrim(coalesce(v_row ->> 'code', ''));
    v_stu := null; v_n := 0;
    if char_length(v_code) not between 1 and 40 then
      v_errs := v_errs || jsonb_build_object('code', left(v_code, 40), 'error', 'Machine code missing or too long'); continue;
    end if;
    if (v_row ->> 'student') ~ '^[0-9]{1,18}$' then
      select s.id into v_stu from public.student s where s.id = (v_row ->> 'student')::bigint and s.school_id = v_school;
      v_n := case when v_stu is null then 0 else 1 end;
    else
      select min(s.id), count(*) into v_stu, v_n from public.student s where s.school_id = v_school
         and (lower(s.admission_no) = lower(btrim(coalesce(v_row ->> 'admission', ''))) or lower(s.university_reg_no) = lower(btrim(coalesce(v_row ->> 'admission', ''))));
    end if;
    if v_n <> 1 then
      v_errs := v_errs || jsonb_build_object('code', v_code, 'error', case when v_n = 0 then 'No student with that number here' else 'More than one student has that number' end);
      continue;
    end if;
    select m.student_id into v_other from ops.machine_student_code m where m.school_id = v_school and lower(m.code) = lower(v_code);
    if v_other is not null and v_other <> v_stu then
      v_errs := v_errs || jsonb_build_object('code', v_code, 'error', 'Code already linked to ' || (select s.full_name from public.student s where s.id = v_other) || '; unlink it first');
      continue;
    end if;
    insert into ops.machine_student_code (school_id, code, student_id, created_by) values (v_school, v_code, v_stu, app.my_staff_id())
    on conflict (school_id, lower(code)) do nothing;
    update ops.machine_punch mp set student_id = v_stu
     where mp.school_id = v_school and mp.student_id is null and lower(mp.user_code) = lower(v_code)
       and exists (select 1 from hr.punch_raw pr where pr.id = mp.raw_id and pr.employee_id is null);
    v_mapped := v_mapped + 1;
  end loop;
  v_p := ops._machine_replay(v_school, 5000);
  return jsonb_build_object('mapped', v_mapped, 'punches', v_p, 'errors', v_errs);
end $$;

create or replace function public.ops_machine_codes(p_search text default null)
returns table (code text, student_id bigint, student text, admission_no text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_q text := lower(btrim(coalesce(p_search, '')));
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can see this'; end if;
  return query
    select m.code, m.student_id, s.full_name, coalesce(s.admission_no, s.university_reg_no), m.created_at
      from ops.machine_student_code m join public.student s on s.id = m.student_id
     where m.school_id = v_school
       and (v_q = '' or lower(m.code) = v_q or lower(s.full_name) like '%' || v_q || '%' or lower(s.admission_no) = v_q)
     order by m.created_at desc limit 300;
end $$;

create or replace function public.ops_machine_unmap(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if not coalesce(app.ops_admin(), false) then raise exception 'Only the campus office can unlink machine codes'; end if;
  delete from ops.machine_student_code where school_id = v_school and lower(code) = lower(btrim(p_code));
  if not found then raise exception 'That code is not linked'; end if;
end $$;

-- ------------------------------------------------------------------ 8. CampusTwin: a student's own punches (and the family's, for schools)
create or replace function public.my_machine_punches(p_student bigint, p_days int default 15)
returns table (at timestamptz, direction text, machine text, place_kind text, outcome text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_role text;
begin
  select m.role::text into v_role from public.current_membership() m limit 1;
  if p_student is null or not (p_student in (select app.my_owned_students()) or coalesce(app.is_admin_scope(), false)) then return; end if;
  if v_role = 'guardian' and public.is_higher_ed(v_school) then return; end if;   -- colleges / universities: the student's own
  return query
    select mp.punched_at, mp.direction, mp.device_name, mp.place_kind, mp.outcome
      from ops.machine_punch mp
     where mp.student_id = p_student and mp.school_id = v_school and mp.done and mp.outcome is distinct from 'Repeat punch, ignored'
       and mp.punched_at > now() - make_interval(days => least(greatest(coalesce(p_days, 15), 1), 60))
     order by mp.punched_at desc limit 200;
end $$;

revoke all on function public.ops_machine_settings(), public.ops_machine_settings_save(boolean, boolean, text, int, boolean, time, boolean, int),
  public.ops_machine_list(), public.ops_machine_add(text, text, text, text, text, bigint, text, text),
  public.ops_machine_save(bigint, text, text, bigint, boolean, text, text), public.ops_machine_set_active(bigint, boolean), public.ops_machine_rotate(bigint),
  public.ops_machine_punches(date, bigint), public.ops_machine_day_report(date), public.ops_machine_unmatched(), public.ops_machine_map(jsonb),
  public.ops_machine_codes(text), public.ops_machine_unmap(text), public.my_machine_punches(bigint, int) from public, anon;
grant execute on function public.ops_machine_settings(), public.ops_machine_settings_save(boolean, boolean, text, int, boolean, time, boolean, int),
  public.ops_machine_list(), public.ops_machine_add(text, text, text, text, text, bigint, text, text),
  public.ops_machine_save(bigint, text, text, bigint, boolean, text, text), public.ops_machine_set_active(bigint, boolean), public.ops_machine_rotate(bigint),
  public.ops_machine_punches(date, bigint), public.ops_machine_day_report(date), public.ops_machine_unmatched(), public.ops_machine_map(jsonb),
  public.ops_machine_codes(text), public.ops_machine_unmap(text), public.my_machine_punches(bigint, int) to authenticated, service_role;

-- ------------------------------------------------------------------ 9. every 5 minutes: quiet machines, "not arrived" notices
create or replace function public.ops_machine_sweep() returns jsonb
language plpgsql security definer set search_path = '' set statement_timeout = '25s' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_t time := (now() at time zone 'Asia/Kolkata')::time;
  v_start timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  v_m record; v_s record; v_k record; v_year bigint; n_silent int := 0; n_told int := 0;
begin
  if extract(isodow from v_today) = 7 then return jsonb_build_object('sunday', true); end if;
  -- 1. a machine of a campus that sent nothing for the campus's hours, on a working day between 08:00 and 18:00: the office, once a day
  if v_t between time '08:00' and time '18:00' then
    for v_m in
      select d.id, d.name, d.school_id, d.ops_unit_id, d.last_seen_at
        from hr.punch_device d join ops.machine_setting st on st.school_id = d.school_id
       where d.active and d.retired_at is null and st.silent_hours > 0
         and coalesce(d.last_seen_at, d.created_at) < now() - make_interval(hours => st.silent_hours)
         and not exists (select 1 from ops.machine_told t where t.kind = 'silent' and t.ref_id = d.id and t.on_date = v_today)
         and not exists (select 1 from public.event e where e.school_id = d.school_id and e.event_type = 'holiday'
                           and v_today between e.start_date and coalesce(e.end_date, e.start_date) and e.class_id is null)
       limit 200
    loop
      insert into ops.machine_told (kind, ref_id, on_date, school_id) values ('silent', v_m.id, v_today, v_m.school_id) on conflict do nothing;
      perform public.notify_safe(v_m.school_id, 'machine_silent', 'msilent:' || v_m.id || ':' || v_today || ':' || r.staff_id, null, r.staff_id, null,
          jsonb_build_object('machine', v_m.name, 'since', coalesce(to_char(v_m.last_seen_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'), 'it was added')),
          'Attendance machine silent: {machine}', '{machine} has sent nothing since {since}. Check its power, network and server address.', '/machines')
        from (select h.staff_id from app.ops_area_heads(v_m.school_id, v_m.ops_unit_id) h
              union select st.id from public.staff st where st.school_id = v_m.school_id and st.left_on is null and st.role::text in ('principal', 'office')) r;
      n_silent := n_silent + 1;
    end loop;
  end if;

  -- 2. schools that asked for it: a family whose child has neither punched in nor been marked by the set time
  for v_s in
    select st.school_id, st.not_arrived_by from ops.machine_setting st
     where st.students_on and st.tell_not_arrived and st.not_arrived_by is not null
       and v_t >= st.not_arrived_by and v_t < st.not_arrived_by + interval '90 minutes'
       and not public.is_higher_ed(st.school_id)
       and not exists (select 1 from public.event e where e.school_id = st.school_id and e.event_type = 'holiday'
                         and v_today between e.start_date and coalesce(e.end_date, e.start_date) and e.class_id is null)
  loop
    -- only when the entry machines are working: some student punched in today, and no entry machine is quiet for 30 minutes
    continue when not exists (select 1 from ops.machine_punch q where q.school_id = v_s.school_id and q.place_kind = 'entry' and q.punched_at >= v_start);
    continue when exists (select 1 from hr.punch_device d where d.school_id = v_s.school_id and d.for_students and d.active and d.place_kind = 'entry'
                            and coalesce(d.last_seen_at, d.created_at) < now() - interval '30 minutes');
    select y.id into v_year from public.academic_year y where y.school_id = v_s.school_id and y.is_current limit 1;
    for v_k in
      select e.student_id, stu.full_name from public.student_enrollment e join public.student stu on stu.id = e.student_id and stu.status = 'active'
       where e.school_id = v_s.school_id and e.status = 'active' and e.academic_year_id = v_year
         and not exists (select 1 from acad.attendance_record a where a.student_id = e.student_id and a.on_date = v_today and a.period is null)
         and not exists (select 1 from ops.machine_punch q where q.student_id = e.student_id and q.punched_at >= v_start)
         and not exists (select 1 from ops.hostel_allocation h where h.student_id = e.student_id and h.from_date <= v_today and (h.to_date is null or h.to_date >= v_today))
         and not public.has_approved_leave(e.student_id, v_today)
         and not exists (select 1 from ops.machine_told t where t.kind = 'not_arrived' and t.ref_id = e.student_id and t.on_date = v_today)
       limit 400
    loop
      insert into ops.machine_told (kind, ref_id, on_date, school_id) values ('not_arrived', v_k.student_id, v_today, v_s.school_id) on conflict do nothing;
      perform public.notify_family(v_s.school_id, 'not_arrived', 'not_arrived:' || v_k.student_id || ':' || v_today, v_k.student_id,
        jsonb_build_object('name', v_k.full_name, 'time', to_char(v_s.not_arrived_by, 'HH24:MI')),
        'Not arrived at school', '{name} has not arrived at school by {time}. If this is expected, no need to reply.', '/dashboard/attendance');
      n_told := n_told + 1;
    end loop;
  end loop;
  delete from ops.machine_told where on_date < v_today - 30;
  return jsonb_build_object('silent', n_silent, 'not_arrived', n_told);
end $$;
revoke all on function public.ops_machine_sweep() from public, anon, authenticated;
grant execute on function public.ops_machine_sweep() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'ops-machine-sweep') then perform cron.unschedule('ops-machine-sweep'); end if;
  perform cron.schedule('ops-machine-sweep', '*/5 * * * *', 'select public.ops_machine_sweep()');
end $$;

notify pgrst, 'reload schema';
commit;
