-- Self-test for 0274 (Eternity HR phase 0): sign-up, roles, trial and read-only, billing,
-- branding settings, the access log, row security across organisations.
-- Run as the second argument of: python scripts/dry-run.py supabase/migrations/0274_hr_signup_billing_roles.sql scripts/test-0274.sql
-- Everything is rolled back; any failure raises 'FAIL ...'.
begin;
do $$
declare
  u_a uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ud uuid := gen_random_uuid();
  ue uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); ug uuid := gen_random_uuid();
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; v_m uuid;
  s1 text; s2 text; n int; n2 int; j jsonb; e1 bigint; e2 bigint; inv bigint; v_amt bigint; v_ver int; v_tbl text;
  v_ok boolean; ts timestamptz;
begin
  insert into auth.users (id, email, aud, role) values
    (u_a, 'qa-hr0-a@example.com', 'authenticated', 'authenticated'), (ub, 'qa-hr0-b@example.com', 'authenticated', 'authenticated'),
    (uc, 'qa-hr0-c@example.com', 'authenticated', 'authenticated'), (ud, 'qa-hr0-d@example.com', 'authenticated', 'authenticated'),
    (ue, 'qa-hr0-e@example.com', 'authenticated', 'authenticated'), (uf, 'qa-hr0-f@example.com', 'authenticated', 'authenticated'),
    (uo, 'qa-hr0-op@example.com', 'authenticated', 'authenticated'), (ug, 'qa-hr0-g@example.com', 'authenticated', 'authenticated');

  -- ------------------------------------------------------------ sign-up
  o1 := core.signup_organisation('Sample — Test School', 'school', 'Gujarat', 'qa-hr0-a@example.com');
  o2 := core.signup_organisation('Sample — Test School', 'school', 'Gujarat', 'qa-hr0-c@example.com');
  select sub_address into s1 from hr.settings where org_id = o1;
  select sub_address into s2 from hr.settings where org_id = o2;
  if s1 is null or s2 is null or s1 = s2 then raise exception 'FAIL 1: same name must get a new sub-address (% / %)', s1, s2; end if;
  select count(*) into n from core.organisation where name = 'Sample — Test School';
  if n <> 2 then raise exception 'FAIL 1: % organisations for two sign-ups', n; end if;
  select count(*) into n from core.membership where org_id = o1 and role = 'owner';
  if n <> 1 then raise exception 'FAIL 1: % owners', n; end if;
  select count(*) into n from core.subscription where org_id = o1 and product_code = 'hr' and status = 'trial'
     and trial_ends_at between now() + interval '13 days 23 hours' and now() + interval '14 days 1 hour';
  if n <> 1 then raise exception 'FAIL 1: no 14-day trial'; end if;
  select count(*) into n from hr.leave_type where org_id = o1;
  if n <> 4 then raise exception 'FAIL 1: % leave types', n; end if;
  select count(*) into n from hr.location where org_id = o1 and is_head_office and state = 'Gujarat';
  if n <> 1 then raise exception 'FAIL 1: no head office'; end if;
  select count(*) into n from hr.billing_event where org_id = o1 and kind = 'trial_started';
  if n <> 1 then raise exception 'FAIL 1: trial_started not recorded'; end if;
  begin perform core.signup_organisation('Eternity', 'business', null, 'qa-hr0-a@example.com'); raise exception 'FAIL 1: reserved name accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform core.signup_organisation('X', 'business', null, 'qa-hr0-a@example.com'); raise exception 'FAIL 1: one-letter name accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform core.signup_organisation('Sample — Bad State', 'business', 'Atlantis', 'qa-hr0-a@example.com'); raise exception 'FAIL 1: bad state accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- the sign-in lookup: only with a waiting, unexpired intent
  if core.login_for_email('qa-hr0-d@example.com') is not null then raise exception 'FAIL 2: login admitted with no intent'; end if;
  perform core.signup_begin('qa-hr0-d@example.com', 'Sample — Intent College', 'college', 'Kerala');
  if core.login_for_email('qa-hr0-d@example.com') is distinct from ud then raise exception 'FAIL 2: intent did not admit the login'; end if;
  perform core.signup_begin('qa-hr0-g@example.com', 'Sample — Expired', 'business', null);
  update core.signup_intent set expires_at = now() - interval '1 minute' where email = 'qa-hr0-g@example.com';
  if core.login_for_email('qa-hr0-g@example.com') is not null then raise exception 'FAIL 2: expired intent admitted'; end if;
  if core.signup_finish('qa-hr0-g@example.com') is not null then raise exception 'FAIL 2: expired intent made an organisation'; end if;
  o3 := core.signup_finish('qa-hr0-d@example.com');
  if o3 is null or core.signup_finish('qa-hr0-d@example.com') is distinct from o3 then raise exception 'FAIL 2: finish is not repeatable'; end if;
  select count(*) into n from core.organisation where name = 'Sample — Intent College';
  if n <> 1 then raise exception 'FAIL 2: % intent organisations', n; end if;
  begin perform core.signup_begin('not-an-email', 'Sample — X', 'school', null); raise exception 'FAIL 2: bad email accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- an owner who is not HR Head (organisation 4 is made directly)
  insert into core.organisation (name, kind) values ('Sample — Owner Only', 'business') returning id into o4;
  insert into core.subscription (org_id, product_code, plan_id, status, trial_ends_at)
    values (o4, 'hr', (select id from core.plan where code = 'hr_standard'), 'trial', now() + interval '10 days');
  insert into core.membership (org_id, user_id, role) values (o4, uf, 'owner');
  insert into hr.settings (org_id, brand_name) values (o4, 'Sample — Owner Only');
  insert into hr.employee (org_id, code, full_name, date_of_joining) values (o4, 'X1', 'Sample Person', date '2026-01-01') returning id into e2;

  -- ------------------------------------------------------------ roles (as A, the owner of o1 and its HR Head)
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  -- 0282 (A8): signing up does not make the owner HR Head; they take the role on purpose, and it is logged
  if not hr.has_role(o1, 'owner') or hr.has_role(o1, 'hr_head') or hr.has_role(o1, 'hr_exec') then raise exception 'FAIL 3: new owner must not be HR Head'; end if;
  perform hr.take_hr_head(o1);
  if not (hr.has_role(o1, 'owner') and hr.has_role(o1, 'hr_head') and hr.has_role(o1, 'hr_exec')) then raise exception 'FAIL 3: owner flags'; end if;
  if hr.has_role(o1, 'payroll') or hr.has_role(o1, 'accounts') or hr.has_role(o1, 'employee') then raise exception 'FAIL 3: owner has roles it was not given'; end if;
  if hr.has_role(o2, 'owner') or hr.is_admin(o2) then raise exception 'FAIL 3: owner of one organisation is admin of another'; end if;

  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o1, 'S1', 'Sample Payroll Person', 'qa-hr0-b@example.com', date '2026-01-01') returning id into e1;
  insert into hr.employee (org_id, code, full_name, email, date_of_joining) values (o1, 'S2', 'Sample Employee', 'qa-hr0-e@example.com', date '2026-01-01');
  perform hr.grant_role(o1, 'qa-hr0-b@example.com', 'payroll');
  perform hr.grant_role(o1, 'qa-hr0-c@example.com', 'hr_exec');
  select count(*) into n from hr.role_grant where org_id = o1;
  perform hr.grant_role(o1, 'nobody-here@example.com', 'payroll');   -- 0282: the same quiet answer; nothing is recorded for an unknown login
  select count(*) into n2 from hr.role_grant where org_id = o1;
  if n2 <> n then raise exception 'FAIL 3: role recorded for an unknown email'; end if;
  begin perform hr.grant_role(o1, 'qa-hr0-c@example.com', 'bogus'); raise exception 'FAIL 3: bogus role accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.revoke_role(o1, u_a, 'hr_head'); raise exception 'FAIL 3: last HR Head removed';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from hr.list_roles(o1);
  if n <> 4 then raise exception 'FAIL 3: list_roles returned % (owner, HR Head, payroll, HR exec expected)', n; end if;
  -- branding: the owner changes colour and logo; the address cannot be changed
  update hr.settings set colour = '#0a7d5a', brand_name = 'Sample Brand' where org_id = o1;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 3: owner could not save branding'; end if;
  update hr.settings set logo_data = 'data:image/png;base64,iVBORw0KGgo=' where org_id = o1;
  select logo_version into v_ver from hr.settings where org_id = o1;
  if v_ver <> 1 then raise exception 'FAIL 3: logo version % after a logo change', v_ver; end if;
  begin update hr.settings set sub_address = 'stolen' where org_id = o1; raise exception 'FAIL 3: sub-address editable';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update hr.settings set colour = 'red' where org_id = o1; raise exception 'FAIL 3: bad colour accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update hr.settings set logo_data = 'data:text/html;base64,AAAA' where org_id = o1; raise exception 'FAIL 3: non-image logo accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  j := hr.my_context(o1);
  if j #>> '{brand,name}' <> 'Sample Brand' or j #>> '{brand,colour}' <> '#0a7d5a' or (j #>> '{brand,has_logo}') <> 'true' then raise exception 'FAIL 3: context brand %', j; end if;
  if not (j -> 'roles') ? 'owner' then raise exception 'FAIL 3: context roles %', j; end if;
  if j #>> '{billing,status}' <> 'trial' or (j #>> '{billing,writable}') <> 'true' then raise exception 'FAIL 3: context billing %', j; end if;
  begin perform hr.choose_plan(o1, 'hr_plus'); exception when others then raise exception 'FAIL 3: owner could not choose a plan: %', sqlerrm; end;
  if hr.billing_state(o1) ->> 'plan_code' <> 'hr_plus' then raise exception 'FAIL 3: plan not changed'; end if;
  reset role;

  -- ------------------------------------------------------------ pay: who sees it, and every view is logged
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not (hr.has_role(o1, 'payroll') and hr.has_role(o1, 'employee')) then raise exception 'FAIL 4: payroll flags'; end if;
  if not hr.can_see_pay(o1, e1) then raise exception 'FAIL 4: payroll cannot see pay'; end if;
  if not hr.pay_access(o1, e1) then raise exception 'FAIL 4: pay_access refused payroll'; end if;
  perform hr.require_pay_access(o1, e1, 'payslip');
  begin perform hr.grant_role(o1, 'qa-hr0-e@example.com', 'accounts'); raise exception 'FAIL 4: payroll gave a role';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.choose_plan(o1, 'hr_starter'); raise exception 'FAIL 4: non-owner changed the plan';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from hr.access_event;
  if n <> 0 then raise exception 'FAIL 4: payroll can read the access log (% rows)', n; end if;
  select count(*) into n from hr.invoice;
  if n <> 0 then raise exception 'FAIL 4: payroll can read invoices'; end if;
  reset role;
  select count(*) into n from hr.access_event where org_id = o1 and kind = 'salary_view' and actor_id = ub;
  if n <> 2 then raise exception 'FAIL 4: % salary views logged for 2 reads', n; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);   -- HR Executive of o1
  set local role authenticated;
  if not hr.is_hr_admin(o1) then raise exception 'FAIL 4: hr_exec is not an HR admin'; end if;
  if hr.can_see_pay(o1, e1) then raise exception 'FAIL 4: HR Executive can see pay'; end if;
  if hr.pay_access(o1, e1) then raise exception 'FAIL 4: pay_access allowed HR Executive'; end if;
  begin perform hr.require_pay_access(o1, e1); raise exception 'FAIL 4: require_pay_access allowed HR Executive';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.grant_role(o1, 'qa-hr0-e@example.com', 'hr_head'); raise exception 'FAIL 4: HR Executive made an HR Head';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into hr.location (org_id, name, state) values (o1, 'Sample Campus', 'Gujarat');
  begin insert into hr.location (org_id, name, state) values (o1, 'Sample Nowhere', 'Atlantis'); raise exception 'FAIL 4: bad state on a location';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- the same login owns o2: there it is the owner, an HR admin through the owner membership, but not HR Head
  if not hr.has_role(o2, 'owner') or hr.has_role(o2, 'hr_head') then raise exception 'FAIL 4: o2 owner flags'; end if;
  reset role;
  select count(*) into n from hr.access_event where org_id = o1 and kind = 'refused' and actor_id = uc;
  if n < 1 then raise exception 'FAIL 4: refused pay view not logged'; end if;

  -- an owner without a pay role does not see pay (organisation 4)
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if not hr.has_role(o4, 'owner') or not hr.is_admin(o4) then raise exception 'FAIL 4: o4 owner not admin'; end if;
  if hr.can_see_pay(o4, e2) then raise exception 'FAIL 4: account owner sees an individual salary'; end if;
  reset role;

  -- an employee sees their own pay only
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select id into n2 from hr.employee where org_id = o1 and user_id = ue;
  if n2 is null then raise exception 'FAIL 4: employee not linked to their login'; end if;
  if not hr.can_see_pay(o1, n2) or hr.can_see_pay(o1, e1) then raise exception 'FAIL 4: employee pay visibility'; end if;
  if hr.is_admin(o1) or hr.is_hr_admin(o1) then raise exception 'FAIL 4: plain employee is admin'; end if;
  select count(*) into n from hr.role_grant where org_id = o1;
  if n <> 0 then raise exception 'FAIL 4: employee reads other people''s role grants (%)', n; end if;
  update hr.settings set colour = '#000000' where org_id = o1;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL 4: employee changed the branding'; end if;
  perform hr.check_in(o1);
  select count(*) into n from hr.access_event;
  if n <> 0 then raise exception 'FAIL 4: employee reads the access log'; end if;
  reset role;

  -- ------------------------------------------------------------ the access log
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update hr.employee set full_name = 'Sample Payroll Renamed', phone = '9999900000' where id = e1;
  select count(*) into n from hr.access_event where entity = 'employee' and entity_id = e1::text and kind = 'change' and action = 'changed';
  if n <> 1 then raise exception 'FAIL 5: employee change not logged (%)', n; end if;
  select diff -> 'phone' ->> 0, diff -> 'full_name' ->> 1 into s1, s2 from hr.access_event where entity = 'employee' and entity_id = e1::text and action = 'changed';
  if s1 <> '•••' or s2 <> 'Sample Payroll Renamed' then raise exception 'FAIL 5: diff masking (% / %)', s1, s2; end if;
  select count(*) into n from hr.access_event where entity = 'role_grant' and action = 'added' and actor_id = u_a;
  if n < 2 then raise exception 'FAIL 5: role grants not logged (%)', n; end if;
  select count(*) into n from hr.access_event where entity = 'settings' and action = 'changed';
  if n < 1 then raise exception 'FAIL 5: branding change not logged'; end if;
  if exists (select 1 from hr.access_event where diff::text like '%data:image%') then raise exception 'FAIL 5: logo bytes in the log'; end if;
  perform hr.log_view(o1, 'payroll_register', null, 'Register');
  perform hr.log_view(o1, 'payroll_register', null, 'Register');
  select count(*) into n from hr.access_event where kind = 'view' and entity = 'payroll_register';
  if n <> 1 then raise exception 'FAIL 5: view logged % times within 10 minutes', n; end if;
  perform hr.log_export(o1, 'employees', 12);
  select count(*) into n from hr.access_event where kind = 'export';
  if n <> 1 then raise exception 'FAIL 5: export not logged'; end if;
  begin update hr.access_event set label = 'edited'; raise exception 'FAIL 5: log editable by a user';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into hr.access_event (org_id, kind) values (o1, 'view'); raise exception 'FAIL 5: user wrote to the log directly';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  begin update hr.access_event set label = 'edited'; raise exception 'FAIL 5: log editable';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from hr.access_event where org_id = o1; raise exception 'FAIL 5: log deletable';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select tableoid::regclass::text into v_tbl from hr.access_event where org_id = o1 limit 1;
  if v_tbl not like '%access_event_' || to_char(now() at time zone 'utc', 'YYYY_MM') then raise exception 'FAIL 5: row sits in %', v_tbl; end if;
  if not hr.access_masked('pan_number') or not hr.access_masked('salary') or hr.access_masked('brand_name') or hr.access_masked('employee_id') then raise exception 'FAIL 5: masking rules'; end if;
  begin update hr.billing_event set kind = 'plan_changed'; raise exception 'FAIL 5: billing history editable';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- ------------------------------------------------------------ attack across organisations (as D, owner of o3 only)
  perform set_config('request.jwt.claims', json_build_object('sub', ud, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.settings where org_id = o1;       if n <> 0 then raise exception 'FAIL 6: settings of another organisation'; end if;
  select count(*) into n from hr.location where org_id = o1;       if n <> 0 then raise exception 'FAIL 6: locations of another organisation'; end if;
  select count(*) into n from hr.role_grant where org_id = o1;     if n <> 0 then raise exception 'FAIL 6: role grants of another organisation'; end if;
  select count(*) into n from hr.access_event where org_id = o1;   if n <> 0 then raise exception 'FAIL 6: access log of another organisation'; end if;
  select count(*) into n from hr.billing_event where org_id = o1;  if n <> 0 then raise exception 'FAIL 6: billing history of another organisation'; end if;
  select count(*) into n from hr.employee where org_id = o1;       if n <> 0 then raise exception 'FAIL 6: employees of another organisation'; end if;
  select count(*) into n from hr.list_roles(o1);                   if n <> 0 then raise exception 'FAIL 6: list_roles of another organisation'; end if;
  if hr.my_context(o1) is not null then raise exception 'FAIL 6: context of another organisation'; end if;
  begin perform hr.billing_state(o1); raise exception 'FAIL 6: billing state of another organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.grant_role(o1, 'qa-hr0-d@example.com', 'hr_exec'); raise exception 'FAIL 6: granted a role in another organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into hr.location (org_id, name) values (o1, 'Planted'); raise exception 'FAIL 6: wrote a location into another organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from hr.my_org_list();
  if n <> 1 then raise exception 'FAIL 6: org list shows % organisations', n; end if;
  begin perform hr.console_orgs(); raise exception 'FAIL 6: console open to a customer';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- ------------------------------------------------------------ trial ends: read-only, never deleted
  insert into hr.employee (org_id, code, full_name, date_of_joining)
    select o1, 'T' || g, 'Sample Staff ' || g, date '2026-01-01' from generate_series(1, 10) g;     -- 12 people now
  select count(*) into n from hr.employee where org_id = o1;
  if n <> 12 then raise exception 'FAIL 7: % employees', n; end if;
  delete from hr.punch where org_id = o1;      -- 0282: the earlier check-in today would make a second one a quiet no-op
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o1 and product_code = 'hr';
  if hr.writable(o1) then raise exception 'FAIL 7: ended trial with 12 employees is still writable'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin insert into hr.department (org_id, name) values (o1, 'Late'); raise exception 'FAIL 7: write allowed after the trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; if sqlstate <> 'P0001' then raise exception 'FAIL 7: unexpected error %', sqlerrm; end if; end;
  begin insert into hr.employee (org_id, code, full_name) values (o1, 'LATE', 'Late Person'); raise exception 'FAIL 7: employee added after the trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from hr.leave_type where org_id = o1; raise exception 'FAIL 7: delete allowed after the trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from hr.employee where org_id = o1;
  if n <> 12 then raise exception 'FAIL 7: data changed (% employees)', n; end if;
  update hr.settings set colour = '#112233' where org_id = o1;         -- branding stays editable
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL 7: branding not editable when read-only'; end if;
  j := hr.my_context(o1);
  if (j #>> '{billing,writable}') <> 'false' then raise exception 'FAIL 7: context says writable %', j; end if;
  select count(*) into n from hr.leave_type where org_id = o1;
  if n <> 4 then raise exception 'FAIL 7: leave types gone'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ue, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform hr.check_in(o1); raise exception 'FAIL 7: check-in allowed after the trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- an organisation within its free employees keeps working after its trial (organisation 2 has none)
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o2 and product_code = 'hr';
  if not hr.writable(o2) then raise exception 'FAIL 7: a free-size organisation became read-only'; end if;
  insert into hr.department (org_id, name) values (o2, 'Still works');
  insert into hr.employee (org_id, code, full_name, date_of_joining) select o2, 'F' || g, 'Free ' || g, date '2026-01-01' from generate_series(1, 10) g;
  begin insert into hr.employee (org_id, code, full_name) values (o2, 'F11', 'Eleventh'); raise exception 'FAIL 7: the 11th employee added to an ended trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- ------------------------------------------------------------ the operator: extend, invoice, pay, suspend
  insert into public.platform_owner (email, note) values ('qa-hr0-op@example.com', 'test');
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform hr.console_extend_trial(o1, 7); raise exception 'FAIL 8: customer extended its own trial';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.console_raise_invoice(o1); raise exception 'FAIL 8: customer raised an invoice';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.console_orgs() where org_id in (o1, o2, o3);
  if n <> 3 then raise exception 'FAIL 8: console lists % of 3 customers', n; end if;
  select count(*) into n from hr.employee where org_id = o1 and status <> 'left';
  if n <> 12 then raise exception 'FAIL 8: support cannot read the records it administers'; end if;
  if hr.can_see_pay(o1, e1) then raise exception 'FAIL 8: Eternity support can see pay'; end if;
  perform hr.console_extend_trial(o1, 7);
  if not hr.writable(o1) then raise exception 'FAIL 8: extending the trial did not reopen writes'; end if;
  reset role;
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o1 and product_code = 'hr';   -- ended again
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  inv := hr.console_raise_invoice(o1);
  select amount_paise, quantity into v_amt, n from hr.invoice where id = inv;
  if n <> 12 or v_amt <> 2 * 14900 then raise exception 'FAIL 8: invoice for % employees is % paise (plan hr_plus, 10 free)', n, v_amt; end if;
  if (select number from hr.invoice where id = inv) not like 'EHR-%' then raise exception 'FAIL 8: invoice number'; end if;
  begin perform hr.console_raise_invoice(o1); raise exception 'FAIL 8: a second invoice for the same month';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.console_raise_invoice(o2); raise exception 'FAIL 8: invoice for a free-size organisation';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.console_record_payment(inv, 'bitcoin', 'x'); raise exception 'FAIL 8: unknown payment method';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform hr.console_record_payment(inv, 'bank_transfer', 'UTR-TEST-1');
  begin perform hr.console_record_payment(inv, 'upi', 'again'); raise exception 'FAIL 8: invoice paid twice';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  select count(*) into n from core.subscription where org_id = o1 and product_code = 'hr' and status = 'active' and current_period_end > now();
  if n <> 1 then raise exception 'FAIL 8: payment did not activate the subscription'; end if;
  if not hr.writable(o1) then raise exception 'FAIL 8: paid organisation is read-only'; end if;
  select count(*) into n from hr.billing_event where org_id = o1 and kind in ('invoice_raised', 'payment_recorded', 'trial_extended');
  if n <> 3 then raise exception 'FAIL 8: % billing events', n; end if;
  -- the owner sees the invoice; another organisation does not
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from hr.invoice where org_id = o1 and status = 'paid';
  if n <> 1 then raise exception 'FAIL 8: owner cannot read the invoice'; end if;
  j := hr.billing_state(o1);
  if (j ->> 'employees_first_of_month')::int <> 12 or (j ->> 'free_employees')::int <> 10 then raise exception 'FAIL 8: billing state %', j; end if;
  if hr.billing_quantity(o1) <> 12 then raise exception 'FAIL 8: billing quantity'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.console_suspend(o1, 'test');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if o1 in (select hr.my_orgs()) then raise exception 'FAIL 8: a suspended organisation can still open HR'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform hr.console_reactivate(o1);
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', u_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if o1 not in (select hr.my_orgs()) then raise exception 'FAIL 8: reactivation did not restore access'; end if;
  reset role;

  -- ------------------------------------------------------------ branded login lookup, and removing a whole organisation
  j := hr.public_brand((select sub_address from hr.settings where org_id = o1));
  if j ->> 'name' <> 'Sample Brand' then raise exception 'FAIL 9: public brand %', j; end if;
  if hr.public_brand('no-such-address') is not null then raise exception 'FAIL 9: brand for an unknown address'; end if;
  delete from core.organisation where id in (o1, o2, o3, o4);
  select count(*) into n from hr.settings where org_id in (o1, o2, o3, o4);
  if n <> 0 then raise exception 'FAIL 9: % settings left after removing the organisations', n; end if;
  select count(*) into n from hr.access_event where org_id in (o1, o2, o3, o4);
  if n <> 0 then raise exception 'FAIL 9: access log rows left'; end if;
  raise notice '0274 self-test passed';
end $$;
rollback;
