-- Self-test for 1057 (Eternity Admissions scholarships: rules, applying, documents on the checklist, committee votes, award within places and
-- budget, the offer carries it, the hand-off note when Finance is not connected; school organisations). Rolled back by migrate.sh.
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
  uown uuid := gen_random_uuid(); ucm uuid := gen_random_uuid(); o uuid; pb bigint; cyc bigint; fid bigint; ap1 bigint; ap2 bigint; a1 bigint; a2 bigint; code text;
  t1 text := encode(extensions.gen_random_bytes(32), 'hex'); t2 text := encode(extensions.gen_random_bytes(32), 'hex'); sch bigint; x1 bigint; x2 bigint; r jsonb; so uuid;
begin
  insert into auth.users (id, email, aud, role, raw_user_meta_data) values
    (uown, 'admissions@qa1057.example.org', 'authenticated', 'authenticated', '{"full_name":"Head"}'),
    (ucm, 'committee@qa1057.example.org', 'authenticated', 'authenticated', '{"full_name":"Prof Rao"}');
  o := adm.signup_organisation('QA 1057 College', 'college', 'admissions@qa1057.example.org');
  insert into core.official_domain (account_id, domain) values (core.account_of_org(o), 'qa1057.example.org');
  cyc := adm._current_cycle(o); code := (select public_code from adm.settings where org_id = o);
  perform pg_temp.as_user(uown);
  perform adm.grant_role(o, 'committee@qa1057.example.org', 'viewer', '{}');
  pb := adm.save_programme(o, '{"code":"BBA","name":"BBA"}');
  fid := adm.save_form(o, jsonb_build_object('name', 'UG', 'is_open', true));
  insert into adm.applicant (org_id, email) values (o, 'p1@example.com') returning id into ap1;
  insert into adm.applicant (org_id, email) values (o, 'p2@example.com') returning id into ap2;
  insert into adm.applicant_session (org_id, applicant_id, token_hash) values (o, ap1, encode(extensions.digest(t1, 'sha256'), 'hex')), (o, ap2, encode(extensions.digest(t2, 'sha256'), 'hex'));
  insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, programme1_id, last_exam_pct, category, submitted_at)
  values (o, cyc, fid, ap1, 'A27-1', 'verified', 'Riya', pb, 92, 'general', now()) returning id into a1;
  insert into adm.application (org_id, cycle_id, form_id, applicant_id, app_no, status, full_name, programme1_id, last_exam_pct, category, submitted_at)
  values (o, cyc, fid, ap2, 'A27-2', 'verified', 'Aman', pb, 70, 'obc', now()) returning id into a2;

  -- A. a merit scheme: 90%+ only, one place, a document, a committee
  sch := adm.save_scholarship(o, jsonb_build_object('name', 'Merit 90', 'kind', 'merit', 'award_kind', 'amount', 'award_value', 20000, 'years', 3, 'renewal', 'Keep 75% each year',
           'seats', 1, 'budget', 60000, 'rules', jsonb_build_array(jsonb_build_object('key', 'last_exam_pct', 'op', 'gt', 'value', '89.99', 'label', 'Marks above 90%')),
           'docs', '[{"label":"Class 12 marksheet","required":true}]'::jsonb, 'committee', jsonb_build_array(ucm), 'status', 'open'));

  -- B. the portal: eligible applicant applies, the other is told why not; the document joins the checklist
  perform pg_temp.as_user(null);
  r := adm.portal_scholarships(code, t2, a2);
  if (r -> 'open' -> 0 -> 'failed' ->> 0) <> 'Marks above 90%' then raise exception 'FAIL B1 %', r; end if;
  if not pg_temp.refused(format('select adm.portal_scholarship_apply(%L, %L, %s, %s, null)', code, t2, a2, sch), 'You do not meet: Marks above 90%') then raise exception 'FAIL B2'; end if;
  x1 := adm.portal_scholarship_apply(code, t1, a1, sch, 'Topper of my school');
  if not exists (select 1 from jsonb_array_elements(adm._checklist(a1)) c where c ->> 'kind' = 'sch' || sch || '_1') then raise exception 'FAIL B3'; end if;
  if (select docs_ok from adm.application where id = a1) then raise exception 'FAIL B4: docs_ok with a scholarship document missing'; end if;

  -- C. the office adds the other one anyway (rules shown, not blocking); committee votes; awards within places and budget
  perform pg_temp.as_user(uown);
  x2 := adm.scholarship_add(o, sch, a2);
  if (select rules_ok from adm.scholarship_app where id = x2) then raise exception 'FAIL C1'; end if;
  perform pg_temp.as_user(ucm);
  perform adm.scholarship_vote(o, x1, 'approve', 'Strong marks');
  if not pg_temp.refused(format('select adm.scholarship_decide(%L, %s, %L)', o, x1, '{"decision":"award"}'), 'Only an admissions head') then raise exception 'FAIL C2'; end if;
  perform pg_temp.as_user(uown);
  if jsonb_array_length((select votes from adm.scholarship_app where id = x1)) <> 1 then raise exception 'FAIL C3'; end if;
  if not pg_temp.refused(format('select adm.scholarship_decide(%L, %s, %L)', o, x1, '{"decision":"award","award_value":30000}'), 'over the budget') then raise exception 'FAIL C4'; end if;
  insert into adm.offer (org_id, cycle_id, application_id, programme_id, quota, seat_category, offer_no, expires_on) values (o, cyc, a1, pb, 'institute', 'open', 'OF27-1', adm.today() + 7);
  perform adm.scholarship_decide(o, x1, '{"decision":"award"}');
  if (select concession from adm.offer where application_id = a1) <> 20000 or (select scholarship from adm.offer where application_id = a1) not like 'Merit 90: Rs 20,000 a year for 3 years (renewal: Keep 75% each year)' then
    raise exception 'FAIL C5 % %', (select concession from adm.offer where application_id = a1), (select scholarship from adm.offer where application_id = a1); end if;
  if not pg_temp.refused(format('select adm.scholarship_decide(%L, %s, %L)', o, x2, '{"decision":"award"}'), 'places of this scholarship') then raise exception 'FAIL C6'; end if;
  perform adm.scholarship_decide(o, x2, '{"decision":"reject","reason":"Below the marks rule"}');

  -- D. admitted with no Finance: the award stays here and says so
  update adm.application set student_id = -1 where id = a1;
  if (select handoff_note from adm.scholarship_app where id = x1) not like 'Kept here%' then raise exception 'FAIL D1 %', (select handoff_note from adm.scholarship_app where id = x1); end if;

  -- E. schools can use admissions now
  update adm.settings set org_kind = 'school' where org_id = o;
  if pg_get_functiondef('adm.signup_organisation(text,text,text)'::regprocedure) not like '%''school'', ''college'', ''university''%' then raise exception 'FAIL E1'; end if;
  if pg_get_functiondef('core.account_add_product(uuid,text,text,text)'::regprocedure) not like '%for schools, colleges and universities%' then raise exception 'FAIL E2'; end if;
  raise notice 'test-1057: all passed';
end $$;
