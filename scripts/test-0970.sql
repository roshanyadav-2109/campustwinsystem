-- Self-test for 0970 (the IT coordinator across products). Rolled back; raises on failure.
--  (E2: core.account_main_admin answers false, never NULL, for someone who is not the main admin.)
--  A. the name: a new college's positions say "IT Coordinator"; no database message says "ERP coordinator" any more;
--  B. a CampusTwin IT coordinator (position) is the coordinator of the account's Finance organisation too; others are not;
--  C. sign-in help: the coordinator may help an ordinary member; never the head, the main admin, an owner login, another
--     coordinator, themselves, or someone of another institution; the main admin may help the head;
--  D. naming a coordinator: the main admin may, the coordinator may not; a named product login becomes coordinator;
--  E. campus links: the coordinator counts as a proposer (admin), not as the main admin;
--  F. who opens the IT pages (core.it_access); internal helpers are closed to signed-in people.
do $t$
declare
  uc uuid := gen_random_uuid(); uh uuid := gen_random_uuid(); um uuid := gen_random_uuid(); uo uuid := gen_random_uuid();
  ux uuid := gen_random_uuid(); un uuid := gen_random_uuid(); uz uuid := gen_random_uuid();
  sc bigint; oc uuid; acc uuid; fo uuid; xo uuid; st_c bigint; st_h bigint; t_it bigint; j jsonb; c record; n int;
