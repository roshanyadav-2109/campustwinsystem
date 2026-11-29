do $$ begin
  if position('student_enrollment' in pg_get_functiondef('public.he_head_summary()'::regprocedure)) = 0 then raise exception 'no enrolment fallback'; end if;
  raise notice 'head summary counts enrolled students: OK';
end $$;
