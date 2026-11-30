-- Self-test for 0249 on Greenfield (8, a school) and Meridian (11, a college). Rolled back.
--  * Management reads everything here but writes nothing ordinary; never gets office powers;
--  * owner settings (sign-in, plan; payments stay with the finance person since 0272) move to Management once one exists; principal/office before that;
--  * the principal no longer reads fee payments or identity documents at a school; gets defaulter counts;
--  * discipline log: principal and class teacher record; a subject teacher sees nothing;
--  * the overview and office day work; standalone colleges have governing titles.
begin;
do $$ declare mu uuid := gen_random_uuid(); pu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  v_m bigint; v_p bigint; v_o bigint; v_t bigint; v_stu bigint; ok boolean; r jsonb; n bigint;
begin
  insert into auth.users (id, email, aud, role) values (mu, 'qa-mg-m@example.com', 'authenticated', 'authenticated'),
    (pu, 'qa-mg-p@example.com', 'authenticated', 'authenticated'), (ou, 'qa-mg-o@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-mg-t@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MG Head', 'qa-mg-m@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MG Office', 'qa-mg-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MG Teacher', 'qa-mg-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (pu, 'staff', 'QA MG Principal', 8, v_p), (ou, 'staff', 'QA MG Office', 8, v_o), (tu, 'staff', 'QA MG Teacher', 8, v_t);
  update public.staff set role = 'principal' where id = v_p;
  select e.student_id into v_stu from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current where e.school_id = 8 limit 1;

  -- before any Management: the principal owns sign-in settings
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (public.my_owner_settings() ->> 'settings')::boolean then raise exception 'FAIL principal should own settings with no Management'; end if;
  perform public.sign_in_settings_set(array['google'], null);
  -- principal: no fee payments, no identity documents at a school; defaulter counts still work
  if exists (select 1 from public.fee_payment) then raise exception 'FAIL principal reads fee payments at a school'; end if;
  if exists (select 1 from public.student_identity) then raise exception 'FAIL principal reads identity documents at a school'; end if;
  perform * from public.fee_defaulter_counts();
  -- principal records a discipline incident
  insert into public.discipline_incident (student_id, description, recorded_by) values (v_stu, 'QA incident', v_p);
  r := public.management_overview();   -- the head may see the overview
  reset role;

  -- add Management
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA MG Chair', 'qa-mg-m@example.com', 'management') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (mu, 'staff', 'QA MG Chair', 8, v_m);

  -- now the principal no longer owns sign-in settings
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  if (public.my_owner_settings() ->> 'settings')::boolean then raise exception 'FAIL principal still owns settings after Management was added'; end if;
  ok := false; begin perform public.sign_in_settings_set(array['google', 'microsoft'], null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal changed sign-in with Management present'; end if;
  reset role;

  -- the office: since 0272 payment settings stay with the finance person (the office at a school), not Management
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not (public.my_owner_settings() ->> 'payments')::boolean then raise exception 'FAIL office lost payments to Management'; end if;
  if public.office_today() is null then raise exception 'FAIL office day'; end if;
  reset role;

  -- Management: reads, owner settings yes, ordinary writes no, not office
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.is_management() or app.is_office() or app.is_admin_scope() then raise exception 'FAIL management flags'; end if;
  select count(*) into n from public.student; if n = 0 then raise exception 'FAIL management reads no students'; end if;
  select count(*) into n from public.discipline_incident; if n = 0 then raise exception 'FAIL management cannot see the discipline log'; end if;
  perform public.sign_in_settings_set(array['google', 'microsoft'], null);
  perform public.set_management_title('Chairman');
  if public.my_owner_settings() ->> 'title' <> 'Chairman' then raise exception 'FAIL title'; end if;
  if (public.my_owner_settings() ->> 'payments')::boolean then raise exception 'FAIL Management owns payments with an office'; end if;
  r := public.management_overview();
  if r ->> 'students' is null or r -> 'fees' is null then raise exception 'FAIL overview: %', r; end if;
  ok := false; begin update public.student set full_name = full_name where id = v_stu; get diagnostics n = row_count; ok := n = 0; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL management edited a student'; end if;
  ok := false; begin insert into public.discipline_incident (student_id, description, recorded_by) values (v_stu, 'QA by management', v_m); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL management recorded an incident'; end if;
  reset role;

  -- governing on a staff record that is office never gets office powers (college)
  -- (checked through my_staff_role order: management first)
  if not exists (select 1 from public.position_title where school_id = 11 and access_type = 'governing') then raise exception 'FAIL Meridian has no governing titles'; end if;

  -- a subject teacher sees no incidents
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.discipline_incident) then raise exception 'FAIL teacher sees incidents'; end if;
  ok := false; begin perform public.management_overview(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher saw the overview'; end if;
  reset role;

  raise notice 'management role OK';
end $$;
rollback;
