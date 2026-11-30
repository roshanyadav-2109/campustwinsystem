-- 0341d: fees, the items skipped earlier.
--   * fin.payer_update          edit a payer (name, admission number, section, category, guardian, phone, email; class only while nothing is billed).
--   * fin.payer_mark_left       a payer leaves: no more demands are raised, future unpaid demands are cancelled with a reversing journal,
--                               and the balance is settled with fin.payer_left_summary / fin.payer_left_settle (they reuse apply_advance,
--                               fee_waive and fee_refund, so every approval rule still applies). fin.payer_reactivate undoes the status.
--   * fin.payer_transfer        a payer moves to another structure (class, course, programme) in the middle of the year.
--       RULE (stated once, used everywhere): an instalment is due at the START of its period and the period runs to the day before the next
--       instalment's due date (the last one to the end of the financial year).
--       1. Instalments of the old structure due AFTER the effective date E: unpaid ones are cancelled (reversing journal); if one has a payment
--          or waiver the transfer is refused (cancel the receipt or refund first).
--       2. Instalments of the new structure due AFTER E are billed in full (concessions of the payer apply).
--       3. The term that contains E (new structure's last instalment due on or before E): the new structure charges the DIFFERENCE for the
--          rest of the term. Per fee head: round(f x (new head amount - old head amount billed for that term), 2), only when positive, where
--          f = days from E to the end of the term / days in the term (f = 1 when pro-rata is switched off). The old term stays billed at old
--          rates. A negative difference is not paid back automatically; the result reports it so a person refunds or waives.
--       Heads billed once in the first instalment are not billed again by a transfer. The move needs approval (kind fee_transfer, on by default).
--   * fin.fee_concession_approvals   concessions given and asked for, with who asked, who approved and when.
--   * fin.fee_due_list / fin.fee_letters / fin.fee_reminder_log   who is overdue or due soon, printable reminder letters (no email or SMS),
--                               and a log of which letter number each payer was sent.
-- Idempotent. Needs 0329, 0330, 0341.
begin;

alter table fin.payer add column if not exists left_on date;
alter table fin.payer add column if not exists left_reason text check (left_reason is null or char_length(left_reason) <= 300);

alter table fin.fee_adjustment drop constraint if exists fee_adjustment_kind_check;
alter table fin.fee_adjustment add constraint fee_adjustment_kind_check check (kind = any (array['waiver', 'refund', 'deposit_refund', 'receipt_cancel', 'demand_cancel']));

create table if not exists fin.fee_transfer (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  payer_id bigint not null,
  from_class text,
  to_structure_id bigint not null,
  to_class text,
  effective date not null,
  prorate boolean not null,
  fraction numeric(8,6),
  cancelled_demands integer not null default 0,
  cancelled_amount numeric(15,2) not null default 0,
  billed_amount numeric(15,2) not null default 0,
  credit_not_paid numeric(15,2) not null default 0,
  reason text not null check (char_length(btrim(reason)) between 3 and 300),
  maker_id uuid default auth.uid(),
  approval_id bigint,
  created_at timestamptz not null default now(),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade
);
create index if not exists fee_transfer_payer on fin.fee_transfer (org_id, payer_id, created_at desc);

create table if not exists fin.fee_reminder (
  id bigint generated always as identity primary key,
  org_id uuid not null references core.organisation(id) on delete cascade,
  payer_id bigint not null,
  letter_no integer not null check (letter_no > 0),
  as_of date not null,
  overdue numeric(15,2) not null default 0,
  due_soon numeric(15,2) not null default 0,
  printed_by uuid default auth.uid(),
  printed_at timestamptz not null default now(),
  foreign key (org_id, payer_id) references fin.payer (org_id, id) on delete cascade
);
create index if not exists fee_reminder_payer on fin.fee_reminder (org_id, payer_id, printed_at desc);

-- ------------------------------------------------------------ payer edit
create or replace function fin.payer_update(p_org uuid, p_payer bigint, p_doc jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare p fin.payer; v_adm text; v_name text; v_class text; v_section text; v_cat text; v_guard text; v_phone text; v_email text;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change payers'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  v_adm := case when p_doc ? 'admission_no' then btrim(p_doc ->> 'admission_no') else p.admission_no end;
  v_name := case when p_doc ? 'name' then btrim(p_doc ->> 'name') else p.name end;
  v_class := case when p_doc ? 'class_key' then nullif(btrim(p_doc ->> 'class_key'), '') else p.class_key end;
  v_section := case when p_doc ? 'section' then nullif(btrim(p_doc ->> 'section'), '') else p.section end;
  v_cat := case when p_doc ? 'category' then nullif(btrim(p_doc ->> 'category'), '') else p.category end;
  v_guard := case when p_doc ? 'guardian_name' then nullif(btrim(p_doc ->> 'guardian_name'), '') else p.guardian_name end;
  v_phone := case when p_doc ? 'phone' then nullif(btrim(p_doc ->> 'phone'), '') else p.phone end;
  v_email := case when p_doc ? 'email' then nullif(btrim(p_doc ->> 'email'), '') else p.email end;
  if coalesce(v_adm, '') = '' then raise exception 'Enter the admission number'; end if;
  if coalesce(v_name, '') = '' then raise exception 'Enter the name'; end if;
  if exists (select 1 from fin.payer x where x.org_id = p_org and x.admission_no = v_adm and x.id <> p.id) then raise exception 'That admission number belongs to another payer'; end if;
  if v_class is distinct from p.class_key and exists (select 1 from fin.fee_demand d where d.payer_id = p.id and d.status <> 'cancelled') then
    raise exception 'This payer already has fee demands. Use Transfer to change class or course.';
  end if;
  if exists (select 1 from fin.party x where x.org_id = p_org and x.name = left(v_name, 110) || ' (' || v_adm || ')' and x.id <> p.party_id) then
    raise exception 'Another customer or vendor already has that name and number';
  end if;
  update fin.payer set admission_no = v_adm, name = v_name, class_key = v_class, section = v_section, category = v_cat, guardian_name = v_guard, phone = v_phone, email = v_email
   where id = p.id;
  update fin.party set name = left(v_name, 110) || ' (' || v_adm || ')', phone = v_phone, email = v_email where id = p.party_id;
end $$;

-- ------------------------------------------------------------ cancelling unpaid demands (internal)
-- Reverses what the demands posted: Dr income per head, Cr concession account, Cr receivable (payer). Only demands that are open with nothing
-- paid or waived. Returns the number cancelled; the amount is the sum of net.
create or replace function fin._fee_cancel_demands(p_org uuid, p_ids bigint[], p_reason text) returns table (n_cancelled integer, net_cancelled numeric)
language plpgsql security definer set search_path = '' as $$
declare s fin.settings; fs fin.fee_settings; lines jsonb; v_id bigint; ids bigint[]; v_n integer := 0; v_amt numeric := 0;
begin
  perform 1 from fin.fee_demand d where d.org_id = p_org and d.id = any (p_ids) and d.status = 'open' and d.paid = 0 and d.waived = 0 order by d.id for update;
  select coalesce(array_agg(d.id), '{}') into ids from fin.fee_demand d
   where d.org_id = p_org and d.id = any (p_ids) and d.status = 'open' and d.paid = 0 and d.waived = 0;
  if coalesce(array_length(ids, 1), 0) = 0 then return query select 0, 0::numeric; return; end if;
  select * into s from fin.settings where org_id = p_org;
  select * into fs from fin.fee_settings where org_id = p_org;
  select jsonb_agg(l) into lines from (
    select h.account_id, null::bigint as party_id, sum(dl.gross) as debit, null::numeric as credit, 'Demand cancelled'::text as memo
      from fin.fee_demand_line dl join fin.fee_head h on h.id = dl.head_id join fin.fee_demand d on d.id = dl.demand_id
     where d.id = any (ids) and d.voucher_id is not null group by h.account_id
    union all
    select fs.concession_account, null, null, sum(dl.concession), 'Concession reversed'
      from fin.fee_demand_line dl join fin.fee_demand d on d.id = dl.demand_id
     where d.id = any (ids) and d.voucher_id is not null having sum(dl.concession) > 0
    union all
    select s.receivable_account, p.party_id, null, sum(d.net), null
      from fin.fee_demand d join fin.payer p on p.id = d.payer_id where d.id = any (ids) and d.voucher_id is not null group by p.party_id) l;
  if lines is not null then
    v_id := fin._fee_journal(p_org, fin.today(), 'Fee demand cancelled: ' || left(p_reason, 150), lines);
  end if;
  insert into fin.fee_adjustment (org_id, kind, payer_id, demand_id, amount, reason, voucher_id)
  select p_org, 'demand_cancel', d.payer_id, d.id, d.net, left(p_reason, 300), case when d.voucher_id is not null then v_id end
    from fin.fee_demand d where d.id = any (ids);
  select coalesce(sum(net), 0), count(*) into v_amt, v_n from fin.fee_demand where id = any (ids);
  update fin.fee_demand set status = 'cancelled' where id = any (ids);
  return query select v_n, v_amt;
end $$;

-- ------------------------------------------------------------ mark left
create or replace function fin.payer_mark_left(p_org uuid, p_payer bigint, p_date date, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p fin.payer; v_ids bigint[]; c record; v_date date := coalesce(p_date, fin.today());
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change payers'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the payer is leaving'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  if p.status = 'left' then raise exception 'Already marked as left'; end if;
  select coalesce(array_agg(d.id), '{}') into v_ids from fin.fee_demand d
   where d.payer_id = p.id and d.org_id = p_org and d.kind = 'fee' and d.status = 'open' and d.due_date > v_date and d.paid = 0 and d.waived = 0;
  select * into c from fin._fee_cancel_demands(p_org, v_ids, 'Left on ' || v_date || ': ' || btrim(p_reason) || ' (' || p.admission_no || ')');
  update fin.payer set status = 'left', left_on = v_date, left_reason = left(btrim(p_reason), 300) where id = p.id;
  return jsonb_build_object('cancelled', c.n_cancelled, 'cancelled_amount', c.net_cancelled);
end $$;

create or replace function fin.payer_reactivate(p_org uuid, p_payer bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p fin.payer;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot change payers'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  if p.status <> 'left' then raise exception 'This payer is active'; end if;
  update fin.payer set status = 'active', left_on = null, left_reason = null where id = p.id;
end $$;

-- What is left to settle for a payer: dues, advance held, deposits held. net > 0: the institution owes the payer.
create or replace function fin.payer_left_summary(p_org uuid, p_payer bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'due', coalesce((select sum(l.balance) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where l.payer_id = p_payer and l.org_id = p_org and d.status = 'open' and l.balance > 0), 0),
    'advance', coalesce((select sum(r.advance) from fin.fee_receipt r where r.payer_id = p_payer and r.org_id = p_org and r.status = 'posted'), 0),
    'deposits', coalesce((select sum(l.paid - l.refunded) from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id where l.payer_id = p_payer and l.org_id = p_org and h.kind = 'deposit' and l.paid - l.refunded > 0), 0))
   where fin._fee_all(p_org)
$$;

-- One step of settling a payer who left. p_action: 'apply_advance' (advance against dues), 'waive_dues' (waive what is still due, each waiver
-- may wait for approval), 'refund' (advance and deposits go back from p_account, each refund may wait for approval).
-- Returns how many steps finished and how many are waiting for a second person (do the same again afterwards).
create or replace function fin.payer_left_settle(p_org uuid, p_payer bigint, p_action text, p_account bigint, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p fin.payer; r record; v_ap bigint; v_done int := 0; v_wait int := 0; v_amt numeric;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot settle payers'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  if p.status <> 'left' then raise exception 'Mark the payer as left first'; end if;
  if p_action = 'apply_advance' then
    v_amt := fin.apply_advance(p_org, p_payer);
    return jsonb_build_object('done', 1, 'waiting', 0, 'applied', v_amt);
  elsif p_action = 'waive_dues' then
    for r in select d.id, sum(l.balance) bal from fin.fee_demand d join fin.fee_demand_line l on l.demand_id = d.id
              where d.payer_id = p_payer and d.org_id = p_org and d.status = 'open' group by d.id having sum(l.balance) > 0 order by d.id loop
      v_ap := fin.fee_waive(p_org, r.id, r.bal, coalesce(nullif(btrim(p_reason), ''), 'Payer left'));
      if v_ap is null then v_done := v_done + 1; else v_wait := v_wait + 1; end if;
    end loop;
  elsif p_action = 'refund' then
    select coalesce(sum(advance), 0) into v_amt from fin.fee_receipt where org_id = p_org and payer_id = p_payer and status = 'posted';
    if v_amt > 0 then
      v_ap := fin.fee_refund(p_org, p_payer, null, v_amt, p_account, coalesce(nullif(btrim(p_reason), ''), 'Payer left'));
      if v_ap is null then v_done := v_done + 1; else v_wait := v_wait + 1; end if;
    end if;
    for r in select l.id, l.paid - l.refunded held from fin.fee_demand_line l join fin.fee_head h on h.id = l.head_id
              where l.payer_id = p_payer and l.org_id = p_org and h.kind = 'deposit' and l.paid - l.refunded > 0 order by l.id loop
      v_ap := fin.fee_refund(p_org, p_payer, r.id, r.held, p_account, coalesce(nullif(btrim(p_reason), ''), 'Payer left'));
      if v_ap is null then v_done := v_done + 1; else v_wait := v_wait + 1; end if;
    end loop;
  else
    raise exception 'Unknown step';
  end if;
  return jsonb_build_object('done', v_done, 'waiting', v_wait);
end $$;

-- ------------------------------------------------------------ transfer between structures, mid-year
create or replace function fin.payer_transfer(p_org uuid, p_payer bigint, p_structure bigint, p_effective date, p_prorate boolean, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p fin.payer; st fin.fee_structure; v_from text; v_ap bigint; r record; v_ids bigint[]; v_cancel_net numeric := 0; v_n integer := 0; v_amt numeric := 0;
  v_due_n date; v_next date; v_no smallint; v_f numeric := 1; v_batch bigint; v_batches bigint[] := '{}'; v_old_due date; v_billed numeric := 0; v_credit numeric := 0;
  v_ndem bigint; v_gross numeric; v_conc numeric; v_oldgross numeric;
begin
  if not fin._fee_setup(p_org) then raise exception 'You cannot move payers'; end if;
  if p_effective is null then raise exception 'Choose the date the move takes effect'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why the payer moves'; end if;
  p := fin._fee_lock_payer(p_org, p_payer);
  if p.status <> 'active' then raise exception 'Only an active payer can move'; end if;
  select * into st from fin.fee_structure where id = p_structure and org_id = p_org and active;
  if not found then raise exception 'Fee structure not found'; end if;
  v_from := p.class_key;
  if (select coalesce(sum(percent), 0) from fin.fee_instalment where structure_id = st.id) <> 100 then raise exception 'The instalment percentages of that structure must add up to 100'; end if;
  -- old structure demands after E
  if exists (select 1 from fin.fee_demand d where d.payer_id = p.id and d.org_id = p_org and d.kind = 'fee' and d.status <> 'cancelled' and d.structure_id is distinct from st.id
              and d.due_date > p_effective and (d.paid > 0 or d.waived > 0)) then
    raise exception 'An instalment after that date already has a payment or waiver. Cancel the receipt or refund it first.';
  end if;
  select coalesce(array_agg(d.id), '{}'), coalesce(sum(d.net), 0) into v_ids, v_cancel_net from fin.fee_demand d
   where d.payer_id = p.id and d.org_id = p_org and d.kind = 'fee' and d.status = 'open' and d.structure_id is distinct from st.id and d.due_date > p_effective;
  v_ap := fin.approval_request(p_org, 'fee_transfer', 'transfer:' || p.id || ':' || st.id || ':' || p_effective, v_cancel_net,
            'Move ' || p.name || ' (' || p.admission_no || ') to ' || st.name || ' from ' || p_effective || ': ' || left(p_reason, 120),
            jsonb_build_object('payer_id', p.id, 'structure_id', st.id, 'effective', p_effective, 'prorate', coalesce(p_prorate, true)));
  if v_ap is not null then return jsonb_build_object('pending', v_ap); end if;

  select * into r from fin._fee_cancel_demands(p_org, v_ids, 'Moved to ' || st.name || ' from ' || p_effective || ': ' || btrim(p_reason));
  v_n := r.n_cancelled; v_amt := r.net_cancelled;
  update fin.payer set class_key = st.class_key where id = p.id;

  -- the term that contains E
  select max(due_date) into v_due_n from fin.fee_instalment where structure_id = st.id and due_date <= p_effective;
  if v_due_n is not null then
    select no into v_no from fin.fee_instalment where structure_id = st.id and due_date = v_due_n order by no limit 1;
    select min(due_date) into v_next from fin.fee_instalment where structure_id = st.id and due_date > p_effective;
    v_next := coalesce(v_next, (fin.fy_start(st.fy) + interval '1 year')::date);
    if coalesce(p_prorate, true) and v_next > v_due_n then v_f := least(1, greatest(0, (v_next - p_effective)::numeric / (v_next - v_due_n))); end if;
    if not exists (select 1 from fin.fee_demand d where d.payer_id = p.id and d.structure_id = st.id and d.instalment_no = v_no and d.kind = 'fee' and d.status <> 'cancelled') then
      begin
        v_batch := fin.generate_demands(p_org, st.id, v_no, fin.today(), array[p.id], false);
        select id into v_ndem from fin.fee_demand where batch_id = v_batch and payer_id = p.id;
        -- old demand of the term in force at E (the latest old instalment due on or before E)
        select max(d.due_date) into v_old_due from fin.fee_demand d where d.payer_id = p.id and d.org_id = p_org and d.kind = 'fee' and d.status <> 'cancelled'
           and d.structure_id is distinct from st.id and d.due_date <= p_effective;
        -- new line = round(f x (new - old), 2) when positive, concession scaled by the same share
        for r in select l.id, l.head_id, l.gross, l.concession,
                   coalesce((select sum(ol.gross) from fin.fee_demand_line ol join fin.fee_demand od on od.id = ol.demand_id
                              where od.payer_id = p.id and od.kind = 'fee' and od.status <> 'cancelled' and od.structure_id is distinct from st.id
                                and od.due_date = v_old_due and ol.head_id = l.head_id), 0) old_gross
                   from fin.fee_demand_line l where l.demand_id = v_ndem loop
          v_gross := round(v_f * (r.gross - r.old_gross), 2);
          if r.gross - r.old_gross < 0 then v_credit := v_credit + round(v_f * (r.old_gross - r.gross), 2); end if;
          if v_gross > 0 then
            v_conc := least(v_gross, round(r.concession * v_gross / r.gross, 2));
            update fin.fee_demand_line set gross = v_gross, concession = v_conc, due_date = greatest(due_date, fin.today()) where id = r.id;
          else
            delete from fin.fee_demand_line where id = r.id;
          end if;
        end loop;
        if exists (select 1 from fin.fee_demand_line where demand_id = v_ndem) then
          update fin.fee_demand set gross = (select sum(gross) from fin.fee_demand_line where demand_id = v_ndem),
                 concession = (select sum(concession) from fin.fee_demand_line where demand_id = v_ndem), due_date = greatest(due_date, fin.today()),
                 label = label || ' (pro-rata from ' || to_char(p_effective, 'DD Mon YYYY') || ')' where id = v_ndem;
          perform fin._demand_refresh(array[v_ndem]);
          v_batches := v_batches || v_batch;
        else
          delete from fin.fee_demand where id = v_ndem;
          delete from fin.fee_batch where id = v_batch;
        end if;
      exception when others then
        if sqlerrm like 'Nothing to bill%' then null; else raise; end if;
      end;
    end if;
  end if;

  -- later instalments, in full
  for r in select no from fin.fee_instalment where structure_id = st.id and due_date > p_effective order by no loop
    begin
      v_batch := fin.generate_demands(p_org, st.id, r.no, fin.today(), array[p.id], false);
      v_batches := v_batches || v_batch;
    exception when others then
      if sqlerrm like 'Nothing to bill%' then null; else raise; end if;
    end;
  end loop;
  foreach v_batch in array v_batches loop
    perform fin._fee_post_batch(v_batch);
    update fin.fee_batch set payers = (select count(distinct payer_id) from fin.fee_demand where batch_id = v_batch),
           total = (select coalesce(sum(net), 0) from fin.fee_demand where batch_id = v_batch) where id = v_batch;
  end loop;
  select coalesce(sum(d.net), 0) into v_billed from fin.fee_demand d where d.batch_id = any (v_batches) and d.payer_id = p.id;
  insert into fin.fee_transfer (org_id, payer_id, from_class, to_structure_id, to_class, effective, prorate, fraction, cancelled_demands, cancelled_amount, billed_amount, credit_not_paid, reason, approval_id)
  values (p_org, p.id, v_from, st.id, st.class_key, p_effective, coalesce(p_prorate, true), v_f, v_n, v_amt, v_billed, v_credit, btrim(p_reason),
          (select a.id from fin.approval a where a.org_id = p_org and a.kind = 'fee_transfer' and a.ref = 'transfer:' || p.id || ':' || st.id || ':' || p_effective order by a.id desc limit 1));
  return jsonb_build_object('cancelled', v_n, 'cancelled_amount', v_amt, 'billed', v_billed, 'fraction', round(v_f, 6), 'credit_not_paid', v_credit);
end $$;

-- ------------------------------------------------------------ concession approvals report
create or replace function fin.fee_concession_approvals(p_org uuid, p_from date, p_to date)
returns table (asked_on date, payer_id bigint, admission_no text, payer text, class_key text, rule text, rule_kind text, pct numeric, flat numeric,
               state text, approval_status text, asked_by text, decided_by text, decided_on date, reason text)
language sql stable security definer set search_path = '' as $$
  with nm as (select u.id, coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), u.email) n from auth.users u)
  select pc.created_at::date, p.id, p.admission_no, p.name, p.class_key, r.name, r.kind, r.pct, r.flat,
         case pc.status when 'approved' then 'In force' else 'Ended' end,
         case when ap.id is null then case when r.approval_needed then 'No request found' else 'Approval not needed' end else ap.status end,
         (select n from nm where nm.id = coalesce(ap.maker_id, pc.maker_id)), (select n from nm where nm.id = ap.checker_id), ap.decided_at::date, ap.reason
    from fin.payer_concession pc
    join fin.concession_rule r on r.id = pc.rule_id join fin.payer p on p.id = pc.payer_id
    left join lateral (select a.* from fin.approval a where a.org_id = p_org and a.kind = 'concession' and a.ref = 'concession:' || pc.payer_id || ':' || pc.rule_id
                        order by a.id desc limit 1) ap on true
   where (fin._fee_all(p_org) or fin._fee_approve(p_org)) and pc.org_id = p_org and pc.created_at::date between p_from and p_to
  union all
  select a.created_at::date, p.id, p.admission_no, p.name, p.class_key, r.name, r.kind, r.pct, r.flat, 'Not given yet', a.status,
         (select n from nm where nm.id = a.maker_id), (select n from nm where nm.id = a.checker_id), a.decided_at::date, a.reason
    from fin.approval a
    join fin.payer p on p.id = nullif(a.payload ->> 'payer_id', '')::bigint and p.org_id = p_org
    join fin.concession_rule r on r.id = nullif(a.payload ->> 'rule_id', '')::bigint and r.org_id = p_org
   where (fin._fee_all(p_org) or fin._fee_approve(p_org)) and a.org_id = p_org and a.kind = 'concession' and a.status in ('pending', 'rejected', 'cancelled')
     and a.created_at::date between p_from and p_to
  order by 1 desc, 4
  limit 5000
$$;

-- ------------------------------------------------------------ fee reminders (in-app list and printable letters)
create or replace function fin.fee_due_list(p_org uuid, p_as_of date default null, p_ahead integer default 7, p_class text default null, p_limit integer default 300, p_offset integer default 0)
returns table (payer_id bigint, admission_no text, name text, class_key text, section text, guardian_name text, phone text, email text, status text,
               overdue numeric, due_soon numeric, oldest_due date, days_overdue integer, next_due date, reminders integer, last_reminder date, total_rows bigint)
language sql stable security definer set search_path = '' as $$
  with x as (select coalesce(p_as_of, fin.today()) d, greatest(coalesce(p_ahead, 7), 0) a)
  select p.id, p.admission_no, p.name, p.class_key, p.section, p.guardian_name, p.phone, p.email,
         case when sum(l.balance) filter (where l.due_date < x.d) > 0 then 'overdue' else 'due_soon' end,
         coalesce(sum(l.balance) filter (where l.due_date < x.d), 0),
         coalesce(sum(l.balance) filter (where l.due_date >= x.d and l.due_date <= x.d + x.a), 0),
         min(l.due_date) filter (where l.due_date < x.d),
         (x.d - min(l.due_date) filter (where l.due_date < x.d))::integer,
         min(l.due_date) filter (where l.due_date >= x.d),
         coalesce((select count(*)::integer from fin.fee_reminder fr where fr.payer_id = p.id), 0),
         (select max(fr.printed_at)::date from fin.fee_reminder fr where fr.payer_id = p.id),
         count(*) over ()
    from x, fin.fee_demand_line l
    join fin.fee_demand d on d.id = l.demand_id and d.status = 'open'
    join fin.payer p on p.id = l.payer_id
   where fin._fee_read(p_org) and l.org_id = p_org and l.balance > 0 and l.due_date <= x.d + x.a
     and (p_class is null or p.class_key = p_class)
   group by p.id, x.d, x.a
   order by 10 desc, 11 desc, p.name
   limit least(coalesce(p_limit, 300), 5000) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Letter data for up to 200 payers: who, what is due (lines), totals, and the number this letter will have. Nothing is recorded here.
create or replace function fin.fee_letters(p_org uuid, p_payers bigint[], p_as_of date default null, p_ahead integer default 7) returns jsonb
language sql stable security definer set search_path = '' as $$
  with x as (select coalesce(p_as_of, fin.today()) d, greatest(coalesce(p_ahead, 7), 0) a)
  select coalesce(jsonb_agg(jsonb_build_object(
      'payer_id', p.id, 'name', p.name, 'admission_no', p.admission_no, 'class', p.class_key, 'section', p.section, 'guardian', p.guardian_name,
      'letter_no', coalesce((select count(*) from fin.fee_reminder fr where fr.payer_id = p.id), 0) + 1,
      'overdue', coalesce((select sum(l.balance) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where l.payer_id = p.id and d.status = 'open' and l.balance > 0 and l.due_date < x.d), 0),
      'due_soon', coalesce((select sum(l.balance) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where l.payer_id = p.id and d.status = 'open' and l.balance > 0 and l.due_date >= x.d and l.due_date <= x.d + x.a), 0),
      'items', coalesce((select jsonb_agg(jsonb_build_object('label', d.label, 'head', h.name, 'due', l.due_date, 'balance', l.balance, 'overdue', l.due_date < x.d) order by l.due_date, l.id)
                           from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id join fin.fee_head h on h.id = l.head_id
                          where l.payer_id = p.id and d.status = 'open' and l.balance > 0 and l.due_date <= x.d + x.a), '[]'::jsonb)
    ) order by p.class_key, p.name), '[]'::jsonb)
    from x, fin.payer p
   where fin._fee_read(p_org) and p.org_id = p_org and p.id = any (p_payers[1:200])
$$;

create or replace function fin.fee_reminder_log(p_org uuid, p_payers bigint[], p_as_of date default null, p_ahead integer default 7) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not fin._fee_collect(p_org) then raise exception 'You cannot record reminders'; end if;
  with x as (select coalesce(p_as_of, fin.today()) d, greatest(coalesce(p_ahead, 7), 0) a),
  ins as (
    insert into fin.fee_reminder (org_id, payer_id, letter_no, as_of, overdue, due_soon)
    select p_org, p.id, coalesce((select count(*) from fin.fee_reminder fr where fr.payer_id = p.id), 0) + 1, x.d,
           coalesce((select sum(l.balance) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where l.payer_id = p.id and d.status = 'open' and l.balance > 0 and l.due_date < x.d), 0),
           coalesce((select sum(l.balance) from fin.fee_demand_line l join fin.fee_demand d on d.id = l.demand_id where l.payer_id = p.id and d.status = 'open' and l.balance > 0 and l.due_date >= x.d and l.due_date <= x.d + x.a), 0)
      from x, fin.payer p where p.org_id = p_org and p.id = any (p_payers[1:200])
    returning 1)
  select count(*) into n from ins;
  return n;
end $$;

-- ------------------------------------------------------------ row security, audit, grants
do $$
declare t text;
begin
  foreach t in array array['fee_transfer', 'fee_reminder'] loop
    execute format('alter table fin.%I enable row level security', t);
    execute format('drop policy if exists %I on fin.%I', t || '_read', t);
    execute format('create policy %I on fin.%I for select to authenticated using (fin._fee_all(org_id) or fin._fee_approve(org_id))', t || '_read', t);
    execute format('revoke all on fin.%I from anon, authenticated', t);
    execute format('grant select on fin.%I to authenticated', t);
    execute format('grant all on fin.%I to service_role', t);
    perform fin.audit_attach(('fin.' || t)::regclass);
    if to_regprocedure('fin.attach_write_guard(regclass)') is not null then perform fin.attach_write_guard(('fin.' || t)::regclass); end if;
  end loop;
end $$;
grant usage, select on all sequences in schema fin to authenticated, service_role;

revoke all on function fin.payer_update(uuid, bigint, jsonb), fin.payer_mark_left(uuid, bigint, date, text), fin.payer_reactivate(uuid, bigint), fin.payer_left_summary(uuid, bigint),
  fin.payer_left_settle(uuid, bigint, text, bigint, text), fin.payer_transfer(uuid, bigint, bigint, date, boolean, text), fin.fee_concession_approvals(uuid, date, date),
  fin.fee_due_list(uuid, date, integer, text, integer, integer), fin.fee_letters(uuid, bigint[], date, integer), fin.fee_reminder_log(uuid, bigint[], date, integer),
  fin._fee_cancel_demands(uuid, bigint[], text) from public, anon, authenticated;
grant execute on function fin.payer_update(uuid, bigint, jsonb), fin.payer_mark_left(uuid, bigint, date, text), fin.payer_reactivate(uuid, bigint), fin.payer_left_summary(uuid, bigint),
  fin.payer_left_settle(uuid, bigint, text, bigint, text), fin.payer_transfer(uuid, bigint, bigint, date, boolean, text), fin.fee_concession_approvals(uuid, date, date),
  fin.fee_due_list(uuid, date, integer, text, integer, integer), fin.fee_letters(uuid, bigint[], date, integer), fin.fee_reminder_log(uuid, bigint[], date, integer) to authenticated, service_role;
grant execute on function fin._fee_cancel_demands(uuid, bigint[], text) to service_role;

notify pgrst, 'reload schema';
commit;
