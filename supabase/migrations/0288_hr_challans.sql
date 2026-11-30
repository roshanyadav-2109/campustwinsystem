-- Eternity HR: statutory challans and the Form 138 return file (migration 0288).
--
-- What this adds (new tables and new functions only; no existing function is replaced):
--   * hr.challan        PF (ECR challan, TRRN), ESI, Professional Tax and Labour Welfare Fund payments by month and state,
--                       and TDS challans (BSR code, challan serial, date, tax / interest / fee / penalty, minor head),
--                       each with an optional receipt in private storage.
--   * hr.challan_alloc  which TDS challan paid which person's tax for which month. This is what Form 130 Part A and the
--                       Form 138 deductee rows read. Deliberately NOT tied to hr.stat_ledger by a foreign key: posting a
--                       payroll run deletes and re-writes ledger rows, which must neither be blocked nor wipe allocations.
--                       The match with the ledger is checked when a row is saved and again when the file is made.
--   * hr.tds_deductor   deductor and responsible-person details the return needs (address, state code, PIN, e-mail,
--                       telephone, deductor type, PAN of the responsible person).
--   * hr.tds_filing     the token number of each regular statement filed (the next quarter must quote the previous one).
--   * hr.form138_file   the quarterly return in the text layout the Return Preparation Utility / FVU imports.
--   * hr.form130_part_a Form 130 Part A rows (challan details by quarter) for one person and year.
--
-- SOURCES for the Form 138 file layout (read 30 Nov 2026):
--   Official record layout, "File Format for Salary TDS File - Form Number 138 (24Q) - Q1 to Q3" (sheet title says
--   Version 1.1, the download link says 1.2, for Tax Year 2026-27 onwards), published by Protean (TIN-NSDL):
--     https://tinpan.proteantech.in/downloads/e-tds/Form%20Number%20138-24Q%20-%20Q1%20to%20Q3_22072026.xlsx
--   Official sample file (Q1 to Q3): https://tinpan.proteantech.in/downloads/e-tds/138RQ1.txt
--   Download page listing both (and RPU 1.2 / FVU 1.2 for tax year 2026-27 onward):
--     https://tinpan.proteantech.in/downloads/e-tds/eTDS-download-regular.html
--   The Form 138 return itself: https://www.incometaxindia.gov.in/documents/d/guest/fn-138
-- Layout used: ASCII text, '^' between fields, every line ends CR LF (including the last), records
--   FH (18 fields) / BH (72) / CD (30) / DD (45); no SD (salary detail) records in Q1 to Q3.
--   Section code 1002 (employees other than government), minor head 200, mode of payment C (challan).
-- NOT BUILT: the Quarter 4 layout. The Protean page says "File Format for Form Number 138 Q4 Version 1.0 (Expected to be
--   released soon)". Q4 carries the yearly salary-detail records, so hr.form138_file answers "not available" for Q4 and
--   the existing hr.form138_data (data to key in) stays the route for Q4 until the official Q4 format is published.
-- Format points a chartered accountant should check are listed in the report that came with this migration and in the
--   'notes' that hr.form138_file returns.

begin;

-- ============================================================ tables
create table if not exists hr.challan (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  kind         text not null check (kind in ('pf', 'esi', 'pt', 'lwf', 'tds')),
  period       date check (period is null or period = date_trunc('month', period)::date),    -- wage month (pf, esi, pt, lwf)
  fy_start     date check (fy_start is null or (extract(month from fy_start) = 4 and extract(day from fy_start) = 1)),   -- tds: the return it belongs to
  quarter      integer check (quarter is null or quarter between 1 and 4),
  state        text,                                                                       -- pt, lwf
  paid_on      date not null,
  amount       numeric(14,2) not null check (amount > 0),                                    -- everything paid on this challan
  tax_amt      numeric(14,2) not null default 0 check (tax_amt >= 0),                        -- tds: income tax part
  interest_amt numeric(14,2) not null default 0 check (interest_amt >= 0),
  fee_amt      numeric(14,2) not null default 0 check (fee_amt >= 0),
  penalty_amt  numeric(14,2) not null default 0 check (penalty_amt >= 0),
  minor_head   text check (minor_head is null or minor_head in ('100', '200', '400')),      -- tds: 200 payable by taxpayer, 400 regular assessment, 100 advance tax
  bsr_code     text check (bsr_code is null or bsr_code ~ '^[0-9]{7}$'),
  serial_no    text check (serial_no is null or serial_no ~ '^[0-9]{1,5}$'),
  trrn         text check (trrn is null or trrn ~ '^[0-9]{13}$'),                            -- pf: ECR temporary return reference number
  challan_no   text check (challan_no is null or char_length(challan_no) between 1 and 40),  -- esi: ESIC challan number
  ref_no       text check (ref_no is null or char_length(ref_no) <= 60),                     -- pt, lwf: receipt / GRN number
  note         text check (note is null or char_length(note) <= 300),
  receipt_key  text,
  receipt_type text,
  receipt_name text check (receipt_name is null or char_length(receipt_name) <= 200),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  void_at      timestamptz,
  void_by      uuid,
  void_reason  text check (void_reason is null or char_length(void_reason) <= 300),
  unique (org_id, id),
  constraint challan_pf check (kind <> 'pf' or (period is not null and trrn is not null)),
  constraint challan_esi check (kind <> 'esi' or (period is not null and challan_no is not null)),
  constraint challan_state check (kind not in ('pt', 'lwf') or (period is not null and state is not null)),
  constraint challan_tds check (kind <> 'tds' or (
    fy_start is not null and quarter is not null and bsr_code is not null and serial_no is not null and minor_head is not null
    and amount = tax_amt + interest_amt + fee_amt + penalty_amt
    and tax_amt = trunc(tax_amt) and interest_amt = trunc(interest_amt) and fee_amt = trunc(fee_amt) and penalty_amt = trunc(penalty_amt)))
);
create unique index if not exists challan_tds_unique on hr.challan (org_id, bsr_code, paid_on, serial_no) where kind = 'tds' and void_at is null;
create unique index if not exists challan_pf_unique on hr.challan (org_id, trrn) where kind = 'pf' and void_at is null;
create unique index if not exists challan_esi_unique on hr.challan (org_id, challan_no) where kind = 'esi' and void_at is null;
create index if not exists challan_by_kind on hr.challan (org_id, kind, paid_on desc);

-- One row per challan, person and salary month: how much of that person's tax for that month this challan paid.
create table if not exists hr.challan_alloc (
  org_id      uuid not null,
  challan_id  bigint not null,
  employee_id bigint not null,
  month       date not null check (month = date_trunc('month', month)::date),
  amount      numeric(14,2) not null check (amount > 0),
  deducted_on date not null,
  created_at  timestamptz not null default now(),
  primary key (challan_id, employee_id, month),
  foreign key (org_id, challan_id) references hr.challan (org_id, id) on delete cascade,
  foreign key (org_id, employee_id) references hr.employee (org_id, id) on delete cascade
);
create index if not exists challan_alloc_person on hr.challan_alloc (org_id, employee_id, month);

