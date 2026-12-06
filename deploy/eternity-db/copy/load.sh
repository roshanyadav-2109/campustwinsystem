#!/usr/bin/env bash
# Hostinger: loads a folder made by dump.sh into Eternity's own database (eternity-db), all in one transaction: on any error
# nothing is kept. The database must be fresh (reset.sh): the Supabase foundation, the sign-in schema and parity in place.
#
#   load.sh /srv/eternity/move/copy/<name>
#
# The scheduled jobs are loaded switched OFF (in the same transaction that makes them, so pg_cron never sees one on): they are
# switched on, as on the cloud, only at the switch (cron-active.sql). The apps' event triggers are made last, after every table,
# so they never act on the load itself.
set -euo pipefail
# The database container: Eternity's live one unless DB names another (the sandbox: DB=eternity-sbx-db).
DB="${DB:-eternity-db}"
IN="${1:?usage: load.sh <folder>}"
for f in schema.sql auth-triggers.sql event-triggers.sql data.sql buckets.sql cron.sql cron-active.sql publication.sql fingerprint.cloud.txt; do
  [ -f "$IN/$f" ] || { echo "missing $IN/$f"; exit 1; }
done
[ -s "$IN/schema.sql" ] && [ -s "$IN/data.sql" ] || { echo "schema.sql or data.sql is empty"; exit 1; }
[ "$(grep -cx 'CREATE SCHEMA public;' "$IN/schema.sql")" -le 1 ] || { echo "schema.sql: more than one CREATE SCHEMA public"; exit 1; }
existing=$(docker exec "$DB" psql -U supabase_admin -d postgres -Atc \
  "select count(*) from pg_tables where schemaname in ('acad','alum','app','audit','comms','core','desk','exam','fees','fin','hr','ops','plc','public','talk')")
[ "$existing" = 0 ] || { echo "the database already holds $existing of Eternity's tables: start from a fresh one (reset.sh)"; exit 1; }
{
  echo '\set ON_ERROR_STOP on'
  echo 'begin;'
  # Supabase's default privileges in public would grant every new object to anon and authenticated; the copy then only adds the
  # cloud's grants on top. They are taken away while the copy loads, and the copy sets them again, exactly as the cloud has them.
  cat <<'SQL'
do $$
declare
  d record;
  g record;
begin
  for d in select defaclrole, defaclobjtype, defaclacl from pg_default_acl where defaclnamespace = 'public'::regnamespace loop
    for g in select distinct grantee from aclexplode(d.defaclacl) loop
      execute format('alter default privileges for role %I in schema public revoke all on %s from %s',
        d.defaclrole::regrole::text,
        case d.defaclobjtype when 'r' then 'tables' when 'S' then 'sequences' when 'f' then 'functions' when 'T' then 'types' end,
        case when g.grantee = 0 then 'public' else quote_ident(g.grantee::regrole::text) end);
    end loop;
  end loop;
end $$;
SQL
  # Two kinds of line are left out of the copy: the public schema's creation (a fresh database has it, with Supabase's own
  # permissions; its owner, comment and permissions that follow are applied as they are), and the cloud's pg_attver marker,
  # set on every column (11,376 lines): an option only Supabase's cloud build knows, nothing the apps read.
  grep -vx 'CREATE SCHEMA public;' "$IN/schema.sql" | grep -vE '^ALTER TABLE ONLY [^ ]+ ALTER COLUMN [^ ]+ SET \(pg_attver=[0-9]+\);$'
  cat "$IN/auth-triggers.sql"
  echo 'set session_replication_role = replica;'
  cat "$IN/data.sql"
  # buckets.sql (the cloud's 2 storage buckets, both empty) is kept for the record but not loaded: the storage API is not run
  # here, so its tables do not exist; nothing in the apps uses Supabase storage (files are in R2 and Cloudinary).
  echo 'set session_replication_role = origin;'
  cat "$IN/publication.sql"
  # Made as postgres, their owner on the cloud (Supabase refuses a superuser-owned event trigger on a non-superuser's function).
  echo 'set role postgres;'
  cat "$IN/event-triggers.sql"
  echo 'reset role;'
  echo 'commit;'
} | docker exec -i "$DB" psql -U supabase_admin -d postgres -q -o /dev/null
{
  echo '\set ON_ERROR_STOP on'
  echo 'begin;'
  echo 'set local role postgres;'
  cat "$IN/cron.sql"
  echo 'select cron.alter_job(jobid, active := false) from cron.job;'
  echo 'commit;'
} | docker exec -i "$DB" psql -U supabase_admin -d postgres -q -o /dev/null
# Owner rights written out. On the cloud 14 tables carry their owner's rights spelled out (postgres=arwdDxtm/postgres: exactly
# what PostgreSQL gives an owner anyway); pg_dump leaves them implicit, so the copy has none written. They are written out here
# for exactly the tables whose cloud line says so, read from the cloud's fingerprint, so the fingerprint matches line for line.
python3 - "$IN/fingerprint.cloud.txt" <<'PYEOF' | docker exec -i "$DB" psql -U supabase_admin -d postgres -q -v ON_ERROR_STOP=1
import re, sys
for line in open(sys.argv[1]):
    m = re.match(r'^relation (\S+) [rpvmS] .* owner (\S+) acl (\S+)=arwdDxtm/(\S+)$', line.rstrip('\n'))
    if m and m.group(2) == m.group(3) == m.group(4):
        schema, table = m.group(1).split('.', 1)
        rel = '"%s"."%s"' % (schema, table)
        print("do $$ begin if (select relacl is null from pg_class where oid = '%s'::regclass) then "
              "grant all on table %s to %s; end if; end $$;" % (rel, rel, m.group(2)))
PYEOF
docker exec "$DB" psql -U supabase_admin -d postgres -q -c 'analyze'
echo "loaded $IN ($(docker exec "$DB" psql -U supabase_admin -d postgres -Atc 'select count(*) from cron.job where not active') jobs, all off)"
