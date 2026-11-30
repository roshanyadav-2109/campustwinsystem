-- Eternity Finance review fixes, part 1 (0339): approvals.
-- H1 an approval is tied to what was approved (content hash of the voucher, its lines and matched documents; of the opening-balance rows)
-- H2 fin.approval_request is for the database's own functions only: closed to signed-in users
-- H3 a journal that pays money out of a bank or cash account counts as a payment; same-day payments to one party are added up
-- U2 when a checker approves a held payment or journal it is posted straight away, as the maker's posting (re-checked against the hash)
-- M2 cancelling a posted voucher and changes to bank, gateway and tax details ask for approval when the owner switched that rule on
-- M3 audit_event accepts only views, exports and refusals from signed-in users
-- M8 post_voucher and cancel_voucher below are the complete LIVE definitions (tax hooks included), so a rebuild from scratch matches LIVE
-- Every function body is the LIVE definition taken with pg_get_functiondef, then changed.
begin;

create or replace function fin._voucher_hash(p_voucher bigint) returns text
language sql stable security definer set search_path = '' as $$
  select md5(concat_ws('~',
    (select (to_jsonb(v) - array['id', 'number', 'status', 'subtotal', 'tax_total', 'total', 'interstate', 'created_by', 'created_at', 'posted_by', 'posted_at', 'cancelled_by', 'cancelled_at'])::text
       from fin.voucher v where v.id = p_voucher),
    (select coalesce(string_agg(concat_ws('|', l.account_id, l.party_id, l.debit, l.credit, l.memo, l.cost_centre_id, l.fund_id), ';' order by l.line_no, l.id), '') from fin.journal_line l where l.voucher_id = p_voucher),
    (select coalesce(string_agg(concat_ws('|', i.description, i.account_id, i.qty, i.rate, i.tax_rate, i.amount, i.cost_centre_id), ';' order by i.line_no, i.id), '') from fin.voucher_item i where i.voucher_id = p_voucher),
    (select coalesce(string_agg(concat_ws('|', a.against_id, a.amount), ';' order by a.against_id, a.id), '') from fin.allocation a where a.voucher_id = p_voucher)))
$$;
create or replace function fin._opening_hash(p_org uuid, p_fy text) returns text
language sql stable security definer set search_path = '' as $$
  select md5(coalesce(string_agg(concat_ws('|', o.account_id, o.party_id, o.debit, o.credit, o.memo), ';' order by o.account_id, o.party_id nulls first, o.id), ''))
  from fin.opening_balance o where o.org_id = p_org and o.fy = p_fy
$$;
revoke all on function fin._voucher_hash(bigint), fin._opening_hash(uuid, text) from public, anon, authenticated;

