-- 0861 Finance Basic, part 2 (fee-merge-plan.md gap G1 and section 3 items 5-6): the fee engine runs with the books OFF.
--
-- fin.books_on(org)   the books are on unless the org's Finance plan says books = false (fin.plan_books, 0860) or the org ran Finance
--                     Basic and has not started its books yet (fin.basic_org.books_started_on is null). Every paying or trial customer
--                     (plan books true, or no plan, and never Basic) is ON: for them every function below runs exactly as before; the
--                     changes are new branches taken only when books_on is false, added to the LIVE definitions by text replacement
--                     (each anchor must be found exactly once or the migration stops; the old lines are kept as they are).
-- Books off: no voucher, no journal line, no GL entry, no ledger account needed. fin.fee_head.account_id and fin.fee_receipt.voucher_id /
--   account_id may be null (a fee head still needs its account while the books are on: trigger, same error class as the old NOT NULL).
--   Receipts take numbers from their own series, fin.fee_receipt_series (per org, or per campus 'school:<id>' when a campus series exists;
--   prefix, 'fy' / 'calendar' / 'none' period, width; default R-2026-27-000001, the CampusTwin format, so the import continues it).
-- Fee functions branched (everything that reached the ledger):
--   fin._fee_journal            books off: returns null and writes nothing (the one posting path of demands, fines, charges, waivers,
--                               refunds, demand cancellations and scholarship credits)
--   fin._fee_post_batch         books off: batch totals only, no posting (generate_demands, assess_fines, add_charge, payer_transfer,
--                               fee_post_pending call it)
--   fin.fee_setup               books off: fee settings and the receipt series, no accounts
--   fin.collect_fee             books off: no receipt voucher, no bank / cash account; number from the series
--   fin.cheque_bounce, fin.fee_cancel_receipt   a receipt without a voucher is not reversed in the ledger; a receipt taken under Basic and
--                               cancelled after the books started is reversed against the brought-forward account (fin._fee_prebooks_reverse)
--   fin.fee_waive               books off: no fee accounts needed
--   fin.fee_refund              books off: no bank / cash account needed (also payer_left_settle 'refund', which calls it)
--   fin.fee_payer_statement     books off: the statement is built from the fee records (same running balance as the receivable ledger)
--   unchanged because they never touch the ledger or already follow the above: add_payers, assign_concession, end_concession,
--   generate_demands, assess_fines, add_charge, fee_post_pending, apply_advance, cheque_move, day_close, day_reopen, payer_update,
--   payer_mark_left / _fee_cancel_demands (reverses only demands that have a voucher), payer_reactivate, payer_left_summary,
--   payer_left_settle, payer_transfer, fee reports and reminders, scholarship_disburse (fin.scholarship_books_on now asks fin.books_on).
-- Defence in depth: fin.post_voucher refuses any voucher of an org whose books are off; fin._link_books skips books-off orgs (money links
--   never post into Finance Basic, and Basic orgs beside one set of books do not make the routing ambiguous); fin.po_books_on (0850, when
--   present) asks fin.books_on too.
-- fin.my_context gains books, books_plan, fees_ready (books on: = set_up, exactly as before; off: fee settings exist) and basic.
-- Upgrade, Basic -> full Finance (no data move): the plan moves to a paid one (0860 clears included_with), the chart is set up (fin.setup),
--   every fee head gets its account, then fin.fee_books_start(org, from_date[, account]) turns the books on and posts the fee position as
--   journals dated from_date: Dr fees receivable per payer (dues less advance; Cr where the advance is larger), Cr each deposit head's
--   account with the deposits still held or due, balanced against "Fees receivable brought forward" (3300, made under 3000 Equity, or the
--   account given; plan decision D3, a CA confirms). Demands still in force then carry the opening voucher, so a later cancellation,
--   waiver or scholarship credit goes through the books like any other; fin.fee_receivable_check is zero straight after.
-- Self-test: scripts/test-0861.sql runs the same fee flow with the books on and off, compares the fee results, proves the ledger is not
--   touched when off, then upgrades the Basic org and checks the opening. Needs 0860 (and 0324-0344, 0580). Idempotent.
begin;

