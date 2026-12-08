-- 0867 Fee merge, phase P5 (eternity-plans/fee-merge-plan.md sections 2, 4 and 9): the functions that move one CampusTwin school's fees into its
-- Eternity Finance books, prove the move, and undo it. Nothing runs here: the import, the check and the undo are called by the cut-over and
-- rollback files of deploy/eternity-db/once/fee-cutover/ (through migrate.sh, as postgres), never by people. No data changes.
--
-- Editions: nothing new for anyone. Every edition's fees move the same way; what is college-only stays so (fee letters, loans, course,
-- exam and transcript fees are higher-ed records that simply come along; an automatic sibling rule of a college is brought in without
-- its automatic part, as Finance only gives sibling concessions in schools).
--
-- 1. fin.fee_ct_import(school, limit)  set-based, idempotent through fin.fee_ct_map (every CampusTwin row once), chunk-able: each call does
--    the school's set-up, then the next <limit> students (all of them when null), then, when no student is left, the school's closing work.
--    Mapping (plan 2a-2g):
--      payers      fin._payer_sync (the money link's party reused, else a party "Name (ADM)"), and a payer marked left for a student who left
--                  but has fee records; map 'payer'.
--      heads       CampusTwin heads by name (a same-named head of the same kind is reused; deposits stay deposits; tuition flag kept;
--                  books on: the ledger the money link maps the head to, else 4100 Fee income / 2160 deposits); synthetic heads: Late fee
--                  (a fine head), Transport and Hostel (Operations' heads, else made and set as Operations' heads), mess, opening dues and
--                  one-off charges through 0866's fin._fee_ct_head (Examination fee, Transcript fee ... "Other fees from CampusTwin").
--      structures  one Finance structure per campus, year and class (lines per head, 'once' heads billed in the first instalment), the
--                  instalments as the year's plan (fin.fee_year_plan), copied to the structures; concession types as rules (percent;
--                  an amount is per year; several heads; automatic sibling in schools); each student's latest concession of a type as a
--                  payer concession (active = approved, removed or turned down = ended; pending ones are drained before the freeze and
--                  left out); the late-fee rule as a fine rule (once = flat; per week or month = per day, capped); refund policies.
--      bills       every fees.fee_invoice -> fin.fee_demand with ct_bill_id = the invoice id (same bill ids for every academic module),
--                  its year, section and kind; lines per head (gross), a waived line waived in full; concession lines spread over the
--                  bill's live lines by largest remainder (paise), "Scholarship: X" lines the same way as waivers; a bill without lines (or
--                  whose lines say less than the bill) gets one line of its kind for the difference, lines that say more get one more
--                  concession; a zero or empty bill is a demand with no lines; instalment bills point at their structure and instalment;
--                  a waiver row (fee_adjustment) for each waived line and scholarship line.
--      money       state-based (owner decision D5): every bill's paid amount, every receipt's amount and status, every day's money by
--                  mode and every student's credit match CampusTwin exactly; how a receipt is spread over bills may differ from history.
--                  One Finance receipt per combined receipt (fees.receipt_group, its RC- number) and one per other receipt row (its R-
--                  number); a number another campus of the same books already used gets "/<campus id>". Cancelled and bounced receipts
--                  keep their status (a cancel row; the cheque bounced); refunds are refund rows taken from the student's receipts as
--                  refunded advance; what is left after the bills' paid amounts is the advance (= the student's credit). Cheques and
--                  DDs keep their state. Counter day closes, fee letters (content frozen as issued), online orders and their events (same
--                  public ids; paid application fees get their Finance applicant receipt), the gateway itself (keys copied into a new
--                  vault secret; not switched on when the books already take payments) and the payment profile.
--      sponsors    sponsor shares become scholarship sponsor disbursements (0863): the sponsor, "<sponsor> sponsorship" per year, the
--                  student's approved award (the shares not rejected), one disbursement per share with its state.
--      scholarships applications of the campus get their payer, fee credits their demand (the num_nonnulls checks now allow both).
--      books       state L (money link on): the link's vouchers are reused (bills: its sales invoice; receipts and refunds: its receipt
--                  and payment), nothing is posted. State N (books on, link off: the nightly sync posted collections): nothing is posted
--                  for the history, then ONE opening receivable journal (D3): Dr each payer's dues less advance, Cr "Fees receivable
--                  brought forward" (3300, made under 3000 Equity when missing), in parts of 2,000 payers; the demands still in force carry
--                  it (as fin.fee_books_start). State B (Finance Basic): no books, nothing posts. The voucher count and trial balance are
--                  taken before the first call; fin.fee_ct_recon proves them unchanged (L, B) or changed by the opening journal only (N).
--      numbers     the receipt series continues CampusTwin's (R-<year>-000001; per campus when the books serve several campuses).
--    No signed-in person: the work runs as the system; Finance's webhooks, audit rows and the family's "payment received" notice are not
--    raised for history.
-- 2. fin.fee_ct_recon(school)  jsonb of every check of plan 4c; 'total' must be 0: bills (each bill: demand, amount, paid, status), bills
--    only in Finance, payers, credit per student, head x year, concessions and waivers per year, money per day and mode, refunds per day,
--    receipt numbers, cheques, day closes, gateway orders, letters, structures, student concessions, bill columns of the academic modules,
--    the gates (overdue_fees for hall tickets and holds, and the family's due) for every student, and the books (before the switch).
--    'ready' lists what must be drained before the switch (pending approvals, concessions, letters, orders the bank is still confirming,
--    waiting money-link events); not in 'total'.
-- 3. fin.fee_ct_rollback(school)  within 14 days of the switch (D10): what Finance did for the school since the switch is written back into
--    CampusTwin (bills raised there with the same bill ids, net changes as concession or added lines, cancellations, receipts with their
--    numbers, cancels, bounces, refunds, credit moved between bills so each bill's paid amount matches, orders, events, letters, day closes);
--    the school goes back to CampusTwin; recon must be zero (else nothing changes); then the school's fee records leave Finance (payers,
--    heads, structures and rules stay). Real postings stay in the books. No notices, webhooks or money-link postings are sent for the copies.
-- 4. Order routing after a switch: an order kept on both sides (the import) is completed where the school's fees are now (fees._order_is_ct,
--    public.payment_order_status).
-- 5. P4 leftovers: management_overview, acad.mgmt_summary, he_head_summary and he_finance_summary read fees.bill and fees.money (either
--    source); the deceased-student waiver is done in Finance for a cut-over school; fin._fee_ct_head_name knows 'other'.
-- 6. public.fin_my_access(): for CampusTwin's office redirects, the signed-in staff member's Finance books and fee areas when this school's
--    fees are kept in Finance.
-- 7. A P4 fix: public.ct_import runs as the signed-in office person, so its cut-over branch for opening balances (Finance reads and the
--    system-only public.ct_raise_bill) moves into fees.ct_import_opening_fin (security definer, the school's office only; same answer).
-- Text patches (each anchor found exactly once or the migration stops; a function with no top-level begin stops it too): fin.wh_trg_demand,
-- fin.wh_trg_fee_receipt, fin._ct_receipt_events, public.payment_order_status, fees.fees_on_student_exit, public.ct_import, the CampusTwin fee
-- triggers that tell other parts (fees.link_fin_emit_invoices, fees.link_fin_payment_trg, fees.link_fin_cheque_trg, public.outbox_fee_payment,
-- public._ct_wh_fee_payment) and public.fee_payment_before_insert (a written-back receipt keeps its number). Swaps: management_overview,
-- acad.mgmt_summary, he_head_summary. Replaced whole: fees._order_is_ct (0865), he_finance_summary (0535), fin._fee_ct_head_name (0866).
-- Self-test: scripts/test-0867.sql. Needs 0041-0866. Idempotent.
begin;

create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  execute replace(d, p_find, p_repl);
end $$;

create function pg_temp._swap(p_sig regprocedure, p_find text, p_repl text, p_n int) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n = 0 and position(p_repl in d) > 0 then return; end if;             -- already swapped
  if n <> p_n then raise exception 'swap of % in % found % times, expected %', p_find, p_sig, n, p_n; end if;
  execute replace(d, p_find, p_repl);
end $$;

-- a line put right after the function's first top-level "begin" (its body's own); stops when there is none
create function pg_temp._first(p_sig regprocedure, p_line text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); i int;
begin
  if position(p_line in d) > 0 then return; end if;                       -- already there
  i := position(E'\nbegin\n' in d);
  if i = 0 then raise exception 'no top-level begin in %', p_sig; end if;
  execute substr(d, 1, i + 6) || p_line || E'\n' || substr(d, i + 7);
end $$;

-- ================================================================ 1. the map, the runs, the money read
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'fin.fee_ct_map'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%sponsor_share%' loop
    execute format('alter table fin.fee_ct_map drop constraint %I', c.conname);
  end loop;
end $$;
alter table fin.fee_ct_map add constraint fee_ct_map_kind_one check (kind in ('payer', 'student', 'head', 'structure', 'instalment', 'concession_type',
  'student_concession', 'late_rule', 'invoice', 'invoice_line', 'waiver', 'payment', 'receipt_group', 'receipt_cancel', 'refund', 'cheque', 'cash_day',
  'letter', 'pay_order', 'pay_event', 'applicant_receipt', 'gateway', 'refund_policy', 'sponsor_share'));
create index if not exists fee_ct_map_school_ct on fin.fee_ct_map (school_id, kind, ct_id);

-- one row per school brought in: the books' state and their figures before the first call, when it finished, switched, rolled back
create table if not exists fin.fee_ct_run (
  school_id        bigint primary key,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  books_state      text not null check (books_state in ('L', 'N', 'B')),
  vouchers_before  bigint not null default 0,
  tb_before        jsonb not null default '{}'::jsonb,
  opening_vouchers bigint[],
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  switched_at      timestamptz,
  rolled_back_at   timestamptz,
  last_recon       jsonb,
  result           jsonb
);
alter table fin.fee_ct_run enable row level security;
revoke all on fin.fee_ct_run from public, anon, authenticated;
grant select on fin.fee_ct_run to service_role;

-- money in and out per school, CampusTwin's rows as they are for schools on CampusTwin, Finance's receipts and refunds for cut-over schools
-- (the dashboards' collections)
create or replace view fees.money as
  select p.school_id, p.student_id, p.paid_on, p.amount, coalesce(p.is_refund, false) as is_refund, coalesce(p.is_test, false) as is_test, p.mode
    from fees.fee_payment p
   where not exists (select 1 from fees.cutover c where c.school_id = p.school_id and c.source = 'fin')
  union all
  select pa.campus_school_id, pa.campus_student_id, r.receipt_date, r.amount, false,
         exists (select 1 from fin.fee_pay_order o where o.receipt_id = r.id and o.mode = 'test'), fees._fin_mode(r.mode)
    from fin.fee_receipt r
    join fin.payer pa on pa.id = r.payer_id
    join fees.cutover c on c.school_id = pa.campus_school_id and c.source = 'fin' and c.org_id = r.org_id
   where r.status = 'posted'
  union all
  select pa.campus_school_id, pa.campus_student_id, (a.created_at at time zone 'Asia/Kolkata')::date, a.amount, true, false, 'bank'
    from fin.fee_adjustment a
    join fin.payer pa on pa.id = a.payer_id
    join fees.cutover c on c.school_id = pa.campus_school_id and c.source = 'fin' and c.org_id = a.org_id
   where a.kind in ('refund', 'deposit_refund');
revoke all on fees.money from public, anon, authenticated;
grant select on fees.money to service_role;

-- ================================================================ 2. scholarships: a campus application may carry its payer, a fee credit its demand
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'fin.scholarship_application'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%num_nonnulls(payer_id, campus_student_id) = 1%' loop
    execute format('alter table fin.scholarship_application drop constraint %I', c.conname);
  end loop;
  for c in select conname from pg_constraint where conrelid = 'fin.scholarship_disbursement'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) like '%num_nonnulls(demand_id, campus_invoice_id) = 1%' loop
    execute format('alter table fin.scholarship_disbursement drop constraint %I', c.conname);
  end loop;
end $$;
alter table fin.scholarship_application drop constraint if exists scholarship_application_who;
alter table fin.scholarship_application add constraint scholarship_application_who check (num_nonnulls(payer_id, campus_student_id) >= 1);
alter table fin.scholarship_disbursement drop constraint if exists scholarship_disbursement_bill;
alter table fin.scholarship_disbursement add constraint scholarship_disbursement_bill check (mode <> 'fee_credit' or num_nonnulls(demand_id, campus_invoice_id) >= 1);

-- ================================================================ 3. history is not news; written-back rows are not news either
-- Finance's own webhooks: nothing for the import's statements
select pg_temp._first('fin.wh_trg_demand()', E'  if current_setting(''fin.ct_import'', true) = ''on'' then return null; end if;   -- 0867: history brought in from CampusTwin');
select pg_temp._first('fin.wh_trg_fee_receipt()', E'  if current_setting(''fin.ct_import'', true) = ''on'' then return null; end if;   -- 0867: history brought in from CampusTwin');
-- the family's notice and the fee.paid webhook of a cut-over school: never for a receipt brought in from CampusTwin
select pg_temp._patch('fin._ct_receipt_events()',
  E'  if r.id is null or r.status <> ''posted'' then return null; end if;\n',
  E'  if r.id is null or r.status <> ''posted'' then return null; end if;\n'
  || E'  if exists (select 1 from fin.fee_ct_map m where m.org_id = r.org_id and m.kind in (''payment'', ''receipt_group'') and m.fin_id = r.id) then return null; end if;   -- 0867: history\n');
-- CampusTwin's fee triggers that tell the money link, the family and webhooks: quiet while a rollback writes Finance's work back
select pg_temp._first('fees.link_fin_emit_invoices(jsonb)', E'  if current_setting(''fees.replay'', true) = ''on'' then return; end if;   -- 0867: written back from Finance');
select pg_temp._first('fees.link_fin_payment_trg()', E'  if current_setting(''fees.replay'', true) = ''on'' then return null; end if;   -- 0867: written back from Finance');
select pg_temp._first('fees.link_fin_cheque_trg()', E'  if current_setting(''fees.replay'', true) = ''on'' then return null; end if;   -- 0867: written back from Finance');
select pg_temp._first('public.outbox_fee_payment()', E'  if current_setting(''fees.replay'', true) = ''on'' then return null; end if;   -- 0867: written back from Finance');
select pg_temp._first('public._ct_wh_fee_payment()', E'  if current_setting(''fees.replay'', true) = ''on'' then return null; end if;   -- 0867: written back from Finance');
-- a receipt written back keeps the number Finance gave it
select pg_temp._first('public.fee_payment_before_insert()',
  E'  if current_setting(''fees.replay'', true) = ''on'' and new.receipt_no is not null and new.student_id is not null then return new; end if;   -- 0867: written back from Finance');

-- ================================================================ 4. an order kept on both sides is completed where the school's fees are now
create or replace function fees._order_is_ct(p_public_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from fees.payment_order po where po.public_id = p_public_id
                  and (fees.school_source(po.school_id) = 'ct' or not exists (select 1 from fin.fee_pay_order o where o.public_id = p_public_id)))
      or not exists (select 1 from fin.fee_pay_order o where o.public_id = p_public_id)
$$;
select pg_temp._patch('public.payment_order_status(text)',
  E'  if exists (select 1 from fees.payment_order po where po.public_id = p_public_id) then\n',
  E'  if fees._order_is_ct(p_public_id) and exists (select 1 from fees.payment_order po where po.public_id = p_public_id) then   -- 0867: where the school''s fees are now\n');

-- ================================================================ 5. helpers
-- 0866's head names, and one for charges of no other kind
create or replace function fin._fee_ct_head_name(p_key text) returns text
language sql immutable set search_path = '' as $$
  select case p_key
    when 'exam' then 'Examination fee'
    when 'supplementary' then 'Supplementary and improvement exam fee'
    when 'revaluation' then 'Revaluation fee'
    when 'retotalling' then 'Retotalling fee'
    when 'photocopy' then 'Answer script photocopy fee'
    when 'transcript' then 'Transcript fee'
    when 'course' then 'Course registration fee'
    when 're_registration' then 'Course re-registration fee'
    when 'semester_late' then 'Late semester registration fee'
    when 'condonation' then 'Attendance condonation fee'
    when 'transfer' then 'Campus transfer fee'
    when 'mess' then 'Mess charges'
    when 'opening' then 'Opening dues'
    when 'other' then 'Other fees from CampusTwin'
  end
$$;

-- the Finance books a school's fees go to (the cut-over's, else the money link's route: Finance Basic or the institution's books)
create or replace function fin._fee_ct_org(p_school bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select fees._fin_org(p_school)
$$;

-- L: books with the money link on for this campus; N: books, link off (the nightly sync); B: Finance Basic, no books
create or replace function fin._fee_ct_state(p_org uuid, p_school bigint) returns text
language sql stable security definer set search_path = '' as $$
  select case when not fin.books_on(p_org) then 'B' when core.link_on_school(p_school, 'campustwin_finance_fees') then 'L' else 'N' end
$$;

-- the trial balance of a set of books: {account id: debit less credit}
create or replace function fin._fee_ct_tb(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.account_id::text, x.bal), '{}'::jsonb)
    from (select g.account_id, sum(g.debit - g.credit) bal from fin.gl_entry g where g.org_id = p_org group by g.account_id having sum(g.debit - g.credit) <> 0) x
$$;

-- a CampusTwin staff record's login, and back
create or replace function fin._fee_ct_user(p_staff bigint) returns uuid
language sql stable security definer set search_path = '' as $$
  select pm.user_id from public.person_membership pm where pm.staff_id = p_staff
$$;
create or replace function fin._fee_ct_staff(p_user uuid, p_school bigint) returns bigint
language sql stable security definer set search_path = '' as $$
  select pm.staff_id from public.person_membership pm where pm.user_id = p_user and pm.school_id = p_school and pm.role = 'staff'
$$;

-- CampusTwin payment modes in Finance's words (fees._fin_mode is the other way)
create or replace function fin._fee_ct_mode(p text) returns text
language sql immutable set search_path = '' as $$
  select case p when 'bank' then 'neft' when 'online' then 'gateway' when 'cash' then 'cash' when 'cheque' then 'cheque' when 'dd' then 'dd'
                when 'upi' then 'upi' when 'card' then 'card' when 'loan' then 'loan' else 'neft' end
$$;

