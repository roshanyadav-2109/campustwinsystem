-- 0343: Tally-depth accounting (schema and functions). 0343b patches fin.post_voucher and fin._voucher_hash.
--   1. Interest on overdue receivables and payables: simple interest from the due date, per-party or default rate, grace days.
--      fin.interest_preview shows it, fin.interest_post makes ONE interest note per party (an invoice-shaped document for customers,
--      a bill-shaped one for vendors: the live debit/credit notes are returns and cannot carry a charge). A charged-through record per
--      source document means a second run charges only the new days.
--   2. Post-dated cheques (fin.pdc): a register, no ledger entry until the cheque date; a nightly job then makes the receipt or payment
--      (draft, or posted when the setting says so; a payment that needs approval is always left as a draft). Bounce flow.
--   3. Memo and optional vouchers (voucher.book_mode) stay drafts that cannot be posted until made regular. Reversing journals
--      (voucher.reverse_on): a nightly job posts the mirror entry on that date; one reversal per journal (unique link).
--   4. Multi-currency: every existing amount stays in rupees. Side columns hold the currency, rate and foreign amounts. Receipts and
--      payments in a foreign currency settle documents in the same currency; the gain or loss against the invoice rate is posted to the
--      forex account. Period-end revaluation is a reversing journal, so carrying values and outstanding are never touched.
--   5. Cost categories (groups of cost centres) and a category report.
-- Idempotent. Needs 0341c (fin.recurring_error).
begin;

-- ------------------------------------------------------------ columns
alter table fin.settings
  add column if not exists interest_rate numeric(6,2) not null default 18 check (interest_rate between 0 and 100),
  add column if not exists interest_grace integer not null default 0 check (interest_grace between 0 and 365),
  add column if not exists interest_income_account bigint,
  add column if not exists interest_expense_account bigint,
  add column if not exists forex_account bigint,
  add column if not exists pdc_mode text not null default 'draft' check (pdc_mode in ('draft', 'post'));
alter table fin.party
  add column if not exists interest_rate numeric(6,2) check (interest_rate is null or interest_rate between 0 and 100),
  add column if not exists interest_grace integer check (interest_grace is null or interest_grace between 0 and 365),
  add column if not exists currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$');
alter table fin.voucher
  add column if not exists currency text not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  add column if not exists fx_rate numeric(18,6) not null default 1 check (fx_rate > 0),
  add column if not exists fc_amount numeric(15,2) check (fc_amount is null or fc_amount > 0),
  add column if not exists fc_total numeric(15,2),
  add column if not exists book_mode text not null default 'regular' check (book_mode in ('regular', 'memo', 'optional')),
  add column if not exists reverse_on date,
  add column if not exists reverses_id bigint references fin.voucher(id),
  add column if not exists is_interest boolean not null default false;
create unique index if not exists voucher_reverses_once on fin.voucher (reverses_id) where reverses_id is not null;
alter table fin.allocation add column if not exists fc_amount numeric(15,2) check (fc_amount is null or fc_amount > 0);
alter table fin.voucher_item add column if not exists fc_amount numeric(15,2);

-- ------------------------------------------------------------ cost categories
create table if not exists fin.cost_category (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, id), unique (org_id, name)
);
alter table fin.cost_centre add column if not exists category_id bigint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cost_centre_category_fk') then
    alter table fin.cost_centre add constraint cost_centre_category_fk foreign key (org_id, category_id) references fin.cost_category(org_id, id) deferrable initially deferred;
  end if;
end $$;
-- the old free-text category keeps working: naming a category on a cost centre finds or makes it
create or replace function fin._cc_category_sync() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if new.category_id is not null and (tg_op = 'INSERT' or new.category_id is distinct from old.category_id) then
    select name into new.category from fin.cost_category where id = new.category_id and org_id = new.org_id;
  elsif btrim(coalesce(new.category, '')) <> '' and (tg_op = 'INSERT' or new.category is distinct from old.category or new.category_id is null) then
    new.category := btrim(new.category);
    select id into v_id from fin.cost_category where org_id = new.org_id and name = new.category;
    if v_id is null then
      insert into fin.cost_category (org_id, name) values (new.org_id, new.category) returning id into v_id;
    end if;
    new.category_id := v_id;
  elsif btrim(coalesce(new.category, '')) = '' and new.category_id is null then
    new.category := null;
  end if;
  return new;
end $$;
drop trigger if exists cost_centre_category_sync on fin.cost_centre;
create trigger cost_centre_category_sync before insert or update on fin.cost_centre for each row execute function fin._cc_category_sync();
do $$ begin
  perform set_config('fin.quiet', 'on', true);
  insert into fin.cost_category (org_id, name) select distinct org_id, btrim(category) from fin.cost_centre where btrim(coalesce(category, '')) <> '' on conflict do nothing;
  update fin.cost_centre c set category_id = (select k.id from fin.cost_category k where k.org_id = c.org_id and k.name = btrim(c.category))
   where btrim(coalesce(c.category, '')) <> '' and c.category_id is null;
  perform set_config('fin.quiet', '', true);
end $$;

