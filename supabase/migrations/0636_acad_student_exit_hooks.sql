-- 0636 Academics hooks on the student status contract (0620, APPLIED LIVE; conditions/student-status-contract.md).
--
--  * acad.academics_on_student_exit: our own AFTER INSERT statement trigger on public.student_exit (never blocks the
--    status change). On "left" (transferred, discontinued, expelled, deceased) or "graduated":
--      - pending student leave requests are cancelled and pending attendance corrections declined ("Student left");
--      - waiting-list places are removed (status left) and unused online-test retakes deleted;
--      - current-semester course registrations still running become withdrawn ("Left the institution"), which frees
--        their seats to the waiting list (existing trigger). Not for "graduated" (their courses are finished).
--  * public.notify_family: nothing is sent about a deceased student (contract: no family messages).
--  * app.file_delete_on: homework files of a student who left follow app.student_left_statuses() (was transferred and
--    alumni only).
begin;

create or replace function acad.academics_on_student_exit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update acad.leave_application l set status = 'cancelled', decision_note = left(coalesce(l.decision_note || ' · ', '') || 'Student left', 300), decided_at = now()
    from new_rows n where n.kind in ('left', 'graduated') and l.student_id = n.student_id and l.status = 'pending';
  update acad.attendance_correction c set status = 'declined', decided_at = now(), decision_note = 'Student left'
    from new_rows n where n.kind in ('left', 'graduated') and c.student_id = n.student_id and c.status = 'pending';
  update acad.course_waitlist w set status = 'left', decided_at = now(), note = left(coalesce(w.note || ' · ', '') || 'Student left', 200)
    from new_rows n where n.kind in ('left', 'graduated') and w.student_id = n.student_id and w.status = 'waiting';
  delete from exam.test_retake r using new_rows n where n.kind in ('left', 'graduated') and r.student_id = n.student_id and r.used_at is null;
  update acad.course_registration r set status = 'withdrawn', drop_reason = 'Left the institution'
    from new_rows n, public.semester s
   where n.kind = 'left' and r.student_id = n.student_id and s.id = r.semester_id and s.is_current
     and r.status in ('registered', 'approved')
     and not exists (select 1 from exam.course_result cr join acad.programme_course pc on pc.id = r.programme_course_id
                     where cr.student_id = r.student_id and cr.semester_id = r.semester_id and cr.course_id = pc.course_id);
  return null;
exception when others then
  raise warning 'academics on student exit: %', sqlerrm;
  return null;
end $$;
revoke all on function acad.academics_on_student_exit() from public, anon, authenticated;
drop trigger if exists academics_on_student_exit on public.student_exit;
create trigger academics_on_student_exit after insert on public.student_exit
  referencing new table as new_rows for each statement execute function acad.academics_on_student_exit();

create or replace function public.notify_family(p_school bigint, p_event text, p_dedupe text, p_student bigint, p_vars jsonb, p_title text, p_body text, p_link text)
 returns integer language plpgsql security definer set search_path = '' as $function$
declare r record; n int := 0;
begin
  -- contract 0620: no messages to the family about a deceased student
  if exists (select 1 from public.student st where st.id = p_student and st.status = 'deceased') then return 0; end if;
  for r in select gs.guardian_id from public.guardian_student gs where gs.student_id = p_student and gs.school_id = p_school
             and (not public.is_higher_ed(p_school) or coalesce((select notify_guardians from public.school where id = p_school), true)) loop
    if public.notify_safe(p_school, p_event, p_dedupe || ':' || r.guardian_id, r.guardian_id, null, p_student, p_vars, p_title, p_body, p_link) is not null then n := n + 1; end if;
  end loop;
  -- colleges and universities: the student first, parents only when the institution keeps them informed
  if public.is_higher_ed(p_school) then
    if public.notify_safe(p_school, p_event, public.student_copy_key(p_student, p_event, p_title, p_body, p_vars), null, null, p_student, p_vars, p_title, p_body, p_link) is not null then n := n + 1; end if;
  end if;
  return n;
end $function$;

create or replace function app.file_delete_on(p_mode text, p_days integer, p_due date, p_year bigint, p_school bigint, p_student bigint)
 returns date language sql stable security definer set search_path = '' as $function$
  select case p_mode
    when 'days' then p_due + greatest(coalesce(p_days, 0), 1)
    when 'session_end' then (select ay.end_date from public.academic_year ay where ay.id = p_year) + coalesce(p_days, 0)
    when 'semester_end' then coalesce(
        (select sm.ends_on from public.semester sm where sm.school_id = p_school and sm.academic_year_id = p_year
            and p_due between sm.starts_on and sm.ends_on order by sm.ends_on limit 1),
        (select ay.end_date from public.academic_year ay where ay.id = p_year)) + coalesce(p_days, 0)
    when 'student_left' then (select st.left_on + coalesce(p_days, 0) from public.student st
                               where st.id = p_student and st.status = any(app.student_left_statuses()) and st.left_on is not null)
    else null end;
$function$;

commit;
notify pgrst, 'reload schema';
