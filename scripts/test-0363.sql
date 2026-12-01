-- Self-test for 0363 (profile, career, privacy, one directory). Run through:
--   python scripts/dry-run.py supabase/migrations/0363_alum_profile_directory.sql scripts/test-0363.sql
-- Rolled back; any failure raises 'FAIL ...'.
do $$
declare
  us uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); uc uuid := gen_random_uuid(); up uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); ma bigint; mb bigint; mc bigint; mp bigint; mx bigint; n int; i int;
begin
  insert into auth.users (id, email, aud, role) values
    (us, 'qa-alumb-staff@example.com', 'authenticated', 'authenticated'), (ua, 'qa-alumb-a@example.com', 'authenticated', 'authenticated'),
    (ub, 'qa-alumb-b@example.com', 'authenticated', 'authenticated'), (uc, 'qa-alumb-c@example.com', 'authenticated', 'authenticated'),
    (up, 'qa-alumb-p@example.com', 'authenticated', 'authenticated'), (ux, 'qa-alumb-x@example.com', 'authenticated', 'authenticated');
  insert into core.organisation (id, name) values (o1, 'Sample — alumni B'), (o2, 'Sample — alumni B other');
  insert into core.subscription (org_id, product_code, status) values (o1, 'alumni', 'active'), (o2, 'alumni', 'active');
  insert into core.membership (org_id, user_id, role, status) values (o1, us, 'owner', 'active');
  insert into alum.settings (org_id, display_name) values (o1, 'Sample — alumni B'), (o2, 'Sample — alumni B other');
  insert into alum.member (org_id, full_name, email, batch_year, programme, company, job_title, city, status, user_id, phone, headline)
    values (o1, 'Asha A', 'qa-alumb-a@example.com', 2015, 'B.Com', 'Acme', 'Analyst', 'Pune', 'verified', ua, '9999911111', 'Hello') returning id into ma;
  insert into alum.member (org_id, full_name, email, batch_year, programme, company, city, status, user_id)
    values (o1, 'Bala B', 'qa-alumb-b@example.com', 2015, 'B.Com', 'Beta', 'Pune', 'verified', ub) returning id into mb;
  insert into alum.member (org_id, full_name, email, batch_year, programme, company, city, status, user_id)
    values (o1, 'Chitra C', 'qa-alumb-c@example.com', 2018, 'B.Sc', 'Gamma', 'Pune', 'verified', uc) returning id into mc;
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id) values (o1, 'Pending P', 'qa-alumb-p@example.com', 2019, 'pending', up) returning id into mp;
  insert into alum.member (org_id, full_name, email, batch_year, status, user_id, company) values (o2, 'Other X', 'qa-alumb-x@example.com', 2015, 'verified', ux, 'Acme') returning id into mx;
  insert into alum.member (org_id, full_name, batch_year, status, kind, adult_attested, programme) values (o1, 'Student S', 2027, 'verified', 'student', true, 'B.Com');
  begin
    insert into alum.member (org_id, full_name, batch_year, status, kind) values (o1, 'Minor', 2027, 'verified', 'student');
    raise exception 'FAIL 1: student without adult attestation accepted';
  exception when check_violation then null; end;

  -- A hides employer from other batches; B (same batch) may see it, C may not
  perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into alum.privacy (org_id, member_id, field, visible_to) values (o1, ma, 'employer', 'batch'), (o1, ma, 'city', 'chapter');
  update alum.member set bio = 'About me', skills = array['sql'] where id = ma;
  if not exists (select 1 from alum.member where id = ma and 'bio' = any (edited_by_member)) then raise exception 'FAIL 2: edit not tracked'; end if;
  begin update alum.member set kind = 'student' where id = ma; raise exception 'FAIL 2: member changed kind'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update alum.member set verified_via = 'office' where id = ma; raise exception 'FAIL 2: member set verified_via'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin update alum.member set merged_into = mb where id = ma; raise exception 'FAIL 2: member merged self'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  insert into alum.career (org_id, member_id, company, title, is_current) values (o1, ma, 'Acme Two', 'Lead', true);
  if (select company from alum.member where id = ma) <> 'Acme Two' then raise exception 'FAIL 2: career did not update the record'; end if;
  begin insert into alum.privacy (org_id, member_id, field, visible_to) values (o1, mb, 'phone', 'public'); raise exception 'FAIL 2: wrote privacy of another'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  perform alum.confirm_profile(o1);
  if (select last_confirmed_at from alum.member where id = ma) is null then raise exception 'FAIL 2: confirm'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.directory_v2(o1, 'Acme');
  if n <> 1 then raise exception 'FAIL 3: same batch cannot find employer (%)', n; end if;
  select count(*) into n from alum.directory_v2(o1) d where d.company is not null and d.id = ma;
  if n <> 1 then raise exception 'FAIL 3: same batch does not see employer'; end if;
  if (select d.city from alum.directory_v2(o1) d where d.id = ma) is not null then raise exception 'FAIL 3: chapter-only city visible without chapters (must fail closed)'; end if;
  select count(*) into n from alum.directory_v2(o1);
  if n <> 3 then raise exception 'FAIL 3: member sees % people, expected 3 (not pending, not student, not other org)', n; end if;
  if (alum.profile_view(o1, ma) ->> 'bio') <> 'About me' then raise exception 'FAIL 3: bio'; end if;
  if jsonb_array_length(alum.profile_view(o1, ma) -> 'career') <> 1 then raise exception 'FAIL 3: career hidden from same batch'; end if;
  if alum.profile_view(o1, mp) is not null then raise exception 'FAIL 3: pending profile visible'; end if;
  if alum.profile_view(o1, mx) is not null then raise exception 'FAIL 3: other organisation visible'; end if;
  if (alum.profile_view(o1, ma) ? 'email') or (alum.profile_view(o1, ma) ? 'phone') then raise exception 'FAIL 3: contact details in profile'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.directory_v2(o1, 'Acme');
  if n <> 0 then raise exception 'FAIL 4: other batch found a hidden employer by search (%)', n; end if;
  if (select d.company from alum.directory_v2(o1) d where d.id = ma) is not null then raise exception 'FAIL 4: other batch sees employer'; end if;
  if jsonb_array_length(alum.profile_view(o1, ma) -> 'career') <> 0 then raise exception 'FAIL 4: career visible to other batch'; end if;
  if alum.can_view_field(o1, ma, 'employer') then raise exception 'FAIL 4: can_view_field'; end if;
  if not alum.can_view_field(o1, ma, 'headline') then raise exception 'FAIL 4: headline default'; end if;
  -- small cells (under 5 people) are left out of the map and the facets
  if exists (select 1 from alum.directory_map(o1) m where m.kind = 'city') then raise exception 'FAIL 4: small map cell shown'; end if;
  if alum.directory_facets(o1) ? 'programme' then raise exception 'FAIL 4: small facet cell shown'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', up, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.directory_v2(o1);
  if n <> 0 then raise exception 'FAIL 5: pending alumnus sees the directory'; end if;
  select count(*) into n from alum.directory(o1);
  if n <> 0 then raise exception 'FAIL 5: pending sees the old directory'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', ux, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.directory_v2(o1);
  if n <> 0 then raise exception 'FAIL 6: another organisation sees this directory'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', us, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select d.company from alum.directory_v2(o1) d where d.id = ma) is null then raise exception 'FAIL 7: office cannot see employer'; end if;
  select count(*) into n from alum.directory_v2(o1);
  if n <> 4 then raise exception 'FAIL 7: office sees % people, expected 4 (three alumni and the student)', n; end if;
  if not exists (select 1 from alum.directory_map(o1) m where m.kind = 'city' and m.city = 'Pune') then raise exception 'FAIL 7: office map'; end if;
  reset role;

  if has_function_privilege('anon', 'alum.directory_v2(uuid,text,int,text,text,text,text,text,text,text,int,int)', 'execute')
     or has_function_privilege('anon', 'alum.profile_view(uuid,bigint)', 'execute') or has_function_privilege('anon', 'alum.directory(uuid,text,int,text,int,int)', 'execute') then
    raise exception 'FAIL 8: anon can call directory functions';
  end if;
  if has_function_privilege('authenticated', 'alum._dir_rows(uuid)', 'execute') or has_function_privilege('authenticated', 'alum._can(jsonb,text,boolean,int,int,boolean)', 'execute') then
    raise exception 'FAIL 8: internal helper callable by users';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if (select d.company from alum.directory(o1) d where d.id = ma) is not null then raise exception 'FAIL 8: old directory leaks employer'; end if;
  reset role;

  -- five people in one city: a bubble; pins only for those who chose
  for i in 1..5 loop
    insert into alum.member (org_id, full_name, batch_year, status, city, lat, lng, map_pin) values (o1, 'Mapper ' || i, 2016, 'verified', 'Delhi', 28.6, 77.2, i = 1);
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from alum.directory_map(o1) m where m.kind = 'city' and m.city = 'Delhi' and m.n = 5;
  if n <> 1 then raise exception 'FAIL 9: five-person city bubble missing'; end if;
  select count(*) into n from alum.directory_map(o1) m where m.kind = 'pin';
  if n <> 1 then raise exception 'FAIL 9: expected one chosen pin, got %', n; end if;
  reset role;
  raise notice 'test-0363 OK';
end $$;
