-- Eternity Finance, tax package E, part 1 (0332): GST.
-- Sales invoices and purchase bills carry HSN/SAC, a supply category (taxable, exempt, nil-rated, non-GST), place of supply,
-- reverse charge and input-credit status. GSTR-1 and GSTR-3B data (and portal-shaped JSON) are built from posted vouchers.
-- Eternity never files a return: the files are for the customer or their CA to upload.
--
-- Facts this relies on (cite in help text; confirm with a CA before sale, see docs/eternity/finance-ca-checklist.md):
--   * Services by an educational institution to its students, faculty and staff are exempt: Notification 12/2017-Central Tax (Rate),
--     entry 66 (as amended), with "educational institution" as defined in para 2(y). Fee income of such a body is an exempt supply
--     (GSTR-3B 3.1(c), GSTR-1 table 8), not a taxable supply at 0%. Entry wording: gstcouncil.gov.in "GST Education Services" flyer.
--   * Input tax credit is not available on inputs used for exempt supplies (section 17(2) CGST Act): the default for a body whose
--     supplies are all exempt is "ineligible", and the tax on its bills is moved to an expense account.
--   * Rates change by date (22 Sep 2025: 12% and 28% slabs withdrawn, 40% added): kept as dated rows, old rates stay valid for old documents.
--   * e-invoice is mandatory above Rs 5 crore aggregate turnover (Notification 10/2023-Central Tax, from 1 Aug 2023): only flagged here.
-- Money is numeric(15,2). Idempotent.

begin;

-- ------------------------------------------------------------ reference data (no organisation: read by everyone signed in)
create table if not exists fin.state_ref (
  gst_code text primary key check (gst_code ~ '^[0-9]{2}$'),
  name     text not null,
  tds_code text            -- the 2-digit state code in the TDS statement file format (Protean Form 140 Annexure 1)
);

insert into fin.state_ref (gst_code, name, tds_code) values
  ('01', 'Jammu and Kashmir', '14'), ('02', 'Himachal Pradesh', '13'), ('03', 'Punjab', '26'), ('04', 'Chandigarh', '06'),
  ('05', 'Uttarakhand', '34'), ('06', 'Haryana', '12'), ('07', 'Delhi', '09'), ('08', 'Rajasthan', '27'), ('09', 'Uttar Pradesh', '31'),
  ('10', 'Bihar', '05'), ('11', 'Sikkim', '28'), ('12', 'Arunachal Pradesh', '03'), ('13', 'Nagaland', '23'), ('14', 'Manipur', '20'),
  ('15', 'Mizoram', '22'), ('16', 'Tripura', '30'), ('17', 'Meghalaya', '21'), ('18', 'Assam', '04'), ('19', 'West Bengal', '32'),
  ('20', 'Jharkhand', '35'), ('21', 'Odisha', '24'), ('22', 'Chhattisgarh', '33'), ('23', 'Madhya Pradesh', '18'), ('24', 'Gujarat', '11'),
  ('26', 'Dadra and Nagar Haveli and Daman and Diu', '07'), ('27', 'Maharashtra', '19'), ('28', 'Andhra Pradesh (before 2014 split)', '02'),
  ('29', 'Karnataka', '15'), ('30', 'Goa', '10'), ('31', 'Lakshadweep', '17'), ('32', 'Kerala', '16'), ('33', 'Tamil Nadu', '29'),
  ('34', 'Puducherry', '25'), ('35', 'Andaman and Nicobar Islands', '01'), ('36', 'Telangana', '36'), ('37', 'Andhra Pradesh', '02'),
  ('38', 'Ladakh', '37'), ('96', 'Other country (export)', null), ('97', 'Other territory', null)
on conflict (gst_code) do update set name = excluded.name, tds_code = excluded.tds_code;

-- GST rates and the dates they are valid. A line may use a rate only if it was valid on the document date.
create table if not exists fin.gst_rate_ref (
  rate       numeric(5,2) not null,
  valid_from date not null,
  valid_to   date,
  note       text,
  primary key (rate, valid_from)
);
insert into fin.gst_rate_ref (rate, valid_from, valid_to, note) values
  (0.25, '2017-07-01', null, 'rough diamonds and precious stones'),
  (1.5,  '2017-07-01', null, 'cut and polished diamonds'),
  (3,    '2017-07-01', null, 'gold and silver'),
  (5,    '2017-07-01', null, 'merit rate'),
  (12,   '2017-07-01', '2025-09-21', 'withdrawn for most items from 22 Sep 2025 (56th GST Council); valid for older documents'),
  (18,   '2017-07-01', null, 'standard rate'),
  (28,   '2017-07-01', '2025-09-21', 'withdrawn for most items from 22 Sep 2025 (56th GST Council); valid for older documents'),
  (40,   '2025-09-22', null, 'special rate for a few goods and services from 22 Sep 2025 (56th GST Council)')
on conflict (rate, valid_from) do update set valid_to = excluded.valid_to, note = excluded.note;

-- Dated thresholds and parameters used by the tax screens. Every value shows its source; unverified ones say so.
create table if not exists fin.tax_param (
  key        text not null,
  valid_from date not null,
  value      numeric,
  note       text,
  source     text,
  verified   boolean not null default false,
  primary key (key, valid_from)
);
insert into fin.tax_param (key, valid_from, value, note, source, verified) values
  ('einvoice_threshold',  '2017-07-01', null,      'e-invoice not mandatory', 'before Notification 13/2020-CT', true),
  ('einvoice_threshold',  '2023-08-01', 50000000,  'aggregate turnover above Rs 5 crore in any year since 2017-18', 'Notification 10/2023-Central Tax (from 1 Aug 2023)', true),
  ('b2cl_threshold',      '2017-07-01', 250000,    'inter-state B2C invoice above this value is listed invoice by invoice (GSTR-1 table 5)', 'Notification 49/2019-CT era; confirm', false),
  ('b2cl_threshold',      '2024-08-01', 100000,    'lowered to Rs 1 lakh', 'reported change from 1 Aug 2024; confirm the notification number with a CA', false),
  ('hsn_digits_small',    '2021-04-01', 4,         'HSN/SAC digits to report when turnover is up to the limit below', 'Notification 78/2020-CT as amended; confirm', false),
  ('hsn_digits_large',    '2021-04-01', 6,         'HSN/SAC digits to report above the limit', 'Notification 78/2020-CT as amended; confirm', false),
  ('hsn_turnover_limit',  '2021-04-01', 50000000,  'Rs 5 crore', 'Notification 78/2020-CT as amended; confirm', false)
on conflict (key, valid_from) do nothing;

