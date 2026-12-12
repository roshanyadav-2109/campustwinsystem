-- Self-test for 0988 (official email domains for the whole account, enforced on every office grant). Run rolled back:
--   SUPABASE_REF=... python scripts/dry-run.py supabase/migrations/0988_official_email_enforced.sql scripts/test-0988.sql
-- Any failure raises 'FAIL ...'. Claims are set per step; no claims = service role / migration (exempt).
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type|violates (not-null|foreign)' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
end $$;

do $$
declare
  ua uuid := gen_random_uuid(); uit uuid := gen_random_uuid(); uplain uuid := gen_random_uuid();
  ug uuid := gen_random_uuid(); uo uuid := gen_random_uuid(); uo2 uuid := gen_random_uuid(); uty uuid := gen_random_uuid(); uown uuid := gen_random_uuid();
  uwg uuid := gen_random_uuid();
  sc bigint; oc uuid; acc uuid; fo uuid; no uuid; st_g bigint; st_o bigint; st_t bigint; st_dev bigint; st_w bigint; st_n bigint; unit bigint;
  t text; j jsonb; s text; n int; pat text := 'own email|official email domains';
  pairs text[][] := array[['fin.role_grant', 'cashier'], ['hr.role_grant', 'hr_exec'], ['desk.role_grant', 'agent'], ['alum.role_grant', 'viewer'], ['plc.role_grant', 'viewer'],
                          ['fin.team', 'viewer'], ['desk.team', 'agent'], ['alum.team', 'editor']];
  i int;
