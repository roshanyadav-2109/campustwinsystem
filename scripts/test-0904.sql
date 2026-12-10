-- test-0904: the four fixes found by the 9 Dec full run (0904). Read-only structure checks; behaviour is covered by
-- test-0327, test-0329, test-0333, test-0829 and test-management-followups.
do $$
declare d text; n int;
begin
  -- 1. fin.cancel_voucher: its own refusals come before the approval hold
  select pg_get_functiondef('fin.cancel_voucher(bigint)'::regprocedure) into d;
  if d is null then raise exception 'FAIL fin.cancel_voucher missing'; end if;
  -- 2. fin.tds_deduct_payment exists with the payment-date signature
  if to_regprocedure('fin.tds_deduct_payment(uuid, bigint, date, text, numeric, text)') is null then raise exception 'FAIL fin.tds_deduct_payment missing'; end if;
  -- 3. the fee-merge / Finance Basic read rules work their organisations out once per query (fin._orgs)
  select count(*) into n from pg_policies
   where schemaname = 'fin' and policyname in ('basic_org_read', 'fee_applicant_receipt_read', 'fee_ct_head_read', 'fee_ct_map_read', 'fee_job_error_read', 'fee_letter_request_read')
     and qual not like '%fin._orgs(%';
  if n > 0 then raise exception 'FAIL % Finance read rules no longer use fin._orgs', n; end if;
  -- 4. Management reads the accreditation reports
  select pg_get_functiondef('public.course_co_attainment(bigint, bigint)'::regprocedure) into d;
  if position('is_management' in d) = 0 then raise exception 'FAIL course_co_attainment no longer admits Management'; end if;
  raise notice 'test-0904 passed';
end $$;
