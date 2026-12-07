-- TEMPLATE (fee merge P6, plan 4d "05:10"): move one wave of frozen schools' fees into Eternity Finance. Each school in one piece: if its
-- import, check or books comparison fails, nothing of that school changes and its freeze is lifted at once (it stays on CampusTwin); the
-- other schools of the wave go on. Not a migration by itself: copy it to supabase/migrations/<next free number>_fee_cutover_<wave>.sql
-- (0869 for the first wave), fill in the EDIT line, and apply it with migrate.sh at 05:10 IST on the cut-over day (README.md).
--
-- The nine steps, per school:
--   1. frozen now (the 0868 file's window), else skipped
--   2. drained: no pending approvals, concessions, letters, open online orders, waiting money-link events (fin.fee_ct_recon 'ready')
--   3. books kept by the nightly sync (N): no payment left unposted; money link (L): no fee event waiting (2)
--   4. the books' voucher count and trial balance are kept (fin.fee_ct_import's first call, fin.fee_ct_run)
--   5. fin.fee_ct_import in parts of 2,000 students until done
--   6. fin.fee_ct_recon: every check 0 (bills, credit, head x year, money per day and mode, receipts, cheques, day closes, orders, letters,
--      structures, concessions, bill columns, gates)
--   7. the books: unchanged (L, B) or changed by the opening journal only (N) (part of 6: books_vouchers, books_balances)
--   8. the switch: fees.cutover -> 'fin' with the books; CampusTwin's payments marked as posted so the nightly sync never looks at them again;
--      the late-fee run and student exits already leave a cut-over school to Finance (0866), the money link only sees CampusTwin rows
--      (none are written for the school any more)
--   9. the freeze lifted; gateway callbacks queued during the freeze replayed (they complete in Finance now); result kept in fin.fee_ct_run
-- Run as postgres through migrate.sh (it adds a 5 s lock wait). The file sees one snapshot of the database (repeatable read), so other
-- campuses posting meanwhile cannot disturb the books comparison.
begin;
set transaction isolation level repeatable read;
set local statement_timeout = '1800s';

do $$
declare
  v_wave bigint[] := array[]::bigint[];                     -- EDIT: the wave's schools, as in the 0868 file: array[101, 102]
  s bigint; r jsonb; rec jsonb; v_org uuid; v_state text; n int; v_log jsonb := '[]'::jsonb; v_err text;
begin
  if cardinality(v_wave) = 0 then raise exception 'List the schools of the wave'; end if;
  foreach s in array v_wave loop
    -- 1. frozen
    if not coalesce(fees.frozen(s), false) then
      v_log := v_log || jsonb_build_object('school', s, 'result', 'skipped: not frozen now');
      continue;
    end if;
    begin
      v_org := fees._fin_org(s);
      if v_org is null then raise exception 'no Finance books'; end if;
      v_state := fin._fee_ct_state(v_org, s);
      -- 2. drained
      rec := fin.fee_ct_recon(s);
      if exists (select 1 from jsonb_each_text(rec -> 'ready') x where x.value::bigint <> 0) then
        raise exception 'not drained: %', rec -> 'ready';
      end if;
      -- 3. nothing waiting to be posted by the nightly sync
      if v_state = 'N' and exists (select 1 from fees.fee_payment p where p.school_id = s and p.fin_voucher_id is null and not coalesce(p.is_test, false)
                                     and coalesce(p.kind, 'payment') not in ('credit_in', 'credit_out')) then
        raise exception 'payments not yet posted by the nightly sync: run public.post_fees_to_finance(%) or post them by hand first', s;
      end if;
      -- 4 and 5. the import (keeps the books' figures on its first call)
      n := 0;
      loop
        r := fin.fee_ct_import(s, 2000);
        n := n + 1;
        exit when not (r ->> 'more')::boolean or n > 500;
      end loop;
      if not coalesce((r ->> 'finished')::boolean, false) then raise exception 'import did not finish: %', r; end if;
      -- 6 and 7. every check 0, the books as they were
      rec := fin.fee_ct_recon(s);
      if (rec ->> 'total')::bigint <> 0 then raise exception 'recon is not zero: %', rec -> 'checks'; end if;
      -- 8. the switch
      perform set_config('fees.archive_write', 'on', true);
      update fees.cutover set source = 'fin', org_id = v_org, switched_at = now(), switched_by = null, freeze_at = null, unfreeze_at = null,
             note = left('Fees moved to Eternity Finance ' || to_char(now() at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI') || ' (books ' || v_state || ')', 300)
       where school_id = s;
      update fin.fee_ct_run set switched_at = now() where school_id = s;
      update fees.fee_payment set fin_voucher_id = 0 where school_id = s and fin_voucher_id is null;
      perform set_config('fees.archive_write', '', true);
      -- 9. queued callbacks complete in Finance
      n := fees.freeze_replay(s);
      v_log := v_log || jsonb_build_object('school', s, 'result', 'switched', 'books', v_state, 'callbacks', n, 'import', r - 'more');
    exception when others then
      get stacked diagnostics v_err = message_text;
      -- nothing of this school changed (its work was undone with the block); lift its freeze now, its queued callbacks complete in CampusTwin
      update fees.cutover set freeze_at = null, unfreeze_at = null,
             frozen_note = left(coalesce(frozen_note, '') || ' (cut-over failed ' || to_char(now() at time zone 'Asia/Kolkata', 'DD Mon HH24:MI') || ')', 300)
       where school_id = s and source = 'ct';
      perform fees.freeze_replay(s);
      v_log := v_log || jsonb_build_object('school', s, 'result', 'FAILED, left on CampusTwin', 'error', left(v_err, 1500));
    end;
  end loop;
  raise notice 'fee cut-over: %', v_log;
end $$;

commit;
notify pgrst, 'reload schema';
