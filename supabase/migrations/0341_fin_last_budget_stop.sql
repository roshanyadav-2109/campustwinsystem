-- Eternity Finance, last round (0341-0341f): items skipped earlier.
-- 0341  budget hard-stop per budget version (this file: columns, approval kinds, helper, setter); 0341b patches fin.post_voucher to call
--       the helper. The patch is applied to the LIVE definition by text replacement with checks, so everything else in
--       post_voucher stays exactly as it is.
--
-- Hard stop (fin.budget.hard_stop): off (default) | block | approval.
--   * Applies to the approved budget of the voucher's year. It looks at EXPENSE accounts the voucher is about to debit: purchase bill lines
--     and journal lines (net debit per account and cost centre). Receipts, payments, contras, notes and income never touch it.
--   * An account with no line in the budget is not controlled. The test is the same as the posting-time warning (fin.budget_check):
--     spent so far in the year plus this entry, against the budget up to the end of the voucher's month (the cost centre's own lines when it has some).
--   * block: posting is refused with the figures. approval: a Finance Head or approver must approve a "budget_override" request first
--     (the maker posts again afterwards). The approval is tied to the voucher's content (hash) and its amount, so a changed voucher asks again.
--   * System postings (fee entries, tax journals: fin.system or fin.tax_auto) are never held, as for the other approval rules.
--   * A checker's approval of a held payment or journal posts it for the maker; if that voucher is also over budget and the override
--     was not yet approved, the automatic post stops with the reason noted on the approval and the maker posts it by hand.
-- Idempotent. Needs 0334, 0337, 0339.
begin;

alter table fin.approval drop constraint if exists approval_kind_check;
alter table fin.approval add constraint approval_kind_check check (kind = any (array['payment', 'bank_file', 'refund', 'concession', 'fine_waiver', 'journal',
  'receipt_cancel', 'period_unlock', 'year_close', 'opening_balance', 'master_edit', 'voucher_cancel', 'budget_override', 'fee_transfer']));
alter table fin.approval_policy drop constraint if exists approval_policy_kind_check;
alter table fin.approval_policy add constraint approval_policy_kind_check check (kind = any (array['payment', 'bank_file', 'refund', 'concession', 'fine_waiver', 'journal',
  'receipt_cancel', 'period_unlock', 'year_close', 'opening_balance', 'master_edit', 'voucher_cancel', 'budget_override', 'fee_transfer']));

alter table fin.budget add column if not exists hard_stop text not null default 'off' check (hard_stop in ('off', 'block', 'approval'));

-- Writers may edit budget figures directly (table grants), so the stop itself can only be changed through the two functions below.
create or replace function fin._budget_stop_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('fin.stop_ok', true), '') <> '1' and (tg_op = 'INSERT' and new.hard_stop <> 'off' or tg_op = 'UPDATE' and new.hard_stop is distinct from old.hard_stop) then
    raise exception 'Change the budget stop with the Budget stop setting (finance head only)';
  end if;
  return new;
end $$;
drop trigger if exists budget_stop_guard on fin.budget;
create trigger budget_stop_guard before insert or update on fin.budget for each row execute function fin._budget_stop_guard();

-- Changing the stop is a setting, not a figure: allowed on an approved budget too. Finance head only.
create or replace function fin.budget_set_stop(p_budget bigint, p_mode text) returns void
language plpgsql security definer set search_path = '' as $$
declare b fin.budget;
begin
  if p_mode not in ('off', 'block', 'approval') then raise exception 'Choose off, block or ask for approval'; end if;
  select * into b from fin.budget where id = p_budget for update;
  if not found or not fin.has_role(b.org_id, 'finance_head') then raise exception 'Only the finance head can change this'; end if;
  if b.status = 'archived' then raise exception 'An old budget version cannot be changed'; end if;
  perform set_config('fin.stop_ok', '1', true);
  update fin.budget set hard_stop = p_mode where id = b.id;
  perform set_config('fin.stop_ok', '', true);
end $$;

