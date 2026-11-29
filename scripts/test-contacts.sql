-- Self-test for 0266 "Who to contact" on Greenfield (8, a school) and Meridian (11, a college). Rolled back.
--  * a student sees only their own chain (their class teacher, not another class's); a parent sees their child's chain;
--  * staff see the whole chart; nobody sees another institution's people;
--  * only the person edits their own card; the office can fill anyone's; a teacher can't edit someone else's.
begin;
do $$ declare ctu uuid := gen_random_uuid(); ct2u uuid := gen_random_uuid(); su uuid := gen_random_uuid(); gu uuid := gen_random_uuid();
  ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid();
  v_ct bigint; v_ct2 bigint; v_o bigint; v_m bigint; v_g bigint; v_year bigint; v_sec bigint; v_sec2 bigint; v_subj bigint; k bigint; k2 bigint;
  n bigint; ok boolean;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select e.section_id into v_sec from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year group by e.section_id having count(*) >= 1 order by e.section_id limit 1;
  select e.section_id into v_sec2 from public.student_enrollment e where e.school_id = 8 and e.academic_year_id = v_year and e.section_id <> v_sec group by e.section_id order by e.section_id limit 1;
  select min(student_id) into k from public.student_enrollment where section_id = v_sec and academic_year_id = v_year;
  select min(student_id) into k2 from public.student_enrollment where section_id = v_sec2 and academic_year_id = v_year;
  select id into v_subj from public.subject where school_id = 8 limit 1;

  insert into auth.users (id, email, aud, role) values (ctu, 'qa-ct-a@example.com', 'authenticated', 'authenticated'),
    (ct2u, 'qa-ct-b@example.com', 'authenticated', 'authenticated'), (su, 'qa-ct-s@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-ct-g@example.com', 'authenticated', 'authenticated'), (ou, 'qa-ct-o@example.com', 'authenticated', 'authenticated'),
    (mu, 'qa-ct-m@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Class Teacher A', 'qa-ct-a@example.com', 'class_teacher') returning id into v_ct;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Class Teacher B', 'qa-ct-b@example.com', 'class_teacher') returning id into v_ct2;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Office CT', 'qa-ct-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Meridian Staff', 'qa-ct-m@example.com', 'office') returning id into v_m;
  update public.teacher_allotment set is_class_teacher = false where academic_year_id = v_year and section_id in (v_sec, v_sec2) and is_class_teacher;
  insert into public.teacher_allotment (school_id, staff_id, section_id, subject_id, academic_year_id, is_class_teacher) values
    (8, v_ct, v_sec, v_subj, v_year, true), (8, v_ct2, v_sec2, v_subj, v_year, true);
  insert into public.guardian (school_id, full_name, email) values (8, 'QA Parent CT', 'qa-ct-g@example.com') returning id into v_g;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (v_g, k, 8);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ctu, 'staff', 'QA Class Teacher A', 8, v_ct),
    (ct2u, 'staff', 'QA Class Teacher B', 8, v_ct2), (ou, 'staff', 'QA Office CT', 8, v_o), (mu, 'staff', 'QA Meridian Staff', 11, v_m);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (gu, 'guardian', 'QA Parent CT', 8, v_g);
  insert into public.profile (id, role, full_name, school_id, student_id) values (su, 'student', 'QA Student CT', 8, k2);

  -- the student (in section 2) sees class teacher B, never A
  perform set_config('request.jwt.claims', json_build_object('sub', su, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.contacts_for_me() where staff_id = v_ct2 and role = 'Class teacher') then raise exception 'FAIL student does not see own class teacher'; end if;
  if exists (select 1 from public.contacts_for_me() where staff_id = v_ct) then raise exception 'FAIL student sees another class''s teacher'; end if;
  if exists (select 1 from public.contacts_for_me() where for_student is distinct from k2) then raise exception 'FAIL student sees another child''s chain'; end if;
  if not exists (select 1 from public.contacts_for_me() where role = 'Office') then raise exception 'FAIL student does not see the office'; end if;
  if exists (select 1 from public.contacts_for_me() where staff_id = v_m) then raise exception 'FAIL student sees another institution'; end if;
  ok := false; begin perform public.save_contact_card(v_ct2, 'x@y.in', null, null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student edited a card'; end if;
  reset role;

  -- the parent (child in section 1) sees class teacher A, not B
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  if not exists (select 1 from public.contacts_for_me() where staff_id = v_ct and for_student = k) then raise exception 'FAIL parent does not see child''s class teacher'; end if;
  if exists (select 1 from public.contacts_for_me() where staff_id = v_ct2) then raise exception 'FAIL parent sees another class''s teacher'; end if;
  reset role;

  -- staff see the whole chart (both class teachers and the office), never Meridian's people
  perform set_config('request.jwt.claims', json_build_object('sub', ctu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.contacts_for_me() where staff_id in (v_ct, v_ct2, v_o);
  if n < 3 then raise exception 'FAIL staff chart incomplete (%)', n; end if;
  if exists (select 1 from public.contacts_for_me() where staff_id = v_m) then raise exception 'FAIL staff chart shows another institution'; end if;
  -- own card yes; someone else's no; no direct table reads
  perform public.save_contact_card(null, 'ct.a@school.in', '0141-2700001', 'Room 12', 'Mon–Sat 9–2');
  if (select work_email from public.my_contact_card()) <> 'ct.a@school.in' then raise exception 'FAIL own card not saved'; end if;
  ok := false; begin perform public.save_contact_card(v_ct2, 'b@school.in', null, null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL teacher edited someone else''s card'; end if;
  ok := false; begin perform count(*) from public.staff_contact_card; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL direct read of contact cards'; end if;
  ok := false; begin perform public.save_contact_card(null, 'not-an-email', null, null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL bad email accepted'; end if;
  reset role;

  -- the office fills anyone's card at its institution, but not another institution's
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_contact_card(v_ct2, 'ct.b@school.in', null, 'Room 14', null);
  ok := false; begin perform public.save_contact_card(v_m, 'm@school.in', null, null, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL office edited another institution''s card'; end if;
  if (select work_email from public.contacts_for_me() where staff_id = v_ct2 and role = 'Class teacher' limit 1) <> 'ct.b@school.in' then raise exception 'FAIL card not shown on chart'; end if;
  reset role;

  -- a college (Meridian) staff member sees Meridian's chart, not Greenfield's
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  if exists (select 1 from public.contacts_for_me() where staff_id in (v_ct, v_ct2, v_o)) then raise exception 'FAIL college sees the school'; end if;
  reset role;
  raise notice 'contacts: all checks passed';
end $$;
rollback;
