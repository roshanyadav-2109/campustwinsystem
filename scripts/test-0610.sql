-- Self-test for 0610 (programme OBE alumni survey counts only that programme's alumni). Rolled-back dry run; raises on failure.
do $$
declare
  iu uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); ou uuid := gen_random_uuid(); nu uuid := gen_random_uuid();
  v_i bigint; o_al uuid; a_m uuid; v_s bigint; v_m bigint; v_o bigint; v_n bigint; v_as bigint; q record; t text; n int;
  v_ans jsonb := '{}'::jsonb; v_pname text; v_pcode text;
begin
  a_m := core.account_of_school(11);
  select name, code into v_pname, v_pcode from public.programme where id = 25;
  insert into auth.users (id, email, aud, role) values (iu, 'qa-610-i@example.com', 'authenticated', 'authenticated'),
    (mu, 'qa-610-m@example.com', 'authenticated', 'authenticated'), (ou, 'qa-610-o@example.com', 'authenticated', 'authenticated'),
    (nu, 'qa-610-n@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA 610 IQAC', 'qa-610-i@example.com', 'support') returning id into v_i;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (iu, 'staff', 'QA 610 IQAC', 11, v_i);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select 11, v_i, t.id, current_date - 1 from public.position_title t where t.school_id = 11 and t.name = 'IQAC Coordinator';
  insert into acad.obe_survey (school_id, academic_year_id, kind, programme_id, title, status, opened_at, link_token)
  values (11, (select id from public.academic_year where school_id = 11 and is_current limit 1), 'alumni', 25, 'QA 610 PO survey', 'open', now(), encode(gen_random_bytes(24), 'hex'))
  returning id into v_s;
  insert into acad.obe_survey_item (school_id, survey_id, seq, po_id, prompt)
  select 11, v_s, row_number() over (order by po.id), po.id, 'QA ' || po.code from (select * from acad.programme_outcome where programme_id = 25 order by id limit 3) po;
  o_al := alum.signup_organisation('QA 610 Alumni', 'college', 'qa-610-i@example.com');
  perform core.account_move_org(o_al, a_m, 'qa@example.com');
  -- this programme (written as "code name", other case), another programme, and no programme
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id, programme) values
    (o_al, 'QA Same', 'qa-610-m@example.com', 2022, 'verified', mu, upper(v_pcode || '  ' || v_pname)) returning id into v_m;
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id, programme) values
    (o_al, 'QA Other', 'qa-610-o@example.com', 2022, 'verified', ou, 'QA Some Other Programme') returning id into v_o;
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values
    (o_al, 'QA None', 'qa-610-n@example.com', 2022, 'verified', nu) returning id into v_n;
  insert into core.link_setting (account_id, link_key, enabled) values (a_m, 'alumni_campustwin_surveys', true)
    on conflict (account_id, link_key) do update set enabled = true;

  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  t := public.obe_send_to_alumni(v_s); if t is not null then raise exception 'FAIL send: %', t; end if;
  perform set_config('request.jwt.claims', '', true);
  perform core.link_dispatch(200);
  select alum_survey_id into v_as from core.link_survey where obe_survey_id = v_s;
  if v_as is null then raise exception 'FAIL: survey not made'; end if;
  if (select programme_name from core.link_survey where obe_survey_id = v_s) is distinct from v_pname then raise exception 'FAIL: programme not kept'; end if;
  -- only the programme's alumnus is told
  if not exists (select 1 from alum.notification where member_id = v_m and ref = v_as::text) then raise exception 'FAIL: same-programme member not told'; end if;
  if exists (select 1 from alum.notification where member_id in (v_o, v_n) and ref = v_as::text) then raise exception 'FAIL: other members told'; end if;
  if (select description from alum.survey where id = v_as) not like '%Only answers from alumni of%' then raise exception 'FAIL: survey text'; end if;

  -- all three answer (the survey is open to all); only the programme's answer reaches CampusTwin
  for q in select id from alum.survey_question where survey_id = v_as order by pos loop v_ans := v_ans || jsonb_build_object(q.id::text, '4'); end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true); perform alum.survey_respond(o_al, v_as, v_ans);
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated')::text, true); perform alum.survey_respond(o_al, v_as, v_ans);
  perform set_config('request.jwt.claims', json_build_object('sub', nu, 'role', 'authenticated')::text, true); perform alum.survey_respond(o_al, v_as, v_ans);
  perform set_config('request.jwt.claims', '', true);
  if (select count(*) from alum.survey_response where survey_id = v_as) <> 3 then raise exception 'FAIL: Alumni lost answers'; end if;
  if (select count(*) from core.link_event where kind = 'obe_survey.answered' and payload ->> 'obe_survey_id' = v_s::text) <> 1 then raise exception 'FAIL: not exactly one answer event'; end if;
  perform core.link_dispatch(200);
  select count(*) into n from acad.obe_survey_response where survey_id = v_s and source = 'alumni_product';
  if n <> 1 then raise exception 'FAIL: % answers stored, want 1', n; end if;
  -- a survey with no programme keeps the old behaviour (everyone counts)
  if not core.link_survey_member_ok(row(null, null, null, null, o_al, null, null, null, null, null, null, null)::core.link_survey, v_n) then
    raise exception 'FAIL: survey without programme refused a member';
  end if;
  if has_function_privilege('authenticated', 'core.link_survey_member_ok(core.link_survey, bigint)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0610 OK';
end $$;