-- An income or deposit ledger for a head brought in (books on): the one the money link maps the CampusTwin key to, else the standard one.
create or replace function fin._fee_ct_acct(p_org uuid, p_link_key text, p_code text, p_name text, p_parent text, p_root text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if not fin.books_on(p_org) then return null; end if;
  select m.account_id into v from fin.link_map m join fin.account a on a.id = m.account_id and a.org_id = p_org and a.active and not a.is_group
   where m.org_id = p_org and m.link_key = 'campustwin_finance_fees' and m.source_key = p_link_key;
  if v is not null then return v; end if;
  v := fin._link_ensure_acct(p_org, p_code, p_name, p_parent, p_root, null);
  if not exists (select 1 from fin.account a where a.id = v and a.active and not a.is_group) then
    raise exception 'Account % in these books is not an active ledger: map "%" in Finance > Settings > Linked postings first', p_code, p_name;
  end if;
  return v;
end $$;

-- The Finance head of a line key: 'head:<CampusTwin head id>' (brought in first), 'late_fee' (a fine head), 'transport' / 'hostel'
-- (Operations' heads, made and set when missing), or a kind of one-off charge (0866's fin._fee_ct_head).
create or replace function fin._fee_ct_key_head(p_org uuid, p_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; v_name text; v_acc bigint;
begin
  if p_key like 'head:%' then
    select m.fin_id into v from fin.fee_ct_map m where m.org_id = p_org and m.kind = 'head' and m.ct_id = substr(p_key, 6)::bigint;
    if v is null then raise exception 'CampusTwin fee head % was not brought in', substr(p_key, 6); end if;
    return v;
  end if;
  if p_key = 'late_fee' then
    select h.id into v from fin.fee_head h where h.org_id = p_org and h.kind = 'fine' and lower(h.name) = 'late fee';
    if v is null then
      v_acc := case when fin.books_on(p_org) then coalesce((select f.fine_account from fin.fee_settings f where f.org_id = p_org),
                                                            fin._fee_ct_acct(p_org, 'kind:late_fee', '4130', 'Fine and late fee income', '4000', 'income')) end;
      insert into fin.fee_head (org_id, name, kind, account_id) values (p_org, 'Late fee', 'fine', v_acc) on conflict (org_id, name) do nothing returning id into v;
      if v is null then raise exception 'A Finance fee head named "Late fee" exists but is not a fine head: rename it first'; end if;
    end if;
    return v;
  end if;
  if p_key in ('transport', 'hostel') then
    select o.head_id into v from fin.fee_ops_head o where o.org_id = p_org and o.kind = p_key;
    if v is not null then return v; end if;
    v_name := case p_key when 'transport' then 'Transport fee' else 'Hostel fee' end;
    select h.id into v from fin.fee_head h where h.org_id = p_org and lower(h.name) = lower(v_name) and h.kind in ('fee', 'charge') and not h.taxable;
    if v is null then
      v_acc := fin._fee_ct_acct(p_org, 'kind:' || p_key, case p_key when 'transport' then '4110' else '4900' end,
                                case p_key when 'transport' then 'Transport fee income' else 'Other fee income' end, '4000', 'income');
      insert into fin.fee_head (org_id, name, kind, account_id) values (p_org, v_name, 'charge', v_acc) on conflict (org_id, name) do nothing returning id into v;
      if v is null then raise exception 'A Finance fee head named "%" exists but cannot take these charges: rename it first', v_name; end if;
    end if;
    insert into fin.fee_ops_head (org_id, kind, head_id) values (p_org, p_key, v) on conflict (org_id, kind) do nothing;
    return v;
  end if;
  return fin._fee_ct_head(p_org, p_key);
end $$;

-- the kind of one-off charge each bill is (the module that raised it, else its title), set-based for a school (or some of its students)
create or replace function fin._fee_ct_bill_kinds(p_school bigint, p_students bigint[] default null)
returns table (invoice_id bigint, head_key text)
language sql stable security definer set search_path = '' as $$
  with inv as (select i.id, i.title from fees.fee_invoice i where i.school_id = p_school and (p_students is null or i.student_id = any (p_students))),
  ref as (
    select q.fee_invoice_id id, 'mess'::text k, 1 o from ops.mess_bill q join inv on inv.id = q.fee_invoice_id
    union all select q.invoice_id, 'course', 2 from acad.course_registration q join inv on inv.id = q.invoice_id
    union all select q.invoice_id, 'exam', 3 from exam.exam_registration q join inv on inv.id = q.invoice_id
    union all select q.invoice_id, 'supplementary', 4 from exam.supp_registration q join inv on inv.id = q.invoice_id
    union all select q.invoice_id, 'revaluation', 5 from exam.reval_request q join inv on inv.id = q.invoice_id
    union all select q.invoice_id, 'transcript', 6 from exam.transcript_request q join inv on inv.id = q.invoice_id
    union all select q.invoice_id, 'transfer', 7 from public.transfer_request q join inv on inv.id = q.invoice_id
    union all select q.fine_invoice_id, 'semester_late', 8 from acad.semester_registration q join inv on inv.id = q.fine_invoice_id),
  r1 as (select distinct on (ref.id) ref.id, ref.k from ref order by ref.id, ref.o)
  select inv.id, case
    when r1.k = 'course' then case when inv.title like 'Re-registration fee%' then 're_registration' else 'course' end
    when r1.k = 'revaluation' then case when inv.title ilike 'retotalling%' then 'retotalling' when inv.title ilike 'photocopy%' then 'photocopy' else 'revaluation' end
    when r1.k is not null then r1.k
    when inv.title like 'Condonation fee:%' then 'condonation'
    when inv.title like 'Course registration:%' then 'course'
    when inv.title like 'Re-registration fee:%' then 're_registration'
    when inv.title like 'Transcript fee #%' then 'transcript'
    when inv.title like 'Campus transfer fee #%' then 'transfer'
    when inv.title like 'Late semester registration fee%' then 'semester_late'
    when inv.title like 'Exam fee:%' then 'exam'
    when inv.title like 'Supplementary exam fee:%' or inv.title like 'Improvement exam fee:%' then 'supplementary'
    when inv.title ilike 'Revaluation fee:%' then 'revaluation'
    when inv.title ilike 'Retotalling fee:%' then 'retotalling'
    when inv.title ilike 'Photocopy fee:%' then 'photocopy'
    when inv.title = 'Opening balance' then 'opening'
    else 'other' end
    from inv left join r1 on r1.id = inv.id
$$;

-- A school's fee lines as Finance will hold them (shared by the import and the check). Per bill: each charge-like line (gross; a waived
-- line waived in full), one line of the bill's kind for what the bill says beyond its lines, the concessions spread over the live lines
-- by largest remainder in paise, then "Scholarship:" concessions the same way as waivers on what is left. p_students null: every student.
create or replace function fin._fee_ct_src_lines(p_school bigint, p_students bigint[] default null)
returns table (invoice_id bigint, ord integer, ct_line_id bigint, head_key text, gross numeric, concession numeric, waived numeric, whole boolean)
language sql stable security definer set search_path = '' as $$
  with inv as (
    select i.id, i.amount, i.title from fees.fee_invoice i
     where i.school_id = p_school and (p_students is null or i.student_id = any (p_students))),
  bk as (select k.invoice_id, k.head_key from fin._fee_ct_bill_kinds(p_school, p_students) k),
  raw as (
    select l.invoice_id, l.id, l.kind, l.fee_head_id, l.amount, l.waived, bk.head_key bill_key
      from fees.fee_invoice_line l join inv on inv.id = l.invoice_id left join bk on bk.invoice_id = l.invoice_id
     where l.kind <> 'concession' and l.amount > 0),
  conc as (
    select l.invoice_id,
           coalesce(sum(l.amount) filter (where not (coalesce(l.label, '') like 'Scholarship: %' or coalesce(l.label, '') like 'Waived: %')), 0) c,
           coalesce(sum(l.amount) filter (where coalesce(l.label, '') like 'Scholarship: %' or coalesce(l.label, '') like 'Waived: %'), 0) s
      from fees.fee_invoice_line l join inv on inv.id = l.invoice_id
     where l.kind = 'concession' and not l.waived and l.amount > 0
     group by l.invoice_id),
  live as (select r.invoice_id, sum(r.amount) v from raw r where not r.waived group by r.invoice_id),
  adj as (
    select inv.id, bk.head_key bill_key, coalesce(c.c, 0) c, coalesce(c.s, 0) s,
           greatest(inv.amount - greatest(coalesce(lv.v, 0) - coalesce(c.c, 0) - coalesce(c.s, 0), 0), 0) extra_line,
           greatest(greatest(coalesce(lv.v, 0) - coalesce(c.c, 0) - coalesce(c.s, 0), 0) - inv.amount, 0) extra_conc
      from inv left join conc c on c.invoice_id = inv.id left join live lv on lv.invoice_id = inv.id left join bk on bk.invoice_id = inv.id),
  ln as (
    select r.invoice_id, r.id ct_line_id, (row_number() over (partition by r.invoice_id order by r.id))::int ord,
           case r.kind when 'charge' then case when r.fee_head_id is not null then 'head:' || r.fee_head_id else 'other' end
                       when 'late_fee' then 'late_fee' when 'transport' then 'transport' when 'hostel' then 'hostel'
                       else coalesce(r.bill_key, 'other') end head_key,
           r.amount gross, r.waived
      from raw r
    union all
    select a.id, null::bigint, 100000, coalesce(a.bill_key, 'other'), a.extra_line, false from adj a where a.extra_line > 0),
  g as (select ln.invoice_id, sum(ln.gross) gsum from ln where not ln.waived group by ln.invoice_id),
  tt as (select a.id invoice_id, least(a.c + a.extra_conc, coalesce(g.gsum, 0)) ctot, a.s, coalesce(g.gsum, 0) gsum
           from adj a left join g on g.invoice_id = a.id),
  c1 as (select ln.*, tt.ctot, tt.s, tt.gsum,
                case when ln.waived or tt.gsum = 0 then 0 else floor(tt.ctot * ln.gross * 100 / tt.gsum) end fl,
                case when ln.waived or tt.gsum = 0 then 0 else tt.ctot * ln.gross * 100 / tt.gsum - floor(tt.ctot * ln.gross * 100 / tt.gsum) end rem
           from ln join tt on tt.invoice_id = ln.invoice_id),
  c2 as (select c1.*, round(c1.ctot * 100) - sum(c1.fl) over (partition by c1.invoice_id) k,
                row_number() over (partition by c1.invoice_id order by c1.waived, c1.rem desc, c1.ord) rk
           from c1),
  c3 as (select c2.*, (c2.fl + case when not c2.waived and c2.rk <= c2.k then 1 else 0 end) / 100.0 conc,
                case when c2.waived then 0 else c2.gross - (c2.fl + case when c2.rk <= c2.k then 1 else 0 end) / 100.0 end cap
           from c2),
  s1 as (select c3.*, sum(c3.cap) over (partition by c3.invoice_id) capsum from c3),
  s2 as (select s1.*, least(s1.s, s1.capsum) stot,
                case when s1.capsum = 0 then 0 else floor(least(s1.s, s1.capsum) * s1.cap * 100 / s1.capsum) end fl2,
                case when s1.capsum = 0 then 0 else least(s1.s, s1.capsum) * s1.cap * 100 / s1.capsum - floor(least(s1.s, s1.capsum) * s1.cap * 100 / s1.capsum) end rem2
           from s1),
  s3 as (select s2.*, round(s2.stot * 100) - sum(s2.fl2) over (partition by s2.invoice_id) k2,
                row_number() over (partition by s2.invoice_id order by (s2.cap > 0) desc, s2.rem2 desc, s2.ord) rk2
           from s2)
  select s3.invoice_id, s3.ord, s3.ct_line_id, s3.head_key, s3.gross, s3.conc,
         case when s3.waived then s3.gross else (s3.fl2 + case when s3.cap > 0 and s3.rk2 <= s3.k2 then 1 else 0 end) / 100.0 end, s3.waived
    from s3
$$;

-- A school's receipts as Finance will hold them: a combined receipt (all its rows in the same state) is one receipt, every other receipt
-- row one; cancelled and bounced ones with the day and reason of their reversal. p_students null: every student.
create or replace function fin._fee_ct_src_units(p_school bigint, p_students bigint[] default null)
returns table (unit_key text, group_id bigint, first_id bigint, ids bigint[], student_id bigint, number text, paid_on date, amount numeric, mode text,
               reference text, note text, status text, is_test boolean, received_by bigint, created_at timestamptz, cheque_status text, cleared_on date,
               rev_on date, rev_at timestamptz, rev_reason text)
language sql stable security definer set search_path = '' as $$
  with p as (
    select x.* from fees.fee_payment x
     where x.school_id = p_school and coalesce(x.kind, 'payment') = 'payment' and not coalesce(x.is_refund, false) and x.mode <> 'credit'
       and (p_students is null or x.student_id = any (p_students))),
  whole as (select p.group_id from p where p.group_id is not null group by p.group_id having count(distinct coalesce(p.status, 'valid')) = 1),
  u as (
    select case when w.group_id is not null then 'g' || p.group_id else 'p' || p.id end k, w.group_id gid, p.*
      from p left join whole w on w.group_id = p.group_id),
  rv as (
    select r.reversal_of, min(r.paid_on) rev_on, max(r.created_at) rev_at, max(coalesce(r.cancel_reason, r.note)) rev_reason
      from fees.fee_payment r where r.school_id = p_school and r.kind in ('cancel', 'bounce') and r.reversal_of in (select id from p) group by r.reversal_of)
  select u.k, min(u.gid), min(u.id), array_agg(u.id order by u.id), min(u.student_id),
         coalesce(min(g.receipt_no), min(u.receipt_no)), min(u.paid_on), sum(u.amount), min(u.mode),
         min(u.reference), string_agg(nullif(btrim(u.note), ''), '; ' order by u.id),
         min(coalesce(u.status, 'valid')), bool_or(coalesce(u.is_test, false)), min(u.received_by), min(u.created_at),
         min(u.cheque_status), min(u.cleared_on), min(rv.rev_on), max(rv.rev_at), max(coalesce(u.cancel_reason, rv.rev_reason))
    from u left join fees.receipt_group g on g.id = u.gid left join rv on rv.reversal_of = u.id
   group by u.k
$$;

-- a reason of at least three characters (fee_adjustment's rule)
create or replace function fin._fee_ct_reason(p text, p_default text) returns text
language sql immutable set search_path = '' as $$
  select left(case when char_length(btrim(coalesce(p, ''))) >= 3 then btrim(p) else p_default end, 300)
$$;

-- ================================================================ 6. the import
create or replace function fin.fee_ct_import(p_school bigint, p_limit integer default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_run fin.fee_ct_run; v_state text; v_multi boolean; v_campus text; v_he boolean; v_ctx jsonb; v_acct uuid;
  v_ids bigint[]; v_left bigint; v_out jsonb := '{}'::jsonb; r record; v bigint; v2 bigint; v_name text; v_acc bigint; v_plan bigint; v_fy text;
  v_plans bigint[] := '{}'; v_js jsonb; v_sec text; v_scope text; v_recv bigint; v_bf bigint; v_par bigint; v_vouchers bigint[] := '{}';
  v_last int; v_chunk int; v_side numeric; v_lines jsonb; v_n int;
  sq_d regclass := pg_get_serial_sequence('fin.fee_demand', 'id')::regclass;
  sq_l regclass := pg_get_serial_sequence('fin.fee_demand_line', 'id')::regclass;
  sq_r regclass := pg_get_serial_sequence('fin.fee_receipt', 'id')::regclass;
  sq_a regclass := pg_get_serial_sequence('fin.fee_adjustment', 'id')::regclass;
  sq_t regclass := pg_get_serial_sequence('fin.fee_letter_request', 'id')::regclass;
  sq_o regclass := pg_get_serial_sequence('fin.fee_pay_order', 'id')::regclass;
begin
  if p_school is null or not exists (select 1 from public.school s where s.id = p_school) then raise exception 'Unknown school %', p_school; end if;
  if fees.school_source(p_school) = 'fin' and not exists (select 1 from fin.fee_ct_run x where x.school_id = p_school and x.switched_at is null) then
    raise exception 'School % already keeps its fees in Eternity Finance', p_school;
  end if;
  v_org := fin._fee_ct_org(p_school);
  if v_org is null then raise exception 'School % has no Finance books to bring its fees into (Finance Basic, or a route in Linked postings)', p_school; end if;
  if not (p_school = any (fin._link_my_schools(v_org))) then raise exception 'School % does not keep its fees in these books', p_school; end if;
  v_acct := core.account_of_org(v_org);
  select * into v_run from fin.fee_ct_run where school_id = p_school for update;
  if v_run.school_id is not null and (v_run.rolled_back_at is not null or v_run.org_id <> v_org) then
    if exists (select 1 from fin.fee_ct_map m where m.school_id = p_school) then
      raise exception 'School % still has records brought into other books; roll them back first', p_school;
    end if;
    delete from fin.fee_ct_run where school_id = p_school;
    v_run := null;
  end if;
  if v_run.school_id is null then
    insert into fin.fee_ct_run (school_id, org_id, books_state, vouchers_before, tb_before)
    values (p_school, v_org, fin._fee_ct_state(v_org, p_school), (select count(*) from fin.voucher x where x.org_id = v_org), fin._fee_ct_tb(v_org))
    returning * into v_run;
  end if;
  v_state := v_run.books_state;
  if v_state <> 'B' and not exists (select 1 from fin.settings s where s.org_id = v_org and s.receivable_account is not null) then
    raise exception 'These Finance books have no fees receivable account yet (Finance > Settings)';
  end if;
  v_multi := cardinality(fin._link_my_schools(v_org)) > 1;
  select s.name into v_campus from public.school s where s.id = p_school;
  v_he := coalesce(public.is_higher_ed(p_school), false);
  v_ctx := fees._as_system(v_org);
  perform set_config('fin.quiet', 'on', true);
  perform set_config('fin.ct_import', 'on', true);
  -- work tables (this transaction only)
  create temp table if not exists _lp (student_id bigint, adm text, nm text, left_on date, class_id bigint, class_name text, section_id bigint, section_name text,
      academic_year_id bigint, guardian_name text, phone text, email text, party_id bigint) on commit drop;
  create temp table if not exists _pm (student_id bigint primary key, payer_id bigint) on commit drop;
  create temp table if not exists _bi (ct_id bigint primary key, new_id bigint, payer_id bigint, student_id bigint, section_id bigint, academic_year_id bigint,
      title text, amount numeric, paid_amount numeric, due_date date, status text, created_at timestamptz, instalment_id bigint, inst_no smallint, class_id bigint,
      ct_kind text, src text, structure_id bigint) on commit drop;
  create temp table if not exists _sl (invoice_id bigint, ord integer, ct_line_id bigint, head_key text, gross numeric, concession numeric, waived numeric, whole boolean, new_id bigint) on commit drop;
  create temp table if not exists _hk (key text primary key, head_id bigint) on commit drop;
  create temp table if not exists _ru (unit_key text, group_id bigint, first_id bigint, ids bigint[], student_id bigint, number text, paid_on date, amount numeric,
      mode text, reference text, note text, status text, is_test boolean, received_by bigint, created_at timestamptz, cheque_status text, cleared_on date,
      rev_on date, rev_at timestamptz, rev_reason text, new_id bigint, payer_id bigint, num text, voucher_id bigint) on commit drop;
  create temp table if not exists _rf (ct_id bigint, student_id bigint, payer_id bigint, invoice_id bigint, amount numeric, paid_on date, receipt_no text, note text,
      created_at timestamptz, new_id bigint, voucher_id bigint) on commit drop;
  create temp table if not exists _lq (line_id bigint, payer_id bigint, want numeric, lend numeric) on commit drop;
  create temp table if not exists _rc (receipt_id bigint, payer_id bigint, advref numeric, c numeric, rend numeric) on commit drop;
  create temp table if not exists _lt (ct_id bigint, new_id bigint) on commit drop;
  create temp table if not exists _po (ct_id bigint, new_id bigint) on commit drop;
  create temp table if not exists _ob (party_id bigint, amt numeric(15,2), chunk int) on commit drop;
  if not exists (select 1 from fin.fee_settings f where f.org_id = v_org) then
    insert into fin.fee_settings (org_id, receipt_title) values (v_org, 'Fee receipt') on conflict (org_id) do nothing;
  end if;

  -- ------------------------------------------------ the school's set-up (each part only what is not brought in yet)
  -- fee heads
  for r in select h.id, btrim(h.name) nm, coalesce(h.is_active, true) act, coalesce(h.is_tuition, false) tu, coalesce(h.is_deposit, false) dep,
                  row_number() over (partition by lower(btrim(h.name)) order by h.id) dup
             from fees.fee_head h
            where h.school_id = p_school
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'head' and m.ct_id = h.id)
            order by h.id loop
    v := null;
    v_name := left(r.nm, 70) || case when r.dup > 1 then ' (' || r.dup || ')' else '' end;
    select x.id into v from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name) and (x.kind = 'deposit') = r.dep and x.kind <> 'fine';
    if v is null and exists (select 1 from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name)) then
      v_name := left(r.nm, 45) || ' (' || left(v_campus, 30) || ')';
      select x.id into v from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name) and (x.kind = 'deposit') = r.dep and x.kind <> 'fine';
      if v is null and exists (select 1 from fin.fee_head x where x.org_id = v_org and lower(x.name) = lower(v_name)) then
        v_name := left(r.nm, 60) || ' #' || r.id;
      end if;
    end if;
    if v is null then
      v_acc := case when r.dep then fin._fee_ct_acct(v_org, 'head:' || r.id, '2160', 'Caution and refundable deposits', '2000', 'liability')
                    else fin._fee_ct_acct(v_org, 'head:' || r.id, '4100', 'Fee income', '4000', 'income') end;
      insert into fin.fee_head (org_id, name, kind, account_id, is_tuition, active)
      values (v_org, v_name, case when r.dep then 'deposit' else 'fee' end, v_acc, r.tu, r.act)
      returning id into v;
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'head', r.id, v);
  end loop;

  -- instalments: the plan of each academic year
  for r in select i.* from fees.fee_instalment i
            where i.school_id = p_school and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'instalment' and m.ct_id = i.id)
            order by i.academic_year_id, i.seq loop
    v_plan := fin._fee_year_plan(v_org, p_school, r.academic_year_id);
    v_plans := v_plans || v_plan;
    v := null;
    insert into fin.fee_year_plan_instalment (org_id, plan_id, no, label, due_date, percent)
    values (v_org, v_plan, r.seq, left(btrim(r.name), 60), r.due_date, r.share_pct)
    on conflict (plan_id, no) do nothing returning id into v;
    if v is null then select x.id into v from fin.fee_year_plan_instalment x where x.plan_id = v_plan and x.no = r.seq; end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'instalment', r.id, v);
  end loop;

  -- structures: one per academic year and class, a line per head
  for r in select fs.academic_year_id, fs.class_id from fees.fee_structure fs
            where fs.school_id = p_school and fs.amount > 0
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'structure' and m.ct_id = fs.id)
            group by fs.academic_year_id, fs.class_id order by 1, 2 loop
    v_plan := fin._fee_year_plan(v_org, p_school, r.academic_year_id);
    v_plans := v_plans || v_plan;
    v := null;
    select x.id into v from fin.fee_structure x
     where x.org_id = v_org and x.campus_school_id = p_school and x.academic_year_id = r.academic_year_id and x.campus_class_id = r.class_id;
    if v is null then
      select p.fy into v_fy from fin.fee_year_plan p where p.id = v_plan;
      insert into fin.fee_structure (org_id, name, fy, class_key, campus_school_id, campus_class_id, academic_year_id, plan_id)
      select v_org, left(btrim(c.name) || case when v_multi then ' (' || left(v_campus, 40) || ')' else '' end, 100), v_fy, left(btrim(c.name), 80),
             p_school, c.id, r.academic_year_id, v_plan
        from public.class c where c.id = r.class_id
      on conflict do nothing returning id into v;
      if v is null then
        insert into fin.fee_structure (org_id, name, fy, class_key, campus_school_id, campus_class_id, academic_year_id, plan_id)
        select v_org, left(btrim(c.name), 80) || ' #' || c.id, v_fy, left(btrim(c.name), 80), p_school, c.id, r.academic_year_id, v_plan
          from public.class c where c.id = r.class_id
        returning id into v;
      end if;
    end if;
    insert into fin.fee_structure_line (org_id, structure_id, head_id, amount, split)
    select v_org, v, m.fin_id, sum(fs.amount), bool_and(coalesce(h.charge, 'split') = 'split')
      from fees.fee_structure fs join fees.fee_head h on h.id = fs.fee_head_id
      join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'head' and m.ct_id = fs.fee_head_id
     where fs.school_id = p_school and fs.academic_year_id = r.academic_year_id and fs.class_id = r.class_id and fs.amount > 0
     group by m.fin_id
    on conflict (structure_id, head_id) do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'structure', fs.id, v from fees.fee_structure fs
     where fs.school_id = p_school and fs.academic_year_id = r.academic_year_id and fs.class_id = r.class_id and fs.amount > 0
    on conflict do nothing;
  end loop;
  for v in select distinct x from unnest(v_plans) x loop perform fin._fee_plan_copy(v); end loop;

  -- concession types as rules
  for r in select t.* from fees.fee_concession_type t
            where t.school_id = p_school and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'concession_type' and m.ct_id = t.id)
            order by t.id loop
    v := null;
    v_js := to_jsonb((select array_agg(distinct m.fin_id order by m.fin_id) from unnest(r.head_ids) hx join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'head' and m.ct_id = hx));
    -- the same rule brought in before (a school brought in again after a rollback) is reused
    select x.id into v from fin.concession_rule x
     where x.org_id = v_org and x.name in (left(btrim(r.name), 80), left(btrim(r.name), 45) || ' (' || left(v_campus, 30) || ')', left(btrim(r.name), 60) || ' #' || r.id)
       and x.pct is not distinct from case when r.kind = 'percent' then r.value end and x.per_year is not distinct from case when r.kind = 'amount' then r.value end
       and to_jsonb(x.head_ids) is not distinct from v_js and x.flat is null
     order by x.id limit 1;
    if v is null then
      v_name := left(btrim(r.name), 80);
      if exists (select 1 from fin.concession_rule x where x.org_id = v_org and x.name = v_name) then
        v_name := left(btrim(r.name), 45) || ' (' || left(v_campus, 30) || ')';
        if exists (select 1 from fin.concession_rule x where x.org_id = v_org and x.name = v_name) then v_name := left(btrim(r.name), 60) || ' #' || r.id; end if;
      end if;
      insert into fin.concession_rule (org_id, name, kind, pct, per_year, head_ids, approval_needed, active, auto_rule)
      values (v_org, v_name, case when r.auto_rule = 'sibling' then 'sibling' else 'other' end,
              case when r.kind = 'percent' then r.value end, case when r.kind = 'amount' then r.value end,
              (select array_agg(x::bigint order by x::bigint) from jsonb_array_elements_text(v_js) x),
              (fees.settings_of(p_school)).concession_approval, r.active, case when r.auto_rule = 'sibling' and not v_he then 'sibling' end)
      returning id into v;
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'concession_type', r.id, v);
  end loop;

  -- the late-fee rule as a fine rule (once: flat; per week or month: per day, the CampusTwin cap kept)
  if not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'late_rule' and m.ct_id = p_school) then
    for r in select lr.* from fees.fee_late_rule lr where lr.school_id = p_school and lr.amount > 0 loop
      v := fin._fee_ct_key_head(v_org, 'late_fee');
      v2 := null;
      insert into fin.fine_rule (org_id, name, head_id, mode, amount, grace_days, cap, active)
      values (v_org, left('Late fee (' || left(v_campus, 60) || ')', 80), v, case when r.kind = 'once' then 'flat' else 'per_day' end,
              case r.kind when 'once' then r.amount when 'per_week' then greatest(round(r.amount / 7, 2), 0.01) else greatest(round(r.amount / 30, 2), 0.01) end,
              r.grace_days, r.max_amount, r.enabled)
      on conflict do nothing returning id into v2;
      if v2 is null then select x.id into v2 from fin.fine_rule x where x.org_id = v_org and x.name = left('Late fee (' || left(v_campus, 60) || ')', 80); end if;
      insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'late_rule', p_school, v2);
    end loop;
  end if;

  -- refund policies (colleges and universities)
  for r in select rp.*, y.name yname, y.start_date from fees.refund_policy rp join public.academic_year y on y.id = rp.academic_year_id
            where rp.school_id = p_school
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'refund_policy' and m.ct_id = rp.academic_year_id) loop
    v := null;
    insert into fin.fee_refund_policy (org_id, campus_school_id, fy, last_admission_date, slabs, processing_pct, processing_cap, updated_by, updated_at)
    values (v_org, p_school, fin.fee_year_label(r.yname, r.start_date), r.last_admission_date, r.slabs, r.processing_pct, r.processing_cap, r.updated_by, r.updated_at)
    on conflict do nothing returning id into v;
    if v is null then
      select x.id into v from fin.fee_refund_policy x where x.org_id = v_org and x.campus_school_id = p_school and x.fy = fin.fee_year_label(r.yname, r.start_date);
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'refund_policy', r.academic_year_id, v);
  end loop;

  -- online payment gateways (keys copied into a vault secret of these books; switched on only when the books take no online payment yet)
  for r in select g.* from fees.payment_gateway g
            where g.school_id = p_school and g.provider in ('test', 'razorpay', 'payu', 'cashfree', 'easebuzz', 'ccavenue', 'hdfc')
              and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'gateway' and m.ct_id = g.id)
            order by g.id loop
    v := null;
    select x.id into v from fin.gateway_setting x where x.org_id = v_org and x.provider = r.provider and x.mode = r.mode;
    if v is null then
      insert into fin.gateway_setting (org_id, provider, mode, label, config, key_id, active, enabled)
      values (v_org, r.provider, r.mode, left(r.label, 60), coalesce(r.config, '{}'::jsonb),
              case when r.provider = 'razorpay' and coalesce(r.config ->> 'key_id', '') ~ ('^rzp_' || r.mode || '_[A-Za-z0-9]{6,40}$') then r.config ->> 'key_id' end,
              false, false)
      returning id into v;
      v_js := null;
      begin
        select ds.decrypted_secret::jsonb into v_js from vault.decrypted_secrets ds where ds.id = r.secret_id;
      exception when others then v_js := null;
      end;
      if v_js is not null and jsonb_typeof(v_js) = 'object' then
        update fin.gateway_setting
           set secret_id = vault.create_secret(v_js::text, 'finpay:' || v_org || ':' || v || ':' || gen_random_uuid(), 'Eternity Finance: payment gateway keys (from CampusTwin)'),
               hints = (select coalesce(jsonb_object_agg(e.key, right(e.value, 4)), '{}'::jsonb) from jsonb_each_text(v_js) e where coalesce(e.value, '') <> '')
         where id = v;
      end if;
      if r.active and not exists (select 1 from fin.gateway_setting x where x.org_id = v_org and x.active)
         and (r.provider <> 'test' or not exists (select 1 from unnest(fin._link_my_schools(v_org)) s join public.school sc on sc.id = s where not sc.is_sample)) then
        update fin.gateway_setting set active = true where id = v;
      end if;
    end if;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'gateway', r.id, v);
  end loop;

  -- ------------------------------------------------ the next students
  select coalesce(array_agg(z.id order by z.id), '{}') into v_ids from (
    select s.id from public.student s
     where s.school_id = p_school
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'student' and m.ct_id = s.id)
       and (app.student_on_roll(s.status)
            or exists (select 1 from fees.fee_invoice i where i.student_id = s.id and i.school_id = p_school)
            or exists (select 1 from fees.student_concession c where c.student_id = s.id and c.school_id = p_school)
            or exists (select 1 from fees.fee_letter_request l where l.student_id = s.id and l.school_id = p_school))
     order by s.id limit coalesce(greatest(p_limit, 1), 2147483647)) z;

  if cardinality(v_ids) > 0 then
    -- payers: the payer sync (on the rolls), then a payer marked left for a student who left with fee records
    perform fin._payer_sync(v_org, p_school, v_ids);
    perform set_config('fin.quiet', 'on', true);        -- the sync puts these back when it ends
    perform set_config('fin.system', '1', true);
    perform set_config('fin.wok', v_org::text, true);
    delete from _lp where true;
    insert into _lp
    select x.student_id, left(coalesce(nullif(x.admission_no, ''), 'ST-' || x.student_id), 40), left(coalesce(nullif(x.full_name, ''), 'Student ' || x.student_id), 120),
           x.left_on, x.class_id, left(x.class_name, 80), x.section_id, left(x.section_name, 40), x.academic_year_id, left(x.guardian_name, 120),
           case when char_length(x.phone) <= 20 then x.phone end, case when x.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then x.email end, null
      from public.link_fin_payer_rows(p_school, v_ids) x
     where not exists (select 1 from fin.payer p where p.org_id = v_org and p.campus_student_id = x.student_id);
    update _lp t set party_id = l.party_id
      from core.link_fin_party l join fin.party pt on pt.id = l.party_id and pt.org_id = v_org
     where l.org_id = v_org and l.source_ref = 'student:' || t.student_id and not exists (select 1 from fin.payer x where x.party_id = l.party_id);
    with need as (
      select t.student_id, t.phone, t.email, left(t.nm, 110) || ' (' || t.adm || ')' n1,
             left(t.nm, 80) || ' (' || t.adm || ', ' || left(coalesce(v_campus, 'campus'), 30) || ')' n2,
             left(t.nm, 80) || ' (' || t.adm || ', #' || t.student_id || ')' n3
        from _lp t where t.party_id is null),
    nm as (
      select need.*, case when not exists (select 1 from fin.party x where x.org_id = v_org and lower(x.name) = lower(need.n1)) then need.n1
                          when not exists (select 1 from fin.party x where x.org_id = v_org and lower(x.name) = lower(need.n2)) then need.n2
                          else need.n3 end pname
        from need),
    ins as (insert into fin.party (org_id, kind, name, phone, email) select v_org, 'customer', nm.pname, nm.phone, nm.email from nm returning id, name)
    update _lp t set party_id = ins.id from nm join ins on ins.name = nm.pname where nm.student_id = t.student_id;
    insert into fin.payer (org_id, party_id, admission_no, name, class_key, section, guardian_name, phone, email, status, left_on, left_reason,
                           source_product, source_ref, campus_school_id, campus_student_id, campus_class_id, campus_section_id, academic_year_id, campus_synced_at)
    select v_org, t.party_id,
           case when exists (select 1 from fin.payer x where x.org_id = v_org and coalesce(x.campus_school_id, 0) = p_school and x.admission_no = t.adm)
                then left(t.adm, 25) || '-' || t.student_id else t.adm end,
           t.nm, t.class_name, t.section_name, t.guardian_name, t.phone, t.email, 'left', coalesce(t.left_on, fin.today()), 'Left in CampusTwin before the move to Finance',
           'campustwin', 'student:' || t.student_id, p_school, t.student_id, t.class_id, t.section_id, t.academic_year_id, now()
      from _lp t where t.party_id is not null;
    if v_acct is not null then
      insert into core.link_fin_party (account_id, org_id, source_ref, party_id)
      select v_acct, v_org, 'student:' || t.student_id, t.party_id from _lp t where t.party_id is not null
      on conflict (org_id, source_ref) do nothing;
    end if;
    delete from _pm where true;
    insert into _pm select p.campus_student_id, p.id from fin.payer p where p.org_id = v_org and p.campus_school_id = p_school and p.campus_student_id = any (v_ids);
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) select v_org, p_school, 'payer', pm.student_id, pm.payer_id from _pm pm on conflict do nothing;
    if exists (select 1 from fees.fee_invoice i where i.school_id = p_school and i.student_id = any (v_ids) and not exists (select 1 from _pm where _pm.student_id = i.student_id)) then
      raise exception 'Some students with fee bills could not be made Finance payers (school %)', p_school;
    end if;

    -- bills
    delete from _bi where true;
    insert into _bi
    select i.id, nextval(sq_d), pm.payer_id, i.student_id, i.section_id, i.academic_year_id, i.title, i.amount, coalesce(i.paid_amount, 0), i.due_date, i.status,
           i.created_at, i.instalment_id, fi.seq, sec.class_id, bk.head_key, null, null
      from fees.fee_invoice i
      join _pm pm on pm.student_id = i.student_id
      left join fees.fee_instalment fi on fi.id = i.instalment_id
      left join public.section sec on sec.id = i.section_id
      left join fin._fee_ct_bill_kinds(p_school, v_ids) bk on bk.invoice_id = i.id
     where i.school_id = p_school and i.student_id = any (v_ids)
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'invoice' and m.ct_id = i.id)
       and not exists (select 1 from fin.fee_demand d where d.ct_bill_id = i.id);
    update _bi b set structure_id = st.id from fin.fee_structure st
     where b.instalment_id is not null and st.org_id = v_org and st.campus_school_id = p_school and st.academic_year_id = b.academic_year_id and st.campus_class_id = b.class_id;
    -- the source keys CampusTwin's cancellations and the opening-balance import look for (once per source)
    update _bi b set src = case when b.ct_kind = 'condonation' and b.title ~ '#[0-9]+$' then 'ct.condonation:' || substring(b.title from '#([0-9]+)$')
                                when b.ct_kind = 'opening' then 'opening:' || b.payer_id end
     where b.instalment_id is null and b.status <> 'cancelled';
    update _bi b set src = null
     where b.src is not null
       and (exists (select 1 from fin.fee_demand d where d.org_id = v_org and d.source_ref = b.src and d.status <> 'cancelled')
            or exists (select 1 from _bi x where x.src = b.src and x.ct_id < b.ct_id));

    delete from _sl where true;
    insert into _sl select s.*, nextval(sq_l) from fin._fee_ct_src_lines(p_school, v_ids) s where s.invoice_id in (select b.ct_id from _bi b);
    delete from _hk where true;
    for r in select distinct s.head_key from _sl s loop
      insert into _hk values (r.head_key, fin._fee_ct_key_head(v_org, r.head_key));
    end loop;

    insert into fin.fee_demand (id, org_id, payer_id, structure_id, instalment_no, kind, label, demand_date, due_date, gross, concession, waived, paid, status,
                                voucher_id, created_at, ct_bill_id, academic_year_id, campus_section_id, ct_kind, source_ref)
    overriding system value
    select b.new_id, v_org, b.payer_id, b.structure_id, case when b.structure_id is not null then b.inst_no end,
           case when b.instalment_id is not null then 'fee' else 'charge' end, left(coalesce(nullif(btrim(b.title), ''), 'Fees'), 200),
           (b.created_at at time zone 'Asia/Kolkata')::date, b.due_date, coalesce(t.g, 0), coalesce(t.c, 0), coalesce(t.w, 0), 0,
           case when b.status = 'cancelled' then 'cancelled' else 'open' end,
           lv.voucher_id, b.created_at, b.ct_id, b.academic_year_id, b.section_id, case when b.instalment_id is null then b.ct_kind end, b.src
      from _bi b
      left join (select s.invoice_id, sum(s.gross) g, sum(s.concession) c, sum(s.waived) w from _sl s group by s.invoice_id) t on t.invoice_id = b.ct_id
      left join lateral (select l.voucher_id from core.link_fin_voucher l join fin.voucher vv on vv.id = l.voucher_id and vv.org_id = v_org and vv.status = 'posted'
                          where v_state = 'L' and l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_invoice'
                            and l.source_id = b.ct_id::text and l.part like 'inv:%'
                          order by l.id limit 1) lv on true;
    insert into fin.fee_demand_line (id, org_id, demand_id, payer_id, head_id, due_date, gross, concession, waived, paid)
    overriding system value
    select s.new_id, v_org, b.new_id, b.payer_id, hk.head_id, b.due_date, s.gross, s.concession, s.waived, 0
      from _sl s join _bi b on b.ct_id = s.invoice_id join _hk hk on hk.key = s.head_key;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'invoice', b.ct_id, b.new_id from _bi b
    union all
    select v_org, p_school, 'invoice_line', s.ct_line_id, s.new_id from _sl s where s.ct_line_id is not null;
    -- waivers: each waived line, and the scholarship credits (one row per scholarship line, or the part that fitted)
    insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, line_id, amount, reason, created_at)
    select v_org, 'waiver', b.payer_id, b.new_id, s.new_id, l.amount, fin._fee_ct_reason(l.waive_reason, 'Waived in CampusTwin'), b.created_at
      from fees.fee_invoice_line l join _bi b on b.ct_id = l.invoice_id join _sl s on s.ct_line_id = l.id
     where l.waived and l.kind <> 'concession' and l.amount > 0;
    with sch as (
      select l.invoice_id, l.id, l.amount, l.label, sum(l.amount) over (partition by l.invoice_id) tot
        from fees.fee_invoice_line l join _bi b on b.ct_id = l.invoice_id
       where l.kind = 'concession' and not l.waived and l.amount > 0 and (coalesce(l.label, '') like 'Scholarship: %' or coalesce(l.label, '') like 'Waived: %')),
    applied as (select s.invoice_id, coalesce(sum(s.waived) filter (where not s.whole), 0) amt from _sl s group by s.invoice_id),
    x as (
      select distinct on (sch.invoice_id, case when ap.amt = sch.tot then sch.id else 0 end) sch.*, ap.amt
        from sch join applied ap on ap.invoice_id = sch.invoice_id
       where ap.amt > 0
       order by sch.invoice_id, case when ap.amt = sch.tot then sch.id else 0 end, sch.id)
    insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, amount, reason, created_at)
    select v_org, 'waiver', b.payer_id, b.new_id, case when x.amt = x.tot then x.amount else x.amt end, fin._fee_ct_reason(x.label, 'Scholarship'), b.created_at
      from x join _bi b on b.ct_id = x.invoice_id;

    -- receipts: one per combined receipt or receipt row
    delete from _ru where true;
    insert into _ru
    select u.*, nextval(sq_r), pm.payer_id, null, null
      from fin._fee_ct_src_units(p_school, v_ids) u join _pm pm on pm.student_id = u.student_id
     where not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'payment' and m.ct_id = u.first_id);
    update _ru u set num = case when exists (select 1 from fin.fee_receipt x where x.org_id = v_org and x.number = u.number)
                                then left(u.number, 30) || '/' || p_school else u.number end;
    if v_state = 'L' then
      update _ru u set voucher_id = (
        select l.voucher_id from core.link_fin_voucher l join fin.voucher vv on vv.id = l.voucher_id and vv.org_id = v_org and vv.status in ('posted', 'cancelled')
         where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.source_id = u.first_id::text and l.part = 'receipt'
           and not exists (select 1 from fin.fee_receipt x where x.voucher_id = l.voucher_id)
         order by l.id limit 1);
    end if;
    insert into fin.fee_receipt (id, org_id, payer_id, voucher_id, number, receipt_date, amount, mode, reference, account_id, cashier_id, allocated, adv_refunded,
                                 status, cancel_reason, narration, created_at)
    overriding system value
    select u.new_id, v_org, u.payer_id, u.voucher_id, u.num, u.paid_on, u.amount, fin._fee_ct_mode(u.mode), left(u.reference, 80), null, fin._fee_ct_user(u.received_by),
           0, 0, case u.status when 'cancelled' then 'cancelled' when 'bounced' then 'bounced' else 'posted' end,
           case when u.status <> 'valid' then fin._fee_ct_reason(u.rev_reason, 'Cancelled in CampusTwin') end,
           nullif(left(concat_ws('. ', case when u.is_test then 'TEST payment: no money was received' end,
                                 case when u.group_id is not null then 'Receipts ' || (select string_agg(p.receipt_no, ', ' order by p.id) from fees.fee_payment p where p.id = any (u.ids)) end,
                                 u.note), 300), ''),
           u.created_at
      from _ru u;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'payment', x, u.new_id from _ru u cross join unnest(u.ids) x
    union all
    select v_org, p_school, 'receipt_group', u.group_id, u.new_id from _ru u where u.group_id is not null;
    -- cheques and DDs keep their state; a cancelled one is bounced in Finance (as Finance's own cancel does)
    insert into fin.fee_cheque (org_id, receipt_id, cheque_no, status, cleared_on, bounced_on, bounce_reason, created_at)
    select v_org, u.new_id, left(coalesce(nullif(btrim(u.reference), ''), u.number), 30),
           case when u.status in ('bounced', 'cancelled') then 'bounced' when u.cheque_status = 'cleared' then 'cleared' else 'received' end,
           case when u.status = 'valid' and u.cheque_status = 'cleared' then coalesce(u.cleared_on, u.paid_on) end,
           case when u.status in ('bounced', 'cancelled') then coalesce(u.rev_on, u.paid_on) end,
           case when u.status = 'cancelled' then 'Receipt cancelled' when u.status = 'bounced' then left(coalesce(nullif(btrim(u.rev_reason), ''), 'Bounced'), 200) end,
           u.created_at
      from _ru u where u.mode in ('cheque', 'dd');
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'cheque', u.first_id, c.id from fin.fee_cheque c join _ru u on u.new_id = c.receipt_id;
    insert into fin.fee_adjustment (org_id, kind, payer_id, receipt_id, amount, reason, created_at)
    select v_org, 'receipt_cancel', u.payer_id, u.new_id, u.amount, fin._fee_ct_reason(u.rev_reason, 'Cancelled in CampusTwin'),
           coalesce((coalesce(u.rev_on, u.paid_on) + time '12:00') at time zone 'Asia/Kolkata', u.created_at)
      from _ru u where u.status = 'cancelled';

    -- refunds: refund rows, the money taken from the student's receipts as refunded advance
    delete from _rf where true;
    insert into _rf
    select p.id, p.student_id, pm.payer_id, p.invoice_id, p.amount, p.paid_on, p.receipt_no, coalesce(p.note, p.payee), p.created_at, nextval(sq_a), null
      from fees.fee_payment p join _pm pm on pm.student_id = p.student_id
     where p.school_id = p_school and p.student_id = any (v_ids) and p.kind = 'refund'
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'refund' and m.ct_id = p.id);
    if v_state = 'L' then
      update _rf f set voucher_id = (
        select l.voucher_id from core.link_fin_voucher l join fin.voucher vv on vv.id = l.voucher_id and vv.org_id = v_org and vv.status = 'posted'
         where l.org_id = v_org and l.link_key = 'campustwin_finance_fees' and l.source_kind = 'fee_payment' and l.source_id = f.ct_id::text and l.part = 'refund'
         order by l.id limit 1);
    end if;
    insert into fin.fee_adjustment (id, org_id, kind, payer_id, demand_id, amount, reason, voucher_id, created_at)
    overriding system value
    select f.new_id, v_org, 'refund', f.payer_id, d.id, f.amount,
           fin._fee_ct_reason('Refund ' || f.receipt_no || coalesce(': ' || nullif(btrim(f.note), ''), ''), 'Refund'), f.voucher_id,
           (f.paid_on + time '12:00') at time zone 'Asia/Kolkata'
      from _rf f left join fin.fee_demand d on d.org_id = v_org and d.ct_bill_id = f.invoice_id;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) select v_org, p_school, 'refund', f.ct_id, f.new_id from _rf f;

    -- money on bills, state-based (D5): each bill paid as in CampusTwin, receipts allocated in date order, the rest is advance
    delete from _lq where true;
    insert into _lq
    with tgt as (
      select b.new_id demand_id, case when b.status = 'cancelled' then 0 else least(greatest(b.paid_amount, 0), d.net) end t
        from _bi b join fin.fee_demand d on d.id = b.new_id),
    lt as (
      select l.id line_id, l.payer_id, l.demand_id, l.due_date, l.gross - l.concession - l.waived cap, tgt.t,
             sum(l.gross - l.concession - l.waived) over (partition by l.demand_id order by l.id) cum
        from fin.fee_demand_line l join tgt on tgt.demand_id = l.demand_id),
    lp as (select lt.*, least(lt.cap, greatest(0, lt.t - (lt.cum - lt.cap))) want from lt)
    select lp.line_id, lp.payer_id, lp.want, sum(lp.want) over (partition by lp.payer_id order by lp.due_date, lp.demand_id, lp.line_id)
      from lp where lp.want > 0;
    delete from _rc where true;
    insert into _rc
    with rf as (select f.payer_id, sum(f.amount) r from _rf f group by f.payer_id),
    ru as (select u.new_id receipt_id, u.payer_id, u.amount, u.paid_on,
                  sum(u.amount) over (partition by u.payer_id order by u.paid_on desc, u.new_id desc) cumd
             from _ru u where u.status = 'valid'),
    rr as (select ru.*, least(ru.amount, greatest(0, coalesce(rf.r, 0) - (ru.cumd - ru.amount))) advref from ru left join rf on rf.payer_id = ru.payer_id)
    select rr.receipt_id, rr.payer_id, rr.advref, rr.amount - rr.advref,
           sum(rr.amount - rr.advref) over (partition by rr.payer_id order by rr.paid_on, rr.receipt_id)
      from rr;
    insert into fin.fee_receipt_alloc (org_id, receipt_id, line_id, amount)
    select v_org, rc.receipt_id, q.line_id, least(q.lend, rc.rend) - greatest(q.lend - q.want, rc.rend - rc.c)
      from _lq q join _rc rc on rc.payer_id = q.payer_id
     where rc.rend - rc.c < q.lend and q.lend - q.want < rc.rend and least(q.lend, rc.rend) - greatest(q.lend - q.want, rc.rend - rc.c) > 0;
    update fin.fee_demand_line l set paid = a.s
      from (select a.line_id, sum(a.amount) s from fin.fee_receipt_alloc a where a.receipt_id in (select rc.receipt_id from _rc rc) group by a.line_id) a
     where l.id = a.line_id;
    update fin.fee_receipt fr set allocated = coalesce(a.s, 0), adv_refunded = rc.advref
      from _rc rc left join (select a.receipt_id, sum(a.amount) s from fin.fee_receipt_alloc a where a.receipt_id in (select x.receipt_id from _rc x) group by a.receipt_id) a
        on a.receipt_id = rc.receipt_id
     where fr.id = rc.receipt_id;
    update fin.fee_demand d set paid = coalesce(x.p, 0),
           status = case when b.status = 'cancelled' then 'cancelled' when b.status = 'paid' and d.gross - d.concession - d.waived - coalesce(x.p, 0) <= 0 then 'paid'
                         else 'open' end
      from _bi b left join (select l.demand_id, sum(l.paid) p from fin.fee_demand_line l where l.demand_id in (select y.new_id from _bi y) group by l.demand_id) x
        on x.demand_id = b.new_id
     where d.id = b.new_id;

    -- each student's concessions: the latest of each type (approved, or ended); pending ones were drained before the freeze
    insert into fin.payer_concession (org_id, payer_id, rule_id, status, maker_id, note, is_auto, created_at)
    select distinct on (pm.payer_id, m.fin_id) v_org, pm.payer_id, m.fin_id, case when sc.status = 'active' then 'approved' else 'ended' end, null,
           left(sc.note, 300), sc.is_auto, sc.created_at
      from fees.student_concession sc
      join _pm pm on pm.student_id = sc.student_id
      join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'concession_type' and m.ct_id = sc.concession_type_id
      join public.academic_year y on y.id = sc.academic_year_id
     where sc.school_id = p_school and sc.student_id = any (v_ids) and sc.status in ('active', 'removed', 'rejected')
     order by pm.payer_id, m.fin_id, y.start_date desc, sc.id desc
    on conflict (payer_id, rule_id) do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'student_concession', sc.id, pc.id
      from fees.student_concession sc
      join _pm pm on pm.student_id = sc.student_id
      join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'concession_type' and m.ct_id = sc.concession_type_id
      join fin.payer_concession pc on pc.payer_id = pm.payer_id and pc.rule_id = m.fin_id
     where sc.school_id = p_school and sc.student_id = any (v_ids) and sc.status in ('active', 'removed', 'rejected')
    on conflict do nothing;

    -- fee letters (content kept as issued)
    delete from _lt where true;
    insert into _lt select l.id, nextval(sq_t) from fees.fee_letter_request l
     where l.school_id = p_school and l.student_id = any (v_ids)
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'letter' and m.ct_id = l.id);
    insert into fin.fee_letter_request (id, org_id, payer_id, campus_school_id, campus_student_id, academic_year_id, purpose, addressed_to, note, by_family, requested_by,
                                        requested_name, status, office_note, letter_no, content, decided_by, decided_at, created_at)
    overriding system value
    select t.new_id, v_org, pm.payer_id, p_school, l.student_id, l.academic_year_id, l.purpose, l.addressed_to, l.note,
           exists (select 1 from public.profile pr where pr.id = l.requested_by and pr.role in ('guardian', 'student')), l.requested_by, left(l.requested_name, 160),
           l.status, l.office_note, case when l.status = 'issued' then coalesce(l.letter_no, 'CT-' || l.id) else l.letter_no end,
           case when l.status = 'issued' then coalesce(l.content, '{}'::jsonb) else l.content end, fin._fee_ct_user(l.decided_by), l.decided_at, l.created_at
      from _lt t join fees.fee_letter_request l on l.id = t.ct_id join _pm pm on pm.student_id = l.student_id
    on conflict do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'letter', t.ct_id, t.new_id from _lt t where exists (select 1 from fin.fee_letter_request x where x.id = t.new_id);

    -- online orders of these students (same public ids) and their events
    delete from _po where true;
    insert into _po select o.id, nextval(sq_o) from fees.payment_order o
     where o.school_id = p_school and o.student_id = any (v_ids) and o.invoice_id is not null
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'pay_order' and m.ct_id = o.id)
       and not exists (select 1 from fin.fee_pay_order x where x.public_id = o.public_id);
    insert into fin.fee_pay_order (id, org_id, public_id, kind, gateway_id, provider, mode, payer_id, demand_ids, campus_school_id, enquiry_id, created_by,
                                   payer_name, payer_email, payer_phone, amount, currency, provider_order_id, provider_payment_id, status, failure_reason,
                                   received_amount, credited_amount, refund_due, refunded_amount, method, gateway_fee, settlement_ref, settled_on, receipt_id,
                                   created_at, expires_at, paid_at)
    overriding system value
    select t.new_id, v_org, o.public_id, 'fees', gm.fin_id, o.provider, o.mode, pm.payer_id, array[d.id], p_school, o.enquiry_id, o.created_by,
           left(o.payer_name, 120), left(o.payer_email, 200), left(o.payer_phone, 20), o.amount, 'INR', left(o.provider_order_id, 120), left(o.provider_payment_id, 120),
           o.status, left(o.failure_reason, 200), o.received_amount, o.credited_amount, greatest(coalesce(o.refund_due, 0), 0), greatest(coalesce(o.refunded_amount, 0), 0),
           left(o.method, 40), o.gateway_fee, left(o.settlement_ref, 80), o.settled_on, rm.fin_id, o.created_at, o.expires_at, o.paid_at
      from _po t join fees.payment_order o on o.id = t.ct_id
      join _pm pm on pm.student_id = o.student_id
      join fin.fee_ct_map gm on gm.org_id = v_org and gm.kind = 'gateway' and gm.ct_id = o.gateway_id
      join fin.fee_demand d on d.org_id = v_org and d.ct_bill_id = o.invoice_id
      left join fin.fee_ct_map rm on rm.org_id = v_org and rm.kind = 'payment' and rm.ct_id = o.fee_payment_id;
    insert into fin.fee_pay_event (org_id, order_id, kind, detail, at)
    select v_org, t.new_id, left(coalesce(nullif(e.kind, ''), 'event'), 40), coalesce(e.detail, '{}'::jsonb), e.at
      from _po t join fees.payment_event e on e.order_id = t.ct_id
     where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'pay_order', t.ct_id, t.new_id from _po t where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);

    -- sponsor shares: scholarship sponsor disbursements (0863)
    for r in select sp.*, pm.payer_id, d.id demand_id, coalesce(fin.fee_year_label(y.name, y.start_date), fin.fy(i.due_date)) fy, pa.name pname, pa.admission_no, pa.class_key
               from fees.invoice_sponsor sp
               join fees.fee_invoice i on i.id = sp.invoice_id
               join _pm pm on pm.student_id = sp.student_id
               join fin.payer pa on pa.id = pm.payer_id
               join fin.fee_demand d on d.org_id = v_org and d.ct_bill_id = sp.invoice_id
               left join public.academic_year y on y.id = i.academic_year_id
              where sp.school_id = p_school and sp.student_id = any (v_ids)
                and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'sponsor_share' and m.ct_id = sp.id)
              order by sp.id loop
      select x.id into v from fin.scholarship_sponsor x where x.org_id = v_org and lower(btrim(x.name)) = lower(btrim(r.sponsor));
      if v is null then
        insert into fin.scholarship_sponsor (org_id, name, kind, note) values (v_org, left(btrim(r.sponsor), 120), 'private', 'From CampusTwin sponsor shares') returning id into v;
      end if;
      v_name := left(btrim(r.sponsor), 100) || ' sponsorship';
      select x.id into v2 from fin.scholarship_scheme x where x.org_id = v_org and lower(btrim(x.name)) = lower(v_name) and coalesce(x.fy, '') = coalesce(r.fy, '');
      if v2 is null then
        insert into fin.scholarship_scheme (org_id, name, kind, sponsor_id, fy, amount_kind, amount, status)
        values (v_org, v_name, 'sponsor', v, r.fy, 'amount', r.amount, 'open') returning id into v2;
      end if;
      select x.id into v_par from fin.scholarship_application x where x.scheme_id = v2 and x.payer_id = r.payer_id;
      if v_par is null then
        insert into fin.scholarship_application (org_id, scheme_id, payer_id, applicant_name, admission_no, class_key, status, awarded, docs_verified, decided_at, reason)
        values (v_org, v2, r.payer_id, left(r.pname, 160), r.admission_no, r.class_key, 'approved', case when r.status <> 'rejected' then r.amount end, true, r.created_at,
                'Sponsor share brought in from CampusTwin')
        returning id into v_par;
      elsif r.status <> 'rejected' then
        update fin.scholarship_application set awarded = coalesce(awarded, 0) + r.amount where id = v_par;
      end if;
      insert into fin.scholarship_disbursement (org_id, application_id, scheme_id, amount, mode, demand_id, sponsor_status, claim_ref, note, sponsor_updated_at,
                                                paid_on, created_at)
      values (v_org, v_par, v2, r.amount, 'sponsor', r.demand_id, r.status, r.claim_ref, left(concat_ws('. ', r.scheme, r.note), 300), r.updated_at,
              case when r.status = 'received' then (r.updated_at at time zone 'Asia/Kolkata')::date end, r.created_at)
      returning id into v;
      insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'sponsor_share', r.id, v);
    end loop;

    -- these students are done
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'student', x, coalesce((select pm.payer_id from _pm pm where pm.student_id = x), 0) from unnest(v_ids) x
    on conflict do nothing;
    v_out := v_out || jsonb_build_object('students', cardinality(v_ids), 'bills', (select count(*) from _bi), 'receipts', (select count(*) from _ru),
                                         'refunds', (select count(*) from _rf));
  end if;

  -- ------------------------------------------------ when every student is done: the school's closing work
  select count(*) into v_left from public.student s
   where s.school_id = p_school
     and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'student' and m.ct_id = s.id)
     and (app.student_on_roll(s.status)
          or exists (select 1 from fees.fee_invoice i where i.student_id = s.id and i.school_id = p_school)
          or exists (select 1 from fees.student_concession c where c.student_id = s.id and c.school_id = p_school)
          or exists (select 1 from fees.fee_letter_request l where l.student_id = s.id and l.school_id = p_school));
  if v_left = 0 and (select x.finished_at from fin.fee_ct_run x where x.school_id = p_school) is null then
    -- admission application fees paid online (D12): the order, and for a paid one Finance's applicant receipt
    delete from _po where true;
    insert into _po select o.id, nextval(sq_o) from fees.payment_order o
     where o.school_id = p_school and o.invoice_id is null and o.enquiry_id is not null
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'pay_order' and m.ct_id = o.id)
       and not exists (select 1 from fin.fee_pay_order x where x.public_id = o.public_id);
    insert into fin.fee_pay_order (id, org_id, public_id, kind, gateway_id, provider, mode, campus_school_id, enquiry_id, applicant_name, created_by,
                                   payer_name, payer_email, payer_phone, amount, currency, provider_order_id, provider_payment_id, status, failure_reason,
                                   received_amount, credited_amount, refund_due, refunded_amount, method, gateway_fee, settlement_ref, settled_on,
                                   created_at, expires_at, paid_at)
    overriding system value
    select t.new_id, v_org, o.public_id, 'application', gm.fin_id, o.provider, o.mode, p_school, o.enquiry_id, left(ae.child_name, 120), o.created_by,
           left(o.payer_name, 120), left(o.payer_email, 200), left(o.payer_phone, 20), o.amount, 'INR', left(o.provider_order_id, 120), left(o.provider_payment_id, 120),
           o.status, left(o.failure_reason, 200), o.received_amount, o.credited_amount, greatest(coalesce(o.refund_due, 0), 0), greatest(coalesce(o.refunded_amount, 0), 0),
           left(o.method, 40), o.gateway_fee, left(o.settlement_ref, 80), o.settled_on, o.created_at, o.expires_at, o.paid_at
      from _po t join fees.payment_order o on o.id = t.ct_id
      join fin.fee_ct_map gm on gm.org_id = v_org and gm.kind = 'gateway' and gm.ct_id = o.gateway_id
      left join public.admission_enquiry ae on ae.id = o.enquiry_id;
    insert into fin.fee_pay_event (org_id, order_id, kind, detail, at)
    select v_org, t.new_id, left(coalesce(nullif(e.kind, ''), 'event'), 40), coalesce(e.detail, '{}'::jsonb), e.at
      from _po t join fees.payment_event e on e.order_id = t.ct_id
     where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'pay_order', t.ct_id, t.new_id from _po t where exists (select 1 from fin.fee_pay_order x where x.id = t.new_id);
    with ar as (
      insert into fin.fee_applicant_receipt (org_id, order_id, campus_school_id, enquiry_id, applicant_name, number, receipt_date, amount, reference, is_test, status, created_at)
      select v_org, o.id, p_school, o.enquiry_id, o.applicant_name, upper(o.public_id), (coalesce(o.paid_at, o.created_at) at time zone 'Asia/Kolkata')::date,
             coalesce(nullif(o.credited_amount, 0), o.amount), left(case when o.mode = 'test' then 'TEST ' else '' end || o.provider || ' ' || coalesce(o.provider_payment_id, ''), 80),
             o.mode = 'test', case when o.refunded_amount >= o.amount then 'refunded' else 'posted' end, coalesce(o.paid_at, o.created_at)
        from fin.fee_pay_order o join _po t on t.new_id = o.id
       where o.status = 'paid'
      on conflict do nothing
      returning id, order_id)
    update fin.fee_pay_order o set applicant_receipt_id = ar.id from ar where o.id = ar.order_id;

    -- counter day closes (by the cashier's login)
    insert into fin.fee_day_close (org_id, cashier_id, day, system_cash, system_other, receipts, counted_cash, note, status, closed_at, reopened_by, reopen_reason)
    select v_org, fin._fee_ct_user(c.staff_id), c.day, c.system_cash, c.system_other, c.receipts, c.counted_cash, left(c.note, 300), c.status, c.closed_at,
           fin._fee_ct_user(c.reopened_by), c.reopen_reason
      from fees.cash_day c
     where c.school_id = p_school and fin._fee_ct_user(c.staff_id) is not null
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'cash_day' and m.ct_id = c.id)
    on conflict (org_id, cashier_id, day) do nothing;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
    select v_org, p_school, 'cash_day', c.id, dc.id from fees.cash_day c
      join fin.fee_day_close dc on dc.org_id = v_org and dc.cashier_id = fin._fee_ct_user(c.staff_id) and dc.day = c.day
     where c.school_id = p_school
    on conflict do nothing;

    -- scholarships of the campus: the payer on each application, the demand on each fee credit (plan 2g)
    update fin.scholarship_application a set payer_id = m.fin_id
      from fin.fee_ct_map m
     where a.org_id = v_org and a.campus_school_id = p_school and a.payer_id is null and a.campus_student_id is not null
       and m.org_id = v_org and m.kind = 'payer' and m.ct_id = a.campus_student_id
       and not exists (select 1 from fin.scholarship_application x where x.scheme_id = a.scheme_id and x.payer_id = m.fin_id);
    update fin.scholarship_disbursement x set demand_id = d.id
      from fin.fee_demand d, fees.fee_invoice i
     where x.org_id = v_org and x.campus_invoice_id is not null and x.demand_id is null and i.id = x.campus_invoice_id and i.school_id = p_school
       and d.org_id = v_org and d.ct_bill_id = x.campus_invoice_id;

    -- the receipt series continues CampusTwin's numbers (per campus when the books serve several)
    v_scope := case when v_multi then 'school:' || p_school else '' end;
    insert into fin.fee_receipt_series (org_id, scope, prefix, period, width)
    values (v_org, v_scope, 'R-', case when (fees.settings_of(p_school)).receipt_series = 'calendar' then 'calendar' else 'fy' end, 6)
    on conflict (org_id, scope) do nothing;
    insert into fin.fee_receipt_counter (org_id, scope, period_key, last_no)
    select v_org, v_scope, z.m[1], max(z.m[2]::bigint)
      from (select regexp_match(p.receipt_no, '^R-([0-9]{4}(?:-[0-9]{2})?)-([0-9]{1,9})$') m from fees.fee_payment p where p.school_id = p_school and not coalesce(p.is_refund, false)) z
     where z.m is not null
     group by z.m[1]
    on conflict (org_id, scope, period_key) do update set last_no = greatest(fin.fee_receipt_counter.last_no, excluded.last_no);

    -- the gateway application (CampusTwin's payment profile, when these books have none)
    insert into fin.gateway_profile (org_id, legal_name, entity_type, registration_no, gstin, contact_name, contact_phone, contact_email, address,
                                     admission_refundable, refund_days, hostel_rule, transport_rule, extra_terms, grievance_name, updated_at)
    select v_org, pp.legal_name, pp.entity_type, pp.registration_no, pp.gstin, pp.contact_name, pp.contact_phone, pp.contact_email, pp.address,
           pp.admission_refundable, pp.refund_days, pp.hostel_rule, pp.transport_rule, pp.extra_terms, pp.grievance_name, pp.updated_at
      from fees.payment_profile pp where pp.school_id = p_school
    on conflict (org_id) do nothing;

    -- books kept by the nightly sync (N): one opening receivable journal (D3) for what the payers of this campus owe less their advance
    if v_state = 'N' and (select x.opening_vouchers from fin.fee_ct_run x where x.school_id = p_school) is null then
      select s.receivable_account into v_recv from fin.settings s where s.org_id = v_org;
      select a.id into v_par from fin.account a where a.org_id = v_org and a.code = '3000';
      insert into fin.account (org_id, code, name, root_type, parent_id) values (v_org, '3300', 'Fees receivable brought forward', 'equity', v_par)
      on conflict (org_id, code) do nothing;
      select a.id into v_bf from fin.account a where a.org_id = v_org and a.code = '3300';
        delete from _ob where true;
      insert into _ob
      select x.party_id, x.amt, ((row_number() over (order by x.party_id)) - 1)::int / 2000
        from (select p.party_id, coalesce(d.v, 0) - coalesce(a.v, 0) amt
                from fin.payer p
                left join (select l.payer_id, sum(l.balance) v from fin.fee_demand_line l join fin.fee_demand dd on dd.id = l.demand_id
                            where l.org_id = v_org and dd.status = 'open'
                              and exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'invoice' and m.fin_id = dd.id and m.school_id = p_school)
                            group by l.payer_id) d on d.payer_id = p.id
                left join (select rr.payer_id, sum(rr.advance) v from fin.fee_receipt rr
                            where rr.org_id = v_org and rr.status = 'posted'
                              and exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'payment' and m.fin_id = rr.id and m.school_id = p_school)
                            group by rr.payer_id) a on a.payer_id = p.id
               where p.org_id = v_org and p.campus_school_id = p_school) x
       where x.amt <> 0;
      select coalesce(max(chunk), -1) into v_last from _ob;
      for v_chunk in 0 .. v_last loop
        select coalesce(jsonb_agg(jsonb_build_object('account_id', v_recv, 'party_id', f.party_id, 'debit', case when f.amt > 0 then f.amt end,
                                                     'credit', case when f.amt < 0 then -f.amt end, 'memo', 'Brought forward from CampusTwin') order by f.party_id), '[]'::jsonb),
               coalesce(sum(f.amt), 0)
          into v_lines, v_side from _ob f where f.chunk = v_chunk;
        if v_side <> 0 then
          v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_bf, 'debit', case when v_side < 0 then -v_side end,
                                                                     'credit', case when v_side > 0 then v_side end, 'memo', 'Fees receivable brought forward'));
        end if;
        v := fin._fee_journal(v_org, fin.today(), left('Fee balances brought forward from CampusTwin, ' || coalesce(v_campus, 'campus')
                              || case when v_last > 0 then ' (part ' || (v_chunk + 1) || ' of ' || (v_last + 1) || ')' else '' end, 500), v_lines);
        v_vouchers := v_vouchers || v;
      end loop;
      if cardinality(v_vouchers) > 0 then
        update fin.fee_demand d set voucher_id = v_vouchers[1]
         where d.org_id = v_org and d.voucher_id is null and d.status <> 'cancelled'
           and exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'invoice' and m.fin_id = d.id and m.school_id = p_school);
      end if;
      update fin.fee_ct_run set opening_vouchers = v_vouchers where school_id = p_school;
    end if;

    update fin.fee_ct_run set finished_at = now(),
           result = jsonb_build_object('payers', (select count(*) from fin.fee_ct_map m where m.school_id = p_school and m.kind = 'payer'),
                                       'bills', (select count(*) from fin.fee_ct_map m where m.school_id = p_school and m.kind = 'invoice'),
                                       'receipts', (select count(distinct m.fin_id) from fin.fee_ct_map m where m.school_id = p_school and m.kind = 'payment'),
                                       'opening_vouchers', to_jsonb(v_vouchers))
     where school_id = p_school;
  end if;

  perform set_config('fin.quiet', '', true);
  perform set_config('fin.ct_import', '', true);
  perform fees._as_before(v_ctx);
  return v_out || jsonb_build_object('school', p_school, 'org', v_org, 'books', v_state, 'students_left', v_left, 'more', v_left > 0,
                                     'finished', (select x.finished_at is not null from fin.fee_ct_run x where x.school_id = p_school));
