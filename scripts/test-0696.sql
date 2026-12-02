-- Self-test for 0696 (bounce/cancel reversals are not refunds in the fee reconciliation). Rolled back; raises on failure.
do $$
declare v_acc uuid; v_f uuid[]; r jsonb; t record; v_real numeric; v_rev numeric;
begin
  select o.account_id into v_acc from public.school s join core.organisation o on o.id = s.org_id where s.id = 14;
  -- CampusTwin day totals: refunded = real refunds only; reversals net off collected
  for t in select * from fees.link_fee_day_totals(14, date '2020-01-01', date '2100-01-01') loop
    select coalesce(sum(p.amount) filter (where p.is_refund and p.kind not in ('bounce', 'cancel')), 0),
           coalesce(sum(p.amount) filter (where p.is_refund and p.kind in ('bounce', 'cancel')), 0)
      into v_real, v_rev
      from fees.fee_payment p where p.school_id = 14 and p.paid_on = t.day and not coalesce(p.is_test, false) and coalesce(p.fin_voucher_id, 0) = 0;
    if t.refunded <> v_real then raise exception 'FAIL: refunded % <> real refunds % on %', t.refunded, v_real, t.day; end if;
    if t.collected <> (select coalesce(sum(p.amount) filter (where not p.is_refund), 0) from fees.fee_payment p
                        where p.school_id = 14 and p.paid_on = t.day and not coalesce(p.is_test, false) and coalesce(p.fin_voucher_id, 0) = 0) - v_rev then
      raise exception 'FAIL: collected not net of reversals on %', t.day; end if;
  end loop;
  select array_agg(x) into v_f from core.account_orgs(v_acc, 'finance') x;
  r := fin.mgmt_summary(v_f, true) -> 'fee_recon';
  if r is null or (r ->> 'days_off')::int <> 0 then raise exception 'FAIL: days still differ %', r - 'invoice_campuses'; end if;
  raise notice 'test-0696 OK %', r - 'invoice_campuses';
end $$;
