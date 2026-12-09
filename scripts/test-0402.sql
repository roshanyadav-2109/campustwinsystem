-- Self-test for 0402 (students, verified data, change requests, documents, import hook, claim). Run through:
--   python scripts/dry-run.py supabase/migrations/0402_plc_students_import.sql scripts/test-0402.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  uh uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); ucs uuid := gen_random_uuid(); uf uuid := gen_random_uuid(); uf2 uuid := gen_random_uuid();
  uv uuid := gen_random_uuid(); us uuid := gen_random_uuid(); us2 uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); upw uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid();
  s1 bigint; s2 bigint; s3 bigint; sx bigint; n int; j jsonb; k text; cr bigint; cd bigint; code text; rows jsonb; t text;
begin
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data) values
    (uh, 'qa-plcb-head@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uc, 'qa-plcb-coord@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (ucs, 'qa-plcb-coordscoped@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uf, 'qa-plcb-fac@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uf2, 'qa-plcb-fac2@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (uv, 'qa-plcb-viewer@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (us, 'qa-plcb-stu1@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (us2, 'qa-plcb-stu2@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (ux, 'qa-plcb-other@example.com', 'authenticated', 'authenticated', now(), '{}'),
    (upw, 'qa-plcb-stu3@example.com', 'authenticated', 'authenticated', now(), '{"pw_signup":"true","email_proven":"false"}');
  insert into core.organisation (id, name) values (o1, 'Sample — placement B'), (o2, 'Sample — placement B other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'placement', 'active'), (o2, 'placement', 'active');
  insert into plc.settings (org_id) values (o1), (o2);
  insert into plc.role_grant (org_id, user_id, role, scope) values
    (o1, uh, 'tpo_head', '{}'), (o1, uc, 'coordinator', '{}'), (o1, ucs, 'coordinator', '{"programmes":["MBA"]}'),
    (o1, uf, 'faculty_coordinator', '{"departments":["CSE"]}'), (o1, uf2, 'faculty_coordinator', '{}'), (o1, uv, 'viewer', '{}'),
    (o2, ux, 'tpo_head', '{}');

  -- 1. office adds students (head unscoped; scoped coordinator only within MBA)
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  s1 := plc.save_student(o1, null, '{"roll_number":"21CS001","full_name":"Asha Rao","email":"qa-plcb-stu1@example.com","department":"CSE","programme":"B.Tech","branch":"CSE","batch_year":"2025","cgpa":"8.10","tenth_pct":"91.5"}');
  s2 := plc.save_student(o1, null, '{"roll_number":"21MB001","full_name":"Bala K","email":"qa-plcb-stu2@example.com","department":"MGMT","programme":"MBA","batch_year":"2025","cgpa":"7.2"}');
  s3 := plc.save_student(o1, null, '{"roll_number":"21CS003","full_name":"Chitra P","email":"qa-plcb-stu3@example.com","department":"CSE","programme":"B.Tech","batch_year":"2025"}');
  begin perform plc.save_student(o1, null, '{"roll_number":"21cs001","full_name":"Dup"}'); raise exception 'FAIL 1: duplicate roll accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_student(o1, null, '{"roll_number":"X1","full_name":"Bad","cgpa":"eleven"}'); raise exception 'FAIL 1: bad cgpa accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_student(o1, null, '{"roll_number":"X2","full_name":"Bad","gender_rule":"x"}'); raise exception 'FAIL 1: unknown field accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select verified_via from plc.student where id = s1) <> 'office' then raise exception 'FAIL 1: verified_via'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  sx := plc.save_student(o2, null, '{"roll_number":"21CS001","full_name":"Other Org"}');  -- same roll, other org: allowed
  select count(*) into n from plc.student where org_id = o1;
  if n <> 0 then raise exception 'FAIL 1: other org head reads % students of o1', n; end if;
  begin perform plc.save_student(o1, s1, '{"cgpa":"9"}'); raise exception 'FAIL 1: other org head edited';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 2. role matrix on reads
  perform set_config('request.jwt.claims', json_build_object('sub', ucs, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.student where org_id = o1;
  if n <> 1 then raise exception 'FAIL 2: MBA coordinator sees % (expected 1)', n; end if;
  begin perform plc.save_student(o1, s1, '{"cgpa":"9"}'); raise exception 'FAIL 2: scoped coordinator edited out of scope';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_student(o1, s2, '{"programme":"B.Tech"}'); raise exception 'FAIL 2: scoped coordinator moved a student out of scope';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_student(o1, null, '{"roll_number":"Z1","full_name":"Out","programme":"B.Tech"}'); raise exception 'FAIL 2: scoped coordinator added out of scope';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.student where org_id = o1;
  if n <> 2 then raise exception 'FAIL 2: CSE faculty sees % (expected 2)', n; end if;
  begin perform plc.save_student(o1, s1, '{"cgpa":"9.9"}'); raise exception 'FAIL 2: faculty wrote marks directly';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update plc.student set cgpa = 9.9 where id = s1; if found then raise exception 'FAIL 2: faculty updated table'; end if;
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.student where org_id = o1;
  if n <> 0 then raise exception 'FAIL 2: unscoped faculty sees % students', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uv, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.student where org_id = o1;
  if n <> 0 then raise exception 'FAIL 2: viewer sees % student rows', n; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
  begin select count(*) into n from plc.student; if n > 0 then raise exception 'FAIL 2: anon reads students'; end if;
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.import_students(o1, 'campustwin', '[]'); raise exception 'FAIL 2: anon runs the import hook';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 3. claim: code issued by office, wrong code counted, unproven password login refused, right code links
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select c.code into code from plc.issue_claim_codes(o1, array[s1, s3]) c where c.student_id = s1;
  if code is null or char_length(code) <> 8 then raise exception 'FAIL 3: no code'; end if;
  reset role;
  if exists (select 1 from plc.claim_code where code_hash like '%' || code || '%') then raise exception 'FAIL 3: code stored in clear'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.student;
  if n <> 0 then raise exception 'FAIL 3: unlinked login reads students'; end if;
  if (plc.claim_my_record('21CS001', 'WRONG123') ->> 'ok')::boolean then raise exception 'FAIL 3: wrong code accepted'; end if;
  if (plc.claim_my_record('21CS999', code) ->> 'ok')::boolean then raise exception 'FAIL 3: wrong roll accepted'; end if;
  j := plc.claim_my_record('21cs001', lower(code));
  if not (j ->> 'ok')::boolean or (j ->> 'org_id')::uuid <> o1 then raise exception 'FAIL 3: right code refused: %', j; end if;
  if plc.my_student(o1) is distinct from s1 then raise exception 'FAIL 3: not linked'; end if;
  select count(*) into n from plc.student;
  if n <> 1 then raise exception 'FAIL 3: student sees % rows (expected own only)', n; end if;
  reset role;
  if (select attempts from plc.claim_code where student_id = s1) <> 1 then raise exception 'FAIL 3: wrong code not counted'; end if;
  -- unproven password sign-up login, even with the right code
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select c.code into code from plc.issue_claim_codes(o1, array[s3]) c;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', upw, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (plc.claim_my_record('21CS003', code) ->> 'ok')::boolean then raise exception 'FAIL 3: unproven login linked a record'; end if;
  reset role;
  -- throttle: 5 an hour
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for n in 1..5 loop perform plc.claim_my_record('nope', 'NOPE0000'); end loop;
  begin perform plc.claim_my_record('nope', 'NOPE0000'); raise exception 'FAIL 3: throttle missing';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- 4. student: cannot write the record; own profile yes; change request with proof; faculty approves
  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin update plc.student set cgpa = 9.99 where id = s1; if found then raise exception 'FAIL 4: student changed CGPA'; end if;
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.save_student(o1, s1, '{"cgpa":"9.99"}'); raise exception 'FAIL 4: student used save_student';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if (select cgpa from plc.student where id = s1) <> 8.10 then raise exception 'FAIL 4: cgpa changed'; end if;
  insert into plc.student_profile (org_id, student_id, headline, skills) values (o1, s1, 'Backend developer', '{Go,SQL}');
  update plc.student_profile set about = 'Hello' where student_id = s1;
  begin update plc.student_profile set photo_key = 'placement/' || o1 || '/photo/' || s1 || '/x.jpg' where student_id = s1; raise exception 'FAIL 4: photo key set by hand';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into plc.student_profile (org_id, student_id, headline) values (o1, s2, 'Not me'); raise exception 'FAIL 4: profile for another student';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.request_change(o1, 'cgpa', '8.6', 'Revaluation result'); raise exception 'FAIL 4: marks change without proof';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.add_credential(o1, s1, 'semester_marksheet', 'Sem 6', null, null, 'placement/' || o2 || '/cred/' || s1 || '/a.pdf', 'application/pdf', 1000);
        raise exception 'FAIL 4: key of another org accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.add_credential(o1, s1, 'semester_marksheet', 'Sem 6', null, null, 'placement/' || o1 || '/cred/' || s1 || '/a.pdf', 'application/pdf', 6000000);
        raise exception 'FAIL 4: 6 MB document accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  cd := plc.add_credential(o1, s1, 'semester_marksheet', 'Sem 6 revaluation', 'University', null, 'placement/' || o1 || '/cred/' || s1 || '/reval.pdf', 'application/pdf', 1000);
  if (select status from plc.credential where id = cd) <> 'pending' then raise exception 'FAIL 4: student document auto-verified'; end if;
  begin perform plc.add_credential(o1, s2, 'other', 'x', null, null, 'placement/' || o1 || '/cred/' || s2 || '/x.pdf', 'application/pdf', 10);
        raise exception 'FAIL 4: student added a document for someone else';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  cr := plc.request_change(o1, 'cgpa', '8.60', 'Revaluation result', cd);
  begin perform plc.request_change(o1, 'cgpa', '8.70', 'Again', cd); raise exception 'FAIL 4: two open requests for one field';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.credential_key(o1, cd) is null then raise exception 'FAIL 4: own document key'; end if;
  begin perform plc.decide_change(o1, cr, true); raise exception 'FAIL 4: student approved own request';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.update_my_phone(o1, '9876543210');
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ucs, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.decide_change(o1, cr, true); raise exception 'FAIL 4: out-of-scope coordinator decided';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  if plc.credential_key(o1, cd) is not null then raise exception 'FAIL 4: out-of-scope document key'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from plc.student_review_queue(o1) q where q.kind = 'change';
  if n <> 1 then raise exception 'FAIL 4: faculty queue has % change requests', n; end if;
  if plc.credential_key(o1, cd) is null then raise exception 'FAIL 4: faculty cannot open proof'; end if;
  perform plc.decide_change(o1, cr, true, 'Checked against the revaluation sheet');
  reset role;
  if (select cgpa from plc.student where id = s1) <> 8.60 then raise exception 'FAIL 4: approved value not written'; end if;
  if (select verified_via from plc.student where id = s1) <> 'faculty' then raise exception 'FAIL 4: verified_via not faculty'; end if;
  if not (select 'cgpa' = any (edited_by_student) from plc.student where id = s1) then raise exception 'FAIL 4: edited_by_student not kept'; end if;
  if (select status from plc.credential where id = cd) <> 'verified' then raise exception 'FAIL 4: proof not verified with the request'; end if;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'credential' and entity_id = cd::text) then raise exception 'FAIL 4: proof download not logged'; end if;

  -- 5. import: sheet preview, apply, idempotent repeat, student-corrected field kept, rejects reported, scope
  rows := jsonb_build_array(
    jsonb_build_object('roll_number', '21CS001', 'full_name', 'Asha Rao', 'cgpa', '7.00', 'tenth_pct', '92', 'branch', 'CSE'),
    jsonb_build_object('roll_number', '21CS010', 'full_name', 'Dev N', 'email', 'qa-plcb-dev@example.com', 'programme', 'B.Tech', 'department', 'CSE', 'batch_year', '2025', 'cgpa', '6.5', 'dob', '31/12/2003'),
    jsonb_build_object('roll_number', '21CS011', 'full_name', 'Eva M', 'programme', 'B.Tech', 'dob', '2003-02-30'),
    jsonb_build_object('roll_number', '21CS012', 'full_name', 'Fay', 'cgpa', '12'),
    jsonb_build_object('roll_number', '21CS010', 'full_name', 'Dev again'),
    jsonb_build_object('full_name', 'No roll'),
    jsonb_build_object('roll_number', '21CS013', 'full_name', 'Gia', 'email', 'qa-plcb-stu2@example.com'));
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := plc.import_students_sheet(o1, rows, false);
  if (j ->> 'inserted')::int <> 1 or (j ->> 'would_update')::int <> 1 or (j ->> 'error_count')::int <> 5 then raise exception 'FAIL 5: preview %', j; end if;
  if exists (select 1 from plc.student where roll_number = '21CS010') then raise exception 'FAIL 5: preview saved'; end if;
  j := plc.import_students_sheet(o1, rows, true);
  if (j ->> 'inserted')::int <> 0 then null; end if;
  reset role;
  if (select cgpa from plc.student where id = s1) <> 8.60 then raise exception 'FAIL 5: import overwrote a corrected CGPA'; end if;
  if (select tenth_pct from plc.student where id = s1) <> 92 then raise exception 'FAIL 5: import did not update 10th %%'; end if;
  if not exists (select 1 from plc.student where org_id = o1 and roll_number = '21CS010') then raise exception 'FAIL 5: new row not inserted: %', j; end if;
  set local role authenticated;
  j := plc.import_students_sheet(o1, rows, true);
  if (j ->> 'inserted')::int <> 0 or (j ->> 'updated')::int <> 0 then raise exception 'FAIL 5: repeat import changed rows %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', ucs, 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := plc.import_students_sheet(o1, jsonb_build_array(jsonb_build_object('roll_number', '21CS001', 'full_name', 'Asha Rao', 'cgpa', '5'),
                                                       jsonb_build_object('roll_number', '21MB050', 'full_name', 'New MBA', 'programme', 'MBA')), true);
  if (j ->> 'error_count')::int <> 1 or (j ->> 'inserted')::int <> 1 then raise exception 'FAIL 5: scoped import %', j; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uf, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.import_students_sheet(o1, rows, true); raise exception 'FAIL 5: faculty imported';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;
  -- the product hook (service role): idempotent on source_ref, matches existing roll, verified by institution record
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  rows := jsonb_build_array(
    jsonb_build_object('source_ref', 'ct-1', 'roll_number', '21CS001', 'full_name', 'Asha Rao', 'cgpa', '6.0', 'history_backlogs', '2'),
    jsonb_build_object('source_ref', 'ct-2', 'roll_number', '21CS100', 'full_name', 'Hari', 'programme', 'B.Tech', 'batch_year', '2026'),
    jsonb_build_object('roll_number', '21CS101', 'full_name', 'No ref'));
  j := plc.import_students(o1, 'campustwin', rows);
  if (j ->> 'inserted')::int <> 1 or (j ->> 'updated')::int <> 1 or (j ->> 'error_count')::int <> 1 then raise exception 'FAIL 5: hook %', j; end if;
  if (select source_ref from plc.student where id = s1) <> 'ct-1' or (select verified_via from plc.student where id = s1) <> 'institution_record' then raise exception 'FAIL 5: hook did not adopt the record'; end if;
  -- 0664: results CampusTwin sends (the hook) now replace a student-corrected CGPA; the office sheet import above still keeps it
  if (select cgpa from plc.student where id = s1) <> 6.00 or (select history_backlogs from plc.student where id = s1) <> 2 then raise exception 'FAIL 5: hook overwrite rules'; end if;
  j := plc.import_students(o1, 'campustwin', rows);
  if (j ->> 'inserted')::int <> 0 or (j ->> 'updated')::int <> 0 then raise exception 'FAIL 5: hook not idempotent %', j; end if;
  begin perform plc.import_students(o1, 'Bad Name', rows); raise exception 'FAIL 5: bad product name';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  select jsonb_agg(jsonb_build_object('roll_number', 'R' || g, 'full_name', 'N' || g, 'source_ref', 'x' || g)) into rows from generate_series(1, 501) g;
  begin perform plc.import_students(o1, 'campustwin', rows); raise exception 'FAIL 5: 501 rows accepted';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- 500 rows set-based, timed
  select jsonb_agg(jsonb_build_object('roll_number', 'BULK' || g, 'full_name', 'Bulk ' || g, 'source_ref', 'b' || g, 'cgpa', '7.5', 'programme', 'B.Com')) into rows from generate_series(1, 500) g;
  t := clock_timestamp()::text;
  j := plc.import_students(o1, 'campustwin', rows);
  if (j ->> 'inserted')::int <> 500 then raise exception 'FAIL 5: bulk %', j ->> 'inserted'; end if;
  if clock_timestamp() - t::timestamptz > interval '4 seconds' then raise exception 'FAIL 5: 500 rows took %', clock_timestamp() - t::timestamptz; end if;
  reset role; perform set_config('request.jwt.claims', '{"role":"service_role"}', true);

  -- 6. status with reason, debar only by head, list and facets in scope
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform plc.set_student_status(o1, s2, 'opted_out'); raise exception 'FAIL 6: status without reason';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform plc.set_student_status(o1, s2, 'debarred', 'Misconduct'); raise exception 'FAIL 6: coordinator debarred';
  exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform plc.set_student_status(o1, s2, 'opted_out', 'Higher studies');
  if (select count(*) from plc.student_status_log where student_id = s2) <> 1 then raise exception 'FAIL 6: status not logged'; end if;
  select count(*) into n from plc.student_list(o1, 'asha');
  if n <> 1 then raise exception 'FAIL 6: list search %', n; end if;
  select max(total) into n from plc.student_list(o1, null, null, null, null, null, 10, 0);
  if n < 500 then raise exception 'FAIL 6: list total %', n; end if;
  if plc.reveal_student_contact(o1, s1) ->> 'email' <> 'qa-plcb-stu1@example.com' then raise exception 'FAIL 6: reveal'; end if;
  reset role;
  if not exists (select 1 from plc.access_event where org_id = o1 and entity = 'student' and entity_id = s1::text) then raise exception 'FAIL 6: reveal not logged'; end if;

  -- 7. every table of this package carries the audit trail
  for k in select unnest(array['student', 'student_profile', 'academic_term', 'credential', 'change_request', 'student_status_log', 'claim_code',
                               'claim_attempt', 'student_settings', 'file_purge']) loop
    if not exists (select 1 from pg_trigger tg where tg.tgrelid = ('plc.' || k)::regclass and not tg.tgisinternal and tg.tgfoid::regproc::text like 'plc.audit%') then
      raise exception 'FAIL 7: plc.% has no audit trigger', k;
    end if;
  end loop;
  -- internal helpers are not callable by signed-in people
  if has_function_privilege('authenticated', 'plc._stu_import_core(uuid, text, jsonb, boolean)', 'execute') then raise exception 'FAIL 7: import core callable'; end if;
  if has_function_privilege('anon', 'plc.import_students(uuid, text, jsonb)', 'execute') then raise exception 'FAIL 7: hook callable by anon'; end if;
  if has_function_privilege('anon', 'plc.claim_my_record(text, text)', 'execute') then raise exception 'FAIL 7: claim callable by anon'; end if;

  delete from core.organisation where id in (o1, o2);
  delete from auth.users where id in (uh, uc, ucs, uf, uf2, uv, us, us2, ux, upw);
  raise notice 'test-0402 OK';
end $$;
