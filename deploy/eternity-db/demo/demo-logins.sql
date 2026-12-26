-- The one-click demo sign-in list (src/app/sandbox on <any>-sbx.campustwin.org/sandbox), one login per role, from the QA group
-- "Vidyanidhi Education Group (QA)" copied from live. Run by demo.sh after after-seed.sql (seed, or `demo.sh logins`).
-- Only .test QA / demo addresses are written here; the platform owner, the main admin and the IT coordinator are looked up, so no
-- personal address is kept in the repository. A row whose login does not exist in the copy is left out.
-- host: "console", "finance", "hrms", "ops", "desk", "alumni", "placement", "admissions" or an institution's slug; the app adds "-sbx".
-- email '' = no sign-in, the button only opens the page (the gate tablet is set up with a one-time code, not a login).
\set ON_ERROR_STOP on
begin;
delete from sandbox.demo_login;

-- The console team (1001): one demo staff login per role, demo only (.test addresses, never on live), so each role can be tried
-- from the one-click list. Customer success and Onboarding get a QA institution each; Sales and CSM a QA lead.
do $team$
declare r record; v_uid uuid; v_mid bigint; v_off bigint; v_school bigint;
begin
  if to_regclass('console.member') is null then return; end if;
  for r in select * from (values
      ('admin', 'Demo Admin', 'console-admin@demo.campustwin.test', null::text),
      ('sales', 'Demo Sales', 'console-sales@demo.campustwin.test', null),
      ('csm', 'Demo Customer Success', 'console-csm@demo.campustwin.test', 'qa-vcc-jaipur'),
      ('onboarding', 'Demo Onboarding', 'console-onboarding@demo.campustwin.test', 'qa-vps-jaipur'),
      ('billing', 'Demo Billing', 'console-billing@demo.campustwin.test', null),
      ('support', 'Demo Support', 'console-support@demo.campustwin.test', null),
      ('readonly', 'Demo Read-only', 'console-readonly@demo.campustwin.test', null)) t(role, name, email, school) loop
    select id into v_uid from auth.users where lower(email) = r.email;
    if v_uid is null then
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', r.email, now(),
              '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', r.name), now(), now());
    end if;
    -- the sign-in service reads these as text: never null
    update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
           email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
           email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
           phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
     where lower(email) = r.email;
    insert into console.member (email, full_name, added_by, discount_limit) values (r.email, r.name, 'demo logins', case when r.role = 'sales' then 5 end)
    on conflict (email) do update set status = 'active', full_name = excluded.full_name, removed_at = null, removed_by = null, removed_note = null
    returning id into v_mid;
    delete from console.member_role where member_id = v_mid;
    insert into console.member_role (member_id, role) values (v_mid, r.role);
    perform console._sync(v_mid);
    select officer_id into v_off from console.member where id = v_mid;
    if r.school is not null and v_off is not null then
      select id into v_school from public.school where slug = r.school;
      if v_school is not null then insert into public.support_assignment (officer_id, school_id) values (v_off, v_school) on conflict do nothing; end if;
    end if;
    if r.role in ('sales', 'csm') and v_off is not null and not exists (select 1 from sales.lead where owner_officer_id = v_off) then
      insert into sales.lead (institution, inst_type, city, state, campuses, students, contact_name, contact_email, owner_officer_id, status, source, name_key, created_by)
      values ('Demo ' || r.name || ' College', 'college', 'Jaipur', 'Rajasthan', 1, 1200, 'Demo Contact', 'contact@demo-lead.campustwin.test', v_off, 'new', 'manual',
              regexp_replace(lower('Demo ' || r.name || ' College'), '[^a-z0-9]', '', 'g'), 'demo logins');
    end if;
  end loop;
end $team$;

