-- Self-test for 0593 (Alumni referral offers to the Placement office). Rolled-back dry run; raises on failure.
do $$
declare
  uo uuid := gen_random_uuid(); ux uuid := gen_random_uuid(); um uuid := gen_random_uuid();
  o_al uuid; o_plc uuid; o_al2 uuid; o_plc2 uuid; a uuid; a2 uuid; v_m bigint; j1 bigint; j2 bigint; j3 bigint; v_pj bigint; v_r bigint; p jsonb; t text; n int;
begin
  insert into auth.users (id, email, aud, role) values (uo, 'qa-ref-o@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-ref-x@example.com', 'authenticated', 'authenticated'), (um, 'qa-ref-m@example.com', 'authenticated', 'authenticated');
  o_al := alum.signup_organisation('QA Ref College', 'college', 'qa-ref-o@example.com');
  o_plc := plc.signup_organisation('QA Ref College', 'college', 'qa-ref-o@example.com');
  a := core.account_of_org(o_al); perform core.account_move_org(o_plc, a, 'qa@example.com');
  o_al2 := alum.signup_organisation('QA Ref Other', 'college', 'qa-ref-x@example.com');
  o_plc2 := plc.signup_organisation('QA Ref Other', 'college', 'qa-ref-x@example.com');
  a2 := core.account_of_org(o_al2); perform core.account_move_org(o_plc2, a2, 'qa@example.com');
  insert into alum.member (org_id, full_name, email, phone, batch_year, company, status, user_id) values (o_al, 'QA Alumna', 'qa-ref-m@example.com', '9999999999', 2018, 'QA Corp', 'verified', um) returning id into v_m;

  -- off: an approved referral offer goes nowhere
  insert into alum.job (org_id, title, company, job_type, member_id, moderation, status) values (o_al, 'QA Backend role', 'QA Corp', 'referral_offer', v_m, 'pending', 'open') returning id into j1;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  perform alum.job_moderate(j1, true, null);
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from core.link_event where account_id = a and kind = 'alumni_job.referral') then raise exception 'FAIL off: event stored'; end if;

  -- on
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'placement_alumni_referrals', true), (a2, 'placement_alumni_referrals', true);
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true);
  insert into alum.job (org_id, title, company, location, job_type, member_id, moderation, status) values (o_al, 'QA Data role', 'QA Corp', 'Pune', 'referral_offer', v_m, 'pending', 'open') returning id into j2;
  insert into alum.job (org_id, title, company, job_type, member_id, moderation, status) values (o_al, 'QA Plain job', 'QA Corp', 'job', v_m, 'pending', 'open') returning id into j3;
  perform set_config('request.jwt.claims', '', true);
  if exists (select 1 from core.link_event where account_id = a and kind = 'alumni_job.referral') then raise exception 'FAIL: unapproved offer sent'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  perform alum.job_moderate(j2, true, null);
  perform alum.job_moderate(j3, true, null);
  perform set_config('request.jwt.claims', '', true);
  -- an unrelated update does not emit again; dispatch twice = one referral
  update alum.job set status = status where id = j2;
  if (select count(*) from core.link_event where account_id = a and kind = 'alumni_job.referral') <> 1 then raise exception 'FAIL: not exactly one event (plain jobs pass only when chosen)'; end if;
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  select id into v_r from plc.referral where org_id = o_plc and source_product = 'alumni' and source_ref = 'alum-job:' || j2;
  if v_r is null or (select count(*) from plc.referral where org_id = o_plc) <> 1 then raise exception 'FAIL: referral not made once'; end if;
  if (select alumnus_ref::text from plc.referral where id = v_r) like '%9999999999%' or (select alumnus_ref::text from plc.referral where id = v_r) like '%qa-ref-m@%' then
    raise exception 'FAIL: contact details crossed';
  end if;
  if exists (select 1 from plc.referral where org_id = o_plc2) then raise exception 'FAIL iso: referral reached another account'; end if;

  -- the office sees it and links it to a job; closing the offer in Alumni closes it in Placement
  insert into plc.company (org_id, name) values (o_plc, 'QA Corp') returning id into n;
  insert into plc.job (org_id, company_id, title, kind, status) values (o_plc, n, 'QA Placement job', 'job', 'open') returning id into v_pj;
  perform set_config('request.jwt.claims', json_build_object('sub', uo, 'role', 'authenticated')::text, true);
  p := plc.link_referrals(o_plc);
  if not (p ->> 'on')::boolean or jsonb_array_length(p -> 'rows') <> 1 then raise exception 'FAIL screen: %', p; end if;
  t := plc.link_referral_set(o_plc, v_r, v_pj, 'forwarded'); if t is not null then raise exception 'FAIL set: %', t; end if;
  if jsonb_array_length(plc.job_referrals(o_plc, v_pj)) <> 1 then raise exception 'FAIL: not on the job'; end if;
  if plc.link_referral_set(o_plc2, v_r, null, 'closed') is null then raise exception 'FAIL iso: changed through another org'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  if plc.link_referrals(o_plc) is not null then raise exception 'FAIL roles: other institution read the list'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated')::text, true);
  if plc.link_referrals(o_plc) is not null then raise exception 'FAIL roles: alumna read the office list'; end if;
  perform set_config('request.jwt.claims', '', true);
  update alum.job set status = 'closed' where id = j2;
  perform core.link_dispatch(200);
  if (select status from plc.referral where id = v_r) <> 'closed' or (select job_id from plc.referral where id = v_r) <> v_pj then raise exception 'FAIL close'; end if;

  -- off again: nothing more flows
  update core.link_setting set enabled = false where account_id = a and link_key = 'placement_alumni_referrals';
  update alum.job set title = 'QA Data role 2', status = 'open' where id = j2;
  if (select count(*) from core.link_event where account_id = a and kind = 'alumni_job.referral') <> 2 then raise exception 'FAIL off again'; end if;
  if has_function_privilege('authenticated', 'plc.link_alumni_referral(core.link_event)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0593 OK';
end $$;
