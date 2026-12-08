-- 0874 Colleges get the college kind; Finance Basic and Operations Basic switch on for new institutions.
-- 1. A standalone college's CampusTwin organisation was recorded as kind "school" (core.school_sync always wrote 'school', and a later
--    change of the institution type in the console never reached the organisation). Now: core.school_sync writes 'college' for a
--    college, and a new trigger keeps a standalone institution's organisation kind in step with its institution type. Existing rows:
--    standalone organisations (one school each) whose school is a college move from 'school' to 'college'. Universities already
--    carry 'university'; their campuses belong to the university's organisation, so nothing changes for them.
-- 2. Owner's Option B (7 Dec): every new institution and campus gets Finance Basic and Operations Basic, free. Both switches
--    (core.fin_basic_config, core.ops_basic_config; 0860 / 0864) shipped OFF. They go ON here, which affects NEW institutions and campuses
--    only (the school / university sync and the after-insert trigger). Existing institutions are untouched: the owner-run backfills
--    core.fin_basic_backfill and core.ops_basic_backfill stay separate and are not called here. A failure in the set-up never stops an
--    institution from being created (0860 raises a warning instead).
-- Patched (anchor found exactly once or the migration stops): core.school_sync. Self-test: scripts/test-0874.sql. Idempotent.
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $$;

select pg_temp._patch('core.school_sync()',
  E'values (new.name, new.slug, ''school'', core.org_status(new.status))',
  E'values (new.name, new.slug, case when new.institution_type = ''college'' then ''college'' else ''school'' end, core.org_status(new.status))');

-- a standalone institution's organisation follows its institution type (school <-> college)
create or replace function core._school_kind_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.org_id is not null and new.university_id is null
     and not exists (select 1 from public.school s where s.org_id = new.org_id and s.id <> new.id) then
    update core.organisation set kind = case when new.institution_type = 'college' then 'college' else 'school' end
     where id = new.org_id and kind in ('school', 'college')
       and kind is distinct from case when new.institution_type = 'college' then 'college' else 'school' end;
  end if;
  return null;
end $$;
drop trigger if exists school_kind_sync on public.school;
create trigger school_kind_sync after update of institution_type on public.school
  for each row when (new.institution_type is distinct from old.institution_type) execute function core._school_kind_sync();

-- existing standalone colleges recorded as schools
update core.organisation o set kind = 'college'
 where o.kind = 'school'
   and (select count(*) from public.school s where s.org_id = o.id) = 1
   and exists (select 1 from public.school s where s.org_id = o.id and s.institution_type = 'college' and s.university_id is null);

-- Option B: free Finance Basic and Operations Basic for every new institution and campus
update core.fin_basic_config set auto_provision = true, updated_at = now() where id and not auto_provision;
update core.ops_basic_config set auto_provision = true, updated_at = now() where id and not auto_provision;

commit;
