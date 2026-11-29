do $$
declare v_m bigint; n int;
begin
  -- every higher-ed institution has a student_affairs title
  select count(*) into n from public.school s where public.is_higher_ed(s.id)
    and not exists (select 1 from public.position_title t where t.school_id = s.id and t.access_type = 'student_affairs');
  if n > 0 then raise exception '% colleges/campuses still lack a Dean of Students', n; end if;
  -- Meridian (standalone college) has it
  select id into v_m from public.school where slug = 'meridian';
  if v_m is not null and not exists (select 1 from public.position_title where school_id = v_m and name = 'Dean of Students' and access_type = 'student_affairs') then
    raise exception 'Meridian has no Dean of Students';
  end if;
  -- the template gives a brand-new standalone college the title and governing titles
  if position('''Dean of Students'', ''student_affairs'', ''campus'', 9, null' in pg_get_functiondef('public.seed_position_titles(bigint)'::regprocedure)) = 0 then
    raise exception 'template not updated';
  end if;
  if position('''Chairman'', ''governing''' in pg_get_functiondef('public.seed_position_titles(bigint)'::regprocedure)) = 0 then
    raise exception 'template lacks governing titles for colleges';
  end if;
  raise notice 'college Dean of Students: OK';
end $$;