-- Deductor and responsible-person details the return needs (the PAN of the responsible person is kept as typed; it is
-- the employer's own officer, not an employee).
create table if not exists hr.tds_deductor (
  org_id            uuid primary key references core.organisation(id) on delete cascade,
  deductor_type     text check (deductor_type is null or deductor_type in ('A','S','D','E','G','H','L','N','K','M','P','T','J','B','Q','F')),
  addr1             text check (addr1 is null or char_length(addr1) <= 25),
  addr2             text check (addr2 is null or char_length(addr2) <= 25),
  addr3             text check (addr3 is null or char_length(addr3) <= 25),
  addr4             text check (addr4 is null or char_length(addr4) <= 25),
  addr5             text check (addr5 is null or char_length(addr5) <= 25),
  state             text,
  pincode           text check (pincode is null or pincode ~ '^[0-9]{6}$'),
  email             text check (email is null or email ~ '^[^@ ^]+@[^@ ^]+\.[^@ ^]+$'),
  phone             text check (phone is null or phone ~ '^[0-9]{6,10}$'),
  resp_name         text check (resp_name is null or char_length(resp_name) <= 75),
  resp_designation  text check (resp_designation is null or char_length(resp_designation) <= 20),
  resp_pan          text check (resp_pan is null or resp_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  resp_addr1        text check (resp_addr1 is null or char_length(resp_addr1) <= 25),
  resp_addr2        text check (resp_addr2 is null or char_length(resp_addr2) <= 25),
  resp_state        text,
  resp_pincode      text check (resp_pincode is null or resp_pincode ~ '^[0-9]{6}$'),
  resp_email        text check (resp_email is null or resp_email ~ '^[^@ ^]+@[^@ ^]+\.[^@ ^]+$'),
  resp_phone        text check (resp_phone is null or resp_phone ~ '^[0-9]{6,10}$'),
  gstin             text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'),
  updated_at        timestamptz not null default now()
);

-- The token number the department gave a regular statement; the next quarter's file quotes the previous one.
create table if not exists hr.tds_filing (
  org_id    uuid not null references core.organisation(id) on delete cascade,
  fy_start  date not null check (extract(month from fy_start) = 4 and extract(day from fy_start) = 1),
  quarter   integer not null check (quarter between 1 and 4),
  token_no  text not null check (token_no ~ '^[0-9]{15}$'),
  filed_on  date,
  updated_at timestamptz not null default now(),
  primary key (org_id, fy_start, quarter)
);

-- Closed to everyone but the system: every read and write goes through the functions below.
do $r$
declare t text;
begin
  foreach t in array array['challan', 'challan_alloc', 'tds_deductor', 'tds_filing'] loop
    execute format('alter table hr.%I enable row level security', t);
    execute format('revoke all on hr.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on hr.%I to service_role', t);
    if to_regprocedure('hr.attach_write_guard(regclass)') is not null then perform hr.attach_write_guard(format('hr.%I', t)::regclass); end if;
    if to_regprocedure('hr.attach_audit(regclass)') is not null then perform hr.attach_audit(format('hr.%I', t)::regclass); end if;
  end loop;
end $r$;
create sequence if not exists hr.form138_file_seq;
revoke all on sequence hr.form138_file_seq from public, anon, authenticated;

-- ============================================================ helpers
-- Accounts, payroll and the HR head record and read challans (or the system itself).
create or replace function hr._challan_ok(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is null or hr.has_role(p_org, 'payroll') or hr.has_role(p_org, 'hr_head') or hr.has_role(p_org, 'accounts')
$$;

-- Quarter (1 to 4) of a salary month.
create or replace function hr._fy_quarter(p_month date) returns integer
language sql immutable set search_path = '' as $$
  select ((extract(month from p_month)::int + 8) % 12) / 3 + 1
$$;

-- The numeric state codes the return uses (Annexure 1 of the official file format; 08 is not used).
create or replace function hr._f138_state(p_state text) returns text
language sql immutable set search_path = '' as $$
  select case p_state
    when 'Andaman and Nicobar Islands' then '01' when 'Andhra Pradesh' then '02' when 'Arunachal Pradesh' then '03'
    when 'Assam' then '04' when 'Bihar' then '05' when 'Chandigarh' then '06'
    when 'Dadra and Nagar Haveli and Daman and Diu' then '07' when 'Delhi' then '09' when 'Goa' then '10'
    when 'Gujarat' then '11' when 'Haryana' then '12' when 'Himachal Pradesh' then '13' when 'Jammu and Kashmir' then '14'
    when 'Karnataka' then '15' when 'Kerala' then '16' when 'Lakshadweep' then '17' when 'Madhya Pradesh' then '18'
    when 'Maharashtra' then '19' when 'Manipur' then '20' when 'Meghalaya' then '21' when 'Mizoram' then '22'
    when 'Nagaland' then '23' when 'Odisha' then '24' when 'Puducherry' then '25' when 'Punjab' then '26'
    when 'Rajasthan' then '27' when 'Sikkim' then '28' when 'Tamil Nadu' then '29' when 'Tripura' then '30'
    when 'Uttar Pradesh' then '31' when 'West Bengal' then '32' when 'Chhattisgarh' then '33' when 'Uttarakhand' then '34'
    when 'Jharkhand' then '35' when 'Telangana' then '36' when 'Ladakh' then '37' end
$$;

-- Text for a field: printable ASCII only, no '^', cut to the field size.
create or replace function hr._f138_txt(p_text text, p_len integer) returns text
language sql immutable set search_path = '' as $$
  select left(btrim(regexp_replace(coalesce(p_text, ''), '[^ -~]|\^', '', 'g')), p_len)
$$;
create or replace function hr._f138_amt(p_amount numeric) returns text
language sql immutable set search_path = '' as $$
  select to_char(round(coalesce(p_amount, 0), 2), 'FM999999999999990.00')
$$;
-- One record: p_vals maps a field position ("3") to its text; unset positions stay empty; fields join with '^'.
create or replace function hr._f138_rec(p_len integer, p_vals jsonb) returns text
language sql immutable set search_path = '' as $$
  select array_to_string(array(select coalesce(p_vals ->> g::text, '') from generate_series(1, p_len) g order by g), '^')
$$;

-- ============================================================ deductor details and filing tokens
create or replace function hr.get_tds_deductor(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr._challan_ok(p_org) then raise exception 'You cannot open statutory details'; end if;
  return coalesce((select to_jsonb(d) - 'org_id' from hr.tds_deductor d where d.org_id = p_org), '{}'::jsonb);
end $$;

create or replace function hr.save_tds_deductor(p_org uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb := '{}'::jsonb; keys text[] := array['deductor_type','addr1','addr2','addr3','addr4','addr5','state','pincode','email','phone',
  'resp_name','resp_designation','resp_pan','resp_addr1','resp_addr2','resp_state','resp_pincode','resp_email','resp_phone','gstin'];
begin
  if not hr._stat_write_ok(p_org) then raise exception 'You cannot change these details'; end if;
  foreach k in array keys loop
    if p_data ? k then v := v || jsonb_build_object(k, nullif(btrim(p_data ->> k), '')); end if;
  end loop;
  if v ->> 'state' is not null and not ((v ->> 'state') = any (hr.states())) then raise exception 'Choose the deductor state from the list'; end if;
  if v ->> 'resp_state' is not null and not ((v ->> 'resp_state') = any (hr.states())) then raise exception 'Choose the responsible person''s state from the list'; end if;
  if v ? 'resp_pan' and v ->> 'resp_pan' is not null then v := v || jsonb_build_object('resp_pan', upper(v ->> 'resp_pan')); end if;
  if v ? 'gstin' and v ->> 'gstin' is not null then v := v || jsonb_build_object('gstin', upper(v ->> 'gstin')); end if;
  insert into hr.tds_deductor (org_id) values (p_org) on conflict do nothing;
  update hr.tds_deductor d set
    deductor_type = case when v ? 'deductor_type' then v ->> 'deductor_type' else d.deductor_type end,
    addr1 = case when v ? 'addr1' then v ->> 'addr1' else d.addr1 end, addr2 = case when v ? 'addr2' then v ->> 'addr2' else d.addr2 end,
    addr3 = case when v ? 'addr3' then v ->> 'addr3' else d.addr3 end, addr4 = case when v ? 'addr4' then v ->> 'addr4' else d.addr4 end,
    addr5 = case when v ? 'addr5' then v ->> 'addr5' else d.addr5 end, state = case when v ? 'state' then v ->> 'state' else d.state end,
    pincode = case when v ? 'pincode' then v ->> 'pincode' else d.pincode end, email = case when v ? 'email' then v ->> 'email' else d.email end,
    phone = case when v ? 'phone' then v ->> 'phone' else d.phone end,
    resp_name = case when v ? 'resp_name' then v ->> 'resp_name' else d.resp_name end,
    resp_designation = case when v ? 'resp_designation' then v ->> 'resp_designation' else d.resp_designation end,
    resp_pan = case when v ? 'resp_pan' then v ->> 'resp_pan' else d.resp_pan end,
    resp_addr1 = case when v ? 'resp_addr1' then v ->> 'resp_addr1' else d.resp_addr1 end,
    resp_addr2 = case when v ? 'resp_addr2' then v ->> 'resp_addr2' else d.resp_addr2 end,
    resp_state = case when v ? 'resp_state' then v ->> 'resp_state' else d.resp_state end,
    resp_pincode = case when v ? 'resp_pincode' then v ->> 'resp_pincode' else d.resp_pincode end,
    resp_email = case when v ? 'resp_email' then v ->> 'resp_email' else d.resp_email end,
    resp_phone = case when v ? 'resp_phone' then v ->> 'resp_phone' else d.resp_phone end,
    gstin = case when v ? 'gstin' then v ->> 'gstin' else d.gstin end,
    updated_at = now()
  where d.org_id = p_org;
end $$;

-- Records (or, with an empty token, forgets) the token number of a regular statement.
create or replace function hr.save_tds_filing(p_org uuid, p_fy date, p_quarter integer, p_token text, p_filed_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not hr._challan_ok(p_org) then raise exception 'You cannot record filings'; end if;
  if p_quarter not between 1 and 4 then raise exception 'Quarter must be 1 to 4'; end if;
  if coalesce(btrim(p_token), '') = '' then
    delete from hr.tds_filing where org_id = p_org and fy_start = p_fy and quarter = p_quarter;
  else
    insert into hr.tds_filing (org_id, fy_start, quarter, token_no, filed_on) values (p_org, p_fy, p_quarter, btrim(p_token), p_filed_on)
    on conflict (org_id, fy_start, quarter) do update set token_no = excluded.token_no, filed_on = excluded.filed_on, updated_at = now();
  end if;
end $$;

-- ============================================================ challans
-- p_data: kind, period (a day in the wage month), fy_start + quarter + bsr_code + serial_no + minor_head + tax_amt +
-- interest_amt + fee_amt + penalty_amt (tds), state (pt, lwf), paid_on, amount, trrn (pf), challan_no (esi), ref_no, note.
create or replace function hr.save_challan(p_org uuid, p_id bigint, p_data jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c hr.challan; v_kind text; v_period date; v_paid date; v_amt numeric; v_tax numeric := 0; v_int numeric := 0; v_fee numeric := 0; v_pen numeric := 0;
        v_fy date; v_q int; v_state text; v_id bigint; v_alloc numeric;
begin
  if not hr._challan_ok(p_org) then raise exception 'You cannot record challans'; end if;
  if p_id is not null then
    select * into c from hr.challan where id = p_id and org_id = p_org for update;
    if not found then raise exception 'Challan not found'; end if;
    if c.void_at is not null then raise exception 'A cancelled challan cannot be changed'; end if;
    v_kind := c.kind;
  else
    v_kind := p_data ->> 'kind';
  end if;
  if v_kind is null or v_kind not in ('pf', 'esi', 'pt', 'lwf', 'tds') then raise exception 'Choose the kind of challan'; end if;
  v_paid := nullif(p_data ->> 'paid_on', '')::date;
  if v_paid is null then raise exception 'Enter the date of payment'; end if;
  if v_paid > hr.today() then raise exception 'The date of payment cannot be in the future'; end if;
  v_period := nullif(p_data ->> 'period', '')::date;
  if v_period is not null then v_period := date_trunc('month', v_period)::date; end if;
  v_state := nullif(btrim(p_data ->> 'state'), '');
  if v_kind not in ('pt', 'lwf') then v_state := null; end if;
  if v_kind = 'tds' then v_period := null; end if;
  if v_kind in ('pt', 'lwf') and (v_state is null or not (v_state = any (hr.states()))) then raise exception 'Choose the state'; end if;
  if v_kind in ('pf', 'esi', 'pt', 'lwf') and v_period is null then raise exception 'Choose the wage month this payment is for'; end if;

  if v_kind = 'tds' then
    v_tax := coalesce(nullif(p_data ->> 'tax_amt', '')::numeric, 0); v_int := coalesce(nullif(p_data ->> 'interest_amt', '')::numeric, 0);
    v_fee := coalesce(nullif(p_data ->> 'fee_amt', '')::numeric, 0); v_pen := coalesce(nullif(p_data ->> 'penalty_amt', '')::numeric, 0);
    if least(v_tax, v_int, v_fee, v_pen) < 0 or v_tax <> trunc(v_tax) or v_int <> trunc(v_int) or v_fee <> trunc(v_fee) or v_pen <> trunc(v_pen) then
      raise exception 'Tax, interest, fee and penalty on a challan are whole rupees';
    end if;
    v_amt := v_tax + v_int + v_fee + v_pen;
    v_fy := nullif(p_data ->> 'fy_start', '')::date; v_q := nullif(p_data ->> 'quarter', '')::int;
    if v_fy is null or extract(month from v_fy) <> 4 or extract(day from v_fy) <> 1 then raise exception 'Choose the year the return belongs to'; end if;
    if v_q is null or v_q not between 1 and 4 then raise exception 'Choose the quarter the return belongs to'; end if;
    if coalesce(p_data ->> 'bsr_code', '') !~ '^[0-9]{7}$' then raise exception 'The BSR code is 7 digits'; end if;
    if coalesce(p_data ->> 'serial_no', '') !~ '^[0-9]{1,5}$' then raise exception 'The challan serial number is up to 5 digits'; end if;
    if coalesce(p_data ->> 'minor_head', '200') not in ('100', '200', '400') then raise exception 'Minor head must be 200, 400 or 100'; end if;
  else
    v_amt := nullif(p_data ->> 'amount', '')::numeric;
  end if;
  if v_amt is null or v_amt <= 0 then raise exception 'Enter the amount paid'; end if;
  if v_kind = 'pf' and coalesce(p_data ->> 'trrn', '') !~ '^[0-9]{13}$' then raise exception 'The TRRN is 13 digits'; end if;
  if v_kind = 'esi' and coalesce(btrim(p_data ->> 'challan_no'), '') = '' then raise exception 'Enter the ESIC challan number'; end if;

  if p_id is null then
    insert into hr.challan (org_id, kind, period, fy_start, quarter, state, paid_on, amount, tax_amt, interest_amt, fee_amt, penalty_amt, minor_head,
                            bsr_code, serial_no, trrn, challan_no, ref_no, note)
    values (p_org, v_kind, v_period, v_fy, v_q, v_state, v_paid, v_amt, v_tax, v_int, v_fee, v_pen,
            case when v_kind = 'tds' then coalesce(p_data ->> 'minor_head', '200') end,
            case when v_kind = 'tds' then p_data ->> 'bsr_code' end, case when v_kind = 'tds' then p_data ->> 'serial_no' end,
            case when v_kind = 'pf' then p_data ->> 'trrn' end, case when v_kind = 'esi' then btrim(p_data ->> 'challan_no') end,
            nullif(btrim(p_data ->> 'ref_no'), ''), nullif(btrim(p_data ->> 'note'), ''))
    returning id into v_id;
  else
    if v_kind = 'tds' then
      select coalesce(sum(amount), 0) into v_alloc from hr.challan_alloc where challan_id = p_id;
      if v_tax < v_alloc then raise exception 'The tax on this challan (%) is less than what is already allocated to people (%)', v_tax, v_alloc; end if;
      if (c.fy_start, c.quarter) is distinct from (v_fy, v_q) and v_alloc > 0 then raise exception 'Take the people off this challan before moving it to another quarter'; end if;
    end if;
    update hr.challan set period = v_period, fy_start = v_fy, quarter = v_q, state = v_state, paid_on = v_paid, amount = v_amt, tax_amt = v_tax,
      interest_amt = v_int, fee_amt = v_fee, penalty_amt = v_pen,
      minor_head = case when v_kind = 'tds' then coalesce(p_data ->> 'minor_head', '200') end,
      bsr_code = case when v_kind = 'tds' then p_data ->> 'bsr_code' end, serial_no = case when v_kind = 'tds' then p_data ->> 'serial_no' end,
      trrn = case when v_kind = 'pf' then p_data ->> 'trrn' end, challan_no = case when v_kind = 'esi' then btrim(p_data ->> 'challan_no') end,
      ref_no = nullif(btrim(p_data ->> 'ref_no'), ''), note = nullif(btrim(p_data ->> 'note'), ''), updated_at = now()
    where id = p_id;
    v_id := p_id;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'That challan is already recorded';
end $$;

-- Cancels a challan (it is kept, marked, and its people are released so another challan can take them).
create or replace function hr.void_challan(p_challan bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.challan;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.void_at is not null then return; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'Say why the challan is cancelled'; end if;
  delete from hr.challan_alloc where challan_id = p_challan;
  update hr.challan set void_at = now(), void_by = auth.uid(), void_reason = left(btrim(p_reason), 300), updated_at = now() where id = p_challan;
end $$;

-- ============================================================ allocation of TDS challans to people
-- Puts one person's tax for one month (all or part of it) on a challan; amount 0 takes it off.
create or replace function hr.set_challan_alloc(p_challan bigint, p_employee bigint, p_month date, p_amount numeric, p_deducted_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c hr.challan; m1 date := date_trunc('month', p_month)::date; q1 date; v_led numeric; v_other numeric; v_mine numeric; v_ded date;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.kind <> 'tds' then raise exception 'Only a TDS challan is allocated to people'; end if;
  if c.void_at is not null then raise exception 'A cancelled challan cannot be changed'; end if;
  if coalesce(p_amount, 0) <= 0 then
    delete from hr.challan_alloc where challan_id = p_challan and employee_id = p_employee and month = m1;
    return;
  end if;
  if p_amount <> round(p_amount, 2) then raise exception 'Amounts are in rupees and paise'; end if;
  q1 := (c.fy_start + make_interval(months => (c.quarter - 1) * 3))::date;
  if m1 < q1 or m1 >= (q1 + interval '3 months')::date then raise exception 'That month is outside the quarter this challan belongs to'; end if;
  select tds into v_led from hr.stat_ledger where org_id = c.org_id and employee_id = p_employee and month = m1;
  if v_led is null or v_led <= 0 then raise exception 'No tax was deducted for this person in that month'; end if;
  select coalesce(sum(amount), 0) into v_other from hr.challan_alloc where org_id = c.org_id and employee_id = p_employee and month = m1 and challan_id <> p_challan;
  if v_other + p_amount > v_led then raise exception 'More than the tax deducted: % was deducted, % is already on other challans', v_led, v_other; end if;
  select coalesce(sum(amount), 0) into v_mine from hr.challan_alloc where challan_id = p_challan and not (employee_id = p_employee and month = m1);
  if v_mine + p_amount > c.tax_amt then raise exception 'More than the tax on this challan (%)', c.tax_amt; end if;
  v_ded := coalesce(p_deducted_on, (m1 + interval '1 month' - interval '1 day')::date);
  if v_ded < q1 or v_ded >= (q1 + interval '3 months')::date then raise exception 'The date of deduction must fall in the quarter'; end if;
  insert into hr.challan_alloc (org_id, challan_id, employee_id, month, amount, deducted_on)
  values (c.org_id, p_challan, p_employee, m1, p_amount, v_ded)
  on conflict (challan_id, employee_id, month) do update set amount = excluded.amount, deducted_on = excluded.deducted_on;
end $$;

-- Puts a whole month's still-unallocated tax on a challan in one go (everybody, or the people listed).
-- All or nothing: if the challan cannot take all of it, nothing is changed and the shortfall is reported.
create or replace function hr.allocate_challan_month(p_challan bigint, p_month date, p_employees bigint[] default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c hr.challan; m1 date := date_trunc('month', p_month)::date; q1 date; v_cap numeric; v_need numeric; v_n int; v_ded date;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.kind <> 'tds' then raise exception 'Only a TDS challan is allocated to people'; end if;
  if c.void_at is not null then raise exception 'A cancelled challan cannot be changed'; end if;
  q1 := (c.fy_start + make_interval(months => (c.quarter - 1) * 3))::date;
  if m1 < q1 or m1 >= (q1 + interval '3 months')::date then raise exception 'That month is outside the quarter this challan belongs to'; end if;
  v_ded := (m1 + interval '1 month' - interval '1 day')::date;
  select c.tax_amt - coalesce(sum(amount), 0) into v_cap from hr.challan_alloc where challan_id = p_challan;
  create temp table if not exists _alloc_need (employee_id bigint, need numeric) on commit drop;
  delete from _alloc_need;
  insert into _alloc_need
    select l.employee_id, l.tds - coalesce((select sum(a.amount) from hr.challan_alloc a where a.org_id = l.org_id and a.employee_id = l.employee_id and a.month = l.month), 0)
    from hr.stat_ledger l
    where l.org_id = c.org_id and l.month = m1 and l.tds > 0 and (p_employees is null or l.employee_id = any (p_employees));
  delete from _alloc_need where need <= 0;
  select coalesce(sum(need), 0), count(*) into v_need, v_n from _alloc_need;
  if v_n = 0 then return jsonb_build_object('people', 0, 'amount', 0); end if;
  if v_need > v_cap then
    raise exception 'This challan has room for % but % of tax for that month is not yet on a challan. Raise the challan amount, or choose people one by one.', v_cap, v_need;
  end if;
  insert into hr.challan_alloc (org_id, challan_id, employee_id, month, amount, deducted_on)
    select c.org_id, p_challan, n.employee_id, m1, n.need, v_ded from _alloc_need n
  on conflict (challan_id, employee_id, month) do update set amount = hr.challan_alloc.amount + excluded.amount;
  return jsonb_build_object('people', v_n, 'amount', v_need);
end $$;

-- ============================================================ reads
create or replace function hr.challans_list(p_org uuid, p_kind text default null, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not hr._challan_ok(p_org) then raise exception 'You cannot open challans'; end if;
  return coalesce((select jsonb_agg(x order by x.paid_on desc, x.id desc) from (
    select c.id, c.kind, c.period, c.fy_start, c.quarter, c.state, c.paid_on, c.amount, c.tax_amt, c.minor_head, c.bsr_code, c.serial_no, c.trrn, c.challan_no, c.ref_no,
           c.note, (c.receipt_key is not null) as has_receipt, (c.void_at is not null) as void,
           (select coalesce(sum(a.amount), 0) from hr.challan_alloc a where a.challan_id = c.id) as allocated
    from hr.challan c
    where c.org_id = p_org and (p_kind is null or c.kind = p_kind) and (p_from is null or c.paid_on >= p_from) and (p_to is null or c.paid_on <= p_to)
    order by c.paid_on desc, c.id desc limit 500) x), '[]'::jsonb);
end $$;

create or replace function hr.challan_get(p_challan bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c hr.challan;
begin
  select * into c from hr.challan where id = p_challan;
  if not found or not hr._challan_ok(c.org_id) then return null; end if;
  return to_jsonb(c) - 'receipt_key' - 'created_by' - 'void_by' || jsonb_build_object(
    'has_receipt', c.receipt_key is not null,
    'allocated', (select coalesce(sum(a.amount), 0) from hr.challan_alloc a where a.challan_id = c.id),
    'allocations', coalesce((select jsonb_agg(jsonb_build_object('employee_id', a.employee_id, 'code', e.code, 'name', e.full_name, 'month', a.month,
        'amount', a.amount, 'deducted_on', a.deducted_on, 'tax_deducted', l.tds) order by a.month, e.code)
      from hr.challan_alloc a join hr.employee e on e.org_id = a.org_id and e.id = a.employee_id
      left join hr.stat_ledger l on l.org_id = a.org_id and l.employee_id = a.employee_id and l.month = a.month
      where a.challan_id = c.id), '[]'::jsonb));
end $$;

-- A quarter at a glance: per month the tax deducted, the part on challans, the people still not on a challan; the
-- challans of the quarter; the token numbers on record.
create or replace function hr.tds_quarter(p_org uuid, p_fy date, p_quarter integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q1 date;
begin
  if not hr._challan_ok(p_org) then raise exception 'You cannot open challans'; end if;
  if p_quarter not between 1 and 4 then raise exception 'Quarter must be 1 to 4'; end if;
  q1 := (p_fy + make_interval(months => (p_quarter - 1) * 3))::date;
  return jsonb_build_object(
    'months', (select jsonb_agg(jsonb_build_object('month', m.mm, 'deducted', coalesce(l.t, 0), 'people', coalesce(l.n, 0),
                  'allocated', coalesce(a.t, 0), 'people_open', coalesce(o.n, 0)) order by m.mm)
               from (select (q1 + make_interval(months => g))::date as mm from generate_series(0, 2) g) m
               left join (select month, sum(tds) t, count(*) filter (where tds > 0) n from hr.stat_ledger where org_id = p_org and month >= q1 and month < (q1 + interval '3 months')::date group by month) l on l.month = m.mm
               left join (select month, sum(amount) t from hr.challan_alloc where org_id = p_org and month >= q1 and month < (q1 + interval '3 months')::date group by month) a on a.month = m.mm
               left join (select s.month, count(*) n from hr.stat_ledger s
                          where s.org_id = p_org and s.month >= q1 and s.month < (q1 + interval '3 months')::date and s.tds >
                                coalesce((select sum(x.amount) from hr.challan_alloc x where x.org_id = s.org_id and x.employee_id = s.employee_id and x.month = s.month), 0)
                          group by s.month) o on o.month = m.mm),
    'challans', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'bsr_code', c.bsr_code, 'serial_no', c.serial_no, 'paid_on', c.paid_on, 'tax_amt', c.tax_amt,
                  'amount', c.amount, 'allocated', coalesce((select sum(a.amount) from hr.challan_alloc a where a.challan_id = c.id), 0), 'has_receipt', c.receipt_key is not null) order by c.paid_on, c.id)
               from hr.challan c where c.org_id = p_org and c.kind = 'tds' and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter), '[]'::jsonb),
    'filings', coalesce((select jsonb_agg(jsonb_build_object('quarter', f.quarter, 'token_no', f.token_no, 'filed_on', f.filed_on) order by f.quarter)
               from hr.tds_filing f where f.org_id = p_org and f.fy_start = p_fy), '[]'::jsonb));
end $$;

-- ============================================================ receipts (private storage keys never leave the database except to the opener)
create or replace function hr.set_challan_receipt(p_challan bigint, p_key text, p_type text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare c hr.challan;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  if c.void_at is not null then raise exception 'A cancelled challan cannot be changed'; end if;
  if p_key is null or left(p_key, length('hr/' || c.org_id || '/challan/' || c.id || '/')) <> 'hr/' || c.org_id || '/challan/' || c.id || '/' then
    raise exception 'That file does not belong to this challan';
  end if;
  update hr.challan set receipt_key = p_key, receipt_type = p_type, receipt_name = left(nullif(btrim(p_name), ''), 200), updated_at = now() where id = p_challan;
  return c.receipt_key;     -- the earlier file (if any), for the app to delete from storage
end $$;

create or replace function hr.clear_challan_receipt(p_challan bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare c hr.challan;
begin
  select * into c from hr.challan where id = p_challan for update;
  if not found or not hr._challan_ok(c.org_id) then raise exception 'Challan not found'; end if;
  update hr.challan set receipt_key = null, receipt_type = null, receipt_name = null, updated_at = now() where id = p_challan;
  return c.receipt_key;
end $$;

create or replace function hr.challan_receipt(p_challan bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c hr.challan;
begin
  select * into c from hr.challan where id = p_challan;
  if not found or not hr._challan_ok(c.org_id) or c.receipt_key is null then return null; end if;
  perform hr.log_view(c.org_id, 'challan_receipt', p_challan::text, null);
  return jsonb_build_object('key', c.receipt_key, 'type', c.receipt_type, 'name', coalesce(c.receipt_name, 'Challan receipt'));
end $$;

-- ============================================================ Form 130 Part A
-- Challan details by quarter for one person and year: what Part A of the certificate shows. The person themself, payroll,
-- the HR head and accounts may open it. It carries no PAN.
create or replace function hr.form130_part_a(p_org uuid, p_employee bigint, p_fy date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (hr._challan_ok(p_org) or hr.can_see_pay(p_org, p_employee)) or not exists (select 1 from hr.employee where org_id = p_org and id = p_employee) then
    raise exception 'You cannot open this certificate';
  end if;
  return jsonb_build_object('fy_start', p_fy, 'quarters', (
    select jsonb_agg(jsonb_build_object(
      'quarter', q.n,
      'tax_deducted', coalesce((select sum(l.tds) from hr.stat_ledger l where l.org_id = p_org and l.employee_id = p_employee
                                and l.month >= q.q1 and l.month < (q.q1 + interval '3 months')::date), 0),
      'tax_on_challans', coalesce((select sum(a.amount) from hr.challan_alloc a where a.org_id = p_org and a.employee_id = p_employee
                                   and a.month >= q.q1 and a.month < (q.q1 + interval '3 months')::date), 0),
      'deposits', coalesce((select jsonb_agg(jsonb_build_object('bsr_code', d.bsr_code, 'serial_no', d.serial_no, 'paid_on', d.paid_on, 'amount', d.amt,
                                 'minor_head', d.minor_head, 'months', d.months) order by d.paid_on, d.cid)
                  from (select c.id as cid, c.bsr_code, c.serial_no, c.paid_on, c.minor_head, sum(a.amount) as amt, jsonb_agg(distinct a.month) as months
                        from hr.challan_alloc a join hr.challan c on c.org_id = a.org_id and c.id = a.challan_id
                        where a.org_id = p_org and a.employee_id = p_employee and a.month >= q.q1 and a.month < (q.q1 + interval '3 months')::date and c.void_at is null
                        group by c.id, c.bsr_code, c.serial_no, c.paid_on, c.minor_head) d), '[]'::jsonb))
      order by q.n)
    from (select g as n, (p_fy + make_interval(months => (g - 1) * 3))::date as q1 from generate_series(1, 4) g) q));
end $$;

-- ============================================================ Form 138 file
-- The quarterly return on salary in the layout the Return Preparation Utility imports (see the sources at the top).
-- Returns { available, ready, file, problems[], warnings[], notes[], counts, totals }. 'ready' is true only when no
-- problem was found; the file is still returned when it is not ready, so it can be looked at. p_created and p_seq exist
-- only so tests can fix the two values that change on every call (file creation date, file sequence number).
create or replace function hr.form138_file(p_org uuid, p_fy date, p_quarter integer, p_created date default null, p_seq bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ss hr.stat_setting; dd hr.tds_deductor; v_name text; q1 date; q2 date; kk text; v_problems text[] := '{}'; v_warn text[] := '{}';
  v_notes text[] := array[
    'Built to the official Form 138 (Q1 to Q3) file format, version 1.1/1.2 of 22 July 2026. Not yet run through the department''s validation utility (FVU); do that with the .csi file from the TIN site before uploading.',
    'Section code 1002 (employees other than government) is used for every person. Mode of payment is by challan (C). The amount paid is the gross of the salary month.',
    'The date of deduction and of payment is taken as the last day of the salary month unless changed on the challan.'];
  v_today date := hr.today(); v_ncd int; v_ndd int; v_total numeric; v_dep numeric; v_ded numeric; v_prev text; v_lines text[]; v_head text[]; v_file text; v_seq bigint;
  v_tax_ay text; v_tax_ty text; r record;
begin
  if not hr._challan_ok(p_org) then raise exception 'You cannot open statutory files'; end if;
  if p_quarter not between 1 and 4 then raise exception 'Quarter must be 1 to 4'; end if;
  if p_fy is null or extract(month from p_fy) <> 4 or extract(day from p_fy) <> 1 then raise exception 'Choose the tax year'; end if;
  if p_fy < date '2026-04-01' then
    return jsonb_build_object('available', false, 'reason', 'Form 138 applies from tax year 2026-27. Earlier years are filed on Form 24Q.');
  end if;
  if p_quarter = 4 then
    return jsonb_build_object('available', false, 'reason', 'The official file format for the fourth quarter (it carries the yearly salary details) is not published yet ("Version 1.0, expected to be released soon" on the Protean download page). Use the Form 138 data on the Statutory page to key it in until then.');
  end if;
  select * into ss from hr.stat_setting where org_id = p_org;
  select * into dd from hr.tds_deductor where org_id = p_org;
  select coalesce(ss.legal_name, o.name) into v_name from core.organisation o where o.id = p_org;
  q1 := (p_fy + make_interval(months => (p_quarter - 1) * 3))::date; q2 := (q1 + interval '3 months')::date;
  kk := hr._org_key(p_org);
  v_tax_ty := to_char(p_fy, 'YYYY') || lpad(((extract(year from p_fy)::int + 1) % 100)::text, 2, '0');
  v_tax_ay := to_char((extract(year from p_fy)::int + 1), 'FM0000') || lpad(((extract(year from p_fy)::int + 2) % 100)::text, 2, '0');

  -- the deductor
  if ss.tan is null then v_problems := v_problems || 'Set the TAN on the Statutory page.'::text; end if;
  if ss.employer_pan is null then v_problems := v_problems || 'Set the employer PAN on the Statutory page.'::text; end if;
  if dd.org_id is null then v_problems := v_problems || 'Fill in the deductor and responsible person details.'::text;
  else
    select array_agg(x.label order by x.ord) into v_head from (values
      (1, 'deductor type', dd.deductor_type), (2, 'address line 1', dd.addr1), (3, 'state', dd.state), (4, 'PIN code', dd.pincode), (5, 'e-mail', dd.email),
      (6, 'telephone', dd.phone), (7, 'responsible person''s name', dd.resp_name), (8, 'designation', dd.resp_designation), (9, 'responsible person''s PAN', dd.resp_pan),
      (10, 'responsible person''s address line 1', dd.resp_addr1), (11, 'responsible person''s state', dd.resp_state), (12, 'responsible person''s PIN code', dd.resp_pincode),
      (13, 'responsible person''s e-mail', dd.resp_email), (14, 'responsible person''s telephone', dd.resp_phone)) x(ord, label, v) where x.v is null;
    if v_head is not null then v_problems := v_problems || ('Fill in: ' || array_to_string(v_head, ', ') || '.'); end if;
  end if;

  -- challans of the quarter
  select count(*), coalesce(sum(amount), 0) into v_ncd, v_total from hr.challan where org_id = p_org and kind = 'tds' and void_at is null and fy_start = p_fy and quarter = p_quarter;
  if v_ncd = 0 then v_problems := v_problems || 'No TDS challan is recorded for this quarter.'::text; end if;
  for r in select c.bsr_code, c.serial_no, c.tax_amt, coalesce(sum(a.amount), 0) as al from hr.challan c left join hr.challan_alloc a on a.challan_id = c.id
           where c.org_id = p_org and c.kind = 'tds' and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter group by c.id having coalesce(sum(a.amount), 0) <> c.tax_amt order by c.paid_on, c.id loop
    v_problems := v_problems || format('Challan %s / %s: tax %s on the challan, %s put on people. They must match.', r.bsr_code, r.serial_no, r.tax_amt, r.al);
  end loop;
  -- tax deducted but not on any challan, or more on challans than was deducted (a ledger re-post after allocation)
  for r in select e.code, e.full_name, l.month, l.tds, coalesce(a.t, 0) as al
           from hr.stat_ledger l join hr.employee e on e.org_id = l.org_id and e.id = l.employee_id
           left join (select employee_id, month, sum(amount) t from hr.challan_alloc where org_id = p_org group by employee_id, month) a on a.employee_id = l.employee_id and a.month = l.month
           where l.org_id = p_org and l.month >= q1 and l.month < q2 and (l.tds <> coalesce(a.t, 0)) order by l.month, e.code loop
    v_problems := v_problems || format('%s %s, %s: tax deducted %s, on challans %s.', r.code, r.full_name, to_char(r.month, 'Mon YYYY'), r.tds, r.al);
  end loop;
  for r in select e.code, e.full_name, a.month, sum(a.amount) al from hr.challan_alloc a join hr.employee e on e.org_id = a.org_id and e.id = a.employee_id
           join hr.challan c on c.id = a.challan_id and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter
           where a.org_id = p_org and not exists (select 1 from hr.stat_ledger l where l.org_id = a.org_id and l.employee_id = a.employee_id and l.month = a.month)
           group by e.code, e.full_name, a.month loop
    v_problems := v_problems || format('%s %s, %s: put on a challan but no payroll tax is posted for that month.', r.code, r.full_name, to_char(r.month, 'Mon YYYY'));
  end loop;
  if exists (select 1 from hr.challan where org_id = p_org and kind = 'tds' and void_at is null and fy_start = p_fy and quarter = p_quarter and paid_on > v_today)
     or exists (select 1 from hr.challan_alloc a join hr.challan c on c.id = a.challan_id where a.org_id = p_org and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter and a.deducted_on > v_today) then
    v_problems := v_problems || 'A date in the return is in the future (the date of a deduction is the last day of the salary month unless changed). Dates cannot be in the future.'::text;
  end if;

  -- earlier regular statement
  if p_quarter > 1 then
    select token_no into v_prev from hr.tds_filing where org_id = p_org and fy_start = p_fy and quarter = p_quarter - 1;
    if v_prev is null then v_problems := v_problems || format('Record the 15-digit token number of the regular statement filed for Q%s (it is quoted in this one).', p_quarter - 1); end if;
  end if;

  v_seq := coalesce(p_seq, nextval('hr.form138_file_seq'));

  -- the records
  with ch as (
    select c.id, c.bsr_code, c.serial_no, c.paid_on, c.tax_amt, c.interest_amt, c.fee_amt, c.penalty_amt, c.amount, c.minor_head,
           row_number() over (order by c.paid_on, c.id) as cseq
    from hr.challan c where c.org_id = p_org and c.kind = 'tds' and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter),
  pans as (
    select e.id as emp, e.code, e.full_name as nm, case when s.pan_enc is null then null else extensions.pgp_sym_decrypt(s.pan_enc, kk) end as pan
    from hr.employee e left join hr.employee_secret s on s.org_id = e.org_id and s.employee_id = e.id
    where e.org_id = p_org and e.id in (select a.employee_id from hr.challan_alloc a join ch on ch.id = a.challan_id)),
  al as (
    select ch.cseq, a.employee_id, a.month, a.amount, a.deducted_on, ch.paid_on, coalesce(l.gross, 0) as gross,
           sum(a.amount) over (partition by a.employee_id, a.month) as tot,
           sum(a.amount) over (partition by a.employee_id, a.month order by ch.cseq) as cum
    from hr.challan_alloc a join ch on ch.id = a.challan_id
    left join hr.stat_ledger l on l.org_id = a.org_id and l.employee_id = a.employee_id and l.month = a.month),
  dd_rows as (
    select al.cseq, al.employee_id, al.month, al.amount, al.deducted_on, al.paid_on, p.pan, p.nm, p.code,
           round(al.gross * al.cum / al.tot, 2) - round(al.gross * (al.cum - al.amount) / al.tot, 2) as paid_amt,
           row_number() over (order by al.cseq, p.code, al.month) as ddn
    from al join pans p on p.emp = al.employee_id),
  per_ch as (select cseq, count(*) as n, sum(amount) as dep from dd_rows group by cseq),
  body as (
    select ch.cseq as k1, 0 as k2, 0::bigint as k3, 30 as len,
      jsonb_build_object('2', 'CD', '3', '1', '4', ch.cseq, '5', coalesce(pc.n, 0), '6', 'N', '8', hr._f138_amt(ch.tax_amt), '9', hr._f138_amt(ch.interest_amt),
        '10', hr._f138_amt(ch.fee_amt), '11', hr._f138_amt(ch.penalty_amt), '12', hr._f138_amt(ch.amount), '13', 'C', '15', ch.bsr_code, '17', ch.serial_no,
        '19', to_char(ch.paid_on, 'DDMMYYYY'), '21', hr._f138_amt(coalesce(pc.dep, 0)), '22', hr._f138_amt(coalesce(pc.dep, 0)), '23', ch.minor_head,
        '24', hr._f138_amt(ch.interest_amt), '25', hr._f138_amt(ch.penalty_amt)) as vals
    from ch left join per_ch pc on pc.cseq = ch.cseq
    union all
    select d.cseq, 1, d.ddn, 45,
      jsonb_build_object('2', 'DD', '3', '1', '4', d.ddn, '5', d.cseq, '6', 'O',
        '8', case when d.pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then d.pan else 'PANNOTAVBL' end, '9', hr._f138_txt(upper(d.nm), 75),
        '15', '1002', '18', 'Y', '19', to_char(d.deducted_on, 'DDMMYYYY'), '20', hr._f138_amt(d.paid_amt), '24', hr._f138_amt(d.amount), '25', hr._f138_amt(d.amount),
        '27', to_char(d.deducted_on, 'DDMMYYYY'), '29', to_char(d.paid_on, 'DDMMYYYY'))
    from dd_rows d),
  numbered as (select row_number() over (order by k1, k2, k3) + 2 as ln, len, vals from body)
  select coalesce(array_agg(hr._f138_rec(n.len, n.vals || jsonb_build_object('1', n.ln)) order by n.ln), '{}'),
         (select count(*) from dd_rows), (select coalesce(sum(amount), 0) from dd_rows)
    into v_lines, v_ndd, v_dep from numbered n;
  select count(*) into v_ncd from hr.challan where org_id = p_org and kind = 'tds' and void_at is null and fy_start = p_fy and quarter = p_quarter;

  -- warnings that do not stop the file
  select coalesce(array_agg(x.code || ' ' || x.nm order by x.code), '{}') into v_head from (
    select distinct e.code, e.full_name as nm from hr.challan_alloc a join hr.employee e on e.org_id = a.org_id and e.id = a.employee_id
    join hr.challan c on c.id = a.challan_id and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter
    left join hr.employee_secret s on s.org_id = a.org_id and s.employee_id = a.employee_id
    where a.org_id = p_org and (s.pan_enc is null or extensions.pgp_sym_decrypt(s.pan_enc, kk) !~ '^[A-Z]{5}[0-9]{4}[A-Z]$')) x;
  if cardinality(v_head) > 0 then v_warn := v_warn || ('No valid PAN, written as PANNOTAVBL (tax then has to be at the higher rate, with remark C): ' || array_to_string(v_head, ', ')); end if;
  if exists (select 1 from hr.challan_alloc a join hr.challan c on c.id = a.challan_id and c.void_at is null and c.fy_start = p_fy and c.quarter = p_quarter
             where a.org_id = p_org group by a.employee_id, a.month having count(*) > 1) then
    v_warn := v_warn || 'Some person''s tax for a month is split over more than one challan; the gross of that month is shared between the rows in proportion to the tax.'::text;
  end if;
  if exists (select 1 from hr.stat_ledger l where l.org_id = p_org and l.month >= q1 and l.month < q2 and l.tds = 0 and l.taxable > 0) then
    v_warn := v_warn || 'People with salary but no tax deducted are not listed in the file (nothing was deposited for them).'::text;
  end if;

  v_head := array[hr._f138_rec(18, jsonb_build_object('1', 1, '2', 'FH', '3', 'SL1', '4', 'R', '5', to_char(coalesce(p_created, v_today), 'DDMMYYYY'),
      '6', v_seq, '7', 'D', '8', ss.tan, '9', 1, '10', 'Eternity HR')),
    hr._f138_rec(72, jsonb_strip_nulls(jsonb_build_object('1', 2, '2', 'BH', '3', 1, '4', v_ncd, '5', '138', '9', v_prev, '13', ss.tan, '15', ss.employer_pan,
      '16', v_tax_ay, '17', v_tax_ty, '18', 'Q' || p_quarter, '19', hr._f138_txt(upper(v_name), 75), '20', 'INDIA', '21', hr._f138_txt(dd.addr1, 25),
      '22', hr._f138_txt(dd.addr2, 25), '23', hr._f138_txt(dd.addr3, 25), '24', hr._f138_txt(dd.addr4, 25), '25', hr._f138_txt(dd.addr5, 25),
      '26', hr._f138_state(dd.state), '27', dd.pincode, '28', dd.email, '29', '91', '30', dd.phone, '32', dd.deductor_type,
      '33', hr._f138_txt(upper(dd.resp_name), 75), '34', hr._f138_txt(upper(dd.resp_designation), 20), '35', hr._f138_txt(dd.resp_addr1, 25),
      '36', hr._f138_txt(dd.resp_addr2, 25), '40', hr._f138_state(dd.resp_state), '41', dd.resp_pincode, '42', dd.resp_email, '43', 'INDIA', '44', '91',
      '45', dd.resp_phone, '47', hr._f138_amt(v_total), '52', case when p_quarter > 1 then 'Y' else 'N' end, '59', dd.resp_pan, '69', dd.gstin)))];
  -- the lines carry empty strings for what is not set, so strip the nulls only after joining: nothing else to do here
  v_file := array_to_string(v_head || v_lines, E'\r\n') || E'\r\n';
  if v_ncd > 0 and v_ndd = 0 then v_problems := v_problems || 'The return needs at least one person on a challan.'::text; end if;
  perform hr.log_export(p_org, 'form138_rpu_q' || p_quarter || ' (PAN included)', v_ndd);
  return jsonb_build_object('available', true, 'ready', cardinality(v_problems) = 0 and v_ndd > 0, 'file', v_file, 'problems', to_jsonb(v_problems),
    'warnings', to_jsonb(v_warn), 'notes', to_jsonb(v_notes),
    'counts', jsonb_build_object('challans', v_ncd, 'deductee_rows', v_ndd, 'lines', cardinality(v_head) + cardinality(v_lines)),
    'totals', jsonb_build_object('challan_total', v_total, 'tax_on_people', v_dep), 'filename', format('Form138_%s_Q%s.txt', to_char(p_fy, 'YYYY'), p_quarter));
end $$;

-- ============================================================ grants
do $g$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'hr'::regnamespace
           and p.proname in ('_challan_ok', '_fy_quarter', '_f138_state', '_f138_txt', '_f138_amt', '_f138_rec', 'get_tds_deductor', 'save_tds_deductor',
                             'save_tds_filing', 'save_challan', 'void_challan', 'set_challan_alloc', 'allocate_challan_month', 'challans_list', 'challan_get',
                             'tds_quarter', 'set_challan_receipt', 'clear_challan_receipt', 'challan_receipt', 'form130_part_a', 'form138_file')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname like '\_%' then
      execute format('revoke all on function %s from authenticated', f.sig);
      execute format('grant execute on function %s to service_role', f.sig);
    else
      execute format('grant execute on function %s to authenticated, service_role', f.sig);
    end if;
  end loop;
end $g$;

notify pgrst, 'reload schema';
commit;
