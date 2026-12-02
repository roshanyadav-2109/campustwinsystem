-- Self-test for 0592 (CampusTwin OBE alumni surveys sent through Eternity Alumni). Rolled-back dry run; raises on failure.
do $$
declare
  iu uuid := gen_random_uuid(); mu uuid := gen_random_uuid(); lu uuid := gen_random_uuid();
  v_i bigint; v_l bigint; o_al uuid; o_al2 uuid; a_m uuid; a_l uuid; v_s bigint; v_s2 bigint; v_m bigint; v_m2 bigint; v_as bigint; q record;
  t text; p jsonb; n int; v_ans jsonb := '{}'::jsonb; v_items bigint[];
begin
  a_m := core.account_of_school(11); a_l := core.account_of_school(12);
  insert into auth.users (id, email, aud, role) values (iu, 'qa-als-i@example.com', 'authenticated', 'authenticated'),
    (mu, 'qa-als-m@example.com', 'authenticated', 'authenticated'), (lu, 'qa-als-l@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (11, 'QA ALS IQAC', 'qa-als-i@example.com', 'support') returning id into v_i;
  insert into public.staff (school_id, full_name, email, role) values (12, 'QA ALS Lakeview IQAC', 'qa-als-l@example.com', 'support') returning id into v_l;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (iu, 'staff', 'QA ALS IQAC', 11, v_i), (lu, 'staff', 'QA ALS Lakeview', 12, v_l);
  insert into public.staff_position (school_id, staff_id, title_id, starts_on)
    select t.school_id, x.sid, t.id, current_date - 1 from (values (11::bigint, v_i), (12::bigint, v_l)) x(sch, sid)
    join public.position_title t on t.school_id = x.sch and t.name = 'IQAC Coordinator';

  -- an alumni survey on programme 25 with three outcomes, open
  insert into acad.obe_survey (school_id, academic_year_id, kind, programme_id, title, status, opened_at, link_token)
  values (11, (select id from public.academic_year where school_id = 11 and is_current limit 1), 'alumni', 25, 'QA Alumni PO survey', 'open', now(), encode(gen_random_bytes(24), 'hex'))
  returning id into v_s;
  insert into acad.obe_survey_item (school_id, survey_id, seq, po_id, prompt)
  select 11, v_s, row_number() over (order by po.id), po.id, 'QA ' || po.code from (select * from acad.programme_outcome where programme_id = 25 order by id limit 3) po;
  -- Lakeview's own alumni survey (other account)
  insert into acad.obe_survey (school_id, academic_year_id, kind, programme_id, title, status, opened_at)
  values (12, (select id from public.academic_year where school_id = 12 and is_current limit 1), 'alumni', (select id from public.programme where school_id = 12 limit 1), 'QA Lakeview', 'open', now())
  returning id into v_s2;

  -- Alumni organisations: one in Meridian's account (with a verified member), one in Lakeview's
  o_al := alum.signup_organisation('QA ALS Alumni', 'college', 'qa-als-i@example.com');
  perform core.account_move_org(o_al, a_m, 'qa@example.com');
  o_al2 := alum.signup_organisation('QA ALS Lakeview Alumni', 'college', 'qa-als-l@example.com');
  perform core.account_move_org(o_al2, a_l, 'qa@example.com');
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id, programme) values (o_al, 'QA Alumnus', 'qa-als-m@example.com', 2022, 'verified', mu, (select name from public.programme where id = 25)) returning id into v_m;  -- 0610: programme alumni only
  insert into alum.member (org_id, full_name, email, batch_year, status) values (o_al2, 'QA Other Alumnus', 'qa-als-o@example.com', 2022, 'verified') returning id into v_m2;

  -- off: sending is refused and nothing is queued
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  t := public.obe_send_to_alumni(v_s);
  if t is null then raise exception 'FAIL off: sent'; end if;
  if exists (select 1 from core.link_event where kind = 'obe_survey.sent' and account_id = a_m) then raise exception 'FAIL off: event stored'; end if;
  if (public.obe_alumni_link() ->> 'on')::boolean then raise exception 'FAIL off: shown on'; end if;

  -- on: send twice = one event, one Alumni survey
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a_m, 'alumni_campustwin_surveys', true), (a_l, 'alumni_campustwin_surveys', true);
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  t := public.obe_send_to_alumni(v_s); if t is not null then raise exception 'FAIL send: %', t; end if;
  t := public.obe_send_to_alumni(v_s); if t is not null then raise exception 'FAIL send again: %', t; end if;
  if (select count(*) from core.link_event where kind = 'obe_survey.sent' and account_id = a_m) <> 1 then raise exception 'FAIL: not one event'; end if;
  perform set_config('request.jwt.claims', '', true);
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  select alum_survey_id into v_as from core.link_survey where obe_survey_id = v_s;
  if v_as is null or (select count(*) from alum.survey where org_id = o_al) <> 1 then raise exception 'FAIL: Alumni survey not made once'; end if;
  if (select count(*) from alum.survey_question where survey_id = v_as) <> 3 or not (select anonymous and status = 'open' from alum.survey where id = v_as) then
    raise exception 'FAIL: Alumni survey shape';
  end if;
  if not exists (select 1 from alum.notification where org_id = o_al and member_id = v_m and kind = 'survey' and ref = v_as::text) then raise exception 'FAIL: member not told'; end if;
  if exists (select 1 from alum.survey where org_id = o_al2) then raise exception 'FAIL iso: survey reached another account'; end if;

  -- the member answers in Alumni; the answer comes back once, anonymous, as alumni_product
  for q in select id from alum.survey_question where survey_id = v_as order by pos loop v_ans := v_ans || jsonb_build_object(q.id::text, '4'); end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true);
  perform alum.survey_respond(o_al, v_as, v_ans);
  perform set_config('request.jwt.claims', '', true);
  if (select count(*) from core.link_event where kind = 'obe_survey.answered' and account_id = a_m) <> 1 then raise exception 'FAIL: answer event'; end if;
  if exists (select 1 from core.link_event where kind = 'obe_survey.answered' and payload::text like '%' || v_m || '%' and payload ? 'member_id') then raise exception 'FAIL: member id crossed'; end if;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  select count(*) into n from acad.obe_survey_response where survey_id = v_s and source = 'alumni_product';
  if n <> 1 then raise exception 'FAIL: answer stored % times', n; end if;
  if (select count(*) from jsonb_object_keys((select ratings from acad.obe_survey_response where survey_id = v_s and source = 'alumni_product'))) <> 3
     or exists (select 1 from acad.obe_survey_response where survey_id = v_s and source = 'alumni_product' and (respondent_name is not null or organisation is not null)) then
    raise exception 'FAIL: stored answer shape';
  end if;
  -- it counts in indirect PO attainment
  perform set_config('request.jwt.claims', json_build_object('sub', iu, 'role', 'authenticated')::text, true);
  if not exists (select 1 from app.obe_po_indirect(25, (select academic_year_id from acad.obe_survey where id = v_s)) x where x.answers >= 1) then raise exception 'FAIL: not in attainment'; end if;
  p := public.obe_alumni_link();
  if not (p ->> 'on')::boolean or ((p -> 'sent' -> v_s::text ->> 'answers')::int) <> 1 then raise exception 'FAIL screen: %', p; end if;

  -- a forged answer event for Lakeview's survey from Meridian's account is not stored (isolation)
  perform set_config('request.jwt.claims', '', true);
  perform acad.link_obe_survey_answered(row(-1, a_m, o_al, 12, 'alumni', 'obe_survey.answered',
            jsonb_build_object('obe_survey_id', v_s2, 'school_id', 12, 'ratings', '{}'::jsonb), 'qa-forge', 'pending', 0, now(), null, now(), null)::core.link_event);
  if exists (select 1 from acad.obe_survey_response where survey_id = v_s2) then raise exception 'FAIL iso: forged answer stored'; end if;
  -- closed survey: later answers are not stored
  update acad.obe_survey set status = 'closed' where id = v_s;
  perform acad.link_obe_survey_answered(row(-2, a_m, o_al, 11, 'alumni', 'obe_survey.answered',
            jsonb_build_object('obe_survey_id', v_s, 'school_id', 11, 'ratings', '{}'::jsonb), 'qa-closed', 'pending', 0, now(), null, now(), null)::core.link_event);
  if (select count(*) from acad.obe_survey_response where survey_id = v_s) <> 1 then raise exception 'FAIL: answer after close stored'; end if;

  -- roles: Lakeview's IQAC cannot send Meridian's survey; a member cannot call the CampusTwin send
  perform set_config('request.jwt.claims', json_build_object('sub', lu, 'role', 'authenticated')::text, true);
  if public.obe_send_to_alumni(v_s) is null then raise exception 'FAIL roles: other campus sent'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', mu, 'role', 'authenticated')::text, true);
  if public.obe_send_to_alumni(v_s) is null then raise exception 'FAIL roles: member sent'; end if;
  perform set_config('request.jwt.claims', '', true);
  -- off: answers in an unlinked Alumni survey emit nothing
  update core.link_setting set enabled = false where account_id = a_m and link_key = 'alumni_campustwin_surveys';
  if has_function_privilege('authenticated', 'acad.link_obe_survey_answered(core.link_event)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0592 OK';
end $$;
