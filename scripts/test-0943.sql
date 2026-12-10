-- Self-test for 0943 (bridge courses may count) on Westbridge North (14, a university campus), Meridian (11) and Greenfield (8, a school). Rolled back.
--  * default (no setting): the bridge course counts in neither credits nor CGPA (audit, promotion, standing, stored CGPA);
--  * "count towards credits" alone: audit, promotion and standing credits include it, CGPA does not; never in a category;
--  * "count in CGPA" alone: audit CGPA, standing CGPA and the stored semester CGPA include it, credits do not;
--  * both on, then both off again: back to the start; removing the bridge course or making the student regular refreshes CGPA;
--  * only graduation admins change it; another campus and a school can't; the helpers are closed.
begin;
do $t$ declare ou uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); gu uuid := gen_random_uuid();
  v_o bigint; v_m bigint; v_g bigint; v_prog bigint; v_cls bigint; v_sec bigint; v_year bigint; v_next bigint; v_s1 bigint; v_batch bigint;
  c1 bigint; c2 bigint; c3 bigint; c4 bigint; b1 bigint; v_sr bigint;
  s bigint[] := '{}'; v bigint; i int; rec record; ok boolean; j jsonb;
begin
  select id into v_year from public.academic_year where school_id = 14 and is_current;
  select id into v_s1 from public.semester where academic_year_id = v_year and kind = 'odd';
  if v_s1 is null then raise exception 'SETUP no semester at 14'; end if;
  insert into public.academic_year (school_id, name, start_date, end_date, is_current)
  select 14, 'QA bridge next year', start_date + interval '1 year', end_date + interval '1 year', false from public.academic_year where id = v_year returning id into v_next;
  insert into public.programme (school_id, code, name, years, semesters, eval_scheme_id) values (14, 'QBRG', 'QA Bridge Programme', 2, 4, (select eval_scheme_id from public.programme where id = 1)) returning id into v_prog;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QBC1', 'QA B Core 1', 'core', 4) returning id into c1;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QBC2', 'QA B Core 2', 'core', 4) returning id into c2;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QBC3', 'QA B Core 3', 'core', 4) returning id into c3;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QBC4', 'QA B Core 4', 'core', 4) returning id into c4;
  insert into acad.course (school_id, code, name, kind, credits) values (14, 'QBB1', 'QA B Bridge Maths', 'core', 2) returning id into b1;
  insert into acad.programme_course (school_id, programme_id, course_id, semester_no) values (14, v_prog, c1, 1), (14, v_prog, c2, 2), (14, v_prog, c3, 3), (14, v_prog, c4, 4);
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (14, 'QA Bridge Year 2', 96, 'senior', v_prog, 2) returning id into v_cls;
  insert into public.section (school_id, class_id, name) values (14, v_cls, 'Q') returning id into v_sec;
  -- L lateral entrant (semester 3): C3, C4 at 8, bridge at 10. R regular with the same results (the bridge course is just a course for them).
  for i in 1..2 loop
    insert into public.student (school_id, admission_no, full_name, status) values (14, 'QB-' || i, 'QA Bridge ' || chr(64 + i), 'active') returning id into v;
    insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v, v_year, v_sec, i, 'active');
    s := s || v;
  end loop;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, counts, kind, published_at)
  select 14, v_s1, s[x.k], x.c, 1, x.cr, x.g, x.p, true, true, 'regular', now() from (values
    (1, c3, 4, 'A', 8), (1, c4, 4, 'A', 8), (1, b1, 2, 'O', 10),
    (2, c3, 4, 'A', 8), (2, c4, 4, 'A', 8), (2, b1, 2, 'O', 10)) x(k, c, cr, g, p);
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, sgpa, cgpa, backlogs)
  values (14, v_s1, s[1], 3, 10, 10, 8.4, null, 0) returning id into v_sr;

  insert into auth.users (id, email, aud, role) values (ou, 'qa-brg-o@example.com', 'authenticated', 'authenticated'), (mu, 'qa-brg-m@example.com', 'authenticated', 'authenticated'),
    (gu, 'qa-brg-g@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (14, 'QA Brg Office', 'qa-brg-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA Brg Meridian', 'qa-brg-m@example.com', 'office') returning id into v_m;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA Brg School', 'qa-brg-g@example.com', 'office') returning id into v_g;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA Brg Office', 14, v_o), (mu, 'staff', 'QA Brg Meridian', 11, v_m), (gu, 'staff', 'QA Brg School', 8, v_g);

  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  insert into acad.graduation_rule (programme_id, degree_title, total_credits, min_cgpa, no_backlogs, core_mandatory) values (v_prog, 'QA Bridge Degree', 16, 5, true, true);
  insert into acad.graduation_rule_category (programme_id, name, match, kinds, min_credits) values (v_prog, 'Core', 'kinds', '{core}', 16), (v_prog, 'Open', 'open', '{}', 0);
  insert into acad.graduation_batch (programme_id, class_id, academic_year_id, name) values (v_prog, v_cls, v_year, 'QA bridge batch') returning id into v_batch;
  perform public.save_promotion_rule(v_prog, 2, null, null, null);
  j := public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'QB-1', 'kind', 'lateral', 'entry_semester', 3)));
  if (j ->> 'saved')::int <> 1 then raise exception 'FAIL 0943 A0: %', j; end if;
  -- R's standing before b1 is a bridge course: the bridge course is an ordinary course for them
  select * into rec from public.student_standing(s[2]);
  if rec.credits_earned <> 10 or rec.cgpa <> 8.4 then raise exception 'FAIL 0943 A1: regular before % %', rec.credits_earned, rec.cgpa; end if;
  -- L before: b1 is not yet a bridge course, so it counts like any course
  reset role; perform public.refresh_cgpa(array[s[1]]); set local role authenticated;
  if (select cgpa from exam.semester_result where id = v_sr) <> 8.4 then raise exception 'FAIL 0943 A2: stored CGPA before %', (select cgpa from exam.semester_result where id = v_sr); end if;

  -- 1. default: bridge course, no setting: counts in nothing (setting the bridge course refreshes the stored CGPA)
  perform public.set_bridge_course(v_prog, b1, true);
  if exists (select 1 from acad.bridge_setting where programme_id = v_prog) then raise exception 'FAIL 0943 B0: a setting row appeared'; end if;
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if not rec.eligible or rec.credits_earned <> 16 or rec.cgpa <> 8 then raise exception 'FAIL 0943 B1: % % %', rec.reasons, rec.credits_earned, rec.cgpa; end if;
  select * into rec from public.student_standing(s[1]);
  if rec.credits_earned <> 8 or rec.cgpa <> 8 then raise exception 'FAIL 0943 B2: standing % %', rec.credits_earned, rec.cgpa; end if;
  if (select cgpa from exam.semester_result where id = v_sr) <> 8 then raise exception 'FAIL 0943 B3: stored CGPA %', (select cgpa from exam.semester_result where id = v_sr); end if;
  reset role; select * into rec from app.promotion_standing(array[s[1]], v_year); set local role authenticated;
  if rec.credits <> 16 then raise exception 'FAIL 0943 B4: promotion credits %', rec.credits; end if;
  -- the regular student is untouched by the bridge setting
  select * into rec from public.student_standing(s[2]);
  if rec.credits_earned <> 10 or rec.cgpa <> 8.4 then raise exception 'FAIL 0943 B5: regular % %', rec.credits_earned, rec.cgpa; end if;

  -- 2. credits yes, CGPA no
  perform public.save_bridge_setting(v_prog, true, false);
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if not rec.eligible or rec.credits_earned <> 18 or rec.cgpa <> 8 then raise exception 'FAIL 0943 C1: % % %', rec.reasons, rec.credits_earned, rec.cgpa; end if;
  if exists (select 1 from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Open' and (c ->> 'earned')::numeric <> 0)
     or not exists (select 1 from jsonb_array_elements(rec.categories) c where c ->> 'name' = 'Core' and (c ->> 'earned')::numeric = 16) then
    raise exception 'FAIL 0943 C2: bridge in a category %', rec.categories; end if;
  select * into rec from public.student_standing(s[1]);
  if rec.credits_earned <> 10 or rec.cgpa <> 8 then raise exception 'FAIL 0943 C3: standing % %', rec.credits_earned, rec.cgpa; end if;
  if (select cgpa from exam.semester_result where id = v_sr) <> 8 then raise exception 'FAIL 0943 C4: stored CGPA'; end if;
  reset role; select * into rec from app.promotion_standing(array[s[1]], v_year); set local role authenticated;
  if rec.credits <> 18 then raise exception 'FAIL 0943 C5: promotion credits %', rec.credits; end if;

  -- 3. credits no, CGPA yes: (8*8 + 2*10) / 10 = 8.4
  perform public.save_bridge_setting(v_prog, false, true);
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if not rec.eligible or rec.credits_earned <> 16 or rec.cgpa <> 8.4 then raise exception 'FAIL 0943 D1: % % %', rec.reasons, rec.credits_earned, rec.cgpa; end if;
  select * into rec from public.student_standing(s[1]);
  if rec.credits_earned <> 8 or rec.cgpa <> 8.4 then raise exception 'FAIL 0943 D2: standing % %', rec.credits_earned, rec.cgpa; end if;
  if (select cgpa from exam.semester_result where id = v_sr) <> 8.4 then raise exception 'FAIL 0943 D3: stored CGPA %', (select cgpa from exam.semester_result where id = v_sr); end if;
  reset role; select * into rec from app.promotion_standing(array[s[1]], v_year); set local role authenticated;
  if rec.credits <> 16 then raise exception 'FAIL 0943 D4: promotion credits %', rec.credits; end if;

  -- 4. both yes
  perform public.save_bridge_setting(v_prog, true, true);
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if rec.credits_earned <> 18 or rec.cgpa <> 8.4 then raise exception 'FAIL 0943 E1: % %', rec.credits_earned, rec.cgpa; end if;
  select * into rec from public.student_standing(s[1]);
  if rec.credits_earned <> 10 or rec.cgpa <> 8.4 then raise exception 'FAIL 0943 E2: standing % %', rec.credits_earned, rec.cgpa; end if;
  -- the bridge course is still compulsory: a failed bridge course is missing even when it counts
  reset role; update exam.course_result set passed = false, grade = 'F', point = 0 where student_id = s[1] and course_id = b1; set local role authenticated;
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if rec.eligible or rec.missing_courses -> 0 ->> 'code' <> 'QBB1' or rec.credits_earned <> 16 then raise exception 'FAIL 0943 E3: % % %', rec.reasons, rec.missing_courses, rec.credits_earned; end if;
  reset role; update exam.course_result set passed = true, grade = 'O', point = 10 where student_id = s[1] and course_id = b1; set local role authenticated;

  -- 5. both no again: back to the default
  perform public.save_bridge_setting(v_prog, false, false);
  select * into rec from public.degree_audit(v_batch) where student_id = s[1];
  if rec.credits_earned <> 16 or rec.cgpa <> 8 then raise exception 'FAIL 0943 F1: % %', rec.credits_earned, rec.cgpa; end if;
  if (select cgpa from exam.semester_result where id = v_sr) <> 8 then raise exception 'FAIL 0943 F2: stored CGPA'; end if;
  -- making L regular, then removing the bridge course, both refresh the stored CGPA
  perform public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'QB-1', 'kind', 'regular')));
  if (select cgpa from exam.semester_result where id = v_sr) <> 8.4 then raise exception 'FAIL 0943 F3: regular, stored CGPA %', (select cgpa from exam.semester_result where id = v_sr); end if;
  perform public.set_student_entries(jsonb_build_array(jsonb_build_object('admission_no', 'QB-1', 'kind', 'lateral', 'entry_semester', 3)));
  if (select cgpa from exam.semester_result where id = v_sr) <> 8 then raise exception 'FAIL 0943 F4: lateral again, stored CGPA'; end if;
  perform public.set_bridge_course(v_prog, b1, false);
  if (select cgpa from exam.semester_result where id = v_sr) <> 8.4 then raise exception 'FAIL 0943 F5: bridge removed, stored CGPA'; end if;
  perform public.set_bridge_course(v_prog, b1, true);
  -- no direct writes
  ok := false; begin insert into acad.bridge_setting (programme_id, school_id, in_credits) values (v_prog, 14, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0943 G1: a direct write went through'; end if;
  ok := false; begin update acad.bridge_setting set in_cgpa = true where programme_id = v_prog; get diagnostics i = row_count; ok := i = 0; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0943 G2: a direct update went through'; end if;
  reset role;

  -- another campus and a school can't
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.save_bridge_setting(v_prog, true, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0943 H1: another campus changed the setting'; end if;
  if exists (select 1 from acad.bridge_setting where programme_id = v_prog) then raise exception 'FAIL 0943 H2: another campus reads the setting'; end if;
  reset role;
  if (select in_credits or in_cgpa from acad.bridge_setting where programme_id = v_prog) then raise exception 'FAIL 0943 H3: setting changed by another campus'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', gu, 'role', 'authenticated')::text, true); set local role authenticated;
  ok := false; begin perform public.save_bridge_setting(v_prog, true, true); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL 0943 H4: a school changed the setting'; end if;
  reset role;
  if has_function_privilege('authenticated', 'app.bridge_rows(bigint[])', 'execute') or has_function_privilege('anon', 'app.bridge_rows(bigint[])', 'execute')
     or has_function_privilege('authenticated', 'app.bridge_refresh(bigint,bigint)', 'execute') or has_function_privilege('authenticated', 'app.bridge_setting_guard()', 'execute')
     or has_function_privilege('authenticated', 'public.refresh_cgpa(bigint[])', 'execute') or has_function_privilege('anon', 'public.save_bridge_setting(bigint,boolean,boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.save_bridge_setting(bigint,boolean,boolean)', 'execute') then
    raise exception 'FAIL 0943 I1: function privileges'; end if;
  raise notice 'test-0943 OK';
end $t$;
rollback;
