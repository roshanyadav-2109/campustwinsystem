-- Self-test for 1044 (Eternity Admissions documents, checklist, form versions, fees through Finance). Run rolled back by migrate.sh.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
  perform set_config('adm.wok', '', true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); uver uuid := gen_random_uuid(); ucs uuid := gen_random_uuid();
  o uuid; fo uuid; code text; pb bigint; pm bigint; fid bigint; tok text; app bigint; r jsonb; d1 bigint; d2 bigint; d3 bigint; k text; v int; pay jsonb; n int;
begin
  insert into auth.users (id, email, aud, role) values
    (uown, 'admissions@qa1044.example.org', 'authenticated', 'authenticated'),
    (uver, 'verification@qa1044.example.org', 'authenticated', 'authenticated'),
    (ucs, 'counsellor.mba@qa1044.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1044 College', 'college', 'admissions@qa1044.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1044.example.org');
  select public_code into code from adm.settings where org_id = o;
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BTECH","name":"B.Tech","app_fee":1200}');
  pm := adm.save_programme(o, '{"code":"MBA","name":"MBA","level":"pg"}');
  perform adm.grant_role(o, 'verification@qa1044.example.org', 'verifier', '{}');
  perform adm.grant_role(o, 'counsellor.mba@qa1044.example.org', 'verifier', '{"programmes":["MBA"]}');
  fid := adm.save_form(o, jsonb_build_object('name', 'UG 2027', 'programme_ids', jsonb_build_array(pb), 'is_open', true,
           'documents', '[{"kind":"marksheet12","label":"Class 12 marksheet","required":true},{"kind":"photo","label":"Photo"}]'::jsonb));
  -- A. form versions: the insert is version 1, each save one more
  if adm._form_version(fid) <> 1 then raise exception 'FAIL A1: version %', adm._form_version(fid); end if;
  perform adm.save_form(o, jsonb_build_object('id', fid, 'name', 'UG 2027', 'programme_ids', jsonb_build_array(pb), 'is_open', true,
           'documents', '[{"kind":"marksheet12","label":"Class 12 marksheet","required":true},{"kind":"photo","label":"Photo"}]'::jsonb));
  if adm._form_version(fid) <> 2 then raise exception 'FAIL A2'; end if;
  -- B. checklist rules by programme and category
  perform adm.save_doc_rule(o, jsonb_build_object('programme_id', pb, 'category', 'obc', 'label', 'OBC non-creamy layer certificate', 'needs_original', true));
  perform adm.save_doc_rule(o, jsonb_build_object('programme_id', pm, 'label', 'Graduation marksheet'));
  perform adm.save_doc_rule(o, jsonb_build_object('category', 'pwd', 'label', 'Disability certificate'));
  perform pg_temp.as_user(ucs);
  if not pg_temp.refused(format('select adm.save_doc_rule(%L, %L)', o, '{"label":"x doc"}'), 'Only an admissions head') then raise exception 'FAIL B1'; end if;

  -- C. an applicant: session, draft, submit
  perform pg_temp.as_user(null);
  perform adm.portal_code_request(code, 'asha@example.com');
  update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':asha@example.com:123456', 'sha256'), 'hex') where org_id = o and email = 'asha@example.com';
  tok := adm.portal_sign_in(code, 'asha@example.com', '123456');
  r := adm.portal_save(code, tok, fid, jsonb_build_object('full_name', 'Asha Verma', 'programme1_id', pb, 'category', 'obc', 'pwd', false), false);
  app := (r ->> 'id')::bigint;
  r := adm.portal_docs(code, tok, app);
  if jsonb_array_length(r -> 'checklist') <> 3 then raise exception 'FAIL C1: checklist %', r -> 'checklist'; end if;   -- marksheet, photo, OBC (not MBA, not PwD)
  if (r ->> 'docs_ok')::boolean then raise exception 'FAIL C2: nothing uploaded yet'; end if;
  -- keys only under the application's own folder, only allowed types and sizes
  k := 'admissions/' || o || '/app/' || app || '/0a1b2c3d-1111.pdf';
  if not pg_temp.refused(format('select adm.portal_doc_add(%L,%L,%s,%L,%L,%L,%L,%s)', code, tok, app, 'marksheet12', 'admissions/' || o || '/app/' || (app + 1) || '/0a1b2c3d-1111.pdf', 'm.pdf', 'application/pdf', 1000), 'not valid') then raise exception 'FAIL C3'; end if;
  if not pg_temp.refused(format('select adm.portal_doc_add(%L,%L,%s,%L,%L,%L,%L,%s)', code, tok, app, 'marksheet12', k, 'm.pdf', 'text/html', 1000), 'PDF, JPG') then raise exception 'FAIL C4'; end if;
  if not pg_temp.refused(format('select adm.portal_doc_add(%L,%L,%s,%L,%L,%L,%L,%s)', code, tok, app, 'aadhaar', k, 'm.pdf', 'application/pdf', 1000), 'not on the list') then raise exception 'FAIL C5'; end if;
  if not pg_temp.refused(format('select adm.portal_doc_add(%L,%L,%s,%L,%L,%L,%L,%s)', code, 'f' || substr(tok, 2), app, 'marksheet12', k, 'm.pdf', 'application/pdf', 1000), 'session') then raise exception 'FAIL C6'; end if;
  d1 := adm.portal_doc_add(code, tok, app, 'marksheet12', k, 'm.pdf', 'application/pdf', 1000);
  d2 := adm.portal_doc_add(code, tok, app, 'obc_non_creamy_layer_certificate', 'admissions/' || o || '/app/' || app || '/0a1b2c3d-2222.jpg', 'c.jpg', 'image/jpeg', 2000);
  -- a second file for the same document replaces the first
  d3 := adm.portal_doc_add(code, tok, app, 'marksheet12', 'admissions/' || o || '/app/' || app || '/0a1b2c3d-3333.pdf', 'm2.pdf', 'application/pdf', 3000);
  if (select status from adm.application_doc where id = d1) <> 'replaced' then raise exception 'FAIL C7'; end if;
  if (adm.portal_doc_file(code, tok, d3) ->> 'key') is null or adm.portal_doc_file(code, tok, d1) is not null then raise exception 'FAIL C8'; end if;
  r := adm.portal_save(code, tok, fid, jsonb_build_object('full_name', 'Asha Verma', 'dob', '2008-02-01', 'gender', 'female', 'phone', '9876500011', 'category', 'obc',
          'last_exam', 'Class 12', 'last_exam_pct', '88.4', 'programme1_id', pb, 'consent', true), true);
  if (select form_version from adm.application where id = app) <> 2 then raise exception 'FAIL C9: version stamp'; end if;

  -- D. the office checks: scope, return with a note, approve, docs_ok
  perform pg_temp.as_user(ucs);   -- verifier limited to MBA
  if adm.doc_can_open(o, d3) is not null then raise exception 'FAIL D1: out of scope'; end if;
  if not pg_temp.refused(format('select adm.check_doc(%L, %s, %L)', o, d3, '{"status":"approved"}'), 'Only verifiers') then raise exception 'FAIL D2'; end if;
  perform pg_temp.as_user(uver);
  if adm.doc_can_open(o, d3) is distinct from 'admissions/' || o || '/app/' || app || '/0a1b2c3d-3333.pdf' then raise exception 'FAIL D3'; end if;
  if not pg_temp.refused(format('select adm.check_doc(%L, %s, %L)', o, d2, '{"status":"returned"}'), 'Say what is wrong') then raise exception 'FAIL D4'; end if;
  perform adm.check_doc(o, d2, '{"status":"returned","note":"Certificate is older than one year"}');
  perform adm.check_doc(o, d3, '{"status":"approved","original_seen":true}');
  if (select docs_ok from adm.application where id = app) then raise exception 'FAIL D5: OBC certificate still missing'; end if;
  if (select count(*) from adm.verify_queue(o)) <> 0 then raise exception 'FAIL D6: nothing pending'; end if;
  perform pg_temp.as_user(null);
  d2 := adm.portal_doc_add(code, tok, app, 'obc_non_creamy_layer_certificate', 'admissions/' || o || '/app/' || app || '/0a1b2c3d-4444.pdf', 'c2.pdf', 'application/pdf', 2000);
  perform pg_temp.as_user(uver);
  if (select count(*) from adm.verify_queue(o)) <> 1 then raise exception 'FAIL D7'; end if;
  perform adm.check_doc(o, d2, '{"status":"approved","valid_until":"2027-03-31"}');
  if not (select docs_ok from adm.application where id = app) then raise exception 'FAIL D8: all needed approved'; end if;
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.portal_doc_add(%L,%L,%s,%L,%L,%L,%L,%s)', code, tok, app, 'marksheet12', 'admissions/' || o || '/app/' || app || '/0a1b2c3d-5555.pdf', 'm.pdf', 'application/pdf', 10), 'already approved') then raise exception 'FAIL D9'; end if;

  -- E. fees: no Finance yet -> pay at the office
  if adm._fee_due(app, 'application') <> 1200 then raise exception 'FAIL E1'; end if;
  if not pg_temp.refused(format('select adm.portal_pay_start(%L,%L,%s,%L)', code, tok, app, 'application'), 'not set up') then raise exception 'FAIL E2'; end if;
  -- a Finance organisation in the same account with the test gateway on
  fo := fin.signup_organisation('QA 1044 Finance', 'college', null, 'admissions@qa1044.example.org');
  update core.organisation set account_id = core.account_of_org(o) where id = fo;
  insert into fin.gateway_setting (org_id, provider, mode, active, enabled) values (fo, 'test', 'test', true, true);
  if adm._fin_org(o) is distinct from fo then raise exception 'FAIL E3: the only Finance organisation is chosen'; end if;
  pay := adm.portal_pay_start(code, tok, app, 'application');
  if pay ->> 'provider' <> 'test' or (pay ->> 'amount')::numeric <> 1200 then raise exception 'FAIL E4 %', pay; end if;
  if adm.portal_pay_start(code, tok, app, 'application') ->> 'public_id' <> pay ->> 'public_id' then raise exception 'FAIL E5: open attempt reused'; end if;
  if (adm.pay_order(pay ->> 'public_id') ->> 'purpose') <> 'application' then raise exception 'FAIL E6'; end if;
  r := adm.portal_pay_test(code, tok, pay ->> 'public_id', true);
  if not (r ->> 'ok')::boolean then raise exception 'FAIL E7: %', r; end if;
  if (select fee_status from adm.application where id = app) <> 'paid' then raise exception 'FAIL E8'; end if;
  if not exists (select 1 from fin.fee_applicant_receipt where org_id = fo and adm_payment_id is not null and is_test and amount = 1200) then raise exception 'FAIL E9: Finance receipt'; end if;
  if (select status from fin.fee_pay_order where public_id = pay ->> 'public_id') <> 'paid' then raise exception 'FAIL E10'; end if;
  -- repeat notice: same answer, no second receipt
  perform adm.pay_complete(pay ->> 'public_id', 'x', 1200);
  if (select count(*) from fin.fee_applicant_receipt where org_id = fo) <> 1 then raise exception 'FAIL E11'; end if;
  if not pg_temp.refused(format('select adm.portal_pay_start(%L,%L,%s,%L)', code, tok, app, 'application'), 'already paid') then raise exception 'FAIL E12'; end if;
  -- someone else's session cannot touch this payment
  perform adm.portal_code_request(code, 'ravi@example.com');
  update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':ravi@example.com:123456', 'sha256'), 'hex') where org_id = o and email = 'ravi@example.com';
  if not pg_temp.refused(format('select adm.portal_pay_test(%L,%L,%L,true)', code, adm.portal_sign_in(code, 'ravi@example.com', '123456'), pay ->> 'public_id'), 'Unknown payment') then raise exception 'FAIL E13'; end if;
  if not pg_temp.refused(format('select adm.portal_fees(%L,%L,%s)', code, tok, app + 999999), 'Unknown application') then raise exception 'FAIL E14'; end if;

  if not pg_temp.refused(format('select adm.portal_save(%L,%L,%s,%L,false)', code, tok, fid, '{}'), 'submitted and cannot be changed') then raise exception 'FAIL E15'; end if;
  -- F (next block): office records
