-- Self-test for 0580 (money links: the shared Finance posting path). Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); ux uuid := gen_random_uuid();
  a1 uuid; a2 uuid; h uuid := gen_random_uuid(); f1 uuid := gen_random_uuid(); f2 uuid := gen_random_uuid(); f3 uuid := gen_random_uuid();
  cu text; cv text; cx text; ev core.link_event; r jsonb; r2 jsonb; t text; v_ok boolean;
  sal bigint; pay bigint; bank bigint; vnd bigint; f3acc bigint; n int;
begin
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0580@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0580@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (ux, 'other-0580@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  cv := jsonb_build_object('sub', uv, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  cx := jsonb_build_object('sub', ux, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;

  -- account 1: HR org + Finance books f1 (later also f2). account 2: Finance books f3.
  insert into core.organisation (id, name) values (h, 'QA 0580 HR');
  a1 := core.account_of_org(h);
  insert into core.organisation (id, name, account_id) values (f1, 'QA 0580 Books One', a1), (f2, 'QA 0580 Books Two', a1);
  insert into core.organisation (id, name) values (f3, 'QA 0580 Other Books');
  a2 := core.account_of_org(f3);
  insert into core.subscription (org_id, product_code, status) values (h, 'hr', 'active'), (f1, 'finance', 'active'), (f3, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f1, u, 'owner', 'active'), (f2, u, 'owner', 'active'), (f3, ux, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f1, uv, 'viewer');
  perform set_config('request.jwt.claims', cu, true);
  perform fin.setup(f1, '29', null);
  perform set_config('request.jwt.claims', cx, true);
  perform fin.setup(f3, '29', null);
  perform set_config('request.jwt.claims', '', true);
  perform core.link_register('hr_finance_payroll', 'hr', 'finance', 'Payroll into Finance');
  select id into sal from fin.account where org_id = f1 and code = '5100';
  select id into pay from fin.account where org_id = f1 and code = '2130';
  select id into bank from fin.account where org_id = f1 and code = '1121';
  select id into f3acc from fin.account where org_id = f3 and code = '5100';

  ev.id := -580; ev.account_id := a1; ev.org_id := h; ev.source_product := 'hr'; ev.kind := 'payroll.approved';

  -- one set of books: it is the target; isolation: the other account's books never are
  if fin._link_books(ev, 'org:' || h, 'QA HR') is distinct from f1 then raise exception 'FAIL: single books not chosen'; end if;
  if core.link_fin_org(a2, 'org:' || h) is distinct from f3 then raise exception 'FAIL: account 2 resolves its own books'; end if;

  -- posting: once, idempotent
  r := fin.link_post(ev, f1, 'hr_finance_payroll', 'qa_run', '1', 'salary', 'salary', 1000,
         jsonb_build_object('kind', 'journal', 'date', current_date, 'narration', 'QA salary',
           'lines', jsonb_build_array(jsonb_build_object('account_id', sal, 'debit', 1000), jsonb_build_object('account_id', pay, 'credit', 1000))));
  if r ->> 'state' <> 'posted' or (select status from fin.voucher where id = (r ->> 'voucher')::bigint) <> 'posted' then raise exception 'FAIL: journal not posted: %', r; end if;
  r2 := fin.link_post(ev, f1, 'hr_finance_payroll', 'qa_run', '1', 'salary', 'salary', 1000,
         jsonb_build_object('kind', 'journal', 'date', current_date, 'lines', '[]'::jsonb));
  if r2 ->> 'voucher' <> r ->> 'voucher' or not (r2 ->> 'again')::boolean then raise exception 'FAIL: second post not idempotent: %', r2; end if;
  if (select count(*) from fin.voucher where org_id = f1 and source_ref like 'hr_finance_payroll:qa_run:1:%') <> 1 then raise exception 'FAIL: duplicate voucher'; end if;
  if (select source_product from fin.voucher where id = (r ->> 'voucher')::bigint) <> 'hr' then raise exception 'FAIL: source product not kept'; end if;
  -- the Finance audit trail saw it
  if not exists (select 1 from fin.audit_event where org_id = f1 and entity = 'voucher' and entity_id = r ->> 'voucher') then raise exception 'FAIL: no audit row'; end if;

  -- approvals: a payment over the default limit (Rs 50,000) waits as a draft; a small one posts
  insert into fin.party (org_id, kind, name) values (f1, 'vendor', 'QA Vendor') returning id into vnd;
  r := fin.link_post(ev, f1, 'hr_finance_payroll', 'qa_run', '2', 'pay', 'paid', 60000,
         jsonb_build_object('kind', 'payment', 'date', current_date, 'party_id', vnd, 'cash_account_id', bank, 'amount', 60000));
  if r ->> 'state' <> 'waiting_approval' or (select status from fin.voucher where id = (r ->> 'voucher')::bigint) <> 'draft' then raise exception 'FAIL: big payment did not wait: %', r; end if;
  -- a journal crediting the bank over the limit counts as a payment
  r := fin.link_post(ev, f1, 'hr_finance_payroll', 'qa_run', '3', 'pay', 'paid', 70000,
         jsonb_build_object('kind', 'journal', 'date', current_date,
           'lines', jsonb_build_array(jsonb_build_object('account_id', pay, 'debit', 70000), jsonb_build_object('account_id', bank, 'credit', 70000))));
  if r ->> 'state' <> 'waiting_approval' then raise exception 'FAIL: bank journal over the limit did not wait: %', r; end if;
  r := fin.link_post(ev, f1, 'hr_finance_payroll', 'qa_run', '4', 'pay', 'paid', 400,
         jsonb_build_object('kind', 'payment', 'date', current_date, 'party_id', vnd, 'cash_account_id', bank, 'amount', 400));
  if r ->> 'state' <> 'posted' then raise exception 'FAIL: small payment not posted: %', r; end if;
  if coalesce(current_setting('fin.system', true), '') <> '' then raise exception 'FAIL: fin.system left on'; end if;

  -- reversal: the salary journal is undone by an opposite journal; net zero
  r := fin.link_reverse(ev, f1, 'hr_finance_payroll', 'qa_run', '1', current_date, 'QA reversed');
  if jsonb_array_length(r -> 'reversed') <> 1 then raise exception 'FAIL: reversal: %', r; end if;
  if (select sum(g.debit - g.credit) from fin.gl_entry g join fin.voucher v on v.id = g.voucher_id
       where v.org_id = f1 and v.source_ref like 'hr_finance_payroll:qa_run:1:%' and g.account_id = sal) <> 0 then raise exception 'FAIL: reversal not net zero'; end if;
  r := fin.link_reverse(ev, f1, 'hr_finance_payroll', 'qa_run', '1', current_date, 'again');
  if jsonb_array_length(r -> 'reversed') <> 0 then raise exception 'FAIL: reversed twice'; end if;
  -- a waiting draft is reported, not touched
  r := fin.link_reverse(ev, f1, 'hr_finance_payroll', 'qa_run', '2', current_date, 'QA');
  if jsonb_array_length(r -> 'drafts_to_delete') <> 1 then raise exception 'FAIL: waiting draft not reported: %', r; end if;

  -- locked period: refused with a clear reason, nothing written
  update fin.settings set books_locked_until = current_date where org_id = f1;
  v_ok := false;
  begin
    perform fin.link_post(ev, f1, 'hr_finance_payroll', 'qa_run', '5', 'salary', 'salary', 10,
         jsonb_build_object('kind', 'journal', 'date', current_date,
           'lines', jsonb_build_array(jsonb_build_object('account_id', sal, 'debit', 10), jsonb_build_object('account_id', pay, 'credit', 10))));
  exception when others then v_ok := sqlerrm like '%locked up to%Retry%';
  end;
  if not v_ok then raise exception 'FAIL: locked period not refused clearly'; end if;
  update fin.settings set books_locked_until = null where org_id = f1;

  -- unmapped key without a default: clear reason
  v_ok := false;
  begin perform fin._link_acct(f1, 'hr_finance_payroll', 'payable:QA', null, 'QA deduction'); exception when others then v_ok := sqlerrm like '%Map it in Finance%'; end;
  if not v_ok then raise exception 'FAIL: unmapped key reason'; end if;

  -- two sets of books: a clear reason until a route is chosen
  insert into core.subscription (org_id, product_code, status) values (f2, 'finance', 'active');
  v_ok := false;
  begin perform fin._link_books(ev, 'org:' || h, 'QA HR'); exception when others then v_ok := sqlerrm like '%2 sets of Finance books%'; end;
  if not v_ok then raise exception 'FAIL: two books without a route'; end if;

  -- roles: a viewer cannot route or map; the owner can; the other account cannot take this source
  perform set_config('request.jwt.claims', cv, true);
  if fin.link_route_set(f1, 'org:' || h) is null then raise exception 'FAIL: viewer routed'; end if;
  if fin.link_map_set(f1, 'hr_finance_payroll', 'expense:default', sal) is null then raise exception 'FAIL: viewer mapped'; end if;
  if fin.link_overview(f1) is null then raise exception 'FAIL: viewer cannot see overview'; end if;
  perform set_config('request.jwt.claims', cx, true);
  if fin.link_route_set(f3, 'org:' || h) is null then raise exception 'FAIL: other account took the source'; end if;
  if fin.link_overview(f1) is not null then raise exception 'FAIL: stranger sees overview'; end if;
  -- 0884: a route of a whole organisation needs the account's main admin; a Finance owner who is not is only proposing
  perform set_config('request.jwt.claims', cu, true);
  t := fin.link_route_set(f2, 'org:' || h);
  if t is null or t not like '%main admin%' then raise exception 'FAIL: route by a non-main-admin applied: %', t; end if;
  perform set_config('request.jwt.claims', '', true);
  update core.institution_account set main_admin_user_id = u where id = a1;
  perform set_config('request.jwt.claims', cu, true);
  t := fin.link_route_set(f2, 'org:' || h);
  if t is not null then raise exception 'FAIL: owner route: %', t; end if;
  perform set_config('request.jwt.claims', '', true);
  if fin._link_books(ev, 'org:' || h, 'QA HR') is distinct from f2 then raise exception 'FAIL: route not used'; end if;
  perform set_config('request.jwt.claims', cu, true);
  if fin.link_map_set(f1, 'hr_finance_payroll', 'expense:default', f3acc) is null then raise exception 'FAIL: mapped another org''s ledger'; end if;
  t := fin.link_map_set(f1, 'hr_finance_payroll', 'payable:QA', pay);
  if t is not null then raise exception 'FAIL: owner map: %', t; end if;
  perform set_config('request.jwt.claims', '', true);
  if fin._link_acct(f1, 'hr_finance_payroll', 'payable:QA', null, 'x') <> pay then raise exception 'FAIL: mapped ledger not used'; end if;
  -- the posting list shows the rows of these books only
  perform set_config('request.jwt.claims', cu, true);
  n := jsonb_array_length(fin.link_postings(f1, null, 50, 0));
  if n < 5 then raise exception 'FAIL: postings list %', n; end if;
  if fin.link_postings(f3, null, 50, 0) is not null then raise exception 'FAIL: owner of f1 sees f3 postings'; end if;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'test-0580 OK';
end $$;
