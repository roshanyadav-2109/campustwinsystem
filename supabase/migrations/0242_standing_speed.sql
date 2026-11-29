-- =============================================================================
-- 0242: a student's standing (rank in section and class) averaged every
-- student's marks in the whole institution before picking out one class.
-- It now averages only the classes the student has marks in. Same answers.
-- =============================================================================
create or replace function public.student_standing(p_student bigint, p_year bigint)
 returns table(section_rank integer, section_size integer, class_rank integer, class_size integer, student_avg numeric, section_avg numeric, class_avg numeric)
 language plpgsql stable security definer
 set search_path to 'public'
as $function$
begin
  if (select school_id from public.student where id = p_student) is distinct from public.current_school_id() then return; end if;
  if not app.can_view_student(p_student) then return; end if;

  return query
  with my_classes as (
    select distinct sec.class_id
    from public.mark m
    join public.assessment a on a.id = m.assessment_id
    join public.section sec on sec.id = a.section_id
    where m.student_id = p_student and a.academic_year_id = p_year
  ),
  per as (
    select v.student_id, v.section_id, v.class_id, avg(v.percent) as avg
    from public.v_mark_detail v
    where v.academic_year_id = p_year and v.is_numeric and v.marks_obtained is not null
      and v.class_id in (select class_id from my_classes)
    group by v.student_id, v.section_id, v.class_id
  ),
  me as (select section_id, class_id from per where student_id = p_student limit 1),
  sec as (
    select p.student_id, rank() over (order by p.avg desc) as rnk, count(*) over () as cnt
    from per p where p.section_id = (select section_id from me)
  ),
  cls as (
    select p.student_id, rank() over (order by p.avg desc) as rnk, count(*) over () as cnt
    from per p where p.class_id = (select class_id from me)
  )
  select
    (select rnk from sec where student_id = p_student)::int,
    (select cnt from sec limit 1)::int,
    (select rnk from cls where student_id = p_student)::int,
    (select cnt from cls limit 1)::int,
    (select round(avg, 1) from per where student_id = p_student),
    (select round(avg(avg), 1) from per where section_id = (select section_id from me)),
    (select round(avg(avg), 1) from per where class_id = (select class_id from me));
end $function$;
