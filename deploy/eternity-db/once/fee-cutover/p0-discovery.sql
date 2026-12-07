-- Fee merge P0 (plan section 7): live-data checks before any wave. READ ONLY: every statement is a select; run it in a read-only transaction:
--   ssh root@62.72.29.5 'docker exec -i eternity-db psql -U postgres -d postgres -X -v ON_ERROR_STOP=1' < p0-discovery.sql > p0-<date>.txt
-- (or against the sandbox first: eternity-sbx-db). Needs 0867 for the books state; before 0867 the first query's books column is left out.
-- Each block prints one result; anything other than an empty result or zero in the "must be 0" columns is a decision for the owner or a
-- clean-up for the school before its wave (README.md, "P0").
begin transaction read only;
set local statement_timeout = '600s';

\echo '== 1. every school: edition, Finance books, books state (L link / N nightly / B Basic), sizes'
select s.id, s.slug, s.name, coalesce(s.institution_type, 'school') edition, s.is_sample, s.university_id,
       fees.school_source(s.id) source, fees._fin_org(s.id) fin_org,
       case when fees._fin_org(s.id) is null then null else fin._fee_ct_state(fees._fin_org(s.id), s.id) end books,
       core.link_on_school(s.id, 'campustwin_finance_fees') link_on,
       (select count(*) from public.student st where st.school_id = s.id) students,
       (select count(*) from fees.fee_invoice i where i.school_id = s.id) bills,
       (select count(*) from fees.fee_invoice_line l join fees.fee_invoice i on i.id = l.invoice_id where i.school_id = s.id) bill_lines,
       (select count(*) from fees.fee_payment p where p.school_id = s.id) payment_rows,
       (select count(*) from fees.receipt_group g where g.school_id = s.id) combined_receipts,
       (select count(*) from fees.payment_order o where o.school_id = s.id) online_orders,
       (select count(*) from fees.fee_letter_request l where l.school_id = s.id) letters,
       (select count(*) from fees.invoice_sponsor x where x.school_id = s.id) sponsor_shares,
       (select count(*) from fees.cash_day d where d.school_id = s.id) day_closes
  from public.school s order by s.id;

\echo '== 2. institution accounts with more than one set of Finance books, and schools with no Finance books to go to (must be decided)'
select a.id account, a.name, (select count(*) from core.account_orgs(a.id, 'finance')) finance_orgs,
       (select string_agg(x::text, ', ') from core.account_schools(a.id) x where fees._fin_org(x) is null) schools_without_books
  from core.institution_account a
 where (select count(*) from core.account_orgs(a.id, 'finance')) > 1
    or exists (select 1 from core.account_schools(a.id) x where fees._fin_org(x) is null);

\echo '== 3. collisions inside one set of books (must be 0 or accepted): receipt numbers of two campuses, admission numbers of a campus'
select fees._fin_org(p.school_id) fin_org, p.receipt_no, count(distinct p.school_id) campuses
  from fees.fee_payment p where fees._fin_org(p.school_id) is not null
 group by 1, 2 having count(distinct p.school_id) > 1 limit 200;
select s.school_id, upper(btrim(s.admission_no)) adm, count(*) students from public.student s group by 1, 2 having count(*) > 1 limit 200;
select h.school_id, lower(btrim(h.name)) head, count(*) heads from fees.fee_head h group by 1, 2 having count(*) > 1;

\echo '== 4. Finance already holding fees of campus students (Finance Basic used before the move): must be 0 per school'
select p.campus_school_id school, count(distinct d.id) demands, count(distinct r.id) receipts
  from fin.payer p left join fin.fee_demand d on d.payer_id = p.id left join fin.fee_receipt r on r.payer_id = p.id
 where p.campus_school_id is not null and (d.id is not null or r.id is not null)
 group by 1;

\echo '== 5. to drain before the freeze (must be 0 on the morning): approvals, concessions, letters, orders the bank confirms, link events'
select s.id school,
       (select count(*) from fees.fee_approval a where a.school_id = s.id and a.status = 'pending') approvals,
       (select count(*) from fees.student_concession c where c.school_id = s.id and c.status = 'pending') concessions,
       (select count(*) from fees.fee_letter_request l where l.school_id = s.id and l.status = 'pending') letters,
       (select count(*) from fees.payment_order o where o.school_id = s.id and o.status = 'pending') orders_pending,
       (select count(*) from fees.payment_order o where o.school_id = s.id and o.status = 'review') orders_in_review,
       (select count(*) from core.link_event e where e.school_id = s.id and e.kind like 'fee.%' and e.status in ('pending', 'dead')) link_events,
       (select count(*) from fees.fee_payment p where p.school_id = s.id and p.fin_voucher_id is null and not coalesce(p.is_test, false)
         and coalesce(p.kind, 'payment') not in ('credit_in', 'credit_out') and not core.link_on_school(s.id, 'campustwin_finance_fees')
         and exists (select 1 from fin.settings x where x.org_id = s.org_id)) unposted_by_nightly
  from public.school s order by s.id;

\echo '== 6. data the state-based import cannot match (must be 0, or fixed in CampusTwin first)'
select i.school_id, count(*) filter (where i.status <> 'cancelled' and i.status <> public.fee_status(i.amount, coalesce(i.paid_amount, 0))) status_vs_amounts,
       count(*) filter (where i.status <> 'cancelled' and coalesce(i.paid_amount, 0)
                         <> coalesce((select sum(case when p.is_refund then -p.amount else p.amount end) from fees.fee_payment p where p.invoice_id = i.id), 0)) paid_vs_rows,
       count(*) filter (where i.status = 'cancelled'
                         and coalesce((select sum(case when p.is_refund then -p.amount else p.amount end) from fees.fee_payment p where p.invoice_id = i.id), 0) <> 0) cancelled_with_money,
       count(*) filter (where coalesce(i.paid_amount, 0) < 0) negative_paid
  from fees.fee_invoice i group by i.school_id order by 1;
select p.school_id, p.mode, count(*) rows from fees.fee_payment p
 where p.mode not in ('cash', 'upi', 'card', 'bank', 'cheque', 'dd', 'loan', 'online', 'credit') group by 1, 2;
select g.school_id, g.provider, g.mode, g.active from fees.payment_gateway g
 where g.provider not in ('test', 'razorpay', 'payu', 'cashfree', 'easebuzz', 'ccavenue', 'hdfc');
select d.school_id, d.staff_id, count(*) day_closes_without_login from fees.cash_day d
 where not exists (select 1 from public.person_membership pm where pm.staff_id = d.staff_id) group by 1, 2;
select g.school_id, g.id group_id, count(distinct coalesce(p.status, 'valid')) states from fees.receipt_group g join fees.fee_payment p on p.group_id = g.id
 group by 1, 2 having count(distinct coalesce(p.status, 'valid')) > 1;

\echo '== 7. database functions that still read CampusTwin fee tables directly (NIRF and other reports): check each reads fees.bill / fees.money'
select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' fn,
       position('fees.fee_invoice' in p.prosrc) > 0 reads_invoices, position('fees.fee_payment' in p.prosrc) > 0 reads_payments
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public', 'app', 'acad', 'exam', 'ops', 'comms', 'core')
   and (p.prosrc like '%fees.fee_invoice%' or p.prosrc like '%fees.fee_payment%')
 order by 1;

\echo '== 8. size of the biggest schools (timing of the import: about one part of 2,000 students per call)'
select i.school_id, count(*) bills, count(distinct i.student_id) students from fees.fee_invoice i group by 1 order by 2 desc limit 20;

rollback;