begin
  insert into auth.users (id, email, aud, role) values
    (uc, 'qa-970-c-' || uc || '@example.com', 'authenticated', 'authenticated'), (uh, 'qa-970-h-' || uh || '@example.com', 'authenticated', 'authenticated'),
    (um, 'qa-970-m-' || um || '@example.com', 'authenticated', 'authenticated'), (uo, 'qa-970-o-' || uo || '@example.com', 'authenticated', 'authenticated'),
    (ux, 'qa-970-x-' || ux || '@example.com', 'authenticated', 'authenticated'), (un, 'qa-970-n-' || un || '@example.com', 'authenticated', 'authenticated'),
    (uz, 'qa-970-z-' || uz || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 970 College', 'qa-970-' || substr(md5(random()::text), 1, 8), true, 'college')
  returning id, org_id into sc, oc;
  acc := core.account_of_org(oc);
  perform public.seed_position_titles(sc);

  -- A. the name
  if not exists (select 1 from public.position_title where school_id = sc and access_type = 'erp_coordinator' and name = 'IT Coordinator') then
    raise exception '0970 A1 the seed still names the ERP Coordinator';
  end if;
  select count(*) into n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
   where s.nspname in ('public', 'app', 'core') and (p.prosrc like '%ERP Coordinator%' or p.prosrc like '%ERP coordinator%');
  if n > 0 then raise exception '0970 A2 % functions still say ERP coordinator', n; end if;

  -- people: the coordinator (position), the head (principal), the main admin, a Finance owner, a Finance member, someone elsewhere
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 970 Coord', 'qa-970-c-' || uc || '@example.com', 'office') returning id into st_c;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 970 Head', 'qa-970-h-' || uh || '@example.com', 'principal') returning id into st_h;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (uc, 'staff', 'QA 970 Coord', sc, st_c), (uh, 'staff', 'QA 970 Head', sc, st_h);
  select id into t_it from public.position_title where school_id = sc and access_type = 'erp_coordinator' limit 1;
  insert into public.staff_position (school_id, staff_id, title_id) values (sc, st_c, t_it);
  update core.institution_account set main_admin_user_id = um where id = acc;
  insert into core.organisation (name, kind) values ('QA 970 Finance', 'college') returning id into fo;
  perform core.account_move_org(fo, acc, 'qa@example.com');
  insert into core.official_domain (account_id, domain) values (acc, 'example.com');   -- 0988: office roles need an official domain
  insert into core.membership (org_id, user_id, role) values (fo, uo, 'owner'), (fo, un, 'member');
  insert into core.organisation (name, kind) values ('QA 970 Elsewhere', 'college') returning id into xo;
  insert into core.membership (org_id, user_id, role) values (xo, ux, 'member');

  -- B. one coordinator for every product of the account
  perform set_config('request.jwt.claims', json_build_object('sub', uc, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not public.it_is_coordinator(fo) then raise exception '0970 B1 the CampusTwin coordinator is not the Finance coordinator'; end if;
  if not public.it_is_coordinator(oc) then raise exception '0970 B2 not the CampusTwin coordinator'; end if;
  if public.it_is_coordinator(xo) then raise exception '0970 B3 coordinator of another institution'; end if;
  if not (public.it_my_context(fo) ->> 'desk')::boolean then raise exception '0970 B4 no IT pages'; end if;

  -- C. sign-in help
  j := public.it_may_help(fo, un); if j ->> 'ok' is null then raise exception '0970 C1 member refused %', j; end if;
  j := public.it_may_help(fo, uh); if j ->> 'error' is null then raise exception '0970 C2 helped the head'; end if;
  j := public.it_may_help(fo, um); if j ->> 'error' is null then raise exception '0970 C3 helped the main admin'; end if;
  j := public.it_may_help(fo, uo); if j ->> 'error' is null then raise exception '0970 C4 helped an owner login'; end if;
  j := public.it_may_help(fo, uc); if j ->> 'error' is null then raise exception '0970 C5 helped themselves'; end if;
  j := public.it_may_help(fo, ux); if j ->> 'error' is null then raise exception '0970 C6 helped another institution'; end if;

  -- D. the coordinator cannot name coordinators
  j := public.it_coordinator_set(fo, 'qa-970-n-' || un || '@example.com', true);
  if j ->> 'error' is null then raise exception '0970 D1 the coordinator named a coordinator'; end if;

  -- E. campus links: proposer, not main admin
  reset role;  -- (core is closed to signed-in people; the claims still say the coordinator)
  select * into c from core._link_caller('finance', fo);
  if c.account is distinct from acc or not c.admin or c.main then raise exception '0970 E1 link caller % % %', c.account, c.admin, c.main; end if;
  -- the main-admin check says false (not NULL) for everyone else, also with no backup admin
  if core.account_main_admin(acc) is distinct from false then raise exception '0970 E2 main-admin check is %', core.account_main_admin(acc); end if;

  -- C (main admin) and D (main admin names a Finance login)
  perform set_config('request.jwt.claims', json_build_object('sub', um, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  j := public.it_may_help(fo, uh); if j ->> 'ok' is null then raise exception '0970 C7 main admin refused for the head %', j; end if;
  j := public.it_coordinator_set(fo, 'qa-970-n-' || un || '@example.com', true);
  if j ->> 'ok' is null then raise exception '0970 D2 main admin could not name %', j; end if;
  j := public.it_coordinator_set(fo, 'qa-970-x-' || ux || '@example.com', true);
  if j ->> 'error' is null then raise exception '0970 D3 named someone of another institution'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', un, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not public.it_is_coordinator(oc) then raise exception '0970 D4 named coordinator not recognised in CampusTwin''s organisation'; end if;
  j := public.it_may_help(fo, uc); if j ->> 'error' is null then raise exception '0970 D5 one coordinator helped another'; end if;
  reset role;

  -- F. who opens the IT pages
  perform set_config('request.jwt.claims', json_build_object('sub', uh, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if not (public.it_my_context(oc) ->> 'desk')::boolean then raise exception '0970 F1 the head cannot open the IT pages'; end if;
  if (public.it_my_context(oc) ->> 'it')::boolean then raise exception '0970 F2 the head counted as IT coordinator'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uz, 'role', 'authenticated', 'aal', 'aal2')::text, true); set local role authenticated;
  if (public.it_my_context(fo) ->> 'desk')::boolean then raise exception '0970 F3 a stranger opens the IT pages'; end if;
  reset role;
  if has_function_privilege('authenticated', 'core.it_log(uuid,uuid,text,uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'core._it_ct_accounts(uuid)', 'execute')
     or has_function_privilege('anon', 'public.it_may_help(uuid,uuid)', 'execute') then
    raise exception '0970 F4 internal helpers are open';
  end if;
  raise notice 'test-0970: ALL PASS';
end $t$;
