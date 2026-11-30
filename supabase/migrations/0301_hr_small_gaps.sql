-- 0301  Eternity HR: four small gaps.
--   1. Opening balances now carry the ESI wage of each contribution period (April-September, October-March) and the gross of
--      October to the month before the first month in Eternity. ESI continuity then works for October-March too, and the
--      half-yearly Professional Tax (Tamil Nadu) counts the half-year's pay from before the switch.
--      Derived when the optional columns are empty: April-September ESI from "ESI so far this year", April-September PT gross
--      from "Salary so far this year". October-March needs the two new columns (the file cannot tell it from a year total).
--   2. A payroll run and an approved settlement in the same month for the same person count each other's income and tax:
--      the run's TDS projection includes the settlement's taxable pay and tax; a settlement whose pay is taxable but carries
--      no tax yet is still remembered as income for later months. (The settlement already counts the run's ledger row.)
--   3. Leave sandwich: cancelling (or rejecting) one of two neighbouring requests takes off the weekend / holiday days it had
--      pulled into the other (leave_day rows, request days and ledger are recalculated).
--   4. Form 138 Q4: Protean still lists the Q4 file format as "Expected to be released soon" (checked 30 Nov 2026 at
--      https://tinpan.proteantech.in/downloads/e-tds/eTDS-download-regular.html): nothing changed in the file builder.
-- Every function below is the CURRENT LIVE definition with only the marked changes.

alter table hr.opening_balance add column if not exists esi_apr_sep   numeric(14,2) check (esi_apr_sep is null or esi_apr_sep >= 0),
                               add column if not exists esi_oct_mar   numeric(14,2) check (esi_oct_mar is null or esi_oct_mar >= 0),
                               add column if not exists gross_oct_mar numeric(14,2) check (gross_oct_mar is null or gross_oct_mar >= 0);
alter table hr.opening_stage   add column if not exists esi_apr_sep   numeric(14,2),
                               add column if not exists esi_oct_mar   numeric(14,2),
                               add column if not exists gross_oct_mar numeric(14,2);

-- Recalculate the days of neighbouring requests after one request has been cancelled or rejected.
create or replace function hr._leave_resandwich(p_request bigint) returns void language plpgsql security definer set search_path = '' as $$
declare c hr.leave_request; r hr.leave_request; v_new numeric; v_delta numeric; v_year int; l hr.leave_ledger;
begin
  select * into c from hr.leave_request where id = p_request;
  if not found then return; end if;
  for r in
    select q.* from hr.leave_request q
      join hr.leave_type t on t.id = q.leave_type_id and t.sandwich_rule
     where q.employee_id = c.employee_id and q.id <> c.id and q.status in ('pending', 'approved')
       and q.from_date between c.from_date - 70 and c.to_date + 70
       and not q.half_day
       and exists (select 1 from hr.leave_day d where d.request_id = q.id and (d.day < q.from_date or d.day > q.to_date))
       and (q.status = 'pending' or q.from_date > hr.today())
     order by q.from_date, q.id
     for update of q
  loop
    select coalesce(sum(s.fraction), 0) into v_new
      from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day,
                           case when r.status = 'approved' then array['approved'] else array['pending', 'approved'] end, r.id) s;
    perform set_config('hr.leave_recalc', '1', true);
    delete from hr.leave_day where request_id = r.id;
    insert into hr.leave_day (request_id, org_id, employee_id, day, fraction)
    select r.id, r.org_id, r.employee_id, s.day, s.fraction
      from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day,
                           case when r.status = 'approved' then array['approved'] else array['pending', 'approved'] end, r.id) s;
    update hr.leave_request set days = v_new where id = r.id;
    perform set_config('hr.leave_recalc', '', true);
    v_delta := r.days - v_new;
    if r.status = 'approved' and v_delta <> 0 then
      select * into l from hr.leave_ledger where request_id = r.id and kind = 'leave' order by id desc limit 1;
      v_year := coalesce(l.year, extract(year from r.from_date)::int);
      insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, note, created_by)
      values (r.org_id, r.employee_id, r.leave_type_id, v_year, v_delta, 'reversal', r.id, 'Days counted for the weekend or holiday next to a leave that is no longer there', auth.uid());
    end if;
  end loop;
end $$;
revoke execute on function hr._leave_resandwich(bigint) from public, anon, authenticated;

