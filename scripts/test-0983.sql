-- Self-test for 0983 (scholarship renewal, warnings, government portal deadlines). Rolled-back dry run; raises on failure.
-- Builds its own data (no sample data needed): a college campus c1 whose Finance books are f1 (same institution account), three
-- students with known standing, one mentor, one other teacher:
--   st1  attendance 70% (7 of 10), no backlog, CGPA 8.00, category SC
--   st2  attendance 90%, a backlog in QBCA201, CGPA 6.50, general
--   st3  attendance 100%, no backlog, CGPA 9.00, OBC
-- Merit scheme rules: attendance >= 75%, no backlog, CGPA >= 7, renewed yearly. Checks rules (Finance Head), warnings (student
-- and parent side, scope), the at-risk list (mentor only his mentees), renewals with checklists, re-runs, portal windows (desk,
-- eligibility by category, the student giving the application id, verification), nudges, the weekly notice, and grants.
create function pg_temp.claims(p_uid uuid) returns text language sql as $$
  select jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text $$;
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', pg_temp.claims(p_uid), true); perform set_config('request.headers', '{}', true); perform set_config('role', 'postgres', true); end $$;
create function pg_temp.rls(p_uid uuid) returns void language plpgsql as $$
begin perform pg_temp.act(p_uid); perform set_config('role', 'authenticated', true); end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  c1 bigint; a1 uuid; f1 uuid := gen_random_uuid(); y bigint; sem bigint; d bigint; pg bigint; cl bigint; sec bigint; crs bigint;
  o1 uuid := gen_random_uuid(); ac1 uuid := gen_random_uuid(); ap1 uuid := gen_random_uuid(); vw1 uuid := gen_random_uuid();
  um1 uuid := gen_random_uuid(); um2 uuid := gen_random_uuid(); us1 uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); us3 uuid := gen_random_uuid();
  m1 bigint; m2 bigint; st1 bigint; st2 bigint; st3 bigint; sch bigint; sch2 bigint; app1 bigint; app2 bigint; app3 bigint; ren1 bigint; ren2 bigint;
  pw bigint; pw2 bigint; g bigint; r text; j jsonb; n int; k int; i int; v_sid bigint;
