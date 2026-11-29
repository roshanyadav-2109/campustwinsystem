-- A student's papers for courses they are taking again: the class paper of the section they attend the course with
-- (the junior batch), in published exams of the current year. Used by the family exam timetable and hall ticket.
begin;
create or replace function public.my_repeat_papers(p_student bigint)
returns table (id bigint, session_id bigint, subject_id bigint, exam_date date, starts_at time, ends_at time, max_marks numeric, note text, subject_name text)
language sql stable security definer set search_path = '' as $$
  select distinct p.id, p.session_id, p.subject_id, p.exam_date, p.starts_at, p.ends_at, p.max_marks, p.note, sb.name
  from public.course_registration r
  join public.semester m on m.id = r.semester_id and m.is_current
  join public.programme_course pc on pc.id = r.programme_course_id
  join public.section asec on asec.id = r.attend_section_id
  join public.exam_paper p on p.class_id = asec.class_id and p.school_id = r.school_id
  join public.subject sb on sb.id = p.subject_id and sb.course_id = pc.course_id
  join public.exam_session s on s.id = p.session_id and s.published_at is not null and s.academic_year_id = m.academic_year_id
  where r.student_id = p_student and r.school_id = public.current_school_id() and r.is_repeat
    and r.status in ('registered', 'approved')
    and (app.owns_student(p_student) or public.staff_sees_student(p_student))
  order by p.exam_date, p.starts_at;
$$;
revoke all on function public.my_repeat_papers(bigint) from public, anon;
grant execute on function public.my_repeat_papers(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
