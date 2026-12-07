-- TEMPLATE (fee merge P6, plan 4e): put one cut-over school back on CampusTwin within 14 days of its switch (owner decision D10).
-- Copy to supabase/migrations/<next free number>_fee_rollback_<school>.sql, fill in the EDIT line, apply with migrate.sh (README.md).
-- fin.fee_ct_rollback writes everything Finance did for the school since the switch back into CampusTwin (same bill ids, same receipt
-- numbers), puts the school back on CampusTwin, checks that CampusTwin and Finance agree (else nothing changes and this file fails), then
-- takes the school's fee records out of Finance. Real postings stay in the books. For books kept by the nightly sync (N) the opening journal
-- of the cut-over stays too: its voucher ids are in fin.fee_ct_run.opening_vouchers for the accountant (CA) to reverse if wanted.
begin;
set local statement_timeout = '1800s';
do $$
declare
  v_school bigint := null;                                   -- EDIT: the school id
  r jsonb;
begin
  if v_school is null then raise exception 'Set the school'; end if;
  r := fin.fee_ct_rollback(v_school);                        -- (v_school, true, true) after 14 days, only with the owner's say-so
  raise notice 'fee rollback of school %: %', v_school, r - 'recon';
  raise notice 'recon: %', r -> 'recon' -> 'checks';
end $$;
commit;
notify pgrst, 'reload schema';