begin
  insert into auth.users (id, email, aud, role) values
    (ua, 'qa988-main@example.com', 'authenticated', 'authenticated'), (uit, 'it@qa988.example.org', 'authenticated', 'authenticated'),
    (uplain, 'qa988-plain@qa988.example.org', 'authenticated', 'authenticated'), (ug, 'qa988.someone@gmail.com', 'authenticated', 'authenticated'),
    (uo, 'office@qa988.example.org', 'authenticated', 'authenticated'), (uo2, 'accounts@qa988.example.org', 'authenticated', 'authenticated'),
    (uty, 'qa988.person@yahoo.in', 'authenticated', 'authenticated'), (uown, 'owner@qa988.example.org', 'authenticated', 'authenticated'),
    (uwg, 'warden.boys@qa988.example.org', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 988 College', 'qa-988-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id, org_id into sc, oc;
  acc := core.account_of_org(oc);
  insert into core.organisation (name, kind) values ('QA 988 Finance', 'college') returning id into fo;
  perform core.account_move_org(fo, acc, 'qa@example.com');
  update core.institution_account set main_admin_user_id = ua where id = acc;
  insert into core.it_coordinator (account_id, user_id) values (acc, uit);   -- service role: exempt

  -- A. no domains set: new office grants are refused with the "add the domains first" message, in every product; the service role still works
  perform pg_temp.as_user(ua);
  for i in 1 .. array_length(pairs, 1) loop
    t := pairs[i][1];
    if not pg_temp.refused(format('insert into %s (org_id, user_id, role) values (%L, %L, %L)', t, fo, uo, pairs[i][2]), 'not set its official email domains') then
      raise exception 'FAIL A1: % accepted a grant while no domains are set', t;
    end if;
  end loop;
  if not pg_temp.refused(format('insert into hr.team (org_id, user_id) values (%L, %L)', fo, uo), 'not set its official email domains') then raise exception 'FAIL A2: hr.team'; end if;
  perform pg_temp.as_user(null);
  insert into fin.role_grant (org_id, user_id, role) values (fo, uo, 'cashier');
  delete from fin.role_grant where org_id = fo and user_id = uo;
  -- the first owner of a brand-new organisation (self sign-up) is allowed while the account has no domains; a second owner is not
  insert into core.organisation (name, kind) values ('QA 988 New', 'college') returning id into no;
  perform pg_temp.as_user(ug);
  insert into core.membership (org_id, user_id, role) values (no, ug, 'owner');
  if not pg_temp.refused(format('insert into core.membership (org_id, user_id, role) values (%L, %L, %L)', no, uty, 'admin'), 'not set its official email domains') then
    raise exception 'FAIL A3: second admin accepted with no domains';
  end if;
  perform pg_temp.as_user(null);

  -- B. who sets the list; public domains refused; audited
  perform pg_temp.as_user(uplain);
  if public.official_domains_set(fo, array['qa988.example.org']) is null then raise exception 'FAIL B1: a plain person changed the list'; end if;
  if public.official_domains(fo) is not null then raise exception 'FAIL B1b: a plain person read the list'; end if;
  perform pg_temp.as_user(ua);
  foreach s in array array['gmail.com', 'yahoo.in', 'outlook.com', 'hotmail.com', 'icloud.com', 'rediffmail.com', 'ac.in'] loop
    if public.official_domains_set(fo, array['qa988.example.org', s]) is null then raise exception 'FAIL B2: public domain % accepted', s; end if;
  end loop;
  if public.official_domains_set(fo, array['not a domain']) is null then raise exception 'FAIL B2: junk accepted'; end if;
  s := public.official_domains_set(fo, array['QA988.example.org', '@students.qa988.example.org']);
  if s is not null then raise exception 'FAIL B3: main admin save refused: %', s; end if;
  if (public.official_domains(fo) -> 'domains') <> '["qa988.example.org","students.qa988.example.org"]'::jsonb then raise exception 'FAIL B3: list %', public.official_domains(fo); end if;
  if (public.official_domains(oc) -> 'domains') <> (public.official_domains(fo) -> 'domains') then raise exception 'FAIL B4: the list is not shared by the account'; end if;
  perform pg_temp.as_user(uit);
  s := public.official_domains_set(oc, array['qa988.example.org', 'students.qa988.example.org', 'qa988.example.net']);
  if s is not null then raise exception 'FAIL B5: IT coordinator save refused: %', s; end if;
  perform pg_temp.as_user(null);
  select count(*) into n from core.audit_event where action = 'core.official_domains_set' and entity_id = acc::text;
  if n <> 2 then raise exception 'FAIL B6: % audit rows, wanted 2', n; end if;
  -- service role (our console)
  if core.official_domains_console_set(acc, array['qa988.example.org', 'students.qa988.example.org', 'qa988.example.net'], 'csm@example.com') is not null then raise exception 'FAIL B7: console'; end if;
  if core.official_domains_console_set(acc, array['gmail.com'], 'csm@example.com') is null then raise exception 'FAIL B7: console accepted gmail'; end if;
  if not exists (select 1 from core.audit_event where action = 'core.official_domains_set' and entity_id = acc::text and data ->> 'via' = 'console') then raise exception 'FAIL B8: console change not audited'; end if;

  -- C. each product: personal address refused, official accepted, a domain that is not ours refused
  perform pg_temp.as_user(ua);
  for i in 1 .. array_length(pairs, 1) loop
    t := pairs[i][1];
    if not pg_temp.refused(format('insert into %s (org_id, user_id, role) values (%L, %L, %L)', t, fo, ug, pairs[i][2]), 'own email') then raise exception 'FAIL C1: % accepted gmail', t; end if;
    if not pg_temp.refused(format('insert into %s (org_id, user_id, role) values (%L, %L, %L)', t, fo, uty, pairs[i][2]), 'own email') then raise exception 'FAIL C1: % accepted yahoo', t; end if;
    execute format('insert into %s (org_id, user_id, role) values (%L, %L, %L)', t, fo, uo, pairs[i][2]);
    execute format('delete from %s where org_id = %L and user_id = %L', t, fo, uo);
  end loop;
  if not pg_temp.refused(format('insert into hr.team (org_id, user_id) values (%L, %L)', fo, ug), 'own email') then raise exception 'FAIL C2: hr.team accepted gmail'; end if;
  insert into hr.team (org_id, user_id) values (fo, uo);
  -- changing the role of an existing grant to a person on a personal address is not a way round it
  insert into auth.users (id, email, aud, role) values (gen_random_uuid(), 'qa988-other@other-college.example.com', 'authenticated', 'authenticated');
  if not pg_temp.refused(format('insert into fin.role_grant (org_id, user_id, role) values (%L, %L, %L)', fo, (select id from auth.users where email = 'qa988-other@other-college.example.com'), 'viewer'), 'own email') then
    raise exception 'FAIL C3: a domain that is not ours was accepted';
  end if;
  -- the account owner / admin, the IT coordinator
  if not pg_temp.refused(format('insert into core.membership (org_id, user_id, role) values (%L, %L, %L)', fo, ug, 'admin'), 'own email') then raise exception 'FAIL C4: gmail admin accepted'; end if;
  insert into core.membership (org_id, user_id, role) values (fo, uown, 'owner');
  insert into core.membership (org_id, user_id, role) values (fo, ug, 'member');                     -- an ordinary member is not an office role
  if not pg_temp.refused(format('update core.membership set role = %L where org_id = %L and user_id = %L', 'admin', fo, ug), 'own email') then raise exception 'FAIL C5: member made admin on gmail'; end if;
  if not pg_temp.refused(format('insert into core.it_coordinator (account_id, user_id) values (%L, %L)', acc, ug), 'own email') then raise exception 'FAIL C6: gmail IT coordinator'; end if;
  insert into core.it_coordinator (account_id, user_id) values (acc, uo2);
  perform pg_temp.as_user(null);

  -- D. CampusTwin office staff and Operations (units, wardens, mess, transport ...)
  perform pg_temp.as_user(ua);
  if not pg_temp.refused(format('insert into public.staff (school_id, full_name, email, role) values (%L, %L, %L, %L)', sc, 'QA Office G', 'qa988.office@gmail.com', 'office'), 'own email') then
    raise exception 'FAIL D1: office staff on gmail accepted';
  end if;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA Office', 'office@qa988.example.org', 'office') returning id into st_o;
  -- teachers and everyone else: personal address is fine
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA Teacher', 'qa988.teacher@gmail.com', 'subject_teacher') returning id into st_t;
  if not pg_temp.refused(format('update public.staff set role = %L where id = %L', 'office', st_t), 'own email') then raise exception 'FAIL D2: teacher on gmail made office'; end if;
  if not pg_temp.refused(format('update public.staff set erp_coordinator = true where id = %L', st_t), 'own email') then raise exception 'FAIL D3: IT coordinator tick on gmail'; end if;
  update public.staff set full_name = 'QA Teacher B' where id = st_t;                                 -- ordinary edits are untouched
  perform pg_temp.as_user(null);
  -- a teacher with a login on a personal address, a warden login on the official domain, a warden with a personal login, device staff with nothing
  insert into public.profile (id, role, full_name, school_id, staff_id) values (ug, 'staff', 'QA G', sc, st_t);
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA Warden', null, 'subject_teacher') returning id into st_w;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uwg, 'staff', 'QA Warden', sc, st_w);
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA Device', null, 'subject_teacher') returning id into st_dev;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA Gate', 'qa988.gate@gmail.com', 'subject_teacher') returning id into st_g;
  insert into ops.ops_unit (school_id, kind, name) values (sc, 'hostel', 'QA 988 Hostel') returning id into unit;
  perform pg_temp.as_user(ua);
  if not pg_temp.refused(format('insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (%L, %L, %L, %L)', sc, unit, st_t, 'head'), 'own email') then
    raise exception 'FAIL D4: warden with a personal login accepted';
  end if;
  if not pg_temp.refused(format('insert into ops.ops_role_grant (school_id, staff_id, role) values (%L, %L, %L)', sc, st_t, 'hostel_head'), 'own email') then
    raise exception 'FAIL D5: hostel head with a personal login accepted';
  end if;
  if not pg_temp.refused(format('insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (%L, %L, %L, %L)', sc, unit, st_g, 'staff'), 'own email') then
    raise exception 'FAIL D6: staff with a personal address on the record accepted';
  end if;
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (sc, unit, st_w, 'head');
  insert into ops.ops_role_grant (school_id, staff_id, role) values (sc, st_w, 'mess_head');
  insert into ops.ops_unit_staff (school_id, unit_id, staff_id, unit_role) values (sc, unit, st_dev, 'staff');   -- device / PIN staff: no email at all
  perform pg_temp.as_user(null);

  -- E. existing personal-address grants stay; they are listed and warned about
  insert into fin.role_grant (org_id, user_id, role) values (fo, ug, 'viewer');                       -- service role, as an old grant
  j := core.it_issues_for(acc);
  if not exists (select 1 from jsonb_array_elements(j) r where r ->> 'key' = 'office_personal_email' and (r ->> 'count')::int >= 1) then raise exception 'FAIL E1: not listed %', j; end if;
  if exists (select 1 from jsonb_array_elements(j) r where r ->> 'key' = 'official_domains_missing') then raise exception 'FAIL E1b: wrong row'; end if;
  perform pg_temp.as_user(ua);
  if (public.it_issues(fo) -> 'rows') is null then raise exception 'FAIL E2: it_issues'; end if;
  perform pg_temp.as_user(ug);
  j := public.office_email_check(fo);
  if not (j ->> 'warn')::boolean or (j -> 'roles') is null or (j ->> 'domains_set')::boolean is not true then raise exception 'FAIL E3: no warning for the personal login %', j; end if;
  perform pg_temp.as_user(uo);
  if (public.office_email_check(fo) ->> 'warn')::boolean then raise exception 'FAIL E4: warning for an official login'; end if;
  perform pg_temp.as_user(uty);
  if (public.office_email_check(fo) ->> 'warn')::boolean then raise exception 'FAIL E5: warning for someone with no office role'; end if;
  perform pg_temp.as_user(null);
  if not exists (select 1 from fin.role_grant where org_id = fo and user_id = ug) then raise exception 'FAIL E6: an existing grant was removed'; end if;
  -- while the list is empty, the row asks for the domains
  perform core.official_domains_console_set(acc, array[]::text[], 'csm@example.com');
  j := core.it_issues_for(acc);
  if not exists (select 1 from jsonb_array_elements(j) r where r ->> 'key' = 'official_domains_missing') then raise exception 'FAIL E7: missing-domains row %', j; end if;
  perform core.official_domains_console_set(acc, array['qa988.example.org'], 'csm@example.com');

  -- F. Desk keeps matching on the account list (the view over it, and the helper)
  if not desk._official_email(oc, 'Someone@qa988.example.org') then raise exception 'FAIL F1: desk official email'; end if;
  if desk._official_email(fo, 'x@gmail.com') then raise exception 'FAIL F2'; end if;
  if (select count(*) from desk.official_domain where org_id in (oc, fo)) <> 2 then raise exception 'FAIL F3: desk view does not follow the account'; end if;
  perform pg_temp.as_user(ua);
  if public.desk_official_domains_set(oc, array['qa988.example.org', 'qa988.example.com']) is not null then raise exception 'FAIL F4: desk save'; end if;
  perform pg_temp.as_user(null);
  if (select count(*) from core.official_domain where account_id = acc) <> 2 then raise exception 'FAIL F5: desk save did not reach the account list'; end if;

  -- G. nothing a signed-in person can run directly
  if has_function_privilege('authenticated', 'core._official_gate(uuid, text)', 'execute') or has_function_privilege('anon', 'core._official_gate(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'core._office_logins(uuid)', 'execute') or has_function_privilege('authenticated', 'core._email_official(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'core._official_domains_apply(uuid, uuid, text[], uuid, text, text)', 'execute')
     or has_function_privilege('authenticated', 'core.official_domains_console_set(uuid, text[], text)', 'execute')
     or has_function_privilege('authenticated', 'core.it_issues_for(uuid)', 'execute')
     or has_function_privilege('anon', 'public.official_domains_set(uuid, text[])', 'execute') then
    raise exception 'FAIL G1: a helper is callable by people';
  end if;
  if has_table_privilege('authenticated', 'core.official_domain', 'select') or has_table_privilege('anon', 'core.official_domain', 'insert') then raise exception 'FAIL G2: table readable'; end if;
  if not (select relrowsecurity from pg_class where oid = 'core.official_domain'::regclass) then raise exception 'FAIL G3: no row security'; end if;

  raise notice '0988 ok';
end $$;
