do $$ begin
  if has_table_privilege('authenticated', 'public.staff_attendance', 'select') then raise exception 'staff_attendance still readable'; end if;
  if has_function_privilege('authenticated', 'public.staff_attendance_register(date)', 'execute') then raise exception 'register still callable'; end if;
  if has_function_privilege('authenticated', 'public.staff_attendance_month(date)', 'execute') then raise exception 'month still callable'; end if;
  if position('staff_attendance' in pg_get_functiondef('public.staff_away(bigint,date)'::regprocedure)) > 0 then raise exception 'staff_away still reads the register'; end if;
  raise notice 'staff attendance closed: OK';
end $$;
