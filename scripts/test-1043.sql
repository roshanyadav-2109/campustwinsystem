-- Self-test for 1043 (Admissions under the central closure / read-only guard).
do $$
declare n int; m text;
begin
  if not exists (select 1 from core.closure_tables() t where t = 'adm.lead'::regclass) then raise exception 'FAIL 1: adm not in closure_tables'; end if;
  select count(*) into n from pg_class c where c.relnamespace = 'adm'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'aaa_closure_guard' and g.tgparentid = 0)
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped);
  if n <> 0 then raise exception 'FAIL 2: % adm tables with org_id have no closure guard', n; end if;
  select encode(g.tgargs, 'escape') into m from pg_trigger g where g.tgrelid = 'adm.lead'::regclass and g.tgname = 'aaa_closure_guard';
  if m !~ '^raise' then raise exception 'FAIL 3: adm.lead guard mode %', m; end if;
  select encode(g.tgargs, 'escape') into m from pg_trigger g where g.tgrelid = 'adm.applicant_session'::regclass and g.tgname = 'aaa_closure_guard';
  if m !~ '^skip' then raise exception 'FAIL 4: applicant sessions must stay writable (%)', m; end if;
  raise notice 'test-1043: all passed';
end $$;
