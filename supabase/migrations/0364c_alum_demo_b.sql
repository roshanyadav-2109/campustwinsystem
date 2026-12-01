-- 0364c (package B): the people and verification part of the demo network. Called by A's nightly rebuild (alum.demo_extend_b).
-- Adds: the demo alumnus's career, studies and privacy choices; a waiting request from pending@alum-demo.example.test (the demo login for the
-- "verification pending" screen; it links when that login exists); a pair of duplicate records; an office-held claim; a graduate-style record.
begin;
create or replace function alum.demo_extend_b(p_org uuid, p_users jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare u_alum uuid := (p_users ->> 'alumnus')::uuid; v_me bigint; v_claim bigint; v_u uuid;
begin
  select id into v_me from alum.member where org_id = p_org and user_id = u_alum;
  if v_me is not null then
    perform set_config('alum.trusted', 'on', true);
    update alum.member set headline = 'Software engineer, working on payments', bio = 'Batch of 2016. Happy to talk to students about careers in software.',
      industry = 'Technology', work_mode = 'hybrid', skills = array['Java', 'SQL', 'Mentoring'], campus = 'Main campus', lat = 13.0, lng = 77.6, map_pin = true,
      last_confirmed_at = now() where id = v_me;
    perform set_config('alum.trusted', 'off', true);
    if not exists (select 1 from alum.career where member_id = v_me) then
      insert into alum.career (org_id, member_id, company, title, industry, city, country, from_date, is_current) values
        (p_org, v_me, 'Zoho', 'Software Engineer', 'Technology', 'Bengaluru', 'India', date '2019-07-01', true),
        (p_org, v_me, 'A start-up', 'Intern', 'Technology', 'Mysuru', 'India', date '2016-01-01', false);
      insert into alum.study (org_id, member_id, institution, course, year) values (p_org, v_me, 'IIIT Bangalore', 'M.Tech', 2018);
      insert into alum.privacy (org_id, member_id, field, visible_to) values
        (p_org, v_me, 'employer', 'alumni'), (p_org, v_me, 'email', 'batch'), (p_org, v_me, 'phone', 'none'), (p_org, v_me, 'linkedin', 'alumni')
        on conflict do nothing;
    end if;
  end if;
  if not exists (select 1 from alum.member where org_id = p_org and email = 'pending@alum-demo.example.test') then
    insert into alum.member (org_id, full_name, email, batch_year, programme, roll_number, status, source)
      values (p_org, 'Demo Pending Alumnus', 'pending@alum-demo.example.test', 2014, 'B.Com', 'BC14-0099', 'pending', 'self');
  end if;
  select id into v_u from auth.users where lower(email) = 'pending@alum-demo.example.test';
  if v_u is not null then
    perform set_config('alum.trusted', 'on', true);
    update alum.member set user_id = v_u where org_id = p_org and email = 'pending@alum-demo.example.test' and user_id is null
      and not exists (select 1 from alum.member x where x.org_id = p_org and x.user_id = v_u);
    perform set_config('alum.trusted', 'off', true);
  end if;
  if not exists (select 1 from alum.member where org_id = p_org and email = 'dup.one@example.test') then
    insert into alum.member (org_id, full_name, email, batch_year, programme, roll_number, status, source, verified_via)
      values (p_org, 'Sunita Rao', 'dup.one@example.test', 2013, 'B.Com', 'BC13-0150', 'verified', 'import', 'institution_record');
    insert into alum.member (org_id, full_name, email, batch_year, programme, phone, status, source)
      values (p_org, 'sunita rao', 'dup.two@example.test', 2013, 'B.Com', '9811100150', 'pending', 'self');
  end if;
  if not exists (select 1 from alum.member where org_id = p_org and full_name = 'Imran Qureshi') then
    insert into alum.member (org_id, full_name, batch_year, programme, roll_number, phone, status, source, verified_via)
      values (p_org, 'Imran Qureshi', 2012, 'MBA', 'MB12-0031', '9822233310', 'verified', 'import', 'institution_record') returning id into v_claim;
    insert into alum.claim (org_id, member_id, proposed_email, code) values (p_org, v_claim, 'imran.q@example.test', '482915') on conflict do nothing;
  end if;
  if not exists (select 1 from alum.member where org_id = p_org and source_product = 'campustwin') then
    perform alum._import_core(p_org, 'campustwin', '[{"source_ref":"CT-1001","full_name":"Graduate Example","email":"graduate.example@example.test","batch_year":"2024","programme":"B.Com"}]'::jsonb, true, true);
  end if;
end $fn$;
revoke all on function alum.demo_extend_b(uuid, jsonb) from public, anon, authenticated, service_role;
commit;
