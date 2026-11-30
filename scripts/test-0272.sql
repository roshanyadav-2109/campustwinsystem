-- Self-test for 0272 on Meridian (11, a college with an ERP coordinator) and SNM (1, a school). Rolled back.
--  * the ERP coordinator gives, hands over and ends every position except Head and Founder/Management;
--    never their own, never the ERP coordinator title, never Head/governing titles;
--  * with a coordinator, the office and the head no longer give ordinary positions; the head still gives Head;
--  * with no coordinator, the office/head rules are as before (fallback);
--  * titles: the coordinator adds ordinary titles, not Head/governing ones, and can't change a title they hold;
--  * the Registrar-accreditation switch is the coordinator's;
--  * schools: allotments and the transport/nurse ticks go through the coordinator; fallback office.
begin;
do $$ declare eu uuid := gen_random_uuid(); pu uuid := gen_random_uuid(); v_p bigint; ou uuid := gen_random_uuid(); hu uuid := gen_random_uuid(); su uuid := gen_random_uuid(); fu uuid := gen_random_uuid();
  v_e bigint; v_o bigint; v_h bigint; v_t1 bigint; v_t2 bigint; v_se bigint; v_so bigint; v_st bigint; v_pos bigint; v_pos2 bigint; v_title bigint;
  v_erp_title bigint; v_sec bigint; v_subj bigint; v_year bigint; ok boolean; r jsonb; v_msg text;
