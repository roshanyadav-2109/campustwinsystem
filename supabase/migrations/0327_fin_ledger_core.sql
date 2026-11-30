-- Eternity Finance, ledger core (package B): contra, debit note and credit note
-- vouchers, cost centres, funds, opening balances, period locks and year close.
--
-- Rules kept from 0055:
--   * ledger entries are written only by post / cancel / close functions;
--   * a posted voucher is never edited, cancelling writes reversing entries;
--   * every voucher balances; money is numeric(15,2).
-- New:
--   * kinds: contra (bank/cash transfer), credit_note (to a customer, reduces
--     what they owe), debit_note (to a vendor, reduces what we owe); internal
--     kinds opening and closing are written only by post_opening / close_year;
--   * cost centres (tree) and funds on lines and ledger entries;
--   * opening balances per financial year (posted as one 'opening' voucher);
--   * fin.period: months can be locked; closed years lock all their months;
--   * fin.close_year moves each year's surplus into the surplus account of
--     its fund, fin.reopen_year undoes it (latest year first).
-- Idempotent. post_voucher and cancel_voucher keep their signatures.

begin;

-- ------------------------------------------------------------ masters
create table if not exists fin.cost_centre (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  code       text not null check (code ~ '^[0-9A-Za-z][0-9A-Za-z._-]{0,19}$'),
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  category   text check (category is null or char_length(category) <= 60),   -- Department, Campus, Project ...
  parent_id  bigint,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id),
  foreign key (org_id, parent_id) references fin.cost_centre (org_id, id),
  check (parent_id is null or parent_id <> id)
);

create table if not exists fin.fund (
  id                 bigint generated always as identity primary key,
  org_id             uuid not null references core.organisation(id) on delete cascade,
  code               text not null check (code ~ '^[0-9A-Za-z][0-9A-Za-z._-]{0,19}$'),
  name               text not null check (char_length(btrim(name)) between 1 and 120),
  kind               text not null default 'general' check (kind in ('general', 'restricted', 'fcra', 'endowment')),
  bank_account_id    bigint,          -- the fund's own bank account, if it has one
  surplus_account_id bigint,          -- equity account that receives the fund's yearly surplus
  note               text check (note is null or char_length(note) <= 500),
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  unique (org_id, code),
  unique (org_id, id)
);

alter table fin.account
  add column if not exists bank_account_no text check (bank_account_no is null or char_length(bank_account_no) <= 40),
  add column if not exists ifsc text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  add column if not exists tally_group text check (tally_group is null or char_length(tally_group) <= 80),
  add column if not exists cost_centre_required boolean not null default false,
  add column if not exists fund_id bigint;
alter table fin.settings add column if not exists surplus_account bigint;

