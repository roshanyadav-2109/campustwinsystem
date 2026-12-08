-- 0866 Fee merge, phase P4 (eternity-plans/fee-merge-plan.md sections 0.3, 2 (bill-id continuity), 4, 5 and 9): every CampusTwin module that
-- RAISES a fee bill, CANCELS one, or READS a bill's state goes through one door, so that a school cut over to Eternity Finance ('fin', P6) bills
-- in Finance and every academic gate reads Finance; a school still on CampusTwin ('ct', every school until its cut-over) behaves exactly as
-- before. The switch is 0865's fees.school_source(school).
--
-- Editions: nothing here adds a feature; each writer keeps its own edition rules (exam, course, transcript, transfer, condonation and
-- semester fees are colleges and universities only, as their modules are; mess, hostel, opening balances, fee letters as before).
--
-- 1. Bills (plan 2, bill-id continuity). A CampusTwin bill id is either a fees.fee_invoice id ('ct') or the ct_bill_id of a Finance demand of a
--    campus payer ('fin', drawn from the same id sequence by 0865's trigger), never both for one school:
--      fees.bill / fees.bill_line   the read side of plan 2e: fees.fee_invoice(+_line) of schools on 'ct' together with the Finance demands
--                                   (and their lines) of schools on 'fin', in CampusTwin's words (id = bill id, title, amount, paid_amount,
--                                   due_date, status due/part/paid/cancelled, source, demand_id). P5/P6 turn fees.fee_invoice into such a view.
--      public.ct_raise_bill(student, kind, head key, amount, label, due, source [, section, year, school])  the one way to raise a one-off bill:
--                                   'ct' inserts the very row the writers inserted before; 'fin' makes a Finance charge (fin._fee_charge) for the
--                                   student's campus payer, under the Finance head mapped for that kind of charge (fin.fee_ct_head; made under
--                                   income with the books on, or plain with Finance Basic, when missing), once per source, and returns its
--                                   ct_bill_id. The demand keeps the CampusTwin academic year, section and kind.
--      public.ct_bill_state(bill)   due / part / paid / cancelled, whichever side holds it.
--      public.ct_cancel_bill(bill, reason), public.ct_cancel_source(school, source, reason), public.ct_reduce_bill(bill, amount, reason):
--                                   Finance's side of CampusTwin's cancellations (an unpaid demand is cancelled; part of a demand is waived).
--                                   CampusTwin bills keep their own statements, unchanged.
--      public.ct_on_bill_paid(bill) what happens when a bill becomes paid (CBCS: a provisional course registration is confirmed). Fired by
--                                   fees.fee_invoice (trg_cbcs_invoice_paid, as before) and, for cut-over schools, by fin.fee_demand.
--    The 8 columns that point at a bill (exam supplementary / exam / revaluation / transcript registrations, campus transfer, semester late
--    fee, course registration, mess bill) lose their foreign key to fees.fee_invoice and get a check that the bill exists on either side; a
--    deleted bill still empties them (their old ON DELETE SET NULL). fees.fee_invoice refuses new rows for a cut-over school (its bills are an
--    archive; P5's import and rollback set fees.archive_write).
-- 2. Writers (text patches, each anchor found exactly once or the migration stops; 'ct' runs the same statement as before):
--      ct_raise_bill: app.cbcs_bill (course fees of register_course / register_course_override / set_course_fee's amounts), relax_apply
--      (condonation fee), request_campus_transfer, request_revaluation (revaluation, retotalling, photocopy), request_transcript,
--      register_for_semester (late registration fee), register_repeat_course, register_for_exam and register_backlogs (supplementary 0155;
--      a branch, CampusTwin keeps its set-based insert), mess_post_bills (Operations' mess bills: a Finance charge once per mess bill, source
--      ops.mess_bill:<id> as 0863), ct_import opening balances (0833: one Finance charge per student, source opening:<payer> as Finance's own
--      opening dues import), fin.scholarship_disburse's campus branch (plan 2g: a cut-over campus's credit waives the Finance demand).
--      Cancellations also in Finance: cbcs_registration_after (drop), cancel_exam_registration, withdraw_supp (part), withdraw_revaluation,
--      withdraw_transcript_request, decide_transcript_request, drop_course, withdraw_course, cancel_repeat_course, decide_transfer_request,
--      revoke_relaxation, mess_bill_cancel.
--      Office runs that are Finance's own after the cut-over (plan 1): raise_instalment and fee_bill_hostel_rent refuse with where to do it;
--      fee_bill_joiner hands over to fin.fee_bill_joiner; apply_late_fees and fees.fees_on_student_exit leave cut-over schools to Finance's
--      nightly fines and payer sync; the office's "Raise fees" (app) says so too. set_transcript_fee / set_photocopy_fee /
--      set_condonation_fee / set_transfer_fee / set_course_fee only keep amounts on CampusTwin (the bills above read them): unchanged.
-- 3. Readers and gates read fees.bill (text swaps, exact counts): overdue_fees (hall tickets 0698, attendance holds 0131; fee_relaxed reads
--    extensions only and is unchanged), app.student_open_dues (graduation clearance 0481), prepare_admit_cards, slot_candidates,
--    prepare_supp_admit_cards, current_holds, transfer_student, decide_revaluation, supply_photocopy, release_unpaid_registrations,
--    my_supp_registrations, my_course_payments, exam_registration_summary, exam_cell_overview, class_summary, he_mentees, mess_bills (Ops
--    page), transport_head_summary and ops_verify_bus_pass (transport fee flags 0257 / 0317 / 0651), ct_api_call (open API /fees), fan_out_one
--    (fee due notice), queue_fee_due_reminders (0094 / 0647), app.year_switch_facts (0802), golive_checklist (0800: fee structures through
--    fees.structure_rows), home_todo_counts (0790: overdue count). Notifications and webhooks: a Finance fee receipt of a cut-over school
--    queues the family's "Payment received" (fee_receipt, payload fin) and the fee.paid webhook once, at commit; CampusTwin's fee_payment
--    triggers are unchanged (a cut-over school takes no new CampusTwin bills; an order made before the switch still completes there, 0865).
--    Console fee zone: fees.console_bills / fees.console_pay_modes (service role). Finance's payment-link page shares the one generated
--    webhook secret: fin.gateway_get returns the gateway id.
-- Left for P5 (they also read CampusTwin payments): management_overview, acad.mgmt_summary, he_head_summary, he_finance_summary; office-only
-- functions in the fees schema (they leave with the office screens).
-- Self-test: scripts/test-0866.sql. Needs 0041-0865. Idempotent. No data is created.
begin;

-- a function edited in several steps is only whole after the last: each step is stored unchecked and all are checked at the end
create temp table _patched (sig regprocedure primary key) on commit drop;
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  perform set_config('check_function_bodies', 'off', true);
  execute replace(d, p_find, p_repl);
  perform set_config('check_function_bodies', 'on', true);
  insert into pg_temp._patched values (p_sig) on conflict do nothing;
end $$;

-- every occurrence of p_find (exactly p_n of them, or none when already swapped)
create function pg_temp._swap(p_sig regprocedure, p_find text, p_repl text, p_n int) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n = 0 and position(p_repl in d) > 0 then return; end if;             -- already swapped
  if n <> p_n then raise exception 'swap of % in % found % times, expected %', p_find, p_sig, n, p_n; end if;
  perform set_config('check_function_bodies', 'off', true);
  execute replace(d, p_find, p_repl);
  perform set_config('check_function_bodies', 'on', true);
  insert into pg_temp._patched values (p_sig) on conflict do nothing;
end $$;

-- ================================================================ 1. columns, indexes, the head map
alter table fin.fee_demand add column if not exists academic_year_id bigint;
alter table fin.fee_demand add column if not exists campus_section_id bigint;
alter table fin.fee_demand add column if not exists ct_kind text;
alter table fin.fee_demand drop constraint if exists fee_demand_ct_kind;
alter table fin.fee_demand add constraint fee_demand_ct_kind check (ct_kind is null or ct_kind ~ '^[a-z_]{2,30}$');
create index if not exists payer_campus_student_any on fin.payer (campus_student_id) where campus_student_id is not null;

-- which Finance fee head each kind of CampusTwin charge is billed under
create table if not exists fin.fee_ct_head (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  head_key   text not null check (head_key ~ '^[a-z_]{2,30}$'),
  head_id    bigint not null,
  updated_at timestamptz not null default now(),
  primary key (org_id, head_key),
  foreign key (org_id, head_id) references fin.fee_head (org_id, id)
);
alter table fin.fee_ct_head enable row level security;
drop policy if exists fee_ct_head_read on fin.fee_ct_head;
create policy fee_ct_head_read on fin.fee_ct_head for select to authenticated using (fin._fee_read(org_id));
revoke all on fin.fee_ct_head from public, anon, authenticated;
grant select on fin.fee_ct_head to authenticated;
grant all on fin.fee_ct_head to service_role;
select fin.audit_attach('fin.fee_ct_head'::regclass);
do $$ begin
  if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard('fin.fee_ct_head'::regclass); end if;
end $$;

-- the head's name for each kind (a head of that name is reused)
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
  end
$$;

-- The head for a kind of CampusTwin charge: the one mapped here (or, for mess, the Operations mess head), else a head of the kind's name,
-- else one made now (books on: under "Academic fees from CampusTwin" 4150 / "Mess income" 4120 / "Fees receivable brought forward" 3300 as
-- 0863's opening dues; Finance Basic keeps no accounts). No role check: callers check.
create or replace function fin._fee_ct_head(p_org uuid, p_key text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; v_name text := fin._fee_ct_head_name(p_key); v_code text; v_acname text; v_root text; v_par bigint; v_acc bigint;
begin
  select m.head_id into v from fin.fee_ct_head m join fin.fee_head h on h.id = m.head_id
   where m.org_id = p_org and m.head_key = p_key and h.active and not h.taxable and h.kind in ('fee', 'charge');
  if v is not null then return v; end if;
  if p_key = 'mess' then
    select o.head_id into v from fin.fee_ops_head o join fin.fee_head h on h.id = o.head_id
     where o.org_id = p_org and o.kind = 'mess' and h.active and not h.taxable and h.kind in ('fee', 'charge');
    if v is not null then return v; end if;
  end if;
  if v_name is null then raise exception 'Unknown kind of CampusTwin charge: %', left(coalesce(p_key, ''), 40); end if;
  select h.id into v from fin.fee_head h where h.org_id = p_org and lower(h.name) = lower(v_name);
  if v is not null then
    if not exists (select 1 from fin.fee_head h where h.id = v and h.active and not h.taxable and h.kind in ('fee', 'charge')) then
      raise exception 'The Finance fee head "%" is switched off, taxed or not a fee or charge head: choose the head for these charges in Finance', v_name;
    end if;
  else
    if fin.books_on(p_org) then
      v_code := case p_key when 'opening' then '3300' when 'mess' then '4120' else '4150' end;
      v_acname := case p_key when 'opening' then 'Fees receivable brought forward' when 'mess' then 'Mess income' else 'Academic fees from CampusTwin' end;
      v_root := case p_key when 'opening' then 'equity' else 'income' end;
      select a.id into v_par from fin.account a where a.org_id = p_org and a.code = case p_key when 'opening' then '3000' else '4000' end;
      insert into fin.account (org_id, code, name, root_type, parent_id) values (p_org, v_code, v_acname, v_root, v_par) on conflict (org_id, code) do nothing;
      select a.id into v_acc from fin.account a where a.org_id = p_org and a.code = v_code and a.root_type = v_root and not a.is_group and a.active;
      if v_acc is null then
        raise exception 'Account % in these books is not an active % ledger: choose the head for "%" in Finance', v_code, v_root, v_name;
      end if;
    end if;
    insert into fin.fee_head (org_id, name, kind, account_id) values (p_org, v_name, 'charge', v_acc) on conflict (org_id, name) do nothing returning id into v;
    if v is null then select h.id into v from fin.fee_head h where h.org_id = p_org and h.name = v_name; end if;
  end if;
  insert into fin.fee_ct_head (org_id, head_key, head_id) values (p_org, p_key, v)
  on conflict (org_id, head_key) do update set head_id = excluded.head_id, updated_at = now();
  return v;
end $$;

-- Finance's fee set-up chooses another head for a kind of CampusTwin charge (null: back to the default).
create or replace function fin.fee_ct_head_set(p_org uuid, p_key text, p_head bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change fee settings'; end if;
  if fin._fee_ct_head_name(p_key) is null then raise exception 'Unknown kind of CampusTwin charge'; end if;
  if p_head is null then delete from fin.fee_ct_head where org_id = p_org and head_key = p_key; return; end if;
  if not exists (select 1 from fin.fee_head h where h.id = p_head and h.org_id = p_org and h.active and not h.taxable and h.kind in ('fee', 'charge')) then
    raise exception 'Choose an untaxed fee or other-charge head';
  end if;
  insert into fin.fee_ct_head (org_id, head_key, head_id) values (p_org, p_key, p_head)
  on conflict (org_id, head_key) do update set head_id = excluded.head_id, updated_at = now();
end $$;

-- ================================================================ 2. the read side: bills of either source
create or replace view fees.bill as
  select i.id, i.school_id, i.student_id, i.section_id, i.academic_year_id, i.title, i.amount, i.paid_amount, i.due_date, i.status,
         'ct'::text as source, null::bigint as demand_id, i.instalment_id
    from fees.fee_invoice i
   where not exists (select 1 from fees.cutover c where c.school_id = i.school_id and c.source = 'fin')
  union all
  select d.ct_bill_id, p.campus_school_id, p.campus_student_id, coalesce(d.campus_section_id, p.campus_section_id),
         coalesce(d.academic_year_id, s.academic_year_id, ps.academic_year_id,
                  (select a.id from public.academic_year a where a.school_id = p.campus_school_id and d.due_date between a.start_date and a.end_date
                    order by a.start_date desc limit 1)),
         d.label, d.net, d.paid, d.due_date,
         case d.status when 'open' then case when d.paid > 0 then 'part' else 'due' end else d.status end,
         'fin'::text, d.id, null::bigint
    from fin.fee_demand d
    join fin.payer p on p.id = d.payer_id
    join fees.cutover c on c.school_id = p.campus_school_id and c.source = 'fin' and c.org_id = d.org_id
    left join fin.fee_structure s on s.id = d.structure_id
    left join fin.fee_demand pd on pd.id = d.parent_id
    left join fin.fee_structure ps on ps.id = pd.structure_id
   where d.ct_bill_id is not null;

-- bill lines in CampusTwin's kinds (charge, concession, late_fee, transport, hostel, other): a Finance line is its head's net amount
create or replace view fees.bill_line as
  select l.invoice_id, l.kind, l.amount, l.waived, l.label
    from fees.fee_invoice_line l
   where not exists (select 1 from fees.fee_invoice i join fees.cutover c on c.school_id = i.school_id and c.source = 'fin' where i.id = l.invoice_id)
  union all
  select d.ct_bill_id,
         case when e.kind is not null then e.kind
              when oh.kind in ('transport', 'hostel') then oh.kind
              when oh.kind = 'mess' then 'other'
              when h.kind = 'fine' then 'late_fee'
              else 'charge' end,
         l.gross - l.concession, l.waived > 0 and l.waived >= l.gross - l.concession, h.name
    from fin.fee_demand_line l
    join fin.fee_demand d on d.id = l.demand_id and d.ct_bill_id is not null
    join fin.payer p on p.id = d.payer_id
    join fees.cutover c on c.school_id = p.campus_school_id and c.source = 'fin' and c.org_id = d.org_id
    join fin.fee_head h on h.id = l.head_id
    left join fin.payer_extra e on e.id = l.extra_id
    left join lateral (select o.kind from fin.fee_ops_head o where o.org_id = l.org_id and o.head_id = l.head_id order by o.kind limit 1) oh on true;

revoke all on fees.bill, fees.bill_line from public, anon, authenticated;
grant select on fees.bill, fees.bill_line to service_role;

create or replace function public.ct_bill_state(p_bill bigint) returns text
language sql stable security definer set search_path = '' as $$
  select b.status from fees.bill b where b.id = p_bill limit 1
$$;

-- what sponsors still owe on a bill / the student's own part of it
create or replace function fees.bill_sponsor(p_source text, p_bill bigint, p_demand bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when p_source = 'fin' then fin.fee_sponsor_pending(p_demand) else fees.sponsor_pending(p_bill) end
$$;
create or replace function fees.bill_part(p_source text, p_bill bigint, p_demand bigint) returns numeric
language sql stable security definer set search_path = '' as $$
  select case when p_source = 'fin' then fin.fee_student_part(p_demand) else fees.student_part(p_bill) end
$$;

-- a school's fee structure rows for a year: CampusTwin's, or the Finance structures of that campus and year
create or replace function fees.structure_rows(p_school bigint, p_year bigint) returns table (class_id bigint, amount numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fees.school_source(p_school) = 'fin' then
    return query select s.campus_class_id, l.amount from fin.fee_structure s join fin.fee_structure_line l on l.structure_id = s.id
                  where s.org_id = fees._fin_org(p_school) and s.campus_school_id = p_school and s.academic_year_id = p_year and s.active and l.amount > 0;
    return;
  end if;
  return query select fs.class_id, fs.amount from fees.fee_structure fs where fs.school_id = p_school and fs.academic_year_id = p_year and fs.amount > 0;
end $$;

-- the office home's overdue count for a cut-over school (the fee office, the head and management, as the principal's card)
create or replace function fees.fin_overdue_count(p_year bigint, p_today date) returns bigint
language sql stable security definer set search_path = '' as $$
  select count(*) from fees.bill b
   where b.school_id = public.current_school_id() and b.source = 'fin' and b.academic_year_id = p_year and b.status in ('due', 'part') and b.due_date < p_today
     and (coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) or coalesce(app.is_finance(), false))
$$;

-- ================================================================ 3. raise, cancel, reduce
-- Finance work done for CampusTwin runs as the system (as the link handlers and the gateway completion do): no signed-in person, fin.system
-- on, the books' write guard passed once. The caller's identity is put back right after (an error undoes it with the transaction).
create or replace function fees._as_system(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb := jsonb_build_object('claims', coalesce(current_setting('request.jwt.claims', true), ''), 'sub', coalesce(current_setting('request.jwt.claim.sub', true), ''),
                                      'wok', coalesce(current_setting('fin.wok', true), ''), 'sys', coalesce(current_setting('fin.system', true), ''));
begin
  perform set_config('request.jwt.claims', '{}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('fin.system', '1', true);
  perform set_config('fin.wok', coalesce(p_org::text, ''), true);
  return v;
end $$;
create or replace function fees._as_before(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('request.jwt.claims', p ->> 'claims', true);
  perform set_config('request.jwt.claim.sub', p ->> 'sub', true);
  perform set_config('fin.system', p ->> 'sys', true);
  perform set_config('fin.wok', p ->> 'wok', true);
end $$;

create or replace function public.ct_raise_bill(p_student bigint, p_kind text, p_head_key text, p_amount numeric, p_label text, p_due date, p_source text,
                                                p_section bigint default null, p_year bigint default null, p_school bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_school bigint := coalesce(p_school, (select s.school_id from public.student s where s.id = p_student));
  v_org uuid; v_payer bigint; v_head bigint; v_dem bigint; v_bill bigint; v_id bigint; v_src text := nullif(btrim(coalesce(p_source, '')), '');
  v_ctx jsonb;
begin
  if p_student is null or v_school is null then raise exception 'That student could not be found'; end if;
  if fees.school_source(v_school) = 'ct' then
    -- the very row CampusTwin's writers inserted
    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)
    values (v_school, p_student, p_section, p_year, p_label, p_amount, p_due, 'due')
    returning id into v_id;
    return v_id;
  end if;
  v_org := fees._fin_org(v_school);
  if v_org is null then raise exception 'This school''s fees are kept in Eternity Finance, but its Finance books could not be found'; end if;
  v_ctx := fees._as_system(v_org);
  v_payer := fees._fin_payer(v_school, p_student);
  if v_payer is null and core.link_on_org(v_org, 'campustwin_finance_payers') then
    perform fin._payer_sync(v_org, v_school, array[p_student]);
    v_payer := fees._fin_payer(v_school, p_student);
  end if;
  if v_payer is null then raise exception 'This student is not a payer in Eternity Finance yet: ask the accounts office to sync the students'; end if;
  if v_src = 'opening' then v_src := 'opening:' || v_payer; end if;   -- once per payer, as Finance's own opening dues import (0863)
  v_head := fin._fee_ct_head(v_org, coalesce(p_head_key, p_kind));
  v_dem := fin._fee_charge(v_org, v_payer, v_head, p_amount, left(coalesce(nullif(btrim(p_label), ''), 'Fee'), 200), p_due, v_src);
  update fin.fee_demand set academic_year_id = coalesce(academic_year_id, p_year), campus_section_id = coalesce(campus_section_id, p_section),
         ct_kind = coalesce(ct_kind, nullif(p_kind, ''))
   where id = v_dem returning ct_bill_id into v_bill;
  perform fees._as_before(v_ctx);
  if v_bill is null then raise exception 'The Finance bill got no CampusTwin bill number'; end if;
  return v_bill;
end $$;

-- Cancel the Finance demand behind a bill when nothing is paid or waived on it (CampusTwin bills keep their own statements). True if cancelled.
create or replace function public.ct_cancel_bill(p_bill bigint, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_dem bigint; d fin.fee_demand; c record;
  v_ctx jsonb;
begin
  if p_bill is null then return false; end if;
  select b.demand_id into v_dem from fees.bill b where b.id = p_bill and b.source = 'fin';
  if v_dem is null then return false; end if;
  select * into d from fin.fee_demand where id = v_dem for update;
  if d.status <> 'open' or d.paid > 0 or d.waived > 0 then return false; end if;
  v_ctx := fees._as_system(d.org_id);
  select * into c from fin._fee_cancel_demands(d.org_id, array[d.id], left(coalesce(nullif(btrim(p_reason), ''), 'Cancelled in CampusTwin'), 200));
  perform fees._as_before(v_ctx);
  return coalesce(c.n_cancelled, 0) > 0;
end $$;

-- The same, found by the source it was raised with (a cut-over school only).
create or replace function public.ct_cancel_source(p_school bigint, p_source text, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  if fees.school_source(p_school) <> 'fin' then return false; end if;
  select d.ct_bill_id into v from fin.fee_demand d
   where d.org_id = fees._fin_org(p_school) and d.source_ref = p_source and d.status <> 'cancelled' order by d.id desc limit 1;
  return public.ct_cancel_bill(v, p_reason);
end $$;

-- Take p_by off a bill (part of it withdrawn): a Finance demand with nothing paid or waived that goes to nothing is cancelled; otherwise the
-- amount is waived off its open lines (books on: Dr fee concessions, Cr the payer's receivable), as a scholarship credit is (0846).
create or replace function public.ct_reduce_bill(p_bill bigint, p_by numeric, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_dem bigint; d fin.fee_demand; pa fin.payer; st fin.settings; fs fin.fee_settings; v_amt numeric; v_v bigint;
  v_reason text := left(coalesce(nullif(btrim(p_reason), ''), 'Reduced in CampusTwin'), 300);
  v_ctx jsonb;
begin
  if p_bill is null or coalesce(p_by, 0) <= 0 then return; end if;
  select b.demand_id into v_dem from fees.bill b where b.id = p_bill and b.source = 'fin';
  if v_dem is null then return; end if;
  select * into d from fin.fee_demand where id = v_dem for update;
  if d.status <> 'open' then return; end if;
  if d.paid = 0 and d.waived = 0 and round(p_by, 2) >= d.net then perform public.ct_cancel_bill(p_bill, v_reason); return; end if;
  v_amt := least(round(p_by, 2), d.net - d.paid);
  if v_amt <= 0 then return; end if;
  v_ctx := fees._as_system(d.org_id);
  pa := fin._fee_lock_payer(d.org_id, d.payer_id);
  with open as (select l.id, l.balance bal, sum(l.balance) over (order by l.id rows unbounded preceding) cum
                  from fin.fee_demand_line l where l.demand_id = d.id and l.balance > 0),
  take as (select id, least(bal, greatest(0, v_amt - (cum - bal))) w from open)
  update fin.fee_demand_line l set waived = l.waived + t.w from take t where l.id = t.id and t.w > 0;
  perform fin._demand_refresh(array[d.id]);
  if fin.books_on(d.org_id) and d.voucher_id is not null then
    select * into st from fin.settings where org_id = d.org_id;
    select * into fs from fin.fee_settings where org_id = d.org_id;
    v_v := fin._fee_journal(d.org_id, fin.today(), left(v_reason || ' ' || pa.name || ' ' || pa.admission_no, 500), jsonb_build_array(
      jsonb_build_object('account_id', fs.concession_account, 'debit', v_amt, 'memo', left(v_reason, 100)),
      jsonb_build_object('account_id', st.receivable_account, 'party_id', pa.party_id, 'credit', v_amt)));
  end if;
  insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, amount, reason, voucher_id)
  values (d.org_id, 'waiver', d.payer_id, d.id, v_amt, v_reason, v_v);
  perform fees._as_before(v_ctx);
end $$;

-- ================================================================ 4. the paid hook
create or replace function public.ct_on_bill_paid(p_bill bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_bill is null then return; end if;
  -- CBCS (0470): a course registration waiting for its fee is confirmed
  for r in update acad.course_registration set pay_state = 'confirmed', confirmed_at = now()
            where invoice_id = p_bill and pay_state = 'provisional' returning id, student_id, school_id loop
    perform public.notify_safe(r.school_id, 'announcement', 'cbcs-paid:' || r.id, null, null, r.student_id, '{}'::jsonb,
      'Course registration confirmed', 'Your fee is paid and your course registration is confirmed.', '/dashboard/courses');
  end loop;
end $$;

-- CampusTwin's own bills (trg_cbcs_invoice_paid on fees.fee_invoice, as before)
create or replace function public.cbcs_invoice_paid() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.ct_on_bill_paid(new.id);
  return null;
end $$;

-- a cut-over school's Finance demand becomes paid
create or replace function fin._ct_bill_paid() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from fin.payer p join fees.cutover c on c.school_id = p.campus_school_id and c.source = 'fin' and c.org_id = new.org_id
              where p.id = new.payer_id) then
    perform public.ct_on_bill_paid(new.ct_bill_id);
  end if;
  return null;
end $$;
drop trigger if exists fee_demand_ct_paid on fin.fee_demand;
create trigger fee_demand_ct_paid after update of status on fin.fee_demand for each row
  when (new.status = 'paid' and old.status is distinct from 'paid' and new.ct_bill_id is not null) execute function fin._ct_bill_paid();

-- ================================================================ 5. receipts of a cut-over school: the family's notice and the fee.paid webhook, once
-- At commit (the receipt's allocations are made after it), only while the receipt still stands. Never fails the receipt.
create or replace function fin._ct_receipt_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r fin.fee_receipt; p fin.payer; v_bill bigint;
begin
  select * into r from fin.fee_receipt where id = new.id;
  if r.id is null or r.status <> 'posted' then return null; end if;
  select * into p from fin.payer where id = r.payer_id;
  if p.campus_school_id is null
     or not exists (select 1 from fees.cutover c where c.school_id = p.campus_school_id and c.source = 'fin' and c.org_id = r.org_id) then
    return null;
  end if;
  begin
    insert into comms.notification_outbox (school_id, event_key, ref_id, payload)
    values (p.campus_school_id, 'fee_receipt', r.id, jsonb_build_object('student_id', p.campus_student_id, 'fin', true));
  exception when others then raise warning 'fee receipt notice failed: %', sqlerrm;
  end;
  begin
    if not exists (select 1 from fin.fee_pay_order o where o.receipt_id = r.id and o.mode = 'test')
       and public._ct_webhook_wanted(p.campus_school_id, 'fee.paid') then
      select d.ct_bill_id into v_bill from fin.fee_receipt_alloc a join fin.fee_demand_line l on l.id = a.line_id join fin.fee_demand d on d.id = l.demand_id
       where a.receipt_id = r.id order by d.due_date, d.id limit 1;
      perform public.ct_webhook_emit(p.campus_school_id, 'fee.paid', jsonb_build_object('payment', jsonb_build_object(
        'id', r.id, 'source', 'finance', 'invoice_id', v_bill, 'student_id', p.campus_student_id,
        'admission_no', (select s.admission_no from public.student s where s.id = p.campus_student_id),
        'amount', r.amount, 'paid_on', r.receipt_date, 'receipt_no', r.number)));
    end if;
  exception when others then raise warning 'webhook queue failed: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists fee_receipt_ct_events on fin.fee_receipt;
create constraint trigger fee_receipt_ct_events after insert on fin.fee_receipt deferrable initially deferred
  for each row execute function fin._ct_receipt_events();

-- ================================================================ 6. columns that point at a bill: either side
create or replace function fees._bill_ref_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v bigint := (to_jsonb(new) ->> tg_argv[0])::bigint;
begin
  if v is not null and not exists (select 1 from fees.fee_invoice i where i.id = v) and not exists (select 1 from fin.fee_demand d where d.ct_bill_id = v) then
    raise exception 'Bill % does not exist', v using errcode = '23503';
  end if;
  return null;
end $$;

-- a bill gone from both sides empties the columns (their old ON DELETE SET NULL)
create or replace function fees._bill_refs_clear(p_ids bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare gone bigint[];
begin
  select coalesce(array_agg(x), '{}') into gone from unnest(p_ids) x
   where x is not null and not exists (select 1 from fees.fee_invoice i where i.id = x) and not exists (select 1 from fin.fee_demand d where d.ct_bill_id = x);
  if cardinality(gone) = 0 then return; end if;
  update exam.supp_registration set invoice_id = null where invoice_id = any (gone);
  update exam.reval_request set invoice_id = null where invoice_id = any (gone);
  update exam.transcript_request set invoice_id = null where invoice_id = any (gone);
  update exam.exam_registration set invoice_id = null where invoice_id = any (gone);
  update public.transfer_request set invoice_id = null where invoice_id = any (gone);
  update acad.semester_registration set fine_invoice_id = null where fine_invoice_id = any (gone);
  update acad.course_registration set invoice_id = null where invoice_id = any (gone);
  update ops.mess_bill set fee_invoice_id = null where fee_invoice_id = any (gone);
end $$;

create or replace function fees._bill_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_schema = 'fin' then
    perform fees._bill_refs_clear((select array_agg(o.ct_bill_id) from old_rows o where o.ct_bill_id is not null));
  else
    perform fees._bill_refs_clear((select array_agg(o.id) from old_rows o));
  end if;
  return null;
end $$;

do $$
declare t record; c record; n int := 0;
begin
  for t in select * from (values ('exam.supp_registration', 'invoice_id'), ('exam.reval_request', 'invoice_id'), ('exam.transcript_request', 'invoice_id'),
                                 ('exam.exam_registration', 'invoice_id'), ('public.transfer_request', 'invoice_id'), ('acad.semester_registration', 'fine_invoice_id'),
                                 ('acad.course_registration', 'invoice_id'), ('ops.mess_bill', 'fee_invoice_id')) v(tbl, col) loop
    if to_regclass(t.tbl) is null then raise exception 'table % not found', t.tbl; end if;
    if not exists (select 1 from pg_attribute a where a.attrelid = t.tbl::regclass and a.attname = t.col and not a.attisdropped) then
      raise exception 'column %.% not found', t.tbl, t.col;
    end if;
    for c in select k.conname from pg_constraint k
              where k.conrelid = t.tbl::regclass and k.contype = 'f' and k.confrelid = 'fees.fee_invoice'::regclass
                and k.conkey = array[(select a.attnum from pg_attribute a where a.attrelid = t.tbl::regclass and a.attname = t.col)] loop
      execute format('alter table %s drop constraint %I', t.tbl, c.conname);
      n := n + 1;
    end loop;
    execute format('drop trigger if exists bill_ref_%s on %s', t.col, t.tbl);
    execute format('create constraint trigger bill_ref_%s after insert or update of %I on %s deferrable initially immediate for each row execute function fees._bill_ref_check(%L)',
                   t.col, t.col, t.tbl, t.col);
  end loop;
  raise notice '0866: % foreign keys to fees.fee_invoice replaced by bill checks', n;
end $$;
drop trigger if exists fee_invoice_bill_deleted on fees.fee_invoice;
create trigger fee_invoice_bill_deleted after delete on fees.fee_invoice referencing old table as old_rows for each statement execute function fees._bill_deleted();
drop trigger if exists fee_demand_bill_deleted on fin.fee_demand;
create trigger fee_demand_bill_deleted after delete on fin.fee_demand referencing old table as old_rows for each statement execute function fees._bill_deleted();

-- a cut-over school's CampusTwin bills are an archive: no new ones (P5's import and rollback set fees.archive_write)
create or replace function fees._invoice_archive_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('fees.archive_write', true), '') <> 'on' and fees.school_source(new.school_id) = 'fin' then
    raise exception 'Fees for this school are kept in Eternity Finance now; its CampusTwin bills are read only' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trg_0_fee_invoice_archive on fees.fee_invoice;
create trigger trg_0_fee_invoice_archive before insert on fees.fee_invoice for each row execute function fees._invoice_archive_guard();

-- ================================================================ 7. writers
-- CBCS course fee (register_course, register_course_override and the course registration trigger reach it)
select pg_temp._patch('app.cbcs_bill(bigint)',
  E'  if r.invoice_id is not null and exists (select 1 from fees.fee_invoice i where i.id = r.invoice_id and i.status <> ''cancelled'') then return; end if;',
  E'  if r.invoice_id is not null and coalesce(public.ct_bill_state(r.invoice_id), ''cancelled'') <> ''cancelled'' then return; end if;   -- 0866: either source');
select pg_temp._patch('app.cbcs_bill(bigint)',
  E'  insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)\n'
  '  values (r.school_id, r.student_id, (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = v_year order by (e.status = ''active'') desc limit 1), v_year, left(''Course registration: '' || c.code || '' '' || c.name, 80), v_fee,\n'
  '          (now() at time zone ''Asia/Kolkata'')::date + sc.cbcs_pay_days, ''due'')\n'
  '  returning id into v_inv;',
  E'  v_inv := public.ct_raise_bill(r.student_id, ''course'', ''course'', v_fee, left(''Course registration: '' || c.code || '' '' || c.name, 80),   -- 0866\n'
  '          (now() at time zone ''Asia/Kolkata'')::date + sc.cbcs_pay_days, ''ct.course_reg:'' || r.id,\n'
  '          (select e.section_id from public.student_enrollment e where e.student_id = r.student_id and e.academic_year_id = v_year order by (e.status = ''active'') desc limit 1), v_year, r.school_id);');

-- condonation fee (attendance relaxation approved)
select pg_temp._patch('public.relax_apply(bigint)',
  E'    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)\n'
  '    select r.school_id, r.student_id, public.section_in_semester(r.student_id, r.semester_id), s.academic_year_id,\n'
  '           left(''Condonation fee: '' || coalesce((select name from public.subject where id = r.subject_id), ''''), 60) || '' #'' || r.id,\n'
  '           (select condonation_fee from public.school where id = r.school_id), (now() at time zone ''Asia/Kolkata'')::date + 7, ''due''\n'
  '    from public.semester s where s.id = r.semester_id;',
  E'    perform public.ct_raise_bill(r.student_id, ''condonation'', ''condonation'', (select condonation_fee from public.school where id = r.school_id),   -- 0866\n'
  '           left(''Condonation fee: '' || coalesce((select name from public.subject where id = r.subject_id), ''''), 60) || '' #'' || r.id,\n'
  '           (now() at time zone ''Asia/Kolkata'')::date + 7, ''ct.condonation:'' || r.id,\n'
  '           public.section_in_semester(r.student_id, r.semester_id), s.academic_year_id, r.school_id)\n'
  '    from public.semester s where s.id = r.semester_id;');
select pg_temp._patch('public.revoke_relaxation(bigint, text)',
  E'  update fees.fee_invoice set status = ''cancelled'' where student_id = r.student_id and title like ''%#'' || r.id and status = ''due'' and coalesce(paid_amount, 0) = 0;',
  E'  update fees.fee_invoice set status = ''cancelled'' where student_id = r.student_id and title like ''%#'' || r.id and status = ''due'' and coalesce(paid_amount, 0) = 0;\n'
  '  perform public.ct_cancel_source(r.school_id, ''ct.condonation:'' || r.id, ''Attendance relaxation withdrawn'');   -- 0866');

-- campus transfer fee
select pg_temp._patch('public.request_campus_transfer(bigint, bigint, text)',
  E'    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)\n'
  '    values (v_school, p_student, public.section_in_semester(p_student, (select id from public.semester where school_id = v_school and is_current)),\n'
  '            (select id from public.academic_year where school_id = v_school and is_current), left(''Campus transfer fee #'' || v_id, 80),\n'
  '            (select transfer_fee from public.school where id = v_school), (now() at time zone ''Asia/Kolkata'')::date + 7, ''due'') returning id into v_inv;',
  E'    v_inv := public.ct_raise_bill(p_student, ''transfer'', ''transfer'', (select transfer_fee from public.school where id = v_school),   -- 0866\n'
  '            left(''Campus transfer fee #'' || v_id, 80), (now() at time zone ''Asia/Kolkata'')::date + 7, ''ct.transfer:'' || v_id,\n'
  '            public.section_in_semester(p_student, (select id from public.semester where school_id = v_school and is_current)),\n'
  '            (select id from public.academic_year where school_id = v_school and is_current), v_school);');
select pg_temp._patch('public.decide_transfer_request(bigint, boolean, bigint, jsonb, text, boolean)',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'';',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'';\n'
  '    perform public.ct_cancel_bill(r.invoice_id, ''Campus transfer declined'');   -- 0866');

-- revaluation, retotalling and photocopy fees
select pg_temp._patch('public.request_revaluation(bigint, text)',
  E'    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)\n'
  '    values (v_school, cr.student_id, public.section_in_semester(cr.student_id, (select id from public.semester where school_id = v_school and is_current)), v_year,\n'
  '            left(initcap(p_kind) || '' fee: '' || (select code from acad.course where id = cr.course_id) || '' #'' || v_id, 80), v_fee, (now() at time zone ''Asia/Kolkata'')::date + 7, ''due'')\n'
  '    returning id into v_inv;',
  E'    v_inv := public.ct_raise_bill(cr.student_id, p_kind, p_kind,   -- 0866\n'
  '            v_fee, left(initcap(p_kind) || '' fee: '' || (select code from acad.course where id = cr.course_id) || '' #'' || v_id, 80), (now() at time zone ''Asia/Kolkata'')::date + 7,\n'
  '            ''ct.reval:'' || v_id, public.section_in_semester(cr.student_id, (select id from public.semester where school_id = v_school and is_current)), v_year, v_school);');
select pg_temp._patch('public.withdraw_revaluation(bigint)',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'' and coalesce(paid_amount, 0) = 0;',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'' and coalesce(paid_amount, 0) = 0;\n'
  '  perform public.ct_cancel_bill(r.invoice_id, ''Request withdrawn'');   -- 0866');

-- transcript fee
select pg_temp._patch('public.request_transcript(bigint, integer, text, boolean, text, text)',
  E'    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)\n'
  '    values (v_school, p_student, public.section_in_semester(p_student, (select id from public.semester where school_id = v_school and is_current)), v_year,\n'
  '            left(''Transcript fee #'' || v_id, 80), v_fee * v_copies, (now() at time zone ''Asia/Kolkata'')::date + 7, ''due'')\n'
  '    returning id into v_inv;',
  E'    v_inv := public.ct_raise_bill(p_student, ''transcript'', ''transcript'', v_fee * v_copies, left(''Transcript fee #'' || v_id, 80),   -- 0866\n'
  '            (now() at time zone ''Asia/Kolkata'')::date + 7, ''ct.transcript:'' || v_id,\n'
  '            public.section_in_semester(p_student, (select id from public.semester where school_id = v_school and is_current)), v_year, v_school);');
select pg_temp._patch('public.withdraw_transcript_request(bigint)',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'';',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'';\n'
  '  perform public.ct_cancel_bill(r.invoice_id, ''Transcript request withdrawn'');   -- 0866');
select pg_temp._patch('public.decide_transcript_request(bigint, boolean, text, text)',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'';',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and status = ''due'';\n'
  '    perform public.ct_cancel_bill(r.invoice_id, ''Transcript request declined'');   -- 0866');
select pg_temp._patch('public.decide_transcript_request(bigint, boolean, text, text)',
  E'    select ''the transcript fee'' x where exists (select 1 from fees.fee_invoice i where i.id = r.invoice_id and i.status in (''due'', ''part''))',
  E'    select ''the transcript fee'' x where exists (select 1 from fees.bill i where i.id = r.invoice_id and i.status in (''due'', ''part''))   -- 0866');
select pg_temp._patch('public.decide_transcript_request(bigint, boolean, text, text)',
  E'    union all select ''overdue fees'' where exists (select 1 from fees.fee_invoice i where i.student_id = r.student_id',
  E'    union all select ''overdue fees'' where exists (select 1 from fees.bill i where i.student_id = r.student_id');

-- late semester registration fee
select pg_temp._patch('public.register_for_semester(bigint, bigint)',
  E'    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)\n'
  '    values (s.school_id, p_student, r.section_id, s.academic_year_id, left(''Late semester registration fee (semester '' || r.semester_no || '')'', 80), s.late_fine, v_today + 7, ''due'')\n'
  '    returning id into v_inv;',
  E'    v_inv := public.ct_raise_bill(p_student, ''semester_late'', ''semester_late'', s.late_fine,   -- 0866\n'
  '            left(''Late semester registration fee (semester '' || r.semester_no || '')'', 80), v_today + 7, ''ct.sem_late:'' || r.id, r.section_id, s.academic_year_id, s.school_id);');

-- re-registration (repeat) fee
select pg_temp._patch('public.register_repeat_course(bigint, bigint, bigint, bigint)',
  E'     and not exists (select 1 from acad.course_registration q join fees.fee_invoice fi on fi.id = q.invoice_id where q.id = v_id and fi.status <> ''cancelled'') then',
  E'     and coalesce(public.ct_bill_state((select q.invoice_id from acad.course_registration q where q.id = v_id)), ''cancelled'') = ''cancelled'' then   -- 0866');
select pg_temp._patch('public.register_repeat_course(bigint, bigint, bigint, bigint)',
  E'    insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, due_date, status)\n'
  '    values (v_school, p_student, public.section_in_semester(p_student, p_semester), s.academic_year_id, left(''Re-registration fee: '' || v_code || '' #'' || v_id, 80), sc.repeat_fee,\n'
  '            coalesce(s.add_drop_until, v_today + 14), ''due'')\n'
  '    returning id into v_inv;',
  E'    v_inv := public.ct_raise_bill(p_student, ''re_registration'', ''re_registration'', sc.repeat_fee, left(''Re-registration fee: '' || v_code || '' #'' || v_id, 80),   -- 0866\n'
  '            coalesce(s.add_drop_until, v_today + 14), ''ct.repeat:'' || v_id, public.section_in_semester(p_student, p_semester), s.academic_year_id, v_school);');
select pg_temp._patch('public.cancel_repeat_course(bigint, bigint, bigint)',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';\n'
  '  perform public.ct_cancel_bill(v_r.invoice_id, ''Re-registration cancelled'');   -- 0866');
select pg_temp._patch('public.drop_course(bigint, bigint, bigint)',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';\n'
  '    perform public.ct_cancel_bill(v_r.invoice_id, ''Course dropped'');   -- 0866');
select pg_temp._patch('public.withdraw_course(bigint, bigint, bigint, text)',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = v_r.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';\n'
  '  perform public.ct_cancel_bill(v_r.invoice_id, ''Course withdrawn'');   -- 0866');
select pg_temp._patch('public.cbcs_registration_after()',
  E'      update fees.fee_invoice set status = ''cancelled'' where id = new.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';',
  E'      update fees.fee_invoice set status = ''cancelled'' where id = new.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';\n'
  '      perform public.ct_cancel_bill(new.invoice_id, ''Course registration dropped'');   -- 0866');

-- exam fee: CampusTwin keeps its set-based insert; a cut-over school gets one Finance charge per registration
select pg_temp._patch('public.register_for_exam(bigint, bigint)',
  E'  if coalesce(s.exam_fee, 0) > 0 and n > 0 then\n    with inv as (',
  E'  if coalesce(s.exam_fee, 0) > 0 and n > 0 and fees.school_source(v_school) = ''fin'' then   -- 0866: a cut-over school bills in Finance\n'
  '    declare xr record;\n'
  '    begin\n'
  '      for xr in select er.id, er.student_id from exam.exam_registration er where er.id = any(v_new)\n'
  '                 and coalesce(public.ct_bill_state(er.invoice_id), ''cancelled'') = ''cancelled'' order by er.id loop\n'
  '        update exam.exam_registration set invoice_id = public.ct_raise_bill(xr.student_id, ''exam'', ''exam'', s.exam_fee,\n'
  '                 left(''Exam fee: '' || s.name || '' #'' || s.id || ''-'' || xr.id, 80), coalesce(s.registration_closes, (now() at time zone ''Asia/Kolkata'')::date + 14),\n'
  '                 ''ct.exam_reg:'' || xr.id, (select e.section_id from app.exam_eligible(p_session) e where e.student_id = xr.student_id limit 1), s.academic_year_id, v_school)\n'
  '         where id = xr.id;\n'
  '      end loop;\n'
  '    end;\n'
  '  elsif coalesce(s.exam_fee, 0) > 0 and n > 0 then\n    with inv as (');
select pg_temp._patch('public.cancel_exam_registration(bigint, bigint)',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = er.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';',
  E'  update fees.fee_invoice set status = ''cancelled'' where id = er.invoice_id and coalesce(paid_amount, 0) = 0 and status = ''due'';\n'
  '  perform public.ct_cancel_bill(er.invoice_id, ''Exam registration cancelled'');   -- 0866');

-- supplementary / improvement exam fee (0155): one bill per student for the new registrations
select pg_temp._patch('public.register_backlogs(bigint, bigint, bigint)',
  E'  if coalesce(s.fee_per_course, 0) > 0 and n > 0 then\n    with per as (',
  E'  if coalesce(s.fee_per_course, 0) > 0 and n > 0 and fees.school_source(v_school) = ''fin'' then   -- 0866: a cut-over school bills in Finance\n'
  '    declare xs record; v_bill bigint;\n'
  '    begin\n'
  '      for xs in select student_id, count(*) c, min(id) first_id from exam.supp_registration where id = any(v_new) group by student_id order by student_id loop\n'
  '        v_bill := public.ct_raise_bill(xs.student_id, ''supplementary'', ''supplementary'', s.fee_per_course * xs.c,\n'
  '                    left(case when s.kind = ''improvement'' then ''Improvement exam fee: '' else ''Supplementary exam fee: '' end || s.name || '' ('' || xs.c || '' course'' || case when xs.c > 1 then ''s'' else '''' end || '') #'' || s.id || ''-'' || xs.first_id, 80),\n'
  '                    coalesce(s.registration_closes, (now() at time zone ''Asia/Kolkata'')::date + 14), ''ct.supp:'' || s.id || ''-'' || xs.first_id,\n'
  '                    public.section_in_semester(xs.student_id, (select id from public.semester where school_id = v_school and is_current)), s.academic_year_id, v_school);\n'
  '        update exam.supp_registration set invoice_id = v_bill where student_id = xs.student_id and id = any(v_new);\n'
  '      end loop;\n'
  '    end;\n'
  '  elsif coalesce(s.fee_per_course, 0) > 0 and n > 0 then\n    with per as (');
select pg_temp._patch('public.withdraw_supp(bigint)',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and amount <= 0 and coalesce(paid_amount, 0) = 0 and status = ''due'';',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = r.invoice_id and amount <= 0 and coalesce(paid_amount, 0) = 0 and status = ''due'';\n'
  '    perform public.ct_reduce_bill(r.invoice_id, v_fee, ''Supplementary registration withdrawn'');   -- 0866');

-- mess bills (Operations): a Finance charge once per mess bill (source as 0863's Operations charges)
select pg_temp._patch('public.mess_post_bills(date, bigint)',
  E'      insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_by)\n'
  '      values (b.school_id, b.student_id, app.student_section(b.student_id, v_year), v_year, v_title, b.amount, 0,\n'
  '              app.opsb_today() + coalesce(s.fee_due_days, 15), ''due'', v_staff)\n'
  '      returning id into v_inv;\n'
  '      insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values (v_inv, null, b.amount, ''other'', v_label, b.school_id);',
  E'      if fees.school_source(b.school_id) = ''fin'' then   -- 0866: a cut-over school: a Finance charge, once per mess bill\n'
  '        v_inv := public.ct_raise_bill(b.student_id, ''mess'', ''mess'', b.amount, v_title, app.opsb_today() + coalesce(s.fee_due_days, 15), ''ops.mess_bill:'' || b.id,\n'
  '                                      app.student_section(b.student_id, v_year), v_year, b.school_id);\n'
  '      else\n'
  '      insert into fees.fee_invoice (school_id, student_id, section_id, academic_year_id, title, amount, paid_amount, due_date, status, created_by)\n'
  '      values (b.school_id, b.student_id, app.student_section(b.student_id, v_year), v_year, v_title, b.amount, 0,\n'
  '              app.opsb_today() + coalesce(s.fee_due_days, 15), ''due'', v_staff)\n'
  '      returning id into v_inv;\n'
  '      insert into fees.fee_invoice_line (invoice_id, fee_head_id, amount, kind, label, school_id) values (v_inv, null, b.amount, ''other'', v_label, b.school_id);\n'
  '      end if;');
select pg_temp._patch('public.mess_bill_cancel(bigint, text)',
  E'    select paid_amount into v_paid from fees.fee_invoice where id = b.fee_invoice_id for update;',
  E'    select paid_amount into v_paid from fees.fee_invoice where id = b.fee_invoice_id for update;\n'
  '    if v_paid is null then v_paid := (select x.paid_amount from fees.bill x where x.id = b.fee_invoice_id); end if;   -- 0866: a Finance bill');
select pg_temp._patch('public.mess_bill_cancel(bigint, text)',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = b.fee_invoice_id and status <> ''cancelled'';',
  E'    update fees.fee_invoice set status = ''cancelled'' where id = b.fee_invoice_id and status <> ''cancelled'';\n'
  '    perform public.ct_cancel_bill(b.fee_invoice_id, left(''Mess bill cancelled: '' || trim(p_reason), 200));   -- 0866');

-- office runs that Finance does for a cut-over school
select pg_temp._patch('public.raise_instalment(bigint, bigint, bigint)',
  E'    raise exception ''Only the school office can raise fees'';\n  end if;\n',
  E'    raise exception ''Only the school office can raise fees'';\n  end if;\n'
  '  if fees.school_source(v_school) = ''fin'' then raise exception ''Fees for this school are raised in Eternity Finance (Fees, Demand runs)''; end if;   -- 0866\n');
select pg_temp._patch('public.fee_bill_hostel_rent(date, date)',
  E'  if not coalesce(app.is_finance(), false) then raise exception ''Only the office can raise fees''; end if;\n',
  E'  if not coalesce(app.is_finance(), false) then raise exception ''Only the office can raise fees''; end if;\n'
  '  if fees.school_source(v_school) = ''fin'' then raise exception ''Hostel rent for this school is billed in Eternity Finance, from the hostel places set in Operations''; end if;   -- 0866\n');
select pg_temp._patch('public.fee_bill_joiner(bigint, date, text, integer)',
  E'  if not coalesce(app.is_finance(), false) then raise exception ''Only the office can raise fees''; end if;\n',
  E'  if not coalesce(app.is_finance(), false) then raise exception ''Only the office can raise fees''; end if;\n'
  '  if fees.school_source(v_school) = ''fin'' then   -- 0866: Finance bills a cut-over school''s joiner\n'
  '    if fees._fin_payer(v_school, p_student) is null then raise exception ''This student is not a payer in Eternity Finance yet: sync the students in Finance''; end if;\n'
  '    return fin.fee_bill_joiner(fees._fin_org(v_school), fees._fin_payer(v_school, p_student), p_join, p_mode, p_grace);\n'
  '  end if;\n');
select pg_temp._patch('public.apply_late_fees(bigint)',
  E'  for ru in select * from fees.fee_late_rule r where r.enabled and (p_school is null or r.school_id = p_school) loop',
  E'  for ru in select * from fees.fee_late_rule r where r.enabled and (p_school is null or r.school_id = p_school) and fees.school_source(r.school_id) = ''ct'' loop   -- 0866: Finance fines a cut-over school');
select pg_temp._patch('fees.fees_on_student_exit()',
  E'     where x.kind in (''left'', ''graduated'') and i.student_id = x.student_id and i.school_id = x.school_id\n',
  E'     where x.kind in (''left'', ''graduated'') and i.student_id = x.student_id and i.school_id = x.school_id and fees.school_source(x.school_id) = ''ct''   -- 0866: Finance''s payer sync\n');
select pg_temp._patch('fees.fees_on_student_exit()',
  E'       where x.kind = ''left'' and x.to_status = ''deceased'' and i.status in (''due'', ''part'')\n',
  E'       where x.kind = ''left'' and x.to_status = ''deceased'' and i.status in (''due'', ''part'') and fees.school_source(x.school_id) = ''ct''\n');

-- opening balances import (0833): a cut-over school's opening balance is one Finance charge per student
select pg_temp._patch('public.ct_import(text, jsonb, boolean, text, text)',
  E'  elsif p_kind = ''opening_balances'' then\n    perform set_config(''fees.internal'', ''1'', true);',
  E'  elsif p_kind = ''opening_balances'' and fees.school_source(v_school) = ''fin'' then   -- 0866: a cut-over school: Finance charges, once per student\n'
  '    declare q jsonb; ob record;\n'
  '    begin\n'
  '      with r as (\n'
  '        select x.line, btrim(coalesce(x.admission_no, '''')) adm, public.ct_parse_num(x.amount) amt, x.due_date due_raw,\n'
  '               coalesce(public.ct_parse_date(x.due_date), app.school_today()) due, left(nullif(btrim(coalesce(x.note, '''')), ''''), 60) note\n'
  '          from jsonb_to_recordset(p_rows) x(line int, admission_no text, amount text, due_date text, note text)),\n'
  '      j as (\n'
  '        select r.*, s.id sid, en.section_id sec, fd.ct_bill_id did, fd.net old_amt, row_number() over (partition by upper(r.adm) order by r.line) dup\n'
  '          from r left join public.student s on s.school_id = v_school and upper(s.admission_no) = upper(r.adm)\n'
  '                 left join public.student_enrollment en on en.student_id = s.id and en.academic_year_id = v_year\n'
  '                 left join lateral (select d.ct_bill_id, d.net from fin.fee_demand d join fin.payer p on p.id = d.payer_id\n'
  '                                     where p.org_id = fees._fin_org(v_school) and p.campus_student_id = s.id and d.org_id = p.org_id\n'
  '                                       and d.source_ref = ''opening:'' || p.id and d.status <> ''cancelled'' limit 1) fd on true),\n'
  '      e as (\n'
  '        select j.*, array_remove(array[\n'
  '          case when j.adm = '''' then ''Admission no is missing'' when j.sid is null then ''No student with admission no '' || j.adm end,\n'
  '          case when j.amt is null or j.amt <= 0 or j.amt > 10000000 then ''Amount should be a number above 0'' end,\n'
  '          case when btrim(coalesce(j.due_raw, '''')) <> '''' and public.ct_parse_date(j.due_raw) is null then ''Due date "'' || j.due_raw || ''" is not a date'' end,\n'
  '          case when j.did is not null and j.old_amt <> j.amt then ''This student''''s opening balance is already in Eternity Finance; change it there'' end,\n'
  '          case when j.dup > 1 then ''This student appears twice in the file'' end], null) errs\n'
  '          from j)\n'
  '      select jsonb_agg(jsonb_build_object(''line'', e.line, ''errors'', to_jsonb(e.errs),\n'
  '               ''action'', case when cardinality(e.errs) > 0 then ''error'' when e.did is null then ''new'' else ''same'' end) order by e.line),\n'
  '             coalesce(jsonb_agg(jsonb_build_object(''sid'', e.sid, ''sec'', e.sec, ''amt'', e.amt, ''due'', e.due, ''note'', e.note) order by e.line)\n'
  '                        filter (where cardinality(e.errs) = 0 and e.did is null), ''[]''::jsonb)\n'
  '        into v_res, q from e;\n'
  '      if p_commit then\n'
  '        for ob in select * from jsonb_to_recordset(q) as t(sid bigint, sec bigint, amt numeric, due date, note text) loop\n'
  '          perform public.ct_raise_bill(ob.sid, ''opening'', ''opening'', ob.amt, coalesce(ob.note, ''Opening balance''), ob.due, ''opening'', ob.sec, v_year, v_school);\n'
  '        end loop;\n'
  '      end if;\n'
  '    end;\n'
  '  elsif p_kind = ''opening_balances'' then\n    perform set_config(''fees.internal'', ''1'', true);');

-- scholarships (plan 2g): a cut-over campus's fee credit waives the Finance demand behind the CampusTwin bill
select pg_temp._patch('fin.scholarship_disburse(uuid, bigint, text, numeric, bigint, bigint, text, date, text)',
  E'  if p_mode = ''fee_credit'' then\n    if a.payer_id is not null then',
  E'  if p_mode = ''fee_credit'' then\n'
  '    if a.payer_id is null and fees.school_source(a.campus_school_id) = ''fin'' then   -- 0866: a cut-over campus bills in Finance (bill id = ct_bill_id)\n'
  '      if fees._fin_org(a.campus_school_id) is distinct from p_org then raise exception ''This student''''s fees are kept in other Finance books''; end if;\n'
  '      a.payer_id := fees._fin_payer(a.campus_school_id, a.campus_student_id);\n'
  '      if a.payer_id is null then raise exception ''This student is not a payer in Finance yet: sync the students first''; end if;\n'
  '      p_bill := fees._fin_demand(p_org, p_bill);\n'
  '    end if;\n'
  '    if a.payer_id is not null then');

-- ================================================================ 8. readers and gates read either source
-- the dues behind hall tickets and attendance holds (0131 / 0698), sponsor money still expected left out (0647 / 0863)
create or replace function public.overdue_fees(p_student bigint, p_before date) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(greatest(i.amount - coalesce(i.paid_amount, 0) - fees.bill_sponsor(i.source, i.id, i.demand_id), 0)), 0) from fees.bill i
  where i.student_id = p_student and i.status in ('due', 'part') and i.due_date < p_before;
$$;

select pg_temp._swap('app.student_open_dues(bigint[])', 'fees.fee_invoice ', 'fees.bill ', 2);
select pg_temp._swap('public.prepare_admit_cards(bigint, bigint, bigint)', 'fees.fee_invoice ', 'fees.bill ', 3);
select pg_temp._swap('public.slot_candidates(bigint, date, time without time zone)', 'fees.fee_invoice ', 'fees.bill ', 3);
select pg_temp._swap('public.prepare_supp_admit_cards(bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.current_holds(bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.transfer_student(bigint, text, bigint, bigint, text, boolean, jsonb)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.decide_revaluation(bigint, numeric, text)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.supply_photocopy(bigint, text)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.release_unpaid_registrations(bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.my_supp_registrations(bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.my_course_payments(bigint, bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.exam_registration_summary(bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.exam_cell_overview()', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.class_summary(bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.he_mentees()', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.mess_bills(bigint, date)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.transport_head_summary()', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.transport_head_summary()', 'fees.fee_invoice_line ', 'fees.bill_line ', 1);
select pg_temp._swap('public.ops_verify_bus_pass(text, bigint)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('public.ops_verify_bus_pass(text, bigint)', 'fees.fee_invoice_line ', 'fees.bill_line ', 1);
select pg_temp._swap('public.ct_api_call(text, text, text, text[], jsonb)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._swap('app.year_switch_facts(bigint, bigint, bigint)', 'fees.fee_invoice ', 'fees.bill ', 2);
select pg_temp._patch('app.year_switch_facts(bigint, bigint, bigint)',
  E'(select count(*) from fees.fee_structure f where f.school_id = p_school and f.academic_year_id = p_to and f.amount > 0)',
  E'(select count(*) from fees.structure_rows(p_school, p_to) f)');
select pg_temp._patch('app.year_switch_facts(bigint, bigint, bigint)',
  E'(select count(*) from fees.fee_structure f where f.school_id = p_school and f.academic_year_id = p_from and f.amount > 0)',
  E'(select count(*) from fees.structure_rows(p_school, p_from) f)');
select pg_temp._patch('public.golive_checklist()',
  E'from fees.fee_structure fs where fs.school_id = v_school and fs.academic_year_id = v_year and fs.amount > 0)',
  E'from fees.structure_rows(v_school, v_year) fs)');
select pg_temp._patch('public.home_todo_counts(bigint, date, boolean, boolean, boolean, boolean, boolean)',
  E'    ''overdue'', case when p_overdue then (select count(*) from fees.fee_invoice i\n'
  '      where i.academic_year_id = p_year and i.status in (''due'', ''part'') and i.due_date < p_today) end,',
  E'    ''overdue'', case when p_overdue then case when fees.school_source(public.current_school_id()) = ''fin'' then fees.fin_overdue_count(p_year, p_today)   -- 0866\n'
  '      else (select count(*) from fees.fee_invoice i\n'
  '      where i.academic_year_id = p_year and i.status in (''due'', ''part'') and i.due_date < p_today) end end,');

-- notifications: the fee due notice reads either source; a Finance receipt (payload fin) is read from Finance
select pg_temp._swap('public.fan_out_one(comms.notification_outbox)', 'fees.fee_invoice ', 'fees.bill ', 1);
select pg_temp._patch('public.fan_out_one(comms.notification_outbox)',
  E'    select p.id, p.amount, p.receipt_no, p.paid_on, st.id sid, st.full_name into x\n'
  '      from fees.fee_payment p join public.student st on st.id = p.student_id where p.id = o.ref_id;',
  E'    if coalesce((o.payload ->> ''fin'')::boolean, false) then   -- 0866: a Finance fee receipt of a cut-over school\n'
  '      select fr.id, fr.amount, fr.number as receipt_no, fr.receipt_date as paid_on, st.id sid, st.full_name into x\n'
  '        from fin.fee_receipt fr join fin.payer fp on fp.id = fr.payer_id join public.student st on st.id = fp.campus_student_id\n'
  '       where fr.id = o.ref_id and fr.status = ''posted'';\n'
  '    else\n'
  '    select p.id, p.amount, p.receipt_no, p.paid_on, st.id sid, st.full_name into x\n'
  '      from fees.fee_payment p join public.student st on st.id = p.student_id where p.id = o.ref_id;\n'
  '    end if;');
select pg_temp._patch('public.fan_out_one(comms.notification_outbox)',
  E'''fee_receipt:'' || x.id,',
  E'''fee_receipt:'' || case when coalesce((o.payload ->> ''fin'')::boolean, false) then ''f'' else '''' end || x.id,');

-- daily fee reminders (0647), over either source
create or replace function public.queue_fee_due_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v_n int := 0; v_s int := 0; r record;
begin
  -- guardians (one notice per guardian a day, built by the notification fan-out)
  with due as (
    select i.school_id, gs.guardian_id
      from fees.bill i
      join public.guardian_student gs on gs.student_id = i.student_id and gs.school_id = i.school_id
      join public.student st on st.id = i.student_id and app.student_on_roll(st.status)
     where i.status in ('due', 'part') and fees.bill_part(i.source, i.id, i.demand_id) > 0
       and ((i.due_date - v_today) in (3, 0) or ((v_today - i.due_date) in (3, 7)) or ((v_today - i.due_date) between 14 and 56 and (v_today - i.due_date) % 7 = 0))
     group by i.school_id, gs.guardian_id),
  q as (
    insert into comms.notification_outbox (school_id, event_key, ref_id, payload)
    select d.school_id, 'fee_due', d.guardian_id, jsonb_build_object('date', v_today)
      from due d
     where not exists (select 1 from comms.notification_outbox o where o.event_key = 'fee_due' and o.ref_id = d.guardian_id
                         and o.school_id = d.school_id and o.payload ->> 'date' = v_today::text)
    returning 1)
  select count(*)::int into v_n from q;
  -- the student: when no guardian is on record, and always in colleges and universities
  for r in
    select i.school_id, i.student_id, sc.name school_name,
           sum(fees.bill_part(i.source, i.id, i.demand_id)) total,
           string_agg(i.title || ': Rs ' || to_char(fees.bill_part(i.source, i.id, i.demand_id), 'FM99,99,99,990.00')
                      || case when i.due_date < v_today then ' (overdue since ' || to_char(i.due_date, 'DD/MM') || ')' else ' (due ' || to_char(i.due_date, 'DD/MM') || ')' end,
                      '; ' order by i.due_date) details
      from fees.bill i
      join public.student st on st.id = i.student_id and app.student_on_roll(st.status)
      join public.school sc on sc.id = i.school_id
     where i.status in ('due', 'part') and fees.bill_part(i.source, i.id, i.demand_id) > 0 and i.due_date <= v_today + 3
       and (public.is_higher_ed(i.school_id) or not exists (select 1 from public.guardian_student gs where gs.student_id = i.student_id and gs.school_id = i.school_id))
       and exists (select 1 from fees.bill k where k.student_id = i.student_id and k.status in ('due', 'part')
                    and ((k.due_date - v_today) in (3, 0) or ((v_today - k.due_date) in (3, 7)) or ((v_today - k.due_date) between 14 and 56 and (v_today - k.due_date) % 7 = 0)))
     group by i.school_id, i.student_id, sc.name
  loop
    if public.notify_safe(r.school_id, 'fee_due', 'fee_due_s:' || r.student_id || ':' || v_today, null, null, r.student_id,
         jsonb_build_object('school', r.school_name, 'amount', to_char(r.total, 'FM99,99,99,990.00'), 'details', r.details, 'date', to_char(v_today, 'DD/MM/YYYY')),
         'Fees due: Rs {amount}', '{school}: fees due Rs {amount}. {details}. Please pay at the office or online.', '/dashboard/fees') is not null then
      v_s := v_s + 1;
    end if;
  end loop;
  return v_n + v_s;
end $$;

-- ================================================================ 9. the console's fee zone (service role) and Finance's payment-link page
create or replace function fees.console_bills(p_school bigint, p_year bigint)
returns table (id bigint, student_id bigint, section_id bigint, title text, amount numeric, paid_amount numeric, due_date date)
language sql stable security definer set search_path = '' as $$
  select b.id, b.student_id, b.section_id, b.title, b.amount, coalesce(b.paid_amount, 0), b.due_date from fees.bill b
   where b.school_id = p_school and b.academic_year_id = p_year and b.status <> 'cancelled' order by b.id
$$;
create or replace function fees.console_pay_modes(p_school bigint) returns table (mode text, amount numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if fees.school_source(p_school) = 'fin' then
    return query select fees._fin_mode(r.mode), sum(r.amount) from fin.fee_receipt r join fin.payer p on p.id = r.payer_id
                  where r.org_id = fees._fin_org(p_school) and p.campus_school_id = p_school and r.status = 'posted' group by 1;
    return;
  end if;
  return query select p.mode, sum(p.amount) from fees.fee_payment p where p.school_id = p_school and not p.is_refund group by p.mode;
end $$;

-- the payment-link page shows the generated webhook secret of the same Razorpay gateway: it needs the gateway's id (0864 body, plus id)
create or replace function fin.gateway_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s fin.gateway_setting;
begin
  if auth.uid() is null or not (fin._bank_secret_admin(p_org) or fin.has_role(p_org, 'accountant')) then raise exception 'Not allowed'; end if;
  select * into s from fin._gw_link(p_org);
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'id', s.id, 'mode', s.mode, 'key_id', s.key_id, 'hints', s.hints, 'enabled', s.enabled,
    'receipt_account', s.receipt_account, 'tested_at', s.tested_at, 'tested_ok', s.tested_ok);
end $$;

-- ================================================================ grants
revoke all on function public.ct_raise_bill(bigint, text, text, numeric, text, date, text, bigint, bigint, bigint), public.ct_bill_state(bigint),
  public.ct_cancel_bill(bigint, text), public.ct_cancel_source(bigint, text, text), public.ct_reduce_bill(bigint, numeric, text), public.ct_on_bill_paid(bigint)
  from public, anon, authenticated;
grant execute on function public.ct_raise_bill(bigint, text, text, numeric, text, date, text, bigint, bigint, bigint), public.ct_bill_state(bigint),
  public.ct_cancel_bill(bigint, text), public.ct_cancel_source(bigint, text, text), public.ct_reduce_bill(bigint, numeric, text), public.ct_on_bill_paid(bigint)
  to service_role;
revoke all on function fees._as_system(uuid), fees._as_before(jsonb) from public, anon, authenticated, service_role;
revoke all on function fin._fee_ct_head(uuid, text), fin._ct_bill_paid(), fin._ct_receipt_events(), fees._bill_ref_check(), fees._bill_refs_clear(bigint[]),
  fees._bill_deleted(), fees._invoice_archive_guard(), fees.bill_sponsor(text, bigint, bigint), fees.bill_part(text, bigint, bigint), fees.structure_rows(bigint, bigint)
  from public, anon, authenticated, service_role;
revoke all on function fin._fee_ct_head_name(text) from public, anon;
grant execute on function fin._fee_ct_head_name(text) to authenticated, service_role;
revoke all on function fin.fee_ct_head_set(uuid, text, bigint) from public, anon;
grant execute on function fin.fee_ct_head_set(uuid, text, bigint) to authenticated;
-- public.home_todo_counts is security invoker: its caller runs the count (which checks the role itself)
revoke all on function fees.fin_overdue_count(bigint, date) from public, anon;
grant execute on function fees.fin_overdue_count(bigint, date) to authenticated, service_role;
revoke all on function fees.console_bills(bigint, bigint), fees.console_pay_modes(bigint) from public, anon, authenticated;
grant execute on function fees.console_bills(bigint, bigint), fees.console_pay_modes(bigint) to service_role;
-- unchanged grants of the replaced functions (create or replace keeps them; restated for a fresh database)
revoke all on function public.overdue_fees(bigint, date) from public, anon, authenticated;
revoke all on function public.queue_fee_due_reminders() from public, anon, authenticated;

-- every edited function, checked whole (a body that does not parse stops the migration here)
do $chk$
declare r record;
begin
  perform set_config('check_function_bodies', 'on', true);
  for r in select sig from pg_temp._patched loop execute pg_get_functiondef(r.sig); end loop;
end $chk$;

commit;
notify pgrst, 'reload schema';
