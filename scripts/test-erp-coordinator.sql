-- Self-test for 0263 on Greenfield (8, a school) and Meridian (11, a college). Rolled back.
--  * only office/principal/head tick the coordinator; a teacher cannot;
--  * the coordinator writes setup (classes, students, staff, ticks, student menu), reads the access log, sees Setup health;
--  * the coordinator is refused fees, marks, medical, salaries, payments, storage, sign-in, discipline;
--  * the coordinator cannot raise their own powers;
--  * a college coordinator is the ERP Coordinator position; a tick does nothing at a college.
begin;
do $$ declare ou uuid := gen_random_uuid(); eu uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); cu uuid := gen_random_uuid();
  v_o bigint; v_e bigint; v_t bigint; v_c bigint; v_title bigint; v_stu bigint; v_cls bigint; ok boolean; n bigint; r jsonb;
begin
  insert into auth.users (id, email, aud, role) values (ou, 'qa-erp-o@example.com', 'authenticated', 'authenticated'),
    (eu, 'qa-erp-e@example.com', 'authenticated', 'authenticated'), (tu, 'qa-erp-t@example.com', 'authenticated', 'authenticated'),
    (cu, 'qa-erp-c@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA ERP Office', 'qa-erp-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA ERP Coordinator', 'qa-erp-e@example.com', 'support') returning id into v_e;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA ERP Teacher', 'qa-erp-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA ERP College', 'qa-erp-c@example.com', 'support') returning id into v_c;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA ERP Office', 8, v_o), (eu, 'staff', 'QA ERP Coordinator', 8, v_e),
    (tu, 'staff', 'QA ERP Teacher', 8, v_t), (cu, 'staff', 'QA ERP College', 11, v_c);
  select id into v_stu from public.student where school_id = 8 and status = 'active' limit 1;

  -- a teacher cannot choose the coordinator; the office can
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_erp_coordinator(v_e, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher chose the coordinator'; end if;
  ok := false; begin r := public.erp_setup_health(); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher saw setup health'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_erp_coordinator(v_e, true);
  r := public.erp_setup_health();       -- the office sees it too
  reset role;

  -- the coordinator: setup writes
  perform set_config('request.jwt.claims', json_build_object('sub', eu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.is_erp_coordinator() then raise exception 'FAIL school coordinator flag'; end if;
  if app.is_admin_scope() or app.is_office() or app.is_finance() then raise exception 'FAIL coordinator got office or finance powers'; end if;
  insert into public.class (name, level, stage) values ('QA ERP class', 99, 'senior') returning id into v_cls;
  insert into public.section (class_id, name) values (v_cls, 'Z');
  select count(*) into n from public.student where school_id = 8; if n = 0 then raise exception 'FAIL coordinator reads no students'; end if;
  update public.student set phone = phone where id = v_stu; get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL coordinator cannot edit a student record'; end if;
  update public.staff set role = 'class_teacher' where id = v_t; get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL coordinator cannot set a base role'; end if;
  perform public.set_transport_head(v_t, true);
  perform public.set_student_views(false, false);
  r := public.erp_setup_health();
  if r ->> 'sections_without_class_teacher' is null or r ->> 'students_without_parent_contact' is null or r ->> 'logins_never_used' is null then raise exception 'FAIL setup health: %', r; end if;
  if not app.access_can_view(8) then raise exception 'FAIL coordinator cannot read the access log'; end if;

  -- refused: fees, marks, medical, salaries, payments, storage, sign-in, discipline
  select count(*) into n from public.fee_payment; if n > 0 then raise exception 'FAIL coordinator reads % fee payments', n; end if;
  ok := false; begin insert into public.fee_invoice (student_id, academic_year_id, amount, due_date) values (v_stu, app.current_year_id(), 1, current_date); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator made a fee invoice'; end if;
  select count(*) into n from public.mark; if n > 0 then raise exception 'FAIL coordinator reads % marks', n; end if;
  update public.mark set marks_obtained = marks_obtained where true; get diagnostics n = row_count; if n > 0 then raise exception 'FAIL coordinator changed marks'; end if;
  select count(*) into n from public.student_condition; if n > 0 then raise exception 'FAIL coordinator reads medical conditions'; end if;
  select count(*) into n from public.health_visit; if n > 0 then raise exception 'FAIL coordinator reads health visits'; end if;
  select count(*) into n from public.student_profile where medical_notes is not null; if n > 0 then raise exception 'FAIL coordinator reads medical notes'; end if;
  ok := false; begin select count(*) into n from public.staff_salary; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator reached salaries'; end if;
  if app.owns_payments() or app.owns_settings() then raise exception 'FAIL coordinator owns payment or institution settings'; end if;
  ok := false; begin perform public.sign_in_settings_set(array['google'], false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator changed sign-in methods'; end if;
  select count(*) into n from public.discipline_incident; if n > 0 then raise exception 'FAIL coordinator reads discipline'; end if;
  ok := false; begin insert into public.discipline_incident (student_id, happened_on, description) values (v_stu, current_date, 'QA'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator recorded discipline'; end if;

  -- no raising one's own powers
  ok := false; begin update public.staff set role = 'office' where id = v_e; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator made themselves office'; end if;
  ok := false; begin update public.staff set role = 'management' where id = v_t; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator gave the Management role'; end if;
  ok := false; begin update public.staff set erp_coordinator = true where id = v_t; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator made someone else coordinator'; end if;
  ok := false; begin perform public.set_erp_coordinator(v_t, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL coordinator used set_erp_coordinator'; end if;
  reset role;

  -- untick: no longer the coordinator
  perform set_config('request.jwt.claims', '', true);
  update public.staff set erp_coordinator = false where id = v_e;
  perform set_config('request.jwt.claims', json_build_object('sub', eu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.is_erp_coordinator() then raise exception 'FAIL coordinator kept powers after the tick was removed'; end if;
  ok := false; begin insert into public.class (name, level, stage) values ('QA ERP class 2', 98, 'senior'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL unticked coordinator still writes classes'; end if;
  reset role;

  -- a college: a tick does nothing; the ERP Coordinator position does
  perform set_config('request.jwt.claims', '', true);
  update public.staff set erp_coordinator = true where id = v_c;
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.is_erp_coordinator() then raise exception 'FAIL a tick made a college coordinator'; end if;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  select id into v_title from public.position_title where school_id = 11 and access_type = 'erp_coordinator' limit 1;
  if v_title is null then raise exception 'FAIL Meridian has no ERP Coordinator title'; end if;
  if not exists (select 1 from public.position_title where school_id = 11 and access_type = 'transport_head') then raise exception 'FAIL Meridian lost Transport Manager'; end if;
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (11, v_c, v_title, current_date - 1);
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.is_erp_coordinator() then raise exception 'FAIL college ERP Coordinator position not recognised'; end if;
  select count(*) into n from public.programme; if n = 0 then raise exception 'FAIL college coordinator reads no programmes'; end if;
  r := public.erp_setup_health();
  reset role;

  raise notice 'ERP coordinator: OK';
end $$;
rollback;
