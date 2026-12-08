-- 0865 Fee merge, phase P3 (eternity-plans/fee-merge-plan.md sections 2, 5 and 9): CampusTwin's family and principal fee reads and the
-- online payment functions read either CampusTwin's own fees or Eternity Finance, by a switch per school. Every school stays on
-- CampusTwin ('ct') until its cut-over (P6); nothing changes for a school until then.
--
-- Editions (owner rules 7 Dec: CampusTwin keeps every family and public page; Finance holds the records behind them, office only):
--   | read / pay                                         | school | college | university | Finance-only books |
--   | family fees page, home cards, receipts, pay online  | yes    | yes     | yes        | no (no campus pages) |
--   | tuition (80C) certificate                           | yes    | yes     | yes        | no |
--   | fee letters on request                              | no     | yes     | yes        | no (higher-ed only, as 0071 / 0863) |
--   | principal / management read-only fee card (D6)      | yes    | yes     | yes        | no |
--   | admission application fee (D12)                     | yes    | yes     | yes        | no |
--
-- 1. The switch. fees.cutover: one row per school that is cut over (school_id, source 'ct' | 'fin', the Finance org it reads, who and
--    when). No row = 'ct'. fees.school_source(school) answers 'ct' or 'fin'. Nobody signed in reads or writes the table; P6 sets it.
-- 2. Bill ids stay stable (plan 2, bill-id continuity): a Finance demand of a campus payer takes its ct_bill_id from CampusTwin's own
--    invoice id sequence when it is made (trigger fin._fee_demand_ct_bill; the P5 import sets it to the CampusTwin invoice id itself),
--    and the campus demands made since 0862 get one here. CampusTwin pages and the pay buttons keep using one kind of bill id.
-- 3. Family reads (public, security definer, each checks app.owns_student; the student's own school decides the source):
--      my_fee_ledger(student)            bills (with lines) and payments, the family fees page and the receipt PDFs
--      my_fee_summary(students[])        per child: due, next due date, latest receipt (parent / student home; several children)
--      my_fee_receipt(receipt)           one receipt, printable
--      my_tuition_certificate(student, fy start year)   the 80C certificate (also the office, as today's action allowed)
--      my_fee_letters(student) / request_fee_letter(...)  CampusTwin's letters, or 0863's Finance letters (colleges, universities)
--      payment_order_status(public id)   what the payer's return page and the test gateway pages show
--    and fees.family_due / fees.family_next_due (guardian_home's fee part), fees.bill_title (scholarship_my's bill titles),
--    fees.online_ready (applicant_status). 'ct' gives exactly what the old reads gave; 'fin' gives Finance's payers (0862), demands,
--    receipts, refunds, letters (0863), scholarships (0846) and pay orders (0864) in the same shape.
-- 4. Principal / office-home cards: fee_defaulter_counts(), fee_year_totals(year): same names and columns, branched.
-- 5. Payment functions with the SAME names and signatures (src/core/payments, src/app/api/payments, src/app/pay, dashboard/fees/pay,
--    apply): online_payment_available, create_payment_order, create_application_payment, payment_order_for_gateway, payment_log,
--    mark_payment_pending, set_payment_order_ref, fail_payment_order, complete_payment_order, refund_payment_order, payment_gateway_keys.
--    The live CampusTwin functions are kept unchanged as fees.<name>_ct (renamed, not rewritten, so the 'ct' path is the very same
--    code); public.<name> chooses: an order is found where it lives (fees.payment_order or fin.fee_pay_order, by its public id), a new
--    order by the school's switch. The 'fin' branch wraps 0864's fin.fee_pay_* functions; for an application fee the completion also
--    marks the admission enquiry paid and sends the applicant's notice (only when Finance answers 'Application fee recorded'), and a
--    refund that turns the applicant's receipt to refunded makes the fee unpaid again, as CampusTwin does.
-- 6. Finance makes the Razorpay webhook secret itself (as CampusTwin does): fin.fee_gw_webhook_secret(org, gateway, new) makes 32
--    random bytes, saves them in the gateway's vault secret and returns them once (P2c open question, decided).
-- Text patches (each anchor found exactly once or the migration stops): public.guardian_home (fee part), public.scholarship_my (bill
-- title), public.applicant_status (online payment ready). Replaced whole (defined once in 0863, never patched): public.my_fee_letters,
-- public.request_fee_letter. Renamed unchanged: the 13 functions of 4 and 5. Self-test: scripts/test-0865.sql. Needs 0041-0801,
-- 0846, 0860-0864. Idempotent. No data is created; campus demands made since 0862 get their bill id.
begin;

create temp table _patched (sig regprocedure primary key) on commit drop;
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  -- a function edited in several steps is only whole after the last: each step is stored unchecked and all are checked at the end
  perform set_config('check_function_bodies', 'off', true);
  execute replace(d, p_find, p_repl);
  perform set_config('check_function_bodies', 'on', true);
  insert into pg_temp._patched values (p_sig) on conflict do nothing;
end $$;

-- the live CampusTwin function, kept unchanged under fees.<name>_ct (stops when neither is there)
create function pg_temp._keep(p_name text, p_args text) returns void language plpgsql as $$
begin
  if to_regprocedure(format('fees.%s_ct(%s)', p_name, p_args)) is not null then return; end if;   -- already kept
  if to_regprocedure(format('public.%s(%s)', p_name, p_args)) is null then raise exception 'live function public.%(%) not found', p_name, p_args; end if;
  execute format('alter function public.%s(%s) rename to %s_ct', p_name, p_args, p_name);
  execute format('alter function public.%s_ct(%s) set schema fees', p_name, p_args);
end $$;

-- ================================================================ 1. the switch
create table if not exists fees.cutover (
  school_id   bigint primary key references public.school(id) on delete cascade,
  source      text not null default 'ct' check (source in ('ct', 'fin')),
  org_id      uuid references core.organisation(id) on delete restrict,
  switched_at timestamptz,
  switched_by uuid,
  note        text check (note is null or char_length(note) <= 300),
  check (source = 'ct' or org_id is not null)
);
alter table fees.cutover enable row level security;
revoke all on fees.cutover from public, anon, authenticated;
grant all on fees.cutover to service_role;

create or replace function fees.school_source(p_school bigint) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.source from fees.cutover c where c.school_id = p_school), 'ct')
$$;

