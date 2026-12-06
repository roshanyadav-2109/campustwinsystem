-- 0827 Course boards: my_course_boards() worked out who the person is (is_admin_scope, is_management, the sections in their
-- scope) again for every teacher allotment row, and called app.board_me() (which works it all out again) for every course.
-- Every staff screen's "waiting for you" list (talk_waiting -> board_queue -> my_course_boards) paid for it: 4.8 s on average
-- on the cloud (155 calls), up to 7.9 s. Now it is worked out once per call, and board_me's rules are applied to all courses
-- in one query. Same arguments, same result, same grants.
-- Proven on a copy of live (2026-12-06): for all 99 people with a membership, the old and new functions return identical rows
-- (258 in all); total 203 s -> 5.9 s, slowest person 4.5 s -> 0.25 s. scripts/test-0827.sql keeps checking it against board_me.
begin;

CREATE OR REPLACE FUNCTION public.my_course_boards()
 RETURNS TABLE(semester_id bigint, course_id bigint, code text, name text, role text, threads integer, unanswered integer, flagged integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_school bigint := public.current_school_id(); s public.semester; v_staff bigint := app.my_staff_id(); v_stu bigint := app.me_student();
  v_admin boolean := false; v_wide boolean := false; v_sections bigint[] := '{}';
begin
  select * into s from public.semester x where x.school_id = v_school and x.is_current;
  if s.id is null then return; end if;
  -- Who this person is, worked out once (it was asked again for every teacher allotment row and every course).
  if v_staff is not null then
    v_admin := coalesce(app.is_admin_scope(), false);
    v_wide := v_admin or coalesce(app.is_management(), false);
    if not v_admin then v_sections := array(select app.my_scope_sections()); end if;
  end if;
  return query
  with c as (
    select distinct pc.course_id from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
    where v_stu is not null and r.semester_id = s.id and r.student_id = v_stu and r.status not in ('dropped', 'withdrawn')
    union select b.course_id from exam.backlog_batch b join exam.backlog_batch_member m on m.batch_id = b.id where v_stu is not null and b.semester_id = s.id and m.student_id = v_stu
    union select sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
          where v_staff is not null and ta.staff_id = v_staff and ta.academic_year_id = s.academic_year_id and sb.course_id is not null
    union select b.course_id from exam.backlog_batch b where v_staff is not null and b.semester_id = s.id and v_staff = any(b.teacher_ids)
    union select sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
          where v_staff is not null and ta.academic_year_id = s.academic_year_id and sb.course_id is not null
            and (v_wide or ta.section_id = any(v_sections))),
  -- app.board_me's rules, for all courses at once: a student (or teaching assistant) of the course; else its teacher; else an
  -- admin (principal, office); else the lead of a section in this person's scope.
  stu as (
    select pc.course_id from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
    where v_stu is not null and r.semester_id = s.id and r.student_id = v_stu and r.status not in ('dropped', 'withdrawn')
    union select b.course_id from exam.backlog_batch b join exam.backlog_batch_member m on m.batch_id = b.id
    where v_stu is not null and b.semester_id = s.id and m.student_id = v_stu),
  taught as (
    select sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
    where v_stu is null and v_staff is not null and ta.staff_id = v_staff and ta.academic_year_id = s.academic_year_id
    union select b.course_id from exam.backlog_batch b where v_stu is null and v_staff is not null and b.semester_id = s.id and v_staff = any(b.teacher_ids)),
  led as (
    select sb.course_id from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
    where v_stu is null and v_staff is not null and not v_admin and ta.academic_year_id = s.academic_year_id and ta.section_id = any(v_sections)),
  me as (
    select co.id, co.code, co.name,
      case
        when v_stu is not null then
          case when co.id in (select stu.course_id from stu) then
            case when exists (select 1 from acad.course_ta t where t.semester_id = s.id and t.course_id = co.id and t.student_id = v_stu) then 'ta' else 'student' end end
        when v_staff is null then null
        when co.id in (select taught.course_id from taught) then 'teacher'
        when v_admin then 'admin'
        when co.id in (select led.course_id from led) then 'lead'
      end as role
    from c join acad.course co on co.id = c.course_id and co.school_id = v_school)
  select s.id, me.id, me.code, me.name, me.role,
    (select count(*)::int from acad.course_thread t where t.semester_id = s.id and t.course_id = me.id and not t.hidden),
    (select count(*)::int from acad.course_thread t where t.semester_id = s.id and t.course_id = me.id and not t.hidden and t.kind = 'doubt' and t.accepted_reply_id is null and not t.staff_replied and not t.closed),
    case when me.role in ('teacher', 'lead', 'admin') then (select count(distinct f.thread_id)::int from acad.course_flag f join acad.course_thread t on t.id = f.thread_id
      where t.semester_id = s.id and t.course_id = me.id and f.resolved_at is null) else 0 end
  from me
  where me.role is not null
  order by me.code
  limit 300;
end $function$;

commit;
