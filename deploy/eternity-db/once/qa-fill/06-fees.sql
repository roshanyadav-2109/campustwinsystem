-- 06 fees (CampusTwin's own fee tables; these QA institutions keep fees there): heads, structures per class for this year and last, concession types
-- and concessions, bills (schools: three terms; colleges and campuses: one per semester), receipts through the normal payment triggers.
-- Mix: paid on time, paid late (with late fee), part paid, overdue, upcoming; last year's bills all paid.
insert into fees.fee_head (school_id, name, charge, is_tuition)
select q.id, x.n, 'split', x.t from qa_s q, (values ('Tuition Fee', true), ('Development Fee', false), ('Examination Fee', false), (case when (select higher from qa_s) then 'Library and Laboratory Fee' else 'Activity and Library Fee' end, false)) x(n, t)
 where not exists (select 1 from fees.fee_head h where h.school_id = q.id and h.name = x.n);

-- yearly amount of tuition per class, then the other heads as shares of it
create temp table _cls on commit drop as
select c.id class_id, c.school_id,
  case when not (select higher from qa_s) then case when c.level <= 8 then 42000 else 54000 end
       else case p.code when 'BCOM' then 36000 when 'BBA' then 48000 when 'BSCCS' then 55000 when 'BSCPHY' then 45000 when 'BTCSE' then 150000 when 'MBA' then 140000
                        when 'BTECE' then 135000 when 'BCA' then 55000 when 'BSCAG' then 80000 else 40000 end end tuition
  from public.class c left join public.programme p on p.id = c.programme_id where c.school_id = pg_temp.qa_id();
insert into fees.fee_structure (school_id, academic_year_id, class_id, fee_head_id, amount)
select pg_temp.qa_id(), ay.id, k.class_id, h.id,
       round(k.tuition * case h.name when 'Tuition Fee' then 1 when 'Development Fee' then 0.10 when 'Examination Fee' then 0.04 else 0.06 end * case when ay.is_current then 1 else 0.94 end, -2)
  from _cls k join public.academic_year ay on ay.school_id = k.school_id and ay.start_date >= '2024-04-01'
  join fees.fee_head h on h.school_id = k.school_id
 where not exists (select 1 from fees.fee_structure z where z.academic_year_id = ay.id and z.class_id = k.class_id and z.fee_head_id = h.id);

-- concession types
insert into fees.fee_concession_type (school_id, name, kind, value, auto_rule, active)
select pg_temp.qa_id(), x.n, 'percent', x.v, x.r, true from (values ('Merit scholarship (25%)', 25, null), ('EWS fee waiver (50%)', 50, null), ('Sports quota (15%)', 15, null),
       ('Sibling concession (10%)', 10, 'sibling')) x(n, v, r)
 where (x.r is null or not (select higher from qa_s)) and not exists (select 1 from fees.fee_concession_type z where z.school_id = pg_temp.qa_id() and z.name = x.n);

-- who gets which concession this year (about 15 in 100)
insert into fees.student_concession (school_id, student_id, concession_type_id, academic_year_id, status, is_auto, note, created_at)
select pg_temp.qa_id(), e.student_id, t.id, e.academic_year_id, 'active', t.auto_rule is not null, 'Granted for 2026-27', '2026-04-10'
  from public.student_enrollment e join public.academic_year y on y.id = e.academic_year_id and y.is_current
  join fees.fee_concession_type t on t.school_id = e.school_id
 where e.school_id = pg_temp.qa_id()
   and t.name = case when pg_temp.hz(e.student_id::text || 'cn', 100) < 8 then 'Merit scholarship (25%)'
                     when pg_temp.hz(e.student_id::text || 'cn', 100) < 11 then 'EWS fee waiver (50%)'
                     when pg_temp.hz(e.student_id::text || 'cn', 100) < 13 then 'Sports quota (15%)'
                     when pg_temp.hz(e.student_id::text || 'cn', 100) < 16 and not (select higher from qa_s) then 'Sibling concession (10%)' end
on conflict (student_id, concession_type_id, academic_year_id) do nothing;

-- the bills: (student, year, section, title, due, share of the yearly amount)
create temp table _b on commit drop as
select e.student_id, e.academic_year_id ay, e.section_id, sec.class_id, y.is_current cur, t.title, t.due, t.share, t.seq
  from public.student_enrollment e join public.section sec on sec.id = e.section_id join public.academic_year y on y.id = e.academic_year_id
  cross join lateral (
    select * from (
      select 'Term ' || n || ' Fee ' || y.name title, make_date(extract(year from y.start_date)::int + (case when n = 3 then 0 else 0 end), case n when 1 then 4 when 2 then 9 else 12 end, case n when 3 then 20 else 15 end) due, 1/3.0 share, n seq
        from generate_series(1, 3) n where not (select higher from qa_s)
      union all
      select 'Semester ' || (2 * (cl.year_no - (extract(year from make_date(2026, 4, 1))::int - extract(year from y.start_date)::int)) - 2 + n) || ' Fee ' || y.name,
             make_date(extract(year from y.start_date)::int + n - 1, case n when 1 then 7 else 1 end, 25), 0.5, n
        from generate_series(1, 2) n join public.class cl on cl.id = sec.class_id where (select higher from qa_s) and not (y.is_current and n = 2)) u) t
 where e.school_id = pg_temp.qa_id() and y.start_date >= '2024-04-01';

insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status, created_at)
select pg_temp.qa_id(), b.student_id, b.section_id, b.ay, b.title, 0, b.due, 'due', (b.due - 20)::timestamp
  from _b b where not exists (select 1 from fees.fee_invoice i where i.student_id = b.student_id and i.academic_year_id = b.ay and i.title = b.title);

insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind, label)
select pg_temp.qa_id(), i.id, st.fee_head_id, round(st.amount * b.share, 0), 'charge', h.name
  from _b b join fees.fee_invoice i on i.student_id = b.student_id and i.academic_year_id = b.ay and i.title = b.title
  join fees.fee_structure st on st.academic_year_id = b.ay and st.class_id = b.class_id join fees.fee_head h on h.id = st.fee_head_id
 where not exists (select 1 from fees.fee_invoice_line z where z.invoice_id = i.id);
-- concession lines (current year, on the tuition line)
insert into fees.fee_invoice_line (school_id, invoice_id, fee_head_id, amount, kind, label)
select pg_temp.qa_id(), i.id, l.fee_head_id, round(l.amount * ct.value / 100, 0), 'concession', ct.name
  from _b b join fees.fee_invoice i on i.student_id = b.student_id and i.academic_year_id = b.ay and i.title = b.title
  join fees.fee_invoice_line l on l.invoice_id = i.id and l.kind = 'charge' join fees.fee_head h on h.id = l.fee_head_id and h.is_tuition
  join fees.student_concession sc on sc.student_id = b.student_id and sc.academic_year_id = b.ay and sc.status = 'active'
  join fees.fee_concession_type ct on ct.id = sc.concession_type_id
 where b.cur and not exists (select 1 from fees.fee_invoice_line z where z.invoice_id = i.id and z.kind = 'concession');

-- how each bill was settled: a number 0..99 per student and bill, thresholds by how recent the bill is
create temp table _pay on commit drop as
select i.id invoice_id, i.student_id, i.school_id, i.due_date, i.amount, b.cur, b.seq, pg_temp.hz(i.student_id::text || i.title, 100) r,
       case when not b.cur then 'paid'
            when i.due_date > '2026-12-12' then case when pg_temp.hz(i.student_id::text || i.title, 100) < 10 then 'paid' else 'upcoming' end
            when pg_temp.hz(i.student_id::text || i.title, 100) < case when i.due_date < '2026-08-01' then 70 else 58 end then 'paid'
            when pg_temp.hz(i.student_id::text || i.title, 100) < case when i.due_date < '2026-08-01' then 80 else 70 end then 'late'
            when pg_temp.hz(i.student_id::text || i.title, 100) < case when i.due_date < '2026-08-01' then 90 else 82 end then 'part'
            else 'none' end outcome
  from _b b join fees.fee_invoice i on i.student_id = b.student_id and i.academic_year_id = b.ay and i.title = b.title;
-- a late fee on late payers
insert into fees.fee_invoice_line (school_id, invoice_id, amount, kind, label)
select p.school_id, p.invoice_id, 200, 'late_fee', 'Late fee' from _pay p where p.outcome = 'late' and not exists (select 1 from fees.fee_invoice_line z where z.invoice_id = p.invoice_id and z.kind = 'late_fee');

insert into fees.fee_payment (school_id, invoice_id, student_id, amount, paid_on, mode, reference, receipt_no, note, kind, status, is_refund)
select p.school_id, p.invoice_id, p.student_id, pay.amt, pay.d, pay.m,
       case when pay.m = 'upi' then 'UPI' || (100000000 + pg_temp.hz(p.invoice_id::text, 899999999)) when pay.m in ('online','bank') then 'TXN' || (100000000 + pg_temp.hz(p.invoice_id::text, 899999999)) end,
       'pending', null, 'payment', 'valid', false
  from _pay p join fees.fee_invoice i on i.id = p.invoice_id
  cross join lateral (select case when p.outcome in ('paid','late') then i.amount else round(i.amount * (0.4 + pg_temp.hz(p.invoice_id::text || 'x', 30) / 100.0), 0) end amt,
                             least('2026-12-11'::date, case p.outcome when 'late' then p.due_date + 8 + pg_temp.hz(p.invoice_id::text || 'dl', 25)
                                                          when 'part' then p.due_date - 3 + pg_temp.hz(p.invoice_id::text || 'dl', 20)
                                                          else p.due_date - 12 + pg_temp.hz(p.invoice_id::text || 'dl', 14) end) d,
                             (array['cash','upi','upi','online','bank','online'])[1 + pg_temp.hz(p.invoice_id::text || 'md', 6)] m) pay
 where p.outcome in ('paid','late','part') and i.amount > 0 and not exists (select 1 from fees.fee_payment z where z.invoice_id = p.invoice_id);
update comms.notification_outbox set processed_at = now(), sent = 0, error = 'qa-fill: seeded data, not sent' where school_id = pg_temp.qa_id() and processed_at is null;
