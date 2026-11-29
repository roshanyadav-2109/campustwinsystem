-- Faculty workload for part and batch teachers: a teacher allotted only the theory, tutorial or practical part of a
-- course is given those weekly hours (lecture, tutorial or practical), not the course's whole L+T+P; each lab batch they
-- take counts as its own session. A whole-course allotment (no part) counts L+T+P as before.
begin;
create or replace function public.faculty_workload(p_semester bigint)
returns table (staff_id bigint, staff_name text, department text, courses text, sections int, planned_hours numeric, timetabled_periods int, clashes int, load text)
language sql stable security definer set search_path = '' as $$
  with s as (select * from public.semester where id = p_semester and school_id = public.current_school_id()),
  sc as (select * from public.school where id = public.current_school_id()),
  t as (
    select distinct ta.staff_id, ta.section_id, c.id course_id, c.code, coalesce(ta.component, '') comp, coalesce(ta.batch, '') bat,
      case ta.component when 'theory' then coalesce(c.lecture, 0) when 'tutorial' then coalesce(c.tutorial, 0) when 'practical' then coalesce(c.practical, 0)
           else coalesce(c.lecture, 0) + coalesce(c.tutorial, 0) + coalesce(c.practical, 0) end hrs, d.name dept,
      (pc.elective_group is not null) elective
    from s join public.teacher_allotment ta on ta.academic_year_id = s.academic_year_id and ta.subject_id is not null
    join public.subject sb on sb.id = ta.subject_id join public.course c on c.id = sb.course_id
    join public.section sec on sec.id = ta.section_id join public.class cl on cl.id = sec.class_id
    join public.programme_course pc on pc.programme_id = cl.programme_id and pc.course_id = c.id
      and pc.semester_no = 2 * cl.year_no - case when s.kind = 'odd' then 1 else 0 end
    left join public.department d on d.id = c.department_id
    where ta.school_id = public.current_school_id()),
  -- one unit per part and batch taught (a lab batch is its own session); an elective taught to several sections together counts once
  units as (select staff_id, course_id, max(hrs) hrs from t where elective group by staff_id, course_id, comp, bat
            union all select staff_id, course_id, hrs from t where not elective),
  per as (select t.staff_id, string_agg(distinct t.code, ', ') courses, count(distinct t.section_id)::int sections, mode() within group (order by t.dept) dept from t group by t.staff_id),
  hrs as (select staff_id, sum(hrs) hrs from units group by staff_id),
  tt as (select ts.staff_id, count(distinct (ts.day_of_week, ts.period_no, ts.subject_id))::int periods,
                (count(distinct (ts.day_of_week, ts.period_no, ts.subject_id)) - count(distinct (ts.day_of_week, ts.period_no)))::int clashes
         from s join public.timetable_slot ts on ts.academic_year_id = s.academic_year_id and ts.staff_id is not null
         where ts.school_id = public.current_school_id() group by ts.staff_id)
  select st.id, st.full_name, per.dept, per.courses, coalesce(per.sections, 0), coalesce(hrs.hrs, 0), coalesce(tt.periods, 0), coalesce(tt.clashes, 0),
    case when coalesce(hrs.hrs, 0) > sc.workload_max_hours then 'over' when coalesce(hrs.hrs, 0) < sc.workload_min_hours then 'under' else 'ok' end
  from public.staff st cross join sc
  left join per on per.staff_id = st.id left join hrs on hrs.staff_id = st.id left join tt on tt.staff_id = st.id
  where st.school_id = public.current_school_id() and st.role in ('subject_teacher', 'class_teacher') and (per.staff_id is not null or tt.staff_id is not null)
    and (coalesce(app.is_admin_scope(), false) or app.is_exams()
         or exists (select 1 from public.teacher_allotment a where a.staff_id = st.id and a.section_id in (select app.my_scope_sections())))
  order by coalesce(hrs.hrs, 0) desc, st.full_name;
$$;
revoke all on function public.faculty_workload(bigint) from public, anon;
grant execute on function public.faculty_workload(bigint) to authenticated;
commit;
notify pgrst, 'reload schema';