do $$ begin
  alter table fin.fund add constraint fund_bank_fk foreign key (org_id, bank_account_id) references fin.account (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.fund add constraint fund_surplus_fk foreign key (org_id, surplus_account_id) references fin.account (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.account add constraint account_fund_fk foreign key (org_id, fund_id) references fin.fund (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;

-- ------------------------------------------------------------ voucher columns
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'fin.voucher'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%sales_invoice%' loop
    execute format('alter table fin.voucher drop constraint %I', c.conname);
  end loop;
end $$;
alter table fin.voucher drop constraint if exists voucher_kind_check;
alter table fin.voucher add constraint voucher_kind_check check (kind in
  ('journal', 'sales_invoice', 'purchase_bill', 'receipt', 'payment', 'contra', 'credit_note', 'debit_note', 'opening', 'closing'));

alter table fin.voucher
  add column if not exists to_account_id bigint,        -- contra: the account money moves to (cash_account_id is the one it leaves)
  add column if not exists original_id bigint,          -- credit/debit note: the invoice or bill it corrects
  add column if not exists fund_id bigint,
  add column if not exists cost_centre_id bigint,
  add column if not exists source_product text check (source_product is null or char_length(source_product) <= 40),
  add column if not exists source_ref text check (source_ref is null or char_length(source_ref) <= 120);
create unique index if not exists voucher_source on fin.voucher (org_id, source_product, source_ref) where source_ref is not null;
do $$ begin
  alter table fin.voucher add constraint voucher_to_fk foreign key (org_id, to_account_id) references fin.account (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.voucher add constraint voucher_orig_fk foreign key (org_id, original_id) references fin.voucher (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.voucher add constraint voucher_fund_fk foreign key (org_id, fund_id) references fin.fund (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.voucher add constraint voucher_cc_fk foreign key (org_id, cost_centre_id) references fin.cost_centre (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;

alter table fin.voucher_item add column if not exists cost_centre_id bigint;
alter table fin.journal_line add column if not exists cost_centre_id bigint, add column if not exists fund_id bigint;
alter table fin.gl_entry add column if not exists cost_centre_id bigint, add column if not exists fund_id bigint,
  add column if not exists is_closing boolean not null default false;
do $$ begin
  alter table fin.voucher_item add constraint item_cc_fk foreign key (org_id, cost_centre_id) references fin.cost_centre (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.journal_line add constraint jl_cc_fk foreign key (org_id, cost_centre_id) references fin.cost_centre (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.journal_line add constraint jl_fund_fk foreign key (org_id, fund_id) references fin.fund (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.gl_entry add constraint gl_cc_fk foreign key (org_id, cost_centre_id) references fin.cost_centre (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table fin.gl_entry add constraint gl_fund_fk foreign key (org_id, fund_id) references fin.fund (org_id, id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
create index if not exists gl_cc on fin.gl_entry (org_id, cost_centre_id) where cost_centre_id is not null;
create index if not exists gl_fund on fin.gl_entry (org_id, fund_id) where fund_id is not null;
create index if not exists gl_org_date on fin.gl_entry (org_id, date);

-- ------------------------------------------------------------ opening balances, periods, year close
create table if not exists fin.opening_balance (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  fy         text not null check (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  account_id bigint not null,
  party_id   bigint,                  -- bill-wise opening for receivable / payable accounts
  debit      numeric(15,2) not null default 0 check (debit >= 0),
  credit     numeric(15,2) not null default 0 check (credit >= 0),
  memo       text check (memo is null or char_length(memo) <= 200),
  created_at timestamptz not null default now(),
  foreign key (org_id, account_id) references fin.account (org_id, id) deferrable initially deferred,
  foreign key (org_id, party_id) references fin.party (org_id, id) deferrable initially deferred,
  check ((debit > 0) <> (credit > 0))
);
create index if not exists opening_balance_fy on fin.opening_balance (org_id, fy);

create table if not exists fin.period (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  month      date not null check (month = date_trunc('month', month)::date),
  status     text not null default 'open' check (status in ('open', 'locked', 'closed')),
  reason     text check (reason is null or char_length(reason) <= 300),
  changed_by uuid,
  changed_at timestamptz not null default now(),
  primary key (org_id, month)
);

create table if not exists fin.year_close (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  fy              text not null check (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  voucher_id      bigint,
  surplus         numeric(15,2) not null default 0,   -- income less expense of the year (negative = deficit)
  override_reason text,
  closed_by       uuid,
  closed_at       timestamptz not null default now(),
  reopened_by     uuid,
  reopened_at     timestamptz,
  reopen_reason   text
);
create unique index if not exists year_close_active on fin.year_close (org_id, fy) where reopened_at is null;

-- ------------------------------------------------------------ helpers
create or replace function fin.fy_start(p_fy text) returns date language sql immutable as $$
  select make_date(substr(p_fy, 1, 4)::int, 4, 1)
$$;

-- Refuses a date that is in a locked month, a closed year, or on or before the books lock date.
create or replace function fin._period_check(p_org uuid, p_date date) returns void
language plpgsql stable security definer set search_path = '' as $$
declare lk date; st text;
begin
  select books_locked_until into lk from fin.settings where org_id = p_org;
  if lk is not null and p_date <= lk then
    raise exception 'The books are locked up to %', to_char(lk, 'DD Mon YYYY');
  end if;
  select status into st from fin.period where org_id = p_org and month = date_trunc('month', p_date)::date;
  if st is not null and st <> 'open' then
    raise exception 'The period % is %', to_char(p_date, 'Mon YYYY'), st;
  end if;
end $$;

-- A draft cannot be created or moved into a locked period either.
create or replace function fin._period_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('fin.internal', true) = '1' then return new; end if;
  perform fin._period_check(new.org_id, new.date);
  if tg_op = 'UPDATE' then perform fin._period_check(old.org_id, old.date); end if;
  return new;
end $$;
drop trigger if exists voucher_period_guard on fin.voucher;
create trigger voucher_period_guard before insert or update on fin.voucher
  for each row execute function fin._period_guard();

-- Opening balance rows can be edited only until they are posted.
create or replace function fin._opening_frozen() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_fy text;
begin
  if current_setting('fin.internal', true) = '1' then return case when tg_op = 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  v_org := case when tg_op = 'DELETE' then old.org_id else new.org_id end;
  v_fy  := case when tg_op = 'DELETE' then old.fy else new.fy end;
  if exists (select 1 from fin.voucher where org_id = v_org and kind = 'opening' and status = 'posted' and fin.fy(date) = v_fy) then
    raise exception 'Opening balances for % are posted; cancel that voucher to change them', v_fy;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists opening_balance_frozen on fin.opening_balance;
create trigger opening_balance_frozen before insert or update or delete on fin.opening_balance
  for each row execute function fin._opening_frozen();

-- ------------------------------------------------------------ post
create or replace function fin.post_voucher(p_voucher bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v fin.voucher;
  s fin.settings;
  pty fin.party;
  r record;
  v_sub numeric(15,2) := 0; v_tax numeric(15,2) := 0; v_total numeric(15,2);
  v_inter boolean := false;
  v_half numeric(15,2);
  v_dr numeric(15,2); v_cr numeric(15,2);
  v_alloc numeric(15,2);
  v_prefix text; v_n integer; v_number text;
  v_sales boolean; v_pdr boolean; v_note boolean;
  v_fund bigint;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot post in these books'; end if;
  if v.status <> 'draft' then raise exception 'This voucher is already %', v.status; end if;
  if v.kind in ('opening', 'closing') then raise exception 'Use the opening balance and year close screens'; end if;
  select * into s from fin.settings where org_id = v.org_id;
  if not found then raise exception 'Set up the books first'; end if;
  perform fin._period_check(v.org_id, v.date);
  perform set_config('fin.internal', '1', true);

  if v.kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then
    v_sales := v.kind in ('sales_invoice', 'credit_note');   -- customer side (output tax, receivable)
    v_pdr   := v.kind in ('sales_invoice', 'debit_note');    -- the party is debited
    v_note  := v.kind in ('credit_note', 'debit_note');
    if v.party_id is null then raise exception 'Choose the %', case when v_sales then 'customer' else 'vendor' end; end if;
    select * into pty from fin.party where id = v.party_id;
    v_inter := s.state_code is not null and pty.state_code is not null and s.state_code <> pty.state_code;
    if not exists (select 1 from fin.voucher_item where voucher_id = v.id) then raise exception 'Add at least one line'; end if;
    for r in select * from fin.voucher_item where voucher_id = v.id order by line_no loop
      if not fin.postable(v.org_id, r.account_id) then raise exception 'Line %: choose an account that can be posted to', r.line_no; end if;
      v_sub := v_sub + r.amount;
      v_tax := v_tax + round(r.amount * r.tax_rate / 100, 2);
    end loop;
    v_total := v_sub + v_tax;
    if v_total <= 0 then raise exception 'The total must be more than zero'; end if;
    if (case when v_sales then s.receivable_account else s.payable_account end) is null then
      raise exception 'Choose the default receivable and payable accounts in settings';
    end if;

    if v_note then
      if v.original_id is not null and not exists (
           select 1 from fin.voucher o where o.id = v.original_id and o.status = 'posted' and o.party_id = v.party_id
              and o.kind = (case when v.kind = 'credit_note' then 'sales_invoice' else 'purchase_bill' end)) then
        raise exception 'The % must be a posted % of the same party', case when v.kind = 'credit_note' then 'invoice' else 'bill' end, case when v.kind = 'credit_note' then 'invoice' else 'bill' end;
      end if;
      perform 1 from fin.voucher where id in (select against_id from fin.allocation where voucher_id = v.id) or id = v.original_id order by id for update;
      for r in select a.amount, t.kind, t.party_id, t.status, fin.outstanding(t.id) due
               from fin.allocation a join fin.voucher t on t.id = a.against_id where a.voucher_id = v.id loop
        if r.status <> 'posted' or r.party_id <> v.party_id
           or r.kind <> (case when v.kind = 'credit_note' then 'sales_invoice' else 'purchase_bill' end) then
          raise exception 'A matched document is not an open % of this party', case when v.kind = 'credit_note' then 'invoice' else 'bill' end;
        end if;
        if r.amount > r.due then raise exception 'Matched % is more than the % still due', r.amount, r.due; end if;
      end loop;
      select coalesce(sum(amount), 0) into v_alloc from fin.allocation where voucher_id = v.id;
      if v_alloc > v_total then raise exception 'Matched amounts add up to more than the note total %', v_total; end if;
      if v_alloc = 0 and v.original_id is not null then
        v_alloc := least(v_total, coalesce(fin.outstanding(v.original_id), 0));
        if v_alloc > 0 then
          insert into fin.allocation (org_id, voucher_id, against_id, amount) values (v.org_id, v.id, v.original_id, v_alloc);
        end if;
      end if;
    end if;

    -- party side
    insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, narration, fund_id)
    values (v.org_id, v.id, v.date, case when v_sales then s.receivable_account else s.payable_account end, v.party_id,
            case when v_pdr then v_total else 0 end, case when v_pdr then 0 else v_total end, v.narration, v.fund_id);
    -- income or expense per account and cost centre
    for r in select account_id, cost_centre_id, sum(amount) amt from fin.voucher_item where voucher_id = v.id group by account_id, cost_centre_id loop
      if r.amt > 0 then
        insert into fin.gl_entry (org_id, voucher_id, date, account_id, debit, credit, narration, cost_centre_id, fund_id)
        values (v.org_id, v.id, v.date, r.account_id,
                case when v_pdr then 0 else r.amt end, case when v_pdr then r.amt else 0 end, v.narration, r.cost_centre_id,
                coalesce(v.fund_id, (select fund_id from fin.account where id = r.account_id)));
      end if;
    end loop;
    -- tax
    if v_tax > 0 then
      if v_inter then
        if (case when v_sales then s.output_igst else s.input_igst end) is null then raise exception 'Choose the IGST accounts in settings'; end if;
        insert into fin.gl_entry (org_id, voucher_id, date, account_id, debit, credit, narration)
        values (v.org_id, v.id, v.date, case when v_sales then s.output_igst else s.input_igst end,
                case when v_pdr then 0 else v_tax end, case when v_pdr then v_tax else 0 end, 'IGST');
      else
        if (case when v_sales then s.output_cgst else s.input_cgst end) is null then raise exception 'Choose the CGST and SGST accounts in settings'; end if;
        v_half := round(v_tax / 2, 2);
        insert into fin.gl_entry (org_id, voucher_id, date, account_id, debit, credit, narration) values
          (v.org_id, v.id, v.date, case when v_sales then s.output_cgst else s.input_cgst end,
           case when v_pdr then 0 else v_half end, case when v_pdr then v_half else 0 end, 'CGST'),
          (v.org_id, v.id, v.date, case when v_sales then s.output_sgst else s.input_sgst end,
           case when v_pdr then 0 else v_tax - v_half end, case when v_pdr then v_tax - v_half else 0 end, 'SGST');
      end if;
    end if;

  elsif v.kind in ('receipt', 'payment') then
    if v.party_id is null then raise exception 'Choose who the money is %', case when v.kind = 'receipt' then 'from' else 'for' end; end if;
    if v.amount is null then raise exception 'Enter the amount'; end if;
    if v.cash_account_id is null or not exists (select 1 from fin.account a where a.id = v.cash_account_id and a.account_type in ('bank', 'cash') and a.active) then
      raise exception 'Choose the bank or cash account';
    end if;
    v_total := v.amount;
    perform 1 from fin.voucher where id in (select against_id from fin.allocation where voucher_id = v.id) order by id for update;
    for r in select a.amount, a.against_id, t.kind, t.party_id, t.status, fin.outstanding(t.id) due
             from fin.allocation a join fin.voucher t on t.id = a.against_id where a.voucher_id = v.id loop
      if r.status <> 'posted' or r.party_id <> v.party_id
         or r.kind <> (case when v.kind = 'receipt' then 'sales_invoice' else 'purchase_bill' end) then
        raise exception 'A matched document is not an open % of this party', case when v.kind = 'receipt' then 'invoice' else 'bill' end;
      end if;
      if r.amount > r.due then raise exception 'Matched % is more than the % still due', r.amount, r.due; end if;
    end loop;
    select coalesce(sum(amount), 0) into v_alloc from fin.allocation where voucher_id = v.id;
    if v_alloc > v.amount then raise exception 'Matched amounts add up to more than the % received', v.amount; end if;
    if (case when v.kind = 'receipt' then s.receivable_account else s.payable_account end) is null then
      raise exception 'Choose the default receivable and payable accounts in settings';
    end if;
    v_fund := coalesce(v.fund_id, (select fund_id from fin.account where id = v.cash_account_id));
    insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, narration, cost_centre_id, fund_id) values
      (v.org_id, v.id, v.date, v.cash_account_id, null,
       case when v.kind = 'receipt' then v.amount else 0 end, case when v.kind = 'receipt' then 0 else v.amount end, v.narration, v.cost_centre_id, v_fund),
      (v.org_id, v.id, v.date, case when v.kind = 'receipt' then s.receivable_account else s.payable_account end, v.party_id,
       case when v.kind = 'receipt' then 0 else v.amount end, case when v.kind = 'receipt' then v.amount else 0 end, v.narration, v.cost_centre_id, v_fund);

  elsif v.kind = 'contra' then
    if v.amount is null then raise exception 'Enter the amount'; end if;
    if v.cash_account_id is null or v.to_account_id is null or v.cash_account_id = v.to_account_id then
      raise exception 'Choose two different bank or cash accounts';
    end if;
    if (select count(*) from fin.account a where a.id in (v.cash_account_id, v.to_account_id) and a.org_id = v.org_id
          and a.account_type in ('bank', 'cash') and a.active and not a.is_group) <> 2 then
      raise exception 'A contra moves money between bank and cash accounts only';
    end if;
    v_total := v.amount;
    insert into fin.gl_entry (org_id, voucher_id, date, account_id, debit, credit, narration, cost_centre_id, fund_id) values
      (v.org_id, v.id, v.date, v.to_account_id, v.amount, 0, v.narration, v.cost_centre_id,
       coalesce(v.fund_id, (select fund_id from fin.account where id = v.to_account_id))),
      (v.org_id, v.id, v.date, v.cash_account_id, 0, v.amount, v.narration, v.cost_centre_id,
       coalesce(v.fund_id, (select fund_id from fin.account where id = v.cash_account_id)));

  else -- journal
    select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into v_dr, v_cr from fin.journal_line where voucher_id = v.id;
    if v_dr = 0 then raise exception 'Add the debit and credit lines'; end if;
    if v_dr <> v_cr then raise exception 'Debits (%) and credits (%) must be equal', v_dr, v_cr; end if;
    for r in select * from fin.journal_line where voucher_id = v.id order by line_no loop
      if not fin.postable(v.org_id, r.account_id) then raise exception 'Line %: choose an account that can be posted to', r.line_no; end if;
      insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, narration, cost_centre_id, fund_id)
      values (v.org_id, v.id, v.date, r.account_id, r.party_id, r.debit, r.credit, coalesce(r.memo, v.narration),
              coalesce(r.cost_centre_id, v.cost_centre_id), coalesce(r.fund_id, v.fund_id, (select fund_id from fin.account where id = r.account_id)));
    end loop;
    v_total := v_dr;
  end if;

  -- every voucher must balance
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into v_dr, v_cr from fin.gl_entry where voucher_id = v.id;
  if v_dr <> v_cr or v_dr = 0 then raise exception 'Internal check failed: entries do not balance (% / %)', v_dr, v_cr; end if;
  -- accounts that need a cost centre
  if exists (select 1 from fin.gl_entry g join fin.account a on a.id = g.account_id
             where g.voucher_id = v.id and a.cost_centre_required and g.cost_centre_id is null) then
    raise exception 'Choose a cost centre for every line on accounts that need one';
  end if;

  v_prefix := case v.kind when 'sales_invoice' then 'INV' when 'purchase_bill' then 'BILL' when 'receipt' then 'RCT'
                          when 'payment' then 'PAY' when 'contra' then 'CNT' when 'credit_note' then 'CN'
                          when 'debit_note' then 'DN' else 'JV' end;
  insert into fin.series as sr (org_id, prefix, fy, current) values (v.org_id, v_prefix, fin.fy(v.date), 1)
  on conflict (org_id, prefix, fy) do update set current = sr.current + 1
  returning current into v_n;
  v_number := v_prefix || '/' || fin.fy(v.date) || '/' || lpad(v_n::text, 4, '0');

  update fin.voucher set status = 'posted', number = v_number, posted_by = auth.uid(), posted_at = now(),
         subtotal = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_sub end,
         tax_total = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_tax end,
         total = v_total, interstate = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_inter end
   where id = v.id;
  perform set_config('fin.internal', '', true);
  return v_number;
end $$;

-- ------------------------------------------------------------ cancel
create or replace function fin.cancel_voucher(p_voucher bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v fin.voucher;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot cancel in these books'; end if;
  if v.status = 'draft' then raise exception 'Delete a draft instead of cancelling it'; end if;
  if v.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  if v.kind = 'closing' then raise exception 'Reopen the year to undo a year close'; end if;
  if v.kind = 'opening' and fin.role(v.org_id) is distinct from 'admin' then raise exception 'Only finance admins can cancel opening balances'; end if;
  perform fin._period_check(v.org_id, v.date);
  if exists (select 1 from fin.allocation a join fin.voucher p on p.id = a.voucher_id where a.against_id = v.id and p.status = 'posted') then
    raise exception 'Payments or notes are matched against this; cancel those first';
  end if;
  perform set_config('fin.internal', '1', true);
  insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, is_reversal, narration, cost_centre_id, fund_id, is_closing)
  select org_id, voucher_id, date, account_id, party_id, credit, debit, true, 'Cancelled', cost_centre_id, fund_id, is_closing
  from fin.gl_entry where voucher_id = v.id and not is_reversal;
  update fin.voucher set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now() where id = v.id;
  perform set_config('fin.internal', '', true);
end $$;

-- ------------------------------------------------------------ opening balances
-- Posts the saved opening balance rows of a financial year as one voucher dated
-- its first day. Debits must equal credits; only balance sheet accounts.
create or replace function fin.post_opening(p_org uuid, p_fy text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_dr numeric(15,2); v_cr numeric(15,2); v_id bigint; v_n integer; v_number text; v_date date;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only finance admins can post opening balances'; end if;
  if p_fy !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Financial year looks like 2026-27'; end if;
  v_date := fin.fy_start(p_fy);
  perform fin._period_check(p_org, v_date);
  if exists (select 1 from fin.voucher where org_id = p_org and kind = 'opening' and status = 'posted' and fin.fy(date) = p_fy) then
    raise exception 'Opening balances for % are already posted', p_fy;
  end if;
  select coalesce(sum(debit), 0), coalesce(sum(credit), 0) into v_dr, v_cr from fin.opening_balance where org_id = p_org and fy = p_fy;
  if v_dr = 0 then raise exception 'Enter the opening balances first'; end if;
  if v_dr <> v_cr then raise exception 'Opening debits (%) and credits (%) must be equal', v_dr, v_cr; end if;
  if exists (select 1 from fin.opening_balance o join fin.account a on a.id = o.account_id
             where o.org_id = p_org and o.fy = p_fy and (a.root_type in ('income', 'expense') or a.is_group or not a.active)) then
    raise exception 'Opening balances go on active balance sheet accounts only (assets, liabilities, equity)';
  end if;
  perform set_config('fin.internal', '1', true);
  insert into fin.series as sr (org_id, prefix, fy, current) values (p_org, 'OB', p_fy, 1)
  on conflict (org_id, prefix, fy) do update set current = sr.current + 1 returning current into v_n;
  v_number := 'OB/' || p_fy || '/' || lpad(v_n::text, 4, '0');
  insert into fin.voucher (org_id, kind, number, date, narration, status, total, posted_by, posted_at)
  values (p_org, 'opening', v_number, v_date, 'Opening balances ' || p_fy, 'posted', v_dr, auth.uid(), now())
  returning id into v_id;
  insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, narration, fund_id)
  select p_org, v_id, v_date, o.account_id, o.party_id, o.debit, o.credit, coalesce(o.memo, 'Opening balance'),
         (select fund_id from fin.account where id = o.account_id)
  from fin.opening_balance o where o.org_id = p_org and o.fy = p_fy;
  perform set_config('fin.internal', '', true);
  return v_number;
end $$;

-- ------------------------------------------------------------ period lock
create or replace function fin.lock_period(p_org uuid, p_month date, p_lock boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; st text;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only finance admins can lock or unlock a period'; end if;
  select status into st from fin.period where org_id = p_org and month = m;
  if st = 'closed' then raise exception 'That month belongs to a closed year; reopen the year first'; end if;
  if not p_lock and char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for unlocking'; end if;
  insert into fin.period (org_id, month, status, reason, changed_by, changed_at)
  values (p_org, m, case when p_lock then 'locked' else 'open' end, p_reason, auth.uid(), now())
  on conflict (org_id, month) do update set status = excluded.status, reason = excluded.reason,
    changed_by = excluded.changed_by, changed_at = excluded.changed_at;
end $$;

-- ------------------------------------------------------------ year close
-- Things that stop a year from closing. Empty list = ready.
create or replace function fin.year_close_blockers(p_org uuid, p_fy text)
returns table (blocker text, detail text)
language sql stable security definer set search_path = '' as $$
  select 'unposted vouchers', count(*)::text || ' draft voucher(s) dated in ' || p_fy
  from fin.voucher where org_id = p_org and status = 'draft'
    and date between fin.fy_start(p_fy) and ((fin.fy_start(p_fy) + interval '1 year')::date - 1)
    and fin.role(p_org) is not null
  having count(*) > 0
$$;

create or replace function fin.close_year(p_org uuid, p_fy text, p_override text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s date; e date; v_id bigint; v_n integer; v_number text; v_def bigint; v_surplus numeric(15,2); v_blockers int;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only finance admins can close a year'; end if;
  if p_fy !~ '^[0-9]{4}-[0-9]{2}$' or lpad(((substr(p_fy, 1, 4)::int + 1) % 100)::text, 2, '0') <> substr(p_fy, 6, 2) then
    raise exception 'Financial year looks like 2026-27';
  end if;
  s := fin.fy_start(p_fy); e := (s + interval '1 year')::date - 1;
  if exists (select 1 from fin.year_close where org_id = p_org and fy = p_fy and reopened_at is null) then raise exception '% is already closed', p_fy; end if;
  if exists (select 1 from fin.year_close where org_id = p_org and reopened_at is null and fy > p_fy) then
    raise exception 'A later year is already closed; reopen it first';
  end if;
  select count(*) into v_blockers from fin.year_close_blockers(p_org, p_fy);
  if v_blockers > 0 and char_length(btrim(coalesce(p_override, ''))) < 5 then
    raise exception 'The year has open items (see the checks); give a reason to close it anyway';
  end if;
  select coalesce(st.surplus_account, (select id from fin.account where org_id = p_org and code = '3200' and not is_group)) into v_def
  from fin.settings st where st.org_id = p_org;
  if exists (select 1 from fin.gl_entry g join fin.account a on a.id = g.account_id
             where g.org_id = p_org and g.date between s and e and not g.is_closing and a.root_type in ('income', 'expense'))
     and v_def is null then
    raise exception 'Choose the surplus account in settings';
  end if;
  perform set_config('fin.internal', '1', true);
  select coalesce(-sum(n), 0), count(*) into v_surplus, v_n from (
    select sum(g.debit - g.credit) n
    from fin.gl_entry g join fin.account a on a.id = g.account_id
    where g.org_id = p_org and g.date between s and e and not g.is_closing and a.root_type in ('income', 'expense')
    group by g.account_id, g.fund_id having sum(g.debit - g.credit) <> 0) x;
  if v_n > 0 then
    insert into fin.series as sr (org_id, prefix, fy, current) values (p_org, 'CLS', p_fy, 1)
    on conflict (org_id, prefix, fy) do update set current = sr.current + 1 returning current into v_n;
    v_number := 'CLS/' || p_fy || '/' || lpad(v_n::text, 4, '0');
    insert into fin.voucher (org_id, kind, number, date, narration, status, total, posted_by, posted_at)
    values (p_org, 'closing', v_number, e, 'Year-end transfer of surplus ' || p_fy, 'posted', 1, auth.uid(), now())
    returning id into v_id;
    insert into fin.gl_entry (org_id, voucher_id, date, account_id, debit, credit, narration, fund_id, is_closing)
    select p_org, v_id, e, x.account_id, case when x.n < 0 then -x.n else 0 end, case when x.n > 0 then x.n else 0 end, 'Year-end transfer', x.fund_id, true
    from (select g.account_id, g.fund_id, sum(g.debit - g.credit) n
          from fin.gl_entry g join fin.account a on a.id = g.account_id
          where g.org_id = p_org and g.date between s and e and not g.is_closing and a.root_type in ('income', 'expense')
          group by g.account_id, g.fund_id having sum(g.debit - g.credit) <> 0) x;
    -- the other side: each fund's net goes to that fund's surplus account (or the default)
    insert into fin.gl_entry (org_id, voucher_id, date, account_id, debit, credit, narration, fund_id, is_closing)
    select p_org, v_id, e, coalesce(f.surplus_account_id, v_def),
           case when t.n > 0 then t.n else 0 end, case when t.n < 0 then -t.n else 0 end, 'Surplus for ' || p_fy, t.fund_id, true
    from (select fund_id, sum(credit - debit) n from fin.gl_entry where voucher_id = v_id group by fund_id having sum(credit - debit) <> 0) t
    left join fin.fund f on f.id = t.fund_id;
    update fin.voucher set total = (select sum(debit) from fin.gl_entry where voucher_id = v_id) where id = v_id;
  end if;
  insert into fin.year_close (org_id, fy, voucher_id, surplus, override_reason, closed_by)
  values (p_org, p_fy, v_id, v_surplus, case when v_blockers > 0 then p_override end, auth.uid());
  insert into fin.period (org_id, month, status, reason, changed_by)
  select p_org, (s + (g.i || ' month')::interval)::date, 'closed', 'Year ' || p_fy || ' closed', auth.uid()
  from generate_series(0, 11) g(i)
  on conflict (org_id, month) do update set status = 'closed', reason = excluded.reason, changed_by = excluded.changed_by, changed_at = now();
  perform set_config('fin.internal', '', true);
  return v_number;
end $$;

create or replace function fin.reopen_year(p_org uuid, p_fy text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare s date; yc fin.year_close;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only finance admins can reopen a year'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for reopening'; end if;
  select * into yc from fin.year_close where org_id = p_org and fy = p_fy and reopened_at is null for update;
  if not found then raise exception '% is not closed', p_fy; end if;
  if exists (select 1 from fin.year_close where org_id = p_org and reopened_at is null and fy > p_fy) then
    raise exception 'Reopen the later closed year first';
  end if;
  s := fin.fy_start(p_fy);
  perform set_config('fin.internal', '1', true);
  if yc.voucher_id is not null then
    insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, is_reversal, narration, cost_centre_id, fund_id, is_closing)
    select org_id, voucher_id, date, account_id, party_id, credit, debit, true, 'Year reopened', cost_centre_id, fund_id, true
    from fin.gl_entry where voucher_id = yc.voucher_id and not is_reversal;
    update fin.voucher set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now() where id = yc.voucher_id;
  end if;
  update fin.period set status = 'open', reason = 'Year ' || p_fy || ' reopened: ' || p_reason, changed_by = auth.uid(), changed_at = now()
   where org_id = p_org and month >= s and month < (s + interval '1 year')::date and status = 'closed';
  update fin.year_close set reopened_by = auth.uid(), reopened_at = now(), reopen_reason = p_reason where id = yc.id;
  perform set_config('fin.internal', '', true);
end $$;

-- ------------------------------------------------------------ row security
alter table fin.cost_centre     enable row level security;
alter table fin.fund            enable row level security;
alter table fin.opening_balance enable row level security;
alter table fin.period          enable row level security;
alter table fin.year_close      enable row level security;

do $$
declare t text;
begin
  foreach t in array array['cost_centre', 'fund', 'opening_balance', 'period', 'year_close'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (fin.role(org_id) is not null)', t);
  end loop;
end $$;
drop policy if exists cost_centre_write on fin.cost_centre;
create policy cost_centre_write on fin.cost_centre for all to authenticated
  using (fin.can_write(org_id)) with check (fin.can_write(org_id));
drop policy if exists fund_write on fin.fund;
create policy fund_write on fin.fund for all to authenticated
  using (fin.role(org_id) = 'admin') with check (fin.role(org_id) = 'admin');
drop policy if exists opening_balance_write on fin.opening_balance;
create policy opening_balance_write on fin.opening_balance for all to authenticated
  using (fin.role(org_id) = 'admin') with check (fin.role(org_id) = 'admin');

-- ------------------------------------------------------------ grants
grant select, insert, update, delete on fin.cost_centre, fin.fund, fin.opening_balance to authenticated, service_role;
grant select on fin.period, fin.year_close to authenticated, service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin._period_check(uuid, date), fin._period_guard(), fin._opening_frozen() from public, anon, authenticated;
revoke all on function fin.fy_start(text), fin.post_opening(uuid, text), fin.lock_period(uuid, date, boolean, text),
  fin.year_close_blockers(uuid, text), fin.close_year(uuid, text, text), fin.reopen_year(uuid, text, text) from public, anon;
grant execute on function fin.fy_start(text), fin.post_opening(uuid, text), fin.lock_period(uuid, date, boolean, text),
  fin.year_close_blockers(uuid, text), fin.close_year(uuid, text, text), fin.reopen_year(uuid, text, text),
  fin.post_voucher(bigint), fin.cancel_voucher(bigint) to authenticated, service_role;

-- Links into reference rows are checked when the change is saved (see 0055).
do $fix$
declare c record;
begin
  for c in select conrelid::regclass as t, conname from pg_constraint
           where connamespace = 'fin'::regnamespace and contype = 'f' and confdeltype = 'a' and not condeferrable loop
    execute format('alter table %s alter constraint %I deferrable initially deferred', c.t, c.conname);
  end loop;
end $fix$;

commit;
