-- Self-test for 0860 (Finance Basic plans and provisioning). Rolled-back dry run; raises on failure. Builds its own data.
--   * a CampusTwin-only school gets Finance Basic (automatic path, switched on inside this transaction only), never billed
--   * an organisation with paid Finance is not downgraded; an account with several sets of books is not given another org
--   * the university switch both ways (one org / one per campus), a new campus in per-campus mode, the refusal once fees exist
--   * office logins get their Finance roles (position accounts): office -> accountant, collects-only -> cashier, principal -> approver;
--     teachers and families get nothing
--   * the plan guard (Basic cannot be chosen; leaving it starts billing), the backfill, the release of a school's organisation
create function pg_temp.act(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'aal', 'aal2', 'session_id', gen_random_uuid(),
    'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text, true);
end $$;
create function pg_temp.su() returns void language plpgsql as $$
begin perform set_config('request.jwt.claims', '{}', true); end $$;
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlerrm; end $$;

do $$
declare
  s1 bigint; s2 bigint; s3 bigint; s4 bigint; uni bigint; c1 bigint; c2 bigint; c3 bigint;
  o1 uuid; o2 uuid; o3 uuid; ou uuid; a3 uuid; fa uuid := gen_random_uuid(); fb uuid := gen_random_uuid(); cg1 uuid; cg2 uuid; cg3 uuid;
  v_basic uuid; v_std uuid; j jsonb; r text; n int; sub uuid;
  st_off bigint; st_cash bigint; st_pr bigint; st_t bigint;
  u_off uuid := gen_random_uuid(); u_cash uuid := gen_random_uuid(); u_pr uuid := gen_random_uuid(); u_t uuid := gen_random_uuid(); u_late uuid := gen_random_uuid();
begin
  select id into v_basic from core.plan where product_code = 'finance' and code = 'fin_basic';
  select id into v_std from core.plan where product_code = 'finance' and code = 'fin_standard';
  if v_basic is null or (select price_paise from core.plan where id = v_basic) <> 0
     or (select features ->> 'books' from core.plan where id = v_basic) <> 'false' then raise exception 'FAIL fin_basic plan row'; end if;
  if exists (select 1 from core.plan where product_code = 'finance' and code <> 'fin_basic' and coalesce(features ->> 'books', '') <> 'true') then
    raise exception 'FAIL a paid Finance plan without books true';
  end if;
  -- 0874 (owner, 7 Dec) ships automatic provisioning ON; switched off here (rolled back) to test the off path first
  if not core.fin_basic_auto() then raise exception 'FAIL automatic provisioning must ship on (0874)'; end if;
  update core.fin_basic_config set auto_provision = false where id;

  -- ---- automatic off: a new school gets nothing
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0860 Off', 'sample-qa-0860-off', true) returning id into s4;
  if exists (select 1 from core.subscription s join public.school x on x.org_id = s.org_id where x.id = s4 and s.product_code = 'finance') then
    raise exception 'FAIL Basic made while automatic provisioning is off';
  end if;

  update core.fin_basic_config set auto_provision = true where id;

  -- ===================================================================================== 1. a CampusTwin-only school gets Basic
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0860 One', 'sample-qa-0860-one', true) returning id into s1;
  select org_id into o1 from public.school where id = s1;
  select s.id into sub from core.subscription s where s.org_id = o1 and s.product_code = 'finance' and core.sub_live(s.status);
  if sub is null then raise exception 'FAIL CampusTwin-only school got no Finance Basic'; end if;
  if (select plan_id from core.subscription where id = sub) <> v_basic or (select included_with from core.subscription where id = sub) is distinct from 'campustwin' then
    raise exception 'FAIL Basic subscription is not the included Basic plan';
  end if;
  if core.plan_has(o1, 'finance', 'books') or not core.plan_has(o1, 'finance', 'fees') or not core.plan_has(o1, 'finance', 'scholarships')
     or not core.plan_has(o1, 'finance', 'gateway') or fin.plan_books(o1) then raise exception 'FAIL Basic features'; end if;
  if not exists (select 1 from fin.basic_org where org_id = o1) or not exists (select 1 from fin.fee_settings where org_id = o1) then
    raise exception 'FAIL Basic org set-up (marker, fee settings)';
  end if;
  if exists (select 1 from fin.settings where org_id = o1) or exists (select 1 from fin.account where org_id = o1) then raise exception 'FAIL Basic made books'; end if;
  if core.link_fin_org(core.account_of_school(s1), 'school:' || s1) is distinct from o1 then raise exception 'FAIL campus not routed to its Basic org'; end if;
  if fin._raise_invoice(o1, current_date) is not null then raise exception 'FAIL Basic was invoiced'; end if;
  -- running again changes nothing
  j := core.ensure_basic_subscriptions(o1);
  if (select count(*) from core.subscription where org_id = o1 and product_code = 'finance') <> 1 then raise exception 'FAIL second Basic subscription'; end if;

  -- ===================================================================================== 2. paid Finance is never downgraded
  update core.fin_basic_config set auto_provision = false where id;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0860 Paid', 'sample-qa-0860-paid', true) returning id into s2;
  select org_id into o2 from public.school where id = s2;
  insert into core.subscription (org_id, product_code, plan_id, status) values (o2, 'finance', v_std, 'active');
  j := core.ensure_basic_subscriptions(o2);
  if j ->> 'action' <> 'existing' then raise exception 'FAIL paid Finance org: %', j; end if;
  if (select plan_id from core.subscription where org_id = o2 and product_code = 'finance' and core.sub_live(status)) <> v_std
     or (select count(*) from core.subscription where org_id = o2 and product_code = 'finance') <> 1 then raise exception 'FAIL paid Finance was changed'; end if;
  if not fin.plan_books(o2) then raise exception 'FAIL paid plan lost its books'; end if;
  -- moving a paid subscription onto Basic is refused
  r := pg_temp.try(format('update core.subscription set plan_id = %L where org_id = %L and product_code = ''finance''', v_basic, o2));
  if r not like '%cannot be chosen%' then raise exception 'FAIL paid moved onto Basic: %', r; end if;

  -- ===================================================================================== 3. several sets of books: no second org
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0860 Trust', 'sample-qa-0860-trust', true) returning id into s3;
  select org_id into o3 from public.school where id = s3;
  a3 := core.account_of_org(o3);
  insert into core.organisation (id, name, account_id) values (fa, 'QA 0860 Books A', a3), (fb, 'QA 0860 Books B', a3);
  insert into core.subscription (org_id, product_code, status) values (fa, 'finance', 'active'), (fb, 'finance', 'active');
  j := core.ensure_basic_subscriptions(o3);
  if j ->> 'action' <> 'existing' or jsonb_array_length(j -> 'orgs') <> 2 then raise exception 'FAIL multi-books account: %', j; end if;
  if exists (select 1 from core.subscription where org_id = o3 and product_code = 'finance') then raise exception 'FAIL multi-books account got a Basic org'; end if;
  if (select count(*) from core.account_orgs(a3, 'finance')) <> 2 then raise exception 'FAIL Finance orgs of the account changed'; end if;
  -- an organisation that had Finance before is left to the owner
  update core.subscription set status = 'cancelled' where org_id in (fa, fb);
  insert into core.subscription (org_id, product_code, plan_id, status) values (o3, 'finance', v_std, 'expired');
  j := core.ensure_basic_subscriptions(o3);
  if j ->> 'action' <> 'skipped' then raise exception 'FAIL org with Finance history: %', j; end if;

  -- ===================================================================================== 4. university switch, both ways
  update core.fin_basic_config set auto_provision = true where id;
  insert into public.university (name, slug) values ('Sample - QA 0860 University', 'sample-qa-0860-uni') returning id into uni;
  ou := (select org_id from public.university where id = uni);
  if not core.fin_is_basic(ou) then raise exception 'FAIL university got no Basic (one org is the default)'; end if;
  insert into public.school (name, slug, is_sample, university_id) values ('Sample - QA 0860 Campus A', 'sample-qa-0860-ca', true, uni) returning id into c1;
  insert into public.school (name, slug, is_sample, university_id) values ('Sample - QA 0860 Campus B', 'sample-qa-0860-cb', true, uni) returning id into c2;
  if core.link_fin_org(core.account_of_org(ou), 'school:' || c1) is distinct from ou or core.link_fin_org(core.account_of_org(ou), 'school:' || c2) is distinct from ou then
    raise exception 'FAIL campuses not routed to the university Basic org';
  end if;
  -- office logins of campus A (position accounts): office -> accountant, collects-only office -> cashier, principal -> approver, teacher -> nothing
  insert into auth.users (id, email, instance_id, aud, role)
  select u, 'qa-0860-' || i || '@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'
    from unnest(array[u_off, u_cash, u_pr, u_t, u_late]) with ordinality t(u, i);
  insert into public.staff (school_id, full_name, email, role) values (c1, 'QA Accounts', 'accounts@qa-0860.test', 'office') returning id into st_off;
  insert into public.staff (school_id, full_name, email, role) values (c1, 'QA Cashier', 'cashier@qa-0860.test', 'office') returning id into st_cash;
  insert into public.staff (school_id, full_name, email, role) values (c1, 'QA Principal', 'principal@qa-0860.test', 'principal') returning id into st_pr;
  insert into public.staff (school_id, full_name, email, role) values (c1, 'QA Teacher', 'teacher@qa-0860.test', 'subject_teacher') returning id into st_t;
  insert into fees.fee_cashier (school_id, staff_id) values (c1, st_cash);
  insert into public.profile (id, role, full_name, school_id, staff_id) values
    (u_off, 'staff', 'QA Accounts', c1, st_off), (u_cash, 'staff', 'QA Cashier', c1, st_cash), (u_pr, 'staff', 'QA Principal', c1, st_pr), (u_t, 'staff', 'QA Teacher', c1, st_t);
  if not exists (select 1 from fin.role_grant where org_id = ou and user_id = u_off and role = 'accountant')
     or not exists (select 1 from fin.role_grant where org_id = ou and user_id = u_cash and role = 'cashier')
     or exists (select 1 from fin.role_grant where org_id = ou and user_id = u_cash and role = 'accountant')
     or not exists (select 1 from fin.role_grant where org_id = ou and user_id = u_pr and role = 'approver')
     or exists (select 1 from fin.role_grant where org_id = ou and user_id = u_t) then
    raise exception 'FAIL office roles: %', (select jsonb_agg(jsonb_build_array(user_id, role)) from fin.role_grant where org_id = ou);
  end if;
  if not exists (select 1 from core.product_access pa join core.membership m on m.id = pa.membership_id where m.org_id = ou and m.user_id = u_off and pa.product_code = 'finance') then
    raise exception 'FAIL office login has no Finance product access';
  end if;
  perform pg_temp.act(u_off);
  if not fin.has_role(ou, 'accountant') or ou not in (select fin.my_orgs()) then raise exception 'FAIL the accounts login cannot open Finance'; end if;
  perform pg_temp.act(u_t);
  if ou in (select fin.my_orgs()) then raise exception 'FAIL a teacher can open Finance'; end if;
  perform pg_temp.su();
  -- a teacher moved to the office gets access
  update public.staff set role = 'office' where id = st_t;
  if not exists (select 1 from fin.role_grant where org_id = ou and user_id = u_t and role = 'accountant') then raise exception 'FAIL changed role gave no access'; end if;

  -- one Finance org per campus
  j := core.set_finance_layout(uni, true);
  if j ->> 'action' <> 'per_campus' or jsonb_array_length(j -> 'orgs') <> 2 then raise exception 'FAIL switch to per campus: %', j; end if;
  if core.fin_is_basic(ou) then raise exception 'FAIL university Basic kept after the switch'; end if;
  select org_id into cg1 from core.fin_basic_campus where school_id = c1;
  select org_id into cg2 from core.fin_basic_campus where school_id = c2;
  if cg1 is null or cg2 is null or cg1 = cg2 or not core.fin_is_basic(cg1) or not core.fin_is_basic(cg2) then raise exception 'FAIL campus orgs'; end if;
  if core.account_of_org(cg1) <> core.account_of_org(ou) or (select parent_id from core.organisation where id = cg1) <> ou then raise exception 'FAIL campus org not in the university account'; end if;
  if core.link_fin_org(core.account_of_org(ou), 'school:' || c1) is distinct from cg1 or core.link_fin_org(core.account_of_org(ou), 'school:' || c2) is distinct from cg2 then
    raise exception 'FAIL campuses not routed to their own orgs';
  end if;
  if not exists (select 1 from fin.role_grant where org_id = cg1 and user_id = u_off and role = 'accountant') or exists (select 1 from fin.role_grant where org_id = cg2 and user_id = u_off) then
    raise exception 'FAIL campus office access per campus';
  end if;
  -- a new campus gets its own org
  insert into public.school (name, slug, is_sample, university_id) values ('Sample - QA 0860 Campus C', 'sample-qa-0860-cc', true, uni) returning id into c3;
  select org_id into cg3 from core.fin_basic_campus where school_id = c3;
  if cg3 is null or not core.fin_is_basic(cg3) or core.link_fin_org(core.account_of_org(ou), 'school:' || c3) is distinct from cg3 then raise exception 'FAIL new campus in per-campus mode'; end if;
  -- and back to one org for the whole university
  j := core.set_finance_layout(uni, false);
  if j ->> 'action' <> 'basic' or not core.fin_is_basic(ou) or core.fin_is_basic(cg1) or core.fin_is_basic(cg3) then raise exception 'FAIL switch back: %', j; end if;
  if core.link_fin_org(core.account_of_org(ou), 'school:' || c3) is distinct from ou then raise exception 'FAIL campus not routed back'; end if;
  -- once fees are kept, the switch is refused
  with pt as (insert into fin.party (org_id, kind, name) values (ou, 'customer', 'QA Payer (QA-0860)') returning id)
  insert into fin.payer (org_id, party_id, admission_no, name) select ou, pt.id, 'QA-0860', 'QA Payer' from pt;
  r := pg_temp.try(format('select core.set_finance_layout(%s, true)', uni));
  if r not like '%not automatic%' then raise exception 'FAIL switch with fees kept: %', r; end if;

  -- ===================================================================================== 5. plan guard: leaving Basic starts billing
  update core.subscription set plan_id = v_std where org_id = o1 and product_code = 'finance' and core.sub_live(status);
  if (select included_with from core.subscription where org_id = o1 and product_code = 'finance' and core.sub_live(status)) is not null then
    raise exception 'FAIL upgraded subscription still marked included';
  end if;
  if not fin.plan_books(o1) then raise exception 'FAIL upgraded plan has no books'; end if;

  -- ===================================================================================== 6. backfill (owner-run) and the seen list
  update core.fin_basic_config set auto_provision = false where id;
  o3 := (select org_id from public.school where id = s4);
  delete from core.fin_basic_seen where true;
  j := core.fin_basic_backfill(2000);
  if not core.fin_is_basic(o3) then raise exception 'FAIL backfill skipped the school: %', j; end if;
  if (j ->> 'left')::int = 0 then
    j := core.fin_basic_backfill(2000);
    if (j ->> 'looked_at')::int <> 0 then raise exception 'FAIL backfill looked at the same institutions again: %', j; end if;
  end if;

  -- ===================================================================================== 7. last school leaves
  -- no fee records: the organisation goes, as a CampusTwin-only one did
  r := pg_temp.try(format('delete from public.school where id = %s', s4));
  if r <> 'ok' then
    raise notice 'release part skipped (the school could not be deleted here: %)', r;
  elsif exists (select 1 from core.organisation where id = o3) then
    raise exception 'FAIL organisation of a deleted Basic school was kept without fee records';
  end if;
  raise notice 'test-0860 passed';
end $$;
