-- Self-test for 0881 (campus links by ID, no name matching). Rolled-back dry run; raises on failure.
-- Two campuses in one account with a Desk organisation each, named after them: nothing routes by name; a suggestion is
-- shown but not used; the admin saves links on the Campus links screen; one organisation cannot serve two campuses;
-- the switcher hides another campus's Desk only once it is linked to that campus; strangers get nothing.
do $t$
declare
  u uuid := gen_random_uuid(); s1 bigint; s2 bigint; a1 uuid; a2 uuid; o1 uuid; o2 uuid; d1 uuid; d2 uuid; f uuid; r jsonb; p jsonb; x jsonb; n int;
begin
  -- grants and no name matching left in the routing functions
  if has_table_privilege('authenticated', 'core.campus_link', 'SELECT') then raise exception '0881: campus_link open to clients'; end if;
  if not has_function_privilege('authenticated', 'public.campus_links(text, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.campus_link_set(text, uuid, bigint, text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core.org_campus(uuid, uuid)', 'EXECUTE') then raise exception '0881: grants wrong'; end if;
  if to_regprocedure('core.link_switch_keep(uuid, text, uuid, text, text)') is not null then raise exception '0881: old name-based switch filter still there'; end if;
  select count(*) into n from pg_proc where oid in ('core.campus_org_pref(uuid, text, bigint)'::regprocedure, 'core.org_campus(uuid, uuid)'::regprocedure,
      'core.link_switch_keep_org(uuid, text, uuid, text, text)'::regprocedure, 'core.group_product_orgs(bigint, text)'::regprocedure,
      'public.group_settings(text, uuid, bigint)'::regprocedure, 'public.link_switcher(text, uuid)'::regprocedure, 'core.desk_req_ctx(text, uuid)'::regprocedure)
    and prosrc ~* 'btrim\(\s*[a-z0-9_]*\.?name\)';
  if n > 0 then raise exception '0881: % routing functions still compare names', n; end if;

  insert into auth.users (id, email, aud, role) values (u, 'qa-campus-881-' || u || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA Links One', 'qa-links-881-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  insert into public.school (name, slug, is_sample) values ('QA Links Two', 'qa-links-881-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s2, o2;
  a1 := core.account_of_org(o1); a2 := core.account_of_org(o2);
  perform core.account_merge(a1, a2, 'qa@example.com');
  d1 := desk.signup_organisation('QA Links One', 'school', 'qa-campus-881-' || u || '@example.com');
  d2 := desk.signup_organisation('QA Links Two', 'school', 'qa-campus-881-' || u || '@example.com');
  perform core.account_move_org(d1, a1, 'qa@example.com');
  perform core.account_move_org(d2, a1, 'qa@example.com');
  f := desk.signup_organisation('QA Links Elsewhere', 'school', 'qa-campus-881-' || u || '@example.com');   -- stays in its own account
  -- since 0882/0884 only the account's main admin applies links: make u the main admin of the merged account
  update core.institution_account set main_admin_user_id = u where id = a1;

  -- same names, nothing saved: no route, no campus
  if core.campus_org_pref(a1, 'desk', s1) is not null or core.org_campus(a1, d1) is not null then raise exception '0881: matched by name'; end if;
  -- a suggestion is not used
  insert into core.campus_link (account_id, school_id, product, target_org, confirmed) values (a1, s1, 'desk', d1, false);
  if core.campus_org_pref(a1, 'desk', s1) is not null then raise exception '0881: unconfirmed suggestion used'; end if;

  -- a stranger gets nothing
  perform set_config('request.jwt.claims', '{}', true);
  if public.campus_links('desk', d1) is not null then raise exception '0881: stranger sees campus links'; end if;
  if public.campus_link_set('desk', d1, s1, 'desk', d1::text) ->> 'error' is null then raise exception '0881: stranger saved a link'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2',
    'email', 'qa-campus-881-' || u || '@example.com')::text, true);
  r := public.campus_links('desk', d1);
  if r is null then raise exception '0881: admin refused'; end if;
  select c into x from jsonb_array_elements(r -> 'campuses') c where (c ->> 'id')::bigint = s1;
  if (x -> 'links' -> 'desk' ->> 'suggest')::uuid is distinct from d1 or (x -> 'links' -> 'desk' ->> 'saved') is not null then
    raise exception '0881: suggestion not shown as unsaved: %', x; end if;
  if jsonb_array_length(r -> 'choices' -> 'desk') <> 2 then raise exception '0881: Desk choices should be the account''s two'; end if;

  -- switcher before linking campus two: nothing hidden by name
  p := public.link_switcher('desk', d1);
  r := public.campus_link_set('desk', d1, s1, 'desk', d1::text);
  if r ->> 'error' is not null then raise exception '0881: save: %', r ->> 'error'; end if;
  if core.campus_org_pref(a1, 'desk', s1) is distinct from d1 or core.org_campus(a1, d1) is distinct from s1 then raise exception '0881: saved link not used'; end if;
  p := public.link_switcher('desk', d1);
  if not exists (select 1 from jsonb_array_elements(p) y where y ->> 'org' = d2::text) then raise exception '0881: unlinked Desk hidden by name'; end if;
  -- since 0885 one central organisation may serve several campuses
  if public.campus_link_set('desk', d1, s2, 'desk', d1::text) ->> 'error' is not null then raise exception '0881: central organisation refused'; end if;
  if public.campus_link_set('desk', d1, s2, 'desk', f::text) ->> 'error' is null then raise exception '0881: linked another account''s organisation'; end if;
  r := public.campus_link_set('desk', d1, s2, 'desk', d2::text);
  if r ->> 'error' is not null then raise exception '0881: save two: %', r ->> 'error'; end if;
  p := public.link_switcher('desk', d1);
  if exists (select 1 from jsonb_array_elements(p) y where y ->> 'org' = d2::text) then raise exception '0881: other campus''s Desk still offered'; end if;
  if not exists (select 1 from jsonb_array_elements(p) y where y ->> 'org' = d1::text) then raise exception '0881: own Desk lost'; end if;
  -- clearing
  r := public.campus_link_set('desk', d1, s2, 'desk', '');
  if r ->> 'error' is not null or core.campus_org_pref(a1, 'desk', s2) is not null then raise exception '0881: clear failed'; end if;

  raise notice '0881: ok';
end $t$;
