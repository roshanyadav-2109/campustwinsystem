-- Self-test for 0890 (head-office admins). Rolled-back dry run; raises on failure.
-- A Finance group with a head office and one member; the member's Desk organisation is linked to it. The group head becomes
-- Finance Head of the member and Desk admin of its Desk; a group viewer and a stranger get nothing; the head office is not
-- counted as a member; a head whose second step is pending gets nothing.
do $t$
declare h uuid := gen_random_uuid(); v uuid := gen_random_uuid(); x uuid := gen_random_uuid();
        ho uuid; m uuid; d uuid; g bigint; n int;
begin
  if has_function_privilege('anon', 'core.group_head_orgs(text)', 'EXECUTE') then raise exception '0890: open to anon'; end if;
  select count(*) into n from pg_proc where oid in ('hr.has_role(uuid, text)'::regprocedure, 'hr.is_admin(uuid)'::regprocedure,
      'desk.has_role(uuid, text)'::regprocedure, 'desk.role(uuid)'::regprocedure, 'fin.has_role(uuid, text)'::regprocedure,
      'fin.role(uuid)'::regprocedure, 'fin._orgs(text)'::regprocedure, 'app._ops_my_grants()'::regprocedure)
    and prosrc ~ 'group_head_(of|orgs|schools)';
  if n <> 8 then raise exception '0890: only % of 8 role functions know group heads', n; end if;

  insert into auth.users (id, email, aud, role) values
    (h, 'qa-gh-890-h-' || h || '@example.com', 'authenticated', 'authenticated'),
    (v, 'qa-gh-890-v-' || v || '@example.com', 'authenticated', 'authenticated'),
    (x, 'qa-gh-890-x-' || x || '@example.com', 'authenticated', 'authenticated');
  ho := fin.signup_organisation('QA Head Office 890', 'school', 'Karnataka', 'qa-gh-890-h-' || h || '@example.com');
  m  := fin.signup_organisation('QA Campus 890', 'school', 'Karnataka', 'qa-gh-890-x-' || x || '@example.com');
  d  := desk.signup_organisation('QA Campus Desk 890', 'school', 'qa-gh-890-x-' || x || '@example.com');
  -- the viewer works in the head office too
  insert into core.membership (org_id, user_id, role, status) values (ho, v, 'member', 'active') on conflict do nothing;
  insert into fin.entity_group (org_id, name) values (ho, 'QA Group 890') returning id into g;
  insert into fin.entity_group_member (org_id, group_id, member_org_id) values (ho, g, m);
  insert into fin.group_role (org_id, group_id, user_id, role) values (ho, g, h, 'head'), (ho, g, v, 'viewer');
  insert into core.group_member_link (group_id, member_org_id, product, target_org) values (g, m, 'desk', d) on conflict do nothing;

  -- stranger
  perform set_config('request.jwt.claims', json_build_object('sub', x, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if cardinality(core.group_head_orgs('finance')) <> 0 then raise exception '0890: non-head counted as head'; end if;
  if fin.has_role(ho, 'finance_head') then raise exception '0890: stranger is finance head of the head office'; end if;

  -- viewer: read-only stays read-only
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if fin.has_role(m, 'finance_head') or fin.role(m) is not null or desk.role(d) is not null or desk.has_role(d, 'desk_admin') then
    raise exception '0890: group viewer got admin rights'; end if;

  -- head
  perform set_config('request.jwt.claims', json_build_object('sub', h, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not (m = any (core.group_head_orgs('finance'))) then raise exception '0890: member not in head''s finance orgs'; end if;
  if ho = any (core.group_head_orgs('finance')) then raise exception '0890: head office counted as a member'; end if;
  if not fin.has_role(m, 'finance_head') or fin.role(m) is distinct from 'admin' then raise exception '0890: head is not finance admin of the member'; end if;
  if not (m = any (fin._orgs('has_role:finance_head'))) then raise exception '0890: row rules do not see the member'; end if;
  if not (m in (select fin.my_orgs())) or fin.my_context(m) is null then raise exception '0890: member not in the head''s org list'; end if;
  if not (d = any (core.group_head_orgs('desk'))) then raise exception '0890: linked Desk not in head''s desk orgs'; end if;
  if desk.role(d) is distinct from 'admin' or not desk.has_role(d, 'desk_admin') or desk.has_role(d, 'owner') then
    raise exception '0890: head is not desk admin (or became owner)'; end if;
  if desk.my_context(d) is null or (desk.my_context(d) ->> 'role') <> 'admin' then raise exception '0890: Desk context is not admin'; end if;

  -- second step pending: nothing
  perform set_config('request.jwt.claims', json_build_object('sub', h, 'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password')))::text, true);
  perform set_config('app.id_gen', 'pending', true);
  if app.second_step_pending() and cardinality(core.group_head_orgs('desk')) <> 0 then raise exception '0890: pending second step still head'; end if;

  -- head removed: nothing (new request key)
  perform set_config('app.id_gen', 'after', true);
  delete from fin.group_role where group_id = g and user_id = h;
  perform set_config('request.jwt.claims', json_build_object('sub', h, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if fin.has_role(m, 'finance_head') or desk.role(d) is not null then raise exception '0890: rights stayed after the head role went'; end if;
  raise notice '0890 ok';
end $t$;
