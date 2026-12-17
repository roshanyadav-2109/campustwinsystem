-- Self-test for 1054 (Eternity Admissions conditional form questions: show if, needed if, sections, hidden answers dropped, conditional
-- documents). Rolled back by migrate.sh.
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
  uown uuid := gen_random_uuid(); o uuid; mba bigint; btech bigint; fid bigint; ap bigint; code text; tok text := encode(extensions.gen_random_bytes(32), 'hex'); r jsonb; a bigint;
  base jsonb;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values (uown, 'admissions@qa1054.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}');
  o := adm.signup_organisation('QA 1054 College', 'college', 'admissions@qa1054.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1054.example.org');
  perform pg_temp.as_user(uown);
  mba := adm.save_programme(o, '{"code":"MBA","name":"MBA"}');
  btech := adm.save_programme(o, '{"code":"BTECH","name":"B.Tech"}');

  -- A. the builder refuses conditions on later questions and unknown operators
  if not pg_temp.refused(format('select adm.save_form(%L, %L)', o, '{"name":"F","fields":[{"key":"cat","label":"CAT score","type":"number","show_if":{"key":"later","op":"eq","value":"x"}},{"key":"later","label":"Later","type":"text"}]}'),
     'earlier question') then raise exception 'FAIL A1'; end if;
  if not pg_temp.refused(format('select adm.save_form(%L, %L)', o, '{"name":"F","fields":[{"key":"cat","label":"CAT score","type":"number","show_if":{"key":"programme","op":"like","value":"x"}}]}'),
     'not complete') then raise exception 'FAIL A2'; end if;
  fid := adm.save_form(o, jsonb_build_object('name', 'PG and UG', 'is_open', true, 'fields', jsonb_build_array(
    jsonb_build_object('key', 'cat_score', 'label', 'CAT percentile', 'type', 'number', 'required', true, 'show_if', jsonb_build_object('key', 'programme', 'op', 'eq', 'value', 'MBA')),
    jsonb_build_object('key', 'jee_rank', 'label', 'JEE rank', 'type', 'number', 'required', true, 'show_if', jsonb_build_object('key', 'programme', 'op', 'eq', 'value', 'BTECH')),
    jsonb_build_object('key', 'work', 'label', 'Work experience', 'type', 'yesno'),
    jsonb_build_object('key', 'employer', 'label', 'Employer', 'type', 'text', 'required_if', jsonb_build_object('key', 'work', 'op', 'eq', 'value', 'yes')),
    jsonb_build_object('key', 'sports_sec', 'label', 'Sports', 'type', 'section', 'show_if', jsonb_build_object('key', 'category', 'op', 'neq', 'value', 'general')),
    jsonb_build_object('key', 'sport', 'label', 'Which sport', 'type', 'text', 'required', true)),
    'documents', jsonb_build_array(jsonb_build_object('kind', 'caste_cert', 'label', 'Caste certificate', 'required', true, 'show_if', jsonb_build_object('key', 'category', 'op', 'neq', 'value', 'general')))));

  -- B. portal: MBA applicant, general category: JEE rank, sport hidden (dropped even if sent); CAT needed; employer needed only with work = yes
  code := (select public_code from adm.settings where org_id = o);
  insert into adm.applicant (org_id, email) values (o, 'p1@example.com') returning id into ap;
  insert into adm.applicant_session (org_id, applicant_id, token_hash) values (o, ap, encode(extensions.digest(tok, 'sha256'), 'hex'));
  base := jsonb_build_object('full_name', 'Riya Sharma', 'dob', '2004-01-01', 'gender', 'female', 'phone', '9811500001', 'category', 'general', 'last_exam', 'B.Com',
                             'last_exam_pct', '78', 'programme1_id', mba, 'consent', true);
  perform pg_temp.as_user(null);
  if not pg_temp.refused(format('select adm.portal_save(%L, %L, %s, %L, true)', code, tok, fid, base || '{"answers":{"jee_rank":"1200","sport":"Chess","work":"yes"}}'::jsonb),
     'CAT percentile, Employer') then raise exception 'FAIL B1'; end if;
  r := adm.portal_save(code, tok, fid, base || '{"answers":{"cat_score":"91","jee_rank":"1200","sport":"Chess","work":"no"}}'::jsonb, false);
  a := (r ->> 'id')::bigint;
  if (select answers from adm.application where id = a) <> '{"cat_score":"91","work":"no"}'::jsonb then raise exception 'FAIL B2 %', (select answers from adm.application where id = a); end if;
  r := adm.portal_save(code, tok, fid, base || '{"answers":{"cat_score":"91","work":"no"}}'::jsonb, true);
  if (select status from adm.application where id = a) <> 'submitted' then raise exception 'FAIL B3'; end if;

  -- C. the document is asked only when the category matches; the office sees which questions were hidden
  if exists (select 1 from jsonb_array_elements(adm._checklist(a)) c where c ->> 'kind' = 'caste_cert') then raise exception 'FAIL C1'; end if;
  update adm.application set category = 'obc' where id = a;
  if not exists (select 1 from jsonb_array_elements(adm._checklist(a)) c where c ->> 'kind' = 'caste_cert') then raise exception 'FAIL C2'; end if;
  perform pg_temp.as_user(uown);
  if not ('jee_rank' = any (adm.app_hidden_keys(o, a))) then raise exception 'FAIL C3'; end if;
  if 'sport' = any (adm.app_hidden_keys(o, a)) then raise exception 'FAIL C4: section shown for obc'; end if;
  raise notice 'test-1054: all passed';
end $$;
