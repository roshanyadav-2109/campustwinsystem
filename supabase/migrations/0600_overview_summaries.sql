-- 0600 Institution overview (LINK-E): one small read-only summary function per product.
-- Counts and totals only (no names, e-mails, phones or ids of people). Each takes the ids of its own organisations or
-- campuses and reads only its own schema. They are internal: revoked from every API role. The CampusTwin screen
-- (public.institution_overview, 0601) and the console (core.console_account_overview, 0601) call them after
-- checking who is asking, the account, the subscription and the link switches.
begin;

-- ============================================================ CampusTwin: students and academics
-- Students, enrolment by programme (colleges, universities) or class (schools) this year, attendance (30 days),
-- results pass % (published marks this year at 35% or more) and fees (billed, collected, dues, overdue).
create or replace function acad.mgmt_summary(p_schools bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; v_years bigint[]; r jsonb;
begin
  if p_schools is null or cardinality(p_schools) = 0 or cardinality(p_schools) > 50 then return null; end if;
  select coalesce(array_agg(y.id), '{}') into v_years from public.academic_year y where y.school_id = any(p_schools) and y.is_current;
  select jsonb_build_object(
    'campuses', cardinality(p_schools),
    'students', (select count(*) from public.student s where s.school_id = any(p_schools) and coalesce(s.status, 'active') = 'active'),
    'enrolment', (select coalesce(jsonb_agg(jsonb_build_object('name', z.name, 'students', z.n) order by z.n desc, z.name), '[]'::jsonb)
                  from (select coalesce(p.name, c.name) as name, count(distinct e.student_id) n
                          from public.student_enrollment e
                          join public.section sc on sc.id = e.section_id
                          join public.class c on c.id = sc.class_id
                          left join public.programme p on p.id = c.programme_id
                         where e.academic_year_id = any(v_years) and coalesce(e.status, 'active') = 'active'
                         group by 1 order by 2 desc limit 40) z),
    'attendance_30d', (select round(100.0 * count(*) filter (where a.status in ('present', 'late')) / nullif(count(*) filter (where a.status <> 'holiday'), 0), 1)
                       from acad.attendance_record a where a.school_id = any(p_schools) and a.on_date > t - 30 and a.on_date <= t),
    'results', (select jsonb_build_object(
                  'marks', count(*),
                  'pass_pct', round(100.0 * count(*) filter (where 100.0 * m.marks_obtained / x.max_marks >= 35) / nullif(count(*), 0), 1),
                  'average_pct', round(avg(100.0 * m.marks_obtained / x.max_marks), 1))
                from exam.assessment x join exam.mark m on m.assessment_id = x.id
               where x.school_id = any(p_schools) and x.academic_year_id = any(v_years) and x.is_published and x.max_marks > 0
                 and not coalesce(m.is_absent, false) and not coalesce(m.is_exempt, false) and m.marks_obtained is not null),
    'fees', (select jsonb_build_object(
               'billed_year', coalesce(sum(i.amount), 0),
               'collected_year', coalesce(sum(coalesce(i.paid_amount, 0)), 0),
               'collected_pct', round(100.0 * sum(coalesce(i.paid_amount, 0)) / nullif(sum(i.amount), 0), 1),
               'dues', coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0), 0)), 0),
               'overdue', coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0), 0)) filter (where i.due_date < t), 0),
               'overdue_90', coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0), 0)) filter (where i.due_date < t - 90), 0))
             from fees.fee_invoice i where i.school_id = any(p_schools) and i.academic_year_id = any(v_years) and i.status <> 'cancelled'),
    'collected_month', coalesce((select sum(case when p.is_refund then -p.amount else p.amount end) from fees.fee_payment p
                                  where p.school_id = any(p_schools) and not coalesce(p.is_test, false) and p.paid_on >= date_trunc('month', t)::date and p.paid_on <= t), 0)
  ) into r;
  return r;
end $$;