-- The new version keeps the stop of the one it was copied from.
create or replace function fin.budget_copy(p_budget bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b fin.budget; v_new bigint;
begin
  select * into b from fin.budget where id = p_budget;
  if not found or not fin.can_write(b.org_id) then raise exception 'Not allowed'; end if;
  perform set_config('fin.stop_ok', '1', true);
  insert into fin.budget (org_id, fy, version, name, note, hard_stop)
  values (b.org_id, b.fy, (select max(version) + 1 from fin.budget where org_id = b.org_id and fy = b.fy), b.name, b.note, b.hard_stop) returning id into v_new;
  perform set_config('fin.stop_ok', '', true);
  insert into fin.budget_line (org_id, budget_id, account_id, cost_centre_id, fund_id, month, amount)
  select org_id, v_new, account_id, cost_centre_id, fund_id, month, amount from fin.budget_line where budget_id = b.id;
  return v_new;
end $$;

-- Returns null to go on, 'pending:<approval id>' to hold the voucher, or raises (block). Called by fin.post_voucher before any entry is written.
create or replace function fin._budget_stop(p_voucher bigint, p_org uuid, p_date date, p_auto boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b fin.budget; v fin.voucher; r record; v_budget numeric; v_actual numeric; v_cc bigint; v_over numeric; v_total numeric := 0; v_msg text := ''; v_hash text; v_ap bigint; v_found bigint;
begin
  if coalesce(current_setting('fin.system', true), '') = '1' or coalesce(current_setting('fin.tax_auto', true), '') = '1' then return null; end if;
  select * into b from fin.budget where org_id = p_org and fy = fin.fy(p_date) and status = 'approved' and hard_stop <> 'off';
  if not found then return null; end if;
  select * into v from fin.voucher where id = p_voucher;
  if v.kind not in ('purchase_bill', 'journal') then return null; end if;
  for r in
    select s.account_id, s.cc, sum(s.amt) amt, a.code, a.name
      from (select i.account_id, coalesce(i.cost_centre_id, v.cost_centre_id) cc, i.amount amt from fin.voucher_item i where i.voucher_id = v.id and v.kind = 'purchase_bill'
            union all
            select l.account_id, coalesce(l.cost_centre_id, v.cost_centre_id), l.debit - l.credit from fin.journal_line l where l.voucher_id = v.id and v.kind = 'journal') s
      join fin.account a on a.id = s.account_id and a.root_type = 'expense'
     group by s.account_id, s.cc, a.code, a.name
    having sum(s.amt) > 0 loop
    if not exists (select 1 from fin.budget_line where budget_id = b.id and account_id = r.account_id) then continue; end if;
    v_cc := r.cc;
    if v_cc is not null and not exists (select 1 from fin.budget_line where budget_id = b.id and account_id = r.account_id and cost_centre_id = v_cc) then v_cc := null; end if;
    select coalesce(sum(amount), 0) into v_budget from fin.budget_line
     where budget_id = b.id and account_id = r.account_id and (v_cc is null or cost_centre_id = v_cc) and month <= date_trunc('month', p_date)::date;
    select coalesce(sum(g.debit - g.credit), 0) into v_actual from fin.gl_entry g
     where g.org_id = p_org and g.account_id = r.account_id and g.date between fin.fy_start(fin.fy(p_date)) and p_date and not g.is_closing
       and (v_cc is null or g.cost_centre_id = v_cc);
    v_over := v_actual + r.amt - v_budget;
    if v_over > 0 then
      v_total := v_total + least(v_over, r.amt);
      v_msg := v_msg || case when v_msg = '' then '' else '; ' end || r.code || ' ' || r.name || ': budget ' || v_budget || ', spent ' || v_actual || ', this entry ' || r.amt;
    end if;
  end loop;
  if v_msg = '' then return null; end if;
  if b.hard_stop = 'block' then raise exception 'Over budget. %', left(v_msg, 300); end if;
  -- approval mode: satisfied by an approved (or used) request for this very content and an amount that has not grown
  v_hash := fin._voucher_hash(v.id);
  select id into v_found from fin.approval
   where org_id = p_org and kind = 'budget_override' and ref = 'voucher:' || v.id and status in ('approved', 'used') and (payload ->> 'hash') = v_hash and coalesce(amount, 0) >= v_total
   order by id desc limit 1;
  if v_found is not null then
    update fin.approval set status = 'used', used_at = now() where id = v_found and status = 'approved';
    return null;
  end if;
  if p_auto then raise exception 'Over budget and the budget override is not approved yet. %', left(v_msg, 250); end if;
  v_ap := fin.approval_request(p_org, 'budget_override', 'voucher:' || v.id, v_total, 'Over budget: ' || left(v_msg, 250),
                               jsonb_build_object('hash', v_hash, 'voucher', v.id));
  if v_ap is not null then return 'pending:' || v_ap; end if;
  return null;
end $$;
revoke all on function fin._budget_stop(bigint, uuid, date, boolean), fin._budget_stop_guard() from public, anon, authenticated;
revoke all on function fin.budget_set_stop(bigint, text) from public, anon;
grant execute on function fin.budget_set_stop(bigint, text) to authenticated, service_role;
revoke all on function fin.budget_copy(bigint) from public, anon;
grant execute on function fin.budget_copy(bigint) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
