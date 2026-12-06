-- 0832 Management's read rule, own school only, on every table. 0249/0253 gave Management (staff role "management") a read
-- rule on every table the app can read, written as a plain "is Management" check that leans on each table's restrictive
-- own-school rule. Six tables have no such restrictive rule, so a Management person of one school could read other schools'
-- rows (proven on the sandbox: 88 memberships of other schools, and the platform owner's row): person_membership,
-- plan_request, platform_owner, student_transfer, transfer_request, university. Their rule is now limited to the person's
-- own school (or, for the university and transfers, the same reach the table's own read rule gives); platform_owner is for the
-- platform only. Six tables made after 0253 never got the rule at all (test-management-followups). On sla_policy, year_switch
-- and student_exit Management can already read through their own rules, so the rule widens nothing (student_exit's names the
-- school: that table has no restrictive own-school rule). On ct_api_key_use, ct_import_run and meritto_log Management cannot
-- read today; their rule admits nothing until the owner decides otherwise. scripts/test-0832.sql checks every table.
begin;

-- the six open rules, limited
alter policy management_read on public.person_membership
  using ((school_id = (select public.current_school_id())) and (select app.is_management()));
alter policy management_read on public.plan_request
  using ((school_id = (select public.current_school_id())) and (select app.is_management()));
alter policy management_read on public.platform_owner
  using (false);
alter policy management_read on public.student_transfer
  using (((university_id = (select public.current_university_id()))
          or (from_school = (select public.current_school_id())) or (to_school = (select public.current_school_id())))
         and (select app.is_management()));
alter policy management_read on public.transfer_request
  using (((university_id = (select public.current_university_id()))
          or (from_school = (select public.current_school_id())) or (to_school = (select public.current_school_id())))
         and (select app.is_management()));
alter policy management_read on public.university
  using (((id = public.current_university_id()) or (id in (select public.university_school_ids_university())))
         and (select app.is_management()));

-- the six tables without the rule
-- Management cannot read these three today (their own rules name the head, ERP coordinator, office and others); opening them
-- is the owner's decision, so the rule is there, named like every other, and admits nothing (as 0260 does for medical records)
create policy management_read on public.ct_api_key_use for select to authenticated using (false);
create policy management_read on public.ct_import_run for select to authenticated using (false);
create policy management_read on public.meritto_log for select to authenticated using (false);
-- these three already let Management read through their own rules: nothing widens
create policy management_read on public.sla_policy for select to authenticated using ((select app.is_management()));
create policy management_read on public.year_switch for select to authenticated using ((select app.is_management()));
create policy management_read on public.student_exit for select to authenticated
  using ((school_id = (select public.current_school_id())) and (select app.is_management()));

commit;
