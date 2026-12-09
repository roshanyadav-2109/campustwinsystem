-- 0904: product bugs found by the 9 Dec full self-test run on the sandbox (10 Dec 2026). Bodies are live's as of 10 Dec with only
-- the changes named here.
-- 1. fin.cancel_voucher (0643): the "cancel of an earlier month waits for an approver" hold ran BEFORE the function's own
--    refusals, so a year-close voucher, an entry of the fee books, a voucher in closed / locked books or one with matched
--    payments got a pending approval that could never be carried out. The refusals now run first (the matched-payment check
--    before the hold ignores the bill's own tax journals, which are taken back automatically). Found by test-0327 / test-0329.
-- 2. fin.tds_deduct_payment (0333): an advance payment's TDS was recorded with deduction date = the day it was typed instead of
--    the payment date (bills use the bill date), which moved the deposit due date and the late-deposit interest, and refused a
--    challan dated before the typing day. Now the payment date. Found by test-0333.
-- 3. Row rules of the fee-merge / Finance Basic tables (0860-0866) and fin.gateway_profile, fin.basic_org called the Finance
--    helpers row by row; since 0829 every Finance rule works its organisations out once per query (fin._orgs). Same answers.
--    Found by test-0829 (it timed out at 180 s).
-- 4. Management could not read three read-only accreditation reports (0270 course_co_attainment, 0491 obe_course_attainment,
--    0492 obe_course_pairs), against the 0253 rule that read-only reports admit Management. Found by test-management-followups.
-- Idempotent.
begin;

CREATE OR REPLACE FUNCTION fin.cancel_voucher(p_voucher bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v fin.voucher; v_ctx text; v_appr bigint;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot cancel in these books'; end if;
  if v.status = 'draft' then raise exception 'Delete a draft instead of cancelling it'; end if;
  if v.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  -- refusals first: a cancel that can never go through must not wait for an approver
  if v.kind = 'closing' then raise exception 'Reopen the year to undo a year close'; end if;
  if v.kind = 'opening' and fin.role(v.org_id) is distinct from 'admin' then raise exception 'Only finance admins can cancel opening balances'; end if;
  if coalesce(current_setting('fin.fee_cancel', true), '') <> '1'
     and (exists (select 1 from fin.fee_receipt where voucher_id = v.id) or exists (select 1 from fin.fee_demand where voucher_id = v.id)
          or exists (select 1 from fin.fee_adjustment where voucher_id = v.id)) then
    raise exception 'This entry belongs to the fee books; cancel the receipt from Fees (it needs approval) instead';
  end if;
  perform fin._period_check(v.org_id, v.date);
  -- matched payments or notes (other than the bill's own tax journals, which _tax_before_cancel takes back below)
  if exists (select 1 from fin.allocation a join fin.voucher p on p.id = a.voucher_id where a.against_id = v.id and p.status = 'posted'
               and p.id <> all(coalesce((select array_remove(array[t.tds_journal_id, t.rcm_journal_id, t.itc_journal_id], null)
                                           from fin.voucher_tax t where t.voucher_id = v.id), '{}'))) then
    raise exception 'Payments or notes are matched against this; cancel those first';
  end if;
  -- M2: when the owner switched "cancelling a posted voucher" on, a person's own cancel waits for a second person. Cancels made by
  -- other database functions (a fee receipt, a challan, a depreciation run ...) have their own rules and are never held here.
  get diagnostics v_ctx = pg_context;
  if coalesce(current_setting('fin.cancel_ok', true), '') <> '1' and v.date < date_trunc('month', fin.today())::date
     and (select count(*) from regexp_matches(v_ctx, 'PL/pgSQL function (?!inline_code_block)', 'g')) <= 1 then
    v_appr := fin.approval_request(v.org_id, 'voucher_cancel', 'cancel:' || v.id, v.total,
                                   'Cancel ' || coalesce(v.number, '#' || v.id) || ' (' || v.kind || ')', jsonb_build_object('voucher', v.id));
    if v_appr is not null then return 'pending:' || v_appr; end if;
  end if;
  perform fin._tax_before_cancel(v.id);   -- may cancel the bill's own tax journals, which are matched against it
  if exists (select 1 from fin.allocation a join fin.voucher p on p.id = a.voucher_id where a.against_id = v.id and p.status = 'posted') then
    raise exception 'Payments or notes are matched against this; cancel those first';
  end if;
  perform set_config('fin.internal', '1', true);
  insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, is_reversal, narration, cost_centre_id, fund_id, is_closing)
  select org_id, voucher_id, date, account_id, party_id, credit, debit, true, 'Cancelled', cost_centre_id, fund_id, is_closing
  from fin.gl_entry where voucher_id = v.id and not is_reversal;
  update fin.voucher set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now() where id = v.id;
  perform set_config('fin.internal', '', true);
  return null;
end $function$;

CREATE OR REPLACE FUNCTION fin.tds_deduct_payment(p_org uuid, p_party bigint, p_date date, p_code text, p_gross numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s fin.settings; c jsonb; v_id bigint; v_j bigint; v_tds numeric; v_pan text; v_acc bigint;
begin
  if not fin.can_write(p_org) then raise exception 'Not allowed'; end if;
  if p_gross is null or p_gross <= 0 then raise exception 'Enter the amount paid'; end if;
  select * into s from fin.settings where org_id = p_org;
  if not exists (select 1 from fin.party where org_id = p_org and id = p_party) then raise exception 'Choose the person paid'; end if;
  c := fin._tds_calc(p_org, p_party, p_code, p_date, p_gross, null);
  if not (c ->> 'applies')::boolean then raise exception '%', c ->> 'why'; end if;
  v_tds := (c ->> 'tds')::numeric;
  select upper(pan) into v_pan from fin.party_tax where party_id = p_party;
  insert into fin.tds_deduction (org_id, party_id, section_code, credit_date, deduct_date, amount_paid, tax_base, rate, tds_amount, reason, cert_no, pan_used, note, tax_year, quarter)
  values (p_org, p_party, c ->> 'section_code', p_date, p_date, p_gross, (c ->> 'tax_base')::numeric, (c ->> 'rate')::numeric, v_tds, c ->> 'reason', c ->> 'cert', v_pan,
          left(coalesce(p_note, '') || ' ' || (c ->> 'why'), 300), fin.tds_ty(p_date), fin.tds_quarter(p_date)) returning id into v_id;
  if v_tds > 0 then
    v_acc := fin._acct_by_code(p_org, '2120');
    v_j := fin._tax_journal(p_org, p_date, 'TDS deducted on payment', null,
      jsonb_build_array(jsonb_build_object('account', s.payable_account, 'party', p_party, 'dr', v_tds, 'memo', 'TDS ' || (c ->> 'section_code')),
                        jsonb_build_object('account', v_acc, 'cr', v_tds, 'memo', 'TDS payable')));
    update fin.tds_deduction set journal_id = v_j where id = v_id;
  end if;
  return jsonb_build_object('id', v_id, 'tds', v_tds, 'why', c ->> 'why');
end $function$;

alter policy basic_org_read on fin.basic_org using ((org_id = ANY ((SELECT fin._orgs('has_role:viewer'::text))::uuid[])));
alter policy fee_applicant_receipt_read on fin.fee_applicant_receipt using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy fee_ct_head_read on fin.fee_ct_head using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy fee_ct_map_read on fin.fee_ct_map using ((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])));
alter policy fee_job_error_read on fin.fee_job_error using ((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])));
alter policy fee_letter_request_read on fin.fee_letter_request using ((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])));
alter policy fee_ops_head_read on fin.fee_ops_head using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy fee_pay_event_read on fin.fee_pay_event using ((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])));
alter policy fee_pay_order_read on fin.fee_pay_order using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy fee_receipt_counter_read on fin.fee_receipt_counter using ((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])));
alter policy fee_receipt_series_read on fin.fee_receipt_series using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy fee_receipt_series_write on fin.fee_receipt_series using ((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[]))) with check ((org_id = ANY ((SELECT fin._orgs('has_role:finance_head'::text))::uuid[])));
alter policy fee_refund_policy_read on fin.fee_refund_policy using ((org_id = ANY ((SELECT fin._orgs('_fee_all'::text))::uuid[])));
alter policy fee_year_plan_read on fin.fee_year_plan using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy fee_year_plan_instalment_read on fin.fee_year_plan_instalment using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy gateway_profile_read on fin.gateway_profile using (((org_id = ANY ((SELECT fin._orgs('_bank_secret_admin'::text))::uuid[])) OR (org_id = ANY ((SELECT fin._orgs('has_role:accountant'::text))::uuid[]))));
alter policy payer_enrolment_read on fin.payer_enrolment using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));
alter policy payer_extra_read on fin.payer_extra using ((org_id = ANY ((SELECT fin._orgs('_fee_read'::text))::uuid[])));

