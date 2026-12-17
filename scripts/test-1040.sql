-- Self-test for 1040 (Eternity Admissions foundation). Run rolled back by migrate.sh (--tests test-1040.sql).
-- Any failure raises 'FAIL ...'. Claims are set per step; no claims = service role / migration.
create or replace function pg_temp.refused(p_sql text, p_pat text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  if sqlerrm ~* 'syntax error|does not exist|ambiguous|invalid input|unrecognized|column .* is of type' then raise exception 'TEST BUG: % in %', sqlerrm, p_sql; end if;
  if sqlerrm !~* p_pat then raise exception 'WRONG REASON for %: % (wanted %)', p_sql, sqlerrm, p_pat; end if;
  return true;
end $$;
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when u is null then '' else json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text end, true);
end $$;

do $$
declare
  uown uuid := gen_random_uuid(); ucou uuid := gen_random_uuid(); uver uuid := gen_random_uuid(); ugm uuid := gen_random_uuid(); uout uuid := gen_random_uuid();
  o uuid; acc uuid; j jsonb; p1 bigint; p2 bigint; c1 bigint; n int;
begin
  insert into auth.users (id, email, aud, role) values
    (uown, 'admissions@qa1040.example.org', 'authenticated', 'authenticated'),
    (ucou, 'counsellor1@qa1040.example.org', 'authenticated', 'authenticated'),
    (uver, 'verification@qa1040.example.org', 'authenticated', 'authenticated'),
    (ugm, 'qa1040.person@gmail.com', 'authenticated', 'authenticated'),
    (uout, 'someone@qa1040-other.example.org', 'authenticated', 'authenticated');

  -- A. the organisation (service role): owner, trial, head grant, settings, a current cycle
  o := adm.signup_organisation('QA 1040 College', 'college', 'admissions@qa1040.example.org');
  acc := core.account_of_org(o);
  if not adm.subscribed(o) then raise exception 'FAIL A1: no trial subscription'; end if;
  if (select count(*) from adm.cycle where org_id = o and is_current) <> 1 then raise exception 'FAIL A2: no current cycle'; end if;
  if not exists (select 1 from adm.settings where org_id = o and public_code ~ '^[a-z0-9]{10}$') then raise exception 'FAIL A3: settings/public code'; end if;
  -- schools may use Admissions since 1057 (owner, 17 Dec 2026); other kinds still may not
  if pg_temp.refused($q$select adm.signup_organisation('QA 1040 Company', 'company', 'admissions@qa1040.example.org')$q$, 'schools, colleges and universities|colleges and universities') is false then
    raise exception 'FAIL A4: a company was accepted';
  end if;
  insert into core.official_domain (account_id, domain) values (acc, 'qa1040.example.org');

  -- B. roles: the owner is head; heads give counsellor/verifier on the official domain only
  perform pg_temp.as_user(uown);
  if adm.role(o) <> 'head' or not adm.has_role(o, 'owner') then raise exception 'FAIL B1: owner is not head (%).', adm.role(o); end if;
  perform adm.grant_role(o, 'counsellor1@qa1040.example.org', 'counsellor', '{"programmes":["BTECH-CSE"]}');
  perform adm.grant_role(o, 'verification@qa1040.example.org', 'verifier', '{}');
  if not pg_temp.refused(format('select adm.grant_role(%L, %L, %L)', o, 'qa1040.person@gmail.com', 'counsellor'), 'own email|official email domains|official') then
    raise exception 'FAIL B2: personal email given an office role';
  end if;
  if not pg_temp.refused(format('select adm.grant_role(%L, %L, %L)', o, 'someone@qa1040-other.example.org', 'viewer'), 'own email|official email domains|official') then
    raise exception 'FAIL B3: other domain given an office role';
  end if;
  if not pg_temp.refused(format('select adm.grant_role(%L, %L, %L, %L)', o, 'counsellor1@qa1040.example.org', 'counsellor', '{"departments":["x"]}'), 'Unknown scope') then
    raise exception 'FAIL B4: unknown scope key accepted';
  end if;

  -- C. what each role may do
  perform pg_temp.as_user(ucou);
  if adm.role(o) <> 'counsellor' or adm.has_role(o, 'head') or not adm.has_role(o, 'viewer') then raise exception 'FAIL C1: counsellor role %', adm.role(o); end if;
  if not adm.in_scope(o, 'BTECH-CSE', null) or adm.in_scope(o, 'MBA', null) then raise exception 'FAIL C2: counsellor scope'; end if;
  if not pg_temp.refused(format('select adm.save_programme(%L, %L)', o, '{"code":"MBA","name":"MBA"}'), 'Only an admissions head') then raise exception 'FAIL C3: counsellor changed programmes'; end if;
  if not pg_temp.refused(format('select adm.grant_role(%L, %L, %L)', o, 'verification@qa1040.example.org', 'viewer'), 'Only the account owner|heads give') then raise exception 'FAIL C4: counsellor gave a role'; end if;
  j := adm.my_context(o);
  if j ->> 'role' <> 'counsellor' or (j -> 'billing' ->> 'writable')::boolean is not true then raise exception 'FAIL C5: context %', j; end if;
  if (select count(*) from adm.my_org_list()) <> 1 then raise exception 'FAIL C6: org list'; end if;
  if not exists (select 1 from jsonb_array_elements(public.link_switcher('admissions', o)) x where x ->> 'product' = 'admissions') then
    raise exception 'FAIL C7: switcher does not list Admissions';
  end if;
  perform pg_temp.as_user(ugm);
  if adm.has_role(o, 'viewer') or adm.my_context(o) is not null then raise exception 'FAIL C8: an outsider sees the organisation'; end if;
  if exists (select 1 from adm.programme where org_id = o) then null; end if;

  -- D. head writes: settings, cycles, programmes (campus from settings), unique code
  perform pg_temp.as_user(uown);
  perform adm.save_settings(o, '{"display_name":"QA 1040 College","org_kind":"college","campuses":["Main"],"departments":["CSE","MBA"]}');
  p1 := adm.save_programme(o, '{"code":"btech-cse","name":"B.Tech Computer Science","level":"ug","campus":"Main","department":"CSE","intake":120,"app_fee":1200}');
  if (select code from adm.programme where id = p1) <> 'BTECH-CSE' then raise exception 'FAIL D1: code not upper-cased'; end if;
  if not pg_temp.refused(format('select adm.save_programme(%L, %L)', o, '{"code":"BTECH-CSE","name":"Again"}'), 'already exists') then raise exception 'FAIL D2: duplicate code'; end if;
  if not pg_temp.refused(format('select adm.save_programme(%L, %L)', o, '{"code":"X1","name":"Elsewhere","campus":"North"}'), 'campus from Settings') then raise exception 'FAIL D3: unknown campus'; end if;
  p2 := adm.save_programme(o, '{"code":"MBA","name":"MBA","level":"pg","department":"MBA"}');
  c1 := adm.save_cycle(o, '{"name":"2028-29","is_current":true}');
  if (select count(*) from adm.cycle where org_id = o and is_current) <> 1 or not (select is_current from adm.cycle where id = c1) then raise exception 'FAIL D4: one current cycle'; end if;
  perform adm.save_settings(o, '{"display_name":"QA 1040 College","campuses":["Main"],"departments":["CSE","MBA"],"consent_text":"I agree to be contacted about admissions by this college for this cycle."}');
  if (select consent_version from adm.settings where org_id = o) <> 2 then raise exception 'FAIL D5: consent version did not move'; end if;
  if (select count(*) from adm.audit_event where org_id = o and entity = 'programme') < 2 then raise exception 'FAIL D6: programme changes not in the trail'; end if;

  -- E. counsellor reads programmes (row security); an outsider does not
  perform pg_temp.as_user(ucou);
  set local role authenticated;
  select count(*) into n from adm.programme where org_id = o;
  reset role;
  if n <> 2 then raise exception 'FAIL E1: counsellor sees % programmes', n; end if;
  perform pg_temp.as_user(ugm);
  set local role authenticated;
  select count(*) into n from adm.programme where org_id = o;
  reset role;
  if n <> 0 then raise exception 'FAIL E2: outsider sees programmes'; end if;

  -- F. after the trial: read-only, nothing deleted
  perform pg_temp.as_user(null);
  update core.subscription set trial_ends_at = now() - interval '1 day' where org_id = o and product_code = 'admissions';
  perform pg_temp.as_user(uown);
  perform set_config('adm.wok', '', true);   -- the guard remembers a writable organisation for the rest of a transaction (one request)
  if adm.writable(o) then raise exception 'FAIL F1: still writable'; end if;
  if not pg_temp.refused(format('select adm.save_programme(%L, %L)', o, '{"code":"BCOM","name":"B.Com"}'), 'read-only|plan has ended') then raise exception 'FAIL F2: wrote after the trial'; end if;
  if (select count(*) from adm.programme where org_id = o) <> 2 then raise exception 'FAIL F3: programmes gone'; end if;

  -- G. the last head stays
  perform pg_temp.as_user(null);
  update core.subscription set trial_ends_at = now() + interval '5 days' where org_id = o and product_code = 'admissions';
  perform pg_temp.as_user(uown);
  if not pg_temp.refused(format('select adm.revoke_role(%L, %L, %L)', o, uown, 'adm_head'), 'at least one admissions head') then raise exception 'FAIL G1: removed the last head'; end if;
  perform adm.revoke_role(o, ucou, 'counsellor');
  perform pg_temp.as_user(ucou);
  if adm.has_role(o, 'viewer') then raise exception 'FAIL G2: removed counsellor still has access'; end if;
  perform pg_temp.as_user(null);
  raise notice 'test-1040: all passed';
end $$;
