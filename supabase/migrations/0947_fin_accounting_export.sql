-- 0947 Accounting export: Eternity Finance -> TallyPrime (XML) and Zoho Books (CSV) (owner, 10 Dec 2026, from the Digii comparison:
-- many institutions keep their books in Tally or Zoho and want our data there).
--
-- Before this there was fin.export_tally (0336): a whole financial year, our account names, no record of what went out, so a second
-- download imported everything twice. It stays as it is (Export > "Move all books to Tally"); this adds the day-to-day export:
--
--   fin.acx_setting   per organisation: target (tally | zoho), the exact Tally company name (optional), campus as cost centre (on/off),
--                     the Tally cost category, the Zoho reporting tag name, Zoho journal status, customers / vendors as their own
--                     ledgers or on the control ledger, and for books-OFF organisations (Finance Basic) the bank, cash, fee income
--                     and refund ledgers fee receipts go to.
--   fin.acx_map       our account (or campus) -> their ledger / account / cost centre name, per target.
--   fin.acx_name      their ledger names (pasted or read from a Tally masters file or a Zoho chart of accounts), only to suggest
--                     mappings by name (pg_trgm similarity).
--   fin.acx_export    every export: who, when, target, range, voucher types, campus, count, file name and SHA-256 of the file.
--   fin.acx_done      what has gone out per target (voucher, voucher cancellation, fee receipt, fee receipt cancellation, fee
--                     refund), so "only not yet exported" never sends a voucher twice; a re-export moves it to the new export.
--
-- What goes out:
--   books ON   posted vouchers of the chosen types in the range (opening and closing vouchers never: openings go in the masters
--              file), one ledger entry per ledger and side, campus (0895 fin.voucher_campus) as the cost centre on income and
--              expense entries when switched on. A voucher exported and later cancelled goes out once more as its reversal
--              (number "<no>-X", same date as in our books), so Tally / Zoho match our ledger without deleting anything.
--   books OFF  fee receipts (no voucher) as Receipt vouchers: Dr bank (or cash for cash receipts), Cr fee income; refunds and
--              returned deposits as Payment vouchers: Dr refund ledger (default fee income), Cr bank; a receipt exported and
--              later cancelled or bounced goes out as a Payment reversing it. Organisations that started their books after Basic
--              get the Basic-era receipts the same way (type "Fee receipts (before books)").
--   Tally      ENVELOPE / IMPORTDATA / REQUESTDESC REPORTNAME Vouchers, TALLYMESSAGE VOUCHER with REMOTEID and GUID
--              "eternity-finance-<id>" (the same id the live Tally helper sends, 0344), ALLLEDGERENTRIES.LIST, debit = negative
--              AMOUNT with ISDEEMEDPOSITIVE Yes; cost centre as CATEGORYALLOCATIONS.LIST / COSTCENTREALLOCATIONS.LIST.
--              Masters file: GROUP, LEDGER (unmapped accounts under their Tally group, optional opening balances as on a date),
--              customer / vendor ledgers, COSTCATEGORY and COSTCENTRE for campuses.
--   Zoho       Manual journals CSV, one row per entry: Journal Date, Journal Number, Reference Number, Notes, Currency, Account,
--              Description, Contact Name, Debit, Credit, Status, [campus reporting tag]. Masters: chart of accounts CSV.
-- Validation (fin.acx_check) lists accounts with no mapping before anything is written; fin.acx_run refuses them unless the person
-- chooses "use our names" (then the masters file creates them).
-- Access: accountant or finance head (fin.has_role accountant). Campus-limited people (0891) export only vouchers / receipts of
-- their campuses and cannot change the mapping or take the masters file (it holds every account and opening balance).
-- Files are made on the fly and handed back to the app for download; nothing is stored.
-- Self-test: scripts/test-0947.sql. Idempotent. Needs 0336, 0829, 0861, 0891, 0892, 0895.
begin;

-- ============================================================ tables
create table if not exists fin.acx_setting (
  org_id             uuid primary key references core.organisation(id) on delete cascade,
  target             text not null default 'tally' check (target in ('tally', 'zoho')),
  company            text check (company is null or char_length(btrim(company)) between 1 and 200),
  campus_cc          boolean not null default false,
  cc_category        text not null default 'Primary Cost Category' check (char_length(btrim(cc_category)) between 1 and 100),
  zoho_tag           text not null default 'Campus' check (char_length(btrim(zoho_tag)) between 1 and 60),
  zoho_status        text not null default 'draft' check (zoho_status in ('draft', 'published')),
  debtors_by_party   boolean not null default false,
  creditors_by_party boolean not null default true,
  fee_bank_ledger    text check (fee_bank_ledger is null or char_length(btrim(fee_bank_ledger)) between 1 and 100),
  fee_cash_ledger    text check (fee_cash_ledger is null or char_length(btrim(fee_cash_ledger)) between 1 and 100),
  fee_income_ledger  text check (fee_income_ledger is null or char_length(btrim(fee_income_ledger)) between 1 and 100),
  fee_refund_ledger  text check (fee_refund_ledger is null or char_length(btrim(fee_refund_ledger)) between 1 and 100),
  updated_by         uuid default auth.uid(),
  updated_at         timestamptz not null default now()
);

create table if not exists fin.acx_map (
  org_id  uuid not null references core.organisation(id) on delete cascade,
  target  text not null check (target in ('tally', 'zoho')),
  kind    text not null check (kind in ('account', 'campus')),
  ref_id  bigint not null,
  name    text not null check (char_length(btrim(name)) between 1 and 100),
  primary key (org_id, target, kind, ref_id)
);

create table if not exists fin.acx_name (
  id      bigint generated always as identity primary key,
  org_id  uuid not null references core.organisation(id) on delete cascade,
  target  text not null check (target in ('tally', 'zoho')),
  name    text not null check (char_length(btrim(name)) between 1 and 100)
);
create unique index if not exists acx_name_one on fin.acx_name (org_id, target, lower(name));

create table if not exists fin.acx_export (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  target     text not null check (target in ('tally', 'zoho')),
  kind       text not null check (kind in ('vouchers', 'masters')),
  from_date  date,
  to_date    date,
  types      text[] not null default '{}',
  campus_id  bigint,
  only_new   boolean not null default true,
  docs       integer not null default 0,
  file_name  text not null,
  file_hash  text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (org_id, id)
);
create index if not exists acx_export_org on fin.acx_export (org_id, id desc);

create table if not exists fin.acx_done (
  org_id    uuid not null,
  target    text not null check (target in ('tally', 'zoho')),
  source    text not null check (source in ('voucher', 'voucher_cancel', 'fee_receipt', 'fee_cancel', 'fee_refund')),
  ref_id    bigint not null,
  export_id bigint not null,
  primary key (org_id, target, source, ref_id),
  foreign key (org_id, export_id) references fin.acx_export (org_id, id) on delete cascade
);
create index if not exists acx_done_export on fin.acx_done (export_id);