-- The exam cell's own login at a college (1004: in colleges and universities the exam cell is its own office), demo only: a
-- position account examcell@ on the college's official domain holding the campus title "Exam Cell" (exams_head access), made
-- the way Settings > Roles and positions makes it (public.exam_cell_account_create), plus its sign-in.
do $ec$
declare v_school bigint; v_staff bigint; v_title bigint; v_uid uuid; v_email text := 'examcell@qa-vcs-udaipur.qa.campustwin.test';
begin
  select id into v_school from public.school where slug = 'qa-vcs-udaipur';
  if v_school is null or to_regprocedure('public.exam_cell_account_create(text, text)') is null then return; end if;
  select id into v_title from public.position_title where school_id = v_school and lower(name) = 'exam cell';
  if v_title is null then
    insert into public.position_title (school_id, name, access_type, scope_level, active, sort) values (v_school, 'Exam Cell', 'exams_head', 'campus', true, 15) returning id into v_title;
  end if;
  select id into v_staff from public.staff where school_id = v_school and lower(email) = v_email;
  if v_staff is null then
    insert into public.staff (school_id, full_name, email, role) values (v_school, 'Exam Cell', v_email, 'support') returning id into v_staff;
  end if;
  if not exists (select 1 from public.staff_position where staff_id = v_staff and title_id = v_title and ends_on is null) then
    insert into public.staff_position (school_id, staff_id, title_id) values (v_school, v_staff, v_title);
  end if;
  select id into v_uid from auth.users where lower(email) = v_email;
  if v_uid is null then
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_email, now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', 'Exam Cell'), now(), now()) returning id into v_uid;
  end if;
  update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
         email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
         email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
         phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
   where id = v_uid;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (v_uid, 'staff', 'Exam Cell', v_school, v_staff)
  on conflict (id) do update set role = 'staff', school_id = excluded.school_id, staff_id = excluded.staff_id;
end $ec$;

