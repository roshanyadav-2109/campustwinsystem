-- 0695 Browser test fix: a college/university Finance Officer (access type finance_head, staff role not 'office') could not
-- read public.student or public.student_enrollment, so CampusTwin Fees showed "Student" with no admission number in the
-- dues list and receipts, and Collect found no student at all. The fees office reads the students of its own institution
-- (tenant_isolation, restrictive, still applies). Read only; writing stays with the office/admin scope.
drop policy if exists finance_read on public.student;
create policy finance_read on public.student for select to authenticated using ((select app.is_finance()));
drop policy if exists finance_read on public.student_enrollment;
create policy finance_read on public.student_enrollment for select to authenticated using ((select app.is_finance()));
notify pgrst, 'reload schema';