end $$;

-- ================================================================ 7. the check
-- The head a line key stands for in these books, read only (null: not made yet; the check counts it as a difference).
create or replace function fin._fee_ct_key_head_ro(p_org uuid, p_key text) returns bigint
language sql stable security definer set search_path = '' as $$
  select case
    when p_key like 'head:%' then (select m.fin_id from fin.fee_ct_map m where m.org_id = p_org and m.kind = 'head' and m.ct_id = substr(p_key, 6)::bigint)
    when p_key = 'late_fee' then (select h.id from fin.fee_head h where h.org_id = p_org and h.kind = 'fine' and lower(h.name) = 'late fee')
    when p_key in ('transport', 'hostel') then (select o.head_id from fin.fee_ops_head o where o.org_id = p_org and o.kind = p_key)
    else coalesce((select m.head_id from fin.fee_ct_head m where m.org_id = p_org and m.head_key = p_key),
                  case when p_key = 'mess' then (select o.head_id from fin.fee_ops_head o where o.org_id = p_org and o.kind = 'mess') end,
                  (select h.id from fin.fee_head h where h.org_id = p_org and lower(h.name) = lower(fin._fee_ct_head_name(p_key)))) end
$$;

-- Every check of plan 4c for one school, CampusTwin's records against Finance's. 'total' must be 0.
create or replace function fin.fee_ct_recon(p_school bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid; v_run fin.fee_ct_run; c jsonb := '{}'::jsonb; n bigint; n2 bigint; v_today date := fin.today(); v_total bigint := 0; v_ready jsonb; v_tb jsonb; v_exp jsonb;
begin
  select * into v_run from fin.fee_ct_run where school_id = p_school;
  v_org := coalesce(v_run.org_id, fin._fee_ct_org(p_school));
  if v_org is null then raise exception 'School % has no Finance books', p_school; end if;

  -- each bill: a demand with the same id, amount, paid amount and state
  select count(*) into n from fees.fee_invoice i
    left join fin.fee_demand d on d.ct_bill_id = i.id and d.org_id = v_org
   where i.school_id = p_school
     and (d.id is null
          or (case when d.status = 'open' then case when d.paid > 0 then 'part' else 'due' end else d.status end) is distinct from i.status
          or (i.status <> 'cancelled' and (d.net <> i.amount or d.paid <> least(greatest(coalesce(i.paid_amount, 0), 0), i.amount))));
  c := c || jsonb_build_object('bills', n);
  -- bills of this campus's payers that CampusTwin does not have
  select count(*) into n from fin.fee_demand d join fin.payer p on p.id = d.payer_id
   where d.org_id = v_org and p.campus_school_id = p_school
     and (d.ct_bill_id is null or not exists (select 1 from fees.fee_invoice i where i.id = d.ct_bill_id and i.school_id = p_school));
  c := c || jsonb_build_object('bills_only_in_finance', n);
  -- every student with fee records is a payer
  select count(*) into n from (select distinct i.student_id from fees.fee_invoice i where i.school_id = p_school) s
   where not exists (select 1 from fin.payer p where p.org_id = v_org and p.campus_student_id = s.student_id);
  c := c || jsonb_build_object('payers', n);
  -- each student's credit = the payer's advance
  with ct as (select i.student_id sid, sum(greatest(coalesce(i.paid_amount, 0) - i.amount, 0)) v from fees.fee_invoice i
               where i.school_id = p_school and i.status <> 'cancelled' group by i.student_id),
       fi as (select p.campus_student_id sid, sum(r.advance) v from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
               where r.org_id = v_org and p.campus_school_id = p_school and r.status = 'posted' group by p.campus_student_id)
  select count(*) into n from ct full join fi on fi.sid = ct.sid where coalesce(ct.v, 0) <> coalesce(fi.v, 0);
  c := c || jsonb_build_object('credit', n);
  -- gross per head and academic year; concession and waived per academic year
  with src as (select s.*, i.academic_year_id y from fin._fee_ct_src_lines(p_school) s join fees.fee_invoice i on i.id = s.invoice_id),
       keys as (select k.head_key, fin._fee_ct_key_head_ro(v_org, k.head_key) head_id from (select distinct src.head_key from src) k),
       e as (select keys.head_id, src.y, sum(src.gross) g from src join keys on keys.head_key = src.head_key group by 1, 2),
       a as (select l.head_id, i.academic_year_id y, sum(l.gross) g
               from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id join fin.payer p on p.id = d.payer_id
               left join fees.fee_invoice i on i.id = d.ct_bill_id and i.school_id = p_school
              where d.org_id = v_org and p.campus_school_id = p_school and d.ct_bill_id is not null group by 1, 2)
  select count(*) into n from e full join a on coalesce(a.head_id, -1) = coalesce(e.head_id, -1) and coalesce(a.y, -1) = coalesce(e.y, -1)
   where e.head_id is null or coalesce(e.g, 0) <> coalesce(a.g, 0);
  with src as (select s.*, i.academic_year_id y from fin._fee_ct_src_lines(p_school) s join fees.fee_invoice i on i.id = s.invoice_id),
       e as (select src.y, sum(src.concession) c, sum(src.waived) w from src group by 1),
       a as (select i.academic_year_id y, sum(l.concession) c, sum(l.waived) w
               from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id join fin.payer p on p.id = d.payer_id
               left join fees.fee_invoice i on i.id = d.ct_bill_id and i.school_id = p_school
              where d.org_id = v_org and p.campus_school_id = p_school and d.ct_bill_id is not null group by 1)
  select count(*) into n2 from e full join a on coalesce(a.y, -1) = coalesce(e.y, -1) where coalesce(e.c, 0) <> coalesce(a.c, 0) or coalesce(e.w, 0) <> coalesce(a.w, 0);
  c := c || jsonb_build_object('head_year', n, 'concession_waived_year', n2);
  -- money per day and mode (receipts less cancels and bounces); refunds per day
  with ct as (select x.d, x.m, sum(x.a) a from (
                select p.paid_on d, p.mode m, p.amount a from fees.fee_payment p
                 where p.school_id = p_school and coalesce(p.kind, 'payment') = 'payment' and not coalesce(p.is_refund, false) and p.mode <> 'credit'
                union all
                select r.paid_on, o.mode, -r.amount from fees.fee_payment r join fees.fee_payment o on o.id = r.reversal_of
                 where r.school_id = p_school and r.kind in ('cancel', 'bounce')) x group by 1, 2),
       fi as (select x.d, x.m, sum(x.a) a from (
                select r.receipt_date d, fees._fin_mode(r.mode) m, r.amount a from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
                 where r.org_id = v_org and p.campus_school_id = p_school
                union all
                select (a.created_at at time zone 'Asia/Kolkata')::date, fees._fin_mode(r.mode), -a.amount from fin.fee_adjustment a
                  join fin.fee_receipt r on r.id = a.receipt_id join fin.payer p on p.id = r.payer_id
                 where a.org_id = v_org and a.kind = 'receipt_cancel' and p.campus_school_id = p_school
                union all
                select coalesce(ch.bounced_on, r.receipt_date), fees._fin_mode(r.mode), -r.amount from fin.fee_receipt r
                  join fin.payer p on p.id = r.payer_id left join fin.fee_cheque ch on ch.receipt_id = r.id
                 where r.org_id = v_org and p.campus_school_id = p_school and r.status = 'bounced') x group by 1, 2)
  select count(*) into n from ct full join fi on fi.d = ct.d and fi.m = ct.m where coalesce(ct.a, 0) <> coalesce(fi.a, 0);
  with ct as (select p.paid_on d, sum(p.amount) a from fees.fee_payment p where p.school_id = p_school and p.kind = 'refund' group by 1),
       fi as (select (a.created_at at time zone 'Asia/Kolkata')::date d, sum(a.amount) a from fin.fee_adjustment a join fin.payer p on p.id = a.payer_id
               where a.org_id = v_org and p.campus_school_id = p_school and a.kind in ('refund', 'deposit_refund') group by 1)
  select count(*) into n2 from ct full join fi on fi.d = ct.d where coalesce(ct.a, 0) <> coalesce(fi.a, 0);
  c := c || jsonb_build_object('money_day_mode', n, 'refunds_day', n2);
  -- each receipt: same number, amount and state; and no receipt only in Finance
  select count(*) into n from fin._fee_ct_src_units(p_school) u
    left join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'payment' and m.ct_id = u.first_id
    left join fin.fee_receipt r on r.id = m.fin_id
   where r.id is null or r.amount <> u.amount or r.number not in (u.number, left(u.number, 30) || '/' || p_school)
      or r.status <> case u.status when 'cancelled' then 'cancelled' when 'bounced' then 'bounced' else 'posted' end;
  select count(*) into n2 from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
   where r.org_id = v_org and p.campus_school_id = p_school
     and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'payment' and m.fin_id = r.id);
  c := c || jsonb_build_object('receipts', n, 'receipts_only_in_finance', n2);
  -- cheques and DDs
  select count(*) into n from fin._fee_ct_src_units(p_school) u
    left join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'payment' and m.ct_id = u.first_id
    left join fin.fee_cheque ch on ch.receipt_id = m.fin_id
   where u.mode in ('cheque', 'dd')
     and (ch.id is null or ch.status <> case when u.status in ('bounced', 'cancelled') then 'bounced' when u.cheque_status = 'cleared' then 'cleared' else 'received' end);
  c := c || jsonb_build_object('cheques', n);
  -- counter day closes
  select count(*) into n from fees.cash_day cd
    left join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'cash_day' and m.ct_id = cd.id
    left join fin.fee_day_close dc on dc.id = m.fin_id
   where cd.school_id = p_school
     and (dc.id is null or dc.counted_cash <> cd.counted_cash or dc.system_cash <> cd.system_cash or dc.system_other <> cd.system_other
          or dc.receipts <> cd.receipts or dc.status <> cd.status);
  c := c || jsonb_build_object('day_closes', n);
  -- online orders (same public id, state and amount)
  select count(*) into n from fees.payment_order o left join fin.fee_pay_order f on f.public_id = o.public_id and f.org_id = v_org
   where o.school_id = p_school and (f.id is null or f.status <> o.status or f.amount <> o.amount);
  c := c || jsonb_build_object('orders', n);
  -- fee letters
  select count(*) into n from fees.fee_letter_request l
    left join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'letter' and m.ct_id = l.id
    left join fin.fee_letter_request f on f.id = m.fin_id
   where l.school_id = p_school
     and (f.id is null or f.status <> l.status or (l.status = 'issued' and f.letter_no is distinct from coalesce(l.letter_no, 'CT-' || l.id)));
  c := c || jsonb_build_object('letters', n);
  -- fee structures (per year, class and head) and each student's latest concession of a type
  with ct as (select fs.academic_year_id y, fs.class_id k, m.fin_id h, sum(fs.amount) a from fees.fee_structure fs
                join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'head' and m.ct_id = fs.fee_head_id
               where fs.school_id = p_school and fs.amount > 0 group by 1, 2, 3),
       fi as (select s.academic_year_id y, s.campus_class_id k, l.head_id h, l.amount a from fin.fee_structure s join fin.fee_structure_line l on l.structure_id = s.id
               where s.org_id = v_org and s.campus_school_id = p_school)
  select count(*) into n from ct left join fi on fi.y = ct.y and fi.k = ct.k and fi.h = ct.h where fi.a is distinct from ct.a;
  with last as (select distinct on (sc.student_id, sc.concession_type_id) sc.* from fees.student_concession sc join public.academic_year y on y.id = sc.academic_year_id
                 where sc.school_id = p_school and sc.status in ('active', 'removed', 'rejected')
                 order by sc.student_id, sc.concession_type_id, y.start_date desc, sc.id desc)
  select count(*) into n2 from last
    left join fin.fee_ct_map m on m.org_id = v_org and m.kind = 'concession_type' and m.ct_id = last.concession_type_id
    left join fin.payer p on p.org_id = v_org and p.campus_student_id = last.student_id
    left join fin.payer_concession pc on pc.payer_id = p.id and pc.rule_id = m.fin_id
   where pc.id is null or pc.status <> case when last.status = 'active' then 'approved' else 'ended' end;
  c := c || jsonb_build_object('structures', n, 'student_concessions', n2);
  -- the bill columns of the academic modules point at bills Finance has
  select count(*) into n from (
      select q.invoice_id b from exam.supp_registration q where q.invoice_id is not null
      union all select q.invoice_id from exam.reval_request q where q.invoice_id is not null
      union all select q.invoice_id from exam.transcript_request q where q.invoice_id is not null
      union all select q.invoice_id from exam.exam_registration q where q.invoice_id is not null
      union all select q.invoice_id from public.transfer_request q where q.invoice_id is not null
      union all select q.fine_invoice_id from acad.semester_registration q where q.fine_invoice_id is not null
      union all select q.invoice_id from acad.course_registration q where q.invoice_id is not null
      union all select q.fee_invoice_id from ops.mess_bill q where q.fee_invoice_id is not null) x
    join fees.fee_invoice i on i.id = x.b and i.school_id = p_school
   where not exists (select 1 from fin.fee_demand d where d.ct_bill_id = x.b and d.org_id = v_org);
  c := c || jsonb_build_object('bill_columns', n);
  -- the gates: overdue dues (hall tickets, attendance holds) and what the family owes, for every student
  with ct as (select i.student_id sid,
                     coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0) - fees.sponsor_pending(i.id), 0)) filter (where i.due_date < v_today), 0) od,
                     sum(i.amount - coalesce(i.paid_amount, 0)) fd
                from fees.fee_invoice i where i.school_id = p_school and i.status in ('due', 'part') group by i.student_id),
       fi as (select p.campus_student_id sid,
                     coalesce(sum(greatest(d.net - d.paid - fin.fee_sponsor_pending(d.id), 0)) filter (where d.due_date < v_today), 0) od,
                     sum(d.net - d.paid) fd
                from fin.fee_demand d join fin.payer p on p.id = d.payer_id
               where d.org_id = v_org and p.campus_school_id = p_school and d.status = 'open' and d.ct_bill_id is not null group by p.campus_student_id)
  select count(*) into n from ct full join fi on fi.sid = ct.sid where coalesce(ct.od, 0) <> coalesce(fi.od, 0) or coalesce(ct.fd, 0) <> coalesce(fi.fd, 0);
  c := c || jsonb_build_object('gates', n);
  -- the books: unchanged by the move (L, B), or changed by the opening journal only (N); checked until the switch
  if v_run.school_id is not null and v_run.switched_at is null then
    select count(*) - v_run.vouchers_before - coalesce(cardinality(v_run.opening_vouchers), 0) into n from fin.voucher x where x.org_id = v_org;
    v_tb := fin._fee_ct_tb(v_org);
    select coalesce(jsonb_object_agg(z.k, z.v), '{}'::jsonb) into v_exp from (
      select k, sum(v) v from (
        select t.key k, t.value::numeric v from jsonb_each_text(v_run.tb_before) t
        union all
        select g.account_id::text, sum(g.debit - g.credit) from fin.gl_entry g where g.org_id = v_org and g.voucher_id = any (coalesce(v_run.opening_vouchers, '{}'))
         group by g.account_id) u group by k having sum(v) <> 0) z;
    select count(*) into n2 from (select key from jsonb_each_text(v_tb) union select key from jsonb_each_text(v_exp)) k
     where coalesce((v_tb ->> k.key)::numeric, 0) <> coalesce((v_exp ->> k.key)::numeric, 0);
    c := c || jsonb_build_object('books_vouchers', abs(n), 'books_balances', n2);
  end if;

  select coalesce(sum(value::bigint), 0) into v_total from jsonb_each_text(c);
  -- what must be drained before the switch (not part of the total); an order merely started is brought in and completes in Finance
  v_ready := jsonb_build_object(
    'approvals_pending', (select count(*) from fees.fee_approval a where a.school_id = p_school and a.status = 'pending'),
    'concessions_pending', (select count(*) from fees.student_concession sc where sc.school_id = p_school and sc.status = 'pending'),
    'letters_pending', (select count(*) from fees.fee_letter_request l where l.school_id = p_school and l.status = 'pending'),
    'orders_pending', (select count(*) from fees.payment_order o where o.school_id = p_school and o.status = 'pending'),
    'link_events_waiting', (select count(*) from core.link_event e where e.school_id = p_school and e.status in ('pending', 'dead')
                             and e.kind like 'fee.%'));
  if v_run.school_id is not null then
    update fin.fee_ct_run set last_recon = jsonb_build_object('at', now(), 'total', v_total, 'checks', c) where school_id = p_school;
  end if;
  return jsonb_build_object('school', p_school, 'org', v_org, 'books', v_run.books_state, 'checks', c, 'total', v_total, 'ready', v_ready, 'at', now());
