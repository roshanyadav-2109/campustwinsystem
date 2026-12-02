-- Self-test for 0679 (overview fee reconciliation compares bills per campus). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_f uuid[]; r jsonb;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  select array_agg(x) into v_f from core.account_orgs(v_acc, 'finance') x;
  r := fin.mgmt_summary(v_f, true) -> 'fee_recon';
  if r is null or not (r ? 'invoices_missing') or jsonb_typeof(r -> 'invoice_campuses') <> 'array' then raise exception 'FAIL: shape %', r; end if;
  -- the demo state before the backfill: some campus has bills Finance never received
  if (r ->> 'invoices')::int > 0 and (r ->> 'invoices_missing')::int = 0 and exists (
       select 1 from fees.fee_invoice i where i.school_id in (select core.account_schools(v_acc)) and i.status <> 'cancelled'
          and not exists (select 1 from core.link_fin_fee_line fl where fl.invoice_id = i.id)
          and exists (select 1 from fees.fee_invoice_line l where l.invoice_id = i.id and l.amount > 0 and not l.waived)) then
    raise exception 'FAIL: unsent bills not counted %', r;
  end if;
  raise notice 'test-0679 OK %', r - 'invoice_campuses';
end $$;