-- row security: accountants and the finance head read; every write goes through the functions below
do $do$ declare t text; begin
  foreach t in array array['acx_setting', 'acx_map', 'acx_name', 'acx_export', 'acx_done'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %I on fin.%I', t || '_read', t);
    execute format('create policy %I on fin.%I for select to authenticated using (org_id = any ((select fin._orgs(%L))::uuid[]))', t || '_read', t, 'has_role:accountant');
    execute format('revoke all on fin.%I from public, anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
  end loop;
end $do$;
-- campus-limited people: only exports of their own campuses, and nothing of what was exported for the whole organisation
drop policy if exists campus_limit on fin.acx_export;
create policy campus_limit on fin.acx_export as restrictive for all to authenticated
  using (org_id <> all ((select fin._campus_limited())::uuid[])
         or (campus_id is not null and (org_id::text || ':' || campus_id) = any ((select fin._campus_keys())::text[])));
drop policy if exists campus_limit on fin.acx_done;
create policy campus_limit on fin.acx_done as restrictive for all to authenticated
  using (org_id <> all ((select fin._campus_limited())::uuid[]));

-- ============================================================ small helpers (internal)
-- our voucher kind -> the export type key the screen offers
create or replace function fin._acx_key(p_kind text) returns text language sql immutable set search_path = '' as $fn$
  select case p_kind when 'sales_invoice' then 'sales' when 'purchase_bill' then 'purchase' else p_kind end
$fn$;

-- the Tally voucher type (a cancellation goes out as the opposite money voucher, else as a journal)
create or replace function fin._acx_vtype(p_kind text, p_cancel boolean) returns text language sql immutable set search_path = '' as $fn$
  select case when p_cancel then case p_kind when 'receipt' then 'Payment' when 'payment' then 'Receipt' when 'contra' then 'Contra' else 'Journal' end
              else case p_kind when 'sales_invoice' then 'Sales' when 'purchase_bill' then 'Purchase' when 'receipt' then 'Receipt'
                                when 'payment' then 'Payment' when 'contra' then 'Contra' when 'credit_note' then 'Credit Note'
                                when 'debit_note' then 'Debit Note' else 'Journal' end end
$fn$;

-- one CSV cell: always quoted; a leading = + - @ (other than a plain number) is made harmless for spreadsheets
create or replace function fin._acx_csv(p text) returns text language sql immutable set search_path = '' as $fn$
  select '"' || replace(case when coalesce(p, '') ~ '^[=+@]' or (coalesce(p, '') ~ '^-' and coalesce(p, '') !~ '^-?[0-9]+(\.[0-9]+)?$')
                             then '''' || p else coalesce(p, '') end, '"', '""') || '"'
$fn$;

create or replace function fin._acx_amt(p numeric) returns text language sql immutable set search_path = '' as $fn$
  select to_char(p, 'FM999999999999990.00')
$fn$;

-- Zoho Books account type for an account of ours (chart of accounts file)
create or replace function fin._acx_zoho_type(p_root text, p_type text) returns text language sql immutable set search_path = '' as $fn$
  select case p_type when 'bank' then 'Bank' when 'cash' then 'Cash' when 'receivable' then 'Accounts Receivable'
                     when 'payable' then 'Accounts Payable' when 'fixed_asset' then 'Fixed Asset' when 'tax' then 'Other Current Liability'
         else case p_root when 'asset' then 'Other Current Asset' when 'liability' then 'Other Current Liability' when 'equity' then 'Equity'
                          when 'income' then 'Income' else 'Expense' end end
$fn$;

-- who may export: accountant or finance head. Returns the person's campuses (null = every campus).
create or replace function fin._acx_guard(p_org uuid, p_target text) returns bigint[]
language plpgsql stable security definer set search_path = '' as $fn$
begin
  if p_org is null or not fin.has_role(p_org, 'accountant') then
    raise exception 'Only the finance head or an accountant can export to Tally or Zoho Books';
  end if;
  if p_target is null or p_target not in ('tally', 'zoho') then raise exception 'Choose Tally or Zoho Books'; end if;
  return fin.campus_limit(p_org);
end $fn$;

-- mapping suggestions by name: their names first (exact, then closest by trigram), else Tally's own "Cash" for a cash account
create or replace function fin._acx_suggest(p_org uuid, p_target text) returns table (account_id bigint, name text)
language sql stable security definer set search_path = '' as $fn$
  select a.id, coalesce(
      (select n.name from fin.acx_name n where n.org_id = p_org and n.target = p_target
          and public.similarity(lower(n.name), lower(a.name)) >= 0.45
        order by (lower(n.name) = lower(a.name)) desc, public.similarity(lower(n.name), lower(a.name)) desc, n.name limit 1),
      case when a.account_type = 'cash' and p_target = 'tally' and not exists (select 1 from fin.acx_name n where n.org_id = p_org and n.target = p_target)
           then 'Cash' end)
    from fin.account a
   where a.org_id = p_org and not a.is_group and a.active
     and not exists (select 1 from fin.acx_map m where m.org_id = p_org and m.target = p_target and m.kind = 'account' and m.ref_id = a.id)
$fn$;

-- ============================================================ collect what an export would send
-- Fills pg_temp._acx_doc (one row per voucher / receipt / refund / cancellation) and pg_temp._acx_line (its entries).
create or replace function fin._acx_collect(p_org uuid, p_target text, p_from date, p_to date, p_types text[], p_campus bigint, p_lim bigint[])
returns void language plpgsql security definer set search_path = '' as $fn$
declare v_set fin.acx_setting; v_deb boolean; v_cred boolean;
begin
  select * into v_set from fin.acx_setting where org_id = p_org;
  v_deb := coalesce(v_set.debtors_by_party, false);
  v_cred := coalesce(v_set.creditors_by_party, true);
  drop table if exists pg_temp._acx_doc;
  drop table if exists pg_temp._acx_line;
  create temp table _acx_doc (src text not null, ref_id bigint not null, tkey text, vtype text, d date, num text, narr text, campus bigint,
                              guid text, redo boolean, primary key (src, ref_id)) on commit drop;
  create temp table _acx_line (src text not null, ref_id bigint not null, account_id bigint, slot text, ledger text, contact text,
                               dr boolean, amount numeric, alloc boolean, mapped boolean) on commit drop;

  -- posted vouchers
  insert into pg_temp._acx_doc
  select 'voucher', v.id, fin._acx_key(v.kind), fin._acx_vtype(v.kind, false), v.date, coalesce(v.number, '#' || v.id),
         left(concat_ws(' - ', nullif(btrim(v.reference), ''), nullif(btrim(v.narration), '')), 500), vc.school_id, 'eternity-finance-' || v.id,
         exists (select 1 from fin.acx_done x where x.org_id = p_org and x.target = p_target and x.source = 'voucher' and x.ref_id = v.id)
    from fin.voucher v
    left join fin.voucher_campus vc on vc.voucher_id = v.id
   where v.org_id = p_org and v.status = 'posted' and v.kind not in ('opening', 'closing')
     and v.date between p_from and p_to and fin._acx_key(v.kind) = any (p_types)
     and (p_campus is null or coalesce(vc.school_id, 0) = p_campus)
     and (p_lim is null or vc.school_id = any (p_lim));

  -- vouchers that went out and were cancelled since: their reversal (dated as in our books)
  insert into pg_temp._acx_doc
  select 'voucher_cancel', v.id, fin._acx_key(v.kind), fin._acx_vtype(v.kind, true), v.date, coalesce(v.number, '#' || v.id) || '-X',
         left('Cancelled: ' || concat_ws(' - ', nullif(btrim(v.reference), ''), nullif(btrim(v.narration), '')), 500), vc.school_id,
         'eternity-finance-' || v.id || '-cancel',
         exists (select 1 from fin.acx_done x where x.org_id = p_org and x.target = p_target and x.source = 'voucher_cancel' and x.ref_id = v.id)
    from fin.voucher v
    join fin.acx_done dn on dn.org_id = p_org and dn.target = p_target and dn.source = 'voucher' and dn.ref_id = v.id
    left join fin.voucher_campus vc on vc.voucher_id = v.id
   where v.org_id = p_org and v.status = 'cancelled'
     and (v.date between p_from and p_to or (v.cancelled_at at time zone 'Asia/Kolkata')::date between p_from and p_to)
     and fin._acx_key(v.kind) = any (p_types)
     and (p_campus is null or coalesce(vc.school_id, 0) = p_campus)
     and (p_lim is null or vc.school_id = any (p_lim));

  insert into pg_temp._acx_line (src, ref_id, account_id, ledger, contact, dr, amount, alloc, mapped)
  select dd.src, dd.ref_id, g.account_id,
         case when p_target = 'tally' and pt.name is not null and ((a.account_type = 'receivable' and v_deb) or (a.account_type = 'payable' and v_cred))
              then pt.name else coalesce(m.name, a.name) end,
         case when a.account_type in ('receivable', 'payable') then pt.name end,
         case when dd.src = 'voucher' then g.debit > 0 else g.credit > 0 end,
         g.debit + g.credit,
         a.root_type in ('income', 'expense'),
         m.name is not null or (p_target = 'tally' and pt.name is not null and ((a.account_type = 'receivable' and v_deb) or (a.account_type = 'payable' and v_cred)))
    from pg_temp._acx_doc dd
    join fin.gl_entry g on g.voucher_id = dd.ref_id and not g.is_reversal and not g.is_closing
    join fin.account a on a.id = g.account_id
    left join fin.party pt on pt.id = g.party_id
    left join fin.acx_map m on m.org_id = p_org and m.target = p_target and m.kind = 'account' and m.ref_id = g.account_id
   where dd.src in ('voucher', 'voucher_cancel');

  if not ('fees' = any (p_types)) then return; end if;

  -- fee receipts with no voucher (books off, or taken before the books started)
  insert into pg_temp._acx_doc
  select 'fee_receipt', r.id, 'fees', 'Receipt', r.receipt_date, r.number,
         left('Fee receipt ' || r.number || ', ' || py.name || coalesce(' (' || py.admission_no || ')', '') || ', ' || r.mode
              || coalesce(' ' || nullif(btrim(r.reference), ''), ''), 500),
         py.campus_school_id, 'eternity-fee-receipt-' || r.id,
         exists (select 1 from fin.acx_done x where x.org_id = p_org and x.target = p_target and x.source = 'fee_receipt' and x.ref_id = r.id)
    from fin.fee_receipt r join fin.payer py on py.id = r.payer_id
   where r.org_id = p_org and r.voucher_id is null and r.status = 'posted' and r.receipt_date between p_from and p_to
     and (p_campus is null or coalesce(py.campus_school_id, 0) = p_campus)
     and (p_lim is null or py.campus_school_id = any (p_lim));

  -- receipts that went out and were cancelled or bounced since
  insert into pg_temp._acx_doc
  select 'fee_cancel', r.id, 'fees', 'Payment', cd.d, r.number || '-X',
         left(case when r.status = 'bounced' then 'Cheque bounced: ' else 'Receipt cancelled: ' end || r.number || ', ' || py.name
              || coalesce(' (' || py.admission_no || ')', '') || coalesce(': ' || nullif(btrim(r.cancel_reason), ''), ''), 500),
         py.campus_school_id, 'eternity-fee-receipt-' || r.id || '-cancel',
         exists (select 1 from fin.acx_done x where x.org_id = p_org and x.target = p_target and x.source = 'fee_cancel' and x.ref_id = r.id)
    from fin.fee_receipt r
    join fin.payer py on py.id = r.payer_id
    join fin.acx_done dn on dn.org_id = p_org and dn.target = p_target and dn.source = 'fee_receipt' and dn.ref_id = r.id
    cross join lateral (select coalesce(
        (select max(ch.bounced_on) from fin.fee_cheque ch where ch.receipt_id = r.id and ch.bounced_on is not null),
        (select (max(fa.created_at) at time zone 'Asia/Kolkata')::date from fin.fee_adjustment fa where fa.receipt_id = r.id and fa.kind = 'receipt_cancel'),
        r.receipt_date) d) cd
   where r.org_id = p_org and r.voucher_id is null and r.status in ('cancelled', 'bounced')
     and (cd.d between p_from and p_to or r.receipt_date between p_from and p_to)
     and (p_campus is null or coalesce(py.campus_school_id, 0) = p_campus)
     and (p_lim is null or py.campus_school_id = any (p_lim));

  -- refunds of advance and returned deposits with no voucher
  insert into pg_temp._acx_doc
  select 'fee_refund', fa.id, 'fees', 'Payment', (fa.created_at at time zone 'Asia/Kolkata')::date, 'REF-' || fa.id,
         left(case fa.kind when 'refund' then 'Fee advance refunded to ' else 'Deposit returned to ' end || py.name
              || coalesce(' (' || py.admission_no || ')', '') || ': ' || fa.reason, 500),
         py.campus_school_id, 'eternity-fee-refund-' || fa.id,
         exists (select 1 from fin.acx_done x where x.org_id = p_org and x.target = p_target and x.source = 'fee_refund' and x.ref_id = fa.id)
    from fin.fee_adjustment fa join fin.payer py on py.id = fa.payer_id
   where fa.org_id = p_org and fa.kind in ('refund', 'deposit_refund') and fa.voucher_id is null
     and (fa.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
     and (p_campus is null or coalesce(py.campus_school_id, 0) = p_campus)
     and (p_lim is null or py.campus_school_id = any (p_lim));

  insert into pg_temp._acx_line (src, ref_id, slot, ledger, dr, amount, alloc, mapped)
  select dd.src, dd.ref_id, x.slot, x.ledger, x.dr, r.amount, x.alloc, x.ledger is not null
    from pg_temp._acx_doc dd
    join fin.fee_receipt r on r.id = dd.ref_id
    cross join lateral (values
      (case when r.mode = 'cash' then 'fee_cash_ledger' else 'fee_bank_ledger' end,
       case when r.mode = 'cash' then v_set.fee_cash_ledger else v_set.fee_bank_ledger end, dd.src = 'fee_receipt', false),
      ('fee_income_ledger', v_set.fee_income_ledger, dd.src = 'fee_cancel', true)) x(slot, ledger, dr, alloc)
   where dd.src in ('fee_receipt', 'fee_cancel');

  insert into pg_temp._acx_line (src, ref_id, slot, ledger, dr, amount, alloc, mapped)
  select dd.src, dd.ref_id, x.slot, x.ledger, x.dr, fa.amount, x.alloc, x.ledger is not null
    from pg_temp._acx_doc dd
    join fin.fee_adjustment fa on fa.id = dd.ref_id
    cross join lateral (values
      (case when v_set.fee_refund_ledger is not null then 'fee_refund_ledger' else 'fee_income_ledger' end,
       coalesce(v_set.fee_refund_ledger, v_set.fee_income_ledger), true, true),
      ('fee_bank_ledger', v_set.fee_bank_ledger, false, false)) x(slot, ledger, dr, alloc)
   where dd.src = 'fee_refund';
end $fn$;

-- ============================================================ the screen's data: settings, accounts with mappings and suggestions, campuses, history
create or replace function fin.acx_overview(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare v_lim bigint[]; v_set fin.acx_setting; v_target text;
begin
  if p_org is null or not fin.has_role(p_org, 'accountant') then raise exception 'Only the finance head or an accountant can export to Tally or Zoho Books'; end if;
  v_lim := fin.campus_limit(p_org);
  select * into v_set from fin.acx_setting where org_id = p_org;
  v_target := coalesce(v_set.target, 'tally');
  return jsonb_build_object(
    'setting', jsonb_build_object(
      'saved', v_set.org_id is not null, 'target', v_target, 'company', v_set.company, 'campus_cc', coalesce(v_set.campus_cc, false),
      'cc_category', coalesce(v_set.cc_category, 'Primary Cost Category'), 'zoho_tag', coalesce(v_set.zoho_tag, 'Campus'),
      'zoho_status', coalesce(v_set.zoho_status, 'draft'), 'debtors_by_party', coalesce(v_set.debtors_by_party, false),
      'creditors_by_party', coalesce(v_set.creditors_by_party, true), 'fee_bank_ledger', v_set.fee_bank_ledger,
      'fee_cash_ledger', v_set.fee_cash_ledger, 'fee_income_ledger', v_set.fee_income_ledger, 'fee_refund_ledger', v_set.fee_refund_ledger),
    'books', fin.books_on(p_org),
    'basic_receipts', exists (select 1 from fin.fee_receipt r where r.org_id = p_org and r.voucher_id is null),
    'limited', v_lim is not null,
    'can_edit', v_lim is null and fin.can_write(p_org),
    'accounts', case when v_lim is null then coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'root', a.root_type, 'type', a.account_type,
               'tally', mt.name, 'zoho', mz.name,
               'suggest', sg.name,
               'used', exists (select 1 from fin.gl_entry g where g.org_id = p_org and g.account_id = a.id))
             order by a.code)
        from fin.account a
        left join fin._acx_suggest(p_org, v_target) sg on sg.account_id = a.id
        left join fin.acx_map mt on mt.org_id = p_org and mt.target = 'tally' and mt.kind = 'account' and mt.ref_id = a.id
        left join fin.acx_map mz on mz.org_id = p_org and mz.target = 'zoho' and mz.kind = 'account' and mz.ref_id = a.id
       where a.org_id = p_org and not a.is_group and a.active), '[]'::jsonb) else '[]'::jsonb end,
    'campuses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'tally', mt.name, 'zoho', mz.name) order by c.name)
        from fin.campus_options(p_org) c
        left join fin.acx_map mt on mt.org_id = p_org and mt.target = 'tally' and mt.kind = 'campus' and mt.ref_id = c.id
        left join fin.acx_map mz on mz.org_id = p_org and mz.target = 'zoho' and mz.kind = 'campus' and mz.ref_id = c.id
       where v_lim is null or c.id = any (v_lim)), '[]'::jsonb),
    'names', jsonb_build_object('tally', (select count(*) from fin.acx_name n where n.org_id = p_org and n.target = 'tally'),
                                'zoho', (select count(*) from fin.acx_name n where n.org_id = p_org and n.target = 'zoho')),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'target', e.target, 'kind', e.kind, 'from', e.from_date, 'to', e.to_date, 'types', e.types,
               'campus', (select s.name from public.school s where s.id = e.campus_id), 'only_new', e.only_new, 'docs', e.docs,
               'file', e.file_name, 'hash', e.file_hash, 'at', e.created_at, 'by', (select u.email from auth.users u where u.id = e.created_by))
             order by e.id desc)
        from (select * from fin.acx_export x where x.org_id = p_org
                 and (v_lim is null or (x.campus_id is not null and x.campus_id = any (v_lim)))
               order by x.id desc limit 50) e), '[]'::jsonb));
end $fn$;

-- ============================================================ settings and mapping
create or replace function fin.acx_setting_save(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $fn$
declare v_t text := coalesce(p ->> 'target', 'tally');
begin
  if fin._acx_guard(p_org, v_t) is not null then raise exception 'Only people who see every campus can change the export settings'; end if;
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  insert into fin.acx_setting as s (org_id, target, company, campus_cc, cc_category, zoho_tag, zoho_status, debtors_by_party, creditors_by_party,
                                    fee_bank_ledger, fee_cash_ledger, fee_income_ledger, fee_refund_ledger, updated_by, updated_at)
  values (p_org, v_t, nullif(btrim(p ->> 'company'), ''), coalesce((p ->> 'campus_cc')::boolean, false),
          coalesce(nullif(btrim(p ->> 'cc_category'), ''), 'Primary Cost Category'), coalesce(nullif(btrim(p ->> 'zoho_tag'), ''), 'Campus'),
          coalesce(nullif(p ->> 'zoho_status', ''), 'draft'), coalesce((p ->> 'debtors_by_party')::boolean, false),
          coalesce((p ->> 'creditors_by_party')::boolean, true),
          nullif(btrim(p ->> 'fee_bank_ledger'), ''), nullif(btrim(p ->> 'fee_cash_ledger'), ''),
          nullif(btrim(p ->> 'fee_income_ledger'), ''), nullif(btrim(p ->> 'fee_refund_ledger'), ''), auth.uid(), now())
  on conflict (org_id) do update set target = excluded.target, company = excluded.company, campus_cc = excluded.campus_cc,
    cc_category = excluded.cc_category, zoho_tag = excluded.zoho_tag, zoho_status = excluded.zoho_status,
    debtors_by_party = excluded.debtors_by_party, creditors_by_party = excluded.creditors_by_party,
    fee_bank_ledger = excluded.fee_bank_ledger, fee_cash_ledger = excluded.fee_cash_ledger,
    fee_income_ledger = excluded.fee_income_ledger, fee_refund_ledger = excluded.fee_refund_ledger,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $fn$;

-- p_rows: [{kind: account | campus, id, name}]; an empty name removes the mapping. Returns the rows saved.
create or replace function fin.acx_map_save(p_org uuid, p_target text, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $fn$
declare n int; m int;
begin
  if fin._acx_guard(p_org, p_target) is not null then raise exception 'Only people who see every campus can change the ledger mapping'; end if;
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000 then raise exception 'Send at most 5,000 mappings at a time'; end if;
  drop table if exists pg_temp._acx_in;
  create temp table _acx_in on commit drop as
  select x ->> 'kind' kind, (x ->> 'id')::bigint ref_id, left(btrim(regexp_replace(coalesce(x ->> 'name', ''), '\s+', ' ', 'g')), 100) nm
    from jsonb_array_elements(p_rows) x;
  if exists (select 1 from pg_temp._acx_in i where i.kind not in ('account', 'campus') or i.ref_id is null) then raise exception 'Unknown mapping row'; end if;
  if exists (select 1 from pg_temp._acx_in i where i.kind = 'account'
               and not exists (select 1 from fin.account a where a.id = i.ref_id and a.org_id = p_org and not a.is_group)) then
    raise exception 'An account in the mapping is not in these books';
  end if;
  if exists (select 1 from pg_temp._acx_in i where i.kind = 'campus' and i.ref_id not in (select c.id from fin.campus_options(p_org) c)) then
    raise exception 'A campus in the mapping is not kept in these books';
  end if;
  delete from fin.acx_map mp using pg_temp._acx_in i
   where mp.org_id = p_org and mp.target = p_target and mp.kind = i.kind and mp.ref_id = i.ref_id and i.nm = '';
  get diagnostics n = row_count;
  insert into fin.acx_map (org_id, target, kind, ref_id, name)
  select distinct on (i.kind, i.ref_id) p_org, p_target, i.kind, i.ref_id, i.nm from pg_temp._acx_in i where i.nm <> '' order by i.kind, i.ref_id
  on conflict (org_id, target, kind, ref_id) do update set name = excluded.name where fin.acx_map.name is distinct from excluded.name;
  get diagnostics m = row_count;
  return n + m;
end $fn$;

-- Their ledger / account names, only for suggestions. p_replace: forget the old list first. Returns how many are kept.
create or replace function fin.acx_names_save(p_org uuid, p_target text, p_names text[], p_replace boolean default true) returns integer
language plpgsql security definer set search_path = '' as $fn$
declare n int;
begin
  if fin._acx_guard(p_org, p_target) is not null then raise exception 'Only people who see every campus can change the ledger mapping'; end if;
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  if coalesce(cardinality(p_names), 0) > 20000 then raise exception 'At most 20,000 names'; end if;
  perform set_config('fin.quiet', 'on', true);
  if p_replace then delete from fin.acx_name where org_id = p_org and target = p_target; end if;
  insert into fin.acx_name (org_id, target, name)
  select distinct on (lower(x)) p_org, p_target, x
    from (select left(btrim(regexp_replace(u, '\s+', ' ', 'g')), 100) x from unnest(p_names) u) t
   where x <> '' order by lower(x), x
  on conflict (org_id, target, lower(name)) do nothing;
  perform set_config('fin.quiet', '', true);
  select count(*) into n from fin.acx_name where org_id = p_org and target = p_target;
  perform fin._log(p_org, 'change', 'changed', 'acx_name', p_target, 'Ledger names for export suggestions: ' || n, null, null, null,
                   jsonb_build_object('count', n, 'replaced', p_replace));
  return n;
end $fn$;

-- Map every unmapped account that has a suggestion to it. Returns how many were mapped.
create or replace function fin.acx_accept_suggestions(p_org uuid, p_target text) returns integer
language plpgsql security definer set search_path = '' as $fn$
declare n int;
begin
  if fin._acx_guard(p_org, p_target) is not null then raise exception 'Only people who see every campus can change the ledger mapping'; end if;
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  insert into fin.acx_map (org_id, target, kind, ref_id, name)
  select p_org, p_target, 'account', s.account_id, s.name from fin._acx_suggest(p_org, p_target) s where s.name is not null
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $fn$;

-- ============================================================ check before export
create or replace function fin.acx_check(p_org uuid, p_target text, p_from date, p_to date, p_types text[], p_campus bigint default null, p_only_new boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_lim bigint[]; v_res jsonb;
begin
  v_lim := fin._acx_guard(p_org, p_target);
  if p_from is null or p_to is null or p_to < p_from then raise exception 'Choose the dates'; end if;
  if p_to - p_from > 400 then raise exception 'Export at most a year at a time'; end if;
  if coalesce(cardinality(p_types), 0) = 0 then raise exception 'Choose at least one voucher type'; end if;
  if exists (select 1 from unnest(p_types) t where t is null or t not in ('receipt', 'payment', 'journal', 'contra', 'sales', 'purchase', 'credit_note', 'debit_note', 'fees')) then
    raise exception 'Unknown voucher type';
  end if;
  if v_lim is not null then
    -- a campus-limited person exports one of their campuses at a time (so the export is theirs to see in the history)
    if p_campus is null and cardinality(v_lim) = 1 then p_campus := v_lim[1]; end if;
    if p_campus is null then raise exception 'Choose one of your campuses'; end if;
    if p_campus <> all (v_lim) then raise exception 'You can export only your own campuses'; end if;
  end if;
  perform fin._acx_collect(p_org, p_target, p_from, p_to, p_types, p_campus, v_lim);
  select jsonb_build_object(
    'docs', (select count(*) from pg_temp._acx_doc d where not (d.redo and p_only_new)),
    'already', (select count(*) from pg_temp._acx_doc d where d.redo),
    'cancels', (select count(*) from pg_temp._acx_doc d where d.src in ('voucher_cancel', 'fee_cancel') and not (d.redo and p_only_new)),
    'by_type', coalesce((select jsonb_object_agg(t.vtype, t.n) from (select d.vtype, count(*) n from pg_temp._acx_doc d
                          where not (d.redo and p_only_new) group by d.vtype) t), '{}'::jsonb),
    'debit', coalesce((select sum(l.amount) from pg_temp._acx_line l join pg_temp._acx_doc d using (src, ref_id) where l.dr and not (d.redo and p_only_new)), 0),
    'unmapped', coalesce((select jsonb_agg(jsonb_build_object('id', u.account_id, 'code', a.code, 'name', a.name, 'entries', u.n) order by a.code)
                            from (select l.account_id, count(*) n from pg_temp._acx_line l join pg_temp._acx_doc d using (src, ref_id)
                                   where not l.mapped and l.account_id is not null and not (d.redo and p_only_new) group by l.account_id) u
                            join fin.account a on a.id = u.account_id), '[]'::jsonb),
    'missing', coalesce((select jsonb_agg(distinct l.slot) from pg_temp._acx_line l join pg_temp._acx_doc d using (src, ref_id)
                          where l.ledger is null and not (d.redo and p_only_new)), '[]'::jsonb),
    'no_campus', (select count(*) from pg_temp._acx_doc d where d.campus is null and not (d.redo and p_only_new)),
    'campus', p_campus,
    'limit', 10000)
    into v_res;
  return v_res;
end $fn$;

-- ============================================================ render the file from the collected rows
create or replace function fin._acx_render(p_org uuid, p_target text, p_only_new boolean) returns text
language plpgsql security definer set search_path = '' as $fn$
declare v_set fin.acx_setting; v_cc boolean; v_cat text; v_body text; v_out text;
begin
  select * into v_set from fin.acx_setting where org_id = p_org;
  v_cc := coalesce(v_set.campus_cc, false);
  v_cat := coalesce(v_set.cc_category, 'Primary Cost Category');
  drop table if exists pg_temp._acx_ent;
  create temp table _acx_ent on commit drop as
  select l.src, l.ref_id, l.ledger, l.contact, l.dr, sum(l.amount) amt, bool_or(l.alloc) alloc
    from pg_temp._acx_line l join pg_temp._acx_doc d using (src, ref_id)
   where not (d.redo and p_only_new) and l.amount > 0
   group by l.src, l.ref_id, l.ledger, l.contact, l.dr;

  if p_target = 'tally' then
    select coalesce(string_agg(x.xml, '' order by x.d, x.src, x.ref_id), '') into v_body from (
      select d.d, d.src, d.ref_id,
        '<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER REMOTEID="' || fin._xesc(d.guid) || '" VCHTYPE="' || fin._xesc(d.vtype)
        || '" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>' || to_char(d.d, 'YYYYMMDD') || '</DATE><GUID>' || fin._xesc(d.guid)
        || '</GUID><VOUCHERTYPENAME>' || fin._xesc(d.vtype) || '</VOUCHERTYPENAME><VOUCHERNUMBER>' || fin._xesc(d.num)
        || '</VOUCHERNUMBER><NARRATION>' || fin._xesc(coalesce(d.narr, '')) || '</NARRATION><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>'
        || string_agg('<ALLLEDGERENTRIES.LIST><LEDGERNAME>' || fin._xesc(e.ledger) || '</LEDGERNAME><ISDEEMEDPOSITIVE>'
             || case when e.dr then 'Yes' else 'No' end || '</ISDEEMEDPOSITIVE><AMOUNT>' || fin._acx_amt(case when e.dr then -e.amt else e.amt end) || '</AMOUNT>'
             || case when v_cc and e.alloc and cc.name is not null then
                  '<CATEGORYALLOCATIONS.LIST><CATEGORY>' || fin._xesc(v_cat) || '</CATEGORY><ISDEEMEDPOSITIVE>' || case when e.dr then 'Yes' else 'No' end
                  || '</ISDEEMEDPOSITIVE><COSTCENTREALLOCATIONS.LIST><NAME>' || fin._xesc(cc.name) || '</NAME><AMOUNT>'
                  || fin._acx_amt(case when e.dr then -e.amt else e.amt end) || '</AMOUNT></COSTCENTREALLOCATIONS.LIST></CATEGORYALLOCATIONS.LIST>'
                else '' end
             || '</ALLLEDGERENTRIES.LIST>', '' order by e.dr desc, e.ledger)
        || '</VOUCHER></TALLYMESSAGE>' xml
      from pg_temp._acx_doc d
      join pg_temp._acx_ent e on e.src = d.src and e.ref_id = d.ref_id
      left join lateral (select coalesce(m.name, s.name) name from public.school s
                           left join fin.acx_map m on m.org_id = p_org and m.target = 'tally' and m.kind = 'campus' and m.ref_id = s.id
                          where s.id = d.campus) cc on true
      where not (d.redo and p_only_new)
      group by d.d, d.src, d.ref_id, d.guid, d.vtype, d.num, d.narr, cc.name) x;
    v_out := '<?xml version="1.0" encoding="UTF-8"?>' || E'\n'
      || '<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME>'
      || case when v_set.company is not null then '<STATICVARIABLES><SVCURRENTCOMPANY>' || fin._xesc(v_set.company) || '</SVCURRENTCOMPANY></STATICVARIABLES>' else '' end
      || '</REQUESTDESC><REQUESTDATA>' || v_body || '</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>' || E'\n';
  else
    select coalesce(string_agg(x.line, '' order by x.d, x.src, x.ref_id, x.dr desc, x.ledger), '') into v_body from (
      select d.d, d.src, d.ref_id, e.dr, e.ledger,
        concat_ws(',', fin._acx_csv(to_char(d.d, 'YYYY-MM-DD')), fin._acx_csv(d.num), fin._acx_csv(d.guid), fin._acx_csv(d.narr), fin._acx_csv('INR'),
                  fin._acx_csv(e.ledger), fin._acx_csv(left(d.narr, 200)), fin._acx_csv(e.contact),
                  fin._acx_csv(case when e.dr then fin._acx_amt(e.amt) else '' end), fin._acx_csv(case when e.dr then '' else fin._acx_amt(e.amt) end),
                  fin._acx_csv(case coalesce(v_set.zoho_status, 'draft') when 'published' then 'Published' else 'Draft' end))
        || case when v_cc then ',' || fin._acx_csv(case when e.alloc then cc.name end) else '' end || E'\r\n' line
      from pg_temp._acx_doc d
      join pg_temp._acx_ent e on e.src = d.src and e.ref_id = d.ref_id
      left join lateral (select coalesce(m.name, s.name) name from public.school s
                           left join fin.acx_map m on m.org_id = p_org and m.target = 'zoho' and m.kind = 'campus' and m.ref_id = s.id
                          where s.id = d.campus) cc on true
      where not (d.redo and p_only_new)) x;
    v_out := concat_ws(',', '"Journal Date"', '"Journal Number"', '"Reference Number"', '"Notes"', '"Currency"', '"Account"', '"Description"',
                       '"Contact Name"', '"Debit"', '"Credit"', '"Status"')
      || case when v_cc then ',' || fin._acx_csv(coalesce(v_set.zoho_tag, 'Campus')) else '' end || E'\r\n' || v_body;
  end if;
  return v_out;
end $fn$;

-- ============================================================ export: make the file, record it, mark what went out
-- p_own_names: accounts with no mapping go out under our own names (take the masters file first). Returns
-- {id, file, file_name, mime, docs, hash}.
create or replace function fin.acx_run(p_org uuid, p_target text, p_from date, p_to date, p_types text[], p_campus bigint default null,
                                       p_only_new boolean default true, p_own_names boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_chk jsonb; v_file text; v_hash text; v_id bigint; v_name text; v_docs int;
begin
  v_chk := fin.acx_check(p_org, p_target, p_from, p_to, p_types, p_campus, p_only_new);
  p_campus := (v_chk ->> 'campus')::bigint;
  v_docs := (v_chk ->> 'docs')::int;
  if v_docs = 0 then raise exception 'Nothing to export for these dates and types'; end if;
  if v_docs > 10000 then raise exception 'More than 10,000 vouchers: export a shorter period at a time'; end if;
  if jsonb_array_length(v_chk -> 'missing') > 0 then
    raise exception 'Choose the fee ledgers in Ledger mapping first (bank, cash and fee income)';
  end if;
  if jsonb_array_length(v_chk -> 'unmapped') > 0 and not coalesce(p_own_names, false) then
    raise exception '% account(s) have no % name yet: map them, or choose to use our names', jsonb_array_length(v_chk -> 'unmapped'),
      case p_target when 'tally' then 'Tally ledger' else 'Zoho account' end;
  end if;
  v_file := fin._acx_render(p_org, p_target, p_only_new);
  v_hash := encode(sha256(convert_to(v_file, 'UTF8')), 'hex');
  v_name := case p_target when 'tally' then 'tally-vouchers-' else 'zoho-journals-' end || to_char(p_from, 'YYYYMMDD') || '-' || to_char(p_to, 'YYYYMMDD')
            || case when p_campus is not null then '-campus-' || p_campus else '' end || case p_target when 'tally' then '.xml' else '.csv' end;
  -- an export is a read: it is recorded even when the plan has ended and the books are read-only
  perform set_config('fin.wok', p_org::text, true);
  insert into fin.acx_export (org_id, target, kind, from_date, to_date, types, campus_id, only_new, docs, file_name, file_hash)
  values (p_org, p_target, 'vouchers', p_from, p_to, p_types, p_campus, coalesce(p_only_new, true), v_docs, v_name, v_hash)
  returning id into v_id;
  perform set_config('fin.quiet', 'on', true);
  insert into fin.acx_done (org_id, target, source, ref_id, export_id)
  select p_org, p_target, d.src, d.ref_id, v_id from pg_temp._acx_doc d where not (d.redo and p_only_new)
  on conflict (org_id, target, source, ref_id) do update set export_id = excluded.export_id;
  perform set_config('fin.quiet', '', true);
  perform fin.audit_event(p_org, 'export', 'download', 'acx_export', v_id::text,
    case p_target when 'tally' then 'Tally XML' else 'Zoho Books CSV' end || ': ' || v_docs || ' vouchers ' || p_from || ' to ' || p_to,
    jsonb_build_object('types', p_types, 'campus', p_campus, 'only_new', p_only_new, 'hash', v_hash, 'own_names', p_own_names));
  return jsonb_build_object('id', v_id, 'file', v_file, 'file_name', v_name, 'docs', v_docs, 'hash', v_hash,
                            'mime', case p_target when 'tally' then 'application/xml; charset=utf-8' else 'text/csv; charset=utf-8' end);
end $fn$;

-- ============================================================ masters for first-time setup
-- Tally: groups, ledgers for every active account with no mapping (optionally with opening balances as on p_opening_on),
-- customer / vendor ledgers (when they are kept as their own ledgers), the fee ledgers of a books-off organisation, and
-- the cost category and one cost centre per campus. Zoho: a chart of accounts CSV of the unmapped accounts (and fee ledgers).
create or replace function fin.acx_masters(p_org uuid, p_target text, p_opening_on date default null) returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare v_set fin.acx_setting; v_cc boolean; v_deb boolean; v_cred boolean; v_cat text; v_out text; v_n int; v_hash text; v_id bigint; v_name text; v_body text;
begin
  if fin._acx_guard(p_org, p_target) is not null then raise exception 'Only people who see every campus can take the masters file'; end if;
  select * into v_set from fin.acx_setting where org_id = p_org;
  v_cc := coalesce(v_set.campus_cc, false); v_deb := coalesce(v_set.debtors_by_party, false); v_cred := coalesce(v_set.creditors_by_party, true);
  v_cat := coalesce(v_set.cc_category, 'Primary Cost Category');
  drop table if exists pg_temp._acx_m;
  create temp table _acx_m (kind text, name text, grp text, root text, code text, atype text, opening numeric) on commit drop;

  insert into pg_temp._acx_m (kind, name, grp, root, code, atype, opening)
  select 'ledger', a.name, fin._tally_group(a), a.root_type, a.code, a.account_type,
         case when p_opening_on is not null and a.root_type in ('asset', 'liability', 'equity') then
           -coalesce((select sum(g.debit - g.credit) from fin.gl_entry g where g.account_id = a.id and g.date < p_opening_on
                        and not (g.party_id is not null and p_target = 'tally' and ((a.account_type = 'receivable' and v_deb) or (a.account_type = 'payable' and v_cred)))), 0) end
    from fin.account a
   where a.org_id = p_org and not a.is_group and a.active
     and not exists (select 1 from fin.acx_map m where m.org_id = p_org and m.target = p_target and m.kind = 'account' and m.ref_id = a.id);

  if p_target = 'tally' then
    insert into pg_temp._acx_m (kind, name, grp, root, opening)
    select 'ledger', pt.name, case when x.atype = 'receivable' then 'Sundry Debtors' else 'Sundry Creditors' end, x.root,
           case when p_opening_on is not null then -x.bal end
      from (select g.party_id, a.account_type atype, min(a.root_type) root, sum(g.debit - g.credit) filter (where g.date < coalesce(p_opening_on, '0001-01-01'::date)) bal
              from fin.gl_entry g join fin.account a on a.id = g.account_id
             where g.org_id = p_org and g.party_id is not null
               and ((a.account_type = 'receivable' and v_deb) or (a.account_type = 'payable' and v_cred))
             group by g.party_id, a.account_type) x
      join fin.party pt on pt.id = x.party_id
     where not exists (select 1 from pg_temp._acx_m mm where lower(mm.name) = lower(pt.name));
  end if;

  -- a books-off organisation: its fee ledgers
  insert into pg_temp._acx_m (kind, name, grp, root, atype)
  select distinct on (lower(f.name)) 'ledger', f.name, f.grp, f.root, f.atype
    from (values (v_set.fee_bank_ledger, 'Bank Accounts', 'asset', 'bank'), (v_set.fee_cash_ledger, 'Cash-in-Hand', 'asset', 'cash'),
                 (v_set.fee_income_ledger, 'Indirect Incomes', 'income', null), (v_set.fee_refund_ledger, 'Indirect Incomes', 'income', null)) f(name, grp, root, atype)
   where f.name is not null and not fin.books_on(p_org)
     and not exists (select 1 from pg_temp._acx_m mm where lower(mm.name) = lower(f.name))
   order by lower(f.name);

  -- names must be unique in Tally / Zoho
  update pg_temp._acx_m t set name = left(t.name, 90) || ' (' || t.code || ')'
   where t.code is not null and lower(t.name) in (select lower(x.name) from pg_temp._acx_m x group by 1 having count(*) > 1);

  if p_target = 'tally' then
    select coalesce(string_agg('<TALLYMESSAGE xmlns:UDF="TallyUDF"><GROUP NAME="' || fin._xesc(g.grp) || '" ACTION="Create"><NAME>' || fin._xesc(g.grp) || '</NAME><PARENT>'
        || case g.root when 'asset' then 'Current Assets' when 'liability' then 'Current Liabilities' when 'equity' then 'Capital Account'
                       when 'income' then 'Indirect Incomes' else 'Indirect Expenses' end || '</PARENT></GROUP></TALLYMESSAGE>', '' order by g.grp), '')
      into v_body from (select m.grp, min(m.root) root from pg_temp._acx_m m where fin._tally_primary(m.grp) is null group by m.grp) g;
    if v_cc then
      v_body := v_body || case when lower(v_cat) <> 'primary cost category' then
          '<TALLYMESSAGE xmlns:UDF="TallyUDF"><COSTCATEGORY NAME="' || fin._xesc(v_cat) || '" ACTION="Create"><NAME>' || fin._xesc(v_cat)
          || '</NAME><ALLOCATEREVENUE>Yes</ALLOCATEREVENUE><ALLOCATENONREVENUE>No</ALLOCATENONREVENUE></COSTCATEGORY></TALLYMESSAGE>' else '' end
        || coalesce((select string_agg('<TALLYMESSAGE xmlns:UDF="TallyUDF"><COSTCENTRE NAME="' || fin._xesc(c.nm) || '" ACTION="Create"><NAME>' || fin._xesc(c.nm)
             || '</NAME><CATEGORY>' || fin._xesc(v_cat) || '</CATEGORY></COSTCENTRE></TALLYMESSAGE>', '' order by c.nm)
             from (select distinct coalesce(m.name, c.name) nm from fin.campus_options(p_org) c
                     left join fin.acx_map m on m.org_id = p_org and m.target = 'tally' and m.kind = 'campus' and m.ref_id = c.id) c), '');
    end if;
    v_body := v_body || coalesce((select string_agg('<TALLYMESSAGE xmlns:UDF="TallyUDF"><LEDGER NAME="' || fin._xesc(m.name) || '" ACTION="Create"><NAME>' || fin._xesc(m.name)
        || '</NAME><PARENT>' || fin._xesc(m.grp) || '</PARENT><ISBILLWISEON>No</ISBILLWISEON>'
        || case when v_cc and m.root in ('income', 'expense') then '<ISCOSTCENTRESON>Yes</ISCOSTCENTRESON>' else '' end
        || case when coalesce(m.opening, 0) <> 0 then '<OPENINGBALANCE>' || fin._acx_amt(m.opening) || '</OPENINGBALANCE>' else '' end
        || '</LEDGER></TALLYMESSAGE>', '' order by m.name) from pg_temp._acx_m m), '');
    v_out := '<?xml version="1.0" encoding="UTF-8"?>' || E'\n'
      || '<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME>'
      || case when v_set.company is not null then '<STATICVARIABLES><SVCURRENTCOMPANY>' || fin._xesc(v_set.company) || '</SVCURRENTCOMPANY></STATICVARIABLES>' else '' end
      || '</REQUESTDESC><REQUESTDATA>' || v_body || '</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>' || E'\n';
    v_name := 'tally-masters.xml';
  else
    v_out := '"Account Name","Account Code","Account Type","Description"' || E'\r\n'
      || coalesce((select string_agg(concat_ws(',', fin._acx_csv(m.name), fin._acx_csv(m.code), fin._acx_csv(fin._acx_zoho_type(m.root, m.atype)),
                                               fin._acx_csv('From Eternity Finance')) || E'\r\n', '' order by m.code nulls last, m.name)
                   from pg_temp._acx_m m), '');
    v_name := 'zoho-chart-of-accounts.csv';
  end if;
  select count(*) into v_n from pg_temp._acx_m;
  v_hash := encode(sha256(convert_to(v_out, 'UTF8')), 'hex');
  perform set_config('fin.wok', p_org::text, true);
  insert into fin.acx_export (org_id, target, kind, from_date, docs, file_name, file_hash)
  values (p_org, p_target, 'masters', p_opening_on, v_n, v_name, v_hash) returning id into v_id;
  perform fin.audit_event(p_org, 'export', 'download', 'acx_export', v_id::text,
    case p_target when 'tally' then 'Tally masters XML' else 'Zoho Books chart of accounts' end || ': ' || v_n || ' ledgers', jsonb_build_object('hash', v_hash));
  return jsonb_build_object('id', v_id, 'file', v_out, 'file_name', v_name, 'docs', v_n, 'hash', v_hash,
                            'mime', case p_target when 'tally' then 'application/xml; charset=utf-8' else 'text/csv; charset=utf-8' end);
end $fn$;

-- ============================================================ grants
-- internal helpers: nobody signed in calls them directly
revoke all on function fin._acx_key(text), fin._acx_vtype(text, boolean), fin._acx_csv(text), fin._acx_amt(numeric), fin._acx_zoho_type(text, text),
  fin._acx_guard(uuid, text), fin._acx_suggest(uuid, text), fin._acx_collect(uuid, text, date, date, text[], bigint, bigint[]),
  fin._acx_render(uuid, text, boolean) from public, anon, authenticated;
grant execute on function fin._acx_key(text), fin._acx_vtype(text, boolean), fin._acx_csv(text), fin._acx_amt(numeric), fin._acx_zoho_type(text, text),
  fin._acx_guard(uuid, text), fin._acx_suggest(uuid, text), fin._acx_collect(uuid, text, date, date, text[], bigint, bigint[]),
  fin._acx_render(uuid, text, boolean) to service_role;
-- the screens
revoke all on function fin.acx_overview(uuid), fin.acx_setting_save(uuid, jsonb), fin.acx_map_save(uuid, text, jsonb), fin.acx_names_save(uuid, text, text[], boolean),
  fin.acx_accept_suggestions(uuid, text), fin.acx_check(uuid, text, date, date, text[], bigint, boolean),
  fin.acx_run(uuid, text, date, date, text[], bigint, boolean, boolean), fin.acx_masters(uuid, text, date) from public, anon;
grant execute on function fin.acx_overview(uuid), fin.acx_setting_save(uuid, jsonb), fin.acx_map_save(uuid, text, jsonb), fin.acx_names_save(uuid, text, text[], boolean),
  fin.acx_accept_suggestions(uuid, text), fin.acx_check(uuid, text, date, date, text[], bigint, boolean),
  fin.acx_run(uuid, text, date, date, text[], bigint, boolean, boolean), fin.acx_masters(uuid, text, date) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
