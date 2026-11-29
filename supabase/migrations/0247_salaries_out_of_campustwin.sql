-- =============================================================================
-- 0247: salaries, payroll and payslips are not part of CampusTwin.
-- They belong to the Eternity HR product. The rows are kept (for moving to HR
-- later) but no signed-in CampusTwin user can read or change them any more:
-- every row rule is removed and table access is taken away from app users.
-- Only the server's own service key can still reach them.
-- =============================================================================
do $$
declare t text; p text;
begin
  foreach t in array array['staff_salary', 'payroll_run', 'payslip'] loop
    foreach p in array array['_read', '_insert', '_update', '_delete'] loop
      execute format('drop policy if exists %I on public.%I', t || p, t);
    end loop;
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- the change history keeps no new salary rows from CampusTwin users (none can write now);
-- comment the tables so it is clear why they are closed
comment on table public.staff_salary is 'Closed in CampusTwin (0247). Salaries belong to the Eternity HR product.';
comment on table public.payroll_run  is 'Closed in CampusTwin (0247). Payroll belongs to the Eternity HR product.';
comment on table public.payslip      is 'Closed in CampusTwin (0247). Payslips belong to the Eternity HR product.';
