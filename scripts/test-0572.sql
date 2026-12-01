-- Self-test for 0572 (leave/absence from HR, CampusTwin leave defers to HR, tidy after an HR rebuild). Rolled back.
do $$
declare v_acc uuid; v_hr uuid; v_emp bigint; v_emp2 bigint; v_staff bigint; v_other bigint; v_erp uuid; v_lt bigint; v_y bigint; v_req bigint;
  v_day date := current_date + 1; v_r jsonb;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  if core.account_of_org(v_hr) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  delete from core.link_setting where account_id = v_acc and link_key = 'campustwin_hr_staff';
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_staff', true);
  insert into hr.employee (org_id, code, full_name) values (v_hr, 'QA-L572', 'QA Leave Person') returning id into v_emp;
  insert into public.staff (school_id, full_name, employee_code, role) values (14, 'QA Leave', 'QA-0572x', 'subject_teacher') returning id into v_staff;
  insert into public.staff (school_id, full_name, role) values (14, 'QA Not Linked', 'subject_teacher') returning id into v_other;
  perform core.link_staff_pair(v_acc, v_staff, v_hr, v_emp, 'office', 'qa');

  select id into v_erp from auth.users where lower(email) = 'erp@westbridge.kv.demo';
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if public.staff_away(v_staff, v_day) then raise exception 'FAIL: away without any HR record'; end if;

  -- HR absence and approved HR leave mark the teacher away (substitutions); cancelling undoes it
  perform set_config('request.jwt.claims', '', true);
  insert into hr.attendance (org_id, employee_id, day, status, source) values (v_hr, v_emp, v_day, 'absent', 'manual');
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if not public.staff_away(v_staff, v_day) then raise exception 'FAIL: HR absence not seen'; end if;
  if public.staff_away(v_other, v_day) then raise exception 'FAIL: unlinked staff marked away'; end if;
  perform set_config('request.jwt.claims', '', true);
  delete from hr.attendance where employee_id = v_emp and day = v_day;
  select id into v_lt from hr.leave_type where org_id = v_hr order by id limit 1;
  insert into hr.leave_request (org_id, employee_id, leave_type_id, from_date, to_date, reason, status)
  values (v_hr, v_emp, v_lt, v_day, v_day, 'QA', 'approved') returning id into v_req;
  -- the demo calendar may treat the day as off; make it one full working day of leave
  update hr.leave_request set status = 'approved' where id = v_req;
  delete from hr.leave_day where request_id = v_req;
  insert into hr.leave_day (request_id, org_id, employee_id, day, fraction) values (v_req, v_hr, v_emp, v_day, 1);
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if not public.staff_away(v_staff, v_day) then raise exception 'FAIL: approved HR leave not seen'; end if;
  perform set_config('request.jwt.claims', '', true);
  update hr.leave_request set status = 'cancelled' where id = v_req;
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if public.staff_away(v_staff, v_day) then raise exception 'FAIL: cancelled leave still away'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- CampusTwin leave request refused for linked staff while on; unlinked staff unaffected
  select id into v_y from public.academic_year where school_id = 14 and is_current;
  select id into v_lt from public.staff_leave_type where school_id = 14 order by id limit 1;
  begin
    insert into public.staff_leave (school_id, staff_id, academic_year_id, leave_type_id, from_date, to_date, days, reason, status)
    values (14, v_staff, v_y, v_lt, v_day, v_day, 1, 'QA', 'pending');
    raise exception 'FAIL: CampusTwin leave accepted for linked staff';
  exception when others then if sqlerrm not like '%managed in Eternity HR%' then raise; end if; end;
  insert into public.staff_leave (school_id, staff_id, academic_year_id, leave_type_id, from_date, to_date, days, reason, status)
  values (14, v_other, v_y, v_lt, v_day, v_day, 1, 'QA', 'pending');

  -- an HR rebuild (rows re-made with triggers off, new ids, same code): tidy re-finds the employee
  set local session_replication_role = replica;
  delete from hr.employee where id = v_emp;
  insert into hr.employee (org_id, code, full_name) values (v_hr, 'QA-L572', 'QA Leave Person Again') returning id into v_emp2;
  set local session_replication_role = origin;
  v_r := core.link_staff_tidy(v_acc);
  if (select employee_id from core.link_staff where staff_id = v_staff) is distinct from v_emp2 then raise exception 'FAIL: tidy did not relink %', v_r; end if;
  if (select full_name from public.staff where id = v_staff) <> 'QA Leave Person Again' then raise exception 'FAIL: tidy did not apply HR values'; end if;

  -- off: HR absence no longer counts, CampusTwin leave allowed again
  update core.link_setting set enabled = false where account_id = v_acc and link_key = 'campustwin_hr_staff';
  insert into hr.attendance (org_id, employee_id, day, status, source) values (v_hr, v_emp2, v_day, 'absent', 'manual');
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if public.staff_away(v_staff, v_day) then raise exception 'FAIL: away while off'; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into public.staff_leave (school_id, staff_id, academic_year_id, leave_type_id, from_date, to_date, days, reason, status)
  values (14, v_staff, v_y, v_lt, v_day, v_day, 1, 'QA', 'pending');
  raise notice 'test-0572 OK';
end $$;
