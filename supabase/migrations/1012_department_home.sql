-- 1012 Head of Department / Dean / Programme coordinator home: the department overview (tester item 22, 13 Dec 2026).
-- he_department_summary (0251) already gives per-course attendance, pass rates and the faculty table. This adds what the home also
-- shows: the students below the attendance minimum (names, the lowest first), the latest published results of the area as a whole,
-- and who teaches what (teaching allotments grouped by teacher). Same scope as everything else here: app.my_scope_sections()
-- (the person's own department, faculty or programme); someone without such a post, or a school, gets null.
create or replace function public.he_department_detail() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_school bigint := public.current_school_id(); v_sem bigint := app.he_current_semester(); v_res bigint := app.he_results_semester();
  v_year bigint := app.current_year_id(); v_min numeric; v_from date; v_to date; v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_secs bigint[] := array(select app.my_scope_sections());
begin
  if cardinality(v_secs) = 0 or v_sem is null then return null; end if;
  select attendance_minimum into v_min from public.school where id = v_school;
  select starts_on, least(ends_on, v_today) into v_from, v_to from public.semester where id = v_sem;
  return (
    with per as (   -- each student's attendance over every period marked this semester in the area's sections
      select a.student_id, min(a.section_id) section_id, count(*) n, 100.0 * count(*) filter (where a.status in ('present', 'late')) / count(*) pct
        from acad.attendance_record a
       where a.school_id = v_school and a.section_id = any(v_secs) and a.on_date between v_from and v_to and a.period is not null
       group by a.student_id),
    low as (
      select p.*, st.full_name, coalesce(st.university_reg_no, st.admission_no) roll,
             (select btrim(coalesce(c.name, '') || ' ' || s.name) from public.section s left join public.class c on c.id = s.class_id where s.id = p.section_id) section
        from per p join public.student st on st.id = p.student_id
       where p.pct < coalesce(v_min, 75)),
    pr as (
      select r.course_id, count(*) n, count(*) filter (where r.passed) passed
        from exam.course_result r
       where r.school_id = v_school and r.semester_id = v_res and r.published_at is not null and r.counts
         and r.course_id in (select pc.course_id from acad.programme_course pc where pc.programme_id in (
               select distinct c.programme_id from public.section s join public.class c on c.id = s.class_id where s.id = any(v_secs)))
       group by r.course_id),
    teach as (
      select st.full_name teacher, jsonb_agg(distinct jsonb_build_object(
               'subject', coalesce(co.code || ' ', '') || sb.name,
               'section', (select btrim(coalesce(c.name, '') || ' ' || s.name) from public.section s left join public.class c on c.id = s.class_id where s.id = ta.section_id),
               'part', ta.component)) items
        from public.teacher_allotment ta
        join public.staff st on st.id = ta.staff_id and st.left_on is null
        join public.subject sb on sb.id = ta.subject_id
        left join acad.course co on co.id = sb.course_id
       where ta.academic_year_id = v_year and ta.section_id = any(v_secs) and not ta.is_class_teacher
       group by st.id, st.full_name)
    select jsonb_build_object(
      'minimum', coalesce(v_min, 75),
      'students', (select count(*) from per),
      'average', (select round(avg(pct), 1) from per),
      'short_total', (select count(*) from low),
      'short', coalesce((select jsonb_agg(jsonb_build_object('id', l.student_id, 'name', l.full_name, 'roll', l.roll, 'section', l.section, 'pct', round(l.pct, 1))
                                          order by l.pct, l.full_name) from (select * from low order by pct, full_name limit 20) l), '[]'::jsonb),
      'results', case when exists (select 1 from pr) then jsonb_build_object(
          'appeared', (select sum(n) from pr), 'passed', (select sum(passed) from pr),
          'pass_pct', (select round(100.0 * sum(passed) / nullif(sum(n), 0), 1) from pr),
          'weakest', coalesce((select jsonb_agg(w order by w ->> 'pass_pct') from (
              select jsonb_build_object('label', coalesce(co.code || ' ', '') || co.name, 'pass_pct', round(100.0 * pr.passed / nullif(pr.n, 0), 1), 'failed', pr.n - pr.passed) w
                from pr join acad.course co on co.id = pr.course_id order by 100.0 * pr.passed / nullif(pr.n, 0), co.name limit 3) x), '[]'::jsonb)) end,
      'teaching', coalesce((select jsonb_agg(jsonb_build_object('teacher', t.teacher, 'items', t.items) order by t.teacher) from teach t), '[]'::jsonb))
  );
end $$;
revoke all on function public.he_department_detail() from public, anon;
grant execute on function public.he_department_detail() to authenticated;
