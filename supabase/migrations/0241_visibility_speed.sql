-- =============================================================================
-- 0241: "may this person see this class / section / course" checks the
-- person's own students once, instead of checking ownership for every
-- classmate enrolled there. Announcements on student and parent dashboards
-- took about 0.6 s because of it. Same answers as before.
-- =============================================================================

create or replace function app.sees_class(p_class bigint)
 returns boolean
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select app.is_admin_scope()
      or exists (
        select 1 from public.teacher_allotment a
          join public.section s on s.id = a.section_id
        where a.staff_id = app.my_staff_id()
          and s.class_id = p_class
          and a.academic_year_id = app.current_year_id()
      )
      or exists (
        select 1 from public.student_enrollment e
          join public.section s on s.id = e.section_id
        where s.class_id = p_class
          and e.academic_year_id = app.current_year_id()
          and e.student_id in (select app.my_owned_students())
      );
$function$;

create or replace function app.sees_section(p_section bigint)
 returns boolean
 language sql stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select app.is_admin_scope()
      or app.teaches_section(p_section)
      or exists (
        select 1 from public.student_enrollment e
        where e.section_id = p_section
          and e.academic_year_id = app.current_year_id()
          and e.student_id in (select app.my_owned_students())
      );
$function$;

create or replace function app.reads_course(p_course bigint, p_semester bigint)
 returns boolean
 language sql stable security definer
 set search_path to ''
as $function$
  select app.teaches_course(p_course, p_semester) or exists (
    select 1 from public.course_registration r join public.programme_course pc on pc.id = r.programme_course_id
    where r.semester_id = p_semester and pc.course_id = p_course and r.status not in ('dropped', 'withdrawn')
      and r.school_id = public.current_school_id() and r.student_id in (select app.my_owned_students())
      and (app.my_guardian_id() is null or coalesce((select sc.course_announce_parents from public.school sc where sc.id = r.school_id), false)));
$function$;
