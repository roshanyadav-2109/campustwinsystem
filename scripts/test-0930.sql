-- test-0930: closing an institution (0930). Read-only structure checks; the close -> restore and archive round trips are
-- exercised by test-core (steps 11-14) and test-0931.
do $$
declare n int;
begin
  if to_regclass('core.closure') is null or to_regclass('core.closure_block') is null or to_regclass('core.closure_event') is null
     or to_regclass('core.closure_setting') is null then raise exception 'FAIL closure tables missing'; end if;
  if to_regproc('core.close_institution') is null or to_regproc('core.closure_guard') is null then raise exception 'FAIL closure functions missing'; end if;
  -- the guard is on the tenant tables
  select count(*) into n from pg_trigger t where not t.tgisinternal and t.tgfoid = 'core.closure_guard'::regproc;
  if n < 100 then raise exception 'FAIL the closure guard sits on only % tables', n; end if;
  -- internal helpers stay closed to the apps
  if has_function_privilege('authenticated', 'core._closure_put_back'::regproc, 'execute') then raise exception 'FAIL core._closure_put_back is open to signed-in users'; end if;
  raise notice 'test-0930 passed';
end $$;
