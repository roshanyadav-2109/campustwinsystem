-- Eternity Finance, fees (package C): fee heads and structures, payers (students
-- and guardians as standalone finance payers, no link to any other product),
-- concessions, fines, instalments, bulk demands, receipts (cash, cheque, UPI,
-- bank, card, gateway reference), cheque register and bounce, refunds and
-- waivers with maker-checker, cashier day-close.
--
-- Money rules:
--   * Everything reaches the ledger through fin.post_voucher (journal vouchers
--     for demands, fines, waivers and refunds; receipt vouchers for money
--     received). There is no second ledger. A payer is a fin.party, so the
--     receivable account's party ledger is the payer ledger.
--   * Demand posting: Dr Fees receivable (payer) / Cr income per head (gross) and
--     Dr Fee concessions for the concession. Receipt: Dr bank or cash / Cr
--     receivable. Overpayment stays as an advance (credit on the payer ledger).
--   * Waivers, refunds and receipt cancellation are requests that a different
--     person approves; the database refuses the same person on both sides.
--   * Nothing here holds customers' money; gateway modes only record a reference.
-- Idempotent. No data is created except by setup and by people using the screens.

begin;

-- ------------------------------------------------------------ access helpers
-- Who may do what with fees. Built on fin.has_role (package A): finance_head and owner imply accountant,
-- approver and cashier; viewer means any role, so the "sees everything" test names the roles instead.
create or replace function fin._fee_all(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin.has_role(p_org, 'accountant') or fin.has_role(p_org, 'approver') or fin.has_role(p_org, 'auditor')
      or exists (select 1 from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid() and g.role = 'viewer')
      or exists (select 1 from fin.team t where t.org_id = p_org and t.user_id = auth.uid()), false)
$$;
create or replace function fin._fee_read(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin._fee_all(p_org) or fin.has_role(p_org, 'cashier'), false)
$$;
create or replace function fin._fee_setup(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin.has_role(p_org, 'accountant'), false)
$$;
create or replace function fin._fee_collect(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin.has_role(p_org, 'accountant') or fin.has_role(p_org, 'cashier'), false)
$$;
create or replace function fin._fee_approve(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin.has_role(p_org, 'finance_head') or fin.has_role(p_org, 'approver'), false)
$$;

-- (keeps the system-posting clause of the live definition, taken with pg_get_functiondef before this change)
-- Fee staff post through the normal path. fin.post_voucher / cancel_voucher ask fin.can_write, which a cashier
-- (no accountant role) does not pass; the fee functions below check the person's fee role themselves and then raise
-- this transaction-local flag around the post. Nothing else sets it.
create or replace function fin.can_write(p_org uuid) returns boolean
language sql stable as $$
  select coalesce(fin.role(p_org) in ('admin', 'accountant'), false)
      or (auth.uid() is null and current_setting('fin.system', true) = '1')
      or (coalesce(current_setting('fin.cashier_post', true), '') = '1' and fin.has_role(p_org, 'cashier'))
$$;

create or replace function fin.fee_caps(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('read', fin._fee_read(p_org), 'all', fin._fee_all(p_org), 'setup', fin._fee_setup(p_org),
                            'collect', fin._fee_collect(p_org), 'approve', fin._fee_approve(p_org))
$$;

-- ------------------------------------------------------------ settings and masters
create table if not exists fin.fee_settings (
  org_id               uuid primary key references core.organisation(id) on delete cascade,
  receipt_title        text check (receipt_title is null or char_length(receipt_title) <= 120),
  receipt_footer       text check (receipt_footer is null or char_length(receipt_footer) <= 500),
  reg_text             text check (reg_text is null or char_length(reg_text) <= 300),   -- 12A / 80G lines printed on receipts
  fine_account         bigint,
  concession_account   bigint,
  default_cash_account bigint,
  default_bank_account bigint,
  updated_at           timestamptz not null default now()
);

create table if not exists fin.fee_head (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 80),
  kind           text not null default 'fee' check (kind in ('fee', 'deposit', 'fine', 'charge')),
  account_id     bigint not null,       -- income account (a liability account for deposits)
  taxable        boolean not null default false,
  gst_rate       numeric(5,2) not null default 0 check (gst_rate between 0 and 28),
  fund_id        bigint,
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  unique (org_id, id), unique (org_id, name),
  foreign key (org_id, account_id) references fin.account (org_id, id)
);

create table if not exists fin.fee_structure (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  fy         text not null check (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  class_key  text not null check (char_length(btrim(class_key)) between 1 and 80),   -- class, course, programme or year label payers carry
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, id), unique (org_id, name, fy)
);

create table if not exists fin.fee_structure_line (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  structure_id bigint not null,
  head_id      bigint not null,
  amount       numeric(15,2) not null check (amount > 0),
  split        boolean not null default true,   -- true: spread over instalments by percent; false: billed in the first instalment
  unique (structure_id, head_id),
  foreign key (org_id, structure_id) references fin.fee_structure (org_id, id) on delete cascade,
  foreign key (org_id, head_id) references fin.fee_head (org_id, id)
);

create table if not exists fin.fee_instalment (
  id           bigint generated always as identity primary key,
  org_id       uuid not null,
  structure_id bigint not null,
  no           smallint not null check (no between 1 and 24),
  label        text not null check (char_length(btrim(label)) between 1 and 60),
  due_date     date not null,
  percent      numeric(6,3) not null check (percent > 0 and percent <= 100),
  unique (structure_id, no),
  foreign key (org_id, structure_id) references fin.fee_structure (org_id, id) on delete cascade
);

create table if not exists fin.payer (
  id             bigint generated always as identity primary key,
  org_id         uuid not null references core.organisation(id) on delete cascade,
  party_id       bigint not null,
  admission_no   text not null check (char_length(btrim(admission_no)) between 1 and 40),
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  class_key      text check (class_key is null or char_length(class_key) <= 80),
  section        text check (section is null or char_length(section) <= 40),
  category       text check (category is null or char_length(category) <= 60),
  guardian_name  text check (guardian_name is null or char_length(guardian_name) <= 120),
  phone          text check (phone is null or char_length(phone) <= 20),
  email          text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  status         text not null default 'active' check (status in ('active', 'left')),
  source_product text, source_ref text,
  created_at     timestamptz not null default now(),
  unique (org_id, id), unique (org_id, admission_no), unique (party_id),
  foreign key (org_id, party_id) references fin.party (org_id, id)
);
create unique index if not exists payer_source on fin.payer (org_id, source_product, source_ref) where source_product is not null;
create index if not exists payer_class on fin.payer (org_id, class_key) where status = 'active';
create index if not exists payer_name on fin.payer (org_id, lower(name));

create table if not exists fin.concession_rule (
  id              bigint generated always as identity primary key,
  org_id          uuid not null references core.organisation(id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 80),
  kind            text not null default 'other' check (kind in ('scholarship', 'sibling', 'staff_ward', 'merit', 'other')),
  pct             numeric(5,2) check (pct is null or (pct > 0 and pct <= 100)),
  flat            numeric(15,2) check (flat is null or flat > 0),    -- off each instalment of the head
  head_id         bigint,                                            -- null: every head (percent only)
  approval_needed boolean not null default true,
  active          boolean not null default true,
  unique (org_id, id), unique (org_id, name),
  check ((pct is null) <> (flat is null)),
  check (flat is null or head_id is not null),
  foreign key (org_id, head_id) references fin.fee_head (org_id, id)
);

create table if not exists fin.payer_concession (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  payer_id   bigint not null,
  rule_id    bigint not null,
  status     text not null default 'approved' check (status in ('approved', 'ended')),
  maker_id   uuid default auth.uid(),
  note       text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  unique (payer_id, rule_id),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade,
  foreign key (org_id, rule_id) references fin.concession_rule (org_id, id)
);

create table if not exists fin.fine_rule (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  head_id    bigint not null,                 -- a head of kind fine
  mode       text not null check (mode in ('flat', 'per_day')),
  amount     numeric(15,2) not null check (amount > 0),
  grace_days integer not null default 0 check (grace_days between 0 and 365),
  cap        numeric(15,2) check (cap is null or cap > 0),
  active     boolean not null default true,
  unique (org_id, id), unique (org_id, name),
  foreign key (org_id, head_id) references fin.fee_head (org_id, id)
);