end $$;

do $$
declare uown uuid; uver uuid; o uuid; app bigint; pc text; tok text; fid bigint; pb bigint; r jsonb;
begin
  select org_id into o from adm.settings where display_name = 'QA 1044 College';
  select id into uown from auth.users where email = 'admissions@qa1044.example.org';
  select id into uver from auth.users where email = 'verification@qa1044.example.org';
  select public_code into pc from adm.settings where org_id = o;
  select id into fid from adm.form where org_id = o;
  select id into pb from adm.programme where org_id = o and code = 'BTECH';
  perform adm.portal_code_request(pc, 'meena@example.com');
  update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':meena@example.com:123456', 'sha256'), 'hex') where org_id = o and email = 'meena@example.com';
  tok := adm.portal_sign_in(pc, 'meena@example.com', '123456');
  r := adm.portal_save(pc, tok, fid, jsonb_build_object('full_name', 'Meena Rao', 'dob', '2008-05-01', 'gender', 'female', 'phone', '9876500012', 'category', 'general',
          'last_exam', 'Class 12', 'last_exam_pct', '91', 'programme1_id', pb, 'consent', true), true);
  app := (r ->> 'id')::bigint;
  perform pg_temp.as_user(uver);
  if not pg_temp.refused(format('select adm.record_fee(%L,%s,%L)', o, app, '{"how":"office"}'), 'reference') then raise exception 'FAIL F1'; end if;
  if not pg_temp.refused(format('select adm.record_fee(%L,%s,%L)', o, app, '{"how":"waived","note":"merit"}'), 'Only an admissions head') then raise exception 'FAIL F2'; end if;
  perform adm.record_fee(o, app, '{"how":"office","reference":"UPI 4411"}');
  if (select fee_status from adm.application where id = app) <> 'paid' then raise exception 'FAIL F3'; end if;
  if not pg_temp.refused(format('select adm.record_fee(%L,%s,%L)', o, app, '{"how":"office","reference":"again"}'), 'already settled') then raise exception 'FAIL F4'; end if;
  if (adm.app_fees(o, app) -> 'payments' -> 0 ->> 'reference') <> 'UPI 4411' then raise exception 'FAIL F5'; end if;
  -- people never read file keys directly
  if has_column_privilege('authenticated', 'adm.application_doc', 'file_key', 'select') then raise exception 'FAIL F6: key readable'; end if;
  if has_function_privilege('authenticated', 'adm.pay_complete(text, text, numeric, text, timestamptz, text, numeric)', 'execute') then raise exception 'FAIL F7'; end if;
  if has_function_privilege('anon', 'adm.portal_docs(text, text, bigint)', 'execute') then raise exception 'FAIL F8'; end if;
  raise notice 'test-1044: all passed';
end $$;
