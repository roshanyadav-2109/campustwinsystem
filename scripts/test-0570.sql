-- Self-test for 0570 (CampusTwin staff <-> HR employee). Rolled-back dry run on the combo demo account (Westbridge + HR demo);
-- raises on failure.
do $$
declare
  v_acc uuid; v_hr uuid; v_school bigint := 14; v_emp bigint; v_emp2 bigint; v_staff bigint; v_staff2 bigint; v_ev bigint; v_ev2 bigint;
  v_x uuid; v_xemp bigint; v_n int; v_t text; p jsonb; v_owner uuid; v_nobody uuid := gen_random_uuid(); v_off bigint;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = v_school;
  select org_id into v_hr from hr.demo_site limit 1;
  if v_acc is null or v_hr is null or core.account_of_org(v_hr) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  delete from core.link_setting where account_id = v_acc and link_key = 'campustwin_hr_staff';
  delete from core.link_staff where account_id = v_acc;
  delete from core.link_staff_offer where account_id = v_acc;

  -- 1. link off: nothing flows, both products work alone
  insert into hr.employee (org_id, code, full_name) values (v_hr, 'QA-0570', 'QA Off Person') returning id into v_emp;
  update hr.employee set full_name = 'QA Off Person Two' where id = v_emp;
  insert into public.staff (school_id, full_name, employee_code, role) values (v_school, 'QA Staff Off', 'QA-0571', 'subject_teacher') returning id into v_staff2;
  if exists (select 1 from core.link_event where account_id = v_acc and kind in ('employee.changed', 'staff.added') and created_at >= now() - interval '1 minute') then
    raise exception 'FAIL: events stored while the link is off';
  end if;

  -- 2. switch on (both products live in the account)
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_staff', true);
  if not core.link_on(v_acc, 'campustwin_hr_staff') then raise exception 'FAIL: link not on'; end if;

  -- 3. a new HR employee is offered to CampusTwin, once
  update hr.employee set full_name = 'QA Person' where id = v_emp;
  perform core.link_dispatch(200);
  perform core.link_dispatch(200);
  select count(*) into v_n from core.link_staff_offer where direction = 'to_campustwin' and hr_org = v_hr and employee_id = v_emp and status = 'pending';
  if v_n <> 1 then raise exception 'FAIL: offer to CampusTwin count %', v_n; end if;

  -- 4. idempotent emit
  v_ev := core.emit_link_event(v_hr, 'hr', 'employee.changed', jsonb_build_object('employee_id', v_emp), 'qa-0570-fixed');
  v_ev2 := core.emit_link_event(v_hr, 'hr', 'employee.changed', jsonb_build_object('employee_id', v_emp), 'qa-0570-fixed');
  if v_ev is null or v_ev <> v_ev2 then raise exception 'FAIL: emit not idempotent % %', v_ev, v_ev2; end if;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  if (select count(*) from core.link_delivery where event_id = v_ev) <> 1 then raise exception 'FAIL: delivered more than once'; end if;

  -- 5. a CampusTwin staff member with the same code is linked automatically (HR handler); the offer is closed
  insert into public.staff (school_id, full_name, employee_code, role, phone) values (v_school, 'QA Staff Name', 'QA-0570', 'subject_teacher', '9000000001') returning id into v_staff;
  perform core.link_dispatch(200);
  if not exists (select 1 from core.link_staff where staff_id = v_staff and employee_id = v_emp and matched_by = 'code') then raise exception 'FAIL: not linked by code'; end if;
  if (select full_name from public.staff where id = v_staff) <> 'QA Person' then raise exception 'FAIL: HR name not applied'; end if;
  if exists (select 1 from core.link_staff_offer where hr_org = v_hr and employee_id = v_emp and status = 'pending') then raise exception 'FAIL: offer left pending'; end if;

  -- 6. HR changes flow; email is never copied; exit marks the staff record left, not deleted
  update hr.employee set full_name = 'QA Person Renamed', phone = '9000000002', email = 'qa-0570-hr@example.com' where id = v_emp;
  perform core.link_dispatch(200);
  if (select (full_name, phone) from public.staff where id = v_staff) is distinct from ('QA Person Renamed'::text, '9000000002'::text) then raise exception 'FAIL: HR change not applied'; end if;
  if (select email from public.staff where id = v_staff) is not null then raise exception 'FAIL: email copied from HR'; end if;
  update hr.employee set status = 'left', date_of_leaving = current_date where id = v_emp;
  perform core.link_dispatch(200);
  if (select left_on from public.staff where id = v_staff) is distinct from current_date then raise exception 'FAIL: exit not applied'; end if;
  if not (select exited from core.link_staff where staff_id = v_staff) then raise exception 'FAIL: link not marked exited'; end if;

  -- 7. read-only in CampusTwin while linked and on; other fields still editable; unlinked staff unaffected
  begin
    update public.staff set full_name = 'Local Edit' where id = v_staff;
    raise exception 'FAIL: guard let a name change through';
  exception when others then
    if sqlerrm not like '%come from Eternity HR%' then raise; end if;
  end;
  update public.staff set qualification = 'pg' where id = v_staff;
  update public.staff set full_name = 'QA Staff Off Renamed' where id = v_staff2;

  -- 8. a new CampusTwin staff member without a match is offered to HR; HR adds them as an employee
  insert into public.staff (school_id, full_name, employee_code, role) values (v_school, 'QA Staff New', 'QA-0572', 'subject_teacher') returning id into v_staff2;
  perform core.link_dispatch(200);
  select id into v_off from core.link_staff_offer where direction = 'to_hr' and staff_id = v_staff2 and status = 'pending';
  if v_off is null then raise exception 'FAIL: new CampusTwin staff not offered to HR'; end if;

  -- 9. roles: someone without rights sees nothing and cannot act; the HR head can
  perform set_config('request.jwt.claims', json_build_object('sub', v_nobody, 'role', 'authenticated')::text, true);
  if (public.link_staff_panel('hr', v_hr) ->> 'can_manage')::boolean then raise exception 'FAIL: stranger can manage (HR)'; end if;
  if public.link_staff_act('hr', v_hr, 'add', jsonb_build_object('offer', v_off)) is null then raise exception 'FAIL: stranger acted'; end if;
  select id into v_owner from auth.users where lower(email) = 'hrhead@hr-demo.example.test';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  p := public.link_staff_panel('hr', v_hr);
  if not (p ->> 'can_manage')::boolean or not exists (select 1 from jsonb_array_elements(p -> 'offers') x where (x ->> 'id')::bigint = v_off) then
    raise exception 'FAIL: HR head panel %', left(p::text, 300);
  end if;
  v_t := public.link_staff_act('hr', v_hr, 'add', jsonb_build_object('offer', v_off));
  if v_t is not null then raise exception 'FAIL: HR add: %', v_t; end if;
  if not exists (select 1 from core.link_staff l join hr.employee e on e.id = l.employee_id where l.staff_id = v_staff2 and e.org_id = v_hr and e.code = 'QA-0572') then
    raise exception 'FAIL: HR employee not created and linked';
  end if;
  if not exists (select 1 from core.audit_event where action = 'link.staff_add' and entity_id = v_off::text) then raise exception 'FAIL: not audited'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 10. isolation: an HR org in another account neither emits nor can be paired with Westbridge staff
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'qa-0570-x@example.com', 'authenticated', 'authenticated');
  v_x := core.signup_organisation('QA 0570 Elsewhere', 'college', null, 'qa-0570-x@example.com');
  insert into hr.employee (org_id, code, full_name) values (v_x, 'QA-0570', 'QA Elsewhere') returning id into v_xemp;
  if exists (select 1 from core.link_event where org_id = v_x) then raise exception 'FAIL: foreign account emitted'; end if;
  begin
    perform core.link_staff_pair(v_acc, v_staff2, v_x, v_xemp, 'office', null);
    raise exception 'FAIL: paired across accounts';
  exception when others then
    if sqlerrm not like '%belong to this institution%' and sqlerrm not like '%already linked%' then raise; end if;
  end;

  -- 10b. CampusTwin side: the ERP coordinator adds an HR employee as staff; a class teacher cannot
  insert into hr.employee (org_id, code, full_name, staff_category) values (v_hr, 'QA-0573', 'QA From HR', 'teaching') returning id into v_emp2;
  perform core.link_dispatch(200);
  select id into v_off from core.link_staff_offer where direction = 'to_campustwin' and employee_id = v_emp2 and status = 'pending';
  if v_off is null then raise exception 'FAIL: no CampusTwin offer for the new employee'; end if;
  select id into v_owner from auth.users where lower(email) = 'classteacher@westbridge.kv.demo';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  if (public.link_staff_panel('campustwin') ->> 'can_manage')::boolean then raise exception 'FAIL: class teacher can manage staff links'; end if;
  select id into v_owner from auth.users where lower(email) = 'erp@westbridge.kv.demo';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  p := public.link_staff_panel('campustwin');
  if not (p ->> 'can_manage')::boolean or not exists (select 1 from jsonb_array_elements(p -> 'offers') x where (x ->> 'id')::bigint = v_off) then
    raise exception 'FAIL: ERP coordinator panel %', left(p::text, 300);
  end if;
  v_t := public.link_staff_act('campustwin', null, 'add', jsonb_build_object('offer', v_off, 'role', 'subject_teacher'));
  if v_t is not null then raise exception 'FAIL: CampusTwin add: %', v_t; end if;
  if not exists (select 1 from core.link_staff l join public.staff s on s.id = l.staff_id where l.employee_id = v_emp2 and s.school_id = v_school and s.full_name = 'QA From HR') then
    raise exception 'FAIL: CampusTwin staff not created and linked';
  end if;
  -- 10c. offer everyone, link one to an existing staff member, ignore one, unpair
  v_t := public.link_staff_act('campustwin', null, 'offer_all');
  if v_t not like '% new to review.' then raise exception 'FAIL: offer_all: %', v_t; end if;
  select o.id, o.employee_id into v_off, v_emp2 from core.link_staff_offer o where o.account_id = v_acc and o.direction = 'to_campustwin' and o.status = 'pending' order by o.id limit 1;
  insert into public.staff (school_id, full_name, role) values (v_school, 'QA Pair Target', 'office') returning id into v_staff2;
  v_t := public.link_staff_act('campustwin', null, 'pair', jsonb_build_object('offer', v_off, 'staff', v_staff2));
  if v_t is not null or not exists (select 1 from core.link_staff where staff_id = v_staff2 and employee_id = v_emp2 and matched_by = 'office') then raise exception 'FAIL: pair: %', v_t; end if;
  select id into v_off from core.link_staff_offer where account_id = v_acc and direction = 'to_campustwin' and status = 'pending' order by id limit 1;
  v_t := public.link_staff_act('campustwin', null, 'ignore', jsonb_build_object('offer', v_off));
  if v_t is not null or (select status from core.link_staff_offer where id = v_off) <> 'ignored' then raise exception 'FAIL: ignore % %', v_off, v_t; end if;
  v_t := public.link_staff_act('campustwin', null, 'unpair', jsonb_build_object('link', (select id from core.link_staff where staff_id = v_staff2)));
  if v_t is not null or exists (select 1 from core.link_staff where staff_id = v_staff2) then raise exception 'FAIL: unpair: %', v_t; end if;
  perform set_config('request.jwt.claims', '', true);

  -- 11. link switched off: changes stop, guard lifts
  update core.link_setting set enabled = false where account_id = v_acc and link_key = 'campustwin_hr_staff';
  update hr.employee set full_name = 'QA After Off' where id = v_emp;
  perform core.link_dispatch(200);
  if (select full_name from public.staff where id = v_staff) = 'QA After Off' then raise exception 'FAIL: flowed while off'; end if;
  update public.staff set full_name = 'Local Edit Allowed' where id = v_staff;
  raise notice 'test-0570 OK';
end $$;