begin
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0983-' || q || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[o1, ac1, ap1, vw1, um1, um2, us1, us2, us3]) with ordinality t(u, q);

  -- ---- a college campus with Finance books f1 in the same institution account
  insert into public.school (name, slug, is_sample, institution_type) values ('Sample - QA 0983 College', 'sample-qa-0983-college', true, 'college') returning id into c1;
  a1 := core.account_of_school(c1);
  insert into core.subscription (org_id, product_code, status)
  select sc.org_id, 'campustwin', 'active' from public.school sc where sc.id = c1
     and not exists (select 1 from core.subscription x where x.org_id = sc.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f1, 'QA 0983 Books', a1);
  insert into core.subscription (org_id, product_code, status) values (f1, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f1, o1, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f1, ac1, 'accountant'), (f1, ap1, 'approver'), (f1, vw1, 'viewer');
  if fin._scholarship_org_for_school(c1) is distinct from f1 then raise exception 'SETUP: campus not routed to f1'; end if;

  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (c1, 'QA 0983', current_date - 60, current_date + 300, true) returning id into y;
  insert into public.semester (school_id, academic_year_id, kind, starts_on, ends_on, is_current) values (c1, y, 'odd', current_date - 30, current_date + 90, true) returning id into sem;
  insert into public.department (school_id, code, name) values (c1, 'QD', 'QA Computing') returning id into d;
  insert into public.programme (school_id, department_id, code, name, level, years, semesters) values (c1, d, 'QBCA', 'QA BCA', 'ug', 3, 6) returning id into pg;
  insert into public.class (school_id, name, level, stage, programme_id, year_no) values (c1, 'QA BCA 2', 14, 'senior', pg, 2) returning id into cl;
  insert into public.section (school_id, class_id, name) values (c1, cl, 'A') returning id into sec;
  insert into acad.course (school_id, department_id, code, name, credits) values (c1, d, 'QBCA201', 'QA Data Structures', 4) returning id into crs;

  insert into public.student (school_id, admission_no, full_name) values (c1, 'QA-952-1', 'QA Scholar One') returning id into st1;
  insert into public.student (school_id, admission_no, full_name) values (c1, 'QA-952-2', 'QA Scholar Two') returning id into st2;
  insert into public.student (school_id, admission_no, full_name) values (c1, 'QA-952-3', 'QA Scholar Three') returning id into st3;
  insert into public.profile (id, role, full_name, school_id, student_id) values (us1, 'student', 'QA Scholar One', c1, st1), (us2, 'student', 'QA Scholar Two', c1, st2), (us3, 'student', 'QA Scholar Three', c1, st3);
  insert into public.student_enrollment (school_id, student_id, academic_year_id, section_id, roll_no) values (c1, st1, y, sec, 1), (c1, st2, y, sec, 2), (c1, st3, y, sec, 3);
  insert into public.student_identity (school_id, student_id, category) values (c1, st1, 'sc'), (c1, st2, 'general'), (c1, st3, 'obc');
  -- ten days of attendance: st1 7 present, st2 9, st3 10; one holiday each (left out)
  for i in 1 .. 10 loop
    insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, status)
    values (c1, st1, sec, y, current_date - 20 + i, 1, (case when i <= 7 then 'present' else 'absent' end)::public.attendance_status),
           (c1, st2, sec, y, current_date - 20 + i, 1, (case when i <= 8 then 'present' when i = 9 then 'late' else 'absent' end)::public.attendance_status),
           (c1, st3, sec, y, current_date - 20 + i, 1, 'present');
  end loop;
  insert into acad.attendance_record (school_id, student_id, section_id, academic_year_id, on_date, period, status)
  select c1, s, sec, y, current_date - 5, 1, 'holiday' from unnest(array[st1, st2, st3]) s;
  insert into exam.course_result (school_id, semester_id, student_id, course_id, attempt, credits, grade, point, passed, published_at, kind, counts)
  values (c1, sem, st2, crs, 1, 4, 'F', 0, false, now(), 'regular', true), (c1, sem, st1, crs, 1, 4, 'A', 9, true, now(), 'regular', true);
  insert into exam.semester_result (school_id, semester_id, student_id, semester_no, credits_registered, credits_earned, cgpa, published_at)
  values (c1, sem, st1, 3, 20, 20, 8.00, now()), (c1, sem, st2, 3, 20, 16, 6.50, now()), (c1, sem, st3, 3, 20, 20, 9.00, now());

  insert into public.staff (school_id, full_name, email, role) values (c1, 'QA Mentor', 'qa-0983-m1@example.test', 'subject_teacher') returning id into m1;
  insert into public.staff (school_id, full_name, email, role) values (c1, 'QA Other Teacher', 'qa-0983-m2@example.test', 'subject_teacher') returning id into m2;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (um1, 'staff', 'QA Mentor', c1, m1), (um2, 'staff', 'QA Other Teacher', c1, m2);
  insert into acad.student_mentor (school_id, student_id, staff_id) values (c1, st1, m1), (c1, st2, m1);

  -- standing as worked out
  j := fin._scholarship_standing(st1);
  if (j ->> 'attendance')::numeric <> 70.0 or (j ->> 'backlogs')::int <> 0 or (j ->> 'cgpa')::numeric <> 8.00 then raise exception 'FAIL standing st1: %', j; end if;
  j := fin._scholarship_standing(st2);
  if (j ->> 'attendance')::numeric <> 90.0 or (j ->> 'backlogs')::int <> 1 or j -> 'backlog_codes' <> '["QBCA201"]'::jsonb or (j ->> 'cgpa')::numeric <> 6.50 then raise exception 'FAIL standing st2: %', j; end if;

  -- ===================================================================================== scheme with rules (Finance Head)
  perform pg_temp.act(o1);
  sch := fin.scholarship_scheme_save(f1, jsonb_build_object('name', 'QA Merit', 'kind', 'merit', 'fy', '2026-27', 'amount', 5000, 'docs_required', jsonb_build_array('Mark sheet')));
  perform fin.scholarship_scheme_status(f1, sch, 'open');
  perform pg_temp.act(ac1);
  r := pg_temp.try(format($q$select fin.scholarship_scheme_rules(%L, %s, '{"min_attendance":75}')$q$, f1, sch));
  if r not like '%Only the Finance Head%' then raise exception 'FAIL accountant set rules: %', r; end if;
  perform pg_temp.act(o1);
  r := pg_temp.try(format($q$select fin.scholarship_scheme_rules(%L, %s, '{"min_attendance":120}')$q$, f1, sch));
  if r not like '%percent up to 100%' then raise exception 'FAIL attendance 120: %', r; end if;
  perform fin.scholarship_scheme_rules(f1, sch, '{"min_attendance":75,"max_backlogs":0,"min_cgpa":7,"renewal":"year"}');
  perform pg_temp.act(ac1);
  app1 := fin.scholarship_enter(f1, sch, jsonb_build_object('campus_student_id', st1));
  app2 := fin.scholarship_enter(f1, sch, jsonb_build_object('campus_student_id', st2));
  app3 := fin.scholarship_enter(f1, sch, jsonb_build_object('campus_student_id', st3));
  perform pg_temp.act(ap1);
  perform fin.scholarship_decide(f1, app1, 'approved', null, 5000, true);
  perform fin.scholarship_decide(f1, app2, 'approved', null, 5000, true);
  perform fin.scholarship_decide(f1, app3, 'approved', null, 4000, false);

  -- ===================================================================================== warnings (CampusTwin)
  perform pg_temp.act(us1);
  j := public.scholarship_warnings(st1);
  if jsonb_array_length(j) <> 1 or j -> 0 ->> 'message' <> 'Attendance 70.0%: your QA Merit renewal needs 75.0%' then raise exception 'FAIL st1 warnings: %', j; end if;
  r := pg_temp.try(format('select public.scholarship_warnings(%s)', st2));
  if r not like '%could not be found%' then raise exception 'FAIL st1 read st2 warnings: %', r; end if;
  perform pg_temp.act(us2);
  j := public.scholarship_warnings(st2);
  if jsonb_array_length(j) <> 2 or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'message' = 'Backlog in QBCA201 puts your QA Merit renewal at risk')
     or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'message' = 'CGPA 6.50: your QA Merit renewal needs 7.00') then raise exception 'FAIL st2 warnings: %', j; end if;
  perform pg_temp.act(us3);
  if jsonb_array_length(public.scholarship_warnings(st3)) <> 0 then raise exception 'FAIL st3 has warnings'; end if;
  -- the at-risk list: the mentor sees his two mentees (both at risk); another teacher nobody; a student is refused
  perform pg_temp.act(um1);
  j := public.scholarship_at_risk();
  if jsonb_array_length(j) <> 2 or (j -> 0 ->> 'class') <> 'QA BCA 2-A' then raise exception 'FAIL mentor at-risk list: %', j; end if;
  perform pg_temp.act(um2);
  if jsonb_array_length(public.scholarship_at_risk()) <> 0 then raise exception 'FAIL other teacher sees students at risk'; end if;
  perform pg_temp.act(us1);
  r := pg_temp.try('select public.scholarship_at_risk()');
  if r not like '%Only staff%' then raise exception 'FAIL student read the at-risk list: %', r; end if;

  -- ===================================================================================== renewals
  perform pg_temp.act(ac1);
  r := pg_temp.try(format('select fin.scholarship_renew(%L, %s, %L)', f1, sch, '2027-28'));
  if r not like '%Only the Finance Head%' then raise exception 'FAIL accountant made next year''s scheme: %', r; end if;
  perform pg_temp.act(o1);
  r := pg_temp.try(format('select fin.scholarship_renew(%L, %s, %L)', f1, sch, '2026-27'));
  if r not like '%different year%' then raise exception 'FAIL renewed into the same year: %', r; end if;
  j := fin.scholarship_renew(f1, sch, '2027-28');
  sch2 := (j ->> 'scheme_id')::bigint;
  if (j ->> 'added')::int <> 3 or (j ->> 'skipped')::int <> 0 then raise exception 'FAIL renew: %', j; end if;
  perform pg_temp.su();
  if not exists (select 1 from fin.scholarship_scheme where id = sch2 and status = 'draft' and fy = '2027-28' and renewed_from = sch and min_attendance = 75 and max_backlogs = 0 and min_cgpa = 7 and renewal = 'year') then
    raise exception 'FAIL next year''s scheme not copied with its rules'; end if;
  select id into ren1 from fin.scholarship_application where scheme_id = sch2 and campus_student_id = st1;
  select id into ren2 from fin.scholarship_application where scheme_id = sch2 and campus_student_id = st2;
  if (select renewal_of from fin.scholarship_application where id = ren1) <> app1 or (select status from fin.scholarship_application where id = ren1) <> 'submitted' then raise exception 'FAIL renewal row'; end if;
  j := (select checklist from fin.scholarship_application where id = ren1);
  if not exists (select 1 from jsonb_array_elements(j) x where x ->> 'key' = 'attendance' and (x ->> 'ok')::boolean = false and x ->> 'value' = '70.0%')
     or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'key' = 'backlogs' and (x ->> 'ok')::boolean)
     or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'key' = 'cgpa' and (x ->> 'ok')::boolean)
     or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'key' = 'docs' and (x ->> 'ok')::boolean = false) then raise exception 'FAIL st1 checklist: %', j; end if;
  j := (select checklist from fin.scholarship_application where id = ren2);
  if not exists (select 1 from jsonb_array_elements(j) x where x ->> 'key' = 'backlogs' and (x ->> 'ok')::boolean = false and x ->> 'value' = '1 (QBCA201)') then raise exception 'FAIL st2 checklist: %', j; end if;
  -- the pending renewal takes over from last year's award: still one warning for st1, not two
  perform pg_temp.act(us1);
  if jsonb_array_length(public.scholarship_warnings(st1)) <> 1 then raise exception 'FAIL warnings counted twice after renewal: %', public.scholarship_warnings(st1); end if;
  -- running it again adds nobody
  perform pg_temp.act(ac1);
  j := fin.scholarship_renew(f1, sch, null, sch2);
  if (j ->> 'added')::int <> 0 or (j ->> 'skipped')::int <> 3 then raise exception 'FAIL second renew: %', j; end if;
  -- checks again: a viewer may not; an approver may
  perform pg_temp.act(vw1);
  r := pg_temp.try(format('select fin.scholarship_check(%L, null, %s)', f1, sch2));
  if r not like '%cannot check%' then raise exception 'FAIL viewer re-checked: %', r; end if;
  perform pg_temp.act(ap1);
  if fin.scholarship_check(f1, null, sch2) <> 3 then raise exception 'FAIL check scheme'; end if;

  -- ===================================================================================== government portal windows
  perform pg_temp.act(ac1);
  r := pg_temp.try(format($q$select fin.scholarship_portal_save(%L, '{"portal":"NSP","scheme_name":"QA Post Matric","opens_on":"2026-10-10","apply_by":"2026-10-01"}')$q$, f1));
  if r not like '%before the opening date%' then raise exception 'FAIL dates: %', r; end if;
  r := pg_temp.try(format($q$select fin.scholarship_portal_save(%L, '{"portal":"NSP","scheme_name":"QA Post Matric","apply_by":"2026-10-01","categories":["xyz"]}')$q$, f1));
  if r not like '%Unknown category%' then raise exception 'FAIL category: %', r; end if;
  pw := fin.scholarship_portal_save(f1, jsonb_build_object('portal', 'NSP', 'scheme_name', 'QA Post Matric SC', 'fy', '2026-27', 'opens_on', current_date - 10,
          'apply_by', current_date + 7, 'verify_by', current_date + 20, 'categories', jsonb_build_array('sc', 'st'), 'min_attendance', 75));
  j := fin.scholarship_portal_desk(f1) -> 'windows' -> 0;
  if (j ->> 'eligible')::int <> 1 or (j ->> 'not_applied')::int <> 1 or (j ->> 'applied')::int <> 0 or (j ->> 'days_left')::int <> 7 then raise exception 'FAIL desk: %', j; end if;
  perform pg_temp.act(us1);
  j := public.scholarship_portals(st1);
  if jsonb_array_length(j) <> 1 or j -> 0 -> 'reported' <> 'null'::jsonb then raise exception 'FAIL st1 portals: %', j; end if;
  r := pg_temp.try(format('select public.scholarship_portal_report(%s, %s, %L)', pw, st1, '!!'));
  if r not like '%as the portal shows it%' then raise exception 'FAIL bad id: %', r; end if;
  g := public.scholarship_portal_report(pw, st1, 'nsp/2026/123');
  if (public.scholarship_portals(st1) -> 0 -> 'reported' ->> 'portal_app_id') <> 'NSP/2026/123' then raise exception 'FAIL reported id not shown'; end if;
  perform pg_temp.act(us2);
  if jsonb_array_length(public.scholarship_portals(st2)) <> 0 then raise exception 'FAIL general student offered the SC window'; end if;
  r := pg_temp.try(format('select public.scholarship_portal_report(%s, %s, %L)', pw, st2, 'NSP999'));
  if r not like '%not listed for you%' then raise exception 'FAIL st2 reported: %', r; end if;
  perform pg_temp.su();
  if not exists (select 1 from fin.scholarship_govt where id = g and org_id = f1 and by_family and window_id = pw and status = 'applied' and campus_student_id = st1 and scheme_name = 'QA Post Matric SC') then
    raise exception 'FAIL government record from CampusTwin'; end if;
  perform pg_temp.act(vw1);
  j := fin.scholarship_portal_desk(f1, pw);
  if (j -> 'windows' -> 0 ->> 'to_verify')::int <> 1 or (j -> 'windows' -> 0 ->> 'not_applied')::int <> 0 or jsonb_array_length(j -> 'to_verify') <> 1 or jsonb_array_length(j -> 'not_applied') <> 0 then
    raise exception 'FAIL desk after report: %', j; end if;
  -- the office verifies; the student can no longer change the id; the window's rule now warns st1 too
  perform pg_temp.act(ac1);
  perform fin.scholarship_govt_save(f1, jsonb_build_object('id', g, 'portal', 'NSP', 'scheme_name', 'QA Post Matric SC', 'fy', '2026-27', 'portal_app_id', 'NSP/2026/123', 'status', 'verified'));
  perform pg_temp.act(us1);
  r := pg_temp.try(format('select public.scholarship_portal_report(%s, %s, %L)', pw, st1, 'NSP/2026/124'));
  if r not like '%already verified%' then raise exception 'FAIL changed a verified id: %', r; end if;
  j := public.scholarship_warnings(st1);
  if jsonb_array_length(j) <> 2 or not exists (select 1 from jsonb_array_elements(j) x where x ->> 'message' = 'Attendance 70.0%: your QA Post Matric SC renewal needs 75.0%') then raise exception 'FAIL portal-rule warning: %', j; end if;
  -- table rules: Finance readers see portal windows; a student does not
  perform pg_temp.rls(vw1); select count(*) into n from fin.scholarship_portal where org_id = f1;
  if n <> 1 then raise exception 'FAIL viewer sees % portal windows', n; end if;
  perform pg_temp.rls(us1); select count(*) into n from fin.scholarship_portal;
  if n <> 0 then raise exception 'FAIL student reads portal windows directly'; end if;
  perform pg_temp.su();

  -- ===================================================================================== nudges and the weekly notice
  perform pg_temp.act(ac1);
  pw2 := fin.scholarship_portal_save(f1, jsonb_build_object('portal', 'State portal', 'scheme_name', 'QA OBC Fee Aid', 'fy', '2026-27', 'apply_by', current_date + 3, 'categories', jsonb_build_array('obc')));
  perform pg_temp.su();
  n := public.scholarship_portal_nudge();
  select count(*) into k from comms.notification where student_id = st3 and title = 'State portal scholarship closes in 3 days';
  if n < 1 or k < 1 then raise exception 'FAIL nudge (sent %, st3 notices %)', n, k; end if;
  if exists (select 1 from comms.notification where student_id in (st1, st2, st3) and title like 'NSP scholarship closes%') then raise exception 'FAIL nudged a window that is not due today (7 days is; the student applied)'; end if;
  n := public.scholarship_portal_nudge();   -- the same day again: nothing new
  select count(*) into i from comms.notification where student_id = st3 and title = 'State portal scholarship closes in 3 days';
  if i <> k then raise exception 'FAIL nudge sent twice the same day'; end if;
  n := public.scholarship_warn_weekly();
  select count(distinct student_id) into k from comms.notification where title = 'Scholarship at risk' and student_id in (st1, st2, st3);
  if k <> 2 then raise exception 'FAIL weekly notice reached % students (wanted st1 and st2)', k; end if;

  -- ===================================================================================== grants
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
              where p.proname in ('_scholarship_standing', '_scholarship_pct', '_scholarship_checklist', '_scholarship_app_student', '_scholarship_check_one',
                                  '_scholarship_portal_students', '_scholarship_govt_in', '_scholarship_warnings', 'scholarship_warn_weekly', 'scholarship_portal_nudge')
                and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))) then
    raise exception 'FAIL an internal scholarship helper or job is open to signed-in people'; end if;
  if exists (select 1 from pg_proc p where p.proname in ('scholarship_scheme_rules', 'scholarship_renew', 'scholarship_check', 'scholarship_portal_save', 'scholarship_portal_desk',
                                                         'scholarship_warnings', 'scholarship_portals', 'scholarship_portal_report', 'scholarship_at_risk')
              and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('public', p.oid, 'execute'))) then
    raise exception 'FAIL a scholarship function is open to anon'; end if;
  raise notice 'test-0983 passed';
end $$;
