do $$
declare f text;
begin
  foreach f in array array['he_head_summary', 'he_coe_summary', 'he_affairs_summary'] loop
    if position('is_management' in pg_get_functiondef(('public.' || f || '()')::regprocedure)) = 0 then raise exception '% leaves management out', f; end if;
    if (select provolatile from pg_proc where oid = ('public.' || f || '()')::regprocedure) <> 's' then raise exception '% is not read-only', f; end if;
  end loop;
  -- write permission helpers must still leave management out
  foreach f in array array['app.can_publish_results', 'app.is_exams', 'app.is_finance', 'app.approves_registration'] loop
    if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname || '.' || p.proname = f and p.prosrc ~ 'is_management\(') then raise exception '% now lets management write', f; end if;
  end loop;
  -- with no signed-in user every summary answers nothing
  if public.he_head_summary() is not null or public.he_coe_summary() is not null or public.he_affairs_summary() is not null then
    raise exception 'a summary answered without a signed-in head';
  end if;
  raise notice 'management reads summaries: OK';
end $$;
