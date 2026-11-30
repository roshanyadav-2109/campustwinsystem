-- Self-test for 0273 (CampusTwin Support does setup and onboarding) on Greenfield (8, school)
-- and Meridian (11, college). Rolled back.
--  * a live write grant + the institution's website header: the officer works as the ERP coordinator there;
--  * read-only, expired, revoked, unassigned, wrong website: nothing at all;
--  * never: granting support access, the ERP coordinator tick, the Management role, Head positions,
--    fees, medical notes, identity numbers;
--  * changes are logged as "CampusTwin Support: <name>";
--  * people with a profile are unaffected.
begin;
do $$ declare ou uuid := gen_random_uuid(); v_off bigint; v_g bigint; v_g2 bigint; v_staff bigint; v_sec bigint; n int; b boolean; v text; j jsonb; v_t bigint;
begin
  insert into auth.users (id, email, aud, role) values (ou, 'qa-0273@campustwin.test', 'authenticated', 'authenticated');
  insert into public.support_officer (email, full_name) values ('qa-0273@campustwin.test', 'QA Support') returning id into v_off;
  insert into public.support_assignment (officer_id, school_id) values (v_off, 8), (v_off, 11);
  select id into v_staff from public.staff where school_id = 8 and left_on is null and role in ('subject_teacher', 'class_teacher') order by id limit 1;
  select id into v_sec from public.section where school_id = 8 order by id limit 1;

  -- read-only grant: nothing on the website
  insert into public.support_grant (school_id, officer_id, can_write, expires_at, granted_by_name) values (8, v_off, false, now() + interval '2 hours', 'QA') returning id into v_g;
  perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated', 'email', 'qa-0273@campustwin.test')::text, true);
  perform set_config('request.headers', '{"x-campustwin-school":"greenfield"}', true);
  set local role authenticated;
  if public.current_school_id() is not null then raise exception 'FAIL read-only grant opened the website'; end if;
  if app.is_erp_coordinator() then raise exception 'FAIL read-only grant made the officer ERP coordinator'; end if;
  if public.my_support_access() is not null then raise exception 'FAIL read-only grant shows support access'; end if;
  reset role;

  -- write grant: the officer works as the ERP coordinator at Greenfield
  update public.support_grant set can_write = true where id = v_g;
  set local role authenticated;
  if public.current_school_id() is distinct from 8 then raise exception 'FAIL write grant: current_school_id = %', public.current_school_id(); end if;
  if not app.is_erp_coordinator() then raise exception 'FAIL write grant: not ERP coordinator'; end if;
  j := public.my_support_access();
  if j is null or (j ->> 'school_id')::bigint <> 8 or j ->> 'officer' <> 'QA Support' then raise exception 'FAIL my_support_access: %', j; end if;
  -- setup tables are reachable
  select count(*) into n from public.staff;
  if n = 0 then raise exception 'FAIL officer sees no staff'; end if;
  select count(*) into n from public.staff where school_id <> 8;
  if n <> 0 then raise exception 'FAIL officer sees another institution'; end if;
  -- positions: everything but Head / Founder and the ERP coordinator
  if not app.may_allot_position('registrar') then raise exception 'FAIL officer cannot allot a registrar'; end if;
  if app.may_allot_position('head') or app.may_allot_position('governing') then raise exception 'FAIL officer can allot Head/Founder'; end if;
  if app.may_allot_position('erp_coordinator') then raise exception 'FAIL officer can choose the ERP coordinator'; end if;
  -- never grants support access
  if app.can_grant_support() then raise exception 'FAIL officer can grant support access'; end if;
  -- never the ERP coordinator tick or the Management role
  begin update public.staff set erp_coordinator = true where id = v_staff; raise exception 'FAIL officer set the ERP coordinator tick';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update public.staff set role = 'management' where id = v_staff; raise exception 'FAIL officer gave the Management role';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  -- never fees, medical notes or identity numbers
  select count(*) into n from public.fee_payment; if n <> 0 then raise exception 'FAIL officer reads fee payments'; end if;
  select count(*) into n from public.student_profile; if n <> 0 then raise exception 'FAIL officer reads medical notes'; end if;
  select count(*) into n from public.student_identity; if n <> 0 then raise exception 'FAIL officer reads identity numbers'; end if;
  -- no payment settings, no sign-in methods
  if app.owns_payments() then raise exception 'FAIL officer owns payments'; end if;
  -- a setup change is logged under the officer's name
  update public.section set name = name || 'Q' where id = v_sec;
  reset role;
  select x.actor_name, x.b into v, b from (select actor_name, actor_role = 'support' as b from public.access_event
     where school_id = 8 and entity = 'Section' and entity_id = v_sec::text and at > now() - interval '1 minute' order by at desc limit 1) x;
  if v is distinct from 'CampusTwin Support: QA Support' or not b then raise exception 'FAIL change logged as % (support role %)', v, b; end if;

  -- another institution's website: nothing (no grant there)
  perform set_config('request.headers', '{"x-campustwin-school":"meridian"}', true);
  set local role authenticated;
  if public.current_school_id() is not null or app.is_erp_coordinator() then raise exception 'FAIL grant leaked to another institution'; end if;
  reset role;

  -- college: a write grant there works too, and the college positions follow the same rules
  insert into public.support_grant (school_id, officer_id, can_write, expires_at, granted_by_name) values (11, v_off, true, now() + interval '2 hours', 'QA') returning id into v_g2;
  set local role authenticated;
  if public.current_school_id() is distinct from 11 or not app.is_erp_coordinator() then raise exception 'FAIL college write grant'; end if;
  select count(*) into n from public.position_title; if n = 0 then raise exception 'FAIL officer sees no titles at the college'; end if;
  if app.may_allot_position('head') then raise exception 'FAIL officer can give the college head position'; end if;
  if not app.may_allot_position('accreditation') then raise exception 'FAIL officer cannot give the IQAC position'; end if;
  reset role;

  -- revoked: nothing; expired: nothing; unassigned: nothing; inactive officer: nothing
  update public.support_grant set revoked_at = now(), revoked_by_name = 'QA' where id = v_g2;
  set local role authenticated;
  if public.current_school_id() is not null then raise exception 'FAIL revoked grant still works'; end if;
  reset role;
  perform set_config('request.headers', '{"x-campustwin-school":"greenfield"}', true);
  update public.support_grant set created_at = now() - interval '3 hours', expires_at = now() - interval '1 minute' where id = v_g;
  set local role authenticated;
  if public.current_school_id() is not null then raise exception 'FAIL expired grant still works'; end if;
  reset role;
  update public.support_grant set expires_at = now() + interval '1 hour' where id = v_g;
  delete from public.support_assignment where officer_id = v_off and school_id = 8;
  set local role authenticated;
  if public.current_school_id() is not null then raise exception 'FAIL unassigned officer still works'; end if;
  reset role;
  insert into public.support_assignment (officer_id, school_id) values (v_off, 8);
  update public.support_officer set active = false where id = v_off;
  set local role authenticated;
  if public.current_school_id() is not null then raise exception 'FAIL inactive officer still works'; end if;
  reset role;
  update public.support_officer set active = true where id = v_off;

  -- a login with a profile is unaffected (the fallback only applies with no profile)
  select p.id into ou from public.profile p join public.staff s on s.id = p.staff_id where s.school_id = 1 and p.university_id is null limit 1;
  if ou is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', ou, 'role', 'authenticated', 'email', 'qa-0273@campustwin.test')::text, true);
    set local role authenticated;
    if public.current_school_id() = 8 then raise exception 'FAIL a profile login picked up the support grant'; end if;
    if app.is_support_writer() then raise exception 'FAIL a profile login counts as support'; end if;
    reset role;
  end if;
  raise notice '0273 self-test passed';
end $$;
rollback;
