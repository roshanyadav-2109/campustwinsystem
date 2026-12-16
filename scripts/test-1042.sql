-- Self-test for 1042 (Eternity Admissions application forms and applicant portal). Run rolled back by migrate.sh.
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
  o uuid; code text; pb bigint; pm bigint; fid bigint; r jsonb; otp text; tok text; app bigint; n int; lid bigint; v_demo boolean;
begin
  insert into auth.users (id, email, aud, role) values
    (uown, 'admissions@qa1042.example.org', 'authenticated', 'authenticated'),
    (uver, 'verification@qa1042.example.org', 'authenticated', 'authenticated'),
    (ucs, 'counsellor.mba@qa1042.example.org', 'authenticated', 'authenticated');
  o := adm.signup_organisation('QA 1042 College', 'college', 'admissions@qa1042.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1042.example.org');
  select public_code into code from adm.settings where org_id = o;
  perform pg_temp.as_user(uown);
  pb := adm.save_programme(o, '{"code":"BTECH","name":"B.Tech","app_fee":1200}');
  pm := adm.save_programme(o, '{"code":"MBA","name":"MBA","level":"pg"}');
  perform adm.grant_role(o, 'verification@qa1042.example.org', 'verifier', '{}');
  perform adm.grant_role(o, 'counsellor.mba@qa1042.example.org', 'counsellor', '{"programmes":["MBA"]}');
  if not pg_temp.refused(format('select adm.save_form(%L, %L)', o, '{"name":"UG","fields":[{"key":"Bad Key","label":"x","type":"text"}]}'), 'valid key') then raise exception 'FAIL A1'; end if;
  if not pg_temp.refused(format('select adm.save_form(%L, %L)', o, '{"name":"UG","fields":[{"key":"q","label":"Pick","type":"select","options":["a"]}]}'), 'two options') then raise exception 'FAIL A2'; end if;
  fid := adm.save_form(o, jsonb_build_object('name', 'Undergraduate 2027', 'programme_ids', jsonb_build_array(pb), 'is_open', true,
           'fields', '[{"key":"sport","label":"Sports played","type":"text","required":true},{"key":"medium","label":"Medium of study","type":"select","options":["English","Hindi"]}]'::jsonb,
           'documents', '[{"kind":"marksheet12","label":"Class 12 marksheet","required":true}]'::jsonb));

  -- B. the portal: public face, codes, sign-in
  perform pg_temp.as_user(null);
  r := adm.portal_public(code);
  if jsonb_array_length(r -> 'forms') <> 1 or jsonb_array_length(r -> 'forms' -> 0 -> 'programmes') <> 1 then raise exception 'FAIL B1: public %', r; end if;
  if adm.portal_public('nosuchcode') is not null then raise exception 'FAIL B2'; end if;
  v_demo := adm._is_demo();
  r := adm.portal_code_request(code, 'Riya.Sharma@Example.com');
  if v_demo then otp := r ->> 'demo_code'; if otp !~ '^\d{6}$' then raise exception 'FAIL B3: demo code %', r; end if;
  else
    if r ->> 'reason' <> 'no_sender' or r ? 'demo_code' then raise exception 'FAIL B3: live must not return the code %', r; end if;
    -- the test knows the code only by making its own row
    otp := '123456';
    update adm.applicant_code set code_hash = encode(extensions.digest(o::text || ':riya.sharma@example.com:123456', 'sha256'), 'hex')
     where org_id = o and email = 'riya.sharma@example.com';
  end if;
  if adm.portal_sign_in(code, 'riya.sharma@example.com', '000000') is not null and otp <> '000000' then raise exception 'FAIL B4: wrong code accepted'; end if;
  tok := adm.portal_sign_in(code, 'riya.sharma@example.com', otp);
  if tok is null or tok !~ '^[0-9a-f]{64}$' then raise exception 'FAIL B5: no session'; end if;
  if exists (select 1 from adm.applicant_session where token_hash = tok) then raise exception 'FAIL B6: raw token stored'; end if;
  if not pg_temp.refused(format('select adm.portal_sign_in(%L, %L, %L)', code, 'riya.sharma@example.com', otp), 'expired') then raise exception 'FAIL B7: code used twice'; end if;
  perform adm.portal_code_request(code, 'x@example.com'); perform adm.portal_code_request(code, 'x@example.com'); perform adm.portal_code_request(code, 'x@example.com');
  perform adm.portal_code_request(code, 'x@example.com'); perform adm.portal_code_request(code, 'x@example.com');
  if not pg_temp.refused(format('select adm.portal_code_request(%L, %L)', code, 'x@example.com'), 'Too many codes') then raise exception 'FAIL B8: no limit'; end if;

  -- C. save and continue, then submit (required fields, programme only from the form, number, enquiry link)
  r := adm.portal_save(code, tok, fid, '{"full_name":"Riya Sharma","programme1_id":"0"}', false);
  app := (r ->> 'id')::bigint;
  if (select status from adm.application where id = app) <> 'draft' then raise exception 'FAIL C1'; end if;
  if not pg_temp.refused(format('select adm.portal_save(%L, %L, %s, %L, true)', code, tok, fid, '{"full_name":"Riya Sharma","consent":true}'), 'Please fill in') then raise exception 'FAIL C2'; end if;
  -- MBA is not on this form: the first choice is dropped and the submit refused
  if not pg_temp.refused(format('select adm.portal_save(%L, %L, %s, %L, true)', code, tok, fid,
       jsonb_build_object('full_name', 'Riya Sharma', 'dob', '2009-03-14', 'gender', 'female', 'phone', '9876511111', 'category', 'obc',
          'last_exam', 'Class 12 (CBSE)', 'result_awaited', true, 'programme1_id', pm, 'answers', jsonb_build_object('sport', 'Chess'), 'consent', true)), 'First choice of programme') then
    raise exception 'FAIL C3: programme outside the form accepted';
  end if;

  perform set_config('request.jwt.claims', '', true);
  r := adm.portal_save(code, tok, fid, jsonb_build_object('full_name', 'Riya Sharma', 'dob', '2009-03-14', 'gender', 'female', 'phone', '+91 98765 11111', 'category', 'obc',
          'last_exam', 'Class 12 (CBSE)', 'result_awaited', true, 'programme1_id', pb, 'answers', jsonb_build_object('sport', 'Chess', 'evil', 'x'), 'consent', true), true);
  app := (r ->> 'id')::bigint;
  if r ->> 'app_no' !~ '^A\d{2}-00001$' then raise exception 'FAIL D1: number %', r; end if;
  if (select answers ? 'evil' or phone <> '9876511111' from adm.application where id = app) then raise exception 'FAIL D2: answers/phone'; end if;
  select lead_id into lid from adm.application where id = app;
  if (select stage from adm.lead where id = lid) <> 'applied' or (select email from adm.lead where id = lid) <> 'riya.sharma@example.com' then raise exception 'FAIL D3: enquiry'; end if;
  if not pg_temp.refused(format('select adm.portal_save(%L, %L, %s, %L, false)', code, tok, fid, '{"full_name":"Changed"}'), 'cannot be changed') then raise exception 'FAIL D4'; end if;
  if (adm.portal_me(code, tok) -> 'applications' -> 0 ->> 'status') <> 'submitted' then raise exception 'FAIL D5'; end if;
  if adm.portal_me(code, 'deadbeef') is not null then raise exception 'FAIL D6: bad token'; end if;

  -- E. the office: verifier reviews; scoped counsellor (MBA) does not see a B.Tech application; return needs a note; head rejects
  perform set_config('request.jwt.claims', json_build_object('sub', ucs, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into n from adm.application where org_id = o;
  reset role;
  if n <> 0 then raise exception 'FAIL E1: scoped counsellor sees % applications', n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uver, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('adm.wok', '', true);
  set local role authenticated;
  select count(*) into n from adm.application where org_id = o;
  reset role;
  if n <> 1 then raise exception 'FAIL E2: verifier sees % applications', n; end if;
  if not pg_temp.refused(format('select adm.review_application(%L, %s, %L)', o, app, 'returned'), 'Say why') then raise exception 'FAIL E3'; end if;
  if not pg_temp.refused(format('select adm.review_application(%L, %s, %L, %L)', o, app, 'rejected', 'Not eligible'), 'Only an admissions head') then raise exception 'FAIL E4'; end if;
  perform adm.review_application(o, app, 'returned', 'Please add your Class 12 board');
  perform set_config('request.jwt.claims', '', true);
  r := adm.portal_save(code, tok, fid, jsonb_build_object('full_name', 'Riya Sharma', 'dob', '2009-03-14', 'gender', 'female', 'phone', '9876511111', 'category', 'obc',
          'last_exam', 'Class 12', 'last_exam_board', 'CBSE', 'result_awaited', true, 'programme1_id', pb, 'answers', jsonb_build_object('sport', 'Chess'), 'consent', true), true);
  if (select status <> 'submitted' or app_no !~ '00001$' from adm.application where id = app) then raise exception 'FAIL E5: resubmit kept the number'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uver, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform adm.review_application(o, app, 'verified');
  if (select count(*) from adm.activity where lead_id = lid and kind = 'system') < 3 then raise exception 'FAIL E6: timeline'; end if;

  -- F. sign-out ends the session
  perform set_config('request.jwt.claims', '', true);
  perform adm.portal_sign_out(code, tok);
  if adm.portal_me(code, tok) is not null then raise exception 'FAIL F1'; end if;
  raise notice 'test-1042: all passed';
end $$;
