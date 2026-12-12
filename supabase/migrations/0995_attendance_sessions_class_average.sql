-- 0995 Attendance per session with the topic taught, and the class average per course (owner, 12 Dec 2026; CampX study item 6b). Idempotent.
-- The student (or a parent of the student) sees, for the current semester (colleges, universities) or school year (schools), every lecture or period
-- the student was marked for: date, time, present / absent / late / leave, the part (theory, practical, tutorial) and the topic the teacher
-- logged for it. Next to the student's own percentage per course comes the class average of the same section and course: only the average and
-- the number of students behind it, never anyone else's record (and no average for a group under 3).
begin;
create or replace function public.my_course_sessions(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare v_school bigint := public.current_school_id(); v_from date; v_to date; v_sem public.semester; v_ay public.academic_year; r jsonb;
begin
  if auth.uid() is null or p_student is null or not app.owns_student(p_student) then raise exception 'Not allowed'; end if;
  select * into v_sem from public.semester where school_id = v_school and is_current limit 1;
  if v_sem.id is not null and public.is_higher_ed(v_school) then
    v_from := v_sem.starts_on; v_to := v_sem.ends_on;
  else
    select * into v_ay from public.academic_year where school_id = v_school and is_current limit 1;
    if v_ay.id is null then return jsonb_build_object('courses', '[]'::jsonb, 'sessions', '[]'::jsonb); end if;
    v_from := v_ay.start_date; v_to := v_ay.end_date;
  end if;
  with mine as materialized (
    select a.id, a.on_date, a.period, a.status::text as status, a.component, a.subject_id, a.section_id
      from acad.attendance_record a
     where a.student_id = p_student and a.school_id = v_school and a.period is not null and a.subject_id is not null and a.on_date between v_from and v_to),
  pairs as (select subject_id, section_id, count(*) as held, count(*) filter (where status in ('present', 'late')) as got from mine group by 1, 2),
  cls as (
    select p.subject_id, p.section_id, count(*) as held, count(*) filter (where c.status in ('present', 'late')) as got, count(distinct c.student_id) as n
      from pairs p join acad.attendance_record c on c.section_id = p.section_id and c.subject_id = p.subject_id and c.school_id = v_school
                                                and c.period is not null and c.on_date between v_from and v_to
     group by 1, 2),
  courses as (
    select p.subject_id, sb.name as subject, sum(p.held)::int as held, sum(p.got)::int as attended,
           round(100.0 * sum(p.got) / nullif(sum(p.held), 0), 1) as pct,
           case when max(k.n) >= 3 then round(100.0 * sum(k.got) / nullif(sum(k.held), 0), 1) end as class_pct,
           case when max(k.n) >= 3 then max(k.n)::int end as class_n
      from pairs p join public.subject sb on sb.id = p.subject_id left join cls k on k.subject_id = p.subject_id and k.section_id = p.section_id
     group by p.subject_id, sb.name),
  sess as (
    select m.*, tp.start_time, tp.end_time, ll.topics, ll.summary
      from mine m
      left join acad.timetable_period tp on tp.school_id = v_school and tp.period_no = m.period
      left join lateral (
        select (select string_agg(t.title, ', ' order by t.id) from acad.syllabus_topic t where t.id = any (l.topic_ids)) as topics, l.summary
          from acad.lesson_log l
         where l.school_id = v_school and l.subject_id = m.subject_id and l.on_date = m.on_date and (l.section_id is null or l.section_id = m.section_id)
           and (l.period is null or l.period = m.period) and (l.component is null or m.component is null or l.component = m.component)
         order by (l.period is not null) desc, (l.section_id is not null) desc, l.id desc limit 1) ll on true
     order by m.on_date desc, m.period desc limit 400)
  select jsonb_build_object(
    'courses', coalesce((select jsonb_agg(to_jsonb(c) order by c.subject) from courses c), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('subject_id', s.subject_id, 'on_date', s.on_date, 'period', s.period, 'status', s.status, 'part', s.component,
                   'start', to_char(s.start_time, 'HH24:MI'), 'end', to_char(s.end_time, 'HH24:MI'), 'topic', s.topics, 'summary', s.summary) order by s.on_date desc, s.period desc) from sess s), '[]'::jsonb),
    'from', v_from, 'to', v_to) into r;
  return r;
end $f$;
revoke all on function public.my_course_sessions(bigint) from public, anon;
grant execute on function public.my_course_sessions(bigint) to authenticated, service_role;
commit;
notify pgrst, 'reload schema';
