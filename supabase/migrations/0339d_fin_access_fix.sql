-- Eternity Finance review fixes, part 4 (0339d): who can change what.
-- M1 "Books locked up to" moves only through fin.books_lock_set; moving it earlier (opening closed books) waits for a second person
-- M4 fin.team can no longer be written by a signed-in person; only the account owner gives the Finance Head and Approver roles
-- M5 a payment link's status comes from the signed webhook or a service-side fetch (fin.pay_link_svc_sync), never from the browser's say-so
-- M6 the Eternity operator sees every organisation read-only; changing a customer's books needs an owner-granted, time-limited support grant
-- M7 Tally import: smaller limits that fit the 8 s statement limit
-- Low: fin.outstanding and fin.postable check the caller; pay_batch_sync uses up the approval it moves a batch on.
begin;

-- ------------------------------------------------------------ M1
create or replace function fin.settings_lock_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.books_locked_until is distinct from old.books_locked_until and auth.uid() is not null and coalesce(current_setting('fin.lock_ok', true), '') <> '1' then
    raise exception 'Change the lock date with "Lock the books up to", which asks for approval when it opens closed books';
  end if;
  return new;
end $$;
drop trigger if exists settings_lock_guard on fin.settings;
create trigger settings_lock_guard before update on fin.settings for each row execute function fin.settings_lock_guard();

