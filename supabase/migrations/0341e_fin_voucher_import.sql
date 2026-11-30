-- 0341e: voucher import from Busy, Marg, Zoho Books exports and a generic template (CSV or Excel rows are read in the browser; the column
-- map is chosen on screen, pre-filled from known header names, so a different export layout only needs a different map).
--   fin.import_vouchers_stage  keeps every row; checks dates, numbers, ledgers, balance, period lock; works out a dedupe key; nothing is posted.
--   fin.import_vch_map         sends a ledger name the books do not know to an account, then re-checks the whole file.
--   fin.import_vouchers_commit makes the vouchers as DRAFTS, or posts them through fin.post_voucher (so approvals and every other rule
--                              apply: a held voucher shows as "waiting" and a failed post leaves the draft). Done in chunks.
-- Two layouts:
--   lines  one row per ledger line (a day book): type, number, date, ledger, debit/credit (or amount with Dr/Cr), narration. Rows with the
--          same type, number and date are one voucher and must balance. Made as journal vouchers (historical entries); a ledger name that is
--          a customer or vendor goes to the receivable or payable account with that party.
--   docs   one row per invoice or bill line (a register): type (sales, purchase, credit note, debit note), number, date, party, amount (taxable),
--          tax rate (or tax amount, or CGST/SGST/IGST amounts), optional account (else the default sales or purchase account). Made as invoices,
--          bills and notes with GST like any other. Parties missing from the books can be created (option).
-- Dedupe: every voucher gets a key from its type, number, date and content; fin.voucher.source_product = 'import' and source_ref = key
-- (a unique index already exists), so importing the same file again leaves the first copies alone. A cancelled copy may be imported again.
-- Idempotent. Needs 0336, 0341.
begin;

alter table fin.import_batch drop constraint if exists import_batch_kind_check;
alter table fin.import_batch add constraint import_batch_kind_check check (kind = any (array['tally', 'csv_chart', 'csv_parties', 'csv_opening', 'csv_vouchers']));
alter table fin.import_batch add column if not exists layout text check (layout is null or layout in ('lines', 'docs'));
alter table fin.import_batch add column if not exists source_format text check (source_format is null or source_format in ('busy', 'marg', 'zoho', 'generic'));
alter table fin.import_batch add column if not exists options jsonb not null default '{}'::jsonb;

create table if not exists fin.import_vline (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  batch_id bigint not null,
  row_id bigint not null references fin.import_row(id) on delete cascade,
  line_no integer not null,
  src_row integer not null,
  ledger text,
  debit numeric(15,2) not null default 0,
  credit numeric(15,2) not null default 0,
  bad boolean not null default false,
  memo text,
  tax_rate numeric(5,2),
  account_id bigint,
  party_id bigint,
  foreign key (org_id, batch_id) references fin.import_batch (org_id, id) on delete cascade
);
create index if not exists import_vline_row on fin.import_vline (row_id);
create index if not exists import_vline_batch on fin.import_vline (batch_id);

-- ------------------------------------------------------------ parsing helpers
-- A number with optional sign or brackets and thousands commas; null when it is not one.
create or replace function fin._vch_num(p text) returns numeric language sql immutable set search_path = '' as $$
  select case when p is null or btrim(p) = '' then 0::numeric
    when regexp_replace(btrim(p), '[,\s]', '', 'g') ~ '^-?[0-9]+(\.[0-9]{1,2})?$' then regexp_replace(btrim(p), '[,\s]', '', 'g')::numeric
    when regexp_replace(btrim(p), '[,\s]', '', 'g') ~ '^\([0-9]+(\.[0-9]{1,2})?\)$' then -regexp_replace(btrim(p), '[,\s()]', '', 'g')::numeric
    else null end
$$;

