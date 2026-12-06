-- section_gender: also return the class each section belongs to, so Home can zoom from a class into its sections.
-- Same reads, same rights (security invoker, row security applies). Read-only.
begin;
drop function if exists public.section_gender(bigint);
create function public.section_gender(p_year bigint)
returns table(section_id bigint, section_name text, class_id bigint, class_level smallint, girls bigint, boys bigint, other bigint)
language sql stable security invoker set search_path = '' as $$
  select sc.id, sc.name, c.id, c.level::smallint,
         count(distinct e.student_id) filter (where s.gender = 'female'),
         count(distinct e.student_id) filter (where s.gender = 'male'),
         count(distinct e.student_id) filter (where s.gender is null or s.gender not in ('female', 'male'))
    from public.student_enrollment e
    join public.student s on s.id = e.student_id
    join public.section sc on sc.id = e.section_id
    join public.class c on c.id = sc.class_id
   where e.academic_year_id = p_year and coalesce(e.status, 'active') = 'active'
   group by sc.id, sc.name, c.id, c.level
   order by c.level, sc.name;
$$;
revoke all on function public.section_gender(bigint) from public, anon;
grant execute on function public.section_gender(bigint) to authenticated, service_role;
commit;
notify pgrst, 'reload schema';
