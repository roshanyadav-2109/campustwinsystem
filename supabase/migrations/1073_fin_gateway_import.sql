-- 1073 Eternity Finance: import past payments from the institution's payment gateway (API or the gateway's CSV report).
-- Staged like the other imports (fin.import_batch): fetch -> preview -> confirm. Nothing touches the books before the confirm.
--   fin.gateway_import       one fetch or upload (a gateway of the organisation, a date range)
--   fin.gateway_import_row   the payments found, with EVERY detail the gateway gave: grouped (detail) and as it came (raw).
--                            The server masks card and account numbers and drops keys and signatures before they get here.
--   fin.gateway_payment      the permanent record of an imported payment: which receipt it became, with the same details.
--                            unique (org, provider, payment id): a payment can never be imported twice.
-- Matching (fin._gateway_import_match): already in Finance (imported before, an online order or payment link that was paid, a
-- receipt that carries the payment id) -> skipped; else a student by the online order, admission number in notes / UDF fields,
-- or a phone or email only one student has; else unmatched.
-- Confirm (fin.gateway_import_commit, in chunks): a student's payment becomes a fee receipt (mode gateway, dated the day it was
-- paid, into the gateway's settlement account) through fin.collect_fee; an online order the system had missed goes through
-- fin.fee_pay_complete; an unmatched one becomes a receipt voucher of the party "Online fees, unmatched" (books off: a receipt
-- of a payer of that name). The gateway fee is posted as an expense only when the books have a bank charges account.
-- A test-mode payment never reaches books of a real institution. Only the owner or a Finance Head. Self-test: scripts/test-1073.sql.
-- Needs 0324-0337, 0861, 0864. Safe to run twice.
begin;

create table if not exists fin.gateway_import (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references core.organisation(id) on delete cascade,
  gateway_id   bigint,                     -- no foreign key: an unused gateway may be removed later
  provider     text not null,
  mode         text not null check (mode in ('live', 'test')),
  source       text not null check (source in ('api', 'csv')),
  file_name    text check (file_name is null or char_length(file_name) <= 200),
  from_date    date,
  to_date      date,
  status       text not null default 'fetching' check (status in ('fetching', 'staged', 'committed', 'cancelled')),
  cursor       jsonb,
  notes        text[] not null default '{}',
  counts       jsonb not null default '{}'::jsonb,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  committed_at timestamptz,
  unique (org_id, id)
);
create index if not exists gateway_import_org on fin.gateway_import (org_id, id desc);

create table if not exists fin.gateway_import_row (
  id                  bigint generated always as identity primary key,
  org_id              uuid not null references core.organisation(id) on delete cascade,
  batch_id            bigint not null,
  payment_id          text not null check (char_length(payment_id) between 1 and 120),
  order_id            text,
  amount              numeric(15,2),
  currency            text,
  gateway_status      text,
  paid_at             timestamptz,
  method              text,
  payer_name          text,
  payer_email         text,
  payer_phone         text,
  fee                 numeric(15,2),
  detail              jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 40000),
  raw                 jsonb not null default '{}'::jsonb check (octet_length(raw::text) <= 80000),
  match               text check (match in ('new', 'existing', 'unmatched')),
  match_note          text,
  match_payer_id      bigint,
  match_order_id      bigint,
  existing_receipt_id bigint,
  outcome             text not null default 'pending' check (outcome in ('pending', 'imported', 'skipped', 'error')),
  error               text check (error is null or char_length(error) <= 400),
  receipt_id          bigint,
  voucher_id          bigint,
  unique (batch_id, payment_id),
  foreign key (org_id, batch_id) references fin.gateway_import (org_id, id) on delete cascade
);
create index if not exists gateway_import_row_list on fin.gateway_import_row (batch_id, match, paid_at);