begin
  insert into auth.users (id, email, aud, role) values (eu, 'qa-ec-e@example.com', 'authenticated', 'authenticated'), (ou, 'qa-ec-o@example.com', 'authenticated', 'authenticated'),
    (hu, 'qa-ec-h@example.com', 'authenticated', 'authenticated'), (su, 'qa-ec-s@example.com', 'authenticated', 'authenticated'), (fu, 'qa-ec-f@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA ERP', 'qa-ec-e@example.com', 'support') returning id into v_e;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Office', 'qa-ec-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Head', 'qa-ec-h@example.com', 'principal') returning id into v_h;
  insert into public.staff (school_id, full_name, role) values (11, 'QA Target One', 'subject_teacher') returning id into v_t1;
  insert into public.staff (school_id, full_name, role) values (11, 'QA Target Two', 'subject_teacher') returning id into v_t2;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (eu, 'staff', 'QA ERP', 11, v_e), (ou, 'staff', 'QA Office', 11, v_o), (hu, 'staff', 'QA Head', 11, v_h);
  select id into v_erp_title from public.position_title where school_id = 11 and access_type = 'erp_coordinator' and scope_level = 'campus' limit 1;
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (11, v_e, v_erp_title, current_date - 1);

  -- ---- the ERP coordinator --------------------------------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', eu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.is_erp_coordinator() or not app.has_erp_coordinator() then raise exception 'FAIL ERP not recognised'; end if;
  v_pos := public.assign_position(v_t1, 190, null, null, null, current_date, null, false);       -- Office Superintendent (registrar)
  v_pos2 := public.assign_position(v_t1, 188, null, null, null, current_date, null, false);      -- Vice Principal (deputy_head)
  perform public.assign_position(v_t2, 212, null, null, null, current_date, null, false);        -- Librarian
  perform public.transfer_position(v_pos, v_t2, current_date, false);                            -- same-day hand-over
  perform public.end_position(v_pos2, null);
  ok := false; begin perform public.assign_position(v_t1, 187, null, null, null, current_date, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP gave the Head position'; end if;
  ok := false; begin perform public.assign_position(v_t1, 247, null, null, null, current_date, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP gave a governing position'; end if;
  ok := false; begin perform public.assign_position(v_t1, v_erp_title, null, null, null, current_date, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP chose an ERP coordinator'; end if;
  ok := false; begin perform public.assign_position(v_e, 212, null, null, null, current_date, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP gave themselves a position'; end if;
  ok := false; begin perform public.transfer_position(v_pos, v_e, current_date, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP took over a position'; end if;
  -- titles
  insert into public.position_title (name, access_type, scope_level) values ('QA Placement Officer', 'office_staff', 'campus') returning id into v_title;
  insert into public.position_title (name, access_type, scope_level) values ('QA Deputy Registrar', 'registrar', 'campus');
  ok := false; begin insert into public.position_title (name, access_type, scope_level) values ('QA Founder', 'governing', 'campus'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP made a governing title'; end if;
  ok := false; begin update public.position_title set access_type = 'head' where id = v_title; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP turned a title into Head'; end if;
  ok := false; begin update public.position_title set access_type = 'registrar' where id = v_erp_title; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL ERP changed their own title'; end if;
  -- accreditation switch and storage
  perform public.set_registrar_accreditation(true);
  if not app.owns_storage() or not (public.my_file_roles() ->> 'storage')::boolean then raise exception 'FAIL ERP does not own storage'; end if;
  r := public.my_setup_roles();
  if not (r ->> 'positions')::boolean or (r ->> 'head_titles')::boolean or (r ->> 'erp_title')::boolean or not (r ->> 'registrar_switch')::boolean then raise exception 'FAIL ERP roles %', r; end if;
  reset role;

  -- ---- the office and the head, with a coordinator ---------------------------------------
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.assign_position(v_t1, 209, null, null, null, current_date, null, false); exception when others then ok := true; get stacked diagnostics v_msg = message_text; end;
  if not ok or v_msg not like 'Your ERP coordinator%' then raise exception 'FAIL office gave a position with a coordinator (%)', v_msg; end if;
  update public.position_title set name = name where id = v_title;   -- RLS: no rows for the office now
  if found then raise exception 'FAIL office changed a title with a coordinator'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.assign_position(v_t1, 188, null, null, null, current_date, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL head gave Vice Principal with a coordinator'; end if;
  if not app.may_allot_position('head') or not app.may_allot_position('erp_coordinator') then raise exception 'FAIL head lost Head / ERP coordinator'; end if;
  ok := false; begin perform public.set_registrar_accreditation(false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL head flipped the Registrar switch with a coordinator'; end if;
  if app.owns_storage() then raise exception 'FAIL head owns storage with a coordinator'; end if;
  reset role;

  -- ---- fallback: no coordinator --------------------------------------------------------------
  update public.staff_position sp set ends_on = current_date - 1 from public.position_title t
   where t.id = sp.title_id and sp.school_id = 11 and t.access_type = 'erp_coordinator' and (sp.ends_on is null or sp.ends_on >= current_date);
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.has_erp_coordinator() then raise exception 'FAIL coordinator still seen'; end if;
  if app.owns_storage() is distinct from (not app.has_management()) then raise exception 'FAIL storage fallback changed'; end if;
  perform public.assign_position(v_t1, 209, null, null, null, current_date, null, false);       -- office: Office Assistant, as before
  ok := false; begin perform public.assign_position(v_t1, 190, null, null, null, current_date + 1, null, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office gave a senior position without the head'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.assign_position(v_t2, 188, null, null, null, current_date, null, false);       -- head: Vice Principal, as before
  perform public.set_registrar_accreditation(false);
  reset role;

  -- ---- payments: the finance person (Meridian has an Accounts Officer) ---------------------
  insert into auth.users (id, email, aud, role) values (pu, 'qa-ec-p@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Finance', 'qa-ec-p@example.com', 'support') returning id into v_p;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (pu, 'staff', 'QA Finance', 11, v_p);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (11, v_p, 191, current_date - 1);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on) values (11, v_e, v_erp_title, current_date);  -- the coordinator back
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.owns_payments() or not (public.my_owner_settings() ->> 'payments')::boolean then raise exception 'FAIL finance head does not own payments'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.owns_payments() then raise exception 'FAIL office owns payments with a finance head'; end if;
  ok := false; begin perform public.save_payment_profile('{}'::jsonb); exception when others then ok := true; get stacked diagnostics v_msg = message_text; end;
  if not ok or v_msg not like 'Your finance head%' then raise exception 'FAIL office saved payment profile (%)', v_msg; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.owns_payments() then raise exception 'FAIL head owns payments'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', eu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.owns_payments() then raise exception 'FAIL ERP owns payments'; end if;
  reset role;
  update public.staff_position sp set ends_on = current_date - 1 from public.position_title t
   where t.id = sp.title_id and sp.school_id = 11 and t.access_type = 'finance_head' and (sp.ends_on is null or sp.ends_on >= current_date);
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.owns_payments() then raise exception 'FAIL office lost payments with no finance head'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', eu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.owns_payments() then raise exception 'FAIL ERP owns payments with no finance head'; end if;
  reset role;

  -- ---- a school: allotments and ticks ----------------------------------------------------------
  perform set_config('request.jwt.claims', '', true);
  insert into public.staff (school_id, full_name, email, role, erp_coordinator) values (1, 'QA School ERP', 'qa-ec-s@example.com', 'support', true) returning id into v_se;
  insert into public.staff (school_id, full_name, email, role) values (1, 'QA School Office', 'qa-ec-f@example.com', 'office') returning id into v_so;
  insert into public.staff (school_id, full_name, role) values (1, 'QA School Teacher', 'subject_teacher') returning id into v_st;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (su, 'staff', 'QA School ERP', 1, v_se), (fu, 'staff', 'QA School Office', 1, v_so);
  select id into v_year from public.academic_year where school_id = 1 and is_current;
  select s.id into v_sec from public.section s join public.class c on c.id = s.class_id where c.school_id = 1 limit 1;
  select id into v_subj from public.subject where school_id = 1 limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_transport_head(v_st, true);
  perform public.set_medical_officer(v_st, true);
  ok := false; begin perform public.set_transport_head(v_se, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL school ERP ticked themselves'; end if;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (1, v_st, v_sec, v_subj, v_year);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', fu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_transport_head(v_st, false); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL school office ticked with a coordinator'; end if;
  ok := false; begin insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (1, v_st, v_sec, null, v_year, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL school office allotted with a coordinator'; end if;
  if (select count(*) from public.teacher_allotment where staff_id = v_st) = 0 then raise exception 'FAIL office lost read of allotments'; end if;
  reset role;
  update public.staff set erp_coordinator = false where school_id = 1 and erp_coordinator;
  perform set_config('request.jwt.claims', json_build_object('sub', fu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_transport_head(v_st, false);                                                 -- fallback: office, as before
  reset role;
  raise notice 'PASS 0272';
end $$;
rollback;