end $$;

-- ================================================================ 8. the undo (plan 4e, D10: within 14 days)
-- What Finance did for the school since the switch is written back into CampusTwin, the school goes back to CampusTwin, the check must
-- come out at 0 (else nothing changes), then the school's fee records leave Finance when p_clear (payers, heads, structures and rules
-- stay). Real postings stay in the books; the written-back rows carry their voucher so the money link and the nightly sync never post
-- them again. No notice, webhook or money-link event is sent for them (fees.replay).
create or replace function fin.fee_ct_rollback(p_school bigint, p_clear boolean default true, p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_run fin.fee_ct_run; v_org uuid; v_ctx jsonb; v_rec jsonb; v_year bigint; hr record; v bigint; v_out jsonb := '{}'::jsonb; n int;
  sq_p regclass := pg_get_serial_sequence('fees.fee_payment', 'id')::regclass;
begin
  select * into v_run from fin.fee_ct_run where school_id = p_school for update;
  if v_run.school_id is null or v_run.switched_at is null then raise exception 'School % was not switched to Eternity Finance by a cut-over', p_school; end if;
  if v_run.rolled_back_at is not null then raise exception 'School % was already rolled back', p_school; end if;
  if fees.school_source(p_school) <> 'fin' then raise exception 'School % does not keep its fees in Eternity Finance', p_school; end if;
  if v_run.switched_at < now() - interval '14 days' and not p_force then
    raise exception 'School % switched more than 14 days ago (owner decision D10): a rollback now needs p_force', p_school;
  end if;
  v_org := v_run.org_id;
  v_ctx := fees._as_system(v_org);
  perform set_config('fees.replay', 'on', true);
  perform set_config('fees.internal', '1', true);
  perform set_config('fees.bulk', 'on', true);
  perform set_config('audit.quiet', 'on', true);
  perform set_config('fin.quiet', 'on', true);
  select y.id into v_year from public.academic_year y where y.school_id = p_school and y.is_current;

  -- 1. the school is on CampusTwin again (everything below is undone with it if anything fails)
  update fees.cutover set source = 'ct',
         note = left('Rolled back from Eternity Finance on ' || to_char(now() at time zone 'Asia/Kolkata', 'DD Mon YYYY HH24:MI'), 300)
   where school_id = p_school;

  create temp table if not exists _rb_d (demand_id bigint primary key, bill bigint, student_id bigint, payer_id bigint, is_new boolean, rewrite boolean) on commit drop;
  delete from _rb_d where true;
  create temp table if not exists _rb_p (receipt_id bigint, k int, n int, bill bigint, amount numeric, pay_id bigint, group_id bigint) on commit drop;
  delete from _rb_p where true;
  create temp table if not exists _rb_t (bill bigint primary key) on commit drop;
  delete from _rb_t where true;

  -- 2. bills: the ones Finance raised since the switch (same bill ids), and the ones whose amounts changed there
  insert into _rb_d
  select d.id, d.ct_bill_id, p.campus_student_id, d.payer_id, not exists (select 1 from fees.fee_invoice i where i.id = d.ct_bill_id), false
    from fin.fee_demand d join fin.payer p on p.id = d.payer_id
   where d.org_id = v_org and p.campus_school_id = p_school and d.ct_bill_id is not null;
  with src as (select s.invoice_id, sum(s.gross) g, sum(s.concession) c, sum(s.waived) w from fin._fee_ct_src_lines(p_school) s group by s.invoice_id)
  update _rb_d t set rewrite = true
    from fin.fee_demand d left join src on src.invoice_id = d.ct_bill_id
   where d.id = t.demand_id and not t.is_new
     and (coalesce(src.g, 0), coalesce(src.c, 0), coalesce(src.w, 0)) is distinct from (d.gross, d.concession, d.waived);
  insert into fees.fee_invoice (id, school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_at)
  overriding system value
  select d.ct_bill_id, p_school, t.student_id, coalesce(d.campus_section_id, p.campus_section_id),
         coalesce(d.academic_year_id, s.academic_year_id,
                  (select y.id from public.academic_year y where y.school_id = p_school and d.due_date between y.start_date and y.end_date order by y.start_date desc limit 1),
                  v_year),
         left(coalesce(nullif(btrim(d.label), ''), 'Fees'), 80), 0, 0, d.due_date, 'due', d.created_at
    from _rb_d t join fin.fee_demand d on d.id = t.demand_id join fin.payer p on p.id = d.payer_id left join fin.fee_structure s on s.id = d.structure_id
   where t.is_new;
  -- a CampusTwin head for each Finance head the written lines use (an existing one when the head came from CampusTwin)
  for hr in select distinct l.head_id, h.name, h.kind from _rb_d t join fin.fee_demand_line l on l.demand_id = t.demand_id join fin.fee_head h on h.id = l.head_id
            where (t.is_new or t.rewrite)
              and l.head_id is distinct from fin._fee_ct_key_head_ro(v_org, 'late_fee')
              and not exists (select 1 from fin.fee_ops_head o where o.org_id = v_org and o.head_id = l.head_id and o.kind in ('transport', 'hostel'))
              and not exists (select 1 from fin.fee_ct_map m join fees.fee_head ch on ch.id = m.ct_id and ch.school_id = p_school
                               where m.org_id = v_org and m.kind = 'head' and m.fin_id = l.head_id) loop
    insert into fees.fee_head (school_id, name, is_active, is_deposit) values (p_school, left(hr.name, 60), false, hr.kind = 'deposit') returning id into v;
    insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) values (v_org, p_school, 'head', v, hr.head_id);
  end loop;
  -- the lines of those bills, as Finance holds them: each head (fully waived: a waived line), the concession, a part waived
  delete from fees.fee_invoice_line l using _rb_d t where l.invoice_id = t.bill and t.rewrite;
  insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, waived, waive_reason, school_id)
  select t.bill, case when x.k = 'charge' then x.ct_head end, l.gross, x.k, case when x.k = 'charge' then null else left(h.name, 80) end,
         l.waived >= l.gross and l.concession = 0, case when l.waived >= l.gross and l.concession = 0 then 'Waived in Eternity Finance' end, p_school
    from _rb_d t join fin.fee_demand_line l on l.demand_id = t.demand_id join fin.fee_head h on h.id = l.head_id
    cross join lateral (select case when l.head_id = fin._fee_ct_key_head_ro(v_org, 'late_fee') then 'late_fee'
                                    when exists (select 1 from fin.fee_ops_head o where o.org_id = v_org and o.head_id = l.head_id and o.kind = 'transport') then 'transport'
                                    when exists (select 1 from fin.fee_ops_head o where o.org_id = v_org and o.head_id = l.head_id and o.kind = 'hostel') then 'hostel'
                                    else 'charge' end k,
                               (select min(m.ct_id) from fin.fee_ct_map m join fees.fee_head ch on ch.id = m.ct_id and ch.school_id = p_school
                                 where m.org_id = v_org and m.kind = 'head' and m.fin_id = l.head_id) ct_head) x
   where t.is_new or t.rewrite;
  insert into fees.fee_invoice_line (invoice_id, amount, kind, label, school_id)
  select t.bill, sum(l.concession), 'concession', 'Concession', p_school
    from _rb_d t join fin.fee_demand_line l on l.demand_id = t.demand_id where t.is_new or t.rewrite group by t.bill having sum(l.concession) > 0
  union all
  select t.bill, sum(l.waived), 'concession', 'Waived: in Eternity Finance', p_school
    from _rb_d t join fin.fee_demand_line l on l.demand_id = t.demand_id
   where (t.is_new or t.rewrite) and not (l.waived >= l.gross and l.concession = 0) group by t.bill having sum(l.waived) > 0;
  insert into _rb_t select t.bill from _rb_d t where t.is_new or t.rewrite on conflict do nothing;
  insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) select v_org, p_school, 'invoice', t.bill, t.demand_id from _rb_d t where t.is_new on conflict do nothing;

  -- 3. receipts Finance took since the switch: a CampusTwin receipt row per bill it paid (several bills: a combined receipt), the advance on its last bill
  insert into _rb_p (receipt_id, k, n, bill, amount)
  with nr as (select r.* from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
               where r.org_id = v_org and p.campus_school_id = p_school
                 and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind in ('payment', 'receipt_group') and m.fin_id = r.id)),
  al as (select a.receipt_id, l.demand_id, sum(a.amount) amt from fin.fee_receipt_alloc a join fin.fee_demand_line l on l.id = a.line_id
          where a.receipt_id in (select nr.id from nr) group by a.receipt_id, l.demand_id),
  parts as (select al.receipt_id, d.ct_bill_id bill, al.amt, d.due_date, d.id did from al join fin.fee_demand d on d.id = al.demand_id),
  extra as (select nr.id receipt_id, nr.amount - coalesce((select sum(pp.amt) from parts pp where pp.receipt_id = nr.id), 0) amt,
                   coalesce((select pp.bill from parts pp where pp.receipt_id = nr.id order by pp.due_date desc, pp.did desc limit 1),
                            (select i.id from fees.fee_invoice i join fin.payer p on p.campus_student_id = i.student_id
                              where p.id = nr.payer_id and i.school_id = p_school order by i.due_date desc, i.id desc limit 1)) bill
              from nr),
  allp as (select pp.receipt_id, pp.bill, sum(pp.amt) amt from (select parts.receipt_id, parts.bill, parts.amt from parts
                                                                  union all select extra.receipt_id, extra.bill, extra.amt from extra where extra.amt > 0) pp
            where pp.bill is not null group by pp.receipt_id, pp.bill)
  select allp.receipt_id, (row_number() over (partition by allp.receipt_id order by allp.bill))::int, (count(*) over (partition by allp.receipt_id))::int, allp.bill, allp.amt
    from allp where allp.amt > 0;
  update _rb_p set pay_id = nextval(sq_p);
  insert into fees.receipt_group (school_id, receipt_no, student_id, amount, paid_on, mode, reference, note)
  select p_school, r.number, pa.campus_student_id, r.amount, r.receipt_date, fees._fin_mode(r.mode), left(r.reference, 80), 'From Eternity Finance'
    from fin.fee_receipt r join fin.payer pa on pa.id = r.payer_id where r.id in (select x.receipt_id from _rb_p x where x.n > 1);
  update _rb_p x set group_id = g.id from fin.fee_receipt r, fees.receipt_group g
   where x.n > 1 and r.id = x.receipt_id and g.school_id = p_school and g.receipt_no = r.number;
  insert into fees.fee_payment (id, school_id, invoice_id, student_id, amount, paid_on, mode, reference, receipt_no, received_by, is_refund, note, kind, status,
                                cheque_status, cleared_on, cancel_reason, fin_voucher_id, group_id, created_at)
  overriding system value
  select x.pay_id, p_school, x.bill, pa.campus_student_id, x.amount, r.receipt_date, fees._fin_mode(r.mode), left(r.reference, 80),
         case when x.n > 1 then r.number || '-' || x.k else r.number end, fin._fee_ct_staff(r.cashier_id, p_school), false,
         left(coalesce(r.narration, 'From Eternity Finance'), 300), 'payment', case r.status when 'posted' then 'valid' else r.status end,
         case when ch.id is not null then case ch.status when 'cleared' then 'cleared' when 'bounced' then 'bounced' else 'received' end end, ch.cleared_on,
         case when r.status <> 'posted' then left(r.cancel_reason, 300) end, coalesce(r.voucher_id, 0), x.group_id, r.created_at
    from _rb_p x join fin.fee_receipt r on r.id = x.receipt_id join fin.payer pa on pa.id = r.payer_id left join fin.fee_cheque ch on ch.receipt_id = r.id;
  insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) select v_org, p_school, 'payment', x.pay_id, x.receipt_id from _rb_p x on conflict do nothing;
  insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id) select distinct v_org, p_school, 'receipt_group', x.group_id, x.receipt_id from _rb_p x
   where x.group_id is not null on conflict do nothing;
  insert into _rb_t select distinct x.bill from _rb_p x on conflict do nothing;

  -- 4. receipts cancelled or bounced in Finance (since the switch, or written back above): the reversal rows CampusTwin keeps
  with gone as (
    select p.id, p.invoice_id, p.amount, p.mode, p.student_id, r.status, r.cancel_reason,
           coalesce(case when r.status = 'bounced' then ch.bounced_on end,
                    (select (a.created_at at time zone 'Asia/Kolkata')::date from fin.fee_adjustment a where a.receipt_id = r.id and a.kind = 'receipt_cancel' order by a.id desc limit 1),
                    fin.today()) on_day
      from fin.fee_ct_map m join fin.fee_receipt r on r.id = m.fin_id join fees.fee_payment p on p.id = m.ct_id
      left join fin.fee_cheque ch on ch.receipt_id = r.id
     where m.org_id = v_org and m.school_id = p_school and m.kind = 'payment' and r.status in ('cancelled', 'bounced')
       and coalesce(p.kind, 'payment') = 'payment'
       and not exists (select 1 from fees.fee_payment x where x.reversal_of = p.id and x.kind in ('cancel', 'bounce'))),
  st as (update fees.fee_payment p set status = g.status, cancel_reason = coalesce(p.cancel_reason, left(g.cancel_reason, 300)),
                cheque_status = case when g.status = 'bounced' then 'bounced' else p.cheque_status end
           from gone g where p.id = g.id returning p.id),
  ins as (insert into fees.fee_payment (school_id, invoice_id, student_id, amount, paid_on, mode, is_refund, kind, reversal_of, note, cancel_reason, fin_voucher_id)
          select p_school, g.invoice_id, g.student_id, g.amount, g.on_day, g.mode, true, case when g.status = 'bounced' then 'bounce' else 'cancel' end, g.id,
                 left('In Eternity Finance: ' || coalesce(g.cancel_reason, g.status), 300), left(g.cancel_reason, 300), 0
            from gone g where g.id in (select st.id from st)
          returning invoice_id)
  insert into _rb_t select distinct ins.invoice_id from ins on conflict do nothing;

  -- 5. refunds Finance made since the switch
  with rf as (
    select a.id, a.amount, a.reason, a.voucher_id, (a.created_at at time zone 'Asia/Kolkata')::date d, p.campus_student_id sid,
           coalesce(dm.ct_bill_id, (select i.id from fees.fee_invoice i where i.student_id = p.campus_student_id and i.school_id = p_school
                                     order by (greatest(coalesce(i.paid_amount, 0) - i.amount, 0) > 0) desc, i.due_date desc, i.id desc limit 1)) bill
      from fin.fee_adjustment a join fin.payer p on p.id = a.payer_id left join fin.fee_demand dm on dm.id = a.demand_id
     where a.org_id = v_org and p.campus_school_id = p_school and a.kind in ('refund', 'deposit_refund')
       and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'refund' and m.fin_id = a.id)),
  ins as (insert into fees.fee_payment (school_id, invoice_id, student_id, amount, paid_on, mode, is_refund, kind, note, fin_voucher_id)
          select p_school, rf.bill, rf.sid, rf.amount, rf.d, 'bank', true, 'refund', left('Refund in Eternity Finance: ' || rf.reason, 300), coalesce(rf.voucher_id, 0)
            from rf where rf.bill is not null
          returning id, invoice_id, amount, paid_on, student_id),
  mp as (insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
         select distinct on (ins.id) v_org, p_school, 'refund', ins.id, rf.id
           from ins join rf on rf.bill = ins.invoice_id and rf.amount = ins.amount and rf.d = ins.paid_on and rf.sid = ins.student_id
          order by ins.id, rf.id
         on conflict do nothing returning ct_id)
  insert into _rb_t select distinct ins.invoice_id from ins on conflict do nothing;

  -- 6. each bill's amount, paid amount and state as Finance has them
  update fees.fee_invoice i set amount = public.fee_invoice_total(i.id) where i.id in (select t.bill from _rb_t t) and i.status <> 'cancelled';
  update fees.fee_invoice i set paid_amount = x.net, status = public.fee_status(i.amount, x.net)
    from (select p.invoice_id, coalesce(sum(case when p.is_refund then -p.amount else p.amount end), 0) net from fees.fee_payment p
           where p.invoice_id in (select t.bill from _rb_t t) group by p.invoice_id) x
   where i.id = x.invoice_id and i.status <> 'cancelled';
  update fees.fee_invoice i set status = 'cancelled'
    from fin.fee_demand d where d.org_id = v_org and d.ct_bill_id = i.id and i.school_id = p_school and d.status = 'cancelled' and i.status <> 'cancelled';
  -- money between bills of one student moved as CampusTwin moves credit, so each bill's paid amount is Finance's (the advance on the latest bill)
  create temp table if not exists _rb_m (student_id bigint, bill bigint, delta numeric, s numeric, e numeric) on commit drop;
  delete from _rb_m where true;
  insert into _rb_m
  with fa as (select p.campus_student_id sid, sum(r.advance) adv from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
               where r.org_id = v_org and p.campus_school_id = p_school and r.status = 'posted' group by 1),
  b as (select i.id bill, i.student_id sid, coalesce(i.paid_amount, 0) have,
               case when i.status = 'cancelled' then 0 else coalesce(d.paid, 0) end
               + case when row_number() over (partition by i.student_id order by (i.status <> 'cancelled') desc, i.due_date desc, i.id desc) = 1
                      then coalesce(fa.adv, 0) else 0 end want
          from fees.fee_invoice i left join fin.fee_demand d on d.org_id = v_org and d.ct_bill_id = i.id left join fa on fa.sid = i.student_id
         where i.school_id = p_school)
  select b.sid, b.bill, b.want - b.have, null, null from b where b.want <> b.have;
  -- givers (have too much) and takers (too little), lined up per student
  update _rb_m m set e = x.e, s = x.e - abs(m.delta)
    from (select y.bill, sum(abs(y.delta)) over (partition by y.student_id, (y.delta > 0) order by y.bill) e from _rb_m y) x
   where x.bill = m.bill;
  create temp table if not exists _rb_mv (out_id bigint, src bigint, dst bigint, sid bigint, amt numeric) on commit drop;
  delete from _rb_mv where true;
  insert into _rb_mv
  select nextval(sq_p), g.bill, t.bill, g.student_id, least(g.e, t.e) - greatest(g.s, t.s)
    from _rb_m g join _rb_m t on t.student_id = g.student_id and t.delta > 0 and g.delta < 0
   where g.s < t.e and t.s < g.e and least(g.e, t.e) - greatest(g.s, t.s) > 0;
  insert into fees.fee_payment (id, school_id, invoice_id, student_id, amount, paid_on, mode, reference, note, is_refund, kind, fin_voucher_id)
  overriding system value
  select mv.out_id, p_school, mv.src, mv.sid, mv.amt, fin.today(), 'credit', 'Credit moved to bill ' || mv.dst, 'Moved to match Eternity Finance', true, 'credit_out', 0
    from _rb_mv mv;
  insert into fees.fee_payment (school_id, invoice_id, student_id, amount, paid_on, mode, reference, note, is_refund, kind, reversal_of, fin_voucher_id)
  select p_school, mv.dst, mv.sid, mv.amt, fin.today(), 'credit', 'Credit from bill ' || mv.src, 'Moved to match Eternity Finance', false, 'credit_in', mv.out_id, 0
    from _rb_mv mv;
  update fees.fee_invoice i set paid_amount = x.net, status = public.fee_status(i.amount, x.net)
    from (select p.invoice_id, coalesce(sum(case when p.is_refund then -p.amount else p.amount end), 0) net from fees.fee_payment p
           where p.invoice_id in (select mv.src from _rb_mv mv union select mv.dst from _rb_mv mv) group by p.invoice_id) x
   where i.id = x.invoice_id and i.status <> 'cancelled';

  -- 7. orders, their events, fee letters and counter day closes made in Finance since the switch; orders and letters that moved on there
  insert into fees.payment_order (school_id, public_id, invoice_id, student_id, gateway_id, provider, mode, created_by, payer_name, payer_email, payer_phone, amount,
                                  currency, provider_order_id, provider_payment_id, status, failure_reason, received_amount, credited_amount, refund_due, refunded_amount,
                                  method, gateway_fee, settlement_ref, settled_on, fee_payment_id, enquiry_id, created_at, expires_at, paid_at)
  select p_school, o.public_id, case when o.kind = 'fees' then (select d.ct_bill_id from fin.fee_demand d where d.id = o.demand_ids[1]) end,
         case when o.kind = 'fees' then pa.campus_student_id end, g.id, o.provider, o.mode, o.created_by, o.payer_name, o.payer_email, o.payer_phone, o.amount,
         o.currency, o.provider_order_id, o.provider_payment_id, o.status, o.failure_reason, o.received_amount, o.credited_amount, o.refund_due, o.refunded_amount,
         o.method, o.gateway_fee, o.settlement_ref, o.settled_on,
         (select x.pay_id from _rb_p x where x.receipt_id = o.receipt_id order by x.k limit 1), o.enquiry_id, o.created_at, o.expires_at, o.paid_at
    from fin.fee_pay_order o left join fin.payer pa on pa.id = o.payer_id
    join lateral (select cg.id from fees.payment_gateway cg
                   where cg.school_id = p_school and (cg.id in (select m.ct_id from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'gateway' and m.fin_id = o.gateway_id)
                                                      or (cg.provider = o.provider and cg.mode = o.mode))
                   order by (cg.id in (select m.ct_id from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'gateway' and m.fin_id = o.gateway_id)) desc, cg.id
                   limit 1) g on true
   where o.org_id = v_org and o.campus_school_id = p_school
     and not exists (select 1 from fees.payment_order x where x.public_id = o.public_id);
  update fees.payment_order c set status = o.status, failure_reason = o.failure_reason, received_amount = o.received_amount, credited_amount = o.credited_amount,
         refund_due = o.refund_due, refunded_amount = o.refunded_amount, provider_payment_id = o.provider_payment_id, provider_order_id = o.provider_order_id,
         method = o.method, gateway_fee = o.gateway_fee, settlement_ref = o.settlement_ref, settled_on = o.settled_on, paid_at = o.paid_at, expires_at = o.expires_at,
         fee_payment_id = coalesce(c.fee_payment_id, (select x.pay_id from _rb_p x where x.receipt_id = o.receipt_id order by x.k limit 1))
    from fin.fee_pay_order o
   where o.public_id = c.public_id and o.org_id = v_org and c.school_id = p_school
     and (c.status, c.refunded_amount, c.refund_due) is distinct from (o.status, o.refunded_amount, o.refund_due);
  insert into fees.payment_event (school_id, order_id, kind, detail, at)
  select p_school, c.id, e.kind, e.detail, e.at
    from fin.fee_pay_event e join fin.fee_pay_order o on o.id = e.order_id join fees.payment_order c on c.public_id = o.public_id
   where o.org_id = v_org and o.campus_school_id = p_school
     and (e.at > v_run.switched_at or not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'pay_order' and m.fin_id = o.id))
     and not exists (select 1 from fees.payment_event x where x.order_id = c.id and x.kind = e.kind and x.at = e.at);
  insert into fees.fee_letter_request (school_id, student_id, academic_year_id, purpose, addressed_to, note, requested_by, requested_name, status, office_note,
                                       letter_no, content, decided_by, decided_at, created_at)
  select p_school, f.campus_student_id, coalesce(f.academic_year_id, v_year), f.purpose, f.addressed_to, f.note, f.requested_by, f.requested_name, f.status, f.office_note,
         f.letter_no, f.content, fin._fee_ct_staff(f.decided_by, p_school), f.decided_at, f.created_at
    from fin.fee_letter_request f
   where f.org_id = v_org and f.campus_school_id = p_school and f.campus_student_id is not null and coalesce(f.academic_year_id, v_year) is not null
     and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'letter' and m.fin_id = f.id)
  on conflict do nothing;
  insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
  select v_org, p_school, 'letter', l.id, f.id from fin.fee_letter_request f
    join fees.fee_letter_request l on l.school_id = p_school and l.student_id = f.campus_student_id and l.created_at = f.created_at and l.purpose = f.purpose
   where f.org_id = v_org and f.campus_school_id = p_school
     and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'letter' and m.fin_id = f.id)
  on conflict do nothing;
  update fees.fee_letter_request l set status = f.status, office_note = f.office_note, letter_no = f.letter_no, content = f.content,
         decided_by = fin._fee_ct_staff(f.decided_by, p_school), decided_at = f.decided_at
    from fin.fee_ct_map m join fin.fee_letter_request f on f.id = m.fin_id
   where m.org_id = v_org and m.kind = 'letter' and m.ct_id = l.id and l.school_id = p_school and l.status is distinct from f.status;
  insert into fees.cash_day (school_id, staff_id, day, system_cash, system_other, receipts, counted_cash, note, status, closed_at, reopened_by, reopened_at, reopen_reason)
  select p_school, fin._fee_ct_staff(dc.cashier_id, p_school), dc.day, dc.system_cash, dc.system_other, dc.receipts, dc.counted_cash, dc.note, dc.status, dc.closed_at,
         fin._fee_ct_staff(dc.reopened_by, p_school), case when dc.reopened_by is not null then now() end, left(dc.reopen_reason, 300)
    from fin.fee_day_close dc
   where dc.org_id = v_org and dc.closed_at >= v_run.switched_at and fin._fee_ct_staff(dc.cashier_id, p_school) is not null
     and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'cash_day' and m.fin_id = dc.id)
  on conflict do nothing;
  insert into fin.fee_ct_map (org_id, school_id, kind, ct_id, fin_id)
  select v_org, p_school, 'cash_day', c.id, dc.id from fin.fee_day_close dc
    join fees.cash_day c on c.school_id = p_school and c.staff_id = fin._fee_ct_staff(dc.cashier_id, p_school) and c.day = dc.day
   where dc.org_id = v_org and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'cash_day' and m.ct_id = c.id)
  on conflict do nothing;

  -- sponsor shares recorded in Finance since the switch, and the state of the ones brought in
  insert into fees.invoice_sponsor (school_id, invoice_id, student_id, sponsor, scheme, amount, claim_ref, status, note, created_at, updated_at)
  select p_school, d.ct_bill_id, p.campus_student_id, left(coalesce(sp.name, 'Sponsor'), 120), left(sc.name, 120), x.amount, x.claim_ref, x.sponsor_status,
         left(x.note, 300), x.created_at, coalesce(x.sponsor_updated_at, x.created_at)
    from fin.scholarship_disbursement x join fin.fee_demand d on d.id = x.demand_id join fin.payer p on p.id = d.payer_id
    join fin.scholarship_scheme sc on sc.id = x.scheme_id left join fin.scholarship_sponsor sp on sp.id = sc.sponsor_id
   where x.org_id = v_org and x.mode = 'sponsor' and p.campus_school_id = p_school and d.ct_bill_id is not null
     and not exists (select 1 from fin.fee_ct_map m where m.org_id = v_org and m.kind = 'sponsor_share' and m.fin_id = x.id);
  update fees.invoice_sponsor s set status = x.sponsor_status, claim_ref = x.claim_ref, updated_at = coalesce(x.sponsor_updated_at, now())
    from fin.fee_ct_map m join fin.scholarship_disbursement x on x.id = m.fin_id
   where m.org_id = v_org and m.kind = 'sponsor_share' and m.ct_id = s.id and s.school_id = p_school and s.status is distinct from x.sponsor_status;

  -- 8. CampusTwin must now say what Finance says (set-up made in Finance since the switch, structures and concessions, is reported, not copied)
  perform set_config('fees.bulk', '', true);
  v_rec := fin.fee_ct_recon(p_school);
  if (v_rec ->> 'total')::bigint - coalesce((v_rec -> 'checks' ->> 'structures')::bigint, 0) - coalesce((v_rec -> 'checks' ->> 'student_concessions')::bigint, 0) <> 0 then
    raise exception 'Rollback of school % stopped: CampusTwin and Finance still differ (%); nothing was changed', p_school, v_rec -> 'checks';
  end if;
  v_out := jsonb_build_object('recon', v_rec, 'bills_written', (select count(*) from _rb_d where is_new), 'bills_rewritten', (select count(*) from _rb_d where rewrite),
                              'receipts_written', (select count(distinct receipt_id) from _rb_p), 'credit_moves', (select count(*) from _rb_mv));

  -- 9. the school's fee records leave Finance (they are CampusTwin's again); postings stay in the books
  if p_clear then
    perform set_config('fin.ct_import', 'on', true);
    update fin.scholarship_disbursement x set campus_invoice_id = coalesce(x.campus_invoice_id, d.ct_bill_id), demand_id = null
      from fin.fee_demand d join fin.payer p on p.id = d.payer_id
     where x.demand_id = d.id and d.org_id = v_org and p.campus_school_id = p_school and x.mode = 'fee_credit';
    delete from fin.scholarship_disbursement x using fin.fee_demand d, fin.payer p
     where x.demand_id = d.id and d.org_id = v_org and p.id = d.payer_id and p.campus_school_id = p_school and x.mode = 'sponsor';
    update fin.scholarship_application a set payer_id = null where a.org_id = v_org and a.campus_school_id = p_school and a.campus_student_id is not null and a.payer_id is not null;
    update fin.pay_link pl set fee_receipt_id = null from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
     where pl.fee_receipt_id = r.id and r.org_id = v_org and p.campus_school_id = p_school;
    delete from fin.fee_applicant_receipt a where a.org_id = v_org and a.campus_school_id = p_school;
    delete from fin.fee_pay_order o where o.org_id = v_org and o.campus_school_id = p_school;
    delete from fin.fee_adjustment a using fin.payer p where a.org_id = v_org and p.id = a.payer_id and p.campus_school_id = p_school;
    delete from fin.fee_receipt r using fin.payer p where r.org_id = v_org and p.id = r.payer_id and p.campus_school_id = p_school;
    delete from fin.fee_demand d using fin.payer p where d.org_id = v_org and p.id = d.payer_id and p.campus_school_id = p_school;
    delete from fin.fee_letter_request f where f.org_id = v_org and f.campus_school_id = p_school;
    delete from fin.fee_day_close dc using fin.fee_ct_map m where m.org_id = v_org and m.school_id = p_school and m.kind = 'cash_day' and dc.id = m.fin_id;
    delete from fin.fee_ct_map m where m.school_id = p_school;
    perform set_config('fin.ct_import', '', true);
  end if;
  update fin.fee_ct_run set rolled_back_at = now(), result = coalesce(result, '{}'::jsonb) || jsonb_build_object('rollback', v_out - 'recon', 'cleared', p_clear)
   where school_id = p_school;
  perform set_config('fees.replay', '', true);
  perform set_config('fees.internal', '', true);
  perform set_config('audit.quiet', 'off', true);
  perform set_config('fin.quiet', '', true);
  perform fees._as_before(v_ctx);
  return v_out;