-- yyyy-mm-dd, dd-mm-yyyy, dd/mm/yyyy, dd.mm.yyyy (day first), dd-Mon-yyyy, dd Mon yy, yyyymmdd, and Excel serial numbers. Null when it is none of these.
create or replace function fin._vch_date(p text) returns date language plpgsql immutable set search_path = '' as $$
declare t text := btrim(coalesce(p, '')); m text[]; y int; mo int; mons text[] := array['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
begin
  if t = '' then return null; end if;
  m := regexp_match(t, '^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:[ T].*)?$');
  if m is not null then return make_date(m[1]::int, m[2]::int, m[3]::int); end if;
  m := regexp_match(t, '^([0-9]{1,2})[-/. ]([0-9]{1,2})[-/. ]([0-9]{2}|[0-9]{4})(?:[ T].*)?$');
  if m is not null then y := m[3]::int; if y < 100 then y := 2000 + y; end if; return make_date(y, m[2]::int, m[1]::int); end if;
  m := regexp_match(lower(t), '^([0-9]{1,2})[-/. ]([a-z]{3})[a-z]*[-/. ,]*([0-9]{2}|[0-9]{4})$');
  if m is not null then
    mo := array_position(mons, m[2]); if mo is null then return null; end if;
    y := m[3]::int; if y < 100 then y := 2000 + y; end if; return make_date(y, mo, m[1]::int);
  end if;
  m := regexp_match(t, '^([0-9]{4})([0-9]{2})([0-9]{2})$');
  if m is not null then return make_date(m[1]::int, m[2]::int, m[3]::int); end if;
  if t ~ '^[0-9]{5}(\.[0-9]+)?$' and split_part(t, '.', 1)::int between 20000 and 80000 then return date '1899-12-30' + split_part(t, '.', 1)::int; end if;
  return null;
exception when others then return null;
end $$;

create or replace function fin._vch_doc_kind(p text) returns text language sql immutable set search_path = '' as $$
  select case
    when lower(coalesce(p, '')) ~ 'credit\s*note|sales\s*return|cr\.?\s*note' then 'credit_note'
    when lower(coalesce(p, '')) ~ 'debit\s*note|purchase\s*return|dr\.?\s*note' then 'debit_note'
    when lower(coalesce(p, '')) ~ 'purchase|bill|expense' then 'purchase_bill'
    when lower(coalesce(p, '')) ~ 'sale|invoice' then 'sales_invoice'
  end
$$;

-- ------------------------------------------------------------ checking (set-based; re-run after a ledger is mapped)
create or replace function fin._vch_check(p_batch bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.import_batch; s fin.settings; v_sales bigint; v_purch bigint; v_create boolean; v_ok int; v_err int; v_skip int; v_dr numeric;
begin
  select * into b from fin.import_batch where id = p_batch;
  select * into s from fin.settings where org_id = b.org_id;
  v_sales := nullif(b.options ->> 'sales_account', '')::bigint; v_purch := nullif(b.options ->> 'purchase_account', '')::bigint;
  v_create := coalesce((b.options ->> 'create_parties')::boolean, false);
  perform set_config('fin.quiet', 'on', true);

  -- ledgers and accounts: a mapping chosen on screen wins, then an account code, an account name, then (lines layout) a customer or vendor
  with names as (select distinct lower(btrim(l.ledger)) k from fin.import_vline l where l.batch_id = p_batch and btrim(coalesce(l.ledger, '')) <> ''),
  res as (
    select n.k,
      coalesce(m.target_id, a1.id, a2.id, case when b.layout = 'lines' and p.id is not null then case when p.kind = 'vendor' then s.payable_account else s.receivable_account end end) acc,
      case when b.layout = 'lines' and m.target_id is null and a1.id is null and a2.id is null then p.id end pid
    from names n
    left join lateral (select i.target_id from fin.import_row i where i.batch_id = p_batch and i.kind = 'ledger' and lower(i.data ->> 'name') = n.k and i.target_id is not null limit 1) m on true
    left join lateral (select a.id from fin.account a where a.org_id = b.org_id and lower(a.code) = n.k and not a.is_group and a.active limit 1) a1 on true
    left join lateral (select a.id from fin.account a where a.org_id = b.org_id and lower(a.name) = n.k and not a.is_group and a.active order by a.id limit 1) a2 on true
    left join lateral (select p2.id, p2.kind from fin.party p2 where p2.org_id = b.org_id and lower(p2.name) = n.k order by p2.id limit 1) p on true)
  update fin.import_vline l set account_id = res.acc, party_id = res.pid from res where l.batch_id = p_batch and lower(btrim(l.ledger)) = res.k;
  update fin.import_vline l set account_id = case when (r.data ->> 'vtype') in ('sales_invoice', 'credit_note') then v_sales else v_purch end, party_id = null
    from fin.import_row r where b.layout = 'docs' and l.batch_id = p_batch and r.id = l.row_id and btrim(coalesce(l.ledger, '')) = '';

  -- document parties
  update fin.import_row r set target_id = (select p.id from fin.party p where p.org_id = b.org_id and lower(p.name) = lower(btrim(r.data ->> 'party')) order by p.id limit 1)
   where r.batch_id = p_batch and r.kind = 'voucher' and b.layout = 'docs';

  with agg as (
    select l.row_id, count(*) n, count(*) filter (where l.bad) bad, coalesce(sum(l.debit), 0) dr, coalesce(sum(l.credit), 0) cr,
           string_agg(distinct l.ledger, ', ') filter (where l.account_id is null and btrim(coalesce(l.ledger, '')) <> '') missing,
           count(*) filter (where l.account_id is null and btrim(coalesce(l.ledger, '')) = '') noacc,
           count(*) filter (where l.account_id is not null and not exists (select 1 from fin.account a where a.id = l.account_id and a.org_id = b.org_id and not a.is_group and a.active)) badacc,
           count(*) filter (where l.debit <= 0) nonpos
      from fin.import_vline l where l.batch_id = p_batch group by l.row_id)
  update fin.import_row r set
    status = case when x.err is null then 'ok' else 'error' end, error = left(x.err, 400)
  from (
    select r2.id, case
      when (r2.data ->> 'date') is null or fin._vch_date(r2.data ->> 'date') is null then 'Date is missing or not a date (use dd-mm-yyyy or yyyy-mm-dd)'
      when coalesce(r2.data ->> 'number', '') = '' then 'Voucher number is missing'
      when coalesce(a.n, 0) = 0 then 'No amounts on this voucher'
      when a.bad > 0 then 'An amount is not a number (up to two decimals)'
      when s.books_locked_until is not null and fin._vch_date(r2.data ->> 'date') <= s.books_locked_until then 'The books are locked up to ' || to_char(s.books_locked_until, 'DD Mon YYYY')
      when exists (select 1 from fin.period pe where pe.org_id = b.org_id and pe.month = date_trunc('month', fin._vch_date(r2.data ->> 'date'))::date and pe.status <> 'open') then 'That month is closed'
      when b.layout = 'lines' and a.missing is not null then 'Ledger not in your books: ' || a.missing
      when b.layout = 'lines' and a.dr = 0 and a.cr = 0 then 'No amounts on this voucher'
      when b.layout = 'lines' and a.dr <> a.cr then 'Debits ' || a.dr || ' and credits ' || a.cr || ' differ by ' || abs(a.dr - a.cr)
      when b.layout = 'docs' and (r2.data ->> 'vtype') is null then 'Voucher type not recognised: ' || coalesce(r2.data ->> 'type', '(blank)')
      when b.layout = 'docs' and coalesce(r2.data ->> 'party', '') = '' then 'Party name is missing'
      when b.layout = 'docs' and r2.target_id is null and not v_create then 'Party not found: ' || (r2.data ->> 'party') || ' (import parties first, or let the import create them)'
      when b.layout = 'docs' and a.missing is not null then 'Account not found: ' || a.missing
      when b.layout = 'docs' and a.noacc > 0 then 'Choose the default ' || case when (r2.data ->> 'vtype') in ('sales_invoice', 'credit_note') then 'sales' else 'purchase' end || ' account'
      when b.layout = 'docs' and a.badacc > 0 then 'An account is a group or not active'
      when b.layout = 'docs' and a.nonpos > 0 then 'Amounts must be more than zero'
      when b.layout = 'docs' and (r2.data ->> 'total_mismatch') = 'true' then 'The total in the file differs from taxable value plus tax'
      when b.layout = 'docs' and (r2.data ->> 'rate_bad') = 'true' then 'Tax rate unclear: use a rate column, or amounts that match 5, 12, 18 or 28 percent'
    end err
    from fin.import_row r2 left join agg a on a.row_id = r2.id
    where r2.batch_id = p_batch and r2.kind = 'voucher' and r2.status in ('ok', 'error')) x
  where r.id = x.id;

  perform set_config('fin.quiet', '', true);
  select count(*) filter (where status = 'ok'), count(*) filter (where status = 'error'), count(*) filter (where status = 'skipped') into v_ok, v_err, v_skip
    from fin.import_row where batch_id = p_batch and kind = 'voucher';
  select coalesce(sum(l.debit), 0) into v_dr from fin.import_vline l join fin.import_row r on r.id = l.row_id where l.batch_id = p_batch and r.status = 'ok';
  update fin.import_batch set counts = counts || jsonb_build_object('ok', v_ok, 'errors', v_err, 'skipped', v_skip, 'amount', v_dr) where id = p_batch;
end $$;

-- ------------------------------------------------------------ staging
-- p_rows: objects with lower-case keys: type, number, date, party, ledger, debit, credit, amount, drcr, tax_rate, tax_amount, cgst, sgst, igst, total,
-- account, narration, reference, memo, gstin. p_options: {sales_account, purchase_account, create_parties}.
create or replace function fin.import_vouchers_stage(p_org uuid, p_format text, p_layout text, p_rows jsonb, p_file text default null, p_options jsonb default '{}'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b bigint; n int; v_lines int;
begin
  if not fin.has_role(p_org, 'accountant') then raise exception 'You cannot import into these books'; end if;
  if p_format not in ('busy', 'marg', 'zoho', 'generic') then raise exception 'Unknown file format'; end if;
  if p_layout not in ('lines', 'docs') then raise exception 'Unknown layout'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'No rows'; end if;
  n := jsonb_array_length(p_rows);
  if n = 0 then raise exception 'The file has no rows'; end if;
  if n > 5000 then raise exception 'At most 5,000 rows at a time (this file has %)', n; end if;
  if p_layout = 'docs' and p_options ? 'sales_account' and not exists (select 1 from fin.account a where a.id = nullif(p_options ->> 'sales_account', '')::bigint and a.org_id = p_org) then raise exception 'Default sales account not found'; end if;
  if p_layout = 'docs' and p_options ? 'purchase_account' and not exists (select 1 from fin.account a where a.id = nullif(p_options ->> 'purchase_account', '')::bigint and a.org_id = p_org) then raise exception 'Default purchase account not found'; end if;
  insert into fin.import_batch (org_id, kind, file_name, layout, source_format, options)
  values (p_org, 'csv_vouchers', left(p_file, 200), p_layout, p_format,
          jsonb_strip_nulls(jsonb_build_object('sales_account', nullif(p_options ->> 'sales_account', ''), 'purchase_account', nullif(p_options ->> 'purchase_account', ''),
                            'create_parties', coalesce((p_options ->> 'create_parties')::boolean, false)))) returning id into b;
  perform set_config('fin.quiet', 'on', true);

  create temp table if not exists _vp (i int, g int, typ text, vtype text, num text, d text, party text, ledger text, debit numeric, credit numeric, bad boolean, memo text,
                                       tax_rate numeric, narr text, refn text, gstin text, total numeric, rate_bad boolean) on commit drop;
  delete from _vp where true;
  insert into _vp (i, typ, vtype, num, d, party, ledger, debit, credit, bad, memo, tax_rate, narr, refn, gstin, total, rate_bad)
  select w.i::int + 1, btrim(coalesce(w.o ->> 'type', '')),
         case when p_layout = 'docs' then fin._vch_doc_kind(w.o ->> 'type') end,
         btrim(coalesce(w.o ->> 'number', '')), btrim(coalesce(w.o ->> 'date', '')), btrim(coalesce(w.o ->> 'party', '')),
         case when p_layout = 'docs' then btrim(coalesce(w.o ->> 'account', w.o ->> 'ledger', '')) else btrim(coalesce(w.o ->> 'ledger', '')) end,
         y.dr, y.cr, y.bad,
         left(btrim(coalesce(w.o ->> 'memo', '')), 200), y.rate, left(btrim(coalesce(w.o ->> 'narration', '')), 300), left(btrim(coalesce(w.o ->> 'reference', '')), 80),
         upper(btrim(coalesce(w.o ->> 'gstin', ''))), case when btrim(coalesce(w.o ->> 'total', '')) = '' then null else fin._vch_num(w.o ->> 'total') end, y.rate_bad
  from jsonb_array_elements(p_rows) with ordinality w(o, i)
  cross join lateral (
    select
      case when p_layout = 'docs' then abs(coalesce(fin._vch_num(w.o ->> 'amount'), 0))
           when btrim(coalesce(w.o ->> 'debit', '')) <> '' then abs(coalesce(fin._vch_num(w.o ->> 'debit'), 0))
           when lower(btrim(coalesce(w.o ->> 'drcr', ''))) ~ '^d' or lower(btrim(coalesce(w.o ->> 'amount', ''))) ~ '\s*dr\.?$' then abs(coalesce(fin._vch_num(regexp_replace(w.o ->> 'amount', '(?i)\s*(dr|cr)\.?$', '')), 0))
           when btrim(coalesce(w.o ->> 'credit', '')) = '' and lower(btrim(coalesce(w.o ->> 'drcr', ''))) !~ '^c' and lower(btrim(coalesce(w.o ->> 'amount', ''))) !~ '\s*cr\.?$'
                and coalesce(fin._vch_num(w.o ->> 'amount'), 0) > 0 then fin._vch_num(w.o ->> 'amount')
           else 0 end dr,
      case when p_layout = 'docs' then 0
           when btrim(coalesce(w.o ->> 'credit', '')) <> '' then abs(coalesce(fin._vch_num(w.o ->> 'credit'), 0))
           when lower(btrim(coalesce(w.o ->> 'drcr', ''))) ~ '^c' or lower(btrim(coalesce(w.o ->> 'amount', ''))) ~ '\s*cr\.?$' then abs(coalesce(fin._vch_num(regexp_replace(w.o ->> 'amount', '(?i)\s*(dr|cr)\.?$', '')), 0))
           when btrim(coalesce(w.o ->> 'debit', '')) = '' and lower(btrim(coalesce(w.o ->> 'drcr', ''))) !~ '^d' and lower(btrim(coalesce(w.o ->> 'amount', ''))) !~ '\s*dr\.?$'
                and coalesce(fin._vch_num(w.o ->> 'amount'), 0) < 0 then abs(fin._vch_num(w.o ->> 'amount'))
           else 0 end cr,
      (fin._vch_num(w.o ->> 'debit') is null or fin._vch_num(w.o ->> 'credit') is null
        or (p_layout = 'docs' and fin._vch_num(w.o ->> 'amount') is null)
        or (p_layout = 'lines' and btrim(coalesce(w.o ->> 'amount', '')) <> '' and fin._vch_num(regexp_replace(w.o ->> 'amount', '(?i)\s*(dr|cr)\.?$', '')) is null)) bad,
      -- a tax rate: the column, else tax amount (or CGST+SGST+IGST) over the taxable amount snapped to a standard rate
      case when btrim(coalesce(w.o ->> 'tax_rate', '')) <> '' then least(28, greatest(0, coalesce(fin._vch_num(regexp_replace(w.o ->> 'tax_rate', '%', '', 'g')), 0)))
           when p_layout = 'docs' and abs(coalesce(fin._vch_num(w.o ->> 'amount'), 0)) > 0 then
             (select case when t.pct is null then null else (select r from unnest(array[0, 0.25, 1.5, 3, 5, 12, 18, 28]::numeric[]) r where abs(r - t.pct) <= 0.15 order by abs(r - t.pct) limit 1) end
                from (select round((coalesce(fin._vch_num(w.o ->> 'tax_amount'), 0) + coalesce(fin._vch_num(w.o ->> 'cgst'), 0) + coalesce(fin._vch_num(w.o ->> 'sgst'), 0) + coalesce(fin._vch_num(w.o ->> 'igst'), 0))
                                   / abs(fin._vch_num(w.o ->> 'amount')) * 100, 2) pct) t)
           else 0 end rate,
      (p_layout = 'docs' and btrim(coalesce(w.o ->> 'tax_rate', '')) = '' and abs(coalesce(fin._vch_num(w.o ->> 'amount'), 0)) > 0
        and (select round((coalesce(fin._vch_num(w.o ->> 'tax_amount'), 0) + coalesce(fin._vch_num(w.o ->> 'cgst'), 0) + coalesce(fin._vch_num(w.o ->> 'sgst'), 0) + coalesce(fin._vch_num(w.o ->> 'igst'), 0))
                          / abs(fin._vch_num(w.o ->> 'amount')) * 100, 2)) not in (0, 0.25, 1.5, 3, 5, 12, 18, 28)
        and not exists (select 1 from unnest(array[0, 0.25, 1.5, 3, 5, 12, 18, 28]::numeric[]) r2
                         where abs(r2 - (coalesce(fin._vch_num(w.o ->> 'tax_amount'), 0) + coalesce(fin._vch_num(w.o ->> 'cgst'), 0) + coalesce(fin._vch_num(w.o ->> 'sgst'), 0) + coalesce(fin._vch_num(w.o ->> 'igst'), 0))
                                            / abs(fin._vch_num(w.o ->> 'amount')) * 100) <= 0.15)) rate_bad
  ) y
  where btrim(coalesce(w.o ->> 'ledger', '')) <> '' or btrim(coalesce(w.o ->> 'account', '')) <> '' or btrim(coalesce(w.o ->> 'amount', '')) <> ''
     or btrim(coalesce(w.o ->> 'debit', '')) <> '' or btrim(coalesce(w.o ->> 'credit', '')) <> '' or btrim(coalesce(w.o ->> 'number', '')) <> '';

  -- group lines into vouchers
  update _vp set g = x.g from (select i, dense_rank() over (order by lower(typ), num, d, case when p_layout = 'docs' then lower(party) end) g from _vp) x where _vp.i = x.i;
  insert into fin.import_row (org_id, batch_id, row_no, kind, data, status)
  select p_org, b, min(i), 'voucher',
         jsonb_build_object('layout', p_layout, 'g', g, 'type', min(typ), 'vtype', min(vtype), 'number', min(num), 'date', nullif(min(d), ''), 'party', nullif(min(party), ''),
           'narration', nullif(min(narr), ''), 'reference', coalesce(nullif(min(refn), ''), nullif(min(typ) || ' ' || min(num), ' ')), 'gstin', nullif(min(gstin), ''),
           'rows', count(*), 'src_rows', jsonb_agg(i order by i),
           'rate_bad', coalesce(bool_or(rate_bad), false),
           'total_mismatch', case when p_layout = 'docs' and count(total) filter (where total is not null) > 0
                                   then abs(max(total) - sum(round(debit * (1 + coalesce(tax_rate, 0) / 100), 2))) > 1 else false end),
         'ok'
    from _vp group by g;
  insert into fin.import_vline (org_id, batch_id, row_id, line_no, src_row, ledger, debit, credit, bad, memo, tax_rate)
  select p_org, b, r.id, (row_number() over (partition by v.g order by v.i))::int, v.i, v.ledger, v.debit, v.credit, v.bad, v.memo, case when p_layout = 'docs' then coalesce(v.tax_rate, 0) end
    from _vp v join fin.import_row r on r.batch_id = b and r.kind = 'voucher' and (r.data ->> 'g')::int = v.g;

  -- the dedupe key: type, number, date and the content in a fixed order
  update fin.import_row r set data = r.data || jsonb_build_object('key', md5(concat_ws('|', r.data ->> 'layout', lower(coalesce(r.data ->> 'vtype', r.data ->> 'type')), r.data ->> 'number', r.data ->> 'date',
        lower(coalesce(r.data ->> 'party', '')),
        (select string_agg(lower(btrim(coalesce(l.ledger, ''))) || ':' || l.debit || ':' || l.credit || ':' || coalesce(l.tax_rate, 0), ',' order by lower(btrim(coalesce(l.ledger, ''))), l.debit, l.credit, l.tax_rate, l.memo)
           from fin.import_vline l where l.row_id = r.id))))
   where r.batch_id = b and r.kind = 'voucher';
  update fin.import_row r set status = 'skipped',
         error = 'Already imported' || coalesce(' as ' || v.number, ' (draft ' || v.id || ')')
    from fin.voucher v
   where r.batch_id = b and r.kind = 'voucher' and v.org_id = p_org and v.source_product = 'import' and left(v.source_ref, 32) = r.data ->> 'key' and v.status <> 'cancelled';
  update fin.import_row r set status = 'skipped', error = 'The same voucher appears again in this file'
    from (select id, row_number() over (partition by data ->> 'key' order by row_no) rn from fin.import_row where batch_id = b and kind = 'voucher' and status = 'ok') d
   where r.id = d.id and d.rn > 1;
  update fin.import_batch set counts = jsonb_build_object('rows', n, 'vouchers', (select count(*) from fin.import_row where batch_id = b and kind = 'voucher'),
         'lines', (select count(*) from fin.import_vline where batch_id = b)) where id = b;
  perform set_config('fin.quiet', '', true);
  perform fin._vch_check(b);
  return b;
end $$;

-- A ledger name the books do not know goes to an account (lines layout) or an account for document lines; then every row is checked again.
create or replace function fin.import_vch_map(p_batch bigint, p_ledger text, p_account bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.import_batch;
begin
  select * into b from fin.import_batch where id = p_batch for update;
  if not found or b.kind <> 'csv_vouchers' or b.status <> 'staged' then raise exception 'Import not found'; end if;
  if not fin.has_role(b.org_id, 'accountant') then raise exception 'You cannot import into these books'; end if;
  if p_account is not null and not exists (select 1 from fin.account a where a.id = p_account and a.org_id = b.org_id and not a.is_group and a.active) then raise exception 'Choose an account that can be posted to'; end if;
  perform set_config('fin.quiet', 'on', true);
  delete from fin.import_row where batch_id = p_batch and kind = 'ledger' and lower(data ->> 'name') = lower(btrim(p_ledger));
  if p_account is not null then
    insert into fin.import_row (org_id, batch_id, row_no, kind, data, status, target_id)
    values (b.org_id, p_batch, 0, 'ledger', jsonb_build_object('name', btrim(p_ledger)), 'done', p_account);
  end if;
  perform set_config('fin.quiet', '', true);
  perform fin._vch_check(p_batch);
end $$;

-- ------------------------------------------------------------ commit (chunked; the screen repeats it until nothing is left)
create or replace function fin.import_vouchers_commit(p_batch bigint, p_post boolean, p_limit integer default 60) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b fin.import_batch; r record; v_vid bigint; v_party bigint; v_res text; v_done int := 0; v_err int := 0; v_wait int := 0; v_draft int := 0; v_left int;
  v_key text; v_rev int; v_doc jsonb; v_kind text;
begin
  select * into b from fin.import_batch where id = p_batch;
  if not found or b.kind <> 'csv_vouchers' then raise exception 'Import not found'; end if;
  if b.status <> 'staged' then raise exception 'This import is already %', b.status; end if;
  if not fin.can_write(b.org_id) then raise exception 'You cannot post in these books'; end if;
  perform set_config('fin.quiet', 'on', true);
  for r in select * from fin.import_row where batch_id = p_batch and kind = 'voucher' and status = 'ok' order by row_no limit greatest(1, least(coalesce(p_limit, 60), 200)) loop
    begin
      v_key := r.data ->> 'key';
      select count(*) into v_rev from fin.voucher v where v.org_id = b.org_id and v.source_product = 'import' and left(v.source_ref, 32) = v_key;
      v_key := v_key || case when v_rev > 0 then '#' || (v_rev + 1) else '' end;
      if b.layout = 'lines' then
        insert into fin.voucher (org_id, kind, date, reference, narration, source_product, source_ref)
        values (b.org_id, 'journal', fin._vch_date(r.data ->> 'date'), left(coalesce(r.data ->> 'reference', ''), 80),
                left(initcap(b.source_format) || ' import: ' || coalesce(r.data ->> 'narration', coalesce(r.data ->> 'type', '') || ' ' || (r.data ->> 'number')), 500), 'import', v_key)
        returning id into v_vid;
        insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo)
        select b.org_id, v_vid, (row_number() over (order by l.line_no))::smallint, l.account_id, l.party_id, l.debit, l.credit, l.memo
          from fin.import_vline l where l.row_id = r.id and (l.debit > 0 or l.credit > 0) order by l.line_no;
      else
        v_kind := r.data ->> 'vtype';
        v_party := r.target_id;
        if v_party is null then
          insert into fin.party (org_id, kind, name, gstin, state_code)
          values (b.org_id, case when v_kind in ('purchase_bill', 'debit_note') then 'vendor' else 'customer' end, left(r.data ->> 'party', 160), nullif(r.data ->> 'gstin', ''),
                  case when (r.data ->> 'gstin') ~ '^[0-9]{2}' then left(r.data ->> 'gstin', 2) end)
          on conflict (org_id, name) do nothing;
          select id into v_party from fin.party where org_id = b.org_id and name = left(r.data ->> 'party', 160);
        end if;
        v_doc := jsonb_build_object('kind', v_kind, 'date', r.data ->> 'date', 'party_id', v_party, 'reference', r.data ->> 'number', 'narration', left(coalesce(r.data ->> 'narration', initcap(b.source_format) || ' import'), 300),
          'items', (select jsonb_agg(jsonb_build_object('description', coalesce(nullif(l.memo, ''), 'Imported line'), 'account_id', l.account_id, 'qty', 1, 'rate', l.debit, 'tax_rate', coalesce(l.tax_rate, 0)) order by l.line_no)
                      from fin.import_vline l where l.row_id = r.id));
        v_doc := v_doc || jsonb_build_object('date', fin._vch_date(r.data ->> 'date'));
        v_vid := fin.tax_save_document(b.org_id, v_doc);
        update fin.voucher set source_product = 'import', source_ref = v_key where id = v_vid;
      end if;
      update fin.import_row set voucher_id = v_vid where id = r.id;
      if p_post then
        begin
          v_res := fin.post_voucher(v_vid);
          if v_res like 'pending:%' then
            update fin.import_row set status = 'waiting', error = 'Waiting for approval (' || v_res || '); the draft is saved' where id = r.id;
            v_wait := v_wait + 1;
          else
            update fin.import_row set status = 'done', error = null, data = data || jsonb_build_object('posted_as', v_res) where id = r.id;
            v_done := v_done + 1;
          end if;
        exception when others then
          update fin.import_row set status = 'done', error = left('Saved as a draft; not posted: ' || sqlerrm, 400) where id = r.id;
          v_draft := v_draft + 1;
        end;
      else
        update fin.import_row set status = 'done', error = null where id = r.id;
        v_draft := v_draft + 1;
      end if;
    exception when others then
      update fin.import_row set status = case when sqlerrm like '%voucher_source%' then 'skipped' else 'error' end,
             error = left(case when sqlerrm like '%voucher_source%' then 'Already imported' else sqlerrm end, 400) where id = r.id;
      v_err := v_err + 1;
    end;
  end loop;
  perform set_config('fin.quiet', '', true);
  select count(*) into v_left from fin.import_row where batch_id = p_batch and kind = 'voucher' and status = 'ok';
  if v_left = 0 then update fin.import_batch set status = 'committed', committed_at = now() where id = b.id; end if;
  if v_done + v_err + v_wait + v_draft > 0 then
    perform fin._log(b.org_id, 'batch', 'added', 'import_batch', b.id::text, initcap(b.source_format) || ' vouchers imported', null, null, null,
                     jsonb_build_object('posted', v_done, 'drafts', v_draft, 'waiting', v_wait, 'errors', v_err, 'left', v_left));
  end if;
  return jsonb_build_object('posted', v_done, 'drafts', v_draft, 'waiting', v_wait, 'errors', v_err, 'left', v_left);
end $$;

-- ------------------------------------------------------------ row security, audit, grants
do $$
begin
  alter table fin.import_vline enable row level security;
  drop policy if exists import_vline_read on fin.import_vline;
  create policy import_vline_read on fin.import_vline for select to authenticated using (fin.has_role(org_id, 'accountant'));
  revoke all on fin.import_vline from anon, authenticated;
  grant select on fin.import_vline to authenticated;
  grant all on fin.import_vline to service_role;
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin._vch_num(text), fin._vch_date(text), fin._vch_doc_kind(text), fin._vch_check(bigint),
  fin.import_vouchers_stage(uuid, text, text, jsonb, text, jsonb), fin.import_vch_map(bigint, text, bigint), fin.import_vouchers_commit(bigint, boolean, integer) from public, anon, authenticated;
grant execute on function fin._vch_num(text), fin._vch_date(text), fin._vch_doc_kind(text), fin._vch_check(bigint) to service_role;
grant execute on function fin.import_vouchers_stage(uuid, text, text, jsonb, text, jsonb), fin.import_vch_map(bigint, text, bigint), fin.import_vouchers_commit(bigint, boolean, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
