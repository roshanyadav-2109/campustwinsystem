-- Self-test for 0575 (HR holidays -> CampusTwin calendar and Desk). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_hr uuid; v_desk uuid; v_cal bigint; v_cal2 bigint; h1 bigint; h2 bigint; v_n int; v_want int; v_ev bigint; v_dh bigint;
  v_day date := current_date + 40; v_u uuid; v_x uuid;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select org_id into v_hr from hr.demo_site limit 1;
  select org_id into v_desk from desk.demo_site limit 1;
  if core.account_of_org(v_hr) <> v_acc or core.account_of_org(v_desk) <> v_acc then raise exception 'SETUP: run scripts/demo-link-combo.mjs first'; end if;
  perform set_config('request.jwt.claims', '', true);
  delete from core.link_setting where account_id = v_acc and link_key in ('campustwin_hr_holidays', 'desk_hr_holidays');
  select id into v_cal from hr.holiday_calendar where org_id = v_hr and is_default limit 1;
  delete from hr.holiday where calendar_id = v_cal and day in (v_day, v_day + 1, v_day + 2);
  delete from desk.holiday where org_id = v_desk and day in (v_day, v_day + 1, v_day + 2);

  -- off: nothing flows
  insert into hr.holiday (org_id, calendar_id, day, name) values (v_hr, v_cal, v_day, 'QA Holiday') returning id into h1;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_holiday where hr_holiday_id = h1) then raise exception 'FAIL: copied while off'; end if;
  if core.link_holidays_send(v_acc) <> 0 then raise exception 'FAIL: backfill while off'; end if;

  -- on: backfill copies every wanted holiday to all three campuses and Desk, once
  insert into core.link_setting (account_id, link_key, enabled, settings) values (v_acc, 'campustwin_hr_holidays', true, '{"for_students": true}'), (v_acc, 'desk_hr_holidays', true, '{}');  -- 0614: student holidays only when asked
  if core.link_holidays_send(v_acc) < 1 then raise exception 'FAIL: nothing sent'; end if;
  perform core.link_dispatch(200); perform core.link_holidays_send(v_acc); perform core.link_dispatch(200);
  select count(*) into v_want from hr.holiday where calendar_id = v_cal and day >= current_date - 30;
  select count(*) into v_n from core.link_holiday where account_id = v_acc and target = 'campustwin'
     and hr_holiday_id in (select id from hr.holiday where calendar_id = v_cal and day >= current_date - 30);  -- older copies stay as they were
  if v_n <> v_want * 3 then raise exception 'FAIL: % campus copies for % holidays', v_n, v_want; end if;
  if (select count(*) from public.event e join core.link_holiday l on l.target = 'campustwin' and l.target_id = e.id where l.hr_holiday_id = h1 and e.event_type = 'holiday' and e.start_date = v_day) <> 3 then
    raise exception 'FAIL: campus calendar copies';
  end if;
  if not exists (select 1 from desk.holiday d join core.link_holiday l on l.target = 'desk' and l.target_id = d.id where l.hr_holiday_id = h1 and d.day = v_day) then raise exception 'FAIL: desk copy'; end if;

  -- edits follow; copies are read-only
  update hr.holiday set name = 'QA Holiday Renamed', day = v_day + 1 where id = h1;
  perform core.link_dispatch(200);
  if (select count(*) from public.event e join core.link_holiday l on l.target = 'campustwin' and l.target_id = e.id where l.hr_holiday_id = h1 and e.title = 'QA Holiday Renamed' and e.start_date = v_day + 1) <> 3 then
    raise exception 'FAIL: edit did not follow';
  end if;
  select target_id into v_ev from core.link_holiday where hr_holiday_id = h1 and target = 'campustwin' limit 1;
  begin
    update public.event set title = 'Local' where id = v_ev;
    raise exception 'FAIL: campus copy editable';
  exception when others then if sqlerrm not like '%comes from Eternity HR%' then raise; end if; end;
  select target_id into v_dh from core.link_holiday where hr_holiday_id = h1 and target = 'desk';
  begin
    delete from desk.holiday where id = v_dh;
    raise exception 'FAIL: desk copy removable';
  exception when others then if sqlerrm not like '%comes from Eternity HR%' then raise; end if; end;

  -- a Desk day with its own holiday is left alone
  insert into desk.holiday (org_id, day, name) values (v_desk, v_day + 2, 'Desk Own');
  insert into hr.holiday (org_id, calendar_id, day, name) values (v_hr, v_cal, v_day + 2, 'QA Clash') returning id into h2;
  perform core.link_dispatch(200);
  if (select name from desk.holiday where org_id = v_desk and day = v_day + 2 and business_hours_id is null) <> 'Desk Own' then raise exception 'FAIL: desk holiday overwritten'; end if;
  if (select count(*) from core.link_holiday where hr_holiday_id = h2 and target = 'campustwin') <> 3 then raise exception 'FAIL: clash copy on campuses'; end if;

  -- another calendar is not copied until chosen; choosing it removes the default calendar's copies
  insert into hr.holiday_calendar (org_id, name, is_default) values (v_hr, 'QA Other', false) returning id into v_cal2;
  insert into hr.holiday (org_id, calendar_id, day, name) values (v_hr, v_cal2, v_day, 'QA Other Cal');
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_holiday l join hr.holiday h on h.id = l.hr_holiday_id where h.calendar_id = v_cal2) then raise exception 'FAIL: other calendar copied'; end if;
  update core.link_setting set settings = jsonb_build_object('calendar_id', v_cal2) where account_id = v_acc and link_key = 'campustwin_hr_holidays';
  perform core.link_holidays_send(v_acc); perform core.link_dispatch(200);
  if exists (select 1 from core.link_holiday where hr_holiday_id = h1 and target = 'campustwin') then raise exception 'FAIL: default calendar copies kept'; end if;
  if (select count(*) from core.link_holiday l join hr.holiday h on h.id = l.hr_holiday_id where h.calendar_id = v_cal2 and l.target = 'campustwin') <> 3 then raise exception 'FAIL: chosen calendar not copied'; end if;
  if not exists (select 1 from core.link_holiday where hr_holiday_id = h1 and target = 'desk') then raise exception 'FAIL: desk lost its copy (own setting)'; end if;

  -- HR deletes: copies go
  delete from hr.holiday where id = h1;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_holiday where hr_holiday_id = h1) or exists (select 1 from desk.holiday where id = v_dh) then raise exception 'FAIL: delete did not follow'; end if;

  -- roles + isolation
  v_u := gen_random_uuid();
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  if public.link_holiday_badges('desk', v_desk) <> '[]'::jsonb then raise exception 'FAIL: stranger sees desk badges'; end if;
  perform set_config('request.jwt.claims', '', true);
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'qa-0575-x@example.com', 'authenticated', 'authenticated');
  v_x := desk.signup_organisation('QA 0575 Elsewhere', 'college', 'qa-0575-x@example.com');
  if exists (select 1 from desk.holiday where org_id = v_x) then raise exception 'FAIL: foreign desk touched'; end if;

  -- off: copies lose read-only, nothing new flows
  update core.link_setting set enabled = false where account_id = v_acc and link_key in ('campustwin_hr_holidays', 'desk_hr_holidays');
  select target_id into v_ev from core.link_holiday where hr_holiday_id = h2 and target = 'campustwin' limit 1;
  update public.event set title = 'Local' where id = v_ev;
  update hr.holiday set name = 'QA After Off' where id = h2;
  perform core.link_dispatch(200);
  if exists (select 1 from public.event where title = 'QA After Off') then raise exception 'FAIL: flowed while off'; end if;
  raise notice 'test-0575 OK';
end $$;
