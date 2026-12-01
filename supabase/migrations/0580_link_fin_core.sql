-- 0580 Money links into Finance, part 1 (LINK-C): the shared Finance side every money link posts through.
--
--   core.link_fin_route     which Finance books receive a source (a CampusTwin campus 'school:<id>' or a product organisation
--                           'org:<uuid>'). Needed only when the institution has more than one set of Finance books (trust + school).
--   core.link_fin_voucher   one row per Finance voucher a link made (source row + part -> voucher). Idempotency and reconciliation.
--   core.link_fin_party     source person / vendor -> Finance party (students, guardians, vendors), per Finance books.
--   core.link_fin_asset     Operations asset <-> Finance fixed asset (0584 fills it).
--   fin.link_map            per Finance books: which ledger (and cost centre, GST rate) each source key posts to. Unmapped keys use
--                           the default chart code the link names; a key with no default and no mapping fails with a clear reason.
--   fin.link_post(...)      THE posting path for every money link: checks the books are writable and the period is open (refuses
--                           with a clear reason, so the event retries and then dead-letters), makes the voucher as a draft, then
--                           either posts it through fin.post_voucher (locks, budget stop, numbering, GL, audit) or, when Finance's
--                           approval rule says a person must check it (payments over the limit, journals the owner holds, bank
--                           credits counted as payments, same party same day added up exactly like fin.post_voucher), leaves the
--                           draft "waiting for approval": a Finance accountant posts it, which raises the normal approval request.
--   fin.link_reverse(...)   reverses every posted voucher of a source row with an opposite journal on the reversal date.
--   Screens (Finance -> Settings -> Linked postings): fin.link_overview, fin.link_map_keys / fin.link_map_set, fin.link_route_set,
--   fin.link_postings, fin.link_retry. Dead letters of money links show here and in the console (Product links).
-- Idempotent. Needs 0560-0565 and Finance 0324-0385.
begin;

-- ------------------------------------------------------------ link tables (core)
-- org_id is the Finance books' organisation on purpose: the Finance demo rebuild clears every core table with org_id.
create table if not exists core.link_fin_route (
  account_id uuid not null references core.institution_account(id) on delete cascade,
  source_ref text not null check (source_ref ~ '^(school:[0-9]+|org:[0-9a-f-]{36})$'),
  org_id     uuid not null references core.organisation(id) on delete cascade,
  set_by     uuid,
  set_at     timestamptz not null default now(),
  primary key (account_id, source_ref)
);
create index if not exists link_fin_route_org on core.link_fin_route (org_id);
alter table core.link_fin_route enable row level security;
revoke all on core.link_fin_route from public, anon, authenticated;
grant select on core.link_fin_route to service_role;

create table if not exists core.link_fin_voucher (
  id             bigint generated always as identity primary key,
  account_id     uuid not null references core.institution_account(id) on delete cascade,
  org_id         uuid not null references core.organisation(id) on delete cascade,     -- the Finance books
  link_key       text not null references core.link_def(key) on update cascade on delete cascade,
  source_product text not null,
  source_kind    text not null check (source_kind ~ '^[a-z][a-z0-9_]{1,40}$'),
  source_id      text not null check (char_length(source_id) between 1 and 80),
  part           text not null check (char_length(part) between 1 and 60),
  school_id      bigint,
  event_id       bigint,
  voucher_id     bigint not null,
  kind           text not null,
  measure        text not null default 'amount',      -- billed / collected / refunded / salary / paid / challan / bill / fine / repair / reversal
  amount         numeric(15,2) not null,              -- signed for reconciliation (a reversal is negative)
  doc_date       date not null,
  state          text not null check (state in ('posted', 'waiting_approval', 'held')),
  note           text,
  created_at     timestamptz not null default now(),
  unique (org_id, link_key, source_kind, source_id, part)
);
create index if not exists link_fin_voucher_src on core.link_fin_voucher (link_key, source_kind, source_id);
create index if not exists link_fin_voucher_acc on core.link_fin_voucher (account_id, link_key, doc_date);
create index if not exists link_fin_voucher_v on core.link_fin_voucher (voucher_id);
alter table core.link_fin_voucher enable row level security;
revoke all on core.link_fin_voucher from public, anon, authenticated;
grant select on core.link_fin_voucher to service_role;

