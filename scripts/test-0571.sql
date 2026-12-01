-- Self-test for 0571 (departments: CampusTwin master -> HR). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_hr uuid; v_d bigint; v_d2 bigint; v_h bigint; v_h2 bigint; v_x uuid; v_n int; v_u uuid; v_head uuid;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  if core.account_of_org(v_hr) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  delete from core.link_setting where account_id = v_acc and link_key = 'campustwin_hr_staff';

  -- off: nothing flows
  insert into public.department (school_id, code, name) values (14, 'QA71A', 'QA Dept Off') returning id into v_d;
  perform core.link_dispatch(200);
  if exists (select 1 from hr.department where org_id = v_hr and name = 'QA Dept Off') then raise exception 'FAIL: flowed while off'; end if;
  if core.link_departments_send(v_acc) <> 0 then raise exception 'FAIL: backfill ran while off'; end if;

  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_staff', true);
  -- backfill brings existing departments (including the one made while off), once
  if core.link_departments_send(v_acc) < 1 then raise exception 'FAIL: backfill sent nothing'; end if;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  select count(*) into v_n from hr.department where org_id = v_hr and name = 'QA Dept Off';
  if v_n <> 1 then raise exception 'FAIL: backfill made % HR departments', v_n; end if;

  -- on: new, rename
  insert into public.department (school_id, code, name) values (14, 'QA71B', 'QA Dept On') returning id into v_d2;
  perform core.link_dispatch(200);
  select hr_department_id into v_h from core.link_department where ct_department_id = v_d2 and hr_org = v_hr;
  if v_h is null or (select name from hr.department where id = v_h) <> 'QA Dept On' then raise exception 'FAIL: new department not in HR'; end if;
  update public.department set name = 'QA Dept Renamed' where id = v_d2;
  perform core.link_dispatch(200);
  if (select name from hr.department where id = v_h) <> 'QA Dept Renamed' then raise exception 'FAIL: rename did not follow'; end if;

  -- HR cannot rename or remove a linked department while on
  begin
    update hr.department set name = 'HR Local' where id = v_h;
    raise exception 'FAIL: HR renamed a linked department';
  exception when others then if sqlerrm not like '%comes from CampusTwin%' then raise; end if; end;

  -- same name at another campus shares the HR department; renaming one then splits instead of renaming both
  insert into public.department (school_id, code, name) values (15, 'QA71C', 'QA Dept Renamed');
  perform core.link_dispatch(200);
  if (select count(*) from core.link_department where hr_org = v_hr and hr_department_id = v_h) <> 2 then raise exception 'FAIL: shared name not shared'; end if;
  update public.department set name = 'QA Dept Split' where id = v_d2;
  perform core.link_dispatch(200);
  select hr_department_id into v_h2 from core.link_department where ct_department_id = v_d2 and hr_org = v_hr;
  if v_h2 = v_h or (select name from hr.department where id = v_h) <> 'QA Dept Renamed' or (select name from hr.department where id = v_h2) <> 'QA Dept Split' then
    raise exception 'FAIL: split went wrong';
  end if;

  -- removed in CampusTwin: unlinked, HR department kept
  delete from public.department where id = v_d2;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_department where ct_department_id = v_d2) or not exists (select 1 from hr.department where id = v_h2) then
    raise exception 'FAIL: delete handling';
  end if;

  -- isolation: an HR org of another account gets nothing
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'qa-0571-x@example.com', 'authenticated', 'authenticated');
  v_x := core.signup_organisation('QA 0571 Elsewhere', 'college', null, 'qa-0571-x@example.com');
  insert into public.department (school_id, code, name) values (14, 'QA71D', 'QA Dept Four');
  perform core.link_dispatch(200);
  if exists (select 1 from hr.department where org_id = v_x) then raise exception 'FAIL: foreign HR org touched'; end if;

  -- roles: badges only for HR members
  v_u := gen_random_uuid();
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  if public.link_hr_department_badges(v_hr) <> '[]'::jsonb then raise exception 'FAIL: stranger sees badges'; end if;
  select id into v_head from auth.users where lower(email) = 'hrhead@hr-demo.example.test';
  perform set_config('request.jwt.claims', json_build_object('sub', v_head, 'role', 'authenticated')::text, true);
  if not (public.link_hr_department_badges(v_hr) @> to_jsonb(v_h)) then raise exception 'FAIL: HR head badges'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- off again: HR may rename
  update core.link_setting set enabled = false where account_id = v_acc and link_key = 'campustwin_hr_staff';
  update hr.department set name = 'HR Local' where id = v_h;
  raise notice 'test-0571 OK';
end $$;