-- Eternity Admissions (1040-1047), demo only: an Admissions organisation for Vidyanidhi College of Commerce, Jaipur in the QA account,
-- with position accounts on the college's official domain (admissions@ = head, counsellor1@ and counsellor2@, verification@), four
-- programmes, the standard sources and a round-robin rule. No enquiries are made up: try the public form (Set-up, Enquiry form) or New enquiry.
do $adm$
declare v_acc uuid; v_org uuid; r record; v_uid uuid; v_dom text := 'qa-vcc-jaipur.qa.campustwin.test'; v_c1 uuid; v_c2 uuid; v_fin uuid;
begin
  if to_regclass('adm.settings') is null then return; end if;
  select id into v_acc from core.institution_account where name like 'Vidyanidhi Education Group%' order by created_at limit 1;
  if v_acc is null then return; end if;
  for r in select * from (values ('admissions', 'Admissions Office'), ('counsellor1', 'Counsellor 1'), ('counsellor2', 'Counsellor 2'),
                                 ('verification', 'Document Verification')) t(local, name) loop
    select id into v_uid from auth.users where lower(email) = r.local || '@' || v_dom;
    if v_uid is null then
      insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
      values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', r.local || '@' || v_dom, now(),
              '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', r.name), now(), now());
    end if;
    update auth.users set confirmation_token = coalesce(confirmation_token, ''), recovery_token = coalesce(recovery_token, ''),
           email_change_token_new = coalesce(email_change_token_new, ''), email_change = coalesce(email_change, ''),
           email_change_token_current = coalesce(email_change_token_current, ''), phone_change = coalesce(phone_change, ''),
           phone_change_token = coalesce(phone_change_token, ''), reauthentication_token = coalesce(reauthentication_token, '')
     where lower(email) = r.local || '@' || v_dom;
  end loop;
  select s.org_id into v_org from core.subscription s join core.organisation o on o.id = s.org_id
   where s.product_code = 'admissions' and o.account_id = v_acc order by s.created_at limit 1;
  if v_org is null then
    v_org := adm.signup_organisation('Vidyanidhi College of Commerce, Jaipur', 'college', 'admissions@' || v_dom);
    perform core.account_move_org(v_org, v_acc, 'demo logins');
    update core.subscription set trial_ends_at = now() + interval '365 days' where org_id = v_org and product_code = 'admissions';
  end if;
  select id into v_c1 from auth.users where lower(email) = 'counsellor1@' || v_dom;
  select id into v_c2 from auth.users where lower(email) = 'counsellor2@' || v_dom;
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where lower(email) = 'admissions@' || v_dom), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform adm.save_settings(v_org, '{"display_name":"Vidyanidhi College of Commerce, Jaipur","brand_name":"Vidyanidhi College of Commerce","org_kind":"college","campuses":["Jaipur"],"departments":["Commerce","Management"],"contact_email":"admissions@qa-vcc-jaipur.qa.campustwin.test","phone":"0141 400 0000"}');
  if not exists (select 1 from adm.programme where org_id = v_org) then
    perform adm.save_programme(v_org, x) from (values
      ('{"code":"BCOM","name":"B.Com (Honours)","level":"ug","campus":"Jaipur","department":"Commerce","duration_years":3,"intake":180,"app_fee":800,"eligibility":"Class 12 in any stream, 50%","sort":10}'::jsonb),
      ('{"code":"BBA","name":"BBA","level":"ug","campus":"Jaipur","department":"Management","duration_years":3,"intake":120,"app_fee":800,"eligibility":"Class 12 in any stream, 50%","sort":20}'::jsonb),
      ('{"code":"MCOM","name":"M.Com","level":"pg","campus":"Jaipur","department":"Commerce","duration_years":2,"intake":60,"app_fee":1000,"eligibility":"B.Com, 50%","sort":30}'::jsonb),
      ('{"code":"MBA","name":"MBA","level":"pg","campus":"Jaipur","department":"Management","duration_years":2,"intake":60,"app_fee":1500,"eligibility":"Any degree, 50%, with CAT, MAT or CMAT","sort":40}'::jsonb)) p(x);
  end if;
  perform adm.grant_role(v_org, 'counsellor1@' || v_dom, 'counsellor', '{"programmes":["BCOM","BBA"]}');
  perform adm.grant_role(v_org, 'counsellor2@' || v_dom, 'counsellor', '{}');
  perform adm.grant_role(v_org, 'verification@' || v_dom, 'verifier', '{}');
  perform adm._ensure_sources(v_org);
  if not exists (select 1 from adm.assign_rule where org_id = v_org) then
    perform adm.save_assign_rule(v_org, jsonb_build_object('name', 'Undergraduate enquiries', 'counsellors', jsonb_build_array(v_c1, v_c2),
      'programme_id', (select id from adm.programme where org_id = v_org and code = 'BCOM')));
    perform adm.save_assign_rule(v_org, jsonb_build_object('name', 'Everything else', 'counsellors', jsonb_build_array(v_c2)));
  end if;
  if to_regclass('adm.form') is not null and not exists (select 1 from adm.form where org_id = v_org) then
    perform adm.save_form(v_org, jsonb_build_object('name', 'Undergraduate admission', 'is_open', true,
      'programme_ids', (select jsonb_agg(id) from adm.programme where org_id = v_org and level = 'ug'),
      'instructions', 'Fill in your details and choose up to three programmes. You can save and come back later.',
      'fields', '[{"key":"medium","label":"Medium of study in Class 12","type":"select","options":["English","Hindi"],"required":true},{"key":"why_us","label":"Why do you want to study here?","type":"textarea"}]'::jsonb,
      'documents', '[{"kind":"marksheet_10","label":"Class 10 marksheet","required":true},{"kind":"marksheet_12","label":"Class 12 marksheet (or admit card if the result is awaited)","required":true},{"kind":"category_cert","label":"Category certificate (if not General)"}]'::jsonb));
  end if;
  -- 1044-1047 (demo only, settings, no made-up people): admission fees go to the college's own Finance books on the built-in test
  -- gateway (no money moves); B.Com and BBA join their CampusTwin first-year classes on Admit; central-pattern seats and a marks-only
  -- merit rule; email templates for "application received", "offer made" and "admitted" (the demo never sends anything).
  if to_regclass('adm.feed') is not null then
    select o.id into v_fin from core.organisation o join public.school s on s.org_id = o.id
     where o.account_id = v_acc and s.name = 'Vidyanidhi College of Commerce, Jaipur'
       and exists (select 1 from core.subscription x where x.org_id = o.id and x.product_code = 'finance' and x.status in ('trial', 'active')) limit 1;
    if v_fin is not null then
      update adm.settings set fin_org_id = v_fin where org_id = v_org and fin_org_id is null;
      if not exists (select 1 from fin.gateway_setting where org_id = v_fin and active) then
        insert into fin.gateway_setting (org_id, provider, mode, label, active, enabled) values (v_fin, 'test', 'test', 'Test gateway (demo)', true, true);
      end if;
    end if;
    update adm.programme p set ct_class_id = c.id, accept_fee = coalesce(p.accept_fee, 5000)
      from public.class c join public.school s on s.id = c.school_id
     where p.org_id = v_org and p.ct_class_id is null and s.name = 'Vidyanidhi College of Commerce, Jaipur' and c.name = p.code || ' Year 1';
    perform adm.seat_preset(v_org, p.id, 'institute', p.intake, false) from adm.programme p
     where p.org_id = v_org and p.code in ('BCOM', 'BBA') and p.intake is not null and not exists (select 1 from adm.seat x where x.programme_id = p.id);
    perform adm.save_merit_rule(v_org, p.id, '{"w_last_exam":100,"min_last_exam":50,"min_by_category":{"sc":45,"st":45,"obc":45},"needs_fee":true,"tie_breaks":["last_exam","older","earlier_applied"]}')
      from adm.programme p where p.org_id = v_org and p.code in ('BCOM', 'BBA') and not exists (select 1 from adm.merit_rule m where m.programme_id = p.id);
    if not exists (select 1 from adm.template where org_id = v_org) then
      perform adm.save_template(v_org, '{"channel":"email","name":"Application received","subject":"We have your application {{app_no}}","event":"received","body":"Dear {{name}},\n\nThank you for applying to {{institution}} for {{programme}}. Your application number is {{app_no}}. You can follow it here: {{link}}"}');
      perform adm.save_template(v_org, '{"channel":"email","name":"Offer made","subject":"Your admission offer {{offer_no}} from {{institution}}","event":"offer","body":"Dear {{name}},\n\n{{institution}} offers you a seat in {{programme}} (offer {{offer_no}}). Please accept it in the applicant portal before the date on your offer: {{link}}"}');
      perform adm.save_template(v_org, '{"channel":"email","name":"Admitted","subject":"Welcome to {{institution}}","event":"admitted","body":"Dear {{name}},\n\nYour admission to {{programme}} is complete. Sign in to CampusTwin with this email address."}');
      perform adm.save_template(v_org, '{"channel":"sms","name":"Open day","body":"Hi {{first_name}}, {{institution}} open day this Saturday 10 am. Meet the faculty and see the campus. {{link}}"}');
    end if;
  end if;
  perform set_config('request.jwt.claims', '', true);
