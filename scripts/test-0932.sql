-- test-0932: the faster closure guard (0932). Read-only: the block cache forget trigger is in place.
do $$
begin
  if to_regproc('core._closure_cb_forget') is null then raise exception 'FAIL core._closure_cb_forget missing'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'closure_block_forget' and tgrelid = 'core.closure_block'::regclass) then
    raise exception 'FAIL closure_block_forget trigger missing';
  end if;
  raise notice 'test-0932 passed';
end $$;
