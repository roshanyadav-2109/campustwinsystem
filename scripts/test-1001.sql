-- Self-test for 1001 (console team and roles). Rolled back; raises on failure.
--  A. closed to clients; the matrix; existing owners / officers are members (nobody lost access); rows added the old way become members;
--  B. invites: who may invite whom, allowed domains, accept only with that email, expiry, accept makes the member (+ officer, assignments);
--  C. permissions in the database: institutions, tickets, sales (own leads, per-person discount limit, Owner-only card / approvals);
--  D. changes: roles, last Owner kept, Admin cannot touch Owners;
--  E. leaver: hand-over required, leads + institutions move, access ends, platform_owner / officer follow; activity log.
do $t$
declare
  eo text := 'qa-1001-owner@example.com'; ea text := 'qa-1001-admin@example.com'; es text := 'qa-1001-sales@example.com';
  ec text := 'qa-1001-csm@example.com'; eb text := 'qa-1001-bill@example.com'; ep text := 'qa-1001-supp@example.com';
  er text := 'qa-1001-ro@example.com'; en text := 'qa-1001-onb@example.com'; ex text := 'qa-1001-x@example.com';
  r jsonb; v_id bigint; v_inv bigint; mo bigint; ma bigint; ms bigint; mc bigint; mn bigint; v_school bigint; v_school2 bigint; l1 bigint; l2 bigint; n int;
  card jsonb; q jsonb; v_officer bigint;
