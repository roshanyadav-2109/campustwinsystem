-- 0302: payroll bank transfer files, checked before export.
--
-- WHAT IS CONFIRMED AND WHAT IS NOT (be honest in the product, too):
--   * The upload layouts of HDFC ENet, ICICI CIB, SBI CINB / YONO Business, Axis CIB and Kotak are given by each bank to its
--     logged-in corporate customers (or to the relationship manager). They are NOT published on the banks' public sites, and
--     several (ICICI, Kotak, Axis) are set up per customer. So the column layouts below are our best-documented guess and are
--     marked "unverified" on the run page: "check with your bank's sample file before first use". Nothing here claims a bank
--     has approved the layout.
--   * What public sources do confirm (used for the rules below):
--       - RTGS minimum is Rs 2,00,000 (RBI master direction on RTGS; NEFT has no minimum or maximum, 24x7):
--         https://www.rbi.org.in/Scripts/FAQView.aspx?Id=60  and https://www.rbi.org.in/Scripts/FAQView.aspx?Id=61
--       - IFSC = 11 characters: 4 letters, the digit 0, then 6 letters or digits (RBI / NPCI):
--         https://www.rbi.org.in/Scripts/FAQView.aspx?Id=23
--       - Axis Bank: one bulk file may mix Internal Fund Transfer (own-bank), RTGS and NEFT payments:
--         https://www.axisbank.com/forward-together/migrate-citi-corporate-internet-banking
--         (bulk file size limit 15 MB per template: https://www.axisbank.com/corporate/neo-by-axis-bank/neo-for-corporates)
--       - ICICI Bank: a bulk file takes up to 2,000 payments, routed as NEFT, RTGS, IMPS or cheque/DD, and the layout is
--         produced with the bank's "beneficiary file upload converter" inside CIB:
--         https://icicibank.com/corporate/faq/global-markets/corporate-internet-banking-faqs
--       - SBI: one "customised single file format" for RTGS, NEFT and direct credit pay-outs exists, but the layout is given only to
--         customers: https://www.sbi.co.in/web/business/information/transaction-banking-unit
--       - Kotak: Net Banking "Bulk Upload" accepts .csv, .xls and .txt (stated for tax payments, assumed for salary):
--         https://www.kotak.com/en/digital-banking/business-solutions/bulk-upload-facility.html
--       - Another public NEFT/RTGS CSV sample (Union Bank of India, NOT one of the banks above) shows the usual rules: no commas
--         inside a field, beneficiary name up to 40 characters, IFSC 11 characters, account up to 24 characters, amount up to 14
--         characters, file saved as CSV:
--         https://mylang.unionbankonline.co.in/InternetBankingProductDemos/Sample%20NEFT%20Format_CSV%20File.pdf
--     So the beneficiary name is cut to 35 letters/digits/space . & / ( ) - (the NEFT/RTGS message limit), which every bank accepts.
--   * HDFC: the 28-column ENet layout below (type N/R/I, beneficiary code, account, amount, name, ... IFSC ...) is the commonly
--     circulated one; the bank's own sample must still be checked.
--
-- WHAT THIS MIGRATION DOES
--   1. hr._bank_name / _bank_mode / _bank_issue: name clean-up, payment mode by amount (RTGS from 2,00,000, NEFT below; own-bank
--      IFSC prefix goes as an internal transfer for the bank formats), and the per-person check.
--   2. hr._bank_core: one builder used by bank_file, held_payout_file and the new bank_check. A person who fails a check is left
--      out of the file and listed (never silently); the bank would reject the whole file for one bad row.
--   3. hr.bank_check(run, format): the pre-export checklist for the run page (read-only; no export is logged).
--   4. bank formats: generic, hdfc, icici, sbi, axis, kotak. File text carries no comment lines (a bank would reject them).
--   5. hr.held_payout_file gets a format argument; only people who pass the checks are recorded as paid-out.

-- ============================================================ 1. helpers
create or replace function hr._bank_name(p text) returns text
language sql immutable set search_path = '' as $$
  -- plain letters, digits and space . & / ( ) -  ; anything else becomes a space; leading symbols dropped (so a cell can never
  -- start with = + - @); at most 35 characters
  select btrim(left(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9 .&/()-]', ' ', 'g'), '^[^A-Za-z0-9]+', ''), ' +', ' ', 'g')), 35))
$$;

create or replace function hr._bank_mode(p_amt numeric, p_ifsc text, p_own text) returns text
language sql immutable set search_path = '' as $$
  select case when p_own is not null and left(p_ifsc, 4) = p_own then 'IFT'
              when p_amt >= 200000 then 'RTGS' else 'NEFT' end
$$;

create or replace function hr._bank_issue(p_name text, p_acct text, p_ifsc text, p_amt numeric) returns text
language sql immutable set search_path = '' as $$
  select case when p_name = '' then 'Name has no usable letters'
              when p_ifsc is null or p_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then 'IFSC is not valid (4 letters, 0, then 6 letters or digits)'
              when p_acct is null or p_acct !~ '^[A-Z0-9]{9,18}$' then 'Account number must be 9 to 18 letters or digits'
              when p_amt is null or p_amt <= 0 then 'Amount must be above zero'
              when p_amt > 999999999.99 then 'Amount is too large for a transfer file' end
$$;

create or replace function hr._bank_own(p_fmt text) returns text
language sql immutable set search_path = '' as $$
  select case p_fmt when 'hdfc' then 'HDFC' when 'icici' then 'ICIC' when 'sbi' then 'SBIN' when 'axis' then 'UTIB' when 'kotak' then 'KKBK' end
$$;

create or replace function hr._bank_head(p_fmt text) returns text
language sql immutable set search_path = '' as $$
  select case p_fmt
    when 'generic' then 'Employee code,Beneficiary name,Account number,IFSC,Bank,Amount,Narration,Mode'
    when 'icici' then 'Payment Mode,Beneficiary Name,Beneficiary Account No,IFSC,Amount,Remarks'
    when 'sbi' then 'Payment Mode,Account Number,Beneficiary Name,IFSC,Amount,Narration'
    when 'axis' then 'Payment Mode,Beneficiary Name,Beneficiary Account Number,IFSC,Amount,Payment Details,Employee Code'
    when 'kotak' then 'Payment Mode,Beneficiary Name,Beneficiary Account Number,IFSC,Amount,Narration,Reference'
    else null end   -- hdfc: no header row
$$;

create or replace function hr._bank_line(p_fmt text, p_code text, p_name text, p_acct text, p_ifsc text, p_bank text, p_amt numeric, p_mode text, p_narr text, p_date date)
returns text language sql immutable set search_path = '' as $$
  select case p_fmt
    when 'generic' then concat_ws(',', hr._csv(p_code), p_name, p_acct, p_ifsc, hr._csv(replace(coalesce(p_bank, ''), ',', ' ')), to_char(p_amt, 'FM999999990.00'), hr._csv(p_narr), p_mode)
    -- HDFC ENet: N = NEFT, R = RTGS, I = within HDFC. Date DD/MM/YYYY. 28 columns (see header note above; unverified).
    when 'hdfc' then array_to_string(array[
        case p_mode when 'RTGS' then 'R' when 'IFT' then 'I' else 'N' end,
        left(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'), 20), p_acct, to_char(p_amt, 'FM999999990.00'), p_name,
        '', '', '', '', '', '', '',                                   -- drawee/print location, address 1-5
        '', left(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'), 20),  -- instruction ref, customer ref
        p_narr, '', '', '', '', '', '',                               -- payment details 1-7
        '', to_char(p_date, 'DD/MM/YYYY'), '', p_ifsc, '', '', ''], ',')
    when 'icici' then concat_ws(',', p_mode, p_name, p_acct, p_ifsc, to_char(p_amt, 'FM999999990.00'), hr._csv(p_narr))
    when 'sbi' then concat_ws(',', p_mode, p_acct, p_name, p_ifsc, to_char(p_amt, 'FM999999990.00'), hr._csv(p_narr))
    when 'axis' then concat_ws(',', p_mode, p_name, p_acct, p_ifsc, to_char(p_amt, 'FM999999990.00'), hr._csv(p_narr), hr._csv(p_code))
    else concat_ws(',', p_mode, p_name, p_acct, p_ifsc, to_char(p_amt, 'FM999999990.00'), hr._csv(p_narr), hr._csv(p_code)) end
$$;
revoke all on function hr._bank_name(text), hr._bank_mode(numeric, text, text), hr._bank_issue(text, text, text, numeric), hr._bank_own(text), hr._bank_head(text),
  hr._bank_line(text, text, text, text, text, text, numeric, text, text, date) from public, anon, authenticated;

-- ============================================================ 2. the builder (no role check; callers check)
-- p_kind 'run' builds from a payroll run; 'held' from released holds of an organisation (p_ref = org id as text, p_again as p_flag).
create or replace function hr._bank_core(p_kind text, p_run bigint, p_org uuid, p_fmt text, p_flag boolean, p_record boolean, p_content boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_key text; v_narr text; v_own text := hr._bank_own(p_fmt); v_head text; v_content text;
        v_n integer; v_total numeric; v_skipped jsonb; v_warn jsonb := '[]'::jsonb; v_dup integer; v_cleaned integer;
        v_today date := hr.today(); v_max integer;
begin
  v_key := hr._org_key(p_org);
  if p_kind = 'run' then
    select * into r from hr.payroll_run where id = p_run;
    v_narr := 'Salary ' || to_char(r.month, 'Mon YYYY');
  end if;
  drop table if exists pg_temp._bf;
  if p_kind = 'run' then
    create temp table _bf on commit drop as
    select s.id as sid, s.employee_id as eid, s.snapshot ->> 'code' as code, coalesce(nullif(pr.account_holder, ''), s.snapshot ->> 'name') as holder0,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc,
           pr.bank_name as bank, s.net_pay as amt, v_narr as narr
    from hr.payslip s
    join hr.employee_secret x on x.employee_id = s.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
    left join hr.employee_private pr on pr.employee_id = s.employee_id
    where s.run_id = p_run and s.net_pay > 0 and not hr._slip_held(s.id);
  else
    create temp table _bf on commit drop as
    select s.id as sid, s.employee_id as eid, s.snapshot ->> 'code' as code, coalesce(nullif(pr.account_holder, ''), s.snapshot ->> 'name') as holder0,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.bank_account_enc, v_key)), '[\s-]', '', 'g') as acct,
           regexp_replace(upper(extensions.pgp_sym_decrypt(x.ifsc_enc, v_key)), '\s', '', 'g') as ifsc,
           pr.bank_name as bank, s.net_pay as amt, 'Salary ' || to_char(s.month, 'Mon YYYY') || ' (released)' as narr
      from hr.payslip s join hr.payroll_run r2 on r2.id = s.run_id and r2.status in ('approved', 'paid')
      join hr.employee_secret x on x.employee_id = s.employee_id and x.bank_account_enc is not null and x.ifsc_enc is not null
      left join hr.employee_private pr on pr.employee_id = s.employee_id
     where s.org_id = p_org and s.net_pay > 0
       and exists (select 1 from hr.salary_hold h where h.org_id = s.org_id and h.employee_id = s.employee_id and h.from_month <= s.month
                      and h.released_on is not null and h.released_on > coalesce((r2.approved_at at time zone 'Asia/Kolkata')::date, hr.today()))
       and not exists (select 1 from hr.salary_hold h2 where h2.org_id = s.org_id and h2.employee_id = s.employee_id and h2.released_on is null and h2.from_month <= s.month)
       and (not exists (select 1 from hr.hold_payout o where o.payslip_id = s.id)
            or (p_flag and exists (select 1 from hr.hold_payout o where o.payslip_id = s.id and o.made_at > now() - interval '30 days')));
  end if;
  alter table pg_temp._bf add column holder text, add column issue text, add column mode text;
  update pg_temp._bf set holder = hr._bank_name(holder0);
  update pg_temp._bf set issue = hr._bank_issue(holder, acct, ifsc, amt), mode = hr._bank_mode(amt, ifsc, v_own);

  -- left-out list: the same reasons as before, plus the failed checks
  if p_kind = 'run' then
    select coalesce(jsonb_agg(jsonb_build_object('code', s.snapshot ->> 'code', 'name', s.snapshot ->> 'name',
             'reason', case when s.net_pay <= 0 then 'Net pay is zero'
                            when hr._slip_held(s.id) then 'Salary on hold'
                            when not exists (select 1 from pg_temp._bf b where b.sid = s.id) then 'No bank details'
                            else (select b.issue from pg_temp._bf b where b.sid = s.id) end) order by s.snapshot ->> 'code'), '[]'::jsonb)
      into v_skipped from hr.payslip s
     where s.run_id = p_run and not exists (select 1 from pg_temp._bf b where b.sid = s.id and b.issue is null);
  else
    select coalesce(jsonb_agg(jsonb_build_object('code', b.code, 'name', b.holder0, 'reason', b.issue) order by b.code), '[]'::jsonb)
      into v_skipped from pg_temp._bf b where b.issue is not null;
  end if;

  delete from pg_temp._bf where issue is not null;
  select count(*), coalesce(sum(amt), 0) into v_n, v_total from pg_temp._bf;
  select count(*) into v_dup from (select acct from pg_temp._bf group by acct having count(*) > 1) d;
  select count(*) into v_cleaned from pg_temp._bf where holder is distinct from btrim(holder0);
  if v_dup > 0 then v_warn := v_warn || to_jsonb(v_dup || ' account number(s) appear more than once in this file'); end if;
  if v_cleaned > 0 then v_warn := v_warn || to_jsonb(v_cleaned || ' name(s) were shortened to 35 plain characters (accents and symbols removed)'); end if;
  v_max := case p_fmt when 'icici' then 2000 end;
  if v_max is not null and v_n > v_max then v_warn := v_warn || to_jsonb('ICICI takes about ' || v_max || ' payments per file; this one has ' || v_n || ', split it in the bank screen'); end if;

  if p_content then
    v_head := hr._bank_head(p_fmt);
    select string_agg(hr._bank_line(p_fmt, b.code, b.holder, b.acct, b.ifsc, b.bank, b.amt, b.mode, b.narr, v_today), E'\r\n' order by b.code, b.sid) into v_content from pg_temp._bf b;
  end if;
  if p_record then
    insert into hr.hold_payout (payslip_id, org_id) select sid, p_org from pg_temp._bf on conflict do nothing;
  end if;
  return jsonb_build_object('rows', v_n, 'total', v_total, 'skipped', v_skipped, 'warnings', v_warn,
    'neft', (select count(*) from pg_temp._bf where mode = 'NEFT'), 'rtgs', (select count(*) from pg_temp._bf where mode = 'RTGS'),
    'internal', (select count(*) from pg_temp._bf where mode = 'IFT'),
    'content', case when p_content then coalesce(case when v_head is null then '' else v_head || E'\r\n' end, '') || coalesce(v_content, '') end);
end $$;
revoke all on function hr._bank_core(text, bigint, uuid, text, boolean, boolean, boolean) from public, anon, authenticated;

-- ============================================================ 3. public functions
create or replace function hr.bank_file(p_run bigint, p_format text default 'generic') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_fmt text := lower(coalesce(p_format, 'generic')); j jsonb;
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not (hr._pay_manage(r.org_id) or hr.has_role(r.org_id, 'accounts')) then raise exception 'You cannot create the bank file'; end if;
  if r.status not in ('approved', 'paid') then raise exception 'The bank file is made after the run is approved'; end if;
  if v_fmt not in ('generic', 'hdfc', 'icici', 'sbi', 'axis', 'kotak') then raise exception 'Unknown bank format'; end if;
  j := hr._bank_core('run', p_run, r.org_id, v_fmt, false, false, true);
  perform hr.log_export(r.org_id, 'bank_file', (j ->> 'rows')::int);
  return j || jsonb_build_object('filename', 'salary-' || to_char(r.month, 'YYYY-MM') || '-' || v_fmt || '.csv');
end $$;

-- the checklist shown before anyone downloads (read-only, nothing is logged as an export)
create or replace function hr.bank_check(p_run bigint, p_format text default 'generic') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r hr.payroll_run; v_fmt text := lower(coalesce(p_format, 'generic'));
begin
  select * into r from hr.payroll_run where id = p_run;
  if not found or auth.uid() is null or not (hr._pay_manage(r.org_id) or hr.has_role(r.org_id, 'accounts')) then raise exception 'You cannot see the bank file check'; end if;
  if r.status not in ('approved', 'paid') then raise exception 'The bank file is made after the run is approved'; end if;
  if v_fmt not in ('generic', 'hdfc', 'icici', 'sbi', 'axis', 'kotak') then raise exception 'Unknown bank format'; end if;
  return hr._bank_core('run', p_run, r.org_id, v_fmt, false, false, false) || jsonb_build_object('verified', false);
end $$;

drop function if exists hr.held_payout_file(uuid, boolean);
create or replace function hr.held_payout_file(p_org uuid, p_again boolean default false, p_format text default 'generic') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_fmt text := lower(coalesce(p_format, 'generic')); j jsonb;
begin
  if auth.uid() is null or not (hr._pay_manage(p_org) or hr.has_role(p_org, 'accounts')) then raise exception 'You cannot create the bank file'; end if;
  if v_fmt not in ('generic', 'hdfc', 'icici', 'sbi', 'axis', 'kotak') then raise exception 'Unknown bank format'; end if;
  j := hr._bank_core('held', null, p_org, v_fmt, coalesce(p_again, false), true, true);   -- only people who pass the checks are recorded
  perform hr.log_export(p_org, 'held_salary_file', (j ->> 'rows')::int);
  return j || jsonb_build_object('filename', 'salary-released-' || to_char(hr.today(), 'YYYY-MM-DD') || '-' || v_fmt || '.csv');
end $$;

revoke all on function hr.bank_file(bigint, text), hr.bank_check(bigint, text), hr.held_payout_file(uuid, boolean, text) from public, anon;
grant execute on function hr.bank_file(bigint, text), hr.bank_check(bigint, text), hr.held_payout_file(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
