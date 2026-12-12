-- Self-test for 0901 (own web addresses for CampusTwin and Placement). Rolled-back dry run; raises on failure.
-- A college's main admin adds erp.<x>.example.edu for CampusTwin and placements.<x>.example.edu for Placement; a stranger and a
-- non-main admin cannot; a school cannot until the team permits it; the address is only used once live; the choice and every
-- change are logged; the sign-in hand-back is single use, bound to its host and only to live addresses.
do $t$
declare x uuid := gen_random_uuid(); y uuid := gen_random_uuid(); d uuid; a uuid; sc bigint; ss bigint; r jsonb; n int; v text;
  ex text := 'qa-901x-' || gen_random_uuid() || '@example.com'; tag text := substr(md5(gen_random_uuid()::text), 1, 8);
  ct text := 'erp.qa' || substr(md5(gen_random_uuid()::text), 1, 8) || '.example.edu';
  pl text := 'placements.qa' || substr(md5(gen_random_uuid()::text), 1, 8) || '.example.edu';
  hid bigint; pid bigint; sx bigint; sy bigint; sxs bigint;
begin
  -- 1. nothing is open to clients except the screens and the public look-ups
  if has_table_privilege('authenticated', 'core.custom_host', 'SELECT') or has_table_privilege('anon', 'core.custom_host_handoff', 'SELECT')
     or has_table_privilege('authenticated', 'core.custom_host_log', 'SELECT') then raise exception '0901: tables open to clients'; end if;
  if has_function_privilege('authenticated', 'core.web_handoff_put(text, text, text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'core.web_handoff_take(text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core.web_address_cf_update(bigint, text, text, text, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.web_address_set(text, uuid, text)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.web_address_set(text, uuid, text)', 'EXECUTE')
     or not has_function_privilege('anon', 'public.web_address_lookup(text)', 'EXECUTE') then raise exception '0901: grants wrong'; end if;

  if position('web_address_main' in pg_get_functiondef('public.link_switcher(text, uuid)'::regprocedure)) = 0 then raise exception '0901: product switcher does not link to the main address'; end if;

  if position('custom_host' in pg_get_functiondef('public.applicant_link(bigint)'::regprocedure)) = 0 then raise exception '0901: applicant link ignores the own address'; end if;

  -- fixtures: a college (Placement organisation + CampusTwin school in one account), x its main admin, y a stranger
  insert into auth.users (id, email, aud, role) values (x, ex, 'authenticated', 'authenticated'),
    (y, 'qa-901y-' || y || '@example.com', 'authenticated', 'authenticated');
  d := plc.signup_organisation('QA 901 College', 'college', ex);
  a := core.account_of_org(d);
  insert into core.official_domain (account_id, domain) values (a, 'example.com') on conflict do nothing;   -- 0988: office staff need an official domain
  if (select main_admin_user_id from core.institution_account where id = a) is distinct from x then raise exception '0901: fixture: x is not main admin'; end if;
  insert into public.school (name, slug, institution_type, org_id) values ('QA 901 College', 'qa-901c-' || tag, 'college', d) returning id into sc;
  insert into public.school (name, slug, institution_type, org_id) values ('QA 901 School', 'qa-901s-' || tag, 'school', d) returning id into ss;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 901 X', ex, 'office') returning id into sx;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA 901 Y', 'qa-901y-' || y || '@example.com', 'office') returning id into sy;
  -- the staff email may already have linked the login (profile + membership made by the database)
  insert into public.profile (id, role, full_name, school_id, staff_id) select x, 'staff', 'QA 901 X', sc, sx where not exists (select 1 from public.profile where id = x);
  insert into public.profile (id, role, full_name, school_id, staff_id) select y, 'staff', 'QA 901 Y', sc, sy where not exists (select 1 from public.profile where id = y);
  if (select school_id from public.profile where id = x) is distinct from sc then raise exception '0901: fixture: profile not at the college'; end if;

  -- 2. a stranger (same college, not main admin) can see but not change
  perform set_config('request.jwt.claims', json_build_object('sub', y, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  r := public.web_address_get('campustwin', null);
  if r is null or (r ->> 'me_main')::boolean or not (r ->> 'allowed')::boolean then raise exception '0901: stranger view wrong: %', r; end if;
  if public.web_address_set('campustwin', null, ct) ->> 'error' is null then raise exception '0901: stranger added an address'; end if;
  if public.web_address_get('placement', d) is not null then raise exception '0901: placement view open to a non-member'; end if;

  -- 3. the main admin adds the CampusTwin address
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2', 'email', ex)::text, true);
  if public.web_address_set('campustwin', null, 'erp.campustwin.org') ->> 'error' is null then raise exception '0901: our own domain accepted'; end if;
  if public.web_address_set('campustwin', null, 'youruni.ac') ->> 'error' is null then raise exception '0901: a bare domain accepted'; end if;
  r := public.web_address_set('campustwin', null, ' HTTPS://' || upper(ct) || '/login ');
  if r ->> 'error' is not null or r ->> 'hostname' <> ct then raise exception '0901: add: %', r; end if;
  hid := (r ->> 'id')::bigint;
  r := public.web_address_get('campustwin', null);
  if not (r ->> 'me_main')::boolean or r -> 'host' ->> 'status' <> 'waiting' or r ->> 'ours' <> 'qa-901c-' || tag || '.campustwin.org' then raise exception '0901: view wrong: %', r; end if;

  -- 4. "use your own" waits until live: nothing changes for links, look-ups or hand-backs
  r := public.web_address_choose('campustwin', null, true, true);
  if r ->> 'error' is not null or (r ->> 'in_use')::boolean then raise exception '0901: choose: %', r; end if;
  if public.web_address_main('campustwin', 'qa-901c-' || tag) is not null then raise exception '0901: used before live'; end if;
  if public.web_address_lookup(ct) is not null then raise exception '0901: waiting address resolves'; end if;
  if core.web_handoff_put(repeat('a', 64), ct, 'campustwin', 'x') then raise exception '0901: hand-back to a waiting address'; end if;

  -- 5. Cloudflare says live: the address is now the main one (links, redirect of ours), and resolves
  perform core.web_address_cf_update(hid, 'live', 'cf-1', 'route-1', null);
  r := public.web_address_main('campustwin', 'qa-901c-' || tag);
  if r ->> 'host' <> ct or not (r ->> 'send')::boolean then raise exception '0901: main address wrong: %', r; end if;
  r := public.web_address_lookup(upper(ct));
  if r ->> 'product' <> 'campustwin' or r ->> 'slug' <> 'qa-901c-' || tag then raise exception '0901: look-up wrong: %', r; end if;
  if (select verified_at from core.custom_host where id = hid) is null then raise exception '0901: verified_at not set'; end if;

  -- 6. back to ours: one click, instant
  r := public.web_address_choose('campustwin', null, false, true);
  if public.web_address_main('campustwin', 'qa-901c-' || tag) is not null then raise exception '0901: still used after switching back'; end if;
  if (select send_ours from core.custom_host where id = hid) then raise exception '0901: send kept without own'; end if;
  perform public.web_address_choose('campustwin', null, true, false);

  -- 7. the sign-in hand-back: only live, right product, single use, bound to its host
  if core.web_handoff_put(repeat('b', 64), ct, 'placement', 'x') then raise exception '0901: hand-back to the wrong product'; end if;
  if core.web_handoff_put(repeat('c', 64), 'evil.example.com', 'campustwin', 'x') then raise exception '0901: hand-back to an unknown host'; end if;
  if not core.web_handoff_put(repeat('d', 64), ct, 'campustwin', 'sealed-1') then raise exception '0901: hand-back refused'; end if;
  if core.web_handoff_take(repeat('d', 64), 'other.example.com') is not null then raise exception '0901: taken on another host'; end if;
  if not core.web_handoff_put(repeat('e', 64), ct, 'campustwin', 'sealed-2') then raise exception '0901: hand-back refused (2)'; end if;
  if core.web_handoff_take(repeat('e', 64), ct) is distinct from 'sealed-2' then raise exception '0901: hand-back not taken'; end if;
  if core.web_handoff_take(repeat('e', 64), ct) is not null then raise exception '0901: hand-back used twice'; end if;
  perform core.web_handoff_put(repeat('f', 64), ct, 'campustwin', 'sealed-3');
  update core.custom_host_handoff set expires_at = now() - interval '1 second' where id = repeat('f', 64);
  if core.web_handoff_take(repeat('f', 64), ct) is not null then raise exception '0901: expired hand-back taken'; end if;

  -- 8. Placement (its organisations are colleges or universities by rule): the same main admin, one address per organisation, no "send visitors"
  r := public.web_address_set('placement', d, ct);
  if r ->> 'error' is null then raise exception '0901: same address used twice'; end if;
  r := public.web_address_set('placement', d, pl);
  if r ->> 'error' is not null then raise exception '0901: placement add: %', r; end if;
  pid := (r ->> 'id')::bigint;
  perform core.web_address_cf_update(pid, 'live', 'cf-2', 'route-2', null);
  perform public.web_address_choose('placement', d, true, true);
  r := public.web_address_main('placement', d::text);
  if r ->> 'host' <> pl or (r ->> 'send')::boolean then raise exception '0901: placement main wrong: %', r; end if;
  if (public.web_address_lookup(pl) ->> 'org')::uuid is distinct from d then raise exception '0901: placement look-up wrong'; end if;

  -- 9. a school needs the team's permit
  insert into public.staff (school_id, full_name, email, role) values (ss, 'QA 901 X', ex, 'office') returning id into sxs;
  update public.profile set school_id = ss, staff_id = sxs where id = x;
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2', 'email', ex, 'n', 2)::text, true);
  if (public.web_address_get('campustwin', null) ->> 'allowed')::boolean then raise exception '0901: school allowed without permit'; end if;
  if public.web_address_set('campustwin', null, 'erp.' || pl) ->> 'error' is null then raise exception '0901: school added without permit'; end if;
  perform core.web_school_permit(ss, true, 'console@example.com');
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2', 'email', ex, 'n', 3)::text, true);
  r := public.web_address_set('campustwin', null, 'erp.' || pl);
  if r ->> 'error' is not null then raise exception '0901: permitted school: %', r; end if;

  -- 10. replace and remove return the old Cloudflare ids; everything is logged
  update public.profile set school_id = sc, staff_id = sx where id = x;
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2', 'email', ex, 'n', 4)::text, true);
  r := public.web_address_set('campustwin', null, 'portal.' || substr(ct, 5));
  if r -> 'old' ->> 'cf_id' <> 'cf-1' then raise exception '0901: replace lost the old ids: %', r; end if;
  if public.web_address_main('campustwin', 'qa-901c-' || tag) is not null then raise exception '0901: new address used before live'; end if;
  r := public.web_address_remove('placement', d);
  if r -> 'old' ->> 'route_id' <> 'route-2' or exists (select 1 from core.custom_host where id = pid) then raise exception '0901: remove: %', r; end if;
  select count(*) into n from core.custom_host_log where hostname in (ct, pl);
  if n < 8 or not exists (select 1 from core.custom_host_log where hostname = ct and action = 'choice' and by_user = x) then raise exception '0901: not logged (%)', n; end if;
  raise notice '0901: ok';
end $t$;
