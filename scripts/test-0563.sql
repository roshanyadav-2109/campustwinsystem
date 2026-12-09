-- Self-test for 0563 (settings panel, attach, switcher, console account tools). Rolled-back dry run; raises on failure.
do $$
declare
  u_own uuid := gen_random_uuid(); u_other uuid := gen_random_uuid(); u_bad uuid := gen_random_uuid();
  o_hr uuid; o_fin uuid; o_x uuid; a_hr uuid; a_fin uuid; a_x uuid; p jsonb; t text; v_new uuid; v_failed boolean := false;
begin
  insert into auth.users (id, email, aud, role) values
    (u_own, 'qa-link-owner@example.com', 'authenticated', 'authenticated'),
    (u_other, 'qa-link-other@example.com', 'authenticated', 'authenticated');
  insert into auth.users (id, email, aud, role, raw_app_meta_data) values
    (u_bad, 'qa-link-unproven@example.com', 'authenticated', 'authenticated', '{"pw_signup": "true"}');
  perform core.link_register('qa_hr_finance', 'hr', 'finance', 'QA HR to Finance');

  -- the same person signs up for HR, then separately for Finance: two accounts
  o_hr := core.signup_organisation('QA Link College', 'college', null, 'qa-link-owner@example.com');
  o_fin := fin.signup_organisation('QA Link College', 'college', null, 'qa-link-owner@example.com');
  a_hr := core.account_of_org(o_hr); a_fin := core.account_of_org(o_fin);
  if a_hr = a_fin then raise exception 'FAIL: separate sign-ups were grouped automatically'; end if;
  -- someone else's org
  o_x := desk.signup_organisation('QA Link Elsewhere', 'college', 'qa-link-other@example.com');
  a_x := core.account_of_org(o_x);

  perform set_config('request.jwt.claims', json_build_object('sub', u_own, 'role', 'authenticated', 'email', 'qa-link-owner@example.com')::text, true);
  p := public.link_panel('hr', o_hr);
  -- the panel lists every link of HR (CampusTwin, Desk, Operations ones registered since); find the QA link by its key
  if not (p ->> 'can_manage')::boolean then raise exception 'FAIL: owner cannot manage: %', p; end if;
  if ((select x from jsonb_array_elements(p -> 'links') x where x ->> 'key' = 'qa_hr_finance') ->> 'key') is distinct from 'qa_hr_finance' or ((select x from jsonb_array_elements(p -> 'links') x where x ->> 'key' = 'qa_hr_finance') ->> 'other_subscribed')::boolean then
    raise exception 'FAIL: panel links before attach: %', p -> 'links';
  end if;
  -- combo onboarding: the Finance account is offered (the person runs it); someone else's account is not
  if not exists (select 1 from jsonb_array_elements(p -> 'offers') x where (x ->> 'id')::uuid = a_fin) then raise exception 'FAIL: own account not offered'; end if;
  if exists (select 1 from jsonb_array_elements(p -> 'offers') x where (x ->> 'id')::uuid = a_x) then raise exception 'FAIL: foreign account offered'; end if;
  -- enabling before both products are in one account is refused
  t := public.link_set('hr', o_hr, 'qa_hr_finance', true);
  if t is null then raise exception 'FAIL: link switched on without Finance'; end if;
  -- attaching to a foreign account is refused; to an own account works
  if public.link_attach('hr', o_hr, a_x) is null then raise exception 'FAIL: attached to a foreign account'; end if;
  t := public.link_attach('hr', o_hr, a_fin);
  if t is not null then raise exception 'FAIL: attach refused: %', t; end if;
  if core.account_of_org(o_hr) <> a_fin then raise exception 'FAIL: not attached'; end if;
  if exists (select 1 from core.institution_account where id = a_hr) then raise exception 'FAIL: emptied account left behind'; end if;
  if not exists (select 1 from core.audit_event where action = 'account.org_attached' and org_id = o_hr) then raise exception 'FAIL: attach not audited'; end if;
  -- now the link can be switched on, from either product, and it is audited
  t := public.link_set('finance', o_fin, 'qa_hr_finance', true, '{"post": "daily"}');
  if t is not null then raise exception 'FAIL: link_set: %', t; end if;
  if not core.link_on(a_fin, 'qa_hr_finance') then raise exception 'FAIL: link not on'; end if;
  if not exists (select 1 from core.audit_event where action = 'link.switched_on' and entity_id = 'qa_hr_finance' and org_id = o_fin) then raise exception 'FAIL: link_set not audited'; end if;
  p := public.link_panel('hr', o_hr);
  if not ((select x from jsonb_array_elements(p -> 'links') x where x ->> 'key' = 'qa_hr_finance') ->> 'on')::boolean or ((select x from jsonb_array_elements(p -> 'links') x where x ->> 'key' = 'qa_hr_finance') -> 'settings' ->> 'post') <> 'daily' then raise exception 'FAIL: panel after on: %', p -> 'links'; end if;
  -- a link that does not involve the product cannot be set from it
  if public.link_set('desk', o_x, 'qa_hr_finance', true) is null then raise exception 'FAIL: set a link from an unrelated product'; end if;

  -- switcher: HR and Finance at this institution; never the other person's Desk
  p := public.link_switcher('hr', o_hr);
  if not exists (select 1 from jsonb_array_elements(p) x where x ->> 'product' = 'finance' and x ->> 'org' = o_fin::text)
     or not exists (select 1 from jsonb_array_elements(p) x where x ->> 'product' = 'hr') then raise exception 'FAIL: switcher %', p; end if;
  if exists (select 1 from jsonb_array_elements(p) x where x ->> 'product' = 'desk') then raise exception 'FAIL: switcher shows a product of another account'; end if;
  -- asking about someone else's org shows nothing of theirs
  if exists (select 1 from jsonb_array_elements(public.link_switcher('desk', o_x)) x where x ->> 'product' = 'desk') then raise exception 'FAIL: switcher leaked a foreign org'; end if;

  -- another signed-in person: not a manager here, cannot read the panel or switch links
  perform set_config('request.jwt.claims', json_build_object('sub', u_other, 'role', 'authenticated')::text, true);
  if (public.link_panel('hr', o_hr) ->> 'can_manage')::boolean then raise exception 'FAIL: stranger can manage'; end if;
  if public.link_set('finance', o_fin, 'qa_hr_finance', false) is null then raise exception 'FAIL: stranger switched a link'; end if;
  if public.link_attach('desk', o_x, a_fin) is null then raise exception 'FAIL: stranger attached to an account they do not run'; end if;
  if not core.link_on(a_fin, 'qa_hr_finance') then raise exception 'FAIL: link changed by stranger'; end if;
  -- signed out
  perform set_config('request.jwt.claims', '', true);
  if (public.link_panel('hr', o_hr) ->> 'can_manage')::boolean or public.link_switcher('hr', o_hr) <> '[]'::jsonb then raise exception 'FAIL: signed out sees something'; end if;

  -- console: detach, merge, add product (owner must belong to the account and have a proven login)
  v_new := core.account_detach_org(o_hr, 'qa@example.com');
  if core.account_of_org(o_hr) <> v_new then raise exception 'FAIL: detach'; end if;
  if core.link_on(a_fin, 'qa_hr_finance') then raise exception 'FAIL: link still on after HR left the account'; end if;
  perform core.account_merge(a_fin, v_new, 'qa@example.com');
  if core.account_of_org(o_hr) <> a_fin or exists (select 1 from core.institution_account where id = v_new) then raise exception 'FAIL: merge'; end if;
  if not core.link_on(a_fin, 'qa_hr_finance') then raise exception 'FAIL: link lost in merge'; end if;
  if not exists (select 1 from core.audit_event where action = 'account.merged' and entity_id = a_fin::text) then raise exception 'FAIL: merge not audited'; end if;
  begin perform core.account_add_product(a_fin, 'desk', 'qa-link-other@example.com', 'qa@example.com'); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: add product with an owner from another account'; end if;
  v_failed := false;
  begin perform core.account_add_product(a_fin, 'hr', 'qa-link-owner@example.com', 'qa@example.com'); exception when others then v_failed := true; end;
  if not v_failed then raise exception 'FAIL: added a product the account already has'; end if;
  v_new := core.account_add_product(a_fin, 'desk', 'qa-link-owner@example.com', 'qa@example.com');
  if core.account_of_org(v_new) <> a_fin or not core.account_subscribed(a_fin, 'desk') then raise exception 'FAIL: add product'; end if;
  if not exists (select 1 from core.membership m where m.org_id = v_new and m.user_id = u_own and m.role = 'owner')
     or not exists (select 1 from desk.billing_event b where b.org_id = v_new) then raise exception 'FAIL: desk sign-up not run'; end if;
  raise notice 'test-0563 OK';
end $$;