drop function if exists hr._ob_parse(uuid, date, jsonb);
CREATE FUNCTION hr._ob_parse(p_org uuid, p_as_of date, p_rows jsonb)
 RETURNS TABLE(rn integer, employee_id bigint, has_pay boolean, ytd_gross numeric, ytd_pf numeric, ytd_esi numeric, ytd_pt numeric, ytd_tds numeric, pe_income numeric, pe_tds numeric, leave jsonb, err text, esi_h1 numeric, esi_h2 numeric, gross_h2 numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record; e_id bigint; e_status text; errs text[]; fy date; v_pay_ok boolean; v_edit_ok boolean; v_leave jsonb; k text; v text; lt record; d numeric;
  a_g numeric; a_pf numeric; a_esi numeric; a_pt numeric; a_tds numeric; a_pi numeric; a_pt2 numeric; pay_in boolean; b1 numeric; b2 numeric; b3 numeric; n_seen int; v_codes text[];
begin
  v_pay_ok := coalesce(hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head'), false);
  v_edit_ok := hr.can_edit_records(p_org);
  fy := case when extract(month from p_as_of) >= 4 then make_date(extract(year from p_as_of)::int, 4, 1)
             else make_date(extract(year from p_as_of)::int - 1, 4, 1) end;
  select array_agg(lower(btrim(x.code))) into v_codes from jsonb_to_recordset(p_rows) as x(code text) where nullif(btrim(x.code), '') is not null;
  for r in select * from jsonb_to_recordset(p_rows) as x("_row" int, code text, ytd_gross text, ytd_pf text, ytd_esi text, ytd_pt text, ytd_tds text,
                                                        prev_employer_income text, prev_employer_tds text, esi_apr_sep text, esi_oct_mar text, gross_oct_mar text, leave jsonb) loop
    errs := '{}'; v_leave := '{}'::jsonb; pay_in := false;
    a_g := null; a_pf := null; a_esi := null; a_pt := null; a_tds := null; a_pi := null; a_pt2 := null; b1 := null; b2 := null; b3 := null;
    e_id := null; e_status := null;
    if nullif(btrim(r.code), '') is null then
      errs := errs || 'Employee number is missing'::text;
    else
      select x.id, x.status into e_id, e_status from hr.employee x where x.org_id = p_org and x.code = btrim(r.code);
      if e_id is null then errs := errs || 'No employee has this employee number'::text;
      elsif e_status = 'left' then errs := errs || 'This employee has left'::text; end if;
      select count(*) into n_seen from unnest(v_codes) c where c = lower(btrim(r.code));
      if n_seen > 1 then errs := errs || 'Employee number appears more than once in the file'::text; end if;
    end if;

    -- pay and tax figures
    if nullif(btrim(r.ytd_gross), '') is not null or nullif(btrim(r.ytd_pf), '') is not null or nullif(btrim(r.ytd_esi), '') is not null
       or nullif(btrim(r.ytd_pt), '') is not null or nullif(btrim(r.ytd_tds), '') is not null
       or nullif(btrim(r.prev_employer_income), '') is not null or nullif(btrim(r.prev_employer_tds), '') is not null
       or nullif(btrim(r.esi_apr_sep), '') is not null or nullif(btrim(r.esi_oct_mar), '') is not null or nullif(btrim(r.gross_oct_mar), '') is not null then
      pay_in := true;
      if not v_pay_ok then errs := errs || 'Only payroll or the HR Head can import pay and tax figures'::text; end if;
      a_g := coalesce(hr._ob_amt(r.ytd_gross), case when nullif(btrim(r.ytd_gross), '') is null then 0 end);
      a_pf := coalesce(hr._ob_amt(r.ytd_pf), case when nullif(btrim(r.ytd_pf), '') is null then 0 end);
      a_esi := coalesce(hr._ob_amt(r.ytd_esi), case when nullif(btrim(r.ytd_esi), '') is null then 0 end);
      a_pt := coalesce(hr._ob_amt(r.ytd_pt), case when nullif(btrim(r.ytd_pt), '') is null then 0 end);
      a_tds := coalesce(hr._ob_amt(r.ytd_tds), case when nullif(btrim(r.ytd_tds), '') is null then 0 end);
      a_pi := coalesce(hr._ob_amt(r.prev_employer_income), case when nullif(btrim(r.prev_employer_income), '') is null then 0 end);
      a_pt2 := coalesce(hr._ob_amt(r.prev_employer_tds), case when nullif(btrim(r.prev_employer_tds), '') is null then 0 end);
      if nullif(btrim(r.esi_apr_sep), '') is not null then b1 := hr._ob_amt(r.esi_apr_sep); if b1 is null then errs := errs || 'ESI wage April to September must be a number'::text; end if; end if;
      if nullif(btrim(r.esi_oct_mar), '') is not null then b2 := hr._ob_amt(r.esi_oct_mar); if b2 is null then errs := errs || 'ESI wage October to March must be a number'::text; end if; end if;
      if nullif(btrim(r.gross_oct_mar), '') is not null then b3 := hr._ob_amt(r.gross_oct_mar); if b3 is null then errs := errs || 'Gross October to March must be a number'::text; end if; end if;
      if a_g is null then errs := errs || 'Year-to-date salary must be a number (rupees, up to 2 decimals)'::text; end if;
      if a_pf is null then errs := errs || 'Year-to-date PF must be a number'::text; end if;
      if a_esi is null then errs := errs || 'Year-to-date ESI must be a number'::text; end if;
      if a_pt is null then errs := errs || 'Year-to-date Professional Tax must be a number'::text; end if;
      if a_tds is null then errs := errs || 'Year-to-date TDS must be a number'::text; end if;
      if a_pi is null then errs := errs || 'Previous employer income must be a number'::text; end if;
      if a_pt2 is null then errs := errs || 'Previous employer TDS must be a number'::text; end if;
      if a_tds is not null and a_pt2 is not null and a_g is not null and a_pi is not null and a_tds + a_pt2 > a_g + a_pi then
        errs := errs || 'TDS is more than the income given'::text;
      end if;
      if e_id is not null and exists (select 1 from hr.stat_ledger l where l.org_id = p_org and l.employee_id = e_id and l.month >= fy and l.month < p_as_of) then
        errs := errs || ('Eternity has already run payroll for this person before ' || to_char(p_as_of, 'Mon YYYY') || '; the same months would be counted twice')::text;
      end if;
    end if;

    -- leave balances: every other key of the row's leave object is a leave type code
    if r.leave is not null and jsonb_typeof(r.leave) = 'object' then
      for k, v in select * from jsonb_each_text(r.leave) loop
        if nullif(btrim(v), '') is null then continue; end if;
        if not v_edit_ok then errs := errs || 'Only HR can import leave balances'::text; exit; end if;
        select t.id, t.code into lt from hr.leave_type t where t.org_id = p_org and t.active and lower(t.code) = lower(btrim(k));
        if lt.id is null then errs := errs || ('Leave type "' || left(k, 20) || '" is not set up')::text; continue; end if;
        d := case when btrim(replace(v, ',', '')) ~ '^\d{1,3}(\.\d{1,2})?$' then btrim(replace(v, ',', ''))::numeric end;
        if d is null or d > 366 then errs := errs || ('Leave balance for ' || lt.code || ' must be a number of days (0 to 366)')::text; continue; end if;
        if e_id is not null and not hr.leave_eligible(lt.id, e_id) then errs := errs || ('This employee is not eligible for ' || lt.code)::text; continue; end if;
        v_leave := v_leave || jsonb_build_object(lt.id::text, d);
      end loop;
    end if;

    if not pay_in and v_leave = '{}'::jsonb and cardinality(errs) = 0 then errs := errs || 'The row has no figures to import'::text; end if;

    rn := r."_row"; employee_id := e_id; has_pay := pay_in; ytd_gross := a_g; ytd_pf := a_pf; ytd_esi := a_esi; ytd_pt := a_pt; ytd_tds := a_tds;
    pe_income := a_pi; pe_tds := a_pt2; leave := v_leave; esi_h1 := b1; esi_h2 := b2; gross_h2 := b3;
    err := nullif(array_to_string(errs, '; '), '');
    return next;
  end loop;
end $function$;
revoke execute on function hr._ob_parse(uuid, date, jsonb) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION hr.opening_chunk(p_job bigint, p_as_of date, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j hr.import_job; m date; fy date; r record; lt record; t hr.leave_type; yr int; cur numeric; delta numeric;
  v_in int := 0; v_total int := 0; v_cap numeric; v_msg text; v_locked boolean; v_errs jsonb := '[]'::jsonb; v_pay int := 0; v_lv int := 0; v_accrued boolean := false;
begin
  select * into j from hr.import_job where id = p_job for update;
  if not found or not hr._ob_allowed(j.org_id) then raise exception 'Only HR or payroll can import opening balances'; end if;
  if j.status = 'done' then raise exception 'This import has finished; start a new one'; end if;
  m := hr._ob_asof(p_as_of);
  fy := case when extract(month from m) >= 4 then make_date(extract(year from m)::int, 4, 1) else make_date(extract(year from m)::int - 1, 4, 1) end;
  if j.created_by is not null and j.created_by is distinct from auth.uid() then raise exception 'This import was started by someone else'; end if;
  if j.applied_at is not null or j.rejected_at is not null then raise exception 'This import has already been decided; start a new one'; end if;
  -- 0294: once a payroll run of this tax year is approved the opening figures are fixed
  v_locked := exists (select 1 from hr.payroll_run pr where pr.org_id = j.org_id and pr.status in ('approved', 'paid') and pr.month >= fy and pr.month < (fy + interval '1 year')::date);
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send up to 200 rows at a time'; end if;

  for r in select * from hr._ob_parse(j.org_id, m, p_rows) loop
    v_total := v_total + 1;
    if r.err is not null then
      v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', r.err));
      continue;
    end if;
    if hr._is_self(j.org_id, r.employee_id) then
      v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', 'You cannot import your own balances: another person must do your row'));
      continue;
    end if;
    if r.has_pay and v_locked then
      v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', 'A payroll run of this tax year is already approved, so pay and tax figures are fixed'));
      continue;
    end if;
    v_msg := null;
    if r.leave <> '{}'::jsonb then
      for lt in select key::bigint as id, value::numeric as days from jsonb_each_text(r.leave) loop
        select * into t from hr.leave_type where id = lt.id and org_id = j.org_id;
        v_cap := greatest(30, coalesce(t.annual_quota, 0) + coalesce(t.carry_forward_cap, 0));
        if lt.days > v_cap then v_msg := t.name || ': ' || lt.days::float8::text || ' days is more than the limit of ' || v_cap::float8::text; end if;
      end loop;
      if v_msg is not null then
        v_errs := v_errs || jsonb_build_array(jsonb_build_object('row', r.rn, 'message', v_msg));
        continue;
      end if;
    end if;
    -- staged only: nothing reaches the tax declaration, the salary projection or the leave ledger until a second person approves the file
    insert into hr.opening_stage (org_id, job_id, employee_id, fy_start, as_of, has_pay, ytd_gross, ytd_pf, ytd_esi, ytd_pt, ytd_tds, prev_employer_income, prev_employer_tds, leave, esi_apr_sep, esi_oct_mar, gross_oct_mar)
    values (j.org_id, p_job, r.employee_id, fy, m, r.has_pay, coalesce(r.ytd_gross, 0), coalesce(r.ytd_pf, 0), coalesce(r.ytd_esi, 0), coalesce(r.ytd_pt, 0), coalesce(r.ytd_tds, 0),
            coalesce(r.pe_income, 0), coalesce(r.pe_tds, 0), r.leave, r.esi_h1, r.esi_h2, r.gross_h2)
    on conflict (job_id, employee_id) do update set as_of = excluded.as_of, has_pay = excluded.has_pay, ytd_gross = excluded.ytd_gross, ytd_pf = excluded.ytd_pf,
      ytd_esi = excluded.ytd_esi, ytd_pt = excluded.ytd_pt, ytd_tds = excluded.ytd_tds, prev_employer_income = excluded.prev_employer_income,
      prev_employer_tds = excluded.prev_employer_tds, leave = excluded.leave, esi_apr_sep = excluded.esi_apr_sep, esi_oct_mar = excluded.esi_oct_mar, gross_oct_mar = excluded.gross_oct_mar, created_by = auth.uid(), created_at = now();
    if r.has_pay then v_pay := v_pay + 1; end if;
    if r.leave <> '{}'::jsonb then v_lv := v_lv + 1; end if;
    perform hr.log_event(j.org_id, 'change', 'staged', 'opening_row', r.employee_id::text, 'Opening balance row for approval', null,
                         jsonb_build_object('job', p_job, 'pay', r.has_pay, 'leave', r.leave <> '{}'::jsonb));
    v_in := v_in + 1;
  end loop;

  update hr.import_job set imported = imported + v_in, failed = failed + (v_total - v_in),
         errors = (errors || v_errs),
         status = case when imported + v_in + failed + (v_total - v_in) >= total_rows then 'done' else status end,
         finished_at = case when imported + v_in + failed + (v_total - v_in) >= total_rows then now() else finished_at end
   where id = p_job;
  if v_in > 0 then
    perform hr.log_event(j.org_id, 'change', 'imported', 'opening_balance', p_job::text, 'Opening balances from file (waiting for a second person to approve)', null,
                         jsonb_build_object('pay_rows', v_pay, 'leave_rows', v_lv, 'first_month', m));
  end if;
  return jsonb_build_object('imported', v_in, 'failed', v_total - v_in, 'errors', v_errs);
end $function$;

CREATE OR REPLACE FUNCTION hr.opening_decide(p_job bigint, p_apply boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  j hr.import_job; x record; lt record; t hr.leave_type; yr int; cur numeric; delta numeric; v_n int := 0; v_accrued boolean := false;
begin
  select * into j from hr.import_job where id = p_job for update;
  if not found or auth.uid() is null or not coalesce(hr.has_role(j.org_id, 'hr_head'), false) then raise exception 'Only the HR Head can approve opening balances'; end if;
  if not hr.writable(j.org_id) then raise exception 'This organisation is read-only'; end if;
  if j.applied_at is not null or j.rejected_at is not null then raise exception 'This import has already been decided'; end if;
  if j.created_by is not distinct from auth.uid() then raise exception 'A different HR Head must approve this import: you started it'; end if;
  if exists (select 1 from hr.opening_stage s where s.job_id = j.id and hr._is_self(s.org_id, s.employee_id)) then
    raise exception 'Your own row is in this file: another HR Head must approve it'; end if;
  if not p_apply then
    update hr.import_job set rejected_at = now(), applied_by = auth.uid() where id = j.id;
    delete from hr.opening_stage where job_id = j.id;
    perform hr.log_event(j.org_id, 'change', 'rejected', 'opening_balance', j.id::text, 'Opening balance import rejected');
    return jsonb_build_object('applied', 0);
  end if;
  for x in select * from hr.opening_stage s where s.job_id = j.id order by s.employee_id loop
    if x.has_pay then
      if exists (select 1 from hr.payroll_run pr where pr.org_id = j.org_id and pr.status in ('approved', 'paid') and pr.month >= x.fy_start and pr.month < (x.fy_start + interval '1 year')::date) then
        raise exception 'A payroll run of this tax year is already approved, so the pay and tax figures are fixed'; end if;
      perform set_config('hr.quiet', 'on', true);
      insert into hr.opening_balance (org_id, employee_id, fy_start, as_of, ytd_gross, ytd_pf, ytd_esi, ytd_pt, ytd_tds, prev_employer_income, prev_employer_tds, job_id, esi_apr_sep, esi_oct_mar, gross_oct_mar)
      values (j.org_id, x.employee_id, x.fy_start, x.as_of, x.ytd_gross, x.ytd_pf, x.ytd_esi, x.ytd_pt, x.ytd_tds, x.prev_employer_income, x.prev_employer_tds, j.id, x.esi_apr_sep, x.esi_oct_mar, x.gross_oct_mar)
      on conflict (org_id, employee_id, fy_start) do update set
        as_of = excluded.as_of, ytd_gross = excluded.ytd_gross, ytd_pf = excluded.ytd_pf, ytd_esi = excluded.ytd_esi, ytd_pt = excluded.ytd_pt,
        ytd_tds = excluded.ytd_tds, prev_employer_income = excluded.prev_employer_income, prev_employer_tds = excluded.prev_employer_tds,
        job_id = excluded.job_id, esi_apr_sep = excluded.esi_apr_sep, esi_oct_mar = excluded.esi_oct_mar, gross_oct_mar = excluded.gross_oct_mar, created_by = x.created_by, updated_at = now();
      insert into hr.tax_declaration (org_id, employee_id, fy_start, prev_income, prev_tds)
      values (j.org_id, x.employee_id, x.fy_start, x.ytd_gross + x.prev_employer_income, x.ytd_tds + x.prev_employer_tds)
      on conflict (org_id, employee_id, fy_start) do update set prev_income = excluded.prev_income, prev_tds = excluded.prev_tds, updated_at = now();
      perform set_config('hr.quiet', 'off', true);
    end if;
    if x.leave <> '{}'::jsonb then
      if not v_accrued then perform hr.run_accrual(j.org_id, hr.today()); v_accrued := true; end if;
      for lt in select key::bigint as id, value::numeric as days from jsonb_each_text(x.leave) loop
        select * into t from hr.leave_type where id = lt.id and org_id = j.org_id;
        yr := hr.leave_year(t.cycle_start_month, hr.today());
        if t.accrual = 'yearly' and t.annual_quota > 0 then
          insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
          values (j.org_id, x.employee_id, t.id, yr, t.annual_quota, 'allocation', 'Yearly allocation', auth.uid()) on conflict do nothing;
        end if;
        select coalesce(sum(l.days), 0) into cur from hr.leave_ledger l where l.employee_id = x.employee_id and l.leave_type_id = t.id and l.year = yr;
        delta := lt.days - cur;
        if delta <> 0 then
          insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, note, created_by)
          values (j.org_id, x.employee_id, t.id, yr, delta, 'opening', 'Opening balance from the earlier system, as on ' || to_char(hr.today(), 'DD Mon YYYY'), auth.uid());
        end if;
      end loop;
    end if;
    perform hr.log_event(j.org_id, 'change', 'applied', 'opening_row', x.employee_id::text, 'Opening balance row applied', null, jsonb_build_object('job', j.id));
    v_n := v_n + 1;
  end loop;
  update hr.import_job set applied_at = now(), applied_by = auth.uid() where id = j.id;
  delete from hr.opening_stage where job_id = j.id;
  perform hr.log_event(j.org_id, 'change', 'approved', 'opening_balance', j.id::text, 'Opening balances applied', null, jsonb_build_object('rows', v_n));
  return jsonb_build_object('applied', v_n);
end $function$;

CREATE OR REPLACE FUNCTION hr._stat_calc(p_org uuid, p_month date, p_employee bigint, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m1 date := date_trunc('month', p_month)::date;
  m_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  e record; es hr.employee_stat; ss hr.stat_setting; dd hr.tax_declaration;
  v_oneoff text[]; v_rule boolean;
  gross numeric; w_pf numeric; w_esi numeric; basic_c numeric; hra_c numeric; tax_reg numeric; tax_one numeric;
  lns jsonb := '[]'::jsonb; notes text[] := '{}'; led jsonb := '{}'::jsonb; taxj jsonb := null;
  -- PF
  epf_wage numeric := 0; eps_wage numeric := 0; edli_wage numeric := 0; pf_ee numeric := 0; vpf numeric := 0; eps_amt numeric := 0; epf_er numeric := 0;
  edli numeric := 0; adm numeric := 0; er_total numeric; eps_ok boolean;
  -- ESI
  esi_ee numeric := 0; esi_er numeric := 0; esi_cov boolean; lim numeric; ps date; prev_cov boolean;
  -- PT, LWF
  pt numeric := 0; lwf_ee numeric := 0; lwf_er numeric := 0; ptr hr.pt_rule; lr hr.lwf_rule; gkey text; wage numeric; amt numeric; spec numeric;
  hs date; hn int; hsum numeric; cap numeric;
  -- tax
  fy date; fy_end date; m_left int; y record; reg text; t_proj numeric; ded jsonb; inc numeric; ann_tax numeric; tds numeric := 0; rd numeric;
  ann_pf numeric; ann_pt numeric; ann_basic numeric; ann_hra numeric; remaining numeric;
  ob hr.opening_balance; ob_pf numeric := 0; ob_pt numeric := 0; ob_n integer := 0; v_perq numeric := 0; v_perq_fut numeric := 0; v_ff_tx numeric := 0; v_ff_td numeric := 0;   -- 0289: loan perquisite, opening balances
  pset hr.payroll_setting; gross_rule numeric; v_pct numeric; nps_c numeric; w_esi_rate numeric; gross_rate numeric; pf_rate numeric; w_cov numeric; ann_nps numeric; v_band text;
begin
  if auth.uid() is not null and not hr.can_see_pay(p_org, p_employee) then raise exception 'You cannot see salary figures'; end if;
  select x.*, coalesce(l.state, st.default_state) as pstate into e
    from hr.employee x left join hr.location l on l.org_id = x.org_id and l.id = x.location_id
    left join hr.settings st on st.org_id = x.org_id
   where x.org_id = p_org and x.id = p_employee;
  if not found then raise exception 'Employee not found'; end if;
  select * into es from hr.employee_stat where org_id = p_org and employee_id = p_employee;
  select * into ss from hr.stat_setting where org_id = p_org;
  v_oneoff := coalesce(ss.oneoff_codes, array['BONUS', 'ARREARS', 'ENCASH', 'ONEOFF', 'INCENTIVE']);
  v_pct := coalesce((select s.wage_floor_percent from hr.payroll_setting s where s.org_id = p_org), 50) / 100;      -- B9: the one wage-rule setting (payroll settings); 0 turns the rule off
  v_rule := v_pct > 0;
  -- 0289: figures brought from the previous system for this year (only once the first month in Eternity has come)
  select * into ob from hr.opening_balance b where b.org_id = p_org and b.employee_id = p_employee and b.as_of <= m1
     and b.fy_start = (case when extract(month from m1) >= 4 then make_date(extract(year from m1)::int, 4, 1) else make_date(extract(year from m1)::int - 1, 4, 1) end);
  if found then
    ob_pf := ob.ytd_pf; ob_pt := ob.ytd_pt;
    ob_n := (extract(year from ob.as_of)::int - extract(year from ob.fy_start)::int) * 12 + extract(month from ob.as_of)::int - extract(month from ob.fy_start)::int;
  end if;
  select coalesce(sum(x.amount), 0) into v_perq from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb)) as x(kind text, amount numeric) where x.kind = 'perquisite';

  select coalesce(sum(x.amount) filter (where x.kind = 'earning'), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.pf_wage, false)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.esi_wage, false)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and (x.role in ('basic', 'da') or (x.role is null and x.code in ('BASIC', 'DA')))), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and (x.role = 'hra' or (x.role is null and x.code = 'HRA'))), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.taxable, false) and coalesce(x.source, 'pay') = 'pay' and x.code <> all (v_oneoff)), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.taxable, false) and (coalesce(x.source, 'pay') <> 'pay' or x.code = any (v_oneoff))), 0),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and x.role = 'nps_er' and coalesce(x.source, 'pay') = 'pay'), 0),
         sum(x.amount) filter (where x.kind = 'rate' and x.code = 'ESI_RATE'),
         sum(x.amount) filter (where x.kind = 'rate' and x.code = 'GROSS_RATE'),
         sum(x.amount) filter (where x.kind = 'rate' and x.code = 'PF_RATE'),
         coalesce(sum(x.amount) filter (where x.kind = 'earning' and coalesce(x.source, 'pay') = 'pay' and x.code <> all (array['REIMB', 'ENCASH', 'LEAVE_ENC'])), 0)
    into gross, w_pf, w_esi, basic_c, hra_c, tax_reg, tax_one, nps_c, w_esi_rate, gross_rate, pf_rate, gross_rule
    from jsonb_to_recordset(coalesce(p_lines, '[]'::jsonb))
         as x(code text, kind text, amount numeric, pf_wage boolean, esi_wage boolean, taxable boolean, source text, role text);

  -- Labour codes: if pay left out of "wages" is more than half of the total, the excess counts as wages.
  -- the rule looks at regular pay only: reimbursements, one-time pay, encashment and arrears are not part of the total it tests
  if v_rule and gross_rule > 0 and w_pf < gross_rule * v_pct then
    notes := notes || format('Labour codes %s%% rule: Rs %s of excluded pay counted as wages', round(v_pct * 100), round(gross_rule * v_pct - w_pf, 2));
    w_pf := gross_rule * v_pct;
  end if;
  if v_rule and gross_rule > 0 and w_esi < gross_rule * v_pct then
    w_esi := gross_rule * v_pct;
  end if;

  -- ---------------------------------------------------------------- Provident Fund
  if e.pf_applicable and w_pf > 0 then
    epf_wage := case when coalesce(es.pf_wage_mode, 'ceiling') = 'actual' then w_pf else hr._capped('pf_wage_ceiling', w_pf, m1) end;
    eps_ok := coalesce(es.eps_member, true)
              and (e.date_of_birth is null or e.date_of_birth + make_interval(years => coalesce(hr.rate('eps_age_limit', m1), 58)::int) > m1);
    eps_wage := case when eps_ok then hr._capped('eps_wage_ceiling', w_pf, m1) else 0 end;
    edli_wage := hr._capped('edli_wage_ceiling', w_pf, m1);
    pf_ee := round(epf_wage * coalesce(hr.rate('pf_employee_pct', m1), 12) / 100);
    er_total := round(epf_wage * coalesce(hr.rate('pf_employer_pct', m1), 12) / 100);
    eps_amt := round(eps_wage * coalesce(hr.rate('eps_pct', m1), 8.33) / 100);
    epf_er := er_total - eps_amt;
    vpf := round(w_pf * coalesce(es.vpf_pct, 0) / 100);
    edli := round(edli_wage * coalesce(hr.rate('edli_pct', m1), 0.5) / 100, 2);
    adm := round(epf_wage * coalesce(hr.rate('pf_admin_pct', m1), 0.5) / 100, 2);
    if not eps_ok then notes := notes || 'EPS does not apply (not a member or past the age limit): the whole employer 12% goes to EPF'::text; end if;
    if pf_ee > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_EE', 'label', 'Provident Fund (employee)', 'kind', 'deduction', 'amount', pf_ee)); end if;
    if vpf > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'VPF', 'label', 'Voluntary Provident Fund', 'kind', 'deduction', 'amount', vpf)); end if;
    if epf_er > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_ER', 'label', 'Provident Fund (employer, EPF share)', 'kind', 'employer', 'amount', epf_er)); end if;
    if eps_amt > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'EPS_ER', 'label', 'Pension (employer, EPS share)', 'kind', 'employer', 'amount', eps_amt)); end if;
    if edli > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'EDLI_ER', 'label', 'EDLI (employer)', 'kind', 'employer', 'amount', edli)); end if;
    if adm > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PF_ADMIN', 'label', 'PF admin charge (employer)', 'kind', 'employer', 'amount', adm)); end if;
  end if;

  -- ---------------------------------------------------------------- ESI
  if e.esi_applicable and w_esi > 0 then
    lim := hr.rate('esi_wage_limit', m1);
    ps := case when extract(month from m1) between 4 and 9 then make_date(extract(year from m1)::int, 4, 1)
               when extract(month from m1) >= 10 then make_date(extract(year from m1)::int, 10, 1)
               else make_date(extract(year from m1)::int - 1, 10, 1) end;
    select l.esi_covered into prev_cov from hr.stat_ledger l
     where l.org_id = p_org and l.employee_id = p_employee and l.month >= ps and l.month < m1 and l.esi_covered is not null
     order by l.month limit 1;
    -- 0289: ESI paid before the switch in the same April-September period means the person is already covered (October-March cannot be told from a year-to-date total)
    -- 0301: the same holds for October-March (the file gives the ESI wage of that period); the opening figure is the earliest, so it wins
    if ob.id is not null and ob.as_of > ps
       and coalesce(case when ps = ob.fy_start then coalesce(ob.esi_apr_sep, ob.ytd_esi)
                         when ps = (ob.fy_start + interval '6 months')::date then ob.esi_oct_mar end, 0) > 0 then prev_cov := true; end if;
    -- C1: coverage follows the wage RATE (full-month ESI wages), not what was earned this month; contributions are on what was earned
    w_cov := case when w_esi_rate is null then w_esi
                  else greatest(w_esi_rate, case when v_rule then coalesce(gross_rate, 0) * v_pct else 0 end) end;
    esi_cov := coalesce(prev_cov, w_cov <= lim);
    if esi_cov then
      esi_ee := ceil(w_esi * coalesce(hr.rate('esi_employee_pct', m1), 0.75) / 100);
      esi_er := ceil(w_esi * coalesce(hr.rate('esi_employer_pct', m1), 3.25) / 100);
      if w_cov > lim then notes := notes || 'ESI continues to the end of the contribution period although wages are above the limit'::text; end if;
      lns := lns || jsonb_build_array(jsonb_build_object('code', 'ESI_EE', 'label', 'ESI (employee)', 'kind', 'deduction', 'amount', esi_ee),
                                      jsonb_build_object('code', 'ESI_ER', 'label', 'ESI (employer)', 'kind', 'employer', 'amount', esi_er));
    else
      notes := notes || 'ESI does not apply in this contribution period (wages above the limit)'::text;
    end if;
  end if;

  -- ---------------------------------------------------------------- Professional Tax
  fy := case when extract(month from m1) >= 4 then make_date(extract(year from m1)::int, 4, 1) else make_date(extract(year from m1)::int - 1, 4, 1) end;
  fy_end := (fy + interval '1 year')::date;
  select coalesce(sum(l.taxable), 0) as taxable, coalesce(sum(l.tds), 0) as tds, coalesce(sum(l.pt), 0) as pt,
         coalesce(sum(l.pf_ee + l.vpf), 0) as pf, count(*)::int as n, coalesce(sum(l.basic_amt), 0) as basic, coalesce(sum(l.hra_amt), 0) as hra, coalesce(sum(l.nps_er), 0) as nps
    into y from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee and l.month >= fy and l.month < m1;
  -- 0301: a settlement of this same month (approved before this run): its income and tax count in the projection
  select coalesce(sum(ff.ledger_taxable), 0), coalesce(sum(ff.ledger_tds), 0) into v_ff_tx, v_ff_td from hr.full_final ff
   where ff.org_id = p_org and ff.employee_id = p_employee and ff.ledger_month = m1 and (ff.ledger_tds > 0 or ff.ledger_taxable > 0) and ff.status in ('approved', 'paid');
  if e.pt_applicable and gross > 0 then
    if e.pstate is null then
      notes := notes || 'No work state is set, so Professional Tax was not deducted'::text;
    else
      select * into ptr from hr.pt_rule r where lower(r.state) = lower(e.pstate) and r.effective_from <= m_end order by r.effective_from desc limit 1;
      if not found then
        notes := notes || format('No Professional Tax slab is loaded for %s, so none was deducted', e.pstate);
      elsif ptr.levies then
        gkey := case when exists (select 1 from hr.pt_slab s where s.rule_id = ptr.id and s.gender = lower(coalesce(e.gender, ''))) then lower(e.gender) else 'any' end;
        wage := null;
        if ptr.frequency = 'monthly' then wage := gross;
        elsif extract(month from m1)::int = any (ptr.collect_months) then
          hs := (m1 - interval '5 months')::date;
          select count(*), coalesce(sum(l.gross), 0) into hn, hsum from hr.stat_ledger l
           where l.org_id = p_org and l.employee_id = p_employee and l.month >= hs and l.month < m1;
          wage := hsum + gross;      -- C4: the half-year's actual earnings, not an average times six
          -- 0301: months of this half-year paid before the switch (opening figures)
          if ob.id is not null and ob.as_of > hs then
            wage := wage + case when hs <= ob.fy_start then ob.ytd_gross
                                when hs = (ob.fy_start + interval '6 months')::date then coalesce(ob.gross_oct_mar, 0) else 0 end;
          end if;
        end if;
        if wage is not null then
          select s.amount, s.special_amount into amt, spec from hr.pt_slab s
           where s.rule_id = ptr.id and s.gender = gkey and wage >= s.wage_from and (s.wage_below is null or wage < s.wage_below);
          if ptr.special_month is not null and extract(month from m1)::int = ptr.special_month and spec is not null then amt := spec; end if;
          cap := ptr.annual_cap;
          pt := greatest(least(coalesce(amt, 0), cap - y.pt - ob_pt), 0);   -- 0289: the yearly cap counts tax paid before the switch
          if pt > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'PT', 'label', 'Professional Tax', 'kind', 'deduction', 'amount', pt)); end if;
        end if;
      end if;
    end if;
  end if;

  -- ---------------------------------------------------------------- Labour Welfare Fund
  if coalesce(es.lwf_applicable, true) and e.pstate is not null and gross > 0 then
    select * into lr from hr.lwf_rule r where lower(r.state) = lower(e.pstate) and r.effective_from <= m_end order by r.effective_from desc limit 1;
    if found and (lr.frequency = 'monthly' or extract(month from m1)::int = any (lr.collect_months)) then
      lwf_ee := lr.employee_amount; lwf_er := lr.employer_amount;
      if lwf_ee > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'LWF_EE', 'label', 'Labour Welfare Fund (employee)', 'kind', 'deduction', 'amount', lwf_ee)); end if;
      if lwf_er > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'LWF_ER', 'label', 'Labour Welfare Fund (employer)', 'kind', 'employer', 'amount', lwf_er)); end if;
    end if;
  end if;

  -- ---------------------------------------------------------------- Income tax (TDS)
  if tax_reg + tax_one > 0 then
    select * into dd from hr.tax_declaration where org_id = p_org and employee_id = p_employee and fy_start = fy;
    reg := coalesce(dd.regime, 'new');
    m_left := (extract(year from fy_end)::int - extract(year from m1)::int) * 12 + extract(month from fy_end)::int - extract(month from m1)::int;
    if e.date_of_leaving is not null and e.date_of_leaving >= m1 and e.date_of_leaving < fy_end then
      m_left := least(m_left, (extract(year from e.date_of_leaving)::int - extract(year from m1)::int) * 12
                              + extract(month from e.date_of_leaving)::int - extract(month from m1)::int + 1);
    end if;
    m_left := greatest(m_left, 1);
    v_perq_fut := hr._loan_perq_future(p_org, p_employee, (m1 + interval '1 month')::date, fy_end);   -- 0289: the benefit still to come this year (it shrinks with the balance)
    t_proj := coalesce(dd.prev_income, 0) + y.taxable + v_ff_tx + tax_reg * m_left + tax_one + v_perq + v_perq_fut;
    ann_pf := y.pf + ob_pf + (pf_ee + vpf) * m_left;   -- 0289: opening PF, PT and months
    ann_pt := y.pt + ob_pt + pt * m_left;
    ann_basic := basic_c * (m_left + y.n + ob_n);
    ann_hra := hra_c * (m_left + y.n + ob_n);
    ann_nps := y.nps + nps_c * m_left;
    v_band := case when e.date_of_birth is null then 'all' when e.date_of_birth + interval '80 years' < fy_end then 'super'
                   when e.date_of_birth + interval '60 years' < fy_end then 'senior' else 'all' end;
    ded := hr._tax_deductions(p_org, p_employee, fy, reg, ann_pf, ann_pt, ann_basic, ann_hra, ann_nps);
    rd := coalesce(hr.rate('tax_round_to', fy), 0);
    inc := greatest(t_proj - (ded ->> 'total')::numeric, 0);
    if rd > 1 then inc := round(inc / rd) * rd; end if;
    ann_tax := hr.income_tax(fy, reg, inc, v_band);
    remaining := ann_tax - coalesce(dd.prev_tds, 0) - y.tds - v_ff_td;
    tds := greatest(round(remaining / m_left), 0);
    taxj := jsonb_build_object('regime', reg, 'months_left', m_left, 'projected_income', t_proj, 'deductions', ded, 'taxable_income', inc,
                               'annual_tax', ann_tax, 'already_deducted', coalesce(dd.prev_tds, 0) + y.tds + v_ff_td, 'tds', tds);
    if tds > 0 then lns := lns || jsonb_build_array(jsonb_build_object('code', 'TDS', 'label', 'Income tax (TDS)', 'kind', 'deduction', 'amount', tds)); end if;
  end if;

  led := jsonb_build_object('state', e.pstate, 'gross', gross, 'code_wage', w_pf, 'basic_amt', basic_c, 'hra_amt', hra_c,
    'pf_wage', epf_wage, 'eps_wage', eps_wage, 'edli_wage', edli_wage, 'esi_wage', case when esi_cov then w_esi else 0 end,
    'taxable', tax_reg + tax_one + v_perq, 'pf_ee', pf_ee, 'vpf', vpf, 'eps_er', eps_amt, 'epf_er', epf_er, 'edli_er', edli, 'pf_admin', adm,
    'esi_ee', esi_ee, 'esi_er', esi_er, 'esi_covered', esi_cov, 'pt', pt, 'lwf_ee', lwf_ee, 'lwf_er', lwf_er, 'tds', tds,
    'wage_rate', case when pf_rate is null then w_pf else greatest(pf_rate, case when v_rule then coalesce(gross_rate, 0) * v_pct else 0 end) end,
    'nps_er', nps_c);
  return jsonb_build_object('lines', lns, 'notes', to_jsonb(notes), 'ledger', led, 'tax', taxj);