end $$;

-- ================================================================ 9. P4 leftovers
-- management dashboards read either source (fees.bill for bills, fees.money for money in and out)
select pg_temp._swap('public.management_overview()', 'from fees.fee_payment p', 'from fees.money p', 3);
select pg_temp._swap('public.management_overview()', 'from fees.fee_invoice i', 'from fees.bill i', 2);
select pg_temp._swap('acad.mgmt_summary(bigint[])', 'from fees.fee_payment p', 'from fees.money p', 1);
select pg_temp._swap('acad.mgmt_summary(bigint[])', 'from fees.fee_invoice i where', 'from fees.bill i where', 1);
select pg_temp._swap('public.he_head_summary()', 'from fees.fee_invoice i where', 'from fees.bill i where', 1);
select pg_temp._swap('public.he_head_summary()', 'from fees.fee_payment where', 'from fees.money where', 1);

-- the finance head's card (colleges and universities): the same figures, from Finance for a cut-over school (defined once, 0251 / 0535)
create or replace function public.he_finance_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_today date := (now() at time zone 'Asia/Kolkata')::date;
        v_fin boolean; v_org uuid;
begin
  if not (app.has_access('finance_head') or coalesce((app.is_office() or app.is_management()), false) or coalesce(app.is_head(), false)) then return null; end if;
  v_fin := fees.school_source(v_school) = 'fin';
  if v_fin then v_org := fees._fin_org(v_school); end if;
  return (
    with pay as (select amount, paid_on, is_refund from fees.money where school_id = v_school and not is_test and paid_on >= date_trunc('month', v_today)::date),
    due as (select amount - paid_amount owed, v_today - due_date late from fees.bill
            where school_id = v_school and status <> 'cancelled' and paid_amount < amount and due_date < v_today)
    select jsonb_build_object(
      'today', (select coalesce(sum(amount), 0) from pay where not is_refund and paid_on = v_today),
      'month', (select coalesce(sum(amount), 0) from pay where not is_refund),
      'refunds_month', (select coalesce(sum(amount), 0) from pay where is_refund),
      'ageing', jsonb_build_object(
        'd30', (select coalesce(sum(owed), 0) from due where late <= 30),
        'd60', (select coalesce(sum(owed), 0) from due where late between 31 and 60),
        'd90', (select coalesce(sum(owed), 0) from due where late between 61 and 90),
        'over90', (select coalesce(sum(owed), 0) from due where late > 90)),
      'overdue_students', (select count(distinct student_id) from fees.bill where school_id = v_school and status <> 'cancelled' and paid_amount < amount and due_date < v_today),
      'concessions', case when v_fin then (select count(*) from fin.payer_concession pc join fin.payer p on p.id = pc.payer_id
                                            where pc.org_id = v_org and p.campus_school_id = v_school and pc.status = 'approved')
                          else (select count(*) from fees.student_concession where school_id = v_school and status = 'active' and academic_year_id = v_year) end,
      'letters_pending', case when v_fin then (select count(*) from fin.fee_letter_request l where l.org_id = v_org and l.campus_school_id = v_school and l.status = 'pending')
                              else (select count(*) from fees.fee_letter_request where school_id = v_school and status = 'pending') end));
