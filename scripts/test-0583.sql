-- Self-test for 0583 (Operations store purchases and library fines -> Finance). Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); uv uuid := gen_random_uuid(); cu text; cv text;
  s1 bigint; s2 bigint; a1 uuid; a2 uuid; f uuid := gen_random_uuid(); f2 uuid := gen_random_uuid();
  st1 bigint; st2 bigint; lib bigint; it bigint; pr1 bigint; pr2 bigint; pr3 bigint; pr4 bigint; bk bigint; iss bigint; stu bigint; n int; v bigint; t text;
  pay bigint; v_ok boolean; acc_stat bigint;
begin
  -- 0874 switched Basic auto-provisioning on; this link test is not about Basic, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role) values
    (u, 'own-0583@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (uv, 'view-0583@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  cv := jsonb_build_object('sub', uv, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0583 One', 'sample-qa-0583-one', true) returning id into s1;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0583 Two', 'sample-qa-0583-two', true) returning id into s2;
  a1 := core.account_of_school(s1); a2 := core.account_of_school(s2);
  insert into core.subscription (org_id, product_code, status)
  select s.org_id, 'campustwin', 'active' from public.school s where s.id in (s1, s2)
     and not exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f, 'QA 0583 Books', a1), (f2, 'QA 0583 Books Two', a2);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active'), (f2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, u, 'owner', 'active'), (f2, u, 'owner', 'active');
  insert into fin.role_grant (org_id, user_id, role) values (f, uv, 'viewer');
  perform set_config('request.jwt.claims', cu, true); perform fin.setup(f, '29', null); perform fin.setup(f2, '29', null);
  perform set_config('request.jwt.claims', '', true);
  select payable_account into pay from fin.settings where org_id = f;

  insert into ops.ops_unit (school_id, kind, name) values (s1, 'store', 'QA Store') returning id into st1;
  insert into ops.ops_unit (school_id, kind, name) values (s2, 'store', 'QA Store Two') returning id into st2;
  insert into ops.ops_unit (school_id, kind, name) values (s1, 'library', 'QA Library') returning id into lib;
  insert into ops.inventory_item (school_id, store_unit_id, name, unit, category) values (s1, st1, 'QA Paper', 'ream', 'Stationery') returning id into it;
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_id, item_name, qty, unit, est_cost, vendor) values (s1, st1, it, 'QA Paper', 10, 'ream', 3000, 'QA Paper Mart') returning id into pr1;
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_id, item_name, qty, unit, est_cost, vendor) values (s1, st1, it, 'QA Paper', 4, 'ream', 1180, 'QA Paper Mart') returning id into pr2;
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_name, qty, unit, est_cost) values (s2, st2, 'QA Soap', 5, 'piece', 100) returning id into pr3;
  insert into ops.inventory_purchase_request (school_id, store_unit_id, item_id, item_name, qty, unit, est_cost, vendor) values (s1, st1, it, 'QA Paper', 1, 'ream', 300, 'QA Paper Mart') returning id into pr4;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-583-1', 'QA Reader') returning id into stu;
  insert into ops.library_book (school_id, accession_no, title, author, category, library_branch_id) values (s1, 'QA-583', 'QA Book', 'QA', 'QA', lib) returning id into bk;
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on, returned_on, fine_amount) values (s1, bk, stu, current_date - 30, current_date - 10, current_date, 20) returning id into iss;
  perform set_config('opsd.pr_ok', 'on', true);
  -- 0850 retired the old request table and dropped its link trigger (old rows now feed Finance only via ops.link_purchase_backfill);
  -- the Finance purchase handlers are still live, so the trigger is put back inside this rolled-back transaction to drive them
  execute 'create trigger zz_link_fin after update of status on ops.inventory_purchase_request for each row execute function ops.link_fin_pr_trg()';

  -- link off: Operations works alone
  update ops.inventory_purchase_request set status = 'approved' where id = pr4;
  update ops.inventory_purchase_request set status = 'received', received_qty = 1, received_at = now() where id = pr4;
  if exists (select 1 from core.link_event where account_id = a1) then raise exception 'FAIL: events with the link off'; end if;

  insert into core.link_setting (account_id, link_key, enabled, settings) values (a1, 'ops_finance_purchases', true, '{"bills": "post"}');  -- 0670: the default is now draft
  -- approved: nothing posted by default (bills are made at receipt); received 5 of 10: half the estimated cost
  update ops.inventory_purchase_request set status = 'approved', decided_at = now() where id = pr1;
  update ops.inventory_purchase_request set status = 'received', received_qty = 5, received_at = now() where id = pr1;
  update ops.inventory_purchase_request set status = 'approved' where id = pr3;   -- account 2: link off
  if exists (select 1 from core.link_event where account_id = a2) then raise exception 'FAIL: account 2 emitted'; end if;
  perform core.link_dispatch(200);
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'purchase' and l.source_id = pr1::text;
  if v is null or (select kind || '/' || status from fin.voucher where id = v) <> 'purchase_bill/posted' then raise exception 'FAIL: bill not posted'; end if;
  if (select total from fin.voucher where id = v) <> 1500 then raise exception 'FAIL: bill amount %', (select total from fin.voucher where id = v); end if;
  if (select name from fin.party where id = (select party_id from fin.voucher where id = v)) <> 'QA Paper Mart' then raise exception 'FAIL: vendor party'; end if;
  if (select coalesce(sum(credit), 0) from fin.gl_entry where voucher_id = v and account_id = pay) <> 1500 then raise exception 'FAIL: payable'; end if;
  if (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'purchase') <> 1 then raise exception 'FAIL: approval also billed'; end if;

  -- mapping: Stationery -> 5240 at GST 18% (amount includes GST); drafts asked for
  select id into acc_stat from fin.account where org_id = f and code = '5240';
  perform set_config('request.jwt.claims', cv, true);
  if fin.link_map_set(f, 'ops_finance_purchases', 'purchase:Stationery', acc_stat, null, 18) is null then raise exception 'FAIL: viewer mapped'; end if;
  perform set_config('request.jwt.claims', cu, true);
  t := fin.link_map_set(f, 'ops_finance_purchases', 'purchase:Stationery', acc_stat, null, 18);
  if t is not null then raise exception 'FAIL: map %', t; end if;
  if not exists (select 1 from jsonb_array_elements(fin.link_map_keys(f, 'ops_finance_purchases')) k where k ->> 'key' = 'purchase:Stationery' and (k ->> 'account_id')::bigint = acc_stat) then
    raise exception 'FAIL: map keys';
  end if;
  perform set_config('request.jwt.claims', '', true);
  update core.link_setting set settings = '{"bills": "draft"}' where account_id = a1 and link_key = 'ops_finance_purchases';
  update ops.inventory_purchase_request set status = 'approved' where id = pr2;
  update ops.inventory_purchase_request set status = 'received', received_qty = 4, received_at = now() where id = pr2;
  perform core.link_dispatch(200);
  select l.voucher_id into v from core.link_fin_voucher l where l.org_id = f and l.source_kind = 'purchase' and l.source_id = pr2::text and l.state = 'held';
  if v is null or (select status from fin.voucher where id = v) <> 'draft' then raise exception 'FAIL: draft bill'; end if;
  if (select account_id || '/' || tax_rate || '/' || rate from fin.voucher_item where voucher_id = v) <> acc_stat || '/18.00/1000.00' then
    raise exception 'FAIL: mapped item %', (select account_id || '/' || tax_rate || '/' || rate from fin.voucher_item where voucher_id = v);
  end if;

  -- a received request cancelled afterwards: its bill is reversed
  update ops.inventory_purchase_request set status = 'cancelled' where id = pr1;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.credit - g.debit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id
       where x.org_id = f and x.source_ref like 'ops_finance_purchases:purchase:' || pr1 || ':%' and g.account_id = pay) <> 0 then raise exception 'FAIL: cancel not reversed'; end if;

  -- a library fine collected: income
  update ops.library_issue set fine_paid = true, fine_settled_at = now() where id = iss;
  perform core.link_dispatch(200);
  if (select coalesce(sum(g.credit), 0) from fin.gl_entry g join fin.voucher x on x.id = g.voucher_id join fin.account a on a.id = g.account_id
       where x.org_id = f and x.source_ref like 'ops_finance_purchases:library_fine:' || iss || ':%' and a.code in ('4130', '4900')) <> 20 then raise exception 'FAIL: fine income'; end if;
  -- idempotent
  select count(*) into n from fin.voucher where org_id = f;
  perform core.emit_link_event_school(s1, 'ops', 'library.fine_paid', jsonb_build_object('issue_id', iss), 'library.fine_paid:' || iss);
  perform core.emit_link_event_school(s1, 'ops', 'purchase.received', jsonb_build_object('request_id', pr2), 'purchase.received:' || pr2 || ':again');
  perform core.link_dispatch(200);
  if (select count(*) from fin.voucher where org_id = f) <> n then raise exception 'FAIL: posted twice'; end if;
  if exists (select 1 from core.link_event where account_id = a1 and status <> 'done') then
    raise exception 'FAIL: undelivered %', (select string_agg(kind || ' ' || coalesce(last_error, ''), ' | ') from core.link_event where account_id = a1 and status <> 'done');
  end if;

  -- backfill by the head picks up the request received while the link was off; a viewer cannot
  perform set_config('request.jwt.claims', cv, true);
  v_ok := false;
  begin perform fin.link_purchase_backfill(f, current_date - 5); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'FAIL: viewer backfilled'; end if;
  perform set_config('request.jwt.claims', cu, true);
  perform fin.link_purchase_backfill(f, current_date - 5);
  perform set_config('request.jwt.claims', '', true);
  perform core.link_dispatch(200);
  if not exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'purchase' and source_id = pr4::text) then raise exception 'FAIL: backfill'; end if;

  -- locked period: refused with the reason, nothing written
  update fin.settings set books_locked_until = current_date + 1 where org_id = f;   -- IST may already be tomorrow
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on, returned_on, fine_amount) values (s1, bk, stu, current_date - 30, current_date - 10, current_date, 5) returning id into iss;
  update ops.library_issue set fine_paid = true, fine_settled_at = now() where id = iss;
  perform core.link_dispatch(200);
  if (select last_error from core.link_event where account_id = a1 and kind = 'library.fine_paid' and payload ->> 'issue_id' = iss::text and last_error like '%locked up to%') is null then raise exception 'FAIL: locked period'; end if;
  if exists (select 1 from core.link_fin_voucher where org_id = f and source_kind = 'library_fine' and source_id = iss::text) then raise exception 'FAIL: wrote into a locked period'; end if;
  update fin.settings set books_locked_until = null where org_id = f;
  -- isolation and link off
  if exists (select 1 from fin.voucher where org_id = f2) then raise exception 'FAIL: other books got postings'; end if;
  update core.link_setting set enabled = false where account_id = a1 and link_key = 'ops_finance_purchases';
  select count(*) into n from core.link_event where account_id = a1;
  update ops.inventory_purchase_request set status = 'cancelled' where id = pr2;
  if (select count(*) from core.link_event where account_id = a1) <> n then raise exception 'FAIL: emitted with the link off'; end if;
  raise notice 'test-0583 OK';
end $$;