create table if not exists fin.gateway_payment (
  id                   bigint generated always as identity primary key,
  org_id               uuid not null references core.organisation(id) on delete cascade,
  batch_id             bigint,
  provider             text not null,
  mode                 text not null,
  payment_id           text not null,
  order_id             text,
  amount               numeric(15,2) not null,
  paid_at              timestamptz,
  method               text,
  payer_name           text,
  payer_email          text,
  payer_phone          text,
  fee                  numeric(15,2),
  detail               jsonb not null default '{}'::jsonb,
  raw                  jsonb not null default '{}'::jsonb,
  receipt_id           bigint,            -- fin.fee_receipt
  applicant_receipt_id bigint,
  voucher_id           bigint,            -- the receipt voucher of an unmatched payment
  fee_voucher_id       bigint,            -- the gateway fee's expense entry
  created_by           uuid default auth.uid(),
  created_at           timestamptz not null default now(),
  unique (org_id, provider, payment_id),
  foreign key (org_id, receipt_id) references fin.fee_receipt (org_id, id),
  foreign key (org_id, voucher_id) references fin.voucher (org_id, id)
);
create index if not exists gateway_payment_receipt on fin.gateway_payment (org_id, receipt_id) where receipt_id is not null;

alter table fin.gateway_import enable row level security;
alter table fin.gateway_import_row enable row level security;
alter table fin.gateway_payment enable row level security;
drop policy if exists gateway_import_read on fin.gateway_import;
create policy gateway_import_read on fin.gateway_import for select to authenticated using (org_id = any ((select fin._orgs('_bank_secret_admin'))::uuid[]));
drop policy if exists gateway_import_row_read on fin.gateway_import_row;
create policy gateway_import_row_read on fin.gateway_import_row for select to authenticated using (org_id = any ((select fin._orgs('_bank_secret_admin'))::uuid[]));
drop policy if exists gateway_payment_read on fin.gateway_payment;
create policy gateway_payment_read on fin.gateway_payment for select to authenticated using (org_id = any ((select fin._orgs('_fee_all'))::uuid[]));
revoke all on fin.gateway_import, fin.gateway_import_row, fin.gateway_payment from public, anon, authenticated;
grant select on fin.gateway_import, fin.gateway_import_row, fin.gateway_payment to authenticated;
grant all on fin.gateway_import, fin.gateway_import_row, fin.gateway_payment to service_role;
grant usage, select on all sequences in schema fin to authenticated, service_role;
do $$ declare t text; begin
  foreach t in array array['gateway_import', 'gateway_import_row', 'gateway_payment'] loop
    if t <> 'gateway_import_row' then perform fin.audit_attach(('fin.' || t)::regclass); end if;
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;

-- two details of the same payment into one: group by group, the newer value wins
create or replace function fin._gw_merge(a jsonb, b jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(x.k, case when jsonb_typeof(a -> x.k) = 'object' and jsonb_typeof(b -> x.k) = 'object' then (a -> x.k) || (b -> x.k)
                                            else coalesce(b -> x.k, a -> x.k) end), '{}'::jsonb)
    from (select jsonb_object_keys(coalesce(a, '{}'::jsonb)) k union select jsonb_object_keys(coalesce(b, '{}'::jsonb))) x
$$;

