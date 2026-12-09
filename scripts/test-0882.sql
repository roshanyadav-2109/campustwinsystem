-- Self-test for 0882 (only the account's main admin decides links; product admins propose). Rolled-back dry run.
-- A trust office owned by M (the main admin) and a campus with a Desk organisation run by P (a Desk admin): P's link is
-- only a proposal and routes nothing; P cannot approve; M sees it, approves it, and can set and clear links directly;
-- P's group link for the trust office is a proposal too.
do $t$
declare
  m uuid := gen_random_uuid(); pu uuid := gen_random_uuid(); s1 bigint; o1 uuid; a uuid; tr uuid; d1 uuid; r jsonb; q bigint; g bigint;
  pm text := 'qa-882p-' || gen_random_uuid() || '@example.com';
begin
  if has_table_privilege('authenticated', 'core.link_request', 'SELECT') then raise exception '0882: requests open to clients'; end if;
  if has_function_privilege('authenticated', 'core.account_main_admin(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core._campus_link_apply(uuid, bigint, text, uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.campus_link_decide(text, uuid, bigint, boolean)', 'EXECUTE') then
    raise exception '0882: grants wrong'; end if;

  insert into auth.users (id, email, aud, role) values (m, 'qa-882m-' || m || '@example.com', 'authenticated', 'authenticated'), (pu, pm, 'authenticated', 'authenticated');
  insert into public.school (name, slug, is_sample) values ('QA 882 Campus', 'qa-882-' || substr(md5(random()::text), 1, 8), true) returning id, org_id into s1, o1;
  a := core.account_of_org(o1);
  insert into core.organisation (name, kind, account_id) values ('QA 882 Trust', 'trust', a) returning id into tr;
  insert into core.membership (org_id, user_id, role) values (tr, m, 'owner');
  d1 := desk.signup_organisation('QA 882 Desk', 'school', pm);
  perform core.account_move_org(d1, a, 'qa@example.com');

  -- P: a Desk admin, not the main admin -> proposal only
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated', 'aal', 'aal2', 'email', pm)::text, true);
  if core.account_main_admin(a) then raise exception '0882: product admin counted as main admin'; end if;
  r := public.campus_links('desk', d1);
  if r is null or (r ->> 'main_admin')::boolean then raise exception '0882: product admin view wrong: %', r; end if;
  r := public.campus_link_set('desk', d1, s1, 'desk', d1::text);
  if r ->> 'error' is not null or not coalesce((r ->> 'pending')::boolean, false) then raise exception '0882: proposal not recorded: %', r; end if;
  if core.campus_org_pref(a, 'desk', s1) is not null then raise exception '0882: proposal used for routing'; end if;
  select id into q from core.link_request where school_id = s1 and product = 'desk' and status = 'pending';
  if q is null then raise exception '0882: no pending request'; end if;
  if public.campus_link_decide('desk', d1, q, true) ->> 'error' is null then raise exception '0882: product admin approved'; end if;

  -- M: main admin (owner of the trust at the top of the account)
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not core.account_main_admin(a) then raise exception '0882: trust owner is not main admin'; end if;
  r := public.campus_links('desk', d1);
  if r is null or not (r ->> 'main_admin')::boolean or jsonb_array_length(r -> 'requests') <> 1 then raise exception '0882: main admin view wrong: %', r; end if;
  r := public.campus_link_decide('desk', d1, q, true);
  if r ->> 'error' is not null then raise exception '0882: approve: %', r ->> 'error'; end if;
  if core.campus_org_pref(a, 'desk', s1) is distinct from d1 then raise exception '0882: approved link not used'; end if;
  r := public.campus_link_set('desk', d1, s1, 'desk', '');
  if r ->> 'error' is not null or core.campus_org_pref(a, 'desk', s1) is not null then raise exception '0882: main admin could not clear'; end if;

  -- group link of the trust office (no campus): P proposes, nothing applied
  perform set_config('request.jwt.claims', json_build_object('sub', pu, 'role', 'authenticated', 'aal', 'aal2', 'email', pm)::text, true);
  r := public.group_new('desk', d1, 'QA 882 group');
  if r ->> 'error' is not null then raise exception '0882: group_new: %', r ->> 'error'; end if;
  g := (r ->> 'id')::bigint;
  if exists (select 1 from core.group_member_link where group_id = g) then raise exception '0882: product admin''s automatic group link applied'; end if;
  if not exists (select 1 from core.link_request where group_id = g and status = 'pending') then raise exception '0882: automatic group link not proposed'; end if;
  raise notice '0882: ok';
end $t$;
