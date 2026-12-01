-- 0343b: fin.post_voucher gains (a) a guard against posting memo and optional vouchers and (b) foreign-currency posting for invoices, bills,
-- receipts and payments. Done on the LIVE definition by text replacement; each anchor must occur exactly once or the migration stops, and
-- a voucher with every new column at its default posts exactly as before. fin._voucher_hash also covers the foreign amount of a match.
-- Needs 0343 and 0341b.
begin;
do $$
declare d text; n int;
  a0 constant text := $a0$v_poster uuid := auth.uid(); v_bs text;$a0$;
  b0 constant text := $b0$v_poster uuid := auth.uid(); v_bs text; v_fc boolean := false; v_pamt numeric; v_fxd numeric := 0; v_fca numeric; v_fcsum numeric;$b0$;
  a1 constant text := $a1$  if v.kind in ('opening', 'closing') then raise exception 'Use the opening balance and year close screens'; end if;
$a1$;
  b1 constant text := $b1$  if v.kind in ('opening', 'closing') then raise exception 'Use the opening balance and year close screens'; end if;
  if v.book_mode <> 'regular' then raise exception 'This is a % voucher and is not in the books. Make it a regular voucher first.', v.book_mode; end if;
$b1$;
  a2 constant text := $a2$    v_inter := fin.tax_check_and_interstate(v.id, s.state_code, pty.state_code);
$a2$;
  b2 constant text := $b2$    -- foreign currency (0343b): the lines are typed in the document currency; the books carry rupees at the voucher's rate
    if v.currency <> 'INR' then
      if v.kind not in ('sales_invoice', 'purchase_bill') then raise exception 'A foreign currency can be used on invoices, bills, receipts and payments only'; end if;
      if (select s2.forex_account from fin.settings s2 where s2.org_id = v.org_id) is null then raise exception 'Choose the foreign exchange gain or loss account in settings'; end if;
      update fin.voucher_item set fc_amount = amount, rate = round(rate * v.fx_rate, 2) where voucher_id = v.id and fc_amount is null;
    end if;
    v_inter := fin.tax_check_and_interstate(v.id, s.state_code, pty.state_code);
$b2$;
  a3 constant text := $a3$    v_total := v_sub + v_tax;
    if v_total <= 0 then raise exception 'The total must be more than zero'; end if;
$a3$;
  b3 constant text := $b3$    v_total := v_sub + v_tax;
    if v.currency <> 'INR' then v_fcsum := (select coalesce(sum(fc_amount + round(fc_amount * tax_rate / 100, 2)), 0) from fin.voucher_item where voucher_id = v.id); end if;
    if v_total <= 0 then raise exception 'The total must be more than zero'; end if;
$b3$;
  a4 constant text := $a4$    for r in select a.amount, a.against_id, t.kind, t.party_id, t.status, fin.outstanding(t.id) due
$a4$;
  b4 constant text := $b4$    -- foreign currency (0343b): the matched amounts are in the document currency; the books carry each at the invoice's own rate
    if v.currency <> 'INR' then
      v_fc := true;
      if v.fc_amount is null or v.fc_amount <= 0 then raise exception 'Enter the amount in %', v.currency; end if;
      if (select s2.forex_account from fin.settings s2 where s2.org_id = v.org_id) is null then raise exception 'Choose the foreign exchange gain or loss account in settings'; end if;
      for r in select a.id aid, a.fc_amount, t.currency tcur, t.fx_rate trate, fin.outstanding(t.id) due_inr,
                      t.fc_total - coalesce((select sum(x.fc_amount) from fin.allocation x join fin.voucher p on p.id = x.voucher_id where x.against_id = t.id and p.status = 'posted'), 0) due_fc
               from fin.allocation a join fin.voucher t on t.id = a.against_id where a.voucher_id = v.id loop
        if r.tcur <> v.currency then raise exception 'Match this % only to documents in %', v.kind, v.currency; end if;
        if r.fc_amount is null then raise exception 'Give the % amount for every matched document', v.currency; end if;
        if r.fc_amount > r.due_fc then raise exception 'Matched % % is more than the % still due', v.currency, r.fc_amount, r.due_fc; end if;
        update fin.allocation set amount = case when r.fc_amount = r.due_fc then r.due_inr else least(round(r.fc_amount * r.trate, 2), r.due_inr) end where id = r.aid;
      end loop;
    end if;
    for r in select a.amount, a.against_id, t.kind, t.party_id, t.status, fin.outstanding(t.id) due
$b4$;
  a5 constant text := $a5$    if v_alloc > v.amount then raise exception 'Matched amounts add up to more than the % received', v.amount; end if;
$a5$;
  b5 constant text := $b5$    if v_fc then
      v_fca := coalesce((select sum(fc_amount) from fin.allocation where voucher_id = v.id), 0);
      if v_fca > v.fc_amount then raise exception 'Matched amounts add up to more than the % % received', v.currency, v.fc_amount; end if;
    elsif v_alloc > v.amount then raise exception 'Matched amounts add up to more than the % received', v.amount; end if;