-- ------------------------------------------------------------ demands
create table if not exists fin.fee_batch (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  kind         text not null check (kind in ('demand', 'fine', 'charge')),
  structure_id bigint,
  instalment_no smallint,
  label        text,
  run_on       date not null,
  payers       integer not null default 0,
  total        numeric(15,2) not null default 0,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (org_id, id)
);

create table if not exists fin.fee_demand (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  batch_id      bigint,
  payer_id      bigint not null,
  structure_id  bigint,
  instalment_no smallint,
  kind          text not null default 'fee' check (kind in ('fee', 'fine', 'charge')),
  label         text not null,
  demand_date   date not null,
  due_date      date not null,
  gross         numeric(15,2) not null default 0,
  concession    numeric(15,2) not null default 0,
  waived        numeric(15,2) not null default 0,
  paid          numeric(15,2) not null default 0,
  net           numeric(15,2) generated always as (gross - concession - waived) stored,
  status        text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  parent_id     bigint,
  fine_assessed numeric(15,2) not null default 0,
  voucher_id    bigint,
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade,
  foreign key (org_id, batch_id) references fin.fee_batch (org_id, id) on delete cascade,
  foreign key (org_id, structure_id) references fin.fee_structure (org_id, id),
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id)
);
create unique index if not exists fee_demand_once on fin.fee_demand (payer_id, structure_id, instalment_no) where kind = 'fee' and status <> 'cancelled';
create index if not exists fee_demand_payer on fin.fee_demand (org_id, payer_id, due_date);
create index if not exists fee_demand_open on fin.fee_demand (org_id, due_date) where status = 'open';
create index if not exists fee_demand_batch on fin.fee_demand (batch_id, voucher_id);
create index if not exists fee_demand_parent on fin.fee_demand (parent_id) where parent_id is not null;

create table if not exists fin.fee_demand_line (
  id        bigint generated always as identity primary key,
  org_id    uuid not null,
  demand_id bigint not null,
  payer_id  bigint not null,
  head_id   bigint not null,
  due_date  date not null,
  gross     numeric(15,2) not null check (gross > 0),
  concession numeric(15,2) not null default 0 check (concession >= 0),
  waived    numeric(15,2) not null default 0 check (waived >= 0),
  paid      numeric(15,2) not null default 0 check (paid >= 0),
  refunded  numeric(15,2) not null default 0 check (refunded >= 0),
  balance   numeric(15,2) generated always as (gross - concession - waived - paid) stored,
  foreign key (org_id, demand_id) references fin.fee_demand (org_id, id) on delete cascade,
  foreign key (org_id, head_id) references fin.fee_head (org_id, id),
  check (gross - concession - waived - paid >= 0),
  check (refunded <= paid)
);
create index if not exists fee_line_demand on fin.fee_demand_line (demand_id);
create index if not exists fee_line_payer on fin.fee_demand_line (org_id, payer_id, due_date) where gross - concession - waived - paid > 0;
create index if not exists fee_line_head on fin.fee_demand_line (org_id, head_id);

-- ------------------------------------------------------------ receipts
create table if not exists fin.fee_receipt (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  payer_id     bigint not null,
  voucher_id   bigint not null,
  number       text not null,
  receipt_date date not null,
  amount       numeric(15,2) not null check (amount > 0),
  mode         text not null check (mode in ('cash', 'cheque', 'dd', 'upi', 'neft', 'card', 'gateway')),
  reference    text check (reference is null or char_length(reference) <= 80),
  account_id   bigint not null,
  cashier_id   uuid default auth.uid(),
  counter      text check (counter is null or char_length(counter) <= 40),
  allocated    numeric(15,2) not null default 0 check (allocated >= 0),
  adv_refunded numeric(15,2) not null default 0 check (adv_refunded >= 0),
  advance      numeric(15,2) generated always as (amount - allocated - adv_refunded) stored,
  status       text not null default 'posted' check (status in ('posted', 'cancelled', 'bounced')),
  cancel_reason text,
  narration    text check (narration is null or char_length(narration) <= 300),
  created_at   timestamptz not null default now(),
  unique (org_id, id), unique (org_id, number), unique (voucher_id),
  foreign key (org_id, payer_id) references fin.payer (org_id, id),
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id),
  check (amount - allocated - adv_refunded >= 0)
);
create index if not exists fee_receipt_payer on fin.fee_receipt (org_id, payer_id, receipt_date desc);
create index if not exists fee_receipt_day on fin.fee_receipt (org_id, receipt_date, cashier_id);

create table if not exists fin.fee_receipt_alloc (
  id         bigint generated always as identity primary key,
  org_id     uuid not null,
  receipt_id bigint not null,
  line_id    bigint not null,
  amount     numeric(15,2) not null check (amount > 0),
  reversed   boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (org_id, receipt_id) references fin.fee_receipt (org_id, id) on delete cascade,
  foreign key (line_id) references fin.fee_demand_line (id) on delete cascade
);
create index if not exists fee_alloc_receipt on fin.fee_receipt_alloc (receipt_id);
create index if not exists fee_alloc_line on fin.fee_receipt_alloc (line_id) where not reversed;

create table if not exists fin.fee_cheque (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  receipt_id    bigint not null,
  cheque_no     text not null check (char_length(btrim(cheque_no)) between 1 and 30),
  bank          text check (bank is null or char_length(bank) <= 80),
  cheque_date   date,
  status        text not null default 'received' check (status in ('received', 'deposited', 'cleared', 'bounced')),
  deposited_on  date, cleared_on date, bounced_on date,
  bounce_reason text check (bounce_reason is null or char_length(bounce_reason) <= 200),
  bounce_charge numeric(15,2) not null default 0 check (bounce_charge >= 0),
  created_at    timestamptz not null default now(),
  unique (receipt_id),
  foreign key (org_id, receipt_id) references fin.fee_receipt (org_id, id) on delete cascade
);
create index if not exists fee_cheque_list on fin.fee_cheque (org_id, status, created_at desc);

-- What was waived, refunded or cancelled, with who asked and who approved (the request itself lives in fin.approval).
create table if not exists fin.fee_adjustment (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references core.organisation(id) on delete cascade,
  kind        text not null check (kind in ('waiver', 'refund', 'deposit_refund', 'receipt_cancel')),
  payer_id    bigint not null,
  demand_id   bigint,
  line_id     bigint,
  receipt_id  bigint,
  amount      numeric(15,2) not null default 0 check (amount >= 0),
  reason      text not null check (char_length(btrim(reason)) between 3 and 300),
  account_id  bigint,
  voucher_id  bigint,
  approval_id bigint,
  maker_id    uuid default auth.uid(),
  checker_id  uuid,
  created_at  timestamptz not null default now(),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade,
  check (kind = 'receipt_cancel' or amount > 0)
);
create index if not exists fee_adj_list on fin.fee_adjustment (org_id, created_at desc);

create table if not exists fin.fee_day_close (
  id            bigint generated always as identity primary key,
  org_id        uuid not null references core.organisation(id) on delete cascade,
  cashier_id    uuid not null,
  day           date not null,
  system_cash   numeric(15,2) not null default 0,
  system_other  numeric(15,2) not null default 0,
  receipts      integer not null default 0,
  counted_cash  numeric(15,2) not null check (counted_cash >= 0),
  difference    numeric(15,2) generated always as (counted_cash - system_cash) stored,
  note          text check (note is null or char_length(note) <= 300),
  status        text not null default 'closed' check (status in ('closed', 'reopened')),
  closed_at     timestamptz not null default now(),
  reopened_by   uuid, reopen_reason text,
  unique (org_id, cashier_id, day)
);

-- ------------------------------------------------------------ internal building blocks
-- One journal voucher through the normal post path. p_lines: [{account_id, party_id, debit, credit, memo}]
create or replace function fin._fee_journal(p_org uuid, p_date date, p_narr text, p_lines jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_res text;
begin
  insert into fin.voucher (org_id, kind, date, narration) values (p_org, 'journal', p_date, left(p_narr, 500)) returning id into v_id;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo)
  select p_org, v_id, (row_number() over ())::smallint, x.account_id, x.party_id, coalesce(x.debit, 0), coalesce(x.credit, 0), x.memo
  from jsonb_to_recordset(p_lines) as x(account_id bigint, party_id bigint, debit numeric, credit numeric, memo text)
  where coalesce(x.debit, 0) > 0 or coalesce(x.credit, 0) > 0;
  perform set_config('fin.cashier_post', '1', true);
  v_res := fin.post_voucher(v_id);
  perform set_config('fin.cashier_post', '', true);
  -- fee entries are system postings of work that was already approved where it needed to be; they cannot wait
  if v_res like 'pending:%' or not exists (select 1 from fin.voucher where id = v_id and status = 'posted') then
    raise exception 'Journal approval is switched on for these books, so fee entries cannot be posted. Switch the journal rule off in approval settings.';
  end if;
  return v_id;
