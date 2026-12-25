-- 1077 Eternity Finance: record every successful payment on the institution's gateway the moment it happens, including payments
-- Eternity did not start (the gateway's own links, the institution's website or forms), plus a nightly sweep. Builds on 1073:
--   fin.gateway_hook      one per gateway: the secret address the gateway posts its notices to, what to do with a payment that
--                         matches no student, and when the last notice and sync were.
--   the "inbox"           one fin.gateway_import per gateway (source 'notice'): notices and the sweep stage their payments there,
--                         matched and posted with the importer's own matching and posting (same receipts, same detail panel).
--                         What is left pending or failed there is the "To review" list.
--   fin.gateway_payment   refunds reported later are kept on the payment (nothing is deleted).
-- Signatures are checked by the Finance server before anything here is called; these functions take the service key only.
-- Self-test: scripts/test-1077.sql. Needs 0864, 1073. Safe to run twice.
begin;

create table if not exists fin.gateway_hook (
  gateway_id       bigint primary key references fin.gateway_setting(id) on delete cascade,
  org_id           uuid not null references core.organisation(id) on delete cascade,
  token            text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  post_unmatched   boolean not null default false,
  account_email    text check (account_email is null or char_length(account_email) <= 200),   -- Easebuzz's history API asks for it
  last_notice_at   timestamptz,
  last_notice_note text,
  last_bad_at      timestamptz,
  last_bad_note    text,
  last_sync_at     timestamptz,
  last_sync_note   text,
  sync_cursor      jsonb,          -- a sweep that is part way
  sync_from        date,
  sync_to          date,
  sync_claimed_at  timestamptz
);
alter table fin.gateway_hook enable row level security;       -- no policy: read only through fin.gateway_hooks
revoke all on fin.gateway_hook from public, anon, authenticated;
grant all on fin.gateway_hook to service_role;
-- a status stamp on every notice is not a change to the books
drop trigger if exists audit_change on fin.gateway_hook;
drop trigger if exists write_guard on fin.gateway_hook;

alter table fin.gateway_import drop constraint if exists gateway_import_source_check;
alter table fin.gateway_import add constraint gateway_import_source_check check (source in ('api', 'csv', 'notice'));
create unique index if not exists gateway_import_inbox on fin.gateway_import (org_id, gateway_id) where source = 'notice';

alter table fin.gateway_payment add column if not exists refunded numeric(15,2) not null default 0;
alter table fin.gateway_payment add column if not exists refund_at timestamptz;
alter table fin.gateway_payment add column if not exists refund_noted_at timestamptz;
create index if not exists gateway_payment_refunds on fin.gateway_payment (org_id) where refunded > 0 and refund_noted_at is null;
create index if not exists gateway_payment_order on fin.gateway_payment (org_id, provider, order_id);

-- Webhook secret (0865): also the password HDFC sends with its notices, and the test gateway's signing secret.
create or replace function fin.fee_gw_webhook_secret(p_org uuid, p_id bigint, p_new boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting; v text;
begin
  if auth.uid() is null or not (fin._bank_secret_admin(p_org) or fin.it_here(p_org)) then raise exception 'Only the account owner or a Finance Head can change gateway keys'; end if;
  select * into g from fin.gateway_setting where id = p_id and org_id = p_org for update;
  if g.id is null then raise exception 'Unknown gateway'; end if;
  if g.provider not in ('razorpay', 'hdfc', 'test') then raise exception 'This gateway signs its notices with its own keys'; end if;
  if coalesce(g.hints, '{}'::jsonb) ? 'webhook_secret' and not coalesce(p_new, false) then
    raise exception 'A webhook secret is saved already. Make a new one only when you change it at the gateway too';
  end if;
  v := encode(extensions.gen_random_bytes(case when g.provider = 'hdfc' then 16 else 32 end), 'hex');
  perform fin._gw_keys_put(g.id, jsonb_build_object('webhook_secret', v));
  insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'webhook_secret_made', jsonb_build_object('gateway', g.id, 'by', auth.uid()));
  perform fin._gw_log_it(p_org, g.id, 'webhook_secret');
  return v;
end $$;