create table if not exists core.link_fin_party (
  account_id uuid not null references core.institution_account(id) on delete cascade,
  org_id     uuid not null references core.organisation(id) on delete cascade,
  source_ref text not null check (char_length(source_ref) between 3 and 200),
  party_id   bigint not null,
  created_at timestamptz not null default now(),
  primary key (org_id, source_ref)
);
alter table core.link_fin_party enable row level security;
revoke all on core.link_fin_party from public, anon, authenticated;
grant select on core.link_fin_party to service_role;

create table if not exists core.link_fin_asset (
  id            bigint generated always as identity primary key,
  account_id    uuid not null references core.institution_account(id) on delete cascade,
  org_id        uuid not null references core.organisation(id) on delete cascade,   -- the Finance books
  school_id     bigint not null,
  ops_asset_id  bigint not null,
  fin_asset_id  bigint,                                  -- null = a proposal ("asset draft") waiting in Finance
  status        text not null default 'proposed' check (status in ('proposed', 'linked', 'dismissed')),
  proposed_cost numeric(15,2),
  note          text,
  decided_by    uuid,
  decided_at    timestamptz,
  created_at    timestamptz not null default now(),
  unique (org_id, ops_asset_id)
);
create unique index if not exists link_fin_asset_fin on core.link_fin_asset (org_id, fin_asset_id) where fin_asset_id is not null;
alter table core.link_fin_asset enable row level security;
revoke all on core.link_fin_asset from public, anon, authenticated;
grant select on core.link_fin_asset to service_role;

-- ------------------------------------------------------------ ledger map (Finance)
create table if not exists fin.link_map (
  org_id         uuid not null references core.organisation(id) on delete cascade,
  link_key       text not null check (link_key ~ '^[a-z][a-z0-9_]{2,60}$'),
  source_key     text not null check (char_length(source_key) between 1 and 120),
  account_id     bigint,
  cost_centre_id bigint,
  tax_rate       numeric(5,2) check (tax_rate is null or tax_rate in (0, 0.25, 3, 5, 12, 18, 28, 40)),
  updated_by     uuid,
  updated_at     timestamptz not null default now(),
  primary key (org_id, link_key, source_key),
  foreign key (org_id, account_id) references fin.account (org_id, id) on delete cascade,
  foreign key (org_id, cost_centre_id) references fin.cost_centre (org_id, id) on delete set null (cost_centre_id)
);
alter table fin.link_map enable row level security;
drop policy if exists link_map_read on fin.link_map;
create policy link_map_read on fin.link_map for select to authenticated using (fin.has_role(org_id, 'viewer'));
revoke all on fin.link_map from public, anon;
grant select on fin.link_map to authenticated;
select fin.audit_attach('fin.link_map');
select fin.attach_write_guard('fin.link_map');

-- ------------------------------------------------------------ resolving the Finance books for a source
create or replace function core.link_fin_org(p_account uuid, p_source_ref text) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.org_id from core.link_fin_route r
      where r.account_id = p_account and r.source_ref = p_source_ref
        and r.org_id in (select core.account_orgs(p_account, 'finance'))),
    (select min(x::text)::uuid from core.account_orgs(p_account, 'finance') x
      having count(*) = 1))
$$;