create or replace function fin.books_lock_set(p_org uuid, p_date date, p_reason text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare cur date; v_appr bigint;
begin
  if fin.role(p_org) is distinct from 'admin' then raise exception 'Only a finance head can change the lock date'; end if;
  select books_locked_until into cur from fin.settings where org_id = p_org for update;
  if not found then raise exception 'Set up the books first'; end if;
  if p_date is not distinct from cur then return null; end if;
  -- moving the lock earlier, or taking it off, opens books that were closed: that needs a second person
  if cur is not null and (p_date is null or p_date < cur) then
    if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for opening the books again'; end if;
    v_appr := fin.approval_request(p_org, 'period_unlock', 'booklock:' || coalesce(p_date::text, 'none'), null,
                                   'Move the lock date from ' || to_char(cur, 'DD Mon YYYY') || ' to ' || coalesce(to_char(p_date, 'DD Mon YYYY'), 'no lock') || ': ' || p_reason,
                                   jsonb_build_object('from', cur, 'to', p_date));
    if v_appr is not null then return 'pending:' || v_appr; end if;
  end if;
  perform set_config('fin.lock_ok', '1', true);
  update fin.settings set books_locked_until = p_date where org_id = p_org;
  perform set_config('fin.lock_ok', '', true);
  return null;
end $$;
revoke all on function fin.books_lock_set(uuid, date, text) from public, anon;
grant execute on function fin.books_lock_set(uuid, date, text) to authenticated;

-- ------------------------------------------------------------ M4
drop policy if exists team_write on fin.team;
revoke insert, update, delete on fin.team from authenticated, anon;

CREATE OR REPLACE FUNCTION fin.grant_role(p_org uuid, p_email text, p_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user uuid; v_member uuid;
begin
  if p_role not in ('finance_head', 'accountant', 'cashier', 'approver', 'auditor', 'viewer') then raise exception 'Unknown role'; end if;
  if not (fin.has_role(p_org, 'owner') or (fin.has_role(p_org, 'finance_head') and p_role not in ('finance_head', 'approver'))) then
    raise exception 'Only the account owner can make a Finance Head or an Approver; Finance Heads give the other roles';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(p_email));
  if v_user is null then raise exception 'NO_LOGIN'; end if;
  insert into core.membership (org_id, user_id) values (p_org, v_user) on conflict (org_id, user_id) do nothing;
  select m.id into v_member from core.membership m where m.org_id = p_org and m.user_id = v_user;
  update core.membership set status = 'active' where id = v_member and status = 'invited';
  insert into core.product_access (membership_id, product_code) values (v_member, 'finance') on conflict do nothing;
  insert into fin.role_grant (org_id, user_id, role, granted_by) values (p_org, v_user, p_role, auth.uid()) on conflict do nothing;
end $function$;

-- ------------------------------------------------------------ M5
revoke execute on function fin.pay_link_sync(bigint, text, bigint, text) from authenticated;
create or replace function fin.pay_link_svc_sync(p_org uuid, p_id bigint, p_status text, p_paid_paise bigint, p_payment_id text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare l fin.pay_link;
begin
  select * into l from fin.pay_link where id = p_id and org_id = p_org for update;
  if found then perform fin._pay_link_apply(l, p_status, p_paid_paise, p_payment_id); end if;
end $$;
revoke all on function fin.pay_link_svc_sync(uuid, bigint, text, bigint, text) from public, anon, authenticated;
grant execute on function fin.pay_link_svc_sync(uuid, bigint, text, bigint, text) to service_role;

-- ------------------------------------------------------------ M6
create table if not exists fin.support_grant (
  org_id     uuid primary key references core.organisation(id) on delete cascade,
  until      timestamptz not null,
  reason     text not null check (char_length(reason) between 5 and 300),
  granted_by uuid not null,
  granted_at timestamptz not null default now()
);
alter table fin.support_grant enable row level security;
drop policy if exists support_grant_read on fin.support_grant;
create policy support_grant_read on fin.support_grant for select to authenticated using (fin.has_role(org_id, 'owner') or fin.has_role(org_id, 'finance_head') or fin.has_role(org_id, 'auditor'));
revoke all on fin.support_grant from public, anon;
grant select on fin.support_grant to authenticated;

-- The account owner lets the Eternity team change the books for a few days (support); 0 days takes it back. Every change made meanwhile is in the audit trail.
create or replace function fin.support_access_set(p_org uuid, p_days integer, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not fin.has_role(p_org, 'owner') then raise exception 'Only the account owner can give or take back support access'; end if;
  if p_days is null or p_days <= 0 then
    delete from fin.support_grant where org_id = p_org;
    return;
  end if;
  if p_days > 14 then raise exception 'Support access lasts at most 14 days'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then raise exception 'Say what the support is for'; end if;
  insert into fin.support_grant (org_id, until, reason, granted_by) values (p_org, now() + make_interval(days => p_days), left(btrim(p_reason), 300), auth.uid())
  on conflict (org_id) do update set until = excluded.until, reason = excluded.reason, granted_by = excluded.granted_by, granted_at = now();
end $$;
revoke all on function fin.support_access_set(uuid, integer, text) from public, anon;
grant execute on function fin.support_access_set(uuid, integer, text) to authenticated;

CREATE OR REPLACE FUNCTION fin.role(p_org uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when app.second_step_pending() then null
    when not fin.subscribed(p_org) then null
    else coalesce((
      with r as (
        select 'finance_head'::text x from core.membership m where m.org_id = p_org and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin')
        union all select g.role from fin.role_grant g where g.org_id = p_org and g.user_id = auth.uid()
        union all select case t.role when 'admin' then 'finance_head' else t.role end from fin.team t where t.org_id = p_org and t.user_id = auth.uid())
      select case when exists (select 1 from r where x = 'finance_head') then 'admin'
                  when exists (select 1 from r where x = 'accountant') then 'accountant'
                  when exists (select 1 from r where x in ('approver', 'auditor', 'viewer')) then 'viewer' end),
      -- the Eternity operator sees every organisation but changes nothing, unless the owner gave a support grant that has not run out
      case when fin.is_platform_owner() then
             case when exists (select 1 from fin.support_grant g where g.org_id = p_org and g.until > now()) then 'admin' else 'viewer' end end)
  end
$function$;

-- ------------------------------------------------------------ M7
CREATE OR REPLACE FUNCTION fin.import_tally_stage(p_org uuid, p_xml text, p_file text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare x xml; b bigint; v_company text; n_g int; n_l int; n_v int; n_skip int; n_err int;
begin
  if not fin.has_role(p_org, 'accountant') then raise exception 'You cannot import into these books'; end if;
  if not exists (select 1 from fin.settings where org_id = p_org) then raise exception 'Set up the books first'; end if;
  if p_xml is null or length(p_xml) < 20 then raise exception 'The file is empty'; end if;
  if length(p_xml) > 6000000 then raise exception 'The file is too large (limit about 6 MB); export it one financial year at a time'; end if;
  begin x := fin._xml_parse(p_xml);
  exception when others then raise exception 'This does not look like a Tally XML file (%)', left(sqlerrm, 120); end;
  if coalesce(array_length(xpath('//VOUCHER', x), 1), 0) > 8000 or coalesce(array_length(xpath('//LEDGER', x), 1), 0) > 5000 then
    raise exception 'The file has too many vouchers or ledgers for one import (limit 8,000 vouchers, 5,000 ledgers); export it one financial year at a time';
  end if;
  v_company := nullif(fin._xs((xpath('//SVCURRENTCOMPANY', x))[1], '.'), '');
  insert into fin.import_batch (org_id, kind, file_name, company) values (p_org, 'tally', left(p_file, 200), left(v_company, 200)) returning id into b;
  perform set_config('fin.quiet', 'on', true);

  insert into fin.import_row (org_id, batch_id, row_no, kind, data)
  select p_org, b, t.i, 'group', jsonb_build_object('name', btrim(fin._xs(t.node, '@NAME')), 'parent', btrim(fin._xs(t.node, './PARENT')))
  from unnest(xpath('//GROUP[@NAME]', x)) with ordinality t(node, i);

  insert into fin.import_row (org_id, batch_id, row_no, kind, data)
  select p_org, b, t.i, 'ledger', jsonb_build_object(
    'name', left(btrim(fin._xs(t.node, '@NAME')), 160), 'parent', btrim(fin._xs(t.node, './PARENT')),
    'opening', fin._tally_amt(fin._xs(t.node, './OPENINGBALANCE'))::text,
    'gstin', upper(btrim(coalesce(nullif(fin._xs(t.node, './PARTYGSTIN'), ''), fin._xs(t.node, './LEDGSTREGDETAILS.LIST/GSTIN'), ''))),
    'email', btrim(fin._xs(t.node, './EMAIL')), 'phone', left(btrim(coalesce(nullif(fin._xs(t.node, './LEDGERPHONE'), ''), fin._xs(t.node, './LEDGERMOBILE'), '')), 20))
  from unnest(xpath('//LEDGER[@NAME]', x)) with ordinality t(node, i);

  insert into fin.import_row (org_id, batch_id, row_no, kind, data, status, error)
  select p_org, b, q.i, 'voucher',
    jsonb_build_object('type', q.vt, 'number', q.num, 'date', q.d, 'narration', left(q.nar, 500), 'entries', q.entries),
    case when q.canc or q.opt or q.del or lower(q.vt) in ('sales order', 'purchase order', 'delivery note', 'receipt note', 'rejections in', 'rejections out',
           'stock journal', 'memorandum', 'reversing journal', 'physical stock', 'job work in order', 'job work out order', 'material in', 'material out') then 'skipped'
         when q.d is null then 'error' when q.n_entries < 2 then 'error' when q.n_entries > 200 then 'error' when q.tot <> 0 then 'error' else 'ok' end,
    case when q.canc then 'Cancelled in Tally' when q.opt then 'Optional voucher (not posted in Tally)' when q.del then 'Delete action'
         when lower(q.vt) in ('sales order', 'purchase order', 'delivery note', 'receipt note', 'rejections in', 'rejections out',
           'stock journal', 'memorandum', 'reversing journal', 'physical stock', 'job work in order', 'job work out order', 'material in', 'material out') then 'Not an accounting voucher: ' || q.vt
         when q.d is null then 'The date is missing or not in Tally format'
         when q.n_entries < 2 then 'Fewer than two ledger entries'
         when q.n_entries > 200 then 'More than 200 ledger entries'
         when q.tot <> 0 then 'Does not balance: entries differ by ' || q.tot end
  from (
    select t.i, coalesce(nullif(fin._xs(t.node, '@VCHTYPE'), ''), fin._xs(t.node, './VOUCHERTYPENAME')) vt,
           btrim(fin._xs(t.node, './VOUCHERNUMBER')) num, btrim(fin._xs(t.node, './NARRATION')) nar,
           to_char(fin._tally_date(fin._xs(t.node, './DATE')), 'YYYY-MM-DD') d,
           lower(fin._xs(t.node, './ISCANCELLED')) = 'yes' canc, lower(fin._xs(t.node, './ISOPTIONAL')) = 'yes' opt, lower(fin._xs(t.node, '@ACTION')) = 'delete' del,
           e.entries, jsonb_array_length(e.entries) n_entries,
           (select coalesce(sum(fin._tally_amt(el ->> 'a')), 0) from jsonb_array_elements(e.entries) el) tot
    from unnest(xpath('//VOUCHER', x)) with ordinality t(node, i)
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object('l', btrim(fin._xs(en, './LEDGERNAME')), 'a', btrim(fin._xs(en, './AMOUNT')))), '[]'::jsonb) entries
      from unnest(xpath('/*/ALLLEDGERENTRIES.LIST|/*/LEDGERENTRIES.LIST|/*/ALLINVENTORYENTRIES.LIST/ACCOUNTINGALLOCATIONS.LIST|/*/INVENTORYENTRIES.LIST/ACCOUNTINGALLOCATIONS.LIST', t.node)) en
      where btrim(fin._xs(en, './LEDGERNAME')) <> '' and fin._tally_amt(fin._xs(en, './AMOUNT')) <> 0
    ) e
  ) q;

  perform set_config('fin.quiet', '', true);
  select count(*) filter (where kind = 'group'), count(*) filter (where kind = 'ledger'), count(*) filter (where kind = 'voucher' and status = 'ok'),
         count(*) filter (where kind = 'voucher' and status = 'skipped'), count(*) filter (where status = 'error')
    into n_g, n_l, n_v, n_skip, n_err from fin.import_row where batch_id = b;
  update fin.import_batch set counts = jsonb_build_object('groups', n_g, 'ledgers', n_l, 'vouchers', n_v, 'skipped', n_skip, 'errors', n_err) where id = b;
  perform fin._log(p_org, 'batch', 'added', 'import_batch', b::text, 'Tally file staged', null, null, null, (select counts from fin.import_batch where id = b));
  return b;
end $function$;

-- ------------------------------------------------------------ Low
CREATE OR REPLACE FUNCTION fin.outstanding(p_voucher bigint)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select v.total - coalesce((select sum(a.amount) from fin.allocation a join fin.voucher p on p.id = a.voucher_id
                             where a.against_id = v.id and p.status = 'posted'), 0)
  from fin.voucher v where v.id = p_voucher and v.status = 'posted' and (auth.uid() is null or fin.has_role(v.org_id, 'viewer'))
$function$;
CREATE OR REPLACE FUNCTION fin.postable(p_org uuid, p_account bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from fin.account a where a.id = p_account and a.org_id = p_org and not a.is_group and a.active) and (auth.uid() is null or fin.has_role(p_org, 'viewer'))
$function$;
CREATE OR REPLACE FUNCTION fin.pay_batch_sync(p_batch bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare bt fin.pay_batch; a fin.approval;
begin
  select * into bt from fin.pay_batch where id = p_batch for update;
  if not found or auth.uid() is null or not fin._bank_view(bt.org_id) then raise exception 'Not allowed'; end if;
  if bt.status <> 'submitted' then return bt.status; end if;
  select * into a from fin.approval where id = bt.approval_id;
  if a.status = 'rejected' then
    update fin.pay_batch set status = 'rejected', note = left('Turned down: ' || coalesce(a.reason, ''), 300) where id = bt.id;
    update fin.pay_item set live = false where batch_id = bt.id;
    return 'rejected';
  elsif a.status = 'cancelled' then
    update fin.pay_batch set status = 'draft', approval_id = null where id = bt.id;
    return 'draft';
  elsif a.status in ('approved', 'used') then
    update fin.pay_batch set status = 'approved' where id = bt.id;
    update fin.approval set status = 'used', used_at = now() where id = bt.approval_id and status = 'approved';
    return 'approved';
  end if;
  return 'submitted';
end $function$;

notify pgrst, 'reload schema';
commit;
