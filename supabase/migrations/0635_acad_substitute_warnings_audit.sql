-- 0635 Academics conditions (02-academics.md, A/B/E/G): the substitute marks the lecture they took; a weekly shortage
-- warning; audit trail on course and semester registrations and homework; checked homework cannot be deleted.
--
--  * app.substitutes_lecture(section, subject, date, period): the signed-in teacher is the recorded substitute
--    (acad.substitution) for that timetable slot on that day. public.mark_lecture (from its LIVE definition) accepts them;
--    the change log names them as for any teacher.
--  * public.queue_shortage_warnings(): Mondays (cron), colleges and universities, current semester before the exam
--    cut-off: each student short in a course (app.short_items, not condoned) gets one in-app notice a week naming the
--    courses and the minimum (family too, through notify_family).
--  * Audit (log_change) on acad.course_registration, acad.semester_registration and acad.homework.
--  * acad.homework_delete_guard: a homework with checked work cannot be deleted (it is the marks record).
begin;

create or replace function app.substitutes_lecture(p_section bigint, p_subject bigint, p_date date, p_period smallint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from acad.substitution su join acad.timetable_slot sl on sl.id = su.slot_id
                 where su.on_date = p_date and su.substitute_staff_id = app.my_staff_id()
                   and sl.section_id = p_section and sl.subject_id = p_subject and sl.period_no = p_period);
$$;
revoke all on function app.substitutes_lecture(bigint, bigint, date, smallint) from public, anon;
grant execute on function app.substitutes_lecture(bigint, bigint, date, smallint) to authenticated;

create or replace function public.queue_shortage_warnings() returns integer
language plpgsql security definer set search_path = '' as $function$
declare s record; n int := 0; k int; v_today date := (now() at time zone 'Asia/Kolkata')::date; v_wk text := to_char(v_today, 'IYYY-IW');
begin
  for s in select sm.id, sm.school_id from public.semester sm join public.school sc on sc.id = sm.school_id
            where sm.is_current and public.is_higher_ed(sm.school_id) and v_today between sm.starts_on and sm.ends_on
              and (sm.attendance_cutoff is null or v_today <= sm.attendance_cutoff) loop
    perform public.notify_family(s.school_id, 'announcement', 'short-warn:' || s.id || ':' || x.student_id || ':' || v_wk, x.student_id, '{}'::jsonb,
      'Attendance below the minimum',
      'You are below the attendance minimum in: ' || left(x.items, 400) || '. Attend the coming classes, or speak to your mentor before the exam cut-off.',
      '/dashboard/lectures')
    from (select i.student_id, string_agg(i.label, ', ' order by i.label) items
          from app.short_items(s.id, array(select e.student_id from public.student_enrollment e join public.student st on st.id = e.student_id
                                            join public.academic_year y on y.id = e.academic_year_id and y.is_current
                                            where st.school_id = s.school_id and st.status = 'active' and e.status = 'active'), false) i
          group by i.student_id) x;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end $function$;
revoke all on function public.queue_shortage_warnings() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'acad-shortage-warnings') then perform cron.unschedule('acad-shortage-warnings'); end if;
  perform cron.schedule('acad-shortage-warnings', '30 3 * * 1', 'select public.queue_shortage_warnings()');
end $$;

drop trigger if exists trg_log_change on acad.course_registration;
create trigger trg_log_change after insert or update or delete on acad.course_registration for each row execute function public.log_change('Course registration');
drop trigger if exists trg_log_change on acad.semester_registration;
create trigger trg_log_change after insert or update or delete on acad.semester_registration for each row execute function public.log_change('Semester registration');
drop trigger if exists trg_log_change on acad.homework;
create trigger trg_log_change after insert or update or delete on acad.homework for each row execute function public.log_change('Homework');

create or replace function acad.homework_delete_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- a signed-in person deleting (not a cascade from removing a whole institution by the service)
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') in ('authenticated', 'anon')
     and exists (select 1 from acad.homework_submission s where s.homework_id = old.id and s.checked_at is not null) then
    raise exception 'This homework has checked work and marks, so it cannot be deleted. Edit it instead.';
  end if;
  return old;
end $$;
revoke all on function acad.homework_delete_guard() from public, anon, authenticated;
drop trigger if exists trg_homework_delete_guard on acad.homework;
create trigger trg_homework_delete_guard before delete on acad.homework for each row execute function acad.homework_delete_guard();