-- The Finance books a handler posts into: only orgs of the event's own account (isolation). Null when the account has no
-- Finance books (the handler skips). Several books and no route: a clear reason (the event retries, then dead-letters).
create or replace function fin._link_books(p_event core.link_event, p_source_ref text, p_label text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid; n int;
begin
  v := core.link_fin_org(p_event.account_id, p_source_ref);
  if v is not null then return v; end if;
  select count(*) into n from core.account_orgs(p_event.account_id, 'finance');
  if n = 0 then return null; end if;
  raise exception 'This institution keeps % sets of Finance books. Choose which books receive % in Finance > Settings > Linked postings, then press Retry.', n, coalesce(p_label, p_source_ref);
end $$;

-- A source name for messages and screens.
create or replace function core.link_fin_source_name(p_source_ref text) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_source_ref like 'school:%' then (select s.name from public.school s where s.id = substr(p_source_ref, 8)::bigint)
              when p_source_ref like 'org:%' then (select o.name from core.organisation o where o.id::text = substr(p_source_ref, 5)) end
$$;

-- ------------------------------------------------------------ ledgers, cost centres, parties
-- The mapped ledger for a key, else the default chart code, else a clear reason. Every id is checked to be in these books.
create or replace function fin._link_acct(p_org uuid, p_link text, p_key text, p_default_code text, p_label text) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare v bigint;
begin
  select m.account_id into v from fin.link_map m join fin.account a on a.id = m.account_id and a.org_id = p_org and a.active and not a.is_group
   where m.org_id = p_org and m.link_key = p_link and m.source_key = p_key;
  if v is null and p_default_code is not null then
    select a.id into v from fin.account a where a.org_id = p_org and a.code = p_default_code and a.active and not a.is_group;
  end if;
  if v is null then
    raise exception 'No ledger for "%" in these Finance books. Map it in Finance > Settings > Linked postings, then press Retry.', coalesce(p_label, p_key);
  end if;
  return v;
end $$;

create or replace function fin._link_cc(p_org uuid, p_link text, p_key text, p_name text) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.cost_centre_id from fin.link_map m join fin.cost_centre c on c.id = m.cost_centre_id and c.org_id = p_org and c.active
      where m.org_id = p_org and m.link_key = p_link and m.source_key = p_key),
    (select min(c.id) from fin.cost_centre c where c.org_id = p_org and c.active and p_name is not null
        and (lower(c.name) = lower(btrim(p_name)) or lower(c.code) = lower(btrim(p_name)))))
$$;

create or replace function fin._link_tax(p_org uuid, p_link text, p_key text) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.tax_rate from fin.link_map m where m.org_id = p_org and m.link_key = p_link and m.source_key = p_key), 0)
$$;