$b5$;
  a6 constant text := $a6$    v_fund := coalesce(v.fund_id, (select fund_id from fin.account where id = v.cash_account_id));
$a6$;
  b6 constant text := $b6$    v_fund := coalesce(v.fund_id, (select fund_id from fin.account where id = v.cash_account_id));
    v_pamt := v.amount;
    if v_fc then
      -- the party is cleared at the invoices' carrying rupees (plus the unmatched part at today's rate); the rest is realised gain or loss
      v_pamt := v_alloc + (v.amount - round(v_fca * v.fx_rate, 2));
      v_fxd := case when v.kind = 'receipt' then v.amount - v_pamt else v_pamt - v.amount end;   -- positive is a gain
    end if;
$b6$;
  a7 constant text := $a7$case when v.kind = 'receipt' then 0 else v.amount end, case when v.kind = 'receipt' then v.amount else 0 end, v.narration, v.cost_centre_id, v_fund);
$a7$;
  b7 constant text := $b7$case when v.kind = 'receipt' then 0 else v_pamt end, case when v.kind = 'receipt' then v_pamt else 0 end, v.narration, v.cost_centre_id, v_fund);
    if v_fxd <> 0 then
      insert into fin.gl_entry (org_id, voucher_id, date, account_id, debit, credit, narration)
      values (v.org_id, v.id, v.date, s.forex_account, case when v_fxd < 0 then -v_fxd else 0 end, case when v_fxd > 0 then v_fxd else 0 end, 'Exchange gain or loss');
    end if;
$b7$;
  a8 constant text := $a8$         total = v_total, interstate = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_inter end
$a8$;
  b8 constant text := $b8$         total = v_total, interstate = case when kind in ('sales_invoice', 'purchase_bill', 'credit_note', 'debit_note') then v_inter end,
         fc_total = case when kind in ('sales_invoice', 'purchase_bill') then v_fcsum end
$b8$;
begin
  if position('v_pamt' in pg_get_functiondef('fin.post_voucher(bigint)'::regprocedure)) > 0 then return; end if;   -- already patched
  d := replace(pg_get_functiondef('fin.post_voucher(bigint)'::regprocedure), E'\r', '');
  n := (length(d) - length(replace(d, a0, ''))) / length(a0);
  if n <> 1 then raise exception 'post_voucher changed: anchor decl found % times', n; end if;
  d := replace(d, a0, b0);
  n := (length(d) - length(replace(d, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'post_voucher changed: anchor memo found % times', n; end if;
  d := replace(d, a1, b1);
  n := (length(d) - length(replace(d, a2, ''))) / length(a2);
  if n <> 1 then raise exception 'post_voucher changed: anchor items found % times', n; end if;
  d := replace(d, a2, b2);
  n := (length(d) - length(replace(d, a3, ''))) / length(a3);
  if n <> 1 then raise exception 'post_voucher changed: anchor fctotal found % times', n; end if;
  d := replace(d, a3, b3);
  n := (length(d) - length(replace(d, a4, ''))) / length(a4);
  if n <> 1 then raise exception 'post_voucher changed: anchor alloc found % times', n; end if;
  d := replace(d, a4, b4);
  n := (length(d) - length(replace(d, a5, ''))) / length(a5);
  if n <> 1 then raise exception 'post_voucher changed: anchor alloccheck found % times', n; end if;
  d := replace(d, a5, b5);
  n := (length(d) - length(replace(d, a6, ''))) / length(a6);
  if n <> 1 then raise exception 'post_voucher changed: anchor pamt found % times', n; end if;
  d := replace(d, a6, b6);
  n := (length(d) - length(replace(d, a7, ''))) / length(a7);
  if n <> 1 then raise exception 'post_voucher changed: anchor party found % times', n; end if;
  d := replace(d, a7, b7);
  n := (length(d) - length(replace(d, a8, ''))) / length(a8);
  if n <> 1 then raise exception 'post_voucher changed: anchor final found % times', n; end if;
  d := replace(d, a8, b8);
  execute d;
end $$;
do $$
declare d text; a constant text := $h$concat_ws('|', a.against_id, a.amount)$h$; b constant text := $g$concat_ws('|', a.against_id, a.amount, a.fc_amount)$g$;
begin
  d := replace(pg_get_functiondef('fin._voucher_hash(bigint)'::regprocedure), E'\r', '');
  if position(b in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception '_voucher_hash changed: anchor not found'; end if;
  execute replace(d, a, b);
end $$;
revoke all on function fin.post_voucher(bigint) from public, anon;
grant execute on function fin.post_voucher(bigint) to authenticated, service_role;
notify pgrst, 'reload schema';
commit;
