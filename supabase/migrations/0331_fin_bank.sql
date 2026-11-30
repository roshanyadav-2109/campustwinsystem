-- Eternity Finance, banking and payments (package D, 0331).
--
--   1. Bank accounts: each links one bank-type ledger account to the real account (number, IFSC, statement format).
--   2. Statement lines imported in chunks (the browser reads CSV / XLSX; the database inserts set-based). Each line
--      carries a hash plus an occurrence number, so a re-import adds nothing and two genuinely identical lines in one
--      statement both stay.
--   3. Matching at ledger-entry level: fin.bank_match joins statement lines to fin.gl_entry rows of the bank's ledger
--      account (one deposit slip can match many receipts, many lines can match one entry). Auto-match accepts only a
--      candidate that is unique on both sides (or has the same cheque / reference number); everything else is suggested.
--      Statement credit = book debit.
--   4. Rules (text contains -> ledger, party) create and post a journal from a statement line (bank charges, interest).
--   5. Bank reconciliation statement as of any date (outstanding book items, bank items not yet in the books).
--   6. Vendor payment files (NEFT / RTGS bulk, best-documented layouts, flagged unverified): bank details per party
--      (encrypted), a batch of bills to pay, maker-checker through fin.approval_request('bank_file'), file only after
--      approval, "mark as paid" posts the payment vouchers. Eternity never holds money.
--   7. Online fee payment links through the customer's OWN Razorpay keys (links only, no settlement). Secrets live in
--      Vault; the Worker reads them through a service-role-only function.
--
-- Needs 0055, 0324 (roles, audit, approvals) and 0327 (ledger core). Idempotent.
-- Audit: every new fin table with an org_id gets the audit trigger from 0324's DDL event trigger (and explicitly below).
-- Bulk statements set fin.quiet and write one summary audit row instead of one per line.

begin;

