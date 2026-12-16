-- Self-test for 1024 (restricted access = read-only, in the database). Rolled back by the runner; raises on failure.
do $t$
declare
  eo text := 'qa-1024-owner@example.com'; eb text := 'qa-1024-bill@example.com'; m bigint; r jsonb; v_lead bigint; v_q bigint; v_c bigint; v_inv bigint;
  sc bigint; sc2 bigint; acc uuid; v_org uuid; u1 uuid := gen_random_uuid(); st1 bigint; ok boolean; msg text; n int;
  inputs jsonb := '{"years": 1, "payment_plan": "yearly", "discount_pct": 0, "include_setup": false, "campuses": [{"name": "Main", "students": 300, "growth_pct": 0}]}';
begin
  if has_function_privilege('authenticated', 'core.read_only_of(text,text)', 'execute') or has_table_privilege('authenticated', 'core.restrict_block', 'select')
     or not has_function_privilege('authenticated', 'public.read_only_me()', 'execute') or has_function_privilege('anon', 'public.read_only_org(uuid)', 'execute') then
    raise exception '1024 A1 grants'; end if;
  insert into public.platform_owner (email) values (eo);
  insert into console.member (email, full_name) values (eb, 'QA Billing') returning id into m; insert into console.member_role values (m, 'billing'); perform console._sync(m);

  r := core.sales_lead_create(eo, jsonb_build_object('institution', 'QA 1024 School', 'type', 'school', 'state', 'Rajasthan', 'city', 'Ajmer',
         'contact_email', 'p-qa1024@example.edu', 'contact_name', 'Mrs QA', 'avg_fee', '50000'));
  v_lead := (r->>'id')::bigint;
  v_q := (core.sales_quote_save(eo, v_lead, inputs, current_date + 20)->>'id')::bigint;
  perform core.sales_quote_send(eo, v_q, null);
  r := core.sales_quote_status(eo, v_q, 'accepted', 'Mrs QA|Principal|');
  v_c := (r->>'customer_id')::bigint; v_inv := (r->>'invoice_id')::bigint;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1024 School', 'qa-1024-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc;
  insert into public.school (name, slug, is_sample, institution_type) values ('QA 1024 Other', 'qa-1024o-' || substr(md5(random()::text), 1, 8), true, 'school') returning id into sc2;
  acc := core.account_of_school(sc);
  select org_id into v_org from public.school where id = sc;
  update billing.customer set live_at = now(), live_by = eo, school_id = sc, account_id = acc where id = v_c;
  insert into auth.users (id, email, aud, role) values (u1, 'qa1024-t1@example.com', 'authenticated', 'authenticated');
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA T1', 'qa1024-t1@example.com', 'principal') returning id into st1;
  insert into public.profile (id, role, full_name, school_id, staff_id) values (u1, 'staff', 'QA T1', sc, st1);

  -- B. restrict: blocks in place, writes refused, reads and sign-in bookkeeping go on
  if (core.billing_restrict(eb, v_c, true, '')) ? 'ok' then raise exception '1024 B0 no reason'; end if;
  r := core.billing_restrict(eb, v_c, true, 'Cheque bounced, not paid again');
  if not (r ? 'ok') or (r->>'blocks')::int < 3 or not core.read_only_of('school', sc::text) or not core.read_only_of('account', acc::text) or not core.read_only_of('org', v_org::text) then
    raise exception '1024 B1 blocks: %', r; end if;
  ok := false;
  begin insert into public.staff (school_id, full_name, email, role) values (sc, 'QA T2', 'qa1024-t2@example.com', 'subject_teacher');
  exception when others then ok := true; msg := sqlerrm; end;
  if not ok or msg not like '%read-only until a payment%' then raise exception '1024 B2 insert not refused: %', msg; end if;
  ok := false;
  begin update public.school set address = 'QA new address' where id = sc; exception when others then ok := true; end;
  if not ok then raise exception '1024 B3 the school''s own record changed'; end if;
  ok := false;
  begin delete from public.staff where id = st1; exception when others then ok := true; end;
  if not ok or not exists (select 1 from public.staff where id = st1) then raise exception '1024 B4 delete not refused'; end if;
  ok := false;
  begin insert into core.it_ticket (account_id, school_id, title) values (acc, sc, 'QA 1024 ticket'); exception when others then ok := true; end;
  if not ok then raise exception '1024 B5 account-level write not refused'; end if;
  insert into audit.sign_in_log (school_id, user_id) values (sc, u1);
  if not exists (select 1 from audit.sign_in_log where school_id = sc and user_id = u1) then raise exception '1024 B6 sign-in log blocked'; end if;
  if (select count(*) from public.staff where school_id = sc) <> 1 then raise exception '1024 B7 reading'; end if;
  insert into public.staff (school_id, full_name, email, role) values (sc2, 'QA Other', 'qa1024-o@example.com', 'subject_teacher');   -- another institution: untouched
  -- paying our own invoice still works (billing is ours, not theirs)
  r := core.billing_payment_add(eb, v_inv, jsonb_build_object('method', 'transfer', 'amount', 100, 'utr', 'UTIB0000999999', 'transfer_date', current_date));
  if not (r ? 'ok') then raise exception '1024 B8 payment refused: %', r; end if;

  -- C. the banner
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated', 'aal', 'aal2', 'email', 'qa1024-t1@example.com')::text, true);
  set local role authenticated;
  r := public.read_only_me();
  if not (r->>'read_only')::boolean or not (r->>'staff')::boolean then reset role; raise exception '1024 C1 banner: %', r; end if;
  if not (public.read_only_org(v_org)->>'read_only')::boolean then reset role; raise exception '1024 C2 org banner'; end if;
  ok := false;
  begin update public.profile set locale = 'hi' where id = u1; exception when others then ok := true; end;   -- a login's own row ('skip') may change
  reset role;
  perform set_config('request.jwt.claims', '', true);
  if ok then raise exception '1024 C3 the login''s own profile was refused'; end if;

  -- D. lifted: writes work again, in the same transaction
  if (core.billing_restrict(eb, v_c, true, 'again')) ? 'ok' then raise exception '1024 D1 restricted twice'; end if;
  r := core.billing_restrict(eb, v_c, false, 'Paid by transfer');
  if not (r ? 'ok') or core.read_only_of('school', sc::text) then raise exception '1024 D2 lift: %', r; end if;
  insert into public.staff (school_id, full_name, email, role) values (sc, 'QA T3', 'qa1024-t3@example.com', 'subject_teacher');
  if not exists (select 1 from console.activity where area = 'billing' and actor_email = eb and action = 'restricted access') then raise exception '1024 D3 not logged'; end if;
end $t$;