end $$;

-- a student who died: a cut-over school's open Finance bills are waived there (cancelled when nothing was paid), as CampusTwin waives its own
select pg_temp._patch('fees.fees_on_student_exit()',
  E'  exception when others then\n    perform set_config(''fees.internal'', '''', true);\n    raise warning ''fees_on_student_exit: %'', sqlerrm;',
  E'    -- 0867 (3.): a cut-over school: Finance waives what is still open on the student''s bills (public.ct_reduce_bill)\n'
  || E'    for r in select d.ct_bill_id, d.net - d.paid bal from new_rows x\n'
  || E'               join fin.payer p on p.campus_student_id = x.student_id and p.campus_school_id = x.school_id\n'
  || E'               join fin.fee_demand d on d.payer_id = p.id and d.org_id = p.org_id and d.status = ''open'' and d.ct_bill_id is not null\n'
  || E'              where x.kind = ''left'' and x.to_status = ''deceased'' and fees.school_source(x.school_id) = ''fin'' and p.org_id = fees._fin_org(x.school_id)\n'
  || E'              order by d.id loop\n'
  || E'      continue when r.bal <= 0;\n'
  || E'      perform public.ct_reduce_bill(r.ct_bill_id, r.bal, ''Student deceased'');\n'
  || E'    end loop;\n'
  || E'  exception when others then\n    perform set_config(''fees.internal'', '''', true);\n    raise warning ''fees_on_student_exit: %'', sqlerrm;');

