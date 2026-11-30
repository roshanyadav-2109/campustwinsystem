-- Eternity Finance ledger core, maker-checker (package B, migration number taken from the free range 0337+).
-- Wires the ledger actions into package A's approvals (0324): period unlock, year close and reopen, opening balances
-- (always, unless the owner turns the rule off), payments over the limit and journals (when switched on) wait for a second person.
-- Calling convention (same as fin.approval_request): the function returns 'pending:<approval id>' instead of doing the
-- work; after the checker approves, the maker repeats the call and it goes through. A normal result is the voucher
-- number (post_voucher, post_opening, close_year) or null (lock_period, reopen_year).
begin;

drop function if exists fin.lock_period(uuid, date, boolean, text);
drop function if exists fin.reopen_year(uuid, text, text);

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
  v_fund bigint; v_amt numeric; v_appr bigint;
begin
  select * into v from fin.voucher where id = p_voucher for update;
  if not found then raise exception 'Voucher not found'; end if;
  if not fin.can_write(v.org_id) then raise exception 'You cannot post in these books'; end if;
  if v.status <> 'draft' then raise exception 'This voucher is already %', v.status; end if;
  if v.kind in ('opening', 'closing') then raise exception 'Use the opening balance and year close screens'; end if;
  select * into s from fin.settings where org_id = v.org_id;
  if not found then raise exception 'Set up the books first'; end if;
  perform fin._period_check(v.org_id, v.date);
  -- maker-checker: payments over the limit and (when the owner switches it on) journals wait for a second person
  if v.kind in ('payment', 'journal') then
    v_amt := case v.kind when 'payment' then coalesce(v.amount, 0)
                         else (select coalesce(sum(debit), 0) from fin.journal_line where voucher_id = v.id) end;
    if coalesce(fin.approval_needed(v.org_id, v.kind, v_amt), false) then
      v_appr := fin.approval_request(v.org_id, v.kind, 'voucher:' || v.id, v_amt, 'Post ' || v.kind || ' of ' || v_amt);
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

create or replace function fin.post_opening(p_org uuid, p_fy text) returns text
language plpgsql security definer set search_path = '' as $$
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
  v_appr := fin.approval_request(p_org, 'opening_balance', p_fy, v_dr, 'Post opening balances ' || p_fy);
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
end $$;

create or replace function fin.close_year(p_org uuid, p_fy text, p_override text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s date; e date; v_id bigint; v_n integer; v_number text; v_def bigint; v_surplus numeric(15,2); v_blockers int; v_appr bigint;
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
  v_appr := fin.approval_request(p_org, 'year_close', p_fy, null, 'Close financial year ' || p_fy);
  if v_appr is not null then return 'pending:' || v_appr; end if;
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

create or replace function fin.reopen_year(p_org uuid, p_fy text, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare s date; yc fin.year_close; v_appr bigint;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only finance admins can reopen a year'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for reopening'; end if;
  select * into yc from fin.year_close where org_id = p_org and fy = p_fy and reopened_at is null for update;
  if not found then raise exception '% is not closed', p_fy; end if;
  if exists (select 1 from fin.year_close where org_id = p_org and reopened_at is null and fy > p_fy) then
    raise exception 'Reopen the later closed year first';
  end if;
  v_appr := fin.approval_request(p_org, 'year_close', 'reopen:' || p_fy, null, 'Reopen financial year ' || p_fy || ': ' || p_reason);
  if v_appr is not null then return 'pending:' || v_appr; end if;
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
  return null;
end $$;

create or replace function fin.lock_period(p_org uuid, p_month date, p_lock boolean, p_reason text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; st text; v_appr bigint;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only finance admins can lock or unlock a period'; end if;
  select status into st from fin.period where org_id = p_org and month = m;
  if st = 'closed' then raise exception 'That month belongs to a closed year; reopen the year first'; end if;
  if not p_lock and char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for unlocking'; end if;
  if not p_lock then
    v_appr := fin.approval_request(p_org, 'period_unlock', to_char(m, 'YYYY-MM'), null, 'Unlock ' || to_char(m, 'Mon YYYY') || ': ' || p_reason);
    if v_appr is not null then return 'pending:' || v_appr; end if;
  end if;
  insert into fin.period (org_id, month, status, reason, changed_by, changed_at)
  values (p_org, m, case when p_lock then 'locked' else 'open' end, p_reason, auth.uid(), now())
  on conflict (org_id, month) do update set status = excluded.status, reason = excluded.reason,
    changed_by = excluded.changed_by, changed_at = excluded.changed_at;
  return null;
end $$;

revoke all on function fin.lock_period(uuid, date, boolean, text), fin.reopen_year(uuid, text, text) from public, anon;
grant execute on function fin.post_voucher(bigint), fin.post_opening(uuid, text), fin.close_year(uuid, text, text),
  fin.lock_period(uuid, date, boolean, text), fin.reopen_year(uuid, text, text) to authenticated, service_role;

commit;
