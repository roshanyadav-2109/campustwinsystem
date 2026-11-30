-- Eternity Finance, import and export (package F).
--
-- TALLY IMPORT (TallyPrime / Tally.ERP 9 XML). The file is parsed inside the database (xpath), so the Worker only passes the text
-- through. Three steps, each a function the screens call; nothing touches the books until step 2:
--   1. fin.import_tally_stage   reads groups, ledgers (with opening balances) and vouchers into staging rows, flags what it
--                               skips (cancelled, optional, order / note / stock vouchers) and what is wrong (does not balance).
--                               fin.import_tb_compare then shows, per ledger, the figure from the file against the books.
--   2. fin.import_tally_masters (ledgers become accounts, or parties for Sundry Debtors / Creditors; existing names are reused),
--      fin.import_tally_openings (opening balances of the financial year, posted through fin.post_opening, which can wait for approval),
--      fin.import_tally_vouchers (every Tally voucher becomes a journal that mirrors its ledger entries, posted through
--      fin.post_voucher, in batches that fit the 8 s limit; call again until nothing remains).
--   Amounts are numeric from text, never floats. A Tally debit is a negative amount, a credit positive.
-- CSV IMPORT of chart, parties and opening balances, with a row-by-row error list: fin.import_csv_stage / fin.import_csv_commit.
-- TALLY EXPORT fin.export_tally(org, fy, part): masters (ledgers with opening balances) and vouchers in Tally's import format.
--   Opening balances are written as ledger openings, never as vouchers, and cancelled and closing vouchers are left out, so the file
--   imports back (here, or into Tally) to the same trial balance.
-- FULL DATA EXPORT (exit / DPDP): fin.export_begin lists the tables (and logs the export), fin.export_table returns them in pages.
-- Idempotent. Needs 0324, 0327, 0337.
begin;

-- ============================================================ staging tables
create table if not exists fin.import_batch (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  kind         text not null check (kind in ('tally', 'csv_chart', 'csv_parties', 'csv_opening')),
  file_name    text check (file_name is null or char_length(file_name) <= 200),
  company      text,
  fy           text check (fy is null or fy ~ '^[0-9]{4}-[0-9]{2}$'),
  status       text not null default 'staged' check (status in ('staged', 'committed', 'cancelled')),
  counts       jsonb not null default '{}'::jsonb,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  committed_at timestamptz,
  unique (org_id, id)
);

create table if not exists fin.import_row (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  batch_id   bigint not null,
  row_no     integer not null,
  kind       text not null check (kind in ('group', 'ledger', 'voucher', 'chart', 'party', 'opening')),
  data       jsonb not null,
  status     text not null default 'ok' check (status in ('ok', 'error', 'skipped', 'done', 'waiting')),
  error      text check (error is null or char_length(error) <= 400),
  target_id  bigint,
  voucher_id bigint,
  foreign key (org_id, batch_id) references fin.import_batch (org_id, id) on delete cascade
);
create index if not exists import_row_batch on fin.import_row (batch_id, kind, status, row_no);

