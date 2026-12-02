-- 0631 Academics conditions (02-academics.md, B): whole-day attendance is protected like lecture attendance.
--
-- Before: the class teacher saved a day by deleting and re-inserting rows straight through RLS: no future-date check,
-- no edit window, no reason or change log for a changed day, and a failed insert after the delete lost the day.
-- Now:
--  * public.save_day_attendance(section, year, date, entries, reason): one transaction; class teacher of the section
--    (that year) or the office; not a future day, inside the academic year; the institution's daily edit window
--    (attendance_lock_mode daily/both, attendance_edit_days) binds teachers, the office may change older days;
--    a day already saved that changes needs a reason and is kept in acad.attendance_change_log (period and subject
--    empty for a day). Approved leave still turns absent into leave (existing trigger).
--  * public.guard_lecture_rows: signed-in users can no longer write day rows directly either (the function above and
--    the server-side paths - gate scan, leave triggers - still can).
--  * public.decide_attendance_correction: an accepted DAY correction is now logged too (only lectures were).
begin;

alter table acad.attendance_change_log alter column subject_id drop not null, alter column period drop not null;

create or replace function public.guard_lecture_rows() returns trigger
language plpgsql set search_path = '' as $function$
begin
  if current_user in ('authenticated', 'anon') then
    if coalesce(new.period, old.period) is not null then
      raise exception 'Lecture attendance is saved through the Lectures page';
    end if;
    raise exception 'Day attendance is saved through the Attendance page';
  end if;
  return coalesce(new, old);
end $function$;

create or replace function public.save_day_attendance(p_section bigint, p_year bigint, p_date date, p_entries jsonb, p_reason text default null)
returns integer language plpgsql security definer set search_path = '' as $function$
declare v_school bigint := public.current_school_id(); sc public.school; y public.academic_year; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_office boolean := coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false); v_old jsonb; v_new jsonb; n int;
begin
  select * into sc from public.school where id = v_school;
  select * into y from public.academic_year where id = p_year and school_id = v_school;
  if y.id is null or not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown class or year'; end if;
  if not (v_office or app.ct_of_section(p_section, p_year)) then raise exception 'Only the class teacher of this class (or the office) marks the day'; end if;
  if p_date is null or p_date > v_today then raise exception 'Attendance cannot be marked for a future day'; end if;
  if p_date < y.start_date or p_date > y.end_date then raise exception 'That day is outside the academic year'; end if;
  if not v_office and sc.attendance_lock_mode in ('daily', 'both') and p_date < v_today - sc.attendance_edit_days then
    raise exception 'Day attendance locks % days after the day. Ask the office to change it.', sc.attendance_edit_days;
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then return 0; end if;
  if exists (select 1 from jsonb_array_elements(p_entries) e where e ->> 'status' not in ('present', 'absent', 'late', 'leave', 'holiday')) then
    raise exception 'Unknown attendance mark';
  end if;
  -- only students of this class this year
  select coalesce(jsonb_object_agg(x.sid::text, x.st), '{}') into v_new
  from (select distinct on ((e ->> 'studentId')::bigint) (e ->> 'studentId')::bigint sid, e ->> 'status' st from jsonb_array_elements(p_entries) e) x
  join public.student_enrollment en on en.student_id = x.sid and en.section_id = p_section and en.academic_year_id = p_year;
  if v_new = '{}'::jsonb then raise exception 'None of these students are in this class'; end if;
  select coalesce(jsonb_object_agg(a.student_id::text, a.status::text), '{}') into v_old from acad.attendance_record a
   where a.section_id = p_section and a.on_date = p_date and a.period is null and v_new ? a.student_id::text;
  -- a changed day needs a reason (leave set by approved leave is not a change by the teacher)
  if v_old <> '{}'::jsonb and exists (select 1 from jsonb_each_text(v_new) nw join jsonb_each_text(v_old) od on od.key = nw.key
                                      where od.value <> nw.value and not (od.value = 'leave' and nw.value = 'absent')) then
    if char_length(coalesce(trim(p_reason), '')) < 3 then raise exception 'This day was already saved. Give a reason for the change'; end if;
    insert into acad.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, reason)
    values (v_school, p_section, null, p_date, null, app.my_staff_id(),
            coalesce((select array_agg(key::bigint order by key::bigint) from jsonb_each_text(v_old) where value in ('absent', 'leave')), '{}'),
            coalesce((select array_agg(key::bigint order by key::bigint) from jsonb_each_text(v_new) where value in ('absent', 'leave')), '{}'),
            left(trim(p_reason), 300));
  end if;
  delete from acad.attendance_record a where a.section_id = p_section and a.on_date = p_date and a.period is null and v_new ? a.student_id::text;
  insert into acad.attendance_record (student_id, section_id, academic_year_id, on_date, period, subject_id, status, marked_by, school_id)
  select k::bigint, p_section, p_year, p_date, null, null, v::public.attendance_status, app.my_staff_id(), v_school from jsonb_each_text(v_new) t(k, v);
  get diagnostics n = row_count;
  return n;
