select line from (
 select 'role '||rolname||' super='||rolsuper||' inh='||rolinherit||' createrole='||rolcreaterole||' createdb='||rolcreatedb||' login='||rolcanlogin||' repl='||rolreplication||' bypassrls='||rolbypassrls||' cfg='||coalesce(array_to_string(array(select unnest(rolconfig) order by 1),';'),'-') as line from pg_roles where rolname !~ '^pg_'
 union all select 'member '||r.rolname||' in '||g.rolname||' admin='||m.admin_option from pg_auth_members m join pg_roles r on r.oid=m.member join pg_roles g on g.oid=m.roleid where r.rolname !~ '^pg_' or g.rolname !~ '^pg_'
 union all select 'schema '||nspname||' owner '||pg_get_userbyid(nspowner)||' acl '||coalesce(array_to_string(array(select unnest(nspacl)::text order by 1),' '),'-') from pg_namespace where nspname in ('public','extensions','auth','vault','realtime','cron','net','graphql_public','storage')
 union all select 'extension '||extname||' '||extnamespace::regnamespace from pg_extension
 union all select 'dbacl '||coalesce(array_to_string(array(select unnest(datacl)::text order by 1),' '),'-') from pg_database where datname='postgres'
) x order by 1
