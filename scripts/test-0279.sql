-- Eternity HR phase 6 self-test (migration 0279): requisitions, openings, the public careers
-- page and its limits, candidates and panel isolation, interviews, offers and hiring, onboarding,
-- appraisal, promotion files, training, and the DPDP clean-up. Acts as real logins inside one
-- transaction. Run through scripts/dry-run.py with the migration (it rolls back). It calls
-- hr.run_purge(), which touches every organisation, so it must only be run rolled back.
-- Any failure raises 'FAIL ...'. Ends with a notice.
begin;

create or replace function pg_temp.denied(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  return true;
end $$;
grant execute on function pg_temp.denied(text) to public;

do $$
declare
  ua uuid; ub uuid; uc uuid;
  o1 uuid; o2 uuid; sub1 text; sub2 text;
  ea bigint; eb bigint; ec bigint; ed bigint;
  desig1 bigint; desig2 bigint; dept bigint; desigx bigint;
  rq1 bigint; rq2 bigint; op1 bigint; op2 bigint; op3 bigint; opx bigint;
  ap_a bigint; ap_b bigint; ap_c bigint; app_a bigint; app_b bigint; app_c bigint;
  iv_a bigint; iv_b bigint; ofr bigint; hired bigint; t_offer bigint; t_appr bigint; ob_t bigint;
  cyc bigint; rv_a bigint; rv_b bigint; rv_c bigint; goal_b bigint; goal_c bigint;
  pt bigint; pc1 bigint; pc2 bigint; pc3 bigint; pr bigint;
  tr1 bigint; k text;
  j jsonb; n int; txt text; r record; d date;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id into ub from auth.users where id <> ua order by created_at limit 1;
  select id into uc from auth.users where id not in (ua, ub) order by created_at limit 1;
  if uc is null then raise exception 'SETUP: need three logins on this project'; end if;

  insert into core.organisation (name, kind) values ('Sample — HR hiring one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample — HR hiring two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, uc, 'owner');
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head'), (o1, uc, 'payroll');
  insert into hr.designation (org_id, name) values (o2, 'Other organisation designation') returning id into desigx;
  sub1 := 'sample-hire-' || substr(md5(random()::text), 1, 8);
  sub2 := 'sample-hire-' || substr(md5(random()::text), 1, 8);
  insert into hr.settings (org_id, brand_name, sub_address) values (o1, 'Sample Hiring One', sub1), (o2, 'Sample Hiring Two', sub2);

  -- ============================================================ A. setup as the HR Head
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  insert into hr.department (org_id, name) values (o1, 'Physics') returning id into dept;
  insert into hr.designation (org_id, name) values (o1, 'Assistant Professor') returning id into desig1;
  insert into hr.designation (org_id, name) values (o1, 'Associate Professor') returning id into desig2;
  reset role;   -- (0282: logins are linked by the system, not by a signed-in caller)
  insert into hr.employee (org_id, code, full_name, user_id, date_of_joining, designation_id, department_id) values (o1, 'E1', 'Head Person', ua, '2015-06-01', desig1, dept) returning id into ea;
  insert into hr.employee (org_id, code, full_name, user_id, email, manager_id, date_of_joining, designation_id) values (o1, 'E2', 'Panel Person', ub, 'panel@example.org', ea, '2019-06-01', desig1) returning id into eb;
  insert into hr.employee (org_id, code, full_name, manager_id, date_of_joining) values (o1, 'E3', 'Reports To Panel', eb, '2024-06-01') returning id into ec;
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o1, 'E4', 'Other Colleague', '2023-06-01') returning id into ed;
  set local role authenticated;

  -- 1. standard templates, added once
  n := hr.seed_recruit_defaults(o1);
  if n < 5 then raise exception 'FAIL 1: standard templates not added (%)', n; end if;
  if hr.seed_recruit_defaults(o1) <> 0 then raise exception 'FAIL 1: standard templates added twice'; end if;
  select id into t_offer from hr.letter_template where org_id = o1 and kind = 'offer';
  select id into t_appr from hr.letter_template where org_id = o1 and kind = 'appraisal';
  select id into ob_t from hr.onboarding_template where org_id = o1;
  select id into pt from hr.promotion_template where org_id = o1 and format = 'api';
  if t_offer is null or t_appr is null or ob_t is null or pt is null then raise exception 'FAIL 1: a template is missing'; end if;
  if (select count(*) from hr.promotion_template where org_id = o1) <> 2 then raise exception 'FAIL 1: both promotion formats should exist'; end if;

  reset role;

  -- ============================================================ B. requisitions
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  rq1 := hr.raise_requisition(o1, 'Lecturer in Physics', dept, desig1, null, 2, 'permanent', 'teaching', 'Two lecturers retired', null);
  if pg_temp.denied(format('select hr.decide_requisition(%s, true, null)', rq1)) is not true then raise exception 'FAIL 2: the requester decided their own requisition'; end if;
  if (select count(*) from hr.requisition) <> 1 then raise exception 'FAIL 2: requester sees something else'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.raise_requisition(%L, ''x'', null, null, null, 1, ''permanent'', null, null, null)', o1)) is not true then
    raise exception 'FAIL 2: a payroll login raised a requisition';
  end if;
  if (select count(*) from hr.requisition) <> 0 then raise exception 'FAIL 2: payroll login reads requisitions'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- an opening cannot go live from an unapproved requisition
  insert into hr.opening (org_id, requisition_id, title, department_id, designation_id, description, status)
    values (o1, rq1, 'Lecturer in Physics', dept, desig1, 'Teach physics.', 'draft') returning id into op1;
  if pg_temp.denied(format('update hr.opening set status = ''open'' where id = %s', op1)) is not true then raise exception 'FAIL 3: opening went live without an approved requisition'; end if;
  perform hr.decide_requisition(rq1, true, 'Approved');
  update hr.opening set status = 'open' where id = op1;
  -- an organisation can insist on a requisition
  update hr.recruit_settings set require_requisition = true where org_id = o1;
  insert into hr.opening (org_id, title, description, status) values (o1, 'Lab assistant', 'Help in the lab.', 'draft') returning id into op2;
  if pg_temp.denied(format('update hr.opening set status = ''open'' where id = %s', op2)) is not true then raise exception 'FAIL 3: opening without requisition went live although required'; end if;
  update hr.recruit_settings set require_requisition = false where org_id = o1;
  update hr.opening set status = 'open' where id = op2;
  insert into hr.opening (org_id, title, description, status) values (o1, 'Internal post', 'Not for the careers page.', 'open') returning id into op3;
  update hr.opening set is_public = false where id = op3;
  -- the HR Head's own requisition can be decided by them when nobody else could
  rq2 := hr.raise_requisition(o1, 'Librarian', null, null, null, 1, 'permanent', 'non_teaching', null, null);
  perform hr.decide_requisition(rq2, false, 'Not now');
  reset role;

  -- other organisation's opening
  insert into hr.opening (org_id, title, description, status) values (o2, 'Secret post of org two', 'Hidden.', 'open') returning id into opx;

  -- ============================================================ C. public careers page
  set local role anon;
  if pg_temp.denied(format('select hr.public_careers(%L)', sub1)) is not true then raise exception 'FAIL 4: anon can open the careers function'; end if;
  if pg_temp.denied(format('select hr.public_apply(%L, %s, ''A'', ''a@example.org'', null, null, null, null, null, true, ''1.1.1.1'', null, null, null)', sub1, op1)) is not true then
    raise exception 'FAIL 4: anon can call the apply function';
  end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.public_careers(%L)', sub1)) is not true then raise exception 'FAIL 4: a signed-in user can call the careers function'; end if;
  reset role;

  set local role service_role;
  j := hr.public_careers(sub1);
  if j is null or j ->> 'name' <> 'Sample Hiring One' then raise exception 'FAIL 4: careers page missing'; end if;
  if jsonb_array_length(j -> 'openings') <> 2 then raise exception 'FAIL 4: careers page should list 2 public openings, got %', jsonb_array_length(j -> 'openings'); end if;
  txt := j::text;
  if txt ~* 'Secret post|Internal post|panel@example|applicant' then raise exception 'FAIL 4: careers page leaks data: %', left(txt, 300); end if;
  if hr.public_careers(sub2)::text ~* 'Lecturer in Physics' or hr.public_careers(sub2)::text !~ 'Secret post' then raise exception 'FAIL 4: organisations mixed up'; end if;
  if hr.public_careers('no-such-address') is not null then raise exception 'FAIL 4: unknown address returned data'; end if;
  if (hr.public_careers(sub1, op1) -> 'openings' -> 0 ->> 'description') <> 'Teach physics.' then raise exception 'FAIL 4: opening detail missing'; end if;
  if (hr.public_careers(sub1) -> 'openings' -> 0 ->> 'description') is not null then raise exception 'FAIL 4: list should not carry descriptions'; end if;

  -- applying: consent, limits, duplicates, trap, wrong post, wrong file key
  k := 'hr/' || o1 || '/recruit/' || gen_random_uuid() || '.pdf';
  j := hr.public_apply(sub1, op1, 'Alice Applicant', 'alice@example.org', '9999999999', 'Old College', 5, 'MSc Physics', 'Hello', false, '10.0.0.1', k, 'application/pdf', 1000);
  if j ->> 'error' is null then raise exception 'FAIL 5: applied without consent'; end if;
  j := hr.public_apply(sub1, op1, 'Alice Applicant', 'alice@example.org', '9999999999', 'Old College', 5, 'MSc Physics', 'Hello', true, '10.0.0.1', k, 'application/pdf', 1000);
  if (j ->> 'ok') is distinct from 'true' then raise exception 'FAIL 5: application refused: %', j; end if;
  app_a := (j ->> 'application_id')::bigint;
  j := hr.public_apply(sub1, op1, 'Alice Again', 'ALICE@example.org', null, null, null, null, null, true, '10.0.0.1', null, null, null);
  -- 0282: the same quiet answer as a new applicant (nothing reveals that the email applied), but no second application
  if (j ->> 'ok') is distinct from 'true' or j ? 'application_id' or (select count(*) from hr.application where opening_id = op1) <> 1 then raise exception 'FAIL 5: same person applied twice for the same post: %', j; end if;
  j := hr.public_apply(sub1, op1, 'Trap', 'trap@example.org', null, null, null, null, null, true, '10.0.0.1', null, null, null, 'http://spam');
  if (j ->> 'trap') is distinct from 'true' then raise exception 'FAIL 5: spam trap not honoured'; end if;
  j := hr.public_apply(sub1, op3, 'Bob Applicant', 'bob@example.org', null, null, null, null, null, true, '10.0.0.2', null, null, null);
  if j ->> 'error' is null then raise exception 'FAIL 5: applied to an internal post'; end if;
  j := hr.public_apply(sub1, opx, 'Bob Applicant', 'bob@example.org', null, null, null, null, null, true, '10.0.0.2', null, null, null);
  if j ->> 'error' is null then raise exception 'FAIL 5: applied to another organisation''s post through this address'; end if;
  j := hr.public_apply(sub1, op1, 'Bob Applicant', 'bob@example.org', null, null, null, null, null, true, '10.0.0.2', 'hr/' || o2 || '/recruit/x.pdf', 'application/pdf', 1000);
  if j ->> 'error' is null then raise exception 'FAIL 5: a file key from another organisation was accepted'; end if;
  j := hr.public_apply(sub1, op1, 'Bob Applicant', 'bob@example.org', null, null, null, null, null, true, '10.0.0.2', 'hr/' || o1 || '/recruit/y.pdf', 'application/pdf', 99999999);
  if j ->> 'error' is null then raise exception 'FAIL 5: an oversize resume was accepted'; end if;
  j := hr.public_apply(sub1, op1, 'Bob Applicant', 'bob@example.org', '8888888888', null, null, null, null, true, '10.0.0.2', null, null, null);
  if (j ->> 'ok') is distinct from 'true' then raise exception 'FAIL 5: Bob refused: %', j; end if;
  app_b := (j ->> 'application_id')::bigint;
  j := hr.public_apply(sub1, op2, 'Carol Applicant', 'carol@example.org', null, null, null, null, null, true, '10.0.0.3', null, null, null);
  app_c := (j ->> 'application_id')::bigint;
  -- the rate limit: five tries an hour from one address (10.0.0.1 has made 4 so far)
  j := hr.public_apply(sub1, op3, 'Dan', 'dan0@example.org', null, null, null, null, null, true, '10.0.0.1', null, null, null);
  j := hr.public_apply(sub1, op2, 'Dan', 'dan1@example.org', null, null, null, null, null, true, '10.0.0.1', null, null, null);
  if coalesce(j ->> 'error', '') !~ 'Too many' then raise exception 'FAIL 5: rate limit did not trip: %', j; end if;
  -- the raw address is never kept
  reset role;
  if exists (select 1 from hr.apply_attempt where ip_hash like '%10.0.0.%') then raise exception 'FAIL 5: raw address stored'; end if;
  -- a failed upload takes the fresh application back
  set local role service_role;
  perform hr.public_apply_abort(app_a);
  reset role;
  if exists (select 1 from hr.application where id = app_a) then raise exception 'FAIL 5: abort left the application'; end if;
  if exists (select 1 from hr.applicant where org_id = o1 and email = 'alice@example.org') then raise exception 'FAIL 5: abort left the applicant'; end if;
  -- Alice applies again for real (a different address)
  set local role service_role;
  j := hr.public_apply(sub1, op1, 'Alice Applicant', 'alice@example.org', '9999999999', 'Old College', 5, 'MSc Physics', 'Hello', true, '10.0.0.9', k, 'application/pdf', 1000);
  app_a := (j ->> 'application_id')::bigint;
  reset role;
  select applicant_id into ap_a from hr.application where id = app_a;
  select applicant_id into ap_b from hr.application where id = app_b;
  select applicant_id into ap_c from hr.application where id = app_c;
  if (select consent_at from hr.applicant where id = ap_a) is null or (select consent_text from hr.applicant where id = ap_a) is null then raise exception 'FAIL 5: consent not recorded'; end if;

  -- ============================================================ D. panel isolation, interviews
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.application where org_id = o1) <> 3 then raise exception 'FAIL 6: HR sees % applications', (select count(*) from hr.application where org_id = o1); end if;
  iv_a := hr.schedule_interview(app_a, 'interview', 'Round 1', now() + interval '2 days', 45, 'in_person', 'Room 4', array[eb]);
  iv_b := hr.schedule_interview(app_b, 'demo_lecture', 'Demo', now() + interval '3 days', 30, 'in_person', 'Hall', array[ed]);
  if (select stage from hr.application where id = app_a) <> 'interview' then raise exception 'FAIL 6: stage did not move on scheduling'; end if;
  if pg_temp.denied(format('select hr.schedule_interview(%s, ''interview'', null, now(), 30, ''online'', null, array[999999])', app_c)) is not true then raise exception 'FAIL 6: a stranger on the panel'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.application) <> 1 or (select count(*) from hr.applicant) <> 1 then
    raise exception 'FAIL 6: panel member sees % applications and % applicants (should be 1 and 1)', (select count(*) from hr.application), (select count(*) from hr.applicant);
  end if;
  if exists (select 1 from hr.applicant where id in (ap_b, ap_c)) then raise exception 'FAIL 6: panel member sees other candidates'; end if;
  if (select count(*) from hr.interview) <> 1 then raise exception 'FAIL 6: panel member sees other interviews'; end if;
  if (select count(*) from hr.offer) <> 0 or (select count(*) from hr.opening) <> 1 then raise exception 'FAIL 6: panel member sees offers or other openings'; end if;
  if pg_temp.denied(format('select hr.submit_feedback(%s, 7, ''yes'', ''x'')', iv_b)) is not true then raise exception 'FAIL 6: scored an interview they are not on'; end if;
  if pg_temp.denied(format('select hr.move_application(%s, ''rejected'', null)', app_a)) is not true then raise exception 'FAIL 6: panel member moved a candidate'; end if;
  if pg_temp.denied(format('select hr.submit_feedback(%s, 11, ''yes'', null)', iv_a)) is not true then raise exception 'FAIL 6: score above 10 accepted'; end if;
  perform hr.submit_feedback(iv_a, 8.5, 'yes', 'Strong on fundamentals');
  reset role;
  if (select status from hr.interview where id = iv_a) <> 'done' then raise exception 'FAIL 6: interview not marked done once all scored'; end if;

  -- a payroll login (no employee row) sees nothing of hiring, appraisal or promotion
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.application) + (select count(*) from hr.applicant) + (select count(*) from hr.interview) + (select count(*) from hr.interview_panel)
     + (select count(*) from hr.opening) + (select count(*) from hr.offer) <> 0 then raise exception 'FAIL 6: payroll login sees hiring data'; end if;
  if pg_temp.denied(format('select hr.submit_feedback(%s, 5, ''yes'', null)', iv_a)) is not true then raise exception 'FAIL 6: a login with no employee row scored an interview'; end if;
  if pg_temp.denied(format('select hr.move_application(%s, ''rejected'', null)', app_a)) is not true then raise exception 'FAIL 6: payroll moved a candidate'; end if;
  reset role;

  -- HR sees every score; a panel member only their own
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select score from hr.interview_panel where interview_id = iv_a and employee_id = eb) <> 8.5 then raise exception 'FAIL 6: HR cannot read the score'; end if;

  -- ============================================================ E. offer, hire
  perform hr.move_application(app_a, 'selected', null);
  if pg_temp.denied(format('select hr.hire_candidate(1, ''E9'')')) is not true then raise exception 'FAIL 7: hire with no offer'; end if;
  ofr := hr.issue_offer(app_a, t_offer, hr.today() + 20, '6.5 lakh a year', hr.today() + 10, desig1, dept, null, 'probation', 'teaching', 'aided', '{}'::jsonb);
  if (select stage from hr.application where id = app_a) <> 'offered' then raise exception 'FAIL 7: stage after offer'; end if;
  if (select body from hr.offer where id = ofr) !~ 'Alice Applicant' or (select body from hr.offer where id = ofr) ~ '\{\{' then raise exception 'FAIL 7: offer letter not filled'; end if;
  if (select body from hr.offer where id = ofr) !~ '6.5 lakh' then raise exception 'FAIL 7: offer missing the package'; end if;
  if pg_temp.denied(format('select hr.hire_candidate(%s, ''E9'')', ofr)) is not true then raise exception 'FAIL 7: hired before acceptance'; end if;
  if pg_temp.denied(format('select hr.issue_offer(%s, %s, hr.today() + 20, null, null, null, null, null, null, null, null)', app_a, t_offer)) is not true then raise exception 'FAIL 7: second live offer'; end if;
  if pg_temp.denied(format('select hr.issue_offer(%s, %s, hr.today() + 20, null, null, null, null, null, null, null, null)', app_b, t_offer)) is not true then raise exception 'FAIL 7: offer to someone not selected'; end if;
  if pg_temp.denied(format('select hr.issue_offer(%s, %s, hr.today() + 20, null, null, %s, null, null, null, null, null)', app_b, t_offer, desigx)) is not true then raise exception 'FAIL E: offer with another organisation''s designation'; end if;
  perform hr.decide_offer(ofr, 'accepted');
  if pg_temp.denied(format('select hr.hire_candidate(%s, ''E1'')', ofr)) is not true then raise exception 'FAIL 7: duplicate employee code accepted'; end if;
  hired := hr.hire_candidate(ofr, 'E9', eb, ob_t);
  if (select full_name from hr.employee where id = hired) <> 'Alice Applicant' or (select email from hr.employee where id = hired) <> 'alice@example.org'
     or (select date_of_joining from hr.employee where id = hired) <> hr.today() + 20 or (select designation_id from hr.employee where id = hired) <> desig1
     or (select employment_type from hr.employee where id = hired) <> 'probation' or (select phone from hr.employee where id = hired) <> '9999999999' then
    raise exception 'FAIL 7: the employee was not made from the offer';
  end if;
  if (select count(*) from hr.service_event where employee_id = hired and kind = 'joined') <> 1 then raise exception 'FAIL 7: expected exactly one joined entry'; end if;
  if (select stage from hr.application where id = app_a) <> 'hired' or (select hired_employee_id from hr.application where id = app_a) <> hired then raise exception 'FAIL 7: application not marked hired'; end if;
  if (select count(*) from hr.onboarding_task where employee_id = hired) <> 14 then raise exception 'FAIL 7: onboarding not started on hiring'; end if;
  if pg_temp.denied(format('select hr.hire_candidate(%s, ''E10'')', ofr)) is not true then raise exception 'FAIL 7: hired twice'; end if;
  if pg_temp.denied(format('select hr.move_application(%s, ''rejected'', null)', app_a)) is not true then raise exception 'FAIL 7: moved a hired candidate'; end if;
  -- declining an offer closes the candidate
  perform hr.move_application(app_b, 'selected', null);
  declare o2x bigint; begin
    if pg_temp.denied(format('select hr.issue_offer(%s, %s, hr.today() + 30, null, null, %s, null, null, null, null, null)', app_b, t_offer, desigx)) is not true then raise exception 'FAIL E: offer with another organisation''s designation'; end if;
    o2x := hr.issue_offer(app_b, t_offer, hr.today() + 30, null, null, null, null, null, 'permanent', null, null, '{}'::jsonb);
    perform hr.decide_offer(o2x, 'declined');
  end;
  if (select stage from hr.application where id = app_b) <> 'withdrawn' then raise exception 'FAIL 7: declined offer did not close the candidate'; end if;
  reset role;

  -- ============================================================ F. onboarding
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.start_onboarding(eb, ob_t) <> 14 then raise exception 'FAIL 8: tasks not created'; end if;
  if pg_temp.denied(format('select hr.start_onboarding(%s, %s)', eb, ob_t)) is not true then raise exception 'FAIL 8: checklist started twice'; end if;
  if (select due_on from hr.onboarding_task where employee_id = eb and title like 'Upload an ID%') <> '2019-06-08'::date then raise exception 'FAIL 8: due date is not joining + 7'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- own 14 tasks, plus the two the new joiner's manager must do
  if (select count(*) from hr.onboarding_task) <> 16 then raise exception 'FAIL 8: employee sees % tasks', (select count(*) from hr.onboarding_task); end if;
  select id into pr from hr.onboarding_task where employee_id = eb and title = 'Check your details in My profile';
  perform hr.set_task(pr, 'done', 'checked');
  select id into pr from hr.onboarding_task where employee_id = eb and title = 'Upload an ID proof';
  if pg_temp.denied(format('select hr.set_task(%s, ''done'', null)', pr)) is not true then raise exception 'FAIL 8: a document task done without the document'; end if;
  select id into pr from hr.onboarding_task where employee_id = eb and assignee_role = 'hr' limit 1;
  if pg_temp.denied(format('select hr.set_task(%s, ''done'', null)', pr)) is not true then raise exception 'FAIL 8: an employee finished an HR task'; end if;
  select id into pr from hr.onboarding_task where employee_id = eb and assignee_role = 'employee' limit 1;
  if pg_temp.denied(format('select hr.set_task(%s, ''skipped'', null)', pr)) is not true then raise exception 'FAIL 8: an employee skipped a task'; end if;
  -- a manager sees and finishes the tasks given to them for a new joiner
  select id into pr from hr.onboarding_task where employee_id = hired and assignee_role = 'manager' limit 1;
  perform hr.set_task(pr, 'done', null);
  reset role;
  insert into hr.document (org_id, employee_id, kind, title, storage_key)
    values (o1, eb, 'id_proof', 'Aadhaar', 'hr/' || o1 || '/' || eb || '/' || gen_random_uuid() || '.pdf');
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into pr from hr.onboarding_task where employee_id = eb and title = 'Upload an ID proof';
  perform hr.set_task(pr, 'done', null);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.onboarding_task) <> 0 then raise exception 'FAIL 8: payroll login sees onboarding tasks'; end if;
  reset role;

  -- ============================================================ G. appraisal
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.review_cycle (org_id, name, period_start, period_end, scale_max, rating_labels, use_reviewer)
    values (o1, 'Sample 2026', '2026-04-01', '2027-03-31', 5, array['Needs improvement', 'Partly meets', 'Meets', 'Exceeds', 'Outstanding'], false) returning id into cyc;
  if pg_temp.denied(format('update hr.review_cycle set stage = ''closed'' where id = %s', cyc)) is not true then raise exception 'FAIL 9: stage changed directly'; end if;
  n := hr.start_cycle_reviews(cyc);
  if n <> 5 then raise exception 'FAIL 9: expected 5 reviews, got %', n; end if;
  if hr.start_cycle_reviews(cyc) <> 0 then raise exception 'FAIL 9: reviews made twice'; end if;
  select id into rv_a from hr.review where cycle_id = cyc and employee_id = ea;
  select id into rv_b from hr.review where cycle_id = cyc and employee_id = eb;
  select id into rv_c from hr.review where cycle_id = cyc and employee_id = ec;
  if (select reviewer_id from hr.review where id = rv_b) <> ea or (select reviewer_id from hr.review where id = rv_c) <> eb then raise exception 'FAIL 9: reviewers not taken from managers'; end if;
  if pg_temp.denied(format('select hr.set_reviewers(%s, %s, null)', rv_b, eb)) is not true then raise exception 'FAIL 9: reviewing themselves'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  goal_b := hr.save_goal(cyc, eb, null, 'Publish two papers', null, '2 papers', 60);
  if pg_temp.denied(format('select hr.save_goal(%s, %s, null, ''Too much'', null, null, 50)', cyc, eb)) is not true then raise exception 'FAIL 9: weights above 100'; end if;
  if pg_temp.denied(format('select hr.save_goal(%s, %s, null, ''For the head'', null, null, 10)', cyc, ea)) is not true then raise exception 'FAIL 9: goal set for someone else'; end if;
  goal_c := hr.save_goal(cyc, ec, null, 'Run the lab', null, null, 100);   -- as EC's manager
  if (select count(*) from hr.review) <> 2 then raise exception 'FAIL 9: a manager sees reviews other than their team''s'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.set_cycle_stage(cyc, 'self');
  if pg_temp.denied(format('select hr.set_cycle_stage(%s, ''goals'')', cyc)) is not true then raise exception 'FAIL 9: cycle moved back'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.save_goal(%s, %s, null, ''Late'', null, null, 5)', cyc, eb)) is not true then raise exception 'FAIL 9: goal added after goals closed'; end if;
  perform hr.save_self_review(cyc, jsonb_build_object(goal_b::text, jsonb_build_object('score', 4, 'comment', 'Did one')), 4, 'A good year', true);
  if pg_temp.denied(format('select hr.save_self_review(%s, ''{}''::jsonb, 3, null, true)', cyc)) is not true then raise exception 'FAIL 9: self review changed after submit'; end if;
  reset role;
  update hr.review set self_at = now(), self_rating = 3 where id = rv_c;   -- the person under review has no login here

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.set_cycle_stage(cyc, 'manager');
  perform hr.save_manager_review(rv_b, jsonb_build_object(goal_b::text, jsonb_build_object('score', 3, 'comment', 'One paper')), 3, 'Solid but one paper short', false);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.save_manager_review(rv_c, jsonb_build_object(goal_c::text, jsonb_build_object('score', 5)), 5, 'Excellent', false);
  if pg_temp.denied(format('select hr.save_manager_review(%s, ''{}''::jsonb, 4, null, false)', rv_b)) is not true then raise exception 'FAIL 9: reviewed their own manager''s file/their own review'; end if;
  -- before the review is final the employee sees only their own side
  j := hr.my_reviews(o1);
  if jsonb_array_length(j) <> 1 or (j -> 0 ->> 'mgr_rating') is not null or (j -> 0 ->> 'final_rating') is not null then raise exception 'FAIL 9: employee sees the manager side early: %', j; end if;
  if exists (select 1 from hr.goal_rating gr join hr.goal g on g.id = gr.goal_id where g.employee_id = eb) then raise exception 'FAIL 9: employee reads manager goal ratings early'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.set_cycle_stage(cyc, 'calibration');
  perform hr.calibrate(rv_b, 4, 'Meets expectations overall', 'Raised after calibration');
  if pg_temp.denied(format('select hr.calibrate(%s, 3, null, null)', rv_a)) is not true then raise exception 'FAIL E: HR calibrated their own appraisal'; end if;
  if (select note from hr.review_calibration where review_id = rv_b) is distinct from 'Raised after calibration' then raise exception 'FAIL E: calibration note not kept in its own table'; end if;
  perform hr.set_cycle_stage(cyc, 'closed');
  if (select final_rating from hr.review where id = rv_b) <> 4 or (select final_rating from hr.review where id = rv_c) <> 5 then raise exception 'FAIL 9: final ratings'; end if;
  if (select count(*) from hr.review where cycle_id = cyc and status <> 'final') <> 0 then raise exception 'FAIL 9: closing left open reviews'; end if;
  n := hr.issue_appraisal_letters(cyc, t_appr);
  if n < 2 then raise exception 'FAIL 9: appraisal letters not made (%)', n; end if;
  if (select body from hr.letter where id = (select letter_id from hr.review where id = rv_b)) !~ 'Meets expectations overall' then raise exception 'FAIL 9: appraisal letter text'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.my_reviews(o1);
  if (j -> 0 ->> 'final_rating')::numeric <> 4 or (j -> 0 ->> 'mgr_rating')::numeric <> 3 or (j -> 0 ->> 'letter_id') is null then raise exception 'FAIL 9: final view for the employee: %', j; end if;
  if not exists (select 1 from hr.goal_rating gr join hr.goal g on g.id = gr.goal_id where g.employee_id = eb) then raise exception 'FAIL 9: employee cannot read goal ratings after final'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.review) + (select count(*) from hr.goal) + (select count(*) from hr.goal_rating) <> 0 then raise exception 'FAIL 9: payroll login sees appraisal data'; end if;
  reset role;

  -- ============================================================ H. promotion files
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update hr.promotion_template set min_years = 3, from_level = 'Assistant Professor', to_level = 'Associate Professor' where id = pt;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := hr.promotion_eligibility(eb, pt);
  if (j ->> 'eligible')::boolean is not true then raise exception 'FAIL 10: not eligible: %', j; end if;
  pc1 := hr.open_promotion_case(eb, pt, null);
  if pg_temp.denied(format('select hr.open_promotion_case(%s, %s, null)', eb, pt)) is not true then raise exception 'FAIL 10: two open files for one person'; end if;
  if pg_temp.denied(format('select hr.open_promotion_case(%s, %s, null)', ea, pt)) is not true then raise exception 'FAIL 10: opened a file for someone else'; end if;
  if pg_temp.denied(format('select hr.submit_promotion_case(%s)', pc1)) is not true then raise exception 'FAIL 10: submitted an empty file'; end if;
  perform hr.save_promotion_claims(pc1, '{"cat1":{"score":80},"cat2":{"score":20},"cat3":{"score":12}}'::jsonb, '{"0":true}'::jsonb);
  perform hr.add_promotion_evidence(pc1, 'cat1', 'Course feedback', 'hr/' || o1 || '/promo/' || pc1 || '/' || gen_random_uuid() || '.pdf', 'application/pdf', 1000);
  if pg_temp.denied(format('select hr.add_promotion_evidence(%s, null, ''Bad'', ''hr/%s/promo/0/x.pdf'', ''application/pdf'', 1)', pc1, o1)) is not true then raise exception 'FAIL 10: evidence key for another file accepted'; end if;
  perform hr.submit_promotion_case(pc1);
  if pg_temp.denied(format('select hr.send_to_committee(%s)', pc1)) is not true then raise exception 'FAIL 10: an employee sent their file to the committee'; end if;
  if pg_temp.denied(format('select hr.record_promotion_outcome(%s, true, hr.today(), ''X'', null, null, null)', pc1)) is not true then raise exception 'FAIL 10: an employee approved their own promotion'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.assign_committee(%s, 1, %s)', pc1, eb)) is not true then raise exception 'FAIL 10: the claimant on their own committee'; end if;
  if pg_temp.denied(format('select hr.send_to_committee(%s)', pc1)) is not true then raise exception 'FAIL 10: sent with no committee'; end if;
  perform hr.assign_committee(pc1, 1, ea);
  perform hr.assign_committee(pc1, 2, ea);
  perform hr.assign_committee(pc1, 3, ea);
  perform hr.send_to_committee(pc1);
  if pg_temp.denied(format('select hr.record_promotion_outcome(%s, true, hr.today(), ''X'', null, null, null)', pc1)) is not true then raise exception 'FAIL 10: approved before the committee recommended'; end if;
  select id into pr from hr.promotion_review where case_id = pc1 and stage_no = 1;
  perform hr.decide_promotion_review(pr, 'recommend', 'Good record');
  if (select current_stage from hr.promotion_case where id = pc1) <> 2 then raise exception 'FAIL 10: did not move to stage 2'; end if;
  if pg_temp.denied(format('select hr.decide_promotion_review(%s, ''recommend'', null)', pr)) is not true then raise exception 'FAIL 10: decided a past stage again'; end if;
  select id into pr from hr.promotion_review where case_id = pc1 and stage_no = 2;
  perform hr.decide_promotion_review(pr, 'recommend', null);
  select id into pr from hr.promotion_review where case_id = pc1 and stage_no = 3;
  perform hr.decide_promotion_review(pr, 'recommend', null);
  if (select status from hr.promotion_case where id = pc1) <> 'recommended' then raise exception 'FAIL 10: not recommended after the last stage'; end if;
  perform hr.record_promotion_outcome(pc1, true, hr.today(), 'ORD/2026/01', 'Approved by the governing body', desig2, 'Level 12');
  if (select status from hr.promotion_case where id = pc1) <> 'approved' or (select pay_revision_status from hr.promotion_case where id = pc1) <> 'draft'
     or (select new_pay_level from hr.promotion_case where id = pc1) <> 'Level 12' then raise exception 'FAIL 10: case not approved with a pay hook'; end if;
  if (select count(*) from hr.service_event where employee_id = eb and kind = 'promoted' and order_ref = 'ORD/2026/01' and to_value = 'Associate Professor') <> 1 then
    raise exception 'FAIL 10: the promotion did not reach the service book';
  end if;
  if (select designation_id from hr.employee where id = eb) <> desig2 then raise exception 'FAIL 10: designation not updated'; end if;
  -- years in level now count from the promotion
  if (hr.promotion_eligibility(eb, pt) ->> 'eligible')::boolean is not false then raise exception 'FAIL 10: still eligible straight after a promotion'; end if;

  -- the HR Head's own file: a committee member sees it, nobody else's; and the Head cannot decide it
  pc2 := hr.open_promotion_case(ea, pt, null);
  perform hr.save_promotion_claims(pc2, '{"cat1":{"score":90},"cat2":{"score":30},"cat3":{"score":40}}'::jsonb, '{}'::jsonb);
  perform hr.submit_promotion_case(pc2);
  perform hr.assign_committee(pc2, 1, eb);
  perform hr.assign_committee(pc2, 2, eb);
  perform hr.assign_committee(pc2, 3, eb);
  perform hr.send_to_committee(pc2);
  pc3 := hr.open_promotion_case(ed, pt, 'Special case approved by the head');
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.promotion_case where id = pc2) <> 1 then raise exception 'FAIL 10: committee member cannot see their file'; end if;
  if exists (select 1 from hr.promotion_case where id = pc3) then raise exception 'FAIL 10: committee member sees an unassigned file'; end if;
  if (select count(*) from hr.promotion_review) <> 3 then raise exception 'FAIL 10: committee member sees others'' reviews'; end if;
  select id into pr from hr.promotion_review where case_id = pc2 and stage_no = 1;
  if pg_temp.denied(format('select hr.decide_promotion_review(%s, ''not_recommend'', null)', pr)) is not true then raise exception 'FAIL 10: rejection without a reason'; end if;
  perform hr.decide_promotion_review(pr, 'not_recommend', 'Research output is thin');
  if (select status from hr.promotion_case where id = pc2) <> 'rejected' then raise exception 'FAIL 10: a majority against did not end the file'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.record_promotion_outcome(%s, false, hr.today(), null, null, null, null)', pc2)) is not true then raise exception 'FAIL 10: HR Head decided their own file'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.promotion_case) + (select count(*) from hr.promotion_evidence) + (select count(*) from hr.promotion_review) <> 0 then raise exception 'FAIL 10: payroll login sees promotion files'; end if;
  reset role;

  -- ============================================================ I. training
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into hr.training (org_id, employee_id, title, kind, provider, from_date, to_date, hours)
    values (o1, eb, 'FDP on outcome based education', 'fdp', 'State university', '2026-05-04', '2026-05-09', 36) returning id into tr1;
  if pg_temp.denied(format($f$insert into hr.training (org_id, employee_id, title, from_date) values (%L, %s, 'For someone else', '2026-01-01')$f$, o1, ea)) is not true then raise exception 'FAIL 11: training added for someone else'; end if;
  if pg_temp.denied(format($f$insert into hr.training (org_id, employee_id, title, from_date, verified_at) values (%L, %s, 'Self verified', '2026-01-01', now())$f$, o1, eb)) is not true then raise exception 'FAIL 11: self-verified training'; end if;
  if pg_temp.denied(format($f$insert into hr.training (org_id, employee_id, title, from_date, certificate_key) values (%L, %s, 'Bad key', '2026-01-01', 'hr/%s/%s/x.pdf')$f$, o1, eb, o1, ea)) is not true then raise exception 'FAIL 11: certificate key of another person'; end if;
  update hr.training set hours = 40 where id = tr1;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.verify_training(tr1, true);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update hr.training set hours = 99 where id = tr1;
  get diagnostics n = row_count;
  if n <> 0 or (select hours from hr.training where id = tr1) <> 40 then raise exception 'FAIL 11: edited verified training'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select count(*) from hr.training) <> 0 then raise exception 'FAIL 11: payroll login sees training'; end if;
  reset role;

  -- ============================================================ J. retention, erase, files, lapsed plan
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update hr.recruit_settings set retention_months = 1 where org_id = o1;
  reset role;
  -- Carol: rejected two months ago, with a file; Bob: rejected just now
  update hr.application set resume_key = 'hr/' || o1 || '/recruit/carol.pdf', stage = 'rejected', stage_changed_at = now() - interval '70 days' where id = app_c;
  update hr.application set stage = 'rejected', stage_changed_at = now() where id = app_b;
  update hr.applicant set created_at = now() - interval '70 days' where id = ap_c;
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if pg_temp.denied(format('select hr.purge_now(%L)', o1)) is not true then raise exception 'FAIL 12: purge run by a non-HR login'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  n := hr.purge_now(o1);
  if n < 1 then raise exception 'FAIL 12: nothing purged'; end if;
  if exists (select 1 from hr.application where id = app_c) or exists (select 1 from hr.applicant where id = ap_c) then raise exception 'FAIL 12: old rejected candidate kept'; end if;
  if not exists (select 1 from hr.application where id = app_b) then raise exception 'FAIL 12: a recent rejection was purged'; end if;
  if not exists (select 1 from hr.application where id = app_a) then raise exception 'FAIL 12: a hired candidate was purged'; end if;
  if 'hr/' || o1 || '/recruit/carol.pdf' <> all (hr.pending_purge(o1)) then raise exception 'FAIL 12: file not queued for deletion'; end if;
  perform hr.ack_purge(o1, array['hr/' || o1 || '/recruit/carol.pdf']);
  if cardinality(hr.pending_purge(o1)) <> 0 then raise exception 'FAIL 12: queue not cleared'; end if;
  -- erase on request
  perform hr.erase_applicant(ap_b);
  if exists (select 1 from hr.applicant where id = ap_b) or exists (select 1 from hr.application where id = app_b) then raise exception 'FAIL 12: erase left rows'; end if;
  perform hr.erase_applicant(ap_a);
  if 'hr/' || o1 || '/recruit/' || split_part(k, '/recruit/', 2) <> all (hr.pending_purge(o1)) then raise exception 'FAIL 12: erased resume not queued'; end if;
  if (select hired_employee_id from hr.application where id = app_a) is not null then null; end if;
  if not exists (select 1 from hr.employee where id = hired) then raise exception 'FAIL 12: erasing the candidate removed the employee'; end if;
  reset role;
  -- the audit log keeps structure, never candidate names
  if not exists (select 1 from hr.access_event where org_id = o1 and entity = 'opening') then raise exception 'FAIL 13: openings not in the access log'; end if;
  if exists (select 1 from hr.access_event where org_id = o1 and entity = 'applicant') then raise exception 'FAIL 13: candidates in the access log'; end if;
  if exists (select 1 from hr.access_event where org_id = o1 and (label ilike '%alice%' or label ilike '%bob%' or label ilike '%carol%') and entity not in ('employee')) then
    raise exception 'FAIL 13: a candidate name reached the access log';
  end if;

  -- a lapsed organisation is still cleaned up, and the clean-up of other organisations is not stopped
  set local role service_role;
  j := hr.public_apply(sub1, op1, 'Late Larry', 'larry@example.org', null, null, null, null, null, true, '10.0.0.77', null, null, null);
  reset role;
  select applicant_id into ap_c from hr.application where opening_id = op1 and applicant_id in (select id from hr.applicant where email = 'larry@example.org');
  update hr.application set stage = 'rejected', stage_changed_at = now() - interval '90 days' where applicant_id = ap_c;
  update core.subscription set status = 'paused' where org_id = o1 and product_code = 'hr';
  if hr.run_purge() < 1 then raise exception 'FAIL 14: the clean-up skipped a lapsed organisation'; end if;
  if exists (select 1 from hr.applicant where id = ap_c) then raise exception 'FAIL 14: lapsed organisation kept an expired candidate'; end if;
  set local role service_role;
  if hr.public_careers(sub1) is not null then raise exception 'FAIL 14: careers page open on a lapsed plan'; end if;
  reset role;
  update core.subscription set status = 'active' where org_id = o1 and product_code = 'hr';

  -- write guards on, public functions closed to everyone but the service
  if (select count(*) from pg_trigger where tgname = 'write_guard' and tgrelid in ('hr.requisition'::regclass, 'hr.opening'::regclass, 'hr.applicant'::regclass,
        'hr.application'::regclass, 'hr.offer'::regclass, 'hr.review'::regclass, 'hr.promotion_case'::regclass, 'hr.training'::regclass, 'hr.onboarding_task'::regclass)) <> 9 then
    raise exception 'FAIL 15: a write guard is missing';
  end if;
  -- 0311 added two arguments (source tag, answers) to hr.public_apply
  if has_function_privilege('anon', 'hr.public_apply(text,bigint,text,text,text,text,numeric,text,text,boolean,text,text,text,bigint,text,text,jsonb)', 'execute')
     or has_function_privilege('authenticated', 'hr.run_purge()', 'execute') or has_function_privilege('anon', 'hr.hire_candidate(bigint,text,bigint,bigint)', 'execute') then
    raise exception 'FAIL 15: a function is open to the wrong role';
  end if;

  -- ============================================================ K. clean-up cascades
  delete from core.organisation where id in (o1, o2);
  select count(*) into n from (
    select org_id from hr.requisition where org_id in (o1, o2) union all select org_id from hr.opening where org_id in (o1, o2)
    union all select org_id from hr.application where org_id in (o1, o2) union all select org_id from hr.applicant where org_id in (o1, o2)
    union all select org_id from hr.interview where org_id in (o1, o2) union all select org_id from hr.offer where org_id in (o1, o2)
    union all select org_id from hr.onboarding_task where org_id in (o1, o2) union all select org_id from hr.review where org_id in (o1, o2)
    union all select org_id from hr.goal where org_id in (o1, o2) union all select org_id from hr.promotion_case where org_id in (o1, o2)
    union all select org_id from hr.training where org_id in (o1, o2) union all select org_id from hr.recruit_settings where org_id in (o1, o2)) x;
  if n <> 0 then raise exception 'FAIL 16: % rows left after the organisation was removed', n; end if;

  raise notice 'HR_0279_TEST_PASSED';
end $$;

rollback;
