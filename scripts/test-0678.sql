-- Self-test for 0678 (holiday link choices for the settings screen: managers only). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_erp uuid; v_stu uuid; r jsonb;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'campustwin_hr_holidays', true) on conflict (account_id, link_key) do update set enabled = true;
  select id into v_erp from auth.users where lower(email) = 'erp@westbridge.kv.demo';
  select id into v_stu from auth.users where lower(email) = 'student@westbridge.kv.demo';
  perform set_config('request.jwt.claims', json_build_object('sub', v_erp, 'role', 'authenticated')::text, true);
  r := public.link_holiday_choices();
  if r is null or jsonb_array_length(r -> 'campuses') < 2 or jsonb_array_length(r -> 'calendars') < 1 then raise exception 'FAIL: choices %', r; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  if public.link_holiday_choices() is not null then raise exception 'FAIL: a student sees the choices'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0678 OK';
end $$;
