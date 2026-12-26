-- 1143: how a class is doing (Digii comparison, row 29). One read for a teacher's class and subject over the last 30 days: homework
-- handed in of given, tests taken and their average, attendance. Nothing new is recorded about students. Schools, colleges, universities.
--
-- Homework counts when somebody in the class handed it in online: work collected on paper is not held against anyone.
-- Practice tests, surveys and online exams are not counted. A subject teacher sees their subject; the class teacher and the heads
-- see it all (p_subject null), as on the progress page.

create or replace function public.class_activity(p_section bigint, p_subject bigint default null)
returns table (student_id bigint, full_name text, roll_no smallint, homework_given int, homework_done int, tests_given int, tests_taken int,
  test_average numeric, present int, marked int, subject_attendance boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := app.school_today();
  v_by_subject boolean; v_by_day boolean;
begin
  if app.my_staff_id() is null or not exists (select 1 from public.section s where s.id = p_section and s.school_id = v_school)
     or not coalesce(app.is_admin_scope() or app.is_exams() or app.my_staff_role() = 'management'
       or exists (select 1 from public.teacher_allotment a where a.staff_id = app.my_staff_id() and a.section_id = p_section and a.academic_year_id = v_year
                    and (a.is_class_teacher or a.subject_id = p_subject)), false) then
    raise exception 'You can see the classes and subjects you teach';
  end if;
  v_by_subject := p_subject is not null and exists (select 1 from acad.attendance_record r where r.section_id = p_section and r.subject_id = p_subject and r.on_date between v_today - 30 and v_today);
  v_by_day := exists (select 1 from acad.attendance_record r where r.section_id = p_section and r.period is null and r.on_date between v_today - 30 and v_today);
  return query
  with studs as (
    select e.student_id, st.full_name, e.roll_no from public.student_enrollment e join public.student st on st.id = e.student_id
    where e.section_id = p_section and e.academic_year_id = v_year and e.status = 'active'),
  hw as (
    select h.id, h.subject_id from acad.homework h
    where h.section_id = p_section and h.academic_year_id = v_year and h.school_id = v_school and h.due_date between v_today - 30 and v_today - 1
      and (p_subject is null or h.subject_id = p_subject) and exists (select 1 from acad.homework_submission x where x.homework_id = h.id)),
  tp as (
    select t.id, t.subject_id from exam.test_paper t
    where t.school_id = v_school and t.academic_year_id = v_year and t.published and t.kind = 'test' and not t.practice and t.exam_paper_id is null
      and p_section = any(t.section_ids) and (p_subject is null or t.subject_id = p_subject) and t.closes_at <= now() and t.closes_at > now() - interval '30 days'),
  subs as (select u.subject_id, public.subject_is_elective(u.subject_id) elective
    from (select subject_id from hw union select subject_id from tp union select p_subject where p_subject is not null) u),
  reg as (
    select distinct r.student_id, sb.id subject_id from acad.course_registration r join acad.programme_course pc on pc.id = r.programme_course_id
    join public.subject sb on sb.course_id = pc.course_id join public.semester s on s.id = r.semester_id and s.is_current
    where r.school_id = v_school and r.status not in ('dropped', 'withdrawn') and r.student_id in (select student_id from studs) and sb.id in (select subject_id from subs where elective)),
  takes as (
    select s.student_id, b.subject_id from studs s cross join subs b
    where not b.elective or exists (select 1 from reg r where r.student_id = s.student_id and r.subject_id = b.subject_id)),
  h as (
    select k.student_id, count(*)::int given, count(x.id)::int done from takes k join hw on hw.subject_id = k.subject_id
    left join acad.homework_submission x on x.homework_id = hw.id and x.student_id = k.student_id group by k.student_id),
  best as (
    select a.test_id, a.student_id, max(a.score / nullif(a.total, 0) * 100) filter (where a.submitted_at is not null and a.to_mark = 0) pct
    from exam.test_attempt a where a.test_id in (select id from tp) group by a.test_id, a.student_id),
  tt as (
    select k.student_id, count(*)::int given, count(b.test_id)::int taken, round(avg(b.pct), 0) average from takes k join tp on tp.subject_id = k.subject_id
    left join best b on b.test_id = tp.id and b.student_id = k.student_id group by k.student_id),
  att as (
    select r.student_id, count(*) filter (where r.status in ('present', 'late'))::int present, count(*)::int marked from acad.attendance_record r
    where r.section_id = p_section and r.on_date between v_today - 30 and v_today and r.status <> 'holiday'
      and case when v_by_subject then r.subject_id = p_subject when v_by_day then r.period is null else true end
    group by r.student_id)
  select s.student_id, s.full_name, s.roll_no, coalesce(h.given, 0), coalesce(h.done, 0), coalesce(tt.given, 0), coalesce(tt.taken, 0), tt.average,
    coalesce(att.present, 0), coalesce(att.marked, 0), v_by_subject
  from studs s left join h on h.student_id = s.student_id left join tt on tt.student_id = s.student_id left join att on att.student_id = s.student_id
  where p_subject is null or exists (select 1 from takes k where k.student_id = s.student_id and k.subject_id = p_subject)
  order by s.roll_no, s.full_name;
end $$;
revoke all on function public.class_activity(bigint, bigint) from public, anon;
grant execute on function public.class_activity(bigint, bigint) to authenticated;
