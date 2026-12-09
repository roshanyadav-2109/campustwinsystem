-- Self-test for 0905 (student and parent grievances). Rolled-back dry run; raises on failure.
-- A college, a school and a university campus, each linked to its own Desk organisation (the link queues the ready-made set,
-- the sweep installs it).
-- A college student raises a named teaching grievance (routed to the head of their department, who is in the Heads of department
-- team) and an anonymous ragging grievance (Anti-Ragging Committee only, no trace of the login). The hourly sweep moves the
-- named case up the chain (Dean and Registrar, SGRC, then overdue) and keeps the confidential case inside its committee (chair
-- told, then the main admin told without the case). Parents: a school parent may file; a college parent only once allowed.
do $t$
declare
  uo uuid := gen_random_uuid(); us uuid := gen_random_uuid(); up uuid := gen_random_uuid(); ua uuid := gen_random_uuid();
  uc uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); ug uuid := gen_random_uuid(); un uuid := gen_random_uuid();
  sc bigint; ss bigint; su bigint; sx bigint; oc uuid; os uuid; ou uuid; ox uuid; dc uuid; ds uuid; du uuid; uni bigint;
  stu bigint; stu2 bigint; gd bigint; gd2 bigint; dept bigint; prog bigint; cls bigint; sec bigint; yr bigint; hstaff bigint; ttl bigint;
  j jsonb; v_ref text; v_ref2 text; v_tok text; t1 bigint; t2 bigint; v_hod_team bigint; v_dean bigint; v_sgrc bigint; v_arc bigint; n int; v text;
  ty_teach bigint; ty_rag bigint; ty_exam bigint; ty_sc_teach bigint;
