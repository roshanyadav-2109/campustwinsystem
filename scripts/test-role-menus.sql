do $$ declare f jsonb; begin
  if not exists (select 1 from pg_constraint where conname = 'position_title_access_type_check' and pg_get_constraintdef(oid) like '%librarian%') then raise exception 'librarian type missing'; end if;
  if exists (select 1 from public.position_title where name = 'Librarian' and access_type <> 'librarian') then raise exception 'a Librarian title is not librarian'; end if;
  if position('has_access' in pg_get_functiondef('app.is_library()'::regprocedure)) = 0 then raise exception 'is_library not widened'; end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename like 'library_%' and cmd <> 'SELECT' and coalesce(qual, '') || coalesce(with_check, '') like '%app.is_office()%') then raise exception 'a library write rule still checks the office only'; end if;
  f := public.my_menu_facts();
  if not (f ? 'exam_cell' and f ? 'setter' and f ? 'duty' and f ? 'scripts' and f ? 'rider') then raise exception 'facts incomplete: %', f; end if;
  raise notice 'role menus OK';
end $$;