-- ------------------------------------------------------------ matching (1073), plus payment links known by description and
-- hosted gateways known by their order id (a notice and a report may give the same payment different ids)
create or replace function fin._gateway_import_match(p_batch bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.gateway_import; lk record;
begin
  select * into b from fin.gateway_import where id = p_batch;
  update fin.gateway_import_row set match = null, match_note = null, match_payer_id = null, match_order_id = null, existing_receipt_id = null
   where batch_id = b.id and outcome in ('pending', 'error');

  -- imported before
  update fin.gateway_import_row x set match = 'existing', match_note = 'Imported earlier', existing_receipt_id = g.receipt_id
    from fin.gateway_payment g
   where x.batch_id = b.id and x.outcome in ('pending', 'error') and g.org_id = b.org_id and g.provider = b.provider and g.payment_id = x.payment_id;
  if b.provider in ('payu', 'easebuzz', 'hdfc', 'ccavenue') then
    update fin.gateway_import_row x set match = 'existing', match_note = 'Imported earlier', existing_receipt_id = g.receipt_id
      from fin.gateway_payment g
     where x.batch_id = b.id and x.outcome in ('pending', 'error') and x.match is null
       and g.org_id = b.org_id and g.provider = b.provider and g.order_id = x.order_id and g.amount = x.amount;
  end if;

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

  -- a paid payment link: by payment id, or (Razorpay) by the link the payment names
  update fin.gateway_import_row r set match = 'existing', match_note = 'Paid through a payment link', existing_receipt_id = l.fee_receipt_id
    from fin.pay_link l
   where r.batch_id = b.id and r.match is null and l.org_id = b.org_id and l.payment_id = r.payment_id;
  if b.provider = 'razorpay' then
    for lk in select x.id rid, x.payment_id, x.amount, l.id lid from fin.gateway_import_row x
              join fin.pay_link l on l.org_id = b.org_id
               and l.rzp_id in (x.detail -> 'payment' ->> 'Payment link id',
                                case when x.detail -> 'payment' ->> 'Description' ~ '^#[A-Za-z0-9]{8,}$' then 'plink_' || substr(x.detail -> 'payment' ->> 'Description', 2) end)
             where x.batch_id = b.id and x.match is null and x.outcome = 'pending' loop
      perform fin._pay_link_apply(l, 'paid', (lk.amount * 100)::bigint, lk.payment_id) from fin.pay_link l where l.id = lk.lid;
      update fin.gateway_import_row set match = 'existing', match_note = 'Paid through a payment link' where id = lk.rid;
    end loop;
  end if;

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

-- ------------------------------------------------------------ posting (1073's confirm), shared by the confirm, the notices,
-- the sweep and "To review". The caller has checked who may; a system caller has no signed-in person.
create or replace function fin._gateway_post(p_batch bigint, p_unmatched boolean, p_account bigint, p_limit integer, p_only bigint[] default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b fin.gateway_import; r fin.gateway_import_row; o fin.fee_pay_order; g fin.gateway_setting; v_books boolean; v_acc bigint; v_charges bigint;
        v_link bigint; v_rc bigint; v_ar bigint; v_vid bigint; v_fee_vid bigint; v_party bigint; v_payer bigint; v_no text; v_day date; v_ref text;
        c record; v_left int; v_done int := 0; v_err int := 0; v_skip int := 0; v_sample boolean := true; v_auto boolean;
begin
  select * into b from fin.gateway_import where id = p_batch for update;
  v_auto := b.source = 'notice';
  v_books := fin.books_on(b.org_id);
  if b.mode = 'test' and v_books then
    v_sample := coalesce(cardinality(fin._link_my_schools(b.org_id)), 0) > 0
      and not exists (select 1 from unnest(fin._link_my_schools(b.org_id)) x join public.school s on s.id = x where not coalesce(s.is_sample, false));
  end if;
  select * into g from fin.gateway_setting where id = b.gateway_id and org_id = b.org_id;
  if v_books then
    v_acc := coalesce(p_account, g.receipt_account, (select f.default_bank_account from fin.fee_settings f where f.org_id = b.org_id));
    if v_acc is not null and not exists (select 1 from fin.account a where a.id = v_acc and a.org_id = b.org_id and a.account_type in ('bank', 'cash') and a.active) then
      v_acc := null;
    end if;
    select a.id into v_charges from fin.account a where a.org_id = b.org_id and a.root_type = 'expense' and a.active and not a.is_group
      and a.name ~* '(bank|gateway) *(charge|commission|fee)' order by (a.name ~* 'bank charge') desc, a.code limit 1;
  end if;

  -- what was in Finance already keeps the gateway's details with its receipt
  insert into fin.gateway_payment (org_id, batch_id, provider, mode, payment_id, order_id, amount, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw, receipt_id)
  select x.org_id, b.id, b.provider, b.mode, x.payment_id, x.order_id, x.amount, x.paid_at, x.method, x.payer_name, x.payer_email, x.payer_phone, x.fee, x.detail, x.raw, x.existing_receipt_id
    from fin.gateway_import_row x where x.batch_id = b.id and x.match = 'existing' and x.existing_receipt_id is not null and x.outcome = 'pending'
  on conflict (org_id, provider, payment_id) do nothing;
  if v_auto then
    update fin.gateway_import_row set outcome = 'skipped' where batch_id = b.id and match = 'existing' and outcome in ('pending', 'error');
  end if;

  for r in select * from fin.gateway_import_row x where x.batch_id = b.id and x.outcome = 'pending'
              and (x.match = 'new' or (p_unmatched and x.match = 'unmatched'))
              and (p_only is null or x.id = any (p_only))
            order by x.paid_at, x.id limit greatest(1, least(coalesce(p_limit, 25), 50)) loop
    begin
      if auth.uid() is null then perform set_config('fin.system', '1', true); end if;   -- fee_pay_complete clears it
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
      if o.id is not null and v_auto then
        -- an order Eternity made: exactly the path its own notice takes (a test order records nothing in real books)
        select * into c from fin.fee_pay_complete(o.public_id, r.payment_id, r.amount, r.order_id, r.paid_at, r.method, r.fee);
        select x.receipt_id, x.applicant_receipt_id into v_rc, v_ar from fin.fee_pay_order x where x.id = o.id;
        if not c.ok then          -- kept for the office in Online payments
          update fin.gateway_payment set receipt_id = v_rc, applicant_receipt_id = v_ar where id = v_link;
          update fin.gateway_import_row set outcome = 'skipped', match_note = left(coalesce(c.message, 'Waiting in Online payments'), 200) where id = r.id;
          v_skip := v_skip + 1; continue;
        end if;
      elsif b.mode = 'test' and v_books and not v_sample then
        raise exception 'These are test-mode payments: no money moved, so they are not recorded in the books';
      elsif v_books and v_acc is null then
        raise exception 'Choose the bank account the money settles into';
      elsif o.id is not null and r.amount >= o.amount and not (o.mode = 'test' and v_books) then
        select * into c from fin.fee_pay_complete(o.public_id, r.payment_id, r.amount, r.order_id, r.paid_at, r.method, r.fee);
        if not c.ok then raise exception '%', coalesce(c.message, 'The online order could not be completed'); end if;
        select x.receipt_id, x.applicant_receipt_id into v_rc, v_ar from fin.fee_pay_order x where x.id = o.id;
      elsif o.id is not null and o.kind = 'application' then
        raise exception 'This admission fee did not match its order: see Online payments';
      elsif r.match_payer_id is not null then
        if auth.uid() is null then perform set_config('fin.system', '1', true); end if;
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

      if v_books and v_charges is not null and v_acc is not null and coalesce(r.fee, 0) > 0 and r.fee < r.amount and not (b.mode = 'test' and not v_sample) then
        begin
          if auth.uid() is null then perform set_config('fin.system', '1', true); end if;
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
  if auth.uid() is null then perform set_config('fin.system', '', true); end if;

  -- a payment recorded here is no longer waiting in "To review"
  update fin.gateway_import_row x set outcome = 'skipped', match = 'existing', match_note = 'Imported earlier'
    from fin.gateway_import i, fin.gateway_payment p
   where i.org_id = b.org_id and i.source = 'notice' and i.provider = b.provider and x.batch_id = i.id and x.outcome in ('pending', 'error')
     and p.org_id = b.org_id and p.provider = b.provider and p.payment_id = x.payment_id;

  select count(*) into v_left from fin.gateway_import_row x where x.batch_id = b.id and x.outcome = 'pending' and (x.match = 'new' or (p_unmatched and x.match = 'unmatched'))
     and (p_only is null or x.id = any (p_only));
  return jsonb_build_object('imported', v_done, 'errors', v_err, 'skipped', v_skip, 'left', v_left);
end $$;

create or replace function fin.gateway_import_commit(p_batch bigint, p_unmatched boolean default false, p_account bigint default null, p_limit integer default 25, p_retry boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare b fin.gateway_import; v jsonb; v_acc bigint;
begin
  select * into b from fin.gateway_import where id = p_batch for update;
  if b.id is null or auth.uid() is null or not fin._bank_secret_admin(b.org_id) then raise exception 'Unknown import'; end if;
  if b.status not in ('staged', 'committed') or b.source = 'notice' then raise exception 'This import cannot be confirmed'; end if;
  if fin.books_on(b.org_id) then
    if b.mode = 'test' and (coalesce(cardinality(fin._link_my_schools(b.org_id)), 0) = 0
         or exists (select 1 from unnest(fin._link_my_schools(b.org_id)) x join public.school s on s.id = x where not coalesce(s.is_sample, false))) then
      raise exception 'These are test-mode payments: no money moved, so they are not recorded in the books';
    end if;
    v_acc := coalesce(p_account, (select g.receipt_account from fin.gateway_setting g where g.id = b.gateway_id and g.org_id = b.org_id),
                      (select f.default_bank_account from fin.fee_settings f where f.org_id = b.org_id));
    if v_acc is null or not exists (select 1 from fin.account a where a.id = v_acc and a.org_id = b.org_id and a.account_type in ('bank', 'cash') and a.active) then
      raise exception 'Choose the bank account the money settles into';
    end if;
  end if;
  if p_retry then update fin.gateway_import_row set outcome = 'pending', error = null where batch_id = b.id and outcome = 'error'; end if;
  v := fin._gateway_post(b.id, p_unmatched, p_account, p_limit);
  if (v ->> 'left')::int = 0 then update fin.gateway_import set status = 'committed', committed_at = coalesce(committed_at, now()) where id = b.id; end if;
  return v;
end $$;

-- ------------------------------------------------------------ refunds reported for a payment: kept on it, nothing removed
create or replace function fin._gw_refunds(p_org uuid, p_provider text, p_payment text, p_detail jsonb, p_raw jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare gp fin.gateway_payment; o fin.fee_pay_order; v_sum numeric; e record; v_found boolean := false;
begin
  select * into gp from fin.gateway_payment where org_id = p_org and provider = p_provider and payment_id = p_payment for update;
  if gp.id is not null then
    update fin.gateway_payment set detail = fin._gw_merge(detail, coalesce(p_detail, '{}'::jsonb)), raw = raw || coalesce(p_raw, '{}'::jsonb)
     where id = gp.id returning * into gp;
    v_found := true;
  end if;
  select * into o from fin.fee_pay_order x where x.org_id = p_org and x.provider = p_provider and x.provider_payment_id = p_payment;
  if o.id is not null then
    -- Eternity's own order: the refund goes to Online payments as its own notice would put it there
    for e in select key, value from jsonb_each(coalesce(p_detail -> 'refunds', '{}'::jsonb)) where key <> 'summary' loop
      if coalesce(e.value ->> 'Status', '') !~* '(fail|cancel|pending|initiated)' and e.value ->> 'Amount' ~ '^\d+(\.\d+)?$' then
        perform fin.fee_pay_refund(o.public_id, (e.value ->> 'Amount')::numeric, e.key, 'refund');
        v_found := true;
      end if;
    end loop;
  end if;
  if gp.id is not null then
    select greatest(
        coalesce(sum((x.value ->> 'Amount')::numeric) filter (where x.key <> 'summary' and x.value ->> 'Amount' ~ '^\d+(\.\d+)?$'
                   and coalesce(x.value ->> 'Status', '') !~* '(fail|cancel|pending|initiated)'), 0),
        coalesce(max((x.value ->> 'Amount refunded')::numeric) filter (where x.value ->> 'Amount refunded' ~ '^\d+(\.\d+)?$'), 0))
      into v_sum from jsonb_each(coalesce(gp.detail -> 'refunds', '{}'::jsonb)) x;
    v_sum := least(coalesce(v_sum, 0), gp.amount);
    if v_sum > gp.refunded then
      update fin.gateway_payment set refunded = v_sum, refund_at = now(), refund_noted_at = case when o.id is not null then now() end where id = gp.id;
    end if;
  end if;
  return v_found;
end $$;

-- ------------------------------------------------------------ notices and the sweep (service key only)
create or replace function fin.gateway_hook_svc(p_token text)
returns table (gateway_id bigint, org_id uuid, provider text, mode text, config jsonb, secret text)
language sql stable security definer set search_path = '' as $$
  select g.id, g.org_id, g.provider, g.mode, g.config || case when g.key_id is not null then jsonb_build_object('key_id', g.key_id) else '{}'::jsonb end,
         nullif(fin._gw_keys(g.id), '{}'::jsonb)::text
    from fin.gateway_hook h join fin.gateway_setting g on g.id = h.gateway_id
   where h.token = p_token
$$;

create or replace function fin.gateway_hook_mark(p_gateway bigint, p_kind text, p_note text default null) returns void
language sql security definer set search_path = '' as $$
  insert into fin.gateway_hook (gateway_id, org_id) select g.id, g.org_id from fin.gateway_setting g where g.id = p_gateway on conflict (gateway_id) do nothing;
  update fin.gateway_hook set
      last_notice_at = case when p_kind = 'notice' then now() else last_notice_at end,
      last_notice_note = case when p_kind = 'notice' then left(p_note, 200) else last_notice_note end,
      last_bad_at = case when p_kind = 'bad' then now() else last_bad_at end,
      last_bad_note = case when p_kind = 'bad' then left(p_note, 200) else last_bad_note end
   where gateway_id = p_gateway;
$$;

-- Stage the payments a notice or the sweep brought, match them and record what can be recorded (a few at a time; call again with
-- no rows while 'left' is above zero). A row may carry "hold": why it must be checked by a person before it is recorded.
create or replace function fin.gateway_inbox_add(p_gateway bigint, p_rows jsonb default '[]'::jsonb, p_via text default 'notice')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare g fin.gateway_setting; h fin.gateway_hook; v_batch bigint; e jsonb; v_id text; v_amt numeric; v jsonb; v_refunds int := 0;
begin
  select * into g from fin.gateway_setting where id = p_gateway;
  if g.id is null then raise exception 'Unknown gateway'; end if;
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_rows, '[]'::jsonb)) > 1200 then raise exception 'Too many rows at once'; end if;
  perform pg_advisory_xact_lock(hashtextextended('fin.gateway_inbox:' || g.id, 0));
  insert into fin.gateway_hook (gateway_id, org_id) values (g.id, g.org_id) on conflict (gateway_id) do nothing;
  select * into h from fin.gateway_hook where gateway_id = g.id;
  select id into v_batch from fin.gateway_import where org_id = g.org_id and gateway_id = g.id and source = 'notice';
  if v_batch is null then
    insert into fin.gateway_import (org_id, gateway_id, provider, mode, source, status)
    values (g.org_id, g.id, g.provider, g.mode, 'notice', 'staged') returning id into v_batch;
  end if;

  -- payments first, then the records that only add detail (settlement, refunds)
  for e in select value from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) order by (value ->> 'amount') nulls last loop
    v_id := btrim(coalesce(e ->> 'id', ''));
    continue when v_id = '' or char_length(v_id) > 120;
    v_amt := round((e ->> 'amount')::numeric, 2);
    if v_amt is not null and v_amt > 0 and not exists (select 1 from fin.gateway_payment p where p.org_id = g.org_id and p.provider = g.provider and p.payment_id = v_id) then
      insert into fin.gateway_import_row as r (org_id, batch_id, payment_id, order_id, amount, currency, gateway_status, paid_at, method, payer_name, payer_email, payer_phone, fee, detail, raw, outcome, error)
      values (g.org_id, v_batch, v_id, left(e ->> 'order_id', 120), v_amt, upper(left(e ->> 'currency', 3)), left(e ->> 'status', 40), coalesce((e ->> 'paid_at')::timestamptz, now()),
              left(e ->> 'method', 40), left(e -> 'payer' ->> 'name', 120), lower(left(e -> 'payer' ->> 'email', 200)), left(e -> 'payer' ->> 'phone', 20),
              round((e ->> 'fee')::numeric, 2), coalesce(e -> 'detail', '{}'::jsonb), coalesce(e -> 'raw', '{}'::jsonb),
              case when e ? 'hold' then 'error' else 'pending' end, left(e ->> 'hold', 400))
      on conflict (batch_id, payment_id) do update set
        order_id = coalesce(excluded.order_id, r.order_id), method = coalesce(excluded.method, r.method), fee = coalesce(excluded.fee, r.fee),
        payer_name = coalesce(excluded.payer_name, r.payer_name), payer_email = coalesce(excluded.payer_email, r.payer_email), payer_phone = coalesce(excluded.payer_phone, r.payer_phone),
        detail = fin._gw_merge(r.detail, excluded.detail), raw = r.raw || excluded.raw,
        -- the gateway's own history confirms a payment that was held
        outcome = case when p_via = 'sync' and r.outcome = 'error' and excluded.outcome = 'pending' then 'pending' else r.outcome end,
        error = case when p_via = 'sync' and excluded.outcome = 'pending' then null else r.error end
      where r.outcome in ('pending', 'error');
    else
      update fin.gateway_import_row r set detail = fin._gw_merge(r.detail, coalesce(e -> 'detail', '{}'::jsonb)), raw = r.raw || coalesce(e -> 'raw', '{}'::jsonb)
       where r.batch_id = v_batch and r.payment_id = v_id and r.outcome in ('pending', 'error');
      if coalesce(e -> 'detail' -> 'refunds', '{}'::jsonb) <> '{}'::jsonb then
        if fin._gw_refunds(g.org_id, g.provider, v_id, e -> 'detail', e -> 'raw') then v_refunds := v_refunds + 1; end if;
      else
        update fin.gateway_payment p set detail = fin._gw_merge(p.detail, coalesce(e -> 'detail', '{}'::jsonb)), raw = p.raw || coalesce(e -> 'raw', '{}'::jsonb)
         where p.org_id = g.org_id and p.provider = g.provider and p.payment_id = v_id
           and not (p.raw @> coalesce(e -> 'raw', '{}'::jsonb));
      end if;
    end if;
  end loop;

  perform fin._gateway_import_match(v_batch);
  v := fin._gateway_post(v_batch, h.post_unmatched, null, 10);
  return v || jsonb_build_object('refunds', v_refunds,
    'review', (select count(*) from fin.gateway_import_row x where x.batch_id = v_batch and x.outcome in ('pending', 'error')));
end $$;

-- The next gateway the nightly sweep should read: live, keys saved, one that can list payments, not read in the last 20 hours
-- (or part way). Claimed for a few minutes so two runs never read the same one.
create or replace function fin.gateway_sweep_next()
returns table (gateway_id bigint, org_id uuid, provider text, mode text, config jsonb, secret text, account_email text, cursor jsonb, from_date date, to_date date)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v bigint;
begin
  insert into fin.gateway_hook (gateway_id, org_id)
  select g.id, g.org_id from fin.gateway_setting g
   where g.mode = 'live' and g.provider in ('razorpay', 'cashfree', 'payu', 'easebuzz', 'ccavenue') and fin._gw_ready(g)
  on conflict (gateway_id) do nothing;
  select h.gateway_id into v from fin.gateway_hook h join fin.gateway_setting g on g.id = h.gateway_id
   where g.mode = 'live' and g.provider in ('razorpay', 'cashfree', 'payu', 'easebuzz', 'ccavenue') and fin._gw_ready(g) and fin.writable(g.org_id)
     and (g.provider <> 'easebuzz' or h.account_email is not null)
     and (h.sync_claimed_at is null or h.sync_claimed_at < now() - interval '4 minutes')
     and (h.sync_cursor is not null or h.last_sync_at is null or h.last_sync_at < now() - interval '20 hours')
   order by h.last_sync_at nulls first, h.gateway_id limit 1 for update of h skip locked;
  if v is null then return; end if;
  update fin.gateway_hook h set sync_claimed_at = now(),
      sync_from = case when h.sync_cursor is null then fin.today() - case when g.provider = 'cashfree' then 5 else 2 end else h.sync_from end,
      sync_to = case when h.sync_cursor is null then fin.today() else h.sync_to end
    from fin.gateway_setting g where h.gateway_id = v and g.id = v;
  return query select g.id, g.org_id, g.provider, g.mode, g.config || case when g.key_id is not null then jsonb_build_object('key_id', g.key_id) else '{}'::jsonb end,
      nullif(fin._gw_keys(g.id), '{}'::jsonb)::text, h.account_email, h.sync_cursor, h.sync_from, h.sync_to
    from fin.gateway_hook h join fin.gateway_setting g on g.id = h.gateway_id where h.gateway_id = v;
end $$;

create or replace function fin.gateway_sweep_save(p_gateway bigint, p_cursor jsonb, p_note text) returns void
language sql security definer set search_path = '' as $$
  insert into fin.gateway_hook (gateway_id, org_id) select g.id, g.org_id from fin.gateway_setting g where g.id = p_gateway on conflict (gateway_id) do nothing;
  update fin.gateway_hook set sync_cursor = p_cursor, sync_claimed_at = null, last_sync_note = left(p_note, 200),
         last_sync_at = case when p_cursor is null then now() else last_sync_at end
   where gateway_id = p_gateway;
$$;

-- ------------------------------------------------------------ what the screens call
create or replace function fin.gateway_hooks(p_org uuid)
returns table (gateway_id bigint, token text, post_unmatched boolean, account_email text, last_notice_at timestamptz, last_notice_note text,
               last_bad_at timestamptz, last_bad_note text, last_sync_at timestamptz, last_sync_note text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_keys boolean := fin._bank_secret_admin(p_org);
begin
  if auth.uid() is null or not (v_keys or fin.has_role(p_org, 'accountant')) then raise exception 'Not allowed'; end if;
  insert into fin.gateway_hook (gateway_id, org_id) select g.id, g.org_id from fin.gateway_setting g where g.org_id = p_org on conflict (gateway_id) do nothing;
  return query select h.gateway_id, case when v_keys then h.token end, h.post_unmatched, h.account_email, h.last_notice_at, h.last_notice_note,
      h.last_bad_at, h.last_bad_note, h.last_sync_at, h.last_sync_note
    from fin.gateway_hook h where h.org_id = p_org;
end $$;

create or replace function fin.gateway_hook_set(p_org uuid, p_gateway bigint, p_post_unmatched boolean, p_email text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can change this'; end if;
  insert into fin.gateway_hook (gateway_id, org_id) select g.id, g.org_id from fin.gateway_setting g where g.id = p_gateway and g.org_id = p_org
    on conflict (gateway_id) do nothing;
  update fin.gateway_hook set post_unmatched = coalesce(p_post_unmatched, false), account_email = nullif(lower(btrim(coalesce(p_email, ''))), '')
   where gateway_id = p_gateway and org_id = p_org;
  if not found then raise exception 'Unknown gateway'; end if;
end $$;

-- may this person use Sync now (the Finance server then reads with the gateway's keys)
create or replace function fin.gateway_sync_allowed(p_org uuid, p_gateway bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and fin._bank_secret_admin(p_org) and fin.writable(p_org)
     and exists (select 1 from fin.gateway_setting g where g.id = p_gateway and g.org_id = p_org)
$$;

-- "To review": record a payment for a student (by admission number), or under "Online fees, unmatched" (no number), or set it aside
create or replace function fin.gateway_review_act(p_org uuid, p_row bigint, p_action text, p_admission text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r fin.gateway_import_row; b fin.gateway_import; v_payer bigint; v jsonb;
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can record these payments'; end if;
  select * into r from fin.gateway_import_row where id = p_row and org_id = p_org;
  select * into b from fin.gateway_import where id = r.batch_id and source = 'notice' for update;
  select * into r from fin.gateway_import_row where id = p_row and org_id = p_org for update;
  if b.id is null or r.outcome not in ('pending', 'error') then raise exception 'This payment is no longer waiting'; end if;
  if p_action = 'ignore' then
    update fin.gateway_import_row set outcome = 'skipped', match_note = 'Set aside' where id = r.id;
    insert into fin.fee_pay_event (org_id, kind, detail) values (p_org, 'gateway_payment_set_aside',
      jsonb_build_object('payment_id', r.payment_id, 'amount', r.amount, 'by', auth.uid()));
    return 'Set aside. Nothing was recorded.';
  end if;
  update fin.gateway_import_row set outcome = 'pending', error = null where id = r.id;
  perform fin._gateway_import_match(b.id);
  select * into r from fin.gateway_import_row where id = p_row;
  if r.match = 'existing' then
    perform fin._gateway_post(b.id, false, null, 1, array[r.id]);
    return 'This payment is already in Finance.';
  end if;
  if p_action = 'student' then
    select p.id into v_payer from fin.payer p where p.org_id = p_org and lower(p.admission_no) = lower(btrim(coalesce(p_admission, '')));
    if v_payer is null then raise exception 'No student has that admission number'; end if;
    update fin.gateway_import_row set match = 'new', match_payer_id = v_payer, match_order_id = null where id = r.id;
  elsif p_action = 'unmatched' then
    update fin.gateway_import_row set match = 'unmatched', match_payer_id = null, match_order_id = null where id = r.id;
  elsif p_action <> 'matched' or r.match <> 'new' then
    raise exception 'Choose who this payment is from';
  end if;
  v := fin._gateway_post(b.id, true, null, 1, array[r.id]);
  if (v ->> 'errors')::int > 0 then return 'Not recorded: ' || (select error from fin.gateway_import_row where id = r.id); end if;
  return 'Recorded.';
end $$;

create or replace function fin.gateway_review_count(p_org uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is not null and fin._bank_secret_admin(p_org) then
    (select count(*)::int from fin.gateway_import_row x join fin.gateway_import i on i.id = x.batch_id
      where i.org_id = p_org and i.source = 'notice' and x.outcome in ('pending', 'error'))
    + (select count(*)::int from fin.gateway_payment p where p.org_id = p_org and p.refunded > 0 and p.refund_noted_at is null)
  else 0 end
$$;

create or replace function fin.gateway_refund_noted(p_org uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not fin._bank_secret_admin(p_org) then raise exception 'Only the account owner or a Finance Head can do this'; end if;
  update fin.gateway_payment set refund_noted_at = now() where id = p_id and org_id = p_org and refunded > 0;
end $$;

revoke all on function fin.fee_gw_webhook_secret(uuid, bigint, boolean), fin._gateway_import_match(bigint), fin._gateway_post(bigint, boolean, bigint, integer, bigint[]),
  fin.gateway_import_commit(bigint, boolean, bigint, integer, boolean), fin._gw_refunds(uuid, text, text, jsonb, jsonb), fin.gateway_hook_svc(text),
  fin.gateway_hook_mark(bigint, text, text), fin.gateway_inbox_add(bigint, jsonb, text), fin.gateway_sweep_next(), fin.gateway_sweep_save(bigint, jsonb, text),
  fin.gateway_hooks(uuid), fin.gateway_hook_set(uuid, bigint, boolean, text), fin.gateway_sync_allowed(uuid, bigint),
  fin.gateway_review_act(uuid, bigint, text, text), fin.gateway_review_count(uuid), fin.gateway_refund_noted(uuid, bigint)
  from public, anon, authenticated;
grant execute on function fin.fee_gw_webhook_secret(uuid, bigint, boolean), fin.gateway_import_commit(bigint, boolean, bigint, integer, boolean),
  fin.gateway_hooks(uuid), fin.gateway_hook_set(uuid, bigint, boolean, text), fin.gateway_sync_allowed(uuid, bigint),
  fin.gateway_review_act(uuid, bigint, text, text), fin.gateway_review_count(uuid), fin.gateway_refund_noted(uuid, bigint) to authenticated, service_role;
grant execute on function fin.gateway_hook_svc(text), fin.gateway_hook_mark(bigint, text, text), fin.gateway_inbox_add(bigint, jsonb, text),
  fin.gateway_sweep_next(), fin.gateway_sweep_save(bigint, jsonb, text) to service_role;

notify pgrst, 'reload schema';
commit;