-- the Finance books a school reads (the cut-over's, else the money link's route)
create or replace function fees._fin_org(p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.org_id from fees.cutover c where c.school_id = p_school and c.source = 'fin'),
                  core.link_fin_org(core.account_of_school(p_school), 'school:' || p_school))
$$;

create or replace function fees._fin_payer(p_school bigint, p_student bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select p.id from fin.payer p where p.org_id = fees._fin_org(p_school) and p.campus_student_id = p_student and p.campus_school_id = p_school
$$;

create or replace function fees._source_of_student(p_student bigint) returns text
language sql stable security definer set search_path = '' as $$
  select fees.school_source((select s.school_id from public.student s where s.id = p_student))
$$;

-- ================================================================ 2. bill ids: campus demands draw them from CampusTwin's invoice ids
do $$
declare v_seq text := pg_get_serial_sequence('fees.fee_invoice', 'id'); v_org uuid;
begin
  if v_seq is null then raise exception 'CampusTwin invoice id sequence not found'; end if;
  execute format($f$
    create or replace function fin._fee_demand_ct_bill() returns trigger
    language plpgsql security definer set search_path = '' as $b$
    begin
      if new.ct_bill_id is null and exists (select 1 from fin.payer p where p.id = new.payer_id and p.campus_student_id is not null) then
        new.ct_bill_id := nextval(%L::regclass);
      end if;
      return new;
    end $b$;$f$, v_seq);
  -- the campus demands made since 0862 (Finance Basic, before any cut-over), one organisation at a time (its write guard passed once)
  for v_org in select distinct d.org_id from fin.fee_demand d join fin.payer p on p.id = d.payer_id
                where p.campus_student_id is not null and d.ct_bill_id is null loop
    perform set_config('fin.wok', v_org::text, true);
    execute format('update fin.fee_demand d set ct_bill_id = nextval(%L::regclass) from fin.payer p
                     where p.id = d.payer_id and d.org_id = $1 and p.campus_student_id is not null and d.ct_bill_id is null', v_seq) using v_org;
  end loop;
  perform set_config('fin.wok', '', true);
end $$;
drop trigger if exists fee_demand_ct_bill on fin.fee_demand;
create trigger fee_demand_ct_bill before insert on fin.fee_demand for each row execute function fin._fee_demand_ct_bill();

-- a CampusTwin bill id -> the Finance demand of that school's books
create or replace function fees._fin_demand(p_org uuid, p_bill bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select d.id from fin.fee_demand d where d.ct_bill_id = p_bill and d.org_id = p_org),
                  (select d.id from fin.fee_demand d where p_bill < 0 and d.id = -p_bill and d.org_id = p_org and d.ct_bill_id is null))
$$;

-- ================================================================ 3. shapes (one bill, one payment), CampusTwin and Finance
-- CampusTwin bill lines as the family sees them (src/lib/data/fees.ts getLines)
create or replace function fees._ct_lines(p_invoice bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', case when l.kind = 'concession' then 'Concession: ' || coalesce(l.label, 'concession')
                        when l.waived then coalesce(h.name, l.label, case l.kind when 'late_fee' then 'Late fee' when 'transport' then 'Transport' else 'Fee' end) || ' (waived)'
                        else coalesce(h.name, l.label, case l.kind when 'late_fee' then 'Late fee' when 'transport' then 'Transport' else 'Fee' end) end,
           'amount', case when l.kind = 'concession' then -l.amount when l.waived then 0 else l.amount end) order by l.id), '[]'::jsonb)
    from fees.fee_invoice_line l left join fees.fee_head h on h.id = l.fee_head_id
   where l.invoice_id = p_invoice
$$;

create or replace function fees._ct_bill(i fees.fee_invoice) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'student_id', i.student_id, 'title', i.title, 'amount', i.amount, 'paid', i.paid_amount,
                            'due_date', i.due_date, 'status', i.status, 'lines', fees._ct_lines(i.id))
$$;

-- one CampusTwin payment row as a receipt (src/lib/data/fees.ts toPaymentViews)
create or replace function fees._ct_payment(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'invoice_id', p.invoice_id, 'student_id', p.student_id, 'receipt_no', p.receipt_no, 'paid_on', p.paid_on,
           'amount', p.amount, 'mode', p.mode, 'reference', p.reference, 'note', p.note, 'is_refund', p.is_refund,
           'kind', coalesce(p.kind, case when p.is_refund then 'refund' else 'payment' end), 'status', coalesce(p.status, 'valid'), 'cheque_status', p.cheque_status,
           'group_id', p.group_id, 'group_no', g.receipt_no, 'invoice_title', coalesce(i.title, 'Fees'), 'invoice_amount', coalesce(i.amount, 0),
           'class_label', app.section_label(i.section_id), 'student_name', s.full_name, 'admission_no', s.admission_no, 'lines', fees._ct_lines(p.invoice_id))
    from fees.fee_payment p
    left join fees.fee_invoice i on i.id = p.invoice_id
    left join fees.receipt_group g on g.id = p.group_id
    left join public.student s on s.id = p.student_id
   where p.id = p_id
$$;

-- Finance modes in CampusTwin's words
create or replace function fees._fin_mode(p text) returns text
language sql immutable set search_path = '' as $$
  select case p when 'neft' then 'bank' when 'gateway' then 'online' else p end
$$;

