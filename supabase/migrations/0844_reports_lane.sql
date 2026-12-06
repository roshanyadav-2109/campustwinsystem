-- 0844: the reports lane (design 4.3, tracker item 24): heavy reads get 10 minutes, read-only, on their own 3 connections.
--
-- The reports PostgREST (docker-compose.yml rest-reports, Kong /reports/v1/) runs this before every request, after it has
-- switched to the caller's role (so the caller's own row rules apply, as on the web lane): the transaction becomes read-only
-- and its statements may take 10 minutes instead of the signed-in 8 s. Only that lane calls it; on the web and jobs lanes
-- nothing changes. Three connections at most, so heavy reads queue there and never take a web connection.
-- Undo: data/migrations/revert/0844_revert.sql (the function dropped; stop rest-reports first).
create or replace function app.reports_lane() returns void
language plpgsql set search_path = '' as $$
begin
  perform set_config('transaction_read_only', 'on', true);
  perform set_config('statement_timeout', '600s', true);
end $$;
revoke all on function app.reports_lane() from public;
grant execute on function app.reports_lane() to anon, authenticated, service_role;
