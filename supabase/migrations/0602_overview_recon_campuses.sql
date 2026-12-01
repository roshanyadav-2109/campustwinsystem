-- 0602 Institution overview (LINK-E) fix: the fee reconciliation says how many campuses it compared, so a Finance book
-- that no campus posts to shows "Not compared" instead of a match. Same function as 0600 otherwise.
begin;

-- ============================================================ Finance
-- Cash and bank, receivables and payables (balances today), income and expense this month and this financial year,
-- drafts waiting for approval and, when the fees link is on, the fee posting reconciliation of the last 30 days.
create or replace function fin.mgmt_summary(p_orgs uuid[], p_fee_recon boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; m date; fy date; r jsonb; v_org uuid; v_s bigint[];
        v_days int := 0; v_diff numeric := 0; v_wait int := 0; v_unsent int := 0; v_campuses int := 0;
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
        v_wait := v_wait + (select count(*) from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'draft'
                             where l.org_id = v_org and l.link_key = 'campustwin_finance_fees');
        v_unsent := v_unsent + (select count(*) from core.link_event e where e.account_id = core.account_of_org(v_org) and e.kind in ('fee.invoice_changed', 'fee.paid')
                                 and e.school_id = any(v_s) and e.status in ('pending', 'dead'));
      end if;
    end loop;
    r := r || jsonb_build_object('fee_recon', jsonb_build_object('days', 30, 'campuses', v_campuses, 'days_off', v_days, 'difference', v_diff, 'waiting', v_wait, 'unsent', v_unsent));
  end if;
  return r;
end $$;

revoke all on function fin.mgmt_summary(uuid[], boolean) from public, anon, authenticated, service_role;

commit;
notify pgrst, 'reload schema';
