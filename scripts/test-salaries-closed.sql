do $$
declare t text; n int;
begin
  foreach t in array array['staff_salary', 'payroll_run', 'payslip'] loop
    if has_table_privilege('authenticated', 'public.' || t, 'select') then raise exception '% still readable by signed-in users', t; end if;
    if has_table_privilege('anon', 'public.' || t, 'select') then raise exception '% readable by anon', t; end if;
    select count(*) into n from pg_policies where schemaname = 'public' and tablename = t and policyname <> 'tenant_isolation';
    if n > 0 then raise exception '% still has % row rules', t, n; end if;
  end loop;
  raise notice 'salaries closed in CampusTwin: OK';
end $$;