begin
  insert into auth.users (id, email, aud, role) values
    (uo, 'qa-grv-905-o-' || uo || '@example.com', 'authenticated', 'authenticated'),
    (us, 'qa-grv-905-s-' || us || '@example.com', 'authenticated', 'authenticated'),
    (up, 'qa-grv-905-p-' || up || '@example.com', 'authenticated', 'authenticated'),
    (ua, 'qa-grv-905-a-' || ua || '@example.com', 'authenticated', 'authenticated'),
    (uc, 'qa-grv-905-c-' || uc || '@example.com', 'authenticated', 'authenticated'),
    (uh, 'qa-grv-905-h-' || uh || '@example.com', 'authenticated', 'authenticated'),
    (ug, 'qa-grv-905-g-' || ug || '@example.com', 'authenticated', 'authenticated'),
    (un, 'qa-grv-905-n-' || un || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA Grv College', 'qa-grv-905-c-' || substr(md5(random()::text), 1, 8), true, 'college') returning id, org_id into sc, oc;
  insert into public.school (name, slug, is_sample) values ('QA Grv School', 'qa-grv-905-s-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into ss, os;
  insert into public.school (name, slug, is_sample) values ('QA Grv Unlinked', 'qa-grv-905-x-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into sx, ox;
  insert into public.university (name, slug) values ('QA Grv University', 'qa-grv-905-u-' || substr(md5(random()::text), 1, 8)) returning id into uni;
  insert into public.school (name, slug, is_sample, university_id) values ('QA Grv Uni Campus', 'qa-grv-905-u-' || substr(md5(random()::text), 1, 8), true, uni) returning id, org_id into su, ou;

  -- three help desks, each linked to its campus (the link installs the set)
  dc := desk.signup_organisation('QA Grv Desk College 905', 'college', 'qa-grv-905-o-' || uo || '@example.com');
  ds := desk.signup_organisation('QA Grv Desk School 905', 'school', 'qa-grv-905-o-' || uo || '@example.com');
  du := desk.signup_organisation('QA Grv Desk Uni 905', 'university', 'qa-grv-905-o-' || uo || '@example.com');
  perform core.account_move_org(dc, core.account_of_org(oc), 'qa@example.com');
  perform core.account_move_org(ds, core.account_of_org(os), 'qa@example.com');
  perform core.account_move_org(du, core.account_of_org(ou), 'qa@example.com');
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values
    (core.account_of_org(oc), sc, 'desk', dc, true), (core.account_of_org(os), ss, 'desk', ds, true), (core.account_of_org(ou), su, 'desk', du, true)
  on conflict (school_id, product) do update set target_org = excluded.target_org, confirmed = true, account_id = excluded.account_id;
  if (select count(*) from desk.grievance_seed_queue where org_id in (dc, ds, du)) <> 3 then raise exception '0905 A0: links not queued'; end if;
  if exists (select 1 from desk.ticket_type where org_id in (dc, ds, du) and kind = 'grievance') then raise exception '0905 A0b: installed inside the link transaction'; end if;
  perform desk.grievance_sweep();
  if exists (select 1 from desk.grievance_seed_queue where org_id in (dc, ds, du)) then raise exception '0905 A0c: queue not worked: %', (select string_agg(last_error, '; ') from desk.grievance_seed_queue where org_id in (dc, ds, du)); end if;

  -- A. the ready-made sets
  if (select count(*) from desk.ticket_type where org_id = dc and kind = 'grievance') <> 10 then raise exception '0905 A1: college types %', (select count(*) from desk.ticket_type where org_id = dc and kind = 'grievance'); end if;
  if (select count(*) from desk.ticket_type where org_id = ds and kind = 'grievance') <> 9 then raise exception '0905 A2: school types'; end if;
  if (select count(*) from desk.committee where org_id = dc and grievance_key is not null) <> 3 then raise exception '0905 A3: college committees'; end if;
  if (select count(*) from desk.grievance_chain where org_id = dc and edition = 'college') <> 2 then raise exception '0905 A4: college chain'; end if;
  if (select count(*) from desk.grievance_chain where org_id = du and edition = 'university') <> 3 then raise exception '0905 A5: university chain lacks the ombudsperson'; end if;
  if (select count(*) from desk.grievance_chain where org_id = ds and edition = 'school') <> 2 then raise exception '0905 A6: school chain'; end if;
  if not exists (select 1 from desk.settings where org_id = dc) then raise exception '0905 A7: help desk not set up'; end if;
  if not exists (select 1 from desk.ticket_type where org_id = dc and grievance_key = 'he_ragging' and confidential and anonymous_allowed and default_priority = 'urgent' and committee_id is not null and default_team_id is null) then
    raise exception '0905 A8: ragging type wrong'; end if;
  if exists (select 1 from desk.ticket_type where org_id = dc and grievance_key = 'he_harassment' and anonymous_allowed) then raise exception '0905 A9: ICC type anonymous'; end if;
  -- linking again installs nothing twice; a removed type stays removed
  delete from desk.ticket_type where org_id = dc and grievance_key = 'he_other';
  update core.campus_link set confirmed = true, target_org = dc where school_id = sc and product = 'desk';
  if exists (select 1 from desk.grievance_seed_queue where org_id = dc) then raise exception '0905 A10a: an installed edition was queued again'; end if;
  perform desk.grievance_sweep();
  if (select count(*) from desk.ticket_type where org_id = dc and kind = 'grievance') <> 9 then raise exception '0905 A10: removed type came back on relink'; end if;
  select id into ty_teach from desk.ticket_type where org_id = dc and grievance_key = 'he_teaching';
  select id into ty_rag from desk.ticket_type where org_id = dc and grievance_key = 'he_ragging';
  select id into ty_exam from desk.ticket_type where org_id = dc and grievance_key = 'he_exam';
  select id into ty_sc_teach from desk.ticket_type where org_id = ds and grievance_key = 'sc_teaching';
  select id into v_hod_team from desk.team_unit where org_id = dc and grievance_key = 'hod';
  select id into v_dean from desk.team_unit where org_id = dc and grievance_key = 'dean';
  select id into v_sgrc from desk.team_unit where org_id = dc and grievance_key = 'sgrc';
  select id into v_arc from desk.committee where org_id = dc and grievance_key = 'anti_ragging';

  -- Desk people: an agent (not on any committee), the committee chair, the head of department
  insert into desk.role_grant (org_id, user_id, role) values (dc, ua, 'agent'), (dc, uc, 'committee_member'), (dc, uh, 'agent');
  insert into desk.committee_member (org_id, committee_id, user_id, name, role) values (dc, v_arc, uc, 'Chair', 'chair');
  insert into desk.team_member (org_id, team_id, user_id) values (dc, v_hod_team, uh);

  -- the student, their department, section and head of department
  insert into public.student (school_id, full_name, admission_no) values (sc, 'QA Grv Student', 'QAGRV1') returning id into stu;
  insert into public.profile (id, role, full_name, school_id, student_id) values (us, 'student', 'QA Grv Student', sc, stu);
  insert into public.department (school_id, code, name) values (sc, 'QGRV', 'QA Grv Commerce') returning id into dept;
  insert into public.programme (school_id, department_id, code, name, years, semesters) values (sc, dept, 'QGRVB', 'QA Grv B.Com', 3, 6) returning id into prog;
  insert into public.class (school_id, name, level, stage, programme_id) values (sc, 'QA Grv Year 1', 13, 'senior', prog) returning id into cls;
  insert into public.section (school_id, class_id, name) values (sc, cls, 'A') returning id into sec;
  insert into public.academic_year (school_id, name, start_date, end_date) values (sc, 'QA Grv 2026', current_date - 30, current_date + 300) returning id into yr;
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, status) values (sc, stu, yr, sec, 'active');
  insert into public.staff (school_id, full_name, role) values (sc, 'QA Grv HoD', 'subject_teacher') returning id into hstaff;
  insert into public.position_title (school_id, name, access_type, scope_level) values (sc, 'QA Grv Head', 'dept_head', 'department') returning id into ttl;
  insert into public.staff_position (school_id, staff_id, title_id, department_id, starts_on) values (sc, hstaff, ttl, dept, current_date - 10);
  insert into public.person_membership (user_id, school_id, role, staff_id) values (uh, sc, 'staff', hstaff);

  -- B. the student's page
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.grievance_home();
  if not (j ->> 'on')::boolean or j ->> 'kind' <> 'student' or j ->> 'edition' <> 'college' then raise exception '0905 B1: home %', j; end if;
  if jsonb_array_length(j -> 'types') <> 9 then raise exception '0905 B2: % types offered', jsonb_array_length(j -> 'types'); end if;
  if exists (select 1 from jsonb_array_elements(j -> 'types') x, jsonb_array_elements(x -> 'fields') f where f ->> 'key' in ('student_ref', 'class_section')) then
    raise exception '0905 B3: identity fields offered to fill in'; end if;

  -- C. a named teaching grievance goes to the head of the student's department
  j := public.grievance_new(jsonb_build_object('type_id', ty_teach, 'subject', 'Classes not held', 'description', 'No maths class for two weeks', 'answers', jsonb_build_object('student_ref', 'FAKE')), 'idem-905-named-1');
  v_ref := j ->> 'ref';
  if v_ref is null or j ? 'token' and j ->> 'token' is not null then raise exception '0905 C1: named result %', j; end if;
  select id into t1 from desk.ticket where org_id = dc and ref = v_ref;
  if (select requester_person_ref from desk.ticket where id = t1) is distinct from 'campustwin:student:' || stu then raise exception '0905 C2: not the student''s case'; end if;
  if (select answers ->> 'student_ref' from desk.ticket where id = t1) is distinct from 'QAGRV1' then raise exception '0905 C3: student id not from the record: %', (select answers from desk.ticket where id = t1); end if;
  if (select team_id from desk.ticket where id = t1) is distinct from v_hod_team or (select assignee_id from desk.ticket where id = t1) is distinct from uh then
    raise exception '0905 C4: not routed to the head of department (team %, assignee %)', (select team_id from desk.ticket where id = t1), (select assignee_id from desk.ticket where id = t1); end if;
  if (select campus_id from desk.ticket where id = t1) is distinct from sc then raise exception '0905 C5: campus'; end if;
  if (select level from desk.grievance_case where ticket_id = t1) <> 1 then raise exception '0905 C6: case row'; end if;
  j := public.grievance_new(jsonb_build_object('type_id', ty_teach, 'subject', 'Classes not held', 'description', 'No maths class for two weeks'), 'idem-905-named-1');
  if j ->> 'ref' <> v_ref then raise exception '0905 C7: double submit made a second case'; end if;
  if (select count(*) from jsonb_array_elements(public.grievance_home() -> 'rows')) <> 1 then raise exception '0905 C8: my grievances'; end if;
  if public.grievance_get(v_ref) is null then raise exception '0905 C9: own case not readable'; end if;
  if public.grievance_reply(v_ref, 'Any news?') is not null then raise exception '0905 C10: reply refused'; end if;
  begin
    perform public.grievance_new(jsonb_build_object('type_id', ty_exam, 'subject', 'Marks', 'description', 'x', 'anonymous', true), 'idem-905-anon-bad');
    raise exception '0905 C11: anonymous accepted on a type that does not allow it';
  exception when raise_exception then if sqlerrm like '0905%' then raise; end if;
  end;

  -- D. an anonymous ragging grievance: no trace of the login
  j := public.grievance_new(jsonb_build_object('type_id', ty_rag, 'subject', 'Ragging in hostel', 'description', 'Seniors forced us', 'anonymous', true), 'idem-905-anon-1');
  if auth.uid() is not null then raise exception '0905 D0: the signed-in person was still known after filing anonymously'; end if;
  v_ref2 := j ->> 'ref'; v_tok := j ->> 'token';
  if v_tok is null or not (j ->> 'anonymous')::boolean then raise exception '0905 D1: no private link %', j; end if;
  select id into t2 from desk.ticket where org_id = dc and ref = v_ref2;
  if exists (select 1 from desk.ticket where id = t2 and (requester_person_ref is not null or requester_email is not null or created_by is not null or not anonymous or not confidential or committee_id is distinct from v_arc)) then
    raise exception '0905 D2: anonymous case carries identity or wrong routing'; end if;
  if exists (select 1 from desk.anon_link where ticket_id = t2) then raise exception '0905 D3: anonymous case linked to the person'; end if;
  if exists (select 1 from desk.ticket_event where ticket_id = t2 and actor_user is not null) then raise exception '0905 D4: event names an actor'; end if;
  if exists (select 1 from desk.audit_event where org_id = dc and actor_id is not null and (entity_id = t2::text or label = v_ref2)) then raise exception '0905 D5: audit names an actor'; end if;
  if exists (select 1 from desk.rate_hit where scope like '%' || stu || '%' and scope like 'grv-anon%') then raise exception '0905 D6: per-person counter'; end if;
  if (select answers from desk.ticket where id = t2) ?| array['student_ref', 'class_section'] then raise exception '0905 D7: identity in the answers'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if (select count(*) from jsonb_array_elements(public.grievance_home() -> 'rows')) <> 1 then raise exception '0905 D8: anonymous case listed under the login'; end if;
  if public.grievance_get(v_ref2) is not null then raise exception '0905 D9: anonymous case readable by the login'; end if;
  if desk.track_get(v_tok::uuid) is null then raise exception '0905 D10: private link does not open the case'; end if;

  -- E. confidential: only the committee sees it
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from desk.ticket where id = t2;
  execute 'reset role';
  if n <> 0 then raise exception '0905 E1: another agent sees the ragging case'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from desk.ticket where id = t2;
  execute 'reset role';
  if n <> 0 then raise exception '0905 E2: the desk admin sees the ragging case'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from desk.ticket where id = t2;
  select count(*) + n into n from desk.grievance_case where ticket_id = t2;
  execute 'reset role';
  if n <> 0 then raise exception '0905 E3: the head of department sees the ragging case'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from desk.ticket where id = t2;
  execute 'reset role';
  if n <> 1 then raise exception '0905 E4: the committee chair cannot see the case'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- F. moving up
  update desk.grievance_case set stage_due = now() - interval '1 minute' where ticket_id in (t1, t2);
  perform desk.grievance_sweep();
  if (select team_id from desk.ticket where id = t1) is distinct from v_dean or (select assignee_id from desk.ticket where id = t1) is not null
     or (select level from desk.grievance_case where ticket_id = t1) <> 2 then raise exception '0905 F1: not moved to the Dean and Registrar'; end if;
  if not exists (select 1 from desk.message where ticket_id = t1 and internal and body like 'Not resolved within 7 days%Moved up%') then raise exception '0905 F2: no note on the case'; end if;
  if (select committee_id from desk.ticket where id = t2) is distinct from v_arc or (select team_id from desk.ticket where id = t2) is not null
     or (select level from desk.grievance_case where ticket_id = t2) <> 2 then raise exception '0905 F3: confidential case left its committee'; end if;
  if not exists (select 1 from desk.notification where user_id = uc and ticket_id = t2 and kind = 'grievance_overdue') then raise exception '0905 F4: chair not told'; end if;
  update desk.grievance_case set stage_due = now() - interval '1 minute' where ticket_id in (t1, t2);
  perform desk.grievance_sweep();
  if (select team_id from desk.ticket where id = t1) is distinct from v_sgrc then raise exception '0905 F5: not moved to the SGRC'; end if;
  if not exists (select 1 from desk.notification where user_id = uo and ticket_id is null and kind = 'grievance_conf_overdue') then raise exception '0905 F6: main admin not told'; end if;
  if exists (select 1 from desk.notification where ticket_id = t2 and user_id not in (uc)) then raise exception '0905 F7: someone outside the committee got the case'; end if;
  if (select stage_due from desk.grievance_case where ticket_id = t2) is not null then raise exception '0905 F8: confidential case keeps escalating'; end if;
  update desk.grievance_case set stage_due = now() - interval '1 minute' where ticket_id = t1;
  perform desk.grievance_sweep();
  if (select overdue_at from desk.grievance_case where ticket_id = t1) is null or (select team_id from desk.ticket where id = t1) is distinct from v_sgrc then
    raise exception '0905 F9: top of the chain not marked overdue'; end if;
  if jsonb_array_length(desk._grievance_stages(t1)) <> 3 then raise exception '0905 F10: stages %', desk._grievance_stages(t1); end if;
  if desk._grievance_label(t1) <> 'Moved up' then raise exception '0905 F11: label %', desk._grievance_label(t1); end if;

  -- G. the clock stops while waiting on the student
  update desk.ticket set status = 'waiting' where id = t1;
  if (select paused_at from desk.grievance_case where ticket_id = t1) is null then raise exception '0905 G1: clock not paused'; end if;
  update desk.ticket set status = 'resolved' where id = t1;
  update desk.ticket set status = 'open' where id = t1;
  if (select stage_due from desk.grievance_case where ticket_id = t1) < now() + interval '6 days' or (select paused_at from desk.grievance_case where ticket_id = t1) is not null then
    raise exception '0905 G2: reopened case did not get a fresh stage'; end if;

  -- H. parents
  insert into public.guardian (school_id, full_name) values (sc, 'QA Grv Parent') returning id into gd;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (gd, stu, sc);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (up, 'guardian', 'QA Grv Parent', sc, gd);
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (up, sc, 'guardian', gd) on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.grievance_home();
  if (j ->> 'on')::boolean or j ->> 'reason' <> 'parents' then raise exception '0905 H1: college parent allowed by default %', j; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform desk.grievance_settings_set(dc, true);
  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.grievance_home();
  if not (j ->> 'on')::boolean or jsonb_array_length(j -> 'children') <> 1 then raise exception '0905 H2: allowed parent %', j; end if;
  j := public.grievance_new(jsonb_build_object('type_id', ty_exam, 'subject', 'Marks', 'description', 'Marks missing'), 'idem-905-parent-1');
  if (select requester_kind from desk.ticket where org_id = dc and ref = j ->> 'ref') <> 'parent'
     or (select filed_by from desk.grievance_case gc join desk.ticket t on t.id = gc.ticket_id where t.org_id = dc and t.ref = j ->> 'ref') <> 'parent' then
    raise exception '0905 H3: parent case'; end if;
  -- a school parent may file from the start
  insert into public.student (school_id, full_name, admission_no) values (ss, 'QA Grv Child', 'QAGRV2') returning id into stu2;
  insert into public.guardian (school_id, full_name) values (ss, 'QA Grv School Parent') returning id into gd2;
  insert into public.guardian_student (guardian_id, student_id, school_id) values (gd2, stu2, ss);
  insert into public.profile (id, role, full_name, school_id, guardian_id) values (ug, 'guardian', 'QA Grv School Parent', ss, gd2);
  insert into public.person_membership (user_id, school_id, role, guardian_id) values (ug, ss, 'guardian', gd2) on conflict (user_id, school_id, role) do update set guardian_id = excluded.guardian_id;
  perform set_config('request.jwt.claims', json_build_object('sub', ug, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.grievance_home();
  if not (j ->> 'on')::boolean or j ->> 'edition' <> 'school' or jsonb_array_length(j -> 'types') <> 9 then raise exception '0905 H4: school parent %', j; end if;
  j := public.grievance_new(jsonb_build_object('type_id', ty_sc_teach, 'subject', 'Homework', 'description', 'Too much homework', 'student_id', stu2), 'idem-905-sparent-1');
  if (select team_id from desk.ticket where org_id = ds and ref = j ->> 'ref') is distinct from (select id from desk.team_unit where org_id = ds and grievance_key = 'academic') then
    raise exception '0905 H5: without a class teacher in Desk the case should go to the Academic office'; end if;

  -- I. a campus with no Desk link
  insert into public.student (school_id, full_name, admission_no) values (sx, 'QA Grv Alone', 'QAGRV3') returning id into stu;
  insert into public.profile (id, role, full_name, school_id, student_id) values (un, 'student', 'QA Grv Alone', sx, stu);
  perform set_config('request.jwt.claims', json_build_object('sub', un, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  j := public.grievance_home();
  if not (j ->> 'can')::boolean or (j ->> 'on')::boolean then raise exception '0905 I1: unlinked campus %', j; end if;
  perform set_config('request.jwt.claims', '', true);

  -- J. who may run what
  if has_function_privilege('anon', 'public.grievance_new(jsonb, text)', 'execute') or has_function_privilege('public', 'public.grievance_home()', 'execute') then raise exception '0905 J1: open to anon'; end if;
  if has_function_privilege('authenticated', 'desk._grievance_seed(uuid, text, boolean)', 'execute') or has_function_privilege('authenticated', 'desk.grievance_sweep()', 'execute')
     or has_function_privilege('authenticated', 'desk._grv_me()', 'execute') then raise exception '0905 J2: internal function open'; end if;
  if not exists (select 1 from pg_policy where polrelid = 'desk.grievance_case'::regclass and polname = 'case_gate_select') then raise exception '0905 J3: case gate missing'; end if;
  raise notice '0905 ok';
end $t$;
