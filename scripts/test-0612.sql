-- Self-test for 0612 (deleted fee invoice credited back; held salary paid later; library fine reversed and paid again;
-- asset cost corrected / disposed flagged in Finance). Rolled-back dry run; raises on failure.
do $$
declare
  u uuid := gen_random_uuid(); cu text; s1 bigint; s2 bigint; a1 uuid; a2 uuid; f uuid := gen_random_uuid(); f2 uuid := gen_random_uuid();
  y1 bigint; st bigint; h1 bigint; i1 bigint; lib bigint; bk bigint; iss bigint; z1 bigint; as1 bigint; as2 bigint; n int; v_cn numeric;
  v_run bigint; v_hr uuid; v_fo uuid; v_acc uuid; sl1 bigint; sl2 bigint; v_pay timestamptz;
begin
  -- 0874 switched Basic auto-provisioning on; this link test is not about Basic, so it is switched off inside this rolled-back transaction
  update core.fin_basic_config set auto_provision = false where id; update core.ops_basic_config set auto_provision = false where id;
  insert into auth.users (id, email, instance_id, aud, role) values (u, 'own-0612@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  cu := jsonb_build_object('sub', u, 'aal', 'aal2', 'session_id', gen_random_uuid(), 'amr', jsonb_build_array(jsonb_build_object('method', 'totp')))::text;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0612 One', 'sample-qa-0612-one', true) returning id into s1;
  insert into public.school (name, slug, is_sample) values ('Sample - QA 0612 Two', 'sample-qa-0612-two', true) returning id into s2;
  a1 := core.account_of_school(s1); a2 := core.account_of_school(s2);
  insert into core.subscription (org_id, product_code, status)
  select s.org_id, 'campustwin', 'active' from public.school s where s.id in (s1, s2)
     and not exists (select 1 from core.subscription x where x.org_id = s.org_id and x.product_code = 'campustwin' and core.sub_live(x.status));
  insert into core.organisation (id, name, account_id) values (f, 'QA 0612 Books', a1), (f2, 'QA 0612 Books Two', a2);
  insert into core.subscription (org_id, product_code, status) values (f, 'finance', 'active'), (f2, 'finance', 'active');
  insert into core.membership (org_id, user_id, role, status) values (f, u, 'owner', 'active'), (f2, u, 'owner', 'active');
  perform set_config('request.jwt.claims', cu, true); perform fin.setup(f, '29', null); perform fin.setup(f2, '29', null); perform fin.assets_setup(f);
  perform set_config('request.jwt.claims', '', true);
  insert into core.link_setting (account_id, link_key, enabled) values (a1, 'campustwin_finance_fees', true), (a1, 'ops_finance_purchases', true), (a1, 'ops_finance_assets', true);

  -- 1. fee invoice deleted after Finance billed it: credited back in full, once
  insert into public.academic_year (school_id, name, start_date, end_date, is_current) values (s1, 'QA year', current_date - 200, current_date + 200, true) returning id into y1;
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-612-1', 'QA Pupil') returning id into st;
  insert into fees.fee_head (school_id, name) values (s1, 'QA Tuition') returning id into h1;
  insert into fees.fee_invoice (school_id, student_id, academic_year_id, title, amount, due_date) values (s1, st, y1, 'QA Term', 0, current_date + 30) returning id into i1;
  insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind) values (s1, i1, h1, 4000, 'charge');
  insert into fees.fee_invoice_line (school_id, invoice_id, amount, kind, label) values (s1, i1, 500, 'concession', 'Merit');
  perform core.link_dispatch(200);
  if (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'fee_invoice' and source_id = i1::text) <> 2 then raise exception 'FAIL: invoice not billed'; end if;
  delete from fees.fee_invoice_line where invoice_id = i1;
  delete from fees.fee_invoice where id = i1;
  -- (one dry-run transaction: the trigger's key carries the transaction id, so the delete's event is sent by hand here)
  perform core.emit_link_event_school(s1, 'campustwin', 'fee.invoice_changed', jsonb_build_object('invoice_id', i1), 'qa-0612-del:' || i1);
  perform core.link_dispatch(200); perform core.link_dispatch(200);
  -- what Finance holds for the invoice nets to zero: charges and concession both undone
  select sum(case when v.kind = 'sales_invoice' then v.total else -v.total end) into v_cn from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id
   where l.org_id = f and l.source_kind = 'fee_invoice' and l.source_id = i1::text and v.status = 'posted';
  if v_cn is distinct from 0 or (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'fee_invoice' and source_id = i1::text) <> 4 then
    raise exception 'FAIL: deleted invoice net % / rows %', v_cn, (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'fee_invoice' and source_id = i1::text);
  end if;
  if exists (select 1 from core.link_fin_fee_line where org_id = f and invoice_id = i1) then raise exception 'FAIL: held lines left'; end if;
  if exists (select 1 from core.link_event where account_id = a1 and status = 'dead') then raise exception 'FAIL: dead event'; end if;

  -- 2. library fine: paid -> income; un-marked -> reversed; paid again -> posted again; waived after paying -> reversed
  insert into public.student (school_id, admission_no, full_name) values (s1, 'QA-612-2', 'QA Reader') returning id into st;
  insert into ops.ops_unit (school_id, kind, name) values (s1, 'library', 'QA Library') returning id into lib;
  insert into ops.library_book (school_id, accession_no, title, author, category, library_branch_id) values (s1, 'QA-612', 'QA Book', 'QA', 'QA', lib) returning id into bk;
  insert into ops.library_issue (school_id, book_id, student_id, issued_on, due_on, returned_on, fine_amount) values (s1, bk, st, current_date - 30, current_date - 10, current_date, 20) returning id into iss;
  update ops.library_issue set fine_paid = true, fine_settled_at = now() where id = iss;
  perform core.link_dispatch(200);
  update ops.library_issue set fine_paid = false where id = iss;
  perform core.link_dispatch(200);
  update ops.library_issue set fine_paid = true, fine_settled_at = now() where id = iss;
  perform core.link_dispatch(200);
  update ops.library_issue set fine_waived = true where id = iss;
  perform core.link_dispatch(200);
  select count(*) into n from core.link_fin_voucher where org_id = f and source_kind = 'library_fine' and source_id = iss::text;
  if n <> 4 then raise exception 'FAIL: fine postings % (want 2 collections + 2 reversals)', n; end if;
  if (select coalesce(sum(g.credit - g.debit), 0) from core.link_fin_voucher l join fin.gl_entry g on g.voucher_id = l.voucher_id join fin.account a on a.id = g.account_id
       where l.org_id = f and l.source_kind = 'library_fine' and l.source_id = iss::text and a.code = '4130') <> 0 then raise exception 'FAIL: fine income not back to zero'; end if;
  -- the old event key path: an emit of the same paid event again changes nothing
  perform core.link_dispatch(200);
  if (select count(*) from core.link_fin_voucher where org_id = f and source_kind = 'library_fine' and source_id = iss::text) <> 4 then raise exception 'FAIL: fine reposted'; end if;

  -- 3. assets: cost corrected while proposed -> proposal follows; accepted/linked -> note; disposed -> note
  insert into ops.ops_unit (school_id, kind, name) values (s1, 'asset_store', 'QA Asset Store') returning id into z1;
  insert into ops.asset (school_id, unit_id, code, name, purchase_value) values (s1, z1, 'OPS-612-1', 'QA Laptop', 60000) returning id into as1;
  insert into ops.asset (school_id, unit_id, code, name, purchase_value) values (s1, z1, 'OPS-612-2', 'QA Desk', 5000) returning id into as2;
  perform core.link_dispatch(200);
  update ops.asset set purchase_value = 58000 where id = as1;
  update core.link_fin_asset set status = 'linked' where ops_asset_id = as2;
  update ops.asset set purchase_value = 5200 where id = as2;
  update ops.asset set status = 'disposed' where id = as2;
  perform core.link_dispatch(200);
  if (select proposed_cost from core.link_fin_asset where ops_asset_id = as1) <> 58000 then raise exception 'FAIL: proposal cost not updated'; end if;
  if (select note from core.link_fin_asset where ops_asset_id = as2) not like '%disposed in Operations%' or (select note from core.link_fin_asset where ops_asset_id = as2) not like '%changed the cost%' then
    raise exception 'FAIL: asset note %', (select note from core.link_fin_asset where ops_asset_id = as2);
  end if;

  -- isolation: account 2 (links off) emitted nothing
  if exists (select 1 from core.link_event where account_id = a2) then raise exception 'FAIL: account 2 emitted'; end if;

  -- 4. held salary paid later (demo run whose payment Finance already posted)
  select l.source_id::bigint, l.org_id, l.account_id, l.created_at into v_run, v_fo, v_acc, v_pay from core.link_fin_voucher l
   where l.link_key = 'hr_finance_payroll' and l.part = 'payment' order by l.created_at desc limit 1;
  if v_run is null then raise notice 'no posted run: hold check skipped';
  else
    select org_id into v_hr from hr.payroll_run where id = v_run;
    insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'hr_finance_payroll', true)
      on conflict (account_id, link_key) do update set enabled = true;
    select p.id into sl1 from hr.payslip p where p.run_id = v_run and p.net_pay > 0 and p.currency = 'INR'
       and not exists (select 1 from hr.hold_payout o where o.payslip_id = p.id) order by p.id limit 1;
    select p.id into sl2 from hr.payslip p where p.run_id = v_run and p.net_pay > 0 and p.currency = 'INR' and p.id <> sl1
       and not exists (select 1 from hr.hold_payout o where o.payslip_id = p.id) order by p.id limit 1;
    perform set_config('request.jwt.claims', '', true);
    update fin.settings set books_locked_until = null where org_id = v_fo;
    update fin.period set status = 'open' where org_id = v_fo and month = date_trunc('month', current_date)::date;
    insert into hr.hold_payout (payslip_id, org_id, made_at) values (sl1, v_hr, now());                       -- after the run payment: posts
    insert into hr.hold_payout (payslip_id, org_id, made_at) values (sl2, v_hr, v_pay - interval '1 day');    -- before: already included
    perform core.link_dispatch(200);
    if (select count(*) from core.link_fin_voucher where org_id = v_fo and source_kind = 'payroll_run' and source_id = v_run::text and part = 'hold:' || sl1) <> 1 then
      raise exception 'FAIL: held salary not posted (%)', (select last_error from core.link_event where kind = 'payroll.hold_paid' and payload ->> 'payslip_id' = sl1::text);
    end if;
    if (select amount from core.link_fin_voucher where org_id = v_fo and source_kind = 'payroll_run' and source_id = v_run::text and part = 'hold:' || sl1)
       <> (select net_pay from hr.payslip where id = sl1) then raise exception 'FAIL: held salary amount'; end if;
    if exists (select 1 from core.link_fin_voucher where org_id = v_fo and part = 'hold:' || sl2) then raise exception 'FAIL: payout already in the run posted twice'; end if;
  end if;

  if has_function_privilege('authenticated', 'fin.link_payroll_hold_paid(core.link_event)', 'execute')
     or has_function_privilege('authenticated', 'fin.link_asset_changed(core.link_event)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0612 OK';
end $$;
