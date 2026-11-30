-- Self-test for 0270 on Meridian (11, a college) and Greenfield (8, a school). Rolled back.
--  * the IQAC Coordinator writes POs, COs, the mapping and test tags; attainment comes from marks;
--  * a Registrar gets accreditation only when the head ticks it (and the menu type follows);
--  * a teacher writes COs and tags only for a course they teach; another teacher is refused;
--  * a plain teacher cannot see programme attainment or the summary; schools never get accreditation.
begin;
do $$ declare iu uuid := gen_random_uuid(); ru uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); xu uuid := gen_random_uuid(); hu uuid := gen_random_uuid(); su uuid := gen_random_uuid();
  v_i bigint; v_r bigint; v_t bigint; v_x bigint; v_h bigint; v_s bigint; v_course bigint; v_other bigint; v_prog bigint; v_subj bigint; v_sec bigint; v_aid bigint;
  v_po bigint; v_co bigint; v_co2 bigint; ok boolean; n bigint; r jsonb; rec record; v_year bigint;
begin
  select id into v_year from public.academic_year where school_id = 11 and is_current;
  -- a course of a programme with marked tests this year
  select sb.course_id, pc.programme_id, sb.id, a.section_id, a.id into v_course, v_prog, v_subj, v_sec, v_aid
  from public.assessment a join public.subject sb on sb.id = a.subject_id join public.programme_course pc on pc.course_id = sb.course_id
  where a.school_id = 11 and a.academic_year_id = v_year and a.max_marks > 0 and exists (select 1 from public.mark m where m.assessment_id = a.id)
  order by a.id limit 1;
  if v_course is null then raise exception 'SETUP no marked course at Meridian'; end if;
  select c.id into v_other from public.course c where c.school_id = 11 and c.id <> v_course limit 1;

  insert into auth.users (id, email, aud, role) values (iu, 'qa-acc-i@example.com', 'authenticated', 'authenticated'), (ru, 'qa-acc-r@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-acc-t@example.com', 'authenticated', 'authenticated'), (xu, 'qa-acc-x@example.com', 'authenticated', 'authenticated'),
    (hu, 'qa-acc-h@example.com', 'authenticated', 'authenticated'), (su, 'qa-acc-s@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA IQAC', 'qa-acc-i@example.com', 'support') returning id into v_i;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Registrar', 'qa-acc-r@example.com', 'support') returning id into v_r;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Teacher', 'qa-acc-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Other Teacher', 'qa-acc-x@example.com', 'subject_teacher') returning id into v_x;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Head', 'qa-acc-h@example.com', 'principal') returning id into v_h;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA School Principal', 'qa-acc-s@example.com', 'principal') returning id into v_s;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (iu, 'staff', 'QA IQAC', 11, v_i), (ru, 'staff', 'QA Registrar', 11, v_r),
    (tu, 'staff', 'QA Teacher', 11, v_t), (xu, 'staff', 'QA Other Teacher', 11, v_x), (hu, 'staff', 'QA Head', 11, v_h), (su, 'staff', 'QA School Principal', 8, v_s);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select 11, v_i, t.id, current_date - 1 from public.position_title t where t.school_id = 11 and t.name = 'IQAC Coordinator';
  if not found then raise exception 'FAIL Meridian has no IQAC Coordinator title'; end if;
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select 11, v_r, t.id, current_date - 1 from public.position_title t where t.school_id = 11 and t.access_type = 'registrar' and t.scope_level = 'campus' order by t.sort limit 1;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id) values (11, v_t, v_sec, v_subj, v_year);

  -- the IQAC: POs, COs, mapping, tags, attainment
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.does_accreditation() then raise exception 'FAIL IQAC cannot do accreditation'; end if;
  if not ('accreditation' = any(public.my_access_types())) then raise exception 'FAIL IQAC type missing'; end if;
  insert into public.programme_outcome (programme_id, kind, code, statement) values (v_prog, 'po', 'QPO1', 'Apply knowledge of engineering fundamentals') returning id into v_po;
  insert into public.course_outcome (course_id, code, statement, bloom) values (v_course, 'QCO1', 'Explain the core ideas of the course', 'understand') returning id into v_co;
  insert into public.co_po_map (co_id, po_id, level) values (v_co, v_po, 3);
  insert into public.assessment_co (assessment_id, co_id) values (v_aid, v_co);
  select * into rec from public.course_co_attainment(v_course) where co_id = v_co;
  if rec.tests <> 1 or rec.students = 0 or rec.level is null then raise exception 'FAIL CO attainment not computed: %', row_to_json(rec); end if;
  select * into rec from public.programme_po_attainment(v_prog) where po_id = v_po;
  if rec.mapped_cos <> 1 or rec.measured_cos <> 1 or rec.attainment is null then raise exception 'FAIL PO attainment: %', row_to_json(rec); end if;
  r := public.accreditation_summary();
  if r is null or (r ->> 'can_edit')::boolean is not true or (r ->> 'courses_tagged')::int < 1 then raise exception 'FAIL summary: %', left(r::text, 300); end if;
  -- a CO of one course cannot be mapped to a PO of a programme it isn't in, nor tag another course's test
  ok := false; begin
    insert into public.course_outcome (course_id, code, statement) values (v_other, 'QCOX', 'Another course outcome') returning id into v_co2;
    insert into public.assessment_co (assessment_id, co_id) values (v_aid, v_co2);
  exception when others then ok := true; end;
  if not ok then raise exception 'FAIL tagged a test with another course''s CO'; end if;
  -- the IQAC can't move the work to the Registrar
  ok := false; begin perform public.set_accreditation_settings(true, 60); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL IQAC moved accreditation to the Registrar'; end if;
  perform public.set_accreditation_settings(false, 65);
  reset role;

  -- the teacher of the course: COs and tags yes; programme attainment no
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.does_accreditation() then raise exception 'FAIL teacher does accreditation'; end if;
  insert into public.course_outcome (course_id, code, statement) values (v_course, 'QCO2', 'Solve standard problems') returning id into v_co2;
  insert into public.assessment_co (assessment_id, co_id) values (v_aid, v_co2);
  select count(*) into n from public.course_co_attainment(v_course); if n < 2 then raise exception 'FAIL teacher sees % COs', n; end if;
  ok := false; begin perform * from public.programme_po_attainment(v_prog); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher saw programme attainment'; end if;
  if public.accreditation_summary() is not null then raise exception 'FAIL teacher saw the summary'; end if;
  ok := false; begin insert into public.programme_outcome (programme_id, code, statement) values (v_prog, 'QPOT', 'Teacher writing a PO'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher wrote a programme outcome'; end if;
  reset role;

  -- another teacher: refused on this course
  perform set_config('request.jwt.claims', json_build_object('sub', xu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin insert into public.course_outcome (course_id, code, statement) values (v_course, 'QCO3', 'Not my course'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher wrote a CO'; end if;
  ok := false; begin insert into public.assessment_co (assessment_id, co_id) values (v_aid, v_co); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher tagged a test'; end if;
  ok := false; begin perform * from public.course_co_attainment(v_course); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another teacher saw CO attainment'; end if;
  reset role;

  -- the Registrar: nothing until the head ticks it
  perform set_config('request.jwt.claims', json_build_object('sub', ru, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.does_accreditation() or 'accreditation' = any(public.my_access_types()) then raise exception 'FAIL registrar does accreditation untick'; end if;
  reset role;
  -- since 0272 the ERP coordinator flips this switch; with none (the case tested here) the head does
  update public.staff_position sp set ends_on = current_date - 1 from public.position_title t
   where t.id = sp.title_id and sp.school_id = 11 and t.access_type = 'erp_coordinator' and (sp.ends_on is null or sp.ends_on >= current_date);
  perform set_config('request.jwt.claims', json_build_object('sub', hu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.does_accreditation() then raise exception 'FAIL head cannot do accreditation'; end if;
  perform public.set_accreditation_settings(true, 60);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ru, 'role', 'authenticated')::text, true); set local role authenticated;
  if not app.does_accreditation() then raise exception 'FAIL registrar ticked but no accreditation'; end if;
  if not ('accreditation' = any(public.my_access_types())) then raise exception 'FAIL registrar menu type missing'; end if;
  update public.course_outcome set statement = statement where id = v_co; get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL ticked registrar cannot edit a CO'; end if;
  reset role;

  -- a school: never
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if app.does_accreditation() or app.reads_accreditation() then raise exception 'FAIL a school principal does accreditation'; end if;
  if public.accreditation_summary() is not null then raise exception 'FAIL a school saw the summary'; end if;
  ok := false; begin perform public.set_accreditation_settings(false, 60); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a school changed accreditation settings'; end if;
  reset role;
  raise notice 'test-0270 OK';
end $$;
rollback;