end $function$;

CREATE OR REPLACE FUNCTION hr._ff_post_tds(p_ff bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare f hr.full_final; s hr.separation; v_tds numeric; v_x numeric; v_m date := date_trunc('month', hr.today())::date; v_note text := ''; v_fy date; v_q integer;
begin
  select * into f from hr.full_final where id = p_ff for update;
  select * into s from hr.separation where id = f.separation_id;
  -- 0294 (M3): the tax belongs to the month of the last working day; if that quarter's return is already filed it goes to this month and is flagged
  v_fy := hr._fy_start(s.last_working_day);
  v_m := date_trunc('month', s.last_working_day)::date;
  if v_fy < hr._fy_start(hr.today()) then v_m := (v_fy + interval '11 months')::date; end if;
  v_q := ((extract(month from v_m)::int + 8) % 12) / 3 + 1;
  if exists (select 1 from hr.tds_filing t where t.org_id = f.org_id and t.fy_start = v_fy and t.quarter = v_q) then
    v_m := date_trunc('month', hr.today())::date; v_note := ' (the return for that quarter is already filed: posted in this month, the CA must check a correction statement)';
  end if;
  v_tds := coalesce((select sum(l.amount) from hr.full_final_line l where l.ff_id = f.id and l.source = 'tax' and l.code = 'TDS'), 0);
  v_x := coalesce(nullif(f.tax ->> 'settlement_taxable', '')::numeric, 0);
  -- 0301: taxable pay with no tax on it (under the slab) still counts as income in later months' projections
  update hr.full_final set ledger_month = case when v_tds > 0 or v_x > 0 then v_m end, ledger_tds = v_tds, ledger_taxable = v_x, ledger_gross = case when v_tds > 0 or v_x > 0 then coalesce(f.total_earning, 0) else 0 end where id = f.id;
  if v_tds > 0 or v_x > 0 then
    perform hr._ff_ledger_add(f.org_id, v_m, array[f.employee_id]);
    perform hr.log_event(f.org_id, 'change', 'posted', 'full_final_tds', f.id::text, 'Tax Rs ' || v_tds || ' in ' || to_char(v_m, 'Mon YYYY') || v_note);
  end if;
end $function$;

CREATE OR REPLACE FUNCTION hr._ff_ledger_add(p_org uuid, p_month date, p_employees bigint[] DEFAULT NULL::bigint[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer; m1 date := date_trunc('month', p_month)::date;
begin
  with f as (select ff.employee_id, sum(ff.ledger_tds) as t, sum(ff.ledger_taxable) as x, sum(coalesce(ff.ledger_gross, 0)) as g from hr.full_final ff
              where ff.org_id = p_org and ff.ledger_month = m1 and (ff.ledger_tds > 0 or ff.ledger_taxable > 0) and ff.status in ('approved', 'paid')
                and (p_employees is null or ff.employee_id = any (p_employees))
              group by ff.employee_id)
  insert into hr.stat_ledger (org_id, employee_id, month, taxable, tds, gross, posted_by)
  select p_org, f.employee_id, m1, f.x, f.t, f.g, auth.uid() from f
  on conflict (org_id, employee_id, month) do update
    set taxable = hr.stat_ledger.taxable + excluded.taxable, tds = hr.stat_ledger.tds + excluded.tds, gross = coalesce(hr.stat_ledger.gross, 0) + excluded.gross, posted_at = now();
  get diagnostics n = row_count;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION hr.cancel_leave(p_request bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.leave_request; l hr.leave_ledger;
begin
  select * into r from hr.leave_request where id = p_request for update;
  if not found then raise exception 'Leave request not found'; end if;
  if not (hr.is_admin(r.org_id) or coalesce(r.employee_id = hr.my_employee(r.org_id), false)) then
    raise exception 'You cannot cancel this request';
  end if;
  if r.status = 'pending' then
    null;
  elsif r.status = 'approved' and r.from_date > hr.today() then
    select * into l from hr.leave_ledger where request_id = r.id and kind = 'leave' order by id desc limit 1;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by)
    values (r.org_id, r.employee_id, r.leave_type_id, coalesce(l.year, extract(year from r.from_date)::int), r.days, 'reversal', r.id, auth.uid());
  else
    raise exception 'Only pending requests, or approved leave that has not started, can be cancelled';
  end if;
  update hr.leave_request set status = 'cancelled' where id = r.id;
  perform hr._leave_resandwich(r.id);   -- 0301: days this request had pulled into a neighbour come off it
end $function$;

CREATE OR REPLACE FUNCTION hr.decide_leave(p_request bigint, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r hr.leave_request; t hr.leave_type; v_owner boolean; v_bal numeric; v_year int; v_new numeric;
begin
  select * into r from hr.leave_request where id = p_request for update;
  if not found then raise exception 'Leave request not found'; end if;
  if not hr.can_approve(r.org_id, r.employee_id, r.created_at) then raise exception 'You cannot decide this request'; end if;
  if r.status <> 'pending' then raise exception 'This request has already been decided'; end if;
  select exists (select 1 from core.membership m where m.org_id = r.org_id and m.user_id = auth.uid() and m.role = 'owner')
         or hr.is_platform_owner() into v_owner;
  if exists (select 1 from hr.employee e where e.id = r.employee_id and e.user_id = auth.uid()) and not v_owner then
    raise exception 'You cannot decide your own leave request';
  end if;
  if p_note is not null and char_length(p_note) > 500 then raise exception 'Note is too long'; end if;

  if p_approve then
    select * into t from hr.leave_type where id = r.leave_type_id;
    if t.sandwich_rule then
      select coalesce(sum(s.fraction), 0) into v_new
        from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day, array['approved'], r.id) s;
      if v_new > 0 then
        perform set_config('hr.leave_recalc', '1', true);
        delete from hr.leave_day where request_id = r.id;
        insert into hr.leave_day (request_id, org_id, employee_id, day, fraction)
        select r.id, r.org_id, r.employee_id, s.day, s.fraction
          from hr.leave_span_x(r.org_id, r.employee_id, true, r.from_date, r.to_date, r.half_day, array['approved'], r.id) s;
        update hr.leave_request set days = v_new where id = r.id;
        perform set_config('hr.leave_recalc', '', true);
        r.days := v_new;
      end if;
    end if;
    v_year := hr.leave_year(t.cycle_start_month, r.from_date);
    if t.is_paid and not t.allow_negative then
      select coalesce(sum(days), 0) into v_bal from hr.leave_ledger
       where employee_id = r.employee_id and leave_type_id = r.leave_type_id and year = v_year;
      if v_bal < r.days then
        raise exception 'Not enough % balance: % day(s) left, % requested', t.name, v_bal, r.days;
      end if;
    end if;
    insert into hr.leave_ledger (org_id, employee_id, leave_type_id, year, days, kind, request_id, created_by)
    values (r.org_id, r.employee_id, r.leave_type_id, v_year, -r.days, 'leave', r.id, auth.uid());
  end if;
  update hr.leave_request
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = r.id;
  if not p_approve then perform hr._leave_resandwich(r.id); end if;   -- 0301
end $function$;

-- (grants: create or replace keeps the existing ones; the dropped-and-recreated parser is internal)
notify pgrst, 'reload schema';