-- Find or make the Finance party for a source person or vendor. Names are unique in a set of books; student names carry the
-- admission number so two students of the same name stay apart.
create or replace function fin._link_party(p_account uuid, p_org uuid, p_ref text, p_name text, p_kind text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint; v_name text := left(btrim(coalesce(nullif(btrim(p_name), ''), p_ref)), 160); v_kind text;
begin
  select l.party_id into v from core.link_fin_party l join fin.party p on p.id = l.party_id and p.org_id = p_org
   where l.org_id = p_org and l.source_ref = p_ref;
  if v is not null then return v; end if;
  select p.id, p.kind into v, v_kind from fin.party p where p.org_id = p_org and lower(p.name) = lower(v_name);
  if v is null then
    insert into fin.party (org_id, kind, name) values (p_org, p_kind, v_name) returning id into v;
  elsif v_kind <> p_kind and v_kind <> 'both' then
    update fin.party set kind = 'both' where id = v and org_id = p_org;
  end if;
  insert into core.link_fin_party (account_id, org_id, source_ref, party_id) values (p_account, p_org, p_ref, v)
  on conflict (org_id, source_ref) do update set party_id = excluded.party_id;
  return v;
end $$;

-- ------------------------------------------------------------ approvals (the same rule fin.post_voucher applies)
-- Null when the voucher may post now; else the approval kind it needs. Payments: this one plus the party's posted payments of the
-- same day. Journals: the journal rule on the debit total, and the payment rule on credits to bank and cash.
create or replace function fin._link_needs_approval(p_voucher bigint) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v fin.voucher; v_amt numeric; v_bank numeric;
begin
  select * into v from fin.voucher where id = p_voucher;
  if v.kind = 'payment' then
    v_amt := coalesce(v.amount, 0) + coalesce((select sum(p.amount) from fin.voucher p where p.org_id = v.org_id and p.kind = 'payment'
                                                and p.status = 'posted' and p.party_id = v.party_id and p.date = v.date), 0);
    if coalesce((select r.needed from fin._approval_rule(v.org_id, 'payment', v_amt) r), false) then return 'payment'; end if;
  elsif v.kind = 'journal' then
    v_amt := (select coalesce(sum(debit), 0) from fin.journal_line where voucher_id = v.id);
    v_bank := (select coalesce(sum(l.credit), 0) from fin.journal_line l join fin.account a on a.id = l.account_id
                where l.voucher_id = v.id and a.account_type in ('bank', 'cash'));
    if coalesce((select r.needed from fin._approval_rule(v.org_id, 'journal', v_amt) r), false) then return 'journal'; end if;
    if v_bank > 0 and coalesce((select r.needed from fin._approval_rule(v.org_id, 'payment', v_bank) r), false) then return 'payment'; end if;
  end if;
  return null;
end $$;

-- ------------------------------------------------------------ the posting path
-- p_doc: {kind, date, narration, reference, party_id, cash_account_id, amount, due_date,
--         lines: [{account_id, party_id, debit, credit, memo, cost_centre_id}]              (journal)
--         items: [{description, account_id, qty, rate, tax_rate, cost_centre_id}]         (sales_invoice, purchase_bill, credit_note, debit_note)
--         allocations: [{against_id, amount}]}                                           (receipt, payment, notes)
-- Idempotent on (books, link, source kind, source id, part): a second call returns the first voucher. A row whose voucher is gone
-- (a draft someone deleted, or a demo rebuild) is made again.
create or replace function fin.link_post(p_event core.link_event, p_org uuid, p_link text, p_source_kind text, p_source_id text,
                                         p_part text, p_measure text, p_signed numeric, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  x core.link_fin_voucher; v_id bigint; v_kind text := p_doc ->> 'kind'; v_date date := (p_doc ->> 'date')::date;
  v_ref text; v_res text; v_need text; v_state text; v_note text; v_st text; lk date; v_name text;
begin
  select * into x from core.link_fin_voucher
   where org_id = p_org and link_key = p_link and source_kind = p_source_kind and source_id = p_source_id and part = p_part;
  if found then
    if exists (select 1 from fin.voucher v where v.id = x.voucher_id and v.org_id = p_org) then
      return jsonb_build_object('voucher', x.voucher_id, 'state', x.state, 'again', true);
    end if;
    delete from core.link_fin_voucher where id = x.id;
  end if;
  if v_kind not in ('journal', 'sales_invoice', 'purchase_bill', 'credit_note', 'debit_note', 'receipt', 'payment') then
    raise exception 'link_post: unknown voucher kind %', v_kind;
  end if;
  if v_date is null then raise exception 'link_post: no date'; end if;
  select o.name into v_name from core.organisation o where o.id = p_org;

  -- read-only books (trial or plan ended) and closed periods are refused with a reason the console and Finance both show
  if not fin.writable(p_org) then
    raise exception 'The Finance books "%" are read-only (trial or plan ended). Nothing was posted; press Retry once the plan is active.', v_name;
  end if;
  if not exists (select 1 from fin.settings s where s.org_id = p_org) then
    raise exception 'The Finance books "%" are not set up yet. Finish Finance setup, then press Retry.', v_name;
  end if;
  select books_locked_until into lk from fin.settings where org_id = p_org;
  if lk is not null and v_date <= lk then
    raise exception 'The Finance books "%" are locked up to %, so this % dated % was not posted. Unlock the period in Finance (or post it by hand), then press Retry.',
      v_name, to_char(lk, 'DD Mon YYYY'), replace(v_kind, '_', ' '), to_char(v_date, 'DD Mon YYYY');
  end if;
  select status into v_st from fin.period where org_id = p_org and month = date_trunc('month', v_date)::date;
  if v_st is not null and v_st <> 'open' then
    raise exception 'The period % is % in the Finance books "%", so this % was not posted. Reopen the period in Finance, then press Retry.',
      to_char(v_date, 'Mon YYYY'), v_st, v_name, replace(v_kind, '_', ' ');
  end if;

  v_ref := left(p_link || ':' || p_source_kind || ':' || p_source_id || ':' || p_part, 120);
  insert into fin.voucher (org_id, kind, date, due_date, party_id, cash_account_id, amount, reference, narration, source_product, source_ref, cost_centre_id)
  values (p_org, v_kind, v_date, nullif(p_doc ->> 'due_date', '')::date, nullif(p_doc ->> 'party_id', '')::bigint,
          nullif(p_doc ->> 'cash_account_id', '')::bigint, nullif(p_doc ->> 'amount', '')::numeric,
          left(nullif(btrim(p_doc ->> 'reference'), ''), 80), left(nullif(btrim(p_doc ->> 'narration'), ''), 500),
          p_event.source_product, v_ref, nullif(p_doc ->> 'cost_centre_id', '')::bigint)
  returning id into v_id;
  if v_kind = 'journal' then
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo, cost_centre_id)
    select p_org, v_id, (row_number() over (order by o))::smallint, (l ->> 'account_id')::bigint, nullif(l ->> 'party_id', '')::bigint,
           round(coalesce((l ->> 'debit')::numeric, 0), 2), round(coalesce((l ->> 'credit')::numeric, 0), 2),
           left(nullif(btrim(l ->> 'memo'), ''), 200), nullif(l ->> 'cost_centre_id', '')::bigint
      from jsonb_array_elements(coalesce(p_doc -> 'lines', '[]')) with ordinality t(l, o)
     where round(coalesce((l ->> 'debit')::numeric, 0), 2) > 0 or round(coalesce((l ->> 'credit')::numeric, 0), 2) > 0;
  elsif v_kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then
    insert into fin.voucher_item (org_id, voucher_id, line_no, description, account_id, qty, rate, tax_rate, cost_centre_id)
    select p_org, v_id, (row_number() over (order by o))::smallint, left(coalesce(nullif(btrim(i ->> 'description'), ''), 'Item'), 300),
           (i ->> 'account_id')::bigint, coalesce((i ->> 'qty')::numeric, 1), round((i ->> 'rate')::numeric, 2),
           coalesce((i ->> 'tax_rate')::numeric, 0), nullif(i ->> 'cost_centre_id', '')::bigint
      from jsonb_array_elements(coalesce(p_doc -> 'items', '[]')) with ordinality t(i, o)
     where round((i ->> 'rate')::numeric, 2) > 0;
  end if;
  if jsonb_typeof(p_doc -> 'allocations') = 'array' then
    insert into fin.allocation (org_id, voucher_id, against_id, amount)
    select p_org, v_id, (a ->> 'against_id')::bigint, round((a ->> 'amount')::numeric, 2)
      from jsonb_array_elements(p_doc -> 'allocations') a
     where round((a ->> 'amount')::numeric, 2) > 0
       and exists (select 1 from fin.voucher t where t.id = (a ->> 'against_id')::bigint and t.org_id = p_org and t.status = 'posted');
  end if;

  v_need := fin._link_needs_approval(v_id);
  if v_need is not null then
    v_state := 'waiting_approval';
    v_note := 'Over the ' || v_need || ' approval limit: a Finance accountant posts this draft and an approver checks it.';
  else
    perform set_config('fin.system', '1', true);
    v_res := fin.post_voucher(v_id);
    perform set_config('fin.system', '', true);
    if exists (select 1 from fin.voucher where id = v_id and status = 'posted') then
      v_state := 'posted';
    else
      v_state := 'held';
      v_note := left(coalesce(v_res, 'Not posted'), 300);
    end if;
  end if;
  insert into core.link_fin_voucher (account_id, org_id, link_key, source_product, source_kind, source_id, part, school_id, event_id,
                                     voucher_id, kind, measure, amount, doc_date, state, note)
  values (p_event.account_id, p_org, p_link, p_event.source_product, p_source_kind, p_source_id, p_part, p_event.school_id, p_event.id,
          v_id, v_kind, coalesce(p_measure, 'amount'), coalesce(p_signed, 0), v_date, v_state, v_note);
  return jsonb_build_object('voucher', v_id, 'state', v_state, 'number', (select number from fin.voucher where id = v_id));
end $$;

-- Reverse every posted voucher a source row made (all parts not yet reversed) with opposite journals dated p_date.
-- A draft still waiting for approval is not touched: it is reported so the accountant deletes it.
create or replace function fin.link_reverse(p_event core.link_event, p_org uuid, p_link text, p_source_kind text, p_source_id text,
                                            p_date date, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x record; v_res jsonb; v_out jsonb := '[]'::jsonb; v_drafts jsonb := '[]'::jsonb; v_lines jsonb;
begin
  for x in
    select l.*, v.status vstatus, v.number vnumber from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.org_id = l.org_id
     where l.org_id = p_org and l.link_key = p_link and l.source_kind = p_source_kind and l.source_id = p_source_id
       and l.part not like 'rev:%' and l.measure <> 'reversal'
       and not exists (select 1 from core.link_fin_voucher r where r.org_id = l.org_id and r.link_key = l.link_key and r.source_kind = l.source_kind
                         and r.source_id = l.source_id and r.part = 'rev:' || l.part
                         and exists (select 1 from fin.voucher rv where rv.id = r.voucher_id))
     order by l.id
  loop
    if x.vstatus = 'draft' then
      v_drafts := v_drafts || to_jsonb(x.voucher_id);
      continue;
    end if;
    if x.vstatus <> 'posted' then continue; end if;
    select jsonb_agg(jsonb_build_object('account_id', g.account_id, 'party_id', g.party_id, 'debit', g.credit, 'credit', g.debit,
                                        'memo', 'Reversal', 'cost_centre_id', g.cost_centre_id) order by g.id)
      into v_lines from fin.gl_entry g where g.voucher_id = x.voucher_id and not g.is_reversal;
    v_res := fin.link_post(p_event, p_org, p_link, p_source_kind, p_source_id, 'rev:' || x.part, 'reversal', -x.amount,
      jsonb_build_object('kind', 'journal', 'date', p_date, 'reference', left('Reversal of ' || coalesce(x.vnumber, ''), 80),
                         'narration', left('Reversal of ' || coalesce(x.vnumber, '#' || x.voucher_id) || coalesce(': ' || p_reason, ''), 500),
                         'lines', v_lines));
    v_out := v_out || v_res;
  end loop;
  return jsonb_build_object('reversed', v_out, 'drafts_to_delete', v_drafts);
end $$;

-- ------------------------------------------------------------ screens (Finance > Settings > Linked postings)
create or replace function fin._link_manage(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(fin.has_role(p_org, 'finance_head'), false) or coalesce(fin.has_role(p_org, 'owner'), false)
$$;

-- The money links this product registers (0581-0584 add theirs to core.link_def; finance side only).
create or replace function fin._link_money_keys() returns text[]
language sql stable set search_path = '' as $$
  select array['campustwin_finance_fees', 'hr_finance_payroll', 'ops_finance_purchases', 'ops_finance_assets']
$$;

create or replace function fin.link_overview(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_keys text[] := fin._link_money_keys();
begin
  if not coalesce(fin.has_role(p_org, 'viewer'), false) then return null; end if;
  return jsonb_build_object(
    'org', p_org, 'account', v_acc, 'can_manage', fin._link_manage(p_org),
    'books', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) order by o.name)
                         from core.organisation o where o.id in (select core.account_orgs(v_acc, 'finance'))), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(jsonb_build_object('key', d.key, 'name', d.name, 'description', d.description,
                         'on', core.link_on(v_acc, d.key), 'settings', core.link_settings(v_acc, d.key)) order by d.sort, d.key)
                         from core.link_def d where d.key = any(v_keys)), '[]'::jsonb),
    -- every source in the account that can post money, and where it goes now
    'sources', coalesce((select jsonb_agg(jsonb_build_object('ref', s.ref, 'name', core.link_fin_source_name(s.ref), 'product', s.product,
                           'books', core.link_fin_org(v_acc, s.ref),
                           'books_name', (select o.name from core.organisation o where o.id = core.link_fin_org(v_acc, s.ref)),
                           'routed', exists (select 1 from core.link_fin_route r where r.account_id = v_acc and r.source_ref = s.ref)) order by s.product, s.ref)
                         from (select 'school:' || x as ref, 'campustwin' as product from core.account_schools(v_acc) x
                               union all select 'org:' || x, 'hr' from core.account_orgs(v_acc, 'hr') x) s), '[]'::jsonb),
    'counts', coalesce((select jsonb_object_agg(k, n) from (
                 select l.link_key || ':' || case when v.id is null then 'gone' when v.status = 'draft' then 'waiting' else v.status end as k, count(*) as n
                   from core.link_fin_voucher l left join fin.voucher v on v.id = l.voucher_id
                  where l.org_id = p_org group by 1) c), '{}'::jsonb),
    'waiting', coalesce((select jsonb_agg(w order by w ->> 'date', w ->> 'voucher') from (
                 select jsonb_build_object('voucher', v.id, 'kind', v.kind, 'date', v.date, 'link', l.link_key, 'source', l.source_kind || ' ' || l.source_id,
                                           'amount', abs(l.amount), 'narration', v.narration, 'note', l.note, 'state', l.state) w
                   from core.link_fin_voucher l join fin.voucher v on v.id = l.voucher_id and v.status = 'draft'
                  where l.org_id = p_org order by v.date, v.id limit 100) z), '[]'::jsonb),
    'failures', coalesce((select jsonb_agg(f order by (f ->> 'id')::bigint desc) from (
                 select jsonb_build_object('id', e.id, 'kind', e.kind, 'status', e.status, 'attempts', e.attempts, 'error', e.last_error,
                                           'created_at', e.created_at, 'next_try', e.next_try,
                                           'source', coalesce(core.link_fin_source_name('school:' || e.school_id), core.link_fin_source_name('org:' || e.org_id))) f
                   from core.link_event e
                  where e.account_id = v_acc and (e.status = 'dead' or (e.status = 'pending' and e.attempts > 0))
                    and exists (select 1 from core.link_handler h where h.event_kind = e.kind and h.target_product = 'finance' and h.link_key = any(v_keys))
                  order by e.id desc limit 100) z), '[]'::jsonb));