-- ------------------------------------------------------------ exchange rates, interest charges, post-dated cheques
create table if not exists fin.fx_rate (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  currency text not null check (currency ~ '^[A-Z]{3}$' and currency <> 'INR'),
  on_date date not null,
  rate numeric(18,6) not null check (rate > 0),
  created_at timestamptz not null default now(),
  unique (org_id, currency, on_date)
);
create table if not exists fin.interest_charge (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  source_id bigint not null references fin.voucher(id),
  note_voucher_id bigint not null references fin.voucher(id) on delete cascade,
  through date not null,
  amount numeric(15,2) not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index if not exists interest_charge_source on fin.interest_charge (source_id);
create table if not exists fin.pdc (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  kind text not null check (kind in ('received', 'issued')),
  party_id bigint not null,
  bank_account_id bigint not null,
  cheque_no text not null check (char_length(btrim(cheque_no)) between 1 and 20),
  drawn_bank text check (drawn_bank is null or char_length(drawn_bank) <= 80),
  cheque_date date not null,
  amount numeric(15,2) not null check (amount > 0),
  allocs jsonb not null default '[]'::jsonb,
  narration text check (narration is null or char_length(narration) <= 300),
  status text not null default 'pending' check (status in ('pending', 'matured', 'bounced', 'cancelled')),
  voucher_id bigint references fin.voucher(id) on delete set null,
  bounce_reason text check (bounce_reason is null or char_length(bounce_reason) <= 200),
  bounced_on date,
  bounce_charge numeric(15,2),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (org_id, party_id) references fin.party(org_id, id) deferrable initially deferred,
  foreign key (org_id, bank_account_id) references fin.account(org_id, id) deferrable initially deferred
);
create index if not exists pdc_due on fin.pdc (org_id, cheque_date) where status = 'pending';

do $$
declare t text;
begin
  foreach t in array array['cost_category', 'fx_rate', 'interest_charge', 'pdc'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %I on fin.%I', t || '_read', t);
    execute format('create policy %I on fin.%I for select to authenticated using (fin.has_role(org_id, %L))', t || '_read', t, 'viewer');
    execute format('revoke all on fin.%I from anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    perform fin.attach_write_guard(('fin.' || t)::regclass);
  end loop;
  -- masters edited directly by writers, like cost centres
  for t in select unnest(array['cost_category', 'fx_rate']) loop
    execute format('drop policy if exists %I on fin.%I', t || '_write', t);
    execute format('create policy %I on fin.%I for all to authenticated using (fin.can_write(org_id)) with check (fin.can_write(org_id))', t || '_write', t);
    execute format('grant insert, update, delete on fin.%I to authenticated', t);
  end loop;
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

-- ------------------------------------------------------------ guards
-- amounts of a foreign-currency receipt or payment follow its rate; only some kinds may be in a foreign currency
create or replace function fin._voucher_fx_prepare() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.currency = 'INR' then
    new.fx_rate := 1; new.fc_amount := null; new.fc_total := null;
  else
    if new.kind not in ('sales_invoice', 'purchase_bill', 'receipt', 'payment') then
      raise exception 'A foreign currency can be used on invoices, bills, receipts and payments only';
    end if;
    if new.status = 'draft' and new.kind in ('receipt', 'payment') and new.fc_amount is not null then
      new.amount := round(new.fc_amount * new.fx_rate, 2);
    end if;
  end if;
  if new.reverse_on is not null and new.kind <> 'journal' then raise exception 'Only a journal can reverse itself on a date'; end if;
  if new.reverse_on is not null and new.reverse_on <= new.date then raise exception 'The reversal date must be after the journal date'; end if;
  if new.book_mode <> 'regular' and new.status <> 'draft' then raise exception 'A memo or optional voucher cannot be posted; make it a regular voucher first'; end if;
  return new;
end $$;
drop trigger if exists voucher_fx_prepare on fin.voucher;
create trigger voucher_fx_prepare before insert or update on fin.voucher for each row execute function fin._voucher_fx_prepare();

create or replace function fin._allocation_fx_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare k text; c text; tc text;
begin
  select kind, currency into k, c from fin.voucher where id = new.voucher_id;
  select currency into tc from fin.voucher where id = new.against_id;
  if k in ('credit_note', 'debit_note') and tc <> 'INR' then
    raise exception 'Credit and debit notes against a foreign-currency document are not supported; use a receipt or payment';
  end if;
  if k in ('receipt', 'payment') and c is distinct from tc then
    raise exception 'A % can be matched only to documents in its own currency (%)', k, c;
  end if;
  return new;
end $$;
drop trigger if exists allocation_fx_guard on fin.allocation;
create trigger allocation_fx_guard before insert on fin.allocation for each row execute function fin._allocation_fx_guard();

-- ------------------------------------------------------------ setup of accounts and settings
create or replace function fin._depth_accounts(p_org uuid) returns void language plpgsql security definer set search_path = '' as $$
declare s fin.settings;
begin
  select * into s from fin.settings where org_id = p_org;
  if not found then return; end if;
  if s.interest_income_account is null then
    update fin.settings set interest_income_account = fin._ensure_account(p_org, '4400', 'Interest income', 'income', null, '4000') where org_id = p_org;
  end if;
  if s.interest_expense_account is null then
    update fin.settings set interest_expense_account = fin._ensure_account(p_org, '5310', 'Interest and finance charges', 'expense', null, '5000') where org_id = p_org;
  end if;
  if s.forex_account is null then
    update fin.settings set forex_account = fin._ensure_account(p_org, '5320', 'Foreign exchange gain or loss', 'expense', null, '5000') where org_id = p_org;
  end if;
end $$;
revoke all on function fin._depth_accounts(uuid) from public, anon, authenticated;

create or replace function fin.depth_settings_save(p_org uuid, p_rate numeric, p_grace integer, p_pdc_mode text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not fin.has_role(p_org, 'finance_head') then raise exception 'Only a finance head can change these settings'; end if;
  if p_pdc_mode not in ('draft', 'post') then raise exception 'Choose draft or post'; end if;
  perform fin._depth_accounts(p_org);
  update fin.settings set interest_rate = p_rate, interest_grace = p_grace, pdc_mode = p_pdc_mode where org_id = p_org;
end $$;
revoke all on function fin.depth_settings_save(uuid, numeric, integer, text) from public, anon;
grant execute on function fin.depth_settings_save(uuid, numeric, integer, text) to authenticated;

-- ------------------------------------------------------------ interest
create or replace function fin.interest_preview(p_org uuid, p_as_on date, p_kind text default 'receivable', p_party bigint default null)
returns table(party_id bigint, party text, voucher_id bigint, number text, due_date date, rate numeric, grace integer, total numeric, open_amount numeric,
              days_open integer, interest_total numeric, charged numeric, interest_due numeric)
language sql stable security definer set search_path = '' as $$
  with base as (
    select v.id, v.party_id, v.number, coalesce(v.due_date, v.date) due, v.total, coalesce(pt.name, 'No party') pname,
           coalesce(pt.interest_rate, s.interest_rate) rate, coalesce(pt.interest_grace, s.interest_grace) grace
    from fin.voucher v
    join fin.settings s on s.org_id = v.org_id
    left join fin.party pt on pt.id = v.party_id and pt.org_id = v.org_id
    where v.org_id = p_org and fin.has_role(p_org, 'viewer') and v.status = 'posted' and not v.is_interest and v.date <= p_as_on
      and v.kind = case p_kind when 'receivable' then 'sales_invoice' when 'payable' then 'purchase_bill' else null end
      and (p_party is null or v.party_id = p_party)
  ),
  pay as (
    select a.against_id id, a.amount, r.date pdate
    from fin.allocation a join fin.voucher r on r.id = a.voucher_id
    where r.status = 'posted' and r.date <= p_as_on and a.against_id in (select id from base)
  ),
  calc as (
    select b.*,
      coalesce((select sum(p.amount) from pay p where p.id = b.id), 0) paid,
      coalesce((select sum(case when p.pdate - b.due > b.grace then p.amount * (p.pdate - b.due) else 0 end) from pay p where p.id = b.id), 0) paid_days
    from base b
  )
  select c.party_id, c.pname, c.id, c.number, c.due, c.rate, c.grace, c.total, c.total - c.paid,
         greatest(p_as_on - c.due, 0),
         round((c.paid_days + case when p_as_on - c.due > c.grace and c.total - c.paid > 0 then (c.total - c.paid) * (p_as_on - c.due) else 0 end) * c.rate / 36500, 2),
         coalesce((select sum(ch.amount) from fin.interest_charge ch join fin.voucher n on n.id = ch.note_voucher_id where ch.source_id = c.id and n.status <> 'cancelled'), 0),
         round((c.paid_days + case when p_as_on - c.due > c.grace and c.total - c.paid > 0 then (c.total - c.paid) * (p_as_on - c.due) else 0 end) * c.rate / 36500, 2)
           - coalesce((select sum(ch.amount) from fin.interest_charge ch join fin.voucher n on n.id = ch.note_voucher_id where ch.source_id = c.id and n.status <> 'cancelled'), 0)
  from calc c
  where c.rate > 0 and (c.paid_days > 0 or (c.total - c.paid > 0 and p_as_on - c.due > c.grace))
  order by c.pname, c.due, c.id
$$;
revoke all on function fin.interest_preview(uuid, date, text, bigint) from public, anon;
grant execute on function fin.interest_preview(uuid, date, text, bigint) to authenticated;

-- One interest note per party for everything now due. A draft by default; posted when asked (approvals and period rules still apply).
create or replace function fin.interest_post(p_org uuid, p_as_on date, p_kind text default 'receivable', p_sources bigint[] default null, p_post boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s fin.settings; r record; x record; v_acc bigint; v_doc bigint; v_res jsonb := '[]'::jsonb; v_out text; v_amt numeric; v_desc text;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  if p_kind not in ('receivable', 'payable') then raise exception 'Choose receivable or payable'; end if;
  if p_as_on > fin.today() then raise exception 'Interest can be charged up to today only'; end if;
  perform fin._depth_accounts(p_org);
  select * into s from fin.settings where org_id = p_org;
  v_acc := case p_kind when 'receivable' then s.interest_income_account else s.interest_expense_account end;
  for r in select pr.party_id, sum(pr.interest_due) amt, count(*) n from fin.interest_preview(p_org, p_as_on, p_kind, null) pr
            where pr.interest_due > 0 and pr.party_id is not null and (p_sources is null or pr.voucher_id = any (p_sources))
            group by pr.party_id order by pr.party_id loop
    v_amt := r.amt;
    v_desc := 'Interest on overdue ' || case p_kind when 'receivable' then 'invoices' else 'bills' end || ' up to ' || to_char(p_as_on, 'DD Mon YYYY') || ' (' || r.n || ' document' || case when r.n > 1 then 's' else '' end || ')';
    v_doc := fin.tax_save_document(p_org, jsonb_build_object(
      'kind', case p_kind when 'receivable' then 'sales_invoice' else 'purchase_bill' end, 'date', p_as_on, 'due_date', p_as_on, 'party_id', r.party_id,
      'narration', v_desc,
      'items', jsonb_build_array(jsonb_build_object('description', v_desc, 'account_id', v_acc, 'qty', 1, 'rate', v_amt, 'tax_rate', 0, 'category', 'non_gst'))));
    perform set_config('fin.tax_internal', '1', true);
    update fin.voucher set is_interest = true, reference = 'Interest note' where id = v_doc;
    perform set_config('fin.tax_internal', '', true);
    for x in select pr.voucher_id, pr.interest_due from fin.interest_preview(p_org, p_as_on, p_kind, r.party_id) pr
              where pr.interest_due > 0 and (p_sources is null or pr.voucher_id = any (p_sources)) loop
      insert into fin.interest_charge (org_id, source_id, note_voucher_id, through, amount) values (p_org, x.voucher_id, v_doc, p_as_on, x.interest_due);
    end loop;
    v_out := null;
    if p_post then v_out := fin.post_voucher(v_doc); end if;
    v_res := v_res || jsonb_build_object('party', r.party_id, 'voucher', v_doc, 'amount', v_amt, 'result', v_out);
  end loop;
  return v_res;
end $$;
revoke all on function fin.interest_post(uuid, date, text, bigint[], boolean) from public, anon;
grant execute on function fin.interest_post(uuid, date, text, bigint[], boolean) to authenticated;

-- ------------------------------------------------------------ memo, optional, reversing, foreign currency options on a draft
create or replace function fin.voucher_options(p_voucher bigint, p_mode text, p_reverse_on date, p_currency text, p_rate numeric, p_fc_amount numeric, p_allocs jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; a jsonb; t fin.voucher; v_fc numeric; v_due numeric;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot change these books'; end if;
  if v.status <> 'draft' then raise exception 'Only a draft can be changed'; end if;
  if p_mode not in ('regular', 'memo', 'optional') then raise exception 'Choose regular, memo or optional'; end if;
  if p_mode <> 'regular' and v.kind in ('opening', 'closing') then raise exception 'Not for this kind of voucher'; end if;
  p_currency := upper(coalesce(nullif(btrim(p_currency), ''), 'INR'));
  if p_currency <> 'INR' then
    if coalesce(p_rate, 0) <= 0 then raise exception 'Enter the exchange rate'; end if;
    perform fin._depth_accounts(v.org_id);
  end if;
  update fin.voucher set book_mode = p_mode, reverse_on = case when v.kind = 'journal' then p_reverse_on end, currency = p_currency,
         fx_rate = case when p_currency = 'INR' then 1 else p_rate end, fc_amount = case when p_currency <> 'INR' and v.kind in ('receipt', 'payment') then p_fc_amount end
   where id = v.id;
  if p_allocs is not null and p_currency <> 'INR' and v.kind in ('receipt', 'payment') then
    delete from fin.allocation where voucher_id = v.id;
    for a in select * from jsonb_array_elements(p_allocs) loop
      v_fc := (a ->> 'fc')::numeric;
      continue when coalesce(v_fc, 0) <= 0;
      select * into t from fin.voucher where id = (a ->> 'against')::bigint and org_id = v.org_id;
      if not found then raise exception 'A matched document was not found'; end if;
      v_due := coalesce(fin.outstanding(t.id), 0);
      insert into fin.allocation (org_id, voucher_id, against_id, amount, fc_amount)
      values (v.org_id, v.id, t.id, greatest(least(round(v_fc * t.fx_rate, 2), v_due), 0.01), v_fc);
    end loop;
  end if;
end $$;
revoke all on function fin.voucher_options(bigint, text, date, text, numeric, numeric, jsonb) from public, anon;
grant execute on function fin.voucher_options(bigint, text, date, text, numeric, numeric, jsonb) to authenticated;

create or replace function fin.voucher_make_regular(p_voucher bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot change these books'; end if;
  if v.status <> 'draft' or v.book_mode = 'regular' then raise exception 'This is not a memo or optional draft'; end if;
  update fin.voucher set book_mode = 'regular' where id = v.id;
end $$;
revoke all on function fin.voucher_make_regular(bigint) from public, anon;
grant execute on function fin.voucher_make_regular(bigint) to authenticated;

-- Reversing journals. The mirror entry is posted as a system posting: the original passed its own approval, and one reversal exists per journal.
create or replace function fin.journal_reverse(p_voucher bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v fin.voucher; v_new bigint; v_r text; v_prev text := coalesce(current_setting('fin.system', true), '');
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot change these books'; end if;
  if v.kind <> 'journal' or v.status <> 'posted' or v.reverse_on is null then raise exception 'This is not a posted journal that reverses itself'; end if;
  if exists (select 1 from fin.voucher where reverses_id = v.id) then raise exception 'This journal has already been reversed'; end if;
  insert into fin.voucher (org_id, kind, date, narration, reference, reverses_id, cost_centre_id, fund_id)
  values (v.org_id, 'journal', v.reverse_on, left('Reversal of ' || v.number || coalesce(' - ' || v.narration, ''), 500), 'Reversal of ' || v.number, v.id, v.cost_centre_id, v.fund_id)
  returning id into v_new;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo, cost_centre_id, fund_id)
  select org_id, v_new, line_no, account_id, party_id, credit, debit, memo, cost_centre_id, fund_id from fin.journal_line where voucher_id = v.id;
  perform set_config('fin.system', '1', true);
  v_r := fin.post_voucher(v_new);
  perform set_config('fin.system', v_prev, true);
  return v_new;
exception when others then
  perform set_config('fin.system', v_prev, true);
  raise;
end $$;
revoke all on function fin.journal_reverse(bigint) from public, anon;
grant execute on function fin.journal_reverse(bigint) to authenticated, service_role;

create or replace function fin.reversal_run(p_org uuid, p_as_of date) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  for r in select v.id from fin.voucher v where v.org_id = p_org and v.kind = 'journal' and v.status = 'posted' and v.reverse_on is not null and v.reverse_on <= p_as_of
              and not exists (select 1 from fin.voucher x where x.reverses_id = v.id) order by v.reverse_on, v.id loop
    begin
      perform fin.journal_reverse(r.id);
      n := n + 1;
    exception when others then
      insert into fin.recurring_error (org_id, message) values (p_org, left('Reversal of voucher ' || r.id || ': ' || sqlerrm, 400));
    end;
  end loop;
  return n;
end $$;
revoke all on function fin.reversal_run(uuid, date) from public, anon;
grant execute on function fin.reversal_run(uuid, date) to authenticated, service_role;

-- ------------------------------------------------------------ post-dated cheques
create or replace function fin.pdc_add(p_org uuid, p_kind text, p_party bigint, p_bank bigint, p_no text, p_drawn_bank text, p_date date, p_amount numeric, p_allocs jsonb, p_narration text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint; a jsonb; t fin.voucher;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  if p_kind not in ('received', 'issued') then raise exception 'Choose received or issued'; end if;
  if not exists (select 1 from fin.party where id = p_party and org_id = p_org) then raise exception 'Choose the customer or vendor'; end if;
  if not exists (select 1 from fin.account where id = p_bank and org_id = p_org and account_type = 'bank' and active and not is_group) then raise exception 'Choose a bank account'; end if;
  for a in select * from jsonb_array_elements(coalesce(p_allocs, '[]'::jsonb)) loop
    select * into t from fin.voucher where id = (a ->> 'against')::bigint and org_id = p_org;
    if not found or t.party_id is distinct from p_party or t.kind <> (case p_kind when 'received' then 'sales_invoice' else 'purchase_bill' end) then
      raise exception 'A matched document is not an invoice or bill of this party';
    end if;
  end loop;
  if coalesce((select sum((x ->> 'amount')::numeric) from jsonb_array_elements(coalesce(p_allocs, '[]'::jsonb)) x), 0) > p_amount then
    raise exception 'Matched amounts are more than the cheque';
  end if;
  insert into fin.pdc (org_id, kind, party_id, bank_account_id, cheque_no, drawn_bank, cheque_date, amount, allocs, narration)
  values (p_org, p_kind, p_party, p_bank, btrim(p_no), nullif(btrim(p_drawn_bank), ''), p_date, p_amount, coalesce(p_allocs, '[]'::jsonb), nullif(btrim(p_narration), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function fin.pdc_add(uuid, text, bigint, bigint, text, text, date, numeric, jsonb, text) from public, anon;
grant execute on function fin.pdc_add(uuid, text, bigint, bigint, text, text, date, numeric, jsonb, text) to authenticated;

create or replace function fin.pdc_cancel(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c fin.pdc;
begin
  select * into c from fin.pdc where id = p_id for update;
  if not found then raise exception 'Cheque not found'; end if;
  if not fin.can_write(c.org_id) then raise exception 'You cannot change these books'; end if;
  if c.status <> 'pending' then raise exception 'Only a cheque not yet due can be cancelled'; end if;
  update fin.pdc set status = 'cancelled' where id = c.id;
end $$;
revoke all on function fin.pdc_cancel(bigint) from public, anon;
grant execute on function fin.pdc_cancel(bigint) to authenticated;

-- Make the receipt or payment for one cheque. Returns the voucher id. A payment that needs approval is never posted here.
create or replace function fin._pdc_mature(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c fin.pdc; s fin.settings; v_id bigint; a jsonb; t fin.voucher; v_amt numeric; v_kind text; v_r text; v_left numeric;
begin
  select * into c from fin.pdc where id = p_id for update;
  if not found or c.status <> 'pending' then return null; end if;
  select * into s from fin.settings where org_id = c.org_id;
  v_kind := case c.kind when 'received' then 'receipt' else 'payment' end;
  insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, reference, narration)
  values (c.org_id, v_kind, c.cheque_date, c.party_id, c.bank_account_id, c.amount, left('PDC ' || c.cheque_no, 80),
          left(coalesce(c.narration, 'Post-dated cheque ' || c.cheque_no || coalesce(' of ' || c.drawn_bank, '')), 500))
  returning id into v_id;
  v_left := c.amount;
  for a in select * from jsonb_array_elements(c.allocs) loop
    select * into t from fin.voucher where id = (a ->> 'against')::bigint and org_id = c.org_id;
    v_amt := least((a ->> 'amount')::numeric, coalesce(fin.outstanding(t.id), 0), v_left);   -- never more than still due or than the cheque
    if v_amt > 0 and t.status = 'posted' and t.party_id = c.party_id and t.currency = 'INR' then
      insert into fin.allocation (org_id, voucher_id, against_id, amount) values (c.org_id, v_id, t.id, v_amt);
      v_left := v_left - v_amt;
    end if;
  end loop;
  update fin.pdc set status = 'matured', voucher_id = v_id where id = c.id;
  if s.pdc_mode = 'post' and not (v_kind = 'payment' and coalesce(fin.approval_needed(c.org_id, 'payment', c.amount), false)) then
    v_r := fin.post_voucher(v_id);   -- a refusal (period lock and so on) raises; the caller logs it and the draft stays
  end if;
  return v_id;
end $$;
revoke all on function fin._pdc_mature(bigint) from public, anon, authenticated;

create or replace function fin.pdc_mature_now(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c fin.pdc;
begin
  select * into c from fin.pdc where id = p_id;
  if not found then raise exception 'Cheque not found'; end if;
  if not fin.can_write(c.org_id) then raise exception 'You cannot change these books'; end if;
  if c.status <> 'pending' then raise exception 'This cheque is already %', c.status; end if;
  if c.cheque_date > fin.today() then raise exception 'The cheque date is %, it is not due yet', to_char(c.cheque_date, 'DD Mon YYYY'); end if;
  return fin._pdc_mature(p_id);
end $$;
revoke all on function fin.pdc_mature_now(bigint) from public, anon;
grant execute on function fin.pdc_mature_now(bigint) to authenticated;

create or replace function fin.pdc_run(p_org uuid, p_as_of date) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  for r in select id from fin.pdc where org_id = p_org and status = 'pending' and cheque_date <= p_as_of order by cheque_date, id loop
    begin
      perform fin._pdc_mature(r.id);
      n := n + 1;
    exception when others then
      insert into fin.recurring_error (org_id, message) values (p_org, left('Cheque ' || r.id || ': ' || sqlerrm, 400));
    end;
  end loop;
  return n;
end $$;
revoke all on function fin.pdc_run(uuid, date) from public, anon;
grant execute on function fin.pdc_run(uuid, date) to authenticated, service_role;

create or replace function fin.pdc_bounce(p_id bigint, p_reason text, p_on date, p_charge numeric default null, p_charge_account bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare c fin.pdc; v fin.voucher; v_appr bigint; v_j bigint;
begin
  select * into c from fin.pdc where id = p_id for update;
  if not found then raise exception 'Cheque not found'; end if;
  if not fin.can_write(c.org_id) then raise exception 'You cannot change these books'; end if;
  if c.status <> 'matured' then raise exception 'Only a cheque that has fallen due can bounce'; end if;
  if btrim(coalesce(p_reason, '')) = '' then raise exception 'Give the reason'; end if;
  select * into v from fin.voucher where id = c.voucher_id for update;
  if v.id is not null and v.status = 'posted' then
    if coalesce(fin.approval_needed(v.org_id, 'voucher_cancel', v.total), false) then
      v_appr := fin.approval_request(v.org_id, 'voucher_cancel', 'cancel:' || v.id, v.total, 'Cancel ' || coalesce(v.number, '#' || v.id) || ' (bounced cheque ' || c.cheque_no || ')', jsonb_build_object('voucher', v.id));
      if v_appr is not null then return 'pending:' || v_appr; end if;
    end if;
    perform fin.cancel_voucher(v.id);
  elsif v.id is not null and v.status = 'draft' then
    delete from fin.voucher where id = v.id;
  end if;
  update fin.pdc set status = 'bounced', bounce_reason = left(btrim(p_reason), 200), bounced_on = coalesce(p_on, fin.today()), bounce_charge = nullif(p_charge, 0) where id = c.id;
  if coalesce(p_charge, 0) > 0 and p_charge_account is not null then
    insert into fin.voucher (org_id, kind, date, narration) values (c.org_id, 'journal', coalesce(p_on, fin.today()), left('Bank charge for bounced cheque ' || c.cheque_no, 500)) returning id into v_j;
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit) values
      (c.org_id, v_j, 1, p_charge_account, p_charge, 0), (c.org_id, v_j, 2, c.bank_account_id, 0, p_charge);
  end if;
  return null;
end $$;
revoke all on function fin.pdc_bounce(bigint, text, date, numeric, bigint) from public, anon;
grant execute on function fin.pdc_bounce(bigint, text, date, numeric, bigint) to authenticated;

create or replace function fin.rpt_pdc(p_org uuid, p_as_on date)
returns table(id bigint, kind text, party_id bigint, party text, cheque_no text, drawn_bank text, bank text, cheque_date date, days_to_due integer, amount numeric,
              status text, voucher_id bigint, voucher_number text, voucher_status text, bounce_reason text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.party_id, p.name, c.cheque_no, c.drawn_bank, b.name, c.cheque_date, c.cheque_date - p_as_on, c.amount, c.status, c.voucher_id, v.number, v.status, c.bounce_reason
  from fin.pdc c join fin.party p on p.id = c.party_id join fin.account b on b.id = c.bank_account_id left join fin.voucher v on v.id = c.voucher_id
  where c.org_id = p_org and fin.has_role(p_org, 'viewer') and c.status <> 'cancelled'
  order by case c.status when 'pending' then 0 when 'matured' then 1 else 2 end, c.cheque_date, c.id
  limit 2000
$$;
revoke all on function fin.rpt_pdc(uuid, date) from public, anon;
grant execute on function fin.rpt_pdc(uuid, date) to authenticated;

-- ------------------------------------------------------------ foreign currency
create or replace function fin.fx_rate_on(p_org uuid, p_cur text, p_date date) returns numeric
language sql stable security definer set search_path = '' as $$
  select r.rate from fin.fx_rate r where r.org_id = p_org and r.currency = p_cur and r.on_date <= p_date and fin.has_role(p_org, 'viewer') order by r.on_date desc limit 1
$$;
revoke all on function fin.fx_rate_on(uuid, text, date) from public, anon;
grant execute on function fin.fx_rate_on(uuid, text, date) to authenticated;

create or replace function fin.rpt_forex_open(p_org uuid, p_as_on date, p_kind text default null)
returns table(voucher_id bigint, number text, kind text, party_id bigint, party text, currency text, doc_date date, rate numeric, fc_total numeric, fc_paid numeric,
              fc_open numeric, inr_open numeric, closing_rate numeric, revalued numeric, unrealised numeric)
language sql stable security definer set search_path = '' as $$
  with d as (
    select v.id, v.number, v.kind, v.party_id, coalesce(p.name, 'No party') pn, v.currency, v.date, v.fx_rate, v.fc_total,
      coalesce((select sum(a.fc_amount) from fin.allocation a join fin.voucher r on r.id = a.voucher_id where a.against_id = v.id and r.status = 'posted' and r.date <= p_as_on), 0) paid,
      v.total - coalesce((select sum(a.amount) from fin.allocation a join fin.voucher r on r.id = a.voucher_id where a.against_id = v.id and r.status = 'posted' and r.date <= p_as_on), 0) inr_open
    from fin.voucher v left join fin.party p on p.id = v.party_id and p.org_id = v.org_id
    where v.org_id = p_org and fin.has_role(p_org, 'viewer') and v.status = 'posted' and v.currency <> 'INR' and v.date <= p_as_on
      and v.kind in ('sales_invoice', 'purchase_bill')
      and (p_kind is null or v.kind = case p_kind when 'receivable' then 'sales_invoice' else 'purchase_bill' end)
  ), e as (
    select d.*, fin.fx_rate_on(p_org, d.currency, p_as_on) cr from d where d.fc_total - d.paid > 0.004
  )
  select e.id, e.number, e.kind, e.party_id, e.pn, e.currency, e.date, e.fx_rate, e.fc_total, e.paid, e.fc_total - e.paid, e.inr_open, e.cr,
         round((e.fc_total - e.paid) * e.cr, 2),
         case when e.cr is null then null when e.kind = 'sales_invoice' then round((e.fc_total - e.paid) * e.cr, 2) - e.inr_open else e.inr_open - round((e.fc_total - e.paid) * e.cr, 2) end
  from e order by e.currency, e.pn, e.date, e.id
$$;
revoke all on function fin.rpt_forex_open(uuid, date, text) from public, anon;
grant execute on function fin.rpt_forex_open(uuid, date, text) to authenticated;

-- Unrealised gain or loss at the period end, as a journal that reverses itself the next day.
create or replace function fin.fx_revalue(p_org uuid, p_as_on date, p_rates jsonb default null, p_post boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s fin.settings; r record; k text; v_j bigint; n int := 0; v_net numeric := 0; v_res text; v_ref text := 'FXREVAL:' || p_as_on; v_d numeric;
begin
  if not fin.can_write(p_org) then raise exception 'You cannot change these books'; end if;
  if p_as_on > fin.today() then raise exception 'Revalue up to today only'; end if;
  perform fin._depth_accounts(p_org);
  select * into s from fin.settings where org_id = p_org;
  if s.receivable_account is null or s.payable_account is null then raise exception 'Choose the default receivable and payable accounts in settings'; end if;
  if exists (select 1 from fin.voucher where org_id = p_org and kind = 'journal' and reference = v_ref and status <> 'cancelled') then
    raise exception 'Already revalued as on %. Cancel that journal to run it again.', to_char(p_as_on, 'DD Mon YYYY');
  end if;
  if p_rates is not null then
    for k in select jsonb_object_keys(p_rates) loop
      insert into fin.fx_rate (org_id, currency, on_date, rate) values (p_org, upper(k), p_as_on, (p_rates ->> k)::numeric)
      on conflict (org_id, currency, on_date) do update set rate = excluded.rate;
    end loop;
  end if;
  if exists (select 1 from fin.rpt_forex_open(p_org, p_as_on) x where x.closing_rate is null) then
    raise exception 'Enter the closing rate for %', (select string_agg(distinct x.currency, ', ') from fin.rpt_forex_open(p_org, p_as_on) x where x.closing_rate is null);
  end if;
  insert into fin.voucher (org_id, kind, date, reference, narration, reverse_on)
  values (p_org, 'journal', p_as_on, v_ref, 'Unrealised exchange gain or loss on foreign-currency balances as on ' || to_char(p_as_on, 'DD Mon YYYY') || ' (reverses next day)', p_as_on + 1)
  returning id into v_j;
  for r in select * from fin.rpt_forex_open(p_org, p_as_on) x where x.unrealised <> 0 order by x.voucher_id loop
    n := n + 1;
    v_d := r.unrealised;   -- positive is a gain
    insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo)
    values (p_org, v_j, n, case when r.kind = 'sales_invoice' then s.receivable_account else s.payable_account end, r.party_id,
            case when v_d > 0 then v_d else 0 end, case when v_d < 0 then -v_d else 0 end, left(r.number || ' ' || r.currency || ' ' || r.fc_open || ' at ' || r.closing_rate, 200));
    v_net := v_net + v_d;
  end loop;
  if n = 0 then
    delete from fin.voucher where id = v_j;
    return jsonb_build_object('voucher', null, 'lines', 0, 'net', 0);
  end if;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, debit, credit, memo)
  values (p_org, v_j, n + 1, s.forex_account, case when v_net < 0 then -v_net else 0 end, case when v_net > 0 then v_net else 0 end, 'Net unrealised gain or loss');
  if p_post then v_res := fin.post_voucher(v_j); end if;
  return jsonb_build_object('voucher', v_j, 'lines', n, 'net', v_net, 'result', v_res);
end $$;
revoke all on function fin.fx_revalue(uuid, date, jsonb, boolean) from public, anon;
grant execute on function fin.fx_revalue(uuid, date, jsonb, boolean) to authenticated;

-- ------------------------------------------------------------ cost categories report
create or replace function fin.rpt_cost_category_summary(p_org uuid, p_from date, p_to date, p_fund bigint default null)
returns table(category_id bigint, category text, cost_centre_id bigint, code text, name text, income numeric, expense numeric, net numeric)
language sql stable security definer set search_path = '' as $$
  select k.id, coalesce(k.name, 'No category'), c.id, coalesce(c.code, ''), coalesce(c.name, 'Not assigned'),
    coalesce(sum(g.credit - g.debit) filter (where a.root_type = 'income'), 0),
    coalesce(sum(g.debit - g.credit) filter (where a.root_type = 'expense'), 0),
    coalesce(sum(g.credit - g.debit), 0)
  from fin.gl_entry g
  join fin.account a on a.id = g.account_id
  left join fin.cost_centre c on c.id = g.cost_centre_id
  left join fin.cost_category k on k.id = c.category_id
  where g.org_id = p_org and fin.role(p_org) is not null and a.root_type in ('income', 'expense') and not g.is_closing
    and g.date between p_from and p_to and (p_fund is null or g.fund_id = p_fund)
  group by k.id, k.name, c.id, c.code, c.name
  having sum(g.debit) + sum(g.credit) <> 0
  order by 2, 4
$$;
revoke all on function fin.rpt_cost_category_summary(uuid, date, date, bigint) from public, anon;
grant execute on function fin.rpt_cost_category_summary(uuid, date, date, bigint) to authenticated;

-- ------------------------------------------------------------ nightly: post-dated cheques that fell due, then reversals due
create or replace function fin.depth_nightly() returns integer
language plpgsql security definer set search_path = '' as $$
declare o record; n int := 0; v_today date := fin.today();
begin
  perform set_config('fin.system', '1', true);
  for o in select distinct x.org_id from (
             select org_id from fin.pdc where status = 'pending' and cheque_date <= v_today
             union select org_id from fin.voucher where kind = 'journal' and status = 'posted' and reverse_on is not null and reverse_on <= v_today) x
           where fin.subscribed(x.org_id) and not exists (select 1 from fin.demo_site d where d.org_id = x.org_id) loop
    begin
      n := n + fin.pdc_run(o.org_id, v_today) + fin.reversal_run(o.org_id, v_today);
    exception when others then
      insert into fin.recurring_error (org_id, message) values (o.org_id, left(sqlerrm, 400));
    end;
  end loop;
  perform set_config('fin.system', '', true);
  return n;
exception when others then
  perform set_config('fin.system', '', true);
  raise;
end $$;
revoke all on function fin.depth_nightly() from public, anon, authenticated;
grant execute on function fin.depth_nightly() to service_role;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'fin-depth-nightly';
    perform cron.schedule('fin-depth-nightly', '20 21 * * *', 'select fin.depth_nightly();');
  end if;
exception when others then raise warning 'cron not set: %', sqlerrm;
end $$;

notify pgrst, 'reload schema';
commit;