-- H1 + H2. p_payload may carry {"hash": ...}: a request is only a go-ahead for exactly the content that was hashed. When the content
-- changed, the old request is withdrawn (waiting or approved alike) and a new one is made. Closed to signed-in users (H2): the database's
-- own functions call it, with the caller's identity (auth.uid()) as the maker.
create or replace function fin.approval_request(p_org uuid, p_kind text, p_ref text, p_amount numeric default null,
                                                p_summary text default null, p_payload jsonb default '{}'::jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_rule record; a fin.approval; v_me uuid := auth.uid(); v_hash text := p_payload ->> 'hash';
begin
  if v_me is null or not fin.has_role(p_org, 'viewer') then raise exception 'Not allowed'; end if;
  select * into v_rule from fin._approval_rule(p_org, p_kind, p_amount);
  if not v_rule.needed then return null; end if;
  select * into a from fin.approval where org_id = p_org and kind = p_kind and ref = p_ref and status in ('pending', 'approved') for update;
  if found then
    if v_hash is not null and (a.payload ->> 'hash') is distinct from v_hash then
      update fin.approval set status = 'cancelled', reason = 'Changed after it was requested' where id = a.id;
    elsif a.status = 'approved' then
      -- approved earlier (by someone else): this is the go-ahead, used once; the amount must not have grown since
      if coalesce(p_amount, 0) > coalesce(a.amount, 0) then
        update fin.approval set status = 'cancelled', reason = 'Amount changed after approval' where id = a.id;
      else
        update fin.approval set status = 'used', used_at = now() where id = a.id;
        return null;
      end if;
    else
      return a.id;
    end if;
  end if;
  insert into fin.approval (org_id, kind, ref, amount, summary, payload, checker_role, maker_id)
  values (p_org, p_kind, left(p_ref, 120), p_amount, left(p_summary, 300), coalesce(p_payload, '{}'::jsonb), v_rule.checker_role, v_me)
  returning id into a.id;
  return a.id;
end $$;
revoke all on function fin.approval_request(uuid, text, text, numeric, text, jsonb) from public, anon, authenticated;
grant execute on function fin.approval_request(uuid, text, text, numeric, text, jsonb) to service_role;

-- U2
CREATE OR REPLACE FUNCTION fin.approval_decide(p_id bigint, p_approve boolean, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a fin.approval; v_me uuid := auth.uid(); v_vid bigint; v_res text; v_note text;
begin
  select * into a from fin.approval where id = p_id for update;
  if not found or v_me is null then raise exception 'Not found'; end if;
  if a.status <> 'pending' then raise exception 'This request was already %', a.status; end if;
  if not (case a.checker_role when 'finance_head' then fin.has_role(a.org_id, 'finance_head') else fin.has_role(a.org_id, 'approver') end) then
    raise exception 'You cannot approve this';
  end if;
  if coalesce(a.maker_id = v_me, true) then raise exception 'You cannot approve your own request'; end if;
  if not p_approve and coalesce(btrim(p_reason), '') = '' then raise exception 'Say why you are turning it down'; end if;
  update fin.approval set status = case when p_approve then 'approved' else 'rejected' end, checker_id = v_me,
         reason = left(p_reason, 300), decided_at = now() where id = a.id;
  -- U2: a held payment or journal is posted by the decision itself, as the maker's posting. The content is checked against what was
  -- requested first; if the period has closed meanwhile the request simply stays approved and the maker posts it by hand.
  if p_approve and a.kind in ('payment', 'journal') and a.ref like 'voucher:%' and (a.payload ->> 'hash') is not null then
    v_vid := substr(a.ref, 9)::bigint;
    if fin._voucher_hash(v_vid) is distinct from a.payload ->> 'hash' then
      raise exception 'The voucher was changed after it was requested. Ask the maker to send it again.';
    end if;
    begin
      perform set_config('fin.autopost', v_vid::text, true);
      v_res := fin.post_voucher(v_vid);
      if v_res like 'pending:%' then raise exception 'It needs a fresh approval'; end if;
    exception when others then
      v_note := sqlerrm;
    end;
    perform set_config('fin.autopost', '', true);
    if v_note is not null then
      update fin.approval set reason = left('Approved. Not posted automatically: ' || v_note, 300) where id = a.id;
    end if;
  end if;
  perform fin._log(a.org_id, 'approval', case when p_approve then 'approved' else 'rejected' end, 'approval', a.id::text, a.summary,
                   null, null, null, jsonb_build_object('kind', a.kind, 'ref', a.ref, 'amount', a.amount, 'maker', a.maker_id));
end $function$;

-- M3
CREATE OR REPLACE FUNCTION fin.audit_event(p_org uuid, p_kind text, p_action text, p_entity text, p_entity_id text DEFAULT NULL::text, p_label text DEFAULT NULL::text, p_detail jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_kind not in ('view', 'export', 'refused') then raise exception 'Only views, exports and refusals are logged by hand'; end if;
  if not fin.has_role(p_org, 'viewer') then return; end if;
  if p_kind = 'view' and exists (select 1 from fin.audit_event a where a.org_id = p_org and a.actor_id = auth.uid() and a.kind = 'view'
      and a.entity = p_entity and a.entity_id is not distinct from left(p_entity_id, 80) and a.at > now() - interval '10 minutes') then return; end if;
  perform fin._log(p_org, p_kind, p_action, left(p_entity, 60), p_entity_id, p_label, null, null, null, p_detail);
end $function$;

-- H1 H3 U2 M8: complete LIVE definition, changed
CREATE OR REPLACE FUNCTION fin.post_voucher(p_voucher bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_fund bigint; v_amt numeric; v_appr bigint; v_kind text; v_hash text; v_bankcr numeric; v_auto boolean := false; v_poster uuid := auth.uid();
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  -- the checker's decision posts a held voucher as the maker's posting (see fin.approval_decide); nobody else can use this
  if coalesce(current_setting('fin.autopost', true), '') = v.id::text then
    select ap.maker_id into v_poster from fin.approval ap
     where ap.org_id = v.org_id and ap.ref = 'voucher:' || v.id and ap.status = 'approved' and ap.checker_id = auth.uid() and ap.kind in ('payment', 'journal');
    v_auto := found;
    v_poster := coalesce(v_poster, auth.uid());
  end if;
  if not (fin.can_write(v.org_id) or v_auto) then raise exception 'You cannot post in these books'; end if;
  if v.status <> 'draft' then raise exception 'This voucher is already %', v.status; end if;
  if v.kind in ('opening', 'closing') then raise exception 'Use the opening balance and year close screens'; end if;
  select * into s from fin.settings where org_id = v.org_id;
  if not found then raise exception 'Set up the books first'; end if;
  perform fin._period_check(v.org_id, v.date);
  -- maker-checker: payments over the limit and (when the owner switches it on) journals wait for a second person.
  -- A journal that pays money out of a bank or cash account counts as a payment (the credits to bank and cash are added up), and
  -- payments to one party on one day are added up, so cutting a payment into pieces does not get round the limit.
  -- System postings (fee sync, tax journals) are never held: their own approvals were asked for earlier.
  if v.kind in ('payment', 'journal') and coalesce(current_setting('fin.tax_auto', true), '') <> '1' and coalesce(current_setting('fin.system', true), '') <> '1' then
    v_hash := fin._voucher_hash(v.id);
    if v.kind = 'payment' then
      v_amt := coalesce(v.amount, 0) + coalesce((select sum(p.amount) from fin.voucher p where p.org_id = v.org_id and p.kind = 'payment' and p.status = 'posted'
                                                    and p.party_id = v.party_id and p.date = v.date), 0);
    else
      v_amt := (select coalesce(sum(debit), 0) from fin.journal_line where voucher_id = v.id);
      v_bankcr := (select coalesce(sum(l.credit), 0) from fin.journal_line l join fin.account a on a.id = l.account_id
                    where l.voucher_id = v.id and a.account_type in ('bank', 'cash'));
    end if;
    v_kind := null;
    if coalesce(fin.approval_needed(v.org_id, v.kind, v_amt), false) then v_kind := v.kind;
    elsif v.kind = 'journal' and v_bankcr > 0 and coalesce(fin.approval_needed(v.org_id, 'payment', v_bankcr), false) then
      v_kind := 'payment'; v_amt := v_bankcr;
    end if;
    if v_kind is not null then
      v_appr := fin.approval_request(v.org_id, v_kind, 'voucher:' || v.id, v_amt,
                                     'Post ' || v.kind || ' of ' || v_amt || coalesce(' (' || nullif(left(v.narration, 60), '') || ')', ''),
                                     jsonb_build_object('hash', v_hash, 'voucher', v.id));
      if v_appr is not null then return 'pending:' || v_appr; end if;
    end if;
  end if;
  perform set_config('fin.internal', '1', true);

  if v.kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then
    v_sales := v.kind in ('sales_invoice', 'credit_note');   -- customer side (output tax, receivable)
    v_pdr   := v.kind in ('sales_invoice', 'debit_note');    -- the party is debited
    v_note  := v.kind in ('credit_note', 'debit_note');
    if v.party_id is null then raise exception 'Choose the %', case when v_sales then 'customer' else 'vendor' end; end if;
    select * into pty from fin.party where id = v.party_id;
    v_inter := fin.tax_check_and_interstate(v.id, s.state_code, pty.state_code);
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

  update fin.voucher set status = 'posted', number = v_number, posted_by = v_poster, posted_at = now(),
         subtotal = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_sub end,
         tax_total = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_tax end,
         total = v_total, interstate = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_inter end
   where id = v.id;
  perform set_config('fin.internal', '', true);
  perform fin._tax_after_post(v.id);
  return v_number;
end $function$;

-- H1 (opening balances)
CREATE OR REPLACE FUNCTION fin.post_opening(p_org uuid, p_fy text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_dr numeric(15,2); v_cr numeric(15,2); v_id bigint; v_n integer; v_number text; v_date date; v_appr bigint;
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
  v_appr := fin.approval_request(p_org, 'opening_balance', p_fy, v_dr, 'Post opening balances ' || p_fy, jsonb_build_object('hash', fin._opening_hash(p_org, p_fy)));
  if v_appr is not null then return 'pending:' || v_appr; end if;
  perform set_config('fin.internal', '1', true);
  insert into fin.series as sr (org_id, prefix, fy, current) values (p_org, 'OB', p_fy, 1)
  on conflict (org_id, prefix, fy) do update set current = sr.current + 1 returning current into v_n;
  v_number := 'OB/' || p_fy || '/' || lpad(v_n::text, 4, '0');
  insert into fin.voucher (org_id, kind, number, date, narration, status, total, posted_by, posted_at)
  values (p_org, 'opening', v_number, v_date, 'Opening balances ' || p_fy, 'posted', v_dr, auth.uid(), now())
  returning id into v_id;
  insert into fin.gl_entry (org_id, voucher_id, date, account_id, party_id, debit, credit, narration, fund_id)
  select p_org, v_id, v_date - 1, o.account_id, o.party_id, o.debit, o.credit, coalesce(o.memo, 'Opening balance'),
         (select fund_id from fin.account where id = o.account_id)
  from fin.opening_balance o where o.org_id = p_org and o.fy = p_fy;
  perform set_config('fin.internal', '', true);
  return v_number;
end $function$;

-- H3: fee entries are system postings like the tax journals
CREATE OR REPLACE FUNCTION fin._fee_journal(p_org uuid, p_date date, p_narr text, p_lines jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id bigint; v_res text;
begin
  insert into fin.voucher (org_id, kind, date, narration) values (p_org, 'journal', p_date, left(p_narr, 500)) returning id into v_id;
  insert into fin.journal_line (org_id, voucher_id, line_no, account_id, party_id, debit, credit, memo)
  select p_org, v_id, (row_number() over ())::smallint, x.account_id, x.party_id, coalesce(x.debit, 0), coalesce(x.credit, 0), x.memo
  from jsonb_to_recordset(p_lines) as x(account_id bigint, party_id bigint, debit numeric, credit numeric, memo text)
  where coalesce(x.debit, 0) > 0 or coalesce(x.credit, 0) > 0;
  perform set_config('fin.cashier_post', '1', true);
  perform set_config('fin.tax_auto', '1', true);
  v_res := fin.post_voucher(v_id);
  perform set_config('fin.tax_auto', '', true);
  perform set_config('fin.cashier_post', '', true);
  -- fee entries are system postings of work that was already approved where it needed to be; they cannot wait
  if v_res like 'pending:%' or not exists (select 1 from fin.voucher where id = v_id and status = 'posted') then
    raise exception 'The fee entry could not be posted';
  end if;
  return v_id;
end $function$;

-- M2 M8: complete LIVE definition, changed (void -> text)
drop function if exists fin.cancel_voucher(bigint);
CREATE OR REPLACE FUNCTION fin.cancel_voucher(p_voucher bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v fin.voucher; v_ctx text; v_appr bigint;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot cancel in these books'; end if;
  if v.status = 'draft' then raise exception 'Delete a draft instead of cancelling it'; end if;
  if v.status = 'cancelled' then raise exception 'Already cancelled'; end if;
  -- M2: when the owner switched "cancelling a posted voucher" on, a person's own cancel waits for a second person. Cancels made by
  -- other database functions (a fee receipt, a challan, a depreciation run ...) have their own rules and are never held here.
  get diagnostics v_ctx = pg_context;
  if coalesce(current_setting('fin.cancel_ok', true), '') <> '1'
     and (select count(*) from regexp_matches(v_ctx, 'PL/pgSQL function (?!inline_code_block)', 'g')) <= 1 then
    v_appr := fin.approval_request(v.org_id, 'voucher_cancel', 'cancel:' || v.id, v.total,
                                   'Cancel ' || coalesce(v.number, '#' || v.id) || ' (' || v.kind || ')', jsonb_build_object('voucher', v.id));
    if v_appr is not null then return 'pending:' || v_appr; end if;
  end if;
  perform fin._tax_before_cancel(v.id);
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
  return null;
end $function$;
revoke all on function fin.cancel_voucher(bigint) from public, anon;
grant execute on function fin.cancel_voucher(bigint) to authenticated, service_role;

-- M2: the tax screens' wrapper must also answer 'pending:<id>'
drop function if exists fin.cancel_with_tax(bigint);
create function fin.cancel_with_tax(p_voucher bigint) returns text
language sql security definer set search_path = '' as $$ select fin.cancel_voucher(p_voucher) $$;
revoke all on function fin.cancel_with_tax(bigint) from public, anon;
grant execute on function fin.cancel_with_tax(bigint) to authenticated, service_role;

-- U2: a held bank-file payment is posted by its approval, so settling must not post it a second time
CREATE OR REPLACE FUNCTION fin.pay_batch_settle(p_batch bigint, p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare bt fin.pay_batch; b fin.bank_account; i record; v_id bigint; v_done integer := 0; v_wait integer := 0; v_date date; v_r text; v_st text;
begin
  select * into bt from fin.pay_batch where id = p_batch for update;
  if not found or auth.uid() is null or not fin._bank_manage(bt.org_id) then raise exception 'You cannot record these payments'; end if;
  if bt.status <> 'exported' then raise exception 'Download the file first (this batch is %)', bt.status; end if;
  select * into b from fin.bank_account where id = bt.bank_account_id;
  v_date := coalesce(p_date, bt.value_date);
  if v_date > fin.today() + 1 then raise exception 'The payment date cannot be in the future'; end if;
  for i in select * from fin.pay_item where batch_id = bt.id and live order by id loop
    select v.id, v.status into v_id, v_st from fin.voucher v where v.org_id = bt.org_id and v.source_product = 'bank' and v.source_ref = 'pay_item:' || i.id;
    if v_id is null then
      insert into fin.voucher (org_id, kind, date, party_id, cash_account_id, amount, reference, narration, source_product, source_ref)
      values (bt.org_id, 'payment', v_date, i.party_id, b.account_id, i.amount, left('PB' || bt.id || '-' || i.id, 80),
              left(coalesce(i.narration, bt.title), 500), 'bank', 'pay_item:' || i.id) returning id into v_id;
      if i.bill_id is not null then
        insert into fin.allocation (org_id, voucher_id, against_id, amount) values (bt.org_id, v_id, i.bill_id, i.amount);
      end if;
    end if;
    v_r := case when v_st = 'posted' then 'posted' else fin.post_voucher(v_id) end;   -- already posted by the checker's approval (0339)
    v_st := null;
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
end $function$;

-- M2
drop function if exists fin.party_bank_save(bigint, text, text, text, text);
CREATE OR REPLACE FUNCTION fin.party_bank_save(p_party bigint, p_holder text, p_account text, p_ifsc text, p_bank text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pt fin.party; v_appr bigint; v_acct text := regexp_replace(upper(coalesce(p_account, '')), '[\s-]', '', 'g'); v_ifsc text := regexp_replace(upper(coalesce(p_ifsc, '')), '\s', '', 'g');
begin
  select * into pt from fin.party where id = p_party;
  if not found or auth.uid() is null or not fin._bank_manage(pt.org_id) then raise exception 'You cannot change bank details'; end if;
  if v_acct !~ '^[A-Z0-9]{9,18}$' then raise exception 'Account number must be 9 to 18 letters or digits'; end if;
  if v_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'IFSC is not valid (4 letters, 0, then 6 letters or digits)'; end if;
  if btrim(coalesce(p_holder, '')) = '' then raise exception 'Enter the account holder name'; end if;
  v_appr := fin.approval_request(pt.org_id, 'master_edit', 'bank:' || pt.id, null, 'Change bank details of ' || pt.name,
            jsonb_build_object('hash', encode(extensions.digest(convert_to(concat_ws('|', pt.id, v_acct, v_ifsc, btrim(p_holder), btrim(p_bank)), 'utf8'), 'sha256'), 'hex')));
  if v_appr is not null then return 'pending:' || v_appr; end if;
  insert into fin.party_bank (org_id, party_id, holder, account_number_enc, account_last4, ifsc, bank_name, updated_by, updated_at)
  values (pt.org_id, pt.id, left(btrim(p_holder), 120), extensions.pgp_sym_encrypt(v_acct, fin._bank_key(pt.org_id)), right(v_acct, 4), v_ifsc, left(btrim(p_bank), 80), auth.uid(), now())
  on conflict (org_id, party_id) do update set holder = excluded.holder, account_number_enc = excluded.account_number_enc, account_last4 = excluded.account_last4,
    ifsc = excluded.ifsc, bank_name = excluded.bank_name, updated_by = auth.uid(), updated_at = now();
  return null;
end $function$;
revoke all on function fin.party_bank_save(bigint, text, text, text, text) from public, anon;
grant execute on function fin.party_bank_save(bigint, text, text, text, text) to authenticated;

-- M2
drop function if exists fin.gateway_save(uuid, text, text, text, bigint, boolean, text);
CREATE OR REPLACE FUNCTION fin.gateway_save(p_org uuid, p_key_id text, p_key_secret text, p_webhook_secret text, p_receipt_account bigint, p_enabled boolean, p_confirm text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s fin.gateway_setting; v_mode text; v_hints jsonb; v_id uuid; k text; v text; v_org text; v_go_live boolean; v_appr bigint;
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
  v_appr := fin.approval_request(p_org, 'master_edit', 'gateway', null, 'Change the payment gateway connection',
            jsonb_build_object('hash', encode(extensions.digest(convert_to(concat_ws('|', p_key_id, p_key_secret, p_webhook_secret, p_receipt_account, p_enabled), 'utf8'), 'sha256'), 'hex')));
  if v_appr is not null then return 'pending:' || v_appr; end if;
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
  return null;
end $function$;
revoke all on function fin.gateway_save(uuid, text, text, text, bigint, boolean, text) from public, anon;
grant execute on function fin.gateway_save(uuid, text, text, text, bigint, boolean, text) to authenticated;

-- M2
drop function if exists fin.tax_profile_save(uuid, text, text, numeric, numeric);
CREATE OR REPLACE FUNCTION fin.tax_profile_save(p_org uuid, p_gst_type text, p_itc_default text, p_highest numeric, p_prev numeric)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_appr bigint;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only a finance head can change tax settings'; end if;
  v_appr := fin.approval_request(p_org, 'master_edit', 'gst', null, 'Change GST details',
            jsonb_build_object('hash', md5(concat_ws('|', p_gst_type, p_itc_default, p_highest, p_prev))));
  if v_appr is not null then return 'pending:' || v_appr; end if;
  insert into fin.tax_profile (org_id, gst_type, itc_default, highest_turnover, prev_fy_turnover)
  values (p_org, p_gst_type, p_itc_default, p_highest, p_prev)
  on conflict (org_id) do update set gst_type = excluded.gst_type, itc_default = excluded.itc_default,
    highest_turnover = excluded.highest_turnover, prev_fy_turnover = excluded.prev_fy_turnover, updated_at = now();
  return null;
end $function$;
revoke all on function fin.tax_profile_save(uuid, text, text, numeric, numeric) from public, anon;
grant execute on function fin.tax_profile_save(uuid, text, text, numeric, numeric) to authenticated, service_role;

-- M2
drop function if exists fin.tds_profile_save(uuid, jsonb);
CREATE OR REPLACE FUNCTION fin.tds_profile_save(p_org uuid, p_p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_appr bigint;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only a finance head can change tax settings'; end if;
  v_appr := fin.approval_request(p_org, 'master_edit', 'tds', null, 'Change TDS deductor details',
            jsonb_build_object('hash', md5(p_p::text)));
  if v_appr is not null then return 'pending:' || v_appr; end if;
  insert into fin.tax_profile (org_id) values (p_org) on conflict (org_id) do nothing;
  update fin.tax_profile set
    tan = nullif(upper(p_p ->> 'tan'), ''), pan = nullif(upper(p_p ->> 'pan'), ''), deductor_type = nullif(p_p ->> 'deductor_type', ''),
    deductor_name = nullif(p_p ->> 'deductor_name', ''), d_addr1 = nullif(p_p ->> 'd_addr1', ''), d_addr2 = nullif(p_p ->> 'd_addr2', ''), d_addr3 = nullif(p_p ->> 'd_addr3', ''),
    d_district = nullif(p_p ->> 'd_district', ''), d_state = nullif(p_p ->> 'd_state', ''), d_pin = nullif(p_p ->> 'd_pin', ''), d_email = nullif(p_p ->> 'd_email', ''),
    d_phone = nullif(p_p ->> 'd_phone', ''), r_name = nullif(p_p ->> 'r_name', ''), r_designation = nullif(p_p ->> 'r_designation', ''), r_pan = nullif(upper(p_p ->> 'r_pan'), ''),
    r_addr1 = nullif(p_p ->> 'r_addr1', ''), r_addr2 = nullif(p_p ->> 'r_addr2', ''), r_addr3 = nullif(p_p ->> 'r_addr3', ''), r_district = nullif(p_p ->> 'r_district', ''),
    r_state = nullif(p_p ->> 'r_state', ''), r_pin = nullif(p_p ->> 'r_pin', ''), r_email = nullif(p_p ->> 'r_email', ''), r_phone = nullif(p_p ->> 'r_phone', ''),
    ain = nullif(p_p ->> 'ain', ''), updated_at = now()
  where org_id = p_org;
  return null;
end $function$;
revoke all on function fin.tds_profile_save(uuid, jsonb) from public, anon;
grant execute on function fin.tds_profile_save(uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
