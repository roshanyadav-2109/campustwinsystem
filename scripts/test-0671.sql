-- Self-test for 0671 (full and final settlements and staff loans -> Finance). Rolled back; raises on failure.
do $$
declare v_run bigint; v_hr uuid; v_fo uuid; v_acc uuid; v_emp bigint; v_sep bigint; v_ff bigint; v_loan bigint; v bigint; n int;
begin
  select l.source_id::bigint, l.org_id, l.account_id into v_run, v_fo, v_acc from core.link_fin_voucher l
   where l.link_key = 'hr_finance_payroll' and l.part = 'payment' order by l.created_at desc limit 1;
  if v_run is null then raise exception 'SETUP: no posted payroll run (combo demo)'; end if;
  select org_id into v_hr from hr.payroll_run where id = v_run;
  insert into core.link_setting (account_id, link_key, enabled) values (v_acc, 'hr_finance_payroll', true) on conflict (account_id, link_key) do update set enabled = true;
  update fin.settings set books_locked_until = null where org_id = v_fo;
  update fin.period set status = 'open' where org_id = v_fo and month = date_trunc('month', current_date)::date;
  select id into v_emp from hr.employee where org_id = v_hr and status = 'active' order by id limit 1;

  -- settlement: earnings 50,000 (salary 30,000 + leave encashment 20,000), deductions TDS 5,000 + notice recovery 3,000 -> net 42,000
  insert into hr.separation (org_id, employee_id, kind, initiated_by, resignation_date, last_working_day) values (v_hr, v_emp, 'resignation', 'employee', current_date - 40, current_date - 10) returning id into v_sep;
  insert into hr.full_final (org_id, separation_id, employee_id, as_of, status) values (v_hr, v_sep, v_emp, current_date - 10, 'approved') returning id into v_ff;
  insert into hr.full_final_line (org_id, ff_id, kind, code, label, amount, source) values
    (v_hr, v_ff, 'earning', 'BASIC', 'Salary for days worked', 30000, 'manual'),
    (v_hr, v_ff, 'earning', 'LEAVE_ENC', 'Leave encashment', 20000, 'encashment'),
    (v_hr, v_ff, 'deduction', 'TDS', 'Income tax', 5000, 'tax'),
    (v_hr, v_ff, 'deduction', 'NOTICE', 'Notice pay recovery', 3000, 'notice');
  -- an unmapped deduction ledger is fine as long as payable:default exists; map NOTICE explicitly to other income for the test
  insert into fin.link_map (org_id, link_key, source_key, account_id) select v_fo, 'hr_finance_payroll', 'payable:NOTICE', a.id from fin.account a where a.org_id = v_fo and a.code = '4900'
    on conflict do nothing;
  insert into fin.link_map (org_id, link_key, source_key, account_id) select v_fo, 'hr_finance_payroll', 'expense:comp:LEAVE_ENC', a.id from fin.account a where a.org_id = v_fo and a.code = '5100'
    on conflict do nothing;
  update hr.full_final set status = 'paid', paid_at = now(), payment_ref = 'QA-FNF' where id = v_ff;
  perform core.link_dispatch(200);
  select voucher_id into v from core.link_fin_voucher where org_id = v_fo and source_kind = 'full_final' and source_id = v_ff::text;
  if v is null then raise exception 'FAIL: settlement not posted: %', (select last_error from core.link_event where kind = 'hr.fnf_paid' and payload ->> 'ff_id' = v_ff::text); end if;
  if (select sum(debit) from fin.journal_line where voucher_id = v) <> 50000 or (select sum(credit) from fin.journal_line where voucher_id = v) <> 50000 then raise exception 'FAIL: settlement not balanced at 50,000'; end if;
  if (select coalesce(sum(jl.credit), 0) from fin.journal_line jl join fin.account a on a.id = jl.account_id where jl.voucher_id = v and a.code = '2120') <> 5000 then raise exception 'FAIL: TDS'; end if;
  if (select amount from core.link_fin_voucher where voucher_id = v) <> 42000 then raise exception 'FAIL: net paid'; end if;
  -- paid twice (re-delivery): one posting
  perform fin.link_fnf_paid(e) from core.link_event e where e.kind = 'hr.fnf_paid' and e.payload ->> 'ff_id' = v_ff::text;
  if (select count(*) from core.link_fin_voucher where org_id = v_fo and source_kind = 'full_final' and source_id = v_ff::text) <> 1 then raise exception 'FAIL: posted twice'; end if;

  -- staff loan: requested (nothing), sanctioned and paid (posted), foreclosed (received back)
  insert into hr.loan (org_id, employee_id, kind, principal, tenure, method, status) values (v_hr, v_emp, 'loan', 24000, 12, 'flat', 'requested') returning id into v_loan;
  perform core.link_dispatch(200);
  if exists (select 1 from core.link_fin_voucher where org_id = v_fo and source_kind = 'staff_loan' and source_id = v_loan::text) then raise exception 'FAIL: request posted'; end if;
  insert into fin.link_map (org_id, link_key, source_key, account_id)
  select v_fo, 'hr_finance_payroll', 'payable:LOAN_EMI', fin._link_ensure_acct(v_fo, '1155', 'Staff loans and advances', '1150', 'asset', null)
  where not exists (select 1 from fin.link_map m where m.org_id = v_fo and m.link_key = 'hr_finance_payroll' and m.source_key = 'payable:LOAN_EMI');
  update hr.loan set status = 'active', disbursed_on = current_date, emi = 2000 where id = v_loan;
  perform core.link_dispatch(200);
  if (select amount from core.link_fin_voucher where org_id = v_fo and source_kind = 'staff_loan' and source_id = v_loan::text and part = 'disbursed') <> 24000 then
    raise exception 'FAIL: loan not posted: %', (select last_error from core.link_event where kind = 'hr.loan_disbursed' and payload ->> 'loan_id' = v_loan::text);
  end if;
  update hr.loan set status = 'foreclosed', foreclosed_on = current_date, foreclosure_amount = 20000, foreclosure_ref = 'QA' where id = v_loan;
  perform core.link_dispatch(200);
  if (select amount from core.link_fin_voucher where org_id = v_fo and source_kind = 'staff_loan' and source_id = v_loan::text and part = 'foreclosed') <> -20000 then raise exception 'FAIL: foreclosure'; end if;
  if has_function_privilege('authenticated', 'fin.link_fnf_paid(core.link_event)', 'execute') then raise exception 'FAIL grants'; end if;
  raise notice 'test-0671 OK';
end $$;
