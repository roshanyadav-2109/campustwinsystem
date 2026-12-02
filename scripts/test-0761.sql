-- 0761 self-test (rolled back): definer with an empty search_path, not runnable by anon, nothing for a caller who is not staff.
do $t$
declare r jsonb; f record;
begin
  select p.prosecdef, p.proconfig into f from pg_proc p where p.proname = 'ops_my_today';
  if not f.prosecdef or not ('search_path=""' = any (f.proconfig)) then raise exception 'FAIL: definer with empty search_path %', f.proconfig; end if;
  if has_function_privilege('anon', 'public.ops_my_today()', 'execute') then raise exception 'FAIL: anon can execute'; end if;
  r := public.ops_my_today();
  if r <> '{}'::jsonb then raise exception 'FAIL: outsider sees counts %', r; end if;
  raise notice 'PASS 0761';
end $t$;