alter table fin.state_ref    enable row level security;
alter table fin.gst_rate_ref enable row level security;
alter table fin.tax_param    enable row level security;
do $$
declare t text;
begin
  foreach t in array array['state_ref', 'gst_rate_ref', 'tax_param'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (true)', t);
  end loop;
end $$;

-- ------------------------------------------------------------ per organisation
-- One row per organisation: GST and (from 0333) TDS particulars. Kept out of fin.settings (owned by another package).
create table if not exists fin.tax_profile (
  org_id                 uuid primary key references core.organisation(id) on delete cascade,
  gst_type               text not null default 'regular' check (gst_type in ('regular', 'composition', 'unregistered')),
  itc_default            text not null default 'ineligible' check (itc_default in ('eligible', 'ineligible')),
  highest_turnover       numeric(15,2) check (highest_turnover is null or highest_turnover >= 0),  -- highest annual turnover in any year since 2017-18
  prev_fy_turnover       numeric(15,2) check (prev_fy_turnover is null or prev_fy_turnover >= 0),
  itc_ineligible_account bigint,
  updated_at             timestamptz not null default now(),
  foreign key (org_id, itc_ineligible_account) references fin.account (org_id, id) deferrable initially deferred
);

-- Item master for HSN (goods) and SAC (services).
create table if not exists fin.tax_item (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 160),
  hsn_sac      text not null check (hsn_sac ~ '^[0-9]{4,8}$'),
  is_service   boolean not null default true,
  uqc          text not null default 'NOS' check (uqc ~ '^[A-Z]{2,5}$'),
  category     text not null default 'taxable' check (category in ('taxable', 'exempt', 'nil_rated', 'non_gst')),
  default_rate numeric(5,2) not null default 0 check (default_rate between 0 and 40),
  account_id   bigint,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, name),
  foreign key (org_id, account_id) references fin.account (org_id, id) deferrable initially deferred
);

-- GST particulars of one invoice, bill or note. Changed only while the voucher is a draft (e-invoice fields: fin.tax_set_einvoice).
create table if not exists fin.voucher_tax (
  org_id           uuid not null references core.organisation(id) on delete cascade,
  voucher_id       bigint primary key,
  place_of_supply  text check (place_of_supply is null or place_of_supply ~ '^[0-9]{2}$'),
  reverse_charge   boolean not null default false,
  itc              text check (itc is null or itc in ('eligible', 'ineligible')),
  invoice_type     text not null default 'regular' check (invoice_type in
                     ('regular', 'sez_with_payment', 'sez_without_payment', 'deemed_export', 'export_with_payment', 'export_without_payment')),
  irn              text check (irn is null or char_length(irn) = 64),
  ack_no           text check (ack_no is null or char_length(ack_no) <= 30),
  ack_date         date,
  einvoice_qr      text check (einvoice_qr is null or char_length(einvoice_qr) <= 4000),
  itc_journal_id   bigint,
  rcm_journal_id   bigint,
  unique (org_id, voucher_id),
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id) on delete cascade deferrable initially deferred
);

create table if not exists fin.voucher_item_tax (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  voucher_id bigint not null,
  line_no    smallint not null,
  hsn_sac    text check (hsn_sac is null or hsn_sac ~ '^[0-9]{4,8}$'),
  uqc        text not null default 'NOS' check (uqc ~ '^[A-Z]{2,5}$'),
  category   text not null default 'taxable' check (category in ('taxable', 'exempt', 'nil_rated', 'non_gst')),
  rcm_rate   numeric(5,2) not null default 0 check (rcm_rate between 0 and 40),   -- reverse charge: tax the buyer pays on this line
  primary key (voucher_id, line_no),
  foreign key (voucher_id, line_no) references fin.voucher_item (voucher_id, line_no) on delete cascade deferrable initially deferred
);
create index if not exists voucher_item_tax_org on fin.voucher_item_tax (org_id);