CREATE OR REPLACE FUNCTION public.mark_lecture(p_section bigint, p_subject bigint, p_date date, p_period smallint, p_absent bigint[], p_component text DEFAULT NULL::text, p_batch text DEFAULT NULL::text, p_reason text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); v_year bigint; n int; v_lock text; v_old bigint[]; v_had boolean; v_parts text[]; v_comp text := p_component; v_roster bigint[]; v_new bigint[];
begin
  select academic_year_id into v_year from public.semester where school_id = v_school and is_current;
  if v_year is null then raise exception 'No current semester'; end if;
  if not exists (select 1 from public.section where id = p_section and school_id = v_school) then raise exception 'Unknown section or subject'; end if;
  select components into v_parts from public.subject where id = p_subject and school_id = v_school;
  if v_parts is null then raise exception 'Unknown section or subject'; end if;
  if v_comp is null and v_parts = '{practical}' then v_comp := 'practical'; end if;
  if v_comp is not null and not (v_comp = any(v_parts)) then raise exception 'This subject has no % part', v_comp; end if;
  if not (coalesce(app.is_office(), false) or app.ct_of_section(p_section, v_year) or app.substitutes_lecture(p_section, p_subject, p_date, p_period)
          or exists (select 1 from public.teacher_allotment ta where ta.staff_id = app.my_staff_id() and ta.section_id = p_section and ta.subject_id = p_subject and ta.academic_year_id = v_year
                     and (ta.component is null or ta.component = coalesce(v_comp, 'theory')) and (ta.batch is null or ta.batch = p_batch))) then
    raise exception 'Only the teacher of this course (this part and batch) can mark it';
  end if;
  if p_date > (now() at time zone 'Asia/Kolkata')::date then raise exception 'A lecture cannot be marked for a future day'; end if;
  v_lock := public.lecture_lock_reason(p_section, p_subject, p_date);
  if v_lock is not null then raise exception '%', v_lock; end if;
  -- the roster being marked: the section (registered students for an elective), or one batch of it
  select coalesce(array_agg(e.student_id), '{}') into v_roster
  from public.student_enrollment e where e.section_id = p_section and e.academic_year_id = v_year and e.status = 'active'
    and (not public.subject_is_elective(p_subject)
         or exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p_subject and sb.course_id = pc.course_id
                    join public.semester s on s.id = r.semester_id and s.is_current where r.student_id = e.student_id and r.status not in ('dropped', 'withdrawn')))
    and not exists (select 1 from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id join public.subject sb on sb.id = p_subject and sb.course_id = pc.course_id
                    join public.semester s on s.id = r.semester_id and s.is_current where r.student_id = e.student_id and r.status = 'withdrawn')
    and (p_batch is null or exists (select 1 from public.section_batch_member m where m.section_id = p_section and m.student_id = e.student_id and m.label = p_batch));
  if cardinality(v_roster) = 0 then raise exception 'No students to mark%', case when p_batch is not null then ' in batch ' || p_batch else '' end; end if;
  select coalesce(array_agg(x order by x), '{}') into v_new from unnest(coalesce(p_absent, '{}')) x where x = any(v_roster);
  select count(*) > 0, coalesce(array_agg(a.student_id order by a.student_id) filter (where a.status in ('absent', 'leave') or (a.status = 'present' and a.student_id = any(v_new) and app.on_duty(a.student_id, p_date))), '{}') into v_had, v_old
    from acad.attendance_record a
   where a.student_id = any(v_roster) and a.section_id = p_section and a.subject_id = p_subject and a.on_date = p_date and a.period = p_period;
  if v_had and v_old is distinct from v_new then
    if nullif(trim(p_reason), '') is null then raise exception 'This lecture was already marked. Give a reason for the change'; end if;
    insert into acad.attendance_change_log (school_id, section_id, subject_id, on_date, period, changed_by, old_absent, new_absent, component, reason)
    values (v_school, p_section, p_subject, p_date, p_period, app.my_staff_id(), v_old, v_new, v_comp, left(trim(p_reason), 300));
  end if;
  delete from acad.attendance_record a
   where a.student_id = any(v_roster) and a.section_id = p_section and a.subject_id = p_subject and a.on_date = p_date and a.period = p_period;
  insert into acad.attendance_record (student_id, section_id, academic_year_id, on_date, period, subject_id, status, marked_by, school_id, component)
  select r, p_section, v_year, p_date, p_period, p_subject,
         (case when r = any(v_new) and not app.on_duty(r, p_date) then (case when app.on_leave(r, p_date) then 'leave' else 'absent' end) else 'present' end)::public.attendance_status,
         app.my_staff_id(), v_school, v_comp
  from unnest(v_roster) r;
  get diagnostics n = row_count;
  return n;
end $function$;

commit;
notify pgrst, 'reload schema';
