-- 0933 (--as-admin): the closure guard's event trigger (0931) belongs to postgres, like the apps' other event triggers
-- (alum/desk/fin/plc autoattach): a backup leaves supabase_admin's event triggers to Supabase's own set-up, so as
-- supabase_admin's it was missing from every restore (found by the sandbox's restore drill, 10 Dec). Made again, as postgres
-- (supautils lets postgres make event triggers on its own functions).
alter function core._closure_autoattach() owner to postgres;
drop event trigger if exists closure_autoattach;
set role postgres;
create event trigger closure_autoattach on ddl_command_end when tag in ('CREATE TABLE', 'ALTER TABLE')
  execute function core._closure_autoattach();
reset role;