-- ============================================================ Operations (CampusTwin campuses)
create or replace function ops.mgmt_summary(p_schools bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; m date := date_trunc('month', (now() at time zone 'Asia/Kolkata')::date)::date; r jsonb;
begin
  if p_schools is null or cardinality(p_schools) = 0 or cardinality(p_schools) > 50 then return null; end if;
  select jsonb_build_object(
    'hostel', (select jsonb_build_object('hostels', (select count(*) from ops.hostel h where h.school_id = any(p_schools)),
                 'beds', coalesce((select sum(rm.beds) from ops.hostel_room rm where rm.school_id = any(p_schools)), 0),
                 'occupied', (select count(*) from ops.hostel_allocation a where a.school_id = any(p_schools) and a.from_date <= t and (a.to_date is null or a.to_date >= t)))),
    'mess', (select jsonb_build_object('month', m,
                 'bills', count(*) filter (where b.month = m), 'amount', coalesce(sum(b.amount) filter (where b.month = m), 0),
                 'posted', count(*) filter (where b.month = m and b.posted_at is not null),
                 'last_month_bills', count(*) filter (where b.month = (m - interval '1 month')::date),
                 'last_month_amount', coalesce(sum(b.amount) filter (where b.month = (m - interval '1 month')::date), 0))
             from ops.mess_bill b where b.school_id = any(p_schools) and b.month >= (m - interval '1 month')::date and coalesce(b.status, '') <> 'cancelled'),
    'transport', (select jsonb_build_object('riders', count(distinct st.student_id), 'routes', count(distinct st.route_id))
                  from ops.student_transport st join public.academic_year y on y.id = st.academic_year_id and y.is_current
                 where st.school_id = any(p_schools) and st.is_active),
    'maintenance', (select jsonb_build_object('open', count(*), 'overdue', count(*) filter (where r.sla_due_at < now()))
                    from ops.maintenance_request r where r.school_id = any(p_schools) and r.status in ('new', 'assigned', 'in_progress', 'on_hold')),
    'work_orders', (select jsonb_build_object('open', count(*), 'overdue', count(*) filter (where w.due_at < now()))
                    from ops.work_order w where w.school_id = any(p_schools) and w.status in ('open', 'assigned', 'in_progress', 'on_hold')),
    'stock', (select jsonb_build_object('items', count(*), 'below_reorder', count(*) filter (where i.min_stock > 0 and coalesce(i.stock, 0) <= i.min_stock))
              from ops.inventory_item i where i.school_id = any(p_schools) and coalesce(i.active, true))
  ) into r;
  return r;
end $$;

-- ============================================================ HR
-- Headcount today, attendance today by status, people on approved leave today, the latest payroll run (cost) and
-- statutory dues not yet covered by a challan (last 12 closed months; overdue once past the 15th, TDS the 7th).
create or replace function hr.mgmt_summary(p_orgs uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := hr.today(); m date := date_trunc('month', hr.today())::date; v_run date; r jsonb;
begin
  if p_orgs is null or cardinality(p_orgs) = 0 or cardinality(p_orgs) > 20 then return null; end if;
  select max(x.month) into v_run from hr.payroll_run x where x.org_id = any(p_orgs) and x.reversed_at is null and not coalesce(x.projected, false)
     and x.status <> 'draft' and x.month >= (m - interval '3 months')::date;
  with liab as (
    select l.month, k.kind, sum(k.amt) amt
      from hr.stat_ledger l
      cross join lateral (values ('pf', coalesce(l.pf_ee, 0) + coalesce(l.vpf, 0) + coalesce(l.eps_er, 0) + coalesce(l.epf_er, 0) + coalesce(l.edli_er, 0) + coalesce(l.pf_admin, 0)),
                                 ('esi', coalesce(l.esi_ee, 0) + coalesce(l.esi_er, 0)), ('pt', coalesce(l.pt, 0)),
                                 ('lwf', coalesce(l.lwf_ee, 0) + coalesce(l.lwf_er, 0)), ('tds', coalesce(l.tds, 0))) k(kind, amt)
     where l.org_id = any(p_orgs) and l.month >= (m - interval '12 months')::date and l.month < m
     group by 1, 2),
  paid as (
    select coalesce(c.period, date_trunc('month', c.paid_on)::date) as month, c.kind, sum(coalesce(c.amount, 0)) amt
      from hr.challan c where c.org_id = any(p_orgs) and c.void_at is null and c.kind <> 'tds'
       and coalesce(c.period, c.paid_on) >= (m - interval '13 months')::date group by 1, 2
    union all
    select a.month, 'tds', sum(a.amount) from hr.challan_alloc a where a.org_id = any(p_orgs) and a.month >= (m - interval '12 months')::date group by 1),
  due as (
    select l.kind, l.month, greatest(l.amt - coalesce((select sum(p.amt) from paid p where p.month = l.month and p.kind = l.kind), 0), 0) as left_amt,
           (l.month + interval '1 month')::date + case when l.kind = 'tds' then 6 else 14 end as due_on
      from liab l)
  select jsonb_build_object(
    'headcount', (select coalesce(sum(hr._active_count(o, t)), 0) from unnest(p_orgs) o),
    'attendance_today', coalesce((select jsonb_object_agg(z.status, z.n) from (select a.status, count(*) n from hr.attendance a
                                   where a.org_id = any(p_orgs) and a.day = t group by 1) z), '{}'::jsonb),
    'on_leave_today', (select count(distinct d.employee_id) from hr.leave_day d join hr.leave_request q on q.id = d.request_id and q.status = 'approved'
                        where d.org_id = any(p_orgs) and d.day = t),
    'leave_pending', (select count(*) from hr.leave_request q where q.org_id = any(p_orgs) and q.status = 'pending'),
    'payroll', (select jsonb_build_object('month', v_run, 'this_month', v_run = m, 'employees', coalesce(sum(x.employee_count), 0),
                  'gross', coalesce(sum(x.total_gross), 0), 'net', coalesce(sum(x.total_net), 0), 'cost', coalesce(sum(coalesce(x.employer_cost_amount, x.total_gross)), 0),
                  'paid', bool_and(x.status = 'paid'))
                from hr.payroll_run x where v_run is not null and x.org_id = any(p_orgs) and x.month = v_run and x.reversed_at is null and not coalesce(x.projected, false)),
    'statutory', jsonb_build_object(
       'pending', coalesce((select sum(d.left_amt) from due d), 0),
       'overdue', coalesce((select sum(d.left_amt) from due d where d.due_on < t), 0),
       'by_kind', coalesce((select jsonb_object_agg(k.kind, k.amt) from (select d.kind, sum(d.left_amt) amt from due d group by 1 having sum(d.left_amt) > 0) k), '{}'::jsonb),
       'months', (select count(distinct d.month) from due d where d.left_amt > 0))
  ) into r;
  return r;
end $$;

-- ============================================================ Finance
-- Cash and bank, receivables and payables (balances today), income and expense this month and this financial year,
-- drafts waiting for approval and, when the fees link is on, the fee posting reconciliation of the last 30 days.
create or replace function fin.mgmt_summary(p_orgs uuid[], p_fee_recon boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; m date; fy date; r jsonb; v_org uuid; v_s bigint[];
        v_days int := 0; v_diff numeric := 0; v_wait int := 0; v_unsent int := 0;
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
    r := r || jsonb_build_object('fee_recon', jsonb_build_object('days', 30, 'days_off', v_days, 'difference', v_diff, 'waiting', v_wait, 'unsent', v_unsent));
  end if;
  return r;
end $$;

-- ============================================================ Desk
-- Open requests by product inbox and SLA overdue. Confidential, anonymous, committee and grievance cases are left
-- out completely (not even counted), as are merged and redacted tickets.
create or replace function desk.mgmt_summary(p_orgs uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_orgs is null or cardinality(p_orgs) = 0 or cardinality(p_orgs) > 20 then return null; end if;
  with tk as (
    select t.id, t.org_id, t.team_id, t.status, t.created_at,
           (t.resolve_breached_at is not null or t.respond_breached_at is not null
            or (t.paused_at is null and (t.resolve_due < now() or (t.first_response_at is null and t.respond_due < now())))) as late
      from desk.ticket t
     where t.org_id = any(p_orgs) and t.status not in ('resolved', 'closed') and t.merged_into is null
       and not t.confidential and not t.anonymous and t.redacted_at is null and t.committee_id is null and t.kind <> 'grievance'
       and not exists (select 1 from desk.ticket_type ty where ty.org_id = t.org_id and ty.id = t.type_id and ty.confidential))
  select jsonb_build_object(
    'open', (select count(*) from tk),
    'overdue', (select count(*) from tk where tk.late),
    'new_7d', (select count(*) from tk where tk.created_at > now() - interval '7 days'),
    'by_inbox', coalesce((select jsonb_agg(jsonb_build_object('product', z.product, 'open', z.n, 'overdue', z.late) order by z.n desc, z.product)
       from (select coalesce(l.product, 'desk') product, count(distinct tk.id) n, count(distinct tk.id) filter (where tk.late) late
               from tk left join desk.link_inbox l on l.org_id = tk.org_id and l.team_id = tk.team_id
              group by 1) z), '[]'::jsonb)
  ) into r;
  return r;
end $$;

-- ============================================================ Placement
-- This season's batch (graduating by next June) and last season's: students, placed, placement % by the office's
-- own formula, offers and median CTC of accepted offers (verified ones, as NIRF counts). Same rules as
-- plc.report_placement, counted here without its per-person access check because nothing personal leaves.
create or replace function plc.mgmt_summary(p_orgs uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; v_b int; r jsonb;
begin
  if p_orgs is null or cardinality(p_orgs) = 0 or cardinality(p_orgs) > 20 then return null; end if;
  v_b := extract(year from t)::int + case when extract(month from t) >= 7 then 1 else 0 end;
  with st as (
    select s.id, s.org_id, s.status, s.batch_year::int b from plc.student s where s.org_id = any(p_orgs) and s.batch_year in (v_b - 1, v_b)),
  o as (
    select x.student_id, count(*)::int offers,
           count(*) filter (where x.status in ('accepted', 'joined') and x.kind in ('offer', 'ppo'))::int accepted,
           max(x.ctc_total) filter (where x.status in ('accepted', 'joined') and x.kind in ('offer', 'ppo')) best,
           max(x.ctc_total) filter (where x.status in ('accepted', 'joined') and x.kind in ('offer', 'ppo') and x.verified_at is not null) best_v
      from plc.offer x join st on st.id = x.student_id
     where x.org_id = any(p_orgs) and x.kind <> 'internship' group by 1),
  so as (
    select st.org_id, st.b, st.status, coalesce(o.offers, 0) offers, coalesce(o.accepted, 0) accepted,
           coalesce(o.accepted, 0) > 0 or coalesce(oc.kind = 'placed', false) placed,
           coalesce(oc.kind = 'higher_studies', false) and coalesce(o.accepted, 0) = 0 higher,
           coalesce(o.best, oc.package_inr) best, coalesce(o.best_v, case when oc.kind = 'placed' and oc.verified then oc.package_inr end) best_v
      from st left join o on o.student_id = st.id left join plc.outcome oc on oc.org_id = st.org_id and oc.student_id = st.id),
  per as (
    select so.org_id, so.b, count(*) n, count(*) filter (where placed) placed, count(*) filter (where higher) higher,
           count(*) filter (where so.status = 'opted_out' and not placed and not higher) opted, sum(offers) offers, sum(accepted) accepted
      from so group by 1, 2),
  den as (
    select per.*, per.n - case when (cf.c).subtract_higher_studies then per.higher else 0 end - case when (cf.c).exclude_opted_out then per.opted else 0 end d
      from per cross join lateral (select plc._d_cfg(per.org_id) c) cf)
  select jsonb_build_object('batch', v_b, 'seasons', coalesce(jsonb_agg(jsonb_build_object(
      'batch', z.b, 'students', z.n, 'placed', z.placed, 'higher_studies', z.higher, 'placement_pct', z.pct, 'offers', z.offers, 'accepted', z.accepted,
      'median_ctc', (select percentile_cont(0.5) within group (order by so.best_v) from so where so.b = z.b and so.placed and so.best_v is not null),
      'median_ctc_all', (select percentile_cont(0.5) within group (order by so.best) from so where so.b = z.b and so.placed and so.best is not null),
      'salaries', (select count(*) from so where so.b = z.b and so.placed and so.best_v is not null)) order by z.b desc), '[]'::jsonb))
    into r
    from (select den.b, sum(n) n, sum(placed) placed, sum(higher) higher, sum(offers) offers, sum(accepted) accepted,
                 round(100.0 * sum(placed) / nullif(sum(d), 0), 1) pct
            from den group by den.b) z;
  return r;
end $$;

-- ============================================================ Alumni
-- Members (verified alumni), engagement (share active in the office's window) and donations this financial year.
create or replace function alum.mgmt_summary(p_orgs uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := (now() at time zone 'Asia/Kolkata')::date; v_fy int; r jsonb;
begin
  if p_orgs is null or cardinality(p_orgs) = 0 or cardinality(p_orgs) > 20 then return null; end if;
  v_fy := case when extract(month from t) >= 4 then extract(year from t)::int else extract(year from t)::int - 1 end;
  with e as (select x.* from unnest(p_orgs) o cross join lateral alum._engagement(o) x)
  select jsonb_build_object(
    'members', (select count(*) from e),
    'pending', (select count(*) from alum.member m where m.org_id = any(p_orgs) and m.status = 'pending' and m.merged_into is null and m.erased_at is null),
    'engaged', (select count(*) from e where e.events + e.mentoring + e.donations + e.jobs > 0),
    'engaged_pct', (select round(100.0 * count(*) filter (where e.events + e.mentoring + e.donations + e.jobs > 0) / nullif(count(*), 0), 1) from e),
    'fy_start', alum._fy_start(v_fy),
    'donations', (select jsonb_build_object('received', coalesce(sum(d.amount), 0), 'gifts', count(*),
                    'donors', count(distinct coalesce(d.member_id::text, lower(d.donor_email), lower(d.donor_name))))
                  from alum.donation d where d.org_id = any(p_orgs) and d.status = 'recorded' and not d.is_test
                   and d.donated_on >= alum._fy_start(v_fy) and d.donated_on < alum._fy_start(v_fy + 1))
  ) into r;
  return r;
end $$;

-- ============================================================ Link health (core)
-- Links registered between the account's products and how many are on; events of the last 24 hours; events failing
-- (still retrying) and dead letters, by link. No payloads or errors (those stay in the console and Finance).
create or replace function core.link_health(p_account uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if p_account is null then return null; end if;
  with defs as (
    select d.key, d.name, core.link_on(p_account, d.key) as on_now
      from core.link_def d
     where core.account_subscribed(p_account, d.product_a) and core.account_subscribed(p_account, d.product_b)),
  ev as (
    select e.kind, e.status, e.attempts, e.created_at from core.link_event e
     where e.account_id = p_account and (e.created_at > now() - interval '24 hours' or e.status = 'dead' or (e.status = 'pending' and e.attempts > 0)))
  select jsonb_build_object(
    'links', (select count(*) from defs), 'links_on', (select count(*) from defs where on_now),
    'on', coalesce((select jsonb_agg(jsonb_build_object('key', defs.key, 'name', defs.name) order by defs.name, defs.key) from defs where on_now), '[]'::jsonb),
    'events_24h', (select count(*) from ev where ev.created_at > now() - interval '24 hours'),
    'done_24h', (select count(*) from ev where ev.created_at > now() - interval '24 hours' and ev.status in ('done', 'skipped')),
    'failing', (select count(*) from ev where ev.status = 'pending' and ev.attempts > 0),
    'dead', (select count(*) from ev where ev.status = 'dead'),
    'finance_failing', (select count(*) from ev where (ev.status = 'dead' or (ev.status = 'pending' and ev.attempts > 0))
                          and exists (select 1 from core.link_handler h where h.event_kind = ev.kind and h.target_product = 'finance'))
  ) into r;
  return r;
end $$;

revoke all on function acad.mgmt_summary(bigint[]), ops.mgmt_summary(bigint[]), hr.mgmt_summary(uuid[]), fin.mgmt_summary(uuid[], boolean),
  desk.mgmt_summary(uuid[]), plc.mgmt_summary(uuid[]), alum.mgmt_summary(uuid[]), core.link_health(uuid)
  from public, anon, authenticated, service_role;

commit;
notify pgrst, 'reload schema';
