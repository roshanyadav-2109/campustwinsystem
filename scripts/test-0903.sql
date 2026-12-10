-- test-0903: hr.calculate_run builds a payroll range's people list once (0903). Read-only. The behaviour itself is timed by
-- test-0277-perf and test-0294 (H4); this checks the fix is still in the function body, so a later rewrite can't drop it silently.
do $$
declare d text;
begin
  select string_agg(pg_get_functiondef(p.oid), E'\n') into d from pg_proc p where p.oid = 'hr.calculate_run'::regproc;
  if d is null then raise exception 'FAIL hr.calculate_run is missing'; end if;
  if position('as materialized' in lower(d)) = 0 then raise exception 'FAIL hr.calculate_run lost the materialised summary (0903)'; end if;
  raise notice 'test-0903 passed';
end $$;