create temp table _patched (sig regprocedure primary key) on commit drop;
create function pg_temp._patch(p_sig regprocedure, p_find text, p_repl text) returns void language plpgsql as $$
declare d text := replace(pg_get_functiondef(p_sig), E'\r', ''); n int;
begin
  if position(p_repl in d) > 0 then return; end if;                       -- already patched
  n := (length(d) - length(replace(d, p_find, ''))) / length(p_find);
  if n <> 1 then raise exception 'patch anchor for % found % times', p_sig, n; end if;
  -- a function edited in several steps is only whole after the last: each step is stored unchecked and all are checked at the end
  perform set_config('check_function_bodies', 'off', true);
  execute replace(d, p_find, p_repl);
  perform set_config('check_function_bodies', 'on', true);
  insert into pg_temp._patched values (p_sig) on conflict do nothing;
end $$;

-- ------------------------------------------------------------ 1. are the books on?
create or replace function fin.books_on(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select fin.plan_books(p_org)
     and not exists (select 1 from fin.basic_org b where b.org_id = p_org and b.books_started_on is null)
$$;

do $$
begin
  if to_regprocedure('fin.scholarship_books_on(uuid)') is not null then
    execute $f$create or replace function fin.scholarship_books_on(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $b$
  select fin.books_on(p_org)
     and exists (select 1 from fin.settings s join fin.fee_settings f on f.org_id = s.org_id
                  where s.org_id = p_org and s.receivable_account is not null and f.concession_account is not null)
$b$
$f$;
  end if;
  if to_regprocedure('fin.po_books_on(uuid)') is not null then
    execute $f$create or replace function fin.po_books_on(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $b$
  select fin.books_on(p_org) and exists (select 1 from fin.settings s where s.org_id = p_org)
$b$
$f$;
  end if;
end $$;

-- ------------------------------------------------------------ 2. tables
alter table fin.fee_head alter column account_id drop not null;
alter table fin.fee_receipt alter column voucher_id drop not null;
alter table fin.fee_receipt alter column account_id drop not null;

create or replace function fin._fee_head_account_need() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.account_id is null and fin.books_on(new.org_id) then
    raise exception 'Choose the account this fee head is credited to' using errcode = 'not_null_violation';
  end if;
  return new;
end $$;
drop trigger if exists fee_head_account_need on fin.fee_head;
create trigger fee_head_account_need before insert or update on fin.fee_head
  for each row execute function fin._fee_head_account_need();

create table if not exists fin.fee_receipt_series (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  scope      text not null default '' check (scope = '' or scope ~ '^school:[0-9]+$'),
  prefix     text not null default 'R-' check (char_length(prefix) between 1 and 20 and prefix !~ '\s'),
  period     text not null default 'fy' check (period in ('fy', 'calendar', 'none')),
  width      smallint not null default 6 check (width between 1 and 9),
  updated_at timestamptz not null default now(),
  primary key (org_id, scope)
);
create table if not exists fin.fee_receipt_counter (
  org_id     uuid not null references core.organisation(id) on delete cascade,
  scope      text not null default '',
  period_key text not null default '',
  last_no    bigint not null default 0 check (last_no >= 0),
  primary key (org_id, scope, period_key)
);
alter table fin.fee_receipt_series enable row level security;
alter table fin.fee_receipt_counter enable row level security;
drop policy if exists fee_receipt_series_read on fin.fee_receipt_series;
create policy fee_receipt_series_read on fin.fee_receipt_series for select to authenticated using (fin._fee_read(org_id));
drop policy if exists fee_receipt_series_write on fin.fee_receipt_series;
create policy fee_receipt_series_write on fin.fee_receipt_series for update to authenticated
  using (fin.has_role(org_id, 'finance_head')) with check (fin.has_role(org_id, 'finance_head'));
drop policy if exists fee_receipt_counter_read on fin.fee_receipt_counter;
create policy fee_receipt_counter_read on fin.fee_receipt_counter for select to authenticated using (fin._fee_all(org_id));
revoke all on fin.fee_receipt_series, fin.fee_receipt_counter from public, anon, authenticated;
grant select on fin.fee_receipt_series, fin.fee_receipt_counter to authenticated;
grant update (prefix, period, width) on fin.fee_receipt_series to authenticated;
grant all on fin.fee_receipt_series, fin.fee_receipt_counter to service_role;
do $$ declare t text; begin
  foreach t in array array['fee_receipt_series', 'fee_receipt_counter'] loop
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;

-- The next receipt number of a payer's series (the campus series when the payer has a campus that has its own series).
create or replace function fin._fee_receipt_next(p_org uuid, p_payer bigint, p_date date) returns text
language plpgsql security definer set search_path = '' as $$
declare v_scope text := ''; v_campus text; s fin.fee_receipt_series; v_key text; v_no bigint; v_num text;
begin
  select to_jsonb(p) ->> 'campus_school_id' into v_campus from fin.payer p where p.id = p_payer and p.org_id = p_org;
  if v_campus is not null and exists (select 1 from fin.fee_receipt_series x where x.org_id = p_org and x.scope = 'school:' || v_campus) then
    v_scope := 'school:' || v_campus;
  end if;
  insert into fin.fee_receipt_series (org_id, scope) values (p_org, v_scope) on conflict (org_id, scope) do nothing;
  select * into s from fin.fee_receipt_series where org_id = p_org and scope = v_scope;
  v_key := case s.period when 'fy' then fin.fy(p_date) when 'calendar' then to_char(p_date, 'YYYY') else '' end;
  loop
    insert into fin.fee_receipt_counter (org_id, scope, period_key, last_no) values (p_org, v_scope, v_key, 1)
    on conflict (org_id, scope, period_key) do update set last_no = fin.fee_receipt_counter.last_no + 1
    returning last_no into v_no;
    v_num := s.prefix || case when v_key <> '' then v_key || '-' else '' end
             || case when length(v_no::text) >= s.width then v_no::text else lpad(v_no::text, s.width, '0') end;
    exit when not exists (select 1 from fin.fee_receipt r where r.org_id = p_org and r.number = v_num);
  end loop;
  return v_num;
end $$;

-- ------------------------------------------------------------ 3. the fee functions
-- one posting path: nothing when the books are off
select pg_temp._patch('fin._fee_journal(uuid, date, text, jsonb)',
  E'begin\n  insert into fin.voucher (org_id, kind, date, narration) values (p_org, ''journal'', p_date, left(p_narr, 500)) returning id into v_id;\n',
  E'begin\n  if not fin.books_on(p_org) then return null; end if;   -- Finance Basic (0861): no books, no entry\n  insert into fin.voucher (org_id, kind, date, narration) values (p_org, ''journal'', p_date, left(p_narr, 500)) returning id into v_id;\n');

select pg_temp._patch('fin._fee_post_batch(bigint, integer)',
  E'  if s.receivable_account is null then raise exception ''Choose the receivable account in settings''; end if;\n',
  E'  if not fin.books_on(b.org_id) then   -- Finance Basic (0861): the demands carry no voucher; only the run''s totals\n'
  || E'    update fin.fee_batch set payers = (select count(distinct payer_id) from fin.fee_demand where batch_id = p_batch),\n'
  || E'           total = (select coalesce(sum(net), 0) from fin.fee_demand where batch_id = p_batch) where id = p_batch;\n'
  || E'    return 0;\n  end if;\n'
  || E'  if s.receivable_account is null then raise exception ''Choose the receivable account in settings''; end if;\n');

select pg_temp._patch('fin.fee_setup(uuid)',
  E'  if not exists (select 1 from fin.settings where org_id = p_org) then raise exception ''Set up the books first''; end if;\n',
  E'  if not fin.books_on(p_org) then   -- Finance Basic (0861): fee settings and the receipt series, no accounts\n'
  || E'    insert into fin.fee_settings (org_id, receipt_title) values (p_org, ''Fee receipt'') on conflict (org_id) do nothing;\n'
  || E'    insert into fin.fee_receipt_series (org_id) values (p_org) on conflict (org_id, scope) do nothing;\n'
  || E'    return;\n  end if;\n'
  || E'  if not exists (select 1 from fin.settings where org_id = p_org) then raise exception ''Set up the books first''; end if;\n');

select pg_temp._patch('fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text)',
  E'  v_acc := coalesce(p_account, case when p_mode = ''cash'' then fs.default_cash_account else fs.default_bank_account end);\n',
  E'  if fin.books_on(p_org) then   -- books on: exactly as before (0861)\n  v_acc := coalesce(p_account, case when p_mode = ''cash'' then fs.default_cash_account else fs.default_bank_account end);\n');
select pg_temp._patch('fin.collect_fee(uuid, bigint, numeric, text, date, text, bigint, text, text, date, text, bigint[], text)',
  E'  if v_no is null or v_no like ''pending:%'' then raise exception ''The receipt could not be posted''; end if;\n',
  E'  if v_no is null or v_no like ''pending:%'' then raise exception ''The receipt could not be posted''; end if;\n'
  || E'  else   -- Finance Basic (0861): no voucher and no bank or cash account; the receipt takes the next number of its series\n'
  || E'    v_acc := null; v_id := null;\n    v_no := fin._fee_receipt_next(p_org, p_payer, v_date);\n  end if;\n');

-- A receipt taken under Finance Basic and cancelled (or bounced) after the books started: its dues come back on the receivable, against
-- the account the brought-forward balances were set against (the receipt itself never reached these books).
create or replace function fin._fee_prebooks_reverse(p_receipt bigint, p_why text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r fin.fee_receipt; p fin.payer; s fin.settings; b fin.basic_org;
begin
  select * into r from fin.fee_receipt where id = p_receipt;
  select * into p from fin.payer where id = r.payer_id;
  select * into s from fin.settings where org_id = r.org_id;
  select * into b from fin.basic_org where org_id = r.org_id;
  if s.receivable_account is null or b.books_start_account is null then
    raise exception 'This receipt was taken before the books started and the books have no brought-forward account to reverse it against';
  end if;
  return fin._fee_journal(r.org_id, fin.today(),
    left(p_why || ': receipt ' || r.number || ' of ' || p.name || ' ' || p.admission_no || ' (taken before the books started)', 500),
    jsonb_build_array(
      jsonb_build_object('account_id', s.receivable_account, 'party_id', p.party_id, 'debit', r.amount, 'memo', 'Receipt before the books reversed'),
      jsonb_build_object('account_id', b.books_start_account, 'credit', r.amount, 'memo', 'Fees receivable brought forward')));
end $$;

select pg_temp._patch('fin.cheque_bounce(bigint, text, numeric, bigint)',
  E'  perform set_config(''fin.fee_cancel'', ''1'', true);\n  perform fin.cancel_voucher(r.voucher_id);\n  perform set_config(''fin.fee_cancel'', '''', true);\n',
  E'  if r.voucher_id is not null then\n'
  || E'  perform set_config(''fin.fee_cancel'', ''1'', true);\n  perform fin.cancel_voucher(r.voucher_id);\n  perform set_config(''fin.fee_cancel'', '''', true);\n'
  || E'  elsif fin.books_on(r.org_id) then   -- taken under Finance Basic, before the books started (0861)\n'
  || E'    perform fin._fee_prebooks_reverse(r.id, ''Cheque bounced'');\n  end if;\n');

select pg_temp._patch('fin.fee_cancel_receipt(uuid, bigint, text)',
  E'  perform set_config(''fin.cashier_post'', ''1'', true);\n  perform set_config(''fin.fee_cancel'', ''1'', true);\n  perform fin.cancel_voucher(r.voucher_id);\n  perform set_config(''fin.fee_cancel'', '''', true);\n  perform set_config(''fin.cashier_post'', '''', true);\n',
  E'  if r.voucher_id is not null then\n'
  || E'  perform set_config(''fin.cashier_post'', ''1'', true);\n  perform set_config(''fin.fee_cancel'', ''1'', true);\n  perform fin.cancel_voucher(r.voucher_id);\n  perform set_config(''fin.fee_cancel'', '''', true);\n  perform set_config(''fin.cashier_post'', '''', true);\n'
  || E'  elsif fin.books_on(p_org) then   -- taken under Finance Basic, before the books started (0861)\n'
  || E'    perform fin._fee_prebooks_reverse(r.id, ''Receipt cancelled'');\n  end if;\n');

select pg_temp._patch('fin.fee_waive(uuid, bigint, numeric, text)',
  E'  if fs.concession_account is null or s.receivable_account is null then raise exception ''Set up fees first''; end if;\n',
  E'  if fin.books_on(p_org) and (fs.concession_account is null or s.receivable_account is null) then raise exception ''Set up fees first''; end if;\n');

select pg_temp._patch('fin.fee_refund(uuid, bigint, bigint, numeric, bigint, text)',
  E'  if p_account is null or not exists (select 1 from fin.account where id = p_account and org_id = p_org and account_type in (''bank'', ''cash'') and active) then\n',
  E'  if fin.books_on(p_org) and (p_account is null or not exists (select 1 from fin.account where id = p_account and org_id = p_org and account_type in (''bank'', ''cash'') and active)) then\n');

-- the payer's statement: from the ledger when the books are on (as before), from the fee records when they are off
create or replace function fin.fee_payer_statement(p_org uuid, p_payer bigint)
returns table (date date, voucher text, kind text, narration text, debit numeric, credit numeric, balance numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if fin.books_on(p_org) then
    return query
    select g.date, v.number, v.kind, coalesce(g.narration, v.narration), g.debit, g.credit,
           sum(g.debit - g.credit) over (order by g.date, g.id rows unbounded preceding)
      from fin.gl_entry g
      join fin.voucher v on v.id = g.voucher_id
      join fin.payer p on p.party_id = g.party_id and p.id = p_payer and p.org_id = p_org
      join fin.settings s on s.org_id = g.org_id and s.receivable_account = g.account_id
     where g.org_id = p_org and fin._fee_read(p_org)
     order by g.date, g.id;
    return;
  end if;
  return query
  with ev as (
    select d.demand_date as dt, 1 as ord, d.id as k, null::text as vno, d.kind::text as kd, d.label::text as nar,
           (d.gross - d.concession)::numeric as dr, 0::numeric as cr
      from fin.fee_demand d where d.org_id = p_org and d.payer_id = p_payer and d.gross - d.concession > 0
    union all
    select r.receipt_date, 2, r.id, r.number, 'receipt', 'Fee receipt (' || r.mode || ')', 0, r.amount
      from fin.fee_receipt r where r.org_id = p_org and r.payer_id = p_payer
    union all
    select c.bounced_on, 3, r.id, r.number, 'bounce', 'Cheque ' || c.cheque_no || ' bounced', r.amount, 0
      from fin.fee_receipt r join fin.fee_cheque c on c.receipt_id = r.id
     where r.org_id = p_org and r.payer_id = p_payer and r.status = 'bounced' and c.bounced_on is not null
    union all
    select a.created_at::date, 4, a.id, null, a.kind, a.reason,
           case when a.kind in ('refund', 'receipt_cancel') then a.amount else 0 end,
           case when a.kind in ('waiver', 'demand_cancel') then a.amount else 0 end
      from fin.fee_adjustment a where a.org_id = p_org and a.payer_id = p_payer and a.kind in ('waiver', 'refund', 'receipt_cancel', 'demand_cancel'))
  select ev.dt, ev.vno, ev.kd, ev.nar, ev.dr, ev.cr, sum(ev.dr - ev.cr) over (order by ev.dt, ev.ord, ev.k rows unbounded preceding)
    from ev where fin._fee_read(p_org)
   order by ev.dt, ev.ord, ev.k;
end $$;

-- ------------------------------------------------------------ 4. defence in depth
select pg_temp._patch('fin.post_voucher(bigint)',
  E'  select * into v from fin.voucher where id = p_voucher for update;\n  if not found then raise exception ''Voucher not found''; end if;\n',
  E'  select * into v from fin.voucher where id = p_voucher for update;\n  if not found then raise exception ''Voucher not found''; end if;\n'
  || E'  if not fin.books_on(v.org_id) then raise exception ''This organisation runs Finance Basic, which keeps no accounting books''; end if;   -- 0861\n');

select pg_temp._patch('fin._link_books(core.link_event, text, text)',
  E'  if v is not null then return v; end if;\n  select count(*) into n from core.account_orgs(p_event.account_id, ''finance'');\n  if n = 0 then return null; end if;\n',
  E'  if v is not null then\n    if not fin.books_on(v) then return null; end if;   -- Finance Basic keeps no books: nothing to post (0861)\n    return v;\n  end if;\n'
  || E'  select count(*), min(x::text)::uuid into n, v from core.account_orgs(p_event.account_id, ''finance'') x where fin.books_on(x);   -- Basic orgs do not count (0861)\n'
  || E'  if n = 0 then return null; end if;\n  if n = 1 then return v; end if;\n');

-- ------------------------------------------------------------ 5. what the app needs
select pg_temp._patch('fin.my_context(uuid)',
  E'    ''role'', fin.role(p_org), ''roles'', to_jsonb(v_roles), ''set_up'', exists (select 1 from fin.account a where a.org_id = p_org),\n',
  E'    ''role'', fin.role(p_org), ''roles'', to_jsonb(v_roles), ''set_up'', exists (select 1 from fin.account a where a.org_id = p_org),\n'
  || E'    ''books'', fin.books_on(p_org), ''books_plan'', fin.plan_books(p_org), ''basic'', core.fin_is_basic(p_org),\n'
  || E'    ''fees_ready'', case when fin.books_on(p_org) then exists (select 1 from fin.account a where a.org_id = p_org)\n'
  || E'                         else exists (select 1 from fin.fee_settings f where f.org_id = p_org) end,\n');

-- ------------------------------------------------------------ 6. the upgrade: Finance Basic -> books
create or replace function fin.fee_books_start(p_org uuid, p_from date, p_account bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  b fin.basic_org; s fin.settings; v_acc bigint; v_par bigint; v_missing text; v_ids bigint[] := '{}'; v_id bigint; lines jsonb;
  v_last int; v_chunk int; v_side numeric; v_dep numeric := 0; v_recv numeric := 0; v_adv numeric := 0;
begin
  if not fin.has_role(p_org, 'finance_head') then raise exception 'Only the finance head can start the books'; end if;
  select * into b from fin.basic_org where org_id = p_org for update;
  if b.org_id is null then raise exception 'These books did not run on Finance Basic; there is nothing to start'; end if;
  if b.books_started_on is not null then raise exception 'The books already started on %', to_char(b.books_started_on, 'DD Mon YYYY'); end if;
  if not fin.plan_books(p_org) then raise exception 'Finance Basic keeps no books. Move to an Eternity Finance plan with books first'; end if;
  if p_from is null or p_from > fin.today() then raise exception 'Choose the date the books start (today or earlier)'; end if;
  select * into s from fin.settings where org_id = p_org;
  if s.receivable_account is null then raise exception 'Set up the chart of accounts first'; end if;
  select string_agg(h.name, ', ' order by h.name) into v_missing from fin.fee_head h where h.org_id = p_org and h.account_id is null;
  if v_missing is not null then raise exception 'Choose the account of every fee head first: %', left(v_missing, 300); end if;

  -- from here the books are on
  update fin.basic_org set books_started_on = p_from, books_started_by = auth.uid(), books_started_at = now() where org_id = p_org;
  perform fin.fee_setup(p_org);   -- fee accounts (fines, concessions, deposits) and the settings that point at them
  if p_account is not null then
    if not exists (select 1 from fin.account a where a.id = p_account and a.org_id = p_org and not a.is_group and a.active) then
      raise exception 'Choose an account of these books';
    end if;
    v_acc := p_account;
  else
    select id into v_par from fin.account where org_id = p_org and code = '3000';
    insert into fin.account (org_id, code, name, root_type, parent_id) values (p_org, '3300', 'Fees receivable brought forward', 'equity', v_par)
    on conflict (org_id, code) do nothing;
    select id into v_acc from fin.account where org_id = p_org and code = '3300';
  end if;
  update fin.basic_org set books_start_account = v_acc where org_id = p_org;
  perform set_config('fin.quiet', 'on', true);

  create temp table if not exists _fee_bf (party_id bigint, amt numeric(15,2), chunk int) on commit drop;
  delete from _fee_bf where true;
  insert into _fee_bf
  select x.party_id, x.amt, ((row_number() over (order by x.party_id)) - 1)::int / 2000
    from (select p.party_id, coalesce(d.v, 0) - coalesce(a.v, 0) amt
            from fin.payer p
            left join (select l.payer_id, sum(l.balance) v from fin.fee_demand_line l join fin.fee_demand dd on dd.id = l.demand_id
                        where l.org_id = p_org and dd.status <> 'cancelled' group by l.payer_id) d on d.payer_id = p.id
            left join (select r.payer_id, sum(r.advance) v from fin.fee_receipt r where r.org_id = p_org and r.status = 'posted' group by r.payer_id) a on a.payer_id = p.id
           where p.org_id = p_org) x
   where x.amt <> 0;
  -- deposits still held or due (what the books would have credited the deposit account with, less returned)
  create temp table if not exists _fee_bf_dep (account_id bigint, amt numeric(15,2)) on commit drop;
  delete from _fee_bf_dep where true;
  insert into _fee_bf_dep
  select h.account_id, sum(l.gross - l.concession - l.waived - l.refunded)
    from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id join fin.fee_head h on h.id = l.head_id
   where l.org_id = p_org and d.status <> 'cancelled' and h.kind = 'deposit'
   group by h.account_id having sum(l.gross - l.concession - l.waived - l.refunded) > 0;
  select coalesce(sum(amt), 0) into v_dep from _fee_bf_dep;
  select coalesce(sum(amt) filter (where amt > 0), 0), coalesce(-sum(amt) filter (where amt < 0), 0) into v_recv, v_adv from _fee_bf;

  select coalesce(max(chunk), -1) into v_last from _fee_bf;
  if v_last < 0 and v_dep > 0 then v_last := 0; end if;
  for v_chunk in 0 .. v_last loop
    select coalesce(jsonb_agg(jsonb_build_object('account_id', s.receivable_account, 'party_id', f.party_id,
                     'debit', case when f.amt > 0 then f.amt end, 'credit', case when f.amt < 0 then -f.amt end, 'memo', 'Brought forward')
                     order by f.party_id), '[]'::jsonb), coalesce(sum(f.amt), 0)
      into lines, v_side from _fee_bf f where f.chunk = v_chunk;
    if v_chunk = 0 then
      lines := lines || coalesce((select jsonb_agg(jsonb_build_object('account_id', x.account_id, 'credit', x.amt, 'memo', 'Deposits held brought forward'))
                                    from _fee_bf_dep x), '[]'::jsonb);
      v_side := v_side - v_dep;
    end if;
    if v_side <> 0 then
      lines := lines || jsonb_build_array(jsonb_build_object('account_id', v_acc, 'debit', case when v_side < 0 then -v_side end,
                                                             'credit', case when v_side > 0 then v_side end, 'memo', 'Fees receivable brought forward'));
    end if;
    v_id := fin._fee_journal(p_org, p_from, 'Fee balances brought forward from Finance Basic, ' || to_char(p_from, 'DD Mon YYYY')
                             || case when v_last > 0 then ' (part ' || (v_chunk + 1) || ' of ' || (v_last + 1) || ')' else '' end, lines);
    v_ids := v_ids || v_id;
  end loop;

  -- the demands still in force carry the opening entry: a later cancellation, waiver or scholarship credit then goes through the books
  if array_length(v_ids, 1) > 0 then
    update fin.fee_demand set voucher_id = v_ids[1] where org_id = p_org and voucher_id is null and status <> 'cancelled';
  end if;
  update fin.basic_org set books_start_vouchers = v_ids where org_id = p_org;
  perform set_config('fin.quiet', '', true);
  perform fin._log(p_org, 'batch', 'added', 'fee_books_start', p_org::text, 'Books started ' || to_char(p_from, 'DD Mon YYYY'), null, null, null,
                   jsonb_build_object('from', p_from, 'vouchers', to_jsonb(v_ids), 'receivable', v_recv, 'advances', v_adv, 'deposits', v_dep, 'account', v_acc));
  return jsonb_build_object('started_on', p_from, 'vouchers', to_jsonb(v_ids), 'receivable', v_recv, 'advances', v_adv, 'deposits', v_dep, 'account_id', v_acc);
end $$;

-- ------------------------------------------------------------ grants
revoke all on function fin.books_on(uuid), fin._fee_head_account_need(), fin._fee_receipt_next(uuid, bigint, date), fin._fee_prebooks_reverse(bigint, text),
  fin.fee_payer_statement(uuid, bigint), fin.fee_books_start(uuid, date, bigint) from public, anon, authenticated;
grant execute on function fin.books_on(uuid), fin.fee_payer_statement(uuid, bigint), fin.fee_books_start(uuid, date, bigint) to authenticated, service_role;
grant execute on function fin._fee_receipt_next(uuid, bigint, date), fin._fee_prebooks_reverse(bigint, text) to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;

notify pgrst, 'reload schema';
-- every edited function, checked whole (a body that does not parse stops the migration here)
do $chk$
declare r record;
begin
  perform set_config('check_function_bodies', 'on', true);
  for r in select sig from pg_temp._patched loop execute pg_get_functiondef(r.sig); end loop;
end $chk$;

commit;
