-- 0336 (package F) first shipped a YYYYMMDD reader under the name fin._safe_date, which belongs to package D (0331: YYYY-MM-DD).
-- 0336 now uses its own fin._tally_date; this puts D's original definition back, exactly as 0331 has it.
begin;
create or replace function fin._safe_date(p text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then return null;
end $$;
revoke execute on function fin._safe_date(text) from public, anon, authenticated;
commit;
