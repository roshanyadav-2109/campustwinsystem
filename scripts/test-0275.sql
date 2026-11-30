-- Eternity HR phase 1 self-test (migration 0275). Acts as real logins inside one
-- transaction that always ends with an exception, so nothing is kept.
-- Success: 'HR_0275_TEST_PASSED'.
-- Needs the migration applied (or run through scripts/dry-run.py with it).
do $$
declare
  ua uuid; ub uuid; uc uuid; eb text;
  o1 uuid; o2 uuid;
  d1 bigint; g1 bigint; ea bigint; eb_id bigint; e3 bigint; ec_id bigint;
  n int; t text; v jsonb; r record; l1 bigint; tpl bigint; lt bigint; rq bigint; ev bigint; sv bigint; doc bigint; job bigint;
  bad boolean;
begin
  select id into ua from auth.users order by created_at limit 1;
  select id, email into ub, eb from auth.users where id <> ua and email is not null order by created_at limit 1;
  select id into uc from auth.users where id not in (ua, ub) order by created_at limit 1;
  if uc is null then raise exception 'SETUP: need three logins on this project'; end if;

  insert into core.organisation (name, kind) values ('Sample - HR master one', 'business') returning id into o1;
  insert into core.organisation (name, kind) values ('Sample - HR master two', 'business') returning id into o2;
  insert into core.subscription (org_id, product_code, status) values (o1, 'hr', 'active'), (o2, 'hr', 'active');
  insert into core.membership (org_id, user_id, role) values (o1, ua, 'owner'), (o2, uc, 'owner');
  insert into hr.location (org_id, name, state) values (o1, 'Main campus', 'Karnataka') returning id into l1;
  insert into hr.role_grant (org_id, user_id, role) values (o1, ua, 'hr_head');

  -- ---------------------------------------------------------------- as A (HR admin of o1)
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;

  if not hr.can_edit_records(o1) then raise exception 'FAIL 1: admin cannot edit records'; end if;
  insert into hr.department (org_id, name) values (o1, 'Science') returning id into d1;
  insert into hr.designation (org_id, name) values (o1, 'Lecturer') returning id into g1;
  insert into hr.employee (org_id, code, full_name, user_id, department_id, location_id, staff_category, post_type, employment_type, date_of_joining)
    values (o1, 'T1', 'Admin Person', ua, d1, l1, 'admin', 'management', 'permanent', '2020-06-01') returning id into ea;
  insert into hr.employee (org_id, code, full_name, email, department_id, designation_id, staff_category, post_type, employment_type, date_of_joining, manager_id)
    values (o1, 'T2', 'Staff Person', eb, d1, g1, 'teaching', 'aided', 'probation', '2024-07-01', ea) returning id into eb_id;
  insert into hr.employee (org_id, code, full_name, employment_type, date_of_joining)
    values (o1, 'T3', 'Guest Faculty', 'guest', '2025-01-10') returning id into e3;
  select count(*) into n from hr.employee where id = eb_id and user_id = ub;
  if n <> 1 then raise exception 'FAIL 2: employee not linked to login'; end if;
  begin
    insert into hr.employee (org_id, code, full_name, employment_type) values (o1, 'T9', 'X', 'bogus');
    raise exception 'FAIL 3: bad employment type accepted';
  exception when check_violation then null; end;

  -- joined entry in the service book appears by itself
  select count(*) into n from hr.service_event where employee_id = eb_id and kind = 'joined' and effective_on = '2024-07-01';
  if n <> 1 then raise exception 'FAIL 4: joined event missing (%)', n; end if;

  -- statutory details: PAN and bank encrypted, masked on display
  perform hr.save_statutory(eb_id, jsonb_build_object('uan', '100200300400', 'esi_ip', '1234567890', 'aadhaar_last4', '4321',
     'aadhaar_verified', 'true', 'pan', 'ABCDE1234F', 'bank_account', '123456789012', 'ifsc', 'SBIN0001234', 'bank_name', 'SBI'));
  select pan_masked, bank_account_masked, ifsc_masked into r from hr.employee_private where employee_id = eb_id;
  if r.pan_masked <> 'XXXXXX234F' or r.bank_account_masked <> 'XXXXXX9012' or r.ifsc_masked <> 'SBINXXXXXXX' then
    raise exception 'FAIL 5: masks are % % %', r.pan_masked, r.bank_account_masked, r.ifsc_masked;
  end if;
  begin perform hr.save_statutory(eb_id, '{"aadhaar_last4":"123456789012"}'); raise exception 'FAIL 6: full Aadhaar accepted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.save_statutory(eb_id, '{"pan":"bad"}'); raise exception 'FAIL 7: bad PAN accepted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- nobody reads the ciphertext table directly, not even HR
  begin
    perform 1 from hr.employee_secret limit 1;
    select count(*) into n from hr.employee_secret;
    if n <> 0 then raise exception 'FAIL 8: ciphertext table readable (% rows)', n; end if;
  exception when insufficient_privilege then null; end;

  select * into r from hr.reveal_statutory(eb_id);
  if r.o_pan <> 'ABCDE1234F' or r.o_account <> '123456789012' or r.o_ifsc <> 'SBIN0001234' then raise exception 'FAIL 9: reveal returned wrong values'; end if;
  select count(*) into n from hr.access_event where org_id = o1 and kind = 'reveal' and entity = 'pan_bank' and entity_id = eb_id::text;
  if n <> 1 then raise exception 'FAIL 10: reveal not logged (%)', n; end if;
  perform hr.note_private_view(o1, eb_id, 'statutory');
  select count(*) into n from hr.access_event where org_id = o1 and kind = 'view' and entity = 'statutory' and entity_id = eb_id::text;
  if n <> 1 then raise exception 'FAIL 10b: view not logged (%)', n; end if;
  begin insert into hr.document (org_id, employee_id, kind, title, storage_key) values (o1, eb_id, 'other', 'Wrong folder', 'hr/elsewhere/file');
    raise exception 'FAIL 10c: storage key outside the person folder accepted';
  exception when check_violation then null; end;

  -- the stored bytes hold no plaintext
  reset role;
  select count(*) into n from hr.employee_secret
   where position('ABCDE1234F'::bytea in pan_enc) > 0 or position('123456789012'::bytea in bank_account_enc) > 0;
  if n <> 0 then raise exception 'FAIL 11: plaintext found in ciphertext'; end if;
  select count(*) into n from vault.decrypted_secrets where name = 'hr-pii:' || o1::text;
  if n <> 1 then raise exception 'FAIL 12: organisation key not in Vault'; end if;
  set local role authenticated;

  -- service book: promotion changes the designation; entries cannot be edited or removed
  insert into hr.designation (org_id, name) values (o1, 'Senior Lecturer');
  ev := hr.add_service_event(eb_id, 'promoted', '2025-07-01', 'Promoted to Senior Lecturer', null, null, null, null, 'ORD/12',
        (select id from hr.designation where org_id = o1 and name = 'Senior Lecturer'));
  select d.name into t from hr.employee e join hr.designation d on d.id = e.designation_id where e.id = eb_id;
  if t <> 'Senior Lecturer' then raise exception 'FAIL 13: designation not updated (%)', t; end if;
  select from_value || '>' || to_value into t from hr.service_event where id = ev;
  if t <> 'Lecturer>Senior Lecturer' then raise exception 'FAIL 14: from/to are %', t; end if;
  perform hr.add_service_event(eb_id, 'confirmed', '2025-01-01');
  select count(*) into n from hr.employee where id = eb_id and confirmation_date = '2025-01-01' and employment_type = 'permanent';
  if n <> 1 then raise exception 'FAIL 15: confirmation not applied'; end if;
  perform hr.add_service_event(eb_id, 'increment', '2025-07-01', 'Annual increment', 'One stage', null, null, null, null);
  perform hr.add_service_event(eb_id, 'leave_without_pay', '2025-09-01', null, 'Study leave', null, null, '2025-09-30');
  begin perform hr.add_service_event(eb_id, 'leave_without_pay', '2025-09-01'); raise exception 'FAIL 16: LWP without end accepted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update hr.service_event set note = 'x' where id = ev; raise exception 'FAIL 17: service event edited';
  exception when raise_exception or insufficient_privilege then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin delete from hr.service_event where id = ev; raise exception 'FAIL 18: service event deleted';
  exception when raise_exception or insufficient_privilege then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- family nominee shares cannot pass 100
  insert into hr.family_member (org_id, employee_id, name, relation, nominee_share, nominee_for) values (o1, eb_id, 'Spouse', 'spouse', 60, 'pf');
  begin
    insert into hr.family_member (org_id, employee_id, name, relation, nominee_share, nominee_for) values (o1, eb_id, 'Child', 'child', 50, 'pf');
    raise exception 'FAIL 19: shares above 100 accepted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into hr.family_member (org_id, employee_id, name, relation, nominee_share, nominee_for) values (o1, eb_id, 'Child', 'child', 40, 'pf');
  insert into hr.qualification (org_id, employee_id, level, title, year_passed) values (o1, eb_id, 'postgraduate', 'MSc Physics', 2015);
  insert into hr.past_employment (org_id, employee_id, employer, from_date, to_date, is_teaching) values (o1, eb_id, 'Old College', '2015-07-01', '2024-06-01', true);

  -- letters from templates
  n := hr.seed_letter_templates(o1);
  if n <> 5 then raise exception 'FAIL 20: % templates seeded', n; end if;
  if hr.seed_letter_templates(o1) <> 0 then raise exception 'FAIL 21: templates seeded twice'; end if;
  select id into tpl from hr.letter_template where org_id = o1 and kind = 'appointment';
  lt := hr.issue_letter(eb_id, tpl, '{}'::jsonb, '2025-08-05');
  select body into t from hr.letter where id = lt;
  if t not like '%Staff Person%' or t not like '%Senior Lecturer%' or t not like '%HR/2025/0001%' or t like '%{{%' then
    raise exception 'FAIL 22: letter did not render: %', t;
  end if;
  select id into tpl from hr.letter_template where org_id = o1 and kind = 'salary_certificate';
  lt := hr.issue_letter(eb_id, tpl, '{"salary_statement":"Gross salary is 50000 a month.","purpose":"a bank loan"}'::jsonb, '2025-08-06');
  select body into t from hr.letter where id = lt;
  if t not like '%Gross salary is 50000%' or t not like '%a bank loan%' or t not like '%HR/2025/0002%' then raise exception 'FAIL 23: salary certificate: %', t; end if;

  -- import: check, then save in chunks; bad rows reported, nothing half-saved
  v := hr.import_check(o1, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'I1', 'full_name', 'Import One', 'department', 'Commerce', 'designation', 'Clerk', 'date_of_joining', '2024-04-01',
                       'staff_category', 'non-teaching', 'employment_type', 'Part time', 'pan', 'FGHIJ5678K', 'bank_account', '99887766', 'ifsc', 'HDFC0000001', 'location', 'main campus', 'manager_code', 'T1'),
    jsonb_build_object('_row', 3, 'code', 'I2', 'full_name', 'Import Two', 'manager_code', 'I1', 'email', 'import2@example.com'),
    jsonb_build_object('_row', 4, 'code', 'T1', 'full_name', 'Duplicate of existing'),
    jsonb_build_object('_row', 5, 'code', 'I4', 'full_name', 'Bad PAN', 'pan', '123'),
    jsonb_build_object('_row', 6, 'code', 'I5', 'full_name', 'Full Aadhaar', 'aadhaar_last4', '123456789012'),
    jsonb_build_object('_row', 7, 'code', 'I6', 'full_name', 'Bad date', 'date_of_joining', '2025-02-30'),
    jsonb_build_object('_row', 8, 'code', 'I2', 'full_name', 'Repeated number'),
    jsonb_build_object('_row', 9, 'code', 'I7', 'full_name', 'Nowhere', 'location', 'Moon base'),
    jsonb_build_object('_row', 10, 'code', 'I8', 'full_name', 'Lost manager', 'manager_code', 'ZZ9')), array['I1', 'I2', 'ELSEWHERE']);
  -- a manager that sits in another chunk of the same file is known
  v := hr.import_check(o1, jsonb_build_array(jsonb_build_object('_row', 2, 'code', 'I9', 'full_name', 'Nine', 'manager_code', 'ELSEWHERE')), array['ELSEWHERE', 'I9']);
  if (v->>'ok')::int <> 1 then raise exception 'FAIL 23b: manager in another chunk not known %', v; end if;
  v := hr.import_check(o1, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'I1', 'full_name', 'Import One', 'department', 'Commerce', 'designation', 'Clerk', 'date_of_joining', '2024-04-01',
                       'staff_category', 'non-teaching', 'employment_type', 'Part time', 'pan', 'FGHIJ5678K', 'bank_account', '99887766', 'ifsc', 'HDFC0000001', 'location', 'main campus', 'manager_code', 'T1'),
    jsonb_build_object('_row', 3, 'code', 'I2', 'full_name', 'Import Two', 'manager_code', 'I1', 'email', 'import2@example.com'),
    jsonb_build_object('_row', 4, 'code', 'T1', 'full_name', 'Duplicate of existing'),
    jsonb_build_object('_row', 5, 'code', 'I4', 'full_name', 'Bad PAN', 'pan', '123'),
    jsonb_build_object('_row', 6, 'code', 'I5', 'full_name', 'Full Aadhaar', 'aadhaar_last4', '123456789012'),
    jsonb_build_object('_row', 7, 'code', 'I6', 'full_name', 'Bad date', 'date_of_joining', '2025-02-30'),
    jsonb_build_object('_row', 8, 'code', 'I2', 'full_name', 'Repeated number'),
    jsonb_build_object('_row', 9, 'code', 'I7', 'full_name', 'Nowhere', 'location', 'Moon base'),
    jsonb_build_object('_row', 10, 'code', 'I8', 'full_name', 'Lost manager', 'manager_code', 'ZZ9')));
  if (v->>'rows')::int <> 9 or (v->>'ok')::int <> 1 then raise exception 'FAIL 24: check summary %', v; end if;
  -- I2 appears twice, so it is reported on both rows; I1 alone is fine
  select count(*) into n from jsonb_array_elements(v->'errors') x where (x->>'row')::int in (3, 4, 5, 6, 7, 8, 9, 10);
  if n <> 8 then raise exception 'FAIL 25: error rows %', v; end if;
  select count(*) into n from hr.employee where org_id = o1 and code like 'I%';
  if n <> 0 then raise exception 'FAIL 26: check saved rows'; end if;

  job := hr.import_start(o1, 'staff.xlsx', 4);
  v := hr.import_chunk(job, jsonb_build_array(
    jsonb_build_object('_row', 2, 'code', 'I1', 'full_name', 'Import One', 'department', 'commerce', 'designation', 'Clerk', 'date_of_joining', '2024-04-01',
                       'staff_category', 'non-teaching', 'employment_type', 'Part time', 'pan', 'FGHIJ5678K', 'bank_account', '99887766', 'ifsc', 'HDFC0000001', 'location', 'main campus', 'manager_code', 'T1', 'uan', '111122223333'),
    jsonb_build_object('_row', 3, 'code', 'I2', 'full_name', 'Import Two', 'manager_code', 'I1', 'department', 'Commerce'),
    jsonb_build_object('_row', 4, 'code', 'I4', 'full_name', 'Bad PAN', 'pan', '123'),
    jsonb_build_object('_row', 5, 'code', 'I5', 'full_name', 'Bad date', 'date_of_joining', '31/02/2025')));
  if (v->>'imported')::int <> 2 or (v->>'failed')::int <> 2 then raise exception 'FAIL 27: chunk result %', v; end if;
  select count(*) into n from hr.employee where org_id = o1 and code in ('I4', 'I5');
  if n <> 0 then raise exception 'FAIL 28: bad rows were saved'; end if;
  select count(*) into n from hr.department where org_id = o1 and lower(name) = 'commerce';
  if n <> 1 then raise exception 'FAIL 29: department created % times', n; end if;
  select count(*) into n from hr.employee i join hr.employee m on m.id = i.manager_id
   where i.org_id = o1 and i.code = 'I2' and m.code = 'I1';
  if n <> 1 then raise exception 'FAIL 30: manager inside the file not linked'; end if;
  select count(*) into n from hr.employee i join hr.employee_private p on p.employee_id = i.id
   where i.org_id = o1 and i.code = 'I1' and p.pan_masked = 'XXXXXX678K' and p.uan = '111122223333' and i.staff_category = 'non_teaching' and i.employment_type = 'part_time' and i.location_id = l1;
  if n <> 1 then raise exception 'FAIL 31: import details wrong'; end if;
  select count(*) into n from hr.import_job where id = job and imported = 2 and failed = 2 and status = 'done' and jsonb_array_length(errors) = 2;
  if n <> 1 then raise exception 'FAIL 32: job record wrong'; end if;
  if (select errors::text from hr.import_job where id = job) like '%FGHIJ5678K%' then raise exception 'FAIL 33: row values kept in job'; end if;
  select * into r from hr.reveal_statutory((select id from hr.employee where org_id = o1 and code = 'I1'));
  if r.o_pan <> 'FGHIJ5678K' or r.o_account <> '99887766' then raise exception 'FAIL 34: imported PAN or bank lost'; end if;
  select count(*) into n from hr.service_event where employee_id = (select id from hr.employee where org_id = o1 and code = 'I1') and kind = 'joined';
  if n <> 1 then raise exception 'FAIL 35: imported employee has no joined event'; end if;

  -- saved views belong to the person
  insert into hr.saved_view (org_id, name, query) values (o1, 'Teaching staff', 'cat=teaching');

  -- ---------------------------------------------------------------- as B (an ordinary employee)
  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  if hr.can_edit_records(o1) then raise exception 'FAIL 40: employee can edit records'; end if;
  select count(*) into n from hr.employee_private;
  if n <> 1 then raise exception 'FAIL 41: employee sees % private rows', n; end if;
  select count(*) into n from hr.service_event;
  if n < 5 then raise exception 'FAIL 42: employee cannot see own service book (%)', n; end if;
  if exists (select 1 from hr.service_event where employee_id <> eb_id) then raise exception 'FAIL 43: employee sees others service book'; end if;
  begin perform * from hr.reveal_statutory(ea); raise exception 'FAIL 44: employee revealed another person';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  select * into r from hr.reveal_statutory(eb_id);
  if r.o_pan <> 'ABCDE1234F' then raise exception 'FAIL 45: employee cannot see own PAN'; end if;
  begin perform hr.save_statutory(eb_id, '{"uan":"999988887777"}'); raise exception 'FAIL 46: employee changed statutory details';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.add_service_event(eb_id, 'award', '2025-01-01'); raise exception 'FAIL 47: employee wrote own service book';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.issue_letter(eb_id, tpl); raise exception 'FAIL 48: employee issued a letter';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.import_check(o1, '[]'::jsonb); raise exception 'FAIL 49: employee ran import check';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- own contact details
  perform hr.save_personal(eb_id, '{"phone":"9876543210","blood_group":"o+","marital_status":"Married","address_current":"12 Park Road","pincode":"560001","emergency_name":"Spouse","emergency_phone":"9000000000"}');
  select count(*) into n from hr.employee e join hr.employee_private p on p.employee_id = e.id
   where e.id = eb_id and e.phone = '9876543210' and e.blood_group = 'O+' and e.marital_status = 'married' and p.address_current = '12 Park Road';
  if n <> 1 then raise exception 'FAIL 50: own details not saved'; end if;
  begin perform hr.save_personal(ea, '{"phone":"1"}'); raise exception 'FAIL 51: employee changed someone else';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.save_personal(eb_id, '{"pincode":"12"}'); raise exception 'FAIL 52: bad pincode accepted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- own documents: may add (unverified), may not mark verified, may not add for others
  insert into hr.document (org_id, employee_id, kind, title, storage_key) values (o1, eb_id, 'education', 'MSc', 'hr/' || o1 || '/' || eb_id || '/test-1') returning id into doc;
  begin
    insert into hr.document (org_id, employee_id, kind, title, storage_key, verified_by, verified_at) values (o1, eb_id, 'education', 'Self verified', 'hr/' || o1 || '/' || eb_id || '/test-2', ub, now());
    raise exception 'FAIL 53: self-verified document';
  exception when insufficient_privilege or others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin
    insert into hr.document (org_id, employee_id, kind, title, storage_key) values (o1, ea, 'other', 'For someone else', 'hr/' || o1 || '/' || ea || '/test-3');
    raise exception 'FAIL 54: document added for another person';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  update hr.document set verified_by = ub where id = doc;
  select count(*) into n from hr.document where id = doc and verified_by is not null;
  if n <> 0 then raise exception 'FAIL 55: employee verified own document'; end if;

  -- own letters
  select count(*) into n from hr.letter;
  if n <> 2 then raise exception 'FAIL 56: employee sees % letters', n; end if;

  -- changing PAN or bank goes to HR
  rq := hr.request_private_change(o1, '{"pan":"ZZZZZ9999Z","bank_account":"555566667777","ifsc":"ICIC0000002","bank_name":"ICICI"}');
  begin perform hr.request_private_change(o1, '{"pan":"ZZZZZ9999Y"}'); raise exception 'FAIL 57: second pending request accepted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  select * into r from hr.reveal_statutory(eb_id);
  if r.o_pan <> 'ABCDE1234F' then raise exception 'FAIL 58: PAN changed before approval'; end if;
  begin perform hr.decide_private_change(rq, true); raise exception 'FAIL 59: employee approved own request';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- ---------------------------------------------------------------- as A again: approve
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  perform hr.decide_private_change(rq, true, 'Checked cheque');
  select * into r from hr.reveal_statutory(eb_id);
  if r.o_pan <> 'ZZZZZ9999Z' or r.o_account <> '555566667777' or r.o_ifsc <> 'ICIC0000002' then raise exception 'FAIL 60: approved change not applied'; end if;
  select count(*) into n from hr.employee_private where employee_id = eb_id and pan_masked = 'XXXXXX999Z' and bank_name = 'ICICI' and uan = '100200300400';
  if n <> 1 then raise exception 'FAIL 61: masked values or other details lost'; end if;
  reset role;
  select count(*) into n from hr.private_change_secret where request_id = rq;
  if n <> 0 then raise exception 'FAIL 62: request ciphertext kept after decision'; end if;
  set local role authenticated;

  -- ---------------------------------------------------------------- payroll role: reads statutory details, edits nothing
  reset role;
  insert into hr.role_grant (org_id, user_id, role) values (o1, uc, 'payroll');
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_edit_records(o1) then raise exception 'FAIL 63: payroll can edit records'; end if;
  select count(*) into n from hr.employee_private where org_id = o1;
  if n < 2 then raise exception 'FAIL 64: payroll cannot read statutory details (%)', n; end if;
  select * into r from hr.reveal_statutory(eb_id);
  if r.o_pan <> 'ZZZZZ9999Z' then raise exception 'FAIL 65: payroll cannot reveal'; end if;
  begin perform hr.save_statutory(eb_id, '{"uan":"999988887777"}'); raise exception 'FAIL 66: payroll changed statutory details';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  select count(*) into n from hr.document where org_id = o1;
  if n <> 0 then raise exception 'FAIL 67: payroll reads documents'; end if;
  reset role;
  delete from hr.role_grant where org_id = o1 and user_id = uc;
  -- the account owner without an HR role (is_admin is still true) no longer edits records
  delete from hr.role_grant where org_id = o1 and user_id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if hr.can_edit_records(o1) then raise exception 'FAIL 68: owner without a role edits records'; end if;
  select count(*) into n from hr.employee_private where org_id = o1;
  if n <> 0 then raise exception 'FAIL 69: owner without a role reads statutory details'; end if;

  -- ---------------------------------------------------------------- as C (another organisation)
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  select count(*) into n from hr.employee where org_id = o1;
  select n + count(*) into n from hr.employee_private where org_id = o1;
  select n + count(*) into n from hr.service_event where org_id = o1;
  select n + count(*) into n from hr.document where org_id = o1;
  select n + count(*) into n from hr.letter where org_id = o1;
  select n + count(*) into n from hr.family_member where org_id = o1;
  select n + count(*) into n from hr.qualification where org_id = o1;
  select n + count(*) into n from hr.import_job where org_id = o1;
  select n + count(*) into n from hr.private_access_log where org_id = o1;
  select n + count(*) into n from hr.letter_template where org_id = o1;
  select n + count(*) into n from hr.saved_view where org_id = o1;
  if n <> 0 then raise exception 'FAIL 70: other organisation sees % rows', n; end if;
  begin perform * from hr.reveal_statutory(eb_id); raise exception 'FAIL 71: other organisation revealed PAN';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.add_service_event(eb_id, 'award', '2025-01-01'); raise exception 'FAIL 72: other organisation wrote service book';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.import_chunk(job, '[]'::jsonb); raise exception 'FAIL 73: other organisation imported into o1';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform hr.note_private_view(o1, eb_id, 'statutory'); raise exception 'FAIL 74: other organisation wrote access log';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;

  -- ---------------------------------------------------------------- removing the organisation takes everything with it
  reset role;
  delete from core.organisation where id = o1;
  select count(*) into n from hr.service_event where org_id = o1;
  if n <> 0 then raise exception 'FAIL 80: service book left after organisation removed'; end if;
  select count(*) into n from hr.employee_secret where org_id = o1;
  if n <> 0 then raise exception 'FAIL 81: ciphertext left after organisation removed'; end if;

  raise exception 'HR_0275_TEST_PASSED';
end $$;
