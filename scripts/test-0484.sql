-- Self-test for 0484 (student e-portfolio) on Greenfield (8, a school), Westbridge North (14) and Meridian (11). Rolled back.
--  * only the student writes; files must sit in the student's own portfolio folder; links must be web addresses;
--  * another student sees nothing; a school parent reads everything but writes nothing; a college parent reads nothing;
--  * staff who see the student read non-private items and verify them; private items and other staff: no;
--  * editing a verified item removes the verification; changing only who sees it keeps it;
--  * share links show only "shared" items, without signing in, until they expire or are withdrawn;
--  * another campus sees nothing.
begin;
do $$ declare au uuid := gen_random_uuid(); bu uuid := gen_random_uuid(); pu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); tu uuid := gen_random_uuid();
  mu uuid := gen_random_uuid(); cu uuid := gen_random_uuid(); cpu uuid := gen_random_uuid();
  v_a bigint; v_b bigint; v_g bigint; v_o bigint; v_t bigint; v_m bigint; v_c bigint; v_cg bigint; v_year bigint; v_sec bigint; v_cyear bigint; v_csec bigint;
  i_inst bigint; i_priv bigint; i_shared bigint; v_tok text; v_pre text; n int; ok boolean; j jsonb; v_share bigint;
begin
  select id into v_year from public.academic_year where school_id = 8 and is_current;
  select min(id) into v_sec from public.section where school_id = 8;
  insert into public.student (school_id, admission_no, full_name, status) values (8, 'QPF-A', 'QA Portfolio A', 'active') returning id into v_a;
  insert into public.student (school_id, admission_no, full_name, status) values (8, 'QPF-B', 'QA Portfolio B', 'active') returning id into v_b;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (8, v_a, v_year, v_sec, 98, 'active'), (8, v_b, v_year, v_sec, 99, 'active');
  insert into public.guardian (school_id, full_name, relation) values (8, 'QA Parent A', 'father') returning id into v_g;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (8, v_g, v_a, true);
  -- a college student with a parent
  select id into v_cyear from public.academic_year where school_id = 14 and is_current;
  select min(id) into v_csec from public.section where school_id = 14;
  insert into public.student (school_id, admission_no, full_name, status) values (14, 'QPF-C', 'QA Portfolio College', 'active') returning id into v_c;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no, status) values (14, v_c, v_cyear, v_csec, 99, 'active');
  insert into public.guardian (school_id, full_name, relation) values (14, 'QA College Parent', 'mother') returning id into v_cg;
  insert into public.guardian_student (school_id, guardian_id, student_id, is_primary) values (14, v_cg, v_c, true);

  insert into auth.users (id, email, aud, role) values (au, 'qa-pf-a@example.com', 'authenticated', 'authenticated'), (bu, 'qa-pf-b@example.com', 'authenticated', 'authenticated'),
    (pu, 'qa-pf-p@example.com', 'authenticated', 'authenticated'), (ou, 'qa-pf-o@example.com', 'authenticated', 'authenticated'), (tu, 'qa-pf-t@example.com', 'authenticated', 'authenticated'),
    (mu, 'qa-pf-m@example.com', 'authenticated', 'authenticated'), (cu, 'qa-pf-c@example.com', 'authenticated', 'authenticated'), (cpu, 'qa-pf-cp@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA PF Office', 'qa-pf-o@example.com', 'office') returning id into v_o;
  insert into public.staff (school_id, full_name, email, role) values (8, 'QA PF Teacher', 'qa-pf-t@example.com', 'subject_teacher') returning id into v_t;
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA PF Meridian', 'qa-pf-m@example.com', 'office') returning id into v_m;
  insert into public.profile (id, role, full_name, school_id, student_id) values (au, 'student', 'QA Portfolio A', 8, v_a), (bu, 'student', 'QA Portfolio B', 8, v_b), (cu, 'student', 'QA Portfolio College', 14, v_c);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (pu, 'guardian', 'QA Parent A', 8, v_g), (cpu, 'guardian', 'QA College Parent', 14, v_cg);
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ou, 'staff', 'QA PF Office', 8, v_o), (tu, 'staff', 'QA PF Teacher', 8, v_t), (mu, 'staff', 'QA PF Meridian', 11, v_m);
  v_pre := public.tenant_prefix(8) || '/students/' || v_a || '/portfolio/';

  -- student A builds the portfolio
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  if public.portfolio_upload_ok(v_a) is distinct from 8::bigint then raise exception 'FAIL student may not upload'; end if;
  if public.portfolio_upload_ok(v_b) is not null then raise exception 'FAIL upload allowed for another student'; end if;
  i_inst := public.save_portfolio_item(null, v_a, 'project', 'Science fair robot', 'Greenfield', current_date - 60, current_date - 30, 'Line follower', 'https://example.org/robot', null, null, 'institution');
  i_priv := public.save_portfolio_item(null, v_a, 'achievement', 'Private note', null, null, null, null, null, null, null, 'private');
  i_shared := public.save_portfolio_item(null, v_a, 'certificate', 'Olympiad certificate', 'Olympiad board', current_date - 20, null, null, null, v_pre || 'abc.pdf', 'olympiad.pdf', 'shared');
  ok := false; begin perform public.save_portfolio_item(null, v_a, 'certificate', 'Bad file', null, null, null, null, null, public.tenant_prefix(8) || '/students/' || v_b || '/portfolio/x.pdf', 'x.pdf', 'shared'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a file outside the student''s folder was accepted'; end if;
  ok := false; begin perform public.save_portfolio_item(null, v_a, 'project', 'Bad link', null, null, null, null, 'javascript:alert(1)', null, null, 'institution'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a non-web link was accepted'; end if;
  ok := false; begin perform public.verify_portfolio_item(i_inst, true, 'self'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a student verified their own item'; end if;
  if public.portfolio_file_key(i_shared) is null then raise exception 'FAIL student cannot open own file'; end if;
  v_tok := public.create_portfolio_share(v_a, 1, 'For the scholarship');
  select count(*) into n from public.portfolio_share; if n <> 1 then raise exception 'FAIL share list'; end if;
  reset role;

  -- student B: nothing of A's
  perform set_config('request.jwt.claims', json_build_object('sub', bu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item where student_id = v_a; if n <> 0 then raise exception 'FAIL another student sees % items', n; end if;
  select count(*) into n from public.portfolio_share where student_id = v_a; if n <> 0 then raise exception 'FAIL another student sees the share link'; end if;
  if public.portfolio_file_key(i_shared) is not null then raise exception 'FAIL another student opened a file'; end if;
  ok := false; begin perform public.save_portfolio_item(i_inst, v_a, 'project', 'Hacked', null, null, null, null, null, null, null, 'institution'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another student edited the item'; end if;
  ok := false; begin perform public.delete_portfolio_item(i_inst); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another student deleted the item'; end if;
  ok := false; begin perform public.verify_portfolio_item(i_inst, true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another student verified'; end if;
  reset role;

  -- the school parent reads everything, writes nothing
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item where student_id = v_a; if n <> 3 then raise exception 'FAIL school parent sees % items, expected 3', n; end if;
  ok := false; begin perform public.save_portfolio_item(null, v_a, 'skill', 'Parent wrote', null, null, null, null, null, null, null, 'private'); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a parent wrote to the portfolio'; end if;
  ok := false; begin perform public.create_portfolio_share(v_a, 5); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a parent made a share link'; end if;
  ok := false; begin perform public.verify_portfolio_item(i_inst, true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a parent verified'; end if;
  reset role;

  -- the office verifies; private stays hidden
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item where student_id = v_a; if n <> 2 then raise exception 'FAIL office sees % items, expected 2', n; end if;
  select count(*) into n from public.portfolio_to_verify() where student_id = v_a; if n <> 2 then raise exception 'FAIL verify list has %', n; end if;
  perform public.verify_portfolio_item(i_inst, true, 'Seen at the fair');
  perform public.verify_portfolio_item(i_shared, true, null);
  ok := false; begin perform public.verify_portfolio_item(i_priv, true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL verified a private item'; end if;
  if public.portfolio_file_key(i_shared) is null then raise exception 'FAIL office cannot open a non-private file'; end if;
  reset role;

  -- a teacher who doesn't teach the student: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item where student_id = v_a; if n <> 0 then raise exception 'FAIL an unrelated teacher sees % items', n; end if;
  ok := false; begin perform public.verify_portfolio_item(i_inst, false, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL an unrelated teacher changed a verification'; end if;
  reset role;

  -- the student edits: changed content loses the verification, a visibility change keeps it
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.set_portfolio_visibility(array[i_shared], 'shared');
  perform public.save_portfolio_item(i_shared, v_a, 'certificate', 'Olympiad certificate', 'Olympiad board', current_date - 20, null, null, null, v_pre || 'abc.pdf', 'olympiad.pdf', 'shared');
  if (select verified_at from public.portfolio_item where id = i_shared) is null then raise exception 'FAIL an unchanged save removed the verification'; end if;
  perform public.save_portfolio_item(i_inst, v_a, 'project', 'Science fair robot (gold)', 'Greenfield', current_date - 60, current_date - 30, 'Line follower', 'https://example.org/robot', null, null, 'institution');
  if (select verified_at from public.portfolio_item where id = i_inst) is not null then raise exception 'FAIL an edited item stayed verified'; end if;
  perform public.save_portfolio_item(i_shared, v_a, 'certificate', 'Olympiad certificate', 'Olympiad board', current_date - 20, null, null, null, v_pre || 'def.pdf', 'olympiad2.pdf', 'shared');
  if (select verified_at from public.portfolio_item where id = i_shared) is not null then raise exception 'FAIL a new file stayed verified'; end if;
  reset role;

  -- the share link, without signing in
  set local role anon;
  j := public.portfolio_by_token(v_tok);
  if j is null or jsonb_array_length(j -> 'items') <> 1 or j -> 'items' -> 0 ->> 'title' <> 'Olympiad certificate' then raise exception 'FAIL shared view: %', j; end if;
  if public.portfolio_shared_file_key(v_tok, i_shared) is null then raise exception 'FAIL shared file'; end if;
  if public.portfolio_shared_file_key(v_tok, i_inst) is not null then raise exception 'FAIL a non-shared file through the link'; end if;
  if public.portfolio_by_token(repeat('0', 48)) is not null then raise exception 'FAIL a made-up token worked'; end if;
  ok := false; begin perform count(*) from public.portfolio_item; exception when others then ok := true; end;
  if not ok then raise exception 'FAIL anon reads the portfolio table'; end if;
  reset role;
  update public.portfolio_share set expires_at = now() - interval '1 minute' where token = v_tok;
  set local role anon;
  if public.portfolio_by_token(v_tok) is not null then raise exception 'FAIL an expired link still works'; end if;
  if public.portfolio_shared_file_key(v_tok, i_shared) is not null then raise exception 'FAIL an expired link still opens files'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', au, 'role', 'authenticated')::text, true); set local role authenticated;
  v_tok := public.create_portfolio_share(v_a, 30);
  select id into v_share from public.portfolio_share where token = v_tok;
  perform public.revoke_portfolio_share(v_share);
  ok := false; begin perform public.create_portfolio_share(v_a, 365); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL a link for a year'; end if;
  reset role;
  set local role anon;
  if public.portfolio_by_token(v_tok) is not null then raise exception 'FAIL a withdrawn link still works'; end if;
  reset role;

  -- a college: the student writes; the parent reads nothing
  perform set_config('request.jwt.claims', json_build_object('sub', cu, 'role', 'authenticated')::text, true); set local role authenticated;
  perform public.save_portfolio_item(null, v_c, 'internship', 'Summer internship', 'QA Labs', current_date - 90, current_date - 30, null, null, null, null, 'institution');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', cpu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item; if n <> 0 then raise exception 'FAIL a college parent reads the portfolio'; end if;
  reset role;

  -- another campus: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); set local role authenticated;
  select count(*) into n from public.portfolio_item where student_id in (v_a, v_c); if n <> 0 then raise exception 'FAIL another campus reads portfolios'; end if;
  ok := false; begin perform public.verify_portfolio_item(i_shared, true, null); exception when others then ok := true; end;
  if not ok then raise exception 'FAIL another campus verified'; end if;
  reset role;
  raise notice 'test-0484 OK';
end $$;
rollback;