-- the opening-balance import of a cut-over school (0866) runs inside public.ct_import, which runs as the signed-in office person: the Finance
-- reads and public.ct_raise_bill (system only) are done by this function instead, for the office of that school (same rows, same answer)
create or replace function fees.ct_import_opening_fin(p_rows jsonb, p_commit boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_year bigint := app.current_year_id(); v_res jsonb; q jsonb; ob record;
begin
  if v_school is null or not coalesce(app.is_finance(), false) then raise exception 'Only the office or the finance head can import fees' using errcode = '42501'; end if;
  if fees.school_source(v_school) <> 'fin' then raise exception 'This school keeps its fees in CampusTwin'; end if;
  if v_year is null then raise exception 'Set the current academic year first'; end if;
  with r as (
    select x.line, btrim(coalesce(x.admission_no, '')) adm, public.ct_parse_num(x.amount) amt, x.due_date due_raw,
           coalesce(public.ct_parse_date(x.due_date), app.school_today()) due, left(nullif(btrim(coalesce(x.note, '')), ''), 60) note
      from jsonb_to_recordset(p_rows) x(line int, admission_no text, amount text, due_date text, note text)),
  j as (
    select r.*, s.id sid, en.section_id sec, fd.ct_bill_id did, fd.net old_amt, row_number() over (partition by upper(r.adm) order by r.line) dup
      from r left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)
             left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = v_year
             left join lateral (select d.ct_bill_id, d.net from fin.fee_demand d join fin.payer p on p.id = d.payer_id
                                 where p.org_id = fees._fin_org(v_school) and p.campus_student_id = s.id and d.org_id = p.org_id
                                   and d.source_ref = 'opening:' || p.id and d.status <> 'cancelled' limit 1) fd on true),
  e as (
    select j.*, array_remove(array[
      case when j.adm = '' then 'Admission no is missing' when j.sid is null then 'No student with admission no ' || j.adm end,
      case when j.amt is null or j.amt <= 0 or j.amt > 10000000 then 'Amount should be a number above 0' end,
      case when btrim(coalesce(j.due_raw, '')) <> '' and public.ct_parse_date(j.due_raw) is null then 'Due date "' || j.due_raw || '" is not a date' end,
      case when j.did is not null and j.old_amt <> j.amt then 'This student''s opening balance is already in Eternity Finance; change it there' end,
      case when j.dup > 1 then 'This student appears twice in the file' end], null) errs
      from j)
  select jsonb_agg(jsonb_build_object('line', e.line, 'errors', to_jsonb(e.errs),
           'action', case when cardinality(e.errs) > 0 then 'error' when e.did is null then 'new' else 'same' end) order by e.line),
         coalesce(jsonb_agg(jsonb_build_object('sid', e.sid, 'sec', e.sec, 'amt', e.amt, 'due', e.due, 'note', e.note) order by e.line)
                    filter (where cardinality(e.errs) = 0 and e.did is null), '[]'::jsonb)
    into v_res, q from e;
  if p_commit then
    for ob in select * from jsonb_to_recordset(q) as t(sid bigint, sec bigint, amt numeric, due date, note text) loop
      perform public.ct_raise_bill(ob.sid, 'opening', 'opening', ob.amt, coalesce(ob.note, 'Opening balance'), ob.due, 'opening', ob.sec, v_year, v_school);
    end loop;
  end if;
  return coalesce(v_res, '[]'::jsonb);
