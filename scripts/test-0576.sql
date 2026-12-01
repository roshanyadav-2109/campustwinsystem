-- Self-test for 0576 (Sync now + nightly for the people links). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_erp uuid; v_t text; v_r jsonb; v_hr uuid; v_emp bigint; v_staff bigint;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  delete from core.link_setting where account_id = v_acc and link_key in ('campustwin_hr_staff', 'campustwin_placement_students', 'campustwin_hr_holidays');
  select id into v_erp from auth.users where lower(email) = 'erp@westbridge.kv.demo';

  -- roles: a stranger is refused; the ERP coordinator is told to switch on first
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  if public.link_people_sync('campustwin', 'campustwin_hr_staff') is null then raise exception 'FAIL: stranger synced'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  v_t := public.link_people_sync('campustwin', 'campustwin_hr_staff');
  if v_t is distinct from 'Switch the link on first.' then raise exception 'FAIL: off message %', v_t; end if;
  if public.link_people_sync('campustwin', 'desk_hr_holidays') is null then raise exception 'FAIL: synced a link of other products'; end if;

  -- on: code match + departments through Sync now; audited
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_staff', true), (v_acc, 'campustwin_hr_holidays', true);
  insert into hr.employee (org_id, code, full_name) values (v_hr, 'QA-0576', 'QA Sync Person') returning id into v_emp;
  insert into public.staff (school_id, full_name, employee_code, role) values (14, 'QA Sync', 'QA-0576', 'subject_teacher') returning id into v_staff;
  delete from core.link_staff where staff_id = v_staff;
  delete from core.link_event where account_id = v_acc and status = 'pending';
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  v_t := public.link_people_sync('campustwin', 'campustwin_hr_staff');
  if v_t is not null then raise exception 'FAIL: sync: %', v_t; end if;
  perform set_config('request.jwt.claims', '', true);
  if not exists (select 1 from core.link_staff where staff_id = v_staff and employee_id = v_emp and matched_by = 'code') then raise exception 'FAIL: sync did not match by code'; end if;
  if not exists (select 1 from core.audit_event where action = 'link.synced' and entity_id = 'campustwin_hr_staff' and at = now()) then raise exception 'FAIL: not audited'; end if;
  if not exists (select 1 from core.link_event where account_id = v_acc and kind = 'department.changed' and status = 'pending') then raise exception 'FAIL: departments not sent'; end if;

  -- nightly runs every enabled people link without error
  v_r := core.link_people_nightly();
  if (v_r ->> 'ran')::int < 2 or (v_r ->> 'failed')::int <> 0 then raise exception 'FAIL: nightly %', v_r; end if;
  if not exists (select 1 from cron.job where jobname = 'link-people-nightly') then raise exception 'FAIL: nightly not scheduled'; end if;
  raise notice 'test-0576 OK';
end $$;