CREATE OR REPLACE FUNCTION public.course_co_attainment(p_course bigint, p_year bigint DEFAULT NULL::bigint)
 RETURNS TABLE(co_id bigint, code text, statement text, bloom text, tests integer, students integer, reached integer, pct numeric, level smallint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_year bigint := coalesce(p_year, app.current_year_id());
begin
  if not exists (select 1 from acad.course c where c.id = p_course and c.school_id = public.current_school_id()) then raise exception 'Unknown course'; end if;
  if not (app.reads_accreditation() or app.teaches_course_now(p_course) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then raise exception 'Only the IQAC, the head or this course''s teachers can see its outcomes'; end if;
  return query
  select co.id, co.code, co.statement, co.bloom, l.tests, l.students, l.reached, l.pct, l.level
  from acad.course_outcome co join app.co_levels(array[p_course], v_year) l on l.co_id = co.id
  order by co.sort, co.code;
end $function$
;
CREATE OR REPLACE FUNCTION public.obe_course_attainment(p_course bigint, p_year bigint DEFAULT NULL::bigint)
 RETURNS TABLE(co_id bigint, code text, statement text, bloom text, measures integer, students integer, reached integer, pct numeric, direct smallint, indirect numeric, answers integer, final numeric, target numeric, met boolean, open_actions integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_year bigint := coalesce(p_year, app.current_year_id());
begin
  if not exists (select 1 from acad.course c where c.id = p_course and c.school_id = public.current_school_id()) then raise exception 'Unknown course'; end if;
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Outcomes are for colleges and universities'; end if;
  if not (app.reads_accreditation() or app.teaches_course_now(p_course) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false)) then raise exception 'Only the IQAC, the head or this course''s teachers can see its outcomes'; end if;
  return query
  select co.id, co.code, co.statement, co.bloom, f.measures, f.students, f.reached, f.pct, f.direct, f.indirect, f.answers, f.final, f.target,
    case when f.final is null then null else f.final >= f.target end,
    (select count(*)::int from acad.obe_action a where a.co_id = co.id and a.status = 'open')
  from acad.course_outcome co join app.obe_co_full(array[p_course], v_year) f on f.co_id = co.id
  order by co.sort, co.code;
end $function$
;
CREATE OR REPLACE FUNCTION public.obe_course_pairs(p_course bigint)
 RETURNS TABLE(section_id bigint, subject_id bigint, label text, mine boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from acad.course c where c.id = p_course and c.school_id = public.current_school_id()) then raise exception 'Unknown course'; end if;
  if not public.is_higher_ed(public.current_school_id()) then raise exception 'Outcomes are for colleges and universities'; end if;
  if not (app.reads_accreditation() or app.teaches_course_now(p_course) or coalesce(app.is_admin_scope(), false) or coalesce(app.is_management(), false) or coalesce(app.is_exams(), false)) then
    raise exception 'Only the IQAC, the head or this course''s teachers can see this';
  end if;
  return query
  select x.section_id, x.subject_id, x.lbl, bool_or(x.staff_id = app.my_staff_id())
  from (select ta.section_id, ta.subject_id, ta.staff_id, cl.name || '-' || sec.name || ' · ' || sb.name lbl
          from public.teacher_allotment ta join public.subject sb on sb.id = ta.subject_id
          join public.section sec on sec.id = ta.section_id join public.class cl on cl.id = sec.class_id
         where sb.course_id = p_course and ta.academic_year_id = app.current_year_id() and ta.school_id = public.current_school_id()
        union
        select a.section_id, a.subject_id, null::bigint, cl.name || '-' || sec.name || ' · ' || sb.name
          from exam.assessment a join public.subject sb on sb.id = a.subject_id
          join public.section sec on sec.id = a.section_id join public.class cl on cl.id = sec.class_id
         where sb.course_id = p_course and a.academic_year_id = app.current_year_id() and a.school_id = public.current_school_id()) x
  where app.obe_reads_pair(x.section_id, x.subject_id)
  group by x.section_id, x.subject_id, x.lbl
  order by x.lbl;
end $function$
;

commit;
