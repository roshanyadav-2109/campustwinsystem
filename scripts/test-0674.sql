-- Self-test for 0674 (referral deleted in Alumni closes it in Placement; an erased alumnus' name leaves Placement). Rolled back.
do $$
declare
  uo uuid := gen_random_uuid(); um uuid := gen_random_uuid(); o_al uuid; o_plc uuid; a uuid; v_m bigint; j1 bigint; j2 bigint; r1 bigint; r2 bigint;
begin
  insert into auth.users (id, email, aud, role) values (uo, 'qa-674-o@example.com', 'authenticated', 'authenticated'), (um, 'qa-674-m@example.com', 'authenticated', 'authenticated');
  o_al := alum.signup_organisation('QA 674 College', 'college', 'qa-674-o@example.com');
  o_plc := plc.signup_organisation('QA 674 College', 'college', 'qa-674-o@example.com');
  a := core.account_of_org(o_al); perform core.account_move_org(o_plc, a, 'qa@example.com');
  insert into alum.member (org_id, full_name, email, batch_year, company, status, user_id) values (o_al, 'QA Referrer', 'qa-674-m@example.com', 2018, 'QA Corp', 'verified', um) returning id into v_m;
  insert into core.link_setting (account_id, link_key, enabled) values (a, 'placement_alumni_referrals', true);
  insert into alum.job (org_id, title, company, job_type, member_id, moderation, status) values (o_al, 'QA Role 1', 'QA Corp', 'referral_offer', v_m, 'approved', 'open') returning id into j1;
  insert into alum.job (org_id, title, company, job_type, member_id, moderation, status) values (o_al, 'QA Role 2', 'QA Corp', 'referral_offer', v_m, 'approved', 'open') returning id into j2;
  perform core.link_dispatch(200);
  select id into r1 from plc.referral where org_id = o_plc and source_ref = 'alum-job:' || j1;
  select id into r2 from plc.referral where org_id = o_plc and source_ref = 'alum-job:' || j2;
  if r1 is null or r2 is null then raise exception 'SETUP: referrals not made'; end if;
  if (select alumnus_ref ->> 'name' from plc.referral where id = r2) <> 'QA Referrer' then raise exception 'SETUP: name'; end if;
  delete from alum.job where id = j1;
  perform core.link_dispatch(200);
  if (select status from plc.referral where id = r1) <> 'closed' or (select note from plc.referral where id = r1) not like '%(removed in Alumni)' then raise exception 'FAIL: deleted offer still open'; end if;
  update alum.member set erased_at = now() where id = v_m;
  perform core.link_dispatch(200);
  if (select alumnus_ref::text from plc.referral where id = r2) like '%QA Referrer%' or (select alumnus_ref ->> 'name' from plc.referral where id = r2) <> 'An alumnus (details removed)' then
    raise exception 'FAIL: erased name kept';
  end if;
  raise notice 'test-0674 OK';
end $$;