end $adm$;

with wanted (sort, role, label, email, host, path) as (values
  (10, 'Console: Owner', 'Eternity console: everything, incl. rate card, discount approvals and the team',
      (select email from public.platform_owner where email not like '%.test' order by 1 limit 1), 'console', '/console'),
  (11, 'Console: Admin', 'Institutions, accounts, tickets, closures, all leads, the team except Owners, activity log', 'console-admin@demo.campustwin.test', 'console', '/console'),
  (12, 'Console: Sales', 'Own leads and quotes, 5% discount limit', 'console-sales@demo.campustwin.test', 'console', '/console/sales'),
  (13, 'Console: Customer success', 'Assigned: Vidyanidhi College of Commerce, Jaipur; its tickets; own leads', 'console-csm@demo.campustwin.test', 'console', '/console'),
  (14, 'Console: Onboarding', 'Sets up Vidyanidhi Public School, Jaipur (assigned); no billing', 'console-onboarding@demo.campustwin.test', 'console', '/console'),
  (15, 'Console: Billing', 'Plans, accounts and plan requests; no institution data', 'console-billing@demo.campustwin.test', 'console', '/console/plans'),
  (16, 'Console: Support', 'Every institution''s tickets; institution names only', 'console-support@demo.campustwin.test', 'console', '/console/tickets'),
  (17, 'Console: Read-only', 'Dashboard, institution list, plans, links, health; no personal data', 'console-readonly@demo.campustwin.test', 'console', '/console'),
  (20, 'Institution main admin', 'Vidyanidhi Education Group (QA): the account''s main admin',
      (select u.email from core.institution_account a join auth.users u on u.id = a.main_admin_user_id
        where a.name = 'Vidyanidhi Education Group (QA)'), 'finance', '/'),
  (30, 'Office (school)', 'Vidyanidhi Public School, Jaipur: office login', 'office@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (31, 'Office (college)', 'Vidyanidhi College of Commerce, Jaipur: office login', 'office@qa-vcc-jaipur.qa.campustwin.test', 'qa-vcc-jaipur', '/dashboard'),
  (32, 'Exam cell (college)', 'Vidyanidhi College of Science, Udaipur: the exam cell''s own login (papers, hall tickets, seating, scripts, results)', 'examcell@qa-vcs-udaipur.qa.campustwin.test', 'qa-vcs-udaipur', '/dashboard'),
  (33, 'Principal (college)', 'Vidyanidhi College of Science, Udaipur: the head sees results, no exam-cell work', 'jyoti.gupta@qa-vcs-udaipur.qa.campustwin.test', 'qa-vcs-udaipur', '/dashboard'),
  (34, 'Admissions head', 'Eternity Admissions, Vidyanidhi College of Commerce: settings, programmes, sources, every enquiry', 'admissions@qa-vcc-jaipur.qa.campustwin.test', 'admissions', '/home'),
  (35, 'Admissions counsellor', 'B.Com and BBA enquiries: the follow-up queue', 'counsellor1@qa-vcc-jaipur.qa.campustwin.test', 'admissions', '/queue'),
  (36, 'Admissions verifier', 'Document checks and fees for every programme', 'verification@qa-vcc-jaipur.qa.campustwin.test', 'admissions', '/verify'),
  (40, 'Finance head', 'Group finance: all nine sets of books', 'office@vidyanidhi-group.qa.campustwin.test', 'finance', '/'),
  (50, 'HoD', 'Head of Department, Vidyanidhi University Jaipur', 'aditi.jain@qa-vnu-jaipur.qa.campustwin.test', 'qa-vnu-jaipur', '/dashboard'),
  (60, 'Teacher', 'PGT, Vidyanidhi Public School Jaipur', 'garima.chauhan@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (61, 'Teacher in HR', 'The same teacher in HRMS self-service', 'garima.chauhan@qa-vps-jaipur.qa.campustwin.test', 'hrms', '/'),
  (70, 'Student (school)', 'Vidyanidhi Public School Jaipur', 'mansi.singhal@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (71, 'Student (university)', 'Vidyanidhi University Jodhpur',
      (select u.email from public.profile p join public.school s on s.id = p.school_id join auth.users u on u.id = p.id
        where s.slug = 'qa-vnu-jodhpur' and p.role = 'student' and u.email like '%.test'
        -- a senior student (most published semesters, a backlog first) so Results, backlogs and transcripts all have something to show
        order by (select count(*) from exam.semester_result r join public.student st on st.id = r.student_id where lower(st.email) = lower(u.email)) desc,
                 (select coalesce(max(r.backlogs), 0) from exam.semester_result r join public.student st on st.id = r.student_id where lower(st.email) = lower(u.email)) desc,
                 u.email
        limit 1), 'qa-vnu-jodhpur', '/dashboard'),
  (80, 'Parent', 'Parent of two, Vidyanidhi Public School Jaipur', 'abhishek.soni@qa-vps-jaipur.qa.campustwin.test', 'qa-vps-jaipur', '/dashboard'),
  (90, 'Operations head', 'Hostels, transport, gate, mess', (select u.email from ops.ops_role_grant g join public.profile p on p.staff_id = g.staff_id
        join auth.users u on u.id = p.id where g.role = 'ops_head' order by (u.email not like '%.test'), u.email limit 1), 'ops', '/'),
  (91, 'Guard tablet', 'Opens the gate tablet: get its one-time code from Operations > Tablets (Operations head)', '', 'ops', '/device'),
  (95, 'Desk agent', 'Requests, grievances and certificates', 'office@qa-vps-jaipur.qa.campustwin.test', 'desk', '/'),
  (99, 'IT coordinator', 'Settings, sign-in help and issues across products (no data; opens in Finance)',
      (select u.email from core.it_coordinator c join auth.users u on u.id = c.user_id order by c.granted_at limit 1), 'finance', '/it')
)
insert into sandbox.demo_login (sort, role, label, email, host, path)
select w.sort, w.role, w.label, coalesce(w.email, ''), w.host, w.path
from wanted w
where w.email = '' or exists (select 1 from auth.users u where lower(u.email) = lower(w.email));

commit;
