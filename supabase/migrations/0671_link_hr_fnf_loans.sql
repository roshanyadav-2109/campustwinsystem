-- 0671 Links (hr_finance_payroll): full and final settlements and staff loans reach Finance.
--   * Full and final settlement marked paid in HR (hr.full_final status 'paid'): one journal. Each earning line goes to its
--     salary component's expense ledger and each deduction line to its payable ledger (the payroll posting map, so TDS, PF,
--     loan recovery land where payroll puts them); the net is paid from the salary bank. Nothing when the net is not positive.
--   * Staff loan or advance disbursed (hr.loan becomes 'active'): Dr the ledger payroll recovers loans into (payable:LOAN_EMI /
--     payable:ADVANCE, default 1150 Advances and deposits), Cr salary bank. Monthly recovery already flows with payroll.
--   * Loan foreclosed (paid off early): the foreclosure amount received: Dr salary bank, Cr that same loan ledger.
--   Events: hr.fnf_paid, hr.loan_disbursed, hr.loan_foreclosed (idempotent per settlement / loan).

begin;

create or replace function hr.link_fnf_info(p_ff bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('ff_id', f.id, 'org_id', f.org_id, 'status', f.status, 'paid_on', (coalesce(f.paid_at, now()) at time zone 'Asia/Kolkata')::date,
           'payment_ref', f.payment_ref, 'employee', coalesce(e.full_name, 'Employee ' || f.employee_id) || coalesce(' (' || e.code || ')', ''),
           'lines', coalesce((select jsonb_agg(jsonb_build_object('kind', l.kind, 'code', coalesce(nullif(btrim(l.code), ''), 'OTHER'), 'label', l.label, 'amount', l.amount))
                                from hr.full_final_line l where l.ff_id = f.id and l.amount <> 0), '[]'::jsonb))
  from hr.full_final f left join hr.employee e on e.id = f.employee_id
  where f.id = p_ff
$$;

create or replace function hr.link_loan_info(p_loan bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('loan_id', l.id, 'org_id', l.org_id, 'kind', l.kind, 'status', l.status, 'principal', l.principal,
           'disbursed_on', l.disbursed_on, 'foreclosed_on', l.foreclosed_on, 'foreclosure_amount', l.foreclosure_amount, 'foreclosure_ref', l.foreclosure_ref,
           'employee', coalesce(e.full_name, 'Employee ' || l.employee_id) || coalesce(' (' || e.code || ')', ''))
  from hr.loan l left join hr.employee e on e.id = l.employee_id
  where l.id = p_loan
$$;

create or replace function hr.link_fin_fnf_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and core.link_on_org(new.org_id, 'hr_finance_payroll') then
    perform core.emit_link_event(new.org_id, 'hr', 'hr.fnf_paid', jsonb_build_object('ff_id', new.id), 'hr.fnf_paid:' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'hr.link_fin_fnf_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_fin on hr.full_final;
create trigger zz_link_fin after update of status on hr.full_final for each row execute function hr.link_fin_fnf_trg();

create or replace function hr.link_fin_loan_trg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not core.link_on_org(new.org_id, 'hr_finance_payroll') then return null; end if;
  if new.status = 'active' and old.status = 'requested' then
    perform core.emit_link_event(new.org_id, 'hr', 'hr.loan_disbursed', jsonb_build_object('loan_id', new.id), 'hr.loan_disbursed:' || new.id);
  elsif new.status = 'foreclosed' and old.status is distinct from 'foreclosed' then
    perform core.emit_link_event(new.org_id, 'hr', 'hr.loan_foreclosed', jsonb_build_object('loan_id', new.id), 'hr.loan_foreclosed:' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'hr.link_fin_loan_trg: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_link_fin on hr.loan;
create trigger zz_link_fin after update of status on hr.loan for each row execute function hr.link_fin_loan_trg();

create or replace function fin.link_fnf_paid(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f jsonb; v_hr uuid; v_org uuid; v_lines jsonb; v_earn numeric; v_ded numeric; v_net numeric;
begin
  f := hr.link_fnf_info((p_event.payload ->> 'ff_id')::bigint);
  if f is null then return jsonb_build_object('skipped', 'settlement not found'); end if;
  v_hr := (f ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Settlement is not in this institution'; end if;
  if f ->> 'status' <> 'paid' then return jsonb_build_object('skipped', 'settlement is ' || (f ->> 'status')); end if;
  select coalesce(sum((x ->> 'amount')::numeric) filter (where x ->> 'kind' = 'earning'), 0), coalesce(sum((x ->> 'amount')::numeric) filter (where x ->> 'kind' = 'deduction'), 0)
    into v_earn, v_ded from jsonb_array_elements(f -> 'lines') x;
  v_net := round(v_earn - v_ded, 2);
  if v_net <= 0 then return jsonb_build_object('skipped', 'nothing paid out (the settlement nets to ' || v_net || ')'); end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  select jsonb_agg(l order by o) into v_lines from (
    select 1 o, jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'expense:comp:' || (x ->> 'code'), x ->> 'label'), 'debit', round(sum((x ->> 'amount')::numeric), 2),
                                   'memo', left(min(x ->> 'label'), 200)) l
      from jsonb_array_elements(f -> 'lines') x where x ->> 'kind' = 'earning' group by x ->> 'code', x ->> 'label'
    union all
    select 2, jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'payable:' || (x ->> 'code'), x ->> 'label'), 'credit', round(sum((x ->> 'amount')::numeric), 2),
                                 'memo', left(min(x ->> 'label'), 200))
      from jsonb_array_elements(f -> 'lines') x where x ->> 'kind' = 'deduction' group by x ->> 'code', x ->> 'label'
    union all
    select 3, jsonb_build_object('account_id', fin._link_payroll_acct(v_org, 'bank', 'Salary bank'), 'credit', v_net, 'memo', 'Full and final settlement paid')) z;
  return fin.link_post(p_event, v_org, 'hr_finance_payroll', 'full_final', f ->> 'ff_id', 'paid', 'paid', v_net,
    jsonb_build_object('kind', 'journal', 'date', f ->> 'paid_on', 'reference', left('HR-FNF-' || (f ->> 'ff_id') || coalesce(' ' || (f ->> 'payment_ref'), ''), 80),
      'narration', left('Full and final settlement paid to ' || (f ->> 'employee'), 500), 'lines', v_lines));
end $$;

create or replace function fin.link_loan_event(p_event core.link_event) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l jsonb; v_hr uuid; v_org uuid; v_loan_acct bigint; v_bank bigint; v_amt numeric; v_key text;
begin
  l := hr.link_loan_info((p_event.payload ->> 'loan_id')::bigint);
  if l is null then return jsonb_build_object('skipped', 'loan not found'); end if;
  v_hr := (l ->> 'org_id')::uuid;
  if core.account_of_org(v_hr) is distinct from p_event.account_id then raise exception 'Loan is not in this institution'; end if;
  v_org := fin._link_books(p_event, 'org:' || v_hr, core.link_fin_source_name('org:' || v_hr));
  if v_org is null then return jsonb_build_object('skipped', 'no Finance books'); end if;
  v_key := 'payable:' || case when l ->> 'kind' = 'advance' then 'ADVANCE' else 'LOAN_EMI' end;
  v_loan_acct := fin._link_payroll_acct(v_org, v_key, case when l ->> 'kind' = 'advance' then 'Salary advances' else 'Staff loans' end);
  v_bank := fin._link_payroll_acct(v_org, 'bank', 'Salary bank');
  if p_event.kind = 'hr.loan_disbursed' then
    if l ->> 'status' not in ('active', 'closed', 'foreclosed') then return jsonb_build_object('skipped', 'loan is ' || (l ->> 'status')); end if;
    v_amt := (l ->> 'principal')::numeric;
    return fin.link_post(p_event, v_org, 'hr_finance_payroll', 'staff_loan', l ->> 'loan_id', 'disbursed', 'paid', v_amt,
      jsonb_build_object('kind', 'journal', 'date', coalesce(l ->> 'disbursed_on', to_char((p_event.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
        'reference', left('HR-LOAN-' || (l ->> 'loan_id'), 80),
        'narration', left(case when l ->> 'kind' = 'advance' then 'Salary advance' else 'Staff loan' end || ' paid to ' || (l ->> 'employee'), 500),
        'lines', jsonb_build_array(jsonb_build_object('account_id', v_loan_acct, 'debit', v_amt, 'memo', 'Loan disbursed'),
                                   jsonb_build_object('account_id', v_bank, 'credit', v_amt, 'memo', 'Loan disbursed'))));
  end if;
  -- foreclosed: the amount the employee paid to close it
  v_amt := coalesce((l ->> 'foreclosure_amount')::numeric, 0);
  if v_amt <= 0 then return jsonb_build_object('skipped', 'no foreclosure amount'); end if;
  return fin.link_post(p_event, v_org, 'hr_finance_payroll', 'staff_loan', l ->> 'loan_id', 'foreclosed', 'paid', -v_amt,
    jsonb_build_object('kind', 'journal', 'date', coalesce(l ->> 'foreclosed_on', to_char((p_event.created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD')),
      'reference', left('HR-LOAN-' || (l ->> 'loan_id') || ' closed' || coalesce(' ' || (l ->> 'foreclosure_ref'), ''), 80),
      'narration', left('Staff loan paid off early by ' || (l ->> 'employee'), 500),
      'lines', jsonb_build_array(jsonb_build_object('account_id', v_bank, 'debit', v_amt, 'memo', 'Loan foreclosed'),
                                 jsonb_build_object('account_id', v_loan_acct, 'credit', v_amt, 'memo', 'Loan foreclosed'))));
end $$;

revoke all on function hr.link_fnf_info(bigint), hr.link_loan_info(bigint), hr.link_fin_fnf_trg(), hr.link_fin_loan_trg(),
  fin.link_fnf_paid(core.link_event), fin.link_loan_event(core.link_event) from public, anon, authenticated, service_role;

select core.link_register_handler('hr.fnf_paid', 'hr_finance_payroll', 'finance', 'fin.link_fnf_paid');
select core.link_register_handler('hr.loan_disbursed', 'hr_finance_payroll', 'finance', 'fin.link_loan_event');
select core.link_register_handler('hr.loan_foreclosed', 'hr_finance_payroll', 'finance', 'fin.link_loan_event');

commit;