begin
  -- A
  if has_table_privilege('authenticated', 'console.member', 'select') or has_table_privilege('anon', 'console.activity', 'select') then raise exception '1001 A1 console tables open'; end if;
  if has_function_privilege('authenticated', 'core.console_team(text)', 'execute') or has_function_privilege('anon', 'core.console_whoami(text)', 'execute')
     or has_function_privilege('authenticated', 'core.console_member_remove(text,bigint,bigint,text)', 'execute') then raise exception '1001 A2 console functions open'; end if;
  if (select count(*) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'console' and c.relkind = 'r' and not c.relrowsecurity) > 0 then raise exception '1001 A3 table without row security'; end if;
  if (select count(*) from console.role) <> 8 then raise exception '1001 A4 eight roles'; end if;
  if exists (select 1 from public.platform_owner p where not exists (select 1 from console.member m join console.member_role x on x.member_id = m.id and x.role = 'owner'
              where m.email = lower(btrim(p.email)) and m.status = 'active')) then raise exception '1001 A5 an existing owner is not an active Owner member'; end if;
  if exists (select 1 from public.support_officer o where o.active and o.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and not exists (select 1 from console.member m where m.email = o.email and m.status = 'active')) then
    raise exception '1001 A6 an active support officer is not an active member'; end if;
  -- the old way still works: a platform_owner row is an Owner, a support_officer row a CSM
  insert into public.platform_owner (email) values (eo);
  if not console._has(eo, 'team.owners') or not console._has(eo, 'sales.approve') then raise exception '1001 A7 owner row not an Owner'; end if;
  select id into mo from console.member where email = eo;
  insert into public.support_officer (email, full_name) values (ec, 'QA CSM');
  if not console._has(ec, 'inst.assigned') or console._has(ec, 'inst.all') or core.console_whoami(ec)->>'officer_id' is null then raise exception '1001 A8 officer row not a CSM'; end if;
  select id into mc from console.member where email = ec;
  if core.console_whoami(ex) is not null or core.console_email_kind(ex) is not null then raise exception '1001 A9 stranger is a member'; end if;
  -- the matrix
  if console._has(eo, 'nothing') then raise exception '1001 A10'; end if;
  if not exists (select 1 from console.role_perm where role = 'admin' and perm = 'team.manage') or exists (select 1 from console.role_perm where role = 'admin' and perm in ('team.owners', 'sales.card', 'sales.approve', 'settings'))
     or exists (select 1 from console.role_perm where role = 'billing' and perm like 'inst.%') or exists (select 1 from console.role_perm where role = 'readonly' and (perm like 'sales.%' or perm like 'tickets.%' or perm in ('inst.all', 'inst.assigned', 'accounts')))
     or exists (select 1 from console.role_perm where role = 'support' and perm in ('inst.all', 'inst.assigned'))
     or not exists (select 1 from console.role_perm where role = 'support' and perm = 'tickets.all') then raise exception '1001 A11 matrix wrong'; end if;

  -- B invites
  r := core.console_invite(eo, jsonb_build_object('email', ea, 'name', 'QA Admin', 'roles', jsonb_build_array('admin')));
  if not (r ? 'ok') then raise exception '1001 B1 owner invites admin: %', r; end if;
  if core.console_email_kind(ea) <> 'invite' then raise exception '1001 B2 invited email may not sign in'; end if;
  v_inv := (r->>'id')::bigint;
  if (core.console_invite_accept(ex, v_inv)) ? 'ok' then raise exception '1001 B3 another email accepted'; end if;
  r := core.console_invite_accept(ea, v_inv);
  if not (r ? 'ok') or not console._has(ea, 'team.manage') then raise exception '1001 B4 accept: %', r; end if;
  ma := (r->>'member_id')::bigint;
  if (core.console_invite_accept(ea, v_inv)) ? 'ok' then raise exception '1001 B5 invite used twice'; end if;
  if (core.console_invite(ea, jsonb_build_object('email', ex, 'name', 'X', 'roles', jsonb_build_array('owner')))) ? 'ok' then raise exception '1001 B6 admin invited an owner'; end if;
  if (core.console_invite(ec, jsonb_build_object('email', ex, 'name', 'X', 'roles', jsonb_build_array('sales')))) ? 'ok' then raise exception '1001 B7 csm invited'; end if;
  if (core.console_invite(ea, jsonb_build_object('email', ex, 'name', 'X', 'roles', jsonb_build_array('nonsense')))) ? 'ok' then raise exception '1001 B8 unknown role'; end if;
  -- allowed domains: only an owner sets them; another domain is then refused
  if (core.console_settings_set(ea, array['example.com'])) ? 'ok' then raise exception '1001 B9 admin set domains'; end if;
  if (core.console_settings_set(eo, array['not a domain'])) ? 'ok' then raise exception '1001 B10 bad domain'; end if;
  if not ((core.console_settings_set(eo, array['example.org'])) ? 'ok') then raise exception '1001 B11 owner sets domains'; end if;
  if (core.console_invite(ea, jsonb_build_object('email', es, 'name', 'QA Sales', 'roles', jsonb_build_array('sales')))) ? 'ok' then raise exception '1001 B12 wrong domain invited'; end if;
  perform core.console_settings_set(eo, array['example.org', 'example.com']);
  r := core.console_invite(ea, jsonb_build_object('email', es, 'name', 'QA Sales', 'roles', jsonb_build_array('sales'), 'discount_limit', 5));
  if not (r ? 'ok') or r->>'warning' is not null then raise exception '1001 B13 invite with domains: %', r; end if;
  -- a new invite replaces the old one; an expired one cannot be accepted
  r := core.console_invite(ea, jsonb_build_object('email', es, 'name', 'QA Sales', 'roles', jsonb_build_array('sales'), 'discount_limit', 5));
  if (select count(*) from console.invite where email = es and status = 'pending') <> 1 then raise exception '1001 B14 two open invites'; end if;
  update console.invite set expires_at = now() - interval '1 minute' where id = (r->>'id')::bigint;
  if (core.console_invite_accept(es, (r->>'id')::bigint)) ? 'ok' then raise exception '1001 B15 expired accepted'; end if;
  update console.invite set expires_at = now() + interval '1 day' where id = (r->>'id')::bigint;
  r := core.console_invite_accept(es, (r->>'id')::bigint);
  ms := (r->>'member_id')::bigint;
  if (core.console_whoami(es)->>'officer_id') is null or (core.console_whoami(es)->>'discount_limit')::numeric <> 5 then raise exception '1001 B16 sales member: %', core.console_whoami(es); end if;
  -- an onboarding person with an assigned institution
  select id into v_school from public.school order by id limit 1;
  select id into v_school2 from public.school where id <> v_school order by id limit 1;
  r := core.console_invite(eo, jsonb_build_object('email', en, 'name', 'QA Onboarding', 'roles', jsonb_build_array('onboarding'),
         'assign', case when v_school is null then '[]'::jsonb else jsonb_build_array('s:' || v_school) end));
  if (core.console_invite(eo, jsonb_build_object('email', eb, 'name', 'QA Billing', 'roles', jsonb_build_array('billing'), 'assign', jsonb_build_array('s:1')))) ? 'ok' then
    raise exception '1001 B17 billing given institutions'; end if;
  r := core.console_invite_accept(en, (r->>'id')::bigint); mn := (r->>'member_id')::bigint;
  perform core.console_invite_accept(eb, (core.console_invite(eo, jsonb_build_object('email', eb, 'name', 'QA Billing', 'roles', jsonb_build_array('billing')))->>'id')::bigint);
  perform core.console_invite_accept(ep, (core.console_invite(eo, jsonb_build_object('email', ep, 'name', 'QA Support', 'roles', jsonb_build_array('support')))->>'id')::bigint);
  perform core.console_invite_accept(er, (core.console_invite(eo, jsonb_build_object('email', er, 'name', 'QA Read', 'roles', jsonb_build_array('readonly')))->>'id')::bigint);
  if core.console_email_kind(er) <> 'member' then raise exception '1001 B18 readonly not a member'; end if;

  -- C institutions
  if v_school is not null then
    if not core.csm_can_see(ea, v_school) or not core.csm_can_see(en, v_school) then raise exception '1001 C1 admin / onboarding cannot see'; end if;
    if core.csm_can_see(eb, v_school) or core.csm_can_see(ep, v_school) or core.csm_can_see(er, v_school) or core.csm_can_see(es, v_school) then raise exception '1001 C2 billing/support/readonly/sales see institution data'; end if;
    if v_school2 is not null and core.csm_can_see(en, v_school2) and not exists (select 1 from public.school a, public.school b where a.id = v_school and b.id = v_school2 and a.university_id = b.university_id) then
      raise exception '1001 C3 onboarding sees an unassigned school'; end if;
  end if;
  -- tickets
  select count(*) into n from core.institution_account;
  if (select count(*) from core._csm_ticket_accounts(ep)) <> n or (select count(*) from core._csm_ticket_accounts(ea)) <> n then raise exception '1001 C4 support/admin do not reach every ticket'; end if;
  if (select count(*) from core._csm_ticket_accounts(er)) <> 0 or (select count(*) from core._csm_ticket_accounts(eb)) <> 0 or (select count(*) from core._csm_ticket_accounts(es)) <> 0 then
    raise exception '1001 C5 readonly/billing/sales reach tickets'; end if;
  if v_school is not null and (select count(*) from core._csm_ticket_accounts(en)) < 1 then raise exception '1001 C6 onboarding has no ticket account'; end if;
  -- sales
  if not (core.sales_lead_list(eb) ? 'error') or not (core.sales_lead_list(er) ? 'error') or not (core.sales_lead_list(en) ? 'error') then raise exception '1001 C7 non-sales roles see leads'; end if;
  r := core.sales_lead_create(es, '{"institution":"QA 1001 College","type":"college","avg_fee":"100000"}'::jsonb); l1 := (r->>'id')::bigint;
  r := core.sales_lead_create(ec, '{"institution":"QA 1001 Other","type":"college","avg_fee":"100000"}'::jsonb); l2 := (r->>'id')::bigint;
  if l1 is null or l2 is null then raise exception '1001 C8 leads not made: %', r; end if;
  if core.sales_lead_get(es, l2) ? 'ok' or not (core.sales_lead_get(ea, l2) ? 'ok') then raise exception '1001 C9 own leads only / admin all'; end if;
  perform core.sales_fee_confirm(es, l1, null, 100000);
  card := (sales._current_card()).config;
  q := core.sales_quote_save(es, l1, '{"years":1,"payment_plan":"yearly","campuses":[{"name":"M","students":500}],"include_setup":false,"discount_pct":8,"discount_reason":"QA test"}'::jsonb, current_date + 10);
  if q->>'status' <> 'awaiting_approval' or (q->>'limit')::numeric <> 5 then raise exception '1001 C10 personal limit not used: %', q; end if;
  perform core.console_member_save(ea, ms, jsonb_build_object('name', 'QA Sales', 'roles', jsonb_build_array('sales'), 'discount_limit', null));
  q := core.sales_quote_save(es, l1, '{"years":1,"payment_plan":"yearly","campuses":[{"name":"M","students":500}],"include_setup":false,"discount_pct":8,"discount_reason":"QA test"}'::jsonb, current_date + 10);
  if (q->>'limit')::numeric <> (card#>>'{discount_limit,csm}')::numeric then raise exception '1001 C11 card default limit not used: %', q; end if;
  if (core.sales_card_create(ea, card, current_date + 5, 'x')) ? 'ok' or not (core.sales_approval_list(ea) ? 'error') then raise exception '1001 C12 admin changed the card / sees approvals'; end if;
  if not (core.sales_audit_list(ea) ? 'ok') or (core.sales_audit_list(es) ? 'ok') then raise exception '1001 C13 audit list access'; end if;
  if not exists (select 1 from jsonb_array_elements(core.sales_officers(ea)->'officers') o where o->>'name' = 'QA Sales')
     or exists (select 1 from jsonb_array_elements(core.sales_officers(ea)->'officers') o where o->>'name' = 'QA Onboarding') then raise exception '1001 C14 officers list'; end if;
  if (core.sales_lead_assign(ea, l2, (select officer_id from console.member where id = mn))) ? 'ok' then raise exception '1001 C15 lead assigned to onboarding'; end if;

  -- D changes
  if (core.console_member_save(ea, mo, jsonb_build_object('name', 'QA Owner', 'roles', jsonb_build_array('admin')))) ? 'ok' then raise exception '1001 D1 admin changed an owner'; end if;
  if (core.console_member_save(ea, ms, jsonb_build_object('name', 'QA Sales', 'roles', jsonb_build_array('owner')))) ? 'ok' then raise exception '1001 D2 admin made an owner'; end if;
  if (core.console_member_save(ea, ms, jsonb_build_object('name', 'QA Sales', 'roles', jsonb_build_array('billing')))) ? 'ok' then raise exception '1001 D3 roles dropped while holding leads'; end if;
  r := core.console_member_save(ea, ms, jsonb_build_object('name', 'QA Sales', 'roles', jsonb_build_array('sales', 'billing'), 'discount_limit', 3));
  if not (r ? 'ok') or not console._has(es, 'billing.manage') then raise exception '1001 D4 two roles: %', r; end if;
  -- the last Owner stays: with every other Owner set aside, the QA owner can neither lose the role nor be removed
  update console.member set status = 'removed' where id <> mo and status = 'active' and id in (select member_id from console.member_role where role = 'owner');
  if (core.console_member_save(eo, mo, jsonb_build_object('name', 'QA Owner', 'roles', jsonb_build_array('admin')))) ? 'ok' then raise exception '1001 D5 last owner lost the role'; end if;
  if (core.console_member_remove(eo, mo, null, 'leaving')) ? 'ok' then raise exception '1001 D6 removed self / last owner'; end if;
  perform core.console_invite_accept(ex, (core.console_invite(eo, jsonb_build_object('email', ex, 'name', 'QA Owner 2', 'roles', jsonb_build_array('owner')))->>'id')::bigint);
  if (core.console_member_remove(ea, mo, null, 'leaving')) ? 'ok' then raise exception '1001 D7 admin removed an owner'; end if;
  r := core.console_member_remove(ex, mo, null, 'leaving');
  if not (r ? 'ok') or exists (select 1 from public.platform_owner where email = eo) or console._has(eo, 'dashboard') then raise exception '1001 D8 owner removal: %', r; end if;

  -- E leaver with leads and institutions
  if v_school is not null then perform core.console_member_assign(ea, mc, 's:' || v_school, true); end if;
  if (core.console_member_remove(ea, mc, null, 'left')) ? 'ok' then raise exception '1001 E1 removed without a hand-over'; end if;
  if (core.console_member_remove(ea, mc, mn, 'left')) ? 'ok' then raise exception '1001 E2 leads handed to onboarding'; end if;
  r := core.console_invite(ea, jsonb_build_object('email', 'qa-1001-csm2@example.com', 'name', 'QA CSM 2', 'roles', jsonb_build_array('csm')));
  v_id := (core.console_invite_accept('qa-1001-csm2@example.com', (r->>'id')::bigint)->>'member_id')::bigint;
  select officer_id into v_officer from console.member where id = mc;
  r := core.console_member_remove(ea, mc, v_id, 'left the company');
  if not (r ? 'ok') or (r->>'leads')::int < 1 then raise exception '1001 E3 removal: %', r; end if;
  if exists (select 1 from sales.lead where owner_officer_id = v_officer) or exists (select 1 from public.support_assignment where officer_id = v_officer) then raise exception '1001 E4 things left behind'; end if;
  if not core.sales_lead_get('qa-1001-csm2@example.com', l2) ? 'ok' then raise exception '1001 E5 new CSM cannot open the lead'; end if;
  if v_school is not null and not core.csm_can_see('qa-1001-csm2@example.com', v_school) then raise exception '1001 E6 new CSM not assigned'; end if;
  if (select active from public.support_officer where id = v_officer) or core.console_whoami(ec) is not null or core.csm_can_see(ec, coalesce(v_school, 0)) or core.sales_lead_list(ec) ? 'ok' then
    raise exception '1001 E7 leaver kept access'; end if;
  if (select status from console.member where id = mc) <> 'removed' or (select handed_to from console.member where id = mc) <> v_id then raise exception '1001 E8 leaver record'; end if;
  -- invited again later: active again
  perform core.console_invite_accept(ec, (core.console_invite(ea, jsonb_build_object('email', ec, 'name', 'QA CSM', 'roles', jsonb_build_array('support')))->>'id')::bigint);
  if not console._has(ec, 'tickets.all') or console._has(ec, 'inst.assigned') then raise exception '1001 E9 re-invite'; end if;

  -- activity log
  perform core.console_log(ea, 'institutions', 'created school', 'QA', null, true, '203.0.113.9', null, 'test');
  if not exists (select 1 from console.activity where actor_email = ea and action = 'created school' and ip = '203.0.113.9') then raise exception '1001 E10 log line'; end if;
  if not exists (select 1 from console.activity where actor_email = ea and action = 'removed access' and target = ec) then raise exception '1001 E11 removal not logged'; end if;
  if not (core.console_activity(ea, 'removed') ? 'ok') or jsonb_array_length(core.console_activity(ea, 'removed')->'rows') < 1 then raise exception '1001 E12 activity search'; end if;
  if core.console_activity(es) ? 'ok' or core.console_activity(er) ? 'ok' then raise exception '1001 E13 activity open to sales/readonly'; end if;
  if not (core.console_team(er) ? 'error') or not (core.console_team(ea) ? 'ok') then raise exception '1001 E14 team page access'; end if;
  raise notice '1001 self-test passed';
end $t$;
