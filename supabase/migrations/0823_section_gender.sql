-- Students enrolled this year per SECTION, girls and boys apart (Home: Students by class, Sections view).
-- Security invoker: row security keeps each reader to their own institution and scope. Read-only.
begin;
create or replace function public.section_gender(p_year bigint)
returns table(section_id bigint, section_name text, class_level smallint, girls bigint, boys bigint, other bigint)
language sql stable security invoker set search_path = '' as $$
  select sc.id, coalesce(c.name || '-' || sc.name, sc.name), c.level::smallint,
         count(distinct e.student_id) filter (where s.gender = 'female'),
         count(distinct e.student_id) filter (where s.gender = 'male'),
         count(distinct e.student_id) filter (where s.gender is null or s.gender not in ('female', 'male'))
    from public.student_enrollment e
    join public.student s on s.id = e.student_id
    join public.section sc on sc.id = e.section_id
    join public.class c on c.id = sc.class_id
   where e.academic_year_id = p_year and coalesce(e.status, 'active') = 'active'
   group by sc.id, sc.name, c.name, c.level
   order by c.level, c.name, sc.name;
$$;
revoke all on function public.section_gender(bigint) from public, anon;
grant execute on function public.section_gender(bigint) to authenticated, service_role;
commit;
notify pgrst, 'reload schema';
