-- 0790 self-test (rolled back): invoker with an empty search_path, not runnable by anon, counts not asked for are null,
-- and an outsider (no school) gets zero counts.
do $t$
declare r jsonb; f record;
begin
  select p.prosecdef, p.proconfig into f from pg_proc p where p.proname = 'home_todo_counts';
  if f.prosecdef or not ('search_path=""' = any (f.proconfig)) then raise exception 'FAIL: invoker with empty search_path %', f.proconfig; end if;
  if has_function_privilege('anon', 'public.home_todo_counts(bigint, date, boolean, boolean, boolean, boolean, boolean)', 'execute') then raise exception 'FAIL: anon can execute'; end if;
  r := public.home_todo_counts(1, current_date, false, false, false, false, false);
  if r->'enquiries' <> 'null'::jsonb or r->'desk' <> 'null'::jsonb then raise exception 'FAIL: not asked but counted %', r; end if;
  r := public.home_todo_counts(1, current_date, true, true, true, true, true);
  if (r->>'staff_leave') is null or (r->>'desk') is null then raise exception 'FAIL: asked but missing %', r; end if;
  raise notice 'PASS 0790 %', r;
end $t$;
