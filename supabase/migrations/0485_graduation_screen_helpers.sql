-- 0485: graduation screens: which clearance departments the signed-in person marks (one call for the board).
begin;
create or replace function public.clearance_my_depts() returns bigint[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(d.id order by d.sort, d.id), '{}') from public.clearance_dept d
  where d.school_id = public.current_school_id() and d.active and app.clearance_marks(d.id);
$$;
revoke all on function public.clearance_my_depts() from public, anon;
grant execute on function public.clearance_my_depts() to authenticated;
commit;
notify pgrst, 'reload schema';