-- ============================================================ text helpers
create or replace function fin._xunesc(p text) returns text language sql immutable as $$
  select replace(replace(replace(replace(replace(p, '&lt;', '<'), '&gt;', '>'), '&quot;', '"'), '&apos;', ''''), '&amp;', '&')
$$;
create or replace function fin._xesc(p text) returns text language sql immutable as $$
  select replace(replace(replace(replace(replace(regexp_replace(coalesce(p, ''), E'[\\x01-\\x08\\x0b\\x0c\\x0e-\\x1f]', '', 'g'), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;'), '''', '&apos;')
$$;
-- text of an XPath from a node, entities decoded
-- (a node taken from a larger document becomes the root of its own document, so ./X is written /*/X)
create or replace function fin._xs(p_node xml, p_path text) returns text language sql immutable as $$
  select fin._xunesc((xpath('string(' || case when p_path like './%' then '/*/' || substr(p_path, 3) when p_path like '@%' then '/*/' || p_path else p_path end || ')', p_node))[1]::text)
$$;

-- Tally amount text to a number; negative = debit. "5000.00 Dr" is debit, "5000.00 Cr" credit.
create or replace function fin._tally_amt(p text) returns numeric language sql immutable as $$
  select case
    when p is null or btrim(p) = '' then 0::numeric
    when regexp_replace(p, '[^0-9.]', '', 'g') in ('', '.') then 0::numeric
    when p ~* 'dr\s*$' then -abs(regexp_replace(p, '[^0-9.]', '', 'g')::numeric)
    when p ~* 'cr\s*$' then abs(regexp_replace(p, '[^0-9.]', '', 'g')::numeric)
    else (case when p ~ '^\s*-' then -1 else 1 end) * regexp_replace(p, '[^0-9.]', '', 'g')::numeric end
$$;

-- Tally files carry control characters (&#4; Primary) and a declared encoding; both are removed before parsing.
create or replace function fin._xml_parse(p text) returns xml language plpgsql immutable as $$
declare t text;
begin
  if p ~* '<!(DOCTYPE|ENTITY)' then raise exception 'Files with a document type or entity definitions are not accepted'; end if;
  t := regexp_replace(p, '^\s*<\?xml[^>]*\?>', '');
  t := regexp_replace(t, '&#(?:0*[0-8]|0*1[12]|0*1[4-9]|0*2[0-9]|0*3[01]|x0*[0-8]|x0*[bBcC]|x0*[eEfF]|x0*1[0-9a-fA-F]);', '', 'g');
  t := regexp_replace(t, E'[\\x01-\\x08\\x0b\\x0c\\x0e-\\x1f]', '', 'g');
  -- prefixed names (UDF:...) need their namespace declaration, which a node taken out of the file would lose: fold the prefix into the name
  t := regexp_replace(t, '\s+xmlns:[A-Za-z0-9_]+="[^"]*"', '', 'g');
  t := regexp_replace(t, '(</?)([A-Za-z0-9_]+):([A-Za-z0-9_.]+)', '\1\2_\3', 'g');
  return xmlparse(document t);
end $$;

create or replace function fin._tally_date(p text) returns date language plpgsql immutable as $$
begin
  if p is null or p !~ '^\d{8}$' then return null; end if;
  return to_date(p, 'YYYYMMDD');
exception when others then return null;
end $$;

-- Tally's reserved groups: root type of our chart, account type, and which party kind sits under them.
create or replace function fin._tally_primary(p_name text) returns jsonb language sql immutable as $$
  select to_jsonb(t) - 'key' from (values
    ('current assets', 'asset', null, null), ('fixed assets', 'asset', 'fixed_asset', null), ('investments', 'asset', null, null),
    ('misc. expenses (asset)', 'asset', null, null), ('deposits (asset)', 'asset', null, null), ('loans & advances (asset)', 'asset', null, null),
    ('stock-in-hand', 'asset', null, null), ('branch / divisions', 'asset', null, null), ('suspense a/c', 'asset', null, null),
    ('bank accounts', 'asset', 'bank', null), ('cash-in-hand', 'asset', 'cash', null), ('sundry debtors', 'asset', 'receivable', 'customer'),
    ('current liabilities', 'liability', null, null), ('loans (liability)', 'liability', null, null), ('bank od a/c', 'liability', null, null),
    ('bank occ a/c', 'liability', null, null), ('duties & taxes', 'liability', 'tax', null), ('provisions', 'liability', null, null),
    ('secured loans', 'liability', null, null), ('unsecured loans', 'liability', null, null), ('sundry creditors', 'liability', 'payable', 'vendor'),
    ('capital account', 'equity', null, null), ('reserves & surplus', 'equity', null, null),
    ('sales accounts', 'income', null, null), ('direct incomes', 'income', null, null), ('indirect incomes', 'income', null, null),
    ('purchase accounts', 'expense', null, null), ('direct expenses', 'expense', null, null), ('indirect expenses', 'expense', null, null)
  ) t(key, root, atype, party) where t.key = lower(btrim(coalesce(p_name, '')))
$$;

-- Walk up the staged groups until a reserved Tally group is found.
create or replace function fin._tally_class(p_batch bigint, p_group text) returns jsonb language plpgsql stable as $$
declare g text := p_group; r jsonb; i int;
begin
  for i in 1..12 loop
    exit when g is null or btrim(g) = '';
    r := fin._tally_primary(g);
    if r is not null then return r; end if;
    select data ->> 'parent' into g from fin.import_row where batch_id = p_batch and kind = 'group' and lower(data ->> 'name') = lower(btrim(g)) limit 1;
  end loop;
  return null;
end $$;

-- ============================================================ Tally: stage
create or replace function fin.import_tally_stage(p_org uuid, p_xml text, p_file text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare x xml; b bigint; v_company text; n_g int; n_l int; n_v int; n_skip int; n_err int;
begin
  if not fin.has_role(p_org, 'accountant') then raise exception 'You cannot import into these books'; end if;
  if not exists (select 1 from fin.settings where org_id = p_org) then raise exception 'Set up the books first'; end if;
  if p_xml is null or length(p_xml) < 20 then raise exception 'The file is empty'; end if;
  if length(p_xml) > 60000000 then raise exception 'The file is too large; export it one financial year at a time'; end if;
  begin x := fin._xml_parse(p_xml);
  exception when others then raise exception 'This does not look like a Tally XML file (%)', left(sqlerrm, 120); end;
  if coalesce(array_length(xpath('//VOUCHER', x), 1), 0) > 100000 or coalesce(array_length(xpath('//LEDGER', x), 1), 0) > 20000 then
    raise exception 'The file has too many vouchers or ledgers for one import (limit 100,000 vouchers, 20,000 ledgers); export it one financial year at a time';
  end if;
  v_company := nullif(fin._xs((xpath('//SVCURRENTCOMPANY', x))[1], '.'), '');
  insert into fin.import_batch (org_id, kind, file_name, company) values (p_org, 'tally', left(p_file, 200), left(v_company, 200)) returning id into b;
  perform set_config('fin.quiet', 'on', true);

  insert into fin.import_row (org_id, batch_id, row_no, kind, data)
  select p_org, b, t.i, 'group', jsonb_build_object('name', btrim(fin._xs(t.node, '@NAME')), 'parent', btrim(fin._xs(t.node, './PARENT')))
  from unnest(xpath('//GROUP[@NAME]', x)) with ordinality t(node, i);

  insert into fin.import_row (org_id, batch_id, row_no, kind, data)
  select p_org, b, t.i, 'ledger', jsonb_build_object(
    'name', left(btrim(fin._xs(t.node, '@NAME')), 160), 'parent', btrim(fin._xs(t.node, './PARENT')),
    'opening', fin._tally_amt(fin._xs(t.node, './OPENINGBALANCE'))::text,
    'gstin', upper(btrim(coalesce(nullif(fin._xs(t.node, './PARTYGSTIN'), ''), fin._xs(t.node, './LEDGSTREGDETAILS.LIST/GSTIN'), ''))),
    'email', btrim(fin._xs(t.node, './EMAIL')), 'phone', left(btrim(coalesce(nullif(fin._xs(t.node, './LEDGERPHONE'), ''), fin._xs(t.node, './LEDGERMOBILE'), '')), 20))
  from unnest(xpath('//LEDGER[@NAME]', x)) with ordinality t(node, i);

  insert into fin.import_row (org_id, batch_id, row_no, kind, data, status, error)
  select p_org, b, q.i, 'voucher',
    jsonb_build_object('type', q.vt, 'number', q.num, 'date', q.d, 'narration', left(q.nar, 500), 'entries', q.entries),
    case when q.canc or q.opt or q.del or lower(q.vt) in ('sales order', 'purchase order', 'delivery note', 'receipt note', 'rejections in', 'rejections out',
           'stock journal', 'memorandum', 'reversing journal', 'physical stock', 'job work in order', 'job work out order', 'material in', 'material out') then 'skipped'
         when q.d is null then 'error' when q.n_entries < 2 then 'error' when q.n_entries > 200 then 'error' when q.tot <> 0 then 'error' else 'ok' end,
    case when q.canc then 'Cancelled in Tally' when q.opt then 'Optional voucher (not posted in Tally)' when q.del then 'Delete action'
         when lower(q.vt) in ('sales order', 'purchase order', 'delivery note', 'receipt note', 'rejections in', 'rejections out',
           'stock journal', 'memorandum', 'reversing journal', 'physical stock', 'job work in order', 'job work out order', 'material in', 'material out') then 'Not an accounting voucher: ' || q.vt
         when q.d is null then 'The date is missing or not in Tally format'
         when q.n_entries < 2 then 'Fewer than two ledger entries'
         when q.n_entries > 200 then 'More than 200 ledger entries'
         when q.tot <> 0 then 'Does not balance: entries differ by ' || q.tot end
  from (
    select t.i, coalesce(nullif(fin._xs(t.node, '@VCHTYPE'), ''), fin._xs(t.node, './VOUCHERTYPENAME')) vt,
           btrim(fin._xs(t.node, './VOUCHERNUMBER')) num, btrim(fin._xs(t.node, './NARRATION')) nar,
           to_char(fin._tally_date(fin._xs(t.node, './DATE')), 'YYYY-MM-DD') d,
           lower(fin._xs(t.node, './ISCANCELLED')) = 'yes' canc, lower(fin._xs(t.node, './ISOPTIONAL')) = 'yes' opt, lower(fin._xs(t.node, '@ACTION')) = 'delete' del,
           e.entries, jsonb_array_length(e.entries) n_entries,
           (select coalesce(sum(fin._tally_amt(el ->> 'a')), 0) from jsonb_array_elements(e.entries) el) tot
    from unnest(xpath('//VOUCHER', x)) with ordinality t(node, i)
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object('l', btrim(fin._xs(en, './LEDGERNAME')), 'a', btrim(fin._xs(en, './AMOUNT')))), '[]'::jsonb) entries
      from unnest(xpath('/*/ALLLEDGERENTRIES.LIST|/*/LEDGERENTRIES.LIST|/*/ALLINVENTORYENTRIES.LIST/ACCOUNTINGALLOCATIONS.LIST|/*/INVENTORYENTRIES.LIST/ACCOUNTINGALLOCATIONS.LIST', t.node)) en
      where btrim(fin._xs(en, './LEDGERNAME')) <> '' and fin._tally_amt(fin._xs(en, './AMOUNT')) <> 0
    ) e
  ) q;

  perform set_config('fin.quiet', '', true);
  select count(*) filter (where kind = 'group'), count(*) filter (where kind = 'ledger'), count(*) filter (where kind = 'voucher' and status = 'ok'),
         count(*) filter (where kind = 'voucher' and status = 'skipped'), count(*) filter (where status = 'error')
    into n_g, n_l, n_v, n_skip, n_err from fin.import_row where batch_id = b;
  update fin.import_batch set counts = jsonb_build_object('groups', n_g, 'ledgers', n_l, 'vouchers', n_v, 'skipped', n_skip, 'errors', n_err) where id = b;
  perform fin._log(p_org, 'batch', 'added', 'import_batch', b::text, 'Tally file staged', null, null, null, (select counts from fin.import_batch where id = b));
  return b;
end $$;

-- Choose which existing account a Tally ledger should go to (before the masters are committed).
create or replace function fin.import_map_ledger(p_row bigint, p_account bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare r fin.import_row;
begin
  select * into r from fin.import_row where id = p_row and kind = 'ledger';
  if not found or not fin.has_role(r.org_id, 'accountant') then raise exception 'Not allowed'; end if;
  if r.status = 'done' then raise exception 'This ledger is already imported'; end if;
  if p_account is not null and not fin.postable(r.org_id, p_account) then raise exception 'Choose an account that can be posted to'; end if;
  update fin.import_row set data = case when p_account is null then data - 'map_account' else data || jsonb_build_object('map_account', p_account) end where id = r.id;
end $$;

-- ============================================================ Tally: commit
create or replace function fin.import_tally_masters(p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b fin.import_batch; s fin.settings; r record; c jsonb; v_root text; v_id bigint; v_acc fin.account; v_n int := 0; v_code int; v_new boolean;
  n_acc int := 0; n_par int := 0; n_err int := 0; v_map bigint; v_parent bigint; v_name text; v_atype text;
begin
  select * into b from fin.import_batch where id = p_batch for update;
  if not found or b.kind <> 'tally' then raise exception 'Import not found'; end if;
  if not fin.has_role(b.org_id, 'accountant') then raise exception 'You cannot import into these books'; end if;
  select * into s from fin.settings where org_id = b.org_id;
  select coalesce(max(substr(code, 2)::int), 0) into v_code from fin.account where org_id = b.org_id and code ~ '^T[0-9]{5}$';
  perform set_config('fin.quiet', 'on', true);
  for r in select * from fin.import_row where batch_id = p_batch and kind = 'ledger' and status in ('ok', 'error', 'waiting') order by row_no loop
    v_name := r.data ->> 'name'; v_new := false; v_id := null;
    v_map := nullif(r.data ->> 'map_account', '')::bigint;
    c := fin._tally_class(p_batch, r.data ->> 'parent');
    if v_map is not null then
      v_id := v_map;
      select * into v_acc from fin.account where id = v_map and org_id = b.org_id;
      update fin.import_row set status = 'done', target_id = v_id, error = null, data = data || jsonb_build_object('target', 'account', 'root', v_acc.root_type) where id = r.id;
      n_acc := n_acc + 1; continue;
    end if;
    if lower(v_name) = 'profit & loss a/c' then
      v_id := coalesce(s.surplus_account, (select id from fin.account where org_id = b.org_id and code = '3200'));
      if v_id is null then
        update fin.import_row set status = 'error', error = 'Choose the surplus account in settings first' where id = r.id; n_err := n_err + 1; continue;
      end if;
      update fin.import_row set status = 'done', target_id = v_id, error = null, data = data || jsonb_build_object('target', 'account', 'root', 'equity') where id = r.id;
      n_acc := n_acc + 1; continue;
    end if;
    if c is null then
      update fin.import_row set status = 'error', error = left('Unknown Tally group "' || coalesce(r.data ->> 'parent', '') || '"; choose an account to map it to', 400) where id = r.id;
      n_err := n_err + 1; continue;
    end if;
    v_root := c ->> 'root';
    if c ->> 'party' is not null then
      insert into fin.party (org_id, kind, name, gstin, email, phone)
      values (b.org_id, c ->> 'party', v_name,
              case when r.data ->> 'gstin' ~ '^[0-9]{2}[A-Z0-9]{13}$' then r.data ->> 'gstin' end,
              case when r.data ->> 'email' ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then r.data ->> 'email' end,
              nullif(r.data ->> 'phone', ''))
      on conflict (org_id, name) do nothing;
      select id into v_id from fin.party where org_id = b.org_id and name = v_name;
      update fin.import_row set status = 'done', target_id = v_id, error = null,
        data = data || jsonb_build_object('target', 'party', 'root', v_root, 'party_kind', c ->> 'party') where id = r.id;
      n_par := n_par + 1; continue;
    end if;
    select * into v_acc from fin.account where org_id = b.org_id and lower(name) = lower(v_name) and not is_group order by id limit 1;
    if found then
      v_id := v_acc.id;
    else
      v_code := v_code + 1;
      v_parent := (select id from fin.account where org_id = b.org_id and code = case v_root when 'asset' then '1000' when 'liability' then '2000' when 'equity' then '3000' when 'income' then '4000' else '5000' end);
      v_atype := c ->> 'atype';
      insert into fin.account (org_id, code, name, root_type, account_type, parent_id, tally_group)
      values (b.org_id, 'T' || lpad(v_code::text, 5, '0'), left(v_name, 120), v_root, v_atype, v_parent, left(r.data ->> 'parent', 80))
      returning id into v_id;
      v_new := true;
      v_acc.root_type := v_root;
    end if;
    update fin.import_row set status = 'done', target_id = v_id, error = null,
      data = data || jsonb_build_object('target', 'account', 'root', v_acc.root_type, 'new', v_new) where id = r.id;
    n_acc := n_acc + 1;
  end loop;
  perform set_config('fin.quiet', '', true);
  perform fin._log(b.org_id, 'batch', 'added', 'import_batch', b.id::text, 'Tally ledgers imported', null, null, null, jsonb_build_object('accounts', n_acc, 'parties', n_par, 'errors', n_err));
  return jsonb_build_object('accounts', n_acc, 'parties', n_par, 'errors', n_err);
end $$;

-- Opening balances of the financial year from the ledger masters, posted as the organisation's opening voucher.
-- Result: the voucher number, or 'pending:<approval id>' (repeat after approval).
create or replace function fin.import_tally_openings(p_batch bigint, p_fy text) returns text
language plpgsql security definer set search_path = '' as $$
declare b fin.import_batch; s fin.settings; v_bad int; v_dr numeric; v_cr numeric;
begin
  select * into b from fin.import_batch where id = p_batch for update;
  if not found or b.kind <> 'tally' then raise exception 'Import not found'; end if;
  if fin.role(b.org_id) is distinct from 'admin' then raise exception 'Only finance admins can import opening balances'; end if;
  if p_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Financial year looks like 2026-27'; end if;
  select * into s from fin.settings where org_id = b.org_id;
  if exists (select 1 from fin.voucher where org_id = b.org_id and kind = 'opening' and status = 'posted' and fin.fy(date) = p_fy) then
    return (select number from fin.voucher where org_id = b.org_id and kind = 'opening' and status = 'posted' and fin.fy(date) = p_fy order by id limit 1);
  end if;
  if not exists (select 1 from fin.opening_balance where org_id = b.org_id and fy = p_fy) then
    if exists (select 1 from fin.import_row where batch_id = b.id and kind = 'ledger' and status in ('ok', 'error', 'waiting') and (data ->> 'opening')::numeric <> 0) then
      raise exception 'Import the ledgers first';
    end if;
    perform set_config('fin.quiet', 'on', true);
    update fin.import_row set status = 'error', error = 'Opening balance on an income or expense ledger; carry it into the surplus account instead'
     where batch_id = b.id and kind = 'ledger' and status = 'done' and data ->> 'root' in ('income', 'expense') and (data ->> 'opening')::numeric <> 0;
    insert into fin.opening_balance (org_id, fy, account_id, party_id, debit, credit, memo)
    select b.org_id, p_fy,
           case when r.data ->> 'target' = 'party' then (case r.data ->> 'party_kind' when 'customer' then s.receivable_account else s.payable_account end) else r.target_id end,
           case when r.data ->> 'target' = 'party' then r.target_id end,
           case when (r.data ->> 'opening')::numeric < 0 then -(r.data ->> 'opening')::numeric else 0 end,
           case when (r.data ->> 'opening')::numeric > 0 then (r.data ->> 'opening')::numeric else 0 end,
           'Tally opening: ' || left(r.data ->> 'name', 150)
    from fin.import_row r
    where r.batch_id = b.id and r.kind = 'ledger' and r.status = 'done' and (r.data ->> 'opening')::numeric <> 0 and r.data ->> 'root' in ('asset', 'liability', 'equity');
    perform set_config('fin.quiet', '', true);
    select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into v_dr, v_cr from fin.opening_balance where org_id = b.org_id and fy = p_fy;
    if v_dr = 0 then raise exception 'The file has no opening balances'; end if;
    if v_dr <> v_cr then raise exception 'Opening debits (%) and credits (%) in the file differ by %', v_dr, v_cr, abs(v_dr - v_cr); end if;
  end if;
  update fin.import_batch set fy = p_fy where id = b.id;
  return fin.post_opening(b.org_id, p_fy);
end $$;

-- Vouchers: each becomes a journal that repeats the Tally entries; posted in batches. Result counts include what is left.
create or replace function fin.import_tally_vouchers(p_batch bigint, p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b fin.import_batch; s fin.settings; r record; e record; v_vid bigint; v_res text; v_line int; v_acc bigint; v_party bigint; v_amt numeric(15,2);
  v_done int := 0; v_err int := 0; v_wait int := 0; v_left int; v_reason text; l record; v_target jsonb;
begin
  select * into b from fin.import_batch where id = p_batch;
  if not found or b.kind <> 'tally' then raise exception 'Import not found'; end if;
  if not fin.can_write(b.org_id) then raise exception 'You cannot post in these books'; end if;
  select * into s from fin.settings where org_id = b.org_id;
  perform set_config('fin.quiet', 'on', true);
  for r in select * from fin.import_row where batch_id = p_batch and kind = 'voucher' and status = 'ok' order by row_no limit greatest(1, least(p_limit, 500)) loop
    begin
      insert into fin.voucher (org_id, kind, date, reference, narration)
      values (b.org_id, 'journal', (r.data ->> 'date')::date, left(coalesce(r.data ->> 'type', 'Voucher') || ' ' || coalesce(r.data ->> 'number', ''), 80),
              left('Tally: ' || coalesce(nullif(r.data ->> 'narration', ''), coalesce(r.data ->> 'type', '') || ' ' || coalesce(r.data ->> 'number', '')), 500))
      returning id into v_vid;
      v_line := 0;
      for e in select x.l, x.a from jsonb_to_recordset(r.data -> 'entries') x(l text, a text) loop
        v_target := null; v_acc := null; v_party := null;
        select i.data || jsonb_build_object('id', i.target_id) into v_target from fin.import_row i
         where i.batch_id = p_batch and i.kind = 'ledger' and i.status = 'done' and lower(i.data ->> 'name') = lower(e.l) limit 1;
        if v_target is not null then
          if v_target ->> 'target' = 'party' then
            v_party := (v_target ->> 'id')::bigint;
            v_acc := case v_target ->> 'party_kind' when 'customer' then s.receivable_account else s.payable_account end;
          else v_acc := (v_target ->> 'id')::bigint; end if;
        else
          select id into v_acc from fin.account where org_id = b.org_id and lower(name) = lower(e.l) and not is_group order by id limit 1;
          if v_acc is null then
            select p.id, case when p.kind = 'vendor' then s.payable_account else s.receivable_account end into v_party, v_acc from fin.party p where p.org_id = b.org_id and p.name = e.l;
          end if;
        end if;
        if v_acc is null then raise exception 'Ledger "%" is not in your books; import the ledgers first', e.l; end if;
        v_amt := round(fin._tally_amt(e.a), 2);
        if v_amt = 0 then continue; end if;
        v_line := v_line + 1;
        insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit)
        values (b.org_id, v_vid, v_line, v_acc, v_party, case when v_amt < 0 then -v_amt else 0 end, case when v_amt > 0 then v_amt else 0 end);
      end loop;
      v_res := fin.post_voucher(v_vid);
      if v_res like 'pending:%' then
        update fin.import_row set status = 'waiting', voucher_id = v_vid, error = 'Waiting for approval (' || v_res || ')' where id = r.id;
        v_wait := v_wait + 1;
      else
        update fin.import_row set status = 'done', voucher_id = v_vid, error = null, data = data || jsonb_build_object('posted_as', v_res) where id = r.id;
        v_done := v_done + 1;
      end if;
    exception when others then
      v_reason := sqlerrm;
      update fin.import_row set status = 'error', error = left(v_reason, 400) where id = r.id;
      v_err := v_err + 1;
    end;
  end loop;
  perform set_config('fin.quiet', '', true);
  select count(*) into v_left from fin.import_row where batch_id = p_batch and kind = 'voucher' and status = 'ok';
  if v_left = 0 then update fin.import_batch set status = 'committed', committed_at = now() where id = b.id; end if;
  if v_done + v_err + v_wait > 0 then
    perform fin._log(b.org_id, 'batch', 'added', 'import_batch', b.id::text, 'Tally vouchers imported', null, null, null,
                     jsonb_build_object('posted', v_done, 'errors', v_err, 'waiting', v_wait, 'left', v_left));
  end if;
  return jsonb_build_object('posted', v_done, 'errors', v_err, 'waiting', v_wait, 'left', v_left);
end $$;

-- Per Tally ledger: closing figure in the file (opening plus its voucher entries) against the books. Debit minus credit.
-- Meaningful for a fresh import; "diff" is zero when the books match the file to the paisa.
create or replace function fin.import_tb_compare(p_batch bigint)
returns table (ledger text, kind text, source_closing numeric, books_closing numeric, diff numeric)
language plpgsql stable security definer set search_path = '' as $$
declare b fin.import_batch;
begin
  select * into b from fin.import_batch where id = p_batch;
  if not found or not fin.has_role(b.org_id, 'accountant') then raise exception 'Not allowed'; end if;
  return query
  with led as (
    select r.data ->> 'name' nm, r.data ->> 'target' tgt, r.target_id tid, r.data ->> 'party_kind' pk,
           -((r.data ->> 'opening')::numeric) op
    from fin.import_row r where r.batch_id = p_batch and r.kind = 'ledger'
  ), mv as (
    select lower(el ->> 'l') nm, sum(-fin._tally_amt(el ->> 'a')) amt
    from fin.import_row v cross join lateral jsonb_array_elements(v.data -> 'entries') el
    where v.batch_id = p_batch and v.kind = 'voucher' and v.status in ('ok', 'done', 'waiting') group by 1
  ), src as (
    select l.nm, l.tgt, l.tid, l.pk, l.op + coalesce(m.amt, 0) closing from led l left join mv m on m.nm = lower(l.nm)
  ), bk as (
    select s.nm, coalesce(case when s.tgt = 'party' then
        (select sum(g.debit - g.credit) from fin.gl_entry g where g.org_id = b.org_id and g.party_id = s.tid)
      else (select sum(g.debit - g.credit) from fin.gl_entry g where g.org_id = b.org_id and g.account_id = s.tid and g.party_id is null) end, 0) bal
    from src s
  )
  select s.nm, coalesce(s.tgt, 'unmapped'), s.closing, k.bal, s.closing - k.bal
  from src s join bk k on k.nm = s.nm
  where s.closing <> 0 or k.bal <> 0
  order by (s.closing - k.bal) = 0, s.nm;
end $$;

-- ============================================================ CSV staging
create or replace function fin._csv_num(p text) returns numeric language sql immutable as $$
  select case when p is null or btrim(p) = '' then 0::numeric
              when regexp_replace(p, '[,\s]', '', 'g') ~ '^[0-9]+(\.[0-9]{1,2})?$' then regexp_replace(p, '[,\s]', '', 'g')::numeric
              else null end
$$;

-- p_rows: array of objects with lower-case keys. chart: code, name, type, parent, account_type, group, tally_group.
-- parties: name, kind, gstin, state, email, phone, address. opening: account, party, debit, credit, memo.
create or replace function fin.import_csv_stage(p_org uuid, p_kind text, p_rows jsonb, p_file text default null, p_fy text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b bigint; v_kind text; n int; n_ok int; n_err int; n_skip int; v_dr numeric := 0; v_cr numeric := 0;
begin
  if not fin.has_role(p_org, 'accountant') then raise exception 'You cannot import into these books'; end if;
  if p_kind not in ('chart', 'parties', 'opening') then raise exception 'Unknown import'; end if;
  if p_kind = 'opening' and (p_fy is null or p_fy !~ '^[0-9]{4}-[0-9]{2}$') then raise exception 'Financial year looks like 2026-27'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'No rows'; end if;
  n := jsonb_array_length(p_rows);
  if n = 0 then raise exception 'The file has no rows'; end if;
  if n > 5000 then raise exception 'At most 5,000 rows at a time (this file has %)', n; end if;
  v_kind := 'csv_' || p_kind;
  insert into fin.import_batch (org_id, kind, file_name, fy) values (p_org, v_kind, left(p_file, 200), p_fy) returning id into b;
  perform set_config('fin.quiet', 'on', true);

  if p_kind = 'chart' then
    insert into fin.import_row (org_id, batch_id, row_no, kind, data, status, error)
    select p_org, b, z.i, 'chart', z.d,
      case when z.err is not null then 'error' when z.have then 'skipped' else 'ok' end,
      coalesce(z.err, case when z.have then 'Already in your chart; left unchanged' end)
    from (
      select y.*, case
          when y.code !~ '^[0-9A-Z][0-9A-Z.-]{0,14}$' then 'Code must be capital letters, digits, dot or dash (up to 15)'
          when y.nm = '' or char_length(y.nm) > 120 then 'Name is missing or longer than 120 characters'
          when y.root is null then 'Type must be asset, liability, equity, income or expense'
          when y.dup > 1 then 'This code appears again in the file'
          when y.parent <> '' and not exists (select 1 from fin.account a where a.org_id = p_org and a.code = y.parent)
               and not exists (select 1 from jsonb_to_recordset(p_rows) w(code text) where upper(btrim(w.code)) = y.parent) then 'Parent code ' || y.parent || ' not found'
          when y.atype is not null and y.atype not in ('bank', 'cash', 'receivable', 'payable', 'tax', 'fixed_asset', 'round_off') then 'Account type not recognised'
        end err,
        exists (select 1 from fin.account a where a.org_id = p_org and a.code = y.code) have,
        jsonb_build_object('code', y.code, 'name', y.nm, 'root', y.root, 'parent', y.parent, 'atype', y.atype, 'is_group', y.grp, 'tally_group', y.tg) d
      from (
        select w.i, upper(btrim(coalesce(w.o ->> 'code', ''))) code, btrim(coalesce(w.o ->> 'name', '')) nm,
          case lower(btrim(coalesce(w.o ->> 'type', ''))) when 'asset' then 'asset' when 'assets' then 'asset' when 'liability' then 'liability' when 'liabilities' then 'liability'
            when 'equity' then 'equity' when 'capital' then 'equity' when 'funds' then 'equity' when 'income' then 'income' when 'revenue' then 'income'
            when 'expense' then 'expense' when 'expenses' then 'expense' end root,
          upper(btrim(coalesce(w.o ->> 'parent', ''))) parent,
          nullif(lower(btrim(coalesce(w.o ->> 'account_type', ''))), '') atype,
          lower(btrim(coalesce(w.o ->> 'group', ''))) in ('yes', 'y', 'true', '1', 'group') grp,
          left(nullif(btrim(coalesce(w.o ->> 'tally_group', '')), ''), 80) tg,
          count(*) over (partition by upper(btrim(coalesce(w.o ->> 'code', '')))) dup
        from jsonb_array_elements(p_rows) with ordinality w(o, i)
      ) y
    ) z;
  elsif p_kind = 'parties' then
    insert into fin.import_row (org_id, batch_id, row_no, kind, data, status, error)
    select p_org, b, z.i, 'party', z.d,
      case when z.err is not null then 'error' when z.have then 'skipped' else 'ok' end,
      coalesce(z.err, case when z.have then 'A party with this name exists; left unchanged' end)
    from (
      select y.*, case
          when y.nm = '' or char_length(y.nm) > 160 then 'Name is missing or longer than 160 characters'
          when y.kind is null then 'Kind must be customer, vendor or both'
          when y.gstin <> '' and y.gstin !~ '^[0-9]{2}[A-Z0-9]{13}$' then 'GSTIN is not 15 characters'
          when y.email <> '' and y.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then 'Email is not valid'
          when y.dup > 1 then 'This name appears again in the file'
        end err,
        exists (select 1 from fin.party p where p.org_id = p_org and p.name = y.nm) have,
        jsonb_build_object('name', y.nm, 'kind', y.kind, 'gstin', y.gstin, 'state', coalesce(nullif(y.state, ''), nullif(left(y.gstin, 2), '')), 'email', y.email, 'phone', y.phone, 'address', y.addr) d
      from (
        select w.i, btrim(coalesce(w.o ->> 'name', '')) nm,
          case lower(btrim(coalesce(w.o ->> 'kind', 'customer'))) when '' then 'customer' when 'customer' then 'customer' when 'debtor' then 'customer' when 'vendor' then 'vendor'
            when 'supplier' then 'vendor' when 'creditor' then 'vendor' when 'both' then 'both' end kind,
          upper(btrim(coalesce(w.o ->> 'gstin', ''))) gstin, btrim(coalesce(w.o ->> 'state', '')) state, btrim(coalesce(w.o ->> 'email', '')) email,
          left(btrim(coalesce(w.o ->> 'phone', '')), 20) phone, left(btrim(coalesce(w.o ->> 'address', '')), 500) addr,
          count(*) over (partition by btrim(coalesce(w.o ->> 'name', ''))) dup
        from jsonb_array_elements(p_rows) with ordinality w(o, i)
      ) y
    ) z;
  else
    insert into fin.import_row (org_id, batch_id, row_no, kind, data, status, error, target_id)
    select p_org, b, z.i, 'opening', z.d, case when z.err is not null then 'error' else 'ok' end, z.err, z.aid
    from (
      select y.*, a.id aid, case
          when a.id is null then 'Account code not found'
          when a.is_group or not a.active then 'Not an active posting account'
          when a.root_type in ('income', 'expense') then 'Opening balances go on assets, liabilities and equity only'
          when y.party <> '' and p.id is null then 'Party not found'
          when y.dr is null or y.cr is null then 'Debit or credit is not a number with up to two decimals'
          when (y.dr > 0) = (y.cr > 0) then 'Enter either a debit or a credit'
        end err,
        jsonb_build_object('account', y.code, 'party', y.party, 'party_id', p.id, 'debit', y.dr, 'credit', y.cr, 'memo', y.memo) d
      from (
        select w.i, upper(btrim(coalesce(w.o ->> 'account', ''))) code, btrim(coalesce(w.o ->> 'party', '')) party,
          fin._csv_num(w.o ->> 'debit') dr, fin._csv_num(w.o ->> 'credit') cr, left(btrim(coalesce(w.o ->> 'memo', '')), 200) memo
        from jsonb_array_elements(p_rows) with ordinality w(o, i)
      ) y
      left join fin.account a on a.org_id = p_org and a.code = y.code
      left join fin.party p on p.org_id = p_org and p.name = y.party
    ) z;
    select coalesce(sum((data ->> 'debit')::numeric), 0), coalesce(sum((data ->> 'credit')::numeric), 0) into v_dr, v_cr
      from fin.import_row where batch_id = b and status = 'ok';
  end if;
  perform set_config('fin.quiet', '', true);
  select count(*) filter (where status = 'ok'), count(*) filter (where status = 'error'), count(*) filter (where status = 'skipped') into n_ok, n_err, n_skip from fin.import_row where batch_id = b;
  update fin.import_batch set counts = jsonb_build_object('rows', n, 'ok', n_ok, 'errors', n_err, 'skipped', n_skip, 'debit', v_dr, 'credit', v_cr) where id = b;
  return b;
end $$;

-- Commits the good rows of a CSV batch (rows with errors are left out). Result: 'ok', or for openings the voucher number / 'pending:<id>'.
create or replace function fin.import_csv_commit(p_batch bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare b fin.import_batch; v_n int; v_dr numeric; v_cr numeric; v_res text;
begin
  select * into b from fin.import_batch where id = p_batch for update;
  if not found or b.kind not like 'csv\_%' then raise exception 'Import not found'; end if;
  if b.status <> 'staged' then raise exception 'This import is already %', b.status; end if;
  if not fin.has_role(b.org_id, 'accountant') then raise exception 'You cannot import into these books'; end if;
  perform set_config('fin.quiet', 'on', true);
  if b.kind = 'csv_chart' then
    insert into fin.account (org_id, code, name, root_type, account_type, is_group, tally_group)
    select b.org_id, r.data ->> 'code', r.data ->> 'name', r.data ->> 'root', nullif(r.data ->> 'atype', ''), coalesce((r.data ->> 'is_group')::boolean, false), r.data ->> 'tally_group'
    from fin.import_row r where r.batch_id = b.id and r.status = 'ok' order by r.row_no
    on conflict (org_id, code) do nothing;
    update fin.account a set parent_id = p.id
      from fin.import_row r join fin.account p on p.org_id = b.org_id and p.code = r.data ->> 'parent'
     where r.batch_id = b.id and r.status = 'ok' and r.data ->> 'parent' <> '' and a.org_id = b.org_id and a.code = r.data ->> 'code' and a.parent_id is null;
    update fin.import_row set status = 'done' where batch_id = b.id and status = 'ok';
    get diagnostics v_n = row_count;
    v_res := 'ok';
  elsif b.kind = 'csv_parties' then
    insert into fin.party (org_id, kind, name, gstin, state_code, email, phone, address)
    select b.org_id, r.data ->> 'kind', r.data ->> 'name', nullif(r.data ->> 'gstin', ''),
           case when r.data ->> 'state' ~ '^[0-9]{2}$' then r.data ->> 'state' end, nullif(r.data ->> 'email', ''), nullif(r.data ->> 'phone', ''), nullif(r.data ->> 'address', '')
    from fin.import_row r where r.batch_id = b.id and r.status = 'ok' order by r.row_no
    on conflict (org_id, name) do nothing;
    update fin.import_row set status = 'done' where batch_id = b.id and status = 'ok';
    v_res := 'ok';
  else
    if fin.role(b.org_id) is distinct from 'admin' then raise exception 'Only finance admins can import opening balances'; end if;
    if exists (select 1 from fin.opening_balance where org_id = b.org_id and fy = b.fy) then raise exception 'Opening balances for % are already entered; remove them first', b.fy; end if;
    select coalesce(sum((data ->> 'debit')::numeric), 0), coalesce(sum((data ->> 'credit')::numeric), 0) into v_dr, v_cr from fin.import_row where batch_id = b.id and status = 'ok';
    if v_dr = 0 then raise exception 'There are no valid opening rows'; end if;
    if v_dr <> v_cr then raise exception 'Debits (%) and credits (%) differ by %; fix the file first', v_dr, v_cr, abs(v_dr - v_cr); end if;
    insert into fin.opening_balance (org_id, fy, account_id, party_id, debit, credit, memo)
    select b.org_id, b.fy, r.target_id, nullif(r.data ->> 'party_id', '')::bigint, (r.data ->> 'debit')::numeric, (r.data ->> 'credit')::numeric, nullif(r.data ->> 'memo', '')
    from fin.import_row r where r.batch_id = b.id and r.status = 'ok';
    update fin.import_row set status = 'done' where batch_id = b.id and status = 'ok';
    perform set_config('fin.quiet', '', true);
    v_res := fin.post_opening(b.org_id, b.fy);
  end if;
  perform set_config('fin.quiet', '', true);
  update fin.import_batch set status = 'committed', committed_at = now() where id = b.id;
  perform fin._log(b.org_id, 'batch', 'added', 'import_batch', b.id::text, b.kind || ' imported', null, null, null, b.counts);
  return v_res;
end $$;

create or replace function fin.import_cancel(p_batch bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.import_batch;
begin
  select * into b from fin.import_batch where id = p_batch;
  if not found or not fin.has_role(b.org_id, 'accountant') then raise exception 'Not allowed'; end if;
  if b.status = 'committed' then raise exception 'A committed import cannot be cancelled'; end if;
  perform set_config('fin.quiet', 'on', true);
  delete from fin.import_row where batch_id = b.id and status <> 'done';
  perform set_config('fin.quiet', '', true);
  update fin.import_batch set status = 'cancelled' where id = b.id;
end $$;

-- ============================================================ Tally export
create or replace function fin._tally_group(a fin.account) returns text language sql immutable as $$
  select coalesce(a.tally_group, case a.account_type
    when 'bank' then 'Bank Accounts' when 'cash' then 'Cash-in-Hand' when 'receivable' then 'Sundry Debtors' when 'payable' then 'Sundry Creditors'
    when 'tax' then 'Duties & Taxes' when 'fixed_asset' then 'Fixed Assets'
    else case a.root_type when 'asset' then 'Current Assets' when 'liability' then 'Current Liabilities' when 'equity' then 'Capital Account'
                          when 'income' then 'Indirect Incomes' else 'Indirect Expenses' end end)
$$;

create or replace function fin.export_tally(p_org uuid, p_fy text, p_part text default 'all') returns text
language plpgsql security definer set search_path = '' as $$
declare v_from date; v_to date; v_company text; v_masters text := ''; v_vouchers text := ''; v_groups text := ''; v_out text;
begin
  if fin.role(p_org) is null then raise exception 'Not allowed'; end if;
  if p_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Financial year looks like 2026-27'; end if;
  if p_part not in ('all', 'masters', 'vouchers') then raise exception 'Unknown part'; end if;
  v_from := fin.fy_start(p_fy); v_to := (v_from + interval '1 year' - interval '1 day')::date;
  select coalesce(legal_name, brand_name) into v_company from fin.settings where org_id = p_org;

  drop table if exists pg_temp._txl;
  create temp table _txl (account_id bigint, party_id bigint, name text, grp text, root text, code text, opening numeric, gstin text, email text);
  -- accounts (a receivable or payable control account is dropped when everything on it is held by parties)
  insert into pg_temp._txl (account_id, party_id, name, grp, root, code, opening)
  select a.id, null, a.name, fin._tally_group(a), a.root_type, a.code, 0
  from fin.account a
  where a.org_id = p_org and not a.is_group
    and (a.account_type not in ('receivable', 'payable')
         or not exists (select 1 from fin.gl_entry g where g.account_id = a.id and g.party_id is not null)
         or exists (select 1 from fin.gl_entry g where g.account_id = a.id and g.party_id is null));
  insert into pg_temp._txl (account_id, party_id, name, grp, root, code, opening, gstin, email)
  select x.account_id, x.party_id, p.name, case when a.account_type = 'receivable' then 'Sundry Debtors' else 'Sundry Creditors' end, a.root_type, a.code, 0, p.gstin, p.email
  from (select distinct g.account_id, g.party_id from fin.gl_entry g join fin.account a on a.id = g.account_id
        where g.org_id = p_org and g.party_id is not null and a.account_type in ('receivable', 'payable')) x
  join fin.party p on p.id = x.party_id join fin.account a on a.id = x.account_id;
  -- names must be unique in Tally
  update pg_temp._txl t set name = left(t.name, 100) || ' (' || t.code || ')'
   where lower(t.name) in (select lower(name) from pg_temp._txl group by 1 having count(*) > 1);
  -- opening balance of the year: balance sheet balances brought forward plus the opening voucher of this year (debit negative)
  update pg_temp._txl t set opening = -coalesce((
      select sum(g.debit - g.credit) from fin.gl_entry g join fin.voucher v on v.id = g.voucher_id join fin.account ac on ac.id = g.account_id
      where g.account_id = t.account_id
        and (case when t.party_id is not null then g.party_id = t.party_id else (g.party_id is null or ac.account_type not in ('receivable', 'payable')) end)
        and (g.date < v_from or (v.kind = 'opening' and g.date between v_from and v_to))), 0)
   where t.root in ('asset', 'liability', 'equity');

  if p_part in ('all', 'masters') then
    select coalesce(string_agg('<TALLYMESSAGE xmlns:UDF="TallyUDF"><GROUP NAME="' || fin._xesc(g.grp) || '" ACTION="Create"><NAME>' || fin._xesc(g.grp) || '</NAME><PARENT>'
      || case g.root when 'asset' then 'Current Assets' when 'liability' then 'Current Liabilities' when 'equity' then 'Capital Account'
                     when 'income' then 'Indirect Incomes' else 'Indirect Expenses' end || '</PARENT></GROUP></TALLYMESSAGE>', '' order by g.grp), '')
      into v_groups from (select grp, min(root) root from pg_temp._txl where fin._tally_primary(grp) is null group by grp) g;
    select coalesce(string_agg('<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="' || fin._xesc(t.name) || '" ACTION="Create"><NAME>' || fin._xesc(t.name) || '</NAME><PARENT>'
      || fin._xesc(t.grp) || '</PARENT><ISBILLWISEON>No</ISBILLWISEON>'
      || case when t.opening <> 0 then '<OPENINGBALANCE>' || to_char(t.opening, 'FM999999999999990.00') || '</OPENINGBALANCE>' else '' end
      || case when coalesce(t.gstin, '') <> '' then '<PARTYGSTIN>' || fin._xesc(t.gstin) || '</PARTYGSTIN>' else '' end
      || case when coalesce(t.email, '') <> '' then '<EMAIL>' || fin._xesc(t.email) || '</EMAIL>' else '' end
      || '</LEDGER></TALLYMESSAGE>', '' order by t.name), '') into v_masters from pg_temp._txl t;
    v_masters := v_groups || v_masters;
  end if;

  if p_part in ('all', 'vouchers') then
    select coalesce(string_agg(x.xml, '' order by x.date, x.id), '') into v_vouchers from (
      select v.id, v.date,
        '<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="' || fin._xesc(vt.n) || '" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>' || to_char(v.date, 'YYYYMMDD')
        || '</DATE><VOUCHERTYPENAME>' || fin._xesc(vt.n) || '</VOUCHERTYPENAME><VOUCHERNUMBER>' || fin._xesc(v.number) || '</VOUCHERNUMBER>'
        || '<NARRATION>' || fin._xesc(coalesce(v.narration, '')) || '</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>'
        || string_agg('<ALLLEDGERENTRIES.LIST><LEDGERNAME>' || fin._xesc(l.name) || '</LEDGERNAME><ISDEEMEDPOSITIVE>' || case when g.debit > 0 then 'Yes' else 'No' end
             || '</ISDEEMEDPOSITIVE><AMOUNT>' || to_char(g.credit - g.debit, 'FM999999999999990.00') || '</AMOUNT></ALLLEDGERENTRIES.LIST>', '' order by g.id)
        || '</VOUCHER></TALLYMESSAGE>' xml
      from fin.voucher v
      join fin.gl_entry g on g.voucher_id = v.id and not g.is_reversal and not g.is_closing
      join fin.account a on a.id = g.account_id
      join pg_temp._txl l on l.account_id = g.account_id and l.party_id is not distinct from (case when a.account_type in ('receivable', 'payable') then g.party_id end)
      cross join lateral (select case v.kind when 'sales_invoice' then 'Sales' when 'purchase_bill' then 'Purchase' when 'receipt' then 'Receipt' when 'payment' then 'Payment'
                                     when 'contra' then 'Contra' when 'credit_note' then 'Credit Note' when 'debit_note' then 'Debit Note' else 'Journal' end n) vt
      where v.org_id = p_org and v.status = 'posted' and v.kind not in ('opening', 'closing') and v.date between v_from and v_to
      group by v.id, v.date, v.number, v.narration, vt.n
    ) x;
  end if;

  v_out := '<?xml version="1.0" encoding="UTF-8"?>' || E'\n' || '<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>'
    || case p_part when 'vouchers' then 'Vouchers' else 'All Masters' end || '</REPORTNAME>'
    || case when v_company is not null then '<STATICVARIABLES><SVCURRENTCOMPANY>' || fin._xesc(v_company) || '</SVCURRENTCOMPANY></STATICVARIABLES>' else '' end
    || '</REQUESTDESC><REQUESTDATA>' || v_masters || v_vouchers || '</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>' || E'\n';
  drop table if exists pg_temp._txl;
  perform fin.audit_event(p_org, 'export', 'download', 'tally_xml', p_fy, 'Tally XML ' || p_part || ' ' || p_fy);
  return v_out;
end $$;

-- ============================================================ full data export
-- Tables of the organisation (everything in schema fin with an org_id), left out: anything that holds credentials or sessions.
create or replace function fin.export_begin(p_org uuid) returns table (name text, rows bigint, paged boolean)
language plpgsql security definer set search_path = '' as $$
declare r record; v_n bigint;
begin
  if not (fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head')) then raise exception 'Only the owner or the finance head can export all data'; end if;
  perform fin.audit_event(p_org, 'export', 'download', 'all_data', null, 'Full data export');
  for r in select c.relname, exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'id' and not x.attisdropped) has_id
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'fin' and c.relkind in ('r', 'p') and not c.relispartition
             and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
             and c.relname !~* '(secret|credential|session|api_key|webhook|gateway_key|import_row|demo)'
           order by c.relname loop
    execute format('select count(*) from fin.%I where org_id = $1', r.relname) into v_n using p_org;
    name := r.relname; rows := v_n; paged := r.has_id; return next;
  end loop;
end $$;

-- One page of a table: {rows: [...], last_id, more}. Keys that look like credentials are blanked.
create or replace function fin.export_table(p_org uuid, p_table text, p_after bigint default 0, p_limit integer default 2000) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_has_id boolean; v_rows jsonb; v_last bigint; v_more boolean := false; v_lim int := greatest(1, least(coalesce(p_limit, 2000), 5000));
begin
  if not (fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head')) then raise exception 'Only the owner or the finance head can export all data'; end if;
  if not exists (select 1 from fin.export_begin_names(p_org) x where x = p_table) then raise exception 'Unknown table'; end if;
  select exists (select 1 from pg_attribute x where x.attrelid = ('fin.' || quote_ident(p_table))::regclass and x.attname = 'id' and not x.attisdropped) into v_has_id;
  if v_has_id then
    execute format($q$select coalesce(jsonb_agg(fin._export_clean(to_jsonb(t)) order by t.id), '[]'::jsonb), max(t.id) from (select * from fin.%I where org_id = $1 and id > $2 order by id limit $3) t$q$, p_table)
      into v_rows, v_last using p_org, coalesce(p_after, 0), v_lim + 1;
    if jsonb_array_length(v_rows) > v_lim then
      v_more := true; v_rows := v_rows - v_lim; v_last := (v_rows -> (v_lim - 1) ->> 'id')::bigint;
    end if;
  else
    execute format($q$select coalesce(jsonb_agg(fin._export_clean(to_jsonb(t))), '[]'::jsonb) from fin.%I t where org_id = $1$q$, p_table) into v_rows using p_org;
  end if;
  return jsonb_build_object('table', p_table, 'rows', v_rows, 'last_id', v_last, 'more', v_more);
end $$;

create or replace function fin._export_clean(j jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(k, case when k ~* '(password|secret|token|api_key|key_hash|credential|logo_data)' then null else v end), '{}'::jsonb) from jsonb_each(j) e(k, v)
$$;
create or replace function fin.export_begin_names(p_org uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'fin' and c.relkind in ('r', 'p') and not c.relispartition
    and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped)
    and c.relname !~* '(secret|credential|session|api_key|webhook|gateway_key|import_row|demo)'
$$;

-- ============================================================ row security, audit, grants
alter table fin.import_batch enable row level security;
alter table fin.import_row   enable row level security;
drop policy if exists import_batch_read on fin.import_batch;
create policy import_batch_read on fin.import_batch for select to authenticated using (fin.has_role(org_id, 'accountant'));
drop policy if exists import_row_read on fin.import_row;
create policy import_row_read on fin.import_row for select to authenticated using (fin.has_role(org_id, 'accountant'));

do $$
declare t text;
begin
  foreach t in array array['import_batch', 'import_row'] loop
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;

revoke all on fin.import_batch, fin.import_row from anon, authenticated;
grant select on fin.import_batch, fin.import_row to authenticated;
grant all on fin.import_batch, fin.import_row to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin._xunesc(text), fin._xesc(text), fin._xs(xml, text), fin._tally_amt(text), fin._xml_parse(text), fin._tally_primary(text),
  fin._tally_class(bigint, text), fin._tally_date(text), fin._csv_num(text), fin._tally_group(fin.account), fin._export_clean(jsonb), fin.export_begin_names(uuid) from public, anon, authenticated;
revoke all on function fin.import_tally_stage(uuid, text, text), fin.import_map_ledger(bigint, bigint), fin.import_tally_masters(bigint), fin.import_tally_openings(bigint, text),
  fin.import_tally_vouchers(bigint, integer), fin.import_tb_compare(bigint), fin.import_csv_stage(uuid, text, jsonb, text, text), fin.import_csv_commit(bigint),
  fin.import_cancel(bigint), fin.export_tally(uuid, text, text), fin.export_begin(uuid), fin.export_table(uuid, text, bigint, integer) from public, anon;
grant execute on function fin.import_tally_stage(uuid, text, text), fin.import_map_ledger(bigint, bigint), fin.import_tally_masters(bigint), fin.import_tally_openings(bigint, text),
  fin.import_tally_vouchers(bigint, integer), fin.import_tb_compare(bigint), fin.import_csv_stage(uuid, text, jsonb, text, text), fin.import_csv_commit(bigint),
  fin.import_cancel(bigint), fin.export_tally(uuid, text, text), fin.export_begin(uuid), fin.export_table(uuid, text, bigint, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
