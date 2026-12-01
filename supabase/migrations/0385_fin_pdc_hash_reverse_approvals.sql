-- 0385 (Fable M4, M5, Low): Finance.
--  M4  fin._pdc_mature: the approval limit is checked on the cumulative amount (posted payments to the same party on the cheque
--      date plus this cheque), the way fin.post_voucher adds them up, and with the rule itself (a system job has no signed-in
--      person, so the role-checked fin.approval_needed answered "no"). Over the limit the payment stays a draft for approval.
--  M5  fin._voucher_hash also covers voucher_tax, voucher_item_tax and voucher_item.fc_amount, so a held voucher cannot be
--      changed in those after it was approved. Open approvals get the new hash.
--  Low fin.journal_reverse no longer posts as a system posting: a reversal that credits bank or cash meets the same approval rule.

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); d2 text;
begin
  d2 := replace(d, p_find, p_repl);
  if d2 = d then raise exception 'patch did not apply to %', p_sig; end if;
  execute d2;
end $$;

select pg_temp._patch('fin._pdc_mature(bigint)', 'coalesce(fin.approval_needed(c.org_id, ''payment'', c.amount), false)',
  'coalesce((select r.needed from fin._approval_rule(c.org_id, ''payment'', c.amount + coalesce((select sum(p.amount) from fin.voucher p where p.org_id = c.org_id and p.kind = ''payment'' and p.status = ''posted'' and p.party_id = c.party_id and p.date = c.cheque_date and p.id <> v_id), 0)) r), false)');

select pg_temp._patch('fin._voucher_hash(bigint)', 'i.tax_rate, i.amount, i.cost_centre_id)', 'i.tax_rate, i.amount, i.cost_centre_id, i.fc_amount)');
select pg_temp._patch('fin._voucher_hash(bigint)', 'from fin.allocation a where a.voucher_id = p_voucher)))',
  E'from fin.allocation a where a.voucher_id = p_voucher),\n'
  || E'    (select coalesce((to_jsonb(t) - array[''itc_journal_id'', ''rcm_journal_id'', ''tds_journal_id'', ''irn'', ''ack_no'', ''ack_date'', ''einvoice_qr''])::text, '''') from fin.voucher_tax t where t.voucher_id = p_voucher),\n'
  || E'    (select coalesce(string_agg(concat_ws(''|'', x.line_no, x.hsn_sac, x.uqc, x.category, x.rcm_rate), '';'' order by x.line_no), '''') from fin.voucher_item_tax x where x.voucher_id = p_voucher)))');

-- approvals still waiting (or approved and unused) carry the hash of the voucher as it stands now
update fin.approval a set payload = jsonb_set(a.payload, '{hash}', to_jsonb(fin._voucher_hash((a.payload ->> 'voucher')::bigint)))
 where a.used_at is null and a.status in ('pending', 'approved') and a.payload ? 'voucher' and a.payload ? 'hash';

select pg_temp._patch('fin.journal_reverse(bigint)', E'  perform set_config(''fin.system'', ''1'', true);\n  v_r := fin.post_voucher(v_new);', E'  v_r := fin.post_voucher(v_new);   -- the same approval rule as any journal: a reversal that credits bank can be held');
