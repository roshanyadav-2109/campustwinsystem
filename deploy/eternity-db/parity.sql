-- Makes the Supabase foundation of Eternity's fresh self-hosted database the same as its cloud project's (uiakimzaixtfcklqlwqz):
-- what Supabase's own set-up steps leave different, found by comparing roles, memberships, schema permissions and extensions on
-- both (2026-12-06; the comparison query is copy/skeleton.sql). Run once, as supabase_admin, after the first start (db, then auth
-- and realtime, which make their own schemas) and before the copy. Afterwards copy/skeleton.sql gives the same lines on both.
\set ON_ERROR_STOP on

-- Extensions as the cloud has them: pg_cron (pg_catalog), pg_net and pg_trgm recorded in public, btree_gist in extensions.
-- Created as postgres, as the dashboard does, so Supabase's own hooks give them the cloud's permissions.
set role postgres;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema public;
create extension if not exists pg_trgm with schema public;
create extension if not exists btree_gist with schema extensions;
reset role;

-- supabase_admin's search path, written as on the cloud (the image's start-up leaves a stray backslash in it).
alter role supabase_admin set search_path to "$user", public, auth, extensions;
