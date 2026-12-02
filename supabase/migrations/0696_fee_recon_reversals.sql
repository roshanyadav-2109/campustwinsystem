-- 0696 Fee reconciliation: a cheque bounce or a receipt cancel is a REVERSAL of the original receipt, not a refund.
-- Before: CampusTwin day totals counted the bounce/cancel row (is_refund = true) as a refund, while Finance books it as a reversal of the
-- receipt, so the Institution overview showed "1 days differ". Now both sides net the reversal off the collected money on the day it happened
-- (Finance: measures 'collected' + 'reversal', which is negative); "refunded" holds only real refunds on both sides.
-- Rebased on the LIVE definitions of fees.link_fee_day_totals, fin.link_fee_recon and fin.mgmt_summary (0679).

begin;

CREATE OR REPLACE FUNCTION fees.link_fee_day_totals(p_school bigint, p_from date, p_to date)
 RETURNS TABLE(day date, collected numeric, refunded numeric, n integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.paid_on,
         coalesce(sum(p.amount) filter (where not coalesce(p.is_refund, false)), 0)
           - coalesce(sum(p.amount) filter (where coalesce(p.is_refund, false) and p.kind in ('bounce', 'cancel')), 0),
         coalesce(sum(p.amount) filter (where coalesce(p.is_refund, false) and coalesce(p.kind, 'refund') not in ('bounce', 'cancel')), 0),
         count(*)::int
    from fees.fee_payment p
   where p.school_id = p_school and p.paid_on between p_from and p_to and not coalesce(p.is_test, false) and coalesce(p.fin_voucher_id, 0) = 0
     and (p.reversal_of is null or not exists (select 1 from fees.fee_payment o where o.id = p.reversal_of and coalesce(o.fin_voucher_id, 0) > 0))
   group by p.paid_on
$function$;

revoke all on function fees.link_fee_day_totals(bigint, date, date) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION fin.link_fee_recon(p_org uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_schools bigint[] := fin._link_my_schools(p_org); v_from date := coalesce(p_from, fin.today() - 30); v_to date := coalesce(p_to, fin.today());
begin
  if not coalesce(fin.has_role(p_org, 'viewer'), false) then return null; end if;
  if v_to - v_from > 370 then v_from := v_to - 370; end if;
  return jsonb_build_object('from', v_from, 'to', v_to,
    'campuses', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name)) from public.school s where s.id = any(v_schools)), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'ct_collected', d.ctc, 'fin_collected', d.fc, 'ct_refunded', d.ctr, 'fin_refunded', d.fr,
                                                        'diff', (d.ctc - d.ctr) - (d.fc - d.fr)) order by d.day desc)
       from (select coalesce(c.day, f.day) as day, coalesce(c.collected, 0) ctc, coalesce(c.refunded, 0) ctr, coalesce(f.collected, 0) fc, coalesce(f.refunded, 0) fr
               from (select t.day, sum(t.collected) collected, sum(t.refunded) refunded
                       from unnest(v_schools) sid cross join lateral fees.link_fee_day_totals(sid, v_from, v_to) t group by t.day) c
               full join (select l.doc_date as day, sum(l.amount) filter (where l.measure in ('collected', 'reversal')) collected, sum(l.amount) filter (where l.measure = 'refunded') refunded
                            from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'posted'
                           where l.org_id = p_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.doc_date between v_from and v_to
                           group by l.doc_date) f on f.day = c.day) d), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_id', x.invoice_id, 'title', x.title, 'created_on', x.created_on,
                                                            'ct_net', x.net, 'fin_net', x.fin, 'diff', x.net - x.fin) order by x.created_on desc, x.invoice_id desc)
       from (select n.invoice_id, n.title, n.created_on, n.net,
                    coalesce((select sum(case when f.key = 'concession' then -f.amount else f.amount end) from core.link_fin_fee_line f
                               where f.org_id = p_org and f.invoice_id = n.invoice_id), 0) fin
               from unnest(v_schools) sid cross join lateral fees.link_invoice_nets(sid, v_from, v_to) n) x
      where x.net <> x.fin limit 200), '[]'::jsonb),
    'waiting', (select count(*) from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'draft'
                 where l.org_id = p_org and l.link_key = 'campustwin_finance_fees'),
    'unsent', (select count(*) from core.link_event e where e.account_id = core.account_of_org(p_org) and e.kind in ('fee.invoice_changed', 'fee.paid')
                 and e.school_id = any(v_schools) and e.status in ('pending', 'dead')));
end $function$;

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
                  full join (select l.doc_date as day, sum(l.amount) filter (where l.measure in ('collected', 'reversal')) collected, sum(l.amount) filter (where l.measure = 'refunded') refunded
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

revoke all on function fin.link_fee_recon(uuid, date, date) from public, anon;
revoke all on function fin.mgmt_summary(uuid[], boolean) from public, anon, authenticated, service_role;

commit;
