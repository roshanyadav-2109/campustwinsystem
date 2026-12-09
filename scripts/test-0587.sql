-- Self-test for 0587 (review fixes) plus taxable postings end to end. Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); cu text; s1 bigint; a1 uuid; f uuid := gen_random_uuid();
  y bigint; st bigint; h bigint; inv bigint; store bigint; pr bigint; pr2 bigint; v bigint; t text; recv bigint; n numeric;
begin
  -- 0874 switched Basic auto-provisioning on; this link test is not about Basic, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0587@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0587', 'sample-qa-0587', true) returning id into s1;
  a1 := core.account_of_school(s1);
  insert into core.subscription (org_id, product_code, status)
  select s.org_id, 'campustwin', 'active' from public.school s where s.id = s1
     and not exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f, 'QA 0587 Books', a1);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, u, 'owner', 'active');
  perform set_config('request.jwt.claims', cu, true); perform fin.setup(f, '29', '29ABCDE1234F1Z5'); perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'campustwin_finance_fees', true), (a1, 'ops_finance_purchases', true);
  update core.link_setting set settings = '{"bills": "post"}' where account_id = a1 and link_key = 'ops_finance_purchases';  -- 0670: the default is now draft

  -- GST 12% and 28% are refused for the map; 18% is taken
  insert into fees.fee_head (school_id, name) values (s1, 'QA Coaching') returning id into h;
  perform set_config('request.jwt.claims', cu, true);
  if fin.link_map_set(f, 'campustwin_finance_fees', 'head:' || h, null, null, 12) not like '%withdrawn%' then raise exception 'FAIL: 12%% accepted'; end if;
  if fin.link_map_set(f, 'campustwin_finance_fees', 'head:' || h, null, null, 28) is null then raise exception 'FAIL: 28%% accepted'; end if;
  t := fin.link_map_set(f, 'campustwin_finance_fees', 'head:' || h, null, null, 18);
  if t is not null then raise exception 'FAIL: 18%% %', t; end if;
  t := fin.link_map_set(f, 'ops_finance_purchases', 'purchase:Stationery', null, null, 18);
  if t is not null then raise exception 'FAIL: 18%% purchases %', t; end if;
  perform set_config('request.jwt.claims', '', true);

  -- a taxable fee head (GST included in the CampusTwin amount): posted, total = the CampusTwin amount, output GST hit
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QA year', current_date - 200, current_date + 200, true) returning id into y;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-587', 'QA Taxed') returning id into st;
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st, y, 'QA Coaching', 0, current_date + 10) returning id into inv;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, inv, h, 1180, 'charge');
  perform core.link_dispatch(200);
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'fee_invoice' and l.source_id = inv::text;
  if v is null or (select status || '/' || total || '/' || tax_total from fin.voucher where id = v) <> 'posted/1180.00/180.00' then
    raise exception 'FAIL: taxable fee %', (select status || '/' || total || '/' || tax_total from fin.voucher where id = v);
  end if;
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code in ('2110', '2111', '2112')) <> 180 then
    raise exception 'FAIL: output GST';
  end if;
  select receivable_account into recv from fin.settings where org_id = f;
  if (select coalesce(sum(debit), 0) from fin.gl_entry where voucher_id = v and account_id = recv) <> 1180 then raise exception 'FAIL: receivable equals the CampusTwin amount'; end if;

  -- a taxable purchase bill, posted: input GST, payable = the estimated cost
  insert into ops.ops_unit (school_id, kind, name) values (s1, 'store', 'QA Store') returning id into store;
  insert into ops.inventory_item (school_id, store_unit_id, name, unit, category) values (s1, store, 'QA Pens', 'box', 'Stationery');
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_id, item_name, qty, unit, est_cost, vendor)
  values (s1, store, (select id from ops.inventory_item where store_unit_id = store), 'QA Pens', 2, 'box', 2360, 'QA Pen House') returning id into pr;
  perform set_config('opsd.pr_ok', 'on', true);
  -- 0850 retired the old request table and dropped its link trigger; the Finance purchase handler is still live, so the trigger is put back
  -- inside this rolled-back transaction to drive it
  execute 'create trigger zz_link_fin after update of status on ops.inventory_purchase_request for each row execute function ops.link_fin_pr_trg()';
  update ops.inventory_purchase_request set status = 'approved' where id = pr;
  update ops.inventory_purchase_request set status = 'received', received_qty = 2, received_at = now() where id = pr;
  perform core.link_dispatch(200);
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'purchase' and l.source_id = pr::text;
  if v is null or (select status || '/' || total || '/' || tax_total from fin.voucher where id = v) <> 'posted/2360.00/360.00' then
    raise exception 'FAIL: taxable bill %', (select status || '/' || total || '/' || tax_total from fin.voucher where id = v);
  end if;
  if (select coalesce(sum(g.debit), 0) from fin.gl_entry g join fin.account a on a.id = g.account_id where g.voucher_id = v and a.code in ('1140', '1141', '1142', '5910')) <> 360 then
    raise exception 'FAIL: input GST';
  end if;

  -- a draft bill whose request is then cancelled: not reversed (never posted) but marked "Do not post"
  update core.link_setting set settings = '{"bills": "draft"}' where account_id = a1 and link_key = 'ops_finance_purchases';
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_name, qty, unit, est_cost, vendor) values (s1, store, 'QA Ink', 1, 'box', 100, 'QA Pen House') returning id into pr2;
  update ops.inventory_purchase_request set status = 'approved' where id = pr2;
  update ops.inventory_purchase_request set status = 'received', received_qty = 1, received_at = now() where id = pr2;
  perform core.link_dispatch(200);
  update ops.inventory_purchase_request set status = 'cancelled' where id = pr2;
  perform core.link_dispatch(200);
  if (select note from core.link_fin_voucher where org_id = f and source_kind = 'purchase' and source_id = pr2::text and part = 'bill') not like 'Do not post%' then
    raise exception 'FAIL: draft not marked';
  end if;
  perform set_config('request.jwt.claims', cu, true);
  if not exists (select 1 from jsonb_array_elements(fin.link_overview(f) -> 'waiting') w where w ->> 'note' like 'Do not post%') then raise exception 'FAIL: note not shown'; end if;
  perform set_config('request.jwt.claims', '', true);

  -- the older nightly sync never posts a payment the link posted
  if pg_get_functiondef('public.post_fees_to_finance(bigint)'::regprocedure) not like '%lv.source_kind = ''fee_payment''%' then raise exception 'FAIL: legacy sync patch'; end if;
  raise notice 'test-0587 OK';
end $$;
