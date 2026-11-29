-- 0251b: the head's and registrar's summaries carry no HR data (staff joining/leaving, staff counts, vacant positions).
do $$ declare d text; begin
  d := pg_get_functiondef('public.he_registrar_summary()'::regprocedure);
  if d ~ 'staff_joined|staff_left|vacant_positions' then raise exception 'FAIL registrar summary still has HR data'; end if;
  d := pg_get_functiondef('public.he_head_summary()'::regprocedure);
  if d ~ 'vacant_positions|''staff''' then raise exception 'FAIL head summary still has HR data'; end if;
  if d !~ 'faculty' then raise exception 'FAIL head summary lost the faculty ratio'; end if;
  raise notice 'no HR data in the higher-ed summaries: OK';
end $$;