-- ============================================================ 0. role helpers (the only place that knows role names)
create or replace function fin._bank_manage(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin return coalesce(fin.has_role(p_org, 'accountant'), false); end $$;

-- who may see bank screens: accountants (and finance heads / owners), approvers (they check payment files), auditors
create or replace function fin._bank_view(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin return coalesce(fin.has_role(p_org, 'accountant') or fin.has_role(p_org, 'approver') or fin.has_role(p_org, 'auditor'), false); end $$;

-- gateway keys: the account owner or a finance head only (never the auditor)
create or replace function fin._bank_secret_admin(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin return coalesce(fin.has_role(p_org, 'owner') or fin.has_role(p_org, 'finance_head'), false); end $$;

-- payment links: accountants and cashiers (fee counters) raise them
create or replace function fin._link_create(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin return coalesce(fin.has_role(p_org, 'accountant') or fin.has_role(p_org, 'cashier'), false); end $$;

create or replace function fin._link_view(p_org uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin return coalesce(fin.has_role(p_org, 'accountant') or fin.has_role(p_org, 'cashier') or fin.has_role(p_org, 'approver') or fin.has_role(p_org, 'auditor'), false); end $$;

create or replace function fin._bank_date(p text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p::date;
exception when others then return null;
end $$;

-- ============================================================ 1. bank accounts
create table if not exists fin.bank_account (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  account_id      bigint not null,                       -- the bank-type ledger account
  label           text not null check (char_length(btrim(label)) between 1 and 80),
  bank_name       text check (bank_name is null or char_length(bank_name) <= 80),
  bank_account_no text check (bank_account_no is null or bank_account_no ~ '^[A-Za-z0-9]{6,24}$'),
  ifsc            text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  branch          text check (branch is null or char_length(branch) <= 80),
  statement_format text not null default 'generic' check (statement_format ~ '^[a-z0-9_]{2,20}$'),
  pay_format      text not null default 'generic' check (pay_format in ('generic', 'hdfc', 'icici', 'sbi', 'axis', 'kotak')),
  opening_balance numeric(15,2),                         -- the bank's own balance at opening_date (before the first statement line)
  opening_date    date,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, account_id),
  foreign key (org_id, account_id) references fin.account (org_id, id) deferrable initially deferred,
  check ((opening_balance is null) = (opening_date is null))
);

create table if not exists fin.bank_import (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  bank_account_id bigint not null,
  file_name     text check (file_name is null or char_length(file_name) <= 200),
  received      integer not null default 0,
  added         integer not null default 0,
  duplicates    integer not null default 0,
  invalid       integer not null default 0,
  first_date    date,
  last_date     date,
  imported_by   uuid default auth.uid(),
  imported_at   timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, bank_account_id) references fin.bank_account (org_id, id) deferrable initially deferred
);
create index if not exists bank_import_acct on fin.bank_import (bank_account_id, imported_at desc);

create table if not exists fin.bank_statement_line (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  bank_account_id bigint not null,
  import_id       bigint not null,
  seq             integer not null,
  txn_date        date not null check (txn_date between date '2000-01-01' and date '2100-01-01'),
  value_date      date,
  description     text not null default '' check (char_length(description) <= 400),
  reference       text check (reference is null or char_length(reference) <= 80),
  debit           numeric(15,2) not null default 0 check (debit >= 0),     -- money out of the account (withdrawal)
  credit          numeric(15,2) not null default 0 check (credit >= 0),    -- money in (deposit)
  balance         numeric(15,2),                                           -- running balance as printed by the bank, if any
  hash            text not null,
  dup             integer not null default 1,
  status          text not null default 'open' check (status in ('open', 'matched', 'ignored')),
  voucher_id      bigint,                                                  -- journal made from this line by a rule or by hand
  note            text check (note is null or char_length(note) <= 300),
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  unique (bank_account_id, hash, dup),
  foreign key (org_id, bank_account_id) references fin.bank_account (org_id, id) deferrable initially deferred,
  foreign key (org_id, import_id) references fin.bank_import (org_id, id) deferrable initially deferred,
  check ((debit > 0) <> (credit > 0))
);
create index if not exists bsl_acct_date on fin.bank_statement_line (bank_account_id, txn_date, id);
create index if not exists bsl_open on fin.bank_statement_line (bank_account_id, txn_date) where status = 'open';
create index if not exists bsl_import_hash on fin.bank_statement_line (import_id, hash);
create index if not exists bsl_voucher on fin.bank_statement_line (voucher_id) where voucher_id is not null;

-- A match group: lines and ledger entries cleared together. A row holds either a line or a ledger entry.
create table if not exists fin.bank_match (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  bank_account_id bigint not null,
  grp             uuid not null,
  line_id         bigint,
  gl_id           bigint,
  how             text not null check (how in ('auto', 'manual', 'rule', 'voucher')),
  cleared_on      date not null,      -- when the bank had it (latest line date in the group)
  booked_on       date not null,      -- when the books had it (latest ledger date in the group)
  matched_by      uuid default auth.uid(),
  matched_at      timestamptz not null default now(),
  foreign key (org_id, bank_account_id) references fin.bank_account (org_id, id) deferrable initially deferred,
  foreign key (org_id, line_id) references fin.bank_statement_line (org_id, id) deferrable initially deferred,
  foreign key (gl_id) references fin.gl_entry (id) deferrable initially deferred,
  check ((line_id is null) <> (gl_id is null))
);
create unique index if not exists bank_match_line on fin.bank_match (line_id) where line_id is not null;
create unique index if not exists bank_match_gl on fin.bank_match (gl_id) where gl_id is not null;
create index if not exists bank_match_grp on fin.bank_match (grp);
create index if not exists bank_match_acct on fin.bank_match (bank_account_id, cleared_on);

create table if not exists fin.bank_rule (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  bank_account_id bigint,                                   -- null = all bank accounts
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  direction       text not null default 'any' check (direction in ('any', 'in', 'out')),
  contains        text not null check (char_length(btrim(contains)) between 2 and 80),
  min_amount      numeric(15,2) check (min_amount is null or min_amount >= 0),
  max_amount      numeric(15,2) check (max_amount is null or max_amount >= 0),
  account_id      bigint not null,                          -- the other side of the journal
  party_id        bigint,
  priority        integer not null default 100,
  auto_apply      boolean not null default false,           -- true: made without asking when the person presses Apply rules
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, bank_account_id) references fin.bank_account (org_id, id) deferrable initially deferred,
  foreign key (org_id, account_id) references fin.account (org_id, id) deferrable initially deferred,
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred,
  check (min_amount is null or max_amount is null or min_amount <= max_amount)
);
create index if not exists bank_rule_org on fin.bank_rule (org_id, priority, id);

-- ============================================================ 2. vendor bank details and payment batches
create table if not exists fin.party_bank (
  org_id             uuid not null references core.organisation(id) on delete cascade,
  party_id           bigint not null,
  holder             text not null check (char_length(btrim(holder)) between 1 and 120),
  account_number_enc bytea not null,                        -- encrypted with the organisation's Vault key
  account_last4      text not null,
  ifsc               text not null check (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  bank_name          text check (bank_name is null or char_length(bank_name) <= 80),
  updated_by         uuid default auth.uid(),
  updated_at         timestamptz not null default now(),
  primary key (org_id, party_id),
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred
);

create table if not exists fin.pay_batch (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  bank_account_id bigint not null,
  title           text not null check (char_length(btrim(title)) between 1 and 120),
  pay_format      text not null default 'generic' check (pay_format in ('generic', 'hdfc', 'icici', 'sbi', 'axis', 'kotak')),
  value_date      date not null,
  status          text not null default 'draft' check (status in ('draft', 'submitted', 'approved', 'exported', 'settled', 'rejected', 'cancelled')),
  item_count      integer not null default 0,
  total           numeric(15,2) not null default 0,
  maker_id        uuid default auth.uid(),                  -- who built it; the checker is never this person (fin.approval enforces)
  submitted_at    timestamptz,
  approval_id     bigint,
  exported_at     timestamptz,
  exported_by     uuid,
  export_count    integer not null default 0,
  settled_at      timestamptz,
  settled_by      uuid,
  note            text check (note is null or char_length(note) <= 300),
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, bank_account_id) references fin.bank_account (org_id, id) deferrable initially deferred
);
create index if not exists pay_batch_org on fin.pay_batch (org_id, created_at desc);

create table if not exists fin.pay_item (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  batch_id           bigint not null,
  party_id           bigint not null,
  bill_id            bigint,                                -- the purchase bill it settles (null = advance / on account)
  payee_name         text not null,
  account_number_enc bytea,
  account_last4      text,
  ifsc               text,
  bank_name          text,
  amount             numeric(15,2) not null check (amount > 0),
  narration          text check (narration is null or char_length(narration) <= 120),
  bank_changed_recently boolean not null default false,     -- vendor bank details edited within 14 days of the batch: shown to the checker
  live               boolean not null default true,         -- false once cancelled, rejected or settled (frees the bill)
  voucher_id         bigint,                                -- the payment voucher written on "mark as paid"
  foreign key (org_id, batch_id) references fin.pay_batch (org_id, id) on delete cascade deferrable initially deferred,
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred,
  foreign key (org_id, bill_id) references fin.voucher (org_id, id) deferrable initially deferred
);
create index if not exists pay_item_batch on fin.pay_item (batch_id);
create unique index if not exists pay_item_bill_live on fin.pay_item (bill_id) where live and bill_id is not null;

-- ============================================================ 3. online fee payment links (customer's own Razorpay keys)
create table if not exists fin.gateway_setting (
  org_id          uuid primary key references core.organisation(id) on delete cascade,
  provider        text not null default 'razorpay' check (provider = 'razorpay'),
  mode            text not null check (mode in ('test', 'live')),
  key_id          text not null check (key_id ~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$'),
  hints           jsonb not null default '{}'::jsonb,       -- last 4 characters of each secret, nothing more
  receipt_account bigint,                                   -- ledger account that receives link payments (bank or clearing)
  enabled         boolean not null default true,
  tested_at       timestamptz,
  tested_ok       boolean,
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  foreign key (org_id, receipt_account) references fin.account (org_id, id) deferrable initially deferred,
  check (key_id like 'rzp_' || mode || '_%')
);

create table if not exists fin.pay_link (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  party_id        bigint,
  voucher_id      bigint,                                   -- the invoice it pays, if any
  payer_name      text not null check (char_length(btrim(payer_name)) between 1 and 120),
  payer_email     text check (payer_email is null or payer_email ~ '^[^@\s]+@[^@\s]+$'),
  payer_phone     text check (payer_phone is null or payer_phone ~ '^[0-9+]{8,15}$'),
  amount          numeric(15,2) not null check (amount >= 1),
  description     text not null check (char_length(btrim(description)) between 1 and 200),
  reference_id    text not null check (char_length(reference_id) between 6 and 40),   -- sent to Razorpay: the same reference never makes two links
  rzp_id          text,
  short_url       text check (short_url is null or short_url ~ '^https://'),
  status          text not null default 'draft' check (status in ('draft', 'created', 'partially_paid', 'paid', 'expired', 'cancelled', 'failed')),
  error           text check (error is null or char_length(error) <= 300),
  expires_at      timestamptz,
  paid_amount     numeric(15,2) not null default 0,
  paid_at         timestamptz,
  payment_id      text,
  receipt_voucher_id bigint,
  source_product  text check (source_product is null or char_length(source_product) <= 40),
  source_ref      text check (source_ref is null or char_length(source_ref) <= 120),
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, reference_id),
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred,
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id) deferrable initially deferred
);
create unique index if not exists pay_link_source on fin.pay_link (org_id, source_product, source_ref) where source_ref is not null;
create unique index if not exists pay_link_rzp on fin.pay_link (rzp_id) where rzp_id is not null;
create index if not exists pay_link_org on fin.pay_link (org_id, created_at desc);

create table if not exists fin.gateway_event (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  event_id    text not null,
  event       text not null,
  rzp_id      text,
  detail      jsonb,
  received_at timestamptz not null default now(),
  unique (org_id, event_id)
);

-- audit trail (0324's event trigger does this for new tables too; explicit so a re-run is safe)
do $$
declare t text;
begin
  foreach t in array array['bank_account', 'bank_import', 'bank_statement_line', 'bank_match', 'bank_rule', 'party_bank',
                           'pay_batch', 'pay_item', 'gateway_setting', 'pay_link', 'gateway_event'] loop
    perform fin.audit_attach(('fin.' || t)::regclass);
  end loop;
end $$;

-- ============================================================ 4. keys (organisation's own Vault key for vendor account numbers)
create or replace function fin._bank_key(p_org uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text; v_name text := 'fin-bank:' || p_org::text;
begin
  select ds.decrypted_secret into v from vault.decrypted_secrets ds where ds.name = v_name;
  if v is null then
    begin
      perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), v_name, 'Eternity Finance: encrypts vendor bank account numbers');
    exception when unique_violation then null;
    end;
    select ds.decrypted_secret into v from vault.decrypted_secrets ds where ds.name = v_name;
  end if;
  return v;
end $$;

-- ============================================================ 5. statement import
-- Rows: [{"d":"2026-04-03","v":"2026-04-03","t":"NEFT FROM ...","r":"UTR123","dr":0,"cr":5000.00,"b":123456.78}, ...]
-- p_import null starts a new import (one per file); later chunks of the same file pass its id. Up to 1000 rows per call.
create or replace function fin.bank_import_rows(p_bank bigint, p_import bigint, p_file text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b fin.bank_account; im fin.bank_import; v_n integer; v_added integer; v_inv integer; v_dup integer; v_min date; v_max date;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'You cannot import statements here'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'No rows'; end if;
  v_n := jsonb_array_length(p_rows);
  if v_n > 1000 then raise exception 'Send at most 1000 rows at a time'; end if;
  if p_import is null then
    insert into fin.bank_import (org_id, bank_account_id, file_name) values (b.org_id, b.id, left(p_file, 200)) returning * into im;
  else
    select * into im from fin.bank_import where id = p_import and bank_account_id = b.id and imported_by is not distinct from auth.uid();
    if not found then raise exception 'That import is not yours or is closed'; end if;
  end if;
  perform set_config('fin.quiet', 'on', true);
  create temp table if not exists _bsl_in (ord int, d date, vd date, t text, r text, dr numeric, cr numeric, bal numeric, ok boolean, h text, n int) on commit drop;
  delete from pg_temp._bsl_in where true;
  insert into pg_temp._bsl_in (ord, d, vd, t, r, dr, cr, bal, ok)
  select x.ord::int,
         fin._bank_date(x.j ->> 'd'), fin._bank_date(x.j ->> 'v'),
         left(btrim(coalesce(x.j ->> 't', '')), 400), nullif(left(btrim(coalesce(x.j ->> 'r', '')), 80), ''),
         case when coalesce(x.j ->> 'dr', '0') ~ '^\d{1,13}(\.\d{1,2})?$' then coalesce(x.j ->> 'dr', '0')::numeric end,
         case when coalesce(x.j ->> 'cr', '0') ~ '^\d{1,13}(\.\d{1,2})?$' then coalesce(x.j ->> 'cr', '0')::numeric end,
         case when x.j ->> 'b' ~ '^-?\d{1,13}(\.\d{1,2})?$' then (x.j ->> 'b')::numeric end,
         true
    from jsonb_array_elements(p_rows) with ordinality as x(j, ord);
  update pg_temp._bsl_in set ok = (d is not null and d between date '2000-01-01' and date '2100-01-01' and dr is not null and cr is not null
                                   and ((dr > 0) <> (cr > 0))) where true;
  select count(*) filter (where not ok) into v_inv from pg_temp._bsl_in;
  update pg_temp._bsl_in set h = md5(concat_ws('|', d, lower(t), coalesce(r, ''), dr, cr, coalesce(bal::text, ''))) where ok;
  -- occurrence number: nth identical line of this file (counting chunks already stored for this import)
  update pg_temp._bsl_in i set n = x.rn + (select count(*) from fin.bank_statement_line s where s.import_id = im.id and s.hash = i.h)
    from (select ord, row_number() over (partition by h order by ord) rn from pg_temp._bsl_in where ok) x
   where i.ord = x.ord and i.ok;
  with ins as (
    insert into fin.bank_statement_line (org_id, bank_account_id, import_id, seq, txn_date, value_date, description, reference, debit, credit, balance, hash, dup)
    select b.org_id, b.id, im.id, im.received + i.ord, i.d, i.vd, i.t, i.r, i.dr, i.cr, i.bal, i.h, i.n
      from pg_temp._bsl_in i where i.ok
    on conflict (bank_account_id, hash, dup) do nothing
    returning txn_date)
  select count(*), min(txn_date), max(txn_date) into v_added, v_min, v_max from ins;
  v_dup := (v_n - v_inv) - v_added;
  update fin.bank_import set received = received + v_n, added = added + v_added, duplicates = duplicates + v_dup, invalid = invalid + v_inv,
         first_date = least(first_date, v_min), last_date = greatest(last_date, v_max)
   where id = im.id;
  perform set_config('fin.quiet', '', true);
  if v_added > 0 then
    perform fin._log(b.org_id, 'batch', 'imported', 'bank_statement_line', im.id::text, coalesce(p_file, 'statement'), null, null, null,
                     jsonb_build_object('rows', v_added, 'duplicates', v_dup, 'invalid', v_inv, 'bank_account', b.id));
  end if;
  return jsonb_build_object('import_id', im.id, 'received', v_n, 'added', v_added, 'duplicates', v_dup, 'invalid', v_inv);
end $$;

-- ============================================================ 6. matching
-- Ledger entries of a bank account that count for matching and reconciliation: all, except the entries of a cancelled voucher
-- when none of them was ever matched (the entry and its reversal cancel out, so leaving both out keeps the totals right).
create or replace function fin._bank_book(p_org uuid, p_account bigint)
returns table (id bigint, date date, voucher_id bigint, debit numeric, credit numeric, net numeric)
language sql stable security definer set search_path = '' as $$
  select g.id, g.date, g.voucher_id, g.debit, g.credit, g.debit - g.credit
    from fin.gl_entry g join fin.voucher v on v.id = g.voucher_id
   where g.org_id = p_org and g.account_id = p_account
     and not (v.status = 'cancelled' and not exists (select 1 from fin.gl_entry g2 join fin.bank_match m on m.gl_id = g2.id where g2.voucher_id = g.voucher_id))
$$;

create or replace function fin._bank_norm(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(ltrim(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '0'), '')
$$;

-- Matches that are certain; the rest are suggestions. Returns how many were matched.
create or replace function fin.bank_auto_match(p_bank bigint, p_window integer default 5) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b fin.bank_account; v_voucher integer := 0; v_pairs integer := 0; v_lo date; v_hi date; v_win integer := least(greatest(coalesce(p_window, 5), 0), 30);
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'You cannot match here'; end if;
  perform set_config('fin.quiet', 'on', true);

  -- a. lines already turned into a posted voucher (by a rule, or a draft posted later)
  create temp table if not exists _bm_pairs (line_id bigint, gl_id bigint, ld date, gd date, how text) on commit drop;
  delete from pg_temp._bm_pairs where true;
  insert into pg_temp._bm_pairs
  select distinct on (l.id) l.id, g.id, l.txn_date, g.date, 'voucher'
    from fin.bank_statement_line l
    join fin.voucher v on v.id = l.voucher_id and v.status = 'posted'
    join fin._bank_book(b.org_id, b.account_id) g on g.voucher_id = v.id and g.net = l.credit - l.debit
   where l.bank_account_id = b.id and l.status = 'open'
     and not exists (select 1 from fin.bank_match m where m.gl_id = g.id)
   order by l.id, g.id;
  get diagnostics v_voucher = row_count;

  -- b. unique candidates: same amount, date window; the same cheque / reference number counts as certain
  select min(txn_date) - v_win, max(txn_date) + v_win into v_lo, v_hi from fin.bank_statement_line where bank_account_id = b.id and status = 'open';
  if v_lo is not null then
    with ol as (
      select l.id, l.txn_date d, l.credit - l.debit net, fin._bank_norm(l.reference) ref, upper(l.description) descr
        from fin.bank_statement_line l
       where l.bank_account_id = b.id and l.status = 'open' and not exists (select 1 from pg_temp._bm_pairs p where p.line_id = l.id)),
    og as (
      select g.id, g.date d, g.net, fin._bank_norm(v.reference) vref
        from fin._bank_book(b.org_id, b.account_id) g join fin.voucher v on v.id = g.voucher_id
       where g.date between v_lo and v_hi and not exists (select 1 from fin.bank_match m where m.gl_id = g.id)
         and not exists (select 1 from pg_temp._bm_pairs p where p.gl_id = g.id)),
    cand as (
      select ol.id lid, og.id gid, ol.d ld, og.d gd, abs(ol.d - og.d) diff,
             (og.vref is not null and (ol.ref = og.vref or (length(og.vref) >= 5 and position(og.vref in regexp_replace(ol.descr, '[^A-Z0-9]', '', 'g')) > 0))) refhit
        from ol join og on og.net = ol.net and abs(ol.d - og.d) <= v_win),
    ranked as (
      select c.*, row_number() over (partition by lid order by refhit desc, diff, gid) rl, row_number() over (partition by gid order by refhit desc, diff, lid) rg,
             count(*) over (partition by lid) cl, count(*) over (partition by gid) cg,
             count(*) filter (where diff = 0) over (partition by lid) zl, count(*) filter (where diff = 0) over (partition by gid) zg
        from cand c)
    insert into pg_temp._bm_pairs
    select lid, gid, ld, gd, 'auto' from ranked
     where rl = 1 and rg = 1 and (refhit or (cl = 1 and cg = 1) or (diff = 0 and zl = 1 and zg = 1));
    get diagnostics v_pairs = row_count;
  end if;
  v_pairs := v_pairs + v_voucher;

  with g as (select p.*, gen_random_uuid() grp from pg_temp._bm_pairs p),
  ins as (
    insert into fin.bank_match (org_id, bank_account_id, grp, line_id, gl_id, how, cleared_on, booked_on)
    select b.org_id, b.id, g.grp, g.line_id, null, g.how, g.ld, g.gd from g
    union all select b.org_id, b.id, g.grp, null, g.gl_id, g.how, g.ld, g.gd from g
    returning line_id)
  update fin.bank_statement_line l set status = 'matched' where l.id in (select line_id from ins where line_id is not null);
  perform set_config('fin.quiet', '', true);
  if v_pairs > 0 then
    perform fin._log(b.org_id, 'batch', 'matched', 'bank_match', b.id::text, 'Auto-match', null, null, null, jsonb_build_object('pairs', v_pairs, 'bank_account', b.id));
  end if;
  return jsonb_build_object('matched', v_pairs, 'from_vouchers', v_voucher);
end $$;

-- Manual match: any number of lines against any number of ledger entries; they must add up to the same amount.
create or replace function fin.bank_match_manual(p_bank bigint, p_lines bigint[], p_gls bigint[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b fin.bank_account; v_l numeric; v_g numeric; v_grp uuid := gen_random_uuid(); v_nl int; v_ng int; v_cl date; v_bk date; v_ok int;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'You cannot match here'; end if;
  v_nl := coalesce(cardinality(p_lines), 0); v_ng := coalesce(cardinality(p_gls), 0);
  if v_nl + v_ng < 2 then raise exception 'Pick at least two items to match'; end if;
  if v_nl + v_ng > 200 then raise exception 'Match at most 200 items at once'; end if;
  select count(*), coalesce(sum(credit - debit), 0), max(txn_date) into v_ok, v_l, v_cl
    from fin.bank_statement_line where id = any (coalesce(p_lines, '{}')) and bank_account_id = b.id and status = 'open';
  if v_ok <> v_nl then raise exception 'A statement line is already matched or belongs to another account'; end if;
  select count(*), coalesce(sum(g.net), 0), max(g.date) into v_ok, v_g, v_bk
    from fin._bank_book(b.org_id, b.account_id) g
   where g.id = any (coalesce(p_gls, '{}')) and not exists (select 1 from fin.bank_match m where m.gl_id = g.id);
  if v_ok <> v_ng then raise exception 'A ledger entry is already matched or is not in this bank account'; end if;
  if v_l <> v_g then raise exception 'The statement lines add up to % and the ledger entries to %; they must be equal', v_l, v_g; end if;
  perform set_config('fin.quiet', 'on', true);
  insert into fin.bank_match (org_id, bank_account_id, grp, line_id, gl_id, how, cleared_on, booked_on)
  select b.org_id, b.id, v_grp, x, null, 'manual', coalesce(v_cl, v_bk), coalesce(v_bk, v_cl) from unnest(coalesce(p_lines, '{}')) x
  union all
  select b.org_id, b.id, v_grp, null, x, 'manual', coalesce(v_cl, v_bk), coalesce(v_bk, v_cl) from unnest(coalesce(p_gls, '{}')) x;
  update fin.bank_statement_line set status = 'matched' where id = any (coalesce(p_lines, '{}'));
  perform set_config('fin.quiet', '', true);
  perform fin._log(b.org_id, 'change', 'matched', 'bank_match', v_grp::text, 'Manual match', null, null, null,
                   jsonb_build_object('lines', p_lines, 'entries', p_gls, 'amount', v_l));
  return v_grp;
end $$;

-- Undo a match (the whole group).
create or replace function fin.bank_unmatch(p_bank bigint, p_grp uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare b fin.bank_account; v_n integer;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'You cannot change matches here'; end if;
  perform set_config('fin.quiet', 'on', true);
  update fin.bank_statement_line set status = 'open' where id in (select line_id from fin.bank_match where grp = p_grp and bank_account_id = b.id and line_id is not null);
  delete from fin.bank_match where grp = p_grp and bank_account_id = b.id;
  get diagnostics v_n = row_count;
  perform set_config('fin.quiet', '', true);
  if v_n = 0 then raise exception 'No such match'; end if;
  perform fin._log(b.org_id, 'change', 'unmatched', 'bank_match', p_grp::text, 'Match undone', null, null, null, jsonb_build_object('rows', v_n));
  return v_n;
end $$;

-- Leave a line out of the "to do" list (it stays in the bank balance and is listed on the reconciliation).
create or replace function fin.bank_ignore(p_line bigint, p_ignore boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l fin.bank_statement_line;
begin
  select * into l from fin.bank_statement_line where id = p_line;
  if not found or auth.uid() is null or not fin._bank_manage(l.org_id) then raise exception 'You cannot change this line'; end if;
  if l.status = 'matched' then raise exception 'Undo the match first'; end if;
  update fin.bank_statement_line set status = case when p_ignore then 'ignored' else 'open' end, note = left(p_note, 300) where id = l.id;
end $$;

-- Ledger entries of the bank account still to be cleared (for the manual match screen).
create or replace function fin.bank_open_book(p_bank bigint, p_from date default null, p_to date default null, p_limit integer default 300)
returns table (gl_id bigint, date date, voucher_id bigint, number text, kind text, reference text, party text, narration text, debit numeric, credit numeric)
language plpgsql stable security definer set search_path = '' as $$
declare b fin.bank_account;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_view(b.org_id) then raise exception 'Not allowed'; end if;
  return query
    select g.id, g.date, g.voucher_id, v.number, v.kind, v.reference, p.name, coalesce(e.narration, v.narration), g.debit, g.credit
      from fin._bank_book(b.org_id, b.account_id) g
      join fin.voucher v on v.id = g.voucher_id
      join fin.gl_entry e on e.id = g.id
      left join fin.party p on p.id = coalesce(e.party_id, v.party_id)
     where (p_from is null or g.date >= p_from) and (p_to is null or g.date <= p_to)
       and not exists (select 1 from fin.bank_match m where m.gl_id = g.id)
     order by g.date, g.id limit least(greatest(coalesce(p_limit, 300), 1), 1000);
end $$;

-- Suggestions for one line: same amount, nearby date, best first.
create or replace function fin.bank_suggest(p_line bigint, p_days integer default 45)
returns table (gl_id bigint, date date, voucher_id bigint, number text, reference text, party text, narration text, amount numeric, score integer)
language plpgsql stable security definer set search_path = '' as $$
declare l fin.bank_statement_line; b fin.bank_account;
begin
  select * into l from fin.bank_statement_line where id = p_line;
  if not found or auth.uid() is null or not fin._bank_view(l.org_id) then raise exception 'Not allowed'; end if;
  select * into b from fin.bank_account where id = l.bank_account_id;
  return query
    select g.id, g.date, g.voucher_id, v.number, v.reference, p.name, coalesce(e.narration, v.narration), g.net,
           (case when fin._bank_norm(v.reference) is not null and fin._bank_norm(v.reference) = fin._bank_norm(l.reference) then 50 else 0 end
            + greatest(0, 30 - abs(g.date - l.txn_date))
            + case when p.name is not null and position(lower(split_part(p.name, ' ', 1)) in lower(l.description)) > 0 and length(split_part(p.name, ' ', 1)) > 2 then 20 else 0 end)::int
      from fin._bank_book(b.org_id, b.account_id) g
      join fin.voucher v on v.id = g.voucher_id join fin.gl_entry e on e.id = g.id
      left join fin.party p on p.id = coalesce(e.party_id, v.party_id)
     where g.net = l.credit - l.debit and abs(g.date - l.txn_date) <= least(greatest(coalesce(p_days, 45), 0), 180)
       and not exists (select 1 from fin.bank_match m where m.gl_id = g.id)
     order by 9 desc, g.date limit 8;
end $$;

-- ============================================================ 7. rules and journals made from lines
create or replace function fin._bank_rule_hits(p_bank bigint)
returns table (line_id bigint, rule_id bigint, rule_name text, account_id bigint, party_id bigint, auto_apply boolean)
language sql stable security definer set search_path = '' as $$
  select l.id, r.id, r.name, r.account_id, r.party_id, r.auto_apply
    from fin.bank_statement_line l
    join lateral (
      select ru.* from fin.bank_rule ru
       where ru.org_id = l.org_id and ru.active and (ru.bank_account_id is null or ru.bank_account_id = l.bank_account_id)
         and (ru.direction = 'any' or (ru.direction = 'in' and l.credit > 0) or (ru.direction = 'out' and l.debit > 0))
         and position(upper(ru.contains) in upper(l.description)) > 0
         and (ru.min_amount is null or greatest(l.debit, l.credit) >= ru.min_amount)
         and (ru.max_amount is null or greatest(l.debit, l.credit) <= ru.max_amount)
       order by ru.priority, ru.id limit 1) r on true
   where l.bank_account_id = p_bank and l.status = 'open' and l.voucher_id is null
$$;

create or replace function fin.bank_rule_preview(p_bank bigint, p_limit integer default 200)
returns table (line_id bigint, txn_date date, description text, debit numeric, credit numeric, rule_id bigint, rule_name text, account_id bigint, party_id bigint, auto_apply boolean)
language plpgsql stable security definer set search_path = '' as $$
declare b fin.bank_account;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'Not allowed'; end if;
  return query select h.line_id, l.txn_date, l.description, l.debit, l.credit, h.rule_id, h.rule_name, h.account_id, h.party_id, h.auto_apply
    from fin._bank_rule_hits(p_bank) h join fin.bank_statement_line l on l.id = h.line_id order by l.txn_date, l.id limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;

-- One journal from one line: bank on one side, the chosen ledger (and party) on the other; posted; matched at once.
-- Returns the voucher number, or 'pending:<approval id>' when it waits for a checker; the books refusing it (locked period...) raises.
create or replace function fin._bank_line_voucher(p_line bigint, p_account bigint, p_party bigint, p_narr text) returns text
language plpgsql security definer set search_path = '' as $$
declare l fin.bank_statement_line; b fin.bank_account; v_id bigint; v_num text; v_gl bigint; v_grp uuid := gen_random_uuid(); v_net numeric;
begin
  select * into l from fin.bank_statement_line where id = p_line for update;
  select * into b from fin.bank_account where id = l.bank_account_id;
  if l.status <> 'open' or l.voucher_id is not null then raise exception 'This line is already dealt with'; end if;
  if p_account = b.account_id then raise exception 'Choose the other ledger account, not the bank account itself'; end if;
  if not fin.postable(l.org_id, p_account) then raise exception 'Choose an account that can be posted to'; end if;
  if p_party is not null and not exists (select 1 from fin.party where org_id = l.org_id and id = p_party) then raise exception 'Unknown party'; end if;
  v_net := l.credit - l.debit;
  insert into fin.voucher (org_id, kind, date, narration, reference, source_product, source_ref)
  values (l.org_id, 'journal', l.txn_date, left(coalesce(nullif(btrim(p_narr), ''), l.description), 500), left(l.reference, 80), 'bank', 'line:' || l.id)
  returning id into v_id;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo) values
    (l.org_id, v_id, 1, b.account_id, null, greatest(v_net, 0), greatest(-v_net, 0), left(l.description, 200)),
    (l.org_id, v_id, 2, p_account, p_party, greatest(-v_net, 0), greatest(v_net, 0), left(l.description, 200));
  update fin.bank_statement_line set voucher_id = v_id where id = l.id;
  v_num := fin.post_voucher(v_id);
  -- 'pending:<id>': a journal waits for a second person; the voucher stays a draft and the next auto-match pairs it once posted
  if v_num like 'pending:%' then return v_num; end if;
  select g.id into v_gl from fin.gl_entry g where g.voucher_id = v_id and g.account_id = b.account_id and g.debit - g.credit = v_net order by g.id limit 1;
  insert into fin.bank_match (org_id, bank_account_id, grp, line_id, gl_id, how, cleared_on, booked_on) values
    (l.org_id, b.id, v_grp, l.id, null, 'rule', l.txn_date, l.txn_date), (l.org_id, b.id, v_grp, null, v_gl, 'rule', l.txn_date, l.txn_date);
  update fin.bank_statement_line set status = 'matched' where id = l.id;
  return v_num;
end $$;

-- By hand, from the match screen.
create or replace function fin.bank_create_voucher(p_line bigint, p_account bigint, p_party bigint default null, p_narr text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare l fin.bank_statement_line;
begin
  select * into l from fin.bank_statement_line where id = p_line;
  if not found or auth.uid() is null or not fin._bank_manage(l.org_id) then raise exception 'You cannot make a voucher from this line'; end if;
  return fin._bank_line_voucher(p_line, p_account, p_party, p_narr);
end $$;

-- Rules marked "make without asking" (or all matching rules when p_all), up to p_limit lines per press.
create or replace function fin.bank_apply_rules(p_bank bigint, p_all boolean default false, p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b fin.bank_account; h record; v_done integer := 0; v_fail integer := 0; v_first text; v_pend integer := 0; v_r text;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'You cannot apply rules here'; end if;
  for h in select x.* from fin._bank_rule_hits(p_bank) x join fin.bank_statement_line l on l.id = x.line_id
            where (p_all or x.auto_apply) order by l.txn_date, l.id limit least(greatest(coalesce(p_limit, 200), 1), 300) loop
    begin
      v_r := fin._bank_line_voucher(h.line_id, h.account_id, h.party_id, null);
      if v_r like 'pending:%' then v_pend := v_pend + 1; else v_done := v_done + 1; end if;
    exception when others then
      v_fail := v_fail + 1; v_first := coalesce(v_first, sqlerrm);
      update fin.bank_statement_line set note = left('Rule "' || h.rule_name || '" could not post: ' || sqlerrm, 300) where id = h.line_id;
    end;
  end loop;
  return jsonb_build_object('done', v_done, 'waiting_for_approval', v_pend, 'failed', v_fail, 'first_error', v_first);
end $$;

-- ============================================================ 8. bank reconciliation statement
create or replace function fin.bank_brs(p_bank bigint, p_date date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b fin.bank_account; d date; v_book numeric; v_stmt numeric; v_stmt_calc numeric; v_last numeric; v_have_last boolean;
        v_o_gl numeric := 0; v_base numeric := 0; v_out_dr numeric; v_out_cr numeric; v_st_dr numeric; v_st_cr numeric; v_n_g int; v_n_s int;
        v_computed numeric; v_gl jsonb; v_st jsonb;
begin
  select * into b from fin.bank_account where id = p_bank;
  if not found or auth.uid() is null or not fin._bank_view(b.org_id) then raise exception 'Not allowed'; end if;
  d := coalesce(p_date, fin.today());
  select coalesce(sum(debit - credit), 0) into v_book from fin.gl_entry where org_id = b.org_id and account_id = b.account_id and date <= d;
  -- statement balance: the bank's own running balance on the last line of the day, else opening balance plus lines
  select balance, true into v_last, v_have_last from fin.bank_statement_line
   where bank_account_id = b.id and txn_date <= d and balance is not null order by txn_date desc, id desc limit 1;
  select coalesce(b.opening_balance, 0) + coalesce(sum(credit - debit), 0) into v_stmt_calc from fin.bank_statement_line where bank_account_id = b.id and txn_date <= d;
  v_stmt := coalesce(v_last, v_stmt_calc);
  -- the opening voucher's entry is "cleared at opening"; any gap to the bank's opening balance is shown as its own line
  if b.opening_date is not null then
    select coalesce(sum(g.debit - g.credit), 0) into v_o_gl from fin.gl_entry g join fin.voucher v on v.id = g.voucher_id
     where g.org_id = b.org_id and g.account_id = b.account_id and v.kind = 'opening' and g.date <= b.opening_date and g.date <= d;
    v_base := b.opening_balance - v_o_gl;
  end if;

  create temp table if not exists _brs_gl (id bigint, date date, voucher_id bigint, debit numeric, credit numeric) on commit drop;
  delete from pg_temp._brs_gl where true;
  insert into pg_temp._brs_gl
  select g.id, g.date, g.voucher_id, g.debit, g.credit from fin._bank_book(b.org_id, b.account_id) g
   where g.date <= d
     and not (b.opening_date is not null and g.date <= b.opening_date and exists (select 1 from fin.voucher v where v.id = g.voucher_id and v.kind = 'opening'))
     and not exists (select 1 from fin.bank_match m where m.gl_id = g.id and m.cleared_on <= d);
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*) into v_out_dr, v_out_cr, v_n_g from pg_temp._brs_gl;

  select coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0), count(*) into v_st_dr, v_st_cr, v_n_s
    from fin.bank_statement_line l
   where l.bank_account_id = b.id and l.txn_date <= d
     and not exists (select 1 from fin.bank_match m where m.line_id = l.id and m.booked_on <= d);

  -- bank balance = books + cheques issued not yet cleared - deposits not yet credited + bank credits not in books - bank debits not in books + opening gap
  v_computed := v_book + v_out_cr - v_out_dr + v_st_cr - v_st_dr + v_base;

  select coalesce(jsonb_agg(jsonb_build_object('gl_id', x.id, 'date', x.date, 'voucher_id', x.voucher_id, 'number', v.number, 'reference', v.reference,
           'party', p.name, 'debit', x.debit, 'credit', x.credit) order by x.date, x.id), '[]'::jsonb) into v_gl
    from (select * from pg_temp._brs_gl order by date, id limit 500) x join fin.voucher v on v.id = x.voucher_id
    left join fin.party p on p.id = v.party_id;
  select coalesce(jsonb_agg(jsonb_build_object('line_id', x.id, 'date', x.txn_date, 'description', x.description, 'reference', x.reference,
           'debit', x.debit, 'credit', x.credit, 'status', x.status) order by x.txn_date, x.id), '[]'::jsonb) into v_st
    from (select l.* from fin.bank_statement_line l
           where l.bank_account_id = b.id and l.txn_date <= d and not exists (select 1 from fin.bank_match m where m.line_id = l.id and m.booked_on <= d)
           order by l.txn_date, l.id limit 500) x;

  return jsonb_build_object('as_on', d, 'book_balance', v_book, 'statement_balance', v_stmt, 'statement_from', case when v_have_last then 'last line balance' else 'opening balance plus lines' end,
    'statement_check', v_stmt - v_stmt_calc,
    'issued_not_cleared', v_out_cr, 'deposits_not_credited', v_out_dr, 'bank_credits_not_in_books', v_st_cr, 'bank_debits_not_in_books', v_st_dr,
    'opening_gap', v_base, 'balance_by_books_adjusted', v_computed, 'difference', v_stmt - v_computed,
    'book_items', v_n_g, 'bank_items', v_n_s, 'book_list', v_gl, 'bank_list', v_st,
    'reconciled', v_n_g = 0 and v_n_s = 0 and v_base = 0 and (v_stmt - v_computed) = 0);
end $$;

-- ============================================================ 9. vendor bank details
create or replace function fin.party_bank_save(p_party bigint, p_holder text, p_account text, p_ifsc text, p_bank text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare pt fin.party; v_acct text := regexp_replace(upper(coalesce(p_account, '')), '[\s-]', '', 'g'); v_ifsc text := regexp_replace(upper(coalesce(p_ifsc, '')), '\s', '', 'g');
begin
  select * into pt from fin.party where id = p_party;
  if not found or auth.uid() is null or not fin._bank_manage(pt.org_id) then raise exception 'You cannot change bank details'; end if;
  if v_acct !~ '^[A-Z0-9]{9,18}$' then raise exception 'Account number must be 9 to 18 letters or digits'; end if;
  if v_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'IFSC is not valid (4 letters, 0, then 6 letters or digits)'; end if;
  if btrim(coalesce(p_holder, '')) = '' then raise exception 'Enter the account holder name'; end if;
  insert into fin.party_bank (org_id, party_id, holder, account_number_enc, account_last4, ifsc, bank_name, updated_by, updated_at)
  values (pt.org_id, pt.id, left(btrim(p_holder), 120), extensions.pgp_sym_encrypt(v_acct, fin._bank_key(pt.org_id)), right(v_acct, 4), v_ifsc, left(btrim(p_bank), 80), auth.uid(), now())
  on conflict (org_id, party_id) do update set holder = excluded.holder, account_number_enc = excluded.account_number_enc, account_last4 = excluded.account_last4,
    ifsc = excluded.ifsc, bank_name = excluded.bank_name, updated_by = auth.uid(), updated_at = now();
end $$;

create or replace function fin.party_bank_remove(p_party bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare pt fin.party;
begin
  select * into pt from fin.party where id = p_party;
  if not found or auth.uid() is null or not fin._bank_manage(pt.org_id) then raise exception 'You cannot change bank details'; end if;
  delete from fin.party_bank where org_id = pt.org_id and party_id = pt.id;
end $$;

-- ============================================================ 10. payment files
create or replace function fin._pf_name(p text, p_max integer) returns text
language sql immutable set search_path = '' as $$
  -- plain letters, digits, space . & / ( ) -  ; anything else becomes a space; leading symbols dropped so a cell never starts with = + - @
  select btrim(left(btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9 .&/()-]', ' ', 'g'), '^[^A-Za-z0-9]+', ''), ' +', ' ', 'g')), p_max))
$$;

create or replace function fin._pf_csv(p text) returns text
language sql immutable set search_path = '' as $$
  select case when p is null or p = '' then '' when p ~ '[",\r\n]' then '"' || replace(p, '"', '""') || '"' else p end
$$;

create or replace function fin._pf_mode(p_amt numeric, p_ifsc text, p_own text) returns text
language sql immutable set search_path = '' as $$
  select case when p_own is not null and left(p_ifsc, 4) = p_own then 'IFT' when p_amt >= 200000 then 'RTGS' else 'NEFT' end
$$;

create or replace function fin._pf_issue(p_name text, p_acct text, p_ifsc text, p_amt numeric) returns text
language sql immutable set search_path = '' as $$
  select case when p_name is null or p_name = '' then 'Name has no usable letters'
              when p_ifsc is null or p_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then 'IFSC is not valid (4 letters, 0, then 6 letters or digits)'
              when p_acct is null or p_acct !~ '^[A-Z0-9]{9,18}$' then 'Account number must be 9 to 18 letters or digits'
              when p_amt is null or p_amt <= 0 then 'Amount must be above zero'
              when p_amt > 999999999.99 then 'Amount is too large for a transfer file' end
$$;

create or replace function fin._pf_own(p_fmt text) returns text
language sql immutable set search_path = '' as $$
  select case p_fmt when 'hdfc' then 'HDFC' when 'icici' then 'ICIC' when 'sbi' then 'SBIN' when 'axis' then 'UTIB' when 'kotak' then 'KKBK' end
$$;

create or replace function fin._pf_head(p_fmt text) returns text
language sql immutable set search_path = '' as $$
  select case p_fmt
    when 'generic' then 'Reference,Beneficiary name,Account number,IFSC,Bank,Amount,Narration,Mode'
    when 'icici' then 'Payment Mode,Beneficiary Name,Beneficiary Account No,IFSC,Amount,Remarks'
    when 'sbi' then 'Payment Mode,Account Number,Beneficiary Name,IFSC,Amount,Narration'
    when 'axis' then 'Payment Mode,Beneficiary Name,Beneficiary Account Number,IFSC,Amount,Payment Details,Reference'
    when 'kotak' then 'Payment Mode,Beneficiary Name,Beneficiary Account Number,IFSC,Amount,Narration,Reference'
    else null end   -- hdfc: no header row
$$;

create or replace function fin._pf_line(p_fmt text, p_ref text, p_name text, p_acct text, p_ifsc text, p_bank text, p_amt numeric, p_mode text, p_narr text, p_date date)
returns text language sql immutable set search_path = '' as $$
  select case p_fmt
    when 'generic' then concat_ws(',', fin._pf_csv(p_ref), p_name, p_acct, p_ifsc, fin._pf_csv(replace(coalesce(p_bank, ''), ',', ' ')), to_char(p_amt, 'FM999999990.00'), fin._pf_csv(p_narr), p_mode)
    -- HDFC ENet: N = NEFT, R = RTGS, I = within HDFC. Date DD/MM/YYYY. 28 columns (unverified).
    when 'hdfc' then array_to_string(array[
        case p_mode when 'RTGS' then 'R' when 'IFT' then 'I' else 'N' end,
        left(regexp_replace(coalesce(p_ref, ''), '[^A-Za-z0-9]', '', 'g'), 20), p_acct, to_char(p_amt, 'FM999999990.00'), p_name,
        '', '', '', '', '', '', '',
        '', left(regexp_replace(coalesce(p_ref, ''), '[^A-Za-z0-9]', '', 'g'), 20),
        p_narr, '', '', '', '', '', '',
        '', to_char(p_date, 'DD/MM/YYYY'), '', p_ifsc, '', '', ''], ',')
    when 'icici' then concat_ws(',', p_mode, p_name, p_acct, p_ifsc, to_char(p_amt, 'FM999999990.00'), fin._pf_csv(p_narr))
    when 'sbi' then concat_ws(',', p_mode, p_acct, p_name, p_ifsc, to_char(p_amt, 'FM999999990.00'), fin._pf_csv(p_narr))
    when 'axis' then concat_ws(',', p_mode, p_name, p_acct, p_ifsc, to_char(p_amt, 'FM999999990.00'), fin._pf_csv(p_narr), fin._pf_csv(p_ref))
    else concat_ws(',', p_mode, p_name, p_acct, p_ifsc, to_char(p_amt, 'FM999999990.00'), fin._pf_csv(p_narr), fin._pf_csv(p_ref)) end
$$;

-- Builder shared by the check and the download (no role check; callers check). Items that fail a check are returned, never silently dropped.
create or replace function fin._pf_core(p_batch bigint, p_fmt text, p_content boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bt fin.pay_batch; v_key text; v_own text := fin._pf_own(p_fmt); v_head text; v_content text; v_n integer; v_total numeric; v_issues jsonb;
        v_warn jsonb := '[]'::jsonb; v_dup integer; v_cut integer; v_out numeric; v_max integer;
begin
  select * into bt from fin.pay_batch where id = p_batch;
  v_key := fin._bank_key(bt.org_id);
  create temp table if not exists _pf_rows (id bigint, ref text, holder0 text, holder text, acct text, ifsc text, bank text, amt numeric, narr text, mode text, issue text, changed boolean, bill_out numeric) on commit drop;
  delete from pg_temp._pf_rows where true;
  insert into pg_temp._pf_rows (id, ref, holder0, acct, ifsc, bank, amt, narr, changed, bill_out)
  select i.id, 'PB' || bt.id || '-' || i.id, i.payee_name,
         case when i.account_number_enc is null then null else regexp_replace(upper(extensions.pgp_sym_decrypt(i.account_number_enc, v_key)), '[\s-]', '', 'g') end,
         i.ifsc, i.bank_name, i.amount, coalesce(i.narration, bt.title), i.bank_changed_recently,
         case when i.bill_id is not null then fin.outstanding(i.bill_id) end
    from fin.pay_item i where i.batch_id = p_batch and i.live;
  update pg_temp._pf_rows set holder = fin._pf_name(holder0, 35), narr = fin._pf_name(narr, 30) where true;
  update pg_temp._pf_rows set issue = coalesce(fin._pf_issue(holder, acct, ifsc, amt),
      case when bill_out is not null and amt > bill_out then 'The bill now has only ' || bill_out || ' outstanding' end),
      mode = fin._pf_mode(amt, ifsc, v_own) where true;
  select coalesce(jsonb_agg(jsonb_build_object('item', r.id, 'name', r.holder0, 'reason', r.issue) order by r.id), '[]'::jsonb) into v_issues from pg_temp._pf_rows r where r.issue is not null;
  select count(*), coalesce(sum(amt), 0) into v_n, v_total from pg_temp._pf_rows where issue is null;
  select count(*) into v_dup from (select acct from pg_temp._pf_rows where issue is null group by acct having count(*) > 1) d;
  select count(*) into v_cut from pg_temp._pf_rows where issue is null and holder is distinct from btrim(holder0);
  if v_dup > 0 then v_warn := v_warn || to_jsonb(v_dup || ' account number(s) appear more than once in this file'); end if;
  if v_cut > 0 then v_warn := v_warn || to_jsonb(v_cut || ' name(s) were shortened to 35 plain characters (accents and symbols removed)'); end if;
  if exists (select 1 from pg_temp._pf_rows where changed) then v_warn := v_warn || to_jsonb('Bank details of some payees were changed in the last 14 days: confirm them by phone before releasing'::text); end if;
  v_max := case p_fmt when 'icici' then 2000 end;
  if v_max is not null and v_n > v_max then v_warn := v_warn || to_jsonb('ICICI takes about ' || v_max || ' payments per file; this one has ' || v_n || ', split it in the bank screen'); end if;
  if p_content then
    v_head := fin._pf_head(p_fmt);
    select string_agg(fin._pf_line(p_fmt, r.ref, r.holder, r.acct, r.ifsc, r.bank, r.amt, r.mode, r.narr, bt.value_date), E'\r\n' order by r.id) into v_content from pg_temp._pf_rows r where r.issue is null;
  end if;
  return jsonb_build_object('rows', v_n, 'total', v_total, 'issues', v_issues, 'warnings', v_warn, 'verified', false,
    'neft', (select count(*) from pg_temp._pf_rows where issue is null and mode = 'NEFT'), 'rtgs', (select count(*) from pg_temp._pf_rows where issue is null and mode = 'RTGS'),
    'internal', (select count(*) from pg_temp._pf_rows where issue is null and mode = 'IFT'),
    'content', case when p_content then coalesce(case when v_head is null then '' else v_head || E'\r\n' end, '') || coalesce(v_content, '') end);
end $$;

-- ============================================================ 11. payment batches (maker-checker)
-- p_items: [{"party_id":1,"bill_id":5,"amount":1200.00,"narration":"..."}]. bill_id may be omitted (payment on account).
create or replace function fin.pay_batch_create(p_bank bigint, p_title text, p_value_date date, p_items jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b fin.bank_account; v_id bigint; v_n integer; v_found integer; v_bad text;
begin
  select * into b from fin.bank_account where id = p_bank and active;
  if not found or auth.uid() is null or not fin._bank_manage(b.org_id) then raise exception 'You cannot make a payment batch here'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Choose what to pay'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n < 1 then raise exception 'Choose at least one payment'; end if;
  if v_n > 500 then raise exception 'A batch holds at most 500 payments; split it'; end if;
  if p_value_date is null or p_value_date < fin.today() - 30 or p_value_date > fin.today() + 90 then raise exception 'Choose a payment date within the next 90 days'; end if;
  create temp table if not exists _pb_in (party_id bigint, bill_id bigint, amount numeric, narration text) on commit drop;
  delete from pg_temp._pb_in where true;
  insert into pg_temp._pb_in
  select (x ->> 'party_id')::bigint, nullif(x ->> 'bill_id', '')::bigint,
         case when x ->> 'amount' ~ '^\d{1,12}(\.\d{1,2})?$' then (x ->> 'amount')::numeric end, left(nullif(btrim(x ->> 'narration'), ''), 120)
    from jsonb_array_elements(p_items) x;
  if exists (select 1 from pg_temp._pb_in where amount is null or amount <= 0 or party_id is null) then raise exception 'Every payment needs a payee and a positive amount (at most 2 decimals)'; end if;
  select count(*) into v_found from pg_temp._pb_in i join fin.party p on p.id = i.party_id and p.org_id = b.org_id;
  if v_found <> v_n then raise exception 'A payee is not in this organisation'; end if;
  select string_agg(distinct 'bill ' || coalesce(v.number, v.id::text), ', ') into v_bad from pg_temp._pb_in i
    left join fin.voucher v on v.id = i.bill_id and v.org_id = b.org_id
   where i.bill_id is not null and (v.id is null or v.kind <> 'purchase_bill' or v.status <> 'posted' or v.party_id <> i.party_id or i.amount > fin.outstanding(v.id));
  if v_bad is not null then raise exception 'Not payable (not a posted bill of that payee, or more than is outstanding): %', v_bad; end if;
  if exists (select bill_id from pg_temp._pb_in where bill_id is not null group by bill_id having count(*) > 1) then raise exception 'A bill is listed twice'; end if;
  select string_agg(distinct v.number, ', ') into v_bad from pg_temp._pb_in i join fin.pay_item pi on pi.bill_id = i.bill_id and pi.live join fin.voucher v on v.id = i.bill_id;
  if v_bad is not null then raise exception 'Already in another open payment batch: %', v_bad; end if;
  insert into fin.pay_batch (org_id, bank_account_id, title, pay_format, value_date, item_count, total)
  select b.org_id, b.id, left(btrim(p_title), 120), b.pay_format, p_value_date, v_n, (select sum(amount) from pg_temp._pb_in) returning id into v_id;
  insert into fin.pay_item (org_id, batch_id, party_id, bill_id, payee_name, account_number_enc, account_last4, ifsc, bank_name, amount, narration, bank_changed_recently)
  select b.org_id, v_id, i.party_id, i.bill_id, coalesce(pb.holder, p.name), pb.account_number_enc, pb.account_last4, pb.ifsc, pb.bank_name, i.amount,
         coalesce(i.narration, case when i.bill_id is not null then 'Bill ' || (select v.number from fin.voucher v where v.id = i.bill_id) end),
         coalesce(pb.updated_at > now() - interval '14 days', false)
    from pg_temp._pb_in i join fin.party p on p.id = i.party_id left join fin.party_bank pb on pb.org_id = b.org_id and pb.party_id = i.party_id;
  return v_id;
end $$;

-- What is wrong with the batch (read-only): shown before submitting and again before the download.
create or replace function fin.pay_batch_check(p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bt fin.pay_batch;
begin
  select * into bt from fin.pay_batch where id = p_batch;
  if not found or auth.uid() is null or not fin._bank_view(bt.org_id) then raise exception 'Not allowed'; end if;
  return fin._pf_core(p_batch, bt.pay_format, false);
end $$;

create or replace function fin.pay_batch_submit(p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bt fin.pay_batch; j jsonb; v_apr bigint;
begin
  select * into bt from fin.pay_batch where id = p_batch for update;
  if not found or auth.uid() is null or not fin._bank_manage(bt.org_id) then raise exception 'You cannot submit this batch'; end if;
  if bt.status <> 'draft' then raise exception 'This batch is already %', bt.status; end if;
  j := fin._pf_core(p_batch, bt.pay_format, false);
  if jsonb_array_length(j -> 'issues') > 0 then raise exception 'Fix the listed payments first (%)', j -> 'issues' -> 0 ->> 'reason'; end if;
  select coalesce(sum(amount), 0), count(*) into bt.total, bt.item_count from fin.pay_item where batch_id = bt.id and live;
  v_apr := fin.approval_request(bt.org_id, 'bank_file', 'batch:' || bt.id, bt.total,
                                left('Payment file ' || bt.title || ': ' || bt.item_count || ' payments, ' || bt.total, 300),
                                jsonb_build_object('batch', bt.id, 'items', bt.item_count, 'bank_account', bt.bank_account_id));
  update fin.pay_batch set status = case when v_apr is null then 'approved' else 'submitted' end, maker_id = auth.uid(), submitted_at = now(),
         approval_id = v_apr, total = bt.total, item_count = bt.item_count where id = bt.id;
  return jsonb_build_object('status', case when v_apr is null then 'approved' else 'submitted' end, 'approval_id', v_apr);
end $$;

-- Where the batch stands against its approval (moves submitted -> approved / rejected). Safe to call on every page view.
create or replace function fin.pay_batch_sync(p_batch bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare bt fin.pay_batch; a fin.approval;
begin
  select * into bt from fin.pay_batch where id = p_batch for update;
  if not found or auth.uid() is null or not fin._bank_view(bt.org_id) then raise exception 'Not allowed'; end if;
  if bt.status <> 'submitted' then return bt.status; end if;
  select * into a from fin.approval where id = bt.approval_id;
  if a.status = 'rejected' then
    update fin.pay_batch set status = 'rejected', note = left('Turned down: ' || coalesce(a.reason, ''), 300) where id = bt.id;
    update fin.pay_item set live = false where batch_id = bt.id;
    return 'rejected';
  elsif a.status = 'cancelled' then
    update fin.pay_batch set status = 'draft', approval_id = null where id = bt.id;
    return 'draft';
  elsif a.status in ('approved', 'used') then
    update fin.pay_batch set status = 'approved' where id = bt.id;
    return 'approved';
  end if;
  return 'submitted';
end $$;

-- The download. Only an approved batch. The approval is used up here (a checker's go-ahead works once); later downloads of the
-- same approved batch are allowed and each one is logged.
create or replace function fin.pay_batch_file(p_batch bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bt fin.pay_batch; a fin.approval; j jsonb; v_apr bigint;
begin
  select * into bt from fin.pay_batch where id = p_batch for update;
  if not found or auth.uid() is null or not fin._bank_manage(bt.org_id) then raise exception 'You cannot create the payment file'; end if;
  if bt.status = 'submitted' then
    select * into a from fin.approval where id = bt.approval_id;
    if a.status = 'approved' then
      v_apr := fin.approval_request(bt.org_id, 'bank_file', 'batch:' || bt.id, bt.total);   -- uses the approval up; null = go ahead
      if v_apr is not null then raise exception 'The amount changed after approval; submit the batch again'; end if;
      update fin.pay_batch set status = 'approved' where id = bt.id;
      bt.status := 'approved';
    elsif a.status = 'rejected' then
      perform fin.pay_batch_sync(bt.id);
      raise exception 'The checker turned this batch down';
    else
      raise exception 'Waiting for approval by a checker';
    end if;
  end if;
  if bt.status not in ('approved', 'exported') then raise exception 'The payment file is made after approval (this batch is %)', bt.status; end if;
  j := fin._pf_core(bt.id, bt.pay_format, true);
  if jsonb_array_length(j -> 'issues') > 0 then raise exception 'A payment no longer passes the checks: %', j -> 'issues' -> 0 ->> 'reason'; end if;
  update fin.pay_batch set status = 'exported', exported_at = coalesce(exported_at, now()), exported_by = coalesce(exported_by, auth.uid()), export_count = export_count + 1 where id = bt.id;
  perform fin.audit_event(bt.org_id, 'export', 'payment_file', 'pay_batch', bt.id::text, bt.title, jsonb_build_object('rows', j ->> 'rows', 'total', j ->> 'total', 'format', bt.pay_format));
  return j || jsonb_build_object('filename', 'payments-' || bt.id || '-' || bt.pay_format || '.csv');
end $$;

-- After the customer has uploaded the file to their bank: write the payment vouchers (one per payee, matched to its bill) and close the batch.
create or replace function fin.pay_batch_settle(p_batch bigint, p_date date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare bt fin.pay_batch; b fin.bank_account; i record; v_id bigint; v_done integer := 0; v_wait integer := 0; v_date date; v_r text;
begin
  select * into bt from fin.pay_batch where id = p_batch for update;
  if not found or auth.uid() is null or not fin._bank_manage(bt.org_id) then raise exception 'You cannot record these payments'; end if;
  if bt.status <> 'exported' then raise exception 'Download the file first (this batch is %)', bt.status; end if;
  select * into b from fin.bank_account where id = bt.bank_account_id;
  v_date := coalesce(p_date, bt.value_date);
  if v_date > fin.today() + 1 then raise exception 'The payment date cannot be in the future'; end if;
  for i in select * from fin.pay_item where batch_id = bt.id and live order by id loop
    select v.id into v_id from fin.voucher v where v.org_id = bt.org_id and v.source_product = 'bank' and v.source_ref = 'pay_item:' || i.id;
    if v_id is null then
      insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, reference, narration, source_product, source_ref)
      values (bt.org_id, 'payment', v_date, i.party_id, b.account_id, i.amount, left('PB' || bt.id || '-' || i.id, 80),
              left(coalesce(i.narration, bt.title), 500), 'bank', 'pay_item:' || i.id) returning id into v_id;
      if i.bill_id is not null then
        insert into fin.allocation (org_id, voucher_id, against_id, amount) values (bt.org_id, v_id, i.bill_id, i.amount);
      end if;
    end if;
    v_r := fin.post_voucher(v_id);
    -- a payment over the organisation's limit also waits for a voucher approval; press the button again once it is approved
    if v_r like 'pending:%' then v_wait := v_wait + 1;
    else
      update fin.pay_item set voucher_id = v_id, live = false where id = i.id;
      v_done := v_done + 1;
    end if;
  end loop;
  if v_wait = 0 then
    update fin.pay_batch set status = 'settled', settled_at = now(), settled_by = auth.uid() where id = bt.id;
  end if;
  return jsonb_build_object('posted', v_done, 'waiting_for_approval', v_wait, 'settled', v_wait = 0);
end $$;

create or replace function fin.pay_batch_cancel(p_batch bigint, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare bt fin.pay_batch;
begin
  select * into bt from fin.pay_batch where id = p_batch for update;
  if not found or auth.uid() is null or not fin._bank_manage(bt.org_id) then raise exception 'You cannot cancel this batch'; end if;
  if bt.status in ('settled', 'cancelled', 'rejected') then raise exception 'This batch is already %', bt.status; end if;
  update fin.approval set status = 'cancelled', reason = left(coalesce(p_reason, 'Batch cancelled'), 300) where id = bt.approval_id and status in ('pending', 'approved');
  update fin.pay_item set live = false where batch_id = bt.id;
  update fin.pay_batch set status = 'cancelled', note = left(p_reason, 300) where id = bt.id;
end $$;

-- ============================================================ 12. gateway settings (Razorpay, customer's own account)
create or replace function fin._gw_secret(p_org uuid, p_field text) returns text
language sql immutable set search_path = '' as $$ select 'fin-rzp:' || p_org::text || ':' || p_field $$;

create or replace function fin.gateway_get(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s fin.gateway_setting;
begin
  if auth.uid() is null or not (fin._bank_secret_admin(p_org) or fin.has_role(p_org, 'accountant')) then raise exception 'Not allowed'; end if;
  select * into s from fin.gateway_setting where org_id = p_org;
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'mode', s.mode, 'key_id', s.key_id, 'hints', s.hints, 'enabled', s.enabled,
    'receipt_account', s.receipt_account, 'tested_at', s.tested_at, 'tested_ok', s.tested_ok);
end $$;

create or replace function fin.gateway_save(p_org uuid, p_key_id text, p_key_secret text, p_webhook_secret text, p_receipt_account bigint, p_enabled boolean, p_confirm text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s fin.gateway_setting; v_mode text; v_hints jsonb; v_id uuid; k text; v text; v_org text; v_go_live boolean;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can connect the payment gateway'; end if;
  v_mode := case when p_key_id ~ '^rzp_test_' then 'test' when p_key_id ~ '^rzp_live_' then 'live' end;
  if v_mode is null or p_key_id !~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$' then raise exception 'The key id looks like rzp_test_xxxx or rzp_live_xxxx'; end if;
  if p_receipt_account is not null and not exists (select 1 from fin.account where org_id = p_org and id = p_receipt_account and account_type in ('bank', 'cash') and active) then
    raise exception 'Choose an active bank or cash account for link payments';
  end if;
  select * into s from fin.gateway_setting where org_id = p_org;
  select o.name into v_org from core.organisation o where o.id = p_org;
  v_go_live := v_mode = 'live' and (s.org_id is null or s.mode <> 'live');
  if v_go_live and btrim(coalesce(p_confirm, '')) is distinct from v_org then
    raise exception 'To use live keys, type the organisation name exactly to confirm that real fee payments will be collected';
  end if;
  v_hints := coalesce(s.hints, '{}'::jsonb);
  for k, v in select * from (values ('key_secret', p_key_secret), ('webhook_secret', p_webhook_secret)) x(k, v) loop
    v := btrim(coalesce(v, ''));
    continue when v = '';
    if char_length(v) > 200 or v ~ '\s' then raise exception 'A secret looks wrong'; end if;
    select id into v_id from vault.secrets where name = fin._gw_secret(p_org, k);
    if v_id is null then perform vault.create_secret(v, fin._gw_secret(p_org, k), 'Eternity Finance: customer''s Razorpay secret');
    else perform vault.update_secret(v_id, v); end if;
    v_hints := v_hints || jsonb_build_object(k, right(v, 4));
  end loop;
  if s.org_id is null and (v_hints -> 'key_secret') is null then raise exception 'Enter the key secret'; end if;
  insert into fin.gateway_setting (org_id, mode, key_id, hints, receipt_account, enabled, updated_by, updated_at)
  values (p_org, v_mode, p_key_id, v_hints, p_receipt_account, coalesce(p_enabled, true), auth.uid(), now())
  on conflict (org_id) do update set mode = excluded.mode, key_id = excluded.key_id, hints = excluded.hints, receipt_account = excluded.receipt_account,
    enabled = excluded.enabled, tested_at = null, tested_ok = null, updated_by = auth.uid(), updated_at = now();
end $$;

create or replace function fin.gateway_remove(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can disconnect the payment gateway'; end if;
  delete from vault.secrets where name like fin._gw_secret(p_org, '') || '%';
  delete from fin.gateway_setting where org_id = p_org;
end $$;

create or replace function fin.gateway_note_test(p_org uuid, p_ok boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Not allowed'; end if;
  update fin.gateway_setting set tested_at = now(), tested_ok = coalesce(p_ok, false) where org_id = p_org;
end $$;

-- Service role only (the Worker): the secrets, decrypted for one call.
create or replace function fin.gateway_svc_creds(p_org uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s fin.gateway_setting; v_sec jsonb;
begin
  select * into s from fin.gateway_setting where org_id = p_org;
  if not found then return null; end if;
  select coalesce(jsonb_object_agg(substr(ds.name, length(fin._gw_secret(p_org, '')) + 1), ds.decrypted_secret), '{}'::jsonb) into v_sec
    from vault.decrypted_secrets ds where ds.name like fin._gw_secret(p_org, '') || '%';
  return jsonb_build_object('mode', s.mode, 'key_id', s.key_id, 'enabled', s.enabled, 'secrets', v_sec);
end $$;

-- ============================================================ 13. payment links
-- Step 1: a row with a unique reference (the same reference is what Razorpay de-duplicates on). Step 2: the Worker calls Razorpay
-- and records the answer. Nothing here moves money.
create or replace function fin.pay_link_draft(p_org uuid, p_party bigint, p_voucher bigint, p_name text, p_email text, p_phone text,
                                              p_amount numeric, p_desc text, p_expires timestamptz default null,
                                              p_source_product text default null, p_source_ref text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s fin.gateway_setting; v_id bigint; v_ref text; v_due numeric; l fin.pay_link;
begin
  if auth.uid() is null or not fin._link_create(p_org) then raise exception 'You cannot make payment links'; end if;
  select * into s from fin.gateway_setting where org_id = p_org;
  if not found or not s.enabled then raise exception 'Connect your Razorpay account in settings first'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 10000000 or round(p_amount, 2) <> p_amount then raise exception 'Enter an amount from 1 to 1,00,00,000 (at most 2 decimals)'; end if;
  if p_party is not null and not exists (select 1 from fin.party where org_id = p_org and id = p_party) then raise exception 'Unknown party'; end if;
  if p_voucher is not null then
    select fin.outstanding(v.id) into v_due from fin.voucher v where v.org_id = p_org and v.id = p_voucher and v.kind = 'sales_invoice' and v.status = 'posted';
    if v_due is null then raise exception 'Choose a posted sales invoice'; end if;
    if p_amount > v_due then raise exception 'The invoice has only % outstanding', v_due; end if;
  end if;
  if p_expires is not null and (p_expires < now() + interval '15 minutes' or p_expires > now() + interval '180 days') then raise exception 'Expiry must be between 15 minutes and 180 days from now'; end if;
  if p_source_ref is not null then
    select * into l from fin.pay_link where org_id = p_org and source_product is not distinct from p_source_product and source_ref = p_source_ref;
    if found then return jsonb_build_object('id', l.id, 'reference_id', l.reference_id, 'existing', true, 'status', l.status, 'short_url', l.short_url); end if;
  end if;
  v_ref := 'FL' || replace(gen_random_uuid()::text, '-', '');
  v_ref := left(v_ref, 24);
  insert into fin.pay_link (org_id, party_id, voucher_id, payer_name, payer_email, payer_phone, amount, description, reference_id, expires_at, source_product, source_ref)
  values (p_org, p_party, p_voucher, left(btrim(p_name), 120), nullif(btrim(p_email), ''), nullif(btrim(p_phone), ''), p_amount, left(btrim(p_desc), 200), v_ref, p_expires, p_source_product, p_source_ref)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'reference_id', v_ref, 'existing', false);
end $$;

create or replace function fin.pay_link_set(p_id bigint, p_rzp_id text, p_short_url text, p_status text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l fin.pay_link;
begin
  select * into l from fin.pay_link where id = p_id for update;
  if not found or auth.uid() is null or not fin._link_create(l.org_id) then raise exception 'Not allowed'; end if;
  if l.status <> 'draft' then raise exception 'This link was already recorded'; end if;
  if p_status = 'failed' then
    update fin.pay_link set status = 'failed', error = left(p_error, 300) where id = l.id;
  else
    if p_rzp_id is null or p_rzp_id !~ '^plink_[A-Za-z0-9]{6,40}$' or p_short_url is null or p_short_url !~ '^https://' then raise exception 'The gateway answer is not a payment link'; end if;
    update fin.pay_link set status = 'created', rzp_id = p_rzp_id, short_url = left(p_short_url, 300) where id = l.id;
  end if;
end $$;

-- Common update from a webhook or a status check. Statuses are only ever moved forward by what the gateway says.
create or replace function fin._pay_link_apply(p_link fin.pay_link, p_status text, p_paid_paise bigint, p_payment_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_paid numeric := coalesce(p_paid_paise, 0) / 100.0;
begin
  if p_status not in ('created', 'partially_paid', 'paid', 'expired', 'cancelled') then return; end if;
  if p_link.status = 'paid' and p_status <> 'paid' then return; end if;
  if v_paid > p_link.amount then v_paid := p_link.amount; end if;
  update fin.pay_link set status = p_status, paid_amount = greatest(paid_amount, round(v_paid, 2)),
         paid_at = case when p_status in ('paid', 'partially_paid') then coalesce(paid_at, now()) else paid_at end,
         payment_id = coalesce(left(p_payment_id, 60), payment_id)
   where id = p_link.id;
end $$;

-- A person checks one link against the gateway (the Worker passes what Razorpay answered).
create or replace function fin.pay_link_sync(p_id bigint, p_status text, p_paid_paise bigint, p_payment_id text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l fin.pay_link;
begin
  select * into l from fin.pay_link where id = p_id for update;
  if not found or auth.uid() is null or not fin._link_create(l.org_id) then raise exception 'Not allowed'; end if;
  perform fin._pay_link_apply(l, p_status, p_paid_paise, p_payment_id);
end $$;

create or replace function fin.pay_link_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare l fin.pay_link;
begin
  select * into l from fin.pay_link where id = p_id for update;
  if not found or auth.uid() is null or not fin._link_create(l.org_id) then raise exception 'Not allowed'; end if;
  if l.status not in ('draft', 'created', 'failed') then raise exception 'This link is already %', l.status; end if;
  update fin.pay_link set status = 'cancelled' where id = l.id;
end $$;

-- Service role only: a signed webhook. Safe to repeat (the event id is unique per organisation).
create or replace function fin.gateway_svc_event(p_org uuid, p_event_id text, p_event text, p_rzp_id text, p_status text, p_paid_paise bigint, p_payment_id text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare l fin.pay_link; v_new boolean;
begin
  insert into fin.gateway_event (org_id, event_id, event, rzp_id, detail)
  values (p_org, left(p_event_id, 100), left(p_event, 60), left(p_rzp_id, 60), jsonb_build_object('status', p_status, 'paid_paise', p_paid_paise, 'payment_id', p_payment_id))
  on conflict (org_id, event_id) do nothing;
  get diagnostics v_new = row_count;
  if not v_new then return false; end if;
  select * into l from fin.pay_link where org_id = p_org and rzp_id = p_rzp_id for update;
  if found then perform fin._pay_link_apply(l, p_status, p_paid_paise, p_payment_id); end if;
  return true;
end $$;

-- A paid link becomes a DRAFT receipt (matched to the invoice when there is one); an accountant posts it. Idempotent per payment.
create or replace function fin.pay_link_receipt(p_id bigint, p_account bigint default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare l fin.pay_link; s fin.gateway_setting; v_acct bigint; v_id bigint; v_due numeric;
begin
  select * into l from fin.pay_link where id = p_id for update;
  if not found or auth.uid() is null or not fin._bank_manage(l.org_id) then raise exception 'You cannot make receipts'; end if;
  if l.status not in ('paid', 'partially_paid') or l.paid_amount <= 0 then raise exception 'No payment has come in on this link'; end if;
  if l.receipt_voucher_id is not null then return l.receipt_voucher_id; end if;
  if l.party_id is null then raise exception 'Choose the customer first: a receipt needs one'; end if;
  select * into s from fin.gateway_setting where org_id = l.org_id;
  v_acct := coalesce(p_account, s.receipt_account);
  if v_acct is null or not exists (select 1 from fin.account where org_id = l.org_id and id = v_acct and account_type in ('bank', 'cash') and active) then
    raise exception 'Choose the bank account these payments settle into';
  end if;
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, reference, narration, source_product, source_ref)
  values (l.org_id, 'receipt', (coalesce(l.paid_at, now()) at time zone 'Asia/Kolkata')::date, l.party_id, v_acct, l.paid_amount, left(coalesce(l.payment_id, l.reference_id), 80),
          left('Online payment link ' || l.reference_id || ' - ' || l.description, 500), 'razorpay', coalesce(l.payment_id, l.reference_id))
  returning id into v_id;
  if l.voucher_id is not null then
    select fin.outstanding(l.voucher_id) into v_due;
    if coalesce(v_due, 0) > 0 then
      insert into fin.allocation (org_id, voucher_id, against_id, amount) values (l.org_id, v_id, l.voucher_id, least(v_due, l.paid_amount));
    end if;
  end if;
  update fin.pay_link set receipt_voucher_id = v_id where id = l.id;
  return v_id;
end $$;

-- ============================================================ 14. row security and grants
alter table fin.bank_account     enable row level security;
alter table fin.bank_import      enable row level security;
alter table fin.bank_statement_line enable row level security;
alter table fin.bank_match       enable row level security;
alter table fin.bank_rule        enable row level security;
alter table fin.party_bank       enable row level security;
alter table fin.pay_batch        enable row level security;
alter table fin.pay_item         enable row level security;
alter table fin.gateway_setting  enable row level security;
alter table fin.pay_link         enable row level security;
alter table fin.gateway_event    enable row level security;

do $$
declare t text;
begin
  foreach t in array array['bank_account', 'bank_import', 'bank_statement_line', 'bank_match', 'bank_rule', 'pay_batch', 'pay_item'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (fin._bank_view(org_id))', t);
  end loop;
  -- vendor bank details: accountants only (the encrypted number is hidden by column grants as well)
  drop policy if exists party_bank_read on fin.party_bank;
  create policy party_bank_read on fin.party_bank for select to authenticated using (fin._bank_manage(org_id));
  drop policy if exists pay_link_read on fin.pay_link;
  create policy pay_link_read on fin.pay_link for select to authenticated using (fin._link_view(org_id));
  -- settings: no direct reads at all (fin.gateway_get answers); events: finance admins
  drop policy if exists gateway_event_read on fin.gateway_event;
  create policy gateway_event_read on fin.gateway_event for select to authenticated using (fin._bank_secret_admin(org_id));
  -- bank accounts and rules are edited directly by accountants (row security checks the organisation both ways)
  drop policy if exists bank_account_write on fin.bank_account;
  create policy bank_account_write on fin.bank_account for all to authenticated using (fin._bank_manage(org_id)) with check (fin._bank_manage(org_id));
  drop policy if exists bank_rule_write on fin.bank_rule;
  create policy bank_rule_write on fin.bank_rule for all to authenticated using (fin._bank_manage(org_id)) with check (fin._bank_manage(org_id));
end $$;

revoke all on fin.bank_account, fin.bank_import, fin.bank_statement_line, fin.bank_match, fin.bank_rule, fin.party_bank, fin.pay_batch, fin.pay_item,
  fin.gateway_setting, fin.pay_link, fin.gateway_event from public, anon, authenticated;
grant select on fin.bank_import, fin.bank_statement_line, fin.bank_match, fin.pay_batch, fin.pay_item, fin.pay_link, fin.gateway_event to authenticated;
grant select, insert, update, delete on fin.bank_account, fin.bank_rule to authenticated;
grant select (org_id, party_id, holder, account_last4, ifsc, bank_name, updated_at) on fin.party_bank to authenticated;
grant all on fin.bank_account, fin.bank_import, fin.bank_statement_line, fin.bank_match, fin.bank_rule, fin.party_bank, fin.pay_batch, fin.pay_item,
  fin.gateway_setting, fin.pay_link, fin.gateway_event to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

-- helpers: the policies call these as the signed-in person
grant execute on function fin._bank_manage(uuid), fin._bank_view(uuid), fin._bank_secret_admin(uuid) to authenticated, service_role;
revoke execute on function fin._link_create(uuid), fin._link_view(uuid), fin._bank_date(text), fin._bank_book(uuid, bigint), fin._bank_norm(text), fin._bank_key(uuid),
  fin._bank_rule_hits(bigint), fin._bank_line_voucher(bigint, bigint, bigint, text), fin._pf_name(text, integer), fin._pf_csv(text), fin._pf_mode(numeric, text, text),
  fin._pf_issue(text, text, text, numeric), fin._pf_own(text), fin._pf_head(text), fin._pf_line(text, text, text, text, text, text, numeric, text, text, date),
  fin._pf_core(bigint, text, boolean), fin._gw_secret(uuid, text), fin._pay_link_apply(fin.pay_link, text, bigint, text) from public, anon, authenticated;
grant execute on function fin._link_view(uuid) to authenticated, service_role;   -- used by the pay_link row policy

revoke execute on function fin.bank_import_rows(bigint, bigint, text, jsonb), fin.bank_auto_match(bigint, integer), fin.bank_match_manual(bigint, bigint[], bigint[]),
  fin.bank_unmatch(bigint, uuid), fin.bank_ignore(bigint, boolean, text), fin.bank_open_book(bigint, date, date, integer), fin.bank_suggest(bigint, integer),
  fin.bank_rule_preview(bigint, integer), fin.bank_create_voucher(bigint, bigint, bigint, text), fin.bank_apply_rules(bigint, boolean, integer), fin.bank_brs(bigint, date),
  fin.party_bank_save(bigint, text, text, text, text), fin.party_bank_remove(bigint), fin.pay_batch_create(bigint, text, date, jsonb), fin.pay_batch_check(bigint),
  fin.pay_batch_submit(bigint), fin.pay_batch_sync(bigint), fin.pay_batch_file(bigint), fin.pay_batch_settle(bigint, date), fin.pay_batch_cancel(bigint, text),
  fin.gateway_get(uuid), fin.gateway_save(uuid, text, text, text, bigint, boolean, text), fin.gateway_remove(uuid), fin.gateway_note_test(uuid, boolean),
  fin.gateway_svc_creds(uuid), fin.gateway_svc_event(uuid, text, text, text, text, bigint, text),
  fin.pay_link_draft(uuid, bigint, bigint, text, text, text, numeric, text, timestamptz, text, text), fin.pay_link_set(bigint, text, text, text, text),
  fin.pay_link_sync(bigint, text, bigint, text), fin.pay_link_cancel(bigint), fin.pay_link_receipt(bigint, bigint) from public, anon, authenticated;
grant execute on function fin.bank_import_rows(bigint, bigint, text, jsonb), fin.bank_auto_match(bigint, integer), fin.bank_match_manual(bigint, bigint[], bigint[]),
  fin.bank_unmatch(bigint, uuid), fin.bank_ignore(bigint, boolean, text), fin.bank_open_book(bigint, date, date, integer), fin.bank_suggest(bigint, integer),
  fin.bank_rule_preview(bigint, integer), fin.bank_create_voucher(bigint, bigint, bigint, text), fin.bank_apply_rules(bigint, boolean, integer), fin.bank_brs(bigint, date),
  fin.party_bank_save(bigint, text, text, text, text), fin.party_bank_remove(bigint), fin.pay_batch_create(bigint, text, date, jsonb), fin.pay_batch_check(bigint),
  fin.pay_batch_submit(bigint), fin.pay_batch_sync(bigint), fin.pay_batch_file(bigint), fin.pay_batch_settle(bigint, date), fin.pay_batch_cancel(bigint, text),
  fin.gateway_get(uuid), fin.gateway_save(uuid, text, text, text, bigint, boolean, text), fin.gateway_remove(uuid), fin.gateway_note_test(uuid, boolean),
  fin.pay_link_draft(uuid, bigint, bigint, text, text, text, numeric, text, timestamptz, text, text), fin.pay_link_set(bigint, text, text, text, text),
  fin.pay_link_sync(bigint, text, bigint, text), fin.pay_link_cancel(bigint), fin.pay_link_receipt(bigint, bigint) to authenticated;
grant execute on function fin.gateway_svc_creds(uuid), fin.gateway_svc_event(uuid, text, text, text, text, bigint, text) to service_role;

notify pgrst, 'reload schema';
commit;
