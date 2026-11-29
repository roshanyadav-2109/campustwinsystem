-- Attendance and hostel leftovers.
--   1. "I was present": a parent can ask for a correction for their child, as the student can; and for a whole day's
--      absence (schools mark the day, not lectures), which goes to the class teacher. The teacher is told who asked.
--   2. The Hostel menu is only for the office, the wardens, and hostel residents and their families (app.in_hostel).
--   3. An outing returns the same day (a night away is a home pass); the warden sees late returns: out past the time
--      given, outings not back by the end of the day, and passes returned late in the last 14 days.
begin;
alter table public.attendance_correction add column if not exists by_parent boolean not null default false;

create or replace function public.request_attendance_correction(p_student bigint, p_date date, p_period smallint, p_subject bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a public.attendance_record; v_id bigint; v_teacher bigint; v_parent boolean; v_who text;
begin
  if not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
  if (p_period is null) <> (p_subject is null) then raise exception 'Choose the lecture (period and subject), or the whole day'; end if;
  if nullif(trim(p_reason), '') is null or char_length(trim(p_reason)) < 3 then raise exception 'Say what happened (for example: I was in the class and answered the roll)'; end if;
  select * into a from public.attendance_record where student_id = p_student and on_date = p_date and period is not distinct from p_period
    and subject_id is not distinct from p_subject and school_id = public.current_school_id();
  if a.id is null then raise exception 'No attendance is marked for that %', case when p_period is null then 'day' else 'lecture' end; end if;
  if a.status <> 'absent' then raise exception 'That % is not marked absent', case when p_period is null then 'day' else 'lecture' end; end if;
  if p_date < (now() at time zone 'Asia/Kolkata')::date - 15 then raise exception 'Corrections can be asked within 15 days'; end if;
  v_parent := exists (select 1 from public.current_membership() m where m.role = 'guardian');
  insert into public.attendance_correction (school_id, student_id, section_id, subject_id, on_date, period, reason, requested_by, by_parent)
  values (a.school_id, p_student, a.section_id, p_subject, p_date, p_period, left(trim(p_reason), 500), auth.uid(), v_parent) returning id into v_id;
  -- told: the teacher who marked it, else (a whole day) the class teacher
  v_teacher := a.marked_by;
  if v_teacher is null and p_period is null then
    select ta.staff_id into v_teacher from public.teacher_allotment ta
     where ta.section_id = a.section_id and ta.is_class_teacher and ta.academic_year_id = a.academic_year_id limit 1;
  end if;
  v_who := (select full_name from public.student where id = p_student);
  if v_teacher is not null then
    perform public.notify_safe(a.school_id, 'announcement', 'att-corr:' || v_id, null, v_teacher, null,
      jsonb_build_object('who', case when v_parent then v_who || '''s parent' else v_who end, 'name', v_who, 'day', to_char(p_date, 'DD Mon')),
      'Attendance correction asked',
      case when v_parent then '{who} says {name} was present on {day}.' else '{who} says they were present on {day}.' end
        || case when p_period is null then ' See Attendance.' else ' See Attendance corrections.' end,
      case when p_period is null then '/dashboard/attendance' else '/dashboard/lectures?view=corrections' end);
  end if;
  return v_id;
exception when unique_violation then raise exception 'A correction for that % is already waiting', case when p_period is null then 'day' else 'lecture' end;
end $$;
revoke all on function public.request_attendance_correction(bigint, date, smallint, bigint, text) from public, anon;
grant execute on function public.request_attendance_correction(bigint, date, smallint, bigint, text) to authenticated;

create or replace function public.decide_attendance_correction(p_id bigint, p_accept boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.attendance_correction;
begin
  select * into c from public.attendance_correction where id = p_id and school_id = public.current_school_id() and status = 'pending' for update;
  if c.id is null then raise exception 'No waiting correction'; end if;
  if not (coalesce(app.is_admin_scope(), false) or app.ct_of_section(c.section_id, app.current_year_id())
          or (c.subject_id is not null and exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = c.section_id and ta.subject_id = c.subject_id and ta.academic_year_id = app.current_year_id()))) then
    raise exception '%', case when c.subject_id is null then 'Only the class teacher can decide' else 'Only the teacher of this subject can decide' end;
  end if;
  if not p_accept and nullif(trim(p_note), '') is null then raise exception 'Say why it is declined'; end if;
  if p_accept and c.period is not null and not coalesce(app.is_admin_scope(), false) and public.lecture_lock_reason(c.section_id, c.subject_id, c.on_date) is not null then
    raise exception 'That day is frozen (%). The office can accept it.', public.lecture_lock_reason(c.section_id, c.subject_id, c.on_date);
  end if;
  update public.attendance_correction set status = case when p_accept then 'accepted' else 'declined' end, decided_by = app.my_staff_id(), decided_at = now(), decision_note = left(nullif(trim(p_note), ''), 300) where id = c.id;
  if p_accept then
    update public.attendance_record set status = 'present', marked_by = app.my_staff_id()
     where student_id = c.student_id and on_date = c.on_date and period is not distinct from c.period and subject_id is not distinct from c.subject_id and status = 'absent';
    if found and c.period is not null and c.subject_id is not null then
    insert into public.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, reason)
    values (c.school_id, c.section_id, c.subject_id, c.on_date, c.period, app.my_staff_id(), array[c.student_id], '{}',
            left('Correction asked by the ' || case when c.by_parent then 'parent' else 'student' end || ': ' || c.reason, 300));
    end if;
  end if;
  perform public.notify_family(c.school_id, 'announcement', 'att-corr-done:' || c.id, c.student_id,
    jsonb_build_object('day', to_char(c.on_date, 'DD Mon')), case when p_accept then 'Attendance corrected' else 'Attendance correction declined' end,
    case when p_accept then case when c.period is null then '{day} is now marked present.' else 'The lecture on {day} is now marked present.' end
         else 'The request for {day} was declined: ' || coalesce(p_note, '') end,
    case when c.period is null then '/dashboard/attendance' else '/dashboard/lectures' end);
end $$;
revoke all on function public.decide_attendance_correction(bigint, boolean, text) from public, anon;
grant execute on function public.decide_attendance_correction(bigint, boolean, text) to authenticated;

-- who the Hostel menu is for: the office, a warden, a resident, or a resident's family
create or replace function public.in_hostel() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.is_admin_scope(), false)
    or exists (select 1 from public.hostel h where h.school_id = public.current_school_id() and app.my_staff_id() is not null and h.warden_staff_id = app.my_staff_id())
    or exists (select 1 from app.my_owned_students() s join public.hostel_allocation a on a.student_id = s
               where a.school_id = public.current_school_id() and (a.to_date is null or a.to_date >= (now() at time zone 'Asia/Kolkata')::date))
    or exists (select 1 from app.my_owned_students() s join public.hostel_pass p on p.student_id = s
               where p.school_id = public.current_school_id() and p.status in ('pending', 'approved', 'out'));
$$;
revoke all on function public.in_hostel() from public, anon;
grant execute on function public.in_hostel() to authenticated;

-- an outing comes back the same day
create or replace function public.ask_hostel_pass(p_student bigint, p_kind text, p_reason text, p_out timestamptz, p_back timestamptz) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_hostel bigint; v_id bigint;
begin
  if not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
  v_hostel := app.student_hostel(p_student);
  if v_hostel is null then raise exception 'This student has no hostel room'; end if;
  if p_kind not in ('outing', 'home') then raise exception 'Choose outing or home'; end if;
  if p_back <= p_out then raise exception 'The return is after the leaving time'; end if;
  if p_out < now() - interval '1 hour' then raise exception 'The leaving time has passed'; end if;
  if p_back - p_out > interval '60 days' then raise exception 'Up to 60 days'; end if;
  if p_kind = 'outing' and (p_out at time zone 'Asia/Kolkata')::date <> (p_back at time zone 'Asia/Kolkata')::date then
    raise exception 'An outing comes back the same day. For a night away, ask for a home pass.';
  end if;
  if exists (select 1 from public.hostel_pass where student_id = p_student and status in ('pending', 'approved', 'out') and tstzrange(out_at, back_by) && tstzrange(p_out, p_back)) then raise exception 'A pass for that time already exists'; end if;
  insert into public.hostel_pass (school_id, student_id, hostel_id, kind, reason, out_at, back_by, requested_by)
  values (public.current_school_id(), p_student, v_hostel, p_kind, left(trim(p_reason), 300), p_out, p_back, auth.uid()) returning id into v_id;
  perform public.notify_safe(public.current_school_id(), 'announcement', 'hpass:' || v_id, null, h.warden_staff_id, null,
    jsonb_build_object('who', (select full_name from public.student where id = p_student)), 'Hostel pass asked', '{who} asked for a hostel pass. See Hostel.', '/dashboard/hostel?view=passes')
  from public.hostel h where h.id = v_hostel and h.warden_staff_id is not null;
  return v_id;
end $$;
revoke all on function public.ask_hostel_pass(bigint, text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.ask_hostel_pass(bigint, text, text, timestamptz, timestamptz) to authenticated;

-- late returns for the warden: still out past the time given, an outing not back by the end of its day, or back late
-- in the last 14 days
create or replace function public.hostel_late_returns(p_hostel bigint)
returns table (id bigint, student_id bigint, student_name text, kind text, out_at timestamptz, back_by timestamptz, returned_at timestamptz, late_minutes int, what text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.student_id, s.full_name, p.kind, p.out_at, p.back_by, p.returned_at,
    (extract(epoch from coalesce(p.returned_at, now()) - p.back_by) / 60)::int,
    case when p.status = 'out' and p.kind = 'outing' and (now() at time zone 'Asia/Kolkata')::date > (p.out_at at time zone 'Asia/Kolkata')::date then 'not_back_overnight'
         when p.status = 'out' then 'not_back' else 'back_late' end
  from public.hostel_pass p join public.student s on s.id = p.student_id
  where p.hostel_id = p_hostel and app.runs_hostel(p_hostel)
    and ((p.status = 'out' and now() > p.back_by)
         or (p.status = 'back' and p.returned_at > p.back_by and p.returned_at > now() - interval '14 days'))
  order by (p.status = 'out') desc, p.back_by desc limit 200;
$$;
revoke all on function public.hostel_late_returns(bigint) from public, anon;
grant execute on function public.hostel_late_returns(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
