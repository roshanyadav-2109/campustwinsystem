-- What Eternity's copy must match exactly, one line each: every table of its 15 schemas and of auth with its row count and a
-- fingerprint of all its rows, and every object of its own schemas: functions, policies, triggers (also on auth), indexes,
-- constraints, relations, columns, sequences, types, permissions, plus the scheduled jobs, event triggers, the live-update table
-- list, the extensions and the permissions on auth's tables. Run on the cloud (inside the copy's snapshot, by dump.sh) and on
-- ours after load.sh: the two outputs must be identical, line for line. Adapted from SSP's (/srv/ssp-supabase/copy).
-- Read-only throughout; every name printed in full whatever the search path; the settings that decide how values print fixed.
set search_path = '';
set timezone = 'UTC';
set datestyle = 'ISO, MDY';
set intervalstyle = 'postgres';
set extra_float_digits = 1;
set bytea_output = 'hex';

select format(
  'select %L || '' '' || count(*) || '' '' || coalesce(sum((''x'' || substr(md5(x::text), 1, 15))::bit(60)::bigint), 0) from %s x',
  'rows ' || format('%I.%I', schemaname, tablename), format('%I.%I', schemaname, tablename))
from pg_tables
where schemaname in ('acad','alum','app','audit','comms','core','desk','exam','fees','fin','hr','ops','plc','public','talk', 'auth') and not (schemaname = 'auth' and tablename = 'schema_migrations')
order by schemaname, tablename
\gexec

select line from (
  select 'function ' || p.oid::regprocedure::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' owner ' || pg_get_userbyid(p.proowner)
         || ' secdef=' || p.prosecdef || ' cfg=' || coalesce(array_to_string(p.proconfig, ';'), '-')
         || ' acl ' || coalesce(array_to_string(array(select unnest(p.proacl)::text order by 1), ' '), '-') as line
  from pg_proc p where p.pronamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace) and p.prokind in ('f', 'p', 'a', 'w')
    and not exists (select from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  union all
  select 'policy ' || c.relnamespace::regnamespace::text || '.' || c.relname || '.' || pol.polname || ' ' || pol.polcmd::text || ' '
         || md5(coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || '|' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')
                || '|' || pol.polpermissive::text || '|' || array_to_string(array(select r::regrole::text from unnest(pol.polroles) r order by 1), ','))
  from pg_policy pol join pg_class c on c.oid = pol.polrelid where c.relnamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace, 'auth'::regnamespace, 'storage'::regnamespace)
  union all
  select 'trigger ' || c.relnamespace::regnamespace::text || '.' || c.relname || '.' || t.tgname || ' ' || md5(pg_get_triggerdef(t.oid))
         || ' ' || t.tgenabled::text
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where not t.tgisinternal and c.relnamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace, 'auth'::regnamespace)
  union all
  select 'index ' || schemaname || '.' || indexname || ' ' || md5(indexdef) from pg_indexes where schemaname in ('acad','alum','app','audit','comms','core','desk','exam','fees','fin','hr','ops','plc','public','talk')
  union all
  select 'constraint ' || c.relnamespace::regnamespace::text || '.' || c.relname || '.' || con.conname || ' ' || md5(pg_get_constraintdef(con.oid))
  from pg_constraint con join pg_class c on c.oid = con.conrelid where c.relnamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace)
  union all
  select 'relation ' || c.relnamespace::regnamespace::text || '.' || c.relname || ' ' || c.relkind::text || ' rls=' || c.relrowsecurity
         || ' forced=' || c.relforcerowsecurity || ' replica=' || c.relreplident::text || ' owner ' || pg_get_userbyid(c.relowner)
         || ' acl ' || coalesce(array_to_string(array(select unnest(c.relacl)::text order by 1), ' '), '-')
         || coalesce(' opts ' || array_to_string(c.reloptions, ','), '')
         || case when c.relkind in ('v', 'm') then ' ' || md5(pg_get_viewdef(c.oid)) else '' end
  from pg_class c where c.relnamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace, 'auth'::regnamespace) and c.relkind in ('r', 'v', 'm', 'S', 'p', 'f')
  union all
  select 'column ' || c.relnamespace::regnamespace::text || '.' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
         || ' notnull=' || a.attnotnull || ' default ' || coalesce(md5(pg_get_expr(d.adbin, d.adrelid)), '-')
         || ' gen=' || a.attgenerated::text || ' ident=' || a.attidentity::text
         || ' acl ' || coalesce(array_to_string(array(select unnest(a.attacl)::text order by 1), ' '), '-')
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where c.relnamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace) and c.relkind in ('r', 'v', 'm', 'p') and a.attnum > 0 and not a.attisdropped
  union all
  select 'sequence ' || schemaname || '.' || sequencename || ' last ' || coalesce(last_value::text, '-')
  from pg_sequences where schemaname in ('acad','alum','app','audit','comms','core','desk','exam','fees','fin','hr','ops','plc','public','talk', 'auth')
  union all
  select 'type ' || t.typnamespace::regnamespace::text || '.' || t.typname || ' ' || t.typtype::text || ' '
         || md5(coalesce((select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid), '')
                || '|' || coalesce(pg_get_constraintdef((select oid from pg_constraint where contypid = t.oid limit 1)), ''))
  from pg_type t where t.typnamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace) and t.typtype in ('e', 'd', 'c')
    and not exists (select from pg_class c where c.oid = t.typrelid and c.relkind <> 'c')
  union all
  select 'schema ' || nspname || ' owner ' || pg_get_userbyid(nspowner)
         || ' acl ' || coalesce(array_to_string(array(select unnest(nspacl)::text order by 1), ' '), '-')
  from pg_namespace where nspname in ('acad','alum','app','audit','comms','core','desk','exam','fees','fin','hr','ops','plc','public','talk')
  union all
  select 'default-acl ' || coalesce(defaclnamespace::regnamespace::text, '-') || ' ' || pg_get_userbyid(defaclrole) || ' ' || defaclobjtype::text
         || ' ' || array_to_string(array(select unnest(defaclacl)::text order by 1), ' ')
  from pg_default_acl where defaclnamespace = 0 or defaclnamespace in ('acad'::regnamespace,'alum'::regnamespace,'app'::regnamespace,'audit'::regnamespace,'comms'::regnamespace,'core'::regnamespace,'desk'::regnamespace,'exam'::regnamespace,'fees'::regnamespace,'fin'::regnamespace,'hr'::regnamespace,'ops'::regnamespace,'plc'::regnamespace,'public'::regnamespace,'talk'::regnamespace)
  union all
  select 'cron ' || jobname || ' ' || schedule || ' ' || md5(command) || ' ' || active::text || ' as ' || username || ' on ' || database
  from cron.job
  union all
  select 'event-trigger ' || evtname || ' ' || evtevent || ' ' || evtfoid::regprocedure::text || ' ' || evtenabled::text || ' owner '
         || pg_get_userbyid(evtowner) || ' tags ' || coalesce(array_to_string(evttags, ','), '-')
  from pg_event_trigger
  union all
  select 'live-updates ' || pubname || ' ' || schemaname || '.' || tablename from pg_publication_tables
  union all
  select 'extension ' || extname || ' ' || extversion || ' in ' || extnamespace::regnamespace::text from pg_extension
) objects
order by line;