end $function$;
revoke all on function public.save_day_attendance(bigint, bigint, date, jsonb, text) from public, anon;
grant execute on function public.save_day_attendance(bigint, bigint, date, jsonb, text) to authenticated;
CREATE OR REPLACE FUNCTION public.decide_attendance_correction(p_id bigint, p_accept boolean, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c acad.attendance_correction;
begin
  select * into c from acad.attendance_correction where id = p_id and school_id = public.current_school_id() and status = 'pending' for update;
  if c.id is null then raise exception 'No waiting correction'; end if;
  if not (coalesce(app.is_admin_scope(), false) or app.ct_of_section(c.section_id, app.current_year_id())
          or (c.subject_id is not null and exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = c.section_id and ta.subject_id = c.subject_id and ta.academic_year_id = app.current_year_id()))) then
    raise exception '%', case when c.subject_id is null then 'Only the class teacher can decide' else 'Only the teacher of this subject can decide' end;
  end if;
  if not p_accept and nullif(trim(p_note), '') is null then raise exception 'Say why it is declined'; end if;
  if p_accept and c.period is not null and not coalesce(app.is_admin_scope(), false) and public.lecture_lock_reason(c.section_id, c.subject_id, c.on_date) is not null then
    raise exception 'That day is frozen (%). The office can accept it.', public.lecture_lock_reason(c.section_id, c.subject_id, c.on_date);
  end if;
  update acad.attendance_correction set status = case when p_accept then 'accepted' else 'declined' end, decided_by = app.my_staff_id(), decided_at = now(), decision_note = left(nullif(trim(p_note), ''), 300) where id = c.id;
  if p_accept then
    update acad.attendance_record set status = 'present', marked_by = app.my_staff_id()
     where student_id = c.student_id and on_date = c.on_date and period is not distinct from c.period and subject_id is not distinct from c.subject_id and status = 'absent';
    if found then
    insert into acad.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, reason)
    values (c.school_id, c.section_id, c.subject_id, c.on_date, c.period, app.my_staff_id(), array[c.student_id], '{}',
            left('Correction asked by the ' || case when c.by_parent then 'parent' else 'student' end || ': ' || c.reason, 300));
    end if;
  end if;
  perform public.notify_family(c.school_id, 'announcement', 'att-corr-done:' || c.id, c.student_id,
    jsonb_build_object('day', to_char(c.on_date, 'DD Mon')), case when p_accept then 'Attendance corrected' else 'Attendance correction declined' end,
    case when p_accept then case when c.period is null then '{day} is now marked present.' else 'The lecture on {day} is now marked present.' end
         else 'The request for {day} was declined: ' || coalesce(p_note, '') end,
    case when c.period is null then '/dashboard/attendance' else '/dashboard/lectures' end);
end $function$;

commit;
notify pgrst, 'reload schema';
