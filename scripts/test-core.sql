-- Eternity Core self-test. Runs inside one transaction and always ends by
-- raising an exception, so nothing it creates is ever kept. Success is the
-- message 'CORE_TEST_PASSED'; any other error names the failed check.
-- Run: SUPABASE_REF=<ref> SUPABASE_ACCESS_TOKEN=<token> node scripts/apply-sql.mjs scripts/test-core.sql
do $$
declare
  v_uni bigint; v_campus bigint; v_solo bigint;
  v_uni_org uuid; v_campus_org uuid; v_solo_org uuid;
  v_profile uuid; v_n int; v_txt text;
begin
  -- 1. new university gets an organisation and a CampusTwin subscription
  insert into public.university (name, slug, status) values ('Core Test University', 'core-test-uni', 'active')
    returning id, org_id into v_uni, v_uni_org;
  if v_uni_org is null then raise exception 'FAIL 1: university got no organisation'; end if;
  select count(*) into v_n from core.subscription where org_id = v_uni_org and product_code = 'campustwin' and status = 'active';
  if v_n <> 1 then raise exception 'FAIL 1: university subscription count %', v_n; end if;

  -- 2. a campus joins its university's organisation, no new organisation
  insert into public.school (name, code, slug, university_id, status) values ('Core Test Campus', 'CTC', 'core-test-campus', v_uni, 'active')
    returning id, org_id into v_campus, v_campus_org;
  if v_campus_org is distinct from v_uni_org then raise exception 'FAIL 2: campus not in university organisation'; end if;
  select count(*) into v_n from core.organisation where slug = 'core-test-campus';
  if v_n <> 0 then raise exception 'FAIL 2: campus created its own organisation'; end if;

  -- 3. standalone school gets its own organisation and subscription
  insert into public.school (name, code, slug, status) values ('Core Test School', 'CTS', 'core-test-school', 'active')
    returning id, org_id into v_solo, v_solo_org;
  if v_solo_org is null or v_solo_org = v_uni_org then raise exception 'FAIL 3: standalone school organisation wrong'; end if;
  -- 0874: a new institution also gets Finance Basic and Operations Basic (free), so three active subscriptions
  select count(*) into v_n from core.subscription where org_id = v_solo_org and status = 'active';
  if v_n <> 3 or not exists (select 1 from core.subscription where org_id = v_solo_org and product_code = 'campustwin' and status = 'active')
     or not exists (select 1 from core.subscription where org_id = v_solo_org and product_code = 'finance' and status = 'active')
     or not exists (select 1 from core.subscription where org_id = v_solo_org and product_code = 'ops' and status = 'active')
    then raise exception 'FAIL 3: standalone subscription count %', v_n; end if;

  -- 4. renaming and suspending the school follows into its organisation
  update public.school set name = 'Core Test School Renamed', status = 'suspended' where id = v_solo;
  select name || '|' || status into v_txt from core.organisation where id = v_solo_org;
  if v_txt <> 'Core Test School Renamed|suspended' then raise exception 'FAIL 4: organisation not synced: %', v_txt; end if;

  -- 5. renaming a campus must not rename the university organisation
  update public.school set name = 'Core Test Campus Renamed' where id = v_campus;
  select name into v_txt from core.organisation where id = v_uni_org;
  if v_txt <> 'Core Test University' then raise exception 'FAIL 5: campus rename leaked to university: %', v_txt; end if;

  -- 6. moving an existing login to the new school makes them a member with CampusTwin access
  -- (its own login, so it never collides with a real person's existing memberships)
  v_profile := gen_random_uuid();
  insert into auth.users (id, email, instance_id, aud, role) values (v_profile, 'core-test-' || left(v_profile::text, 8) || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (v_campus, 'Core Test Login', 'core-test-' || left(v_profile::text, 8) || '@example.test', 'support') returning id into v_n;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (v_profile, 'staff', 'Core Test Login', v_campus, v_n);
  -- (a move gives the person a staff record at the new school)
  insert into public.staff (school_id, full_name, email, role) values (v_solo, 'Core Test Login', 'core-test-' || left(v_profile::text, 8) || '@example.test', 'support') returning id into v_n;
  update public.profile set school_id = v_solo, university_id = null, staff_id = v_n where id = v_profile;
  select count(*) into v_n from core.membership m join core.product_access a on a.membership_id = m.id
   where m.org_id = v_solo_org and m.user_id = v_profile and a.product_code = 'campustwin';
  if v_n <> 1 then raise exception 'FAIL 6: membership not created (%)', v_n; end if;

  -- 7. a second live subscription for the same product is refused
  begin
    insert into core.subscription (org_id, product_code, status) values (v_solo_org, 'campustwin', 'trial');
    raise exception 'FAIL 7: duplicate live subscription accepted';
  exception when unique_violation then null;
  end;

  -- 8. the audit log refuses changes
  insert into core.audit_event (org_id, action) values (v_solo_org, 'test.event');
  begin
    update core.audit_event set action = 'test.changed' where org_id = v_solo_org;
    raise exception 'FAIL 8: audit event was updated';
  exception when raise_exception then
    if sqlerrm not like '%append-only%' then raise; end if;
  end;

  -- 9. signed-in users and the public cannot read core
  begin
    set local role authenticated;
    perform 1 from core.organisation limit 1;
    raise exception 'FAIL 9: authenticated can read core';
  exception when insufficient_privilege then null;
  end;
  reset role;
  begin
    set local role anon;
    perform 1 from core.subscription limit 1;
    raise exception 'FAIL 9: anon can read core';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- 10. the server role can read core
  set local role service_role;
  select count(*) into v_n from core.organisation;
  reset role;
  if v_n < 1 then raise exception 'FAIL 10: service role sees no organisations'; end if;

  -- 11-14 (0930): a school is never deleted (the database refuses it: staff_leave_type and other keys); an institution is
  -- CLOSED, restored within its grace period, or archived by the server's archive job (test-0931 covers archive -> restore).
  -- 11. closing a standalone school closes its organisation, blocks it and makes its rows read-only; restore puts it back
  declare v_s2 bigint; v_o2 uuid; v_r jsonb; v_c bigint;
  begin
    insert into public.school (name, code, slug, status) values ('Core Test Two', 'CT2', 'core-test-two', 'active')
      returning id, org_id into v_s2, v_o2;
    v_r := core.close_institution('campus', v_s2, null, 'core test', 'script', null, 'core test');
    if v_r ? 'error' then raise exception 'FAIL 11: close refused: %', v_r; end if;
    v_c := (v_r ->> 'id')::bigint;
    select s.status || '|' || o.status into v_txt from public.school s join core.organisation o on o.id = s.org_id where s.id = v_s2;
    if v_txt <> 'closed|closed' then raise exception 'FAIL 11: statuses after close %', v_txt; end if;
    if (select count(*) from core.closure_block where closure_id = v_c) <> 2 then raise exception 'FAIL 11: blocks not set'; end if;
    begin
      update public.school set name = 'Core Test Two Renamed' where id = v_s2;
      raise exception 'FAIL 11: closed school accepted a change';
    exception when raise_exception then
      if sqlerrm not like '%read-only%' then raise; end if;
    end;
    if (core.close_institution('campus', v_s2, null, 'again', 'script', null, 'core test')) ->> 'error' is null then
      raise exception 'FAIL 11: closed twice'; end if;
    v_r := core.restore_closure(v_c, 'script', 'core test');
    if v_r ? 'error' then raise exception 'FAIL 11: restore refused: %', v_r; end if;
    select s.status || '|' || o.status into v_txt from public.school s join core.organisation o on o.id = s.org_id where s.id = v_s2;
    if v_txt <> 'active|active' then raise exception 'FAIL 11: statuses after restore %', v_txt; end if;
    update public.school set name = 'Core Test Two Renamed' where id = v_s2;
    if (select count(*) from core.closure_event where closure_id = v_c) <> 2 then raise exception 'FAIL 11: closure log incomplete'; end if;
  end;

  -- 12. closing a whole account closes every organisation (HR too) and the account; restore puts every status back
  declare v_s3 bigint; v_o3 uuid; v_a3 uuid; v_r jsonb; v_c bigint;
  begin
    insert into public.school (name, code, slug, status) values ('Core Test Three', 'CT3', 'core-test-three', 'active')
      returning id, org_id into v_s3, v_o3;
    insert into core.subscription (org_id, product_code, status) values (v_o3, 'hr', 'active');
    select account_id into v_a3 from core.organisation where id = v_o3;
    v_r := core.close_institution('account', null, v_a3, 'core test', 'script', null, 'core test');
    if v_r ? 'error' then raise exception 'FAIL 12: close refused: %', v_r; end if;
    v_c := (v_r ->> 'id')::bigint;
    select a.status || '|' || o.status || '|' || s.status into v_txt from core.institution_account a, core.organisation o, public.school s
     where a.id = v_a3 and o.id = v_o3 and s.id = v_s3;
    if v_txt <> 'closed|closed|closed' then raise exception 'FAIL 12: statuses after close %', v_txt; end if;
    begin
      insert into core.subscription (org_id, product_code, status) values (v_o3, 'desk', 'trial');
      raise exception 'FAIL 12: closed organisation accepted a new subscription';
    exception when raise_exception then
      if sqlerrm not like '%read-only%' then raise; end if;
    end;
    perform core.restore_closure(v_c, 'script', 'core test');
    select a.status || '|' || o.status || '|' || s.status into v_txt from core.institution_account a, core.organisation o, public.school s
     where a.id = v_a3 and o.id = v_o3 and s.id = v_s3;
    if v_txt <> 'active|active|active' then raise exception 'FAIL 12: statuses after restore %', v_txt; end if;
    select status into v_txt from core.subscription where org_id = v_o3 and product_code = 'hr';
    if v_txt <> 'active' then raise exception 'FAIL 12: HR subscription is %', v_txt; end if;
  end;

  -- 13. closing one campus keeps its university's organisation open
  declare v_r jsonb;
  begin
    v_r := core.close_institution('campus', v_campus, null, 'core test', 'script', null, 'core test');
    if v_r ? 'error' then raise exception 'FAIL 13: close refused: %', v_r; end if;
    select status into v_txt from core.organisation where id = v_uni_org;
    if v_txt <> 'active' then raise exception 'FAIL 13: university organisation is % after a campus closed', v_txt; end if;
    if jsonb_array_length((select scope -> 'orgs' from core.closure where id = (v_r ->> 'id')::bigint)) <> 0 then
      raise exception 'FAIL 13: campus closure took the university organisation'; end if;
  end;

  -- 14. a school is never deleted directly: the database still refuses it
  begin
    delete from public.school where id = v_solo;
    raise exception 'FAIL 14: a school was deleted directly';
  exception when foreign_key_violation then null;
  end;

  -- 15. reserved addresses cannot be taken by a school or university
  begin
    insert into public.school (name, code, slug, status) values ('Grab HR', 'GHR', 'hrms', 'active');
    raise exception 'FAIL 15: school took a reserved address';
  exception when check_violation then null;
  end;
  begin
    insert into public.university (name, slug, status) values ('Grab Finance', 'finance', 'active');
    raise exception 'FAIL 15: university took a reserved address';
  exception when check_violation then null;
  end;

  raise exception 'CORE_TEST_PASSED';
end $$;