create or replace function fin.gateway_import_start(p_org uuid, p_gateway bigint, p_source text, p_from date default null, p_to date default null, p_file text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting; v bigint;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can import gateway payments'; end if;
  select * into g from fin.gateway_setting where id = p_gateway and org_id = p_org;
  if g.id is null then raise exception 'Choose a gateway'; end if;
  if p_source = 'api' then
    if p_from is null or p_to is null or p_from > p_to then raise exception 'Choose the date range'; end if;
    if p_to > fin.today() then raise exception 'The range cannot go past today'; end if;
    if p_to - p_from > 91 then raise exception 'At most 92 days at a time'; end if;
  elsif p_source <> 'csv' then raise exception 'Unknown source';
  end if;
  -- an abandoned fetch is not kept
  delete from fin.gateway_import where org_id = p_org and status = 'fetching' and created_at < now() - interval '1 day';
  insert into fin.gateway_import (org_id, gateway_id, provider, mode, source, from_date, to_date, file_name)
  values (p_org, g.id, g.provider, g.mode, p_source, p_from, p_to, left(p_file, 200)) returning id into v;
  return v;
end $$;

create or replace function fin._gateway_import_match(p_batch bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.gateway_import;
begin
  select * into b from fin.gateway_import where id = p_batch;
  update fin.gateway_import_row set match = null, match_note = null, match_payer_id = null, match_order_id = null, existing_receipt_id = null
   where batch_id = b.id and outcome in ('pending', 'error');

  -- imported before
  update fin.gateway_import_row r set match = 'existing', match_note = 'Imported earlier', existing_receipt_id = g.receipt_id
    from fin.gateway_payment g
   where r.batch_id = b.id and r.outcome in ('pending', 'error') and g.org_id = b.org_id and g.provider = b.provider and g.payment_id = r.payment_id;

  -- an online order of this gateway (CampusTwin's payments): by payment id, order id or our own id in the order id / notes
  update fin.gateway_import_row r set
      match = case when o.status in ('paid', 'review') and coalesce(o.provider_payment_id, r.payment_id) = r.payment_id then 'existing' else 'new' end,
      match_note = case when o.status = 'paid' and coalesce(o.provider_payment_id, r.payment_id) = r.payment_id then 'Paid online and already recorded'
                        when o.status = 'review' and coalesce(o.provider_payment_id, r.payment_id) = r.payment_id then 'Waiting in Online payments'
                        when o.status in ('paid', 'review') then 'Second payment for an online order already paid'
                        else 'Online payment that was not recorded' end,
      match_order_id = case when o.status not in ('paid', 'review') then o.id end,
      match_payer_id = o.payer_id,
      existing_receipt_id = case when coalesce(o.provider_payment_id, r.payment_id) = r.payment_id then o.receipt_id end
    from (select x.id rid, f.oid from fin.gateway_import_row x cross join lateral (
            select q.oid from (
              (select o.id oid, 1 k from fin.fee_pay_order o where o.org_id = b.org_id and o.provider = b.provider and o.provider_payment_id = x.payment_id limit 1)
              union all (select o.id, 2 from fin.fee_pay_order o where o.org_id = b.org_id and o.provider = b.provider and o.provider_order_id = x.order_id limit 1)
              union all (select o.id, 3 from fin.fee_pay_order o where o.org_id = b.org_id and o.provider = b.provider
                           and o.public_id in (lower(x.order_id), lower(x.detail -> 'notes' ->> 'public_id'), lower(x.detail -> 'notes' ->> 'udf1')) limit 1)
            ) q order by q.k limit 1) f
          where x.batch_id = b.id and x.match is null) m
    join fin.fee_pay_order o on o.id = m.oid
   where r.id = m.rid;

  -- a paid payment link
  update fin.gateway_import_row r set match = 'existing', match_note = 'Paid through a payment link', existing_receipt_id = l.fee_receipt_id
    from fin.pay_link l
   where r.batch_id = b.id and r.match is null and l.org_id = b.org_id and l.payment_id = r.payment_id;

  -- a receipt already carries this payment id
  update fin.gateway_import_row r set match = 'existing', match_note = 'A receipt has this payment id', existing_receipt_id = f.id
    from (select x.id rid, v.ref from fin.gateway_import_row x
           cross join lateral (values (x.payment_id), (b.provider || ' ' || x.payment_id), ('TEST ' || b.provider || ' ' || x.payment_id)) v(ref)
           where x.batch_id = b.id and x.match is null) k
    join fin.fee_receipt f on f.org_id = b.org_id and f.reference = k.ref and f.status = 'posted'
   where r.id = k.rid;
  update fin.gateway_import_row r set match = 'existing', match_note = 'A receipt voucher has this payment id'
    from (select x.id rid, v.ref from fin.gateway_import_row x
           cross join lateral (values (x.payment_id), (b.provider || ' ' || x.payment_id)) v(ref)
           where x.batch_id = b.id and x.match is null) k
    join fin.voucher c on c.org_id = b.org_id and c.kind = 'receipt' and c.reference = k.ref and c.status <> 'cancelled'
   where r.id = k.rid;

  -- the student: admission number in the notes / UDF fields
  update fin.gateway_import_row r set match = 'new', match_payer_id = m.pid, match_note = 'Admission number in the payment notes'
    from (select x.id rid, min(p.id) pid from fin.gateway_import_row x
           cross join lateral jsonb_each_text(coalesce(x.detail -> 'notes', '{}'::jsonb)) n
           join fin.payer p on p.org_id = b.org_id and lower(p.admission_no) = lower(btrim(n.value))
          where x.batch_id = b.id and x.match is null and n.key ~* '(admission|adm.?no|roll|enrol|student.?(id|no)|reg|^udf|merchant_?param|param_?value)'
          group by x.id having count(distinct p.id) = 1) m
   where r.id = m.rid;
  -- an email only one student has
  update fin.gateway_import_row r set match = 'new', match_payer_id = m.pid, match_note = 'Email of the student'
    from (select lower(email) e, min(id) pid from fin.payer where org_id = b.org_id and email is not null group by lower(email) having count(*) = 1) m
   where r.batch_id = b.id and r.match is null and lower(r.payer_email) = m.e;
  -- a phone only one student has (gateways' stand-in numbers are not a phone)
  update fin.gateway_import_row r set match = 'new', match_payer_id = m.pid, match_note = 'Phone of the student'
    from (select right(regexp_replace(phone, '\D', '', 'g'), 10) ph, min(id) pid from fin.payer
           where org_id = b.org_id and length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 10 group by 1 having count(*) = 1) m
   where r.batch_id = b.id and r.match is null and right(regexp_replace(coalesce(r.payer_phone, ''), '\D', '', 'g'), 10) = m.ph
     and m.ph not in ('9999999999', '0000000000');

  update fin.gateway_import_row set match = 'unmatched' where batch_id = b.id and match is null;

  update fin.gateway_import set counts = (
      select jsonb_build_object('total', count(*), 'amount', coalesce(sum(amount), 0),
        'new', count(*) filter (where match = 'new'), 'new_amount', coalesce(sum(amount) filter (where match = 'new'), 0),
        'existing', count(*) filter (where match = 'existing'), 'existing_amount', coalesce(sum(amount) filter (where match = 'existing'), 0),
        'unmatched', count(*) filter (where match = 'unmatched'), 'unmatched_amount', coalesce(sum(amount) filter (where match = 'unmatched'), 0))
        from fin.gateway_import_row where batch_id = b.id)
   where id = b.id;
end $$;

-- One page of fetched payments (or a chunk of a report). Entries without an amount only add detail to a payment. p_done finishes
-- the fetch: extras that found no payment are dropped and the rest are matched.
create or replace function fin.gateway_import_stage(p_batch bigint, p_rows jsonb, p_cursor jsonb default null, p_done boolean default false, p_note text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare b fin.gateway_import; e jsonb; v_id text; n int;
begin
  select * into b from fin.gateway_import where id = p_batch for update;
  if b.id is null or auth.uid() is null or not fin._bank_secret_admin(b.org_id) then raise exception 'Unknown import'; end if;
  if b.status <> 'fetching' then raise exception 'This import is already fetched'; end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 1200 then raise exception 'Too many rows at once'; end if;
  for e in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_id := btrim(coalesce(e ->> 'id', ''));
    continue when v_id = '' or char_length(v_id) > 120;
    insert into fin.gateway_import_row as r (org_id, batch_id, payment_id, order_id, amount, currency, gateway_status, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw)
    values (b.org_id, b.id, v_id, left(e ->> 'order_id', 120), round((e ->> 'amount')::numeric, 2), upper(left(e ->> 'currency', 3)), left(e ->> 'status', 40), (e ->> 'paid_at')::timestamptz,
            left(e ->> 'method', 40), left(e -> 'payer' ->> 'name', 120), lower(left(e -> 'payer' ->> 'email', 200)), left(e -> 'payer' ->> 'phone', 20),
            round((e ->> 'fee')::numeric, 2), coalesce(e -> 'detail', '{}'::jsonb), coalesce(e -> 'raw', '{}'::jsonb))
    on conflict (batch_id, payment_id) do update set
      order_id = coalesce(excluded.order_id, r.order_id), amount = coalesce(excluded.amount, r.amount), currency = coalesce(excluded.currency, r.currency),
      gateway_status = coalesce(excluded.gateway_status, r.gateway_status), paid_at = coalesce(excluded.paid_at, r.paid_at), method = coalesce(excluded.method, r.method),
      payer_name = coalesce(excluded.payer_name, r.payer_name), payer_email = coalesce(excluded.payer_email, r.payer_email), payer_phone = coalesce(excluded.payer_phone, r.payer_phone),
      fee = coalesce(excluded.fee, r.fee), detail = fin._gw_merge(r.detail, excluded.detail), raw = r.raw || excluded.raw;
  end loop;
  select count(*) into n from fin.gateway_import_row where batch_id = b.id;
  if n > 20000 then raise exception 'Too many payments for one import: choose a shorter date range'; end if;
  update fin.gateway_import set cursor = p_cursor, notes = case when p_note is null or left(p_note, 200) = any (notes) then notes else notes || left(p_note, 200) end where id = b.id;
  if p_done then
    delete from fin.gateway_import_row where batch_id = b.id and (amount is null or amount <= 0 or paid_at is null);
    perform fin._gateway_import_match(b.id);
    update fin.gateway_import set status = 'staged', cursor = null where id = b.id;
    select count(*) into n from fin.gateway_import_row where batch_id = b.id;
  end if;
  return n;
end $$;

-- Confirm, a chunk at a time (call again while 'left' is above zero).
create or replace function fin.gateway_import_commit(p_batch bigint, p_unmatched boolean default false, p_account bigint default null, p_limit integer default 25, p_retry boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b fin.gateway_import; r fin.gateway_import_row; o fin.fee_pay_order; g fin.gateway_setting; v_books boolean; v_acc bigint; v_charges bigint;
        v_link bigint; v_rc bigint; v_ar bigint; v_vid bigint; v_fee_vid bigint; v_party bigint; v_payer bigint; v_no text; v_day date; v_ref text;
        c record; v_left int; v_done int := 0; v_err int := 0; v_skip int := 0;
begin
  select * into b from fin.gateway_import where id = p_batch for update;
  if b.id is null or auth.uid() is null or not fin._bank_secret_admin(b.org_id) then raise exception 'Unknown import'; end if;
  if b.status not in ('staged', 'committed') then raise exception 'This import cannot be confirmed'; end if;
  v_books := fin.books_on(b.org_id);
  if b.mode = 'test' and v_books and (coalesce(cardinality(fin._link_my_schools(b.org_id)), 0) = 0
       or exists (select 1 from unnest(fin._link_my_schools(b.org_id)) x join public.school s on s.id = x where not coalesce(s.is_sample, false))) then
    raise exception 'These are test-mode payments: no money moved, so they are not recorded in the books';
  end if;
  select * into g from fin.gateway_setting where id = b.gateway_id and org_id = b.org_id;
  if v_books then
    v_acc := coalesce(p_account, g.receipt_account, (select f.default_bank_account from fin.fee_settings f where f.org_id = b.org_id));
    if v_acc is null or not exists (select 1 from fin.account a where a.id = v_acc and a.org_id = b.org_id and a.account_type in ('bank', 'cash') and a.active) then
      raise exception 'Choose the bank account the money settles into';
    end if;
    select a.id into v_charges from fin.account a where a.org_id = b.org_id and a.root_type = 'expense' and a.active and not a.is_group
      and a.name ~* '(bank|gateway) *(charge|commission|fee)' order by (a.name ~* 'bank charge') desc, a.code limit 1;
  end if;
  if p_retry then update fin.gateway_import_row set outcome = 'pending', error = null where batch_id = b.id and outcome = 'error'; end if;

  -- what was in Finance already keeps the gateway's details with its receipt
  insert into fin.gateway_payment (org_id, batch_id, provider, mode, payment_id, order_id, amount, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw, receipt_id)
  select x.org_id, b.id, b.provider, b.mode, x.payment_id, x.order_id, x.amount, x.paid_at, x.method, x.payer_name, x.payer_email, x.payer_phone, x.fee, x.detail, x.raw, x.existing_receipt_id
    from fin.gateway_import_row x where x.batch_id = b.id and x.match = 'existing' and x.existing_receipt_id is not null
  on conflict (org_id, provider, payment_id) do nothing;

  for r in select * from fin.gateway_import_row x where x.batch_id = b.id and x.outcome = 'pending'
              and (x.match = 'new' or (p_unmatched and x.match = 'unmatched'))
            order by x.paid_at, x.id limit greatest(1, least(coalesce(p_limit, 25), 50)) loop
    begin
      if coalesce(r.currency, 'INR') <> 'INR' then raise exception 'Only rupee payments can be imported'; end if;
      v_link := null; v_rc := null; v_ar := null; v_vid := null; v_fee_vid := null;
      v_day := least((r.paid_at at time zone 'Asia/Kolkata')::date, fin.today());
      v_ref := left(case when b.mode = 'test' then 'TEST ' else '' end || b.provider || ' ' || r.payment_id, 80);
      insert into fin.gateway_payment (org_id, batch_id, provider, mode, payment_id, order_id, amount, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw)
      values (b.org_id, b.id, b.provider, b.mode, r.payment_id, r.order_id, r.amount, r.paid_at, r.method, r.payer_name, r.payer_email, r.payer_phone, r.fee, r.detail, r.raw)
      on conflict (org_id, provider, payment_id) do nothing returning id into v_link;
      if v_link is null then
        update fin.gateway_import_row set outcome = 'skipped', match = 'existing', match_note = 'Imported earlier' where id = r.id;
        v_skip := v_skip + 1; continue;
      end if;

      o := null;
      if r.match_order_id is not null then select * into o from fin.fee_pay_order x where x.id = r.match_order_id and x.org_id = b.org_id; end if;
      if o.id is not null and r.amount >= o.amount and not (o.mode = 'test' and v_books) then
        select * into c from fin.fee_pay_complete(o.public_id, r.payment_id, r.amount, r.order_id, r.paid_at, r.method, r.fee);
        if not c.ok then raise exception '%', coalesce(c.message, 'The online order could not be completed'); end if;
        select x.receipt_id, x.applicant_receipt_id into v_rc, v_ar from fin.fee_pay_order x where x.id = o.id;
      elsif o.id is not null and o.kind = 'application' then
        raise exception 'This admission fee did not match its order: see Online payments';
      elsif r.match_payer_id is not null then
        v_rc := fin.collect_fee(b.org_id, r.match_payer_id, r.amount, 'gateway', v_day, v_ref, v_acc, null, null, null, 'Online import', null,
                                left(case when b.mode = 'test' then 'TEST payment: no money was received' else 'Imported from ' || b.provider end, 300));
      elsif v_books then
        insert into fin.party (org_id, kind, name) values (b.org_id, 'customer', 'Online fees, unmatched') on conflict (org_id, name) do nothing;
        select p.id into v_party from fin.party p where p.org_id = b.org_id and p.name = 'Online fees, unmatched';
        insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, reference, narration)
        values (b.org_id, 'receipt', v_day, v_party, v_acc, r.amount, v_ref,
                left('Online payment not matched to a student: ' || concat_ws(', ', r.payer_name, r.payer_phone, r.payer_email), 500)) returning id into v_vid;
        perform set_config('fin.cashier_post', '1', true);
        v_no := fin.post_voucher(v_vid);
        perform set_config('fin.cashier_post', '', true);
        if v_no is null or v_no like 'pending:%' then raise exception 'The receipt voucher needs approval: switch the rule off for this import'; end if;
      else
        select p.id into v_payer from fin.payer p where p.org_id = b.org_id and p.admission_no = 'ONLINE-UNMATCHED';
        if v_payer is null then
          insert into fin.party (org_id, kind, name) values (b.org_id, 'customer', 'Online fees, unmatched') on conflict (org_id, name) do nothing;
          select p.id into v_party from fin.party p where p.org_id = b.org_id and p.name = 'Online fees, unmatched';
          insert into fin.payer (org_id, party_id, admission_no, name) values (b.org_id, v_party, 'ONLINE-UNMATCHED', 'Online fees, unmatched') returning id into v_payer;
        end if;
        v_rc := fin.collect_fee(b.org_id, v_payer, r.amount, 'gateway', v_day, v_ref, null, null, null, null, 'Online import', null,
                                left('Not matched to a student: ' || concat_ws(', ', r.payer_name, r.payer_phone, r.payer_email), 300));
      end if;

      if v_books and v_charges is not null and coalesce(r.fee, 0) > 0 and r.fee < r.amount then
        begin
          v_fee_vid := fin._fee_journal(b.org_id, v_day, left('Gateway fee ' || v_ref, 500), jsonb_build_array(
            jsonb_build_object('account_id', v_charges, 'debit', r.fee, 'memo', 'Gateway fee'),
            jsonb_build_object('account_id', v_acc, 'credit', r.fee, 'memo', 'Gateway fee')));
        exception when others then v_fee_vid := null;      -- the receipt matters more than the fee entry
        end;
      end if;

      update fin.gateway_payment set receipt_id = v_rc, applicant_receipt_id = v_ar, voucher_id = v_vid, fee_voucher_id = v_fee_vid where id = v_link;
      update fin.gateway_import_row set outcome = 'imported', receipt_id = v_rc, voucher_id = v_vid, error = null where id = r.id;
      v_done := v_done + 1;
    exception when others then
      update fin.gateway_import_row set outcome = 'error', error = left(sqlerrm, 400) where id = r.id;
      v_err := v_err + 1;
    end;
  end loop;

  select count(*) into v_left from fin.gateway_import_row x where x.batch_id = b.id and x.outcome = 'pending' and (x.match = 'new' or (p_unmatched and x.match = 'unmatched'));
  if v_left = 0 then update fin.gateway_import set status = 'committed', committed_at = coalesce(committed_at, now()) where id = b.id; end if;
  return jsonb_build_object('imported', v_done, 'errors', v_err, 'skipped', v_skip, 'left', v_left);
end $$;

create or replace function fin.gateway_import_cancel(p_batch bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.gateway_import;
begin
  select * into b from fin.gateway_import where id = p_batch for update;
  if b.id is null or auth.uid() is null or not fin._bank_secret_admin(b.org_id) then raise exception 'Unknown import'; end if;
  if b.status = 'committed' or exists (select 1 from fin.gateway_import_row where batch_id = b.id and outcome = 'imported') then
    raise exception 'Some payments are already imported';
  end if;
  update fin.gateway_import set status = 'cancelled' where id = b.id;
  delete from fin.gateway_import_row where batch_id = b.id;
end $$;

revoke all on function fin._gw_merge(jsonb, jsonb), fin._gateway_import_match(bigint), fin.gateway_import_start(uuid, bigint, text, date, date, text),
  fin.gateway_import_stage(bigint, jsonb, jsonb, boolean, text), fin.gateway_import_commit(bigint, boolean, bigint, integer, boolean), fin.gateway_import_cancel(bigint)
  from public, anon, authenticated;
grant execute on function fin.gateway_import_start(uuid, bigint, text, date, date, text), fin.gateway_import_stage(bigint, jsonb, jsonb, boolean, text),
  fin.gateway_import_commit(bigint, boolean, bigint, integer, boolean), fin.gateway_import_cancel(bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
