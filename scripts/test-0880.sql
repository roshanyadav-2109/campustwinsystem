-- Self-test for 0880 (group links by ID; groups managed from HR / Desk / Operations). Rolled-back dry run; raises on failure.
-- Builds its own account with HR and Desk organisations only (no Finance): an HR admin creates a group, adds two campuses,
-- links Desk by hand; checks that a same-name Desk organisation is never used until saved, that the suggestion is offered,
-- that strangers and other accounts are refused, and that removing a campus takes its links.
do $t$
declare a uuid; a2 uuid; ho uuid; c1 uuid; c2 uuid; d1 uuid; d2 uuid; foreign_org uuid; u uuid := gen_random_uuid(); v uuid := gen_random_uuid();
        g bigint; r jsonb; n int; x record; qa bigint;
begin
  -- grants
  if has_table_privilege('authenticated', 'core.group_member_link', 'SELECT') then raise exception '0880: link table open to clients'; end if;
  if has_function_privilege('authenticated', 'core._group_admin_org(text, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core._group_heads(bigint, text, uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'core.group_product_orgs(bigint, text)', 'EXECUTE') then
    raise exception '0880: internal functions open to clients'; end if;
  if not has_function_privilege('authenticated', 'public.group_settings(text, uuid, bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'public.group_settings(text, uuid, bigint)', 'EXECUTE')
     or has_function_privilege('anon', 'public.group_link_set(text, uuid, bigint, uuid, text, text)', 'EXECUTE') then
    raise exception '0880: screen function grants wrong'; end if;

  -- the live QA group (when present): nothing is matched by name. 0881 moved campus members onto the saved campus list
  -- (core.campus_link, confirmed, by ID), so every organisation / campus it resolves must come from a saved link
  select eg.id into qa from fin.entity_group eg join core.organisation o on o.id = eg.org_id where o.name = 'Vidyanidhi Education Group (QA)' limit 1;
  if qa is not null then
    if exists (select 1 from core.group_product_orgs(qa, 'hr') y where y.org_id is not null
                 and not exists (select 1 from core.campus_link l where l.school_id = core._member_campus(y.member_org) and l.product = 'hr' and l.target_org = y.org_id and l.confirmed)
                 and not exists (select 1 from core.group_member_link l where l.group_id = qa and l.member_org_id = y.member_org and l.product = 'hr' and l.target_org = y.org_id))
       or exists (select 1 from core.group_product_orgs(qa, 'ops') y where y.school_id is not null
                 and y.school_id is distinct from core._member_campus(y.member_org)
                 and not exists (select 1 from core.group_member_link l where l.group_id = qa and l.member_org_id = y.member_org and l.product = 'ops' and l.target_school = y.school_id)) then
      raise exception '0880: QA group still matched by name'; end if;
  end if;

  -- an account with HR and Desk only
  insert into core.institution_account (name) values ('QZ 0880 group') returning id into a;
  insert into core.institution_account (name) values ('QZ 0880 other') returning id into a2;
  insert into core.organisation (name, kind, account_id) values ('QZ Trust Office', 'trust', a) returning id into ho;
  insert into core.organisation (name, kind, account_id) values ('QZ Campus One', 'school', a) returning id into c1;
  insert into core.organisation (name, kind, account_id) values ('QZ Campus Two', 'school', a) returning id into c2;
  insert into core.organisation (name, kind, account_id) values (' qz campus one', 'school', a) returning id into d1;
  insert into core.organisation (name, kind, account_id) values ('QZ Campus Two', 'school', a) returning id into d2;
  insert into core.organisation (name, kind, account_id) values ('QZ Campus Two', 'school', a2) returning id into foreign_org;
  insert into core.subscription (org_id, product_code, status) values
    (ho, 'hr', 'active'), (c1, 'hr', 'active'), (c2, 'hr', 'active'), (d1, 'desk', 'active'), (d2, 'desk', 'active'), (foreign_org, 'desk', 'active');
  insert into auth.users (id, email, aud, role) values
    (u, 'qa-grp880-' || u || '@example.com', 'authenticated', 'authenticated'),
    (v, 'qa-grp880-' || v || '@example.com', 'authenticated', 'authenticated');
  insert into core.membership (org_id, user_id, role) values (ho, u, 'owner'), (c1, v, 'owner');

  -- a stranger gets nothing
  perform set_config('request.jwt.claims', '{}', true);
  if public.group_settings('hr', ho) is not null then raise exception '0880: stranger sees group settings'; end if;
  if public.group_new('hr', ho, 'QZ group') ->> 'error' is null then raise exception '0880: stranger created a group'; end if;

  -- the head office's HR admin creates the group and adds both campuses
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  r := public.group_new('hr', ho, 'QZ group');
  if r ->> 'error' is not null then raise exception '0880: group_new: %', r ->> 'error'; end if;
  g := (r ->> 'id')::bigint;
  if not exists (select 1 from core.group_member_link l where l.group_id = g and l.member_org_id = ho and l.product = 'hr' and l.target_org = ho) then
    raise exception '0880: head office HR link not saved'; end if;
  r := public.group_member_add('hr', ho, g, c1, 'One');
  if r ->> 'error' is not null then raise exception '0880: add c1: %', r ->> 'error'; end if;
  r := public.group_member_add('hr', ho, g, c2, null);
  if r ->> 'error' is not null then raise exception '0880: add c2: %', r ->> 'error'; end if;
  if public.group_member_add('hr', ho, g, foreign_org, null) ->> 'error' is null then raise exception '0880: added another account''s organisation'; end if;

  select count(*) into n from core.group_product_orgs(g, 'hr') y where y.org_id is not null;
  if n <> 3 then raise exception '0880: expected 3 HR rows linked, got %', n; end if;
  -- Desk has same-name organisations but nothing is saved: not linked
  if exists (select 1 from core.group_product_orgs(g, 'desk') y where y.org_id is not null) then raise exception '0880: Desk matched by name'; end if;

  -- the settings screen suggests the same-name Desk organisation, unsaved
  r := public.group_settings('hr', ho, g);
  if jsonb_typeof(r -> 'group') is distinct from 'object' then raise exception '0880: settings show no group'; end if;
  select e into x from jsonb_array_elements(r -> 'group' -> 'members') e where (e ->> 'org')::uuid = c1;
  -- since 0881 no name suggestions at all
  if (x.e -> 'links' -> 'desk' ->> 'suggest') is not null or (x.e -> 'links' -> 'desk' ->> 'saved') is not null then
    raise exception '0880: Desk suggestion wrong: %', x.e; end if;
  if jsonb_array_length(r -> 'group' -> 'choices' -> 'desk') <> 2 then raise exception '0880: Desk choices should be the account''s two'; end if;

  -- saving links
  r := public.group_link_set('hr', ho, g, c1, 'desk', d1::text);
  if r ->> 'error' is not null then raise exception '0880: link c1: %', r ->> 'error'; end if;
  -- since 0885 one central organisation may serve several members
  if public.group_link_set('hr', ho, g, c2, 'desk', d1::text) ->> 'error' is not null then raise exception '0880: central Desk refused'; end if;
  perform public.group_link_set('hr', ho, g, c2, 'desk', '');
  if public.group_link_set('hr', ho, g, c2, 'desk', foreign_org::text) ->> 'error' is null then raise exception '0880: linked another account''s organisation'; end if;
  if (select y.org_id from core.group_product_orgs(g, 'desk') y where y.member_org = c1) is distinct from d1 then raise exception '0880: saved Desk link not used'; end if;
  if (select y.org_id from core.group_product_orgs(g, 'desk') y where y.member_org = c2) is not null then raise exception '0880: unsaved campus linked'; end if;

  -- group roles
  r := public.group_role_set('hr', ho, g, 'qa-grp880-' || v || '@example.com', 'viewer');
  if r ->> 'error' is not null then raise exception '0880: role_set: %', r ->> 'error'; end if;
  if public.group_role_remove('hr', ho, g, u) ->> 'error' is null then raise exception '0880: removed the last group head'; end if;

  -- a campus admin (not head office) cannot manage
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if public.group_link_set('hr', c1, g, c2, 'desk', d2::text) ->> 'error' is null then raise exception '0880: campus admin changed the group'; end if;
  if jsonb_typeof(public.group_settings('hr', c1) -> 'group') = 'object' then raise exception '0880: campus admin sees group detail'; end if;

  -- removing a campus takes its links
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  r := public.group_member_remove('hr', ho, g, c1);
  if r ->> 'error' is not null then raise exception '0880: remove c1: %', r ->> 'error'; end if;
  if exists (select 1 from core.group_member_link l where l.group_id = g and l.member_org_id = c1) then raise exception '0880: links stayed after removal'; end if;

  raise notice '0880: ok';
end $t$;
