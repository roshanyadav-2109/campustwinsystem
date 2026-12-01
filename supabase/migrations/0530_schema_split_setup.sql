-- 0530 schema split, step 0: the CampusTwin area schemas (tables move into them in 0531-0537, one area per migration).
-- Mapping: scripts/schema-split/mapping.csv. Tooling: scripts/schema-split/move-area.mjs + check-area.mjs.
-- public keeps the institution core. Every area schema is reachable by the same API roles as public;
-- each moved table keeps its own grants and row security (ALTER TABLE ... SET SCHEMA carries them).
-- New tables in an area schema get nothing by default except service_role: grant authenticated/anon explicitly and turn on RLS.
-- PostgREST: the schemas are added to the exposed list (Management API db_schema), done by the tooling, not by SQL.
do $$
declare s text;
begin
  foreach s in array array['acad','exam','fees','ops','talk','comms','audit'] loop
    execute format('create schema if not exists %I', s);
    execute format('grant usage on schema %I to anon, authenticated, service_role', s);
    execute format('alter default privileges in schema %I grant all on tables to service_role', s);
    execute format('alter default privileges in schema %I grant usage, select on sequences to authenticated, service_role', s);
    execute format('comment on schema %I is %L', s, 'CampusTwin area schema (schema split 0530); see scripts/schema-split/mapping.csv');
  end loop;
end $$;

notify pgrst, 'reload schema';
