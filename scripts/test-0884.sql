-- Self-test for 0884 (main admin = head office owner; organisation-wide Finance routes need approval). Rolled-back dry run.
do $t$
declare c uuid := gen_random_uuid(); tu uuid := gen_random_uuid(); s1 bigint; o1 uuid; a uuid; col uuid; tr uuid; fo uuid; q bigint; r jsonb;
begin
  insert into auth.users (id, email, aud, role) values (c, 'qa-884c-' || c || '@example.com', 'authenticated', 'authenticated'),
    (tu, 'qa-884t-' || tu || '@example.com', 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 884 Campus', 'qa-884-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  a := core.account_of_org(o1);
  -- an early campus owner, no head office yet: nobody is inferred
  insert into core.organisation (name, kind, account_id) values ('QA 884 College', 'college', a) returning id into col;
  insert into core.membership (org_id, user_id, role) values (col, c, 'owner');
  if core._account_top_owner(a) is not null then raise exception '0884: campus owner inferred as main admin'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if core.account_main_admin(a) then raise exception '0884: campus owner is main admin'; end if;
  -- the head office arrives later: its owner is the main admin, the early campus owner is not
  insert into core.organisation (name, kind, account_id) values ('QA 884 Trust', 'trust', a) returning id into tr;
  insert into core.membership (org_id, user_id, role) values (tr, tu, 'owner');
  if core._account_top_owner(a) is distinct from tu then raise exception '0884: head office owner not picked'; end if;
  if core.account_main_admin(a) then raise exception '0884: campus owner still main admin'; end if;

  -- an organisation-wide Finance route is a request until the main admin approves it
  if position('_link_propose_org' in pg_get_functiondef('fin.link_route_set(uuid, text)'::regprocedure)) = 0 then
    raise exception '0884: org routes not behind approval'; end if;
  insert into core.organisation (name, kind, account_id) values ('QA 884 Books', 'trust', a) returning id into fo;
  insert into core.subscription (org_id, product_code, status) values (fo, 'finance', 'active');
  perform core._link_propose_org(a, col, fo);
  select id into q from core.link_request where source_org = col and status = 'pending';
  if q is null then raise exception '0884: org request not recorded'; end if;
  if public.campus_link_decide('hr', null, q, true) ->> 'error' is null then raise exception '0884: campus owner approved'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', tu, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  r := public.campus_link_decide('hr', null, q, true);
  if r ->> 'error' is not null then raise exception '0884: approve: %', r ->> 'error'; end if;
  if (select org_id from core.link_fin_route where account_id = a and source_ref = 'org:' || col) is distinct from fo then raise exception '0884: route not applied'; end if;
  raise notice '0884: ok';
end $t$;
