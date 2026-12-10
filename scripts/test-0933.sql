-- test-0933: the closure guard's event trigger function belongs to postgres, so it survives a backup restore (0933). Read-only.
do $$
begin
  if not exists (select 1 from pg_event_trigger where evtname = 'closure_autoattach') then raise exception 'FAIL event trigger closure_autoattach missing'; end if;
  if (select pg_get_userbyid(proowner) from pg_proc where oid = 'core._closure_autoattach'::regproc) <> 'postgres' then
    raise exception 'FAIL core._closure_autoattach is not owned by postgres';
  end if;
  raise notice 'test-0933 passed';
end $$;