-- a Finance demand's lines: each head (a waived part off it), the concession as one line
create or replace function fees._fin_lines(p_demand bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with l as (select l.id, h.name, l.gross, l.concession, l.waived from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id where l.demand_id = p_demand)
  select coalesce((select jsonb_agg(jsonb_build_object('name', case when l.waived >= l.gross then l.name || ' (waived)' else l.name end,
                                                       'amount', greatest(l.gross - l.waived, 0)) order by l.id) from l), '[]'::jsonb)
      || coalesce((select jsonb_build_array(jsonb_build_object('name', 'Concession', 'amount', -sum(l.concession))) from l having sum(l.concession) > 0), '[]'::jsonb)
$$;

create or replace function fees._fin_bill(d fin.fee_demand, p_student bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', coalesce(d.ct_bill_id, -d.id), 'student_id', p_student, 'title', d.label, 'amount', d.net, 'paid', d.paid,
                            'due_date', d.due_date, 'status', case when d.status = 'open' then case when d.paid > 0 then 'part' else 'due' end else d.status end,
                            'lines', fees._fin_lines(d.id))
$$;

-- one Finance receipt (several bills at once: their titles together, the money by head)
create or replace function fees._fin_receipt(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with al as (select a.amount, l.demand_id, h.name head from fin.fee_receipt_alloc a join fin.fee_demand_line l on l.id = a.line_id
                join fin.fee_head h on h.id = l.head_id where a.receipt_id = p_id),
       dm as (select distinct d.id, coalesce(d.ct_bill_id, -d.id) bill, d.label, d.due_date, d.net from fin.fee_demand d where d.id in (select demand_id from al))
  select jsonb_build_object('id', r.id, 'invoice_id', (select dm.bill from dm order by dm.due_date, dm.id limit 1), 'student_id', p.campus_student_id,
           'receipt_no', r.number, 'paid_on', r.receipt_date, 'amount', r.amount, 'mode', fees._fin_mode(r.mode), 'reference', r.reference, 'note', r.narration,
           'is_refund', false, 'kind', 'payment', 'status', case r.status when 'posted' then 'valid' else r.status end,
           'cheque_status', (select case c.status when 'deposited' then 'received' else c.status end from fin.fee_cheque c where c.receipt_id = r.id),
           'group_id', null, 'group_no', null,
           'invoice_title', coalesce((select string_agg(dm.label, ', ' order by dm.due_date, dm.id) from dm), 'Advance'),
           'invoice_amount', coalesce((select sum(dm.net) from dm), 0),
           'class_label', nullif(concat_ws('-', p.class_key, p.section), ''), 'student_name', p.name, 'admission_no', p.admission_no,
           'lines', coalesce((select jsonb_agg(jsonb_build_object('name', x.head, 'amount', x.amt) order by x.head) from (select al.head, sum(al.amount) amt from al group by al.head) x), '[]'::jsonb)
                    || case when r.amount - r.allocated > 0 then jsonb_build_array(jsonb_build_object('name', 'Advance', 'amount', r.amount - r.allocated)) else '[]'::jsonb end)
    from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
   where r.id = p_id
$$;

-- a Finance refund as a refund row
create or replace function fees._fin_refund(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', -a.id, 'invoice_id', coalesce(d.ct_bill_id, -d.id), 'student_id', p.campus_student_id,
           'receipt_no', coalesce(r.number, 'RF-' || a.id), 'paid_on', (a.created_at at time zone 'Asia/Kolkata')::date, 'amount', a.amount,
           'mode', fees._fin_mode(coalesce(r.mode, 'neft')), 'reference', null, 'note', a.reason, 'is_refund', true, 'kind', 'refund', 'status', 'valid',
           'cheque_status', null, 'group_id', null, 'group_no', null, 'invoice_title', coalesce(d.label, 'Refund'), 'invoice_amount', coalesce(d.net, 0),
           'class_label', nullif(concat_ws('-', p.class_key, p.section), ''), 'student_name', p.name, 'admission_no', p.admission_no, 'lines', '[]'::jsonb)
    from fin.fee_adjustment a join fin.payer p on p.id = a.payer_id
    left join fin.fee_receipt r on r.id = a.receipt_id
    left join fin.fee_demand d on d.id = coalesce(a.demand_id, (select l.demand_id from fin.fee_demand_line l where l.id = a.line_id))
   where a.id = p_id
$$;

-- ================================================================ 4. family reads
create or replace function public.my_fee_ledger(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_payer bigint;
begin
  if p_student is null or not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  select school_id into v_school from public.student where id = p_student;
  if fees.school_source(v_school) = 'fin' then
    v_payer := fees._fin_payer(v_school, p_student);
    return jsonb_build_object('source', 'fin',
      'invoices', coalesce((select jsonb_agg(fees._fin_bill(d, p_student) order by d.due_date desc, d.id desc) from fin.fee_demand d
                             where d.id in (select x.id from fin.fee_demand x where x.payer_id = v_payer order by x.due_date desc, x.id desc limit 500)), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(x.j order by x.day desc, x.ord desc) from (
                    select * from (
                      select fees._fin_receipt(r.id) j, r.receipt_date as day, r.id as ord from fin.fee_receipt r where r.payer_id = v_payer
                      union all
                      select fees._fin_refund(a.id), (a.created_at at time zone 'Asia/Kolkata')::date, a.id from fin.fee_adjustment a
                       where a.payer_id = v_payer and a.kind in ('refund', 'deposit_refund')) u
                    order by u.day desc, u.ord desc limit 500) x), '[]'::jsonb));
  end if;
  return jsonb_build_object('source', 'ct',
    'invoices', coalesce((select jsonb_agg(fees._ct_bill(i) order by i.due_date desc, i.id desc) from fees.fee_invoice i
                           where i.id in (select x.id from fees.fee_invoice x where x.student_id = p_student order by x.due_date desc, x.id desc limit 500)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(fees._ct_payment(p.id) order by p.paid_on desc, p.id desc)
                            from (select x.id, x.paid_on from fees.fee_payment x where x.student_id = p_student order by x.paid_on desc, x.id desc limit 500) p), '[]'::jsonb));
end $$;

-- what a child owes now and the next due date (parent's home, guardian_home)
create or replace function fees.family_due(p_student bigint) returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v numeric;
begin
  select school_id into v_school from public.student where id = p_student;
  if fees.school_source(v_school) = 'fin' then
    select coalesce(sum(l.balance), 0) into v from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id and d.status = 'open'
     where d.payer_id = fees._fin_payer(v_school, p_student);
    return v;
  end if;
  return coalesce((select sum(i.amount - i.paid_amount) from fees.fee_invoice i where i.student_id = p_student and i.status in ('due', 'part')), 0);
end $$;

create or replace function fees.family_next_due(p_student bigint) returns date
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint;
begin
  select school_id into v_school from public.student where id = p_student;
  if fees.school_source(v_school) = 'fin' then
    return (select min(d.due_date) from fin.fee_demand d where d.payer_id = fees._fin_payer(v_school, p_student) and d.status = 'open');
  end if;
  return (select min(i.due_date) from fees.fee_invoice i where i.student_id = p_student and i.status in ('due', 'part'));
end $$;

-- Several children at once (each from its own school's source): due, next due date and the latest receipt (not refunds).
create or replace function public.my_fee_summary(p_students bigint[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record; v_payer bigint; v_out jsonb := '[]'::jsonb; v_last jsonb;
begin
  if p_students is null or cardinality(p_students) > 50 then return '[]'::jsonb; end if;
  for s in select st.id, st.school_id from public.student st
            where st.id in (select x from unnest(p_students) x) and st.id in (select app.my_owned_students()) order by st.id loop
    if fees.school_source(s.school_id) = 'fin' then
      v_payer := fees._fin_payer(s.school_id, s.id);
      v_last := (select fees._fin_receipt(r.id) from fin.fee_receipt r where r.payer_id = v_payer order by r.receipt_date desc, r.id desc limit 1);
    else
      v_last := (select fees._ct_payment(p.id) from fees.fee_payment p where p.student_id = s.id and not p.is_refund order by p.paid_on desc, p.id desc limit 1);
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('student_id', s.id, 'source', fees.school_source(s.school_id),
               'due', fees.family_due(s.id), 'next_due', fees.family_next_due(s.id), 'latest_receipt', v_last));
  end loop;
  return v_out;
end $$;

-- One receipt of the signed-in family (the current school's source decides what the number is).
create or replace function public.my_fee_receipt(p_receipt bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_student bigint; v_org uuid;
begin
  if fees.school_source(v_school) = 'fin' then
    v_org := fees._fin_org(v_school);
    select p.campus_student_id into v_student from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
     where r.id = p_receipt and r.org_id = v_org and p.campus_school_id = v_school;
    if v_student is null or not coalesce(app.owns_student(v_student), false) then raise exception 'That receipt could not be found'; end if;
    return fees._fin_receipt(p_receipt);
  end if;
  select p.student_id into v_student from fees.fee_payment p where p.id = p_receipt and p.school_id = v_school;
  if v_student is null or not coalesce(app.owns_student(v_student), false) then raise exception 'That receipt could not be found'; end if;
  return fees._ct_payment(p_receipt);
end $$;

-- The tuition (80C) certificate for a financial year starting 1 April of p_fy_start: the family, or the office of the student's school.
create or replace function public.my_tuition_certificate(p_student bigint, p_fy_start integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; st public.student; v_paid numeric; v_tuition numeric; v_fy text; v_org uuid; v_payer bigint; d0 date; d1 date;
begin
  if p_fy_start is null or p_fy_start < 2000 or p_fy_start > 2100 then raise exception 'Choose the year'; end if;
  select * into st from public.student where id = p_student;
  v_school := st.school_id;
  if st.id is null or not (coalesce(app.owns_student(p_student), false)
       or (v_school = public.current_school_id() and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) or coalesce(app.is_finance(), false)))) then
    raise exception 'That student could not be found';
  end if;
  v_fy := p_fy_start || '-' || lpad(((p_fy_start + 1) % 100)::text, 2, '0');
  d0 := make_date(p_fy_start, 4, 1); d1 := make_date(p_fy_start + 1, 4, 1);
  if fees.school_source(v_school) = 'fin' then
    v_org := fees._fin_org(v_school); v_payer := fees._fin_payer(v_school, p_student);
    -- fin.fee_tuition_paid, for the family too: receipts dated in the year, the tuition part from their allocations
    with rc as (select r.id, r.amount from fin.fee_receipt r where r.org_id = v_org and r.payer_id = v_payer and r.status = 'posted'
                   and r.receipt_date >= d0 and r.receipt_date < d1)
    select coalesce((select sum(amount) from rc), 0),
           coalesce((select sum(a.amount) from fin.fee_receipt_alloc a join rc on rc.id = a.receipt_id join fin.fee_demand_line l on l.id = a.line_id
                       join fin.fee_head h on h.id = l.head_id where not a.reversed and h.is_tuition), 0)
      into v_paid, v_tuition;
  else
    select t.paid, t.tuition into v_paid, v_tuition from public.tuition_paid(p_student, d0) t;
  end if;
  return jsonb_build_object('name', st.full_name, 'admission_no', st.admission_no, 'fy', v_fy, 'paid', coalesce(v_paid, 0), 'tuition', coalesce(v_tuition, 0),
    'parents', coalesce((select jsonb_agg(g.full_name order by gs.is_primary desc, g.full_name) from public.guardian_student gs join public.guardian g on g.id = gs.guardian_id
                          where gs.student_id = p_student and g.full_name is not null), '[]'::jsonb));
end $$;

-- Fee letters (colleges and universities). CampusTwin's fees.fee_letter_request, or 0863's Finance letters (body kept from 0863).
create or replace function public.my_fee_letters(p_student bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint; v_org uuid;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'That student could not be found'; end if;
  select school_id into v_school from public.student where id = p_student;
  if fees.school_source(v_school) = 'ct' then
    return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'student_id', r.student_id, 'purpose', r.purpose, 'addressed_to', r.addressed_to, 'note', r.note,
                       'status', r.status, 'office_note', r.office_note, 'letter_no', r.letter_no, 'content', r.content, 'requested_name', r.requested_name,
                       'created_at', r.created_at, 'decided_at', r.decided_at) order by r.created_at desc)
                       from (select * from fees.fee_letter_request x where x.student_id = p_student order by x.created_at desc limit 20) r), '[]'::jsonb);
  end if;
  v_org := fees._fin_org(v_school);
  if v_org is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'student_id', r.campus_student_id, 'purpose', r.purpose, 'addressed_to', r.addressed_to, 'note', r.note,
                     'status', r.status, 'office_note', r.office_note, 'letter_no', r.letter_no, 'content', case when r.status = 'issued' then r.content end,
                     'requested_name', r.requested_name, 'created_at', r.created_at, 'decided_at', r.decided_at) order by r.id desc)
                     from fin.fee_letter_request r where r.org_id = v_org and r.campus_student_id = p_student), '[]'::jsonb);
