-- Self-test for 0260 on Greenfield (8, a school) and Meridian (11, a college). Rolled back.
--  * only office/principal tick the nurse; the nurse (a 'support' staff member) writes the record and opens the health room;
--  * the family reads its own child's record and adds a document; another family and a plain teacher read nothing;
--  * the class teacher sees only the care plan of their own class and the emergency card;
--  * the principal and management get counts only; the office records visits but reads no history;
--  * reads are written to the access log; a college gets no nurse.
begin;
do $$ declare nu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); pu uuid := gen_random_uuid(); ctu uuid := gen_random_uuid();
  tu uuid := gen_random_uuid(); gu uuid := gen_random_uuid(); g2u uuid := gen_random_uuid(); cu uuid := gen_random_uuid();
  v_n bigint; v_o bigint; v_p bigint; v_ct bigint; v_t bigint; v_g bigint; v_g2 bigint; v_c bigint; v_year bigint; v_sec bigint; v_subj bigint;
  k bigint; k2 bigint; v_cond bigint; ok boolean; n bigint; r jsonb; v_doc bigint;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select e.section_id into v_sec from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year group by e.section_id having count(*) >= 2 limit 1;
  select min(student_id) into k from public.student_enrollment where section_id = v_sec and academic_year_id = v_year;
  select min(e.student_id) into k2 from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year and e.section_id <> v_sec;
  select id into v_subj from public.subject where school_id = 8 limit 1;

  insert into auth.users (id, email, aud, role) values (nu, 'qa-md-n@example.com', 'authenticated', 'authenticated'),
    (ou, 'qa-md-o@example.com', 'authenticated', 'authenticated'), (pu, 'qa-md-p@example.com', 'authenticated', 'authenticated'),
    (ctu, 'qa-md-ct@example.com', 'authenticated', 'authenticated'), (tu, 'qa-md-t@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-md-g@example.com', 'authenticated', 'authenticated'), (g2u, 'qa-md-g2@example.com', 'authenticated', 'authenticated'),
    (cu, 'qa-md-c@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Nurse', 'qa-md-n@example.com', 'support') returning id into v_n;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office', 'qa-md-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Principal', 'qa-md-p@example.com', 'principal') returning id into v_p;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA CT', 'qa-md-ct@example.com', 'class_teacher') returning id into v_ct;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Teacher', 'qa-md-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role, medical_officer) values (11, 'QA College Nurse', 'qa-md-c@example.com', 'support', true) returning id into v_c;
  update public.teacher_allotment set is_class_teacher = false where section_id = v_sec and academic_year_id = v_year and is_class_teacher;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values (8, v_ct, v_sec, v_subj, v_year, true);
  insert into public.guardian (school_id, full_name, email) values (8, 'QA Parent', 'qa-md-g@example.com') returning id into v_g;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (v_g, k, 8);
  insert into public.guardian (school_id, full_name, email) values (8, 'QA Parent 2', 'qa-md-g2@example.com') returning id into v_g2;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (v_g2, k2, 8);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (nu, 'staff', 'QA Nurse', 8, v_n), (ou, 'staff', 'QA Office', 8, v_o),
    (pu, 'staff', 'QA Principal', 8, v_p), (ctu, 'staff', 'QA CT', 8, v_ct), (tu, 'staff', 'QA Teacher', 8, v_t), (cu, 'staff', 'QA College Nurse', 11, v_c);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gu, 'guardian', 'QA Parent', 8, v_g), (g2u, 'guardian', 'QA Parent 2', 8, v_g2);

  -- a teacher cannot tick the nurse; the office can
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.set_medical_officer(v_n, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a teacher chose the nurse'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_medical_officer(v_n, true);
  -- the office records a visit but reads no history
  insert into public.health_visit (student_id, complaint, action_taken, sent_home) values (k, 'QA headache', 'Rested', false);
  ok := false; begin r := public.medical_record(k); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office read the full record'; end if;
  select count(*) into n from public.student_condition; if n > 0 then raise exception 'FAIL office reads conditions'; end if;
  reset role;

  -- the nurse writes the record and opens the health room
  perform set_config('request.jwt.claims', json_build_object('sub', nu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.is_medical_officer() then raise exception 'FAIL nurse flag'; end if;
  if app.is_admin_scope() or app.is_office() then raise exception 'FAIL nurse got office powers'; end if;
  insert into public.student_condition (student_id, kind, name, care_plan, emergency_instruction) values (k, 'asthma', 'Asthma', 'Inhaler in bag', 'Two puffs, call the nurse') returning id into v_cond;
  insert into public.student_vaccination (student_id, vaccine, dose, given_on, next_due) values (k, 'Tdap', 'Booster', current_date - 300, current_date + 10);
  insert into public.student_checkup (student_id, checked_on, height_cm, weight_kg, vision_left, vision_right) values (k, current_date - 5, 140, 35, '6/6', '6/9');
  if (select bmi from public.student_checkup where student_id = k order by id desc limit 1) is null then raise exception 'FAIL bmi not worked out'; end if;
  insert into public.student_medical_note (student_id, kind, body, doctor) values (k, 'prescription', 'QA syrup twice a day', 'Dr QA');
  insert into public.student_sports_fitness (student_id, fit, valid_until) values (k, true, current_date + 20);
  insert into public.health_visit (student_id, complaint, sent_home) values (k, 'QA fever', true);
  r := public.health_room_today();
  if (r->>'visits_today')::int < 2 or (r->>'sent_home_today')::int < 1 or (r->>'care_plans')::int < 1 then raise exception 'FAIL health room: %', r; end if;
  r := public.medical_record(k);
  if jsonb_array_length(r->'conditions') < 1 or jsonb_array_length(r->'checkups') < 1 or r->'fitness' is null then raise exception 'FAIL record: %', r; end if;
  select count(*) into n from public.medical_find_students('a'); -- one letter finds nothing
  if n <> 0 then raise exception 'FAIL search with one letter'; end if;
  ok := false; begin insert into public.class (name, level) values ('QA class', 99); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL nurse wrote outside medical records'; end if;
  reset role;
  if not exists (select 1 from public.access_event where actor_id = nu and kind = 'view' and entity = 'medical_record') then raise exception 'FAIL record read not logged'; end if;
  if not exists (select 1 from public.access_event where actor_id = nu and kind = 'change' and entity = 'Medical condition') then raise exception 'FAIL condition change not logged'; end if;

  -- the family reads its own child, adds a document; another family reads nothing
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.medical_record(k);
  if jsonb_array_length(r->'conditions') < 1 then raise exception 'FAIL parent record: %', r; end if;
  v_doc := public.add_medical_document(k, 'QA certificate', 'schools/x/students/' || k || '/medical/a.pdf', 'application/pdf', 1000);
  if public.medical_document_key(v_doc) is null then raise exception 'FAIL parent cannot open own document'; end if;
  ok := false; begin perform public.add_medical_document(k, 'QA bad', 'schools/x/elsewhere/a.pdf', 'application/pdf', 1000); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a document outside the medical folder was accepted'; end if;
  ok := false; begin insert into public.student_condition (student_id, kind, name) values (k, 'other', 'QA parent edit'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL parent wrote a condition directly'; end if;
  r := public.emergency_card(k);
  if r->>'blood_group' is null and jsonb_array_length(r->'conditions') < 1 then raise exception 'FAIL parent emergency card: %', r; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', g2u, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin r := public.medical_record(k); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another family read the record'; end if;
  select count(*) into n from public.student_condition where student_id = k; if n > 0 then raise exception 'FAIL another family reads conditions'; end if;
  if public.medical_document_key(v_doc) is not null then raise exception 'FAIL another family opened a document'; end if;
  reset role;

  -- the class teacher: care plans of their own class and the emergency card, nothing else
  perform set_config('request.jwt.claims', json_build_object('sub', ctu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.class_care_plans() where student_id = k; if n <> 1 then raise exception 'FAIL class teacher misses the care plan'; end if;
  select count(*) into n from public.class_care_plans() where student_id = k2; if n <> 0 then raise exception 'FAIL class teacher sees another class'; end if;
  r := public.emergency_card(k);
  ok := false; begin r := public.emergency_card(k2); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL class teacher opened another class''s card'; end if;
  ok := false; begin r := public.medical_record(k); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL class teacher read the full record'; end if;
  select count(*) into n from public.student_checkup; if n > 0 then raise exception 'FAIL class teacher reads checkups'; end if;
  reset role;

  -- a plain teacher: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin r := public.emergency_card(k); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher opened the emergency card'; end if;
  select count(*) into n from public.class_care_plans(); if n > 0 then raise exception 'FAIL teacher sees care plans'; end if;
  reset role;

  -- the principal: counts only
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  r := public.medical_summary();
  if (r->>'with_conditions')::int < 1 or (r->>'has_nurse')::boolean is not true then raise exception 'FAIL summary: %', r; end if;
  ok := false; begin r := public.medical_record(k); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL principal read the full record'; end if;
  select count(*) into n from public.student_condition; if n > 0 then raise exception 'FAIL principal reads conditions'; end if;
  select count(*) into n from public.health_visit where student_id = k; if n > 0 then raise exception 'FAIL principal reads visit details'; end if;
  reset role;

  -- a college: the tick does nothing
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.is_medical_officer() then raise exception 'FAIL a college nurse got medical records'; end if;
  reset role;

  raise notice 'school medical: OK';
end $$;
rollback;