end $$;

-- Refresh totals and status of demands after their lines changed.
create or replace function fin._demand_refresh(p_ids bigint[]) returns void
language sql security definer set search_path = '' as $$
  update fin.fee_demand d set
    concession = x.c, waived = x.w, paid = x.p,
    status = case when d.status = 'cancelled' then 'cancelled' when d.gross - x.c - x.w - x.p <= 0 then 'paid' else 'open' end
  from (select demand_id, sum(concession) c, sum(waived) w, sum(paid) p from fin.fee_demand_line
         where demand_id = any (p_ids) group by demand_id) x
  where d.id = x.demand_id
$$;

-- Post every unposted demand of a batch: Dr receivable per payer, Cr income per account, Dr concession.
drop function if exists fin._fee_post_batch(bigint);
-- p_max: post at most this many chunks of 100 demands (null: all). Returns demands still waiting.
create or replace function fin._fee_post_batch(p_batch bigint, p_max integer default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer := 0; b fin.fee_batch; s fin.settings; fs fin.fee_settings; ids bigint[]; v_id bigint; lines jsonb; v_date date;
begin
  select * into b from fin.fee_batch where id = p_batch;
  select * into s from fin.settings where org_id = b.org_id;
  select * into fs from fin.fee_settings where org_id = b.org_id;
  if s.receivable_account is null then raise exception 'Choose the receivable account in settings'; end if;
  loop
    exit when p_max is not null and v_n >= p_max;
    v_n := v_n + 1;
    select array_agg(id), min(demand_date) into ids, v_date from (
      select id, demand_date from fin.fee_demand where batch_id = p_batch and voucher_id is null and net > 0 order by id limit 100) c;
    exit when ids is null;
    select jsonb_agg(l) into lines from (
      select s.receivable_account as account_id, p.party_id, sum(d.net) as debit, null::numeric as credit, null::text as memo
        from fin.fee_demand d join fin.payer p on p.id = d.payer_id where d.id = any (ids) group by p.party_id
      union all
      select h.account_id, null, null, sum(l.gross), null from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id
        where l.demand_id = any (ids) group by h.account_id
      union all
      select fs.concession_account, null, sum(l.concession), null, 'Concession' from fin.fee_demand_line l
        where l.demand_id = any (ids) group by 1 having sum(l.concession) > 0) l;
    v_id := fin._fee_journal(b.org_id, v_date, 'Fee demand ' || coalesce(b.label, b.kind), lines);
    update fin.fee_demand set voucher_id = v_id where id = any (ids);
  end loop;
  -- demands with nothing payable need no ledger entry
  update fin.fee_batch set payers = (select count(distinct payer_id) from fin.fee_demand where batch_id = p_batch),
         total = (select coalesce(sum(net), 0) from fin.fee_demand where batch_id = p_batch) where id = p_batch;
  return (select count(*)::integer from fin.fee_demand where batch_id = p_batch and voucher_id is null and net > 0);
end $$;

-- Post a run to the books a few hundred payers at a time (the screen calls this until nothing waits).
create or replace function fin.fee_post_pending(p_org uuid, p_batch bigint, p_chunks integer default 5) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot post fee runs'; end if;
  if not exists (select 1 from fin.fee_batch where id = p_batch and org_id = p_org) then raise exception 'Run not found'; end if;
  perform set_config('fin.quiet', 'on', true);
  return fin._fee_post_batch(p_batch, greatest(1, least(coalesce(p_chunks, 5), 20)));
end $$;

-- Spread an amount over a payer's open lines, oldest due first. Returns what was allocated.
create or replace function fin._fee_alloc(p_receipt bigint, p_amount numeric, p_lines bigint[] default null)
returns numeric language plpgsql security definer set search_path = '' as $$
declare r fin.fee_receipt; v_done numeric := 0; ids bigint[];
begin
  select * into r from fin.fee_receipt where id = p_receipt;
  if p_amount <= 0 then return 0; end if;
  with open as (
    select l.id, l.demand_id, l.balance bal,
           sum(l.balance) over (order by l.due_date, l.demand_id, l.id rows unbounded preceding) cum
      from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id
     where l.org_id = r.org_id and l.payer_id = r.payer_id and d.status = 'open' and l.balance > 0
       and (p_lines is null or l.id = any (p_lines))),
  take as (select id, demand_id, least(bal, greatest(0, p_amount - (cum - bal))) a from open),
  ins as (insert into fin.fee_receipt_alloc (org_id, receipt_id, line_id, amount)
          select r.org_id, p_receipt, id, a from take where a > 0 returning line_id, amount),
  upd as (update fin.fee_demand_line l set paid = l.paid + ins.amount from ins where l.id = ins.line_id returning l.demand_id, ins.amount)
  select coalesce(sum(amount), 0), array_agg(distinct demand_id) into v_done, ids from upd;
  if v_done > 0 then
    perform fin._demand_refresh(ids);
    update fin.fee_receipt set allocated = allocated + v_done where id = p_receipt;
  end if;
  return v_done;
end $$;

-- Undo a receipt's allocations (cancel or bounce).
create or replace function fin._fee_unalloc(p_receipt bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare ids bigint[];
begin
  with a as (select line_id, sum(amount) amt from fin.fee_receipt_alloc where receipt_id = p_receipt and not reversed group by line_id),
  upd as (update fin.fee_demand_line l set paid = l.paid - a.amt from a where l.id = a.line_id returning l.demand_id)
  select array_agg(distinct demand_id) into ids from upd;
  update fin.fee_receipt_alloc set reversed = true where receipt_id = p_receipt and not reversed;
  if ids is not null then perform fin._demand_refresh(ids); end if;
end $$;

create or replace function fin._fee_lock_payer(p_org uuid, p_payer bigint) returns fin.payer
language plpgsql security definer set search_path = '' as $$
declare p fin.payer;
begin
  select * into p from fin.payer where id = p_payer and org_id = p_org for update;
  if not found then raise exception 'Payer not found'; end if;
  return p;
end $$;

-- ------------------------------------------------------------ setup
-- Fee accounts and default settings. Safe to run again; creates no heads or payers.
create or replace function fin.fee_setup(p_org uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare fine_id bigint; conc_id bigint; cash_id bigint; bank_id bigint; par bigint;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot set up fees'; end if;
  if not exists (select 1 from fin.settings where org_id = p_org) then raise exception 'Set up the books first'; end if;
  select id into par from fin.account where org_id = p_org and code = '4000';
  insert into fin.account (org_id, code, name, root_type, parent_id) values (p_org, '4130', 'Fine and late fee income', 'income', par)
    on conflict (org_id, code) do nothing;
  select id into par from fin.account where org_id = p_org and code = '5000';
  insert into fin.account (org_id, code, name, root_type, parent_id) values (p_org, '5310', 'Fee concessions and waivers', 'expense', par)
    on conflict (org_id, code) do nothing;
  select id into par from fin.account where org_id = p_org and code = '2000';
  insert into fin.account (org_id, code, name, root_type, parent_id) values (p_org, '2160', 'Caution and refundable deposits', 'liability', par)
    on conflict (org_id, code) do nothing;
  select id into fine_id from fin.account where org_id = p_org and code = '4130';
  select id into conc_id from fin.account where org_id = p_org and code = '5310';
  select id into cash_id from fin.account where org_id = p_org and account_type = 'cash' and not is_group and active order by code limit 1;
  select id into bank_id from fin.account where org_id = p_org and account_type = 'bank' and not is_group and active order by code limit 1;
  insert into fin.fee_settings (org_id, receipt_title, fine_account, concession_account, default_cash_account, default_bank_account)
  values (p_org, 'Fee receipt', fine_id, conc_id, cash_id, bank_id)
  on conflict (org_id) do update set
    fine_account = coalesce(fin.fee_settings.fine_account, excluded.fine_account),
    concession_account = coalesce(fin.fee_settings.concession_account, excluded.concession_account),
    default_cash_account = coalesce(fin.fee_settings.default_cash_account, excluded.default_cash_account),
    default_bank_account = coalesce(fin.fee_settings.default_bank_account, excluded.default_bank_account);
end $$;

-- ------------------------------------------------------------ payers (bulk add or import)
-- p_rows: [{admission_no, name, class_key, section, category, guardian_name, phone, email}] up to 5,000.
-- Each payer gets a party (named "Name (admission no)") so the ledger carries them.
create or replace function fin.add_payers(p_org uuid, p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot add payers'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'No rows to add'; end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Add at most 5,000 payers at a time'; end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(admission_no text, name text)
              where btrim(coalesce(x.admission_no, '')) = '' or btrim(coalesce(x.name, '')) = '') then
    raise exception 'Every row needs an admission number and a name';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(admission_no text) group by btrim(x.admission_no) having count(*) > 1) then
    raise exception 'The same admission number appears twice in the list';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(admission_no text) join fin.payer p on p.org_id = p_org and p.admission_no = btrim(x.admission_no)) then
    raise exception 'Some admission numbers already exist';
  end if;
  perform set_config('fin.quiet', 'on', true);
  with src as (
    select btrim(x.admission_no) adm, btrim(x.name) nm, nullif(btrim(x.class_key), '') class_key, nullif(btrim(x.section), '') section,
           nullif(btrim(x.category), '') category, nullif(btrim(x.guardian_name), '') guardian_name,
           nullif(btrim(x.phone), '') phone, nullif(btrim(x.email), '') email
      from jsonb_to_recordset(p_rows) as x(admission_no text, name text, class_key text, section text, category text, guardian_name text, phone text, email text)),
  pty as (
    insert into fin.party (org_id, kind, name, phone, email)
    select p_org, 'customer', left(nm, 110) || ' (' || adm || ')', phone, email from src
    returning id, name),
  ins as (
    insert into fin.payer (org_id, party_id, admission_no, name, class_key, section, category, guardian_name, phone, email)
    select p_org, pty.id, src.adm, src.nm, src.class_key, src.section, src.category, src.guardian_name, src.phone, src.email
      from src join pty on pty.name = left(src.nm, 110) || ' (' || src.adm || ')'
    returning 1)
  select count(*) into n from ins;
  perform set_config('fin.quiet', '', true);
  perform fin._log(p_org, 'batch', 'added', 'payer', null, n || ' payers', null, null, null, jsonb_build_object('rows', n));
  return n;
end $$;

-- ------------------------------------------------------------ concessions
-- Returns the approval id when the concession now waits for a checker, null when it was given.
create or replace function fin.assign_concession(p_org uuid, p_payer bigint, p_rule bigint, p_note text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare r fin.concession_rule; pa fin.payer; v_ap bigint;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot give concessions'; end if;
  select * into r from fin.concession_rule where id = p_rule and org_id = p_org and active;
  if not found then raise exception 'Concession not found'; end if;
  select * into pa from fin.payer where id = p_payer and org_id = p_org;
  if not found then raise exception 'Payer not found'; end if;
  if exists (select 1 from fin.payer_concession where payer_id = p_payer and rule_id = p_rule and status = 'approved') then
    raise exception 'This payer already has this concession';
  end if;
  if r.approval_needed then
    v_ap := fin.approval_request(p_org, 'concession', 'concession:' || p_payer || ':' || p_rule, null,
              r.name || ' for ' || pa.name || ' (' || pa.admission_no || ')', jsonb_build_object('payer_id', p_payer, 'rule_id', p_rule));
    if v_ap is not null then return v_ap; end if;
  end if;
  insert into fin.payer_concession (org_id, payer_id, rule_id, status, maker_id, note)
  values (p_org, p_payer, p_rule, 'approved', auth.uid(), left(p_note, 300))
  on conflict (payer_id, rule_id) do update set status = 'approved', maker_id = auth.uid(), note = left(p_note, 300), created_at = now();
  return null;
end $$;

create or replace function fin.end_concession(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c fin.payer_concession;
begin
  select * into c from fin.payer_concession where id = p_id for update;
  if not found then raise exception 'Not found'; end if;
  if not fin._fee_setup(c.org_id) then raise exception 'You cannot change concessions'; end if;
  update fin.payer_concession set status = 'ended' where id = p_id and status = 'approved';
end $$;

-- ------------------------------------------------------------ demands
create or replace function fin.generate_demands(p_org uuid, p_structure bigint, p_instalment smallint,
                                                p_date date default null, p_payers bigint[] default null, p_post boolean default true)
returns bigint language plpgsql security definer set search_path = '' as $$
declare st fin.fee_structure; ins fin.fee_instalment; b_id bigint; v_date date := coalesce(p_date, fin.today()); v_total numeric;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot raise demands'; end if;
  select * into st from fin.fee_structure where id = p_structure and org_id = p_org and active;
  if not found then raise exception 'Fee structure not found'; end if;
  select * into ins from fin.fee_instalment where structure_id = p_structure and no = p_instalment;
  if not found then raise exception 'Instalment % is not set up for this structure', p_instalment; end if;
  if (select coalesce(sum(percent), 0) from fin.fee_instalment where structure_id = p_structure) <> 100 then
    raise exception 'The instalment percentages of this structure must add up to 100';
  end if;
  if exists (select 1 from fin.fee_structure_line sl join fin.fee_head h on h.id = sl.head_id where sl.structure_id = p_structure and h.taxable) then
    raise exception 'This structure has a taxable fee head; bill taxable heads as invoices';
  end if;
  if not exists (select 1 from fin.fee_structure_line where structure_id = p_structure) then raise exception 'The structure has no fee heads'; end if;

  create temp table if not exists _fee_calc (head_id bigint, seq int, amt numeric(15,2), kind text) on commit drop;
  delete from _fee_calc where true;
  insert into _fee_calc
  select sl.head_id, row_number() over (order by h.id)::int,
    case when sl.split then
           case when p_instalment = (select max(no) from fin.fee_instalment where structure_id = p_structure)
                then sl.amount - coalesce((select sum(round(sl.amount * j.percent / 100, 2)) from fin.fee_instalment j where j.structure_id = p_structure and j.no < p_instalment), 0)
                else round(sl.amount * ins.percent / 100, 2) end
         else case when p_instalment = (select min(no) from fin.fee_instalment where structure_id = p_structure) then sl.amount else 0 end end,
    h.kind
  from fin.fee_structure_line sl join fin.fee_head h on h.id = sl.head_id where sl.structure_id = p_structure;
  delete from _fee_calc where amt <= 0;
  select coalesce(sum(amt), 0) into v_total from _fee_calc;
  if v_total <= 0 then raise exception 'Nothing to bill in this instalment'; end if;

  insert into fin.fee_batch (org_id, kind, structure_id, instalment_no, label, run_on)
  values (p_org, 'demand', p_structure, p_instalment, st.name || ' ' || ins.label, v_date) returning id into b_id;
  perform set_config('fin.quiet', 'on', true);   -- bulk run: one summary row in the audit trail, not one per line

  insert into fin.fee_demand (org_id, batch_id, payer_id, structure_id, instalment_no, kind, label, demand_date, due_date)
  select p_org, b_id, p.id, p_structure, p_instalment, 'fee', st.name || ' ' || ins.label, v_date, ins.due_date
    from fin.payer p
   where p.org_id = p_org and p.status = 'active'
     and ((p_payers is null and p.class_key = st.class_key) or p.id = any (p_payers))
     and not exists (select 1 from fin.fee_demand d where d.payer_id = p.id and d.structure_id = p_structure and d.instalment_no = p_instalment
                       and d.kind = 'fee' and d.status <> 'cancelled');

  -- concession per payer and head: percent of every matching rule (capped at 100) plus flat amounts
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross, concession)
  select p_org, d.id, d.payer_id, c.head_id, d.due_date, c.amt,
         least(c.amt, round(c.amt * least(coalesce(cc.pct, 0), 100) / 100, 2) + coalesce(cc.flat, 0))
    from fin.fee_demand d
    cross join _fee_calc c
    left join lateral (
      select sum(r.pct) pct, sum(r.flat) flat
        from fin.payer_concession pc join fin.concession_rule r on r.id = pc.rule_id
       where pc.payer_id = d.payer_id and pc.status = 'approved' and r.active and (r.head_id = c.head_id or (r.head_id is null and c.kind = 'fee'))) cc on true
   where d.batch_id = b_id
   order by d.id, c.seq;

  update fin.fee_demand d set gross = x.g, concession = x.c,
         status = case when x.g - x.c <= 0 then 'paid' else 'open' end
    from (select l.demand_id, sum(l.gross) g, sum(l.concession) c from fin.fee_demand_line l
            join fin.fee_demand d2 on d2.id = l.demand_id where d2.batch_id = b_id group by l.demand_id) x
   where d.id = x.demand_id and d.batch_id = b_id;

  update fin.fee_batch set payers = (select count(*) from fin.fee_demand where batch_id = b_id),
         total = (select coalesce(sum(net), 0) from fin.fee_demand where batch_id = b_id) where id = b_id;
  if p_post then perform fin._fee_post_batch(b_id); end if;
  perform set_config('fin.quiet', '', true);
  perform fin._log(p_org, 'batch', 'added', 'fee_batch', b_id::text, (select label from fin.fee_batch where id = b_id), null, null, null,
                   (select jsonb_build_object('kind', kind, 'payers', payers, 'total', total, 'posted', p_post) from fin.fee_batch where id = b_id));
  return b_id;
end $$;

-- Fines on overdue fee demands under one rule. Only the increase since the last run is billed.
create or replace function fin.assess_fines(p_org uuid, p_rule bigint, p_as_of date default null, p_post boolean default true)
returns bigint language plpgsql security definer set search_path = '' as $$
declare fr fin.fine_rule; b_id bigint; v_date date := coalesce(p_as_of, fin.today());
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot assess fines'; end if;
  select * into fr from fin.fine_rule where id = p_rule and org_id = p_org and active;
  if not found then raise exception 'Fine rule not found'; end if;
  if not exists (select 1 from fin.fee_head where id = fr.head_id and kind = 'fine') then raise exception 'A fine rule needs a head of kind fine'; end if;
  insert into fin.fee_batch (org_id, kind, label, run_on) values (p_org, 'fine', fr.name || ' to ' || to_char(v_date, 'DD Mon YYYY'), v_date) returning id into b_id;
  perform set_config('fin.quiet', 'on', true);

  create temp table if not exists _fee_fine (demand_id bigint, payer_id bigint, delta numeric(15,2)) on commit drop;
  delete from _fee_fine where true;
  insert into _fee_fine
  select d.id, d.payer_id, t.target - d.fine_assessed
    from fin.fee_demand d
    join lateral (select case when fr.mode = 'flat' then fr.amount
                              else least(coalesce(fr.cap, 1e12), fr.amount * greatest(0, v_date - d.due_date - fr.grace_days)) end target) t on true
   where d.org_id = p_org and d.kind = 'fee' and d.status = 'open' and d.due_date + fr.grace_days < v_date
     and t.target > d.fine_assessed
     and exists (select 1 from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id
                  where l.demand_id = d.id and l.balance > 0 and h.kind = 'fee');
  update fin.fee_demand d set fine_assessed = d.fine_assessed + f.delta from _fee_fine f where d.id = f.demand_id;

  insert into fin.fee_demand (org_id, batch_id, payer_id, kind, label, demand_date, due_date, gross, parent_id)
  select p_org, b_id, f.payer_id, 'fine', fr.name, v_date, v_date, f.delta, f.demand_id from _fee_fine f;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross)
  select p_org, d.id, d.payer_id, fr.head_id, d.due_date, d.gross from fin.fee_demand d where d.batch_id = b_id;
  update fin.fee_batch set payers = (select count(*) from fin.fee_demand where batch_id = b_id),
         total = (select coalesce(sum(net), 0) from fin.fee_demand where batch_id = b_id) where id = b_id;
  if p_post then perform fin._fee_post_batch(b_id); end if;
  perform set_config('fin.quiet', '', true);
  perform fin._log(p_org, 'batch', 'added', 'fee_batch', b_id::text, (select label from fin.fee_batch where id = b_id), null, null, null,
                   (select jsonb_build_object('kind', kind, 'payers', payers, 'total', total, 'posted', p_post) from fin.fee_batch where id = b_id));
  return b_id;
end $$;

-- A one-off charge (for instance a cheque bounce charge or a certificate fee) for one payer.
create or replace function fin.add_charge(p_org uuid, p_payer bigint, p_head bigint, p_amount numeric, p_label text default null, p_due date default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare b_id bigint; d_id bigint; v_date date := fin.today(); h fin.fee_head;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot add charges'; end if;
  select * into h from fin.fee_head where id = p_head and org_id = p_org and active;
  if not found or h.taxable then raise exception 'Choose an untaxed fee head'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount'; end if;
  perform fin._fee_lock_payer(p_org, p_payer);
  insert into fin.fee_batch (org_id, kind, label, run_on) values (p_org, 'charge', coalesce(p_label, h.name), v_date) returning id into b_id;
  insert into fin.fee_demand (org_id, batch_id, payer_id, kind, label, demand_date, due_date, gross)
  values (p_org, b_id, p_payer, 'charge', coalesce(p_label, h.name), v_date, coalesce(p_due, v_date), p_amount) returning id into d_id;
  insert into fin.fee_demand_line (org_id, demand_id, payer_id, head_id, due_date, gross)
  values (p_org, d_id, p_payer, p_head, coalesce(p_due, v_date), p_amount);
  perform fin._fee_post_batch(b_id);
  return d_id;
end $$;

-- ------------------------------------------------------------ collection
create or replace function fin.collect_fee(p_org uuid, p_payer bigint, p_amount numeric, p_mode text, p_date date default null,
    p_reference text default null, p_account bigint default null, p_cheque_no text default null, p_cheque_bank text default null,
    p_cheque_date date default null, p_counter text default null, p_lines bigint[] default null, p_narration text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare p fin.payer; fs fin.fee_settings; v_acc bigint; v_id bigint; v_no text; r_id bigint; v_date date := coalesce(p_date, fin.today());
        v_alloc numeric;
begin
  if not fin._fee_collect(p_org) then raise exception 'You cannot collect fees'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount received'; end if;
  if p_mode not in ('cash', 'cheque', 'dd', 'upi', 'neft', 'card', 'gateway') then raise exception 'Choose how the money came'; end if;
  if v_date > fin.today() then raise exception 'A receipt cannot be dated in the future'; end if;
  if not fin._fee_setup(p_org) and v_date <> fin.today() then raise exception 'Cashiers can only take receipts dated today'; end if;
  if p_mode in ('cheque', 'dd') and btrim(coalesce(p_cheque_no, '')) = '' then raise exception 'Enter the cheque or draft number'; end if;
  if p_mode in ('upi', 'neft', 'card', 'gateway') and btrim(coalesce(p_reference, '')) = '' then raise exception 'Enter the transaction reference'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  select * into fs from fin.fee_settings where org_id = p_org;
  if not found then raise exception 'Set up fees first'; end if;
  if exists (select 1 from fin.fee_day_close where org_id = p_org and cashier_id = auth.uid() and day = v_date and status = 'closed') then
    raise exception 'Your day for % is closed; ask the finance head to reopen it', to_char(v_date, 'DD Mon YYYY');
  end if;
  v_acc := coalesce(p_account, case when p_mode = 'cash' then fs.default_cash_account else fs.default_bank_account end);
  if v_acc is null or not exists (select 1 from fin.account a where a.id = v_acc and a.org_id = p_org and a.account_type in ('bank', 'cash') and a.active) then
    raise exception 'Choose the % account', case when p_mode = 'cash' then 'cash' else 'bank' end;
  end if;
  if p_mode = 'cash' and not exists (select 1 from fin.account where id = v_acc and account_type = 'cash') then raise exception 'Cash goes to a cash account'; end if;

  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, reference, narration)
  values (p_org, 'receipt', v_date, p.party_id, v_acc, p_amount, left(coalesce(p_reference, p_cheque_no), 80),
          left('Fee receipt ' || p.name || ' ' || p.admission_no || coalesce(' ' || p_narration, ''), 500)) returning id into v_id;
  perform set_config('fin.cashier_post', '1', true);
  v_no := fin.post_voucher(v_id);
  perform set_config('fin.cashier_post', '', true);
  if v_no is null or v_no like 'pending:%' then raise exception 'The receipt could not be posted'; end if;
  insert into fin.fee_receipt (org_id, payer_id, voucher_id, number, receipt_date, amount, mode, reference, account_id, counter, narration)
  values (p_org, p_payer, v_id, v_no, v_date, p_amount, p_mode, coalesce(p_reference, p_cheque_no), v_acc, left(p_counter, 40), left(p_narration, 300))
  returning id into r_id;
  v_alloc := fin._fee_alloc(r_id, p_amount, p_lines);
  if p_mode in ('cheque', 'dd') then
    insert into fin.fee_cheque (org_id, receipt_id, cheque_no, bank, cheque_date) values (p_org, r_id, btrim(p_cheque_no), left(p_cheque_bank, 80), p_cheque_date);
  end if;
  return r_id;
end $$;

-- Use a payer's advance (earlier overpayment) against what is now due.
create or replace function fin.apply_advance(p_org uuid, p_payer bigint) returns numeric
language plpgsql security definer set search_path = '' as $$
declare r record; v_total numeric := 0;
begin
  if not fin._fee_collect(p_org) then raise exception 'You cannot do this'; end if;
  perform fin._fee_lock_payer(p_org, p_payer);
  for r in select id, advance from fin.fee_receipt where org_id = p_org and payer_id = p_payer and status = 'posted' and advance > 0 order by receipt_date, id loop
    v_total := v_total + fin._fee_alloc(r.id, r.advance);
  end loop;
  return v_total;
end $$;

-- ------------------------------------------------------------ cheques
create or replace function fin.cheque_move(p_cheque bigint, p_status text, p_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare c fin.fee_cheque;
begin
  select * into c from fin.fee_cheque where id = p_cheque for update;
  if not found then raise exception 'Cheque not found'; end if;
  if not fin._fee_setup(c.org_id) then raise exception 'You cannot change cheque status'; end if;
  if p_status = 'deposited' and c.status = 'received' then
    update fin.fee_cheque set status = 'deposited', deposited_on = coalesce(p_on, fin.today()) where id = p_cheque;
  elsif p_status = 'cleared' and c.status in ('received', 'deposited') then
    update fin.fee_cheque set status = 'cleared', cleared_on = coalesce(p_on, fin.today()) where id = p_cheque;
  else raise exception 'A % cheque cannot move to %', c.status, p_status; end if;
end $$;

-- The bank returned the cheque: the receipt is cancelled (ledger reversed), the dues come back, and a charge may be raised.
create or replace function fin.cheque_bounce(p_cheque bigint, p_reason text, p_charge numeric default 0, p_charge_head bigint default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c fin.fee_cheque; r fin.fee_receipt;
begin
  select * into c from fin.fee_cheque where id = p_cheque for update;
  if not found then raise exception 'Cheque not found'; end if;
  if not fin._fee_setup(c.org_id) then raise exception 'You cannot record a bounce'; end if;
  if c.status in ('cleared', 'bounced') then raise exception 'This cheque is already %', c.status; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Enter the reason the bank gave'; end if;
  select * into r from fin.fee_receipt where id = c.receipt_id for update;
  perform fin._fee_lock_payer(r.org_id, r.payer_id);
  if r.adv_refunded > 0 then raise exception 'Part of this receipt was refunded as advance; cancel that first'; end if;
  perform set_config('fin.fee_cancel', '1', true);
  perform fin.cancel_voucher(r.voucher_id);
  perform set_config('fin.fee_cancel', '', true);
  perform fin._fee_unalloc(r.id);
  update fin.fee_receipt set status = 'bounced', allocated = 0 where id = r.id;
  update fin.fee_cheque set status = 'bounced', bounced_on = fin.today(), bounce_reason = left(p_reason, 200), bounce_charge = coalesce(p_charge, 0) where id = p_cheque;
  if coalesce(p_charge, 0) > 0 then
    if p_charge_head is null then raise exception 'Choose the head for the bounce charge'; end if;
    perform fin.add_charge(r.org_id, r.payer_id, p_charge_head, p_charge, 'Cheque bounce charge ' || c.cheque_no);
  end if;
end $$;

-- ------------------------------------------------------------ waivers, refunds, cancellations
-- Each of the three below follows the approval rule: the first call by the maker asks (returns the approval id, nothing
-- changes); once a different person has approved, the maker repeats the call and it is carried out (returns null).

create or replace function fin.fee_waive(p_org uuid, p_demand bigint, p_amount numeric, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare d fin.fee_demand; p fin.payer; s fin.settings; fs fin.fee_settings; v_id bigint; v_ap bigint;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot waive fees'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount to waive'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it is waived'; end if;
  select * into d from fin.fee_demand where id = p_demand and org_id = p_org and status = 'open' for update;
  if not found then raise exception 'That demand is not open'; end if;
  if p_amount > d.net - d.paid then raise exception 'Waiver is more than the % still due', d.net - d.paid; end if;
  p := fin._fee_lock_payer(p_org, d.payer_id);
  v_ap := fin.approval_request(p_org, 'fine_waiver', 'waiver:' || p_demand, p_amount,
            'Waive ' || p_amount || ' of ' || d.label || ' for ' || p.name || ' (' || p.admission_no || '): ' || left(p_reason, 120),
            jsonb_build_object('demand_id', p_demand, 'amount', p_amount, 'reason', p_reason));
  if v_ap is not null then return v_ap; end if;
  select * into s from fin.settings where org_id = p_org;
  select * into fs from fin.fee_settings where org_id = p_org;
  if fs.concession_account is null or s.receivable_account is null then raise exception 'Set up fees first'; end if;
  with open as (select l.id, l.balance bal, sum(l.balance) over (order by l.id rows unbounded preceding) cum
                  from fin.fee_demand_line l where l.demand_id = p_demand and l.balance > 0),
  take as (select id, least(bal, greatest(0, p_amount - (cum - bal))) w from open)
  update fin.fee_demand_line l set waived = l.waived + t.w from take t where l.id = t.id and t.w > 0;
  perform fin._demand_refresh(array[p_demand]);
  v_id := fin._fee_journal(p_org, fin.today(), 'Fee waiver ' || p.name || ' ' || p.admission_no, jsonb_build_array(
    jsonb_build_object('account_id', fs.concession_account, 'debit', p_amount, 'memo', 'Waiver'),
    jsonb_build_object('account_id', s.receivable_account, 'party_id', p.party_id, 'credit', p_amount)));
  insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, amount, reason, voucher_id, approval_id, checker_id)
  select p_org, 'waiver', d.payer_id, p_demand, p_amount, btrim(p_reason), v_id, a.id, a.checker_id
    from (select 1) x left join lateral (select id, checker_id from fin.approval where org_id = p_org and kind = 'fine_waiver' and ref = 'waiver:' || p_demand
                                          order by id desc limit 1) a on true;
  return null;
end $$;

-- p_line null: refund the advance held; p_line set: return a refundable deposit.
create or replace function fin.fee_refund(p_org uuid, p_payer bigint, p_line bigint, p_amount numeric, p_account bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p fin.payer; s fin.settings; v_have numeric; v_id bigint; v_ap bigint; h fin.fee_head;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot refund'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Enter the amount'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it is refunded'; end if;
  if p_account is null or not exists (select 1 from fin.account where id = p_account and org_id = p_org and account_type in ('bank', 'cash') and active) then
    raise exception 'Choose the bank or cash account the money leaves from';
  end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  select * into s from fin.settings where org_id = p_org;
  if p_line is null then
    select coalesce(sum(advance), 0) into v_have from fin.fee_receipt where org_id = p_org and payer_id = p_payer and status = 'posted';
    if p_amount > v_have then raise exception 'Refund is more than the advance held (%)', v_have; end if;
  else
    select h2.* into h from fin.fee_demand_line l join fin.fee_head h2 on h2.id = l.head_id
     where l.id = p_line and l.org_id = p_org and l.payer_id = p_payer and h2.kind = 'deposit';
    if not found then raise exception 'That line is not a refundable deposit'; end if;
    select paid - refunded into v_have from fin.fee_demand_line where id = p_line for update;
    if p_amount > v_have then raise exception 'Return is more than the deposit held (%)', v_have; end if;
  end if;
  v_ap := fin.approval_request(p_org, 'refund', 'refund:' || p_payer || ':' || coalesce(p_line, 0), p_amount,
            case when p_line is null then 'Refund advance ' else 'Return deposit ' end || p_amount || ' to ' || p.name || ' (' || p.admission_no || '): ' || left(p_reason, 120),
            jsonb_build_object('payer_id', p_payer, 'line_id', p_line, 'amount', p_amount));
  if v_ap is not null then return v_ap; end if;
  if p_line is null then
    with open as (select id, advance bal, sum(advance) over (order by receipt_date, id rows unbounded preceding) cum
                    from fin.fee_receipt where org_id = p_org and payer_id = p_payer and status = 'posted' and advance > 0),
    take as (select id, least(bal, greatest(0, p_amount - (cum - bal))) x from open)
    update fin.fee_receipt r set adv_refunded = r.adv_refunded + t.x from take t where r.id = t.id and t.x > 0;
    v_id := fin._fee_journal(p_org, fin.today(), 'Fee refund ' || p.name || ' ' || p.admission_no, jsonb_build_array(
      jsonb_build_object('account_id', s.receivable_account, 'party_id', p.party_id, 'debit', p_amount, 'memo', 'Refund of advance'),
      jsonb_build_object('account_id', p_account, 'credit', p_amount)));
  else
    update fin.fee_demand_line set refunded = refunded + p_amount where id = p_line;
    v_id := fin._fee_journal(p_org, fin.today(), 'Deposit returned ' || p.name || ' ' || p.admission_no, jsonb_build_array(
      jsonb_build_object('account_id', h.account_id, 'debit', p_amount, 'memo', 'Deposit returned'),
      jsonb_build_object('account_id', p_account, 'credit', p_amount)));
  end if;
  insert into fin.fee_adjustment (org_id, kind, payer_id, line_id, amount, reason, account_id, voucher_id, approval_id, checker_id)
  select p_org, case when p_line is null then 'refund' else 'deposit_refund' end, p_payer, p_line, p_amount, btrim(p_reason), p_account, v_id, a.id, a.checker_id
    from (select 1) x left join lateral (select id, checker_id from fin.approval where org_id = p_org and kind = 'refund' and ref = 'refund:' || p_payer || ':' || coalesce(p_line, 0)
                                          order by id desc limit 1) a on true;
  return null;
end $$;

-- A cashier cannot cancel a receipt alone: the request is approved by someone else, then repeated. Numbers are kept.
create or replace function fin.fee_cancel_receipt(p_org uuid, p_receipt bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r fin.fee_receipt; v_ap bigint; p fin.payer;
begin
  if not fin._fee_collect(p_org) then raise exception 'You cannot cancel receipts'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the receipt is cancelled'; end if;
  select * into r from fin.fee_receipt where id = p_receipt and org_id = p_org for update;
  if not found or r.status <> 'posted' then raise exception 'That receipt is not valid any more'; end if;
  if not fin._fee_setup(p_org) and r.cashier_id is distinct from auth.uid() then raise exception 'You can only ask to cancel your own receipts'; end if;
  p := fin._fee_lock_payer(p_org, r.payer_id);
  if r.adv_refunded > 0 then raise exception 'Part of this receipt was refunded as advance; cancel that first'; end if;
  v_ap := fin.approval_request(p_org, 'receipt_cancel', 'receipt:' || p_receipt, r.amount,
            'Cancel receipt ' || r.number || ' of ' || r.amount || ' (' || p.name || '): ' || left(p_reason, 120),
            jsonb_build_object('receipt_id', p_receipt));
  if v_ap is not null then return v_ap; end if;
  perform set_config('fin.cashier_post', '1', true);
  perform set_config('fin.fee_cancel', '1', true);
  perform fin.cancel_voucher(r.voucher_id);
  perform set_config('fin.fee_cancel', '', true);
  perform set_config('fin.cashier_post', '', true);
  perform fin._fee_unalloc(r.id);
  update fin.fee_receipt set status = 'cancelled', allocated = 0, cancel_reason = btrim(p_reason) where id = r.id;
  update fin.fee_cheque set status = 'bounced', bounced_on = fin.today(), bounce_reason = 'Receipt cancelled' where receipt_id = r.id and status in ('received', 'deposited');
  insert into fin.fee_adjustment (org_id, kind, payer_id, receipt_id, amount, reason, voucher_id, approval_id, checker_id)
  select p_org, 'receipt_cancel', r.payer_id, r.id, r.amount, btrim(p_reason), r.voucher_id, a.id, a.checker_id
    from (select 1) x left join lateral (select id, checker_id from fin.approval where org_id = p_org and kind = 'receipt_cancel' and ref = 'receipt:' || p_receipt
                                          order by id desc limit 1) a on true;
  return null;
end $$;

-- ------------------------------------------------------------ cashier day-close
create or replace function fin.day_close(p_org uuid, p_day date, p_counted numeric, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_cash numeric; v_other numeric; v_n integer; v_id bigint;
begin
  if not fin._fee_collect(p_org) then raise exception 'You cannot close a collection day'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the cash counted'; end if;
  if p_day > fin.today() then raise exception 'That day has not happened yet'; end if;
  select coalesce(sum(amount) filter (where mode = 'cash'), 0), coalesce(sum(amount) filter (where mode <> 'cash'), 0), count(*)
    into v_cash, v_other, v_n
    from fin.fee_receipt where org_id = p_org and cashier_id = auth.uid() and receipt_date = p_day and status = 'posted';
  insert into fin.fee_day_close (org_id, cashier_id, day, system_cash, system_other, receipts, counted_cash, note)
  values (p_org, auth.uid(), p_day, v_cash, v_other, v_n, p_counted, left(p_note, 300))
  on conflict (org_id, cashier_id, day) do update set system_cash = excluded.system_cash, system_other = excluded.system_other,
    receipts = excluded.receipts, counted_cash = excluded.counted_cash, note = excluded.note, status = 'closed', closed_at = now(),
    reopened_by = null, reopen_reason = null
    where fin.fee_day_close.status = 'reopened'
  returning id into v_id;
  if v_id is null then raise exception 'This day is already closed'; end if;
  return v_id;
end $$;

create or replace function fin.day_reopen(p_close bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare c fin.fee_day_close;
begin
  select * into c from fin.fee_day_close where id = p_close for update;
  if not found then raise exception 'Not found'; end if;
  if not fin._fee_approve(c.org_id) then raise exception 'Only the finance head can reopen a day'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Say why the day is reopened'; end if;
  update fin.fee_day_close set status = 'reopened', reopened_by = auth.uid(), reopen_reason = left(p_reason, 200) where id = p_close;
end $$;

-- ------------------------------------------------------------ guards
-- A fee receipt or fee journal is cancelled only by the fee functions (which also undo the fee books); cancelling it from
-- the generic voucher screens would leave the fee books and the ledger apart.
create index if not exists fee_demand_voucher on fin.fee_demand (voucher_id) where voucher_id is not null;
create index if not exists fee_adj_voucher on fin.fee_adjustment (voucher_id) where voucher_id is not null;
create or replace function fin._fee_voucher_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('fin.fee_cancel', true), '') = '1' then return new; end if;
  if exists (select 1 from fin.fee_receipt where voucher_id = new.id) or exists (select 1 from fin.fee_demand where voucher_id = new.id)
     or exists (select 1 from fin.fee_adjustment where voucher_id = new.id) then
    raise exception 'This entry belongs to the fee books; cancel the receipt from Fees (it needs approval) instead';
  end if;
  return new;
end $$;
drop trigger if exists fee_voucher_guard on fin.voucher;
create trigger fee_voucher_guard before update on fin.voucher for each row
  when (old.status = 'posted' and new.status = 'cancelled') execute function fin._fee_voucher_guard();

-- A concession rule used by anyone cannot be loosened afterwards.
create or replace function fin._concession_rule_freeze() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from fin.payer_concession where rule_id = old.id)
     and (new.pct is distinct from old.pct or new.flat is distinct from old.flat or new.head_id is distinct from old.head_id
          or new.approval_needed is distinct from old.approval_needed) then
    raise exception 'This concession is already given to payers; add a new rule instead of changing it';
  end if;
  return new;
end $$;
drop trigger if exists concession_rule_freeze on fin.concession_rule;
create trigger concession_rule_freeze before update on fin.concession_rule for each row execute function fin._concession_rule_freeze();

-- ------------------------------------------------------------ row security
do $$
declare t text;
begin
  foreach t in array array['fee_settings', 'fee_head', 'fee_structure', 'fee_structure_line', 'fee_instalment', 'payer', 'concession_rule',
      'payer_concession', 'fine_rule', 'fee_batch', 'fee_demand', 'fee_demand_line', 'fee_receipt', 'fee_receipt_alloc', 'fee_cheque',
      'fee_adjustment', 'fee_day_close'] loop
    execute format('alter table fin.%I enable row level security', t);
  end loop;
  -- everyone who works with fees reads the masters, payers and demands
  foreach t in array array['fee_settings', 'fee_head', 'fee_structure', 'fee_structure_line', 'fee_instalment', 'payer', 'concession_rule',
      'payer_concession', 'fine_rule', 'fee_batch', 'fee_demand', 'fee_demand_line'] loop
    execute format('drop policy if exists %1$s_read on fin.%1$s', t);
    execute format('create policy %1$s_read on fin.%1$s for select to authenticated using (fin._fee_read(org_id))', t);
  end loop;
  -- masters are kept by finance staff directly; everything that moves money goes through functions
  foreach t in array array['fee_settings', 'fee_head', 'fee_structure', 'fee_structure_line', 'fee_instalment', 'concession_rule', 'fine_rule'] loop
    execute format('drop policy if exists %1$s_write on fin.%1$s', t);
    execute format('create policy %1$s_write on fin.%1$s for all to authenticated using (fin._fee_setup(org_id)) with check (fin._fee_setup(org_id))', t);
  end loop;
end $$;
-- concession rules decide who gets money off: finance heads only
drop policy if exists concession_rule_write on fin.concession_rule;
create policy concession_rule_write on fin.concession_rule for all to authenticated
  using (fin.has_role(org_id, 'finance_head')) with check (fin.has_role(org_id, 'finance_head'));
drop policy if exists payer_write on fin.payer;
create policy payer_write on fin.payer for update to authenticated using (fin._fee_setup(org_id)) with check (fin._fee_setup(org_id));

-- a cashier sees the receipts they took; finance staff see all
drop policy if exists fee_receipt_read on fin.fee_receipt;
create policy fee_receipt_read on fin.fee_receipt for select to authenticated
  using (fin._fee_all(org_id) or (fin.has_role(org_id, 'cashier') and coalesce(cashier_id = auth.uid(), false)));
drop policy if exists fee_alloc_read on fin.fee_receipt_alloc;
create policy fee_alloc_read on fin.fee_receipt_alloc for select to authenticated
  using (fin._fee_all(org_id) or exists (select 1 from fin.fee_receipt r where r.id = receipt_id and fin.has_role(r.org_id, 'cashier') and coalesce(r.cashier_id = auth.uid(), false)));
drop policy if exists fee_cheque_read on fin.fee_cheque;
create policy fee_cheque_read on fin.fee_cheque for select to authenticated
  using (fin._fee_all(org_id) or exists (select 1 from fin.fee_receipt r where r.id = receipt_id and fin.has_role(r.org_id, 'cashier') and coalesce(r.cashier_id = auth.uid(), false)));
drop policy if exists fee_adjustment_read on fin.fee_adjustment;
create policy fee_adjustment_read on fin.fee_adjustment for select to authenticated
  using (fin._fee_all(org_id) or fin._fee_approve(org_id) or coalesce(maker_id = auth.uid(), false));
drop policy if exists fee_day_close_read on fin.fee_day_close;
create policy fee_day_close_read on fin.fee_day_close for select to authenticated
  using (fin._fee_all(org_id) or fin._fee_approve(org_id) or coalesce(cashier_id = auth.uid(), false));

-- ------------------------------------------------------------ grants
revoke all on fin.fee_settings, fin.fee_head, fin.fee_structure, fin.fee_structure_line, fin.fee_instalment, fin.payer, fin.concession_rule,
  fin.payer_concession, fin.fine_rule, fin.fee_batch, fin.fee_demand, fin.fee_demand_line, fin.fee_receipt, fin.fee_receipt_alloc,
  fin.fee_cheque, fin.fee_adjustment, fin.fee_day_close from public, anon, authenticated;
grant select on fin.fee_settings, fin.fee_head, fin.fee_structure, fin.fee_structure_line, fin.fee_instalment, fin.payer, fin.concession_rule,
  fin.payer_concession, fin.fine_rule, fin.fee_batch, fin.fee_demand, fin.fee_demand_line, fin.fee_receipt, fin.fee_receipt_alloc,
  fin.fee_cheque, fin.fee_adjustment, fin.fee_day_close to authenticated;
grant insert, update, delete on fin.fee_settings, fin.fee_head, fin.fee_structure, fin.fee_structure_line, fin.fee_instalment,
  fin.concession_rule, fin.fine_rule to authenticated;
grant update (class_key, section, category, guardian_name, phone, email, status) on fin.payer to authenticated;
grant all on fin.fee_settings, fin.fee_head, fin.fee_structure, fin.fee_structure_line, fin.fee_instalment, fin.payer, fin.concession_rule,
  fin.payer_concession, fin.fine_rule, fin.fee_batch, fin.fee_demand, fin.fee_demand_line, fin.fee_receipt, fin.fee_receipt_alloc,
  fin.fee_cheque, fin.fee_adjustment, fin.fee_day_close to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin._fee_all(uuid), fin._fee_read(uuid), fin._fee_setup(uuid), fin._fee_collect(uuid), fin._fee_approve(uuid),
  fin._fee_journal(uuid, date, text, jsonb), fin._demand_refresh(bigint[]), fin._fee_post_batch(bigint, integer), fin._fee_alloc(bigint, numeric, bigint[]),
  fin._fee_unalloc(bigint), fin._fee_lock_payer(uuid, bigint), fin._fee_voucher_guard(), fin._concession_rule_freeze() from public, anon, authenticated;
-- row policies call these as the signed-in user
grant execute on function fin._fee_all(uuid), fin._fee_read(uuid), fin._fee_setup(uuid), fin._fee_approve(uuid) to authenticated, service_role;
revoke all on function fin.fee_caps(uuid), fin.fee_setup(uuid), fin.add_payers(uuid, jsonb), fin.assign_concession(uuid, bigint, bigint, text),
  fin.end_concession(bigint), fin.generate_demands(uuid, bigint, smallint, date, bigint[], boolean),
  fin.assess_fines(uuid, bigint, date, boolean), fin.add_charge(uuid, bigint, bigint, numeric, text, date), fin.fee_post_pending(uuid, bigint, integer),
  fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text), fin.apply_advance(uuid, bigint),
  fin.cheque_move(bigint, text, date), fin.cheque_bounce(bigint, text, numeric, bigint),
  fin.fee_waive(uuid, bigint, numeric, text), fin.fee_refund(uuid, bigint, bigint, numeric, bigint, text), fin.fee_cancel_receipt(uuid, bigint, text),
  fin.day_close(uuid, date, numeric, text), fin.day_reopen(bigint, text) from public, anon;
grant execute on function fin.fee_caps(uuid), fin.fee_setup(uuid), fin.add_payers(uuid, jsonb), fin.assign_concession(uuid, bigint, bigint, text),
  fin.end_concession(bigint), fin.generate_demands(uuid, bigint, smallint, date, bigint[], boolean),
  fin.assess_fines(uuid, bigint, date, boolean), fin.add_charge(uuid, bigint, bigint, numeric, text, date), fin.fee_post_pending(uuid, bigint, integer),
  fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text), fin.apply_advance(uuid, bigint),
  fin.cheque_move(bigint, text, date), fin.cheque_bounce(bigint, text, numeric, bigint),
  fin.fee_waive(uuid, bigint, numeric, text), fin.fee_refund(uuid, bigint, bigint, numeric, bigint, text), fin.fee_cancel_receipt(uuid, bigint, text),
  fin.day_close(uuid, date, numeric, text), fin.day_reopen(bigint, text) to authenticated, service_role;

-- Foreign keys follow the package-wide rule: checked at save time, so an organisation cascades cleanly.
do $fix$
declare c record;
begin
  for c in select conrelid::regclass as t, conname, pg_get_constraintdef(oid) as def
           from pg_constraint where connamespace = 'fin'::regnamespace and contype = 'f' and confdeltype = 'r'
             and conrelid::regclass::text in ('fin.fee_head','fin.fee_structure_line','fin.payer','fin.concession_rule','fin.payer_concession','fin.fine_rule','fin.fee_demand','fin.fee_demand_line','fin.fee_receipt','fin.fee_receipt_alloc','fin.fee_cheque','fin.fee_adjustment') loop
    execute format('alter table %s drop constraint %I, add constraint %I %s', c.t, c.conname, c.conname, replace(c.def, ' ON DELETE RESTRICT', ''));
  end loop;
  for c in select conrelid::regclass as t, conname
           from pg_constraint where connamespace = 'fin'::regnamespace and contype = 'f' and confdeltype = 'a' and not condeferrable
             and (conrelid::regclass::text like 'fin.fee\_%' or conrelid::regclass::text in ('fin.payer','fin.concession_rule','fin.payer_concession','fin.fine_rule')) loop
    execute format('alter table %s alter constraint %I deferrable initially deferred', c.t, c.conname);
  end loop;
end $fix$;

commit;