end $$;

create or replace function public.request_fee_letter(p_student bigint, p_purpose text, p_addressed_to text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_school bigint; v_org uuid; v_payer bigint; v_year bigint; v_id bigint;
begin
  if not coalesce(app.owns_student(p_student), false) then raise exception 'You can ask only for yourself or your child'; end if;
  select school_id into v_school from public.student where id = p_student;
  if not coalesce(public.is_higher_ed(v_school), false) then raise exception 'Fee letters are for colleges and universities'; end if;
  if fees.school_source(v_school) = 'ct' then
    -- what the fees page's request did (src/app/dashboard/fees/actions.ts requestFeeLetter)
    if p_purpose is null or p_purpose not in ('education_loan', 'visa', 'scholarship', 'employer', 'other') then raise exception 'Choose what the letter is for'; end if;
    if p_purpose = 'education_loan' and btrim(coalesce(p_addressed_to, '')) = '' then raise exception 'Enter the name of the bank or loan company'; end if;
    select y.id into v_year from public.academic_year y where y.school_id = v_school and y.is_current;
    if v_year is null then raise exception 'No academic year is set as current'; end if;
    insert into fees.fee_letter_request (school_id, student_id, academic_year_id, purpose, addressed_to, note)
    values (v_school, p_student, v_year, p_purpose, nullif(left(btrim(coalesce(p_addressed_to, '')), 120), ''), nullif(left(btrim(coalesce(p_note, '')), 500), ''))
    returning id into v_id;
    return v_id;
  end if;
  v_org := fees._fin_org(v_school);
  if v_org is null then raise exception 'Fee letters are not offered here yet'; end if;
  select id into v_payer from fin.payer where org_id = v_org and campus_student_id = p_student;
  if v_payer is null then raise exception 'Your fee account is not ready yet. Ask the accounts office'; end if;
  return fin._fee_letter_add(v_org, v_payer, p_purpose, p_addressed_to, p_note, null, null, true);
exception when unique_violation then raise exception 'A request for this child is already with the office';
end $$;

-- scholarship_my's bill title: CampusTwin's bill, or (a cut-over school) the Finance demand
create or replace function fees.bill_title(p_school bigint, p_invoice bigint, p_demand bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case when fees.school_source(p_school) = 'fin'
              then coalesce((select i.title from fees.fee_invoice i where i.id = p_invoice), (select d.label from fin.fee_demand d where d.id = p_demand))
              else (select i.title from fees.fee_invoice i where i.id = p_invoice) end
$$;

-- applicant_status's "online payment is ready" (a test gateway only at sample schools)
create or replace function fees.online_ready(p_school bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when fees.school_source(p_school) = 'fin'
              then exists (select 1 from fin.gateway_setting g join public.school s on s.id = p_school
                            where g.org_id = fees._fin_org(p_school) and g.active and (g.provider <> 'test' or s.is_sample))
              else exists (select 1 from fees.payment_gateway g join public.school s on s.id = p_school
                            where g.school_id = p_school and g.active and (g.provider <> 'test' or s.is_sample)) end
$$;

-- What the payer's return page and the test gateway pages show (their own order; the service role for the public apply pages).
create or replace function public.payment_order_status(p_public_id text)
returns table (amount numeric, status text, mode text, provider text, failure_reason text, credited_amount numeric, refund_due numeric,
               receipt_no text, enquiry_token text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_public_id is null or p_public_id !~ '^[a-f0-9]{24}$' then return; end if;
  if exists (select 1 from fees.payment_order po where po.public_id = p_public_id) then
    return query
    select po.amount, po.status, po.mode, po.provider, po.failure_reason, po.credited_amount, po.refund_due, fp.receipt_no, ae.public_token
      from fees.payment_order po left join fees.fee_payment fp on fp.id = po.fee_payment_id left join public.admission_enquiry ae on ae.id = po.enquiry_id
     where po.public_id = p_public_id
       and (auth.uid() is null or po.created_by = auth.uid() or (po.student_id is not null and coalesce(app.owns_student(po.student_id), false)));
    return;
  end if;
  return query
  select o.amount, o.status, o.mode, o.provider, o.failure_reason, o.credited_amount, o.refund_due, coalesce(r.number, ar.number), ae.public_token
    from fin.fee_pay_order o left join fin.fee_receipt r on r.id = o.receipt_id left join fin.fee_applicant_receipt ar on ar.id = o.applicant_receipt_id
    left join fin.payer p on p.id = o.payer_id left join public.admission_enquiry ae on ae.id = o.enquiry_id
   where o.public_id = p_public_id
     and (auth.uid() is null or o.created_by = auth.uid() or (p.campus_student_id is not null and coalesce(app.owns_student(p.campus_student_id), false)));
end $$;

-- ================================================================ 5. guardian_home, scholarship_my, applicant_status
select pg_temp._patch('public.guardian_home()',
  E'''fee_due'', coalesce((select sum(i.amount - i.paid_amount) from fees.fee_invoice i\n                            where i.student_id = st.id and i.status in (''due'', ''part'')), 0),',
  E'''fee_due'', fees.family_due(st.id),   -- 0865: CampusTwin or Finance');
select pg_temp._patch('public.guardian_home()',
  E'''fee_next'', (select min(i.due_date) from fees.fee_invoice i where i.student_id = st.id and i.status in (''due'', ''part'')),',
  E'''fee_next'', fees.family_next_due(st.id),');
select pg_temp._patch('public.scholarship_my(bigint)',
  E'''bill'', (select i.title from fees.fee_invoice i where i.id = d.campus_invoice_id)',
  E'''bill'', fees.bill_title(v_school, d.campus_invoice_id, d.demand_id)');
select pg_temp._patch('public.applicant_status(text)',
  E'exists (select 1 from fees.payment_gateway g where g.school_id = e.school_id and g.active and (g.provider <> ''test'' or s.is_sample))',
  E'fees.online_ready(e.school_id)');

-- ================================================================ 6. principal and office-home cards
select pg_temp._keep('fee_defaulter_counts', '');
select pg_temp._keep('fee_year_totals', 'bigint');

create or replace function public.fee_defaulter_counts() returns table (class_name text, students bigint, due numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if fees.school_source(v_school) = 'ct' then return query select * from fees.fee_defaulter_counts_ct(); return; end if;
  if not (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) or coalesce(app.is_finance(), false)) then return; end if;
  return query
  select c.name::text, count(distinct l.payer_id)::bigint, sum(l.balance)::numeric
    from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id and d.status = 'open'
    join fin.payer p on p.id = l.payer_id join public.class c on c.id = p.campus_class_id
   where l.org_id = fees._fin_org(v_school) and p.campus_school_id = v_school and l.balance > 0 and l.due_date < (now() at time zone 'Asia/Kolkata')::date
   group by c.name, c.id order by c.id;
end $$;

-- Finance figures of a campus for an academic year (fin.fee_campus_classes's year rule): billed, collected, due later, overdue.
create or replace function fees._fin_year_totals(p_school bigint, p_year bigint) returns table (billed numeric, collected numeric, due numeric, overdue numeric)
language sql stable security definer set search_path = '' as $$
  with y as (select a.start_date sd, a.end_date ed from public.academic_year a where a.id = p_year and a.school_id = p_school),
  dl as (select (l.gross - l.concession - l.waived) net, l.paid, l.balance, l.due_date, d.status
           from y, fin.fee_demand_line l
           join fin.fee_demand d on d.id = l.demand_id and d.status <> 'cancelled'
           join fin.payer p on p.id = l.payer_id and p.campus_school_id = p_school
           left join fin.fee_structure s on s.id = d.structure_id
           left join fin.fee_demand pd on pd.id = d.parent_id
           left join fin.fee_structure ps on ps.id = pd.structure_id
          where l.org_id = fees._fin_org(p_school)
            and coalesce(s.academic_year_id, ps.academic_year_id, case when d.due_date between y.sd and y.ed then p_year end) = p_year)
  select coalesce(sum(net), 0), coalesce(sum(paid), 0),
         coalesce(sum(balance) filter (where status = 'open' and due_date >= (now() at time zone 'Asia/Kolkata')::date), 0),
         coalesce(sum(balance) filter (where status = 'open' and due_date < (now() at time zone 'Asia/Kolkata')::date), 0)
    from dl
   where coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) or coalesce(app.is_finance(), false)
$$;

-- security invoker, as 0822: on CampusTwin the row rules decide, as before
create or replace function public.fee_year_totals(p_year bigint) returns table (billed numeric, collected numeric, due numeric, overdue numeric)
language plpgsql stable security invoker set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if fees.school_source(v_school) = 'fin' then return query select * from fees._fin_year_totals(v_school, p_year); return; end if;
  return query select * from fees.fee_year_totals_ct(p_year);
end $$;

-- ================================================================ 7. online payments: the same names and signatures, by where the order lives
select pg_temp._keep('online_payment_available', '');
select pg_temp._keep('create_payment_order', 'bigint');
select pg_temp._keep('create_application_payment', 'text');
select pg_temp._keep('payment_order_for_gateway', 'text');
select pg_temp._keep('payment_log', 'text, text, jsonb');
select pg_temp._keep('mark_payment_pending', 'text, text');
select pg_temp._keep('set_payment_order_ref', 'text, text');
select pg_temp._keep('fail_payment_order', 'text, text');
select pg_temp._keep('complete_payment_order', 'text, text, numeric, text, timestamp with time zone, text, numeric');
select pg_temp._keep('refund_payment_order', 'text, numeric, text, text');
select pg_temp._keep('payment_gateway_keys', 'bigint, bigint');

-- the order is CampusTwin's (fees.payment_order) or Finance's (fin.fee_pay_order)
create or replace function fees._order_is_ct(p_public_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.payment_order po where po.public_id = p_public_id)
      or not exists (select 1 from fin.fee_pay_order o where o.public_id = p_public_id)
$$;

create or replace function public.online_payment_available() returns table (provider text, mode text)
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id();
begin
  if fees.school_source(v_school) = 'fin' then return query select * from fin.fee_pay_online_available(fees._fin_org(v_school)); return; end if;
  return query select * from fees.online_payment_available_ct();
end $$;

create or replace function public.create_payment_order(p_invoice bigint) returns table (order_public_id text, amount numeric, provider text, mode text)
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_org uuid; v_dem bigint; d fin.fee_demand; p fin.payer; v_name text; v_email text; v_phone text;
begin
  if fees.school_source(v_school) = 'ct' then return query select * from fees.create_payment_order_ct(p_invoice); return; end if;
  v_org := fees._fin_org(v_school);
  v_dem := fees._fin_demand(v_org, p_invoice);
  select * into d from fin.fee_demand where id = v_dem;
  select * into p from fin.payer where id = d.payer_id;
  if d.id is null or p.campus_school_id is distinct from v_school or not coalesce(app.owns_student(p.campus_student_id), false) then
    raise exception 'That bill could not be found';
  end if;
  if d.status = 'cancelled' then raise exception 'This bill is cancelled'; end if;
  select pr.full_name, u.email, coalesce(g.phone, st.phone) into v_name, v_email, v_phone
    from public.profile pr join auth.users u on u.id = pr.id
    left join public.guardian g on g.id = pr.guardian_id left join public.student st on st.id = pr.student_id
   where pr.id = auth.uid();
  return query select * from fin.fee_pay_order_create(v_org, p.id, array[d.id], auth.uid(), v_name, v_email, v_phone);
end $$;

create or replace function public.create_application_payment(p_token text) returns table (order_public_id text, amount numeric, provider text, mode text)
language plpgsql security definer set search_path = '' as $$
declare e public.admission_enquiry; v_fee numeric; v_sample boolean; v_org uuid; g fin.gateway_setting;
begin
  select * into e from public.admission_enquiry where public_token = p_token and length(p_token) = 32;
  if e.id is null or fees.school_source(e.school_id) = 'ct' then return query select * from fees.create_application_payment_ct(p_token); return; end if;
  select * into e from public.admission_enquiry where id = e.id for update;
  if e.app_fee_paid_on is not null then raise exception 'The application fee is already paid'; end if;
  select coalesce(e.app_fee_amount, s.application_fee), s.is_sample into v_fee, v_sample from public.school s where s.id = e.school_id;
  if coalesce(v_fee, 0) <= 0 then raise exception 'There is no application fee to pay'; end if;
  v_org := fees._fin_org(e.school_id);
  select * into g from fin.gateway_setting x where x.org_id = v_org and x.active;
  if v_org is null or g.id is null then raise exception 'Online payment is not switched on at this school; please pay at the office'; end if;
  if g.provider = 'test' and not coalesce(v_sample, false) then raise exception 'Online payment is being set up at this school; please pay at the office'; end if;
  return query select * from fin.fee_pay_order_applicant(v_org, e.school_id, e.id, v_fee, e.guardian_name, e.email, e.phone, e.child_name);
end $$;

create or replace function public.payment_order_for_gateway(p_public_id text)
returns table (id bigint, school_id bigint, public_id text, amount numeric, currency text, status text, provider text, mode text, provider_order_id text,
               config jsonb, secret text, payer_name text, payer_email text, payer_phone text, student_name text, school_name text, school_slug text,
               expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fees._order_is_ct(p_public_id) then return query select * from fees.payment_order_for_gateway_ct(p_public_id); return; end if;
  return query select * from fin.fee_pay_order_for_gateway(p_public_id);
end $$;

create or replace function public.payment_log(p_public_id text, p_kind text, p_detail jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if fees._order_is_ct(p_public_id) then perform fees.payment_log_ct(p_public_id, p_kind, p_detail); return; end if;
  perform fin.fee_pay_log(p_public_id, p_kind, p_detail);
end $$;

create or replace function public.mark_payment_pending(p_public_id text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if fees._order_is_ct(p_public_id) then perform fees.mark_payment_pending_ct(p_public_id, p_note); return; end if;
  perform fin.fee_pay_pending(p_public_id, p_note);
end $$;

create or replace function public.set_payment_order_ref(p_public_id text, p_provider_order_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if fees._order_is_ct(p_public_id) then perform fees.set_payment_order_ref_ct(p_public_id, p_provider_order_id); return; end if;
  perform fin.fee_pay_set_ref(p_public_id, p_provider_order_id);
end $$;

create or replace function public.fail_payment_order(p_public_id text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if fees._order_is_ct(p_public_id) then perform fees.fail_payment_order_ct(p_public_id, p_reason); return; end if;
  perform fin.fee_pay_fail(p_public_id, p_reason);
end $$;

-- The gateway says the money arrived. Finance makes the receipt; an application fee is also recorded on the application here, and the
-- applicant told, exactly when Finance recorded it (as CampusTwin's own completion does).
create or replace function public.complete_payment_order(p_public_id text, p_provider_payment_id text, p_amount numeric, p_provider_order_id text default null,
    p_paid_at timestamptz default null, p_method text default null, p_gateway_fee numeric default null)
returns table (ok boolean, receipt_no text, message text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare o fin.fee_pay_order; r record;
begin
  if fees._order_is_ct(p_public_id) then
    return query select * from fees.complete_payment_order_ct(p_public_id, p_provider_payment_id, p_amount, p_provider_order_id, p_paid_at, p_method, p_gateway_fee);
    return;
  end if;
  select * into o from fin.fee_pay_order x where x.public_id = p_public_id;
  if o.kind = 'application' then
    perform 1 from public.admission_enquiry ae where ae.id = o.enquiry_id for update;
    -- paid at the office meanwhile: kept for a refund (CampusTwin's rule)
    if o.status in ('created', 'pending', 'expired', 'failed')
       and exists (select 1 from public.admission_enquiry ae where ae.id = o.enquiry_id and ae.app_fee_paid_on is not null) then
      perform fin.fee_pay_log(p_public_id, 'confirmed', jsonb_build_object('payment_id', p_provider_payment_id, 'amount', p_amount, 'order_id', p_provider_order_id));
      update fin.fee_pay_order set status = 'review', failure_reason = 'The application fee was already paid', received_amount = round(p_amount, 2),
             provider_payment_id = left(p_provider_payment_id, 120), refund_due = round(p_amount, 2) where id = o.id;
      return query select false, null::text, 'Already paid: kept for refund'::text;
      return;
    end if;
  end if;
  select * into r from fin.fee_pay_complete(p_public_id, p_provider_payment_id, p_amount, p_provider_order_id, p_paid_at, p_method, p_gateway_fee);
  if o.kind = 'application' and r.message = 'Application fee recorded' then
    update public.admission_enquiry set app_fee_amount = o.amount, app_fee_paid_on = (coalesce(p_paid_at, now()) at time zone 'Asia/Kolkata')::date,
      app_fee_ref = left(case when o.mode = 'test' then 'TEST ' else '' end || 'Online ' || coalesce(p_provider_payment_id, ''), 80),
      status = case when status in ('new', 'contacted', 'visit_scheduled') then 'applied' else status end
     where id = o.enquiry_id;
    perform public.notify_applicant(o.campus_school_id, o.enquiry_id, 'admission_fee_paid', 'fee:' || o.public_id,
      jsonb_build_object('amount', to_char(o.amount, 'FM999999990.00'), 'ref', upper(o.public_id), 'link', public.applicant_link(o.enquiry_id)),
      'Application fee received', 'Application fee of Rs {amount} received. Receipt {ref}. {link}', null);
  end if;
  return query select r.ok, r.receipt_no, r.message;
end $$;

-- A refund or chargeback at the gateway. An application fee whose receipt becomes refunded is no longer paid (CampusTwin's rule).
create or replace function public.refund_payment_order(p_public_id text, p_amount numeric, p_ref text, p_kind text default 'refund')
returns table (ok boolean, message text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare o fin.fee_pay_order; r record; v_before text; v_after text;
begin
  if fees._order_is_ct(p_public_id) then return query select * from fees.refund_payment_order_ct(p_public_id, p_amount, p_ref, p_kind); return; end if;
  select * into o from fin.fee_pay_order x where x.public_id = p_public_id;
  select a.status into v_before from fin.fee_applicant_receipt a where a.id = o.applicant_receipt_id;
  select * into r from fin.fee_pay_refund(p_public_id, p_amount, p_ref, p_kind);
  select a.status into v_after from fin.fee_applicant_receipt a where a.id = o.applicant_receipt_id;
  if o.kind = 'application' and v_before = 'posted' and v_after = 'refunded' then
    update public.admission_enquiry set app_fee_paid_on = null,
           app_fee_ref = left(coalesce(app_fee_ref, '') || ' (' || case when p_kind = 'chargeback' then 'chargeback' else 'refund' end || ')', 80)
     where id = o.enquiry_id;
  end if;
  return query select r.ok, r.message;
end $$;

-- Service role only: a gateway's keys for a connection test (the school's own gateways, or its Finance books').
create or replace function public.payment_gateway_keys(p_gateway bigint, p_school bigint) returns table (provider text, mode text, config jsonb, secret text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fees.school_source(p_school) = 'fin' then return query select * from fin.fee_gw_svc_keys(fees._fin_org(p_school), p_gateway); return; end if;
  return query select * from fees.payment_gateway_keys_ct(p_gateway, p_school);
end $$;

-- ================================================================ 8. Finance makes the Razorpay webhook secret itself
create or replace function fin.fee_gw_webhook_secret(p_org uuid, p_id bigint, p_new boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting; v text;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can change gateway keys'; end if;
  select * into g from fin.gateway_setting where id = p_id and org_id = p_org for update;
  if g.id is null then raise exception 'Unknown gateway'; end if;
  if g.provider <> 'razorpay' then raise exception 'Only Razorpay uses a webhook secret here'; end if;
  if coalesce(g.hints, '{}'::jsonb) ? 'webhook_secret' and not coalesce(p_new, false) then
    raise exception 'A webhook secret is saved already. Make a new one only when you change it in Razorpay too';
  end if;
  v := encode(extensions.gen_random_bytes(32), 'hex');
  perform fin._gw_keys_put(g.id, jsonb_build_object('webhook_secret', v));
  insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'webhook_secret_made', jsonb_build_object('gateway', g.id, 'by', auth.uid()));
  return v;
end $$;

-- ================================================================ grants
-- the kept CampusTwin functions are reached only through public.<name> (fee_year_totals is security invoker, so its caller keeps execute)
revoke all on function fees.online_payment_available_ct(), fees.create_payment_order_ct(bigint), fees.create_application_payment_ct(text),
  fees.payment_order_for_gateway_ct(text), fees.payment_log_ct(text, text, jsonb), fees.mark_payment_pending_ct(text, text),
  fees.set_payment_order_ref_ct(text, text), fees.fail_payment_order_ct(text, text),
  fees.complete_payment_order_ct(text, text, numeric, text, timestamptz, text, numeric), fees.refund_payment_order_ct(text, numeric, text, text),
  fees.payment_gateway_keys_ct(bigint, bigint), fees.fee_defaulter_counts_ct()
  from public, anon, authenticated, service_role;
revoke all on function fees.fee_year_totals_ct(bigint) from public, anon;
grant execute on function fees.fee_year_totals_ct(bigint) to authenticated, service_role;

revoke all on function fees._fin_org(bigint), fees._fin_payer(bigint, bigint), fees._source_of_student(bigint), fin._fee_demand_ct_bill(),
  fees._fin_demand(uuid, bigint), fees._ct_lines(bigint), fees._ct_bill(fees.fee_invoice), fees._ct_payment(bigint), fees._fin_lines(bigint),
  fees._fin_bill(fin.fee_demand, bigint), fees._fin_receipt(bigint), fees._fin_refund(bigint), fees.family_due(bigint), fees.family_next_due(bigint),
  fees.bill_title(bigint, bigint, bigint), fees.online_ready(bigint), fees._order_is_ct(text)
  from public, anon, authenticated, service_role;
revoke all on function fees._fin_mode(text) from public, anon;
grant execute on function fees._fin_mode(text) to authenticated, service_role;
-- public.fee_year_totals is security invoker: its caller runs the Finance figures (they check the role themselves)
revoke all on function fees._fin_year_totals(bigint, bigint) from public, anon;
grant execute on function fees._fin_year_totals(bigint, bigint) to authenticated, service_role;
revoke all on function fees.school_source(bigint) from public, anon;
grant execute on function fees.school_source(bigint) to authenticated, service_role;

revoke all on function public.my_fee_ledger(bigint), public.my_fee_summary(bigint[]), public.my_fee_receipt(bigint), public.my_tuition_certificate(bigint, integer),
  public.my_fee_letters(bigint), public.request_fee_letter(bigint, text, text, text), public.payment_order_status(text) from public, anon;
grant execute on function public.my_fee_ledger(bigint), public.my_fee_summary(bigint[]), public.my_fee_receipt(bigint), public.my_tuition_certificate(bigint, integer),
  public.my_fee_letters(bigint), public.request_fee_letter(bigint, text, text, text), public.payment_order_status(text) to authenticated, service_role;

-- the same grants the CampusTwin functions had (0098, 0104, 0177, 0196, 0249, 0822)
grant execute on function public.online_payment_available() to authenticated, service_role;
revoke all on function public.create_payment_order(bigint) from public, anon;
grant execute on function public.create_payment_order(bigint) to authenticated;
revoke all on function public.create_application_payment(text) from public;
grant execute on function public.create_application_payment(text) to anon, authenticated;
revoke all on function public.payment_order_for_gateway(text), public.payment_log(text, text, jsonb), public.mark_payment_pending(text, text),
  public.set_payment_order_ref(text, text), public.fail_payment_order(text, text),
  public.complete_payment_order(text, text, numeric, text, timestamptz, text, numeric), public.refund_payment_order(text, numeric, text, text),
  public.payment_gateway_keys(bigint, bigint) from public, anon, authenticated;
grant execute on function public.payment_order_for_gateway(text), public.payment_log(text, text, jsonb), public.mark_payment_pending(text, text),
  public.set_payment_order_ref(text, text), public.fail_payment_order(text, text),
  public.complete_payment_order(text, text, numeric, text, timestamptz, text, numeric), public.refund_payment_order(text, numeric, text, text),
  public.payment_gateway_keys(bigint, bigint) to service_role;
revoke all on function public.fee_defaulter_counts() from public, anon;
grant execute on function public.fee_defaulter_counts() to authenticated;
revoke all on function public.fee_year_totals(bigint) from public, anon;
grant execute on function public.fee_year_totals(bigint) to authenticated, service_role;

revoke all on function fin.fee_gw_webhook_secret(uuid, bigint, boolean) from public, anon;
grant execute on function fin.fee_gw_webhook_secret(uuid, bigint, boolean) to authenticated;

-- every edited function, checked whole (a body that does not parse stops the migration here)
do $chk$
declare r record;
begin
  perform set_config('check_function_bodies', 'on', true);
  for r in select sig from pg_temp._patched loop execute pg_get_functiondef(r.sig); end loop;
end $chk$;

commit;
notify pgrst, 'reload schema';