-- Amounts the return needs that are not on any voucher: ITC reversals, interest, late fee. One row each, per tax period.
create table if not exists fin.gst_adjustment (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  period     text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  kind       text not null check (kind in ('itc_reversal_rule', 'itc_reversal_other', 'itc_ineligible_rule', 'itc_ineligible_other', 'interest', 'late_fee')),
  igst       numeric(15,2) not null default 0 check (igst >= 0),
  cgst       numeric(15,2) not null default 0 check (cgst >= 0),
  sgst       numeric(15,2) not null default 0 check (sgst >= 0),
  cess       numeric(15,2) not null default 0 check (cess >= 0),
  note       text check (note is null or char_length(note) <= 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists gst_adjustment_org on fin.gst_adjustment (org_id, period);

-- ------------------------------------------------------------ access helpers
-- Read: anyone with a role except cashier-only. Write: accountants and finance heads (fin.can_write). Setup: finance heads.
create or replace function fin._tax_read(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin.has_role(p_org, 'viewer'), false)
$$;

-- Tax particulars stay editable only while the voucher is a draft.
create or replace function fin._tax_frozen() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_status text; v_id bigint;
begin
  if current_setting('fin.tax_internal', true) = '1' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  v_id := case when tg_op = 'DELETE' then old.voucher_id else new.voucher_id end;
  select status into v_status from fin.voucher where id = v_id;
  if v_status is not null and v_status <> 'draft' then
    raise exception 'The tax details of a posted document cannot be changed';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists voucher_tax_frozen on fin.voucher_tax;
create trigger voucher_tax_frozen before insert or update or delete on fin.voucher_tax for each row execute function fin._tax_frozen();
drop trigger if exists voucher_item_tax_frozen on fin.voucher_item_tax;
create trigger voucher_item_tax_frozen before insert or update or delete on fin.voucher_item_tax for each row execute function fin._tax_frozen();

-- ------------------------------------------------------------ the posting hook
-- fin.post_voucher calls this once per invoice, bill or note, before it writes entries. It refuses lines that cannot be
-- reported correctly and says whether the supply is inter-state (IGST) taking place of supply into account.
create or replace function fin.tax_check_and_interstate(p_voucher bigint, p_org_state text, p_party_state text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v fin.voucher; vt fin.voucher_tax; ov fin.voucher; ovt fin.voucher_tax; r record; v_pos text; v_supplier text; v_sales boolean;
begin
  select * into v from fin.voucher where id = p_voucher;
  select * into vt from fin.voucher_tax where voucher_id = p_voucher;
  v_sales := v.kind in ('sales_invoice', 'credit_note');
  for r in select i.line_no, i.tax_rate, coalesce(t.category, 'taxable') as cat, coalesce(t.rcm_rate, 0) as rcm
             from fin.voucher_item i left join fin.voucher_item_tax t on t.voucher_id = i.voucher_id and t.line_no = i.line_no
            where i.voucher_id = p_voucher loop
    if r.cat <> 'taxable' and r.tax_rate <> 0 then
      raise exception 'Line %: an exempt, nil-rated or non-GST line must have 0%% tax', r.line_no;
    end if;
    if r.tax_rate <> 0 and not exists (select 1 from fin.gst_rate_ref g where g.rate = r.tax_rate and g.valid_from <= v.date and (g.valid_to is null or v.date <= g.valid_to)) then
      raise exception 'Line %: GST rate % is not valid on %', r.line_no, r.tax_rate, to_char(v.date, 'DD Mon YYYY');
    end if;
    if r.rcm <> 0 then
      if v.kind <> 'purchase_bill' or not coalesce(vt.reverse_charge, false) then
        raise exception 'Line %: reverse-charge tax is only for a bill marked reverse charge', r.line_no;
      end if;
      if r.tax_rate <> 0 or r.cat <> 'taxable' then raise exception 'Line %: a reverse-charge line has 0%% tax on the bill and a taxable category', r.line_no; end if;
      if not exists (select 1 from fin.gst_rate_ref g where g.rate = r.rcm and g.valid_from <= v.date and (g.valid_to is null or v.date <= g.valid_to)) then
        raise exception 'Line %: reverse-charge rate % is not valid on %', r.line_no, r.rcm, to_char(v.date, 'DD Mon YYYY');
      end if;
    end if;
  end loop;
  if coalesce(vt.reverse_charge, false) and not exists (
       select 1 from fin.voucher_item_tax t where t.voucher_id = p_voucher and t.rcm_rate > 0) and v.kind in ('purchase_bill', 'debit_note') then
    raise exception 'A reverse-charge bill needs the tax rate on at least one line';
  end if;
  if vt.invoice_type in ('sez_without_payment', 'export_without_payment')
     and exists (select 1 from fin.voucher_item where voucher_id = p_voucher and tax_rate <> 0) then
    raise exception 'Supplies without payment of tax must have 0%% tax on every line';
  end if;
  if v.kind in ('credit_note', 'debit_note') and v.original_id is not null then
    select * into ov from fin.voucher where id = v.original_id;
    select * into ovt from fin.voucher_tax where voucher_id = v.original_id;
    if ov.interstate is not null then return ov.interstate; end if;
  end if;
  if v_sales then
    v_supplier := p_org_state;
    v_pos := coalesce(ovt.place_of_supply, vt.place_of_supply, p_party_state, p_org_state);
  else
    v_supplier := p_party_state;
    v_pos := coalesce(ovt.place_of_supply, vt.place_of_supply, p_org_state);
  end if;
  return v_supplier is not null and v_pos is not null and v_supplier <> v_pos;
end $$;

-- ------------------------------------------------------------ setup for an organisation
-- Chart additions, the profile row and a starter HSN/SAC list. Safe to run again. Finance heads only.
create or replace function fin.tax_setup(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a record; v_parent bigint; v_acc bigint;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only a finance head can set up tax'; end if;
  if not exists (select 1 from fin.settings where org_id = p_org) then raise exception 'Set up the books first'; end if;
  for a in select * from (values
    ('1160', 'TDS receivable', 'asset', 'tax', '1100'),
    ('5910', 'GST not claimable as input credit', 'expense', null, '5000'),
    ('5920', 'Interest and late fee on tax', 'expense', null, '5000')
  ) as t(code, name, root_type, account_type, parent) loop
    insert into fin.account (org_id, code, name, root_type, account_type, is_group, parent_id)
    values (p_org, a.code, a.name, a.root_type, a.account_type, false, (select x.id from fin.account x where x.org_id = p_org and x.code = a.parent))
    on conflict (org_id, code) do nothing;
  end loop;
  insert into fin.tax_profile (org_id, itc_ineligible_account)
  values (p_org, (select id from fin.account where org_id = p_org and code = '5910'))
  on conflict (org_id) do update set itc_ineligible_account = coalesce(fin.tax_profile.itc_ineligible_account, excluded.itc_ineligible_account);
  v_acc := (select id from fin.account where org_id = p_org and code = '4100');
  insert into fin.tax_item (org_id, name, hsn_sac, is_service, category, default_rate, account_id) values
    (p_org, 'Education services to students (exempt)', '9992', true, 'exempt', 0, v_acc),
    (p_org, 'Commercial training or coaching services', '999293', true, 'taxable', 18, null),
    (p_org, 'Renting of non-residential property', '997212', true, 'taxable', 18, null),
    (p_org, 'Other professional, technical and business services', '9983', true, 'taxable', 18, null),
    (p_org, 'Other support services', '9985', true, 'taxable', 18, null)
  on conflict (org_id, name) do nothing;
end $$;

-- Save the profile (finance head).
create or replace function fin.tax_profile_save(p_org uuid, p_gst_type text, p_itc_default text, p_highest numeric, p_prev numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only a finance head can change tax settings'; end if;
  insert into fin.tax_profile (org_id, gst_type, itc_default, highest_turnover, prev_fy_turnover)
  values (p_org, p_gst_type, p_itc_default, p_highest, p_prev)
  on conflict (org_id) do update set gst_type = excluded.gst_type, itc_default = excluded.itc_default,
    highest_turnover = excluded.highest_turnover, prev_fy_turnover = excluded.prev_fy_turnover, updated_at = now();
end $$;

-- e-invoice: required (flag only; Eternity does not call the government portal) when the highest turnover reaches the limit.
create or replace function fin.einvoice_status(p_org uuid, p_date date default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not fin._tax_read(p_org) then null else jsonb_build_object(
    'threshold', th.value, 'highest_turnover', tp.highest_turnover,
    'required', coalesce(th.value is not null and tp.highest_turnover >= th.value, false),
    'source', th.source) end
  from (select 1) x
  left join fin.tax_profile tp on tp.org_id = p_org
  left join lateral (select value, source from fin.tax_param where key = 'einvoice_threshold' and valid_from <= coalesce(p_date, fin.today())
                      order by valid_from desc limit 1) th on true
$$;

-- Store the invoice reference number the customer got from their own e-invoice provider (posted invoices too).
create or replace function fin.tax_set_einvoice(p_voucher bigint, p_irn text, p_ack_no text, p_ack_date date, p_qr text) returns void
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher;
begin
  select * into v from fin.voucher where id = p_voucher;
  if not found or not fin.can_write(v.org_id) then raise exception 'Not allowed'; end if;
  if v.kind not in ('sales_invoice', 'credit_note') then raise exception 'Only invoices and credit notes carry an IRN'; end if;
  perform set_config('fin.tax_internal', '1', true);
  insert into fin.voucher_tax (org_id, voucher_id, irn, ack_no, ack_date, einvoice_qr) values (v.org_id, v.id, p_irn, p_ack_no, p_ack_date, p_qr)
  on conflict (voucher_id) do update set irn = excluded.irn, ack_no = excluded.ack_no, ack_date = excluded.ack_date, einvoice_qr = excluded.einvoice_qr;
  perform set_config('fin.tax_internal', '', true);
end $$;

-- ------------------------------------------------------------ a journal that settles bills (used for ITC moves, RCM, TDS)
-- p_lines: [{"account":id,"party":id|null,"dr":n,"cr":n,"memo":"..."}]; p_against: [{"id":voucher,"amount":n}] reduces what is still due.
-- Posted through fin.post_voucher, so period locks and the balance check apply. Returns the journal's voucher id.
create or replace function fin._tax_journal(p_org uuid, p_date date, p_narration text, p_ref text, p_lines jsonb, p_against jsonb default '[]'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint; l jsonb; n int := 0;
begin
  insert into fin.voucher (org_id, kind, date, narration, reference) values (p_org, 'journal', p_date, left(p_narration, 500), left(p_ref, 80)) returning id into v_id;
  for l in select * from jsonb_array_elements(p_lines) loop
    n := n + 1;
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo)
    values (p_org, v_id, n, (l ->> 'account')::bigint, nullif(l ->> 'party', '')::bigint,
            coalesce((l ->> 'dr')::numeric, 0), coalesce((l ->> 'cr')::numeric, 0), left(l ->> 'memo', 200));
  end loop;
  for l in select * from jsonb_array_elements(p_against) loop
    insert into fin.allocation (org_id, voucher_id, against_id, amount) values (p_org, v_id, (l ->> 'id')::bigint, (l ->> 'amount')::numeric);
  end loop;
  perform fin.post_voucher(v_id);
  return v_id;
end $$;

-- ------------------------------------------------------------ report source: one row per posted invoice/bill/note line
create or replace function fin._gst_lines(p_org uuid, p_from date, p_to date)
returns table (vid bigint, kind text, number text, vdate date, ctin text, pos text, inter boolean, original_id bigint, line_no smallint,
               hsn text, uqc text, qty numeric, descr text, cat text, rate numeric, taxable numeric, tax numeric, rcm_rate numeric, rcm_tax numeric,
               itc text, reverse boolean, inv_type text, vtotal numeric, vtax numeric, orig_total numeric)
language sql stable security definer set search_path = '' as $$
  select v.id, v.kind, v.number, v.date, nullif(p.gstin, ''),
         case when v.kind in ('purchase_bill', 'debit_note') then coalesce(ot.place_of_supply, t.place_of_supply, s.state_code)
              else coalesce(ot.place_of_supply, t.place_of_supply, p.state_code, s.state_code) end,
         coalesce(v.interstate, false), v.original_id, i.line_no,
         coalesce(it.hsn_sac, ''), coalesce(it.uqc, 'NOS'), i.qty, i.description, coalesce(it.category, 'taxable'), i.tax_rate, i.amount,
         round(i.amount * i.tax_rate / 100, 2), coalesce(it.rcm_rate, 0), round(i.amount * coalesce(it.rcm_rate, 0) / 100, 2),
         coalesce(t.itc, 'eligible'), coalesce(t.reverse_charge, false), coalesce(t.invoice_type, 'regular'), v.total, v.tax_total, o.total
  from fin.voucher v
  join fin.voucher_item i on i.voucher_id = v.id
  join fin.settings s on s.org_id = v.org_id
  left join fin.party p on p.id = v.party_id
  left join fin.voucher_item_tax it on it.voucher_id = i.voucher_id and it.line_no = i.line_no
  left join fin.voucher_tax t on t.voucher_id = v.id
  left join fin.voucher o on o.id = v.original_id
  left join fin.voucher_tax ot on ot.voucher_id = v.original_id
  where v.org_id = p_org and v.status = 'posted' and v.kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note')
    and v.date between p_from and p_to and fin._tax_read(p_org)
$$;

-- Tax per voucher and rate, split into CGST, SGST and IGST so that each voucher adds up to exactly what the ledger holds
-- (the ledger splits a voucher's total tax once; the paise left over by per-rate rounding go on the highest-rate row).
create or replace function fin._gst_rate_rows(p_org uuid, p_from date, p_to date)
returns table (vid bigint, kind text, number text, vdate date, ctin text, pos text, inter boolean, original_id bigint, inv_type text,
               vtotal numeric, orig_total numeric, rate numeric, taxable numeric, iamt numeric, camt numeric, samt numeric)
language sql stable security definer set search_path = '' as $$
  with g as (
    select l.vid, l.kind, l.number, l.vdate, l.ctin, l.pos, l.inter, l.original_id, l.inv_type, l.vtotal, l.orig_total, l.vtax, l.rate,
           sum(l.taxable) taxable, sum(l.tax) tax
    from fin._gst_lines(p_org, p_from, p_to) l where l.cat = 'taxable' and l.rcm_rate = 0
    group by l.vid, l.kind, l.number, l.vdate, l.ctin, l.pos, l.inter, l.original_id, l.inv_type, l.vtotal, l.orig_total, l.vtax, l.rate),
  h as (
    select g.*, round(g.tax / 2, 2) c0, g.tax - round(g.tax / 2, 2) s0,
           row_number() over (partition by g.vid order by g.rate desc) rk,
           sum(round(g.tax / 2, 2)) over (partition by g.vid) csum, sum(g.tax - round(g.tax / 2, 2)) over (partition by g.vid) ssum
    from g)
  select h.vid, h.kind, h.number, h.vdate, h.ctin, h.pos, h.inter, h.original_id, h.inv_type, h.vtotal, h.orig_total, h.rate, h.taxable,
         case when h.inter then h.tax else 0 end,
         case when h.inter then 0 else h.c0 + case when h.rk = 1 then round(h.vtax / 2, 2) - h.csum else 0 end end,
         case when h.inter then 0 else h.s0 + case when h.rk = 1 then (h.vtax - round(h.vtax / 2, 2)) - h.ssum else 0 end end
  from h
$$;

-- ------------------------------------------------------------ GSTR-1 summary (screen) and JSON (download)
create or replace function fin._period_range(p_period text) returns daterange
language sql immutable as $$
  select daterange(to_date(p_period || '-01', 'YYYY-MM-DD'), (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date, '[)')
$$;

create or replace function fin.tax_param_at(p_key text, p_date date) returns numeric
language sql stable security definer set search_path = '' as $$
  select value from fin.tax_param where key = p_key and valid_from <= p_date order by valid_from desc limit 1
$$;

-- Section totals for one tax period (YYYY-MM), as shown on screen.
create or replace function fin.gstr1_summary(p_org uuid, p_period text)
returns table (section text, docs bigint, taxable numeric, igst numeric, cgst numeric, sgst numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare r daterange := fin._period_range(p_period); d1 date := lower(r); d2 date := upper(r) - 1; v_lim numeric := fin.tax_param_at('b2cl_threshold', upper(r) - 1);
begin
  if not fin._tax_read(p_org) then return; end if;
  return query
  with rr as (select * from fin._gst_rate_rows(p_org, d1, d2) x where x.kind in ('sales_invoice', 'credit_note')),
  cls as (
    select rr.*, case
        when rr.inv_type in ('export_with_payment', 'export_without_payment') then 'Exports (6A)'
        when rr.ctin is not null and rr.kind = 'sales_invoice' then 'B2B (4A, 4B, 6B, 6C)'
        when rr.ctin is not null then 'Credit notes, registered (9B)'
        when rr.inter and coalesce(rr.orig_total, rr.vtotal) > v_lim and rr.kind = 'sales_invoice' then 'B2C large (5)'
        when rr.inter and coalesce(rr.orig_total, rr.vtotal) > v_lim then 'Credit notes, unregistered (9B)'
        else 'B2C small (7)' end sec
    from rr)
  select c.sec, count(distinct c.vid), sum(case when c.kind = 'credit_note' then -c.taxable else c.taxable end),
         sum(case when c.kind = 'credit_note' then -c.iamt else c.iamt end), sum(case when c.kind = 'credit_note' then -c.camt else c.camt end),
         sum(case when c.kind = 'credit_note' then -c.samt else c.samt end)
  from cls c group by c.sec
  union all
  select 'Nil-rated, exempt and non-GST (8)', count(distinct l.vid), sum(case when l.kind = 'credit_note' then -l.taxable else l.taxable end), 0::numeric, 0::numeric, 0::numeric
  from fin._gst_lines(p_org, d1, d2) l where l.kind in ('sales_invoice', 'credit_note') and l.cat <> 'taxable'
  having count(*) > 0
  order by 1;
end $$;

-- GSTR-1 in the portal's offline JSON shape. UNVERIFIED against the portal's current schema: validate in the GST offline tool first.
create or replace function fin.gstr1_json(p_org uuid, p_period text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r daterange := fin._period_range(p_period); d1 date := lower(r); d2 date := upper(r) - 1;
  v_lim numeric := fin.tax_param_at('b2cl_threshold', upper(r) - 1); v_gstin text; v_fp text := substr(p_period, 6, 2) || substr(p_period, 1, 4);
  v_fy_start date := make_date(case when extract(month from d1) >= 4 then extract(year from d1)::int else extract(year from d1)::int - 1 end, 4, 1);
  v_gt numeric; v_cur numeric; v_out jsonb;
begin
  if not fin._tax_read(p_org) then raise exception 'Not allowed'; end if;
  select gstin into v_gstin from fin.settings where org_id = p_org;
  select highest_turnover into v_gt from fin.tax_profile where org_id = p_org;
  select coalesce(sum(case when l.kind = 'credit_note' then -l.taxable else l.taxable end), 0) into v_cur
    from fin._gst_lines(p_org, v_fy_start, d2) l where l.kind in ('sales_invoice', 'credit_note') and l.cat <> 'non_gst';
  with rr as (select * from fin._gst_rate_rows(p_org, d1, d2) x where x.kind in ('sales_invoice', 'credit_note')),
  itm as (  -- one items array per document
    select vid, jsonb_agg(jsonb_build_object('num', rn, 'itm_det', jsonb_build_object('rt', rate, 'txval', taxable, 'iamt', iamt, 'camt', camt, 'samt', samt, 'csamt', 0)) order by rn) items
    from (select rr.*, row_number() over (partition by vid order by rate) rn from rr) z group by vid),
  doc as (
    select distinct on (rr.vid) rr.vid, rr.kind, rr.number, rr.vdate, rr.ctin, rr.pos, rr.inter, rr.inv_type, rr.vtotal, rr.original_id, rr.orig_total
    from rr order by rr.vid),
  b2b as (
    select ctin, jsonb_agg(jsonb_build_object('inum', number, 'idt', to_char(vdate, 'DD-MM-YYYY'), 'val', vtotal, 'pos', pos, 'rchrg', 'N',
              'inv_typ', case inv_type when 'sez_with_payment' then 'SEWP' when 'sez_without_payment' then 'SEWOP' when 'deemed_export' then 'DE' else 'R' end,
              'itms', items) order by vdate, number) inv
    from doc join itm using (vid) where kind = 'sales_invoice' and ctin is not null and inv_type not in ('export_with_payment', 'export_without_payment') group by ctin),
  b2cl as (
    select pos, jsonb_agg(jsonb_build_object('inum', number, 'idt', to_char(vdate, 'DD-MM-YYYY'), 'val', vtotal, 'itms', items) order by vdate, number) inv
    from doc join itm using (vid) where kind = 'sales_invoice' and ctin is null and inter and vtotal > v_lim
      and inv_type not in ('export_with_payment', 'export_without_payment') group by pos),
  b2cs as (
    select case when inter then 'INTER' else 'INTRA' end sply, rate, pos,
           sum(case when kind = 'credit_note' then -taxable else taxable end) txval, sum(case when kind = 'credit_note' then -iamt else iamt end) iamt,
           sum(case when kind = 'credit_note' then -camt else camt end) camt, sum(case when kind = 'credit_note' then -samt else samt end) samt
    from rr where ctin is null and inv_type not in ('export_with_payment', 'export_without_payment')
      and not (inter and coalesce(orig_total, vtotal) > v_lim) group by 1, 2, 3),
  itmx as (select vid, jsonb_agg(jsonb_build_object('txval', taxable, 'rt', rate, 'iamt', iamt) order by rate) items from rr group by vid),
  exps as (
    select case when inv_type = 'export_with_payment' then 'WPAY' else 'WOPAY' end exp_typ,
           jsonb_agg(jsonb_build_object('inum', number, 'idt', to_char(vdate, 'DD-MM-YYYY'), 'val', vtotal, 'itms', items) order by vdate, number) inv
    from doc join itmx using (vid) where kind = 'sales_invoice' and inv_type in ('export_with_payment', 'export_without_payment') group by 1),
  cdnr as (
    select ctin, jsonb_agg(jsonb_build_object('ntty', 'C', 'nt_num', number, 'nt_dt', to_char(vdate, 'DD-MM-YYYY'), 'val', vtotal, 'pos', pos, 'rchrg', 'N',
              'inv_typ', 'R', 'itms', items) order by vdate, number) nt
    from doc join itm using (vid) where kind = 'credit_note' and ctin is not null group by ctin),
  cdnur as (
    select jsonb_agg(jsonb_build_object('typ', 'B2CL', 'ntty', 'C', 'nt_num', number, 'nt_dt', to_char(vdate, 'DD-MM-YYYY'), 'val', vtotal, 'pos', pos,
              'itms', items) order by vdate, number) nt
    from doc join itm using (vid) where kind = 'credit_note' and ctin is null and inter and coalesce(orig_total, vtotal) > v_lim),
  nil as (
    select (case when inter then 'INTR' else 'INTRA' end) || (case when ctin is not null then 'B2B' else 'B2C' end) sply,
           sum(case when cat = 'exempt' then (case when kind = 'credit_note' then -taxable else taxable end) else 0 end) expt_amt,
           sum(case when cat = 'nil_rated' then (case when kind = 'credit_note' then -taxable else taxable end) else 0 end) nil_amt,
           sum(case when cat = 'non_gst' then (case when kind = 'credit_note' then -taxable else taxable end) else 0 end) ngsup_amt
    from fin._gst_lines(p_org, d1, d2) l where l.kind in ('sales_invoice', 'credit_note') and l.cat <> 'taxable' group by 1),
  hs as (
    select (ctin is not null) b2b, hsn, uqc, rate, max(descr) descr, sum(case when kind = 'credit_note' then -qty else qty end) qty,
           sum(case when kind = 'credit_note' then -taxable else taxable end) txval,
           sum(case when kind = 'credit_note' then -(case when inter then tax else 0 end) else (case when inter then tax else 0 end) end) iamt,
           sum(case when kind = 'credit_note' then -(case when inter then 0 else round(tax / 2, 2) end) else (case when inter then 0 else round(tax / 2, 2) end) end) camt,
           sum(case when kind = 'credit_note' then -(case when inter then 0 else tax - round(tax / 2, 2) end) else (case when inter then 0 else tax - round(tax / 2, 2) end) end) samt
    from fin._gst_lines(p_org, d1, d2) l where l.kind in ('sales_invoice', 'credit_note') and l.cat <> 'non_gst' group by 1, 2, 3, 4),
  docs as (
    select case when kind = 'sales_invoice' then 1 else 5 end doc_num, kind, min(number) fr, max(number) tn, count(*) tot,
           count(*) filter (where status = 'cancelled') cancelled
    from fin.voucher where org_id = p_org and kind in ('sales_invoice', 'credit_note') and status in ('posted', 'cancelled') and number is not null
      and date between d1 and d2 group by kind)
  select jsonb_build_object(
    'gstin', v_gstin, 'fp', v_fp, 'gt', coalesce(v_gt, 0), 'cur_gt', v_cur, 'version', 'GST3.1.6', 'hash', 'hash',
    'b2b', coalesce((select jsonb_agg(jsonb_build_object('ctin', ctin, 'inv', inv)) from b2b), '[]'::jsonb),
    'b2cl', coalesce((select jsonb_agg(jsonb_build_object('pos', pos, 'inv', inv)) from b2cl), '[]'::jsonb),
    'b2cs', coalesce((select jsonb_agg(jsonb_build_object('sply_ty', sply, 'rt', rate, 'typ', 'OE', 'pos', pos, 'txval', txval, 'iamt', iamt, 'camt', camt, 'samt', samt, 'csamt', 0)) from b2cs), '[]'::jsonb),
    'exp', coalesce((select jsonb_agg(jsonb_build_object('exp_typ', exp_typ, 'inv', inv)) from exps), '[]'::jsonb),
    'cdnr', coalesce((select jsonb_agg(jsonb_build_object('ctin', ctin, 'nt', nt)) from cdnr), '[]'::jsonb),
    'cdnur', coalesce((select nt from cdnur), '[]'::jsonb),
    'nil', jsonb_build_object('inv', coalesce((select jsonb_agg(jsonb_build_object('sply_ty', sply, 'expt_amt', expt_amt, 'nil_amt', nil_amt, 'ngsup_amt', ngsup_amt)) from nil), '[]'::jsonb)),
    'hsn', jsonb_build_object(
      'hsn_b2b', coalesce((select jsonb_agg(jsonb_build_object('num', rn, 'hsn_sc', hsn, 'desc', left(descr, 30), 'uqc', uqc, 'qty', qty, 'rt', rate, 'txval', txval, 'iamt', iamt, 'camt', camt, 'samt', samt, 'csamt', 0))
                           from (select hs.*, row_number() over (order by hsn, rate) rn from hs where b2b) z), '[]'::jsonb),
      'hsn_b2c', coalesce((select jsonb_agg(jsonb_build_object('num', rn, 'hsn_sc', hsn, 'desc', left(descr, 30), 'uqc', uqc, 'qty', qty, 'rt', rate, 'txval', txval, 'iamt', iamt, 'camt', camt, 'samt', samt, 'csamt', 0))
                           from (select hs.*, row_number() over (order by hsn, rate) rn from hs where not b2b) z), '[]'::jsonb)),
    'doc_issue', jsonb_build_object('doc_det', coalesce((select jsonb_agg(jsonb_build_object('doc_num', doc_num, 'docs', jsonb_build_array(jsonb_build_object(
        'num', 1, 'from', fr, 'to', tn, 'totnum', tot, 'cancel', cancelled, 'net_issue', tot - cancelled)))) from docs), '[]'::jsonb))
  ) into v_out;
  perform fin.audit_event(p_org, 'export', 'exported', 'gstr1', p_period, 'GSTR-1 data ' || p_period, null);
  return v_out;
end $$;

-- ------------------------------------------------------------ GSTR-3B
-- Totals for one tax period, in the portal's JSON shape (unverified against the current portal schema; the portal also
-- fills most of 3B from GSTR-1 and 2B, so treat this as the books' side of the comparison).
create or replace function fin.gstr3b_json(p_org uuid, p_period text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r daterange := fin._period_range(p_period); d1 date := lower(r); d2 date := upper(r) - 1; v_gstin text; v_out jsonb;
begin
  if not fin._tax_read(p_org) then raise exception 'Not allowed'; end if;
  select gstin into v_gstin from fin.settings where org_id = p_org;
  with rr as (select * from fin._gst_rate_rows(p_org, d1, d2) x),
  ln as (select * from fin._gst_lines(p_org, d1, d2) x),
  s31a as (select coalesce(sum(case when kind = 'credit_note' then -taxable else taxable end), 0) tx, coalesce(sum(case when kind = 'credit_note' then -iamt else iamt end), 0) i,
                  coalesce(sum(case when kind = 'credit_note' then -camt else camt end), 0) c, coalesce(sum(case when kind = 'credit_note' then -samt else samt end), 0) s
           from rr where kind in ('sales_invoice', 'credit_note') and inv_type in ('regular', 'deemed_export')),
  s31b as (select coalesce(sum(taxable), 0) tx, coalesce(sum(iamt), 0) i
           from rr where kind = 'sales_invoice' and inv_type in ('sez_with_payment', 'sez_without_payment', 'export_with_payment', 'export_without_payment')),
  s31c as (select coalesce(sum(case when kind = 'credit_note' then -taxable else taxable end), 0) tx
           from ln where kind in ('sales_invoice', 'credit_note') and cat in ('exempt', 'nil_rated')),
  s31e as (select coalesce(sum(case when kind = 'credit_note' then -taxable else taxable end), 0) tx
           from ln where kind in ('sales_invoice', 'credit_note') and cat = 'non_gst'),
  -- reverse charge inward: tax on lines with an RCM rate; split once per bill like the ledger
  rcm0 as (select vid, inter, itc, sum(taxable) tx, sum(rcm_tax) t from (select l.vid, l.inter, l.itc, l.taxable, l.rcm_tax from ln l
             where l.kind in ('purchase_bill', 'debit_note') and l.rcm_rate > 0) q group by vid, inter, itc),
  rcm as (select coalesce(sum(tx), 0) tx, coalesce(sum(case when inter then t else 0 end), 0) i, coalesce(sum(case when inter then 0 else round(t / 2, 2) end), 0) c,
                 coalesce(sum(case when inter then 0 else t - round(t / 2, 2) end), 0) s,
                 coalesce(sum(case when itc = 'eligible' then (case when inter then t else 0 end) else 0 end), 0) ei,
                 coalesce(sum(case when itc = 'eligible' then (case when inter then 0 else round(t / 2, 2) end) else 0 end), 0) ec,
                 coalesce(sum(case when itc = 'eligible' then (case when inter then 0 else t - round(t / 2, 2) end) else 0 end), 0) es from rcm0),
  s32 as (select pos, sum(taxable) tx, sum(iamt) i from rr where kind = 'sales_invoice' and ctin is null and inter and inv_type = 'regular' group by pos),
  oth as (  -- forward-charge bills with eligible credit, less vendor debit notes
    select coalesce(sum(iamt), 0) i, coalesce(sum(camt), 0) c, coalesce(sum(samt), 0) s
    from rr join (select distinct vid v2, itc from ln) k on k.v2 = rr.vid where rr.kind = 'purchase_bill' and k.itc = 'eligible'),
  dn as (select coalesce(sum(iamt), 0) i, coalesce(sum(camt), 0) c, coalesce(sum(samt), 0) s
         from rr join (select distinct vid v2, itc from ln) k on k.v2 = rr.vid where rr.kind = 'debit_note' and k.itc = 'eligible'),
  adj as (select kind, coalesce(sum(igst), 0) i, coalesce(sum(cgst), 0) c, coalesce(sum(sgst), 0) s, coalesce(sum(cess), 0) cs
          from fin.gst_adjustment where org_id = p_org and period = p_period group by kind),
  inw as (select coalesce(sum(case when inter then taxable else 0 end) filter (where cat in ('exempt', 'nil_rated')), 0) inter_x,
                 coalesce(sum(case when inter then 0 else taxable end) filter (where cat in ('exempt', 'nil_rated')), 0) intra_x,
                 coalesce(sum(case when inter then taxable else 0 end) filter (where cat = 'non_gst'), 0) inter_n,
                 coalesce(sum(case when inter then 0 else taxable end) filter (where cat = 'non_gst'), 0) intra_n
          from ln where kind = 'purchase_bill')
  select jsonb_build_object(
    'gstin', v_gstin, 'ret_period', substr(p_period, 6, 2) || substr(p_period, 1, 4),
    'sup_details', jsonb_build_object(
      'osup_det', (select jsonb_build_object('txval', tx, 'iamt', i, 'camt', c, 'samt', s, 'csamt', 0) from s31a),
      'osup_zero', (select jsonb_build_object('txval', tx, 'iamt', i, 'csamt', 0) from s31b),
      'osup_nil_exmp', (select jsonb_build_object('txval', tx) from s31c),
      'isup_rev', (select jsonb_build_object('txval', tx, 'iamt', i, 'camt', c, 'samt', s, 'csamt', 0) from rcm),
      'osup_nongst', (select jsonb_build_object('txval', tx) from s31e)),
    'inter_sup', jsonb_build_object('unreg_details', coalesce((select jsonb_agg(jsonb_build_object('pos', pos, 'txval', tx, 'iamt', i)) from s32), '[]'::jsonb),
                                     'comp_details', '[]'::jsonb, 'uin_details', '[]'::jsonb),
    'itc_elg', jsonb_build_object(
      'itc_avl', jsonb_build_array(
        jsonb_build_object('ty', 'IMPG', 'iamt', 0, 'camt', 0, 'samt', 0, 'csamt', 0),
        jsonb_build_object('ty', 'IMPS', 'iamt', 0, 'camt', 0, 'samt', 0, 'csamt', 0),
        (select jsonb_build_object('ty', 'ISRC', 'iamt', ei, 'camt', ec, 'samt', es, 'csamt', 0) from rcm),
        jsonb_build_object('ty', 'ISD', 'iamt', 0, 'camt', 0, 'samt', 0, 'csamt', 0),
        (select jsonb_build_object('ty', 'OTH', 'iamt', i, 'camt', c, 'samt', s, 'csamt', 0) from oth)),
      'itc_rev', jsonb_build_array(
        (select jsonb_build_object('ty', 'RUL', 'iamt', coalesce(max(i), 0), 'camt', coalesce(max(c), 0), 'samt', coalesce(max(s), 0), 'csamt', coalesce(max(cs), 0)) from adj where kind = 'itc_reversal_rule'),
        (select jsonb_build_object('ty', 'OTH', 'iamt', coalesce(max(i), 0) + (select i from dn), 'camt', coalesce(max(c), 0) + (select c from dn),
                'samt', coalesce(max(s), 0) + (select s from dn), 'csamt', coalesce(max(cs), 0)) from adj where kind = 'itc_reversal_other')),
      'itc_net', (select jsonb_build_object('iamt', (select i from oth) + (select ei from rcm) - coalesce((select sum(i) from adj where kind in ('itc_reversal_rule', 'itc_reversal_other')), 0) - (select i from dn),
                                            'camt', (select c from oth) + (select ec from rcm) - coalesce((select sum(c) from adj where kind in ('itc_reversal_rule', 'itc_reversal_other')), 0) - (select c from dn),
                                            'samt', (select s from oth) + (select es from rcm) - coalesce((select sum(s) from adj where kind in ('itc_reversal_rule', 'itc_reversal_other')), 0) - (select s from dn),
                                            'csamt', 0)),
      'itc_inelg', jsonb_build_array(
        (select jsonb_build_object('ty', 'RUL', 'iamt', coalesce(max(i), 0), 'camt', coalesce(max(c), 0), 'samt', coalesce(max(s), 0), 'csamt', coalesce(max(cs), 0)) from adj where kind = 'itc_ineligible_rule'),
        (select jsonb_build_object('ty', 'OTH', 'iamt', coalesce(max(i), 0), 'camt', coalesce(max(c), 0), 'samt', coalesce(max(s), 0), 'csamt', coalesce(max(cs), 0)) from adj where kind = 'itc_ineligible_other'))),
    'inward_sup', jsonb_build_object('isup_details', jsonb_build_array(
      (select jsonb_build_object('ty', 'GST', 'inter', inter_x, 'intra', intra_x) from inw),
      (select jsonb_build_object('ty', 'NONGST', 'inter', inter_n, 'intra', intra_n) from inw))),
    'intr_ltfee', jsonb_build_object(
      'intr_details', (select jsonb_build_object('iamt', coalesce(max(i), 0), 'camt', coalesce(max(c), 0), 'samt', coalesce(max(s), 0), 'csamt', coalesce(max(cs), 0)) from adj where kind = 'interest'),
      'ltfee_details', (select jsonb_build_object('camt', coalesce(max(c), 0), 'samt', coalesce(max(s), 0)) from adj where kind = 'late_fee'))
  ) into v_out;
  perform fin.audit_event(p_org, 'export', 'exported', 'gstr3b', p_period, 'GSTR-3B data ' || p_period, null);
  return v_out;
end $$;

-- Output tax and input credit the books hold for a period (what the return totals must equal).
create or replace function fin.gst_ledger_check(p_org uuid, p_period text)
returns table (side text, igst numeric, cgst numeric, sgst numeric)
language sql stable security definer set search_path = '' as $$
  with r as (select fin._period_range(p_period) rg), s as (select * from fin.settings where org_id = p_org)
  select x.side,
    coalesce(sum(g.credit - g.debit) filter (where g.account_id = x.i), 0), coalesce(sum(g.credit - g.debit) filter (where g.account_id = x.c), 0),
    coalesce(sum(g.credit - g.debit) filter (where g.account_id = x.s), 0)
  from (select 'output'::text side, s.output_igst i, s.output_cgst c, s.output_sgst s from s
        union all select 'input', s.input_igst, s.input_cgst, s.input_sgst from s) x
  left join fin.gl_entry g on g.org_id = p_org and g.account_id in (x.i, x.c, x.s) and g.date >= lower((select rg from r)) and g.date < upper((select rg from r))
  where fin._tax_read(p_org)
  group by x.side, x.i, x.c, x.s
$$;

-- ------------------------------------------------------------ row security
alter table fin.tax_profile      enable row level security;
alter table fin.tax_item         enable row level security;
alter table fin.voucher_tax      enable row level security;
alter table fin.voucher_item_tax enable row level security;
alter table fin.gst_adjustment   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['tax_profile', 'tax_item', 'voucher_tax', 'voucher_item_tax', 'gst_adjustment'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (fin._tax_read(org_id))', t);
  end loop;
  foreach t in array array['tax_item', 'voucher_tax', 'voucher_item_tax', 'gst_adjustment'] loop
    execute format('drop policy if exists %1$s_write on fin.%1$s', t);
    execute format('create policy %1$s_write on fin.%1$s for all to authenticated using (fin.can_write(org_id)) with check (fin.can_write(org_id))', t);
  end loop;
end $$;
-- the profile is written through fin.tax_profile_save / fin.tax_setup only
revoke insert, update, delete on fin.tax_profile from authenticated;
revoke insert, update, delete on fin.state_ref, fin.gst_rate_ref, fin.tax_param from authenticated;

-- ------------------------------------------------------------ lift the old rate list on lines (the dated rate table decides)
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'fin.voucher_item'::regclass and contype = 'c'
           and pg_get_constraintdef(oid) like '%tax_rate%' loop
    execute format('alter table fin.voucher_item drop constraint %I', c.conname);
  end loop;
  alter table fin.voucher_item add constraint voucher_item_tax_rate_check check (tax_rate >= 0 and tax_rate <= 40);
end $$;

-- ------------------------------------------------------------ patch fin.post_voucher: one line, taken from the LIVE definition
-- The inter-state test now goes through the hook above (place of supply, line checks). Refuses to run if the anchor is not there.
do $patch$
declare d text; v_anchor text := 'v_inter := s.state_code is not null and pty.state_code is not null and s.state_code <> pty.state_code;';
begin
  d := pg_get_functiondef('fin.post_voucher(bigint)'::regprocedure);
  if position('fin.tax_check_and_interstate' in d) > 0 then return; end if;   -- already patched
  if position(v_anchor in d) = 0 then raise exception 'post_voucher changed: the inter-state line was not found, update the 0332 patch'; end if;
  d := replace(d, v_anchor, 'v_inter := fin.tax_check_and_interstate(v.id, s.state_code, pty.state_code);');
  execute d;
end $patch$;

-- ------------------------------------------------------------ grants
revoke execute on function fin._tax_read(uuid), fin._tax_frozen(), fin._tax_journal(uuid, date, text, text, jsonb, jsonb), fin._gst_lines(uuid, date, date),
  fin._gst_rate_rows(uuid, date, date), fin._period_range(text) from public, anon, authenticated;
revoke execute on function fin.tax_check_and_interstate(bigint, text, text), fin.tax_setup(uuid), fin.tax_profile_save(uuid, text, text, numeric, numeric),
  fin.einvoice_status(uuid, date), fin.tax_set_einvoice(bigint, text, text, date, text), fin.tax_param_at(text, date), fin.gstr1_summary(uuid, text),
  fin.gstr1_json(uuid, text), fin.gstr3b_json(uuid, text), fin.gst_ledger_check(uuid, text) from public, anon;
grant execute on function fin.tax_setup(uuid), fin.tax_profile_save(uuid, text, text, numeric, numeric), fin.einvoice_status(uuid, date),
  fin.tax_set_einvoice(bigint, text, text, date, text), fin.tax_param_at(text, date), fin.gstr1_summary(uuid, text), fin.gstr1_json(uuid, text),
  fin.gstr3b_json(uuid, text), fin.gst_ledger_check(uuid, text) to authenticated, service_role;
-- row policies call fin._tax_read, so signed-in callers need it (it only answers about the caller)
grant execute on function fin._tax_read(uuid) to authenticated, service_role;
-- the post hook is called inside fin.post_voucher (security definer): nobody needs to call it directly
revoke execute on function fin.tax_check_and_interstate(bigint, text, text) from authenticated;
grant select on fin.state_ref, fin.gst_rate_ref, fin.tax_param to authenticated;
grant select, insert, update, delete on fin.tax_item, fin.voucher_tax, fin.voucher_item_tax, fin.gst_adjustment to authenticated;
grant select on fin.tax_profile to authenticated;
grant all on fin.state_ref, fin.gst_rate_ref, fin.tax_param, fin.tax_profile, fin.tax_item, fin.voucher_tax, fin.voucher_item_tax, fin.gst_adjustment to service_role;

notify pgrst, 'reload schema';
commit;
