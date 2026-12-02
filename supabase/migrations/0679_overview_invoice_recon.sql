-- 0679 Institution overview: the fee reconciliation also compares BILLS, not only the last 30 days of cash.
-- Before: "Reconciled" while no invoice of two Westbridge campuses had ever reached Finance (only daily collections were compared).
-- Now fin.mgmt_summary's fee_recon adds, for every campus posting to these books: invoices (CampusTwin bills with a non-zero net),
-- invoices_missing (bills Finance does not hold at the same net) and invoice_gap (the rupee difference), with a per-campus list.
-- The overview shows "Not reconciled" with the gap. Rebased on LIVE (0602).

begin;

CREATE OR REPLACE FUNCTION fin.mgmt_summary(p_orgs uuid[], p_fee_recon boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t date := (now() at time zone 'Asia/Kolkata')::date; m date; fy date; r jsonb; v_org uuid; v_s bigint[];
        v_days int := 0; v_diff numeric := 0; v_wait int := 0; v_unsent int := 0; v_campuses int := 0; v_inv jsonb := '[]'::jsonb; v_inv_missing int := 0; v_inv_total int := 0; v_inv_gap numeric := 0;
begin
  if p_orgs is null or cardinality(p_orgs) = 0 or cardinality(p_orgs) > 20 then return null; end if;
  m := date_trunc('month', t)::date;
  fy := make_date(case when extract(month from t) >= 4 then extract(year from t)::int else extract(year from t)::int - 1 end, 4, 1);
  select jsonb_build_object(
    'books', cardinality(p_orgs),
    'cash', coalesce(sum(g.debit - g.credit) filter (where a.account_type = 'cash'), 0),
    'bank', coalesce(sum(g.debit - g.credit) filter (where a.account_type = 'bank'), 0),
    'receivable', coalesce(sum(g.debit - g.credit) filter (where a.account_type = 'receivable'), 0),
    'payable', coalesce(sum(g.credit - g.debit) filter (where a.account_type = 'payable'), 0),
    'income_month', coalesce(sum(g.credit - g.debit) filter (where a.root_type = 'income' and g.date >= m), 0),
    'expense_month', coalesce(sum(g.debit - g.credit) filter (where a.root_type = 'expense' and g.date >= m), 0),
    'income_ytd', coalesce(sum(g.credit - g.debit) filter (where a.root_type = 'income'), 0),
    'expense_ytd', coalesce(sum(g.debit - g.credit) filter (where a.root_type = 'expense'), 0),
    'fy_start', fy)
  into r
  from fin.gl_entry g join fin.account a on a.id = g.account_id
  where g.org_id = any(p_orgs) and g.date <= t
    and (a.account_type in ('cash', 'bank', 'receivable', 'payable')
         or (a.root_type in ('income', 'expense') and g.date >= fy and not coalesce(g.is_closing, false)));
  r := r || jsonb_build_object(
    'drafts', (select count(*) from fin.voucher v where v.org_id = any(p_orgs) and v.status = 'draft'),
    'linked_drafts', (select count(*) from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'draft' where l.org_id = any(p_orgs)));
  if p_fee_recon then
    foreach v_org in array p_orgs loop
      v_s := fin._link_my_schools(v_org);
      if cardinality(v_s) > 0 then
        v_campuses := v_campuses + cardinality(v_s);
        select v_days + count(*) filter (where d.diff <> 0), v_diff + coalesce(sum(abs(d.diff)), 0) into v_days, v_diff
          from (select (coalesce(c.collected, 0) - coalesce(c.refunded, 0)) - (coalesce(f.collected, 0) - coalesce(f.refunded, 0)) as diff
                  from (select x.day, sum(x.collected) collected, sum(x.refunded) refunded
                          from unnest(v_s) sid cross join lateral fees.link_fee_day_totals(sid, t - 30, t) x group by x.day) c
                  full join (select l.doc_date as day, sum(l.amount) filter (where l.measure = 'collected') collected, sum(l.amount) filter (where l.measure = 'refunded') refunded
                               from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'posted'
                              where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.doc_date between t - 30 and t
                              group by l.doc_date) f on f.day = c.day) d;
        -- 0679: every bill, not only the last 30 days of cash: per campus, how many CampusTwin invoices Finance does not hold as they are
        select v_inv || coalesce(jsonb_agg(jsonb_build_object('school_id', z.sid, 'campus', (select sc.name from public.school sc where sc.id = z.sid),
                                  'invoices', z.n, 'missing', z.miss, 'gap', z.gap)) filter (where z.n > 0), '[]'::jsonb),
               v_inv_missing + coalesce(sum(z.miss), 0), v_inv_total + coalesce(sum(z.n), 0), v_inv_gap + coalesce(sum(z.gap), 0)
          into v_inv, v_inv_missing, v_inv_total, v_inv_gap
          from (select sid, count(*) filter (where c.net <> 0) n,
                       count(*) filter (where c.net <> coalesce(h.held, 0)) miss,
                       coalesce(sum(abs(c.net - coalesce(h.held, 0))), 0) gap
                  from unnest(v_s) sid
                  cross join lateral fees.link_invoice_nets(sid, date '2000-01-01', t) c
                  left join lateral (select sum(case when fl.key = 'concession' then -fl.amount else fl.amount end) held
                                       from core.link_fin_fee_line fl where fl.org_id = v_org and fl.invoice_id = c.invoice_id) h on true
                 group by sid) z;
        v_wait := v_wait + (select count(*) from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'draft'
                             where l.org_id = v_org and l.link_key = 'campustwin_finance_fees');
        v_unsent := v_unsent + (select count(*) from core.link_event e where e.account_id = core.account_of_org(v_org) and e.kind in ('fee.invoice_changed', 'fee.paid')
                                 and e.school_id = any(v_s) and e.status in ('pending', 'dead'));
      end if;
    end loop;
    r := r || jsonb_build_object('fee_recon', jsonb_build_object('days', 30, 'campuses', v_campuses, 'days_off', v_days, 'difference', v_diff, 'waiting', v_wait, 'unsent', v_unsent,
      'invoices', v_inv_total, 'invoices_missing', v_inv_missing, 'invoice_gap', v_inv_gap, 'invoice_campuses', v_inv));
  end if;
  return r;
end $function$;

revoke all on function fin.mgmt_summary(uuid[], boolean) from public, anon, authenticated, service_role;

commit;
