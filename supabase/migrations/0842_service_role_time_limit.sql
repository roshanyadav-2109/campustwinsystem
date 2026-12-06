-- 0842: the service role's calls stop after 60 s (design 4.3: "jobs: statement_timeout 60 s"; tracker item 25).
--
-- Before: no limit at all for the service role (signed-in people have 8 s, anon 3 s, set by Supabase). One runaway service
-- call (a Worker's, a queue consumer's) could hold a connection and its locks for ever. Measured on live (pg_stat_statements
-- since 5 Dec 22:40 UTC): no data API call took more than 2 s. Scheduled jobs, backups and migrations do not run as the
-- service role and keep their own limits. PostgREST applies the setting of the role it switches to on every request, on the
-- web lane and the jobs lane alike (it reads it when it loads its schema cache: both are restarted after this).
-- Undo: data/migrations/revert/0842_revert.sql (alter role service_role reset statement_timeout).
alter role service_role set statement_timeout = '60s';
notify pgrst, 'reload config';