end $$;

-- Send a source's postings to these books (several books in one institution). Needs Finance head of these books, and of the
-- books it was going to before (so one set of books cannot take another's postings away).
create or replace function fin.link_route_set(p_org uuid, p_source_ref text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_acc uuid := core.account_of_org(p_org); v_prev uuid;
begin
  if not fin._link_manage(p_org) then return 'Only the Finance head can choose where linked postings go.'; end if;
  if p_org not in (select core.account_orgs(v_acc, 'finance')) then return 'These books are not part of an institution account.'; end if;
  if not (p_source_ref in (select 'school:' || x from core.account_schools(v_acc) x)
          or p_source_ref in (select 'org:' || x from core.account_orgs(v_acc, 'hr') x)) then
    return 'That campus or organisation is not in your institution.';
  end if;
  select org_id into v_prev from core.link_fin_route where account_id = v_acc and source_ref = p_source_ref;
  if v_prev is not null and v_prev <> p_org and not fin._link_manage(v_prev) then
    return 'It goes to other books now; the Finance head of those books must release it (or ask someone who heads both).';
  end if;
  insert into core.link_fin_route (account_id, source_ref, org_id, set_by) values (v_acc, p_source_ref, p_org, auth.uid())
  on conflict (account_id, source_ref) do update set org_id = excluded.org_id, set_by = excluded.set_by, set_at = now();
  perform fin._log(p_org, 'change', 'changed', 'link_route', p_source_ref, core.link_fin_source_name(p_source_ref), null, null, null,
                   jsonb_build_object('from', v_prev, 'to', p_org));
  return null;
end $$;

-- One ledger choice. Null account = back to the default. Only accounts and cost centres of these books.
create or replace function fin.link_map_set(p_org uuid, p_link text, p_key text, p_account bigint, p_cost_centre bigint default null,
                                            p_tax numeric default null) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not fin._link_manage(p_org) then return 'Only the Finance head can change the posting map.'; end if;
  if not (p_link = any(fin._link_money_keys())) then return 'Unknown link.'; end if;
  if p_key is null or char_length(p_key) not between 1 and 120 then return 'Unknown item.'; end if;
  if p_account is not null and not exists (select 1 from fin.account a where a.id = p_account and a.org_id = p_org and a.active and not a.is_group) then
    return 'Choose an active ledger of these books.';
  end if;
  if p_cost_centre is not null and not exists (select 1 from fin.cost_centre c where c.id = p_cost_centre and c.org_id = p_org and c.active) then
    return 'Choose an active cost centre of these books.';
  end if;
  if p_tax is not null and p_tax not in (0, 0.25, 3, 5, 12, 18, 28, 40) then return 'Choose a GST rate.'; end if;
  if p_account is null and p_cost_centre is null and p_tax is null then
    delete from fin.link_map where org_id = p_org and link_key = p_link and source_key = p_key;
  else
    insert into fin.link_map (org_id, link_key, source_key, account_id, cost_centre_id, tax_rate, updated_by)
    values (p_org, p_link, p_key, p_account, p_cost_centre, p_tax, auth.uid())
    on conflict (org_id, link_key, source_key) do update
      set account_id = excluded.account_id, cost_centre_id = excluded.cost_centre_id, tax_rate = excluded.tax_rate,
          updated_by = excluded.updated_by, updated_at = now();
  end if;
  return null;
end $$;

-- Postings a link made in these books (newest first).
create or replace function fin.link_postings(p_org uuid, p_link text default null, p_limit int default 50, p_offset int default 0) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not coalesce(fin.has_role(p_org, 'viewer'), false) then null else coalesce((
    select jsonb_agg(r order by (r ->> 'id')::bigint desc) from (
      select jsonb_build_object('id', l.id, 'link', l.link_key, 'source', l.source_kind, 'source_id', l.source_id, 'part', l.part,
               'school', core.link_fin_source_name('school:' || l.school_id), 'voucher', l.voucher_id, 'number', v.number, 'kind', l.kind,
               'measure', l.measure, 'amount', l.amount, 'date', l.doc_date,
               'state', case when v.id is null then 'gone' when v.status = 'draft' then l.state else v.status end,
               'note', l.note, 'narration', v.narration) r
        from core.link_fin_voucher l left join fin.voucher v on v.id = l.voucher_id
       where l.org_id = p_org and (p_link is null or l.link_key = p_link)
       order by l.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) z), '[]'::jsonb) end
$$;

-- Retry a failed money-link event of this institution from Finance (the console can too).
create or replace function fin.link_retry(p_org uuid, p_event bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not fin._link_manage(p_org) then return 'Only the Finance head can retry.'; end if;
  if not exists (select 1 from core.link_event e where e.id = p_event and e.account_id = core.account_of_org(p_org)
                   and exists (select 1 from core.link_handler h where h.event_kind = e.kind and h.target_product = 'finance'
                                 and h.link_key = any(fin._link_money_keys()))) then
    return 'Not found.';
  end if;
  select u.email into v_email from auth.users u where u.id = auth.uid();
  update core.link_event set status = 'pending', attempts = 0, next_try = now(), last_error = null, done_at = null
   where id = p_event and status in ('dead', 'pending');
  insert into core.audit_event (org_id, product_code, actor_user_id, actor_email, action, entity, entity_id, data)
  values (p_org, 'finance', auth.uid(), v_email, 'link.event_retry', 'link_event', p_event::text, jsonb_build_object('from', 'finance'));
  return null;
end $$;

revoke all on function core.link_fin_org(uuid, text), core.link_fin_source_name(text),
  fin._link_books(core.link_event, text, text), fin._link_acct(uuid, text, text, text, text), fin._link_cc(uuid, text, text, text),
  fin._link_tax(uuid, text, text), fin._link_party(uuid, uuid, text, text, text), fin._link_needs_approval(bigint),
  fin.link_post(core.link_event, uuid, text, text, text, text, text, numeric, jsonb),
  fin.link_reverse(core.link_event, uuid, text, text, text, date, text), fin._link_manage(uuid), fin._link_money_keys()
  from public, anon, authenticated, service_role;
revoke all on function fin.link_overview(uuid), fin.link_route_set(uuid, text), fin.link_map_set(uuid, text, text, bigint, bigint, numeric),
  fin.link_postings(uuid, text, int, int), fin.link_retry(uuid, bigint) from public, anon;
grant execute on function fin.link_overview(uuid), fin.link_route_set(uuid, text), fin.link_map_set(uuid, text, text, bigint, bigint, numeric),
  fin.link_postings(uuid, text, int, int), fin.link_retry(uuid, bigint) to authenticated;

commit;
notify pgrst, 'reload schema';
