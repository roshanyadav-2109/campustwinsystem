-- Self-test for 0677 (one HR employee linked at two campuses; rehire as a new HR record shown and moved). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_hr uuid; v_emp bigint; v_new bigint; s14 bigint; s15 bigint; v_off bigint; v_erp uuid; r jsonb; t text;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  if core.account_of_org(v_hr) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_staff', true) on conflict (account_id, link_key) do update set enabled = true;
  -- one teacher, two campuses, same employee code
  insert into hr.employee (org_id, code, full_name, phone) values (v_hr, 'QA-677', 'QA Two Campus', '9000000677') returning id into v_emp;
  insert into public.staff (school_id, full_name, employee_code, role) values (14, 'QA Two Campus', 'QA-677', 'subject_teacher') returning id into s14;
  insert into public.staff (school_id, full_name, employee_code, role) values (15, 'QA Two Campus', 'QA-677', 'subject_teacher') returning id into s15;
  r := core.link_staff_automatch(v_acc, 'qa');
  if (select count(*) from core.link_staff where hr_org = v_hr and employee_id = v_emp) <> 2 then raise exception 'FAIL: not linked at both campuses (%)', r; end if;
  -- the same employee twice at one campus is still refused
  begin perform core.link_staff_pair(v_acc, (select id from public.staff where school_id = 14 and id <> s14 and not exists (select 1 from core.link_staff l where l.staff_id = public.staff.id) limit 1), v_hr, v_emp, 'office');
        raise exception 'FAIL: second link at one campus';
  exception when others then if sqlerrm not like '%already linked at this campus%' then raise; end if; end;
  -- HR changes reach both records
  update hr.employee set phone = '9000000678' where id = v_emp;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  if (select count(*) from public.staff where id in (s14, s15) and phone = '9000000678') <> 2 then raise exception 'FAIL: HR change not on both campuses'; end if;

  -- leaves, then rehired as a new HR record: offered as "possible rehire", and pairing moves the link
  update hr.employee set status = 'left', date_of_leaving = current_date - 30 where id = v_emp;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  insert into hr.employee (org_id, code, full_name, previous_employee_id) values (v_hr, 'QA-677R', 'QA Two Campus', v_emp) returning id into v_new;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  select id, detail into v_off, t from core.link_staff_offer where direction = 'to_campustwin' and hr_org = v_hr and employee_id = v_new and status = 'pending';
  if v_off is null or t not like 'Possible rehire of QA Two Campus%' then raise exception 'FAIL: rehire not shown (%)', t; end if;
  select id into v_erp from auth.users where lower(email) = 'erp@westbridge.kv.demo';
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  if ((public.link_staff_panel('campustwin', null) -> 'offers') @> jsonb_build_array(jsonb_build_object('id', v_off, 'rehire_staff_id', s14))) is not true then
    raise exception 'FAIL: panel rehire suggestion';
  end if;
  t := public.link_staff_act('campustwin', null, 'pair', jsonb_build_object('offer', v_off, 'staff', s14));
  perform set_config('request.jwt.claims', '', true);
  if t is not null and t <> '' and t not like 'Linked%' then raise exception 'FAIL: pair said %', t; end if;
  if (select employee_id from core.link_staff where staff_id = s14) <> v_new then raise exception 'FAIL: link not moved'; end if;
  if (select left_on from public.staff where id = s14) is not null then raise exception 'FAIL: rehired staff still marked left'; end if;
  if (select count(*) from public.staff where school_id = 14 and full_name = 'QA Two Campus') <> 1 then raise exception 'FAIL: duplicate staff record'; end if;
  raise notice 'test-0677 OK';
end $$;
