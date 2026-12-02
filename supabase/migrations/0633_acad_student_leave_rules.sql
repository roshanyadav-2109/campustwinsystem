-- 0633 Academics conditions (02-academics.md, C): student leave is decided through a function, can be undone cleanly,
-- and cannot be back-dated past the window or the exam cut-off.
--
--  * acad.leave_rules (BEFORE INSERT on acad.leave_application, both the plain leave form and apply_student_leave):
--    - dates may start at most 15 days back (the correction window) unless the office files it;
--    - not for days frozen by the exam cut-off (once the cut-off has passed) unless the office files it;
--    - no overlap with the student's own pending or approved request.
--  * public.decide_student_leave(id, status, note): class teacher of the section (that year) or the office;
--    pending -> approved / rejected (a rejection needs a reason); approved -> cancelled (reason needed, e.g. a false
--    certificate). Only status, decider, time and note change. The direct-update policy (leave_decide) is removed.
--  * public.leave_sync_attendance: cancelling or rejecting an approved leave now also puts back the LECTURE rows the
--    approval changed (found through the change log written at approval), logged with the reason; day rows as before.
begin;

create or replace function acad.leave_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_office boolean := coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false);
  v_cut date;
begin
  if new.to_date < new.from_date then raise exception 'Check the dates'; end if;
  if not v_office then
    if new.from_date < v_today - 15 then raise exception 'Leave can be asked for at most 15 days back. Ask the office for older days.'; end if;
    select s.attendance_cutoff into v_cut from public.semester s join public.school sc on sc.id = s.school_id
     where s.school_id = new.school_id and s.is_current and sc.attendance_lock_mode in ('cutoff', 'both');
    if v_cut is not null and v_today > v_cut and new.from_date <= v_cut then
      raise exception 'Attendance up to % is frozen for exams. Ask the office.', to_char(v_cut, 'DD Mon YYYY');
    end if;
  end if;
  if exists (select 1 from acad.leave_application x where x.student_id = new.student_id and x.status in ('pending', 'approved')
             and daterange(x.from_date, x.to_date, '[]') && daterange(new.from_date, new.to_date, '[]')) then
    raise exception 'A leave request for some of these days is already waiting or approved';
  end if;
  return new;
end $$;
revoke all on function acad.leave_rules() from public, anon, authenticated;
drop trigger if exists trg_leave_rules on acad.leave_application;
create trigger trg_leave_rules before insert on acad.leave_application for each row execute function acad.leave_rules();

create or replace function public.decide_student_leave(p_id bigint, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $function$
declare l acad.leave_application; v_note text := nullif(left(trim(coalesce(p_note, '')), 300), '');
begin
  select * into l from acad.leave_application where id = p_id and school_id = public.current_school_id() for update;
  if l.id is null then raise exception 'Unknown request'; end if;
  if not (coalesce(app.is_office(), false) or coalesce(app.is_admin_scope(), false) or app.ct_of_section(l.section_id, l.academic_year_id)) then
    raise exception 'Only the class teacher of this class (or the office) decides leave';
  end if;
  if p_status in ('approved', 'rejected') then
    if l.status <> 'pending' then raise exception 'This request is already decided'; end if;
    if p_status = 'rejected' and v_note is null then raise exception 'Say why it is declined'; end if;
  elsif p_status = 'cancelled' then
    if l.status <> 'approved' then raise exception 'Only an approved leave can be cancelled'; end if;
    if v_note is null then raise exception 'Give the reason for cancelling the leave'; end if;
  else
    raise exception 'Approve, decline or cancel';
  end if;
  update acad.leave_application set status = p_status::public.leave_status, decided_by = app.my_staff_id(), decided_at = now(),
         decision_note = coalesce(v_note, decision_note)
   where id = l.id;
  if p_status = 'cancelled' then
    perform public.notify_family(l.school_id, 'announcement', 'leave-cancel:' || l.id, l.student_id, '{}'::jsonb, 'Leave cancelled',
      'The leave from ' || to_char(l.from_date, 'DD Mon') || ' to ' || to_char(l.to_date, 'DD Mon') || ' was cancelled: ' || v_note, '/dashboard/leave');
  end if;
end $function$;
revoke all on function public.decide_student_leave(bigint, text, text) from public, anon;
grant execute on function public.decide_student_leave(bigint, text, text) to authenticated;

drop policy if exists leave_decide on acad.leave_application;

create or replace function public.leave_sync_attendance() returns trigger
language plpgsql security definer set search_path = '' as $function$
declare v_reason text;
begin
  if new.status = 'approved' and old.status is distinct from 'approved' then
    update acad.attendance_record a set status = 'leave'
     where a.student_id = new.student_id and a.period is null and a.status = 'absent'
       and a.on_date between new.from_date and new.to_date;
  elsif old.status = 'approved' and new.status is distinct from 'approved' then
    update acad.attendance_record a set status = 'absent'
     where a.student_id = new.student_id and a.period is null and a.status = 'leave'
       and a.on_date between old.from_date and old.to_date
       and not public.has_approved_leave(a.student_id, a.on_date);
    -- lectures the approval changed (logged by leave_to_attendance) go back to absent
    v_reason := left(case old.kind when 'medical' then 'Medical leave approved' when 'on_duty' then 'Event or sports approved: ' || old.reason else 'Leave approved' end, 300);
    with back as (
      select distinct l.section_id, l.subject_id, l.on_date, l.period from acad.attendance_change_log l
       where l.school_id = old.school_id and l.on_date between old.from_date and old.to_date and l.reason = v_reason
         and old.student_id = any(l.old_absent) and not (old.student_id = any(l.new_absent)) and l.period is not null),
    upd as (
      update acad.attendance_record a set status = 'absent'
        from back b
       where a.student_id = old.student_id and a.section_id = b.section_id and a.subject_id = b.subject_id and a.on_date = b.on_date and a.period = b.period
         and a.status in ('leave', 'present')
         and not exists (select 1 from acad.leave_application x where x.id <> old.id and x.student_id = old.student_id and x.status = 'approved'
                         and a.on_date between x.from_date and x.to_date)
      returning a.section_id, a.subject_id, a.on_date, a.period)
    insert into acad.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, reason)
    select old.school_id, u.section_id, u.subject_id, u.on_date, u.period, new.decided_by, '{}', array[old.student_id],
           left('Leave ' || new.status::text || coalesce(': ' || new.decision_note, ''), 300)
    from upd u;
  end if;
  return new;
end $function$;

commit;
notify pgrst, 'reload schema';
