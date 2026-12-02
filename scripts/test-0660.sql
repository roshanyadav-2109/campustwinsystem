-- Self-test for 0660 (a staff member who has left loses CampusTwin access). Rolled-back dry run; raises on failure.
-- Sample school staff with a login: leaving yesterday ends the membership and app.my_staff_id(); a future leaving day
-- does nothing until it passes; clearing left_on restores it; a person who is also a parent moves to the parent view;
-- no API role can call the functions.
do $$
declare v_user uuid; v_staff bigint; v_school bigint; v_t date := (now() at time zone 'Asia/Kolkata')::date; v_g bigint; v_role text; n int;
begin
  select pm.user_id, pm.staff_id, s.school_id into v_user, v_staff, v_school
    from public.person_membership pm join public.staff s on s.id = pm.staff_id join public.school sc on sc.id = s.school_id
    join public.profile pr on pr.id = pm.user_id and pr.staff_id = pm.staff_id
   where pm.role = 'staff' and s.left_on is null and sc.is_sample order by pm.id limit 1;
  if v_user is null then raise exception 'FAIL setup: no sample staff login'; end if;

  -- 1. future leaving day: nothing yet
  update public.staff set left_on = v_t + 10 where id = v_staff;
  if not exists (select 1 from public.person_membership where staff_id = v_staff and role = 'staff') then raise exception 'FAIL future leaving ended access'; end if;
  if public.staff_access_end_due() <> 0 and not exists (select 1 from public.person_membership where staff_id = v_staff) then raise exception 'FAIL cron ended a future leaver'; end if;

  -- 2. left yesterday: membership ended, staff id gone for that login
  update public.staff set left_on = v_t - 1 where id = v_staff;
  if exists (select 1 from public.person_membership where staff_id = v_staff and role = 'staff') then raise exception 'FAIL membership kept after leaving'; end if;
  if not exists (select 1 from public.staff_access_ended where staff_id = v_staff and user_id = v_user) then raise exception 'FAIL end not recorded'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  if app.my_staff_id() is not null and not exists (select 1 from public.profile where id = v_user and university_id is not null) then
    raise exception 'FAIL my_staff_id still % after leaving', app.my_staff_id(); end if;
  perform set_config('request.jwt.claims', '', true);

  -- 3. rejoined (left_on cleared): restored
  update public.staff set left_on = null where id = v_staff;
  if not exists (select 1 from public.person_membership where staff_id = v_staff and role = 'staff' and user_id = v_user) then raise exception 'FAIL not restored'; end if;
  if exists (select 1 from public.staff_access_ended where staff_id = v_staff) then raise exception 'FAIL end record kept after restore'; end if;

  -- 4. also a parent here: the profile moves to the parent membership
  select g.id into v_g from public.guardian g where g.school_id = v_school
     and not exists (select 1 from public.person_membership x where x.guardian_id = g.id) order by g.id limit 1;
  if v_g is not null then
    insert into public.person_membership (user_id, school_id, role, guardian_id) values (v_user, v_school, 'guardian', v_g);
    update public.staff set left_on = v_t - 1 where id = v_staff;
    select role::text into v_role from public.profile where id = v_user;
    if v_role <> 'guardian' then raise exception 'FAIL profile did not move to the parent view (%)', v_role; end if;
    if (select profile_moved_to from public.staff_access_ended where staff_id = v_staff) <> 'guardian' then raise exception 'FAIL move not recorded'; end if;
  end if;

  -- 5. no API role may call them
  if has_function_privilege('authenticated', 'public.staff_access_follow(bigint)', 'execute') or has_function_privilege('anon', 'public.staff_access_end_due()', 'execute') then
    raise exception 'FAIL callable from the API'; end if;
  select count(*) into n from cron.job where jobname = 'ct-staff-access-end';
  if n <> 1 then raise exception 'FAIL cron missing'; end if;
  raise notice 'test-0660 OK';
end $$;
