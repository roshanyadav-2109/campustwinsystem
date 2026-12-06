-- Self-test for 0844 (reports lane): after the lane's pre-request, as a signed-in person, the transaction is read-only (a
-- write is refused) and statements may run 10 minutes; without it the signed-in 8 s limit and writes are as before. Rolled back.
begin;
set local role authenticated;
select app.reports_lane();
do $$
begin
  if current_setting('statement_timeout') <> '10min' then raise exception 'FAIL statement_timeout is %', current_setting('statement_timeout'); end if;
  if current_setting('transaction_read_only') <> 'on' then raise exception 'FAIL the lane is not read-only'; end if;
  begin
    create temporary table qa_0844 (x int);
    raise exception 'FAIL a write was allowed on the reports lane';
  exception when read_only_sql_transaction then null;
  end;
  raise notice 'test-0844 OK: reports lane read-only, 10 minutes';
end $$;
rollback;