end $$;
select pg_temp._patch('public.ct_import(text, jsonb, boolean, text, text)',
  E'  elsif p_kind = ''opening_balances'' and fees.school_source(v_school) = ''fin'' then   -- 0866: a cut-over school: Finance charges, once per student\n',
  E'  elsif p_kind = ''opening_balances'' and fees.school_source(v_school) = ''fin'' then   -- 0866: a cut-over school: Finance charges, once per student\n'
  || E'    v_res := fees.ct_import_opening_fin(p_rows, p_commit);   -- 0867: done as the books'' system (ct_import runs as the office person)\n'
  || E'  elsif false then   -- 0867: the 0866 body below is kept, never run\n');

-- ================================================================ 10. CampusTwin's office redirects: this person's Finance books and fee areas
-- Only when this school's fees are kept in Finance (P6 cut-over) and the signed-in person works in those books: 'fees' (the counter,
-- dues, receipts, day end, raising fees, letters: cashier, accountant or finance head), 'fee_setup' (heads, structures, instalments,
-- concessions, late fees: accountant or finance head), 'gateway' (online payment settings: finance head or the owner). Else null.
create or replace function public.fin_my_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_school bigint := public.current_school_id(); v_org uuid; v_areas text[] := '{}';
begin
  if auth.uid() is null or v_school is null or fees.school_source(v_school) <> 'fin' then return null; end if;
  v_org := fees._fin_org(v_school);
  if v_org is null or not coalesce(fin.has_role(v_org, 'viewer'), false) then return null; end if;
  if fin.has_role(v_org, 'cashier') or fin.has_role(v_org, 'accountant') then v_areas := v_areas || 'fees'::text; end if;
  if fin._fee_setup(v_org) then v_areas := v_areas || 'fee_setup'::text; end if;
  if fin._bank_secret_admin(v_org) or fin.has_role(v_org, 'finance_head') then v_areas := v_areas || 'gateway'::text; end if;
  if cardinality(v_areas) = 0 then return null; end if;
  return jsonb_build_object('org', v_org, 'areas', to_jsonb(v_areas));
end $$;

-- ================================================================ grants
-- the import, the check and the undo run only as postgres (migrate.sh); the helpers are internal
revoke all on function fin.fee_ct_import(bigint, integer), fin.fee_ct_recon(bigint), fin.fee_ct_rollback(bigint, boolean, boolean),
  fin._fee_ct_org(bigint), fin._fee_ct_state(uuid, bigint), fin._fee_ct_tb(uuid), fin._fee_ct_user(bigint), fin._fee_ct_staff(uuid, bigint),
  fin._fee_ct_mode(text), fin._fee_ct_bill_kinds(bigint, bigint[]), fin._fee_ct_reason(text, text), fin._fee_ct_acct(uuid, text, text, text, text, text),
  fin._fee_ct_key_head(uuid, text), fin._fee_ct_key_head_ro(uuid, text), fin._fee_ct_src_lines(bigint, bigint[]), fin._fee_ct_src_units(bigint, bigint[]),
  fees._order_is_ct(text)
  from public, anon, authenticated, service_role;
revoke all on function fin._fee_ct_head_name(text) from public, anon;
grant execute on function fin._fee_ct_head_name(text) to authenticated, service_role;
revoke all on function fees.ct_import_opening_fin(jsonb, boolean) from public, anon;
grant execute on function fees.ct_import_opening_fin(jsonb, boolean) to authenticated;
revoke all on function public.fin_my_access() from public, anon;
grant execute on function public.fin_my_access() to authenticated;
-- unchanged grants of the replaced functions (create or replace keeps them; restated for a fresh database)
revoke all on function public.he_finance_summary() from public, anon;
grant execute on function public.he_finance_summary() to authenticated;

commit;
notify pgrst, 'reload schema';
